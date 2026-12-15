import { describe, expect, it } from "vite-plus/test";

import type { ListedParameter } from "./partEditor.logic";
import {
  PartEditorSync,
  type DesignEditor,
  type PartService,
  type PartState,
  type PartEditorStatus,
} from "./partEditorSync";

/**
 * The CAD service as its edit routes answer for one script (`cad/edit/service.py`): named sizes read
 * from the text, a change written at the literal's place (and built) and refused when the file
 * moved on, and the part's last build as a STEP that records the sizes it was made from. A script
 * written outside the editor is built only when asked.
 */
function cadService(initial: string) {
  const project = { script: initial, built: initial };
  const hash = (text: string) =>
    `h${[...text].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) >>> 0, 7)}`;
  const read = (script = project.script): PartState => {
    const params = script.split("\n").flatMap((line, index) => {
      const found = /^([A-Z_][A-Z0-9_]*) = ([0-9.]+)/.exec(line);
      if (found === null) return [];
      const [, name = "", text = ""] = found;
      return [
        {
          id: `parts/plate.py:${index + 1}:${name.length + 4}`,
          name,
          file: "parts/plate.py",
          line: index + 1,
          text,
          value: Number(text),
          unit: "mm",
        },
      ];
    });
    return {
      ok: true,
      name: "plate",
      document: "doc1",
      files: { "parts/plate.py": hash(project.script) },
      params,
    };
  };
  const service: PartService = {
    state: async (body) => {
      const files = body.files as Record<string, string> | undefined;
      if (files !== undefined && files["parts/plate.py"] === hash(project.script))
        return { ok: true, unchanged: true };
      return read();
    },
    change: async (body) => {
      const files = body.files as Record<string, string>;
      if (files["parts/plate.py"] !== hash(project.script))
        return {
          ok: false,
          error: "parts/plate.py changed since the editor read it. Look again and retry.",
        };
      const [, line = "0", col = "0"] = String(body.literal).split(":");
      const lines = project.script.split("\n");
      const row = lines[Number(line) - 1] ?? "";
      const at = Number(col) - 1;
      const from = /^[0-9.]+/.exec(row.slice(at))?.[0] ?? "";
      lines[Number(line) - 1] = row.slice(0, at) + String(body.text) + row.slice(at + from.length);
      project.script = lines.join("\n");
      project.built = project.script;
      const name = row.split(" ")[0];
      return {
        ...read(),
        change: { name, from, to: body.text, file: "parts/plate.py", line: Number(line) },
      };
    },
    rebuild: async () => {
      project.built = project.script;
    },
    step: async () => ({
      text: `ISO-10303-21; built from ${read(project.built)
        .params?.map((p) => `${p.name}=${p.text}`)
        .join(",")}`,
    }),
  };
  return { project, service };
}

/** SolidCraft's editor embed holding one design, with the engineer's hand on it. */
function solidCraft() {
  let design: {
    name: string;
    params: { name: string; expr: string; unit: string }[];
    features: unknown[];
  } | null = null;
  let revision = 0;
  const editor: DesignEditor = {
    revision: async () => String(revision),
    exportDesign: async () => ({ text: JSON.stringify(design), revision: String(revision) }),
    importDesign: async (text) => {
      design = JSON.parse(text);
      revision += 1;
    },
    userParameters: async () =>
      (design?.params ?? []).map((param): ListedParameter => ({
        name: param.name,
        expression: param.expr,
        value: Number.parseFloat(param.expr),
        unit: param.unit,
        source: "user",
      })),
  };
  return {
    editor,
    shown: () => design,
    setSize(name: string, expr: string) {
      const param = design?.params.find((candidate) => candidate.name === name);
      if (param !== undefined) param.expr = expr;
      revision += 1;
    },
    addFeature() {
      design?.features.push({ id: 2, name: "Fillet1", type: "fillet" });
      revision += 1;
    },
  };
}

function setup(script: string) {
  const cad = cadService(script);
  const app = solidCraft();
  const notes: string[] = [];
  const statuses: PartEditorStatus[] = [];
  const sync = new PartEditorSync("parts/plate.step", cad.service, app.editor, {
    handEdit: (note) => notes.push(note),
    status: (status) => statuses.push(status),
  });
  const size = (name: string) => app.shown()?.params.find((param) => param.name === name)?.expr;
  const step = () => (app.shown()?.features[0] as { step: string } | undefined)?.step ?? "";
  return { cad, app, notes, statuses, sync, size, step };
}

describe("PartEditorSync", () => {
  it("keeps a size changed in the editor and the AI's later change, both in the script and the editor", async () => {
    const { cad, app, notes, sync, size, step } = setup("WIDTH = 40.0\nHEIGHT = 10\n");

    await sync.load();
    expect(size("WIDTH")).toBe("40 mm");
    expect(step()).toContain("WIDTH=40.0,HEIGHT=10");

    app.setSize("WIDTH", "55 mm");
    await sync.tick();
    expect(cad.project.script).toBe("WIDTH = 55.0\nHEIGHT = 10\n");
    expect(notes).toEqual([
      "In the part editor I changed WIDTH from 40.0 to 55.0 (parts/plate.py, line 1).",
    ]);
    expect(step()).toContain("WIDTH=55.0");

    cad.project.script = cad.project.script.replace("HEIGHT = 10", "HEIGHT = 12");
    await sync.tick();
    expect(cad.project.script).toBe("WIDTH = 55.0\nHEIGHT = 12\n");
    expect([size("WIDTH"), size("HEIGHT")]).toEqual(["55 mm", "12 mm"]);
    expect(step()).toContain("WIDTH=55.0,HEIGHT=12");
    expect(notes).toHaveLength(1);
  });

  it("undoes anything but a size, leaving the script alone", async () => {
    const { cad, app, notes, statuses, sync } = setup("WIDTH = 40.0\n");
    await sync.load();

    app.addFeature();
    await sync.tick();
    expect(app.shown()?.features).toHaveLength(1);
    expect(cad.project.script).toBe("WIDTH = 40.0\n");
    expect(notes).toEqual([]);
    expect(statuses.at(-1)).toMatchObject({ kind: "said", failed: false });
  });

  it("writes nothing over a script that changed since it was read, and shows the script's value", async () => {
    const { cad, app, statuses, sync, size } = setup("WIDTH = 40.0\n");
    await sync.load();

    cad.project.script = "WIDTH = 41.0\n";
    app.setSize("WIDTH", "55 mm");
    await sync.tick();
    expect(cad.project.script).toBe("WIDTH = 41.0\n");
    expect(size("WIDTH")).toBe("41 mm");
    expect(statuses.at(-1)).toMatchObject({ kind: "said", failed: true });
  });
});
