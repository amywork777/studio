"""Exact-edge translation for constant fillets and equal-distance chamfers."""
import math


def scalar(value):
    result = float(value)
    if not math.isfinite(result) or result <= 0:
        raise ValueError('Finishing size must be finite and positive.')
    return result


def finishing_command(feature, shape):
    import build123d as bd
    from cad.edit.commands import Topology
    kind = feature.get('type')
    if kind not in ('fillet', 'chamfer'):
        raise ValueError('Expected a fillet or chamfer.')
    if feature.get('faces') or feature.get('setbacks') or feature.get('edge_radii'):
        raise ValueError('Face fillets, setbacks and per-edge radii do not round-trip yet.')
    if feature.get('body') not in (None, 'Part'):
        raise ValueError('Finishing multiple or renamed bodies does not round-trip yet.')
    if kind == 'fillet':
        if feature.get('turn', 'auto') != 'auto' or feature.get('overflow', 'keep_edges') != 'keep_edges':
            raise ValueError('Nondefault fillet turn or overflow options do not round-trip yet.')
        for key, default in [('style', 'constant'), ('fit', 'exact'), ('corner', 'rolling')]:
            value = feature.get(key, default)
            if isinstance(value, dict):
                value = value.get('type')
            if value != default:
                raise ValueError(f'Fillet {key}={value} does not round-trip yet.')
    elif any(feature.get(k) is not None and feature.get(k) is not False for k in ('distance2', 'angle', 'flip')):
        raise ValueError('Only equal-distance chamfers round-trip yet.')
    topology = Topology(shape, 'edge')
    selection = []
    for point in feature.get('edges', []):
        if not isinstance(point, list) or len(point) != 3:
            raise ValueError('Finishing requires exact edge positions.')
        at = bd.Vector(*[float(v) for v in point])
        hits = [i for i in range(1, len(topology)+1) if topology.item(i).distance_to(at) <= 1e-6]
        if len(hits) != 1:
            raise ValueError('Finishing pick does not identify one unambiguous source edge.')
        index = hits[0]
        edge = topology.item(index)
        if feature.get('tangent_chain', True):
            # A straight isolated edge has no chain expansion. Refuse any smooth neighbour
            # rather than rounding fewer edges than the native feature requested.
            for end in (0, 1):
                vertex = edge.position_at(end)
                tangent = edge.tangent_at(end)
                for other in range(1, len(topology)+1):
                    if other == index:
                        continue
                    neighbour = topology.item(other)
                    for side in (0, 1):
                        if (neighbour.position_at(side)-vertex).length < 1e-6 and abs(neighbour.tangent_at(side).dot(tangent)) > 1-1e-6:
                            raise ValueError('Tangent-chain finishing does not round-trip yet; select individual edges.')
        descriptor = {'selector': f'e{index}', **topology.describe(index)}
        if descriptor not in selection:
            selection.append(descriptor)
    if not selection:
        raise ValueError('Select at least one finishing edge.')
    field = 'radius' if kind == 'fillet' else 'distance'
    return {'command': kind, 'inputs': {field: str(scalar(feature[field])), **({'type': 'equal'} if kind == 'chamfer' else {})}, 'selection': selection}


def finishing_projection(feature, row, steps):
    import build123d as bd
    kind = 'fillet' if feature['kind'] == 'Fillet' else 'chamfer'
    edit = feature.get('edit', {})
    if kind == 'chamfer' and edit.get('values', {}).get('type', 'equal') != 'equal':
        raise ValueError('Only equal-distance chamfers project natively yet.')
    operations = [steps[i] for i in row['steps'] if steps[i]['op'] == kind]
    if len(operations) != 1:
        raise ValueError('Finishing must map to one executed operation.')
    args = dict(operations[0]['args'])
    edges = args.get('objects')
    if isinstance(edges, bd.Edge):
        edges = [edges]
    if not edges or not all(isinstance(e, bd.Edge) for e in edges):
        raise ValueError('Finishing requires exact traced edge selections.')
    return 'solid.' + kind, {'edges': [list(e.position_at(0.5)) for e in edges], 'tangent_chain': False, 'body': 'Part', 'name': feature.get('named') or feature['kind']}


def face_selection(shape, picks):
    """Resolve geometric picks to current source topology, never native indices."""
    import build123d as bd
    from cad.edit.commands import Topology
    topology = Topology(shape, 'face')
    selected, faces = [], []
    for pick in picks:
        point = pick.get('point') if isinstance(pick, dict) else pick
        normal = pick.get('normal') if isinstance(pick, dict) else None
        if not isinstance(point, list) or len(point) != 3 or not all(math.isfinite(float(v)) for v in point):
            raise ValueError('Face selection requires a finite exact point.')
        at = bd.Vector(*map(float, point))
        hits = []
        for index in range(1, len(topology)+1):
            face = topology.item(index)
            if face.distance_to(at) > 1e-6:
                continue
            if normal is not None:
                if len(normal) != 3:
                    raise ValueError('Face normal must have three coordinates.')
                n = bd.Vector(*map(float, normal))
                if not all(math.isfinite(v) for v in n) or n.length < 1e-9:
                    raise ValueError('Face normal must be finite and nonzero.')
                if face.normal_at(at).dot(n.normalized()) < 1-1e-6:
                    continue
            hits.append(index)
        if len(hits) != 1:
            raise ValueError('Face pick does not identify one unambiguous source face.')
        index = hits[0]
        descriptor = {'selector': f'f{index}', **topology.describe(index)}
        if descriptor not in selected:
            selected.append(descriptor)
            faces.append(topology.item(index))
    if not selected:
        raise ValueError('Select at least one face.')
    return selected, faces


def delete_face_command(feature, shape, native_document, native_export):
    """Accept healing only when native and source OCCT results agree exactly."""
    import json
    import tempfile
    from pathlib import Path
    import build123d as bd
    from cad.direct import delete_faces
    allowed = {'id', 'name', 'type', 'faces', 'body', 'heal', 'grow', 'suppressed', 'face_names'}
    if set(feature)-allowed or feature.get('suppressed') or not feature.get('heal', True):
        raise ValueError('Only healed solid Delete Face operations round-trip.')
    if feature.get('body') not in (None, 'Part') or len(shape.solids()) != 1:
        raise ValueError('Delete Face currently requires one source body named Part.')
    selection, faces = face_selection(shape, feature.get('faces', []))
    candidate = delete_faces(shape, faces)
    with tempfile.TemporaryDirectory(prefix='studio-delete-face-') as folder:
        root = Path(folder)
        document, output = root/'native.json', root/'native.step'
        document.write_text(json.dumps(native_document) if not isinstance(native_document, str) else native_document)
        native_export(document, output)
        native = bd.import_step(output)
    drift = (native-candidate).volume + (candidate-native).volume
    if not math.isfinite(drift) or drift > 1e-6 or len(native.solids()) != len(candidate.solids()):
        raise ValueError('Native Delete Face healing differs from the source operation; source was not changed.')
    return {'command': 'delete_face', 'inputs': {}, 'selection': selection}


def delete_face_projection(feature, row, steps):
    import build123d as bd
    operations = [steps[i] for i in row['steps'] if steps[i]['op'] == 'delete_faces']
    if len(operations) != 1:
        raise ValueError('Delete Face must map to one executed source operation.')
    faces = dict(operations[0]['args']).get('faces')
    if isinstance(faces, bd.Face):
        faces = [faces]
    if not faces or not all(isinstance(face, bd.Face) for face in faces):
        raise ValueError('Delete Face needs exact traced source faces.')
    return 'face.delete', {'faces': [face_pick(face)['point'] for face in faces],
                           'body': 'Part', 'grow': False, 'name': feature.get('named') or 'Delete Face'}


def pulled_face_projection(feature, row, steps):
    import build123d as bd
    operations = [steps[i] for i in row['steps'] if steps[i]['op'] == 'offset_faces']
    if len(operations) != 1:
        raise ValueError('Offset Face must map to one executed source operation.')
    args = dict(operations[0]['args'])
    faces = args.get('faces')
    faces = [faces] if isinstance(faces, bd.Face) else list(faces or [])
    if len(faces) != 1 or not isinstance(faces[0], bd.Face) or faces[0].geom_type != bd.GeomType.PLANE:
        raise ValueError('SolidCraft repeats one flat face at a time.')
    distance = float(args['distance'])
    return 'solid.extrude', {'face': face_pick(faces[0])['point'], 'face_body': 'Part', 'distance': abs(distance),
                             'direction': 'positive' if distance > 0 else 'negative',
                             'operation': 'join' if distance > 0 else 'cut', 'targets': ['Part'],
                             'name': feature.get('named') or 'Offset Face'}


def face_pick(face):
    """Find a trimmed-face surface point rather than its off-surface mass center."""
    for u, v in ((.5,.5),(.33,.33),(.67,.67),(.25,.75),(.75,.25),(.1,.5),(.9,.5),(.5,.1),(.5,.9)):
        point = face.position_at(u, v)
        if face.distance_to(point) <= 1e-7:
            return {'point': list(point), 'normal': list(face.normal_at(point))}
    raise ValueError('No reliable interior source face point is available.')


def edge_selection(shape, picks):
    """Resolve points on edges to current source edges; a point at a corner names no single edge."""
    import build123d as bd
    from cad.edit.commands import Topology
    topology = Topology(shape, 'edge')
    selected, edges = [], []
    for pick in picks:
        point = pick.get('point')
        if not isinstance(point, list) or len(point) != 3 or not all(math.isfinite(float(v)) for v in point):
            raise ValueError('Edge selection requires a finite exact point.')
        at = bd.Vector(*map(float, point))
        near = [(topology.item(i).distance_to(at), i) for i in range(1, len(topology)+1)]
        hits = [i for distance, i in near if distance <= 1e-5]
        if len(hits) > 1 and pick.get('length') is not None:
            hits = [i for i in hits if abs(topology.item(i).length-float(pick['length'])) <= 1e-4]
        if len(hits) != 1:
            raise ValueError('Edge pick does not identify one unambiguous source edge.')
        descriptor = {'selector': f'e{hits[0]}', **topology.describe(hits[0])}
        if descriptor not in selected:
            selected.append(descriptor)
            edges.append(topology.item(hits[0]))
    return selected, edges


def edge_pick(edge):
    return {'type': 'edge', 'point': list(edge.position_at(0.5))}


def map_selection(document, trace, picks=None, selectors=None):
    from studio_solidcraft_changes import source_shape
    from cad.edit.commands import Topology
    shape = source_shape(trace, document)
    selection, mapped = [], []
    if picks is not None:
        for pick in picks:
            edge = isinstance(pick, dict) and pick.get('type') == 'edge'
            found, items = (edge_selection if edge else face_selection)(shape, [pick])
            for descriptor, item in zip(found, items):
                if descriptor not in selection:
                    selection.append(descriptor)
                    mapped.append(edge_pick(item) if edge else {'type': 'face', **face_pick(item)})
    else:
        topologies = {}
        for selector in selectors or []:
            kind = {'f': 'face', 'e': 'edge'}.get(selector[:1]) if isinstance(selector, str) else None
            if kind is None or not selector[1:].isdigit():
                raise ValueError('Expected current source face or edge selectors.')
            topology = topologies.setdefault(kind, Topology(shape, kind))
            index = int(selector[1:])
            if not 1 <= index <= len(topology):
                raise ValueError(f'Source {kind} selector is no longer present.')
            item = topology.item(index)
            selection.append({'selector': selector, **topology.describe(index)})
            mapped.append(edge_pick(item) if kind == 'edge' else {'type': 'face', **face_pick(item)})
    return {'document': document, 'files': trace['files'], 'selection': selection, 'picks': mapped}
