/**
 * The part editor: SolidCraft's editor over a part whose script is its source (law 3). Studio hands
 * SolidCraft the part as built (its STEP, an Import feature) and the script's named sizes as user
 * parameters; a size changed there is written back into the script, one number, through the CAD
 * service's edit route, and the part comes back rebuilt. Anything else changed there is undone.
 */

/** A named number in the part's script, as the CAD service's tracer reads it (`params`). */
export interface TracedSize {
  /** `rel:line:col`, the literal's place: what a change names. */
  readonly id: string;
  readonly name: string;
  readonly file: string;
  readonly line: number;
  /** The literal as written (`110.0`). */
  readonly text: string;
  readonly value: unknown;
  /** `mm` or `in` for a length, else empty. */
  readonly unit: string;
}

/** A size as the part editor shows it: its SolidCraft name, and where it is written in the script. */
export interface EditorSize {
  readonly name: string;
  readonly literal: string;
  readonly scriptName: string;
  readonly file: string;
  readonly line: number;
  readonly text: string;
  readonly value: number;
  readonly unit: string;
}

/** A user parameter as SolidCraft's `parameters.list` gives it: `value` in millimetres for a length. */
export interface ListedParameter {
  readonly name: string;
  readonly expression: string;
  readonly value: number | null;
  readonly unit: string;
  readonly source: string;
}

/** SolidCraft's names are identifiers; the script's usually are already (`PLATE_LENGTH`). */
function identifier(name: string): string {
  const plain = name.replace(/[^A-Za-z0-9_]/g, "_");
  return /^[A-Za-z_]/.test(plain) ? plain : `s_${plain}`;
}

/** The script's numeric named sizes, each under a SolidCraft name of its own. */
export function editorSizes(traced: ReadonlyArray<TracedSize>): ReadonlyArray<EditorSize> {
  const taken = new Set<string>();
  const sizes: EditorSize[] = [];
  for (const size of traced) {
    if (typeof size.value !== "number" || !Number.isFinite(size.value)) continue;
    const base = identifier(size.name);
    let name = base;
    for (let n = 2; taken.has(name.toLowerCase()); n += 1) name = `${base}_${n}`;
    taken.add(name.toLowerCase());
    sizes.push({
      name,
      literal: size.id,
      scriptName: size.name,
      file: size.file,
      line: size.line,
      text: size.text,
      value: size.value,
      unit: size.unit === "mm" || size.unit === "in" ? size.unit : "",
    });
  }
  return sizes;
}

const expression = (size: EditorSize) =>
  size.unit === "" ? `${size.value}` : `${size.value} ${size.unit}`;

/**
 * The design SolidCraft opens (`document.import`): the part as one Import feature holding its STEP
 * text, and each size as a user parameter, its place in the script as its comment.
 */
export function designText(input: {
  readonly name: string;
  readonly stepFile: string;
  readonly step: string;
  readonly sizes: ReadonlyArray<EditorSize>;
}): string {
  return JSON.stringify({
    name: input.name,
    units: "mm",
    params: input.sizes.map((size) => ({
      name: size.name,
      expr: expression(size),
      unit: size.unit,
      comment: `${size.scriptName}: ${size.file}, line ${size.line}`,
      model: false,
    })),
    features: [{ id: 1, name: input.name, type: "import", file: input.stepFile, step: input.step }],
    next_id: 2,
  });
}

/** What the engineer did in SolidCraft since the design was handed over. */
export type Edit =
  | { readonly kind: "none" }
  | {
      readonly kind: "sizes";
      readonly changes: ReadonlyArray<{ readonly size: EditorSize; readonly text: string }>;
    }
  | { readonly kind: "other" };

interface Design {
  readonly params?: ReadonlyArray<{ readonly name: string; readonly expr: string }>;
  readonly features?: unknown;
}

const parsed = (text: string): Design | null => {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null ? (value as Design) : null;
  } catch {
    return null;
  }
};

/**
 * The number to write in the script for `value` (in the size's own unit): as plain as it can be,
 * kept a whole number where the script wrote one, so `range(COUNT)` still reads an int.
 */
export function scriptText(size: EditorSize, value: number): string {
  const rounded = Number(value.toPrecision(12));
  if (!Number.isInteger(rounded)) return String(rounded);
  return /[.eE]/.test(size.text) ? rounded.toFixed(1) : String(rounded);
}

// What SolidCraft writes onto a feature itself on recompute (the bodies it made), not an edit.
const DERIVED_FEATURE_KEYS = new Set(["body_names"]);

const featuresText = (design: Design) =>
  JSON.stringify(design.features ?? [], (key, value: unknown) =>
    DERIVED_FEATURE_KEYS.has(key) ? undefined : value,
  );

/**
 * The edit between the design handed over (`before`) and SolidCraft's design now (`after`), with
 * its user parameters as listed: only sizes changed (each with the number to write), anything else
 * (a feature, a parameter added or removed, the body moved), or nothing.
 */
export function judgeEdit(input: {
  readonly before: string;
  readonly after: string;
  readonly sizes: ReadonlyArray<EditorSize>;
  readonly listed: ReadonlyArray<ListedParameter>;
}): Edit {
  const before = parsed(input.before);
  const after = parsed(input.after);
  if (before === null || after === null) return { kind: "other" };
  if (featuresText(before) !== featuresText(after)) return { kind: "other" };
  const names = (design: Design) =>
    (design.params ?? [])
      .map((param) => param.name)
      .toSorted()
      .join("\n");
  if (names(before) !== names(after)) return { kind: "other" };
  const was = new Map((before.params ?? []).map((param) => [param.name, param.expr]));
  const listed = new Map(input.listed.map((param) => [param.name, param]));
  const changes: { size: EditorSize; text: string }[] = [];
  for (const param of after.params ?? []) {
    if (was.get(param.name) === param.expr) continue;
    const size = input.sizes.find((candidate) => candidate.name === param.name);
    const value = listed.get(param.name)?.value;
    if (size === undefined || typeof value !== "number" || !Number.isFinite(value))
      return { kind: "other" };
    // SolidCraft lists every length in millimetres, whatever unit the parameter shows.
    const text = scriptText(size, size.unit === "in" ? value / 25.4 : value);
    if (text !== size.text) changes.push({ size, text });
  }
  return changes.length === 0 ? { kind: "none" } : { kind: "sizes", changes };
}

/** The note the AI reads with the next message, as edit mode's own (`editMode.js` `changeNote`). */
export function handEditNote(change: {
  readonly name?: unknown;
  readonly from?: unknown;
  readonly to?: unknown;
  readonly file?: unknown;
  readonly line?: unknown;
}): string {
  const name = typeof change.name === "string" && change.name !== "" ? change.name : "a size";
  return `In the part editor I changed ${name} from ${String(change.from)} to ${String(change.to)} (${String(change.file)}, line ${String(change.line)}).`;
}
