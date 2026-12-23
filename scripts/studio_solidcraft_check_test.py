import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

import studio_solidcraft_check as check

STUDY = {"fixtures": [], "loads": []}


class Check(unittest.TestCase):
    def setUp(self):
        held = tempfile.TemporaryDirectory()
        self.addCleanup(held.cleanup)
        self.project = Path(held.name).resolve()
        self.part = self.project / "bracket.step"
        self.view = self.project / "studies/load/result.glb"
        self.view.parent.mkdir(parents=True)
        for path in (self.part, self.view):
            path.touch()
        self.result = self.view.with_suffix(".json")
        self.result.write_text(json.dumps({"measurements": {"study": STUDY}}))

    def start(self, kind="study"):
        return check.start(kind, str(self.project), str(self.view), str(self.part))

    def finish(self, run):
        check.RUNS[run]["process"].wait()
        return check.state(run)

    def test_a_result_runs_again_from_its_own_inputs(self):
        self.assertEqual(check.inputs("study", self.project, self.result, self.part), STUDY)
        study = self.view.with_name("study.json")
        study.write_text(json.dumps(STUDY))
        self.assertEqual(check.inputs("study", self.project, self.result, self.part), study)
        self.assertEqual(self.start("job"), {"missing": True})
        job = self.project / "bracket.cam.json"
        job.write_text("{}")
        self.assertEqual(check.inputs("job", self.project, self.result, self.part), job)

    def test_only_a_run_that_wrote_nothing_has_failed(self):
        self.assertIsNone(check.outcome('{"ok": false, "written": ["result.json"]}', ""))
        self.assertEqual(check.outcome('{"ok": false, "error": {"message": "No such face."}}', "x"), "No such face.")
        self.assertEqual(check.outcome('{"ok": false, "findings": [{"message": "No tool fits."}]}', ""), "No tool fits.")
        self.assertEqual(check.outcome("", "first\nout of memory"), "out of memory")

    def test_files_outside_the_project_are_refused(self):
        with tempfile.NamedTemporaryFile(suffix=".step") as other, self.assertRaises(ValueError):
            check.start("study", str(self.project), str(self.view), other.name)

    def test_a_run_reports_and_stops(self):
        done = [sys.executable, "-c", "print('{\"ok\": true, \"written\": [\"result.json\"]}')"]
        with mock.patch.object(check, "command", return_value=done):
            answer = self.finish(self.start()["run"])
        self.assertEqual((answer["running"], answer.get("error")), (False, None))
        waits = [sys.executable, "-c", "__import__('threading').Event().wait()"]
        with mock.patch.object(check, "command", return_value=waits):
            run = self.start()["run"]
            process = check.RUNS[run]["process"]
            self.assertTrue(check.state(run)["running"])
            with self.assertRaisesRegex(ValueError, "already running"):
                self.start()
            check.stop(run)
        self.assertIsNotNone(process.poll())
        self.assertEqual(check.RUNS, {})


if __name__ == "__main__":
    unittest.main()
