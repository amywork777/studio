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


def source_block(sketch, extrude=None, params=None, prefix='native_sketch'):
    params = params or {}
    if sketch.get('suppressed') or set(sketch) - {'id', 'name', 'type', 'plane', 'sketch', 'suppressed', 'param_names'}:
        raise ValueError('Sketch feature options are not supported by source write-back.')
    plane = sketch['plane']
    if plane.get('type') != 'origin' or plane.get('name') not in ('XY', 'XZ', 'YZ'):
        raise ValueError('New sketches round-trip only on XY, XZ or YZ origin planes.')
    planes = {'XY': repr('Top'), 'XZ': 'native_bd.Plane(origin=(0, 0, 0), x_dir=(1, 0, 0), z_dir=(0, 1, 0))', 'YZ': repr('Right')}
    # SolidCraft XZ uses local Y=-Z and normal +Y; source Front has opposite axes.
    lines = ['from cad.sketch import Sketch as NativeSketch', 'import build123d as native_bd',
             f'{prefix} = NativeSketch({json.dumps(sketch.get("name", "Sketch"))}, plane={planes[plane["name"]]})']
    state = sketch['sketch']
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
        x, y = (numeric(v, params) for v in p['pos'])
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
            args = f"{ref(points, c['c'])}, {numeric(c['r'], params)}"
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
            value = numeric(params.get(c.get('param'), c['value']), params)
            # Source distances keep direction from the solved points, unlike native signed deltas.
            if kind in ('distance_x', 'distance_y'):
                value = repr(abs(float(value)))
            refs.append(value)
        lines.append(f'{prefix}.{method}({", ".join(refs)})')
    lines.extend(consumer_lines(sketch, extrude, params, prefix))
    return lines


def consumer_lines(sketch, extrude, params, prefix):
    """Consume an existing source sketch without recreating its geometry or plane."""
    params = params or {}
    lines = []
    if extrude is not None and extrude.get('type') == 'revolve':
        from studio_solidcraft_history_writeback import revolve_source
        lines.extend(revolve_source(sketch, extrude, params, prefix))
        return lines
    if extrude is not None:
        if set(extrude) - {'id', 'name', 'type', 'sketch', 'extent', 'operation', 'profiles', 'participants', 'body_names', 'param_names', 'suppressed'} or extrude.get('suppressed'):
            raise ValueError('Extrusion options beyond a simple blind join/cut do not round-trip yet.')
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
        if extent.get('direction') == 'negative':
            distance = '-'+distance
        lines.append(f'{prefix}_solid = native_bd.extrude({prefix}.faces(), amount={distance})')
    return lines


def insertion(source, trace, sketch, extrude=None, params=None, existing_sketch=None):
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
    if existing_sketch is not None:
        if extrude is None:
            raise ValueError('An existing sketch needs a new extrusion.')
        assignment = next((n for n in function.body if isinstance(n, ast.Assign) and n.lineno == existing_sketch.get('line')), None)
        if assignment is None or len(assignment.targets) != 1 or not isinstance(assignment.targets[0], ast.Name):
            raise ValueError('The saved sketch source assignment could not be identified.')
        prefix = assignment.targets[0].id
        lines = ['import build123d as native_bd', *consumer_lines(sketch, extrude, params, prefix)]
    else:
        lines = source_block(sketch, extrude, params, prefix)
    if extrude:
        operator = '-' if extrude['operation'] == 'cut' else '+'
        lines.append(f'{body} = {body} {operator} {prefix}_solid')
    original = source.splitlines(keepends=True)
    original[ret.lineno-1:ret.lineno-1] = [(' '*ret.col_offset)+line+'\n' for line in lines]
    return ''.join(original)


def proposal(trace, document, added, params, existing_sketch=None):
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
    new = insertion(old, trace, added[0], added[1] if len(added) == 2 else None, params, existing_sketch)
    return {'native_splice': {'file': script.relative_to(root).as_posix(), 'hunks': commands.hunks(old, new)}}
