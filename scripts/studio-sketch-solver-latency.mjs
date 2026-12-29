/**
 * Whether a sketch drag could be solved in the page instead of asked of Python: a prototype of the solve
 * (`cad/sketch/solver.py`: held lightly where it was drawn, then exactly), with an analytic Jacobian, held to the
 * answers `studio-edit-latency.py solver` wrote. It knows only the relations those cases use.
 *
 *     node scripts/studio-sketch-solver-latency.mjs <sketches.json>
 */
import * as NodeFS from "node:fs";

const STAY = 1e-3;
const PREFER = 1;
const AGREES_MM = 1e-6;

function residuals(sketch, column, x) {
  const at = (name, axis) =>
    column.has(name) ? x[column.get(name) + axis] : sketch.points[name][axis];
  const rows = [];
  const row = (value, ...slopes) =>
    rows.push({
      value,
      slopes: slopes
        .filter(([name]) => column.has(name))
        .map(([name, axis, slope]) => [column.get(name) + axis, slope]),
    });
  for (const { kind, refs, value, sign } of sketch.relations) {
    const [from, to] = refs.flat();
    if (kind === "coincident") {
      for (const axis of [0, 1])
        row(at(from, axis) - at(to, axis), [from, axis, 1], [to, axis, -1]);
    } else if (kind === "horizontal" || kind === "vertical") {
      const axis = kind === "horizontal" ? 1 : 0;
      row(at(from, axis) - at(to, axis), [from, axis, 1], [to, axis, -1]);
    } else if (kind === "length") {
      const [dx, dy] = [at(to, 0) - at(from, 0), at(to, 1) - at(from, 1)];
      const size = Math.hypot(dx, dy) || 1e-12;
      const [ux, uy] = [dx / size, dy / size];
      row(size - value, [to, 0, ux], [to, 1, uy], [from, 0, -ux], [from, 1, -uy]);
    } else if (kind === "horizontal_distance" || kind === "vertical_distance") {
      const axis = kind === "horizontal_distance" ? 0 : 1;
      row(sign * (at(to, axis) - at(from, axis)) - value, [to, axis, sign], [from, axis, -sign]);
    } else {
      throw new Error(`The prototype has no ${kind}.`);
    }
  }
  return rows;
}

/** `matrix * step = vector`, solved in place by Cholesky; the step is left in `vector`. */
function solveInPlace(matrix, vector, n) {
  for (let j = 0; j < n; j += 1) {
    for (let i = j; i < n; i += 1) {
      let sum = matrix[i * n + j];
      for (let k = 0; k < j; k += 1) sum -= matrix[i * n + k] * matrix[j * n + k];
      matrix[i * n + j] = i === j ? Math.sqrt(Math.max(sum, 1e-18)) : sum / matrix[j * n + j];
    }
  }
  for (let i = 0; i < n; i += 1) {
    for (let k = 0; k < i; k += 1) vector[i] -= matrix[i * n + k] * vector[k];
    vector[i] /= matrix[i * n + i];
  }
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let k = i + 1; k < n; k += 1) vector[i] -= matrix[k * n + i] * vector[k];
    vector[i] /= matrix[i * n + i];
  }
}

function solve(sketch) {
  const moving = Object.keys(sketch.points).filter((name) => name !== "Origin");
  const column = new Map(moving.map((name, index) => [name, index * 2]));
  const n = moving.length * 2;
  const drawn = Float64Array.from(moving.flatMap((name) => sketch.points[name]));
  const x = drawn.slice();
  for (const held of [true, false]) {
    for (let turn = 0; turn < 60; turn += 1) {
      const matrix = new Float64Array(n * n);
      const step = new Float64Array(n);
      for (const { value, slopes } of residuals(sketch, column, x)) {
        for (const [a, slope] of slopes) {
          step[a] += slope * value;
          for (const [b, other] of slopes) matrix[a * n + b] += slope * other;
        }
      }
      for (let i = 0; i < n; i += 1) {
        const weight = held ? (moving[i >> 1] === sketch.drag ? PREFER : STAY) : 0;
        step[i] += weight * weight * (x[i] - drawn[i]);
        matrix[i * n + i] += weight * weight + 1e-9;
      }
      solveInPlace(matrix, step, n);
      let largest = 0;
      for (let i = 0; i < n; i += 1) {
        x[i] -= step[i];
        largest = Math.max(largest, Math.abs(step[i]));
      }
      if (largest < 1e-11) break;
    }
  }
  return new Map(moving.map((name, index) => [name, [x[index * 2], x[index * 2 + 1]]]));
}

for (const sketch of JSON.parse(NodeFS.readFileSync(process.argv[2], "utf8"))) {
  const times = [];
  let solved;
  for (let run = 0; run < 40; run += 1) {
    const started = performance.now();
    solved = solve(sketch);
    times.push(performance.now() - started);
  }
  times.sort((a, b) => a - b);
  const off = Math.max(
    ...[...solved].map(([name, [px, py]]) =>
      Math.hypot(px - sketch.answer[name][0], py - sketch.answer[name][1]),
    ),
  );
  console.log(
    `${sketch.lines} lines: median ${times[20].toFixed(2)} ms, max ${times[39].toFixed(2)} ms, ` +
      `at most ${off.toExponential(1)} mm from Python's answer`,
  );
  if (!(off < AGREES_MM)) process.exitCode = 1;
}
