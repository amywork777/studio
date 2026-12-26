"""Explicit constrained sketch dimensions retain source ownership through native edits."""
import json
import math
from pathlib import Path
import tempfile
import unittest

from studio_solidcraft_installed_test import needs_solidcraft

from studio_solidcraft import cli, invoke, replay_parameter
from studio_solidcraft_changes import classify
from studio_solidcraft_native import projection

SOURCE = '''import build123d as bd
from cad import model
from cad.sketch import Sketch
WIDTH=60  # designer-owned width
HEIGHT=40
THICKNESS=4
HOLE_DIAMETER=5
LEFT_X=15
RIGHT_X=45
HOLE_Y=20
@model
def part():
    plate=Sketch('Plate outline',plane='Top')
    bottom,right,top,left=plate.rectangle((0,0),(WIDTH,HEIGHT))
    plate.coincident(bottom.start,plate.origin)
    plate.length(bottom,WIDTH)
    plate.length(left,HEIGHT)
    body=bd.extrude(plate.face(),amount=THICKNESS)
    holes=Sketch('Mounting holes',plane='Top')
    for x in (LEFT_X,RIGHT_X):
        hole=holes.circle((x,HOLE_Y),HOLE_DIAMETER/2)
        holes.diameter(hole,HOLE_DIAMETER)
        holes.horizontal_distance(holes.origin,hole.center,x)
        holes.vertical_distance(holes.origin,hole.center,HOLE_Y)
    body-=bd.extrude(holes.faces(),amount=THICKNESS)
    body.label='Walkthrough plate'
    return body
'''


@needs_solidcraft
class ExplicitDimensions(unittest.TestCase):
    def build(self, folder, source):
        from cad.edit import tracer
        script = folder / 'part.py'
        script.write_text(source)
        request = {'script': str(script.resolve()), 'root': str(folder.resolve())}
        trace = tracer.trace(request)
        self.assertTrue(trace['ok'], trace.get('error'))
        compiled = projection(trace)
        commands, native = folder / 'commands.json', folder / 'native.json'
        commands.write_text(json.dumps(compiled['commands']))
        replies = json.loads(invoke(cli(), 'run', str(commands), '--results', '--save', str(native)))
        self.assertTrue(all(not r.get('error') for r in replies), replies)
        design = json.loads(native.read_text())
        self.assertEqual(design['kernel']['route'], {'*': 'occt'})
        measure = json.loads(invoke(cli(), 'exec', '--in', str(native), 'inspect.measure', '{}'))
        return request, trace, compiled, design, measure

    def test_original_loop_and_all_explicit_dimensions_project(self):
        with tempfile.TemporaryDirectory() as tmp:
            _, trace, compiled, design, measure = self.build(Path(tmp), SOURCE)
            labels = [i['label'] for row in trace['rows'] for i in row['inputs'] if '@' in i['label']]
            self.assertEqual(len(labels), 8)
            self.assertEqual(len(set(labels)), 8)
            self.assertEqual([f['type'] for f in design['features']], ['sketch', 'extrude', 'sketch', 'extrude'])
            self.assertAlmostEqual(measure['total']['volume_mm3'], 9600 - 2 * math.pi * 2.5**2 * 4, places=5)
            # Shared source inputs use one native parameter, so both holes follow native edits.
            self.assertIn('HOLE_Y', compiled['bindings']['parameters'])
            self.assertFalse(any(b.get('expression') == 'HOLE_Y' for b in compiled['bindings']['parameters'].values()))

    def test_inline_offset_plane_reopens_with_its_source_parameter(self):
        source = SOURCE.replace(
            "    return body",
            """    recess=Sketch('Recess', plane=bd.Plane.XY.offset(THICKNESS))
    recess.rectangle((25,10),(35,15))
    body-=bd.extrude(recess.face(),amount=-1)
    return body""",
        )
        with tempfile.TemporaryDirectory() as tmp:
            _, trace, _, design, measured = self.build(Path(tmp), source)
            self.assertTrue(any(f['kind'] == 'Plane' for f in trace['features']))
            plane = design['features'][-2]['plane']
            self.assertEqual(plane['type'], 'offset')
            self.assertEqual(plane['distance'], 'THICKNESS')
            self.assertAlmostEqual(
                measured['total']['volume_mm3'], 9600 - 2 * math.pi * 2.5**2 * 4 - 50, places=5
            )

    def test_shared_native_parameter_moves_both_holes_like_source_rebuild(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            _, _, compiled, _, _ = self.build(folder, SOURCE)
            changed = folder / 'changed.json'
            native = folder / 'changed-native.json'
            changed.write_text(json.dumps(compiled['commands'] + [
                {'command': 'parameters.change', 'params': {'name': 'HOLE_Y', 'expression': '24'}}]))
            replies = json.loads(invoke(cli(), 'run', str(changed), '--results', '--save', str(native)))
            self.assertTrue(all(not r.get('error') for r in replies), replies)
            measured = json.loads(invoke(cli(), 'exec', '--in', str(native), 'inspect.measure', '{}'))
            _, _, _, _, rebuilt = self.build(folder, SOURCE.replace('HOLE_Y=20', 'HOLE_Y=24'))
            for key in ('volume_mm3',):
                self.assertAlmostEqual(measured['total'][key], rebuilt['total'][key], places=5)
            for actual, expected in zip(measured['bodies'][0]['center_of_mass'], rebuilt['bodies'][0]['center_of_mass']):
                self.assertAlmostEqual(actual, expected, places=7)

    def test_loop_expression_solves_source_without_erasing_constraints(self):
        from cad.edit import tracer
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            source = SOURCE.replace('(LEFT_X,RIGHT_X)', '(WIDTH/2-15,WIDTH/2+15)')
            request, trace, compiled, _, _ = self.build(folder, source)
            row = next(r for r in trace['rows'] if any(i['label'] == 'D2@Mounting holes' for i in r['inputs']))
            index = next(i for i, item in enumerate(row['inputs']) if item['label'] == 'D2@Mounting holes')
            updated, error = tracer._sized({**request, 'files': trace['files']}, {'row': row['key'], 'values': [{'index': index, 'text': '17'}]})
            self.assertIsNone(error)
            after = updated[0][request['script']][1]
            self.assertEqual(after, source.replace('WIDTH=60', 'WIDTH=64'))
            aliases = [b['expression'] for b in compiled['bindings']['parameters'].values() if b.get('expression')]
            self.assertEqual(set(aliases), {'WIDTH/2-15', 'WIDTH/2+15'})
            _, _, _, _, measured = self.build(folder, after)
            self.assertAlmostEqual(measured['total']['volume_mm3'], 64 * 40 * 4 - 2 * math.pi * 2.5**2 * 4, places=5)
            # A native alias edit is reconciled to the changed source value and original formula,
            # without replacing the native sketch/history with a script import.
            alias, binding = next((name, value) for name, value in compiled['bindings']['parameters'].items()
                                  if value.get('expression') == 'WIDTH/2-15')
            commands = compiled['commands'] + [
                {'command': 'parameters.change', 'params': {'name': alias, 'expression': '17'}},
                {'command': 'parameters.change', 'params': {'changes': {'WIDTH': '64', alias: binding['expression']}}},
            ]
            reconcile = folder / 'reconcile.json'
            native = folder / 'reconciled-native.json'
            reconcile.write_text(json.dumps(commands))
            replies = json.loads(invoke(cli(), 'run', str(reconcile), '--results', '--save', str(native)))
            self.assertTrue(all(not r.get('error') for r in replies), replies)
            restored = json.loads(invoke(cli(), 'exec', '--in', str(native), 'inspect.measure', '{}'))
            self.assertAlmostEqual(restored['total']['volume_mm3'], measured['total']['volume_mm3'], places=5)
            for actual, expected in zip(restored['bodies'][0]['center_of_mass'], measured['bodies'][0]['center_of_mass']):
                self.assertAlmostEqual(actual, expected, places=7)

    def test_parameters_dialog_batch_saves_and_restores_both_inputs(self):
        from cad.edit import tracer
        with tempfile.TemporaryDirectory() as tmp:
            request, trace, compiled, before, _ = self.build(Path(tmp), SOURCE)
            after = replay_parameter(before, {'THICKNESS': '6', 'HOLE_Y': '24'})
            bindings = compiled['bindings']
            for start, end, expected in [(before, after, SOURCE.replace('THICKNESS=4', 'THICKNESS=6').replace('HOLE_Y=20', 'HOLE_Y=24')),
                                         (after, before, SOURCE)]:
                change = classify(trace, start, end, document=request['script'], bindings=bindings, replay=replay_parameter)
                trace = tracer.edit({**request, 'files': trace['files'], **change['change']})
                self.assertTrue(trace['ok'], trace)
                self.assertEqual(Path(request['script']).read_text(), expected)



if __name__ == '__main__':
    unittest.main()
