"""Bounded semantic planar attachments; no numeric native face ordinals."""
import re


def attachment(trace, mapping, known, origin):
    from studio_solidcraft_assembly import source_graph
    import build123d as bd
    snap = origin['snap']
    match = re.fullmatch(r'F(\d+):(.+)', snap.get('face', ''))
    if snap['type'] != 'face_center' or not match or not isinstance(snap.get('x'), list):
        raise ValueError('This mate needs a named planar face and explicit direction; other attachment types are not mapped yet.')
    feature = mapping['features'].get(match[1])
    instance = known[str(origin['occurrence'])]
    if not feature or feature.get('component') != instance['component']:
        raise ValueError('Mate face has no unique source-feature provenance.')
    _, _, _, instances, state = source_graph(trace)
    index = next(i for i, item in enumerate(instances) if item['variable'] == instance['variable'])
    shape = state['shape'].children[index]
    shape = shape.moved(shape.location.inverse())
    point = bd.Vertex(*snap['pick'])
    faces = [f for f in shape.faces() if f.geom_type == bd.GeomType.PLANE and f.distance_to(point) < 1e-5]
    if len(faces) != 1:
        raise ValueError('Mate face pick is ambiguous or differs from the source geometry.')
    normal = list(faces[0].normal_at())
    parallel = [f for f in shape.faces() if f.geom_type == bd.GeomType.PLANE and sum((a-b)**2 for a,b in zip(f.normal_at(),normal)) < 1e-10]
    if len(parallel) != 1:
        raise ValueError('Mate planar selector is ambiguous; multiple faces have this orientation.')
    return {'part': instance['variable'], 'face': {'normal': normal, 'x': snap['x'],
            'feature': {k: feature[k] for k in ('file','line','kind','component')}, 'role': match[2]}}


def native_attachment(value, bindings, occurrence):
    descriptor = value['face']
    matches = [ident for ident, item in bindings['features'].items()
               if all(item.get(k) == v for k,v in descriptor['feature'].items())]
    if len(matches) != 1:
        raise ValueError('Mate source feature changed; its native face identity is no longer unique.')
    return {'occurrence': occurrence, 'face': 'F'+matches[0]+':'+descriptor['role'], 'x': descriptor['x']}


SOURCE_FACE_HELPER = '''    def attachment(value):
        if 'face' not in value:
            return frame(value['frame'])
        descriptor = value['face']
        shape = parts[value['part']]
        local = shape.moved(shape.location.inverse())
        faces = [f for f in local.faces() if f.geom_type == _bd.GeomType.PLANE and
                 sum((a-b)**2 for a,b in zip(f.normal_at(), descriptor['normal'])) < 1e-10]
        if len(faces) != 1:
            raise ValueError('Assembly planar attachment is no longer unique.')
        face = faces[0]
        return _bd.Plane(origin=face.center(_bd.CenterOf.MASS), x_dir=descriptor['x'], z_dir=face.normal_at()).location
'''
