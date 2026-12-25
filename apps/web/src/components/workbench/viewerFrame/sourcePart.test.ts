import { describe, expect, it } from "vite-plus/test";

import { sourcePart, within } from "./sourcePart";

describe("sourcePart", () => {
  const paths = ["parts/plate.step", "parts/lid.step", "old/lid.step", "exports/plate.stl"];
  it.each([
    ["the part a result names", "studies/plate/result.glb", "plate.step", "parts/plate.step"],
    ["the part of the same name", "exports/plate.stl", null, "parts/plate.step"],
    ["nothing where two parts share the name", "exports/lid.stl", null, null],
    ["nothing where the named part is gone", "studies/arm/result.glb", "arm.step", null],
  ])("finds %s", (_what, file, named, part) => {
    expect(sourcePart(file, named, paths)).toBe(part);
  });

  it("reads a file's place in its folder on Mac and Windows", () => {
    expect(within("/work/a", "/work/a/parts/x.step")).toBe("parts/x.step");
    expect(within("C:\\work\\a", "C:\\work\\a\\parts\\x.step")).toBe("parts/x.step");
    expect(within("/work/a", "/work/ab/x.step")).toBeNull();
  });
});
