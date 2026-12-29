import { describe, expect, it } from "vite-plus/test";
import { selectionContext } from "./selectionContext";

describe("selection context", () => {
  it("preserves opaque identities and snapshot context without inventing measurements", () => {
    const text =
      "Round these\n\nFile: bracket.step\nReferences:\nbracket.step#arm/f:arm.box1.2;M:arm.cut1\nbracket.step#arm/edge 3\nbracket.step#arm\nparts/bracket.py:12:1-14:8\nSnapshot JSON: {}";
    const result = selectionContext(text)!;
    expect(result.words).toBe("Round these");
    expect(result.payload.model).toBe("bracket.step");
    expect(result.payload.selections.map((pick) => pick.type)).toEqual([
      "face",
      "edge",
      "body",
      "feature",
    ]);
    expect(result.payload.selections[0]).toEqual({
      reference: "bracket.step#arm/f:arm.box1.2;M:arm.cut1",
      id: "arm/f:arm.box1.2;M:arm.cut1",
      type: "face",
      dimensions: null,
    });
    expect(result.payload.viewerContext).toContain("Snapshot JSON: {}");
    expect(result.payload.revision).toBeNull();
  });
  it("leaves prose, model-only context and unrelated JSON alone", () => {
    for (const text of [
      "Make it taller",
      "File: bracket.step",
      '{"height": 2}',
      "References: no list",
    ])
      expect(selectionContext(text)).toBeNull();
  });
});
