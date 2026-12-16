"""Source-owned assemblies: compile component histories and retain instance identity."""
import ast
import io
import tokenize
import copy
import json
import math
import pprint
import re
from pathlib import Path


def source_graph(trace):
    from cad.edit import mates, tracer, service
    script = Path(trace['script']).resolve()
    root = service.project_root(script)
    if not trace.get('files') or any(service._hash_inside(root,name) != digest for name,digest in trace['files'].items()):
        raise ValueError('The assembly source changed. Reload it before editing.')
    source = script.read_text()
    function, returned, children = mates.assembly_of(ast.parse(source))
    variables = [item.id if isinstance(item, ast.Name) else f'_solidcraft_part_{i}' for i,item in enumerate(children.elts)]
    occupied = {n.id for n in ast.walk(function) if isinstance(n,ast.Name)}
    if any(not isinstance(item,ast.Name) and variables[i] in occupied for i,item in enumerate(children.elts)):
        raise ValueError('Assembly source contains a reserved generated instance variable.')
    if len(set(variables)) != len(variables):
        raise ValueError('Repeated assembly instances need distinct source variables.')
    state = tracer.STATE.get(str(script))
    if not state or tracer.LAST.get('files') != trace['files']:
        # The trace script is absolute and its file keys are relative to project_root.
        from cad.edit import service
        root = service.project_root(script)
        try:
            evaluated = tracer.trace({'script': str(script), 'root': str(root), 'mesh': False})
        finally:
            restore = globals().get('_restore_helpers')
            if restore is not None:
                restore()
        if not evaluated.get('ok') or evaluated['files'] != trace['files']:
            raise ValueError('The assembly source changed. Reload it before editing.')
        state = tracer.STATE[str(script)]
    instances = list(state['shape'].children)
    if len(instances) != len(variables):
        raise ValueError('Native assembly source instances must match its Compound children.')
    definitions = {c['label'] or c['name']: c for c in trace['components']}
    if len(definitions) != len(trace['components']) or len({c['name'] for c in trace['components']}) != len(trace['components']):
        raise ValueError('Assembly component definitions need unique names and labels.')
    result = []
    for variable, expression, shape in zip(variables, children.elts, instances):
        component = definitions.get(shape.label)
        if component is None:
            raise ValueError('Each assembly instance must retain its source component label.')
        t = shape.location.wrapped.Transformation()
        matrix = [[t.Value(i+1,j+1) for j in range(4)] for i in range(3)] + [[0,0,0,1]]
        result.append({'variable': variable, 'component': component, 'matrix': matrix,
                       'expression': None if isinstance(expression,ast.Name) else ast.get_source_segment(source,expression)})
    return source, function, returned, result, state


def projection(trace, steps=None, *, bindings_only=False):
    from studio_solidcraft_native import projection as part_projection
    source, function, returned, instances, state = source_graph(trace)
    commands, bindings = [], {'parameters': {}, 'features': {}, 'assembly': {'instances': {}, 'source': trace['script']}}
    definitions = {}
    counts = {}
    next_id = 1
    for instance in instances:
        component = instance['component']
        name = component['name']
        counts[name] = counts.get(name, 0)+1
        instance['occurrence'] = f'{name}:{counts[name]}'
        if name in definitions:
            oid = next_id
            next_id += 1
            commands += [{'command': 'component.activate', 'params': {'component': 'root'}},
                         {'command': 'occurrence.copy', 'params': {'component': name}},
                         {'command': 'occurrence.move', 'params': {'occurrence': instance['occurrence'], 'to_matrix': instance['matrix'], 'capture': False}}]
            bindings['assembly']['instances'][str(oid)] = {'variable': instance['variable'], 'component': name, 'componentId': definitions[name] if name in definitions else cid, 'occurrence': instance['occurrence']}
            continue
        if not component['features']:
            raise ValueError('Imported assembly components have no native source history yet.')
        cid, oid = next_id, next_id+1
        offset = next_id+1
        commands += [{'command': 'component.activate', 'params': {'component': 'root'}},
                     {'command': 'component.create', 'params': {'name': name, 'grounded': False}}]
        local = {**trace, 'components': [], 'features': component['features']}
        local['params'] = [p for p in trace['params'] if p.get('file') == component['file']]
        built = part_projection(local, steps=steps or state['steps'], bindings_only=False)
        names = {cmd['params']['name']: f'c{cid}_{cmd["params"]["name"]}' for cmd in built['commands'] if cmd['command'] == 'parameters.add'}
        def renamed(value):
            if isinstance(value, str):
                if value == 'Part': return name
                return re.sub(r'\b[A-Za-z_]\w*\b', lambda m: names.get(m[0], m[0]), value)
            if isinstance(value, list): return [renamed(v) for v in value]
            if isinstance(value, dict): return {k: renamed(v) for k,v in value.items()}
            return value
        for original in built['commands']:
            command = renamed(copy.deepcopy(original))
            if command['command'] not in ('parameters.add','timeline.add','solid.hole','solid.fillet','solid.chamfer','solid.delete_face'):
                raise ValueError('This assembly component command has no proven native identifier mapping yet.')
            feature = command['params'].get('feature')
            if feature:
                feature['id'] += offset
                feature['component'] = cid
                if isinstance(feature.get('sketch'), int): feature['sketch'] += offset
            commands.append(command)
        for param, binding in built['bindings']['parameters'].items():
            bindings['parameters'][names[param]] = binding
        for ident, binding in built['bindings']['features'].items():
            bindings['features'][str(int(ident)+offset)] = {**binding, 'component': name}
        next_id = max([int(k) for k in built['bindings']['features']], default=0)+offset+1
        definitions[name] = cid
        bindings['assembly']['instances'][str(oid)] = {'variable': instance['variable'], 'component': name, 'componentId': definitions[name] if name in definitions else cid, 'occurrence': instance['occurrence']}
        commands += [{'command': 'occurrence.move', 'params': {'occurrence': instance['occurrence'], 'to_matrix': instance['matrix'], 'capture': False}}]
    commands.append({'command': 'component.activate', 'params': {'component': 'root'}})
    commands.append({'command': 'component.capture_position', 'params': {}})
    commands.append({'command': 'occurrence.ground', 'params': {'occurrence': instances[0]['occurrence'], 'grounded': True}})
    spec = source_spec(source)
    if spec:
        for item in instances:
            commands.append({'command': 'occurrence.ground', 'params': {'occurrence': item['occurrence'], 'grounded': spec['placements'][item['variable']]['grounded']}})
        commands.extend(joint_commands(spec, instances, bindings))
    if trace.get('mates') and not spec:
        raise ValueError('Existing source mates require a supported native joint mapping; they cannot be flattened silently.')
    return {'commands': [] if bindings_only else commands, 'bindings': bindings}


# Kept in the project script so rebuilding/agent editing needs no Studio runtime.
SOURCE_HELPER = '''def _solidcraft_place_assembly(parts, spec):
    import build123d as _bd
    import math as _math
    def frame(value):
        return _bd.Plane(origin=value['origin'], x_dir=value['x'], z_dir=value['z']).location
    for name, item in spec['placements'].items():
        m = item['matrix']
        parts[name].location = frame({'origin': [m[i][3] for i in range(3)],
                                     'x': [m[i][0] for i in range(3)], 'z': [m[i][2] for i in range(3)]})
    solved = {name for name, item in spec['placements'].items() if item['grounded']}
    pending = [joint for joint in spec['joints'] if not joint.get('suppressed')]
    while pending:
        ready = next((j for j in pending if j['a']['part'] in solved and j['b']['part'] not in solved), None)
        if ready is None:
            raise ValueError('Assembly joints must form a tree rooted at a grounded part.')
        a, b = ready['a'], ready['b']
        kind, values = ready['kind'], ready['values']
        if kind not in ('rigid', 'revolute', 'slider', 'cylindrical'):
            raise ValueError('Unsupported assembly joint kind.')
        for value, limits in zip(values, ready['limits']):
            if limits is not None and not limits[0] <= value <= limits[1]:
                raise ValueError('Assembly joint value is outside its limits.')
        angle = ready['angle'] + (values[0] if kind in ('revolute', 'cylindrical') else 0)
        distance = ready['offset'] + (values[0] if kind == 'slider' else values[1] if kind == 'cylindrical' else 0)
        motion = _bd.Location((*ready['offset_xy'], distance)) * _bd.Rot(Z=_math.degrees(angle))
        opposed = _bd.Rot(X=0 if ready['flip'] else 180)
        parts[b['part']].location = parts[a['part']].location * frame(a['frame']) * motion * opposed * frame(b['frame']).inverse()
        solved.add(b['part'])
        pending.remove(ready)
'''


from studio_solidcraft_assembly_faces import SOURCE_FACE_HELPER
SOURCE_HELPER = SOURCE_HELPER.replace("    for name, item in spec['placements'].items():", SOURCE_FACE_HELPER + "    for name, item in spec['placements'].items():").replace("frame(a['frame'])", "attachment(a)").replace("frame(b['frame'])", "attachment(b)")

def source_spec(source):
    for node in ast.parse(source).body:
        if isinstance(node, ast.Assign) and any(isinstance(t, ast.Name) and t.id == 'SOLIDCRAFT_ASSEMBLY' for t in node.targets):
            return ast.literal_eval(node.value)
    return None


def world_frame(frame, matrix):
    def vector(v): return [sum(matrix[i][j]*v[j] for j in range(3)) for i in range(3)]
    return {'origin': [value+matrix[i][3] for i,value in enumerate(vector(frame['origin']))],
            'x': vector(frame['x']), 'z': vector(frame['z'])}


def joint_commands(spec, instances, bindings):
    if not spec: return []
    table = {item['variable']: item for item in instances}
    commands = []
    for joint in spec['joints']:
        if joint['kind'] not in ('rigid','revolute','slider','cylindrical') or joint.get('suppressed'):
            raise ValueError('Unsupported or suppressed source assembly joint.')
        params = {k: joint[k] for k in ('name', 'flip', 'offset', 'angle', 'offset_xy', 'values', 'limits')}
        params['type'] = joint['kind']
        params['offset_x'], params['offset_y'] = params.pop('offset_xy')
        params['angle'] = math.degrees(params['angle'])
        params['values'] = list(params['values'])
        params['limits'] = copy.deepcopy(params['limits'])
        if joint['kind'] in ('revolute', 'cylindrical'):
            params['values'][0] = math.degrees(params['values'][0])
            if params['limits'] and params['limits'][0] is not None:
                params['limits'][0] = [math.degrees(v) for v in params['limits'][0]]
        # Native design angles are radians; command API angles are degrees.
        for side in ('a', 'b'):
            item = table[joint[side]['part']]
            if 'face' in joint[side]:
                from studio_solidcraft_assembly_faces import native_attachment
                params[side] = native_attachment(joint[side], bindings, item['occurrence'])
                x = params[side]['x']
                params[side]['x'] = [sum(item['matrix'][i][j]*x[j] for j in range(3)) for i in range(3)]
            else:
                params[side] = {'occurrence': item['occurrence'], 'frame': world_frame(joint[side]['frame'], item['matrix'])}
        commands.append({'command': 'joint.create', 'params': params})
    return commands


def native_spec(native, mapping, trace=None):
    known = mapping['assembly']['instances']
    occurrences = native.get('occurrences', [])
    if set(map(str, (o['id'] for o in occurrences))) != set(known):
        raise ValueError('Adding/removing assembly components requires a source model reference first.')
    placements = {}
    for item in occurrences:
        allowed = {'id','component','parent','name','transform','base_transform','grounded','bom_type','expressed_moves'}
        if set(item)-allowed or item.get('bom_type') is not None:
            raise ValueError('Occurrence BOM overrides and unknown occurrence properties cannot round-trip yet.')
        expected = known[str(item['id'])]
        if item['component'] != expected['componentId'] or item['name'] != expected['occurrence']:
            raise ValueError('Replacing or renaming an instance requires source-definition mapping.')
        if item.get('parent', 0) or item.get('expressed_moves'):
            raise ValueError('Nested or expression-driven placements are not supported yet.')
        matrix = item['transform']
        placements[known[str(item['id'])]['variable']] = {'matrix': [list(row) for row in zip(*matrix)], 'grounded': item.get('grounded', False)}
    joints = []
    assembly = native.get('assembly', {})
    if set(assembly)-{'joints'}:
        raise ValueError('Assembly motion links and other constraint groups cannot round-trip yet.')
    for item in assembly.get('joints', []):
        allowed = {'id','name','kind','a','b','values','limits','flip','offset','offset_xy','angle','suppressed','exprs','captured','base_values','base_exprs','starts_at','constraint','dynamics','a_alignment','b_alignment'}
        if set(item)-allowed:
            raise ValueError('Unknown joint properties cannot round-trip yet.')
        if item.get('constraint') is not None or item.get('starts_at') is not None or item.get('base_exprs'):
            raise ValueError('Assembly constraint labels and timeline-dependent joint state cannot round-trip yet.')
        if any(item.get(k) is not None and item[k] != item.get('values', []) for k in ('captured','base_values')):
            raise ValueError('Distinct captured or baseline joint values cannot round-trip yet.')
        if item['kind'] not in ('rigid', 'revolute', 'slider', 'cylindrical'):
            raise ValueError('Only rigid, revolute, slider and cylindrical frame joints round-trip yet.')
        if item.get('suppressed'):
            raise ValueError('Suppressed assembly joints cannot round-trip yet.')
        if item.get('exprs') or item.get('dynamics') or item.get('a_alignment') or item.get('b_alignment'):
            raise ValueError('Joint expressions and dynamics require source parameter mapping.')
        joint = {k: copy.deepcopy(item.get(k, default)) for k,default in {
            'name':'Joint', 'kind':'rigid','values':[],'limits':[], 'flip':False,'offset':0,
            'offset_xy':[0,0],'angle':0,'suppressed':False}.items()}
        for side in ('a','b'):
            origin = item[side]
            if set(origin)-{'occurrence','inside','snap'}:
                raise ValueError('Unknown joint attachment properties cannot round-trip yet.')
            snap_allowed = {'type','origin','x','z'} if origin['snap']['type'] == 'frame' else {'type','pick','face','x'}
            if set(origin['snap'])-snap_allowed:
                raise ValueError('Unknown joint attachment properties cannot round-trip yet.')
            if origin.get('inside'):
                raise ValueError('Nested assembly attachments are not mapped yet.')
            if origin['snap']['type'] == 'face_center' and trace:
                from studio_solidcraft_assembly_faces import attachment
                joint[side] = attachment(trace, mapping, known, origin)
                continue
            if origin['snap']['type'] != 'frame':
                raise ValueError('Only explicit local-frame joints round-trip yet; picked face/edge joints require persistent source selectors.')
            frame = origin['snap']
            joint[side] = {'part': known[str(origin['occurrence'])]['variable'], 'frame': {k:frame[k] for k in ('origin','x','z')}}
        joints.append(joint)
    # Validate joint dependencies before source is proposed, not after the native preview moved.
    solved = {name for name,p in placements.items() if p['grounded']}
    pending = [j for j in joints if not j['suppressed']]
    while pending:
        ready = next((j for j in pending if j['a']['part'] in solved and j['b']['part'] not in solved), None)
        if ready is None: raise ValueError('Assembly joints must form a tree rooted at a grounded part.')
        solved.add(ready['b']['part']);pending.remove(ready)
    return {'placements': placements, 'joints': joints}


def classify(trace, old, new, mapping):
    """Return a source splice for assembly-only changes, or None for feature edits."""
    if not mapping.get('assembly'): return None
    from studio_solidcraft_changes import equivalent
    def model_only(value):
        value = copy.deepcopy(value)
        for key in ('occurrences','assembly'): value.pop(key, None)
        captures = [f for f in value.get('features', []) if f.get('type') == 'capture_position']
        names = {name for f in captures for name in f.get('param_names', [])}
        value['features'] = [f for f in value.get('features', []) if f.get('type') != 'capture_position']
        value['params'] = [p for p in value.get('params', []) if p['name'] not in names]
        return value
    if not equivalent(model_only(old), model_only(new)):
        return None
    source, function, returned, instances, _ = source_graph(trace)
    mapping = copy.deepcopy(mapping)
    known = mapping['assembly']['instances']
    additions = []
    for occurrence in new.get('occurrences', []):
        if str(occurrence['id']) in known: continue
        template = next((v for v in known.values() if v['componentId'] == occurrence['component']), None)
        if template is None:
            raise ValueError('New component definitions need an existing source model reference.')
        variable = '_solidcraft_instance_' + str(occurrence['id'])
        if re.search(r'\b'+variable+r'\b', source):
            raise ValueError('Generated assembly instance name conflicts with source.')
        known[str(occurrence['id'])] = {**template, 'variable': variable, 'occurrence': occurrence['name']}
        additions.append((variable, template['variable']))
        instances.append({'variable': variable, 'expression': None})
    spec = native_spec(new, mapping, trace)
    text = source
    tree = ast.parse(text)
    lines = text.splitlines(keepends=True)
    # The generated helper and declarative source spec are real executable project source.
    replacements = []
    found_spec = found_helper = False
    for node in tree.body:
        if isinstance(node, ast.Assign) and any(isinstance(t, ast.Name) and t.id == 'SOLIDCRAFT_ASSEMBLY' for t in node.targets):
            if any(token.type == tokenize.COMMENT for token in tokenize.generate_tokens(io.StringIO(''.join(lines[node.lineno-1:node.end_lineno])).readline)):
                raise ValueError('Assembly source spec has comments; native replacement would erase agent notes.')
            replacements.append((node.lineno-1,node.end_lineno,'SOLIDCRAFT_ASSEMBLY = '+pprint.pformat(spec,sort_dicts=False,width=100)+'\n'));found_spec=True
        if isinstance(node, ast.FunctionDef) and node.name == '_solidcraft_place_assembly':
            found_helper=True
            if ''.join(lines[node.lineno-1:node.end_lineno]).rstrip() != SOURCE_HELPER.rstrip():
                raise ValueError('Assembly source helper was edited or uses an older format; preserve it and ask the agent to reconcile the native edit.')
    call_exists = any(isinstance(node, ast.Expr) and isinstance(node.value, ast.Call) and isinstance(node.value.func, ast.Name) and node.value.func.id == '_solidcraft_place_assembly' for node in function.body)
    if additions:
        from cad.edit.mates import assembly_of
        _, _, child_list = assembly_of(tree)
        if any(not isinstance(n, ast.Name) for n in child_list.elts):
            raise ValueError('Name existing source instances before adding native copies.')
        if child_list.lineno != child_list.end_lineno:
            raise ValueError('Multi-line assembly child lists need source insertion support first.')
        line = lines[child_list.lineno-1]
        at = len(line.encode()[:child_list.end_col_offset-1].decode())
        replacements.append((child_list.lineno-1,child_list.lineno,line[:at]+', '+', '.join(v for v,_ in additions)+line[at:]))
        existing_call = next((node for node in function.body if isinstance(node, ast.Expr) and isinstance(node.value, ast.Call) and isinstance(node.value.func, ast.Name) and node.value.func.id == '_solidcraft_place_assembly'), None)
        indent = ' '*returned.col_offset
        assignments = ''.join(indent+v+' = '+original+'.moved('+original+'.location.inverse())\n' for v,original in additions)
        if existing_call:
            parts = ', '.join(repr(i['variable'])+': '+i['variable'] for i in instances)
            replacements.append((existing_call.lineno-1,existing_call.end_lineno, assignments+indent+'_solidcraft_place_assembly({'+parts+'}, SOLIDCRAFT_ASSEMBLY)\n'))
    if not call_exists:
        parts = ', '.join(repr(i['variable'])+': '+i['variable'] for i in instances)
        indent = ' '*returned.col_offset
        prefix = (assignments if additions else '') + ''.join(indent+i['variable']+' = '+i['expression']+'\n' for i in instances if i.get('expression'))
        prefix += indent+'_solidcraft_place_assembly({'+parts+'}, SOLIDCRAFT_ASSEMBLY)\n'
        replacements.append((returned.lineno-1,returned.lineno-1,prefix))
        # Name inline child expressions once, preserving the original return's comments/layout.
        offsets=[0]
        for line in source.splitlines(keepends=True): offsets.append(offsets[-1]+len(line))
        returned_text=''.join(lines[returned.lineno-1:returned.end_lineno])
        from cad.edit.mates import assembly_of
        _, _, child_list = assembly_of(tree)
        edits=[]
        for instance,expr in zip(instances,child_list.elts):
            if instance.get('expression'):
                start=offsets[expr.lineno-1]+len(lines[expr.lineno-1].encode()[:expr.col_offset].decode())-offsets[returned.lineno-1]
                end=offsets[expr.end_lineno-1]+len(lines[expr.end_lineno-1].encode()[:expr.end_col_offset].decode())-offsets[returned.lineno-1]
                edits.append((start,end,instance['variable']))
        for start,end,name in sorted(edits,reverse=True): returned_text=returned_text[:start]+name+returned_text[end:]
        if edits: replacements.append((returned.lineno-1,returned.end_lineno,returned_text))
    for start,end,replacement in sorted(replacements, reverse=True): lines[start:end] = [replacement]
    text = ''.join(lines)
    # Put source data/helper before @model is evaluated, after imports (future imports remain first).
    insertion = max((node.end_lineno for node in tree.body if isinstance(node,(ast.Import,ast.ImportFrom))), default=0)
    extra = ('' if found_spec else '\nSOLIDCRAFT_ASSEMBLY = '+pprint.pformat(spec,sort_dicts=False,width=100)+'\n') + ('' if found_helper else '\n'+SOURCE_HELPER+'\n')
    lines = text.splitlines(keepends=True);lines[insertion:insertion] = [extra];text=''.join(lines)
    from cad.edit import commands, service
    path = Path(trace['script']);root = service.project_root(path)
    return {'change': {'native_splice': {'file': path.relative_to(root).as_posix(), 'hunks': commands.hunks(source,text)}},
            'note': 'Updated assembly placements and native joint constraints in the source script.'}


def remap_bindings(trace, projected, native_document, previous=None):
    from studio_solidcraft_history_writeback import remap_bindings as remap_part
    document = json.loads(native_document) if isinstance(native_document,str) else copy.deepcopy(native_document)
    document['features'] = [f for f in document['features'] if f.get('type') != 'capture_position']
    result = remap_part(trace,projected,document,previous)
    assembly = copy.deepcopy(projected['assembly'])
    by_name = {o['name']:o for o in document['occurrences']}
    assembly['instances'] = {str(by_name[item['occurrence']]['id']):
        {**item,'componentId':by_name[item['occurrence']]['component']} for item in assembly['instances'].values()}
    result['assembly'] = assembly
    return result
