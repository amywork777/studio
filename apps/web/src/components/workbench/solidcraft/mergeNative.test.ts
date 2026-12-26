import { expect, it } from "vite-plus/test";
import { mergeNative, sameModel, scriptBaseline } from "./mergeNative";

const design = (
  sizes: Record<string, string>,
  features: object[] = [{ id: 1, type: "extrude" }],
  rest = {},
) =>
  JSON.stringify({
    params: Object.entries(sizes).map(([name, expr]) => ({ name, expr })),
    features,
    ...rest,
  });
const base = design({ WIDTH: "80", DEPTH: "10" });
const sizes = (...parameters: [string, string][]) => ({
  parameters: parameters.map(([name, expression]) => ({ name, expression })),
});

it("keeps the model on screen when the script still makes it", () => {
  expect(
    mergeNative(base, base, design({ WIDTH: "80", DEPTH: "10" }, undefined, { name: "plate" })),
  ).toMatchObject({ kind: "sizes", sizes: sizes() });
});

it("takes the script's sizes beside the person's own, and leaves theirs still to be written", () => {
  const mine = design({ WIDTH: "80", DEPTH: "12" }, [{ id: 1, type: "extrude" }, { id: 2 }]);
  const script = design({ WIDTH: "90", DEPTH: "10" });
  expect(mergeNative(base, mine, script)).toEqual({
    kind: "sizes",
    sizes: sizes(["WIDTH", "90"]),
    touched: ["2"],
  });
});

it("asks when both changed one size, and not when both chose the same value", () => {
  const mine = design({ WIDTH: "85", DEPTH: "10" });
  expect(mergeNative(base, mine, design({ WIDTH: "90", DEPTH: "10" })).kind).toBe("conflict");
  expect(mergeNative(base, mine, mine)).toMatchObject({ kind: "sizes", sizes: sizes() });
});

it("carries the person's sizes to a new model, but not a feature they added", () => {
  const more = [
    { id: 1, type: "extrude" },
    { id: 2, type: "hole" },
  ];
  const script = design({ WIDTH: "80", DEPTH: "10", BORE: "6" }, more);
  expect(mergeNative(base, design({ WIDTH: "85", DEPTH: "10" }), script)).toEqual({
    kind: "model",
    sizes: sizes(["WIDTH", "85"]),
  });
  const added = design({ WIDTH: "80", DEPTH: "10" }, [...more, { id: 3 }]);
  expect(mergeNative(base, added, script).kind).toBe("conflict");
  expect(
    mergeNative(base, design({ WIDTH: "80", DEPTH: "12" }), design({ WIDTH: "80" }, more)).kind,
  ).toBe("conflict");
});

it("does not carry a size to another feature that took its number", () => {
  const by = (type: string) => ({ id: 1, type, depth: "sc_f1_depth" });
  const was = design({ sc_f1_depth: "5" }, [by("extrude")]);
  const mine = design({ sc_f1_depth: "7" }, [by("extrude")]);
  const script = (...features: object[]) => design({ sc_f1_depth: "5" }, features);
  expect(mergeNative(was, mine, script(by("hole"), { id: 2 })).kind).toBe("conflict");
  expect(mergeNative(was, mine, script(by("extrude"), { id: 2 })).kind).toBe("model");
});

const sketch = (id: number, param: string, value: number, free = 0) => ({
  id,
  type: "sketch",
  sketch: {
    points: [
      { id: "p", pos: [value, 0] },
      { id: "q", pos: [free, 0] },
    ],
    curves: [{ type: "circle", c: 0, r: value / 2 }],
    constraints: [{ type: "diameter", value, param }],
  },
});

it("tells a solved sketch from a moved one", () => {
  const was = design({ A: "5", B: "3" }, [sketch(1, "A", 5), sketch(2, "B", 3)]);
  const script = design({ A: "6", B: "3" }, [sketch(1, "A", 6), sketch(2, "B", 3)]);
  expect(mergeNative(was, was, script)).toMatchObject({
    kind: "sizes",
    sizes: sizes(["A", "6"]),
  });
  const own = design({ A: "5", B: "4" }, [sketch(1, "A", 5), sketch(2, "B", 4)]);
  expect(mergeNative(was, own, script)).toMatchObject({ kind: "sizes", touched: ["2"] });
  expect(mergeNative(was, own, script, false)).toEqual({
    kind: "model",
    sizes: sizes(["B", "4"]),
  });
  // A point the person dragged is not a size, so it can't be carried to another model.
  const dragged = design({ A: "5", B: "3" }, [sketch(1, "A", 5), sketch(2, "B", 3, 9)]);
  expect(mergeNative(was, dragged, script, false).kind).toBe("conflict");
});

it("checks that the sizes alone made the script's model", () => {
  const script = design({ A: "6" }, [sketch(1, "A", 6, 2)]);
  expect(sameModel(design({ A: "6" }, [sketch(1, "A", 6, 2 + 1e-9)]), script, [])).toBe(true);
  expect(sameModel(design({ A: "6" }, [sketch(1, "A", 6)]), script, [])).toBe(false);
  expect(sameModel(design({ A: "6" }, [sketch(1, "A", 6)]), script, ["1"])).toBe(true);
});

it("starts the person's next edit from the script's features under the shown model's own name and sheets", () => {
  const shown = { name: "Part", next_id: 9, drawings: ["sheet"], features: ["old"] };
  const script = { name: "script", next_id: 4, features: ["new"] };
  expect(JSON.parse(scriptBaseline(JSON.stringify(shown), JSON.stringify(script)))).toEqual({
    ...shown,
    features: ["new"],
  });
});
