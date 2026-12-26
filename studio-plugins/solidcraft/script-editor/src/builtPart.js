import {
  placeXbfPoint,
  placeXbfSurface,
  xbfEdgePolyline,
  xbfFaceSurface,
} from "../../../../text-to-cad/packages/core/src/lib/xbf/xbfEntities.js";
import {
  readXbmPart,
  xbmTriangleFaceRows,
} from "../../../../text-to-cad/packages/core/src/lib/xbf/xbm.js";
import { xbfMeasureEntity } from "../../../../text-to-cad/packages/core/src/lib/xbf/xbfMeasure.js";
import {
  entityMeasurementFromPick,
  formatEntityMeasurement,
  formatMeasurement,
  formatMeasurementAngle,
  measurementFromPicks,
} from "../../../../text-to-cad/packages/core/src/lib/viewer/measurement.js";

// A built part as the CAD service meshed it, for picking and measuring before SolidCraft has it. Its
// faces and edges carry the numbers the script's own references use.

const EDGE_PIXELS = 7;
/** Further round the back than this share of the part's size, an edge is hidden by the face in front. */
const BEHIND = 0.004;

const decode = (text) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0)).buffer;

export class BuiltPart {
  constructor({ parts, bodies, ...rest }) {
    Object.assign(this, rest);
    this.parts = parts.map((part) => readXbmPart(decode(part)));
    this.keys = rest.keys ?? [];
    this.bodies = bodies.map((body) => ({ ...body, inverse: inverted(body.matrix) }));
    const min = [Infinity, Infinity, Infinity];
    const max = min.map((value) => -value);
    for (const { part, matrix } of this.bodies) {
      const { positions } = this.parts[part];
      for (let at = 0; at < positions.length; at += 3)
        for (let row = 0; row < 3; row++) {
          const value =
            matrix[row] * positions[at] +
            matrix[4 + row] * positions[at + 1] +
            matrix[8 + row] * positions[at + 2] +
            matrix[12 + row];
          if (value < min[row]) min[row] = value;
          if (value > max[row]) max[row] = value;
        }
    }
    this.min = min;
    this.max = max;
    this.size = Math.hypot(...max.map((value, row) => value - min[row])) || 1;
  }

  faceRows(part) {
    this.rows ??= new Map();
    if (!this.rows.has(part)) this.rows.set(part, xbmTriangleFaceRows(this.parts[part]));
    return this.rows.get(part);
  }

  /** The nearest face along a ray: `from` and `along` are in mm, on the part as it stands. */
  face(from, along) {
    let best = null;
    let far = Infinity;
    this.bodies.forEach(({ part, inverse }, body) => {
      const { positions: p, indices: t } = this.parts[part];
      const [ox, oy, oz] = moved(inverse, from, 1);
      const [dx, dy, dz] = moved(inverse, along, 0);
      for (let at = 0; at < t.length; at += 3) {
        const a = t[at] * 3;
        const b = t[at + 1] * 3;
        const c = t[at + 2] * 3;
        const e1x = p[b] - p[a];
        const e1y = p[b + 1] - p[a + 1];
        const e1z = p[b + 2] - p[a + 2];
        const e2x = p[c] - p[a];
        const e2y = p[c + 1] - p[a + 1];
        const e2z = p[c + 2] - p[a + 2];
        const hx = dy * e2z - dz * e2y;
        const hy = dz * e2x - dx * e2z;
        const hz = dx * e2y - dy * e2x;
        const det = e1x * hx + e1y * hy + e1z * hz;
        if (det > -1e-12 && det < 1e-12) continue;
        const inv = 1 / det;
        const sx = ox - p[a];
        const sy = oy - p[a + 1];
        const sz = oz - p[a + 2];
        const u = (sx * hx + sy * hy + sz * hz) * inv;
        if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y;
        const qy = sz * e1x - sx * e1z;
        const qz = sx * e1y - sy * e1x;
        const v = (dx * qx + dy * qy + dz * qz) * inv;
        if (v < 0 || u + v > 1) continue;
        const reach = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (reach <= 0 || reach >= far) continue;
        far = reach;
        best = { body, triangle: at / 3 };
      }
    });
    if (!best) return null;
    const { part, matrix } = this.bodies[best.body];
    const mesh = this.parts[part];
    const row = this.faceRows(part)[best.triangle];
    const corners = [0, 1, 2].map((corner) => mesh.indices[best.triangle * 3 + corner] * 3);
    const [a, b, c] = corners.map((at) => [...mesh.positions.subarray(at, at + 3)]);
    const [u, v] = [b, c].map((point) => point.map((value, axis) => value - a[axis]));
    let normal = moved(
      matrix,
      [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]],
      0,
    );
    const length = Math.hypot(...normal) || 1;
    const away = normal[0] * along[0] + normal[1] * along[1] + normal[2] * along[2] > 0 ? -1 : 1;
    normal = normal.map((value) => (value * away) / length);
    return {
      kind: "face",
      body: best.body,
      ordinal: row < 0 ? 0 : mesh.faces[row * 3],
      point: from.map((value, axis) => value + along[axis] * far),
      normal,
      reach: far,
    };
  }

  /** The edge drawn nearest `[x, y]` on screen that no face hides. `project` gives `[x, y, reach]`. */
  edge([x, y], project, hit, within = EDGE_PIXELS) {
    let best = null;
    let near = within;
    this.bodies.forEach(({ part, matrix }, body) => {
      const { edges, edgePoints } = this.parts[part];
      for (let row = 0; row < edges.length; row += 4) {
        const [ordinal, first, count, kind] = edges.subarray(row, row + 4);
        if (count < 2 || kind === 3) continue;
        let last = null;
        for (let at = first; at < first + count; at++) {
          const point = placeXbfPoint(matrix, edgePoints.subarray(at * 3, at * 3 + 3));
          const seen = project(point);
          if (last) {
            const [ax, ay, ar] = last.seen;
            const [bx, by, br] = seen;
            const long = (bx - ax) ** 2 + (by - ay) ** 2;
            const along = long
              ? Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / long))
              : 0;
            const away = Math.hypot(ax + (bx - ax) * along - x, ay + (by - ay) * along - y);
            const reach = ar + (br - ar) * along;
            if (away < near && (!hit || reach <= hit.reach + this.size * BEHIND)) {
              near = away;
              best = {
                kind: "edge",
                body,
                ordinal,
                reach,
                point: last.point.map((value, axis) => value + (point[axis] - value) * along),
              };
            }
          }
          last = { point, seen };
        }
      }
    });
    return best;
  }

  /** What `xbfMeasureEntity` reads: the element where its body stands. */
  elementGeometry(id) {
    const [body, kind, ordinal] = id.split("/");
    const { part, matrix } = this.bodies[Number(body)];
    if (kind === "face")
      return { kind, surface: placeXbfSurface(matrix, xbfFaceSurface(this.parts[part], +ordinal)) };
    const points = xbfEdgePolyline(this.parts[part], +ordinal);
    return points && { kind, points: points.map((point) => placeXbfPoint(matrix, point)) };
  }

  /** What kind of face or edge it is, by SolidCraft's names for them. */
  shape(pick) {
    if (pick.kind === "edge") return pick.facts?.curve;
    return pick.facts?.surface ?? this.elementGeometry(elementId(pick))?.surface?.type;
  }

  /** The script's name for an element, or null where only the CAD service can tell it. */
  selector({ body, kind, ordinal }) {
    if (!ordinal) return null;
    if (body === 0) return `${kind[0]}${ordinal}`;
    if (kind !== "face") return null;
    const before = this.bodies
      .slice(0, body)
      .reduce((sum, { part }) => sum + this.parts[part].faces.length / 3, 0);
    return `f${before + ordinal}`;
  }
}

/** One or two picks as Studio's own Measure reads them. `facts` are the CAD service's exact sizes. */
export function measured(built, picks) {
  const taken = picks.map((pick) =>
    xbfMeasureEntity(built, { ...pick, id: elementId(pick) }, { facts: pick.facts }),
  );
  const each = taken.map((entity, index) => {
    const area = picks[index].facts?.area;
    return entity
      ? formatEntityMeasurement(
          entityMeasurementFromPick(
            entity,
            area === undefined ? {} : { faceArea: { state: "ready", area } },
          ),
        )
      : "";
  });
  if (taken.length < 2 || !taken[0] || !taken[1]) return { each };
  const between = measurementFromPicks(taken[0], taken[1]);
  const names = { normal: "Distance", distance: "Distance", centers: "Between centres" };
  // Two faces at an angle meet, and a pair with no reading of its own has only its two points.
  const shortest = between?.minDistance == null ? "Between the points picked" : "Shortest distance";
  return {
    each,
    between: between && {
      name: names[between.kind] ?? shortest,
      text: formatMeasurement(between),
      angle: formatMeasurementAngle(between),
      ends: between.ends,
    },
  };
}

export const elementId = ({ body, kind, ordinal }) => `${body}/${kind}/${ordinal}`;

function moved(m, [x, y, z], w) {
  return [0, 1, 2].map((row) => m[row] * x + m[4 + row] * y + m[8 + row] * z + m[12 + row] * w);
}

/** The inverse of a rigid or mirrored placement: its turn is square, so its transpose undoes it. */
function inverted(m) {
  const out = [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, 0, 0, 0, 1];
  for (let row = 0; row < 3; row++)
    out[12 + row] = -(out[row] * m[12] + out[4 + row] * m[13] + out[8 + row] * m[14]);
  return out;
}
