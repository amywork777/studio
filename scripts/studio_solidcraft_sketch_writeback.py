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


def drawn_by_hand(state, keep=()):
    """The sketch without the outline SolidCraft copies from the face under it.

    What the person tied their own lines to stays, as construction; `keep` stays as drawn, where it is."""
    copied = {link['id'] for link in state.get('links', []) if link.get('auto_face')}
    if not copied:
        return state
    points, curves, constraints = state['points'], state['curves'], state.get('constraints', [])
    on_points = {'coincident': ('p', 'q'), 'fix': ('p',), 'distance_x': ('p', 'q'), 'distance_y': ('p', 'q'), 'distance': ('p', 'q'),
                 'point_on_curve': ('p',)}
    tied = {c[key] for c in constraints for key in REFERENCES if key in c and key not in on_points.get(c['type'], ())}
    kept_curves = [i for i, c in enumerate(curves) if c.get('link') not in copied or i in tied or c['id'] in keep]
    used = {curves[i][key] for i in kept_curves for key in ON_POINTS.get(curves[i]['type'], ())}
    used |= {c[key] for c in constraints for key in on_points.get(c['type'], ()) if key in c}
    kept_points = [i for i, p in enumerate(points) if p.get('link') not in copied or i in used]
    point, curve = ({old: new for new, old in enumerate(kept)} for kept in (kept_points, kept_curves))
    return {**state,
            'points': [{**points[i], **({'fixed': True} if keep and points[i].get('link') in copied else {})} for i in kept_points],
            'curves': [{**curves[i], **{key: point[curves[i][key]] for key in ON_POINTS.get(curves[i]['type'], ())},
                        **({'construction': True} if curves[i].get('link') in copied and curves[i]['id'] not in keep else {})} for i in kept_curves],
            'constraints': [{**c, **{key: (point if key in on_points.get(c['type'], ()) else curve)[c[key]]
                                     for key in REFERENCES if key in c}} for c in constraints]}


def picks(profiles):
    """Each area a feature takes, as SolidCraft keeps it: the curves around it and the side it lies on, or a point in it."""
    kind = profiles.get('type')
    if kind == 'curves':
        sides = profiles.get('sides') or [[] for _ in profiles['loops']]
        return [(set(loop), {(each['curve'], each['side']) for each in sided if each['side'] != 'both'}, None)
                for loop, sided in zip(profiles['loops'], sides)]
    if kind == 'sided_curves':
        return [({each['curve'] for each in loop}, {(each['curve'], each['side']) for each in loop if each['side'] != 'both'}, None)
                for loop in profiles['loops']]
    if kind == 'points':
        return [(None, set(), point) for point in profiles['points']]
    if kind == 'mixed':
        return [pick for each in profiles['picks'] for pick in picks(each)]
    raise ValueError('Only areas inside drawn curves round-trip yet.')


def picked_areas(sketch, feature):
    """The areas of a sketch a person picked, each by its curves and, where several share them, a point in it.

    None when the feature is of the whole sketch. With them, the edges of the face under it that they run along."""
    profiles = feature.get('profiles') or {'type': 'all'}
    if profiles.get('type') == 'all':
        return None
    import build123d as bd
    copied = {link['id'] for link in sketch['sketch'].get('links', []) if link.get('auto_face')}
    under = {c['id'] for c in sketch['sketch']['curves'] if c.get('link') in copied}
    areas = sketch_areas(sketch, under)
    found = [one([area for area in areas if (curves is None or area['around'] == curves) and sides <= area['sides'] and
                  (point is None or area['face'].distance_to(bd.Vertex(*point, 0)) < 1e-7)]) for curves, sides, point in picks(profiles)]
    keep = under & {c for area in found for c in area['around'] | area['holes']}
    drawn = sketch_areas(sketch, keep) if keep != under else areas
    if not keep and len(drawn) == len(found) and not any(area['holes'] for area in drawn):
        return None
    named = []
    for area in found:
        alike = [each for each in drawn if each['around'] == area['around']]
        named.append((area['around'], point_in(area['face'])[:2] if len(alike) > 1 else None))
    return keep, named


def one(areas):
    if len(areas) != 1:
        raise ValueError('The picked area could not be told apart from the others in its sketch.')
    return areas[0]


def point_in(face):
    from OCP.BOPTools import BOPTools_AlgoTools3D
    from OCP.IntTools import IntTools_Context
    from OCP.gp import gp_Pnt, gp_Pnt2d
    inside = gp_Pnt()
    if BOPTools_AlgoTools3D.PointInFace_s(face.wrapped, inside, gp_Pnt2d(), IntTools_Context()):
        raise ValueError('The picked area is too thin to name.')
    return round(inside.X(), 3), round(inside.Y(), 3), round(inside.Z(), 3)


def sketch_areas(sketch, keep=()):
    """Every area the drawn curves enclose: its face, the curves around it and around its holes by their id, and the side of each it lies on."""
    from cad.sketch.regions import _pieces
    drawn = {}
    placed = {k: v for k, v in sketch.items() if k != 'param_names'} | {'plane': {'type': 'origin', 'name': 'XY'}}
    exec('\n'.join(source_block(placed, prefix='drawn', keep=keep, solved=True)), drawn)
    made = drawn['drawn']
    made.solve()
    ids = {curve.name: c['id'] for curve, c in zip(made.curves, drawn_by_hand(sketch['sketch'], keep)['curves'])}
    curves = {curve.name: curve for curve in made.curves if not curve.construction}
    found = []
    for face, names in _pieces(made):
        inner = [edge for wire in face.inner_wires() for edge in wire.edges()]
        found.append({'face': face, 'around': {ids[name] for name in names},
                      'holes': {ids[name] for name, curve in curves.items() if any(runs_along(edge, curve) for edge in inner)},
                      'sides': {(ids[name], side) for name in names for side in sides_of(face, curves[name])}})
    return found


def runs_along(edge, curve):
    import build123d as bd
    middle = edge.position_at(.5)
    if hasattr(curve, 'center'):
        return abs((middle - bd.Vector(curve.center.x, curve.center.y)).length - curve.radius) < 1e-6
    start = bd.Vector(curve.start.x, curve.start.y)
    return abs((middle - start).cross((bd.Vector(curve.end.x, curve.end.y) - start).normalized()).Z) < 1e-6


def sides_of(face, curve):
    """Which side of a curve an area lies on where its outside runs along it, as SolidCraft says it."""
    import build123d as bd
    found = set()
    for edge in face.outer_wire().edges():
        if not runs_along(edge, curve):
            continue
        middle, along = edge.position_at(.5), edge.tangent_at(.5)
        across = bd.Vector(-along.Y, along.X) * min(1e-3, edge.length / 100)
        inward = across if face.distance_to(bd.Vertex(middle + across)) < 1e-9 else -across
        if hasattr(curve, 'center'):
            found.add('outside' if (middle - bd.Vector(curve.center.x, curve.center.y)).dot(inward) > 0 else 'inside')
        else:
            run = bd.Vector(curve.end.x - curve.start.x, curve.end.y - curve.start.y)
            found.add('left' if run.cross(inward).Z > 0 else 'right')
    return found


def area_calls(sketch, areas, prefix, named):
    """What the script calls each picked area. `named`: the sketch is in the script, so its curves go by their names."""
    keep, picked = areas
    order = [c['id'] for c in drawn_by_hand(sketch['sketch'], keep)['curves']]
    calls = []
    for around, near in picked:
        curves = [json.dumps(c) if named else f'{prefix}_c{order.index(c)}' for c in order if c in around]
        calls.append(f'{prefix}.region({", ".join(curves)}{f", near={near!r}" if near else ""})')
    return calls


def source_block(sketch, extrude=None, params=None, prefix='native_sketch', resolved_plane=None, source_names=(), keep=(), solved=False):
    """`solved`: the sketch as it stands, without the sizes and relations that hold it."""
    params = params or {}
    areas = picked_areas(sketch, extrude) if extrude is not None else None
    if areas:
        keep = areas[0]
    def emitted(value):
        numeric(value, params)
        return plane_expression(value, params, source_names) if source_names else numeric(value, params)
    if sketch.get('suppressed') or set(sketch) - {'id', 'name', 'type', 'plane', 'sketch', 'suppressed', 'param_names'}:
        raise ValueError('Sketch feature options are not supported by source write-back.')
    plane = resolved_plane if resolved_plane is not None else plane_source(sketch['plane'], params, source_names)
    lines = ['from cad.sketch import Sketch as NativeSketch', 'import build123d as native_bd',
             f'{prefix} = NativeSketch({json.dumps(sketch.get("name", "Sketch"))}, plane={plane})']
    state = drawn_by_hand(sketch['sketch'], keep)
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
    for c in [] if solved else state.get('constraints', []):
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
    lines.extend(consumer_lines(sketch, extrude, params, prefix, source_names, areas=areas))
    return lines


def consumer_lines(sketch, extrude, params, prefix, source_names=(), named=False, areas=None):
    """Consume an existing source sketch without recreating its geometry or plane."""
    params = params or {}
    lines = []
    if extrude is not None and extrude.get('type') == 'revolve':
        from studio_solidcraft_history_writeback import revolve_source
        if areas:
            raise ValueError('Turning only part of a sketch does not round-trip yet.')
        lines.extend(revolve_source(sketch, {**extrude, 'profiles': {'type': 'all'}}, params, prefix))
        return lines
    if extrude is not None:
        if set(extrude) - {'id', 'name', 'type', 'sketch', 'extent', 'operation', 'profiles', 'participants', 'targets', 'body_names', 'requested_body_names', 'param_names', 'suppressed'} or extrude.get('suppressed'):
            raise ValueError('Extrusion options beyond a simple blind join/cut do not round-trip yet.')
        if any(extrude.get(field, []) not in ([], ['Part']) for field in ('targets', 'participants')):
            raise ValueError('Extrusion must target the single source body.')
        if extrude.get('sketch') != sketch['id']:
            raise ValueError('Extrusion must be of its new sketch.')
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
        calls = area_calls(sketch, areas, prefix, named) if areas else [f'{prefix}.faces()']
        profile = calls[0] if len(calls) == 1 else f'[{", ".join(calls)}]'
        lines.append(f'{prefix}_solid = native_bd.extrude({profile}, amount={distance})')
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
    if shape is None:
        raise ValueError('Face sketch requires the current traced source shape.')
    frame = plane['plane']
    # Validate axes using the same strict explicit-frame serializer.
    plane_source({'type':'placed', **frame}, {})
    x, y = frame['x_dir'], frame['y_dir']
    normal = [x[1]*y[2]-x[2]*y[1], x[2]*y[0]-x[0]*y[2], x[0]*y[1]-x[1]*y[0]]
    call = plane_on_face(shape, body, plane['at'], normal, x, None if plane.get('centred') else frame['origin'], prefix + '_plane_on')
    if call is None:
        raise ValueError('Face sketch needs one unambiguous oriented planar source face.')
    return call, [f'from cad.sketch import plane_on as {prefix}_plane_on']


def plane_on_face(shape, body, at, normal, x_dir, origin, name):
    """The script's words for a sketch plane that stays on the face of `body` it was drawn on; None where `at` is on no such face."""
    from cad.sketch.placement import NEAR, faces_under
    faces = faces_under(shape, at, normal)
    on = [i for i, (height, _) in enumerate(faces) if abs(height) <= NEAR]
    if len(on) != 1:
        return None
    written = lambda vector: '(' + ', '.join(repr(round(float(v), 9) + 0.0) for v in vector) + ')'
    return (f'{name}({body}, at={written(at)}, normal={written(normal)}, x_dir={written(x_dir)}'
            f'{f", origin={written(origin)}" if origin is not None else ""}{f", level={on[0]}" if len(faces) > 1 else ""})')


def drawn_on(shape, plane, areas):
    """A place on the flat face of `shape` a sketch is drawn on, or None when it is on none."""
    import build123d as bd
    for face in shape.faces():
        if face.geom_type != bd.GeomType.PLANE or (face.normal_at() - plane.z_dir).length > 1e-5 or \
                abs((face.center() - plane.origin).dot(plane.z_dir)) > 1e-5:
            continue
        for area in areas:
            shared = (area & face).faces()
            if shared:
                at = bd.Vector(*point_in(shared[0]))
                return at - plane.z_dir * (at - plane.origin).dot(plane.z_dir)
    return None


def fixed_plane(sketch, body, prefix, params, shape):
    """A sketch at a fixed place that is on a face of the part stays on that face."""
    import build123d as bd
    from cad.sketch import SketchError
    plane = sketch['plane']
    frame = plane['plane'] if plane['type'] == 'custom' else plane
    try:
        x, y = (bd.Vector(*(float(numeric(v, params)) for v in frame[key])) for key in ('x_dir', 'y_dir'))
        placed = bd.Plane(origin=[float(numeric(v, {})) for v in frame['origin']], x_dir=x, z_dir=x.cross(y))
        at = drawn_on(shape, placed, [placed * area['face'] for area in sketch_areas(sketch)])
    except (KeyError, TypeError, ValueError, SketchError):
        return plane, []
    call = at and plane_on_face(shape, body, at, placed.z_dir, placed.x_dir, placed.origin, prefix + '_plane_on')
    return (call, [f'from cad.sketch import plane_on as {prefix}_plane_on']) if call else (plane, [])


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
        lines = ['import build123d as native_bd', *consumer_lines(sketch, extrude, params, prefix, source_names, named=True, areas=picked_areas(sketch, extrude))]
    else:
        fixed = shape is not None and sketch['plane'].get('type') in ('placed', 'custom')
        plane, support = fixed_plane(sketch, body, prefix, params, shape) if fixed else attached_plane(sketch['plane'], trace, body, prefix, params, shape)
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
        if plane.get('type') in ('face', 'placed', 'custom'):
            # CAD's trace may have run in the engine process. Resolve the source in this worker.
            from studio_solidcraft_changes import source_shape
            shape = source_shape(trace, document)
    check = None
    if len(added) == 2:
        if native is not None:
            if shape is None:
                from studio_solidcraft_changes import source_shape
                shape = source_shape(trace, document)
            check = same_solid(trace, shape, native, (*added, params) if existing_sketch else None)
    new = insertion(old, trace, added[0], added[1] if len(added) == 2 else None, params, existing_sketch, shape, check)
    return {'native_splice': {'file': script.relative_to(root).as_posix(), 'hunks': commands.hunks(old, new)}}
