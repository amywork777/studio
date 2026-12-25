"""Bounded native history changes expressed as existing atomic source-edit operations.

Input documents are semantic-normalized by the caller. This module never edits files.
"""
import copy


_SUPPORTED = {"hole", "fillet", "chamfer"}


def _features(document):
    features = document.get("features", [])
    ids = [feature.get("id") for feature in features]
    if any(ident is None for ident in ids) or len(ids) != len(set(ids)):
        raise ValueError("Native history contains missing or duplicate feature identities.")
    return features, ids


def _binding(feature, trace, mapping):
    binding = mapping.get("features", {}).get(str(feature["id"]))
    if not binding or not any(row.get("key") == binding.get("key") for row in trace.get("features", [])):
        raise ValueError("This native feature has no current source mapping.")
    if feature.get("type") not in _SUPPORTED:
        raise ValueError("Native history deletion and reordering currently support mapped Hole and Fillet or Chamfer features only.")
    return binding


def classify_history(trace, before, after, mapping):
    previous, old_ids = _features(before)
    following, new_ids = _features(after)
    if old_ids == new_ids:
        return None
    removed = set(old_ids) - set(new_ids)
    added = set(new_ids) - set(old_ids)
    if added:
        return None
    old = {feature["id"]: feature for feature in previous}
    if any(feature != old[feature["id"]] for feature in following):
        raise ValueError("History edits combined with feature changes cannot round-trip atomically yet.")
    rest_before, rest_after = copy.deepcopy(before), copy.deepcopy(after)
    rest_before.pop("features", None)
    rest_after.pop("features", None)
    if removed:
        if [ident for ident in old_ids if ident not in removed] != new_ids:
            raise ValueError("Deletion cannot simultaneously reorder history.")
        removed_features = [f for f in previous if f["id"] in removed]
        removed_bindings = [_binding(f, trace, mapping) for f in removed_features]
        feature, binding = removed_features[0], removed_bindings[0]
        names = {name for f in removed_features for name in f.get("param_names", [])}
        # The native engine may retain or remove model parameters owned by the deleted feature.
        original_params = rest_before.get("params", [])
        after_params = rest_after.get("params", [])
        if after_params != original_params:
            retained = {param["name"] for param in after_params}
            dropped = {param["name"] for param in original_params} - retained
            if not dropped <= names:
                raise ValueError("Deleting this feature also changes unrelated parameters.")
            rest_before["params"] = [param for param in original_params if param["name"] not in dropped]
        deleted_names = dict(rest_before.get("deleted_feature_names", {}))
        for deleted in removed_features:
            deleted_names[str(deleted["id"])] = deleted.get("name", "")
        if rest_after.get("deleted_feature_names") == deleted_names:
            rest_before["deleted_feature_names"] = deleted_names
        if rest_before != rest_after:
            raise ValueError("Deleting this feature also changes unrelated native state.")
        title = feature.get("name") or binding["kind"]
        return {"change": {"remove": {"feature": binding["key"], "title": title,
                **({"native_removed": [b["key"] for b in removed_bindings]} if len(removed_bindings) > 1 else {})}},
                "note": f"Deleted {title} in SolidCraft; the source script was updated."}
    if rest_before != rest_after:
        raise ValueError("Reordering with other native state changes cannot round-trip yet.")
    # Recognize an actual single-element move, not a generic permutation.
    candidates = []
    for ident in old_ids:
        if [item for item in old_ids if item != ident] == [item for item in new_ids if item != ident]:
            feature = old[ident]
            if feature.get("type") in _SUPPORTED:
                candidates.append(feature)
    if not candidates:
        raise ValueError("This native reorder is not a single mapped Hole, Fillet or Chamfer move.")
    feature = candidates[0]
    binding = _binding(feature, trace, mapping)
    index = new_ids.index(feature["id"])
    target = mapping.get("features", {}).get(str(new_ids[index + 1])) if index + 1 < len(new_ids) else None
    if index + 1 < len(new_ids) and not target:
        raise ValueError("The reorder destination has no source mapping.")
    title = feature.get("name") or binding["kind"]
    alternatives = []
    for other in candidates[1:]:
        other_binding = _binding(other, trace, mapping)
        at = new_ids.index(other['id'])
        following_binding = mapping.get('features', {}).get(str(new_ids[at+1])) if at+1 < len(new_ids) else None
        if at+1 < len(new_ids) and not following_binding:
            continue
        alternatives.append({'change': {'reorder': {'feature': other_binding['key'],
            'title': other.get('name') or other_binding['kind'], 'before': following_binding['key'] if following_binding else None}},
            'note': f"Reordered {other.get('name') or other_binding['kind']} in SolidCraft."})
    # Dependency validation, source hash checks, rebuild and rollback belong to tracer.reorder.
    return {"change": {"reorder": {"feature": binding["key"], "title": title,
                                     "before": target["key"] if target else None}},
            "note": f"Reordered {title} in SolidCraft; the source script was updated.",
            **({"alternatives": alternatives} if alternatives else {})}


def _number(value):
    import math
    result = float(value)
    if not math.isfinite(result):
        raise ValueError("Pattern values must be finite numbers.")
    return result


def pattern_command(feature, mapping, trace=None):
    """Translate one appended native feature pattern to the existing source command."""
    forbidden = set(feature) - {'id', 'name', 'suppressed', 'param_names', 'type', 'features', 'pattern', 'blend_copies_together'}
    if forbidden or feature.get('suppressed') or feature.get('blend_copies_together', True) is not True:
        raise ValueError("Only joined single-feature patterns without skips or overrides round-trip.")
    ids = feature.get('features', [])
    if len(ids) != 1:
        raise ValueError("Only a pattern of one mapped feature round-trips.")
    seed = mapping.get('features', {}).get(str(ids[0]))
    if not seed or seed.get('kind') not in ('Hole', 'Boss-Extrude', 'Cut-Extrude', 'Boss-Revolve', 'Cut-Revolve'):
        raise ValueError("The pattern seed is not a supported mapped source feature.")
    seed_row = seed['key']
    if seed.get('kind') in ('Boss-Extrude', 'Cut-Extrude', 'Boss-Revolve', 'Cut-Revolve'):
        if not trace:
            raise ValueError('Pattern seed needs its traced source consumer.')
        import ast
        source = next((item for item in trace.get('features', []) if item['key'] == seed['key']), {})
        rows = {item['key']: item for item in trace.get('rows', [])}
        consumers = []
        for key in source.get('rows', []):
            try:
                statement = ast.parse(rows[key]['code']).body[0]
            except (KeyError, SyntaxError, IndexError):
                continue
            value = getattr(statement, 'value', None)
            if isinstance(statement, ast.Assign) and isinstance(value, ast.BinOp) and isinstance(value.op, (ast.Sub, ast.Add)):
                consumers.append(key)
            elif isinstance(statement, ast.AugAssign) and isinstance(statement.op, (ast.Sub, ast.Add)):
                consumers.append(key)
        if len(consumers) != 1:
            raise ValueError('Pattern seed needs one explicit additive or subtractive source consumer; whole-body copies are unsupported.')
        seed_row = consumers[0]
    spec = feature.get('pattern', {})
    if spec.get('type') == 'rectangular':
        if set(spec) - {'type', 'dir1', 'count1', 'spacing1'}:
            raise ValueError("Only one-direction linear patterns round-trip.")
        vector = spec.get('dir1')
        axes = {(1, 0, 0): ('X', 1), (-1, 0, 0): ('X', -1), (0, 1, 0): ('Y', 1), (0, -1, 0): ('Y', -1), (0, 0, 1): ('Z', 1), (0, 0, -1): ('Z', -1)}
        axis = axes.get(tuple(vector or []))
        if axis is None:
            raise ValueError("Linear patterns must follow a world axis.")
        count = _number(spec['count1'])
        inputs = {'type': 'linear', 'direction': axis[0], 'spacing': str(axis[1] * _number(spec['spacing1'])), 'count': str(int(count))}
    elif spec.get('type') == 'circular':
        if set(spec) - {'type', 'origin', 'axis', 'count', 'angle'} or spec.get('origin') != [0, 0, 0] or spec.get('axis') != [0, 0, 1]:
            raise ValueError("Circular patterns currently round-trip only about the world Z axis at the origin.")
        count = _number(spec['count'])
        angle = _number(spec.get('angle', 360))
        if not 0 < angle <= 360:
            raise ValueError("Circular pattern angle must be between zero and 360 degrees.")
        inputs = {'type': 'circular', 'count': str(int(count)), 'angle': str(angle)}
    else:
        raise ValueError("Unsupported native pattern type.")
    if count != int(count) or not 2 <= count <= 1000:
        raise ValueError("Pattern count must be an integer between 2 and 1000.")
    return {'command': 'pattern', 'feature': {'row': seed_row, 'name': 'Pattern seed'}, 'selection': [], 'inputs': inputs}


def pattern_seed_hole_edit(feature, row):
    """Read the command emitter's named cutter without removing its source binding.

    Pattern names its original tool with ``part -= (seed := cutter)``. The
    generic command reader does not currently look through that assignment.
    Read an AST copy only; source writes continue to use the original row.
    """
    import ast
    from cad.edit import commands
    text = row.get('code', '')
    try:
        tree = ast.parse(text)
    except SyntaxError:
        return feature.get('edit', {})
    if len(tree.body) != 1:
        return feature.get('edit', {})
    statement = tree.body[0]
    value = getattr(statement, 'value', None)
    if not (isinstance(statement, ast.AugAssign) and isinstance(statement.op, ast.Sub)
            and isinstance(value, ast.NamedExpr) and isinstance(value.target, ast.Name)):
        return feature.get('edit', {})
    cylinders = [node for node in ast.walk(value.value)
                 if isinstance(node, ast.Call) and commands._call_name(node) == 'Cylinder']
    if len(cylinders) != 1 or any(isinstance(node, ast.Call) and commands._call_name(node) == 'Cone'
                                    for node in ast.walk(value.value)):
        return feature.get('edit', {})
    inputs = {item['label']: item['value'] for item in row.get('inputs', [])}
    if 'Diameter' not in inputs or 'Depth' not in inputs:
        return feature.get('edit', {})
    statement.value = value.value
    read = commands.read_feature(statement, text, {
        ('Cylinder', 'radius'): inputs['Diameter'] / 2,
        ('Cylinder', 'height'): inputs['Depth'],
    }, 'mm')
    return {'command': read.command, 'values': read.values} if read else feature.get('edit', {})


def pattern_projection(feature, trace, native_features):
    """Project source patterns written by commands.pattern; reject ambiguous seed ownership."""
    import ast
    edit = feature.get('edit', {})
    values = edit.get('values', {})
    seed_name = edit.get('keeps')
    seeds = []
    for candidate in trace.get('features', []):
        if candidate['key'] == feature['key']:
            break
        try:
            tree = ast.parse(candidate.get('text', ''))
        except SyntaxError:
            continue
        # A separately built extrusion/revolution already has a tool name, so
        # commands._tool reuses that assignment instead of adding a walrus.
        assigned_tool = (candidate.get('kind') in ('Boss-Extrude', 'Cut-Extrude', 'Boss-Revolve', 'Cut-Revolve')
                         and len(tree.body) == 1 and isinstance(tree.body[0], ast.Assign)
                         and len(tree.body[0].targets) == 1 and isinstance(tree.body[0].targets[0], ast.Name)
                         and tree.body[0].targets[0].id == seed_name
                         and isinstance(tree.body[0].value, ast.Call)
                         and isinstance(tree.body[0].value.func, ast.Attribute)
                         and tree.body[0].value.func.attr in ('extrude', 'revolve'))
        if assigned_tool or any(isinstance(node, ast.NamedExpr) and isinstance(node.target, ast.Name) and node.target.id == seed_name for node in ast.walk(tree)):
            seeds.append(candidate)
    if len(seeds) != 1:
        raise ValueError("Pattern source must name one previously mapped feature tool.")
    ids = [int(ident) for ident, binding in native_features.items() if binding.get('key') == seeds[0]['key'] and binding.get('kind') != 'Sketch']
    if len(ids) != 1:
        raise ValueError("Pattern seed has no unique native feature.")
    if values.get('direction2') or values.get('reverse') and values.get('type') == 'circular':
        raise ValueError("Two-direction and reversed circular patterns are not supported yet.")
    params = {'features': [str(ident) for ident in ids], 'name': feature.get('named') or 'Pattern'}
    count = _number(values['count'])
    if count != int(count) or not 2 <= count <= 1000:
        raise ValueError("Pattern count must be an integer between 2 and 1000.")
    if values.get('type') == 'linear':
        axis = values.get('direction', 'X')
        if axis not in ('X', 'Y', 'Z'):
            raise ValueError("Pattern direction must be a world axis.")
        direction = [0, 0, 0]; direction['XYZ'.index(axis)] = 1
        spacing = abs(_number(values['spacing'])) * (-1 if values.get('reverse') else 1)
        return 'solid.pattern.rectangular', {**params, 'dir1': direction, 'count1': int(count), 'spacing1': spacing}
    if values.get('type') == 'circular' and values.get('axis', 'Z') in ('Z', 'Z axis'):
        return 'solid.pattern.circular', {**params, 'axis': 'Z', 'count': int(count), 'angle': _number(values.get('angle', 360))}
    raise ValueError("Only world-Z circular patterns currently project natively.")


def _revolve_sign(points, curves, start, end):
    """Native SketchNormal rotates every profile toward its sketch normal.

    A single source revolve shares one directed axis. Prove all polygonal
    regions are on the same side; opposite-side and curved profiles remain
    unsupported for partial sweeps rather than guessing a centroid.
    """
    dx, dy = end[0]-start[0], end[1]-start[1]
    if dx*dx+dy*dy < 1e-18:
        raise ValueError('Revolution axis has no direction.')
    signs = set()
    for curve in curves:
        if curve.get('construction'):
            continue
        if curve.get('type') != 'line':
            raise ValueError('Partial revolutions currently require polygonal profiles on one side of the axis.')
        for index in (curve['a'], curve['b']):
            x, y = points[index]
            cross = dx*(y-start[1])-dy*(x-start[0])
            if abs(cross) > 1e-9:
                signs.add(1 if cross > 0 else -1)
    if len(signs) != 1:
        raise ValueError('Partial revolution profiles must lie on one side of the axis.')
    return signs.pop()


def revolve_projection(feature, row, view, sid, steps=None):
    values = feature.get('edit', {}).get('values', {})
    if values.get('direction2') or values.get('end') == 'mid':
        raise ValueError('Only one-sided revolutions project natively yet.')
    axis_id = values.get('axis')
    curve = next((c for c in view['state']['curves'] if c['id'] == axis_id), None)
    if not curve or curve['kind'] != 'line':
        raise ValueError('Revolution axis must be a traced sketch line.')
    angle = _number(values['angle'])
    if values.get('reverse'):
        angle = -angle
    if abs(angle) != 360:
        state = view['state']
        indices = {p['id']: i for i, p in enumerate(state['points'])}
        points = [[p['x'], p['y']] for p in state['points']]
        curves = [dict(type=c['kind'], construction=c.get('construction', False),
                       **({'a': indices[c['start']], 'b': indices[c['end']]} if c['kind'] == 'line' else {}))
                  for c in state['curves']]
        angle *= _revolve_sign(points, curves, points[indices[curve['start']]], points[indices[curve['end']]])
    first = feature.get('edit', {}).get('first', False)
    operation = 'cut' if feature['kind'] == 'Cut-Revolve' else 'new' if first else 'join'
    params = {'sketch': sid, 'axis': {'sketch': sid, 'curve': axis_id}, 'angle': angle,
              'operation': operation, 'name': feature.get('named') or 'Revolve'}
    if first:
        params['body_name'] = 'Part'
    else:
        params['targets'] = ['Part']
    return 'solid.revolve', params


def revolve_source(sketch, feature, params, prefix):
    """Return source consumer lines for a native origin-plane sketch revolution."""
    from studio_solidcraft_sketch_writeback import numeric
    allowed = {'id', 'name', 'type', 'sketch', 'axis', 'angle', 'operation', 'profiles', 'participants', 'targets', 'body_names', 'param_names', 'suppressed', 'convention', 'join_profile_arcs', 'join_profile_curves'}
    if set(feature) - allowed or feature.get('suppressed'):
        raise ValueError('Only a one-sided simple revolution round-trips yet.')
    if feature.get('operation') not in ('join', 'cut') or feature.get('sketch') != sketch['id'] or feature.get('profiles', {'type': 'all'}) != {'type': 'all'}:
        raise ValueError('Revolution must join/cut all regions of its origin-plane sketch.')
    if feature.get('convention', 'sketch_normal') != 'sketch_normal':
        raise ValueError('Legacy revolution conventions do not round-trip.')
    angle = numeric(feature.get('angle', 360), params)
    axis = feature.get('axis', {})
    state = sketch['sketch']
    lines = []
    if axis.get('type') in ('sketch', 'sketch_line') or 'curve' in axis:
        curve_id = axis.get('curve')
        index = next((i for i, c in enumerate(state['curves']) if c['id'] == curve_id and c['type'] == 'line'), None)
        if index is None or axis.get('sketch', sketch['id']) != sketch['id']:
            raise ValueError('Revolution axis must belong to its profile sketch.')
        curve = state['curves'][index]
        start = [float(numeric(value, params)) for value in state['points'][curve['a']]['pos']]
        end = [float(numeric(value, params)) for value in state['points'][curve['b']]['pos']]
        axis_code = f'{prefix}_axis'
        lines.append(f'{axis_code} = {prefix}.line({tuple(start)!r}, {tuple(end)!r}, construction=True)')
    else:
        plane = sketch['plane']
        frames = {'XY': ([1, 0, 0], [0, 1, 0]), 'XZ': ([1, 0, 0], [0, 0, -1]), 'YZ': ([0, 1, 0], [0, 0, 1])}
        if plane.get('type') == 'origin' and plane.get('name') in frames:
            x, y = frames[plane['name']]
            plane_origin = [0, 0, 0]
        elif plane.get('type') == 'placed':
            x, y = plane.get('x_dir'), plane.get('y_dir')
            plane_origin = plane.get('origin')
        else:
            raise ValueError('Revolution needs an origin or exactly placed source sketch plane.')
        if any(not isinstance(vector, list) or len(vector) != 3 for vector in (x, y, plane_origin)):
            raise ValueError('The source sketch plane is invalid.')
        x, y, plane_origin = [[_number(value) for value in vector] for vector in (x, y, plane_origin)]
        if abs(sum(value*value for value in x)-1)>1e-8 or abs(sum(value*value for value in y)-1)>1e-8 or abs(sum(a*b for a,b in zip(x,y)))>1e-8:
            raise ValueError('The source sketch plane must be orthonormal.')
        if axis.get('type') == 'world':
            direction = {'X': [1, 0, 0], 'Y': [0, 1, 0], 'Z': [0, 0, 1]}.get(axis.get('axis'))
            origin = [0, 0, 0]
        elif axis.get('type') == 'sketch_axis':
            direction = x if axis.get('axis') == 'x' else y if axis.get('axis') == 'y' else None
            origin = plane_origin
        elif axis.get('type') == 'fixed':
            origin, direction = axis.get('origin'), axis.get('dir')
        else:
            raise ValueError('Only world, sketch or fixed in-plane revolution axes round-trip.')
        if not direction or not origin:
            raise ValueError('Revolution axis is invalid.')
        normal = [x[1]*y[2]-x[2]*y[1], x[2]*y[0]-x[0]*y[2], x[0]*y[1]-x[1]*y[0]]
        dot = lambda a,b: sum(float(u)*v for u,v in zip(a,b))
        local_origin = [float(value)-base for value,base in zip(origin,plane_origin)]
        if abs(dot(direction,normal)) > 1e-9 or abs(dot(local_origin,normal)) > 1e-9:
            raise ValueError('Revolution axis must lie in the profile plane.')
        start = [dot(local_origin,x),dot(local_origin,y)]
        end = [start[0]+dot(direction,x),start[1]+dot(direction,y)]
        axis_code = f'{prefix}_axis'
        lines.append(f'{axis_code} = {prefix}.line({tuple(start)!r}, {tuple(end)!r}, construction=True)')
    if abs(float(angle)) != 360:
        points = [[float(numeric(v, params)) for v in p['pos']] for p in state['points']]
        angle = repr(float(angle) * _revolve_sign(points, state['curves'], start, end))
    lines.append(f'{prefix}_solid = native_bd.revolve({prefix}.faces(), axis={prefix}.axis({axis_code}), revolution_arc={angle})')
    return lines


def remap_bindings(trace, projected, native_document, previous=None):
    """Match current source history to surviving native IDs, never compact IDs."""
    import json
    document = json.loads(native_document) if isinstance(native_document, str) else native_document
    expected = sorted(projected.get('features', {}).items(), key=lambda item: int(item[0]))
    actual = document.get('features', [])
    kinds = {'Sketch':'sketch', 'Boss-Extrude':'extrude', 'Cut-Extrude':'extrude',
             'Boss-Revolve':'revolve', 'Cut-Revolve':'revolve', 'Hole':'hole',
             'Fillet':'fillet', 'Chamfer':'chamfer', 'Pattern':'pattern', 'Delete Face':'delete_face',
             'Offset Face':'extrude', 'Face Outline':'sketch'}
    if len(expected) != len(actual) or any(kinds.get(binding['kind']) != feature.get('type') for (_,binding),feature in zip(expected,actual)):
        raise ValueError('Source and native feature histories have different structures.')
    features = {str(feature['id']): binding for (_,binding),feature in zip(expected,actual)}
    source_native = {binding['key']: feature for (_,binding),feature in zip(expected,actual) if binding['kind'] not in ('Sketch', 'Face Outline')}
    names = {p['name'] for p in document.get('params', [])}
    parameters = {}
    for name,binding in projected.get('parameters', {}).items():
        if name in names and not name.startswith('sc_'):
            parameters[name] = binding
            continue
        row = binding.get('row') or binding.get('input', {}).get('row')
        feature = source_native.get(row)
        target = None
        if feature:
            for field in ('radius','distance','diameter','depth'):
                if name.endswith('_'+field):
                    target = feature.get('extent', {}).get('distance') if field == 'depth' and feature['type']=='extrude' else feature.get(field)
                    break
        if isinstance(target,str) and target in names:
            parameters[target] = binding
        else:
            # A surviving sketch keeps its native identity and dimension order,
            # even after an earlier history deletion compacts projected IDs.
            import re
            match = re.match(r'sc_s(\d+)_',name)
            owner = next((f for (generated,_),f in zip(expected,actual) if match and generated == match[1]),None)
            mapped = f"sc_s{owner['id']}_"+name[match.end():] if owner else None
            if mapped in names:
                parameters[mapped] = binding
            elif name in names and (previous or {}).get('parameters', {}).get(name) == binding:
                parameters[name] = binding
    return {'features':features,'parameters':parameters}


def history_proposal(trace, before, after, mapping, document, native_export, classified, native_bindings):
    """Plan, compare and return one atomic splice without writing project bytes."""
    if classified.get('alternatives'):
        attempts = [{k:v for k,v in classified.items() if k != 'alternatives'}, *classified['alternatives']]
        errors = []
        for attempt in attempts:
            try:
                return history_proposal(trace,before,after,mapping,document,native_export,attempt,native_bindings)
            except ValueError as error:
                if 'source changed' in str(error).lower():
                    raise
                errors.append(str(error))
        raise ValueError('No dependency-preserving native reorder matched the source: '+ '; '.join(errors))
    import json
    import math
    import tempfile
    from pathlib import Path
    import build123d as bd
    from cad.edit import service, tracer, deleting, commands
    script = service.script_for(document)
    if script is None:
        raise ValueError('Native history has no source script.')
    script = script.resolve(); root = service.project_root(script).resolve()
    files = trace.get('files') or {}
    def changed():
        return not files or any(service._hash_inside(root,name) != digest for name,digest in files.items())
    if changed():
        raise ValueError('The source changed before native history editing.')
    source = script.read_bytes().decode('utf-8')
    features = {f['key']:f for f in trace.get('features',[])}
    change = classified['change']
    spec = change.get('remove') or change.get('reorder')
    selected = [features[key] for key in spec.get('native_removed',[spec['feature']])]
    rel = script.relative_to(root).as_posix()
    if any(f.get('file') != rel for f in selected):
        raise ValueError('Native history only edits this source file.')
    lines = sorted({line for f in selected for line in tracer._feature_lines(f,rel,spec['title'],'edit')})
    if 'remove' in change:
        finishing = {int(f['line']) for f in selected if f['kind'] in ('Fillet','Chamfer')}
        candidate,_ = deleting.native_delete(source,lines,spec['title'],str(script),finishing_lines=finishing)
    else:
        feature = selected[0]
        lines += tracer._sketch_lines(feature,rel,str(script),source)
        target = features.get(spec.get('before'))
        to = None
        if target:
            if target.get('file') != rel:
                raise ValueError('Native reorder cannot cross files.')
            to = min([int(target['line'])] + tracer._feature_lines(target,rel,spec['title'],'move') + tracer._sketch_lines(target,rel,str(script),source))
        candidate,_ = deleting.native_move(source,lines,spec['title'],to,str(script))
    request = {'script':str(script),'root':str(root),'mesh':False,'document':trace.get('document')}
    try:
        tracer.UNSAVED[str(script)] = candidate
        evaluated = tracer.trace(request)
        if not evaluated.get('ok'):
            raise ValueError(evaluated.get('error','Native history candidate does not build.'))
        shape = tracer.STATE[str(script)]['shape']
        projected = native_bindings(evaluated)
        remap_bindings(evaluated,projected,after,mapping)
    finally:
        tracer.UNSAVED.clear()
        tracer.trace(request)
    with tempfile.TemporaryDirectory(prefix='studio-history-') as folder:
        saved,output = Path(folder)/'native.json',Path(folder)/'native.step'
        saved.write_text(json.dumps(after))
        native_export(saved,output)
        native = bd.import_step(output)
    drift = (native-shape).volume+(shape-native).volume
    if not math.isfinite(drift) or drift > 1e-6 or len(native.solids()) != len(shape.solids()):
        raise ValueError('Native and source history results differ; source was not changed.')
    if changed():
        raise ValueError('The source changed while validating native history.')
    return {'change':{'native_splice':{'file':rel,'hunks':commands.hunks(source,candidate)}}, 'note':classified['note']}
