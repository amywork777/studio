import type { Requirement } from "../../../../apps/web/src/components/workbench/solidcraft/projection";

export interface Chip {
  readonly reference: string;
  readonly label: string;
  /** Where it is on the model, in mm. */
  readonly at?: readonly number[] | undefined;
}

/** What the agent reads: the person's words, then the file and what they picked in it. */
export function changeMessage(note: string, path: string, chips: readonly Chip[]) {
  const picked = chips.map(
    ({ reference, label, at }) =>
      `${reference} (${label}${at ? `, centre at ${at.join(", ")} mm` : ""})`,
  );
  return [
    ...(note.trim() ? [note.trim(), ""] : []),
    `File: ${path}`,
    ...(picked.length ? ["References:", ...picked] : []),
  ].join("\n");
}

export type Point = [number, number];
export type Placed = { id: string; label: Point; ends: Point[] };
const LIFT = 46;

/** Each callout off its face, along the way the face looks on screen, clear of the ones before it. */
export function placeCallouts(
  requirements: readonly Requirement[],
  screen: readonly (Point | null)[],
): Placed[] {
  const placed: Placed[] = [];
  let next = 0;
  for (const { id, at } of requirements) {
    const ends: Point[] = [];
    let x = 0;
    let y = 0;
    for (const _ of at) {
      const point = screen[next++];
      const lifted = screen[next++];
      if (!point || !lifted) continue;
      ends.push(point);
      x += lifted[0] - point[0];
      y += lifted[1] - point[1];
    }
    if (!ends.length) continue;
    const length = Math.hypot(x, y);
    const [dx, dy] = length > 1 ? [x / length, y / length] : [0, -1];
    const label: Point = [
      ends.reduce((sum, end) => sum + end[0], 0) / ends.length + dx * LIFT,
      ends.reduce((sum, end) => sum + end[1], 0) / ends.length + dy * LIFT,
    ];
    while (
      placed.some(
        (other) =>
          Math.abs(other.label[0] - label[0]) < 80 && Math.abs(other.label[1] - label[1]) < 22,
      )
    )
      label[1] -= 24;
    placed.push({ id, label, ends });
  }
  return placed;
}
