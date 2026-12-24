import { expect, it } from "vite-plus/test";
import { explodeMoves } from "./explode.js";

const box = (path: number[], x: number, z: number, size = 10) => ({
  path,
  min: [x, 0, z],
  max: [x + size, 10, z + 10],
});

it("lifts what sits on top up, and puts what is under it down", () => {
  const moves = new Map(
    explodeMoves([box([1], 0, 0), box([2], 0, 10)]).map((m) => [m.occurrence, m.translate]),
  );
  expect(moves.get(1)![2]).toBeLessThan(0);
  expect(moves.get(2)![2]).toBeGreaterThan(0);
  expect(moves.get(2)![0]).toBeCloseTo(0);
});
it("moves one part's bodies together, and leaves a single part where it is", () => {
  const moves = explodeMoves([box([1], 0, 0), box([1], 20, 0), box([2], 60, 0)]);
  expect(moves.map((m) => m.occurrence).toSorted()).toEqual([1, 2]);
  expect(explodeMoves([box([1], 0, 0)])).toEqual([]);
});
it("carries a subassembly out whole before its own parts come apart in it", () => {
  const moves = explodeMoves([box([1, 5], 0, 0), box([1, 6], 0, 10), box([2], 100, 0)]);
  const reached = (path: number[]) =>
    path.reduce((x, id) => x + (moves.find((m) => m.occurrence === id)?.translate[2] ?? 0), 0);
  expect(reached([1, 5])).toBeLessThan(reached([1, 6]));
  expect(moves.every((m) => m.translate.every(Number.isFinite))).toBe(true);
});
