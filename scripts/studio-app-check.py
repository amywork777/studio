#!/usr/bin/env python3
"""Checks an installed or built Studio the way a friend's first hour would use it: by the CAD tools the app carries,
not the checkout's. First, every package a skill's part script names in its header imports in the app's own Python,
where the viewer runs a part (`skill_imports`). Then, with that Python and a home of its own, it starts the bundled
CAD server (`cad server start`: from text-to-cad 0.11.12 a command no longer starts one), asks the plugin's MCP server
for Studio's CAD views as the app does (`views_offered`), builds the motor mount example's plate, rebuilds all of
every example's delivered STEP files and compares each with the one the example ships with, then solves every
example's strength study and holds each answer to the one the example ships with. Last, nothing it ran may have
written outside the CAD tools' own folders (`stray_writes`). No pass, no release.

    python3 scripts/studio-app-check.py <the app's studio folder>

The studio folder is `Studio.app/Contents/Resources/studio` on a Mac and `resources\\studio` beside Studio.exe on
Windows. Nothing it writes is the person's: the home is a scratch folder, removed after, and the engine listens on
its own port (`check_engine_port`), never the app's (3345) or a checkout's (3346), so it never retires either,
and one a leftover engine from an earlier check holds never stops it.
"""

from __future__ import annotations

import json
import os
import shutil
import socket
import subprocess
import sys
import re
import tempfile
import time
import tomllib
from pathlib import Path
from queue import Empty, Queue
from threading import Thread

# The part it builds: the motor mount's plate, a model script.
SAMPLE = "motor-mount"
PART = "parts/motor_plate.py"
# A fresh mesh of the same part lands near the shipped answer, not on it.
STRESS_TOLERANCE = 0.25
# `cad <type> solve`'s document type for a study's document, by its ending.
SOLVED_TYPES = {".step": "step", ".stp": "step", ".xbf": "xbf"}
# A rebuilt part matches its shipped STEP when solid_diff finds nothing added or removed. An assembly's solids are fused
# first, which leaves the same sliver each way between two runs of one model: at most 0.0115% of its volume across the
# five examples on text-to-cad 0.10.3. Its parts are held exactly, so this hides no change to a part.
ASSEMBLY_SLIVER = 0.0005


def python_of(bundle: Path) -> Path:
    windows = bundle / "python" / "python.exe"
    return windows if windows.is_file() else bundle / "python" / "bin" / "python3"


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__.strip().splitlines()[-4], file=sys.stderr)
        return 2
    bundle = Path(sys.argv[1]).resolve()
    python = python_of(bundle)
    samples = bundle / "sample"
    # Each study beside the answer the example ships with, the folder its solve wrote (`<name>/result.json`), which
    # names the document it solved.
    studies = sorted(study for study in samples.glob("*/studies/*.study.json") if shipped_answer(study).is_file())
    for needed in (python, samples / SAMPLE / PART):
        if not needed.is_file():
            print(f"FAIL the app carries no {needed}", file=sys.stderr)
            return 1
    wheels = bundle / "wheels"
    if not any(wheels.glob("cad-*.whl")):
        print(f"FAIL the app carries no library wheel under {wheels}", file=sys.stderr)
        return 1
    # An install record naming the build's wheel sends an integration made on first use to a file that is gone.
    # From text-to-cad 0.11.12 one distribution, `cad`, holds the library, the server and cad-mcp.
    named = subprocess.run([str(python), "-c", "from importlib.metadata import distribution as d; "
                            "print('cad' if d('cad').read_text('direct_url.json') else '')"],
                           capture_output=True, text=True)
    if named.returncode != 0 or named.stdout.strip():
        print(f"FAIL still installed from the build's wheel: {named.stdout.strip() or named.stderr.strip()}",
              file=sys.stderr)
        return 1
    if not studies:
        print(f"FAIL the app carries no example with a strength study under {samples}", file=sys.stderr)
        return 1
    if skill_imports(bundle, python) != 0:
        return 1

    with tempfile.TemporaryDirectory(prefix="studio-app-check-") as folder:
        home = Path(folder)
        cad = home / "cad"
        # The app's own solver, cad[calculix]'s, never one CAD_CCX names here.
        env = {
            # XDG_* would send a write outside the scratch home, where `stray_writes` can't see it.
            **{name: value for name, value in os.environ.items() if name != "CAD_CCX" and not name.startswith("XDG_")},
            # As studioEngine.ts gives the app's, on a port of this check's own.
            "CAD_STATE_DIR": str(cad / "state"),
            "CAD_CACHE_DIR": str(cad / "cache"),
            "CAD_ENGINE_DIR": str(cad / "engine"),
            "CAD_ENGINE_PORT": check_engine_port(),
            "CAD_LAUNCHER_DIR": str(home / "bin"),
            # As the app's: its CAD tools never update themselves to the index's cad mid-check, which speaks
            # another worker contract than Studio's.
            "CAD_UPDATE_CHECK": "0",
            "CAD_TELEMETRY": "0",
            "CAD_STUDIO_ENGINE": "1",
            "CAD_UPDATE_FIND_LINKS": str(wheels),
            # A home with nothing in it: no tool this Mac or PC happens to have cached stands in for one the app
            # is missing.
            "HOME": str(home),
            "USERPROFILE": str(home),
            "DO_NOT_TRACK": "1",
        }
        shutil.copytree(samples, home / "sample", ignore=shutil.ignore_patterns("__pycache__"))

        def cad_command(*args: str, cwd: Path, timeout: int) -> subprocess.CompletedProcess[str]:
            started = time.monotonic()
            done = subprocess.run([str(python), "-P", "-m", *args], cwd=cwd, env=env, capture_output=True,
                                  text=True, timeout=timeout)
            print(f"{'ok  ' if done.returncode == 0 else 'FAIL'} {' '.join(args)} "
                  f"({time.monotonic() - started:.0f} s)", flush=True)
            if done.returncode != 0:
                print("\n".join(f"{done.stdout}{done.stderr}".splitlines()[-15:]), file=sys.stderr)
            return done

        try:
            if cad_command("cad_server.cli", "server", "start", cwd=home, timeout=300).returncode != 0:
                return 1
            if views_offered(bundle, env, home) != 0:
                return 1
            # Omega ships for macOS/Linux only; exercise the bundled mesher, not a developer's cache.
            if sys.platform != "win32":
                implicit = home / "sample" / "implicit-sphere.gsl"
                implicit.write_text("@scene(30)\n@range(3, 8) radius = 5.0;\nreturn sphere(radius);\n", encoding="utf-8")
                if cad_command("cad_server.cli", "gsl", "validate", str(implicit), cwd=home, timeout=300).returncode:
                    return 1
            if cad_command("cad_server.cli", "run", PART, cwd=home / "sample" / SAMPLE, timeout=600).returncode:
                return 1
            failed = 0
            for project in sorted(path.parent for path in (home / "sample").glob("*/studio-sample.json")):
                failed += rebuilt_as_shipped(project, samples / project.name, home / "compared", cad_command)
            for study in studies:
                project = home / "sample" / study.parent.parent.name
                shipped = json.loads(shipped_answer(study).read_text(encoding="utf-8"))
                # text-to-cad 0.11's `cad <type> solve`, its results written into a folder of their own.
                document = shipped["path"]
                solved = cad_command("cad_server.cli", SOLVED_TYPES[Path(document).suffix.lower()], "solve",
                                     document, "--study", str(study.relative_to(study.parent.parent)),
                                     "--out", str(home / "solved" / project.name), "--json", cwd=project,
                                     timeout=900)
                failed += 1 if solved.returncode != 0 else held_to_shipped(project.name, solved.stdout, shipped)
            failed += stray_writes(home)
            return 1 if failed else 0
        finally:
            subprocess.run([str(python), "-P", "-m", "cad_server.cli", "server", "stop"], env=env, capture_output=True,
                           timeout=60)


# A part script's inline header (PEP 723), as a skill shows it: `# /// script`, its TOML as comments, `# ///`.
SCRIPT_HEADER = re.compile(r"^# /// script\n((?:#(?: .*)?\n)+?)# ///$", re.MULTILINE)
# What the app's Python is asked of each package: installed, and its own modules import.
IMPORTS = """
import importlib, sys
from importlib.metadata import PackageNotFoundError, distribution, packages_distributions
name = sys.argv[1]
try:
    distribution(name)
except PackageNotFoundError:
    sys.exit(f"{name} is not installed")
wanted = name.lower().replace("-", "_").replace(".", "_")
modules = sorted(module for module, owners in packages_distributions().items()
                 if any(owner.lower().replace("-", "_").replace(".", "_") == wanted for owner in owners))
for module in modules or [wanted]:
    importlib.import_module(module)
"""


def skill_dependencies(bundle: Path) -> dict[str, list[str]]:
    """Each package a part script in a bundled skill names in its header, with the skills that name it."""
    named: dict[str, list[str]] = {}
    for skill in sorted(bundle.glob("marketplace/plugins/*/skills/*/SKILL.md")):
        for header in SCRIPT_HEADER.findall(skill.read_text(encoding="utf-8")):
            toml = "\n".join(line[2:] for line in header.splitlines())
            for requirement in tomllib.loads(toml).get("dependencies", []):
                package = re.match(r"[A-Za-z0-9][A-Za-z0-9._-]*", requirement).group(0)
                named.setdefault(package, []).append(skill.parent.name)
    return named


def skill_imports(bundle: Path, python: Path) -> int:
    """Every package a skill's part script names in its header is in the app's own Python: the viewer imports a part's
    script there, never in the environment `cad run` would make from the header, so a package missing from the app's
    Python is a part no one can open (`ModuleNotFoundError`, as bd_warehouse was in Studio 0.1.19)."""
    named = skill_dependencies(bundle)
    if not named:
        print(f"FAIL no skill under {bundle / 'marketplace'} names a package its part scripts import", file=sys.stderr)
        return 1
    failed = 0
    for package, skills in sorted(named.items()):
        # -I -B: nothing of this process's settings, and no bytecode written into the app.
        done = subprocess.run([str(python), "-I", "-B", "-c", IMPORTS, package], capture_output=True, text=True,
                              timeout=300)
        ok = done.returncode == 0
        print(f"{'ok  ' if ok else 'FAIL'} the app's Python imports {package}, which "
              f"{', '.join(sorted(set(skills)))} names", flush=True)
        if not ok:
            print("\n".join(f"{done.stdout}{done.stderr}".strip().splitlines()[-3:]), file=sys.stderr)
            failed += 1
    return 1 if failed else 0


# The tools Studio's viewer needs from the plugin's MCP server: the CAD tab and the engine's HTTP door.
VIEW_TOOLS = ("cad_open", "cad_http")


def views_offered(bundle: Path, env: dict[str, str], home: Path) -> int:
    """The plugin's MCP server, run as the app runs it (its codex.mcp.json's command, arguments and settings), offers
    Studio (`t3code`, declaring MCP Apps) the CAD views. text-to-cad 0.11.12+ serves views only to a client named
    codex unless told otherwise (`CAD_MCP_PRESENTATION`), and a Studio without them opens no model."""
    started = time.monotonic()
    plugins = sorted(bundle.glob("marketplace/plugins/*/codex.mcp.json"))
    if not plugins:
        print(f"FAIL the app carries no plugin MCP server under {bundle / 'marketplace'}", file=sys.stderr)
        return 1
    # The app fills in its Python where the plugin names it (studioAppBundle.ts, scripts/studio-app-plugin.py).
    text = plugins[0].read_text(encoding="utf-8").replace("@@STUDIO_PYTHON@@", json.dumps(str(python_of(bundle)))[1:-1])
    server = json.loads(text)["mcpServers"]["cad"]
    process = subprocess.Popen([server["command"], *server.get("args", [])], cwd=home,
                               env={**env, **server.get("env", {})}, stdin=subprocess.PIPE,
                               stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    answers: Queue = Queue()
    Thread(target=lambda: [answers.put(line) for line in process.stdout], daemon=True).start()

    def send(message: dict) -> None:
        process.stdin.write(json.dumps(message) + "\n")
        process.stdin.flush()

    def answer(ident: int, until: float) -> dict | None:
        while time.monotonic() < until:
            try:
                message = json.loads(answers.get(timeout=max(0.1, until - time.monotonic())))
            except (Empty, ValueError):
                continue
            if message.get("id") == ident:
                return message
        return None

    names: list[str] = []
    try:
        send({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {
            "protocolVersion": "2025-06-18", "clientInfo": {"name": "t3code", "version": "studio-app-check"},
            "capabilities": {"extensions": {"io.modelcontextprotocol/ui": {"mimeTypes": ["text/html;profile=mcp-app"]}}}}})
        answer(1, time.monotonic() + 300)
        send({"jsonrpc": "2.0", "method": "notifications/initialized"})
        until, ident = time.monotonic() + 300, 2
        while time.monotonic() < until and not set(VIEW_TOOLS) <= set(names):
            send({"jsonrpc": "2.0", "id": ident, "method": "tools/list"})
            listed = answer(ident, min(until, time.monotonic() + 30)) or {}
            names = [tool.get("name") for tool in (listed.get("result") or {}).get("tools", [])]
            ident += 1
            if not set(VIEW_TOOLS) <= set(names):
                time.sleep(2)
    finally:
        process.kill()
        process.wait(timeout=30)
    missing = [name for name in VIEW_TOOLS if name not in names]
    print(f"{'FAIL' if missing else 'ok  '} the plugin's MCP server offers Studio {', '.join(VIEW_TOOLS)}"
          f"{f' (missing {missing}; offered {names or None})' if missing else ''} ({time.monotonic() - started:.0f} s)",
          flush=True)
    return 1 if missing else 0


# Where the check's runs may write in its scratch home: the CAD tools' own folders (`cad`, `bin`, as studioEngine.ts names
# them) and the check's copies and results.
OWN_FOLDERS = ("cad", "bin", "sample", "compared", "solved")
# ezdxf's list of the computer's fonts. Only XDG_CACHE_HOME moves it, which would move every tool's cache with it, and
# it holds no CAD data, so it can't clash with a text-to-cad installed beside Studio.
SHARED_FILES = (Path(".cache", "ezdxf", "font_manager_cache.json"),)


def stray_writes(home: Path) -> int:
    """Every file the check's runs left in the scratch home outside the CAD tools' own folders: what the app would have
    written into the person's home, where a text-to-cad installed beside it keeps its data (Jake's condition for
    Studio's own copy). On Windows the home is %USERPROFILE%; %LOCALAPPDATA% is not watched."""
    stray = sorted(
        path.relative_to(home)
        for path in home.rglob("*")
        if not path.is_dir()
        and path.relative_to(home).parts[0] not in OWN_FOLDERS
        and path.relative_to(home) not in SHARED_FILES
    )
    print(f"{'FAIL' if stray else 'ok  '} the CAD tools wrote nothing outside Studio's own folders"
          f"{': ' + ', '.join(map(str, stray[:20])) if stray else ''}", flush=True)
    return 1 if stray else 0


def check_engine_port() -> str:
    """A port nothing listens on now, for this check's engine alone."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.bind(("127.0.0.1", 0))
        return str(probe.getsockname()[1])


def shipped_answer(study: Path) -> Path:
    """The answer an example ships for a study: the folder its solve wrote, named for the study
    (`studies/bracket.study.json` beside `studies/bracket/result.json`)."""
    return study.with_name(study.name.removesuffix(".study.json")) / "result.json"


def rebuilt_as_shipped(project: Path, shipped: Path, compared: Path, cad_command) -> int:
    """Runs an example's `exports.py` in its copy, then compares each STEP it delivers with the shipped one: 1 if any
    differs, or was not rebuilt. Files bought in (`imported`) are not made here."""
    delivered = {path: path.stat().st_mtime_ns for path in sorted(project.rglob("*.step"))
                 if "imported" not in path.relative_to(project).parts}
    if not delivered:
        print(f"FAIL {project.name}: the example delivers no STEP", file=sys.stderr)
        return 1
    done = cad_command("cad_server.cli", "run", "exports.py", cwd=project, timeout=1200)
    if done.returncode != 0:
        return 1
    # text-to-cad 0.11.6 leaves a file that already holds the bytes an export makes as it is, and says so:
    # `unchanged <path> (<size>): it holds these bytes already`. That file was rebuilt, to the same bytes.
    unchanged = [line.removeprefix("unchanged ") for line in f"{done.stdout}\n{done.stderr}".splitlines()
                 if line.startswith("unchanged ")]
    failed = 0
    for rebuilt, written in delivered.items():
        relative = rebuilt.relative_to(project)
        kept = any(line.startswith((f"{rebuilt} (", f"{rebuilt.resolve()} (", f"{relative.as_posix()} (")) for line in unchanged)
        if rebuilt.stat().st_mtime_ns == written and not kept:
            print(f"FAIL {project.name}: exports.py did not rebuild {relative.as_posix()}", file=sys.stderr)
            failed += 1
            continue
        out = compared / project.name / relative.with_suffix("")
        cad_command("cad.edit.solid_diff", str(shipped / relative), str(rebuilt), str(out), cwd=project, timeout=300)
        problem = step_difference(json.loads((out / "result.json").read_text(encoding="utf-8")), relative)
        if problem:
            print(f"FAIL {project.name}: {relative.as_posix()} {problem}", file=sys.stderr)
            if "assemblies" in relative.parts:
                print(parts_moved(shipped / relative, rebuilt, project), file=sys.stderr)
            failed += 1
    if not failed:
        print(f"ok   {project.name}: {len(delivered)} STEP files as shipped")
    return 1 if failed else 0


# Each part of an assembly STEP: its label, where it sits and its volume, one line each.
PARTS_OF = """
import sys
from pathlib import Path
from cad import step
def at(v):
    return ", ".join(f"{round(x, 4) + 0.0:.4f}" for x in (v.X, v.Y, v.Z))
for part in step.read(Path(sys.argv[1])).children:
    print(f"{part.label}: at ({at(part.location.position)}) turned ({at(part.location.orientation)}), {part.volume:.3f} mm3")
"""


def parts_moved(shipped: Path, rebuilt: Path, project: Path) -> str:
    """Which parts of a rebuilt assembly sit elsewhere or hold another volume than the shipped one's, so a
    failure says what moved."""
    lines = []
    for path in (shipped, rebuilt):
        done = subprocess.run([sys.executable, "-P", "-c", PARTS_OF, str(path)], cwd=project, capture_output=True,
                              text=True, timeout=300)
        lines.append(done.stdout.splitlines() if done.returncode == 0 else [f"(could not read: {done.stderr[-300:]})"])
    before, after = lines
    moved = [f"     shipped {old}\n     rebuilt {new}" for old, new in zip(before, after) if old != new]
    if len(before) != len(after):
        moved.append(f"     {len(before)} parts shipped, {len(after)} rebuilt")
    return "\n".join(moved) or "     every part sits where it did, with its volume: the difference is in the fuse"


def step_difference(result: dict, relative: Path) -> str | None:
    """What differs in solid_diff's result for a rebuilt STEP, or None when it matches the shipped one."""
    if "error" in result:
        return f"could not be compared: {result['error']}"
    if result["same"]:
        return None
    changed = result["added_mm3"] + result["removed_mm3"]
    if "assemblies" in relative.parts and changed <= ASSEMBLY_SLIVER * result["kept_mm3"]:
        return None
    return (f"changed from the shipped STEP: {result['added_mm3']:.3f} mm3 added, "
            f"{result['removed_mm3']:.3f} mm3 removed, {result['kept_mm3']:.3f} mm3 kept")


def held_to_shipped(name: str, stdout: str, shipped: dict) -> int:
    """The solve's answer beside the example's: forces in balance, stress near the shipped run's, the same verdicts.
    Both are text-to-cad 0.11's `result.json`, whose numbers are its `measurements`."""
    line = next((line for line in reversed(stdout.splitlines()) if line.startswith("{")), "")
    result = json.loads(line) if line else {}
    summary = result.get("measurements") or {}
    expected = shipped["measurements"]
    problems = []
    applied, reaction = summary.get("applied_force_N"), summary.get("reaction_force_N")
    if not applied or not reaction or any(abs(a + r) > 0.01 * max(1.0, abs(a)) for a, r in zip(applied, reaction)):
        problems.append(f"the supports do not carry the load: applied {applied} N, reaction {reaction} N")
    stress, shipped_stress = summary.get("max_von_mises_MPa"), expected["max_von_mises_MPa"]
    if not isinstance(stress, (int, float)) or abs(stress - shipped_stress) > STRESS_TOLERANCE * shipped_stress:
        problems.append(f"peak stress {stress} MPa, where the example's run found {shipped_stress} MPa")
    statuses = [check.get("status") for check in summary.get("checks") or []]
    if statuses != [check["status"] for check in expected["checks"]]:
        problems.append(f"the checks say {statuses}, where the example's run says "
                        f"{[check['status'] for check in expected['checks']]}")
    if problems:
        for problem in problems:
            print(f"FAIL {name}: {problem}", file=sys.stderr)
        return 1
    print(f"ok   {name}: {stress} MPa peak (the example's run: {shipped_stress} MPa), checks {statuses}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
