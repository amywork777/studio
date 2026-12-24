"""Real OCCT component histories and executable-source assembly round trips."""
import copy
import json
import math
from pathlib import Path
import tempfile
import unittest

from studio_solidcraft_installed_test import needs_solidcraft

BASE = '''import build123d as bd
from cad import model
from cad.sketch import Sketch
W=20
@model
def base():
    s=Sketch('Base profile',plane='Top')
    s.rectangle((0,0),(W,10))
    body=bd.extrude(s.face(),amount=3)
    return body
'''
CAP = BASE.replace('W=20','W=8').replace('def base():','def cap():').replace('(W,10)','(W,8)').replace('amount=3','amount=5')
ASSEMBLY = '''import build123d as bd
from cad import model
from base import base
from cap import cap
@model
def assembly():
    base_part=base().shape
    cap_part=cap().shape
    cap_part.location=bd.Location((30,0,0))
    return bd.Compound(children=[base_part,cap_part])
'''


@needs_solidcraft
class Assembly(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name).resolve()
        for name,source in [('base.py',BASE),('cap.py',CAP),('assembly.py',ASSEMBLY)]:
            (self.root/name).write_text(source)
        self.script = self.root/'assembly.py'

    def trace(self):
        from cad.edit import tracer
        result = tracer.trace({'script':str(self.script),'root':str(self.root),'mesh':False})
        self.assertTrue(result.get('ok'), result.get('error'))
        return result

    def native(self, trace, name='native'):
        from studio_solidcraft import cli,invoke
        from studio_solidcraft_assembly import projection
        made = projection(trace)
        script = self.root/(name+'-commands.json');path = self.root/(name+'.json')
        script.write_text(json.dumps(made['commands']))
        replies = json.loads(invoke(cli(),'run',str(script),'--results','--save',str(path)))
        self.assertTrue(all(not r.get('error') and not r.get('errors') for r in replies), replies)
        return path,json.loads(path.read_text()),made['bindings']

    def compare(self, native):
        from cad.edit import tracer
        children = tracer.STATE[str(self.script)]['shape'].children
        for shape, occurrence in zip(children,native['occurrences']):
            actual = shape.location.wrapped.Transformation()
            matrix = occurrence['transform']
            for i in range(3):
                for j in range(4):
                    self.assertAlmostEqual(actual.Value(i+1,j+1),matrix[j][i],places=6)

    def save_native(self, trace, old, new, bindings):
        from studio_solidcraft_changes import classify
        from cad.edit import tracer
        result = classify(trace,old,new,mapping=bindings)
        self.assertIn('native_splice',result['change'])
        reply = tracer.edit({'script':str(self.script),'root':str(self.root),'mesh':False,'files':trace['files'],**result['change']})
        self.assertTrue(reply.get('ok'), reply.get('error'))
        self.assertIn('_solidcraft_place_assembly',self.script.read_text())
        return self.trace()

    def test_native_components_placement_and_agent_dimension_survive_source_reload(self):
        from studio_solidcraft import cli,invoke
        trace=self.trace();path,old,bindings=self.native(trace)
        self.assertEqual(len(old['components']),2)
        self.assertEqual([f.get('type') for f in old['features'][:4]],['sketch','extrude','sketch','extrude'])
        self.assertNotEqual(old['features'][0]['component'],old['features'][2]['component'])
        moved=self.root/'moved.json'
        invoke(cli(),'exec','--in',str(path),'--save',str(moved),'occurrence.move',json.dumps({'occurrence':'cap:1','translate':[0,0,7]}))
        new=json.loads(moved.read_text());trace=self.save_native(trace,old,new,bindings)
        self.compare(new)
        _,reopened,_=self.native(trace,'reopened');self.compare(reopened)
        (self.root/'base.py').write_text(BASE.replace('W=20','W=25'))
        trace=self.trace();reopened_path,reopened,_=self.native(trace,'agent');self.compare(reopened)
        measured=json.loads(invoke(cli(),'exec','--in',str(reopened_path),'inspect.measure','{}'))
        self.assertAlmostEqual(measured['total']['volume_mm3'],25*10*3+8*8*5,places=5)

    def test_native_frame_joints_roundtrip_and_agent_joint_offset_is_real_source(self):
        from studio_solidcraft import cli,invoke
        for kind,values,flip in [('pin_slot',[25,4],True),('planar',[3,4,25],True),('ball',[25,15,35],True),('pin_slot',[25,4],False),('planar',[3,4,25],False),('ball',[25,15,35],False),('rigid',[],True),('revolute',[35],True),('slider',[4],True),('cylindrical',[25,4],True),('rigid',[],False),('revolute',[35],False),('slider',[4],False),('cylindrical',[25,4],False)]:
            with self.subTest(kind=kind,flip=flip):
                self.script.write_text(ASSEMBLY)
                trace=self.trace();path,old,bindings=self.native(trace)
                output=self.root/'jointed.json'
                params={'type':kind,'name':'Seat','a':{'occurrence':'base:1','frame':{'origin':[10,0,3],'z':[0,0,1],'x':[1,0,0]}},
                        'b':{'occurrence':'cap:1','frame':{'origin':[30,0,0],'z':[0,0,1],'x':[1,0,0]}},
                        'flip':flip,'offset':2,'offset_x':1,'offset_y':2,'angle':15,'values':values}
                reply=json.loads(invoke(cli(),'exec','--in',str(path),'--save',str(output),'joint.create',json.dumps(params)))
                self.assertFalse(reply.get('errors'),reply)
                new=json.loads(output.read_text());trace=self.save_native(trace,old,new,bindings);self.compare(new)
                _,reopened,_=self.native(trace,'reopened');self.compare(reopened)
                self.assertEqual(reopened['assembly']['joints'][0]['kind'],kind)
                self.script.write_text(self.script.read_text().replace("'offset': 2.0", "'offset': 6.0"))
                trace=self.trace();_,agent,_=self.native(trace,'agent');self.compare(agent)
                self.assertAlmostEqual(agent['assembly']['joints'][0]['offset'],6)

    def test_native_planar_face_mate_follows_agent_dimensions(self):
        from studio_solidcraft import cli,invoke
        for kind,values in [('rigid',[]),('revolute',[25])]:
            self.script.write_text(ASSEMBLY)
            (self.root/'base.py').write_text(BASE)
            trace=self.trace();path,old,bindings=self.native(trace)
            output=self.root/'face-mate.json'
            params={'type':kind,'a':{'occurrence':'base:1','face':'F4:top'},
                    'b':{'occurrence':'cap:1','face':'F8:start'},'values':values}
            reply=json.loads(invoke(cli(),'exec','--in',str(path),'--save',str(output),'joint.create',json.dumps(params)))
            self.assertFalse(reply.get('errors'),reply)
            new=json.loads(output.read_text());trace=self.save_native(trace,old,new,bindings);self.compare(new)
            _,reopened,_=self.native(trace,'face-reopened');self.compare(reopened)
            self.assertEqual(reopened['assembly']['joints'][0]['a']['snap']['type'],'face_center')
            (self.root/'base.py').write_text(BASE.replace('W=20','W=25').replace('amount=3','amount=7'))
            trace=self.trace();_,agent,_=self.native(trace,'face-agent');self.compare(agent)
            self.assertAlmostEqual(agent['occurrences'][1]['transform'][3][2],7)

    def test_native_copy_existing_component_persists_executable_source(self):
        from studio_solidcraft import cli,invoke
        trace=self.trace();path,old,bindings=self.native(trace)
        output=self.root/'copied.json'
        reply=json.loads(invoke(cli(),'exec','--in',str(path),'--save',str(output),'occurrence.copy',json.dumps({'component':'cap'})))
        self.assertFalse(reply.get('error'),reply)
        new=json.loads(output.read_text());trace=self.save_native(trace,old,new,bindings);self.compare(new)
        copied_path,reopened,bindings=self.native(trace,'copy-reopened');self.compare(reopened)
        self.assertEqual(len(reopened['occurrences']),3)
        invoke(cli(),'exec','--in',str(copied_path),'--save',str(output),'occurrence.copy',json.dumps({'component':'cap'}))
        new=json.loads(output.read_text());trace=self.save_native(trace,reopened,new,bindings);self.compare(new)
        _,again,_=self.native(trace,'copy-again');self.assertEqual(len(again['occurrences']),4)
        (self.root/'cap.py').write_text(CAP.replace('amount=5','amount=7'))
        trace=self.trace();_,agent,_=self.native(trace,'copy-agent');self.compare(agent)

    def test_face_attachment_refuses_missing_provenance_and_boundary_pick(self):
        from studio_solidcraft_assembly_faces import attachment
        trace=self.trace();_,_,bindings=self.native(trace)
        known=bindings['assembly']['instances']
        origin={'occurrence':2,'snap':{'type':'face_center','face':'F4:top','pick':[0,0,3],'x':[1,0,0]}}
        with self.assertRaisesRegex(ValueError,'ambiguous'):
            attachment(trace,bindings,known,origin)
        origin['snap']['face']='F999:top'
        with self.assertRaisesRegex(ValueError,'provenance'):
            attachment(trace,bindings,known,origin)

    def test_ignored_occurrence_and_joint_metadata_is_refused(self):
        from studio_solidcraft_assembly import native_spec
        from studio_solidcraft_changes import classify
        trace=self.trace();_,old,bindings=self.native(trace)
        original=self.script.read_text()
        for extra in [{'bom_type':'reference'},{'future_occurrence_field':True}]:
            new=copy.deepcopy(old);new['occurrences'][0].update(extra)
            with self.assertRaisesRegex(ValueError,'Occurrence BOM'):
                classify(trace,old,new,mapping=bindings)
            self.assertEqual(self.script.read_text(),original)
        joint={'id':20,'name':'Seat','kind':'rigid','values':[],
               'a':{'occurrence':2,'snap':{'type':'frame','origin':[0,0,0],'z':[0,0,1],'x':[1,0,0]}},
               'b':{'occurrence':6,'snap':{'type':'frame','origin':[0,0,0],'z':[0,0,1],'x':[1,0,0]}}}
        for extra in [{'constraint':'coincident'},{'starts_at':4},{'base_exprs':['WIDTH']},{'captured':[1]},{'future_joint_field':True}]:
            new=copy.deepcopy(old);new['assembly']={'joints':[{**joint,**extra}]}
            with self.assertRaises(ValueError): native_spec(new,bindings,trace)
            self.assertEqual(self.script.read_text(),original)

    def test_agent_helper_edits_and_spec_comments_are_not_erased(self):
        from studio_solidcraft_changes import classify
        trace=self.trace();_,old,bindings=self.native(trace)
        moved=copy.deepcopy(old);moved['occurrences'][1]['transform'][3][0]+=2
        trace=self.save_native(trace,old,moved,bindings)
        generated=self.script.read_text()
        _,old,bindings=self.native(trace,'preserve')
        proposed=copy.deepcopy(old);proposed['occurrences'][1]['transform'][3][0]+=1
        variants=[generated.replace('    import math as _math','    # Agent calibration note\n    import math as _math'),
                  'def custom_calibration(parts): pass\n'+generated.replace('    import math as _math','    import math as _math\n    custom_calibration(parts)'),
                  generated.replace("SOLIDCRAFT_ASSEMBLY = {", "SOLIDCRAFT_ASSEMBLY = {  # Agent mate note\n",1)]
        for source in variants:
            self.script.write_text(source);trace=self.trace()
            with self.assertRaisesRegex(ValueError,'helper was edited|spec has comments'):
                classify(trace,old,proposed,mapping=bindings)
            self.assertEqual(self.script.read_text(),source)

    def test_safe_path_projection_restores_helpers_evicted_during_retrace(self):
        import sys
        import importlib
        from unittest.mock import patch
        import studio_solidcraft as runtime
        from cad.edit import tracer
        trace=self.trace()
        module=runtime.local_module('studio_solidcraft_assembly')
        trusted=runtime._HELPER_MODULES['studio_solidcraft_assembly_faces']
        tracer.STATE.pop(str(self.script),None)
        evaluate=tracer.trace
        def evicted(args):
            result=evaluate(args)
            for name in runtime._HELPERS: sys.modules.pop(name,None)
            return result
        paths=list(sys.path)
        try:
            sys.path[:]=[p for p in paths if Path(p or '.').resolve() != Path(__file__).parent.resolve()]
            with patch.object(tracer,'trace',side_effect=evicted):
                projected=module.projection(trace)
            self.assertTrue(projected['commands'])
            self.assertIs(importlib.import_module('studio_solidcraft_assembly_faces'),trusted)
            self.assertEqual(sys.path,[p for p in paths if Path(p or '.').resolve() != Path(__file__).parent.resolve()])
        finally:
            sys.path[:]=paths

    def test_native_new_component_sketch_extrude_becomes_source_function(self):
        from studio_solidcraft import cli,invoke
        trace=self.trace();path,old,bindings=self.native(trace)
        out=self.root/'new-component.json'
        invoke(cli(),'exec','--in',str(path),'--save',str(out),'component.create',json.dumps({'name':'Spacer','grounded':False}))
        state=json.loads(out.read_text());cid=state['components'][-1]['id'];start=state['next_id']
        sketch=copy.deepcopy(old['features'][0]);extrude=copy.deepcopy(old['features'][1])
        sketch.update(id=start,component=cid);extrude.update(id=start+1,component=cid,sketch=start)
        extrude['extent']['distance']='6'
        extrude['body_names']=['Spacer'];sketch.pop('param_names',None);extrude.pop('param_names',None)
        for feature in (sketch,extrude):
            invoke(cli(),'exec','--in',str(out),'--save',str(out),'timeline.add',json.dumps({'feature':feature}))
        new=json.loads(out.read_text())
        original_native=self.root/'component-numeric.json'
        original_native.write_text(out.read_text())
        new['params'].append({'name':'spacer_depth','expr':'6','unit':'mm'})
        new['features'][-1]['extent']['distance']='spacer_depth'
        new['features'][-1]['param_names']=['spacer_depth']
        out.write_text(json.dumps(new))
        trace=self.save_native(trace,old,new,bindings)
        self.assertIn('def Spacer():',self.script.read_text())
        rebuilt,reopened,_=self.native(trace,'new-definition-reopened')
        self.assertEqual(len(reopened['components']),3)
        self.compare(reopened)
        a=json.loads(invoke(cli(),'exec','--in',str(original_native),'inspect.measure','{}'))
        b=json.loads(invoke(cli(),'exec','--in',str(rebuilt),'inspect.measure','{}'))
        self.assertAlmostEqual(a['total']['volume_mm3'],b['total']['volume_mm3'],places=5)
        self.script.write_text(self.script.read_text().replace('amount=6.0','amount=9.0'))
        trace=self.trace();agent,_,_=self.native(trace,'new-definition-agent')
        c=json.loads(invoke(cli(),'exec','--in',str(agent),'inspect.measure','{}'))
        self.assertAlmostEqual(c['total']['volume_mm3']-b['total']['volume_mm3'],600,places=5)

    def test_actual_native_sketch_and_extrude_new_component(self):
        from studio_solidcraft import cli,invoke
        for distance,cut in [(6,False),('c1_H * 2',False),(6,True)]:
            with self.subTest(distance=distance,cut=cut):
                self.script.write_text(ASSEMBLY);(self.root/'base.py').write_text(BASE.replace('W=20','W=20\nH=3').replace('amount=3','amount=H'))
                trace=self.trace();path,old,bindings=self.native(trace)
                out=self.root/'actual-component.json'
                commands=[('component.create',{'name':'Spacer','grounded':False}),
                          ('sketch.create',{'plane':'XY','name':'Spacer profile'}),
                          ('sketch.rectangle.two_point',{'p0':[0,0],'p1':[20,10]}),
                          ('sketch.finish',{}),('solid.extrude',{'distance':distance,'body_name':'Spacer'})]
                if cut:
                    commands += [('sketch.create',{'plane':'XY','name':'Cut profile'}),
                                 ('sketch.rectangle.two_point',{'p0':[2,2],'p1':[6,6]}),('sketch.finish',{}),
                                 ('solid.extrude',{'distance':3,'operation':'cut','targets':['Spacer']})]
                batch=self.root/'actual-commands.json';batch.write_text(json.dumps([{'command':c,'params':p} for c,p in commands]))
                invoke(cli(),'run',str(batch),'--in',str(path),'--save',str(out),'--results')
                new=json.loads(out.read_text());trace=self.save_native(trace,old,new,bindings)
                rebuilt,reopened,_=self.native(trace,'actual-reopened')
                a=json.loads(invoke(cli(),'exec','--in',str(out),'inspect.measure','{}'))
                b=json.loads(invoke(cli(),'exec','--in',str(rebuilt),'inspect.measure','{}'))
                self.assertAlmostEqual(a['total']['volume_mm3'],b['total']['volume_mm3'],places=5)
                if isinstance(distance,str):
                    self.assertIn('from base import H as c1_H',self.script.read_text())
                    (self.root/'base.py').write_text(BASE.replace('W=20','W=20\nH=4').replace('amount=3','amount=H'))
                    trace=self.trace();agent,_,_=self.native(trace,'shared-agent')
                    c=json.loads(invoke(cli(),'exec','--in',str(agent),'inspect.measure','{}'))
                    self.assertAlmostEqual(c['total']['volume_mm3']-b['total']['volume_mm3'],600,places=5)

    def test_unsupported_joint_is_refused_instead_of_baking_transform(self):
        from studio_solidcraft_assembly import native_spec
        trace=self.trace();_,native,bindings=self.native(trace)
        native['assembly']={'joints':[{'kind':'parallel'}]}
        with self.assertRaisesRegex(ValueError,'no executable source mapping'):
            native_spec(native,bindings)
        self.assertEqual(self.script.read_text(),ASSEMBLY)

    def test_repeated_instances_share_native_component_history(self):
        source = ASSEMBLY.replace('    return bd.Compound', '    cap_second=cap().shape\n    cap_second.location=bd.Location((50,0,0))\n    return bd.Compound').replace('children=[base_part,cap_part]', 'children=[base_part,cap_part,cap_second]')
        self.script.write_text(source)
        trace=self.trace();_,native,bindings=self.native(trace)
        self.assertEqual(len(native['components']),2)
        self.assertEqual(len(native['occurrences']),3)
        self.assertEqual(native['occurrences'][1]['component'],native['occurrences'][2]['component'])
        self.compare(native)
        from studio_solidcraft_assembly import remap_bindings
        remapped=remap_bindings(trace,bindings,json.dumps(native),bindings)
        self.assertEqual(len(remapped['assembly']['instances']),3)
        self.assertEqual(remapped['parameters'],bindings['parameters'])

    def test_inline_source_instances_are_named_without_losing_agent_comment(self):
        source = ASSEMBLY[:ASSEMBLY.index('    base_part=')] + "    return bd.Compound(children=[base().shape, cap().shape])  # Agent: keep clearance\n"
        self.script.write_text(source)
        trace=self.trace();path,old,bindings=self.native(trace)
        from studio_solidcraft import cli,invoke
        moved=self.root/'inline-moved.json'
        invoke(cli(),'exec','--in',str(path),'--save',str(moved),'occurrence.move',json.dumps({'occurrence':'cap:1','translate':[30,0,0]}))
        trace=self.save_native(trace,old,json.loads(moved.read_text()),bindings)
        self.assertIn('# Agent: keep clearance',self.script.read_text())
        _,native,_=self.native(trace,'inline-reopened');self.compare(native)

    def test_native_component_dimension_writes_component_source(self):
        from studio_solidcraft import cli,invoke
        from studio_solidcraft_changes import classify
        from cad.edit import tracer
        trace=self.trace();path,old,bindings=self.native(trace)
        parameter=next(name for name in bindings['parameters'] if name.startswith('c1_') and name.endswith('_depth'))
        output=self.root/'dimension.json'
        invoke(cli(),'exec','--in',str(path),'--save',str(output),'parameters.change',json.dumps({'name':parameter,'expression':'4'}))
        native=json.loads(output.read_text())
        result=classify(trace,old,native,mapping=bindings)
        self.assertTrue('literal' in result['change'] or 'input' in result['change'])
        reply=tracer.edit({'script':str(self.script),'root':str(self.root),'mesh':False,'files':trace['files'],**result['change']})
        self.assertTrue(reply.get('ok'),reply.get('error'))
        self.assertIn('amount=4',(self.root/'base.py').read_text())
        rebuilt_path,_,_=self.native(reply,'dimension-reopened')
        before=json.loads(invoke(cli(),'exec','--in',str(output),'inspect.measure','{}'))
        after=json.loads(invoke(cli(),'exec','--in',str(rebuilt_path),'inspect.measure','{}'))
        self.assertAlmostEqual(before['total']['volume_mm3'],after['total']['volume_mm3'],places=5)

    def test_component_hole_retains_native_history_and_exact_volume(self):
        from studio_solidcraft import cli,invoke
        (self.root/'base.py').write_text(BASE.replace('    return body', '    body -= bd.Plane(body.faces().sort_by(bd.Axis.Z)[-1]) * bd.Cylinder(1,3,align=(bd.Align.CENTER,bd.Align.CENTER,bd.Align.MAX))\n    return body'))
        trace=self.trace();path,native,_=self.native(trace)
        self.assertIn('hole',[f['type'] for f in native['features']])
        measure=json.loads(invoke(cli(),'exec','--in',str(path),'inspect.measure','{}'))
        self.assertAlmostEqual(measure['total']['volume_mm3'],20*10*3-math.pi*3+8*8*5,places=5)


class EdgeNames(unittest.TestCase):
    def test_drops_only_names_that_point_into_another_component(self):
        from studio_solidcraft_assembly import own_edge_names
        own = {'id': 9, 'component': 5, 'edges': [[1, 0, 0]], 'edge_names': ['F8:side:Line2|F8:top']}
        crossed = {'id': 11, 'component': 5, 'edges': [[2, 0, 0]], 'edge_names': ['F4:side:Line1|F8:top']}
        design = {'features': [{'id': 4, 'component': 1}, {'id': 8, 'component': 5}, own, crossed]}
        kept = json.loads(own_edge_names(json.dumps(design)))['features']
        self.assertEqual(kept[2], own)
        self.assertEqual(kept[3], {'id': 11, 'component': 5, 'edges': [[2, 0, 0]]})
