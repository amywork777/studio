import { describe, expect, it } from "vite-plus/test";
import type { PluginViewTarget } from "../../plugins/PluginViewFrame";
import { initialScriptSource, isScriptSource, scriptOwner } from "./editorTarget";

const target = {
  environmentId: "local",
  threadId: "thread-a",
  pluginId: "text-to-cad",
  server: "cad",
  tool: "cad_open",
  title: "Part",
  resourceUri: "ui://cad/app.html",
  arguments: { source: "model-id" },
} as unknown as PluginViewTarget;

describe("native editor target ownership", () => {
  it("uses only the declared source input for early script discovery", () => {
    expect(initialScriptSource(target)).toBe("model-id");
    expect(
      initialScriptSource({
        ...target,
        tool: "cad_file",
        arguments: { file: { resourceUri: "file:///part.step" } },
      }),
    ).toBeNull();
    expect(
      initialScriptSource({ ...target, arguments: { source: { path: "part.step" } } }),
    ).toBeNull();
    expect(initialScriptSource({ ...target, arguments: { source: " " } })).toBeNull();
  });
  it("does not reuse a part or note destination across contexts with the same model", () => {
    for (const update of [
      { threadId: "thread-b" },
      { environmentId: "remote" },
      { server: "other" },
      { pluginId: "other" },
      { file: "other.step" },
      { workspace: "/other" },
      { arguments: { source: "other-model" } },
    ]) {
      expect(scriptOwner({ ...target, ...update } as PluginViewTarget)).not.toBe(
        scriptOwner(target),
      );
    }
    expect(scriptOwner({ ...target })).toBe(scriptOwner(target));
  });
});

it("leaves specialist results with their existing viewer even beside a script of the same name", () => {
  for (const extension of [
    "glb",
    "stl",
    "3mf",
    "pdf",
    "dxf",
    "gsl",
    "urdf",
    "srdf",
    "kicad_pcb",
    "kicad_sch",
    "png",
  ])
    expect(isScriptSource(`/demo/part.${extension}#f1`)).toBe(false);
  expect(isScriptSource("/demo/part.STEP#f1")).toBe(true);
  expect(isScriptSource("2214dba3-2b27-5933-ac82-f05c6d527dd7")).toBe(true);
});
