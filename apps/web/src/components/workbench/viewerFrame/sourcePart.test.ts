import { describe, expect, it } from "vite-plus/test";

import { hasScript, sourcePart, within } from "./sourcePart";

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

  it("knows a part with a script from an imported one, once the folder is read", () => {
    const files = [...paths, "parts/plate.py"];
    expect(hasScript("parts/plate.step", files)).toBe(true);
    expect(hasScript("parts/lid.step", files)).toBe(false);
    expect(hasScript("parts/lid.step", undefined)).toBeNull();
    expect(hasScript("exports/plate.stl", undefined)).toBe(false);
  });

  it("reads a file's place in its folder on Mac and Windows", () => {
    expect(within("/work/a", "/work/a/parts/x.step")).toBe("parts/x.step");
    expect(within("C:\\work\\a", "C:\\work\\a\\parts\\x.step")).toBe("parts/x.step");
    expect(within("/work/a", "/work/ab/x.step")).toBeNull();
  });
});
