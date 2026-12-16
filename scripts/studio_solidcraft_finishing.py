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
