"""A new size that moves the face under a sketch drawn at a fixed height takes the sketch with it, in the same edit."""
import ast
import math
from pathlib import Path


def literal_change(operation, state):
    """The number in the source a size is, and its new text: as the edit service resolves it."""
    from cad.edit import tracer
    if 'literal' in operation:
        literal = tracer.LITERALS.get(operation['literal'])
        return literal and (literal, tracer.literal_text(tracer.parse_number(operation['text']), literal['text']))
    if 'input' in operation:
        row = next((row for row in state['rows'] if row['key'] == operation['input'].get('row')), None)
        index = operation['input'].get('index', -1)
        size = row['inputs'][index] if row and 0 <= index < len(row['inputs']) else None
    else:
        size = state['dimensions'].get(operation.get('dimension'))
    if size is None:
        return None
    leaves = [leaf for leaf in size['leaves'] if tracer.LITERALS[leaf]['name']] or size['leaves']
    if len(leaves) != 1 or state['units'] != 'mm':
        return None
    literal = tracer.LITERALS[leaves[0]]
    solved = tracer._solve(size['expr'], leaves[0], tracer.parse_number(operation['text'], state['units'] if size.get('length', True) else None))
    return literal, tracer.literal_text(round(solved, 6), literal['text'])


def written_plane(call):
    """The plane a sketch is given, where the script writes it as plain numbers."""
    plane = next((k.value for k in call.keywords if k.arg == 'plane'), call.args[1] if len(call.args) > 1 else None)
    if not isinstance(plane, ast.Call) or getattr(plane.func, 'attr', getattr(plane.func, 'id', None)) != 'Plane':
        return None
    try:
        for value in (*plane.args, *(k.value for k in plane.keywords)):
            ast.literal_eval(value)
    except ValueError:
        return None
    return plane


def resize(trace, document, operation):
    """The source change that resizes a part and carries its fixed sketches along, or None when none needs to."""
    from cad.edit import commands, service, tracer
    import build123d as bd
    from cad.sketch.regions import _pieces, plane_of
    from studio_solidcraft_changes import source_shape
    from studio_solidcraft_sketch_writeback import drawn_on, plane_on_face
    source_shape(trace, document)
    script = service.script_for(document).resolve()
    root = service.project_root(script)
    changed = literal_change(operation, tracer.STATE[str(script)])
    source = script.read_text()
    tree = ast.parse(source)
    function = next((n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == trace.get('model')), None)
    returned = function and next((n.value for n in function.body if isinstance(n, ast.Return)), None)
    if not changed or Path(changed[0]['path']).resolve() != script or not isinstance(returned, ast.Name):
        return None
    literal, text = changed
    row = literal['line'] - 1, literal['col'], literal['end']
    follows = {}
    for statement in function.body:
        call = statement.value if isinstance(statement, ast.Assign) else None
        held = isinstance(call, ast.Call) and tracer.SKETCHES.get((str(script), statement.lineno))
        plane = held and written_plane(call)
        if not plane or not held['locals'] or plane.lineno != plane.end_lineno or plane.lineno == literal['line']:
            continue
        body = held['locals'].get(returned.id)
        placed = plane_of(held['sketch'])
        at = drawn_on(body, placed, [area for area, _ in _pieces(held['sketch'])]) if isinstance(body, bd.Shape) else None
        words = at and plane_on_face(body, returned.id, at, placed.z_dir, placed.x_dir, placed.origin, 'plane_on')
        if words:
            follows[statement.lineno] = statement, plane, words, held['sketch'].name, placed
    taken = {n.id for n in ast.walk(tree) if isinstance(n, ast.Name)}
    if not follows or 'plane_on' in taken:
        return None

    def rewritten(lines_to_follow):
        lines = [line.encode() for line in source.splitlines(keepends=True)]
        at, start, end = row
        if lines[at][start:end].decode() != literal['text']:
            raise ValueError('A size in the script changed. Reload before editing.')
        lines[at] = lines[at][:start] + text.encode() + lines[at][end:]
        for number in sorted(lines_to_follow, reverse=True):
            statement, plane, words, _, _ = follows[number]
            line = lines[plane.lineno - 1]
            lines[plane.lineno - 1] = line[:plane.col_offset] + words.encode() + line[plane.end_col_offset:]
            lines[number - 1:number - 1] = [b' ' * statement.col_offset + b'from cad.sketch import plane_on\n']
        return b''.join(lines).decode()

    request = {'script': str(script), 'root': str(root), 'mesh': False, 'document': trace.get('document')}
    try:
        tracer.UNSAVED[str(script)] = rewritten(follows)
        if not tracer.trace(request).get('ok'):
            return None
        after = {line: held['sketch'] for (path, line), held in tracer.SKETCHES.items() if path == str(script)}
        moved = {}
        for order, number in enumerate(sorted(follows)):
            sketch = after.get(number + order + 1)
            if sketch is not None and not math.isclose((plane_of(sketch).origin - follows[number][4].origin).length, 0, abs_tol=1e-6):
                moved[number] = follows[number]
    finally:
        tracer.UNSAVED.clear()
    if not moved:
        return None
    names = [each[3] for each in moved.values()]
    return {'change': {'native_splice': {'file': script.relative_to(root).as_posix(), 'hunks': commands.hunks(source, rewritten(moved))}},
            'note': f"Changed {literal['name'] or literal['text']} from {literal['text']} to {text}. "
                    f"{' and '.join(names)} now follow{'s' if len(names) == 1 else ''} the face under {'it' if len(names) == 1 else 'them'}."}
