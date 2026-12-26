import { formatLength, sketchDimensions, type Sketch, type Vec2, type Vec3 } from "./dimensions";

/** A size of a picked feature, where it stands on the model. */
export interface PartDimension {
  readonly id: string;
  /** SolidCraft's parameter that sets it, where one does. */
  readonly param: string | undefined;
  readonly value: number;
  readonly label: string;
  readonly anchor: Vec3;
  readonly lines: readonly (readonly [Vec3, Vec3])[];
}

/** One item of SolidCraft's `selection.get`. */
export interface PickedItem {
  readonly type?: string;
  readonly kind?: string;
  readonly id?: number;
  readonly name?: string;
  readonly point?: readonly number[];
  readonly component?: { readonly id?: number };
}

interface Feature {
  id: number;
  name: string;
  type: string;
  plane?: { origin?: Vec3; x_dir?: Vec3; y_dir?: Vec3 };
  sketch?:
    | number
    | {
        points: { id: string; pos: Vec2 }[];
        curves: {
          id: string;
          type: string;
          a?: number;
          b?: number;
          c?: number;
          r?: number;
          construction?: boolean;
        }[];
        constraints: Sketch["constraints"];
      };
  extent?: { distance?: unknown; direction?: string };
  radius?: unknown;
  distance?: unknown;
  edges?: Vec3[];
}

export interface PartDesign {
  features?: Feature[];
  occurrences?: { component: number; parent: number; transform: number[][] }[];
}

const add = (a: Vec3, b: Vec3, by = 1): Vec3 => [
  a[0] + b[0] * by,
  a[1] + b[1] * by,
  a[2] + b[2] * by,
];
const dot = (a: Vec3, b: readonly number[]) => a[0] * b[0]! + a[1] * b[1]! + a[2] * b[2]!;
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** SolidCraft names a face for the feature that made it: `F4:side:Circle1`. An edge has two faces, and the later one cut it. */
export function pickedFeature(item: PickedItem) {
  if ((item.kind ?? item.type) === "feature")
    return item.id === undefined ? undefined : { id: item.id, curve: undefined };
  let name = item.name ?? "";
  while (/\([^()]*\)/.test(name)) name = name.replace(/\([^()]*\)/g, "");
  return name
    .split("|")
    .flatMap((face) => {
      const [, id, curve] = /^F(\d+):(?:side:(\w+))?/.exec(face) ?? [];
      return id ? [{ id: Number(id), curve }] : [];
    })
    .reduce<{ id: number; curve: string | undefined } | undefined>(
      (last, next) => (last && last.id > next.id ? last : next),
      undefined,
    );
}

/** Where the item's component stands. Undefined where the design doesn't say which copy was picked. */
function placement(design: PartDesign, item: PickedItem) {
  const component = item.component?.id;
  if (!component) return { point: (p: Vec3) => p, way: (v: Vec3) => v };
  const places = (design.occurrences ?? []).filter((each) => each.component === component);
  if (places.length !== 1 || places[0]!.parent !== 0) return undefined;
  const [x, y, z, origin] = places[0]!.transform as unknown as [Vec3, Vec3, Vec3, Vec3];
  const way = (v: Vec3) =>
    [0, 1, 2].map((axis) => v[0] * x[axis]! + v[1] * y[axis]! + v[2] * z[axis]!) as unknown as Vec3;
  return { point: (p: Vec3) => add(way(p), [origin[0], origin[1], origin[2]]), way };
}

/** The sizes of the feature a pick belongs to: its sketch's, its depth and its radius. */
export function partDimensions(
  design: PartDesign,
  values: Readonly<Record<string, number>>,
  item: PickedItem,
): PartDimension[] {
  const picked = pickedFeature(item);
  const features = new Map(design.features?.map((feature) => [feature.id, feature] as const));
  const feature = picked && features.get(picked.id);
  const place = placement(design, item);
  if (!feature || !place) return [];
  const size = (given: unknown) => {
    const param = typeof given === "string" && given in values ? given : undefined;
    const value = param ? values[param]! : typeof given === "number" ? given : Number(given ?? NaN);
    return Number.isFinite(value) ? { param, value } : undefined;
  };
  const drawn = typeof feature.sketch === "number" ? features.get(feature.sketch) : feature;
  const found: PartDimension[] = [];

  const edge = feature.edges?.[0];
  const blend = size(feature.type === "chamfer" ? feature.distance : feature.radius);
  if (blend && edge && (feature.type === "fillet" || feature.type === "chamfer"))
    found.push({
      id: `${feature.id}:blend`,
      ...blend,
      label: `${feature.type === "fillet" ? "R" : "C"}${formatLength(blend.value)}`,
      anchor: place.point(edge),
      lines: [],
    });

  const { origin, x_dir, y_dir } = drawn?.plane ?? {};
  const shape = drawn?.sketch;
  if (!drawn || !origin || !x_dir || !y_dir || !shape || typeof shape === "number") return found;
  const at = (index: number | undefined) =>
    index === undefined ? undefined : shape.points[index]?.pos;
  const normal = cross(x_dir, y_dir);
  const depth = feature === drawn ? undefined : size(feature.extent?.distance);
  const direction = { positive: 1, negative: -1 }[feature.extent?.direction ?? "positive"];
  const reach = depth && direction ? depth.value * direction : 0;
  // The sketch's sizes stand on the end of the feature that was picked, where they can be seen.
  const height = item.point
    ? dot(place.way(normal), item.point) - dot(place.way(normal), place.point(origin))
    : 0;
  const level = Math.abs(height - reach) < Math.abs(height) ? reach : 0;

  // Of several holes, only the one picked.
  const curve = shape.curves.findIndex(({ id, type }) => id === picked.curve && type === "circle");
  const centre = shape.curves[curve]?.c;
  const constraints = shape.constraints.filter(
    ({ c, p, q }) => curve < 0 || c === curve || p === centre || q === centre,
  );
  const sketch: Sketch = {
    id: drawn.id,
    name: drawn.name,
    plane: { origin: add(origin, normal, level), x_dir, y_dir },
    points: shape.points.map(({ id, pos }) => ({ id, at: pos })),
    curves: shape.curves.map(({ id, type, a, b, c, r, construction }) => ({
      id,
      type,
      ...(construction === undefined ? {} : { construction }),
      ...(at(a) ? { start_at: at(a)! } : {}),
      ...(at(b) ? { end_at: at(b)! } : {}),
      ...(at(c) ? { center_at: at(c)! } : {}),
      ...(r === undefined ? {} : { radius: r }),
    })),
    constraints,
  };
  const world = (ends: readonly [Vec3, Vec3]) =>
    [place.point(ends[0]), place.point(ends[1])] as const;
  const named = constraints.filter(
    ({ param, value }) => param !== undefined && value !== undefined,
  );
  sketchDimensions(sketch).forEach((dimension, index) =>
    found.push({
      id: `${drawn.id}:${named[index]!.id}`,
      param: dimension.param in values ? dimension.param : undefined,
      value: dimension.value,
      label: dimension.label,
      anchor: place.point(dimension.anchor),
      lines: dimension.lines.map(world),
    }),
  );

  if (depth && reach) {
    const outline = shape.points.filter(({ id }) => id !== "origin").map(({ pos }) => pos);
    const corner =
      curve >= 0
        ? at(centre)!
        : outline.reduce(
            (far, pos) => (pos[0] - pos[1] > far[0] - far[1] ? pos : far),
            outline[0]!,
          );
    const foot = add(add(origin, x_dir, corner[0]), y_dir, corner[1]);
    const top = add(foot, normal, reach);
    found.push({
      id: `${feature.id}:depth`,
      ...depth,
      label: formatLength(depth.value),
      anchor: place.point(add(foot, normal, reach / 2)),
      lines: [world([foot, top])],
    });
  }
  return found;
}
