/** What a click picks, as SolidCraft's `pickMode`, in the words of Studio's other views. */
export const PICK_MODES = [
  ["faces", "Faces, edges, points"],
  ["bodies", "Bodies"],
  ["features", "Features"],
  ["parts", "Parts"],
  ["components", "Components"],
  ["sketch", "Sketches"],
] as const;
/** What the first of them can leave out, as SolidCraft's `pickOff`. */
export const PICK_FILTERS = [
  ["faces", "Faces"],
  ["edges", "Edges"],
  ["vertices", "Points"],
] as const;

/** The mark on Select's pointer: the one kind it picks, a funnel for some of them, none for all. */
export function pickBadge({
  pickMode,
  pickOff,
}: {
  pickMode: string;
  pickOff: readonly string[];
}): string | null {
  if (pickMode === "sketch" || pickMode === "features") return "filter";
  if (pickMode !== "faces") return "parts";
  const on = PICK_FILTERS.filter(([id]) => !pickOff.includes(id));
  if (on.length === PICK_FILTERS.length) return null;
  if (on.length !== 1) return "filter";
  return on[0]![0] === "vertices" ? "points" : on[0]![0];
}
