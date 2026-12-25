import type { PartMesh } from "../../../../apps/web/src/components/workbench/solidcraft/partMesh";

/** A face or an edge under the pointer, by the number the script's references give it. */
export interface Element {
  kind: "face" | "edge";
  body: number;
  ordinal: number;
  point: number[];
  normal?: number[];
  /** The CAD service's exact sizes of it, once they are in. */
  facts?: Record<string, unknown>;
}
export class BuiltPart {
  constructor(mesh: PartMesh);
  readonly min: number[];
  readonly max: number[];
  readonly bodies: { part: number }[];
  readonly keys: string[];
  readonly version: string;
  readonly saved?: boolean;
  readonly file?: string;
  /** The nearest face along a ray. */
  face(from: readonly number[], along: readonly number[]): Element | null;
  selector(pick: Element): string | null;
  /** What it is in SolidCraft's words for a surface or a curve, and its middle. */
  shape(pick: Element): string | undefined;
}
export function measured(
  built: BuiltPart,
  picks: readonly Element[],
): { each: string[]; between?: { name: string; text: string; angle: string } | null };
export const elementId: (pick: Element) => string;
