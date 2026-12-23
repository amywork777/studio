"""Runs a strength check or a machining job again from its result's own inputs, as a process the view polls."""
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import time
import uuid

RUNS = {}


def _inside(project, path):
    path = Path(path).resolve()
    if not path.is_relative_to(project) or not path.is_file():
        raise ValueError(f"{path.name} is not in this project.")
    return path


def _read(path):
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return value if isinstance(value, dict) else {}


def inputs(kind, project, result, part):
    """The study or job a result was made from: its file, else the study kept in the result. None when neither is there."""
    if kind == "study":
        found = [path for path in result.parent.glob("*.json") if path != result and "loads" in _read(path)]
        if len(found) == 1:
            return found[0]
        return (_read(result).get("measurements") or {}).get("study")
    found = list(result.parent.glob("*.cam.json")) or [
        path for path in {part.with_suffix(".cam.json"), project / f"{part.stem}.cam.json"} if path.is_file()]
    return found[0] if len(found) == 1 else None


def command(kind, part, source, folder):
    verb, flag = ("solve", "--study") if kind == "study" else ("plan", "--job")
    return [sys.executable, "-P", "-B", "-m", "cad_server.cli", "step", verb, str(part), flag, str(source),
            "--out", str(folder), "--json"]


def start(kind, project, result, part):
    if kind not in ("study", "job"):
        raise ValueError("Unknown check.")
    project = Path(project).resolve()
    view = _inside(project, result)
    result, part = _inside(project, view.with_suffix(".json")), _inside(project, part)
    source = inputs(kind, project, result, part)
    if source is None:
        return {"missing": True}
    if any(run["folder"] == result.parent and run["process"].poll() is None for run in RUNS.values()):
        raise ValueError("This check is already running.")
    work = tempfile.TemporaryDirectory(prefix="studio-check-")
    if not isinstance(source, Path):
        kept = Path(work.name) / "study.json"
        kept.write_text(json.dumps(source), encoding="utf-8")
        source = kept
    group = {"creationflags": subprocess.CREATE_NEW_PROCESS_GROUP} if os.name == "nt" else {"start_new_session": True}
    with open(Path(work.name) / "out", "wb") as out, open(Path(work.name) / "err", "wb") as err:
        process = subprocess.Popen(command(kind, part, source, result.parent), cwd=project, stdin=subprocess.DEVNULL,
                                   stdout=out, stderr=err, **group)
    run = uuid.uuid4().hex
    RUNS[run] = {"process": process, "work": work, "folder": result.parent, "began": time.monotonic()}
    return {"run": run}


def outcome(stdout, stderr):
    """What went wrong, or None. A part that fails its check is still an answer: its results were written."""
    lines = [line for line in stdout.splitlines() if line.startswith("{")]
    try:
        reply = json.loads(lines[-1]) if lines else {}
    except ValueError:
        reply = {}
    if reply.get("written"):
        return None
    error = reply.get("error")
    findings = [item.get("message") for item in reply.get("findings") or [] if isinstance(item, dict)]
    said = [error.get("message") if isinstance(error, dict) else error, *findings, reply.get("reason"), *stderr.splitlines()[-1:]]
    return next((str(text) for text in said if text), "The check stopped without a result.")


def state(run):
    held = RUNS.get(run)
    if held is None:
        raise ValueError("This check is no longer running.")
    seconds = round(time.monotonic() - held["began"])
    if held["process"].poll() is None:
        return {"running": True, "seconds": seconds}
    work = Path(held["work"].name)
    error = outcome(*((work / name).read_text(encoding="utf-8", errors="replace") for name in ("out", "err")))
    del RUNS[run]
    held["work"].cleanup()
    return {"running": False, "seconds": seconds, **({"error": error} if error else {})}


def stop(run):
    held = RUNS.pop(run, None)
    if held is None:
        return {"running": False}
    process = held["process"]
    if process.poll() is None:
        # The solver is a program the check starts, so the whole group it began stops.
        if os.name == "nt":
            subprocess.run(["taskkill", "/T", "/F", "/PID", str(process.pid)], capture_output=True)
        else:
            os.killpg(process.pid, signal.SIGTERM)
        try:
            process.wait(10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()
    held["work"].cleanup()
    return {"running": False}
