import { describe, expect, it } from "vite-plus/test";
import { changedSize } from "./projection";

describe("native SolidCraft changes", () => {
  const design = (x = "10", y = "20", suppressed = false) =>
    JSON.stringify({
      params: [
        { name: "size_0", expr: x },
        { name: "size_1", expr: y },
      ],
      features: [{ id: 3, suppressed }],
    });
  it("only accepts a single expression on an existing size", () => {
    expect(changedSize(design(), design("10", "35"))).toEqual({ index: 1, expression: "35" });
    expect(changedSize(design(), design())).toBeUndefined();
    expect(changedSize(design(), design("8", "9"))).toBeNull();
    expect(changedSize(design(), design("12", "20", true))).toBeNull();
    expect(changedSize(design(), design().replace("size_1", "other"))).toBeNull();
    expect(changedSize(design(), "{}")).toBeNull();
  });
});
