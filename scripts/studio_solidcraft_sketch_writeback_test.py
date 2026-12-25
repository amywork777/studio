import json
from pathlib import Path
import tempfile
import unittest

from studio_solidcraft_installed_test import needs_solidcraft
from studio_solidcraft_sketch_writeback import insertion, proposal, source_block

SOURCE = '''import build123d as bd
from cad import model
@model
def part():
    body = bd.Box(20, 20, 5, align=(bd.Align.MIN, bd.Align.MIN, bd.Align.MIN))
    return body
'''
SKETCH = {'id': 10, 'type': 'sketch', 'name': 'Cable hole', 'plane': {'type': 'origin', 'name': 'XY'}, 'sketch': {'points': [{'id': 'origin', 'pos': [0, 0], 'fixed': True}, {'id': 'p1', 'pos': [10, 10], 'fixed': True}], 'curves': [{'id': 'c1', 'type': 'circle', 'c': 1, 'r': 2}], 'constraints': [{'type': 'diameter', 'c': 0, 'value': 4}]}}
EXTRUDE = {'id': 11, 'type': 'extrude', 'sketch': 10, 'operation': 'cut', 'profiles': {'type': 'all'}, 'extent': {'distance': '5', 'direction': 'positive'}}

class SketchWritebackTests(unittest.TestCase):
    @needs_solidcraft
    def test_readable_circle_cut_is_validated_before_source_replacement(self):
        import math
        from cad.edit import tracer, commands
        with tempfile.TemporaryDirectory() as folder:
            script = Path(folder)/'part.py';script.write_text(SOURCE)
            request = {'script': str(script), 'root': folder, 'mesh': False}
            before = tracer.trace(request);self.assertTrue(before['ok'], before)
            new = insertion(SOURCE, before, SKETCH, EXTRUDE)
            self.assertIn('NativeSketch', new)
            self.assertIn('body = body - native_sketch_solid', new)
            result = tracer.edit({**request, 'files': before['files'], 'native_splice': {'file': 'part.py', 'hunks': commands.hunks(SOURCE, new)}})
            self.assertTrue(result['ok'], result)
            self.assertAlmostEqual(tracer.STATE[str(script.resolve())]['shape'].volume, 2000-20*math.pi, places=5)
            self.assertEqual(script.read_text(), new)
            self.assertFalse(result['change']['build'])

    @needs_solidcraft
    def test_failed_candidate_never_replaces_source(self):
        from cad.edit import tracer, commands
        with tempfile.TemporaryDirectory() as folder:
            script = Path(folder)/'part.py';script.write_text(SOURCE)
            request = {'script': str(script), 'root': folder, 'mesh': False}
            before = tracer.trace(request)
            new = SOURCE.replace('    return body', '    assert False, "rejected"\n    return body')
            result = tracer.edit({**request, 'files': before['files'], 'native_splice': {'file': 'part.py', 'hunks': commands.hunks(SOURCE, new)}})
            self.assertFalse(result['ok'])
            self.assertEqual(script.read_text(), SOURCE)

    @needs_solidcraft
    def test_agent_save_during_validation_is_not_overwritten(self):
        from unittest.mock import patch
        from cad.edit import tracer, commands
        with tempfile.TemporaryDirectory() as folder:
            script = Path(folder)/'part.py';script.write_text(SOURCE)
            request = {'script': str(script), 'root': folder, 'mesh': False}
            before = tracer.trace(request)
            candidate = insertion(SOURCE, before, SKETCH, EXTRUDE)
            agent_source = SOURCE + '\n# concurrent agent save\n'
            run = tracer.trace
            def concurrent(request):
                result = run(request)
                if tracer.UNSAVED:
                    script.write_text(agent_source)
                return result
            with patch.object(tracer, 'trace', concurrent):
                result = tracer.edit({**request, 'files': before['files'], 'native_splice': {'file': 'part.py', 'hunks': commands.hunks(SOURCE, candidate)}})
            self.assertFalse(result['ok'])
            self.assertEqual(script.read_text(), agent_source)

    @needs_solidcraft
    def test_native_join_and_cut_match_source_by_symmetric_difference(self):
        import copy
        import build123d as bd
        from cad.edit import tracer
        from studio_solidcraft import cli, invoke
        for plane, operation, depth in [('XY', 'join', 8), ('XY', 'cut', 5), ('XZ', 'join', 25), ('XZ', 'cut', 5), ('YZ', 'join', 25), ('YZ', 'cut', 5), ({'type':'offset','base':{'type':'origin','name':'XY'},'distance':'2'}, 'cut', 3), ({'type':'placed','origin':[0,0,5],'x_dir':[1,0,0],'y_dir':[0,1,0]}, 'join', 3), ({'type':'face','plane':{'origin':[0,0,5],'x_dir':[1,0,0],'y_dir':[0,1,0]},'at':[10,10,5]}, 'join', 3)]:
            with self.subTest(plane=plane, operation=operation), tempfile.TemporaryDirectory() as folder:
                root = Path(folder)
                sketch = copy.deepcopy(SKETCH)
                sketch['plane'] = plane if isinstance(plane, dict) else {'type':'origin','name':plane}
                if isinstance(plane, str) and plane != 'XY':
                    sketch['sketch']['points'][1]['pos'] = [10, -2.5 if plane == 'XZ' else 2.5]
                    sketch['sketch']['curves'][0]['r'] = 1
                    sketch['sketch']['constraints'][0]['value'] = 2
                sketch['sketch']['constraints'][0]['id'] = 'k1'
                sketch['sketch']['counters'] = {}
                extrude = {**EXTRUDE, 'operation': operation, 'extent': {'distance': str(depth), 'direction': 'positive', 'convention': 'total_distance'}}
                step = root/'native.step'
                commands = [
                    {'command': 'solid.box', 'params': {'corner': [0,0,0], 'length':20, 'width':20, 'height':5}},
                    {'command': 'timeline.add', 'params': {'feature': sketch}},
                    {'command': 'timeline.add', 'params': {'feature': extrude}},
                    {'command': 'file.export', 'params': {'path':str(step)}}]
                batch = root/'commands.json';batch.write_text(json.dumps(commands))
                results = json.loads(invoke(cli(), 'run', str(batch), '--results'))
                self.assertTrue(all(not r.get('error') for r in results), results)
                script = root/'part.py'
                script.write_text(SOURCE)
                before = tracer.trace({'script':str(script), 'root':str(root), 'mesh':False})
                shape = tracer.STATE[str(script.resolve())]['shape']
                script.write_text(insertion(SOURCE, before, sketch, extrude, shape=shape))
                result = tracer.trace({'script':str(script), 'root':str(root), 'mesh':False})
                self.assertTrue(result['ok'], result)
                source_shape = tracer.STATE[str(script.resolve())]['shape']
                native_shape = bd.import_step(step)
                self.assertLess(abs((source_shape-native_shape).volume), 1e-6)
                self.assertLess(abs((native_shape-source_shape).volume), 1e-6)

    @needs_solidcraft
    def test_face_support_follows_source_height(self):
        import math
        from cad.edit import tracer
        with tempfile.TemporaryDirectory() as folder:
            script=Path(folder)/'part.py'
            script.write_text(SOURCE)
            request={'script':str(script),'root':folder,'mesh':False}
            before=tracer.trace(request)
            sketch={**SKETCH,'plane':{'type':'face','plane':{'origin':[0,0,5],'x_dir':[1,0,0],'y_dir':[0,1,0]},'at':[10,10,5]}}
            extrude={**EXTRUDE,'operation':'join','extent':{'distance':'3','direction':'positive'}}
            shape=tracer.STATE[str(script.resolve())]['shape']
            source=insertion(SOURCE,before,sketch,extrude,shape=shape)
            script.write_text(source.replace('20, 20, 5,','20, 20, 9,'))
            result=tracer.trace(request)
            self.assertTrue(result['ok'],result)
            shape=tracer.STATE[str(script.resolve())]['shape']
            self.assertAlmostEqual(shape.volume,3600+12*math.pi,places=5)
            self.assertAlmostEqual(shape.bounding_box().max.Z,12,places=5)

    @needs_solidcraft
    def test_lost_face_support_refuses_instead_of_choosing_an_ordinal(self):
        from cad.edit import tracer
        with tempfile.TemporaryDirectory() as folder:
            script=Path(folder)/'part.py';script.write_text(SOURCE)
            request={'script':str(script),'root':folder,'mesh':False}
            before=tracer.trace(request)
            sketch={**SKETCH,'plane':{'type':'face','plane':{'origin':[0,0,5],'x_dir':[1,0,0],'y_dir':[0,1,0]},'at':[10,10,5]}}
            shape=tracer.STATE[str(script.resolve())]['shape']
            source=insertion(SOURCE,before,sketch,shape=shape)
            # A second solid stands over the first, so two faces look the same way where the sketch is.
            source=source.replace('    from cad.sketch import plane_on','    body = body + bd.Pos(10,10,30) * bd.Box(5,5,5)\n    from cad.sketch import plane_on',1)
            script.write_text(source)
            result=tracer.trace(request)
            self.assertFalse(result['ok'])
            self.assertIn('faces look along',str(result))

    @needs_solidcraft
    def test_face_proposal_resolves_source_in_a_separate_editor_worker(self):
        from cad.edit import tracer
        with tempfile.TemporaryDirectory() as folder:
            script = Path(folder) / 'part.py'
            script.write_text(SOURCE)
            request = {'script': str(script), 'root': folder, 'mesh': False}
            before = tracer.trace(request)
            self.assertTrue(before['ok'], before)
            tracer.STATE.pop(str(script.resolve()))
            sketch = {**SKETCH, 'plane': {'type': 'face', 'plane': {
                'origin': [0, 0, 5], 'x_dir': [1, 0, 0], 'y_dir': [0, 1, 0]}, 'at': [10, 10, 5]}}
            extrude = {**EXTRUDE, 'operation': 'join', 'targets': ['Part'],
                       'extent': {'distance': '3', 'direction': 'positive'}}
            with self.assertRaisesRegex(ValueError, 'target the single source body'):
                proposal(before, str(script), [sketch, {**extrude, 'targets': ['Other']}], {})
            tracer.STATE.pop(str(script.resolve()))
            edit = proposal(before, str(script), [sketch, extrude], {})
            result = tracer.edit({**request, 'files': before['files'], **edit})
            self.assertTrue(result['ok'], result)
            self.assertIn('plane_on(', script.read_text())
            self.assertAlmostEqual(tracer.STATE[str(script.resolve())]['shape'].bounding_box().max.Z, 8)

    @needs_solidcraft
    def test_offset_expression_follows_source_dimension(self):
        from cad.edit import tracer
        with tempfile.TemporaryDirectory() as folder:
            script=Path(folder)/'part.py'
            source=SOURCE.replace('@model','HEIGHT = 5.0\n@model').replace('20, 20, 5,','20, 20, HEIGHT,')
            script.write_text(source)
            request={'script':str(script),'root':folder,'mesh':False}
            before=tracer.trace(request)
            sketch={**SKETCH,'plane':{'type':'offset','base':{'type':'origin','name':'XY'},'distance':'native_offset'}}
            extrude={**EXTRUDE,'operation':'join','extent':{'distance':'3','direction':'positive'}}
            written=insertion(source,before,sketch,extrude,{'native_offset':'HEIGHT / 2 + HEIGHT / 2','HEIGHT':'5'})
            self.assertIn('offset(HEIGHT / 2 + HEIGHT / 2)',written)
            script.write_text(written.replace('HEIGHT = 5.0','HEIGHT = 9.0'))
            result=tracer.trace(request);self.assertTrue(result['ok'],result)
            self.assertAlmostEqual(tracer.STATE[str(script.resolve())]['shape'].bounding_box().max.Z,12,places=5)

    @needs_solidcraft
    def test_saved_sketch_consumed_in_later_edit_is_not_duplicated(self):
        from cad.edit import tracer
        with tempfile.TemporaryDirectory() as folder:
            script = Path(folder)/'part.py'
            first = insertion(SOURCE, {'model':'part'}, SKETCH)
            script.write_text(first)
            before = tracer.trace({'script':str(script), 'root':folder, 'mesh':False})
            view = before['sketches'][0]
            projected_sketch = {**SKETCH, 'plane': {'type':'placed', 'origin':[0,0,0], 'x_dir':[1,0,0], 'y_dir':[0,1,0]}}
            second = insertion(first, before, projected_sketch, EXTRUDE, existing_sketch={'line':view['line']})
            self.assertEqual(second.count('= NativeSketch('), 1)
            script.write_text(second)
            result = tracer.trace({'script':str(script), 'root':folder, 'mesh':False})
            self.assertTrue(result['ok'], result)
            self.assertIsNotNone(result['sketches'][0]['consumed'])

    def test_three_dimensional_sketch_is_explicitly_refused(self):
        sketch = {**SKETCH, 'sketch': {**SKETCH['sketch'], 'view': {'three_d': True}}}
        with self.assertRaisesRegex(ValueError, '3D sketches'):
            source_block(sketch)

    def test_non_origin_sketch_is_explicitly_refused(self):
        with self.assertRaisesRegex(ValueError, 'origin planes'):
            source_block({**SKETCH, 'plane': {'type': 'custom'}})

if __name__ == '__main__':
    unittest.main()
