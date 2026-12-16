"""Exercise the editor's CLI selection without a CAD installation."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile

import studio_solidcraft as editor


class EditorRuntime(unittest.TestCase):
    def test_never_uses_stock_cli(self):
        self.addCleanup(editor.cli.cache_clear)
        with tempfile.TemporaryDirectory() as folder:
            home = Path(folder)
            name = "solidcraft-cli.exe" if os.name == "nt" else "solidcraft-cli"
            (home / name).touch(mode=0o755)
            with patch.object(Path, "home", return_value=home), patch.dict(
                os.environ, PATH=folder, SOLIDCRAFT_KERNEL="solidcore", SOLIDCRAFT_KERNEL_ROUTE="*=solidcore"
            ):
                with self.assertRaisesRegex(FileNotFoundError, "OCCT"):
                    editor.cli()
                program = home / ".local/share/studio/solidcraft-occt" / name
                program.parent.mkdir(parents=True)
                program.touch(mode=0o755)
                stamp = {}

                def save(args, *, env, **options):
                    self.assertEqual(args[0], program)
                    self.assertEqual(env["SOLIDCRAFT_KERNEL"], "occt")
                    self.assertNotIn("SOLIDCRAFT_KERNEL_ROUTE", env)
                    with ZipFile(args[args.index("--save") + 1], "w") as design:
                        design.writestr("document.json", json.dumps(stamp))
                    return subprocess.CompletedProcess(args, 0, stdout="{}")

                with patch.object(subprocess, "run", save):
                    with self.assertRaisesRegex(ValueError, "OCCT"):
                        editor.cli()
                    stamp["kernel"] = {"route": {"*": "occt"}}
                    self.assertEqual(editor.cli(), program)
                self.assertEqual(os.environ["SOLIDCRAFT_KERNEL"], "solidcore")

    def test_runtime_chunks_are_bounded_and_cannot_read_other_files(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(Path, "home", return_value=Path(folder)):
            web = Path(folder) / ".local/share/studio/solidcraft-occt/web"
            web.mkdir(parents=True)
            (web / "solidcraft_bg.wasm.gz").write_bytes(b"x" * editor.CHUNK + b"end")
            uri = editor.URI + "/solidcraft_bg.wasm.gz/"
            chunk = editor.answer("resources/read", {"uri": uri + "1"})["contents"][0]
            self.assertEqual(chunk["blob"], "ZW5k")
            for suffix in ("/../revision/0", "/solidcraft.js/-1", "/solidcraftXjs/0"):
                with self.assertRaises(ValueError):
                    editor.runtime_resource(editor.URI + suffix)
