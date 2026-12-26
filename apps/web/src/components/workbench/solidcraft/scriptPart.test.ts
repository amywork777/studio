import { describe, it, expect, vi } from "vite-plus/test";
import { ScriptPart, ScriptProblem, type PartPort } from "./scriptPart";

function fixture() {
  const writes: Record<string, unknown>[] = [];
  const notes: string[] = [];
  let length = 80;
  let building = false;
  let buildError: string | null = null;
  let buildDocument = "plate";
  let othersOnly = false;
  const state = () => ({
    ok: true,
    document: "plate",
    name: "plate",
    files: { "plate.py": String(length) },
    components: [],
    features: [],
    dimensions: [],
    params: [
      { id: "plate.py:4:9", name: "LENGTH", text: String(length), value: length, unit: "mm" },
    ],
    building: {
      scripts: ["plate.py"],
      documents: [buildDocument],
      done: building ? 0 : 1,
      error: buildError,
    },
  });
  const port: PartPort = {
    async post(url, body) {
      const source = state();
      if (body.probe) return { ok: true, partBuilding: building && !othersOnly };
      if (url.endsWith("/state"))
        return JSON.stringify(body.files) === JSON.stringify(source.files)
          ? { ok: true, unchanged: true, building: source.building }
          : source;
      writes.push(body);
      if (body.build) {
        buildError = null;
        buildDocument = "plate";
        building = true;
        return state();
      }
      if (JSON.stringify(body.files) !== JSON.stringify(source.files))
        return { ok: false, error: "File changed" };
      const from = String(length);
      length = Number(body.text);
      if (body.rebuild !== false) building = true;
      return {
        ...state(),
        change: { name: "LENGTH", from, to: body.text, file: "plate.py", line: 4 },
      };
    },
    async solid(_, args) {
      const change = args.change as { expression: string } | undefined;
      return {
        design: "design-" + length,
        native: { parameters: { LENGTH: { literal: "plate.py:4:9" } } },
        parameters: [
          {
            name: "size_0",
            value: Number(change?.expression ?? length),
            expression: String(length),
            unit: "",
            feature: null,
            input: null,
            error: null,
            source: "user",
          },
        ],
      };
    },
    note: (text) => notes.push(text),
    built: () => {},
  };
  return {
    port,
    notes,
    writes,
    external: (n: number) => {
      length = n;
    },
    staleBuild: () => {
      building = true;
    },
    failed: () => {
      buildError = "Export failed";
      building = false;
    },
    unrelated: () => {
      buildDocument = "other";
      building = false;
    },
    done: () => {
      building = false;
    },
    /** This part is built; the assemblies that use it are still building. */
    ownDone: () => {
      othersOnly = true;
    },
  };
}

describe("SolidCraft script projection", () => {
  it("tells a file with no script from a script that did not read and a service that did not answer", async () => {
    const answer = (reply: unknown) =>
      ScriptPart.open("/demo/plate.step", { ...fixture().port, post: async () => reply });
    await expect(answer({ ok: false, reason: "no-script", error: "None" })).resolves.toBeNull();
    await expect(answer({ ok: false, error: "line 4: invalid syntax" })).rejects.toThrow(
      new ScriptProblem("line 4: invalid syntax"),
    );
    await expect(answer(null)).rejects.not.toBeInstanceOf(ScriptProblem);
  });

  it("only acknowledges a cached revision when its source dependency hashes still match", async () => {
    const f = fixture();
    const part = (await ScriptPart.open("plate", f.port))!;
    const first = await part.call("editor_state", {});
    expect(first).toMatchObject({ sourceFiles: { "plate.py": "80" } });
    expect(
      await part.call("editor_state", { revision: 1, sourceFiles: { "plate.py": "80" } }),
    ).toMatchObject({ unchanged: true });
    expect(
      await part.call("editor_state", { revision: 1, sourceFiles: { "plate.py": "old" } }),
    ).toMatchObject({ unchanged: false, design: "design-80" });
  });

  const change = { name: "plate.py:4:9", expression: "96", revision: 1 };
  it("waits for the rebuilt model before pairing its design with the written sizes", async () => {
    const f = fixture();
    const part = (await ScriptPart.open("plate", f.port))!;
    await part.call("editor_state", {});
    await part.call("editor_change", change);
    expect(f.writes).toEqual([
      { file: "plate", files: { "plate.py": "80" }, literal: change.name, text: "96" },
    ]);
    expect(f.notes).toEqual(["In edit mode I changed LENGTH from 80 to 96 (plate.py, line 4)."]);
    expect(await part.call("editor_state", {})).toMatchObject({ rebuilding: true });
    f.done();
    expect(await part.call("editor_state", {})).toMatchObject({
      revision: 2,
      design: "design-96",
      parameters: [{ label: "LENGTH", value: 96 }],
    });
  });
  it("builds a part never built on this machine before opening it", async () => {
    const f = fixture();
    const post = f.port.post;
    let built = false;
    f.port.post = async (url, body) =>
      body.probe ? { ...((await post(url, body)) as object), partBuilt: built } : post(url, body);
    const part = (await ScriptPart.open("plate", f.port))!;
    expect(await part.call("editor_state", {})).toMatchObject({ rebuilding: true });
    expect(await part.call("editor_state", {})).toMatchObject({ rebuilding: true });
    expect(f.writes).toEqual([{ file: "plate", build: true }]);
    built = true;
    f.done();
    expect(await part.call("editor_state", {})).toMatchObject({ design: "design-80" });
  });
  it("shows a rebuilt part before the assemblies that use it are built", async () => {
    const f = fixture();
    const part = (await ScriptPart.open("plate", f.port))!;
    await part.call("editor_state", {});
    f.external(102);
    expect(await part.call("editor_state", { revision: 1 })).toMatchObject({ rebuilding: true });
    f.ownDone();
    expect(await part.call("editor_state", { revision: 1 })).toMatchObject({
      revision: 2,
      design: "design-102",
    });
    expect(await part.call("editor_state", { revision: 2 })).toEqual({ unchanged: true });
  });
  it("builds again when the script changes during a build of it", async () => {
    const f = fixture();
    const part = (await ScriptPart.open("plate", f.port))!;
    await part.call("editor_state", {});
    f.external(102);
    await part.call("editor_state", { revision: 1 });
    f.external(104);
    await part.call("editor_state", { revision: 1 });
    expect(f.writes).toEqual(Array.from({ length: 2 }, () => ({ file: "plate", build: true })));
  });
  it("builds again once a script that stopped reading is put back", async () => {
    const f = fixture();
    const part = (await ScriptPart.open("plate", f.port))!;
    await part.call("editor_state", {});
    f.external(102);
    await part.call("editor_state", { revision: 1 });
    const post = f.port.post;
    f.port.post = async () => ({ ok: false, error: "line 4: invalid syntax" });
    await expect(part.call("editor_state", { revision: 1 })).rejects.toThrow("invalid syntax");
    f.port.post = post;
    f.failed();
    expect(await part.call("editor_state", { revision: 1 })).toMatchObject({ rebuilding: true });
    f.done();
    expect(await part.call("editor_state", {})).toMatchObject({ design: "design-102" });
  });
  it("answers what is picked on the model on screen while the script is read", async () => {
    const f = fixture();
    const asked: Record<string, unknown>[] = [];
    const solid = f.port.solid;
    let read = () => {};
    f.port.solid = async (tool, args) => {
      if (tool === "part_native_selection") {
        asked.push(args);
        return { parameters: [], design: null };
      }
      if (args.trace && f.writes.length) await new Promise<void>((resolve) => (read = resolve));
      return solid(tool, args);
    };
    const part = (await ScriptPart.open("plate", f.port))!;
    await part.call("editor_state", {});
    f.external(102);
    await part.call("editor_state", { revision: 1 });
    f.done();
    const reading = part.call("editor_state", { revision: 1 });
    await vi.waitFor(() => expect(part.call("editor_state", {})).resolves.toBeDefined());
    await part.call("editor_selection", { picks: [] });
    expect(asked[0]).toMatchObject({ trace: { files: { "plate.py": "80" } } });
    await vi.waitFor(() => {
      read();
      return expect(reading).resolves.toMatchObject({ design: "design-102" });
    });
  });
  it("offers the built part's mesh only when it is of the script last read", async () => {
    const f = fixture();
    const structure = {
      version: "v1",
      prototypes: [{ key: "a" }],
      instances: [{ prototype: 0, matrix: Array.from({ length: 16 }, () => 0) }],
    };
    const bytes = new TextEncoder().encode(JSON.stringify(structure));
    f.port.read = async () => ({ bytes, total: bytes.length });
    const part = (await ScriptPart.open("/demo/plate.py", f.port))!;
    expect(await part.call("editor_mesh", {})).toEqual({ none: true });
    await part.call("editor_state", {});
    expect(await part.call("editor_mesh", {})).toMatchObject({ version: "v1" });
    expect(await part.call("editor_mesh", { sourceFiles: { "plate.py": "80" } })).toEqual({
      none: true,
    });
    f.external(90);
    f.staleBuild();
    await part.call("editor_state", {});
    expect(await part.call("editor_mesh", {})).toEqual({ none: true });
  });
  it("offers the saved STEP's mesh, and says so, only until the first build here is done", async () => {
    const f = fixture();
    const { post } = f.port;
    let built = false;
    f.port.post = async (url, body) => {
      if (body.probe) return { ok: true, partBuilt: built, partBuilding: !built };
      if (url === "/api/v1/documents") return { kind: "step", id: String(body.path) };
      const reply = await post(url, body);
      return body.build || (reply as { unchanged?: boolean }).unchanged
        ? reply
        : { ...(reply as object), script: "/demo/plate.py" };
    };
    const asked: string[] = [];
    f.port.read = async (url) => {
      asked.push(url);
      const bytes = new TextEncoder().encode(
        JSON.stringify({
          version: "v1",
          prototypes: [],
          instances: [{ prototype: 0, matrix: Array.from({ length: 16 }, () => 0) }],
        }),
      );
      return { bytes, total: bytes.length };
    };
    f.staleBuild();
    const part = (await ScriptPart.open("plate", f.port))!;
    expect(await part.call("editor_state", {})).toEqual({ unchanged: true, rebuilding: true });
    await part.call("editor_mesh", {});
    expect(asked).toEqual(["/api/v1/documents/step/%2Fdemo%2Fplate.step/structure"]);
    built = true;
    f.done();
    const exports = vi.fn(async () => {});
    f.port.exports = exports;
    await part.call("editor_state", {});
    // Nobody edited it, so the files beside it stay as they are.
    expect(exports).not.toHaveBeenCalled();
    await part.call("editor_mesh", {});
    expect(asked.at(-1)).toBe("/api/v1/documents/model/plate/structure");
  });
  it("opens from an earlier reading, and never makes a model of one the script moved past", async () => {
    const f = fixture();
    const known = await f.port.post("/state", {});
    f.external(90);
    const post = vi.spyOn(f.port, "post");
    const part = (await ScriptPart.open("plate", f.port, known))!;
    expect(post).not.toHaveBeenCalled();
    expect(await part.call("editor_state", {})).toEqual({ unchanged: true, rebuilding: true });
    f.done();
    expect(await part.call("editor_state", {})).toMatchObject({ design: "design-90" });
    await ScriptPart.open("plate", f.port, { ok: false, reason: "no-script" });
    expect(post).toHaveBeenLastCalledWith("/api/v1/local/edit/state", { file: "plate" });
  });
  it("rejects stale values and reloads a script edit without attributing it to the human", async () => {
    const f = fixture();
    const part = (await ScriptPart.open("plate", f.port))!;
    await part.call("editor_state", {});
    f.external(102);
    await expect(part.call("editor_change", change)).rejects.toThrow("File changed");
    await part.call("editor_state", { revision: 1 });
    expect(f.writes.at(-1)).toEqual({ file: "plate", build: true });
    f.done();
    expect(await part.call("editor_state", {})).toMatchObject({ design: "design-102" });
    await expect(part.call("editor_change", change)).rejects.toThrow("part changed");
    expect(f.notes).toEqual([]);
  });
  it("drops the design when an agent saves during STEP conversion", async () => {
    const f = fixture();
    const convert = f.port.solid;
    f.port.solid = async (tool, args) => {
      const result = await convert(tool, args);
      f.external(90);
      return result;
    };
    const part = (await ScriptPart.open("plate", f.port))!;
    expect(await part.call("editor_state", {})).toEqual({ unchanged: true, rebuilding: true });
    await part.call("editor_state", {});
    f.done();
    expect(await part.call("editor_state", {})).toMatchObject({ design: "design-90" });
  });
  it("reports unsupported native actions without writing to the script", async () => {
    const f = fixture();
    const part = (await ScriptPart.open("plate", f.port))!;
    const before = await part.call("editor_state", {});
    await expect(part.call("editor_timeline", { action: "suppress" })).rejects.toThrow(
      "cannot round-trip",
    );
    expect(await part.call("editor_state", { revision: 1 })).toEqual(before);
    expect(f.writes).toEqual([]);
    expect(f.notes).toEqual([]);
  });
});

describe("native feature write-back", () => {
  const design = (value: string) =>
    JSON.stringify({ params: [{ name: "LENGTH", expr: value }], features: [] });
  it("rebuilds a part shown as a finished solid from its script after an edit", async () => {
    const f = fixture();
    const convert = f.port.solid;
    const step = "ISO-10303-21;";
    const solid = (value: string, body: string) =>
      JSON.stringify({
        params: [{ name: "LENGTH", expr: value }],
        features: [{ id: 1, type: "import", step: body }],
      });
    const native = {
      parameters: { LENGTH: { literal: "plate.py:4:9" } },
      solid: { reason: "it bends" },
    };
    f.port.solid = async (tool, args) =>
      tool === "part_design"
        ? { ...(await convert(tool, args)), design: solid("80", step), native }
        : convert(tool, args);
    const part = (await ScriptPart.open("plate", f.port))!;
    await part.call("editor_state", {});
    const marked = "studio:script-solid";
    expect(
      await part.call("editor_native_change", {
        revision: 1,
        before: solid("80", marked),
        after: solid("96", marked),
      }),
    ).toEqual({ ok: true, rebuilding: true });
    expect(f.writes).toEqual([
      { file: "plate", files: { "plate.py": "80" }, literal: "plate.py:4:9", text: "96" },
    ]);
  });
  it("writes a native mapped dimension with original hashes and preserves a hand-edit note", async () => {
    const f = fixture();
    const part = (await ScriptPart.open("plate", f.port))!;
    await part.call("editor_state", {});
    await part.call("editor_native_change", {
      revision: 1,
      before: design("80"),
      after: design("96"),
    });
    expect(f.writes).toEqual([
      {
        file: "plate",
        files: { "plate.py": "80" },
        literal: "plate.py:4:9",
        text: "96",
        rebuild: false,
      },
    ]);
    expect(f.notes).toEqual(["In SolidCraft I changed LENGTH to 96."]);
  });
  it("carries a fixed sketch along with the size under it, and shows the script's own part again", async () => {
    const f = fixture();
    const { post, solid } = f.port;
    const change = { text: "96", native_splice: { file: "plate.py", hunks: [] } };
    f.port.post = async (url, body) => {
      const reply = (await post(url, body)) as { files?: Record<string, string> };
      const origin = [0, 0, Number(reply.files?.["plate.py"])];
      return reply.files
        ? { ...reply, sketches: [{ consumed: "plate.py:9", state: { frame: { origin } } }] }
        : reply;
    };
    f.port.solid = async (tool, args) =>
      tool === "part_resize"
        ? { parameters: [], design: null, change, note: "Pad now follows the face under it." }
        : solid(tool, args);
    const part = (await ScriptPart.open("plate", f.port))!;
    await part.call("editor_state", {});
    expect(
      await part.call("editor_native_change", {
        revision: 1,
        before: design("80"),
        after: design("96"),
      }),
    ).toEqual({ ok: true, rebuilding: true });
    expect(f.writes).toEqual([
      { file: "plate", files: { "plate.py": "80" }, ...change, rebuild: false },
      { file: "plate", build: true },
    ]);
    expect(f.notes).toEqual(["Pad now follows the face under it."]);
  });
  it("uses a hash-scoped journal match before classifying native undo", async () => {
    const f = fixture();
    const solid = f.port.solid;
    const tools: string[] = [];
    f.port.solid = async (tool, args) => {
      tools.push(tool);
      if (tool === "part_history_begin")
        return {
          parameters: [],
          design: null,
          token: "undo-token",
          change: { text: "64", native_splice: { file: "plate.py", hunks: [] } },
          note: "Undid native edit in the source script.",
        };
      return solid(tool, args);
    };
    const part = (await ScriptPart.open("plate", f.port))!;
    await part.call("editor_state", {});
    await part.call("editor_native_change", {
      revision: 1,
      before: design("80"),
      after: design("64"),
    });
    expect(tools).toContain("part_history_commit");
    expect(tools).not.toContain("part_native_change");
    expect(f.notes).toEqual(["Undid native edit in the source script."]);
  });
  it("sends a supported structural edit through the hash-checked script writer", async () => {
    const f = fixture();
    const solid = f.port.solid;
    f.port.solid = async (tool, args) =>
      tool === "part_native_change"
        ? {
            parameters: [],
            design: null,
            change: { text: "96", command: { kind: "hole" } },
            note: "In SolidCraft I added a hole.",
          }
        : solid(tool, args);
    const part = (await ScriptPart.open("plate", f.port))!;
    await part.call("editor_state", {});
    await part.call("editor_native_change", {
      revision: 1,
      before: design("80"),
      after: JSON.stringify({
        params: [{ name: "LENGTH", expr: "80" }],
        features: [{ id: 1, type: "hole" }],
      }),
    });
    expect(f.writes[0]).toMatchObject({
      file: "plate",
      files: { "plate.py": "80" },
      command: { kind: "hole" },
    });
    expect(f.notes).toEqual(["In SolidCraft I added a hole."]);
  });
  it("shows the script's own part after a size it names is retyped in one feature", async () => {
    const f = fixture();
    const solid = f.port.solid;
    const change = { input: { row: "plate.py:9", index: 0 }, text: "96" };
    f.port.solid = async (tool, args) =>
      tool === "part_native_change"
        ? { parameters: [], design: null, change, rebuild: true }
        : solid(tool, args);
    const part = (await ScriptPart.open("plate", f.port))!;
    await part.call("editor_state", {});
    const extrude = (distance: string) =>
      JSON.stringify({ features: [{ id: 1, type: "extrude", extent: { distance } }] });
    const edit = { revision: 1, before: extrude("LENGTH"), after: extrude("96") };
    expect(await part.call("editor_native_change", edit)).toEqual({ ok: true, rebuilding: true });
    expect(f.writes).toEqual([
      { file: "plate", files: { "plate.py": "80" }, ...change, rebuild: false },
      { file: "plate", build: true },
    ]);
  });
  it("acknowledges consecutive native edits without rebuilding or importing a design", async () => {
    const f = fixture();
    const tools: string[] = [];
    const solid = f.port.solid;
    f.port.solid = (tool, args) => {
      tools.push(tool);
      return solid(tool, args);
    };
    const part = (await ScriptPart.open("plate", f.port))!;
    await part.call("editor_state", {});
    tools.length = 0;
    expect(
      await part.call("editor_native_change", {
        revision: 1,
        before: design("80"),
        after: design("96"),
      }),
    ).toMatchObject({ revision: 2 });
    expect(await part.call("editor_state", { revision: 2 })).toEqual({
      unchanged: true,
      revision: 2,
    });
    expect(
      await part.call("editor_native_change", {
        revision: 2,
        before: design("96"),
        after: design("100"),
      }),
    ).toMatchObject({ revision: 3 });
    expect(f.writes[1]).toMatchObject({ files: { "plate.py": "96" }, rebuild: false });
    expect(tools).toEqual([
      "part_history_begin",
      "part_history_commit",
      "part_bindings",
      "part_history_begin",
      "part_history_commit",
      "part_bindings",
    ]);
    f.external(110);
    await part.call("editor_state", { revision: 3 });
    expect(f.writes.at(-1)).toEqual({ file: "plate", build: true });
    f.done();
    expect(await part.call("editor_state", {})).toMatchObject({ design: "design-110" });
  });
  it("acknowledges a saved edit even if refreshing its source map fails", async () => {
    const f = fixture();
    const solid = f.port.solid;
    f.port.solid = async (tool, args) => {
      if (tool === "part_bindings") throw new Error("mapping unavailable");
      return solid(tool, args);
    };
    const part = (await ScriptPart.open("plate", f.port))!;
    await part.call("editor_state", {});
    expect(
      await part.call("editor_native_change", {
        revision: 1,
        before: design("80"),
        after: design("96"),
      }),
    ).toMatchObject({ ok: true, revision: 2 });
    expect(await part.call("editor_state", { revision: 2 })).toEqual({
      unchanged: true,
      revision: 2,
    });
    expect(f.writes).toHaveLength(1);
    expect(f.notes).toHaveLength(1);
  });
  it("ignores an older export build after native source synchronization", async () => {
    const f = fixture();
    const part = (await ScriptPart.open("plate", f.port))!;
    await part.call("editor_state", {});
    await part.call("editor_native_change", {
      revision: 1,
      before: design("80"),
      after: design("96"),
    });
    f.staleBuild();
    expect(await part.call("editor_state", { revision: 2 })).toEqual({
      unchanged: true,
      revision: 2,
    });
  });
  it("does not overwrite an agent's intervening script edit", async () => {
    const f = fixture();
    const part = (await ScriptPart.open("plate", f.port))!;
    await part.call("editor_state", {});
    f.external(102);
    await expect(
      part.call("editor_native_change", { revision: 1, before: design("80"), after: design("96") }),
    ).rejects.toThrow("File changed");
    expect(f.notes).toEqual([]);
  });
  it("does not rebuild or note view-only changes", async () => {
    const f = fixture();
    const part = (await ScriptPart.open("plate", f.port))!;
    await part.call("editor_state", {});
    expect(
      await part.call("editor_native_change", {
        revision: 1,
        before: design("80"),
        after: design("80"),
      }),
    ).toEqual({ unchanged: true });
    expect(f.writes).toEqual([]);
    expect(f.notes).toEqual([]);
  });
});

describe("native export lifecycle", () => {
  it("coalesces native edits into one background build without importing or blocking the editor", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(1000);
    try {
      const f = fixture();
      let published = 0;
      f.port.built = () => {
        published++;
      };
      const part = (await ScriptPart.open("plate", f.port))!;
      await part.call("editor_state", {});
      const design = (value: string) =>
        JSON.stringify({ params: [{ name: "LENGTH", expr: value }], features: [] });
      await part.call("editor_native_change", {
        revision: 1,
        before: design("80"),
        after: design("90"),
      });
      await part.call("editor_native_change", {
        revision: 2,
        before: design("90"),
        after: design("96"),
      });
      expect(f.writes.filter((x) => x.build)).toHaveLength(0);
      clock.mockReturnValue(2000);
      expect(await part.call("editor_state", { revision: 3 })).toMatchObject({
        unchanged: true,
        revision: 3,
      });
      expect(f.writes.filter((x) => x.build)).toHaveLength(1);
      expect(await part.call("editor_state", { revision: 3 })).toMatchObject({
        unchanged: true,
        revision: 3,
      });
      expect(published).toBe(0);
      f.done();
      expect(await part.call("editor_state", { revision: 3 })).toMatchObject({
        unchanged: true,
        revision: 3,
      });
      expect(published).toBe(1);
      expect(await part.call("editor_exports", {})).toMatchObject({ ok: true, revision: 3 });
    } finally {
      clock.mockRestore();
    }
  });
  it.each(["failed", "unrelated"] as const)(
    "does not publish a %s old batch after a newer native edit",
    async (completion) => {
      const clock = vi.spyOn(Date, "now").mockReturnValue(1000);
      try {
        const f = fixture();
        const published = vi.fn();
        f.port.built = published;
        const part = (await ScriptPart.open("plate", f.port))!;
        await part.call("editor_state", {});
        const design = (value: string) =>
          JSON.stringify({ params: [{ name: "LENGTH", expr: value }], features: [] });
        await part.call("editor_native_change", {
          revision: 1,
          before: design("80"),
          after: design("90"),
        });
        clock.mockReturnValue(2000);
        await part.call("editor_state", {});
        await part.call("editor_native_change", {
          revision: 2,
          before: design("90"),
          after: design("96"),
        });
        f[completion]();
        clock.mockReturnValue(3000);
        await part.call("editor_state", {});
        expect(f.writes.filter((x) => x.build)).toHaveLength(2);
        expect(published).not.toHaveBeenCalled();
        if (completion === "failed") {
          f.failed();
          await expect(part.call("editor_exports", {})).rejects.toThrow("Export failed");
          expect(published).not.toHaveBeenCalled();
        } else {
          f.done();
          expect(await part.call("editor_exports", {})).toMatchObject({ ok: true, revision: 3 });
          expect(published).toHaveBeenCalledTimes(1);
        }
      } finally {
        clock.mockRestore();
      }
    },
  );
  it("scopes workspace requests to the acknowledged source hashes", async () => {
    const f = fixture();
    const requests: unknown[] = [];
    f.port.solid = async (name, args) => {
      requests.push({ name, args });
      return { parameters: [], design: null };
    };
    const part = (await ScriptPart.open("plate", f.port))!;
    await part.call("editor_workspace_save", { revision: null, workspace: { drawings: [] } });
    expect(requests).toEqual([
      {
        name: "part_workspace_save",
        args: {
          document: "plate",
          files: { "plate.py": "80" },
          revision: null,
          workspace: { drawings: [] },
        },
      },
    ]);
  });
});

it("binds selection mapping to the current source instead of caller document or trace", async () => {
  const f = fixture();
  const calls: unknown[] = [];
  f.port.solid = async (name, args) => {
    calls.push({ name, args });
    return { parameters: [], design: null };
  };
  const part = (await ScriptPart.open("plate", f.port))!;
  await part.call("editor_selection", { document: "foreign", trace: {}, picks: [] });
  await part.call("editor_source_selection", { document: "foreign", selectors: ["f0"] });
  expect(calls).toMatchObject([
    {
      name: "part_native_selection",
      args: { document: "plate", trace: { files: { "plate.py": "80" } }, picks: [] },
    },
    {
      name: "part_source_selection",
      args: { document: "plate", trace: { files: { "plate.py": "80" } }, selectors: ["f0"] },
    },
  ]);
});

it("refreshes generated files without blocking native writes and waits for the latest output generation", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(1000);
  try {
    const f = fixture();
    const published = vi.fn();
    f.port.built = published;
    const finish: (() => void)[] = [];
    f.port.exports = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish.push(resolve);
        }),
    );
    const part = (await ScriptPart.open("plate", f.port))!;
    await part.call("editor_state", {});
    const design = (value: string) =>
      JSON.stringify({ params: [{ name: "LENGTH", expr: value }], features: [] });
    await part.call("editor_native_change", {
      revision: 1,
      before: design("80"),
      after: design("90"),
    });
    clock.mockReturnValue(2000);
    await part.call("editor_state", {});
    f.done();
    await part.call("editor_state", {});
    expect(f.port.exports).toHaveBeenCalledWith("plate", { "plate.py": "90" });
    expect(published).not.toHaveBeenCalled();
    await part.call("editor_native_change", {
      revision: 2,
      before: design("90"),
      after: design("96"),
    });
    finish[0]!();
    await Promise.resolve();
    clock.mockReturnValue(3000);
    await part.call("editor_state", {});
    expect(published).not.toHaveBeenCalled();
    f.done();
    await part.call("editor_state", {});
    expect(f.port.exports).toHaveBeenLastCalledWith("plate", { "plate.py": "96" });
    finish[1]!();
    await Promise.resolve();
    expect(await part.call("editor_exports", {})).toMatchObject({ ok: true, revision: 3 });
    expect(published).toHaveBeenCalledTimes(1);
  } finally {
    clock.mockRestore();
  }
});

it("refreshes sibling exports after agent changes and source restores without a duplicate build or delayed import", async () => {
  const f = fixture();
  const published = vi.fn();
  f.port.built = published;
  const finish: (() => void)[] = [];
  f.port.exports = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finish.push(resolve);
      }),
  );
  const part = (await ScriptPart.open("plate", f.port))!;
  await part.call("editor_state", {});
  for (const [index, value] of [96, 80].entries()) {
    f.external(value);
    expect(await part.call("editor_state", {})).toMatchObject({ rebuilding: true });
    f.done();
    expect(await part.call("editor_state", {})).toMatchObject({ design: `design-${value}` });
    expect(f.port.exports).toHaveBeenLastCalledWith("plate", { "plate.py": String(value) });
    expect(f.writes.filter((x) => x.build)).toHaveLength(index + 1);
    expect(published).toHaveBeenCalledTimes(index);
    finish[index]!();
    await Promise.resolve();
    expect(await part.call("editor_exports", {})).toMatchObject({ ok: true, revision: index + 2 });
    expect(published).toHaveBeenCalledTimes(index + 1);
  }
});

it("returns a complete snapshot when a fresh native host leases a previously edited part", async () => {
  const f = fixture();
  const part = (await ScriptPart.open("plate", f.port))!;
  await part.call("editor_state", {});
  const design = (value: string) =>
    JSON.stringify({ params: [{ name: "LENGTH", expr: value }], features: [] });
  await part.call("editor_native_change", {
    revision: 1,
    before: design("80"),
    after: design("96"),
  });
  expect(await part.call("editor_state", { revision: 2 })).toMatchObject({
    unchanged: true,
    revision: 2,
  });
  expect(await part.call("editor_state", {})).toMatchObject({ design: "design-96", revision: 2 });
});

it("retains the pending file writer across agent source replacement so the old export cannot win", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(1000);
  try {
    const f = fixture();
    const finish: (() => void)[] = [];
    let disk = "80";
    f.port.exports = vi.fn(
      (_document, files) =>
        new Promise<void>((resolve) => {
          finish.push(() => {
            disk = files["plate.py"]!;
            resolve();
          });
        }),
    );
    const part = (await ScriptPart.open("plate", f.port))!;
    await part.call("editor_state", {});
    const design = (value: string) =>
      JSON.stringify({ params: [{ name: "LENGTH", expr: value }], features: [] });
    await part.call("editor_native_change", {
      revision: 1,
      before: design("80"),
      after: design("90"),
    });
    clock.mockReturnValue(2000);
    await part.call("editor_state", { revision: 2 });
    f.done();
    await part.call("editor_state", { revision: 2 });
    expect(finish).toHaveLength(1);
    f.external(96);
    await part.call("editor_state", { revision: 2 });
    f.done();
    expect(await part.call("editor_state", { revision: 2 })).toMatchObject({
      design: "design-96",
      revision: 3,
    });
    expect(finish).toHaveLength(1);
    finish[0]!();
    await Promise.resolve();
    await part.call("editor_state", { revision: 3 });
    expect(finish).toHaveLength(2);
    finish[1]!();
    await Promise.resolve();
    expect(await part.call("editor_exports", {})).toMatchObject({ ok: true, revision: 3 });
    expect(disk).toBe("96");
  } finally {
    clock.mockRestore();
  }
});
