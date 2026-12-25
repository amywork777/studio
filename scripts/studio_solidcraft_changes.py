"""Translate a complete native proposal into one hash-checked edit-service operation.

No source writes occur here. Unsupported changes are refused without modifying the preview.
"""
import copy
import json
import math
from pathlib import Path


def number(value):
    try:
        result = float(value)
    except (ValueError, TypeError):
        raise ValueError("Only finite numeric native edits round-trip yet.") from None
    if not math.isfinite(result):
        raise ValueError("Only finite numeric native edits round-trip yet.")
    return result


def plain(value):
    try:
        return math.isfinite(float(value))
    except (ValueError, TypeError):
        return False


def semantic(document):
    result = copy.deepcopy(document)
    # Undo/delete can leave diagnostic labels and allocator reservations for removed entities.
    # Live body names and feature dependencies stay in the features being compared.
    for key in ('visibility', 'camera', 'view', 'selected', 'next_id', 'name', 'drawings',
                'next_component_color_index', 'deleted_feature_names', 'reserved_body_names'):
        result.pop(key, None)
    for feature in result.get('features', []):
        # A feature's dialog notes the body name it already had.
        if feature.get('requested_body_names') == feature.get('body_names'):
            feature.pop('requested_body_names', None)
        sketch = feature.get('sketch') if feature.get('type') == 'sketch' else None
        if isinstance(sketch, dict) and isinstance(sketch.get('view'), dict):
            # Palette display options are session presentation; 3D sketch mode is
            # retained because it changes what geometry the editor can create.
            three_d = sketch['view'].get('three_d', False)
            sketch.pop('view')
            if three_d:
                sketch['view'] = {'three_d': True}
    if isinstance(result.get('kernel'), dict):
        result['kernel'].pop('names', None)
    return result


def equivalent(a, b):
    if isinstance(a, bool) or isinstance(b, bool):
        return type(a) is type(b) and a == b
    if isinstance(a, (float, int)) and isinstance(b, (float, int)):
        return math.isclose(a, b, rel_tol=1e-9, abs_tol=1e-8)
    if isinstance(a, dict) and isinstance(b, dict):
        return a.keys() == b.keys() and all(equivalent(a[k], b[k]) for k in a)
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(equivalent(x, y) for x, y in zip(a, b))
    return a == b


def classify(trace, before, after, bindings=None, document=None, mapping=None, replay=None, native_export=None, native_bindings=None):
    old = json.loads(before) if isinstance(before, str) else before
    new = json.loads(after) if isinstance(after, str) else after
    bindings = bindings or mapping or {}
    a, b = semantic(old), semantic(new)
    if a == b:
        return {'unchanged': True}
    original = {p['name']: p for p in a.get('params', [])}
    changed = [p for p in b.get('params', []) if p['name'] in original and p != original[p['name']]]
    if len(changed) == 1:
        p = changed[0]
        target = bindings.get('parameters', {}).get(p['name'])
        if target:
            candidate = copy.deepcopy(b)
            candidate['params'] = [original[p['name']] if q['name'] == p['name'] else q for q in candidate['params']]
            valid = candidate == a
            if not valid and replay is not None:
                # Recompute all solved coordinates from the one claimed parameter mutation;
                # never discard point changes that could actually be a simultaneous drag.
                expected = replay(old, p['name'], p['expr'])
                valid = equivalent(semantic(expected), b)
            if valid:
                value = number(p['expr']) * target.get('scale', 1)
                operation = {k: target[k] for k in ('literal', 'dimension', 'input') if k in target}
                if len(operation) != 1:
                    raise ValueError('Native dimension has no unique source binding.')
                source = next((item for item in trace.get('params', []) if item.get('id') == target.get('literal')), None)
                label = source.get('name', p['name']) if source else p['name']
                previous = source.get('text', source.get('value')) if source else original[p['name']]['expr']
                return {'change': {**operation, 'text': str(value)}, 'note': f"Changed {label} from {previous} to {value:g} in SolidCraft."}
        resized = None if target else drilled_size(trace, a, b, bindings, p, original[p['name']])
        if resized:
            return resized
    if len(changed) > 1 and document is not None and replay is not None:
        targets = [bindings.get('parameters', {}).get(p['name'], {}) for p in changed]
        if all(target.get('literal') and not (target.get('row') or target.get('input')) for target in targets):
            values = {p['name']: p['expr'] for p in changed}
            expected = replay(old, values)
            if equivalent(semantic(expected), b):
                return literal_proposal(trace, document, changed, targets)
    from studio_solidcraft_assembly import classify as classify_assembly
    assembly = classify_assembly(trace, a, b, bindings)
    if assembly is not None:
        return assembly
    from studio_solidcraft_history_writeback import classify_history
    history = classify_history(trace, a, b, bindings)
    if history is not None:
        if document is None or native_export is None or native_bindings is None:
            raise ValueError('Native history requires source and geometry validation.')
        from studio_solidcraft_history_writeback import history_proposal
        return history_proposal(trace, old, new, bindings, document, native_export, history, native_bindings)
    previous = a.get('features', [])
    following = b.get('features', [])
    added = following[len(previous):]
    if len(previous) == len(following):
        differing = [(left, right) for left, right in zip(previous, following) if not equivalent(left, right)]
        if len(differing) == 1:
            left, right = differing[0]
            binding = bindings.get('features', {}).get(str(left.get('id')))
            if binding and left.get('type') in ('fillet', 'chamfer') and right.get('type') == left.get('type'):
                field = 'radius' if left['type'] == 'fillet' else 'distance'
                candidate = copy.deepcopy(b)
                candidate['features'][previous.index(left)][field] = left.get(field)
                if equivalent(candidate, a):
                    value = number(right[field])
                    if value <= 0:
                        raise ValueError('Finishing size must be positive.')
                    source_feature = next((f for f in trace.get('features', []) if f['key'] == binding['key']), None)
                    if source_feature is None:
                        raise ValueError('The finishing source feature changed.')
                    inputs = {**source_feature.get('edit', {}).get('values', {}), field: str(value)}
                    return {'change': {'command': {'command': left['type'], 'replace': {'row': binding['key']}, 'inputs': inputs}}, 'note': f"Changed {left['type']} {field} to {value:g}."}
            if binding and left.get('type') == 'extrude' and right.get('type') == 'extrude':
                candidate = copy.deepcopy(b)
                index = previous.index(left)
                replacement = candidate['features'][index]
                replacement.setdefault('extent', {})['distance'] = left.get('extent', {}).get('distance')
                if equivalent(candidate, a):
                    distance = number(right.get('extent', {}).get('distance'))
                    sign = -1 if right.get('extent', {}).get('direction') == 'negative' else 1
                    named = not plain(left.get('extent', {}).get('distance'))
                    # Other features read a named size too, and only the script gives them its new value.
                    return {'change': {'input': {'row': binding['key'], 'index': 0}, 'text': str(sign * distance)},
                            'note': f"Changed the distance of {left.get('name') or 'an extrusion'} to {distance:g}.",
                            **({'rebuild': True} if named else {})}
    pulled = pulled_face(previous, following, a, b)
    if pulled is not None:
        if document is None or native_export is None:
            raise ValueError('Pulling a face requires source and geometry validation.')
        return {'change': {'command': pulled_face_command(*pulled, source_shape(trace, document), new, native_export)},
                'note': 'Moved a face in the script.'}
    if following[:len(previous)] == previous and added and added[0].get('type') == 'sketch':
        from studio_solidcraft_sketch_writeback import proposal
        candidate = copy.deepcopy(b)
        candidate['features'] = previous
        existing = {p['name'] for p in a.get('params', [])}
        owned = {name for f in added for name in f.get('param_names', [])}
        owned.update(c['param'] for c in added[0].get('sketch', {}).get('constraints', []) if c.get('param'))
        if any(p['name'] not in existing | owned for p in b.get('params', [])):
            raise ValueError('The new sketch changes unrelated parameters.')
        candidate['params'] = [p for p in candidate.get('params', []) if p['name'] in existing]
        if candidate != a:
            raise ValueError('The new sketch changes unrelated native state.')
        operation = proposal(trace, document, added, {p['name']: p['expr'] for p in b.get('params', [])},
                             native=(lambda: native_solid(new, native_export)) if native_export else None)
        return {'change': operation, 'note': 'Added a native sketch and its supported feature to the script.'}
    if following[:len(previous)] == previous and len(added) == 1:
        feature = added[0]
        candidate = copy.deepcopy(b)
        candidate['features'] = previous
        # Feature creation allocates its own model parameters and body name reservations.
        names = set(feature.get('param_names', []))
        candidate['params'] = [p for p in candidate.get('params', []) if p['name'] not in names]
        if candidate != a:
            raise ValueError('The native edit changes more than one feature; atomic write-back is not supported yet.')
        if feature.get('type') in ('extrude', 'revolve'):
            from studio_solidcraft_sketch_writeback import proposal
            sketch = next((f for f in previous if f.get('id') == feature.get('sketch') and f.get('type') == 'sketch'), None)
            mapped = bindings.get('features', {}).get(str(feature.get('sketch')))
            if sketch is None or not mapped or mapped.get('kind') != 'Sketch':
                raise ValueError('The feature sketch has no source mapping.')
            operation = proposal(trace, document, [sketch, feature], {p['name']: p['expr'] for p in b.get('params', [])}, existing_sketch=mapped,
                                 native=(lambda: native_solid(new, native_export)) if native_export else None)
            return {'change': operation, 'note': f"Added a native {feature['type']} from its source sketch."}
        if feature.get('type') == 'pattern':
            from studio_solidcraft_history_writeback import pattern_command
            return {'change': {'command': pattern_command(feature, bindings, trace)}, 'note': 'Added a native pattern to the script.'}
        if feature.get('type') in ('fillet', 'chamfer'):
            from studio_solidcraft_finishing import finishing_command
            shape = source_shape(trace, document)
            return {'change': {'command': finishing_command(feature, shape)}, 'note': f"Added a native {feature['type']} to the script."}
        if feature.get('type') == 'delete_face':
            from studio_solidcraft_finishing import delete_face_command
            shape = source_shape(trace, document)
            return {'change': {'command': delete_face_command(feature, shape, new, native_export)}, 'note': 'Deleted native faces and healed the source solid.'}
        if feature.get('type') == 'hole':
            shape = source_shape(trace, document)
            return {'change': {'command': hole_command(feature, shape)}, 'note': 'Added a native hole to the script.'}
        raise ValueError(f"Native {feature.get('type', 'unknown')} creation does not round-trip yet.")
    raise ValueError('This native structural or multi-dimension edit does not round-trip yet.')


def literal_proposal(trace, document, changed, targets):
    """Save a native Parameters dialog's batch as one validated source change."""
    from cad.edit import commands, service, tracer
    source_shape(trace, document)
    script = service.script_for(document).resolve()
    original = script.read_text()
    lines = original.splitlines(keepends=True)
    literals = []
    seen = set()
    notes = []
    for parameter, target in zip(changed, targets):
        key = target['literal']
        literal = tracer.LITERALS.get(key)
        if key in seen or not literal or Path(literal['path']).resolve() != script:
            raise ValueError('A batch needs distinct inputs in the same model script.')
        seen.add(key)
        value = number(parameter['expr']) * target.get('scale', 1)
        literals.append((literal, tracer.literal_text(value, literal['text'])))
        notes.append(f"{parameter['name']} to {value:g}")
    for literal, text in sorted(literals, key=lambda item: (item[0]['line'], item[0]['col']), reverse=True):
        row = literal['line'] - 1
        raw = lines[row].encode()
        start, end = literal['col'], literal['end']
        if raw[start:end].decode() != literal['text']:
            raise ValueError('A source input changed while preparing the native edit.')
        lines[row] = (raw[:start] + text.encode() + raw[end:]).decode()
    rel = script.relative_to(service.project_root(script)).as_posix()
    return {'change': {'native_splice': {'file': rel, 'hunks': commands.hunks(original, ''.join(lines))}},
            'note': f"Changed {', '.join(notes)} in SolidCraft."}


def source_shape(trace, document):
    from cad.edit import tracer, service
    script = service.script_for(document)
    if script is None:
        raise ValueError('The part has no source script.')
    script = script.resolve()
    root = service.project_root(script)
    for relative, digest in trace.get('files', {}).items():
        if service._hash_inside(root, relative) != digest:
            raise ValueError('The script changed. Reload before editing.')
    result = tracer.trace({'script': str(script), 'root': str(root), 'mesh': False, 'document': trace.get('document')})
    if not result.get('ok'):
        raise ValueError(result.get('error', 'The source cannot be evaluated.'))
    if result.get('files') != trace.get('files') or any(service._hash_inside(root, name) != digest for name, digest in trace.get('files', {}).items()):
        raise ValueError('The source changed while resolving native geometry.')
    return tracer.STATE[str(script)]['shape']


def drilled_size(trace, a, b, bindings, parameter, previous):
    """A drill's point follows its diameter and depth, so the script's whole hole is written again."""
    for feature in b.get('features', []):
        if feature.get('type') != 'hole':
            continue
        field = next((key for key in ('diameter', 'depth') if feature.get(key) == parameter['name']), None)
        row = bindings.get('features', {}).get(str(feature.get('id')))
        source = row and next((f for f in trace.get('features', []) if f['key'] == row['key']), None)
        values = (source or {}).get('edit', {}).get('values', {})
        if field is None or values.get('type') != 'drilled':
            continue
        candidate = {**b, 'params': [previous if p['name'] == parameter['name'] else p for p in b['params']]}
        if not equivalent(candidate, a):
            return None
        value = number(parameter['expr'])
        if value <= 0:
            raise ValueError('A hole size must be positive.')
        return {'change': {'command': {'command': 'hole', 'replace': {'row': row['key']}, 'inputs': {**values, field: str(value)}}},
                'note': f'Changed hole {field} to {value:g}.'}
    return None


def pulled_face(previous, following, a, b):
    """The outline SolidCraft draws from a face and the extrude of it, when an edit is only that."""
    if following[:len(previous)] != previous or len(following) != len(previous) + 2:
        return None
    sketch, extrude = following[-2:]
    if (sketch.get('type'), extrude.get('type')) != ('sketch', 'extrude') or extrude.get('sketch') != sketch.get('id'):
        return None
    if (extrude.get('profiles') or {}).get('type') != 'linked_faces':
        return None
    names = {name for f in (sketch, extrude) for name in f.get('param_names', [])}
    candidate = {**b, 'features': previous, 'params': [p for p in b.get('params', []) if p['name'] not in names]}
    if candidate != a:
        raise ValueError('The native edit changes more than one feature; atomic write-back is not supported yet.')
    return sketch, extrude


def native_solid(native_document, native_export):
    """The solid SolidCraft itself makes of a design."""
    import tempfile
    import build123d as bd
    with tempfile.TemporaryDirectory(prefix='studio-native-solid-') as folder:
        document, output = Path(folder) / 'native.json', Path(folder) / 'native.step'
        design = copy.deepcopy(native_document)
        # A face plane also names the feature its face came from, and SolidCraft loses that name on
        # reading a design back. The plane's own frame is exact for the design as it stands.
        for feature in design.get('features', []):
            if isinstance(feature.get('plane'), dict):
                feature['plane'].pop('anchor', None)
        document.write_text(json.dumps(design))
        native_export(document, output)
        return bd.import_step(output)


def pulled_face_command(sketch, extrude, shape, native_document, native_export):
    """Offset the source face, accepted only when it makes exactly the solid SolidCraft made."""
    import build123d as bd
    from cad.direct import offset_faces
    from studio_solidcraft_finishing import face_selection
    extent = extrude.get('extent', {})
    allowed = {'id', 'name', 'type', 'sketch', 'extent', 'operation', 'profiles', 'participants', 'targets',
               'body_names', 'requested_body_names', 'param_names', 'suppressed'}
    if set(extrude) - allowed or extrude.get('suppressed') or set(extent) - {'distance', 'direction', 'convention'}:
        raise ValueError('Only a face pulled out or pushed in by a distance round-trips yet.')
    if any(extrude.get(field, []) not in ([], ['Part']) for field in ('targets', 'participants')):
        raise ValueError('A pulled face must stay on the single source body.')
    links = [link for link in sketch['sketch'].get('links', []) if link.get('id') in extrude['profiles'].get('links', [])]
    plane = sketch['plane']
    if len(links) != 1 or (links[0].get('source') or {}).get('type') != 'face' or plane.get('type') != 'face':
        raise ValueError('Only one flat face can be pulled at a time.')
    outward = (extrude.get('operation'), extent.get('direction', 'positive')) == ('join', 'positive')
    if not outward and (extrude.get('operation'), extent.get('direction')) != ('cut', 'negative'):
        raise ValueError('Only adding to a face or cutting into it round-trips yet.')
    x, y = (bd.Vector(*plane['plane'][key]) for key in ('x_dir', 'y_dir'))
    distance = number(extent['distance'])
    if distance <= 0:
        raise ValueError('A face moves by a positive distance.')
    selection, faces = face_selection(shape, [{'point': links[0]['source']['at'], 'normal': list(x.cross(y))}])
    candidate = offset_faces(shape, faces, distance if outward else -distance)
    native = native_solid(native_document, native_export)
    drift = (native - candidate).volume + (candidate - native).volume
    if not math.isfinite(drift) or drift > 1e-6 * max(1, candidate.volume):
        raise ValueError('Moving this face changes its neighbours, so the script cannot repeat it as one step yet.')
    return {'command': 'offset_face', 'inputs': {'distance': str(distance), **({} if outward else {'reverse': True})},
            'selection': selection}


def across_face(face, point, direction):
    """How far across a curved face a point is each way, from 0 to 1, where a hole along `direction` goes square into it."""
    from OCP.BRep import BRep_Tool
    from OCP.BRepTools import BRepTools
    from OCP.GeomAPI import GeomAPI_ProjectPointOnSurf
    import build123d as bd
    low_u, high_u, low_v, high_v = BRepTools.UVBounds_s(face.wrapped)
    nearest = GeomAPI_ProjectPointOnSurf(point.to_pnt(), BRep_Tool.Surface_s(face.wrapped), low_u, high_u, low_v, high_v)
    if not nearest.NbPoints():
        return None
    u, v = nearest.LowerDistanceParameters()
    place = tuple(round(min(1, max(0, value)), 9) for value in ((u - low_u) / (high_u - low_u), (v - low_v) / (high_v - low_v)))
    plane = bd.Plane(face.location_at(*place))
    if (plane.origin - point).length > 1e-5 or plane.z_dir.dot(direction) > -0.999999:
        return None
    return tuple(str(value) for value in place)


def hole_command(feature, shape):
    import build123d as bd
    from cad.edit.commands import Topology
    made = feature.get('hole', {'type': 'simple'})
    drilled = made.get('type') == 'drilled' and set(made) == {'type', 'tip_angle'}
    if not (drilled or made == {'type': 'simple'}) or any(feature.get(k) for k in ('points', 'thread', 'modeled', 'to', 'from_position', 'position_in_component')):
        raise ValueError('Only a plain hole on a planar face round-trips; threaded, counterbored, countersunk, sketch-driven and off-face holes do not yet.')
    position = feature.get('at') or feature.get('position')
    if isinstance(position, dict):
        position = position.get('pick')
    if not isinstance(position, list) or len(position) != 3:
        raise ValueError('The native hole has no exact position.')
    point = bd.Vector(*map(number, position))
    direction = bd.Vector(*map(number, feature['direction'])).normalized()
    topology = Topology(shape, 'face')
    candidates = []
    for i in range(1, len(topology) + 1):
        face = topology.item(i)
        if topology.describe(i)['type'] != 'plane' or face.distance_to(point) > 1e-5:
            continue
        if face.normal_at().dot(direction) < -0.999999:
            candidates.append(i)
    across = None
    if not candidates:
        curved = [(i, across_face(topology.item(i), point, direction)) for i in range(1, len(topology) + 1)
                  if topology.describe(i)['type'] != 'plane' and topology.item(i).distance_to(point) <= 1e-5]
        candidates = [i for i, place in curved if place]
        across = next((place for _, place in curved if place), None)
    if len(candidates) != 1:
        raise ValueError('The hole must go square into one face of the part.')
    i = candidates[0]
    inputs = {'diameter': str(number(feature['diameter'])), 'depth': 'through' if feature.get('depth') is None else str(number(feature['depth']))}
    if across:
        inputs.update(zip(('u', 'v'), across))
    else:
        offset = point - bd.Plane(topology.item(i)).origin
        inputs.update({axis: str(value) for axis, value in zip(('x', 'y', 'z'), (offset.X, offset.Y, offset.Z))})
    if drilled and inputs['depth'] != 'through':
        radius, angle = number(feature['diameter']) / 2, number(made['tip_angle'])
        if not 0 < angle < 180:
            raise ValueError('A drill point angle is between 0 and 180 degrees.')
        end = bd.Plane(origin=point + direction * number(feature['depth']), z_dir=-direction)
        tip = end * bd.Cone(0, radius, radius / math.tan(math.radians(angle) / 2), align=(bd.Align.CENTER, bd.Align.CENTER, bd.Align.MAX))
        # A drill that comes out the far side leaves no point in the part, so the script stays plain.
        if sum(solid.volume for solid in (shape & tip).solids()) > 1e-6:
            inputs.update(type='drilled', tip_angle=str(angle))
    return {'command': 'hole', 'inputs': inputs, 'selection': [{'selector': f'f{i}', **topology.describe(i)}]}
