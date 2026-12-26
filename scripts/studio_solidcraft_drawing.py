"""The dimensions a part's PDF drawing states, for its editable SolidCraft sheet.

Run as a script it prints what a drawing script puts on its sheet; imported, it turns that into
SolidCraft drawing commands."""
import json
import math
from pathlib import Path
import re
import subprocess
import sys

TIMEOUT = 90
VIEWS = ('top', 'front', 'right')


def _number(value):
    return f'{value:.3f}'.rstrip('0').rstrip('.')


def _places(value):
    return next((n for n in range(3) if abs(value - round(value, n)) < 5e-4), 3)


def _callout(feature, count, units, sunk):
    """A hole's callout, `{value}` standing for the diameter SolidCraft measures: the bore's, or where it is sunk the rim's."""
    scale = 1 / 25.4 if units == 'in' else 1
    bore = f'Ø{_number(feature.diameter * scale)}' if sunk else '{value}'
    text = (f'{count}× ' if count > 1 else '') + f'{bore} ' + ('THRU' if feature.thru else f'↓{_number(feature.depth * scale)}')
    if feature.csk:
        text += f' ⌵ {{value}} × {_number(feature.csk[1])}°'
    elif feature.cbore:
        text += f' ⌴ {{value}} ↓{_number(feature.cbore[1] * scale)}'
    return text


def _tolerance(dim):
    if dim.fit:
        return {'fit': dim.fit}
    if dim.limits:
        return {'limits': list(dim.limits)}
    if isinstance(dim.tol, (tuple, list)):
        return {'upper': dim.tol[0], 'lower': -abs(dim.tol[1])}
    return None if dim.tol is None else {'plus': dim.tol, 'minus': dim.tol}


def _rim(hole):
    """The diameter the view shows of a hole: its countersink's, its counterbore's or its own."""
    return (hole.csk or hole.cbore or (hole.diameter,))[0]


def _view(view, units):
    from cad._internal.drawing_annotation import _kinds, _looks_into
    from cad._internal.drawing_base import _look, _view_axes
    from cad._internal.drawing_features import holes
    rows, left = [], []
    across, up = _view_axes(view.name)
    scale = 1 / 25.4 if units == 'in' else 1
    box = view.shape.bounding_box()
    size = [box.size.X, box.size.Y, box.size.Z]

    def flat(point):
        return point[across], point[up]

    def rim(hole):
        return [value + (_rim(hole) / 2 / math.sqrt(2) if axis in (across, up) else 0) for axis, value in enumerate(hole.mouth)]

    for name in ('width', 'height'):
        if name in view._overall:
            rows.append({'kind': 'overall', 'direction': 'horizontal' if name == 'width' else 'vertical',
                         'decimals': _places(size[across if name == 'width' else up] * scale)})
    called = set()
    for dim in view._dims:
        if dim.kind == 'linear' and not (dim.basic or dim.reference or dim.frame or dim.datum):
            a, b = flat(dim.p1), flat(dim.p2)
            way = dim.orientation or ('h' if abs(a[0] - b[0]) >= abs(a[1] - b[1]) else 'v')
            measured = {'h': abs(a[0] - b[0]), 'v': abs(a[1] - b[1])}.get(way, math.dist(a, b))
            rows.append({'kind': 'linear', 'decimals': _places(measured * scale), 'a': list(dim.p1), 'b': list(dim.p2), 'text': dim.text, 'tolerance': _tolerance(dim),
                         'direction': {'h': 'horizontal', 'v': 'vertical'}.get(way, 'aligned')})
        elif dim.kind in ('holes', 'hole', 'diameter'):
            if (dim.hole or {}).get('thread'):
                left.append('thread')
            for alike in _kinds([h for h in holes(view.shape) if _looks_into(h, _look(view))]):
                named = alike if dim.kind == 'holes' else [h for h in alike if math.dist(flat(h.mouth), flat(dim.p1)) < 1e-3]
                if not named or alike[0].signature() in called:
                    continue
                called.add(alike[0].signature())
                sunk = alike[0].csk or alike[0].cbore
                rows.append({'kind': 'hole', 'decimals': _places(_rim(alike[0]) * scale), 'rim': rim(named[0]), 'text': _callout(alike[0], len(alike), units, sunk), 'tolerance': None if sunk else _tolerance(dim),
                             'marks': [rim(h) for h in alike]})
        else:
            left.append(dim.kind)
    left += ['datum'] * len(view._datums)
    if view._section:
        left.append('section')
    return {'view': view.name, 'hidden': view.hidden, 'rows': rows, 'left': left}


def _states(sheet):
    return {'projection': 'first' if sheet.projection.upper().startswith('FIRST') else 'third', 'units': sheet.units,
            'notes': sheet.drawn_notes(), 'general_tolerance': sheet.general_tolerance,
            'cells': {'title': '' if sheet.title == 'UNTITLED' else sheet.title, 'identification_number': sheet.part_number, 'material': sheet.material,
                      'finish': sheet.finish, 'created_by': sheet.author, 'legal_owner': sheet.company, 'revision': sheet.revision},
            'views': [_view(v, sheet.units) for v in sheet.views if v.name in VIEWS]}


def nominal(shape, title):
    """What a first drawing states when the part has no PDF drawing: overall sizes and its holes."""
    from cad.eng_drawing import Sheet
    sheet = Sheet('A3')
    top, front, right = sheet.three_views(shape)
    top.overall()
    front.overall(width=False)
    for view in (top, front, right):
        view.holes()
    return {**_states(sheet), 'notes': [], 'cells': {'title': title}}


def dress(design, name, stated, run, part_bodies):
    """The design with this drawing dimensioned as `stated`, and what could not be carried over.

    `run(commands, design)` answers each command's reply and the saved design; a dimension SolidCraft
    refuses is left out and named, never drawn as plain text."""
    opened = {'command': 'drawing.open', 'params': {'drawing': name}}
    replies, design = run([opened, {'command': 'drawing.inspect', 'params': {}}], design)
    sheet = replies[-1]['sheets'][0]
    beside = {'right': 'left', 'top': 'below'} if stated['projection'] == 'first' else {'right': 'right', 'top': 'above'}
    views = {'front': next(v['id'] for v in sheet['views'] if v['kind'] == 'base')}
    for name, side in beside.items():
        views[name] = next((v['id'] for v in sheet['views'] if v['kind'] == 'projected' and v.get('side') == side), None)
    boxes = {}
    answers, _ = run([opened, *({'command': 'drawing.view.inspect', 'params': {'view': v}} for v in views.values() if v)], design)
    for answer in answers[1:]:
        boxes[answer['view']] = answer['boundary_mm']
    # The template states tolerances, a material and a mass nobody gave.
    cells = {k: v for k, v in stated['cells'].items() if v}
    commands = [opened, {'command': 'drawing.sheet.set', 'params': {'sheet': sheet['id'], 'title_block_overrides': {
        'material': '', 'mass': '', 'identification_number': '', **cells, 'general_tolerances': stated['general_tolerance']}}}]
    left = []
    pictorial = next((v['id'] for v in sheet['views'] if v['kind'] == 'pictorial'), None)
    if pictorial:
        commands.append({'command': 'drawing.view.edit', 'params': {'view': pictorial, 'set': {'visual_style': 'visible'}}})
    for view in stated['views']:
        ident = views.get(view['view'])
        left += [f"{view['view']} {kind}" for kind in view['left']]
        if ident is None:
            continue
        if view['hidden']:
            commands.append({'command': 'drawing.view.edit', 'params': {'view': ident, 'set': {'visual_style': 'visible_hidden'}}})
        marks, callouts = [], 0
        for row in view['rows']:
            made = _dimension(row, ident, part_bodies, boxes[ident])
            if made is None:
                left.append(f"{view['view']} {row['kind']}")
                continue
            if row['kind'] == 'hole':
                # Under the view, as the PDF puts them, clear of the part's own lines.
                made['params']['text_to_mm'] = [boxes[ident]['min'][0] + 12, boxes[ident]['min'][1] - 9 - 8 * callouts]
                callouts += 1
            commands.append(made)
            marks += row.get('marks', [])
        commands += [{'command': 'drawing.center_mark.add', 'params': {'view': ident, 'edge': point, 'overshoot_mm': 2}} for point in marks]
    for index, note in enumerate(stated['notes']):
        commands.append({'command': 'drawing.note.add', 'params': {
            'anchor': {'sheet': sheet['id']}, 'at': [24, 16 + 6 * (len(stated['notes']) - 1 - index)],
            'content': f'{index + 1}. {note}', 'cap_mm': 2.5, 'wrap_mm': 170}})
    while True:
        try:
            return run(commands, design)[1], left
        except ValueError as error:
            step = re.search(r'step (\d+)', str(error))
            if not step or not 2 < int(step[1]) <= len(commands):
                raise
            refused = commands.pop(int(step[1]) - 1)
            if refused['command'] != 'drawing.center_mark.add':
                left.append(f"{refused['command'].split('.')[1]}: {str(error).split('): ', 1)[-1][:160]}")


def _dimension(row, view, part_bodies, box):
    if row['kind'] == 'overall':
        if len(part_bodies) != 1:
            return None
        kind = {'overall': {'body': part_bodies[0], 'direction': row['direction']}}
    elif row['kind'] == 'linear':
        kind = {'linear': {'a': row['a'], 'b': row['b'], 'direction': row['direction']}}
    else:
        kind = {'radial': {'edge': row['rim'], 'diameter': True}}
    params = {'view': view, 'kind': kind, 'decimals': row['decimals']}
    if row['kind'] == 'overall':
        # Outside the whole view: SolidCraft's own offset starts at the faces it measures.
        (left, low), (right, high) = box['min'], box['max']
        params['line_through_mm'] = [(left + right) / 2, high + 9] if row['direction'] == 'horizontal' else [left - 9, (low + high) / 2]
    tolerance = row.get('tolerance')
    if tolerance and 'limits' in tolerance:
        return None
    if tolerance:
        params['tolerance'] = tolerance
    if row.get('text'):
        params['override_text'] = row['text']
    return {'command': 'drawing.dimension.add', 'params': params}


def drawing_scripts(script, root):
    """The project's PDF drawings of this part, newest first."""
    wanted = re.compile(rf'(?m)^\s*(?:from\s+(?:\w+\.)*{re.escape(script.stem)}\s+import|import\s+(?:\w+\.)*{re.escape(script.stem)}\b)')
    found = []
    for path in root.rglob('*.py'):
        if path == script or any(part.startswith('.') for part in path.relative_to(root).parts) or path.stat().st_size > 1_000_000:
            continue
        text = path.read_text(encoding='utf-8', errors='ignore')
        if '@eng_drawing' in text and wanted.search(text):
            found.append(path)
    return sorted(found, key=lambda p: p.stat().st_mtime, reverse=True)


def stated(path):
    """What a drawing script states, read by running it apart from this process. Its PDF is not written."""
    result = subprocess.run([sys.executable, str(Path(__file__).resolve()), str(path)], cwd=path.parent,
                            capture_output=True, text=True, timeout=TIMEOUT)
    if result.returncode:
        raise ValueError((result.stderr.strip().splitlines() or ['The drawing script failed.'])[-1])
    return json.loads(result.stdout.splitlines()[-1])


def main(path):
    import contextlib
    import inspect
    import runpy
    sys.path[0] = str(Path(path).parent)
    with contextlib.redirect_stdout(sys.stderr):
        functions = [f for f in runpy.run_path(path, run_name='studio_drawing').values() if getattr(f, '__wrapped__', None)
                     and '@eng_drawing' in inspect.getsource(f)]
        result = inspect.unwrap(functions[0])()
    sheets = list(result) if isinstance(result, (list, tuple)) else [result]
    print(json.dumps({**_states(sheets[0]), 'sheets': len(sheets)}))


if __name__ == '__main__':
    main(sys.argv[1])
