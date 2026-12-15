import { assert, describe, it } from "@effect/vitest";

import { absolutePath, ICONS, iconSvg } from "./studio-solidcraft-icons.ts";

describe("absolutePath", () => {
  const same = (x: number, y: number): [number, number] => [x, y];

  it("writes relative, H, V, S and T commands as absolute M L C Q", () => {
    assert.strictEqual(absolutePath("M2 3h4v2l-1 1z", same, 1), "M2 3L6 3L6 5L5 6Z");
    assert.strictEqual(
      absolutePath("M0 0c1 0 2 1 2 2s1 2 2 2", same, 1),
      "M0 0C1 0 2 1 2 2C2 3 3 4 4 4",
    );
    assert.strictEqual(absolutePath("M0 0q1 1 2 0t2 0", same, 1), "M0 0Q1 1 2 0Q3 -1 4 0");
  });

  it("reads lucide's packed arc flags and scales an arc's radii with its points", () => {
    // lucide writes `a2 2 0 0 1-1 1` as `a2 2 0 01-1 1`.
    assert.strictEqual(absolutePath("M4 4a2 2 0 01-1 1", same, 1), "M4 4A2 2 0 0 1 3 5");
    const doubled = (x: number, y: number): [number, number] => [x * 2 + 1, y * 2];
    assert.strictEqual(absolutePath("M1 1A3 3 0 1 0 4 4", doubled, 2), "M3 2A6 6 0 1 0 9 8");
  });

  it("goes back to a subpath's start after Z", () => {
    assert.strictEqual(absolutePath("M1 1l2 0z m1 1l1 0", same, 1), "M1 1L3 1ZM2 2L3 2");
  });
});

describe("ICONS", () => {
  it("draws every icon in SolidCraft's subset: paths and circles, one colour and its knockout", () => {
    assert.isAbove(Object.keys(ICONS).length, 500);
    for (const [name, icon] of Object.entries(ICONS)) {
      const svg = iconSvg(icon);
      const elements = [...svg.matchAll(/<(\w+)/g)].map((found) => found[1]);
      assert.deepStrictEqual(
        elements.filter((tag) => tag !== "svg" && tag !== "path" && tag !== "circle"),
        [],
        name,
      );
      for (const [, d] of svg.matchAll(/ d="([^"]*)"/g)) {
        assert.match(d ?? "", /^M[-\d. MLCQAZ]*$/, name);
      }
      for (const [, paint] of svg.matchAll(/(?:fill|stroke)="([^"]*)"/g)) {
        assert.include(["none", "currentColor", "#ffffff"], paint, name);
      }
    }
  });
});
