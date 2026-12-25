import { describe, expect, it } from "vite-plus/test";
import { partDimensions, pickedFeature, type PartDesign } from "./partDimensions";

const plane = { origin: [0, 0, 0], x_dir: [1, 0, 0], y_dir: [0, 1, 0] } as const;
const design: PartDesign = {
  features: [
    {
      id: 3,
      name: "Holes",
      type: "sketch",
      plane: { ...plane },
      sketch: {
        points: [
          { id: "origin", pos: [0, 0] },
          { id: "Point1", pos: [15, 25] },
          { id: "Point2", pos: [45, 25] },
        ],
        curves: [
          { id: "Circle1", type: "circle", c: 1, r: 3 },
          { id: "Circle2", type: "circle", c: 2, r: 3 },
        ],
        constraints: [
          { id: "k1", type: "diameter", c: 0, value: 6, param: "HOLE" },
          { id: "k2", type: "distance_x", p: 0, q: 1, value: 15, param: "sc_x" },
          { id: "k3", type: "diameter", c: 1, value: 6, param: "HOLE" },
          { id: "k4", type: "distance_x", p: 0, q: 2, value: 45, param: "unknown" },
        ],
      },
    },
    {
      id: 4,
      name: "Cut",
      type: "extrude",
      sketch: 3,
      extent: { distance: "THICKNESS", direction: "positive" },
    },
    { id: 5, name: "Fillet", type: "fillet", radius: "sc_r", edges: [[30, 0, 6]] },
  ],
};
const values = { HOLE: 6, sc_x: 15, THICKNESS: 6.5, sc_r: 1 };

describe("pickedFeature", () => {
  it.each([
    [{ type: "face", name: "F2:top" }, 2, undefined],
    [{ type: "edge", name: "F2:top|F4:side:Circle1" }, 4, "Circle1"],
    [{ type: "edge", name: "F2:side:Line1|F5:blend(F2:side:Line1|F12:top)" }, 5, undefined],
    [{ type: "feature", id: 7 }, 7, undefined],
  ])("%j", (item, id, curve) => expect(pickedFeature(item)).toEqual({ id, curve }));

  it("has nothing for a pick no feature is named in", () =>
    expect(pickedFeature({ type: "vertex" })).toBeUndefined());
});

describe("partDimensions", () => {
  it("shows the picked hole's own sizes, on the end that was picked", () => {
    const found = partDimensions(design, values, {
      type: "edge",
      name: "F2:top|F4:side:Circle1",
      point: [18, 25, 6.5],
    });
    expect(found.map(({ label, param }) => [label, param])).toEqual([
      ["Ø6", "HOLE"],
      ["15", "sc_x"],
      ["6.5", "THICKNESS"],
    ]);
    expect(found[0]!.anchor[2]).toBe(6.5);
  });

  it("shows every size of a feature picked in the tree, and names no parameter it can't find", () => {
    const found = partDimensions(design, values, { type: "feature", id: 3 });
    expect(found.map(({ label, param }) => [label, param])).toEqual([
      ["Ø6", "HOLE"],
      ["15", "sc_x"],
      ["Ø6", "HOLE"],
      ["45", undefined],
    ]);
  });

  it("puts a fillet's radius on its edge", () =>
    expect(partDimensions(design, values, { type: "face", name: "F5:blend(F2:top)" })).toEqual([
      { id: "5:blend", param: "sc_r", value: 1, label: "R1", anchor: [30, 0, 6], lines: [] },
    ]));

  it("stands with the picked part in an assembly, unless it could be either of two copies", () => {
    const place = {
      component: 7,
      parent: 0,
      transform: [
        [0, 1, 0, 0],
        [-1, 0, 0, 0],
        [0, 0, 1, 0],
        [50, 35, 12, 1],
      ],
    };
    const item = { type: "face", name: "F5:blend", component: { id: 7 } };
    const one = partDimensions({ ...design, occurrences: [place] }, values, item);
    expect(one[0]!.anchor).toEqual([50, 65, 18]);
    expect(partDimensions({ ...design, occurrences: [place, place] }, values, item)).toEqual([]);
  });
});
