import { describe, it, expect } from "vite-plus/test";
import { ScriptPart, type PartPort } from "./scriptPart";

function fixture() {
  const writes: Record<string, unknown>[] = [];
  const notes: string[] = [];
  let length = 80;
  let building = false;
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
    building: { scripts: ["plate.py"], documents: ["plate"], done: building ? 0 : 1, error: null },
  });
  const port: PartPort = {
    async post(url, body) {
      const source = state();
      if (url.endsWith("/state"))
        return JSON.stringify(body.files) === JSON.stringify(source.files)
          ? { ok: true, unchanged: true, building: source.building }
          : source;
      writes.push(body);
      if (body.build) {
        building = true;
        return state();
      }
      if (JSON.stringify(body.files) !== JSON.stringify(source.files))
        return { ok: false, error: "File changed" };
      const from = String(length);
      length = Number(body.text);
      building = body.rebuild !== false;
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
    done: () => {
      building = false;
    },
  };
}

describe("SolidCraft script projection", () => {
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
    expect(await part.call("editor_state", { revision: 1 })).toEqual({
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
    expect(tools).toEqual(["part_bindings", "part_bindings"]);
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
    expect(await part.call("editor_state", { revision: 1 })).toEqual({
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
