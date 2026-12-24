/** The person's hand on the page. `click` takes the clicks while SolidCraft has nothing to pick. */
export const hand: {
  readonly pressed: boolean;
  picks: boolean;
  click?: ((event: PointerEvent) => void) | undefined;
};
/** Waits, for no longer than `most` ms, until the person is not turning the view. */
export function stillHand(most?: number): Promise<void>;
