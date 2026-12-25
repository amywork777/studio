import {
  computeExplodedViewLayout,
  mergeBounds,
} from "../../../../text-to-cad/packages/core/src/lib/viewer/explodedView.js";

/**
 * Where each occurrence goes when the assembly is taken apart, as Studio's own viewer lays it out.
 * `placed` is SolidCraft's bodies: the occurrences each is in, outermost first, and its box.
 */
export function explodeMoves(placed) {
  // One part's bodies come out together, so they are laid out as one.
  const parts = new Map();
  for (const { path, min, max } of placed) {
    const partId = path.join("/");
    const partBounds = mergeBounds([parts.get(partId)?.partBounds, { min, max }]);
    parts.set(partId, { partId, path, mesh: true, partBounds });
  }
  const records = [...parts.values()];
  const hierarchy = new Map(records.map(({ partId, path }) => [partId, path.map(String)]));
  const whole = mergeBounds(records.map(({ partBounds }) => partBounds));
  const { entries } = computeExplodedViewLayout(records, whole, { hierarchy });
  const total = new Map();
  for (const { partId, contributions } of entries)
    total.set(
      partId,
      contributions.reduce((sum, { vector }) => sum.map((v, i) => v + vector[i]), [0, 0, 0]),
    );
  // SolidCraft moves an occurrence with all that is in it: each takes what its bodies share.
  const moves = [];
  const share = (depth, ids, moved) => {
    const groups = new Map();
    for (const id of ids) {
      const occurrence = parts.get(id).path[depth];
      if (occurrence === undefined) continue;
      if (!groups.has(occurrence)) groups.set(occurrence, []);
      groups.get(occurrence).push(id);
    }
    for (const [occurrence, inside] of groups) {
      const ways = inside.map((id) => total.get(id) ?? [0, 0, 0]);
      const together = ways.every((way) => way.every((v, i) => Math.abs(v - ways[0][i]) < 1e-6));
      const way = together ? ways[0] : moved;
      const translate = way.map((v, i) => v - moved[i]);
      if (Math.hypot(...translate) > 1e-6) moves.push({ occurrence, translate });
      if (!together) share(depth + 1, inside, way);
    }
  };
  share(0, [...parts.keys()], [0, 0, 0]);
  return moves;
}
