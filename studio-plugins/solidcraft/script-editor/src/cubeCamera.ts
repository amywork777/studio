type Axis = [number, number, number];
type Camera = {
  yaw: number;
  pitch: number;
  roll: number;
  up: "y" | "z";
  frame?: { front: Axis; top: Axis } | null;
};
const cross = ([x, y, z]: Axis, [a, b, c]: Axis): Axis => [
  y * c - z * b,
  z * a - x * c,
  x * b - y * a,
];
const dot = (a: Axis, b: readonly number[]) => a[0] * b[0]! + a[1] * b[1]! + a[2] * b[2]!;

function frameAxes(camera: Camera): [Axis, Axis, Axis] {
  if (camera.frame) {
    const { front, top } = camera.frame;
    return [cross(top, front), [-front[0], -front[1], -front[2]], top];
  }
  return camera.up === "y"
    ? [
        [1, 0, 0],
        [0, 0, -1],
        [0, 1, 0],
      ]
    : [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ];
}

export function cameraOrientation(camera: Camera) {
  const { cos, sin } = Math;
  const { yaw, pitch, roll } = camera;
  const back: Axis = [-sin(yaw) * cos(pitch), -cos(yaw) * cos(pitch), sin(pitch)];
  const right: Axis = [cos(yaw), -sin(yaw), 0];
  const up = cross(back, right);
  const projection = (axis: Axis): Axis => {
    const x = dot(right, axis),
      y = dot(up, axis);
    return [x * cos(roll) + y * sin(roll), y * cos(roll) - x * sin(roll), dot(back, axis)];
  };
  const [a, b, c] = frameAxes(camera);
  return {
    x: projection([a[0], b[0], c[0]]),
    y: projection([a[1], b[1], c[1]]),
    z: projection([a[2], b[2], c[2]]),
  };
}

export function cubeAngles(
  direction: readonly number[],
  camera: Camera,
  screenUp?: readonly number[],
) {
  const [x, y, z] = frameAxes(camera).map((axis) => dot(axis, direction)) as Axis;
  const horizontal = Math.hypot(x, y);
  const angles = {
    yaw: horizontal > 1e-6 ? Math.atan2(-x, -y) : 0,
    pitch: Math.atan2(z, horizontal),
    roll: 0,
  };
  if (screenUp) {
    const { x, y, z } = cameraOrientation({ ...camera, ...angles });
    angles.roll = Math.atan2(-dot([x[0], y[0], z[0]], screenUp), dot([x[1], y[1], z[1]], screenUp));
  }
  return angles;
}
