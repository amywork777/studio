"""Translate a complete native proposal into one hash-checked edit-service operation.

No source writes occur here. Unsupported changes are refused without modifying the preview.
"""
import copy
import json
import math


def number(value):
    try:
        result = float(value)
    except (ValueError, TypeError):
        raise ValueError("Only finite numeric native edits round-trip yet.") from None
    if not math.isfinite(result):
        raise ValueError("Only finite numeric native edits round-trip yet.")
    return result


def semantic(document):
    result = copy.deepcopy(document)
    for key in ('visibility', 'camera', 'view', 'selected', 'next_id', 'name'):
        result.pop(key, None)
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


def classify(trace, before, after, bindings=None, document=None, mapping=None, replay=None):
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
    previous = a.get('features', [])
    following = b.get('features', [])
    added = following[len(previous):]
    if len(previous) == len(following):
        differing = [(left, right) for left, right in zip(previous, following) if left != right]
        if len(differing) == 1:
            left, right = differing[0]
            binding = bindings.get('features', {}).get(str(left.get('id')))
            if binding and left.get('type') == 'extrude' and right.get('type') == 'extrude':
                candidate = copy.deepcopy(b)
                index = previous.index(left)
                replacement = candidate['features'][index]
                replacement.setdefault('extent', {})['distance'] = left.get('extent', {}).get('distance')
                if candidate == a:
                    distance = number(right.get('extent', {}).get('distance'))
                    sign = -1 if right.get('extent', {}).get('direction') == 'negative' else 1
                    return {'change': {'input': {'row': binding['key'], 'index': 0}, 'text': str(sign * distance)}}
    if following[:len(previous)] == previous and len(added) == 1:
        feature = added[0]
        candidate = copy.deepcopy(b)
        candidate['features'] = previous
        # Feature creation allocates its own model parameters and body name reservations.
        names = set(feature.get('param_names', []))
        candidate['params'] = [p for p in candidate.get('params', []) if p['name'] not in names]
        if candidate != a:
            raise ValueError('The native edit changes more than one feature; atomic write-back is not supported yet.')
        if feature.get('type') == 'hole':
            shape = source_shape(trace, document)
            return {'change': {'command': hole_command(feature, shape)}, 'note': 'Added a native hole to the script.'}
        raise ValueError(f"Native {feature.get('type', 'unknown')} creation does not round-trip yet.")
    raise ValueError('This native structural or multi-dimension edit does not round-trip yet.')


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
    result = tracer.trace({'script': str(script), 'root': str(root), 'mesh': False})
    if not result.get('ok'):
        raise ValueError(result.get('error', 'The source cannot be evaluated.'))
    return tracer.STATE[str(script)]['shape']


def hole_command(feature, shape):
    import build123d as bd
    from cad.edit.commands import Topology
    if feature.get('hole', {'type': 'simple'}) != {'type': 'simple'} or any(feature.get(k) for k in ('points', 'thread', 'modeled', 'to', 'from_position', 'position_in_component')):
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
    if len(candidates) != 1:
        raise ValueError('The hole must select one unambiguous planar source face.')
    i = candidates[0]
    offset = point - bd.Plane(topology.item(i)).origin
    inputs = {'diameter': str(number(feature['diameter'])), 'depth': 'through' if feature.get('depth') is None else str(number(feature['depth']))}
    inputs.update({axis: str(value) for axis, value in zip(('x', 'y', 'z'), (offset.X, offset.Y, offset.Z))})
    return {'command': 'hole', 'inputs': inputs, 'selection': [{'selector': f'f{i}', **topology.describe(i)}]}
