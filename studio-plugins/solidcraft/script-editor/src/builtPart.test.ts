import * as NodeFS from "node:fs";
import { expect, it } from "vite-plus/test";
import { BuiltPart, measured, type Element } from "./builtPart.js";

// A plate and two instances of one peg, as the CAD service meshed them.
const FIXTURE = new URL(
  "../../../../text-to-cad/packages/core/src/lib/xbf/__fixtures__/bracket/",
  import.meta.url,
);
const structure = JSON.parse(NodeFS.readFileSync(new URL("structure.json", FIXTURE), "utf8")) as {
  prototypes: { key: string; faceNames: object }[];
  instances: { prototype: number; matrix: number[] }[];
};
const built = new BuiltPart({
  version: "v1",
  parts: structure.prototypes.map(({ key }) =>
    NodeFS.readFileSync(new URL(`${key}.xbm`, FIXTURE)).toString("base64"),
  ),
  keys: structure.prototypes.map(({ key }) => key),
  bodies: structure.instances.map(({ prototype, matrix }) => ({ part: prototype, matrix })),
});
/** Looking along `along` at the plate, which is 40 × 20 × 4 about the middle, clear of its hole. */
const face = (at: number[], along: number[]) => built.face(at, along) as Element;
const bottom = face([5, 7, -50], [0, 0, 1]);
const left = face([-50, 5, 0], [1, 0, 0]);
const right = face([50, 5, 0], [-1, 0, 0]);

it("picks the face a person sees, and names it as the script does", () => {
  expect(bottom).toMatchObject({ kind: "face", body: 0, normal: [0, 0, -1] });
  expect(bottom.point[2]).toBeCloseTo(-2);
  expect(built.selector(bottom)).toBe(`f${bottom.ordinal}`);
  expect(built.face([70, 0, 0], [0, 0, 1])).toBeNull();
});

it("counts on through an assembly's parts, whose edges only SolidCraft can name", () => {
  const faces = Object.keys(structure.prototypes[structure.instances[0]!.prototype]!.faceNames);
  const pick = { body: 1, ordinal: 2, point: [0, 0, 0] };
  expect(built.selector({ ...pick, kind: "face" })).toBe(`f${faces.length + 2}`);
  expect(built.selector({ ...pick, kind: "edge" })).toBeNull();
});

it("measures between opposite sides, and calls two sides at an angle what they are", () => {
  const across = measured(built, [left, right]).between!;
  expect(across.name).toBe("Distance");
  expect(Number.parseFloat(across.text)).toBeCloseTo(40, 1);
  const corner = measured(built, [left, bottom]).between!;
  expect(corner.name).toBe("Between the points picked");
  expect(corner.angle).toContain("90");
});
