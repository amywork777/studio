"""An edit made by hand in SolidCraft, written to the script and read back as the same part."""
import json
import math
from pathlib import Path
import tempfile
import unittest

from studio_solidcraft_installed_test import needs_solidcraft

STEPPED = '''import build123d as bd
from cad import model
from cad.sketch import Sketch


@model
def part():
    outline = Sketch("Base", plane="Top")
    outline.rectangle((0, 0), (60, 40))
    body = bd.extrude(outline.face(), amount=20)
    pad = Sketch("Pad", plane=bd.Plane(origin=(0, 0, 20)))
    pad.rectangle((5, 5), (25, 25))
    body += bd.extrude(pad.face(), amount=5)
    return body
'''

# The editor also names the cap a face plane came from. Read back, SolidCraft can't find that cap again.
LOST = {'target': {'body': 'Part', 'origin_feature': 2, 'name': 'F2:cap:high:' + '0' * 64, 'point': [0, 0, 20],
                   'certificate': {'kind': 'extrude_cap', 'sketch': 1, 'high': True, 'outer': ['Line1', 'Line2', 'Line3', 'Line4'], 'holes': []}},
        'component': 0, 'path': [], 'author_path': [], 'coordinates': [0, 0], 'x_axis': [1, 0]}


@needs_solidcraft
class HandEdits(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name).resolve()
        self.script = self.root / 'part.py'
        self.script.write_text(STEPPED)
        self.request = {'script': str(self.script), 'root': str(self.root), 'mesh': False}

    def native(self, commands, name):
        """The design SolidCraft makes of these commands, and its solid."""
        import build123d as bd
        from studio_solidcraft import cli, invoke
        batch, saved, step = (self.root / f'{name}{end}' for end in ('.commands.json', '.json', '.step'))
        batch.write_text(json.dumps(commands))
        replies = json.loads(invoke(cli(), 'run', str(batch), '--results', '--save', str(saved), '--out', str(step)))
        self.assertEqual([r['error'] for r in replies if r.get('error')], [])
        return json.loads(saved.read_text()), bd.import_step(step)

    def traced(self):
        from cad.edit import tracer
        from studio_solidcraft_native import projection
        trace = tracer.trace(self.request)
        self.assertTrue(trace['ok'], trace.get('error'))
        state = tracer.STATE[str(self.script)]
        return trace, state['shape'], projection(trace, state['steps'])

    def assert_same(self, a, b):
        self.assertLess((a - b).volume + (b - a).volume, 1e-5)

    def edit(self, *commands):
        """Makes the edit in SolidCraft, saves it to the script, and checks both ways round."""
        from cad.edit import tracer
        from studio_solidcraft import cli, invoke
        from studio_solidcraft_changes import classify
        trace, _, made = self.traced()
        before, _ = self.native(made['commands'], 'before')
        after, wanted = self.native([*made['commands'], *commands], 'after')
        for feature in after['features'][len(before['features']):]:
            if feature.get('plane', {}).get('type') == 'face':
                feature['plane']['anchor'] = LOST
        proposal = classify(trace, before, after, bindings=made['bindings'], document=str(self.script),
                            native_export=lambda source, output: invoke(cli(), 'run', self.empty(), '--in', str(source), '--out', str(output)))
        change = proposal['change']
        run = tracer.command if 'command' in change else tracer.edit
        saved = run({**self.request, 'files': trace['files'], **change})
        self.assertTrue(saved['ok'], saved.get('error'))
        _, source, again = self.traced()
        self.assert_same(source, wanted)
        self.assert_same(self.native(again['commands'], 'again')[1], wanted)
        return after

    def empty(self):
        path = self.root / 'none.json'
        path.write_text('[]')
        return str(path)

    def hole(self, **sizes):
        return {'command': 'solid.hole', 'params': {'position': [45, 20, 20], 'diameter': 5, 'depth': 10,
                                                    'type': 'drilled', 'tip_angle': 118, **sizes}}

    def test_a_blind_hole_keeps_its_drill_point(self):
        self.edit(self.hole())
        self.assertIn('Cone(', self.script.read_text())
        # Its sizes stand twice in the script, so a new one moves the point as well.
        self.edit({'command': 'parameters.change', 'params': {'name': 'sc_h2_diameter', 'expression': '8'}})
        _, shape, _ = self.traced()
        point = math.pi * 16 * (4 / math.tan(math.radians(59))) / 3
        self.assertAlmostEqual(60 * 40 * 20 + 2000 - shape.volume, math.pi * 16 * 10 + point, places=3)

    def test_a_drill_that_comes_out_the_far_side_stays_a_plain_hole(self):
        self.edit(self.hole(depth=20))
        self.assertNotIn('Cone(', self.script.read_text())

    def test_a_face_is_pulled_out_and_pushed_in(self):
        pull = {'face': [15, 15, 25], 'face_body': 'Part', 'targets': ['Part']}
        self.edit({'command': 'solid.extrude', 'params': {**pull, 'distance': 10, 'direction': 'positive', 'operation': 'join'}})
        pull['face'] = [15, 15, 35]
        self.edit({'command': 'solid.extrude', 'params': {**pull, 'distance': 3, 'direction': 'negative', 'operation': 'cut'}})
        _, shape, _ = self.traced()
        self.assertAlmostEqual(shape.volume, 60 * 40 * 20 + 400 * 12, places=4)

    def test_a_sketch_saved_after_a_pulled_face_is_extruded_by_its_picked_profile(self):
        self.edit({'command': 'solid.extrude', 'params': {'face': [15, 15, 25], 'face_body': 'Part', 'targets': ['Part'],
                                                          'distance': 10, 'direction': 'positive', 'operation': 'join'}})
        self.edit(
            {'command': 'sketch.create', 'params': {'name': 'Locator', 'plane': {'face': [50, 10, 20], 'fixed': True}}},
            {'command': 'sketch.rectangle.two_point', 'params': {'p0': [40, 30], 'p1': [50, 36]}},
            {'command': 'sketch.finish', 'params': {}},
        )
        from studio_solidcraft_history_writeback import remap_bindings
        trace, _, made = self.traced()
        design, _ = self.native(made['commands'], 'mapped')
        kinds = [each['kind'] for each in remap_bindings(trace, made['bindings'], design)['features'].values()]
        self.assertEqual(kinds[-3:], ['Face Outline', 'Offset Face', 'Sketch'])
        self.edit({'command': 'solid.extrude', 'params': {
            'sketch': 'Locator', 'profiles': [0], 'exact_regions': True, 'distance': 2, 'operation': 'join', 'targets': ['Part']}})

    def test_a_sketch_on_one_of_several_faces_that_look_the_same_way(self):
        self.edit(
            {'command': 'sketch.create', 'params': {'name': 'Locator', 'plane': {'face': [50, 10, 20]}}},
            {'command': 'sketch.rectangle.two_point', 'params': {'p0': [40, 30], 'p1': [50, 36]}},
            {'command': 'sketch.finish', 'params': {}},
            {'command': 'solid.extrude', 'params': {'distance': 2, 'operation': 'join', 'targets': ['Part']}},
        )

    def test_a_later_part_of_a_script_is_its_own_solid(self):
        from unittest import mock
        from cad.edit import service, tracer
        from cad.engine import ids
        from studio_solidcraft_changes import source_shape
        self.script.write_text(STEPPED + '''

@model
def pin():
    return bd.Cylinder(2, 10)
''')
        trace = tracer.trace(self.request)
        pin = ids.model_id(self.script, 'pin')
        with mock.patch.object(service, 'script_for', return_value=self.script), \
                mock.patch.object(service, 'project_root', return_value=self.root):
            self.assertAlmostEqual(source_shape({**trace, 'later': True}, pin).volume, math.pi * 40, places=3)
            self.assertAlmostEqual(source_shape(trace, ids.model_id(self.script, 'part')).volume, 50000, places=3)


if __name__ == '__main__':
    unittest.main()
