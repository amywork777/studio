import copy
import unittest

from studio_solidcraft_installed_test import needs_solidcraft
from studio_solidcraft_changes import classify, hole_command


class NativeChanges(unittest.TestCase):
    def setUp(self):
        self.old = {'params': [{'name': 'thickness', 'expr': '4'}], 'features': [], 'next_id': 1}
        self.bindings = {'parameters': {'thickness': {'literal': 'part.py:4:8'}}}

    def test_literal_and_no_hidden_structural_change(self):
        after = copy.deepcopy(self.old)
        after['params'][0]['expr'] = '6'
        self.assertEqual(classify({}, self.old, after, self.bindings)['change'], {'literal': 'part.py:4:8', 'text': '6.0'})
        after['features'].append({'id': 1, 'type': 'box'})
        with self.assertRaises(ValueError):
            classify({}, self.old, after, self.bindings)

    def test_solver_changes_require_canonical_replay(self):
        before = {'params': [{'name': 'thickness', 'expr': '4'}], 'features': [{'type': 'sketch', 'points': [4.0]}]}
        after = copy.deepcopy(before)
        after['params'][0]['expr'] = '6'
        after['features'][0]['points'] = [6.0]
        with self.assertRaises(ValueError):
            classify({}, before, after, self.bindings)
        replay = lambda old, name, expr: copy.deepcopy(after)
        self.assertEqual(classify({}, before, after, self.bindings, replay=replay)['change']['text'], '6.0')
        hostile = copy.deepcopy(after)
        hostile['features'][0]['points'] = [7.0]
        with self.assertRaises(ValueError):
            classify({}, before, hostile, self.bindings, replay=replay)

    def test_finishing_edit_tolerates_roundoff_but_not_changed_reference(self):
        before = {'features': [{'id': 4, 'type': 'fillet', 'radius': 'sc_radius', 'edge_refs': [{'max': [0.0, 20.0, 4.000000000000001]}]}]}
        after = copy.deepcopy(before)
        after['features'][0].update(radius='0.8', edge_refs=[{'max': [0.0, 20.0, 4.0]}])
        trace = {'features': [{'key': 'part.py:12', 'edit': {'values': {'radius': '1'}}}]}
        bindings = {'features': {'4': {'key': 'part.py:12'}}}
        change = classify(trace, before, after, bindings)['change']
        self.assertEqual(change['command']['inputs']['radius'], '0.8')
        after['features'][0]['edge_refs'][0]['max'][2] = 4.1
        with self.assertRaises(ValueError):
            classify(trace, before, after, bindings)

    def test_native_extrude_distance(self):
        old = {'features': [{'id': 2, 'type': 'extrude', 'extent': {'distance': '4', 'direction': 'negative'}}]}
        new = copy.deepcopy(old)
        new['features'][0]['extent']['distance'] = '6'
        result = classify({}, old, new, {'features': {'2': {'key': 'part.py:12'}}})
        self.assertEqual(result['change'], {'input': {'row': 'part.py:12', 'index': 0}, 'text': '-6.0'})
        self.assertNotIn('rebuild', result)
        # A size the script names is retyped as a number, and the dialog notes the body name it had.
        old['features'][0].update(extent={'distance': 'THICKNESS', 'direction': 'negative'}, body_names=['Part'])
        new['features'][0].update(body_names=['Part'], requested_body_names=['Part'])
        named = classify({}, old, new, {'features': {'2': {'key': 'part.py:12'}}})
        self.assertEqual((named['change'], named['rebuild']), (result['change'], True))
        new['features'][0]['extent']['direction'] = 'positive'
        with self.assertRaises(ValueError):
            classify({}, old, new, {'features': {'2': {'key': 'part.py:12'}}})

    def test_alias_note_uses_previous_source_value(self):
        before = {'params': [{'name': 'alias', 'expr': 'SPACING'}], 'features': []}
        after = {'params': [{'name': 'alias', 'expr': '60'}], 'features': []}
        trace = {'params': [{'id': 'part.py:4:8', 'name': 'SPACING', 'text': '50.0', 'value': 50}]}
        bindings = {'parameters': {'alias': {'literal': 'part.py:4:8'}}}
        self.assertEqual(classify(trace, before, after, bindings)['note'], 'Changed SPACING from 50.0 to 60 in SolidCraft.')

    def test_session_drawings_do_not_block_geometry_edits(self):
        after = {**copy.deepcopy(self.old), 'drawings': [{'id': 9, 'sheets': []}]}
        self.assertEqual(classify({}, self.old, after, self.bindings), {'unchanged': True})
        after['params'][0]['expr'] = '6'
        self.assertEqual(classify({}, self.old, after, self.bindings)['change'], {'literal': 'part.py:4:8', 'text': '6.0'})

    def test_palette_allocator_is_not_a_model_edit(self):
        after = {**copy.deepcopy(self.old), 'next_component_color_index': 7}
        self.assertEqual(classify({}, self.old, after, self.bindings), {'unchanged': True})
        after['params'][0]['expr'] = '6'
        self.assertEqual(classify({}, self.old, after, self.bindings)['change']['text'], '6.0')

    def test_sketch_palette_display_is_not_geometry_but_3d_mode_is(self):
        before = {'features': [{'type': 'sketch', 'sketch': {'points': []}}]}
        after = copy.deepcopy(before)
        after['features'][0]['sketch']['view'] = {'slice': True, 'hide_grid': True}
        self.assertEqual(classify({}, before, after), {'unchanged': True})
        after['features'][0]['sketch']['view']['three_d'] = True
        with self.assertRaises(ValueError):
            classify({}, before, after)

    def test_view_does_not_write_source(self):
        after = {**self.old, 'visibility': {'hidden_bodies': ['Body1']}}
        self.assertEqual(classify({}, self.old, after), {'unchanged': True})

    def test_unsupported_feature_named(self):
        after = {**self.old, 'features': [{'id': 1, 'type': 'loft'}]}
        with self.assertRaisesRegex(ValueError, 'loft creation'):
            classify({}, self.old, after)

    @needs_solidcraft
    def test_plain_hole_resolves_exact_source_face(self):
        import build123d as bd
        from cad.edit.commands import Topology, resolve
        shape = bd.Box(80, 45, 6, align=(bd.Align.MIN,)*3)
        feature = {'type': 'hole', 'position': {'pick': [20, 20, 6], 'face': 'untrusted-native-name'}, 'direction': [0, 0, -1], 'diameter': '6', 'depth': None, 'hole': {'type': 'simple'}}
        result = hole_command(feature, shape)
        self.assertEqual(result['command'], 'hole')
        self.assertEqual(result['inputs']['diameter'], '6.0')
        topology = Topology(shape, 'face')
        selected = resolve(topology, result['selection'], 100)
        self.assertEqual(len(selected), 1)
        self.assertAlmostEqual(topology.item(selected[0]).center().Z, 6)
        feature['position']['pick'] = [200, 20, 6]
        with self.assertRaisesRegex(ValueError, 'square into one face'):
            hole_command(feature, shape)


if __name__ == '__main__':
    unittest.main()
