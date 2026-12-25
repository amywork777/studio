"""Exercise the editor's CLI selection without a CAD installation."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
import unittest

from studio_solidcraft_installed_test import needs_solidcraft
from unittest.mock import patch
from zipfile import ZipFile

import studio_solidcraft as editor


class EditorRuntime(unittest.TestCase):
    def test_editor_resource_declares_local_runtime_and_wasm_policy(self):
        with patch.object(Path, "read_text", return_value="<!doctype html>"):
            resource = editor.answer("resources/read", {"uri": editor.URI})["contents"][0]
        csp = resource["_meta"]["ui"]["csp"]
        self.assertEqual(csp["resourceDomains"], ["blob:", "data:", "studio-solidcraft://runtime"])
        self.assertTrue(csp["wasmUnsafeEval"])
        self.assertEqual(csp["connectDomains"], ["blob:", "data:", "studio-solidcraft://runtime"])

    def test_persistent_projection_cache_survives_memory_eviction(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(editor, '_disk_cache', return_value=Path(folder)):
            editor._DESIGNS.clear()
            editor._remember_design('abc', {'design': '{"features":[]}', 'native': {'parameters': {}}})
            editor._DESIGNS.clear()
            self.assertEqual(editor._cached_design('abc')['design'], '{"features":[]}')
            self.assertIsNone(editor._cached_design('different-source-hash'))
            editor._DESIGNS.clear()
            (Path(folder)/'abc.json').write_text('broken')
            self.assertIsNone(editor._cached_design('abc'))
            size = len(json.dumps({'design': '{}'}))
            with patch.object(editor, '_DISK_LIMIT', size * 8):
                for i in range(12):
                    editor._remember_design(str(i), {'design': '{}'})
            self.assertLessEqual(len(list(Path(folder).glob('*.json'))), 8)
            self.assertLessEqual(len(editor._DESIGNS), 4)
            editor._DESIGNS.clear()

    def test_every_helper_is_loaded_and_shipped(self):
        scripts = Path(editor.__file__).parent
        helpers = {path.stem for path in scripts.glob("studio_solidcraft_*.py") if not path.stem.endswith("_test")}
        # The check is started as a program of its own.
        self.assertEqual(set(editor._HELPERS), helpers - {"studio_solidcraft_check"})
        for shipped in ("studio.ts", "studio_cad_plugin.py"):
            listed = (scripts / shipped).read_text()
            self.assertEqual([name for name in sorted(helpers) if f"{name}.py" not in listed], [], shipped)

    def test_agent_skills_are_text_to_cads_until_solidcraft_is_turned_on(self):
        import studio_cad_plugin
        own = {path.parent.name for path in Path(editor.__file__).parents[1].glob("studio-workspace-skills/*/SKILL.md")}
        self.assertTrue(own)
        for turned_on in ("", "1"):
            with self.subTest(turned_on=turned_on), tempfile.TemporaryDirectory() as folder, \
                    patch.dict(os.environ, {"STUDIO_SOLIDCRAFT": turned_on}), \
                    patch.object(studio_cad_plugin.subprocess, "run"):
                checkout, plugin = Path(folder) / "checkout", Path(folder) / "plugin"
                for name in ("cad", "render"):
                    (checkout / "skills" / name).mkdir(parents=True)
                    (checkout / "skills" / name / "SKILL.md").write_text("Theirs.\n")
                (checkout / ".codex-plugin").mkdir()
                (checkout / ".codex-plugin" / "plugin.json").write_text('{"name": "text-to-cad"}')
                studio_cad_plugin.lay_out(checkout, plugin, "1", "python3")
                skills = {path.parent.name: path.read_text() for path in plugin.glob("skills/*/SKILL.md")}
                self.assertEqual(set(skills), {"cad", "render"} | (own if turned_on else set()))
                self.assertEqual(skills["render"] == "Theirs.\n", not turned_on)
                config = json.loads((plugin / "codex.mcp.json").read_text())["mcpServers"]["solidcraft"]
                self.assertEqual(config["env"].get("STUDIO_SOLIDCRAFT", ""), turned_on)
                shown = [each for each in editor.answer("tools/list", {})["tools"] if "_meta" not in each]
                self.assertEqual(len(shown), 3 if turned_on else 0)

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


    @needs_solidcraft
    def test_delete_face_from_safe_path_staged_entry_uses_injected_runtime(self):
        import shutil
        import sys
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            entry = root / 'plugin.py'
            shutil.copyfile(editor.__file__, entry)
            for name in editor._HELPERS:
                shutil.copyfile(Path(editor.__file__).with_name(name + '.py'), root / (name + '.py'))
            code = r'''import json, runpy, sys
from pathlib import Path
import build123d as bd
entry = Path(sys.argv[1])
runtime = runpy.run_path(str(entry), run_name="staged_plugin")
helper = runtime["local_module"]("studio_solidcraft_finishing")
assert "studio_solidcraft" not in sys.modules
shape = bd.Box(20,10,6,align=(bd.Align.MIN,)*3)
edge = next(e for e in shape.edges() if e.distance_to(bd.Vector(10,10,6)) < 1e-8)
shape = shape.fillet(1,[edge])
commands = [
 {"command":"solid.box","params":{"length":20,"width":10,"height":6,"body_name":"Part"}},
 {"command":"solid.fillet","params":{"edges":[[10,10,6]],"radius":1,"tangent_chain":False,"body":"Part"}},
 {"command":"face.delete","params":{"faces":[[10,9+2**-.5,5+2**-.5]],"body":"Part"}}]
batch, saved = entry.parent/"commands.json", entry.parent/"native.json"
batch.write_text(json.dumps(commands))
runtime["invoke"](runtime["cli"](),"run",str(batch),"--save",str(saved))
document = json.loads(saved.read_text())
change = helper.delete_face_command(document["features"][-1],shape,document,runtime["export_native_document"])
assert change["command"] == "delete_face", change
assert "studio_solidcraft" not in sys.modules
print("safe-path native Delete Face passed")
'''
            env = {k:v for k,v in os.environ.items() if k != 'PYTHONPATH'}
            result = subprocess.run([sys.executable, '-P', '-B', '-c', code, str(entry)], cwd=root, env=env, text=True, capture_output=True, timeout=60)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn('safe-path native Delete Face passed', result.stdout)

    @needs_solidcraft
    def test_agent_drawing_preserves_existing_sheets_and_source_hashes(self):
        from cad.edit import service
        document = "2214dba3-2b27-5933-ac82-f05c6d527dd7"
        trace = {"ok": True, "files": {"part.py": "current"}}
        original = {"name": "Original"}
        added = {"name": "Review"}
        metadata = {"drawings": [original], "assembly": {"mates": []}}
        workspace = editor.local_module("studio_solidcraft_workspace")
        drawing = editor.local_module("studio_solidcraft_drawing")

        def build(_program, verb, batch, in_flag, source, save_flag, output, results):
            self.assertEqual((verb, in_flag, save_flag, results), ("run", "--in", "--save", "--results"))
            design = json.loads(Path(source).read_text())
            self.assertEqual(design["drawings"], [original])
            self.assertEqual(len(json.loads(Path(batch).read_text())), 1)
            params = json.loads(Path(batch).read_text())[0]["params"]
            self.assertEqual(params, {"name": "Review", "standard_views": True, "projection": "third", "units": "mm", "reply": "short"})
            Path(output).write_text(json.dumps({**design, "drawings": [original, added]}))
            return json.dumps([added])

        with (patch.object(service, "shared_service") as cad,
              patch.object(workspace, "state", return_value={"workspace": metadata, "revision": "old", "path": "sheet"}),
              patch.object(workspace, "save") as save,
              patch.object(editor, "run", return_value={"design": '{"features":[]}'}),
              patch.object(editor, "cli"),
              patch.object(editor, "_current_source", return_value=Path("part.py")),
              patch.object(service, "project_root", return_value=Path(".")),
              patch.object(drawing, "drawing_scripts", return_value=[Path("part_drawing.py")]),
              patch.object(drawing, "stated", return_value={"projection": "third", "units": "mm"}),
              patch.object(drawing, "dress", side_effect=lambda design, *_: (design, ["2 fits"])),
              patch.object(editor, "invoke", side_effect=build)):
            cad.return_value.state.return_value = trace
            made = editor.create_drawing(document, "Review")
            self.assertEqual(made["drawing"], added)
            self.assertEqual((made["dimensionsFrom"], made["notCarriedOver"]), ("part_drawing.py", ["2 fits"]))
            self.assertEqual(editor._shown("sheet")["drawing"], "Review")
            save.assert_called_once_with(document, trace["files"], "old", {**metadata, "drawings": [original, added]})
            with self.assertRaisesRegex(ValueError, "already has that name"):
                editor.create_drawing(document, "Original")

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
            # What the service says of the moment is not part of the script.
            self.assertEqual(first, editor._design_key("part", {**trace, "building": {"done": 1}, "authors": {}}, [4], ["Thickness"], program))
            program.write_bytes(b"other runtime")
            self.assertNotEqual(first, editor._design_key("part", trace, [4], ["Thickness"], program))

    def test_a_part_is_worked_out_ahead_by_a_process_that_ends_when_idle(self):
        with tempfile.TemporaryDirectory() as folder:
            helper = Path(folder) / "helper.py"
            helper.write_text("import sys, json\nfor line in sys.stdin: print(json.loads(line)['key'], flush=True)\n")
            ahead = editor._Ahead()
            ahead.IDLE = 0
            with patch.object(editor, "__file__", str(helper)):
                ahead.add("one", {})
                process = ahead.process
            self.assertEqual(process.wait(30), 0)
            self.assertFalse(ahead.finish("one"))

    def test_a_part_opened_while_it_is_worked_out_waits_for_it_but_not_for_the_queue(self):
        ahead = editor._Ahead()
        first, second = threading.Event(), threading.Event()
        ahead.wanted.update(first=first, second=second)
        self.assertFalse(ahead.finish("second"))
        first.set()
        self.assertTrue(ahead.finish("first"))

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
             patch.object(editor, "_current_source", return_value=Path(__file__)) as verify, \
             patch.object(editor, "invoke") as invoke:
            editor._remember_design("cached", {"design": "native history"})
            self.assertEqual(editor.run([4], document="part", trace={"files": {"part.py": "hash"}}), {"design": "native history"})
            self.assertEqual(verify.call_count, 2)
            invoke.assert_not_called()
            verify.side_effect = ValueError("The script changed")
            with self.assertRaisesRegex(ValueError, "script changed"):
                editor.run([4], document="part", trace={"files": {"part.py": "hash"}})
            invoke.assert_not_called()

    @needs_solidcraft
    def test_an_agent_can_show_a_workspace_of_a_scripted_part(self):
        from cad.edit import service
        document = "12345678-1234-4234-8234-123456789abc"
        with tempfile.TemporaryDirectory() as folder:
            script = Path(folder) / "part.py"
            shown = script.resolve().with_suffix(".solidcraft.json")
            with patch.object(service, "script_for", return_value=script):
                editor.answer("tools/call", {"name": "show_workspace", "arguments": {
                    "document": document, "workspace": "render"}})
                self.assertEqual(editor._shown(shown)["workspace"], "rendering")
                with self.assertRaisesRegex(ValueError, "Choose design"):
                    editor.show_workspace(document, "fea")
            with patch.object(service, "script_for", return_value=None), \
                    self.assertRaisesRegex(ValueError, "Python script"):
                editor.show_workspace(document, "design")
            editor._SHOWN[str(shown)]["id"] -= 2 * 3_600_000_000
            self.assertIsNone(editor._shown(shown))
