import { expect, it } from "vite-plus/test";
import { compactToolbar, compactToolSets } from "./compactToolSets";
import { compactWorkspaceForTab, compactWorkspaces } from "./compactWorkspaces";

it("follows native workspace tabs without losing the tool set for shared tabs", () => {
  expect(compactWorkspaceForTab("ASSEMBLE", "part")).toBe("assembly");
  expect(compactWorkspaceForTab("ASSEMBLE MODE", "motion")).toBe("motion");
  expect(compactWorkspaceForTab("MODEL", "plastic")).toBe("plastic");
  expect(compactWorkspaceForTab("SURFACE", "forms")).toBe("forms");
  expect(compactWorkspaceForTab("SKETCH", "sheetMetal")).toBe("sheetMetal");
  expect(compactWorkspaceForTab("DRAWING ANNOTATE", "motion")).toBe("drawing");
  expect(compactWorkspaceForTab("RENDER", "forms", true)).toBe("rendering");
  expect(compactWorkspaceForTab("MODEL", "part", true)).toBe("forms");
  expect(compactWorkspaceForTab("MODEL", "weldments")).toBe("part");
});

it("has six to nine distinct native commands with artwork per workspace", () => {
  expect(Object.keys(compactToolSets)).toEqual(Object.keys(compactWorkspaces));
  for (const tools of Object.values(compactToolSets)) {
    expect(tools.length).toBeGreaterThanOrEqual(6);
    expect(tools.length).toBeLessThanOrEqual(9);
    expect(new Set(tools.map(([, command]) => command)).size).toBe(tools.length);
    expect(
      tools.every(([label, command, artwork]) => label && command.includes(".") && artwork),
    ).toBe(true);
  }
});

it("keeps the narrow toolbar short and leaves the remaining native tools in More", () => {
  for (const workspace of Object.keys(compactToolSets) as (keyof typeof compactToolSets)[]) {
    const { primary, overflow } = compactToolbar(workspace);
    expect(primary.length).toBeGreaterThanOrEqual(4);
    expect(primary.length).toBeLessThanOrEqual(5);
    expect([...primary, ...overflow]).toEqual(compactToolSets[workspace]);
  }
  expect(compactToolbar("rendering").primary.map(([label]) => label)).toEqual([
    "Materials",
    "Environment",
    "Quality",
    "Render",
  ]);
});
