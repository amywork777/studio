"""What a built part says beyond its feature history: its exact solids, colours, joints, motion and requirements."""
import math
from pathlib import Path
import tempfile

IDENTITY = [[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0], [0.0, 0.0, 1.0, 0.0], [0.0, 0.0, 0.0, 1.0]]
JOINTS = {'revolute': 'revolute', 'prismatic': 'slider', 'cylindrical': 'cylindrical', 'spherical': 'ball'}
ANGLES = {'revolute': [0], 'cylindrical': [0]}
EASES = {'cubic': 'ease_in_out', 'linear': 'linear'}


def structure(document):
    import json
    from cad.engine import api
    ident = api._ask({'op': 'serve', 'path': document})['doc']
    return json.loads(api._ask({'op': 'read', 'route': f'/api/doc/{ident}', 'fresh': True})['body'])


def _rows(matrix):
    """The engine's column-major matrix as rows."""
    return [[matrix[column * 4 + row] for column in range(4)] for row in range(4)]


def _times(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)] for i in range(4)]


def _values(value):
    return [float(v) for v in value] if isinstance(value, (list, tuple)) else [float(value)]


def colour(value):
    """The colour Studio's own viewer paints, as a hex."""
    return '#' + ''.join(f'{round(255 * min(1.0, max(0.0, c))):02x}' for c in value[:3])


def _leaves(shape):
    children = list(getattr(shape, 'children', None) or [])
    return [leaf for child in children for leaf in _leaves(child)] if children else [shape]


def _step_text(shape):
    import build123d as bd
    with tempfile.TemporaryDirectory(prefix='studio-solid-') as folder:
        path = Path(folder) / 'solid.step'
        bd.export_step(shape, path)
        return path.read_text(encoding='utf-8')


def _in_place(shape):
    """The shape in its own coordinates, without where the assembly put it, or its names and colours."""
    import build123d as bd
    from OCP.TopLoc import TopLoc_Location
    return bd.Compound(shape.wrapped.Located(TopLoc_Location()))


def _parameters(trace):
    names = [p['name'] for p in trace['params']]
    if len(set(names)) != len(names):
        return [], {}
    return ([{'command': 'parameters.add', 'params': {'name': p['name'], 'expression': str(p['value']), 'unit': ''}} for p in trace['params']],
            {p['name']: {'literal': p['id']} for p in trace['params']})


def solid_projection(trace, shape, built, reason):
    """The part as its exact solid, for a script whose steps SolidCraft cannot repeat."""
    commands, parameters = _parameters(trace)
    bindings = {'parameters': parameters, 'features': {}, 'solid': {'reason': reason}}

    def imported(ident, solid, names, component=None):
        feature = {'id': ident, 'name': 'Built from script', 'type': 'import', 'file': 'part.step',
                   'step': _step_text(solid), 'body_names': names, 'suppressed': False}
        if component is not None:
            feature['component'] = component
        commands.append({'command': 'timeline.add', 'params': {'feature': feature}})

    def bodies(name, solid):
        count = max(1, len(solid.solids()))
        return [name if i == 0 else f'{name} {i + 1}' for i in range(count)]

    instances = built['instances']
    if len(instances) == 1 and not list(getattr(shape, 'children', None) or []):
        imported(1, shape, bodies('Part', shape))
        return {'commands': commands, 'bindings': bindings}

    leaves = _leaves(shape)
    if len(leaves) != len(instances):
        raise ValueError('The built parts do not match the script. Reload the part.')
    names = _unique([p['name'] or 'Part' for p in built['prototypes']])
    counts, components, occurrences = {}, {}, []
    next_id = 1
    for leaf, instance in zip(leaves, instances):
        name = names[instance['prototype']]
        counts[name] = counts.get(name, 0) + 1
        occurrence = f'{name}:{counts[name]}'
        commands.append({'command': 'component.activate', 'params': {'component': 'root'}})
        if name in components:
            commands.append({'command': 'occurrence.copy', 'params': {'component': name}})
            next_id += 1
        else:
            components[name] = next_id
            commands.append({'command': 'component.create', 'params': {'name': name, 'grounded': False}})
            solid = _in_place(leaf)
            imported(next_id + 2, solid, bodies(name, solid), next_id)
            next_id += 3
        commands.append({'command': 'occurrence.move', 'params': {
            'occurrence': occurrence, 'to_matrix': _rows(instance['matrix']), 'capture': False}})
        occurrences.append(occurrence)
    commands += _settle(occurrences[0])
    bindings['assembly'] = {'instances': {}, 'source': trace['script'], 'scripted': True}
    return {'commands': commands, 'bindings': bindings, 'occurrences': occurrences,
            'jointed': False}


def _settle(ground):
    return [{'command': 'component.activate', 'params': {'component': 'root'}},
            {'command': 'component.capture_position', 'params': {}},
            {'command': 'occurrence.ground', 'params': {'occurrence': ground, 'grounded': True}}]


def _unique(names):
    result = []
    for name in names:
        candidate, number = name, 2
        while candidate in result:
            candidate, number = f'{name} {number}', number + 1
        result.append(candidate)
    return result


def dressing(compiled, built):
    """What the feature history leaves out: colours, and the joints of a script that sets its own, or that they have none here."""
    occurrences = compiled.get('occurrences')
    if occurrences is None:
        return colour_commands(built), [], False
    if len(occurrences) != len(built['instances']):
        return [], [], bool((built.get('kinematics') or {}).get('pairs'))
    components = {instance['prototype']: name.rsplit(':', 1)[0] for instance, name in zip(built['instances'], occurrences)}
    colours = colour_commands(built, components)
    try:
        return colours, [] if compiled['jointed'] else joint_commands(built, occurrences), False
    except ValueError:
        return colours, [], True


def colour_commands(built, components=None):
    """Appearance for each part the script colours. `components` maps a prototype to its component."""
    commands = []
    for index, prototype in enumerate(built['prototypes']):
        if components is not None and index not in components:
            continue
        shown = {tuple(i['color'] or prototype['color'] or ()) for i in built['instances'] if i['prototype'] == index}
        if len(shown) != 1 or not (value := shown.pop()):
            continue
        target = {'bodies': ['Part']} if components is None else {'components': [components[index]]}
        params = {**target, 'color': colour(value)}
        if len(value) > 3 and value[3] < 1:
            params['opacity'] = value[3]
        commands.append({'command': 'appearance.assign', 'params': params})
    return commands


def _frame(matrix):
    return {'origin': [matrix[i][3] for i in range(3)], 'x': [matrix[i][0] for i in range(3)],
            'z': [matrix[i][2] for i in range(3)]}


def joint_commands(built, occurrences):
    """The script's own joints, at the pose it was built in, and its motions as motion studies."""
    kinematics = built.get('kinematics') or {}
    pairs = kinematics.get('pairs') or []
    if not pairs:
        return []
    links, as_built = kinematics['links'], kinematics.get('asBuilt') or {}
    commands = []
    for link in links:
        if len(link['instances']) > 1:
            commands.append({'command': 'joint.rigid_group', 'params': {
                'occurrences': [occurrences[i] for i in link['instances']]}})
    ground = links[kinematics.get('ground') or 0]['instances'][0]
    commands.append({'command': 'occurrence.ground', 'params': {'occurrence': occurrences[ground], 'grounded': True}})
    studied = {}
    for pair in pairs:
        kind = JOINTS.get(pair['type'])
        if kind is None:
            raise ValueError(f"The script's {pair['type']} joint has no SolidCraft joint.")
        world = [_times(_rows(links[link]['matrix']), _rows(frame)) for link, frame in zip(pair['links'], pair['frames'])]
        values = _values(as_built.get(pair['label'], [0.0] * len(pair['units'])))
        params = {'name': pair['label'], 'type': kind, 'flip': True, 'offset': 0}
        if kind == 'ball':
            # The script turns a ball about X, Y, Z and SolidCraft about Z, Y, Z, so it starts where it was built.
            world[0] = world[1]
        else:
            params['values'] = values
            params['limits'] = [list(limit) if limit and None not in limit else None for limit in pair.get('limits') or [None] * len(values)]
            studied[pair['label']] = values
        for side, link, frame in zip(('a', 'b'), pair['links'], world):
            params[side] = {'occurrence': occurrences[links[link]['instances'][0]], 'frame': _frame(frame)}
        commands.append({'command': 'joint.create', 'params': params})
    commands += _motion_commands(kinematics, studied)
    return commands


def motions(built, commands):
    """The script's motions as the play bar runs them, and the names of those SolidCraft has no study for."""
    authored = (built.get('kinematics') or {}).get('motions') or {}
    studies = {c['params']['name']: c['params']['steps'] for c in commands if c['command'] == 'motion.study'}
    return ([{'name': name, 'steps': studies[name], 'duration': motion['duration']} for name, motion in authored.items() if name in studies],
            [name for name in authored if name not in studies])


def _motion_commands(kinematics, studied):
    commands = []
    configurations = kinematics.get('configurations') or {}
    for name, motion in (kinematics.get('motions') or {}).items():
        keys, duration = motion.get('keys') or [], motion.get('duration') or 0
        if len(keys) < 2 or duration <= 0 or motion.get('ease', 'cubic') not in EASES:
            continue
        steps = max(100, min(2000, round(duration * 30)))
        poses = [configurations.get(key['configuration'], {}) if key.get('configuration') else key.get('values') or {} for key in keys]
        tracks = []
        for label, built in studied.items():
            for index in range(len(built)):
                points = [[round(key['t'] / duration * steps), _values(pose.get(label, built))[index]] for key, pose in zip(keys, poses)]
                if len({value for _, value in points}) < 2 or len({step for step, _ in points}) != len(points):
                    continue
                tracks.append({'joint': label, 'index': index, 'points': points,
                               'easings': [EASES[motion.get('ease', 'cubic')]] * (len(points) - 1)})
        if tracks:
            commands.append({'command': 'motion.study', 'params': {'name': name, 'steps': steps, 'keys': tracks}})
    return commands


def requirements(built, shape):
    """The script's toleranced dimensions, datums and frames, each with where its face is on the model."""
    items = built.get('pmi') or []
    if not items:
        return []
    from cad.edit.commands import Topology
    from studio_solidcraft_finishing import face_pick
    leaves = _leaves(shape)
    topologies = {}
    result = []
    for item in items:
        part = item.get('part')
        instance = next((i for i, each in enumerate(built['instances']) if each['prototype'] == part), None)
        if instance is None or instance >= len(leaves):
            continue
        ordinals = {name: int(ordinal) for ordinal, name in built['prototypes'][part]['faceNames'].items()}
        if part not in topologies:
            topologies[part] = Topology(_in_place(leaves[instance]), 'face')
        matrix = _rows(built['instances'][instance]['matrix'])
        points = []
        for ref in item.get('refs') or []:
            ordinal = ordinals.get(str(ref.get('ref') or '').rsplit('/', 1)[-1])
            if ordinal is None or ordinal > len(topologies[part]):
                continue
            pick = face_pick(topologies[part].item(ordinal))
            points.append({'point': [sum(matrix[i][j] * pick['point'][j] for j in range(3)) + matrix[i][3] for i in range(3)],
                           'normal': [sum(matrix[i][j] * pick['normal'][j] for j in range(3)) for i in range(3)]})
        if points and all(math.isfinite(v) for p in points for v in p['point']):
            result.append({**{k: v for k, v in item.items() if k not in ('refs', 'presentation')}, 'at': points})
    return result
