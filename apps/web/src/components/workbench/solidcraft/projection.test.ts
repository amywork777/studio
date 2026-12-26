import { describe, expect, it } from "vite-plus/test";
import { changedSize, nativeDelta } from "./projection";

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

describe("native feature semantic diff", () => {
  const bindings = { parameters: { T: { literal: "part.py:4:2" } } };
  const design = (expr = "4", features: unknown[] = []) =>
    JSON.stringify({ params: [{ name: "T", expr }], features });
  it("maps native parameter values without accepting a hidden structural edit", () => {
    expect(nativeDelta(design(), design("6"), bindings)).toMatchObject({
      kind: "size",
      name: "T",
      expression: "6",
      binding: { literal: "part.py:4:2" },
    });
    expect(nativeDelta(design(), design("6", [{ id: 1, type: "hole" }]), bindings)).toEqual({
      kind: "structural",
      types: ["hole"],
    });
  });
  it("treats reordered JSON keys and camera changes as presentation only", () => {
    expect(
      nativeDelta(
        design(),
        JSON.stringify({ camera: { zoom: 2 }, features: [], params: [{ expr: "4", name: "T" }] }),
        bindings,
      ),
    ).toEqual({ kind: "unchanged" });
  });
  it("never accepts an unmapped parameter as a source edit", () => {
    expect(nativeDelta(design(), design("6"), { parameters: {} })).toMatchObject({
      kind: "structural",
    });
  });
});

it("requires kernel verification when a dimension edit also moves solved sketch points", () => {
  const native = (thickness: string, y: number) =>
    JSON.stringify({
      params: [{ name: "THICKNESS", expr: thickness }],
      features: [
        {
          id: 1,
          type: "sketch",
          sketch: {
            points: [{ id: "Point3", pos: [45, y] }],
            constraints: [{ id: "k11", type: "length", param: "THICKNESS", value: y }],
          },
        },
      ],
    });
  const bindings = { parameters: { THICKNESS: { literal: "part.py:9:12" } } };
  // Real CLI parameters.change updates both cached coordinates and constraint values.
  // Both valid solver movement and an extra drag must reach the kernel replay verifier.
  expect(nativeDelta(native("6", 6), native("7", 7), bindings)).toEqual({
    kind: "structural",
    types: ["sketch"],
  });
  expect(nativeDelta(native("6", 6), native("7", 9), bindings)).toEqual({
    kind: "structural",
    types: ["sketch"],
  });
});

it("keeps drawing sheets separate from solid feature writeback", () => {
  const before = JSON.stringify({ params: [{ name: "T", expr: "4" }], features: [], next_id: 2 });
  const withDrawing = {
    params: [{ name: "T", expr: "4" }],
    features: [],
    next_id: 9,
    drawings: [{ id: 8, name: "Sheet 1" }],
    render: { exposure: 1 },
  };
  const bindings = { parameters: { T: { literal: "part.py:4:2" } } };
  expect(nativeDelta(before, JSON.stringify(withDrawing), bindings)).toEqual({ kind: "unchanged" });
  withDrawing.params[0]!.expr = "6";
  expect(nativeDelta(before, JSON.stringify(withDrawing), bindings)).toMatchObject({
    kind: "size",
    expression: "6",
  });
});

it("retains sketch 3D mode while ignoring palette display settings", () => {
  const before = JSON.stringify({ features: [{ type: "sketch", view: { grid: true } }] });
  expect(
    nativeDelta(before, JSON.stringify({ features: [{ type: "sketch", view: { grid: false } }] }), {
      parameters: {},
    }).kind,
  ).toBe("unchanged");
  expect(
    nativeDelta(
      before,
      JSON.stringify({ features: [{ type: "sketch", view: { three_d: true } }] }),
      { parameters: {} },
    ).kind,
  ).toBe("structural");
});
