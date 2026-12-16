import { expect, it } from "vite-plus/test";
import { sourceParameters } from "./sourceParameters";
it("updates shared source parameters and restores source-derived aliases", () => {
  expect(
    sourceParameters([{ id: "width", value: 54 }], {
      parameters: {
        WIDTH: { literal: "width" },
        sc_d1: { input: { row: "r", index: 0 }, expression: "WIDTH/2+3" },
      },
    }),
  ).toEqual([
    { name: "WIDTH", expression: "54" },
    { name: "sc_d1", expression: "WIDTH/2+3" },
  ]);
});
it("keeps canonical formulas after a skipped reconciliation and replaces old source values", () => {
  const bindings = {
    parameters: { WIDTH: { literal: "width" }, sc_d1: { expression: "WIDTH/2+3" } },
  };
  const old = sourceParameters([{ id: "width", value: 54 }], bindings);
  const next = sourceParameters([{ id: "width", value: 64 }], bindings);
  expect(next).toEqual([
    { name: "WIDTH", expression: "64" },
    { name: "sc_d1", expression: "WIDTH/2+3" },
  ]);
  expect(old[0]).toEqual({ name: "WIDTH", expression: "54" });
});
it("does not guess unbound source values or non-finite parameters", () => {
  expect(
    sourceParameters([{ id: "x", value: NaN }], {
      parameters: { x: { literal: "x" }, missing: { literal: "other" } },
    }),
  ).toEqual([]);
});
