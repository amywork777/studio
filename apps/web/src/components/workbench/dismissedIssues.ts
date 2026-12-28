import type { CheckIssue, CheckResult } from "./checkResults";

/** One dismissal in the folder's `STUDIO_DISMISSED_ISSUES_FILE`, which the agent writes too. */
export interface Dismissal {
  /** The result file, relative to its folder. */
  readonly result: string;
  /** The finding's words; without them, everything the result found. */
  readonly issue?: string | undefined;
  /** ISO 8601. It covers the runs written by then: a later run that finds it again shows. */
  readonly dismissedAt: string;
}

type Run = Pick<CheckResult, "path" | "written">;
type Finding = Pick<CheckIssue, "summary">;

const relative = (path: string) => path.replaceAll("\\", "/").replace(/^(?:\.\/)+/, "");

/**
 * The file's dismissals, leaving out what is not one. `modifiedAt` is when the file was written:
 * no dismissal covers a run after that, so a time an agent made up never hides a run to come.
 */
export function readDismissals(contents: string, modifiedAt?: string): Dismissal[] {
  let data: unknown;
  try {
    data = JSON.parse(contents);
  } catch {
    return [];
  }
  const entries = (data as { readonly dismissed?: unknown } | null)?.dismissed;
  if (!Array.isArray(entries)) return [];
  const latest = modifiedAt === undefined ? Infinity : Date.parse(modifiedAt);
  return entries.flatMap((entry: Partial<Record<keyof Dismissal, unknown>> | null) => {
    if (typeof entry?.result !== "string" || typeof entry.dismissedAt !== "string") return [];
    if (entry.issue !== undefined && typeof entry.issue !== "string") return [];
    const at = Date.parse(entry.dismissedAt);
    if (Number.isNaN(at)) return [];
    return [
      {
        result: relative(entry.result),
        ...(entry.issue === undefined ? {} : { issue: entry.issue.trim() }),
        dismissedAt: at > latest ? new Date(latest).toISOString() : entry.dismissedAt,
      },
    ];
  });
}

const covers = (dismissal: Dismissal, run: Run, finding: Finding) =>
  dismissal.result === relative(run.path) &&
  (dismissal.issue === undefined || dismissal.issue === finding.summary) &&
  // To the second, as the agent's clock gives it.
  (run.written === undefined ||
    Math.floor(run.written) <= Date.parse(dismissal.dismissedAt) / 1000);

export const isDismissed = (
  dismissals: ReadonlyArray<Dismissal>,
  run: Run,
  finding: Finding,
): boolean => dismissals.some((dismissal) => covers(dismissal, run, finding));

/** The dismissals with these findings dismissed or, when `dismiss` is false, open again. */
export function withDismissed(
  dismissals: ReadonlyArray<Dismissal>,
  findings: ReadonlyArray<{ readonly result: Run; readonly issue: Finding }>,
  dismiss: boolean,
  now: Date,
): Dismissal[] {
  const others = dismissals.filter(
    (dismissal) => !findings.some(({ result, issue }) => covers(dismissal, result, issue)),
  );
  if (!dismiss) return others;
  return [
    ...others,
    ...findings.map(({ result, issue }) => ({
      result: relative(result.path),
      issue: issue.summary,
      // The run's own time, by the clock of the computer it is on.
      dismissedAt: (result.written === undefined
        ? now
        : new Date(result.written * 1000)
      ).toISOString(),
    })),
  ];
}

export const dismissalsFile = (dismissed: ReadonlyArray<Dismissal>) =>
  `${JSON.stringify({ dismissed }, null, 2)}\n`;
