import type { ParameterReconciliation } from "./reconcileNative";
import { semantic } from "./projection";

interface Feature {
  id?: number;
  [key: string]: unknown;
}
interface Design {
  params?: { name: string; expr: string }[];
  features?: Feature[];
  [key: string]: unknown;
}

/** How a rebuilt script joins the model on screen without losing what the person did meanwhile. */
export type NativeMerge =
  /** The model on screen becomes the script's by these sizes alone. */
  | { kind: "sizes"; sizes: ParameterReconciliation; touched: string[] }
  /** Another model, which these sizes of the person's still fit. */
  | { kind: "model"; sizes: ParameterReconciliation }
  /** Both changed the same thing, so the person chooses. */
  | { kind: "conflict" };

/** Named by the project or drawn by the person: none is the script's model. */
const apart = new Set(["name", "drawings", "render", "next_id", "next_component_color_index"]);

const text = (value: unknown) => JSON.stringify(semantic(value)) ?? "";

/** A value with the numbers that SolidCraft works out itself left out: solved sketches, and where faces and edges were. */
function given(value: unknown, solved = false, key = ""): unknown {
  if (typeof value === "number") return solved ? 0 : value;
  if (Array.isArray(value)) return value.map((item) => given(item, solved, key));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([name, item]) => [
      name,
      given(
        item,
        solved ||
          name.endsWith("_refs") ||
          (key === "points" && name === "pos") ||
          (key === "curves" && name === "r") ||
          (key === "constraints" && name === "value" && "param" in value),
        name,
      ),
    ]),
  );
}

function shape({ params, ...design }: Design) {
  const kept = Object.entries(design).filter(([key]) => !apart.has(key));
  return text(
    given({
      ...Object.fromEntries(kept),
      params: params?.map(({ expr: _, ...param }) => param) ?? [],
    }),
  );
}

function changedSizes(before: Design, after: Design) {
  const was = new Map(before.params?.map(({ name, expr }) => [name, expr]));
  return new Map(
    (after.params ?? [])
      .filter(({ name, expr }) => was.has(name) && was.get(name) !== expr)
      .map(({ name, expr }) => [name, expr]),
  );
}

/** Where a face or edge was is worked out again from the feature before it. */
const withoutPlaces = (feature: Feature) =>
  text(Object.fromEntries(Object.entries(feature).filter(([key]) => !key.endsWith("_refs"))));
const byId = (design: Design) =>
  new Map((design.features ?? []).map((feature) => [String(feature.id), feature]));

function changedFeatures(before: Design, after: Design) {
  const was = byId(before);
  const now = byId(after);
  return [...new Set([...was.keys(), ...now.keys()])].filter((id) => {
    const [left, right] = [was.get(id), now.get(id)];
    return !left || !right || withoutPlaces(left) !== withoutPlaces(right);
  });
}

const names = (value: unknown, name: string) =>
  new RegExp(`(?<![\\w.])${name}(?!\\w)`).test(JSON.stringify(value));

/** These sizes and every other one worked out from them. */
function reach(design: Design, sizes: Iterable<string>) {
  const reached = new Set(sizes);
  for (let before = -1; before !== reached.size;) {
    before = reached.size;
    for (const { name, expr } of design.params ?? [])
      if ([...reached].some((size) => names(expr, size))) reached.add(name);
  }
  return [...reached];
}

/** Whether nothing but these sizes, and what they drive, is different. */
function onlySizes(before: Design, after: Design, sizes: Map<string, string>) {
  if (shape(before) !== shape(after)) return false;
  const reached = reach(after, sizes.keys());
  const now = byId(after);
  return changedFeatures(before, after).every((id) =>
    reached.some((size) => names(now.get(id), size)),
  );
}

/** A size without a name in the script is numbered after its feature, so the number alone can move. */
const numbered = (name: string) => /(?:^|_)sc_[a-z]\d+_/.test(name);
const driven = (design: Design, size: string) =>
  text(given((design.features ?? []).filter((feature) => names(feature, size))));

const reconciliation = (sizes: Map<string, string>): ParameterReconciliation => ({
  parameters: [...sizes].map(([name, expression]) => ({ name, expression })),
});

/**
 * `shown` is the design as the script last had it, `mine` the model on screen now, and `script` the
 * rebuilt design. `inPlace` is off once the sizes alone turned out not to make the script's model.
 */
export function mergeNative(
  shown: string,
  mine: string,
  script: string,
  inPlace = true,
): NativeMerge {
  const base: Design = JSON.parse(shown);
  const live: Design = JSON.parse(mine);
  const next: Design = JSON.parse(script);
  const ours = changedSizes(base, live);
  const theirs = changedSizes(base, next);
  if ([...ours].some(([name, expr]) => theirs.has(name) && theirs.get(name) !== expr))
    return { kind: "conflict" };
  if (inPlace && shape(base) === shape(next)) {
    const touched = changedFeatures(base, live);
    const written = new Set(changedFeatures(base, next));
    if (!touched.some((id) => written.has(id)))
      return {
        kind: "sizes",
        sizes: reconciliation(new Map([...theirs].filter(([name]) => !ours.has(name)))),
        touched,
      };
  }
  if (!onlySizes(base, live, ours)) return { kind: "conflict" };
  const kept = new Set(next.params?.map(({ name }) => name));
  for (const name of ours.keys())
    if (!kept.has(name) || (numbered(name) && driven(base, name) !== driven(next, name)))
      return { kind: "conflict" };
  return { kind: "model", sizes: reconciliation(ours) };
}

function near(left: unknown, right: unknown): boolean {
  if (typeof left === "number" && typeof right === "number")
    return Math.abs(left - right) <= 1e-6 * Math.max(1, Math.abs(left), Math.abs(right));
  if (!left || !right || typeof left !== "object" || typeof right !== "object")
    return left === right;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => near(left[key as never], right[key as never]))
  );
}

/** Whether the model on screen is the script's, apart from the features the person has changed. */
export function sameModel(live: string, script: string, touched: string[]) {
  const [left, right] = [byId(JSON.parse(live)), byId(JSON.parse(script))];
  return [...right].every(
    ([id, feature]) => touched.includes(id) || near(semantic(left.get(id)), semantic(feature)),
  );
}

/** The script's design as the model on screen writes it: what the person's next edit starts from. */
export function scriptBaseline(shown: string, script: string) {
  const { drawings, name, next_id } = JSON.parse(shown);
  return JSON.stringify({ ...JSON.parse(script), drawings, name, next_id });
}
