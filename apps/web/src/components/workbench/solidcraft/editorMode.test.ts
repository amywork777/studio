import { expect, it } from "vite-plus/test";
import { parseEditorMode, parseToolbarVariant, resolveEditorMode } from "./editorMode";

it("uses the split width in Auto and respects a manual choice at either width", () => {
  expect(resolveEditorMode(parseEditorMode(null), 899)).toBe("narrow");
  expect(resolveEditorMode("auto", 900)).toBe("full");
  expect(resolveEditorMode(parseEditorMode("narrow"), 1200)).toBe("narrow");
  expect(resolveEditorMode(parseEditorMode("full"), 400)).toBe("full");
  expect(parseEditorMode("unknown")).toBe("auto");
});

it("defaults the developer toolbar preview to icons and accepts only the supported layouts", () => {
  expect(parseToolbarVariant(null)).toBe("icons");
  expect(parseToolbarVariant("unrecognized")).toBe("icons");
  expect(["icons", "stacked", "pills", "rail"].map(parseToolbarVariant)).toEqual([
    "icons",
    "stacked",
    "pills",
    "rail",
  ]);
});
