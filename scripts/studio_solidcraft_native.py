"""Compile traced planar script features into disposable native SolidCraft history."""
import math
import re


class Unsupported(ValueError):
    """The trace cannot yet be represented without losing modeling intent."""


def uses(view):
    """The features made of a sketch, with the areas of it each names."""
    return view.get('users') or [{'row': view.get('consumed'), 'regions': None}]


def picked_profiles(view, row):
    regions = next(use['regions'] for use in uses(view) if use['row'] == row)
    if regions is None:
        return {'type': 'all'}
    picks = [{'type': 'points', 'points': [each['near']]} if each['near'] else {'type': 'curves', 'loops': [each['curves']]} for each in regions]
    return picks[0] if len(picks) == 1 else {'type': 'mixed', 'picks': picks}


def projection(trace, steps=None, *, bindings_only=False):
    if trace.get('units', 'mm') != 'mm':
        raise Unsupported('Native script projection currently supports millimeter scripts only.')
    if trace.get('components'):
        from studio_solidcraft_assembly import projection as assembly_projection
        return assembly_projection(trace, steps, bindings_only=bindings_only)
    commands, parameters, features = [], {}, {}
    known = {p['name']: p for p in trace['params']}
    if len(known) != len(trace['params']):
        raise Unsupported('Duplicate source parameter names are not supported.')

    def command(name, params):
        commands.append({'command': name, 'params': params})

    def parameter(name, expression, binding=None):
        # A Python parameter is one source-owned value, even when several sketch
        # dimensions or feature depths refer to it. Native edits must retain that sharing.
        source = known.get(str(expression))
        if source and binding and binding.get('literal') == source['id'] and binding.get('scale', 1) == 1:
            return str(expression)
        command('parameters.add', {'name': name, 'expression': str(expression), 'unit': ''})
        if binding:
            parameters[name] = {**binding, **({'expression': str(expression)} if binding.get('row') or binding.get('input') else {})}
        return name

    for p in trace['params']:
        parameter(p['name'], p['value'], {'literal': p['id']})

    def expression(item):
        formula = item.get('formula', '')
        names = set(re.findall(r'[A-Za-z_]\w*', formula))
        return formula if formula and names <= known.keys() else str(item['value'])

    def binding(item, row, index, scale=1):
        result = {'row': row['key'], 'index': index, 'scale': scale}
        if item.get('literal'):
            result['literal'] = item['literal']
        elif item.get('formula') in known:
            result['literal'] = known[item['formula']]['id']
        else:
            result['input'] = {'row': row['key'], 'index': index}
        return result

    rows = {r['key']: r for r in trace['rows']}
    # An inline Plane.offset() is traced on the sketch's own line. It positions the
    # sketch and has no separate solid feature. Carry its source formula into that plane.
    sketch_sites = {(s['file'], s['line']): s for s in trace['sketches'] if s.get('consumed')}
    offsets = {}
    for feature in trace['features']:
        site = feature['file'], feature['line']
        if feature['kind'] != 'Plane' or site not in sketch_sites:
            continue
        row = rows[feature['key']]
        items = [(i, item) for i, item in enumerate(row['inputs']) if item['label'] == 'Offset Distance']
        frame = sketch_sites[site]['state']['frame']
        traced = feature.get('plane', {})
        if len(items) == 1 and all(
            len(traced.get(axis, [])) == 3 and all(
                math.isclose(a, b, abs_tol=1e-8) for a, b in zip(traced[axis], frame[axis])
            )
            for axis in ('origin', 'x', 'z')
        ):
            offsets[site] = row, *items[0]
    # The sketch each script line drew, for a feature that uses it again.
    drawn = {}

    def extrusion(number, feature, row, sid, eid, profiles):
        height = row['inputs'][0]
        if height['label'] != 'Height' or not math.isfinite(height['value']) or height['value'] == 0:
            raise Unsupported('Only finite distance extrusions are supported.')
        scale = -1 if height['value'] < 0 else 1
        expr = expression(height)
        distance = parameter(f'sc_f{eid}_depth', f'-({expr})' if scale == -1 else expr, binding(height, row, 0, scale))
        first_body = not any(item['kind'] != 'Sketch' for item in features.values())
        operation = 'cut' if feature['kind'] == 'Cut-Extrude' else ('new_body' if first_body else 'join')
        command('timeline.add', {'feature': {'id': eid, 'name': feature.get('named') or f"{feature['kind']} {number+1}", 'type': 'extrude', 'sketch': sid, 'extent': {'convention': 'total_distance', 'direction': 'negative' if scale == -1 else 'positive', 'distance': distance}, 'operation': operation, 'profiles': profiles, 'body_names': ['Part'] if first_body else [], 'participants': [] if first_body else ['Part'], 'suppressed': False}})
        features[str(eid)] = {k: feature[k] for k in ('key', 'file', 'line', 'kind')}

    next_id = 1
    for number, feature in enumerate(trace['features']):
        if feature.get('suppressed'):
            raise Unsupported('Suppressed source features are not supported yet.')
        if feature['kind'] == 'Plane' and (feature['file'], feature['line']) in offsets:
            continue
        if feature['kind'] == 'Pattern':
            if not bindings_only:
                from studio_solidcraft_history_writeback import pattern_projection
                name, params = pattern_projection(feature, trace, features)
                command(name, params)
            features[str(next_id)] = {k: feature[k] for k in ('key', 'file', 'line', 'kind')}
            next_id += 1
            continue
        if feature['kind'] == 'Delete Face':
            if not bindings_only:
                from studio_solidcraft_finishing import delete_face_projection
                if steps is None:
                    raise Unsupported('Delete Face projection requires executed source faces.')
                name, params = delete_face_projection(feature, rows[feature['key']], steps)
                command(name, params)
            features[str(next_id)] = {k: feature[k] for k in ('key', 'file', 'line', 'kind')}
            next_id += 1
            continue
        if feature['kind'] == 'Offset Face':
            if not bindings_only:
                from studio_solidcraft_finishing import pulled_face_projection
                if steps is None:
                    raise Unsupported('Offset Face projection requires executed source faces.')
                command(*pulled_face_projection(feature, rows[feature['key']], steps))
            # SolidCraft holds a pulled face as its outline and the extrude of it.
            made = {k: feature[k] for k in ('key', 'file', 'line', 'kind')}
            features[str(next_id)] = {**made, 'kind': 'Face Outline'}
            features[str(next_id + 1)] = made
            next_id += 2
            continue
        if feature['kind'] in ('Fillet', 'Chamfer'):
            row = rows[feature['key']]
            field = 'radius' if feature['kind'] == 'Fillet' else 'distance'
            label = 'Radius' if field == 'radius' else 'Distance'
            matches = [(i, item) for i, item in enumerate(row['inputs']) if item['label'] == label]
            if len(matches) != 1:
                raise Unsupported('Finishing size has no unique source binding.')
            index, item = matches[0]
            value = parameter(f'sc_f{number}_{field}', expression(item), binding(item, row, index))
            if not bindings_only:
                from studio_solidcraft_finishing import finishing_projection
                if steps is None:
                    raise Unsupported('Finishing projection requires executed edge selections.')
                name, params = finishing_projection(feature, row, steps)
                params[field] = value
                command(name, params)
            features[str(next_id)] = {k: feature[k] for k in ('key', 'file', 'line', 'kind')}
            next_id += 1
            continue
        if feature['kind'] == 'Hole':
            if steps is None and not bindings_only:
                raise Unsupported('Hole projection requires the exact executed cutter placement.')
            row = rows[feature['key']]
            edit = feature.get('edit', {})
            if edit.get('command') != 'hole':
                from studio_solidcraft_history_writeback import pattern_seed_hole_edit
                edit = pattern_seed_hole_edit(feature, row)
            drilled = edit.get('values', {}).get('type') == 'drilled'
            if edit.get('command') != 'hole' or not (drilled or edit.get('values', {}).get('type') == 'simple'):
                raise Unsupported('Only simple cylindrical holes round-trip currently.')
            params = {'name': feature.get('named') or 'Hole', 'type': 'simple', 'targets': ['Part'],
                      **({'type': 'drilled', 'tip_angle': edit['values']['tip_angle']} if drilled else {})}
            if not bindings_only:
                import build123d as bd
                cuts = [steps[i] for i in row['steps'] if steps[i]['op'] == 'cut']
                if len(cuts) != 1:
                    raise Unsupported('Multiple hole cutters are not supported yet.')
                tool = dict(cuts[0]['args']).get('other')
                if drilled:
                    walls = [f for f in tool.faces() if f.geom_type == bd.GeomType.CYLINDER]
                    tops = [f for f in tool.faces() if f.geom_type == bd.GeomType.PLANE]
                    if len(walls) != 1 or len(tops) != 1:
                        raise Unsupported('A drilled hole must be one cylinder with one point.')
                    frame = bd.Plane(origin=tops[0].center(), z_dir=tops[0].normal_at())
                elif isinstance(tool, bd.Cylinder):
                    frame = bd.Plane(tool.location)
                else:
                    raise Unsupported('Hole cutter must be a single exact cylinder.')
                position = list(frame.origin)
                direction = list(-frame.z_dir)
                params.update(position=position, direction=direction)
            for label, field in [('Diameter', 'diameter'), ('Depth', 'depth')]:
                if field == 'depth' and edit['values'].get('through'):
                    continue
                items = [(i, item) for i, item in enumerate(row['inputs']) if item['label'] == label]
                if not items:
                    if field == 'depth' and edit['values'].get('through'):
                        continue
                    raise Unsupported(f'Hole has no {label} binding.')
                index, item = items[0]
                # A drilled hole's sizes each stand in two places, so no single number is bound to them.
                params[field] = parameter(f'sc_h{number}_{field}', expression(item), None if drilled else binding(item, row, index))
            if not bindings_only:
                command('solid.hole', params)
            # Every preceding planar feature owns one sketch and one extrusion.
            hid = next_id
            next_id += 1
            features[str(hid)] = {k: feature[k] for k in ('key', 'file', 'line', 'kind')}
            continue
        standalone = feature['kind'] == 'Sketch'
        if feature['kind'] not in ('Sketch', 'Boss-Extrude', 'Cut-Extrude', 'Boss-Revolve', 'Cut-Revolve'):
            raise Unsupported(f"Native projection does not support {feature['kind']} yet.")
        row = rows.get(feature['key'], {'key': feature['key'], 'inputs': []})
        candidates = [s for s in trace['sketches'] if s['file'] == feature['file'] and s['line'] == feature['line']] if standalone else [s for s in trace['sketches'] if any(use['row'] == row['key'] for use in uses(s))]
        if len(candidates) != 1:
            raise Unsupported('An extrusion must consume exactly one traced sketch.')
        view = candidates[0]
        state = view['state']
        if not state or state.get('errors'):
            raise Unsupported('Sketch did not solve.')
        drawn_at = view['file'], view['line']
        again = drawn.get(drawn_at)
        if again:
            if feature['kind'] not in ('Boss-Extrude', 'Cut-Extrude'):
                raise Unsupported('Only extrusions share a sketch yet.')
            sid, eid = again, next_id
            next_id += 1
            extrusion(number, feature, row, sid, eid, picked_profiles(view, row['key']))
            continue
        sid, eid = next_id, next_id + 1
        next_id += 1 if standalone else 2
        drawn[drawn_at] = sid
        points = [{'id': 'origin' if p['id'] == 'Origin' else p['id'], 'pos': [p['x'], p['y']], 'fixed': p['fixed']} for p in state['points']]
        pi = {p['id']: i for i, p in enumerate(state['points'])}
        ci = {c['id']: i for i, c in enumerate(state['curves'])}
        curves, constraints = [], []
        def constraint(kind, **data):
            constraints.append({'id': f'k{len(constraints)+1}', 'type': kind, **data})
        for c in state['curves']:
            result = {'id': c['id'], 'type': c['kind'], 'construction': c['construction']}
            if c['kind'] == 'line':
                result.update(a=pi[c['start']], b=pi[c['end']])
            elif c['kind'] == 'circle':
                result.update(c=pi[c['center']], r=c['radius'])
            elif c['kind'] == 'arc':
                a, b = c['start'], c['end']
                if c.get('clockwise'):
                    a, b = b, a
                result.update(c=pi[c['center']], a=pi[a], b=pi[b])
            else:
                raise Unsupported(f"Sketch curve {c['kind']} is not supported.")
            curves.append(result)
        for rel in state['relations']:
            kind, refs = rel['kind'], rel['refs']
            if kind == 'coincident':
                point, other = refs if refs[0] in pi else reversed(refs)
                if other in ci:
                    constraint('point_on_curve', p=pi[point], c=ci[other])
                else:
                    constraint(kind, p=pi[point], q=pi[other])
            elif kind in ('horizontal', 'vertical'):
                constraint(kind, l=ci[refs[0]])
            elif kind in ('equal', 'tangent', 'parallel', 'perpendicular', 'concentric', 'collinear'):
                constraint(kind, a=ci[refs[0]], b=ci[refs[1]])
            else:
                raise Unsupported(f'Sketch relation {kind} is not supported.')
        for di, d in enumerate(state['dimensions']):
            kind, refs = d['kind'], d['refs']
            index = next((i for i, x in enumerate(row['inputs']) if x['label'] == f"{d['id']}@{view['name']}"), None)
            if index is None and not standalone:
                raise Unsupported('Sketch dimension has no source input binding.')
            sign = d.get('data', {}).get('sign', 1) if kind in ('horizontal_distance', 'vertical_distance') else 1
            formula = expression(d)
            name = parameter(f'sc_s{sid}_d{di+1}', formula if sign == 1 else f'-({formula})', (binding(d, row, index, sign) if not standalone or d.get('literal') else None))
            data = {'param': name, 'value': d['value'] * sign}
            if kind == 'length':
                constraint('length', l=ci[refs[0]], **data)
            elif kind in ('radius', 'diameter'):
                constraint(kind, c=ci[refs[0]], **data)
            elif kind in ('horizontal_distance', 'vertical_distance', 'distance'):
                native = {'horizontal_distance': 'distance_x', 'vertical_distance': 'distance_y', 'distance': 'distance'}[kind]
                constraint(native, p=pi[refs[0]], q=pi[refs[1]], **data)
            elif kind == 'linear_pattern':
                angle = d['data']['angle']
                for a, b, multiple in d['data']['pairs']:
                    for axis, trig in [('x', math.cos), ('y', math.sin)]:
                        factor = multiple * trig(math.radians(angle))
                        param = parameter(f'{name}_{len(constraints)}', f'{name}*{factor}', binding(d, row, index, 1/factor) if factor else None)
                        constraint('distance_'+axis, p=pi[a], q=pi[b], value=d['value']*factor, param=param)
                for a, b in d['data']['radii']:
                    constraint('equal', a=ci[a], b=ci[b])
            else:
                raise Unsupported(f'Sketch dimension {kind} is not supported.')
        frame = state['frame']
        sketch = {'points': points, 'curves': curves, 'constraints': constraints, 'counters': {'p': len(points), 'l': len(curves), 'a': len(curves), 'c': len(curves), 'k': len(constraints)}}
        plane = {'type': 'placed', 'origin': frame['origin'], 'x_dir': frame['x'], 'y_dir': frame['y']}
        offset = offsets.get((view['file'], view['line']))
        if offset:
            offset_row, index, item = offset
            plane['origin'] = [a - b * item['value'] for a, b in zip(frame['origin'], frame['z'])]
            distance = parameter(f'sc_s{sid}_offset', expression(item), binding(item, offset_row, index))
            plane = {'type': 'offset', 'base': plane, 'distance': distance}
        command('timeline.add', {'feature': {'id': sid, 'name': view['name'], 'type': 'sketch', 'plane': plane, 'sketch': sketch, 'suppressed': False}})
        if standalone:
            features[str(sid)] = {k: feature[k] for k in ('key', 'file', 'line', 'kind')}
            continue
        if feature['kind'] in ('Boss-Revolve', 'Cut-Revolve'):
            from studio_solidcraft_history_writeback import revolve_projection
            name, params = revolve_projection(feature, row, view, sid, steps)
            command(name, params)
            features[str(sid)] = {'key': row['key'], 'file': view['file'], 'line': view['line'], 'kind': 'Sketch'}
            features[str(eid)] = {k: feature[k] for k in ('key', 'file', 'line', 'kind')}
            continue
        extrusion(number, feature, row, sid, eid, picked_profiles(view, row['key']))
        features[str(sid)] = {'key': row['key'], 'file': view['file'], 'line': view['line'], 'kind': 'Sketch'}
    if not features:
        raise Unsupported('No supported script features.')
    return {'commands': [] if bindings_only else commands, 'bindings': {'parameters': parameters, 'features': features}}
