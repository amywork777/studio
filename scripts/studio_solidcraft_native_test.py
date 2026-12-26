"""Behavior checks for the supported native sketch/extrude projection."""
import copy
import json
from pathlib import Path
import tempfile
import unittest

from studio_solidcraft_installed_test import needs_solidcraft

from studio_solidcraft_native import Unsupported, projection


def plate():
    return {'components': [], 'params': [{'name': 'L', 'id': 'plate.py:1:2', 'value': 20}],
            'rows': [{'key': 'plate.py:8', 'inputs': [{'label': 'Height', 'value': 3, 'formula': '3'}]}],
            'features': [{'kind': 'Boss-Extrude', 'key': 'plate.py:8', 'file': 'plate.py', 'line': 8}],
            'sketches': [{'name': 'Rectangle', 'file': 'plate.py', 'line': 3, 'consumed': 'plate.py:8',
                          'state': {'errors': [], 'frame': {'origin': [0, 0, 0], 'x': [1, 0, 0], 'y': [0, 1, 0]},
                                    'points': [{'id': f'p{i}', 'x': x, 'y': y, 'fixed': True} for i, (x, y) in enumerate([(0, 0), (20, 0), (20, 10), (0, 10)])],
                                    'curves': [{'id': f'l{i}', 'kind': 'line', 'start': f'p{i}', 'end': f'p{(i+1)%4}', 'construction': False} for i in range(4)],
                                    'relations': [], 'dimensions': []}}]}


class ProjectionTests(unittest.TestCase):
    @needs_solidcraft
    def test_unconsumed_sketch_stays_in_native_history(self):
        from studio_solidcraft import cli, invoke
        trace = plate()
        extra = copy.deepcopy(trace['sketches'][0])
        extra.update(name='Extra sketch', line=12, consumed=None)
        trace['sketches'].append(extra)
        trace['features'].append({'kind': 'Sketch', 'key': 'sketch@plate.py:12', 'file': 'plate.py', 'line': 12})
        result = projection(trace)
        with tempfile.TemporaryDirectory() as tmp:
            commands, native = Path(tmp)/'commands.json', Path(tmp)/'native.json'
            commands.write_text(json.dumps(result['commands']))
            invoke(cli(), 'run', str(commands), '--save', str(native))
            features = json.loads(native.read_text())['features']
            self.assertEqual([f['type'] for f in features], ['sketch', 'extrude', 'sketch'])
            self.assertEqual(features[-1]['name'], 'Extra sketch')

    @needs_solidcraft
    def test_builds_actual_native_sketch_and_extrude(self):
        from studio_solidcraft import cli, invoke
        result = projection(plate())
        with tempfile.TemporaryDirectory() as tmp:
            commands, native = Path(tmp)/'commands.json', Path(tmp)/'native.json'
            commands.write_text(json.dumps(result['commands']))
            replies = json.loads(invoke(cli(), 'run', str(commands), '--results', '--save', str(native)))
            self.assertTrue(all(not r.get('error') for r in replies))
            design = json.loads(native.read_text())
            self.assertEqual([f['type'] for f in design['features']], ['sketch', 'extrude'])
            self.assertEqual(design['kernel']['route'], {'*': 'occt'})
            measured = json.loads(invoke(cli(), 'exec', '--in', str(native), 'inspect.measure', '{}'))
            self.assertEqual(measured['body_count'], 1)
            self.assertAlmostEqual(measured['total']['volume_mm3'], 600, places=5)

    @needs_solidcraft
    def test_corners_held_on_a_circle_stay_on_it(self):
        from studio_solidcraft import cli, invoke
        trace = plate()
        state = trace['sketches'][0]['state']
        state['points'].append({'id': 'middle', 'x': 10, 'y': 5, 'fixed': True})
        state['curves'].append({'id': 'ring', 'kind': 'circle', 'center': 'middle', 'radius': 125 ** 0.5, 'construction': True})
        state['relations'] = [{'kind': 'coincident', 'refs': [f'p{i}', 'ring']} for i in range(4)]
        result = projection(trace)
        with tempfile.TemporaryDirectory() as tmp:
            commands, native = Path(tmp)/'commands.json', Path(tmp)/'native.json'
            commands.write_text(json.dumps(result['commands']))
            replies = json.loads(invoke(cli(), 'run', str(commands), '--results', '--save', str(native)))
            self.assertTrue(all(not r.get('error') for r in replies))
            held = json.loads(native.read_text())['features'][0]['sketch']['constraints']
            self.assertEqual([(k['type'], k['p'], k['c']) for k in held], [('point_on_curve', i, 4) for i in range(4)])

    @needs_solidcraft
    def test_exact_hole_placement_survives_projection(self):
        import build123d as bd
        from studio_solidcraft import cli, invoke
        trace = plate()
        trace['rows'].append({'key': 'plate.py:9', 'steps': [0], 'inputs': [{'label': 'Diameter', 'value': 2}, {'label': 'Depth', 'value': 3}]})
        trace['features'].append({'key': 'plate.py:9', 'file': 'plate.py', 'line': 9, 'kind': 'Hole', 'edit': {'command': 'hole', 'values': {'type': 'simple'}}})
        tool = bd.Pos(10, 5, 3) * bd.Cylinder(1, 3, align=(bd.Align.CENTER, bd.Align.CENTER, bd.Align.MAX))
        steps = [{'op': 'cut', 'args': [('other', tool)]}]
        result = projection(trace, steps)
        with tempfile.TemporaryDirectory() as tmp:
            commands, native = Path(tmp)/'commands.json', Path(tmp)/'native.json'
            commands.write_text(json.dumps(result['commands']))
            replies = json.loads(invoke(cli(), 'run', str(commands), '--results', '--save', str(native)))
            self.assertTrue(all(not r.get('error') for r in replies))
            design = json.loads(native.read_text())
            hole = design['features'][-1]
            self.assertEqual(hole['type'], 'hole')
            self.assertEqual(hole['position'], [10, 5, 3])
            measured = json.loads(invoke(cli(), 'exec', '--in', str(native), 'inspect.measure', '{}'))
            import math
            self.assertAlmostEqual(measured['total']['volume_mm3'], 600 - 3*math.pi, places=5)

    @needs_solidcraft
    def test_hole_on_rotated_plane_retains_axis_and_source_bindings(self):
        import build123d as bd
        import math
        from studio_solidcraft import cli, invoke
        trace = plate()
        trace['rows'].append({'key': 'plate.py:9', 'steps': [0], 'inputs': [{'label': 'Diameter', 'value': 2}, {'label': 'Depth', 'value': 10}]})
        trace['features'].append({'key': 'plate.py:9', 'file': 'plate.py', 'line': 9, 'kind': 'Hole', 'edit': {'command': 'hole', 'values': {'type': 'simple'}}})
        plane = bd.Plane(origin=(10, 0, 1.5), x_dir=(1, 0, 0), z_dir=(0, -1, 0))
        tool = plane * bd.Cylinder(1, 10, align=(bd.Align.CENTER, bd.Align.CENTER, bd.Align.MAX))
        result = projection(trace, [{'op': 'cut', 'args': [('other', tool)]}])
        self.assertEqual(result['bindings']['parameters']['sc_h1_diameter']['input'], {'row': 'plate.py:9', 'index': 0})
        self.assertEqual(result['bindings']['parameters']['sc_h1_depth']['input'], {'row': 'plate.py:9', 'index': 1})
        with tempfile.TemporaryDirectory() as tmp:
            commands, native = Path(tmp)/'commands.json', Path(tmp)/'native.json'
            commands.write_text(json.dumps(result['commands']))
            replies = json.loads(invoke(cli(), 'run', str(commands), '--results', '--save', str(native)))
            self.assertTrue(all(not r.get('error') for r in replies))
            hole = json.loads(native.read_text())['features'][-1]
            self.assertEqual(hole['position'], [10, 0, 1.5])
            self.assertEqual(hole['direction'], [0, 1, 0])
            measured = json.loads(invoke(cli(), 'exec', '--in', str(native), 'inspect.measure', '{}'))
            self.assertAlmostEqual(measured['total']['volume_mm3'], 600 - 10*math.pi, places=5)
            reply = json.loads(invoke(cli(), 'exec', '--in', str(native), '--save', str(native), 'parameters.change', json.dumps({'name': 'sc_h1_diameter', 'expression': '1'})))
            self.assertFalse(reply.get('errors'))
            measured = json.loads(invoke(cli(), 'exec', '--in', str(native), 'inspect.measure', '{}'))
            self.assertAlmostEqual(measured['total']['volume_mm3'], 600 - 2.5*math.pi, places=5)

    def test_bindings_endpoint_handles_holes_without_kernel_or_retrace(self):
        from unittest.mock import patch
        import studio_solidcraft
        trace = plate()
        trace['rows'].append({'key': 'plate.py:9', 'steps': [0], 'inputs': [{'label': 'Diameter', 'value': 2}, {'label': 'Depth', 'value': 3}]})
        trace['features'].append({'key': 'plate.py:9', 'file': 'plate.py', 'line': 9, 'kind': 'Hole', 'edit': {'command': 'hole', 'values': {'type': 'simple'}}})
        with patch.object(studio_solidcraft, 'cli', side_effect=AssertionError('must not run kernel')), patch.object(studio_solidcraft, 'invoke', side_effect=AssertionError('must not run kernel')):
            result = studio_solidcraft.answer('tools/call', {'name': 'part_bindings', 'arguments': {'trace': trace}})['structuredContent']['native']
        self.assertEqual(result['features']['3']['key'], 'plate.py:9')
        self.assertEqual(result['parameters']['sc_h1_depth']['input'], {'row': 'plate.py:9', 'index': 1})
        self.assertEqual(projection(trace, bindings_only=True)['commands'], [])

    def test_rejects_unsupported_instead_of_inventing_history(self):
        trace = plate()
        trace['features'][0]['kind'] = 'Sweep'
        with self.assertRaisesRegex(Unsupported, 'Sweep'):
            projection(trace)

    def test_preserves_literal_source_binding(self):
        self.assertEqual(projection(plate())['bindings']['parameters']['L'], {'literal': 'plate.py:1:2'})

    def test_rejects_unknown_sketch_relation(self):
        trace = plate()
        trace['sketches'][0]['state']['relations'] = [{'kind': 'spline_curvature', 'refs': []}]
        with self.assertRaisesRegex(Unsupported, 'spline_curvature'):
            projection(trace)

    def test_does_not_mutate_trace(self):
        trace = plate()
        before = copy.deepcopy(trace)
        projection(trace)
        self.assertEqual(trace, before)


if __name__ == '__main__':
    unittest.main()
