import { expect, it } from "vite-plus/test";
import { readElementFacts, readPartMesh } from "./partMesh";

const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 0, 0, 1];
const plate = { kind: "model", id: "plate" };
const structure = {
  version: "v2",
  tessellation: "fine",
  prototypes: [{ key: "a/b", color: [0.5, 0.25, 1, 1] }],
  instances: [{ prototype: 0, matrix, color: null }],
};
/** A service that answers a few bytes at a time, and keeps what it was asked. */
function service(answer: object = structure) {
  const asked: string[] = [];
  const read = async (url: string, from: number) => {
    asked.push(url);
    const text = url.endsWith("/structure") ? JSON.stringify(answer) : "XBM2-mesh";
    const all = new TextEncoder().encode(text);
    return { bytes: all.slice(from, from + 40), total: all.length };
  };
  return { asked, read };
}

it("puts a mesh together from its ranges, in the colours the finished design keeps", async () => {
  const { asked, read } = service();
  expect(await readPartMesh(read, { kind: "model", id: "door plate" })).toEqual({
    version: "v2",
    parts: [btoa("XBM2-mesh")],
    keys: ["a/b"],
    bodies: [{ part: 0, matrix, color: [128 / 255, 64 / 255, 1] }],
  });
  expect(asked.at(-1)).toBe("/api/v1/documents/model/door%20plate/parts/a%2Fb?tessellation=fine");
});
it("shows nothing for the build already on screen, a see-through part or a part not built", async () => {
  expect(await readPartMesh(service().read, plate, "v2")).toBeNull();
  const glass = { ...structure, prototypes: [{ key: "a", color: [1, 1, 1, 0.4] }] };
  expect(await readPartMesh(service(glass).read, plate)).toBeNull();
  expect(await readPartMesh(async () => null, plate)).toBeNull();
});
it("asks only for a face or an edge of the part it was given", async () => {
  const { asked, read } = service();
  const facts = (what: object) => readElementFacts(read, plate, { key: "a/b", ...what });
  await expect(facts({ kind: "face", ordinal: 12 })).rejects.toThrow();
  expect(asked[0]).toBe("/api/v1/documents/model/plate/parts/a%2Fb/faces/12");
  asked.length = 0;
  expect(await facts({ kind: "../structure", ordinal: 1 })).toBeNull();
  expect(await facts({ kind: "edge", ordinal: "1/../2" })).toBeNull();
  expect(asked).toEqual([]);
});
