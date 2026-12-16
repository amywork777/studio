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
    def test_helpers_reload_after_tracer_evicts_module_registry(self):
        import sys
        first = editor.local_module('studio_solidcraft_changes')
        sys.modules.pop('studio_solidcraft_changes')
        loaded = editor.local_module('studio_solidcraft_changes')
        self.assertIs(loaded, sys.modules['studio_solidcraft_changes'])
        self.assertTrue(callable(loaded.classify))
        # A project may also reuse a helper's module name. Never return that module.
        sys.modules['studio_solidcraft_changes'] = type(first)('studio_solidcraft_changes')
        loaded = editor.local_module('studio_solidcraft_changes')
        self.assertTrue(callable(loaded.classify))
        self.assertEqual(Path(loaded.__file__).resolve(), Path(editor.__file__).with_name('studio_solidcraft_changes.py').resolve())


    def test_never_uses_stock_cli(self):
        editor.cli.cache_clear()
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


class NativeDesignCache(unittest.TestCase):
    def setUp(self):
        editor._DESIGNS.clear()
        self.addCleanup(editor._DESIGNS.clear)

    def test_key_tracks_source_trace_sizes_and_runtime_contents(self):
        with tempfile.TemporaryDirectory() as folder:
            program = Path(folder) / "solidcraft-cli"
            program.write_bytes(b"first runtime")
            trace = {"files": {"part.py": "hash"}, "features": []}
            first = editor._design_key("part", trace, [4], ["Thickness"], program)
            self.assertNotEqual(first, editor._design_key("part", trace, [6], ["Thickness"], program))
            self.assertNotEqual(first, editor._design_key("part", {**trace, "files": {"part.py": "new"}}, [4], ["Thickness"], program))
            program.write_bytes(b"other runtime")
            self.assertNotEqual(first, editor._design_key("part", trace, [4], ["Thickness"], program))

    def test_bounded_cache_owns_its_values(self):
        result = {"native": {"parameters": {"T": 4}}}
        editor._remember_design("first", result)
        result["native"]["parameters"]["T"] = 99
        self.assertEqual(editor._DESIGNS["first"]["native"]["parameters"]["T"], 4)
        for i in range(4):
            editor._remember_design(str(i), {})
        self.assertEqual(len(editor._DESIGNS), 4)
        self.assertNotIn("first", editor._DESIGNS)

    def test_cache_hit_checks_current_source_and_skips_occt(self):
        from types import SimpleNamespace
        import sys
        with patch.dict(sys.modules, {"cad.engine": SimpleNamespace(ids=SimpleNamespace(is_id=lambda _: True))}), \
             patch.object(editor, "cli", return_value=Path("/fake/cli")), \
             patch.object(editor, "_design_key", return_value="cached"), \
             patch.object(editor, "_current_source") as verify, \
             patch.object(editor, "invoke") as invoke:
            editor._remember_design("cached", {"design": "native history"})
            self.assertEqual(editor.run([4], document="part", trace={"files": {"part.py": "hash"}}), {"design": "native history"})
            self.assertEqual(verify.call_count, 2)
            invoke.assert_not_called()
            verify.side_effect = ValueError("The script changed")
            with self.assertRaisesRegex(ValueError, "script changed"):
                editor.run([4], document="part", trace={"files": {"part.py": "hash"}})
            invoke.assert_not_called()
