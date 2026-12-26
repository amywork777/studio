"""A Python model that owns a SolidCraft feature document as a source literal."""
import ast
import json
import keyword
from pathlib import Path
import re
import tempfile

WORKSPACES = ("surfacing", "weldments", "plastic", "forms", "sheetMetal")
DOCUMENT = re.compile(r"(?ms)^SOLIDCRAFT_HISTORY = r'''\n(.*?)\n'''$")
SHARED_COMMANDS = {
    "parameters.add", "sketch.create", "sketch.finish", "sketch.line",
    "sketch.arc.three_point", "sketch.rectangle.two_point", "sketch.circle",
    "solid.box", "solid.extrude",
}
SPECIALTY_COMMANDS = {
    "surfacing": {"surface.extrude", "surface.loft", "surface.sweep", "surface.trim", "surface.stitch", "surface.thicken"},
    "weldments": {"frame.member", "frame.trim", "frame.end_cap", "frame.gusset", "frame.plate", "weld.create"},
    "plastic": {"plastic.boss", "plastic.snap_fit", "plastic.lip", "plastic.rest", "plastic.manage_rules", "plastic.assign_rule", "solid.rib", "solid.draft"},
    "forms": {"form.prototype.create", "form.prototype.set_vertices", "form.prototype.commit"},
    "sheetMetal": {"sheet.manage_rules", "sheet.flange", "sheet.path_flange", "sheet.tab", "sheet.corner_join", "sheet.hem",
                   "sheet.fold", "sheet.jog", "sheet.unfold", "sheet.refold", "sheet.bead", "sheet.perforate", "sheet.hardware"},
}

SOURCE = """# Studio SolidCraft workspace source. Keep the feature history in this script.
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

import build123d as bd
from cad import model

SOLIDCRAFT_WORKSPACE = {workspace!r}
{history}


@model
def {name}():
    runtime = Path.home() / ".local/share/studio/solidcraft-occt"
    program = runtime / ("solidcraft-cli.exe" if os.name == "nt" else "solidcraft-cli")
    if not program.is_file():
        raise ValueError("This part was made with SolidCraft, which isn't on this computer.")
    env = dict(os.environ, SOLIDCRAFT_KERNEL="occt")
    env.pop("SOLIDCRAFT_KERNEL_ROUTE", None)
    env.pop("SOLIDCRAFT_KERNEL_FALLBACK", None)
    if sys.platform == "darwin":
        env["DYLD_LIBRARY_PATH"] = str(runtime / "lib")
    with tempfile.TemporaryDirectory(prefix="studio-workspace-") as folder:
        history = Path(folder) / "part.json"
        history.write_text(SOLIDCRAFT_HISTORY, encoding="utf-8")
        step = history.with_suffix(".step")
        result = subprocess.run(
            [str(program), "exec", "--in", str(history), "file.export", json.dumps({{"path": str(step)}})],
            env=env, capture_output=True, text=True, timeout=90,
        )
        if result.returncode:
            raise ValueError(result.stderr.strip() or "SolidCraft could not rebuild the workspace part.")
        part = bd.import_step(step)
        part.label = {name!r}
        return part


if __name__ == "__main__":
    {name}()
"""


def history_literal(design):
    data = json.dumps(design, indent=2, ensure_ascii=True, allow_nan=False).replace("'", r"\u0027")
    return "SOLIDCRAFT_HISTORY = r'''\n" + data + "\n'''"


def read_source(source):
    match = DOCUMENT.search(source)
    if not match:
        return None
    declaration = re.search(r"(?m)^SOLIDCRAFT_WORKSPACE = (.+)$", source)
    workspace = ast.literal_eval(declaration[1]) if declaration else None
    if workspace not in WORKSPACES:
        return None
    design = json.loads(match[1])
    return workspace, design, match.span()


def _validate_commands(workspace, commands):
    if workspace not in WORKSPACES or not isinstance(commands, list) or not 0 < len(commands) <= 60:
        raise ValueError("Choose a workspace and supply from 1 to 60 native commands.")
    allowed = SHARED_COMMANDS | SPECIALTY_COMMANDS[workspace]
    for command in commands:
        if not isinstance(command, dict) or command.keys() != {"command", "params"}:
            raise ValueError("Each command needs a command ID and params.")
        if command["command"] not in allowed or not isinstance(command["params"], dict):
            raise ValueError(f"Unsupported workspace command: {command['command']!r}")
    if not any(command["command"] in SPECIALTY_COMMANDS[workspace] for command in commands):
        raise ValueError("Include a feature from the requested workspace.")


def create(path, workspace, commands, program, invoke):
    _validate_commands(workspace, commands)
    target = Path(path).expanduser()
    if not target.is_absolute() or target.suffix != ".py" or not re.fullmatch(r"[a-z][a-z_0-9]{0,64}", target.stem) or keyword.iskeyword(target.stem):
        raise ValueError("Use an absolute path to a new lower-case Python part file in the project.")
    if target.exists() or target.is_symlink():
        raise ValueError("The source already exists. Edit it instead of replacing it.")
    with tempfile.TemporaryDirectory(prefix="studio-workspace-source-") as folder:
        batch = Path(folder) / "commands.json"
        batch.write_text(json.dumps(commands, allow_nan=False), encoding="utf-8")
        design = batch.with_name("part.json")
        invoke(program(), "run", str(batch), "--save", str(design))
        value = json.loads(design.read_text(encoding="utf-8"))
        if not value.get("features"):
            raise ValueError("Finish the workspace feature before saving the source.")
        invoke(program(), "exec", "--in", str(design), "file.export",
               json.dumps({"path": str(design.with_suffix(".step"))}))
    source = SOURCE.format(workspace=workspace, history=history_literal(value), name=target.stem)
    with target.open("x", encoding="utf-8") as output:
        output.write(source)
    return {"script": str(target), "workspace": workspace, "featureCount": len(value["features"])}


def change(script, root, source, after):
    from cad.edit import commands

    _, old, span = read_source(source)
    new = json.loads(after)
    if old.get("format") != new.get("format") or not isinstance(new.get("features"), list):
        raise ValueError("SolidCraft returned an incompatible workspace design.")
    for key in ("drawings", "camera", "visibility", "selected"):
        new.pop(key, None)
    candidate = source[:span[0]] + history_literal(new) + source[span[1]:]
    return {"change": {"native_splice": {"file": script.relative_to(root).as_posix(),
                                         "hunks": commands.hunks(source, candidate)}},
            "note": "Updated the SolidCraft workspace history in the Python source."}
