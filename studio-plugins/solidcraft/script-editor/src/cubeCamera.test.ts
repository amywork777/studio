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

it("keeps Studio’s +Y up at both poles, even in a rotated design frame", () => {
  const camera = {
    yaw: 0,
    pitch: 0,
    roll: 0,
    up: "y" as const,
    frame: { front: [-1, 0, 0], top: [0, 0, 1] },
  } satisfies Parameters<typeof cubeAngles>[1];
  for (const pole of [1, -1]) {
    const angles = cubeAngles([0, 0, pole], camera, [0, 1, 0]);
    const projected = cameraOrientation({ ...camera, ...angles });
    expect(projected.z[2]).toBeCloseTo(pole);
    expect(projected.y[1]).toBeCloseTo(1);
    expect(projected.x[0]).toBeCloseTo(pole);
  }
});

it("round-trips an inverted Studio turntable without flipping the view upright", () => {
  const camera = { yaw: 1, pitch: 0.4, roll: Math.PI, up: "z" as const };
  const { x, y, z } = cameraOrientation(camera);
  const angles = cubeAngles([x[2], y[2], z[2]], camera, [x[1], y[1], z[1]]);
  expect(angles.yaw).toBeCloseTo(camera.yaw);
  expect(angles.pitch).toBeCloseTo(camera.pitch);
  expect(Math.abs(angles.roll)).toBeCloseTo(Math.PI);
});
