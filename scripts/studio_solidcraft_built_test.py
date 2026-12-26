from studio_solidcraft_installed_test import skip_module

skip_module()

import json
from pathlib import Path
import tempfile
import unittest

import build123d as bd

import studio_solidcraft as editor
import studio_solidcraft_built as built
import studio_solidcraft_drawing as drawing
from studio_solidcraft_finishing import edge_selection

UNIT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]


def at(x, y, z):
    return [*UNIT[:12], x, y, z, 1]


def replay(commands):
    with tempfile.TemporaryDirectory() as folder:
        batch, saved, step = (Path(folder) / name for name in ("batch.json", "part.json", "part.step"))
        batch.write_text(json.dumps(commands))
        editor.invoke(editor.cli(), "run", str(batch), "--save", str(saved))
        editor.invoke(editor.cli(), "exec", "--in", str(saved), "file.export", json.dumps({"path": str(step)}))
        return json.loads(saved.read_text()), bd.import_step(step)


class Built(unittest.TestCase):
    def test_a_part_solidcraft_cannot_repeat_opens_as_its_exact_solid_with_its_colour(self):
        shape = bd.Box(20, 10, 4) - bd.Torus(6, 1)
        trace = {"params": [{"id": "p1", "name": "width", "value": 20}], "script": "part.py"}
        model = {"instances": [{"prototype": 0, "color": None, "matrix": UNIT}],
                 "prototypes": [{"name": "part", "color": [0, 0, 0, 0.5]}]}
        made = built.solid_projection(trace, shape, model, "a step it has no feature for")
        colours, joints, missing = built.dressing(made, model)
        self.assertEqual((joints, missing), ([], False))
        design, solid = replay(made["commands"] + colours)
        self.assertAlmostEqual(solid.volume, shape.volume, places=3)
        self.assertEqual(made["bindings"]["solid"], {"reason": "a step it has no feature for"})
        self.assertIn('"Part": {"name": "Custom", "color": [0, 0, 0]', json.dumps(design))

    def test_a_scripts_own_joint_and_motion_open_as_a_joint_and_a_study(self):
        shape = bd.Compound(children=[bd.Box(10, 10, 2), bd.Pos(10, 0, 0) * bd.Box(10, 4, 2)])
        hinge = [0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0]
        model = {
            "instances": [{"prototype": 0, "color": None, "matrix": UNIT}, {"prototype": 1, "color": None, "matrix": at(10, 0, 0)}],
            "prototypes": [{"name": "base", "color": None}, {"name": "arm", "color": None}],
            "kinematics": {
                "ground": 0,
                "links": [{"instances": [0], "matrix": UNIT}, {"instances": [1], "matrix": at(10, 0, 0)}],
                "pairs": [{"label": "elbow", "type": "revolute", "links": [0, 1], "units": ["deg"], "limits": [[0, 90]],
                           "frames": [[*hinge, 5, 0, 0, 1], [*hinge, -5, 0, 0, 1]]}],
                "motions": {"open": {"duration": 2, "ease": "linear", "keys": [
                    {"t": 0, "values": {"elbow": 0}}, {"t": 2, "values": {"elbow": 90}}]},
                    "bounce": {"duration": 2, "ease": "bounce", "keys": [
                        {"t": 0, "values": {"elbow": 0}}, {"t": 2, "values": {"elbow": 90}}]}},
            },
        }
        made = built.solid_projection({"params": [], "script": "hinge.py"}, shape, model, "sets its own joints")
        colours, joints, missing = built.dressing(made, model)
        self.assertFalse(missing)
        design, solid = replay(made["commands"] + colours + joints)
        self.assertEqual(len(solid.solids()), 2)
        self.assertAlmostEqual(solid.bounding_box().max.X, 15, places=5)
        self.assertIn('"elbow"', json.dumps(design))
        self.assertEqual(joints[-1]["params"]["keys"][0]["points"], [[0, 0.0], [100, 90.0]])
        self.assertEqual(built.motions(model, joints), ([{"name": "open", "steps": 100, "duration": 2}], ["bounce"]))

    def test_a_requirement_sits_on_its_face_where_the_assembly_put_it(self):
        shape = bd.Compound(children=[bd.Pos(30, 0, 0) * bd.Box(10, 10, 10)])
        top = max(range(1, 7), key=lambda i: bd.Box(10, 10, 10).faces()[i - 1].center().Z)
        model = {"instances": [{"prototype": 0, "color": None, "matrix": at(30, 0, 0)}],
                 "prototypes": [{"name": "block", "color": None, "faceNames": {str(top): "top"}}],
                 "pmi": [{"kind": "flatness", "value": 0.05, "part": 0, "refs": [{"ref": "block/top"}]},
                         {"kind": "flatness", "value": 0.05, "part": 0, "refs": [{"ref": "block/gone"}]}]}
        result = built.requirements(model, shape)
        self.assertEqual(len(result), 1)
        point = result[0]["at"][0]
        self.assertAlmostEqual(point["point"][2], 5, places=5)
        self.assertGreater(point["point"][0], 24)
        self.assertAlmostEqual(abs(point["normal"][2]), 1, places=5)

    def test_an_edge_pick_names_one_edge_and_a_corner_names_none(self):
        box = bd.Box(20, 10, 4)
        chosen, edges = edge_selection(box, [{"point": [0, 5, 2]}])
        self.assertEqual((len(chosen), round(edges[0].length, 6)), (1, 20))
        self.assertRegex(chosen[0]["selector"], r"^e\d+$")
        with self.assertRaisesRegex(ValueError, "unambiguous"):
            edge_selection(box, [{"point": [10, 5, 2]}])

    def test_a_first_drawing_states_the_parts_real_sizes_and_holes(self):
        plate = bd.Box(60, 40, 9.5) - bd.Pos(-20, 0, 0) * bd.Cylinder(2.5, 20) - bd.Pos(20, 0, 0) * bd.Cylinder(2.5, 20)
        said = drawing.nominal(plate, "Plate")
        rows = [row for view in said["views"] for row in view["rows"]]
        self.assertEqual([r["text"] for r in rows if r["kind"] == "hole"], ["2× {value} THRU"])
        self.assertEqual([r["direction"] for r in rows if r["kind"] == "overall"], ["horizontal", "vertical", "vertical"])
        self.assertEqual(said["cells"], {"title": "Plate"})


if __name__ == "__main__":
    unittest.main()
