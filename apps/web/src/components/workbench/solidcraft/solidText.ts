interface Design {
  features?: { id?: number; step?: unknown }[];
  drawings?: unknown;
}

const marker = "studio:script-solid";

const solids = (design: string | null | undefined) => {
  const found = new Map<number, string>();
  if (!design) return found;
  for (const { id, step } of (JSON.parse(design) as Design).features ?? [])
    if (id !== undefined && typeof step === "string") found.set(id, step);
  return found;
};

/**
 * What an edit to the model sends: no drawing sheets, which are saved apart, and no exact solids
 * Studio already holds, so it fits the view's 256 KiB messages.
 */
export function geometryEdit(design: string, script: string | null | undefined) {
  const known = solids(script);
  const { drawings: _, ...copy } = JSON.parse(design) as Design;
  for (const feature of copy.features ?? [])
    if (feature.id !== undefined && known.has(feature.id) && known.get(feature.id) === feature.step)
      feature.step = marker;
  return JSON.stringify(copy);
}

export function withScriptSolids(design: string, script: string | null | undefined) {
  if (!design.includes(marker)) return design;
  const known = solids(script);
  const copy = JSON.parse(design) as Design;
  for (const feature of copy.features ?? []) {
    if (feature.step !== marker) continue;
    const step = known.get(feature.id!);
    if (step === undefined) throw new Error("The part changed. Reload it before editing.");
    feature.step = step;
  }
  return JSON.stringify(copy);
}
