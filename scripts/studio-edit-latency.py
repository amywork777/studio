#!/usr/bin/env python3
"""How long a hand edit takes to come back from a part's Python script: the round trips a part editor over the
script waits for, each section under a minute.

    CAD_ENGINE_DIR=<scratch> CAD_STATE_DIR=<scratch> CAD_ENGINE_PORT=<free> \\
        text-to-cad/.venv/bin/python scripts/studio-edit-latency.py service|rebuild|solver|operations

`service`: Studio's edit service as it ships (a size typed, a sketch point dragged, the solid built again). It needs a
CAD server started under the same three variables (`cad server start`). `rebuild`: a prototype, one warm process that
keeps the kernel's memo between edits. `solver`: the sketch solver against the sketch's size, its cases written for
`studio-sketch-solver-latency.mjs`. `operations`: single kernel operations, uncached. All of it works on a copy of the
shelf bracket example, and it refuses to run on the engine of an installed Studio or text-to-cad.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import statistics
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PARTS = ROOT / "studio-sample" / "shelf-bracket" / "parts"
WORK = Path(tempfile.gettempdir()) / "studio-edit-latency"
CASES = WORK / "sketches.json"
clock = time.perf_counter


def said(what: str, seconds: list[float]) -> None:
    ms = sorted(each * 1000 for each in seconds)
    print(f"{what:58s} median {statistics.median(ms):7.1f} ms   max {ms[-1]:7.1f}   n={len(ms)}", flush=True)


def part(name: str, *changes: tuple[str, str]) -> Path:
    """A fresh copy of the example with ``changes`` made to its script."""
    folder = WORK / name
    shutil.rmtree(folder, ignore_errors=True)
    shutil.copytree(PARTS, folder)
    script = folder / "shelf_bracket.py"
    text = script.read_text(encoding="utf-8")
    for old, new in changes:
        if old not in text:
            raise SystemExit(f"the example no longer has {old!r}")
        text = text.replace(old, new, 1)
    script.write_text(text, encoding="utf-8")
    return script


def service() -> None:
    from cad.edit.service import EditService

    edits = EditService()

    def ask(**payload) -> dict:
        reply = edits.change(payload)
        if not reply["ok"]:
            raise SystemExit(reply["error"])
        return reply

    def built(started: float) -> tuple[float, float]:
        """When the bracket itself was built, the first of its batch, and when the parts made from it were."""
        first = None
        while True:
            status = edits.building()
            if status["error"] or status["scripts"][0] != "shelf_bracket.py":
                raise SystemExit(status["error"] or f"built {status['scripts']}")
            if first is None and status["done"]:
                first = clock() - started
            if status["done"] == len(status["scripts"]):
                return first, clock() - started
            time.sleep(0.002)

    try:
        script = part("sizes")
        started = clock()
        state = edits.state(str(script))
        said("part read, tracer starting", [clock() - started])
        read, solid = [], []
        for turn in range(10):
            size = next(each for each in state["params"] if each["name"] == "ARM_LENGTH")
            started = clock()
            state = ask(file=str(script), literal=size["id"], text=f"{175 + turn * 0.37:.2f}", files=state["files"])
            read.append(clock() - started)
            solid.append(built(started))
        said("size typed: script written, tree back", read)
        said("size typed: solid built (first left out)", [each for each, _all in solid[1:]])
        said("size typed: the flat pattern and cut file made from it too", [each for _solid, each in solid[1:]])

        # A corner drawn at plain numbers with one dimension taken off, so it can be dragged.
        script = part("sketch", ("    web.length(front, TIP_DEPTH)\n", ""), ("(ARM_LENGTH, -TIP_DEPTH)", "(180.0, -30.0)"))
        state = edits.state(str(script))
        web = next(each for each in state["sketches"] if each["name"] == "Web")
        at = {"file": web["file"], "line": web["line"]}
        frames = []
        for frame in range(60):
            to = [180, -30 - frame / 2]
            op = {"kind": "move", "live": True, "points": [{"point": "Point3", "to": to}]}
            started = clock()
            reply = ask(file=str(script), files=state["files"], sketch={**at, "op": op})
            frames.append(clock() - started)
            corner = next(each for each in reply["sketch"]["state"]["points"] if each["id"] == "Point3")
            if abs(corner["y"] - to[1]) > 1e-3:
                raise SystemExit(f"the corner did not follow the drag: {corner}")
        said("sketch dragged: each solve", frames)
        solid = []
        for turn in range(8):
            started = clock()
            op = {"kind": "move", "points": [{"point": "Point3", "to": [180, -40 - turn * 1.3]}]}
            ask(file=str(script), sketch={**at, "op": op})
            ask(file=str(script), sketch={**at, "op": {"kind": "exit", "changed": True}})
            solid.append(built(started)[0])
        said("sketch let go and left: solid built (first left out)", solid[1:])
    finally:
        edits.close()


def rebuild() -> None:
    from cad.engine import build, mesh

    for name, base in (("ARM_LENGTH", 175.0), ("CORNER", 3.0)):
        script = part("rebuild")
        text = script.read_text(encoding="utf-8")
        solid, drawn = [], []
        for turn in range(12):
            changed, count = re.subn(rf"^{name} = [\d.]+", f"{name} = {base + turn * 0.37:.2f}", text, flags=re.M)
            if count != 1:
                raise SystemExit(f"the example no longer sets {name}")
            started = clock()
            script.write_text(changed, encoding="utf-8")
            report, data = build.preview(script, "shelf_bracket", {})
            if not report["ok"]:
                raise SystemExit(report["error"])
            solid.append(clock() - started)
            start = 0
            for _key, size in report["shapes"]:
                mesh.mesh_shape(mesh.read_shape(data[start:start + size]))
                start += size
            drawn.append(clock() - started)
        said(f"{name}: solid built, warm (first left out)", solid[1:])
        said(f"{name}: solid built and meshed, warm", drawn[1:])


def chain(rectangles: int):
    """A row of dimensioned rectangles, and a free corner of the last."""
    from cad.sketch import Sketch

    sketch = Sketch("Row", plane="Top")
    last = None
    for index in range(rectangles):
        bottom, _right, top, _left = sketch.rectangle((index * 20.0, 0.0), (index * 20.0 + 12.0, 8.0 + index % 3))
        sketch.length(bottom, 12.0)
        if last is None:
            sketch.coincident(bottom.start, sketch.origin)
        else:
            sketch.horizontal_distance(last.start, bottom.start, 20.0)
            sketch.horizontal(last.start, bottom.start)
        last = bottom
    return sketch, top.end


def solver() -> None:
    from cad.sketch.sketch import Line

    cases = []
    for rectangles in (1, 4, 8, 12, 16):
        times = []
        for turn in range(8):
            sketch, corner = chain(rectangles)
            corner.y += 1 + turn * 0.3
            drawn = {point.name: [point.x, point.y] for point in sketch.points}
            started = clock()
            sketch.solve(prefer=[corner])
            times.append(clock() - started)
        said(f"{rectangles * 4} lines, one corner dragged", times)
        ends = lambda ref: [ref.start.name, ref.end.name] if isinstance(ref, Line) else [ref.name]  # noqa: E731
        cases.append({
            "lines": rectangles * 4, "drag": corner.name, "points": {"Origin": [0.0, 0.0], **drawn},
            "relations": [{"kind": each.kind, "refs": [ends(ref) for ref in each.refs], "sign": (each.data or {}).get("sign"),
                           "value": None if each.value is None else float(each.value)} for each in sketch.relations],
            "answer": {point.name: [point.x, point.y] for point in sketch.points},
        })
    WORK.mkdir(exist_ok=True)
    CASES.write_text(json.dumps(cases), encoding="utf-8")
    print(f"node scripts/studio-sketch-solver-latency.mjs {CASES}")


def operations() -> None:
    import build123d as bd

    box, plate = bd.Box(80, 50, 20), bd.Box(200, 120, 8)
    tray = bd.fillet(box.edges().filter_by(bd.Axis.Z), 6)

    def thread(more):
        path = bd.Helix(1.5, 12, 6 + more)
        profile = bd.Plane(path @ 0, x_dir=(1, 0, 0), z_dir=path % 0) * bd.RegularPolygon(0.6, 3)
        return bd.Cylinder(6, 14) - bd.sweep(profile, path=path, is_frenet=True)

    def holes(across, along, more):
        return plate - [bd.Pos((x + 0.5) * 180 / across - 90, (y + 0.5) * 100 / along - 50) * bd.Cylinder(3 + more, 20)
                        for x in range(across) for y in range(along)]

    for what, make in {
        "extrude": lambda more: bd.extrude(bd.Rectangle(80 + more, 50), 20),
        "fillet, 12 edges": lambda more: bd.fillet(box.edges(), 4 + more),
        "shell": lambda more: bd.offset(tray, -2 - more, openings=tray.faces().sort_by(bd.Axis.Z)[-1]),
        "draft, 4 faces": lambda more: bd.draft(box.faces().filter_by(bd.Axis.Z, reverse=True), bd.Plane.XY, 3 + more),
        "loft": lambda more: bd.loft([bd.Rectangle(40 + more, 30).face(), (bd.Pos(0, 0, 30) * bd.Circle(12)).face()]),
        "24 holes": lambda more: holes(6, 4, more),
        "100 holes": lambda more: holes(10, 10, more),
        "modelled thread, 8 turns": thread,
    }.items():
        times = []
        for turn in range(4):
            started = clock()
            made = make(turn * 0.013)
            times.append(clock() - started)
            if not made.is_valid:
                raise SystemExit(f"{what}: not a valid solid")
        said(what, times)


SECTIONS = {each.__name__: each for each in (service, rebuild, solver, operations)}

if __name__ == "__main__":
    if len(sys.argv) != 2 or sys.argv[1] not in SECTIONS:
        raise SystemExit(__doc__)
    missing = [name for name in ("CAD_ENGINE_DIR", "CAD_STATE_DIR", "CAD_ENGINE_PORT") if not os.environ.get(name)]
    if missing:
        raise SystemExit(f"Set {', '.join(missing)} to scratch places first: this must not build on an installed app's CAD server.")
    SECTIONS[sys.argv[1]]()
