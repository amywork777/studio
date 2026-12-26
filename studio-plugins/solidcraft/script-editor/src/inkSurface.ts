// Where ink drawn over SolidCraft lies: points on the model (or a drawing's sheet) and back again.
// Vectors are made from the view's own, so this runs without the CAD viewer's three.js installed.
import type { Camera, OrthographicCamera, Vector3 } from "three";

export type Screen = { x: number; y: number };
export interface Mark {
  readonly id: string;
  readonly kind: "stroke" | "text";
  readonly points?: readonly Screen[];
  readonly corners?: readonly Screen[];
  readonly color: string;
  readonly width?: number;
  readonly widths?: readonly number[];
  readonly opacity?: number;
  readonly closed?: boolean;
  readonly group?: string;
  readonly text?: string;
  readonly fontPx?: number;
}
export interface Ink extends Omit<Mark, "points" | "corners"> {
  /** The model or the sheet it was drawn on: ink shows on its own only. */
  readonly on: string;
  /** Three numbers a point, in mm. Filled in place once SolidCraft says what lies under them. */
  readonly points: Float64Array;
  /** Which way the surface under each point looks; zero for a point off the model. */
  readonly normals: Float64Array;
  /** A text's size when written, in pixels. */
  readonly size?: { readonly width: number; readonly height: number };
}
export interface Hit {
  readonly point: readonly number[];
  readonly normal?: readonly number[];
}
interface ModelLens {
  readonly on: string;
  readonly rect: readonly number[];
  readonly camera: Camera;
  readonly target: Vector3;
}
export type Lens =
  | ModelLens
  | {
      readonly on: string;
      readonly rect: readonly number[];
      /** The sheet's corner shown at the view's top left, in mm (y up), and its scale. */
      readonly corner: readonly number[];
      readonly scale: number;
    };

const markPoints = (mark: Mark) => (mark.kind === "stroke" ? mark.points : mark.corners) ?? [];
/** A surface seen this nearly edge on would throw a point far away. */
const GRAZING = 0.08;

function ray(lens: ModelLens, { x, y }: Screen) {
  const [left = 0, top = 0, width = 1, height = 1] = lens.rect;
  const at = [((x - left) / width) * 2 - 1, 1 - ((y - top) / height) * 2] as const;
  const from = lens.target
    .clone()
    .set(...at, -1)
    .unproject(lens.camera);
  return {
    from,
    along: lens.target
      .clone()
      .set(...at, 1)
      .unproject(lens.camera)
      .sub(from)
      .normalize(),
  };
}
type Ray = ReturnType<typeof ray>;

function onPlane({ from, along }: Ray, point: Vector3, normal: Vector3) {
  const facing = along.dot(normal);
  const away = point.clone().sub(from);
  return from
    .clone()
    .addScaledVector(
      along,
      Math.abs(facing) < GRAZING ? away.dot(along) : away.dot(normal) / facing,
    );
}

/** Marks as they are put down. On a model they face the view until `settle` lays them on it. */
export function lay(marks: readonly Mark[], lens: Lens): { ink: Ink[]; rays: Ray[][] } {
  const rays: Ray[][] = [];
  const ink = marks.map((mark) => {
    const screen = markPoints(mark);
    const points = new Float64Array(screen.length * 3);
    if ("camera" in lens) {
      const view = lens.camera.getWorldDirection(lens.target.clone());
      const own = screen.map((point) => ray(lens, point));
      own.forEach((each, index) => onPlane(each, lens.target, view).toArray(points, index * 3));
      rays.push(own);
    } else
      screen.forEach(({ x, y }, index) => {
        points[index * 3] = lens.corner[0]! + (x - lens.rect[0]!) / lens.scale;
        points[index * 3 + 1] = lens.corner[1]! - (y - lens.rect[1]!) / lens.scale;
      });
    const [from, across, , down] = mark.corners ?? [];
    return {
      ...mark,
      on: lens.on,
      points,
      normals: new Float64Array(points.length),
      ...(from && across && down
        ? { size: { width: across.x - from.x, height: down.y - from.y } }
        : {}),
    };
  });
  return { ink, rays };
}

/**
 * Lays marks drawn together on what is under them: each point on the surface there, or, for `plane`
 * and off the model, on the plane of the surface they start on. Marks that miss the model stay put.
 */
export function settle(
  ink: readonly Ink[],
  rays: readonly (readonly Ray[])[],
  hits: readonly (Hit | null)[],
  placement: "surface" | "plane",
) {
  const start = hits.find((hit) => hit?.normal);
  const spare = rays.find((own) => own.length)?.[0]?.from;
  if (!start || !spare) return;
  const level = spare.clone().fromArray(start.point);
  const facing = spare.clone().fromArray(start.normal!);
  let next = 0;
  ink.forEach((item, at) =>
    rays[at]!.forEach((each, index) => {
      const hit = hits[next++];
      if (hit?.normal && placement === "surface") {
        item.points.set(hit.point, index * 3);
        item.normals.set(hit.normal, index * 3);
      } else {
        onPlane(each, level, facing).toArray(item.points, index * 3);
        if (hit?.normal) item.normals.set(start.normal!, index * 3);
      }
    }),
  );
}

/** Each point where it shows now; none for one on a side of the model turned away. */
export function onScreen({ points, normals }: Ink, lens: Lens): (Screen | null)[] {
  const [left = 0, top = 0, width = 1, height = 1] = lens.rect;
  const out: (Screen | null)[] = [];
  const flat = "camera" in lens && (lens.camera as OrthographicCamera).isOrthographicCamera;
  const view = "camera" in lens ? lens.camera.getWorldDirection(lens.target.clone()) : undefined;
  for (let index = 0; index < points.length; index += 3) {
    if (!("camera" in lens)) {
      out.push({
        x: left + (points[index]! - lens.corner[0]!) * lens.scale,
        y: top + (lens.corner[1]! - points[index + 1]!) * lens.scale,
      });
      continue;
    }
    const point = lens.target.clone().fromArray(points, index);
    const normal = lens.target.clone().fromArray(normals, index);
    const along = flat ? view! : point.clone().sub(lens.camera.position);
    const turned = normal.dot(along) > 0;
    point.project(lens.camera);
    out.push(
      turned || Math.abs(point.z) > 1
        ? null
        : { x: left + ((point.x + 1) / 2) * width, y: top + ((1 - point.y) / 2) * height },
    );
  }
  return out;
}
