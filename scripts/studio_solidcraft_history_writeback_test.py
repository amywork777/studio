import copy
import unittest

from studio_solidcraft_installed_test import needs_solidcraft
from studio_solidcraft_history_writeback import classify_history


class HistoryWriteback(unittest.TestCase):
    def setUp(self):
        self.features = [{"id": 1, "type": "extrude", "name": "Base"}, {"id": 2, "type": "hole", "name": "Hole", "param_names": ["d2"]}, {"id": 3, "type": "fillet", "name": "Fillet"}]
        self.before = {"features": self.features, "params": [{"name": "d2", "expr": "6"}]}
        self.mapping = {"features": {str(f["id"]): {"key": f"part.py:{f['id']}", "kind": f["type"]} for f in self.features}}
        self.trace = {"features": [{"key": f"part.py:{f['id']}"} for f in self.features]}

    def classify(self, after):
        return classify_history(self.trace, self.before, after, self.mapping)

    def test_delete_leaf_uses_atomic_source_remove(self):
        after = {**self.before, "features": self.features[:-1]}
        self.assertEqual(self.classify(after)["change"], {"remove": {"feature": "part.py:3", "title": "Fillet"}})

    def test_deleted_owned_parameters_may_be_cleaned(self):
        after = {"features": [self.features[0], self.features[2]], "params": []}
        self.assertIn("remove", self.classify(after)["change"])

    def test_reorder_is_one_source_operation(self):
        after = {**self.before, "features": [self.features[0], self.features[2], self.features[1]]}
        spec = self.classify(after)["change"]["reorder"]
        self.assertEqual(spec, {"feature": "part.py:2", "title": "Hole", "before": None})

    def test_no_partial_delete_with_parameter_change(self):
        after = copy.deepcopy(self.before)
        after["features"].pop()
        after["params"][0]["expr"] = "99"
        with self.assertRaisesRegex(ValueError, "unrelated"):
            self.classify(after)

    def test_no_partial_reorder_with_geometry_change(self):
        after = copy.deepcopy(self.before)
        after["features"] = [after["features"][0], after["features"][2], after["features"][1]]
        after["features"][2]["diameter"] = "99"
        with self.assertRaisesRegex(ValueError, "combined"):
            self.classify(after)

    def test_base_feature_delete_is_explicitly_unsupported(self):
        with self.assertRaisesRegex(ValueError, "Hole and Fillet"):
            self.classify({**self.before, "features": self.features[1:]})

    def test_stale_source_mapping_refused(self):
        self.trace["features"] = []
        with self.assertRaisesRegex(ValueError, "mapping"):
            self.classify({**self.before, "features": self.features[:-1]})


    def test_pattern_skips_and_oblique_axes_are_explicitly_refused(self):
        from studio_solidcraft_history_writeback import pattern_command
        feature = {"id": 4, "type": "pattern", "features": [2], "pattern": {"type": "rectangular", "dir1": [1, 1, 0], "count1": "3", "spacing1": "5"}}
        mapping = {"features": {"2": {"key": "part.py:2", "kind": "Hole"}}}
        with self.assertRaisesRegex(ValueError, "world axis"):
            pattern_command(feature, mapping)
        feature["skip"] = [2]
        with self.assertRaisesRegex(ValueError, "without skips"):
            pattern_command(feature, mapping)

    def test_partial_revolve_rejects_opposed_regions_and_curves(self):
        from studio_solidcraft_history_writeback import _revolve_sign
        with self.assertRaisesRegex(ValueError, 'one side'):
            _revolve_sign([[-2,0],[2,0]], [{'type':'line','a':0,'b':1}], [0,0], [0,1])
        with self.assertRaisesRegex(ValueError, 'polygonal'):
            _revolve_sign([], [{'type':'circle'}], [0,0], [0,1])

    def test_pattern_base_assignment_cannot_silently_copy_whole_body(self):
        from studio_solidcraft_history_writeback import pattern_command
        native = {'type':'pattern', 'features':[2], 'pattern':{}}
        mapping = {'features':{'2':{'key':'part.py:8','kind':'Boss-Extrude'}}}
        trace = {'features':[{'key':'part.py:8','rows':['part.py:8']}],
                 'rows':[{'key':'part.py:8','code':'body = bd.extrude(profile.face(), amount=4)'}]}
        with self.assertRaisesRegex(ValueError, 'whole-body'):
            pattern_command(native, mapping, trace)


@needs_solidcraft
class HistoryGeometry(unittest.TestCase):
    def test_assigned_cut_pattern_uses_consumer_and_rebuilds_exactly(self):
        import json
        import tempfile
        from pathlib import Path
        import build123d as bd
        from cad.edit import tracer
        import studio_solidcraft as runtime
        from studio_solidcraft_native import projection
        from studio_solidcraft_history_writeback import pattern_command
        source = '''import build123d as bd
from cad import model
from cad.sketch import Sketch
@model
def part():
    profile = Sketch("Base", plane="Top")
    profile.rectangle((-20,-20),(20,20))
    body = bd.extrude(profile.face(), amount=4)
    cut_profile = Sketch("Cut", plane="Top")
    cut_profile.circle((10,0), 1)
    cutter = bd.extrude(cut_profile.faces(), amount=4)
    body = body - cutter
    return body
'''
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve(); script = root/'part.py'; script.write_text(source)
            request = {'script':str(script), 'root':str(root), 'mesh':False}
            trace = tracer.trace(request); compiled = projection(trace, tracer.STEPS)
            seed = next(ident for ident, feature in compiled['bindings']['features'].items() if feature['kind'] == 'Cut-Extrude')
            feature = {'type':'pattern', 'features':[int(seed)], 'pattern':{'type':'circular','origin':[0,0,0],'axis':[0,0,1],'count':'3','angle':'90'}}
            command = pattern_command(feature, compiled['bindings'], trace)
            self.assertEqual(command['feature']['row'], 'part.py:12')
            changed = tracer.command({**request, 'files':trace['files'], 'command':command})
            self.assertTrue(changed['ok'], changed.get('error'))
            self.assertIn('loc * cutter', script.read_text())
            self.assertNotIn('loc * body', script.read_text())
            trace = tracer.trace(request); rebuilt = projection(trace, tracer.STEPS)
            expected = tracer.STATE[str(script)]['shape']
            native_step = root/'native.step'; rebuilt_step = root/'rebuilt.step'; batch = root/'commands.json'
            batch.write_text(json.dumps(compiled['commands'] + [{'command':'solid.pattern.circular','params':{'features':[seed],'axis':'Z','count':3,'angle':90}}, {'command':'file.export','params':{'path':str(native_step)}}]))
            runtime.invoke(runtime.cli(), 'run', str(batch))
            batch.write_text(json.dumps(rebuilt['commands'] + [{'command':'file.export','params':{'path':str(rebuilt_step)}}]))
            runtime.invoke(runtime.cli(), 'run', str(batch))
            for path in (native_step, rebuilt_step):
                actual = bd.import_step(str(path))
                self.assertLess((actual-expected).volume+(expected-actual).volume, 1e-6)

    def test_pattern_named_hole_survives_complete_native_rebuild(self):
        import json
        import tempfile
        from pathlib import Path
        import build123d as bd
        from cad.edit import tracer
        import studio_solidcraft as runtime
        from studio_solidcraft_native import projection
        source = '''import build123d as bd
from cad import model
from cad.sketch import Sketch
@model
def part():
    profile = Sketch("Base", plane="Top")
    profile.rectangle((-20,-20),(20,20))
    body = bd.extrude(profile.face(), amount=4)
    body -= bd.Pos(8,0,0) * (bd.Plane(body.faces().sort_by(bd.Axis.Z)[-1]) * bd.Cylinder(1,4,align=(bd.Align.CENTER,bd.Align.CENTER,bd.Align.MAX)))
    return body
'''
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            script = root / 'part.py'
            script.write_text(source)
            request = {'script': str(script), 'root': str(root), 'mesh': False}
            trace = tracer.trace(request)
            seed = trace['features'][-1]
            changed = tracer.command({**request, 'files': trace['files'], 'command': {
                'command': 'pattern', 'feature': {'row': seed['key'], 'name': 'Pattern seed'},
                'selection': [], 'inputs': {'type': 'linear', 'direction': 'X', 'spacing': '5', 'count': '2'},
            }})
            self.assertTrue(changed['ok'], changed.get('error'))
            self.assertIn('pattern_seed :=', script.read_text())
            original = script.read_text()
            trace = tracer.trace(request)
            compiled = projection(trace, steps=tracer.STEPS)
            self.assertTrue(projection(trace, bindings_only=True)['bindings']['features'])
            expected = tracer.STATE[str(script)]['shape']
            step, batch, native = root/'native.step', root/'commands.json', root/'native.json'
            batch.write_text(json.dumps(compiled['commands'] + [{'command':'file.export','params':{'path':str(step)}}]))
            runtime.invoke(runtime.cli(), 'run', str(batch), '--save', str(native))
            actual = bd.import_step(str(step))
            self.assertLess((actual-expected).volume+(expected-actual).volume, 1e-6)
            kinds = [feature['type'] for feature in json.loads(native.read_text())['features']]
            self.assertEqual(kinds[-2:], ['hole', 'pattern'])
            self.assertEqual(script.read_text(), original)

    def test_native_fillet_delete_matches_hash_checked_source_delete(self):
        import json
        import tempfile
        from pathlib import Path
        import build123d as bd
        from cad.edit import tracer
        import studio_solidcraft as runtime
        from studio_solidcraft_changes import semantic
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            script = root / "part.py"
            script.write_text('import build123d as bd\nfrom cad import model\n@model\ndef part():\n    body = bd.Box(30, 20, 8, align=(bd.Align.MIN, bd.Align.MIN, bd.Align.MIN))\n    body = bd.fillet(body.edges().filter_by(bd.Axis.Z), radius=2)\n    return body\n')
            request = {"script": str(script), "root": str(root), "mesh": False}
            trace = tracer.trace(request)
            self.assertTrue(trace["ok"], trace.get("error"))
            fillet = next(f for f in trace["features"] if f["kind"] == "Fillet")
            commands = root / "commands.json"
            commands.write_text(json.dumps([
                {"command": "solid.box", "params": {"length": 30, "width": 20, "height": 8}},
                {"command": "solid.fillet", "params": {"edges": [[0, 0, 4], [30, 0, 4], [0, 20, 4], [30, 20, 4]], "radius": 2, "name": "Round"}},
            ]))
            native, removed = root / "before.json", root / "after.json"
            runtime.invoke(runtime.cli(), "run", str(commands), "--save", str(native))
            runtime.invoke(runtime.cli(), "exec", "--in", str(native), "--save", str(removed), "timeline.delete", '{"feature":"Round"}')
            before, after = semantic(json.loads(native.read_text())), semantic(json.loads(removed.read_text()))
            feature = next(f for f in before["features"] if f["name"] == "Round")
            result = classify_history(trace, before, after, {"features": {str(feature["id"]): fillet}})
            changed = tracer.remove({**request, "files": trace["files"], **result["change"]})
            self.assertTrue(changed["ok"], changed.get("error"))
            self.assertNotIn("bd.fillet", script.read_text())
            source_shape = tracer.STATE[str(script.resolve())]["shape"]
            expected = bd.Box(30, 20, 8, align=(bd.Align.MIN, bd.Align.MIN, bd.Align.MIN))
            self.assertLess((source_shape - expected).volume + (expected - source_shape).volume, 1e-7)
            self.assertEqual(len(after["features"]), 1)

    def test_revolve_native_to_source_exact_geometry(self):
        import json
        import tempfile
        from pathlib import Path
        import build123d as bd
        from cad.edit import tracer
        import studio_solidcraft as runtime
        from studio_solidcraft_sketch_writeback import insertion
        sketch = {'id': 10, 'name': 'Turn profile', 'type': 'sketch', 'plane': {'type': 'origin', 'name': 'XZ'}, 'sketch': {
            'points': [{'id': 'origin', 'pos': [0, 0], 'fixed': True}] + [{'id': f'p{i}', 'pos': p, 'fixed': True} for i,p in enumerate([[3,0],[6,0],[6,-5],[3,-5]])],
            'curves': [{'id': f'l{i}', 'type': 'line', 'a': i+1, 'b': (i+1)%4+1} for i in range(4)], 'constraints': [], 'counters': {}}}
        revolve = {'id': 11, 'name': 'Revolve', 'type': 'revolve', 'sketch': 10, 'axis': {'type': 'world', 'axis': 'Z'}, 'angle': '360', 'operation': 'cut', 'targets': ['Body1'], 'profiles': {'type': 'all'}, 'convention': 'sketch_normal'}
        source = 'import build123d as bd\nfrom cad import model\n@model\ndef part():\n    body=bd.Box(20,20,8,align=(bd.Align.CENTER,bd.Align.CENTER,bd.Align.MIN))\n    return body\n'
        for angle in ('360', '75', '-115'):
            revolve['angle'] = angle
            with tempfile.TemporaryDirectory() as folder:
                root=Path(folder).resolve();script=root/'part.py';script.write_text(source)
                request={'script':str(script),'root':str(root),'mesh':False}
                trace=tracer.trace(request)
                script.write_text(insertion(source,trace,sketch,revolve))
                result=tracer.trace(request);self.assertTrue(result['ok'],result.get('error'))
                step=root/'native.step';batch=root/'commands.json'
                batch.write_text(json.dumps([{'command':'solid.box','params':{'corner':[-10,-10,0],'length':20,'width':20,'height':8}}, {'command':'timeline.add','params':{'feature':sketch}}, {'command':'timeline.add','params':{'feature':revolve}}, {'command':'file.export','params':{'path':str(step)}}]))
                runtime.invoke(runtime.cli(),'run',str(batch),'--results')
                native=bd.import_step(str(step));actual=tracer.STATE[str(script)]['shape']
                self.assertLess((native-actual).volume+(actual-native).volume,1e-6, (native.volume, actual.volume, str((native-actual).center()), str((actual-native).center())))

    def test_linear_and_circular_patterns_match_source_and_forward_parameters(self):
        import json
        import tempfile
        from pathlib import Path
        import build123d as bd
        from cad.edit import tracer
        import studio_solidcraft as runtime
        from studio_solidcraft_history_writeback import pattern_command, pattern_projection
        source='import build123d as bd\nfrom cad import model\n@model\ndef part():\n    body=bd.Box(40,40,4,align=(bd.Align.CENTER,bd.Align.CENTER,bd.Align.MIN))\n    body -= bd.Pos(8,0,0)*bd.Cylinder(1,4,align=(bd.Align.CENTER,bd.Align.CENTER,bd.Align.MIN))\n    return body\n'
        for command,params in [('solid.pattern.rectangular',{'features':['Hole'],'dir1':[1,0,0],'spacing1':5,'count1':3}),('solid.pattern.circular',{'features':['Hole'],'axis':'Z','count':3,'angle':360}),('solid.pattern.circular',{'features':['Hole'],'axis':'Z','count':3,'angle':90})]:
            with self.subTest(command=command),tempfile.TemporaryDirectory() as folder:
                root=Path(folder).resolve();script=root/'part.py';script.write_text(source)
                request={'script':str(script),'root':str(root),'mesh':False};trace=tracer.trace(request)
                seed=trace['features'][-1];mapping={'features':{'2':seed}}
                step=root/'native.step';nativefile=root/'native.json';batch=root/'commands.json'
                initial=[{'command':'solid.box','params':{'corner':[-20,-20,0],'length':40,'width':40,'height':4}}, {'command':'solid.hole','params':{'position':[8,0,4],'diameter':2,'name':'Hole'}}]
                batch.write_text(json.dumps(initial+[{'command':command,'params':params},{'command':'file.export','params':{'path':str(step)}}]))
                runtime.invoke(runtime.cli(),'run',str(batch),'--save',str(nativefile))
                nativefeature=json.loads(nativefile.read_text())['features'][-1]
                result=tracer.command({**request,'files':trace['files'],'command':pattern_command(nativefeature,mapping)})
                self.assertTrue(result['ok'],result.get('error'))
                actual=tracer.STATE[str(script)]['shape'];native=bd.import_step(str(step))
                self.assertLess((native-actual).volume+(actual-native).volume,1e-6)
                sourcepattern=result['features'][-1]
                seednow=result['features'][-2]
                forward,forwardparams=pattern_projection(sourcepattern,result,{'2':seednow})
                self.assertEqual(forward,command)
                regenerated=root/'regenerated.step'
                batch.write_text(json.dumps(initial+[{'command':forward,'params':forwardparams},{'command':'file.export','params':{'path':str(regenerated)}}]))
                runtime.invoke(runtime.cli(),'run',str(batch))
                projected=bd.import_step(str(regenerated))
                self.assertLess((native-projected).volume+(projected-native).volume,1e-6)

    def test_reorder_independent_holes_preserves_exact_geometry(self):
        import json
        import tempfile
        from pathlib import Path
        import build123d as bd
        from cad.edit import tracer
        import studio_solidcraft as runtime
        from studio_solidcraft_changes import semantic
        source='import build123d as bd\nfrom cad import model\n@model\ndef part():\n    body=bd.Box(40,40,4,align=(bd.Align.CENTER,bd.Align.CENTER,bd.Align.MIN))\n    body -= bd.Pos(8,0,0)*bd.Cylinder(1,4,align=(bd.Align.CENTER,bd.Align.CENTER,bd.Align.MIN))\n    body -= bd.Pos(-8,0,0)*bd.Cylinder(2,4,align=(bd.Align.CENTER,bd.Align.CENTER,bd.Align.MIN))\n    return body\n'
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder).resolve();script=root/'part.py';script.write_text(source)
            request={'script':str(script),'root':str(root),'mesh':False};trace=tracer.trace(request)
            expected=tracer.STATE[str(script)]['shape']
            mapping={'features':{str(i+1):f for i,f in enumerate(trace['features'])}}
            batch=root/'commands.json';before=root/'before.json';after=root/'after.json'
            batch.write_text(json.dumps([{'command':'solid.box','params':{'corner':[-20,-20,0],'length':40,'width':40,'height':4}},{'command':'solid.hole','params':{'position':[8,0,4],'diameter':2,'name':'HoleA'}},{'command':'solid.hole','params':{'position':[-8,0,4],'diameter':4,'name':'HoleB'}}]))
            runtime.invoke(runtime.cli(),'run',str(batch),'--save',str(before))
            runtime.invoke(runtime.cli(),'exec','--in',str(before),'--save',str(after),'timeline.reorder','{"feature":"HoleB","position":1}')
            delta=classify_history(trace,semantic(json.loads(before.read_text())),semantic(json.loads(after.read_text())),mapping)
            result=tracer.reorder({**request,'files':trace['files'],**delta['change']})
            self.assertTrue(result['ok'],result.get('error'))
            actual=tracer.STATE[str(script)]['shape']
            self.assertLess((expected-actual).volume+(actual-expected).volume,1e-7)
            self.assertLess(script.read_text().index('bd.Pos(-8'),script.read_text().index('bd.Pos(8'))

    def test_source_revolve_projects_native_history_with_exact_geometry(self):
        import json
        import tempfile
        from pathlib import Path
        import build123d as bd
        from cad.edit import tracer
        import studio_solidcraft as runtime
        from studio_solidcraft_native import projection
        source='import build123d as bd\nfrom cad import model\nfrom cad.sketch import Sketch\n@model\ndef part():\n    profile=Sketch("Turn profile",plane="Front")\n    profile.rectangle((3,0),(6,5))\n    axis=profile.line((0,0),(0,5),construction=True)\n    body=bd.revolve(profile.face(),axis=profile.axis(axis),revolution_arc=360)\n    return body\n'
        for angle, reverse_axis in ((360, False), (75, False), (-115, False), (75, True), (-115, True)):
            with tempfile.TemporaryDirectory() as folder:
                root=Path(folder).resolve();script=root/'part.py';script.write_text(source.replace('revolution_arc=360', f'revolution_arc={angle}').replace('line((0,0),(0,5)', 'line((0,5),(0,0)' if reverse_axis else 'line((0,0),(0,5)'))
                trace=tracer.trace({'script':str(script),'root':str(root),'mesh':False})
                self.assertTrue(trace['ok'],trace.get('error'))
                compiled=projection(trace,steps=tracer.STEPS)
                native=root/'native.json';step=root/'native.step';batch=root/'commands.json'
                batch.write_text(json.dumps(compiled['commands']+[{'command':'file.export','params':{'path':str(step)}}]))
                runtime.invoke(runtime.cli(),'run',str(batch),'--save',str(native))
                self.assertEqual(json.loads(native.read_text())['features'][-1]['type'],'revolve')
                actual=bd.import_step(str(step));expected=tracer.STATE[str(script)]['shape']
                self.assertLess((actual-expected).volume+(expected-actual).volume,1e-6)

    def test_existing_projected_sketch_revolve_preserves_source(self):
        import json
        import tempfile
        from pathlib import Path
        import build123d as bd
        from cad.edit import tracer
        import studio_solidcraft as runtime
        from studio_solidcraft_native import projection
        from studio_solidcraft_sketch_writeback import insertion
        source='import build123d as bd\nfrom cad import model\nfrom cad.sketch import Sketch\n@model\ndef part():\n    base=Sketch("Base",plane="Top")\n    base.rectangle((-10,-10),(10,10))\n    body=bd.extrude(base.face(),amount=8)\n    profile=Sketch("Saved profile",plane="Front")\n    profile.rectangle((3,0),(6,5))\n    return body\n'
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder).resolve();script=root/'part.py';script.write_text(source)
            request={'script':str(script),'root':str(root),'mesh':False};trace=tracer.trace(request)
            compiled=projection(trace,steps=tracer.STEPS)
            before=root/'before.json';batch=root/'commands.json'
            batch.write_text(json.dumps(compiled['commands']));runtime.invoke(runtime.cli(),'run',str(batch),'--save',str(before))
            native=json.loads(before.read_text());sketch=next(f for f in native['features'] if f.get('name')=='Saved profile')
            self.assertEqual(sketch['plane']['type'],'placed')
            revolve={'id':sketch['id']+1,'type':'revolve','name':'Turn cut','sketch':sketch['id'],'axis':{'type':'world','axis':'Z'},'angle':'360','operation':'cut','targets':['Part'],'profiles':{'type':'all'},'convention':'sketch_normal'}
            view=next(s for s in trace['sketches'] if s['name']=='Saved profile')
            new=insertion(source,trace,sketch,revolve,existing_sketch={'line':view['line']})
            self.assertEqual(new.count('profile=Sketch('),1)
            script.write_text(new);result=tracer.trace(request);self.assertTrue(result['ok'],result.get('error'))
            step=root/'native.step';batch.write_text(json.dumps([{'command':'timeline.add','params':{'feature':revolve}},{'command':'file.export','params':{'path':str(step)}}]))
            runtime.invoke(runtime.cli(),'run',str(batch),'--in',str(before))
            actual=tracer.STATE[str(script)]['shape'];native_shape=bd.import_step(str(step))
            self.assertLess((actual-native_shape).volume+(native_shape-actual).volume,1e-6)
