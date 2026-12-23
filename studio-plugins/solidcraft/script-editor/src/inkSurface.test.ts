import type { Vector3 as Vector } from "three";
// @ts-expect-error -- three.js as the CAD viewer installs it, which carries no types there
import { OrthographicCamera, Vector3 } from "../../../../text-to-cad/node_modules/three";
import { expect, it } from "vite-plus/test";
import { lay, onScreen, settle, type Lens, type Mark } from "./inkSurface";

const line: Mark = {
  id: "a",
  kind: "stroke",
  color: "#ff2d55",
  points: [
    { x: 100, y: 100 },
    { x: 150, y: 80 },
  ],
};
/** Looking straight down on z = 0, one millimetre a pixel, 200 across from (0, 32). */
function above(): Extract<Lens, { target: Vector }> {
  const camera = new OrthographicCamera(-100, 100, 100, -100, 0.1, 1000);
  camera.position.set(0, 0, 500);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  return { on: "model", rect: [0, 32, 200, 200], camera, target: new Vector3() };
}
const rounded = (points: ReturnType<typeof onScreen>) =>
  points.map((point) => point && { x: Math.round(point.x), y: Math.round(point.y) });

it("lays a line on the surface under it, and what runs off the model on that surface's plane", () => {
  const lens = above();
  const { ink, rays } = lay([line], lens);
  expect(rounded(onScreen(ink[0]!, lens))).toEqual(line.points);
  settle(ink, rays, [{ point: [0, 32, 7], normal: [0, 0, 1] }, null], "surface");
  expect([...ink[0]!.points].map(Math.round)).toEqual([0, 32, 7, 50, 52, 7]);
  expect(rounded(onScreen(ink[0]!, lens))).toEqual(line.points);
});

it("hides the points on a side of the model turned away, not the ones in space", () => {
  const lens = above();
  const { ink, rays } = lay([line], lens);
  settle(ink, rays, [{ point: [0, 32, 7], normal: [0, 0, 1] }, null], "surface");
  lens.camera.position.set(0, 0, -500);
  lens.camera.lookAt(0, 0, 0);
  lens.camera.updateMatrixWorld();
  const [onModel, inSpace] = onScreen(ink[0]!, lens);
  expect(onModel).toBeNull();
  expect(inSpace).not.toBeNull();
});

it("keeps ink on its place on a drawing's sheet as the sheet is moved and zoomed", () => {
  const sheet = { on: "sheet", rect: [0, 80, 400, 400], corner: [-10, 300], scale: 2 };
  const { ink } = lay([line], sheet);
  expect([...ink[0]!.points]).toEqual([40, 290, 0, 65, 300, 0]);
  expect(onScreen(ink[0]!, { ...sheet, corner: [0, 300], scale: 1 })).toEqual([
    { x: 40, y: 90 },
    { x: 65, y: 80 },
  ]);
});
