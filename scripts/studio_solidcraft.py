"""App-only MCP view. SolidCraft receives disposable copies, never the project path."""
import base64
from collections import OrderedDict
import copy
import hashlib
import time
from contextlib import redirect_stdout
from functools import lru_cache
import json
import math
import os
import re
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import importlib.util
from zipfile import ZipFile

URI = "ui://studio/solidcraft"
MIME = "text/html;profile=mcp-app"
RESOURCE_META = {"ui": {"prefersBorder": False, "csp": {
    "connectDomains": ["blob:", "data:", "studio-solidcraft://runtime"],
    "resourceDomains": ["blob:", "data:", "studio-solidcraft://runtime"],
    "wasmUnsafeEval": True}}}


def invoke(program, *args):
    env = dict(os.environ, SOLIDCRAFT_KERNEL="occt")
    env.pop("SOLIDCRAFT_KERNEL_ROUTE", None)
    env.pop("SOLIDCRAFT_KERNEL_FALLBACK", None)
    if sys.platform == "darwin":
        env["DYLD_LIBRARY_PATH"] = str(program.parent / "lib")
    result = subprocess.run([program, *args], env=env, capture_output=True, timeout=90, text=True)
    if result.returncode:
        raise ValueError(result.stderr.strip() or "SolidCraft could not read the part.")
    return result.stdout


@lru_cache(maxsize=1)
def cli():
    root = Path.home() / ".local/share/studio/solidcraft-occt"
    program = root / ("solidcraft-cli.exe" if os.name == "nt" else "solidcraft-cli")
    if not program.is_file():
        raise FileNotFoundError(f"Install the SolidCraft OCCT build at {program} to edit dimensions.")
    # A stock CLI can accept the kernel setting and silently use SolidCore.
    # Check the saved route once per editor process, before sending any part.
    with tempfile.TemporaryDirectory(prefix="studio-kernel-") as folder:
        probe = Path(folder) / "probe.sc"
        invoke(program, "exec", "--save", str(probe), "parameters.list")
        with ZipFile(probe) as design:
            stamp = json.loads(design.read("document.json")).get("kernel") or {}
        if stamp.get("route") != {"*": "occt"}:
            raise ValueError(f"{program} needs the SolidCraft OCCT backend enabled.")
    return program


_HELPERS = ("studio_solidcraft_assembly_faces", "studio_solidcraft_assembly", "studio_solidcraft_workspace", "studio_solidcraft_finishing", "studio_solidcraft_sketch_writeback",
            "studio_solidcraft_history_writeback", "studio_solidcraft_history_undo", "studio_solidcraft_native", "studio_solidcraft_changes", "studio_solidcraft_workspace_source", "studio_solidcraft_built", "studio_solidcraft_drawing",
            "studio_solidcraft_follow")
_HELPER_IDENTITY = None
_HELPER_MODULES = {}


def _restore_helper_modules():
    # A project retrace evicts non-baseline modules. Restore only these already
    # loaded, fingerprinted sibling modules; never add project paths to imports.
    for name, module in _HELPER_MODULES.items():
        sys.modules[name] = module


def local_module(name):
    global _HELPER_IDENTITY, _HELPER_MODULES
    if name not in _HELPERS:
        raise ValueError("Unknown SolidCraft helper.")
    identity = tuple(_fingerprint(Path(__file__).with_name(item + ".py")) for item in _HELPERS)
    # Tracing a script evicts modules outside its baseline. Content fingerprints
    # alone do not prove our helpers are still registered (or still our modules).
    if identity != _HELPER_IDENTITY or any(sys.modules.get(item) is not _HELPER_MODULES.get(item) or item not in _HELPER_MODULES for item in _HELPERS):
        for item in _HELPERS:
            sys.modules.pop(item, None)
        # Fixed sibling paths only: -P remains enabled and no project directory is
        # added to sys.path. Register before execution for ordinary sibling imports.
        for item in _HELPERS:
            spec = importlib.util.spec_from_file_location(item, Path(__file__).with_name(item + ".py"))
            module = importlib.util.module_from_spec(spec)
            sys.modules[item] = module
            spec.loader.exec_module(module)
        _HELPER_MODULES = {item: sys.modules[item] for item in _HELPERS}
        for module in _HELPER_MODULES.values():
            module._restore_helpers = _restore_helper_modules
        _HELPER_IDENTITY = identity
    return sys.modules[name]


_DESIGNS = OrderedDict()
_DESIGN_LIMIT = 4
# The Overview works out a dozen parts ahead, and several projects may be in use.
_DISK_LIMIT = 256 * 1024 * 1024


@lru_cache(maxsize=256)
def _content_fingerprint(path, size, modified, changed):
    with open(path, "rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def _fingerprint(path):
    try:
        stat = path.stat()
    except FileNotFoundError:
        return None
    return _content_fingerprint(str(path.resolve()), stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns)


_PASSING = {"building", "authors", "drawing", "partBuilt", "partBuilding", "partError", "unchanged", "change"}


def _design_key(document, trace, values, labels, program):
    runtime = program.parent
    inputs = [Path(__file__), Path(__file__).with_name("studio_solidcraft_native.py"), program,
              runtime / "revision", runtime / "web/solidcraft.js", runtime / "web/solidcraft_bg.wasm.gz"]
    inputs.extend(Path(__file__).with_name(name + ".py") for name in _HELPERS)
    inputs.extend(sorted((runtime / "lib").glob("*")))
    identity = [(str(path), _fingerprint(path)) for path in inputs if not path.is_dir()]
    # What else is building, and who wrote a line, change between two readings of the same script.
    trace = {name: value for name, value in trace.items() if name not in _PASSING} if trace else trace
    return hashlib.sha256(json.dumps([document, trace, values, labels, identity, "occt"],
                                     sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def _current_source(document, trace):
    from cad.edit import service
    part = service.script_for(document)
    if part is None:
        raise ValueError("The part has no source script.")
    root = service.project_root(part)
    if not trace.get("files") or any(service._hash_inside(root, path) != digest for path, digest in trace["files"].items()):
        raise ValueError("The script changed. Reload before editing.")
    return part


def _disk_cache():
    return Path(os.environ.get("TEXT_TO_CAD_STUDIO_HOME") or Path.home() / ".local/share/studio") / "cache/solidcraft-designs"


def _cached_design(key):
    value = _DESIGNS.get(key)
    if value is not None:
        _DESIGNS.move_to_end(key)
        return copy.deepcopy(value)
    path = _disk_cache() / (key + ".json")
    try:
        if path.stat().st_size > 32 * 1024 * 1024:
            return None
        value = json.loads(path.read_text())
        if not isinstance(value, dict) or not isinstance(value.get("design"), str):
            return None
        path.touch()
        _remember_design(key, value, persist=False)
        return copy.deepcopy(value)
    except (OSError, ValueError):
        return None


def _remember_design(key, value, persist=True):
    _DESIGNS[key] = copy.deepcopy(value)
    _DESIGNS.move_to_end(key)
    while len(_DESIGNS) > _DESIGN_LIMIT:
        _DESIGNS.popitem(last=False)
    if not persist:
        return
    temporary = None
    try:
        folder = _disk_cache()
        folder.mkdir(parents=True, exist_ok=True)
        data = json.dumps(value)
        if len(data.encode()) > 32 * 1024 * 1024:
            return
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=folder, delete=False) as stream:
            stream.write(data)
            temporary = Path(stream.name)
        os.replace(temporary, folder / (key + ".json"))
        files = sorted(folder.glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True)
        room = _DISK_LIMIT
        for path in files:
            room -= path.stat().st_size
            if room >= 0:
                continue
            path.unlink(missing_ok=True)
    except OSError:
        pass  # Derived cache failures must never prevent opening the source.
    finally:
        if temporary is not None:
            try:
                temporary.unlink(missing_ok=True)
            except OSError:
                pass


def _timing(stage, started):
    print(json.dumps({"solidcraft_load": stage, "ms": round((time.perf_counter() - started) * 1000, 2)}), file=sys.stderr)


def workspace_source(document, trace):
    if document is None:
        return None
    script = _current_source(document, trace)
    source = script.read_bytes().decode("utf-8")
    if "SOLIDCRAFT_HISTORY = r" not in source:
        return None
    native = local_module("studio_solidcraft_workspace_source").read_source(source)
    return (script, source, native) if native else None


def run(values, *, document=None, change=None, labels=None, trace=None, only_built=False):
    started = stage = time.perf_counter()
    from cad.engine import ids
    _timing("python_imports", stage)
    cache_key = None
    program = None

    if not isinstance(values, list) or not all(type(v) in (float, int) and math.isfinite(v) for v in values):
        raise ValueError("Expected numeric dimensions.")
    # Source names may collide across files or be reserved by SolidCraft.
    commands = [{"command": "parameters.add", "params": {
        "name": f"size_{i}", "expression": str(v), "unit": ""}} for i, v in enumerate(values)]
    if labels is not None:
        if not isinstance(labels, list) or len(labels) != len(values) or not all(isinstance(s, str) for s in labels):
            raise ValueError("Expected one label per dimension.")
        for command, label in zip(commands, labels):
            command["params"]["comment"] = label
    if change is not None:
        index = change["index"]
        if type(index) is not int or not 0 <= index < len(values):
            raise ValueError("Unknown dimension.")
        commands.append({"command": "parameters.change", "params": {
            "name": f"size_{index}", "expression": change["expression"]}})
    if document is None:
        commands.append({"command": "parameters.list", "params": {}})
        rows = _evaluate(program or cli(), commands)[0][-1]["parameters"]
        by_name = {p["name"]: p for p in rows}
        params = [by_name[f"size_{i}"] for i in range(len(values))]
        if any(p.get("error") or not math.isfinite(p["value"]) for p in params):
            raise ValueError("SolidCraft could not resolve the dimension.")
        return {"parameters": params, "source": None, "native": None, "design": None}

    if not isinstance(trace, dict):
        raise ValueError("Native history needs the current script trace.")
    if not isinstance(document, str) or not ids.is_id(document):
        raise ValueError("Expected a built document.")
    authored = workspace_source(document, trace)
    if authored:
        script, source, (workspace, design, _) = authored
        return {"parameters": [], "source": {"name": script.name, "text": source},
                "native": {"parameters": {}, "workspace": workspace}, "design": json.dumps(design)}
    stage = time.perf_counter()
    program = cli()
    _timing("occt_route", stage)
    if change is None:
        stage = time.perf_counter()
        cache_key = _design_key(document, trace, values, labels, program)
        _timing("cache_identity", stage)
        cached = _cached_design(cache_key)
        if cached is None and _AHEAD.finish(cache_key):
            cached = _cached_design(cache_key)
        if cached is not None:
            _current_source(document, trace)
            _timing("cache_hit_total", started)
            return cached
    part = _current_source(document, trace)
    source = {"name": part.name, "text": part.read_text(encoding="utf-8")}
    stage = time.perf_counter()
    built = _structure(document)
    if built is None and only_built:
        return None
    native, text = _open_part(program, part, document, trace, built)
    _timing("open_part", stage)
    if native.get("assembly"):
        text = local_module("studio_solidcraft_assembly").own_edge_names(text)
    params = [{"name": f"size_{i}", "expression": str(value), "value": value, "unit": ""}
              for i, value in enumerate(values)]
    result = {"parameters": params, "source": source, "native": native, "design": text}
    # Without the built part the design lacks its colours and joints, so it is not kept.
    if cache_key is not None and built is not None:
        _current_source(document, trace)
        _remember_design(cache_key, result)
    _timing("total", started)
    return result


def _evaluate(program, commands, save=False):
    with tempfile.TemporaryDirectory(prefix="studio-part-") as folder:
        script = Path(folder) / "sizes.json"
        script.write_text(json.dumps(commands), encoding="utf-8")
        design = script.with_name("Part.json")
        replies = json.loads(invoke(program, "run", str(script), "--results", *(["--save", str(design)] if save else [])))
        return replies, design.read_text(encoding="utf-8") if save else None


def _structure(document):
    try:
        return local_module("studio_solidcraft_built").structure(document)
    except Exception as error:  # Colours and joints are extra; the part opens without them.
        print(f"SolidCraft could not read the built part: {error}", file=sys.stderr)
        return None


class _Ahead:
    """Works out designs before their parts are opened, in a process of its own: the server answers one
    call at a time, and a part someone opens must not wait behind one they may never open."""

    IDLE = 20

    def __init__(self):
        self.lock = threading.Lock()
        self.wanted = OrderedDict()
        self.process = None
        self.closing = None

    def add(self, key, request):
        with self.lock:
            if key in self.wanted:
                return
            if self.closing is not None:
                self.closing.cancel()
                self.closing = None
            if self.process is None or self.process.poll() is not None:
                self.wanted.clear()
                quiet = {"creationflags": subprocess.CREATE_NO_WINDOW | subprocess.BELOW_NORMAL_PRIORITY_CLASS} if os.name == "nt" else {}
                self.process = subprocess.Popen(
                    [sys.executable, "-P", "-B", __file__, "--ahead"], stdin=subprocess.PIPE,
                    stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, encoding="utf-8", **quiet)
                threading.Thread(target=self._read, args=(self.process,), daemon=True).start()
            self.wanted[key] = threading.Event()
            try:
                self.process.stdin.write(json.dumps({"key": key, **request}) + "\n")
                self.process.stdin.flush()
            except OSError:
                self.wanted.pop(key)

    def _read(self, process):
        for line in process.stdout:
            with self.lock:
                done = self.wanted.pop(line.strip(), None)
                if not self.wanted and self.process is process:
                    self.closing = threading.Timer(self.IDLE, self._close, (process,))
                    self.closing.daemon = True
                    self.closing.start()
            if done:
                done.set()
        process.wait()
        with self.lock:
            if self.process is process:
                left, self.wanted, self.process = self.wanted, OrderedDict(), None
                for each in left.values():
                    each.set()

    def _close(self, process):
        with self.lock:
            if self.process is process and not self.wanted:
                self.process = None
                process.stdin.close()

    def finish(self, key):
        """Waits for a design being worked out right now. One still in the queue is quicker done here."""
        with self.lock:
            doing = next(iter(self.wanted), None) == key
            event = self.wanted.get(key)
        return doing and event.wait(90)


_AHEAD = _Ahead()


def design_ahead(values, document, labels, trace):
    """Has a listed part's design worked out for whoever opens it."""
    key = _design_key(document, trace, values, labels, cli())
    ready = (_disk_cache() / (key + ".json")).is_file()
    if not ready:
        _AHEAD.add(key, {"values": values, "document": document, "labels": labels, "trace": trace})
    return {"ready": ready}


def work_ahead():
    """The process `_Ahead` starts: a request a line in, its key a line out once it is worked out or can't be."""
    if hasattr(os, "nice"):
        os.nice(10)
    out = sys.stdout
    for line in sys.stdin:
        request = json.loads(line)
        key = request.pop("key")
        try:
            with redirect_stdout(sys.stderr):
                run(request.pop("values"), only_built=True, **request)
        except Exception as error:  # Opening the part says what is wrong with it.
            print(f"SolidCraft could not work out a part ahead: {error}", file=sys.stderr)
        print(key, file=out, flush=True)


def _open_part(program, part, document, trace, built):
    """The part's feature history, or its exact solid where SolidCraft cannot repeat a step of the script."""
    try:
        steps = None
        if any(feature.get("kind") in ("Hole", "Fillet") for feature in trace.get("features", [])):
            from cad.edit import service, tracer
            evaluated = tracer.trace({"script": str(part), "root": str(service.project_root(part)), "mesh": False, "document": trace.get("document")})
            if not evaluated.get("ok"):
                raise ValueError(evaluated.get("error", "The script could not be evaluated."))
            steps = tracer.STEPS
        compiled = local_module("studio_solidcraft_native").projection(trace, steps=steps)
        text = _dress(program, compiled, built)
    except Exception as error:
        _current_source(document, trace)
        if built is None:
            raise
        print(f"SolidCraft opened the exact solid: {error}", file=sys.stderr)
        shape = local_module("studio_solidcraft_changes").source_shape(trace, document)
        compiled = local_module("studio_solidcraft_built").solid_projection(trace, shape, built, str(error))
        text = _dress(program, compiled, built)
    native = compiled["bindings"]
    if built and built.get("pmi"):
        try:
            shape = local_module("studio_solidcraft_changes").source_shape(trace, document)
            native["requirements"] = local_module("studio_solidcraft_built").requirements(built, shape)
        except Exception as error:
            print(f"SolidCraft could not place the requirements: {error}", file=sys.stderr)
            native["requirementsMissing"] = True
    return native, text


def _dress(program, compiled, built):
    """The evaluated design with the script's colours, joints and motion on it."""
    commands = compiled["commands"]
    if built is None:
        return _evaluate(program, commands, save=True)[1]
    helper = local_module("studio_solidcraft_built")
    colours, joints, missing = helper.dressing(compiled, built)
    native = compiled["bindings"]
    played, unplayed = helper.motions(built, joints)
    if joints:
        native["assembly"]["scripted"] = True
        try:
            text = _evaluate(program, commands + colours + joints, save=True)[1]
            native.update({"motions": played} if played else {}, **({"motionsMissing": unplayed} if unplayed else {}))
            return text
        except ValueError as error:
            print(f"SolidCraft could not add the script's joints: {error}", file=sys.stderr)
            missing = True
    if missing:
        native["jointsMissing"] = True
    elif unplayed:
        native["motionsMissing"] = unplayed
    return _evaluate(program, commands + colours, save=True)[1]


def native_bindings_for(trace):
    authored = workspace_source(trace.get("document"), trace)
    if authored:
        return {"parameters": {}, "workspace": authored[2][0]}
    return projected_bindings(trace)


def projected_bindings(trace):
    """The bindings of a script read as features, also one that is proposed and not on disk yet."""
    return local_module("studio_solidcraft_native").projection(trace, bindings_only=True)["bindings"]


def export_native_document(document, output):
    invoke(cli(), 'exec', '--in', str(document), 'file.export', json.dumps({'path': str(output)}))


def replay_parameter(design, name, expression=None):
    with tempfile.TemporaryDirectory(prefix="studio-native-check-") as folder:
        root = Path(folder)
        original, result, batch = root / "before.json", root / "after.json", root / "change.json"
        original.write_text(json.dumps(design), encoding="utf-8")
        parameters = {"changes": name} if isinstance(name, dict) else {"name": name, "expression": expression}
        batch.write_text(json.dumps([{"command": "parameters.change", "params": parameters}]), encoding="utf-8")
        invoke(cli(), "run", str(batch), "--in", str(original), "--save", str(result))
        return json.loads(result.read_text(encoding="utf-8"))


def _run_on(design, commands):
    with tempfile.TemporaryDirectory(prefix="studio-drawing-") as folder:
        source = Path(folder) / "part.json"
        output, batch = source.with_name("after.json"), source.with_name("commands.json")
        source.write_text(json.dumps(design), encoding="utf-8")
        batch.write_text(json.dumps(commands), encoding="utf-8")
        replies = json.loads(invoke(cli(), "run", str(batch), "--in", str(source), "--save", str(output), "--results"))
        return replies, json.loads(output.read_text(encoding="utf-8"))


def create_drawing(document, name):
    """Add a dimensioned drawing to the current source-backed SolidCraft design."""
    from cad.edit import service
    from cad.engine import ids

    if not isinstance(document, str) or not ids.is_id(document):
        raise ValueError("Use the model's built document ID.")
    if not isinstance(name, str) or not name.strip() or len(name) > 120:
        raise ValueError("Give the drawing a name of 1 to 120 characters.")
    trace = service.shared_service().state(document)
    if not trace.get("ok"):
        raise ValueError(trace.get("error") or "Could not read the part script.")
    files = trace["files"]
    workspace = local_module("studio_solidcraft_workspace")
    state = workspace.state(document, files)
    metadata = state["workspace"] or {}
    drawings = metadata.get("drawings", [])
    name = name.strip()
    if any(drawing.get("name") == name for drawing in drawings):
        raise ValueError("A native drawing already has that name. Open it to edit it.")
    design = json.loads(run([], document=document, labels=[], trace=trace)["design"])
    design["drawings"] = drawings
    helper = local_module("studio_solidcraft_drawing")
    script = _current_source(document, trace)
    stated, origin = None, None
    for candidate in helper.drawing_scripts(script, service.project_root(script).resolve()):
        try:
            stated, origin = helper.stated(candidate), candidate.name
            break
        except (OSError, ValueError, subprocess.TimeoutExpired) as error:
            print(f"SolidCraft could not read {candidate.name}: {error}", file=sys.stderr)
    if stated is None:
        shape = local_module("studio_solidcraft_changes").source_shape(trace, document)
        helper = local_module("studio_solidcraft_drawing")
        stated = helper.nominal(shape, script.stem.replace("_", " ").capitalize())
    result, design = _run_on(design, [{"command": "drawing.create", "params": {
        "name": name, "standard_views": True, "projection": stated["projection"], "units": stated["units"], "reply": "short",
    }}])
    bodies = [] if design.get("occurrences") else [b for f in design["features"] for b in f.get("body_names", [])]
    design, left = helper.dress(design, name, stated, lambda commands, value: _run_on(value, commands), bodies)
    native_drawings = design["drawings"]
    workspace.save(document, files, state["revision"], {**metadata, "drawings": native_drawings})
    _show(state["path"], "drawing", drawing=name)
    return {"drawing": result[0], "dimensionsFrom": origin or "the part's overall sizes and holes",
            **({"notCarriedOver": left} if left else {}), "openIn": "SolidCraft Drawing workspace on the source part"}


# The agent and the view beside its chat share this process, so an ask needs no file.
_SHOWN = {}


def _show(path, workspace, **detail):
    _SHOWN[str(path)] = {"id": time.time_ns() // 1000, "workspace": workspace, **detail}


def _shown(path):
    """The last ask for the part with this workspace file, for an hour: opening the part another day starts afresh."""
    ask = _SHOWN.get(str(path))
    return ask if ask and time.time_ns() // 1000 - ask["id"] < 3_600_000_000 else None


def show_workspace(document, workspace):
    """Ask the view of a source-backed part to open one of its workspaces."""
    from cad.edit import service
    from cad.engine import ids

    if workspace not in WORKSPACES:
        raise ValueError("Choose design, assemble, drawing, or render.")
    if not isinstance(document, str) or not ids.is_id(document):
        raise ValueError("Use the model's built document ID.")
    script = service.script_for(document)
    if script is None:
        raise ValueError("Only a part with a Python script opens in these workspaces.")
    _show(script.resolve().with_suffix(".solidcraft.json"), WORKSPACES[workspace])
    return {"workspace": workspace, "shownAt": "the end of this turn, or when the part is opened"}


WORKSPACES = {"design": "part", "assemble": "assembly", "drawing": "drawing", "render": "rendering"}

SHOW_TOOL = {
    "name": "show_workspace",
    "description": ("Show a built Studio part in its Design, Assemble, Drawing or Render workspace. "
                    "Parts, assemblies and new native drawings already open in the right one, so use this "
                    "after rendering a part, or when the person asks to see a workspace. Open the part "
                    "with cad_open first if it is not on screen."),
    "inputSchema": {"type": "object", "properties": {
        "document": {"type": "string", "description": "Built document ID printed by the part script"},
        "workspace": {"type": "string", "enum": list(WORKSPACES)},
    }, "required": ["document", "workspace"]},
}


DRAWING_TOOL = {
    "name": "create_native_drawing",
    "description": ("Create an editable four-view drawing in SolidCraft for a built Studio part. It takes the "
                    "dimensions, tolerances and notes of the part's PDF drawing script when the project has one, "
                    "so write that with the engineering-drawing skill first; otherwise it states the overall "
                    "sizes and the holes. notCarriedOver in the reply names what the sheet still lacks. "
                    "Requires a Python-backed part with supported SolidCraft history."),
    "inputSchema": {"type": "object", "properties": {
        "document": {"type": "string", "description": "Built document ID printed by the part script"},
        "name": {"type": "string", "description": "Name of the new editable drawing"},
    }, "required": ["document", "name"]},
}


WORKSPACE_TOOL = {
    "name": "create_workspace_part",
    "description": ("Create a new Python-backed Studio part with editable native SolidCraft history. "
                    "Use a Studio Surfacing, Weldments, Plastic, Forms, or Sheet Metal Part skill for supported commands."),
    "inputSchema": {"type": "object", "properties": {
        "path": {"type": "string", "description": "Absolute path to a new .py file under the Studio project"},
        "workspace": {"type": "string", "enum": ["surfacing", "weldments", "plastic", "forms", "sheetMetal"]},
        "commands": {"type": "array", "items": {"type": "object"}},
    }, "required": ["path", "workspace", "commands"]},
}


def agent_tools():
    """The tools an agent sees, once SolidCraft is turned on (`studio_cad_plugin.solidcraft_skills`)."""
    return [DRAWING_TOOL, WORKSPACE_TOOL, SHOW_TOOL] if os.environ.get("STUDIO_SOLIDCRAFT") == "1" else []


def tool(name, properties, **ui):
    return {"name": name, "description": "Studio part editor", "_meta": {"ui": {"visibility": ["app"], **ui}},
            "inputSchema": {"type": "object", "properties": properties, "required": list(properties)}}


# MCP transports bound individual messages. Only serve the two installed runtime assets.
CHUNK = 1024 * 1024


def runtime_resource(uri):
    if uri == "ui://studio/solidcraft/runtime-manifest":
        root = Path.home() / ".local/share/studio/solidcraft-occt/web"
        return {"contents": [{"uri": uri, "text": json.dumps({"wasm": _fingerprint(root / "solidcraft_bg.wasm.gz")}), "mimeType": "application/json"}]}
    match = re.fullmatch(r"ui://studio/solidcraft/(solidcraft\.js|solidcraft_bg\.wasm\.gz)/(\d{1,5})", uri)
    if not match:
        raise ValueError("Unknown SolidCraft resource.")
    path = Path.home() / ".local/share/studio/solidcraft-occt/web" / match[1]
    if not path.is_file():
        raise FileNotFoundError("Install the SolidCraft web editor with scripts/studio-solidcraft-web.sh.")
    with path.open("rb") as runtime:
        runtime.seek(int(match[2]) * CHUNK)
        data = runtime.read(CHUNK)
    return {"contents": [{"uri": uri, "blob": base64.b64encode(data).decode(), "mimeType": "application/octet-stream"}]}


_WARMING = None


def _warm():
    """What the first part would otherwise wait for: the CAD library, SolidCraft's own check and the runtime's identity."""
    started = time.perf_counter()
    try:
        import build123d  # noqa: F401
        from cad.edit import service, tracer  # noqa: F401
        from cad.engine import ids  # noqa: F401
        for name in ("studio_solidcraft_native", "studio_solidcraft_built", "studio_solidcraft_changes"):
            local_module(name)
        _design_key(None, None, None, None, cli())
    except Exception as error:  # The part that needs it says what is wrong.
        print(f"SolidCraft could not get ready ahead: {error}", file=sys.stderr)
    _timing("warm", started)


def warm():
    """Only for the editor's page: an agent's own copy of this server may never open a part."""
    global _WARMING
    if _WARMING is None:
        _WARMING = threading.Thread(target=_warm, daemon=True)
        _WARMING.start()


def warmed():
    # Tracing a script evicts modules, so no part is read while they are still loading.
    if _WARMING is not None:
        _WARMING.join()


@lru_cache(maxsize=1)
def check_runs():
    # Kept apart from `local_module`, which loads its helpers again after a trace: the runs would be lost.
    path = Path(__file__).with_name("studio_solidcraft_check.py")
    spec = importlib.util.spec_from_file_location(path.stem, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def answer(method, params):
    if method == "initialize":
        return {"protocolVersion": params["protocolVersion"], "capabilities": {"tools": {}, "resources": {}},
                "serverInfo": {"name": "studio-part", "version": "1"}}
    if method == "tools/list":
        sizes = {"values": {"type": "array", "items": {"type": "number"}}}
        return {"tools": [tool("script_editor", {}, resourceUri=URI, entrypoints=[{"type": "file", "extensions": []}]),
                          tool("part_design", {**sizes, "document": {"type": "string"},
                                               "labels": {"type": "array", "items": {"type": "string"}}, "trace": {"type": "object"}}),
                          tool("part_design_ahead", {**sizes, "document": {"type": "string"},
                                                     "labels": {"type": "array", "items": {"type": "string"}}, "trace": {"type": "object"}}),
                          tool("part_native_change", {"document": {"type": "string"}, "trace": {"type": "object"}, "before": {"type": "string"}, "after": {"type": "string"}, "mapping": {"type": "object"}}),
                          tool("part_resize", {"document": {"type": "string"}, "trace": {"type": "object"}, "operation": {"type": "object"}}),
                          tool("part_native_selection", {"document": {"type": "string"}, "trace": {"type": "object"}, "picks": {"type": "array"}}),
                          tool("part_source_selection", {"document": {"type": "string"}, "trace": {"type": "object"}, "selectors": {"type": "array"}}),
                          tool("part_history_begin", {"document": {"type": "string"}, "trace": {"type": "object"}, "before": {"type": "string"}, "after": {"type": "string"}}),
                          tool("part_history_commit", {"document": {"type": "string"}, "trace": {"type": "object"}, "token": {"type": "string"}}),
                          tool("part_bindings", {"trace": {"type": "object"}}),
                          tool("part_export_targets", {"document": {"type": "string"}, "files": {"type": "object"}}),
                          tool("part_workspace_state", {"document": {"type": "string"}, "files": {"type": "object"}}),
                          tool("part_workspace_save", {"document": {"type": "string"}, "files": {"type": "object"}, "revision": {}, "workspace": {"type": "object"}}),
                          tool("check_start", {name: {"type": "string"} for name in ("kind", "project", "result", "part")}),
                          tool("check_state", {"run": {"type": "string"}}), tool("check_stop", {"run": {"type": "string"}}),
                          tool("part_dimension", {**sizes, "change": {"type": "object"}}), *agent_tools()]}
    if method == "resources/read" and params["uri"] == URI:
        warm()
        html = Path(__file__).with_name("editor.html").read_text(encoding="utf-8")
        return {"contents": [{"uri": URI, "mimeType": MIME, "text": html, "_meta": RESOURCE_META}]}
    if method == "resources/read":
        return runtime_resource(params["uri"])
    if method == "tools/call":
        name = params["name"]
        args = params.get("arguments", {})
        if name == "script_editor":
            return {"content": [], "structuredContent": {"script": True}}
        warmed()
        if name == "part_design":
            data = run(args["values"], document=args["document"], labels=args["labels"], trace=args["trace"])
        elif name == "part_design_ahead":
            data = design_ahead(args["values"], args["document"], args["labels"], args["trace"])
        elif name == "part_native_change":
            authored = workspace_source(args["document"], args["trace"])
            if authored:
                from cad.edit import service
                script, source, _ = authored
                data = local_module("studio_solidcraft_workspace_source").change(
                    script, service.project_root(script).resolve(), source, args["after"])
                return {"content": [], "structuredContent": data}
            data = local_module("studio_solidcraft_changes").classify(
                args["trace"], args["before"], args["after"],
                mapping=args["mapping"], document=args["document"], replay=replay_parameter, native_export=export_native_document, native_bindings=projected_bindings)
        elif name == "part_resize":
            data = local_module("studio_solidcraft_follow").resize(args["trace"], args["document"], args["operation"]) or {}
        elif name in ("part_native_selection", "part_source_selection"):
            data = local_module("studio_solidcraft_finishing").map_selection(
                args["document"], args["trace"], picks=args.get("picks") if name == "part_native_selection" else None,
                selectors=args.get("selectors"))
        elif name == "part_history_begin":
            data = local_module("studio_solidcraft_history_undo").begin(args["document"], args["trace"], args["before"], args["after"])
        elif name == "part_history_commit":
            data = local_module("studio_solidcraft_history_undo").commit(args["token"], args["document"], args["trace"])
        elif name == "part_bindings":
            previous = args.get("previousMapping") or {}
            if previous.get("solid"):
                bindings = previous
            else:
                bindings = native_bindings_for(args["trace"])
                if args.get("nativeDocument") and not bindings.get("workspace"):
                    mapper = "studio_solidcraft_assembly" if bindings.get("assembly") else "studio_solidcraft_history_writeback"
                    bindings = local_module(mapper).remap_bindings(
                        args["trace"], bindings, args["nativeDocument"], args.get("previousMapping"))
                if (previous.get("assembly") or {}).get("scripted"):
                    bindings["assembly"]["scripted"] = True
            data = {"native": bindings}
        elif name == "part_export_targets":
            data = local_module("studio_solidcraft_workspace").export_targets(args["document"], args["files"])
        elif name == "part_workspace_state":
            data = local_module("studio_solidcraft_workspace").state(args["document"], args["files"])
            data["show"] = _shown(data["path"])
        elif name == "part_workspace_save":
            data = local_module("studio_solidcraft_workspace").save(args["document"], args["files"], args.get("revision"), args["workspace"])
        elif name == "create_workspace_part":
            data = local_module("studio_solidcraft_workspace_source").create(
                args["path"], args["workspace"], args["commands"], cli, invoke)
        elif name == "create_native_drawing":
            data = create_drawing(args["document"], args["name"])
        elif name == "show_workspace":
            data = show_workspace(args["document"], args["workspace"])
        elif name == "check_start":
            data = check_runs().start(args["kind"], args["project"], args["result"], args["part"])
        elif name in ("check_state", "check_stop"):
            data = (check_runs().state if name == "check_state" else check_runs().stop)(args["run"])
        elif name == "part_dimension":
            data = run(args["values"], change=args["change"])
        else:
            raise ValueError("Unknown part operation.")
        return {"content": [{"type": "text", "text": json.dumps(data)}] if name in ("create_native_drawing", "create_workspace_part", "show_workspace") else [],
                "structuredContent": data}
    if method == "resources/list":
        return {"resources": [{"uri": URI, "mimeType": MIME, "name": "Part editor"}]}
    if method == "resources/templates/list":
        return {"resourceTemplates": []}
    if method == "ping":
        return {}
    raise ValueError("Unknown request.")


if __name__ == "__main__" and "--ahead" in sys.argv:
    work_ahead()
elif __name__ == "__main__":
    for line in sys.stdin:
        message = json.loads(line)
        if "id" not in message:
            continue
        try:
            # cad.export reports written files even with a silent logger. Reserve stdout for MCP.
            with redirect_stdout(sys.stderr):
                result = answer(message["method"], message.get("params", {}))
        except Exception as error:
            result = {"isError": True, "content": [{"type": "text", "text": str(error)}]}
        print(json.dumps({"jsonrpc": "2.0", "id": message["id"], "result": result}), flush=True)
