/** SolidCraft itself refused the part: asking again seldom helps. */
export class Unopenable extends Error {}

/** How long Studio may go without answering (starting, restarting, rebuilding) before it counts. */
const UNANSWERED_FOR = 15_000;

/**
 * Whether a part that is still opening has really failed. Studio's own viewer takes its place then,
 * so one missed answer or a part changed mid-read is not enough: the next poll asks again.
 */
export function openingWatch() {
  let since: number | undefined;
  let refused = 0;
  return {
    reset() {
      since = undefined;
      refused = 0;
    },
    failed(error: unknown, now: number) {
      since ??= now;
      if (error instanceof Unopenable) refused += 1;
      return refused > 1 || now - since >= UNANSWERED_FOR;
    },
  };
}
