import { expect, it } from "vite-plus/test";
import { cameraOrientation, cubeAngles } from "./cubeCamera";

it("aligns the top and front cube faces with the SolidCraft camera", () => {
  const camera = { yaw: 0, pitch: 0, roll: 0, up: "z" as const };
  const front = cameraOrientation(camera);
  expect(front.y[2]).toBe(-1);
  const top = cameraOrientation({ ...camera, ...cubeAngles([0, 0, 1], camera) });
  expect(top.z[2]).toBe(1);
  expect(top.y[1]).toBeCloseTo(1);
});

it("converts a cube pick through a custom design frame", () => {
  const camera = {
    yaw: 0,
    pitch: 0,
    roll: 0,
    up: "z" as const,
    frame: { front: [0, 1, 0], top: [1, 0, 0] },
  } satisfies Parameters<typeof cubeAngles>[1];
  const selected = cameraOrientation({ ...camera, ...cubeAngles([0, 0, 1], camera) });
  expect(selected.z[2]).toBeCloseTo(1);
  expect(selected.x[1]).toBeCloseTo(1);
});
