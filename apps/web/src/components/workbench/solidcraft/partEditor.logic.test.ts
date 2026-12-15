import { describe, expect, it } from "vite-plus/test";

import {
  designText,
  editorSizes,
  judgeEdit,
  scriptText,
  type TracedSize,
} from "./partEditor.logic";

const traced = (
  name: string,
  text: string,
  unit = "mm",
  value: unknown = Number(text),
): TracedSize => ({
  id: `parts/a.py:1:${name.length}`,
  name,
  file: "parts/a.py",
  line: 1,
  text,
  value,
  unit,
});

describe("editorSizes", () => {
  it("keeps numbers only, each under a SolidCraft name of its own", () => {
    const sizes = editorSizes([
      traced("WIDTH", "40.0"),
      traced("width", "2.0"),
      traced("sizes.WALL", "3"),
      traced("2nd", "1", ""),
      traced("LABEL", "'x'", "", "x"),
    ]);
    expect(sizes.map((size) => [size.name, size.unit])).toEqual([
      ["WIDTH", "mm"],
      ["width_2", "mm"],
      ["sizes_WALL", "mm"],
      ["s_2nd", ""],
    ]);
  });
});

describe("scriptText", () => {
  const [plate, count] = editorSizes([traced("PLATE", "110.0"), traced("COUNT", "4", "")]);
  it("writes what the script wrote: a float stays a float, a whole number stays whole", () => {
    expect(scriptText(plate!, 70)).toBe("70.0");
    expect(scriptText(plate!, 70.25)).toBe("70.25");
    expect(scriptText(count!, 6)).toBe("6");
    expect(scriptText(count!, 6.5)).toBe("6.5");
    expect(scriptText(plate!, 0.1 + 0.2)).toBe("0.3");
  });
});

describe("judgeEdit", () => {
  const sizes = editorSizes([traced("WIDTH", "40.0")]);
  const before = designText({ name: "a", stepFile: "a.step", step: "S", sizes });
  const withParams = (params: unknown, features?: unknown) =>
    JSON.stringify({
      ...JSON.parse(before),
      params,
      ...(features === undefined ? {} : { features }),
    });
  const listed = (value: number) => [
    { name: "WIDTH", expression: "", value, unit: "mm", source: "user" },
  ];

  it("reads a changed size as the number to write", () => {
    // SolidCraft names the bodies a feature made on recompute: not an edit.
    const recomputed = JSON.parse(before).features.map((feature: object) => ({
      ...feature,
      body_names: ["a"],
    }));
    const after = withParams(
      [{ name: "WIDTH", expr: "55 mm", unit: "mm", model: false }],
      recomputed,
    );
    expect(judgeEdit({ before, after, sizes, listed: listed(55) })).toMatchObject({
      kind: "sizes",
      changes: [{ text: "55.0" }],
    });
  });

  it("reads a new parameter or a feature as another kind of edit", () => {
    const added = withParams([
      ...JSON.parse(before).params,
      { name: "EXTRA", expr: "1", unit: "", model: false },
    ]);
    expect(judgeEdit({ before, after: added, sizes, listed: listed(40) }).kind).toBe("other");
    const featured = withParams(JSON.parse(before).params, [
      ...JSON.parse(before).features,
      { id: 2, type: "fillet" },
    ]);
    expect(judgeEdit({ before, after: featured, sizes, listed: listed(40) }).kind).toBe("other");
  });

  it("writes an inch script's size in inches, though SolidCraft lists it in millimetres", () => {
    const inches = editorSizes([traced("WIDTH", "2.0", "in")]);
    const was = designText({ name: "a", stepFile: "a.step", step: "S", sizes: inches });
    const after = JSON.stringify({
      ...JSON.parse(was),
      params: [{ name: "WIDTH", expr: "3 in", unit: "in", model: false }],
    });
    expect(
      judgeEdit({ before: was, after, sizes: inches, listed: listed(76.19999999999999) }),
    ).toMatchObject({ kind: "sizes", changes: [{ text: "3.0" }] });
  });

  it("reads the same number written another way as no edit", () => {
    const after = withParams([{ name: "WIDTH", expr: "4 cm", unit: "mm", model: false }]);
    expect(judgeEdit({ before, after, sizes, listed: listed(40) }).kind).toBe("none");
  });
});
