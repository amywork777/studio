"""Native dependent-history transactions against the real OCCT route."""
import copy
import json
from pathlib import Path
import tempfile
import unittest

from studio_solidcraft_installed_test import needs_solidcraft
from unittest.mock import patch

SOURCE = '''import build123d as bd
from cad import model
from cad.sketch import Sketch
@model
def part():
    profile = Sketch("Plate", plane="Top")
    profile.rectangle((-20,-20),(20,20))
    body = bd.extrude(profile.face(), amount=4)
    return body
'''

class HistoryTransactions(unittest.TestCase):
    def fixture(self, root):
        from cad.edit import tracer
        import studio_solidcraft as runtime
        from studio_solidcraft_native import projection
        from studio_solidcraft_changes import hole_command
        from studio_solidcraft_finishing import finishing_command
        script=root/'part.py';script.write_text(SOURCE)
        req={'script':str(script),'root':str(root),'mesh':False}
        trace=tracer.trace(req)
        commands=projection(trace,steps=tracer.STEPS)['commands']
        additions=[('solid.hole',{'position':[8,0,4],'direction':[0,0,-1],'diameter':2,'name':'Hole'}),
                   ('solid.fillet',{'edges':[[0,20,4]],'radius':.5,'tangent_chain':False,'body':'Part','name':'Round'}),
                   ('solid.chamfer',{'edges':[[-20,0,0]],'distance':.3,'tangent_chain':False,'body':'Part','name':'Bevel'})]
        batch=root/'commands.json';saved=root/'before.json'
        for command,params in additions:
            commands.append({'command':command,'params':params});batch.write_text(json.dumps(commands))
            runtime.invoke(runtime.cli(),'run',str(batch),'--save',str(saved))
            feature=json.loads(saved.read_text())['features'][-1]
            adapter=hole_command if feature['type']=='hole' else finishing_command
            spec=adapter(feature,tracer.STATE[str(script)]['shape'])
            trace=tracer.command({**req,'files':trace['files'],'command':spec})
            self.assertTrue(trace['ok'],trace.get('error'))
        # Leading and trailing agent comments must survive native deletion/reorder.
        text=script.read_text().replace('bd.Plane(body.faces().sort_by(bd.Axis.Z)[-1])', 'bd.Plane((0,0,4))');lines=text.splitlines(True)
        line=int(trace['features'][-1]['line'])
        lines[line-1]=lines[line-1].rstrip('\n')+'  # agent: break sharp edge\n'
        script.write_text(''.join(lines));trace=tracer.trace(req)
        before=json.loads(saved.read_text())
        mapping=runtime.projected_bindings(trace)
        from studio_solidcraft_history_writeback import remap_bindings
        mapping=remap_bindings(trace,mapping,before)
        return script,req,trace,before,mapping

    def proposal(self,script,trace,before,after,mapping,export=None):
        import studio_solidcraft as runtime
        from studio_solidcraft_changes import classify
        from cad.edit import service
        with patch.object(service,'script_for',return_value=script),patch.object(service,'project_root',return_value=script.parent):
            return classify(trace,before,after,mapping,document='fixture',native_export=export or runtime.export_native_document,native_bindings=runtime.projected_bindings)

    @needs_solidcraft
    def test_delete_chamfer_dependent_hole_and_reorder_preserve_native_geometry_and_ids(self):
        import build123d as bd
        from cad.edit import tracer
        import studio_solidcraft as runtime
        from studio_solidcraft_history_writeback import remap_bindings
        for command,params in [('timeline.delete',{'feature':'Bevel'}),('timeline.delete',{'feature':'Hole'}),('timeline.reorder',{'feature':'Round','position':2})]:
            with self.subTest(command=command,params=params),tempfile.TemporaryDirectory() as folder:
                root=Path(folder).resolve();script,req,trace,before,mapping=self.fixture(root)
                after_path=root/'after.json';native_step=root/'after.step'
                runtime.invoke(runtime.cli(),'exec','--in',str(root/'before.json'),'--save',str(after_path),command,json.dumps(params))
                after=json.loads(after_path.read_text());source=script.read_bytes()
                proposal=self.proposal(script,trace,before,after,mapping)
                self.assertEqual(script.read_bytes(),source)
                changed=tracer.edit({**req,'files':trace['files'],'native_validate':True,**proposal['change']})
                self.assertTrue(changed['ok'],changed.get('error'))
                self.assertIn('# agent: break sharp edge',script.read_text())
                shape=tracer.STATE[str(script)]['shape']
                runtime.export_native_document(after_path,native_step);native=bd.import_step(native_step)
                self.assertLess((shape-native).volume+(native-shape).volume,1e-6)
                remapped=remap_bindings(changed,runtime.projected_bindings(changed),after,mapping)
                self.assertEqual(set(remapped['features']),{str(f['id']) for f in after['features']})
                for f in after['features']:
                    if f['type']=='fillet': self.assertEqual(remapped['features'][str(f['id'])]['kind'],'Fillet')
                if params.get('feature')=='Hole': self.assertNotIn('3',remapped['features'])

    @needs_solidcraft
    def test_mismatched_native_and_concurrent_source_refused_before_write(self):
        import studio_solidcraft as runtime
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder).resolve();script,req,trace,before,mapping=self.fixture(root)
            path=root/'after.json'
            runtime.invoke(runtime.cli(),'exec','--in',str(root/'before.json'),'--save',str(path),'timeline.delete','{"feature":"Bevel"}')
            after=json.loads(path.read_text());source=script.read_bytes()
            def wrong(_document,output): runtime.export_native_document(root/'before.json',output)
            with self.assertRaisesRegex(ValueError,'results differ'):
                self.proposal(script,trace,before,after,mapping,wrong)
            self.assertEqual(script.read_bytes(),source)
            agent=source+b'\n# concurrent agent note\n'
            def race(document,output):
                runtime.export_native_document(document,output)
                script.write_bytes(agent)
            with self.assertRaisesRegex(ValueError,'source changed'):
                self.proposal(script,trace,before,after,mapping,race)
            self.assertEqual(script.read_bytes(),agent)

    @needs_solidcraft
    def test_selector_bundle_alias_delete_and_explicit_multi_delete_geometry(self):
        from cad.edit import tracer
        import studio_solidcraft as runtime
        from studio_solidcraft_history_writeback import remap_bindings
        for variant in ('selector-reorder','alias-delete','multi-delete'):
            with self.subTest(variant=variant),tempfile.TemporaryDirectory() as folder:
                root=Path(folder).resolve();script,req,trace,before,mapping=self.fixture(root)
                source=script.read_text()
                if variant=='selector-reorder':
                    selection='body.edges().group_by(bd.Axis.Z)[-1].group_by(bd.Axis.Y)[-1]'
                    source=source.replace('    body = bd.fillet('+selection, '    # Agent: selected edge bundle\n    edges = '+selection+'\n    body = bd.fillet(edges')
                elif variant=='alias-delete':
                    source=source.replace('    body = bd.fillet(', '    rounded = bd.fillet(').replace('    body = bd.chamfer(body.edges()', '    rounded = bd.chamfer(rounded.edges()').replace('    return body','    return rounded')
                script.write_text(source);trace=tracer.trace(req)
                self.assertTrue(trace['ok'],trace.get('error'))
                mapping=remap_bindings(trace,runtime.projected_bindings(trace),before,mapping)
                afterpath=root/'after.json'
                if variant=='selector-reorder':
                    runtime.invoke(runtime.cli(),'exec','--in',str(root/'before.json'),'--save',str(afterpath),'timeline.reorder','{"feature":"Round","position":2}')
                else:
                    runtime.invoke(runtime.cli(),'exec','--in',str(root/'before.json'),'--save',str(afterpath),'timeline.delete','{"feature":"Round"}')
                    if variant=='multi-delete':
                        runtime.invoke(runtime.cli(),'exec','--in',str(afterpath),'--save',str(afterpath),'timeline.delete','{"feature":"Bevel"}')
                after=json.loads(afterpath.read_text())
                proposal=self.proposal(script,trace,before,after,mapping)
                result=tracer.edit({**req,'files':trace['files'],'native_validate':True,**proposal['change']})
                self.assertTrue(result['ok'],result.get('error'))
                text=script.read_text()
                if variant=='selector-reorder':
                    self.assertLess(text.index('edges ='),text.index('body -= '))
                    self.assertLess(text.index('# Agent:'),text.index('edges ='))
                elif variant=='alias-delete':
                    self.assertIn('rounded = body',text)
                    self.assertIn('return rounded',text)
                self.assertIn('# agent: break sharp edge',text)

    def test_remapping_parameter_names_follows_native_owner_not_compacted_ordinal(self):
        from studio_solidcraft_history_writeback import remap_bindings
        trace={}
        projected={'features':{'1':{'kind':'Sketch','key':'p:1'},'2':{'kind':'Boss-Extrude','key':'p:2'},'3':{'kind':'Fillet','key':'p:10'}},
                   'parameters':{'sc_f2_radius':{'row':'p:10','index':0,'input':{'row':'p:10','index':0}}, 'WIDTH':{'literal':'p:3:1'}}}
        native={'features':[{'id':1,'type':'sketch'},{'id':2,'type':'extrude'},{'id':7,'type':'fillet','radius':'sc_f5_radius'}],
                'params':[{'name':'sc_f5_radius','expr':'.5'},{'name':'WIDTH','expr':'20'}]}
        remapped=remap_bindings(trace,projected,native)
        self.assertIn('7',remapped['features']);self.assertNotIn('3',remapped['features'])
        self.assertIn('sc_f5_radius',remapped['parameters']);self.assertNotIn('sc_f2_radius',remapped['parameters'])
        self.assertEqual(remapped['parameters']['sc_f5_radius']['input']['row'],'p:10')
        native['features'][0]['id']=4
        native['params'].append({'name':'sc_s4_d1','expr':'20'})
        projected['parameters']['sc_s1_d1']={'dimension':'p:1:dim','scale':1}
        remapped=remap_bindings(trace,projected,native)
        self.assertIn('sc_s4_d1',remapped['parameters'])
        self.assertNotIn('sc_s1_d1',remapped['parameters'])

    @needs_solidcraft
    def test_history_transaction_in_staged_safe_path_runtime(self):
        import os
        import shutil
        import subprocess
        import sys
        import studio_solidcraft as runtime
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder).resolve();entry=root/'plugin.py'
            shutil.copyfile(runtime.__file__,entry)
            for name in runtime._HELPERS:
                shutil.copyfile(Path(runtime.__file__).with_name(name+'.py'),root/(name+'.py'))
            fixture=root/'project';fixture.mkdir()
            script,_,_,_,_=self.fixture(fixture)
            code=r'''import json,runpy,sys
from pathlib import Path
from cad.edit import tracer
entry=Path(sys.argv[1]);script=entry.parent/'project/part.py'
r=runpy.run_path(str(entry),run_name='staged_plugin')
request={'script':str(script),'root':str(script.parent),'mesh':False}
trace=tracer.trace(request)
compiled=r['local_module']('studio_solidcraft_native').projection(trace,steps=tracer.STEPS)
batch=entry.parent/'batch.json';beforepath=entry.parent/'before.json';afterpath=entry.parent/'after.json'
batch.write_text(json.dumps(compiled['commands']))
r['invoke'](r['cli'](),'run',str(batch),'--save',str(beforepath))
before=json.loads(beforepath.read_text())
r['invoke'](r['cli'](),'exec','--in',str(beforepath),'--save',str(afterpath),'timeline.delete',json.dumps({'feature':before['features'][-1]['name']}))
after=json.loads(afterpath.read_text())
original=script.read_bytes()
result=r['local_module']('studio_solidcraft_changes').classify(trace,before,after,compiled['bindings'],document=str(script),native_export=r['export_native_document'],native_bindings=r['projected_bindings'])
assert 'native_splice' in result['change'],result
assert script.read_bytes()==original
assert 'studio_solidcraft' not in sys.modules
print('safe-path native history passed')
'''
            env={k:v for k,v in os.environ.items() if k!='PYTHONPATH'}
            result=subprocess.run([sys.executable,'-P','-B','-c',code,str(entry)],cwd=root,env=env,text=True,capture_output=True,timeout=60)
            self.assertEqual(result.returncode,0,result.stderr)
            self.assertIn('safe-path native history passed',result.stdout)
