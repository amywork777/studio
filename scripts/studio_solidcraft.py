"""App-only MCP view. SolidCraft receives disposable copies, never the project path."""
import base64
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
from zipfile import ZipFile

URI = "ui://studio/solidcraft"
MIME = "text/html;profile=mcp-app"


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


def run(values, *, document=None, change=None, labels=None):
    from cad.engine import api, ids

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
    commands.append({"command": "parameters.list", "params": {}})
    with tempfile.TemporaryDirectory(prefix="studio-part-") as folder:
        script = Path(folder) / "sizes.json"
        script.write_text(json.dumps(commands), encoding="utf-8")
        program = cli()
        args = ["run", str(script), "--results"]
        design = source = None
        if document is not None:
            if not isinstance(document, str) or not ids.is_id(document):
                raise ValueError("Expected a built document.")
            from cad.edit.service import script_for

            # Resolve only the built document. The view never supplies a path to read.
            part = script_for(document)
            if part is not None:
                source = {"name": part.name, "text": part.read_text(encoding="utf-8")}
            step = script.with_name("Part.step")
            design = script.with_name("Part.json")
            api.export(document, str(step), log=lambda _: None)
            args.extend(["--in", str(step), "--save", str(design)])
        rows = json.loads(invoke(program, *args))[-1]["parameters"]
        by_name = {p["name"]: p for p in rows}
        params = [by_name[f"size_{i}"] for i in range(len(values))]
        if any(p.get("error") or not math.isfinite(p["value"]) for p in params):
            raise ValueError("SolidCraft could not resolve the dimension.")
        return {"parameters": params, "source": source, "design": design.read_text(encoding="utf-8") if design else None}


def tool(name, properties, **ui):
    return {"name": name, "description": "Studio part editor", "_meta": {"ui": {"visibility": ["app"], **ui}},
            "inputSchema": {"type": "object", "properties": properties, "required": list(properties)}}


# MCP transports bound individual messages. Only serve the two installed runtime assets.
CHUNK = 1024 * 1024


def runtime_resource(uri):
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


def answer(method, params):
    if method == "initialize":
        return {"protocolVersion": params["protocolVersion"], "capabilities": {"tools": {}, "resources": {}},
                "serverInfo": {"name": "studio-part", "version": "1"}}
    if method == "tools/list":
        sizes = {"values": {"type": "array", "items": {"type": "number"}}}
        return {"tools": [tool("script_editor", {}, resourceUri=URI, entrypoints=[{"type": "file", "extensions": []}]),
                          tool("part_design", {**sizes, "document": {"type": "string"},
                                               "labels": {"type": "array", "items": {"type": "string"}}}),
                          tool("part_dimension", {**sizes, "change": {"type": "object"}})]}
    if method == "resources/read" and params["uri"] == URI:
        html = Path(__file__).with_name("editor.html").read_text(encoding="utf-8")
        return {"contents": [{"uri": URI, "mimeType": MIME, "text": html}]}
    if method == "resources/read":
        return runtime_resource(params["uri"])
    if method == "tools/call":
        name = params["name"]
        args = params.get("arguments", {})
        if name == "script_editor":
            return {"content": [], "structuredContent": {"script": True}}
        if name == "part_design":
            data = run(args["values"], document=args["document"], labels=args["labels"])
        elif name == "part_dimension":
            data = run(args["values"], change=args["change"])
        else:
            raise ValueError("Unknown part operation.")
        return {"content": [], "structuredContent": data}
    if method == "resources/list":
        return {"resources": [{"uri": URI, "mimeType": MIME, "name": "Part editor"}]}
    if method == "resources/templates/list":
        return {"resourceTemplates": []}
    if method == "ping":
        return {}
    raise ValueError("Unknown request.")


if __name__ == "__main__":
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
