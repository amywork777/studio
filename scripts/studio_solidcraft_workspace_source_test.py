from studio_solidcraft_installed_test import skip_module

skip_module()

import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import studio_solidcraft as editor
import studio_solidcraft_workspace_source as source
from cad.edit import commands


class WorkspaceSource(unittest.TestCase):
    def test_examples_rebuild_and_keep_native_history_in_python(self):
        skills = Path(__file__).resolve().parent.parent / "studio-workspace-skills"
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            for workspace in source.WORKSPACES:
                with self.subTest(workspace=workspace):
                    path = root / f"{workspace.lower()}_sample.py"
                    batch = json.loads((skills / {"sheetMetal": "sheet-metal-part"}.get(workspace, workspace) / "example.json").read_text())
                    source.create(str(path), workspace, batch, editor.cli, editor.invoke)
                    original = path.read_text()
                    _, design, _ = source.read_source(original)
                    design["features"][-1]["name"] = "Edited in SolidCraft"
                    design["drawings"] = [{"name": "belongs in workspace metadata"}]
                    patch = source.change(path, root, original, json.dumps(design))
                    edited = commands.splice(original, patch["change"]["native_splice"]["hunks"])
                    _, updated, _ = source.read_source(edited)
                    self.assertEqual(updated["features"][-1]["name"], "Edited in SolidCraft")
                    self.assertNotIn("drawings", updated)
                    path.write_text(edited)
                    # The edit tracer instruments builtins in its worker. Keep this test's process isolated.
                    code = ("from cad.edit import tracer; import sys; "
                            "r = tracer.trace({'script': sys.argv[1], 'root': sys.argv[2], 'mesh': False}); "
                            "assert r.get('ok'), r.get('error')")
                    result = subprocess.run([sys.executable, "-B", "-c", code, str(path), str(root)],
                                            text=True, capture_output=True, timeout=90)
                    self.assertEqual(result.returncode, 0, result.stderr)

    def test_authoring_refuses_unrelated_commands(self):
        with self.assertRaisesRegex(ValueError, "Unsupported workspace command"):
            source._validate_commands("surfacing", [{"command": "file.save", "params": {}}])
