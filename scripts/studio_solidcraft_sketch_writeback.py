"""Readable source for a bounded native sketch and optional blind extrusion."""
import ast
import json
import math


def numeric(value, params):
    def visit(node, seen):
        if isinstance(node, ast.Constant) and type(node.value) in (int, float):
            return float(node.value)
        if isinstance(node, ast.Name) and node.id in params and node.id not in seen:
            return visit(ast.parse(str(params[node.id]), mode='eval').body, seen | {node.id})
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.USub, ast.UAdd)):
            return (-1 if isinstance(node.op, ast.USub) else 1) * visit(node.operand, seen)
        if isinstance(node, ast.BinOp) and isinstance(node.op, (ast.Add, ast.Sub, ast.Mult, ast.Div)):
            a, b = visit(node.left, seen), visit(node.right, seen)
            return {ast.Add: lambda: a+b, ast.Sub: lambda: a-b, ast.Mult: lambda: a*b, ast.Div: lambda: a/b}[type(node.op)]()
        raise ValueError('Only finite numeric sketch dimensions round-trip yet.')
    result = visit(ast.parse(str(value), mode='eval').body, set())
    if not math.isfinite(result):
        raise ValueError('Sketch dimensions must be finite.')
    return repr(result)


def plane_expression(value, params, source_names=()):
    """Preserve source-owned names; expand native aliases through a safe arithmetic AST."""
    def visit(node, seen):
        if isinstance(node, ast.Constant) and type(node.value) in (int,float):
            if not math.isfinite(node.value): raise ValueError('Nonfinite plane expression.')
            return node
        if isinstance(node, ast.Name):
            if node.id in source_names: return node
            if node.id in params and node.id not in seen:
                return visit(ast.parse(str(params[node.id]),mode='eval').body,seen|{node.id})
        if isinstance(node, ast.UnaryOp) and isinstance(node.op,(ast.USub,ast.UAdd)):
            return ast.UnaryOp(op=node.op,operand=visit(node.operand,seen))
        if isinstance(node, ast.BinOp) and isinstance(node.op,(ast.Add,ast.Sub,ast.Mult,ast.Div)):
            return ast.BinOp(left=visit(node.left,seen),op=node.op,right=visit(node.right,seen))
        raise ValueError('Plane expression must use source dimensions and arithmetic only.')
    return ast.unparse(visit(ast.parse(str(value),mode='eval').body,set()))


def plane_source(plane, params, source_names=()):
    """Exact frames; attachment-bearing references require source provenance."""
    kind = plane.get('type')
    frames = {'XY': ((1, 0, 0), (0, 0, 1)),
              'XZ': ((1, 0, 0), (0, 1, 0)),
              'YZ': ((0, 1, 0), (1, 0, 0))}
    if kind == 'origin' and plane.get('name') in frames and set(plane) <= {'type', 'name'}:
        x, z = frames[plane['name']]
        return f'native_bd.Plane(origin=(0, 0, 0), x_dir={x!r}, z_dir={z!r})'
    if kind == 'offset' and set(plane) <= {'type', 'base', 'distance'}:
        return f"({plane_source(plane['base'], params, source_names)}).offset({plane_expression(plane['distance'], params, source_names)})"
    if kind == 'custom' and set(plane) == {'type', 'plane'}:
        frame = plane['plane']
        if isinstance(frame, dict) and set(frame) == {'origin', 'x_dir', 'y_dir'}:
            return plane_source({'type': 'placed', **frame}, {})
    if kind == 'placed' and set(plane) <= {'type', 'origin', 'x_dir', 'y_dir'}:
        origin = tuple(plane_expression(v, params, source_names) for v in plane['origin'])
        x, y = [tuple(float(numeric(v, params)) for v in plane[k]) for k in ('x_dir', 'y_dir')]
        if len(origin) != 3 or len(x) != 3 or len(y) != 3:
            raise ValueError('Sketch plane vectors must have three coordinates.')
        if abs(sum(v*v for v in x)-1) > 1e-8 or abs(sum(v*v for v in y)-1) > 1e-8 or abs(sum(a*b for a,b in zip(x,y))) > 1e-8:
            raise ValueError('Sketch plane axes must be orthonormal.')
        z = (x[1]*y[2]-x[2]*y[1], x[2]*y[0]-x[0]*y[2], x[0]*y[1]-x[1]*y[0])
        return f'native_bd.Plane(origin=({", ".join(origin)}), x_dir={x!r}, z_dir={z!r})'
    raise ValueError('Sketch plane requires exact source provenance; supported fixed planes are origin planes, placed frames and their offsets.')


REFERENCES = ('a', 'b', 'c', 'l', 'p', 'q')
ON_POINTS = {'line': ('a', 'b'), 'circle': ('c',), 'arc': ('a', 'b', 'c')}


def drawn_by_hand(state):
    """The sketch without the outline SolidCraft copies from the face under it.

    What the person tied their own lines to stays, as construction."""
    copied = {link['id'] for link in state.get('links', []) if link.get('auto_face')}
    if not copied:
        return state
    points, curves, constraints = state['points'], state['curves'], state.get('constraints', [])
    on_points = {'coincident': ('p', 'q'), 'fix': ('p',), 'distance_x': ('p', 'q'), 'distance_y': ('p', 'q'), 'distance': ('p', 'q'),
                 'point_on_curve': ('p',)}
    tied = {c[key] for c in constraints for key in REFERENCES if key in c and key not in on_points.get(c['type'], ())}
    kept_curves = [i for i, c in enumerate(curves) if c.get('link') not in copied or i in tied]
    used = {curves[i][key] for i in kept_curves for key in ON_POINTS.get(curves[i]['type'], ())}
    used |= {c[key] for c in constraints for key in on_points.get(c['type'], ()) if key in c}
    kept_points = [i for i, p in enumerate(points) if p.get('link') not in copied or i in used]
    point, curve = ({old: new for new, old in enumerate(kept)} for kept in (kept_points, kept_curves))
    return {**state,
            'points': [points[i] for i in kept_points],
            'curves': [{**curves[i], **{key: point[curves[i][key]] for key in ON_POINTS.get(curves[i]['type'], ())},
                        **({'construction': True} if curves[i].get('link') in copied else {})} for i in kept_curves],
            'constraints': [{**c, **{key: (point if key in on_points.get(c['type'], ()) else curve)[c[key]]
                                     for key in REFERENCES if key in c}} for c in constraints]}


def whole_sketch(sketch, feature):
    """A feature of the profile a person picked, as one of the whole sketch when they picked all they drew."""
    profiles = feature.get('profiles') or {}
    if profiles.get('type') != 'curves':
        return feature
    copied = {link['id'] for link in sketch['sketch'].get('links', []) if link.get('auto_face')}
    drawn = {c['id'] for c in sketch['sketch']['curves'] if not c.get('construction') and c.get('link') not in copied}
    if {curve for loop in profiles.get('loops', []) for curve in loop} != drawn:
        raise ValueError('Only a feature of everything drawn in its sketch round-trips yet.')
    return {**feature, 'profiles': {'type': 'all'}}


def source_block(sketch, extrude=None, params=None, prefix='native_sketch', resolved_plane=None, source_names=()):
    params = params or {}
    def emitted(value):
        numeric(value, params)
        return plane_expression(value, params, source_names) if source_names else numeric(value, params)
    if sketch.get('suppressed') or set(sketch) - {'id', 'name', 'type', 'plane', 'sketch', 'suppressed', 'param_names'}:
        raise ValueError('Sketch feature options are not supported by source write-back.')
    plane = resolved_plane if resolved_plane is not None else plane_source(sketch['plane'], params, source_names)
    lines = ['from cad.sketch import Sketch as NativeSketch', 'import build123d as native_bd',
             f'{prefix} = NativeSketch({json.dumps(sketch.get("name", "Sketch"))}, plane={plane})']
    state = drawn_by_hand(sketch['sketch'])
    if state.get('view', {}).get('three_d') or state.get('three_d'):
        raise ValueError('3D sketches do not round-trip yet.')
    points, curves = [], []
    def ref(items, index):
        if type(index) is not int or not 0 <= index < len(items):
            raise ValueError('Native sketch contains an invalid entity reference.')
        return items[index]
    for i, p in enumerate(state['points']):
        name = f'{prefix}_p{i}'
        points.append(name)
        x, y = (emitted(v) for v in p['pos'])
        if p['id'] == 'origin':
            lines.append(f'{name} = {prefix}.origin')
        else:
            lines.append(f'{name} = {prefix}.point({x}, {y}, fixed={bool(p.get("fixed"))!r})')
    for i, c in enumerate(state['curves']):
        name = f'{prefix}_c{i}'
        curves.append(name)
        construction = bool(c.get('construction'))
        if c['type'] == 'line':
            args = f"{ref(points, c['a'])}, {ref(points, c['b'])}"
        elif c['type'] == 'circle':
            args = f"{ref(points, c['c'])}, {emitted(c['r'])}"
        elif c['type'] == 'arc':
            args = f"{ref(points, c['c'])}, {ref(points, c['a'])}, {ref(points, c['b'])}"
        else:
            raise ValueError(f"New sketch curve {c['type']} does not round-trip yet.")
        lines.append(f'{name} = {prefix}.{c["type"]}({args}, construction={construction!r})')
    dimensions = {'length': ('length', ['l']), 'radius': ('radius', ['c']), 'diameter': ('diameter', ['c']),
                  'distance_x': ('horizontal_distance', ['p', 'q']), 'distance_y': ('vertical_distance', ['p', 'q']),
                  'distance': ('distance', ['p', 'q'])}
    relations = {'coincident': ['p', 'q'], 'horizontal': ['l'], 'vertical': ['l'], 'equal': ['a', 'b'],
                 'parallel': ['a', 'b'], 'perpendicular': ['a', 'b'], 'tangent': ['a', 'b'], 'concentric': ['a', 'b'], 'fix': ['p']}
    for c in state.get('constraints', []):
        kind = c['type']
        if kind in dimensions:
            method, keys = dimensions[kind]
        elif kind in relations:
            method, keys = kind, relations[kind]
        else:
            raise ValueError(f'New sketch constraint {kind} does not round-trip yet.')
        refs = [ref(points if key in ('p', 'q') else curves, c[key]) for key in keys]
        if kind in dimensions:
            value = emitted(c.get('param') if c.get('param') in params else c['value'])
            # Source distances keep direction from the solved points, unlike native signed deltas.
            if kind in ('distance_x', 'distance_y'):
                value = f'abs({value})' if source_names else repr(abs(float(value)))
            refs.append(value)
        lines.append(f'{prefix}.{method}({", ".join(refs)})')
    lines.extend(consumer_lines(sketch, extrude, params, prefix, source_names))
    return lines


def consumer_lines(sketch, extrude, params, prefix, source_names=()):
    """Consume an existing source sketch without recreating its geometry or plane."""
    params = params or {}
    lines = []
    if extrude is not None and extrude.get('type') == 'revolve':
        from studio_solidcraft_history_writeback import revolve_source
        lines.extend(revolve_source(sketch, extrude, params, prefix))
        return lines
    if extrude is not None:
        if set(extrude) - {'id', 'name', 'type', 'sketch', 'extent', 'operation', 'profiles', 'participants', 'targets', 'body_names', 'requested_body_names', 'param_names', 'suppressed'} or extrude.get('suppressed'):
            raise ValueError('Extrusion options beyond a simple blind join/cut do not round-trip yet.')
        if any(extrude.get(field, []) not in ([], ['Part']) for field in ('targets', 'participants')):
            raise ValueError('Extrusion must target the single source body.')
        if extrude.get('sketch') != sketch['id'] or extrude.get('profiles', {'type': 'all'}) != {'type': 'all'}:
            raise ValueError('Extrusion must consume all regions of its new sketch.')
        extent = extrude['extent']
        if set(extent) - {'distance', 'direction', 'convention'} or extent.get('direction', 'positive') not in ('positive', 'negative'):
            raise ValueError('Only one-sided blind extrusions round-trip yet.')
        if extrude.get('operation') not in ('join', 'cut'):
            raise ValueError('Only joining or cutting the existing body round-trips yet.')
        distance = numeric(extent['distance'], params)
        if float(distance) <= 0:
            raise ValueError('Extrusion distance must be positive.')
        if source_names: distance = plane_expression(extent['distance'],params,source_names)
        if extent.get('direction') == 'negative':
            distance = '-('+distance+')'
        lines.append(f'{prefix}_solid = native_bd.extrude({prefix}.faces(), amount={distance})')
    return lines


def attached_plane(plane, trace, body, prefix, params=None, shape=None):
    """Bind a unique oriented planar source face, failing closed if it is lost."""
    if plane.get('type') == 'offset':
        if set(plane) - {'type','base','distance'}:
            raise ValueError('Unknown offset plane options cannot be preserved.')
        base, lines = attached_plane(plane['base'], trace, body, prefix, params, shape)
        return (f"({base}).offset({plane_expression(plane['distance'], params or {}, {p['name'] for p in trace.get('params',[])})})" if isinstance(base, str) else {**plane, 'base':base}), lines
    if plane.get('type') != 'face':
        return plane, []
    if set(plane) - {'type','plane','at','name','anchor','centred'}:
        raise ValueError('Unknown face plane options cannot be preserved.')
    import build123d as bd
    if shape is None:
        raise ValueError('Face sketch requires the current traced source shape.')
    frame = plane['plane']
    # Validate axes using the same strict explicit-frame serializer.
    plane_source({'type':'placed', **frame}, {})
    x, y = frame['x_dir'], frame['y_dir']
    normal = [x[1]*y[2]-x[2]*y[1], x[2]*y[0]-x[0]*y[2], x[0]*y[1]-x[1]*y[0]]
    faces = [f for f in shape.faces() if f.geom_type == bd.GeomType.PLANE and
             sum((a-b)**2 for a,b in zip(f.normal_at(), normal)) < 1e-10]
    # Faces that look the same way are told apart by their order from low to high, which outlives a new size.
    order = lambda f: [round(v, 4) for v in (f.center().dot(bd.Vector(*normal)), *f.center())]
    faces.sort(key=order)
    chosen = [i for i, f in enumerate(faces) if f.distance_to(bd.Vertex(*plane['at'])) <= 1e-5]
    if len(chosen) != 1 or [order(f) for f in faces].count(order(faces[chosen[0]])) != 1:
        raise ValueError('Face sketch needs one unambiguous oriented planar source face.')
    face = prefix+'_support'
    lines = ['import build123d as native_bd',
        f'{face}_faces = [f for f in {body}.faces() if f.geom_type == native_bd.GeomType.PLANE and sum((a-b)**2 for a,b in zip(f.normal_at(), {normal!r})) < 1e-10]',
        *([f'if len({face}_faces) != 1: raise ValueError("Sketch support face is no longer unique")',
           f'{face} = {face}_faces[0]'] if len(faces) == 1 else
          [f'if len({face}_faces) != {len(faces)}: raise ValueError("The sketch\'s face can no longer be told apart from the others that look the same way")',
           f'{face} = sorted({face}_faces, key=lambda f: [round(v, 4) for v in (f.center().dot(native_bd.Vector({tuple(normal)!r})), *f.center())])[{chosen[0]}]']),
        f'{face}_normal = {face}.normal_at()',
        f'{face}_centre = {face}.center(native_bd.CenterOf.MASS)']
    if plane.get('centred'):
        origin = f'{face}_centre'
    else:
        lines.append(f'{face}_picked = native_bd.Vector{tuple(frame["origin"])!r}')
        origin = f'{face}_picked + {face}_normal * (({face}_centre - {face}_picked).dot({face}_normal))'
    return f'native_bd.Plane(origin={origin}, x_dir={tuple(x)!r}, z_dir={face}_normal)', lines


def insertion(source, trace, sketch, extrude=None, params=None, existing_sketch=None, shape=None, check=None):
    tree = ast.parse(source)
    function = next((n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == trace.get('model')), None)
    if function is None:
        raise ValueError('The source model function could not be identified.')
    returns = [n for n in ast.walk(function) if isinstance(n, ast.Return)]
    if len(returns) != 1 or not isinstance(returns[0].value, ast.Name) or returns[0] not in function.body:
        raise ValueError('New features require one top-level return of the body variable.')
    ret = returns[0]
    body = ret.value.id
    prefix = 'native_sketch'
    identifiers = {n.id for n in ast.walk(tree) if isinstance(n, ast.Name)}
    while any(name.startswith(prefix) for name in identifiers):
        prefix += '_new'
    source_names = {p['name'] for p in trace.get('params', [])}
    if existing_sketch is not None:
        if extrude is None:
            raise ValueError('An existing sketch needs a new extrusion.')
        assignment = next((n for n in function.body if isinstance(n, ast.Assign) and n.lineno == existing_sketch.get('line')), None)
        if assignment is None or len(assignment.targets) != 1 or not isinstance(assignment.targets[0], ast.Name):
            raise ValueError('The saved sketch source assignment could not be identified.')
        prefix = assignment.targets[0].id
        lines = ['import build123d as native_bd', *consumer_lines(sketch, extrude, params, prefix, source_names)]
    else:
        plane, support = attached_plane(sketch['plane'], trace, body, prefix, params, shape)
        lines = support + source_block(sketch if isinstance(plane, str) else {**sketch, 'plane':plane}, extrude, params, prefix, resolved_plane=plane if isinstance(plane,str) else None, source_names=source_names)
    if extrude:
        operator = '-' if extrude['operation'] == 'cut' else '+'
        lines.append(f'{body} = {body} {operator} {prefix}_solid')
    if check is not None:
        check(body, lines)
    original = source.splitlines(keepends=True)
    original[ret.lineno-1:ret.lineno-1] = [(' '*ret.col_offset)+line+'\n' for line in lines]
    return ''.join(original)


def same_solid(trace, shape, native, saved=None):
    """Refuses new lines whose solid is not the one SolidCraft made.

    ``saved``: a sketch the script has already, its feature and the sizes, for lines that only use it."""
    def check(body, lines):
        if saved:
            sketch, feature, params = saved
            plane = sketch['plane']
            placed = {**sketch, 'plane': {'type': 'placed', **plane['plane']} if plane.get('type') == 'face' else plane}
            operator = '-' if feature['operation'] == 'cut' else '+'
            lines = [*source_block(placed, feature, params, 'drawn'), f'{body} = {body} {operator} drawn_solid']
        made = {body: shape, **{p['name']: p['value'] for p in trace.get('params', [])}}
        exec('\n'.join(lines), made)
        solid = native()
        drift = (solid - made[body]).volume + (made[body] - solid).volume
        if not math.isfinite(drift) or drift > 1e-6 * max(1, solid.volume):
            raise ValueError('The script would make a different solid of this sketch; source was not changed.')
    return check


def proposal(trace, document, added, params, existing_sketch=None, native=None):
    from cad.edit import service, commands
    if len(added) not in (1, 2) or added[0].get('type') != 'sketch' or (len(added) == 2 and added[1].get('type') not in ('extrude', 'revolve')):
        raise ValueError('Only one new sketch with an optional blind extrusion round-trips.')
    script = service.script_for(document)
    if script is None:
        raise ValueError('No source script.')
    root = service.project_root(script)
    for file, digest in trace['files'].items():
        if service._hash_inside(root, file) != digest:
            raise ValueError('The script changed before the native edit was saved.')
    old = script.read_text()
    shape = None
    if existing_sketch is None:
        plane = added[0]['plane']
        while plane.get('type') == 'offset':
            plane = plane['base']
        if plane.get('type') == 'face':
            # CAD's trace may have run in the engine process. Resolve the source in this worker.
            from studio_solidcraft_changes import source_shape
            shape = source_shape(trace, document)
    check = None
    if len(added) == 2:
        added = [added[0], whole_sketch(*added)]
        if native is not None:
            if shape is None:
                from studio_solidcraft_changes import source_shape
                shape = source_shape(trace, document)
            check = same_solid(trace, shape, native, (*added, params) if existing_sketch else None)
    new = insertion(old, trace, added[0], added[1] if len(added) == 2 else None, params, existing_sketch, shape, check)
    return {'native_splice': {'file': script.relative_to(root).as_posix(), 'hunks': commands.hunks(old, new)}}
