import json
from pathlib import Path
import tempfile
import unittest
from studio_solidcraft_sketch_writeback import insertion, source_block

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

    def test_native_join_and_cut_match_source_by_symmetric_difference(self):
        import copy
        import build123d as bd
        from cad.edit import tracer
        from studio_solidcraft import cli, invoke
        for plane, operation, depth in [('XY', 'join', 8), ('XY', 'cut', 5), ('XZ', 'join', 25), ('XZ', 'cut', 5), ('YZ', 'join', 25), ('YZ', 'cut', 5)]:
            with self.subTest(plane=plane, operation=operation), tempfile.TemporaryDirectory() as folder:
                root = Path(folder)
                sketch = copy.deepcopy(SKETCH)
                sketch['plane']['name'] = plane
                if plane != 'XY':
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
                script.write_text(insertion(SOURCE, {'model':'part'}, sketch, extrude))
                result = tracer.trace({'script':str(script), 'root':str(root), 'mesh':False})
                self.assertTrue(result['ok'], result)
                source_shape = tracer.STATE[str(script.resolve())]['shape']
                native_shape = bd.import_step(step)
                self.assertLess(abs((source_shape-native_shape).volume), 1e-6)
                self.assertLess(abs((native_shape-source_shape).volume), 1e-6)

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
