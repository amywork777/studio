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

/** Why a script did not build, without the CAD service's own trail to it. */
export function whyNotBuilt(problem: unknown) {
  const lines = (problem instanceof Error ? problem.message : String(problem)).trim().split("\n");
  const reason = lines.at(-1)!.trim();
  const line = lines.findLast((each) => /^\s*File ".+", line \d+/.test(each));
  const at = line && /File ".*?([^/\\"]+)", line (\d+)/.exec(line);
  return at ? `${at[1]}, line ${at[2]}: ${reason}` : reason;
}

/** What stands above a model the script has moved past: the script's own fault only where it is one. */
export function behindNote(problem: unknown) {
  const why = whyNotBuilt(problem);
  return /CAD service did not answer|server is not running|could not reach/i.test(why)
    ? "Studio’s CAD service isn’t answering, so this is the last model it built."
    : `The script didn’t build, so this is the last model that did. ${why}`;
}
