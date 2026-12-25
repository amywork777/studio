export interface PlacedBody {
  readonly path: readonly number[];
  readonly min: readonly number[];
  readonly max: readonly number[];
}
export function explodeMoves(
  placed: readonly PlacedBody[],
): { occurrence: number; translate: number[] }[];
