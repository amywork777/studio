// Compare SolidCraft's own normalized exports. A revision also advances for structural
// edits, so a changed parameter alone is insufficient proof that the edit is safe.
interface Design {
  params?: { name: string; expr: string }[];
}

export function changedSize(before: string, after: string) {
  const original: Design = JSON.parse(before);
  const current: Design = JSON.parse(after);
  let change: { index: number; expression: string } | undefined;
  for (const [index, param] of (current.params ?? []).entries()) {
    const previous = original.params?.[index];
    if (!previous || previous.name !== param.name) return null;
    if (previous.expr === param.expr) continue;
    if (change) return null;
    const key = /^size_(\d+)$/.exec(param.name);
    if (!key) return null;
    change = { index: Number(key[1]), expression: param.expr };
    param.expr = previous.expr;
  }
  if (JSON.stringify(original) !== JSON.stringify(current)) return null;
  return change;
}

export interface Requirement {
  id: string;
  part?: number;
  at: { point: [number, number, number]; normal: [number, number, number] }[];
}

export interface Motion {
  name: string;
  steps: number;
  duration: number;
}

export interface NativeBindings {
  workspace?: "surfacing" | "weldments" | "plastic" | "forms" | "sheetMetal";
  /** Only an assembly has it. `scripted`: the script itself places and joins the parts. */
  assembly?: { scripted?: boolean };
  /** The part is one exact solid, because SolidCraft can't repeat a step of its script. */
  solid?: { reason: string };
  /** The script's tolerances, datums and notes, each with where it stands on the model. */
  requirements?: Requirement[];
  requirementsMissing?: boolean;
  jointsMissing?: boolean;
  /** The script's motions. `steps` is how many steps SolidCraft's study of one has over its seconds. */
  motions?: Motion[];
  /** The script's motions that SolidCraft can't play, by name. */
  motionsMissing?: string[];
  parameters: Record<
    string,
    {
      expression?: string;
      literal?: string;
      dimension?: string;
      input?: { row: string; index: number };
      row?: string;
      index?: number;
      scale?: number;
    }
  >;
  features?: Record<string, { key: string; file: string; line: number; kind: string }>;
}

export type NativeDelta =
  | { kind: "unchanged" }
  | {
      kind: "size";
      name: string;
      expression: string;
      binding: NativeBindings["parameters"][string];
    }
  | { kind: "structural"; types: string[] };

// Ignore rendering and solver caches, but never ignore a feature's editable definition.
export function semantic(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(semantic);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, item]) =>
        key === "view"
          ? !!(item && typeof item === "object" && "three_d" in item && item.three_d)
          : !["camera", "selection", "revision"].includes(key),
      )
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => [key, key === "view" ? { three_d: true } : semantic(item)]),
  );
}

export function nativeDelta(before: string, after: string, bindings: NativeBindings): NativeDelta {
  const original = JSON.parse(before);
  const current = JSON.parse(after);
  // Drawing sheets and render setups are native workspace state, not build123d solid features.
  for (const document of [original, current]) {
    delete document.drawings;
    delete document.render;
    delete document.next_id;
    delete document.next_component_color_index;
  }
  const changes: {
    name: string;
    expression: string;
    binding: NativeBindings["parameters"][string];
  }[] = [];
  for (const param of current.params ?? []) {
    const previous = (original.params ?? []).find((p: { name: string }) => p.name === param.name);
    const binding = bindings.parameters[param.name];
    if (!previous || !binding || previous.expr === param.expr) continue;
    changes.push({ name: param.name, expression: String(param.expr), binding });
    param.expr = previous.expr;
  }
  if (JSON.stringify(semantic(original)) === JSON.stringify(semantic(current))) {
    if (!changes.length) return { kind: "unchanged" };
    if (changes.length === 1) return { kind: "size", ...changes[0]! };
    return { kind: "structural", types: ["parameters"] };
  }
  return {
    kind: "structural",
    types: [
      ...new Set<string>(
        (current.features ?? [])
          .filter(
            (f: unknown) =>
              !(original.features ?? []).some(
                (p: unknown) => JSON.stringify(semantic(f)) === JSON.stringify(semantic(p)),
              ),
          )
          .map((f: { type?: string }) => f.type ?? "unknown"),
      ),
    ],
  };
}
