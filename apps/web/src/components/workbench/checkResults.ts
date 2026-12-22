import { drawingCheckResult, isDrawingCheckPath } from "./drawingCheck";
import { folderResult, lowerName } from "./partNames";
import { classifyProjectFile, type ProjectFile } from "./projectFiles";

/**
 * Check results read from what text-to-cad writes: 0.11's study folder (`result.json` beside
 * `result.glb`), and from earlier versions `<name>.fea.json` or `<name>.<study>.json` beside a
 * `.glb`. Findings carry `severity` and 0.11's `message`/`hint` or older `summary`/`fix.summary`;
 * some checks add a verdict (`status` ready or fix, a `headline`, counts).
 */

const RESULT_FILE = /\.fea\.json$/i;

/** A study's numbers saved beside its picture, as `.result.json` or an agent's `-result.json`. */
const STUDY_NUMBERS = /([._-]result)?\.json$/i;

/** A 0.11 study's or CAM plan's answer, in the folder its run wrote: `studies/tip-load/result.json`. */
const isFolderAnswer = (path: string) => /\.json$/i.test(path) && folderResult(path) !== null;

/** Whether the file is a check's result the overview reads. */
export const isCheckResultPath = (path: string) =>
  RESULT_FILE.test(path) || isFolderAnswer(path) || isDrawingCheckPath(path);

/**
 * Whether the file is a named FEA study's numbers beside its picture `FEA/part.load.glb`:
 * `part.load.json`, `part.load.result.json` (text-to-cad 0.10's `cad fea solve --json`, whose
 * picture may be `.fea.glb`) or `part-load-result.json`. `paths` are the folder's files.
 */
export const isNamedStudyPath = (path: string, paths: ReadonlySet<string>) =>
  /\.json$/i.test(path) &&
  !RESULT_FILE.test(path) &&
  [".glb", ".fea.glb"].some((picture) => paths.has(path.replace(STUDY_NUMBERS, picture)));

/** An FEA study's analysis, in the plain word the FEA skill gives it. */
const ANALYSIS_WORDS: Record<string, string> = {
  static: "Strength",
};

/** `fix`: an error to fix; `warnings`: passed with something to look at; `ready`: passed. */
export type CheckStatus = "fix" | "warnings" | "ready";

export interface CheckIssue {
  readonly severity: "error" | "warning";
  readonly summary: string;
  /**
   * What the check adds to its finding: an older check's fix, or 0.11's `hint`, which is a fix
   * for some checks and the numbers behind the finding for others (FEA's "safety factor 1.4").
   */
  readonly detail: string | null;
  /**
   * It is about the run, not the part (text-to-cad's `solver_note`: a slow solve, a finer solve
   * skipped, pictures not drawn). Listed with its result, after the rest, and no part of the
   * result's status, its headline or the project's open issues.
   */
  readonly note?: true;
}

export interface CheckResult {
  /** The result file, relative to its folder. */
  readonly path: string;
  /** The result's model beside it, for the viewer. */
  readonly model: string;
  /** The checked part's file name ("bracket.step"), or the result's stem when it names none. */
  readonly part: string;
  /** What was checked, in a word or two: "Strength", "Vibration", "Casting", "Heat treatment". */
  readonly check: string;
  readonly status: CheckStatus;
  /** The verdict in a line: "1 to fix · shrinkage hot spot", "Ready to cast". */
  readonly headline: string;
  /** Errors first, then warnings, then notes about the run (`CheckIssue.note`). */
  readonly issues: ReadonlyArray<CheckIssue>;
  /** When the result was written (seconds), when its file says. */
  readonly written?: number;
  /** It ran on a copy of a part kept in a study folder, not on the part (`claimStudies`). */
  readonly onStudyCopy?: true;
}

const STATUS_RANK: Record<CheckStatus, number> = { fix: 2, warnings: 1, ready: 0 };

/** The `code` text-to-cad gives a finding about the run itself (its FEA skill's table of codes). */
const RUN_NOTE = "solver_note";

/** Errors first, then warnings, then notes about the run. */
const issueRank = (issue: CheckIssue) =>
  issue.severity === "error" ? 0 : issue.note === true ? 2 : 1;

const baseName = (path: string) => path.replaceAll("\\", "/").split("/").at(-1) ?? path;

const stemOf = (name: string) => {
  const dot = name.indexOf(".");
  return (dot <= 0 ? name : name.slice(0, dot)).toLowerCase();
};

/** A path's own folder and name: `/work/bracket/studies/copy.step` is `studies/copy.step`. */
const lastTwo = (path: string) => path.replaceAll("\\", "/").split("/").slice(-2).join("/");

const sentence = (text: string) => text.trim().replace(/[.\s]+$/, "");

/** "heat_treatment" as a person says it: "Heat treatment". */
function humanize(name: string): string {
  const words = name.replaceAll(/[_-]+/g, " ").trim().toLowerCase();
  return words === "" ? words : words[0]!.toUpperCase() + words.slice(1);
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : null;

/** A result file's check, or null when the file is not one (or not yet whole). */
export function parseCheckResult(
  path: string,
  contents: string,
  modifiedAt?: string,
): CheckResult | null {
  // A drawing check is Studio's own file, graded by Studio (`drawingCheck.ts`).
  if (isDrawingCheckPath(path)) return drawingCheckResult(path, contents, modifiedAt);
  let data: unknown;
  try {
    data = JSON.parse(contents);
  } catch {
    return null;
  }
  if (!isRecord(data) || !Array.isArray(data.findings)) return null;

  const issues = data.findings
    .flatMap((finding): CheckIssue[] => {
      if (!isRecord(finding)) return [];
      const severity = finding.severity;
      const summary = text(finding.summary) ?? text(finding.message);
      if ((severity !== "error" && severity !== "warning") || summary === null) return [];
      const detail = isRecord(finding.fix) ? text(finding.fix.summary) : text(finding.hint);
      const note = severity === "warning" && finding.code === RUN_NOTE;
      return [note ? { severity, summary, detail, note } : { severity, summary, detail }];
    })
    .toSorted((a, b) => issueRank(a) - issueRank(b));
  // What the check found on the part: a note about the run is neither a warning nor the verdict.
  const found = issues.filter((issue) => issue.note !== true);

  // text-to-cad 0.11's `result.json`, in its study's folder beside `result.glb`: the solved
  // document is its `path` (a model's document id, or the file), its numbers its `measurements`.
  const measurements = isRecord(data.measurements) ? data.measurements : null;
  const inFolder = isFolderAnswer(path) && measurements !== null;
  // A CAM plan's verdict is in its measurements: "Ready to cut · 5 min · 4 tools", or "2 to fix".
  const planVerdict =
    inFolder && folderResult(path)?.kind === "CAM plan" && isRecord(measurements.verdict)
      ? measurements.verdict
      : null;
  const cam = planVerdict !== null;
  const verdict = isRecord(data.verdict) ? data.verdict : planVerdict;
  const errors = found.filter((issue) => issue.severity === "error").length;
  const status: CheckStatus =
    verdict?.status === "fix" || (verdict === null && errors > 0)
      ? "fix"
      : found.length > 0
        ? "warnings"
        : "ready";

  // text-to-cad 0.10's `cad fea solve --json` names no generator: its study, and its picture at the
  // top. An agent saves it beside that picture, which stays its own when the files are renamed.
  const solved = isRecord(data.study) && text(data.glb) !== null;
  const picture = isRecord(data.files) ? text(data.files.glb) : null;
  const fea =
    !cam && (/\.fea\.json$/i.test(path) || data.generator === "cadgen fea" || solved || inFolder);
  const study = isRecord(data.study)
    ? data.study
    : isRecord(measurements?.study)
      ? measurements.study
      : null;
  const summary = isRecord(data.summary) ? data.summary : inFolder ? measurements : null;
  // What was solved, as the result names it: 0.11's `path`, earlier versions' `document`.
  const document = inFolder ? text(data.path) : text(data.document);
  const analysis = text(data.analysis) ?? text(study?.analysis);
  // An FEA study's check as the viewer's verdict names it ("Strength"), else its analysis's word.
  const named =
    Array.isArray(summary?.checks) && isRecord(summary.checks[0])
      ? text(summary.checks[0].label)
      : null;
  const safety = typeof summary?.safety_factor === "number" ? summary.safety_factor : null;
  const name = baseName(path);
  const namedPicture = path.replace(STUDY_NUMBERS, ".fea.glb");
  const folder = path
    .replaceAll("\\", "/")
    .slice(0, path.replaceAll("\\", "/").lastIndexOf("/") + 1);
  return {
    path,
    model: inFolder
      ? `${folder}result.glb`
      : solved
        ? baseName(text(data.glb) ?? "") === baseName(namedPicture)
          ? namedPicture
          : path.replace(STUDY_NUMBERS, ".glb")
        : fea && picture !== null
          ? `${folder}${baseName(picture)}`
          : path.replace(fea ? /\.json$/i : /\.result\.json$/i, ".glb"),
    part: baseName(document ?? name.slice(0, name.indexOf("."))),
    check: cam
      ? "CAM plan"
      : fea
        ? (named ?? ANALYSIS_WORDS[analysis ?? "static"] ?? humanize(analysis ?? "simulation"))
        : humanize(analysis ?? name.split(".").at(-3) ?? "Check"),
    status,
    headline:
      (verdict === null ? null : text(verdict.headline)) ??
      found[0]?.summary ??
      (fea && safety !== null
        ? `Holds the load, safety factor ${safety.toFixed(safety < 10 ? 1 : 0)}`
        : "Passed every check"),
    issues,
    ...(modifiedAt === undefined ? {} : { written: Date.parse(modifiedAt) / 1000 }),
    // A copy kept in a study folder (`studies/stopped-panel.step`), by the folder it is in: 0.11 names
    // it by its full path, so only its own folder and name are read.
    ...(classifyProjectFile(lastTwo(document ?? ""))?.kind === "Result"
      ? { onStudyCopy: true as const }
      : {}),
  };
}

/**
 * A project's models and boards, each part once: an exported STEP or mesh folds into its cadgen
 * model, a mesh into its STEP, and a STEP into its SolidCraft design, which opens in the part
 * editor and is pictured by its STEP.
 */
export function overviewParts(files: ReadonlyArray<ProjectFile>): ProjectFile[] {
  const parts = files.filter((file) => file.group === "CAD" || file.group === "Electronics");
  const key = (file: ProjectFile) => `${file.folder}/${stemOf(file.name)}`;
  // A cadgen 0.8 model is the part; a STEP of its name beside it is that model exported.
  const modelled = new Set(parts.filter((file) => file.document !== undefined).map(key));
  const steps = new Map(
    parts.filter((file) => file.kind === "Part").map((file) => [key(file), file]),
  );
  const designs = new Set(parts.filter((file) => file.kind === "Design").map(key));
  return parts.flatMap((file) => {
    if (file.document === undefined && modelled.has(key(file))) return [];
    if (file.kind === "Mesh" && steps.has(key(file))) return [];
    if (file.kind === "Part" && designs.has(key(file))) return [];
    if (file.kind === "Design") {
      const step = steps.get(key(file));
      return [step === undefined ? file : { ...file, picture: step.path }];
    }
    return [file];
  });
}

/**
 * The results about this part: those naming its file, or, naming none, its
 * stem. A design's checks run on its STEP, so a design takes those naming its stem.
 */
export function resultsFor(part: ProjectFile, results: ReadonlyArray<CheckResult>): CheckResult[] {
  const name = part.name.toLowerCase();
  const stem = stemOf(part.name);
  return results.filter((result) => {
    // A result of cadgen 0.8 names a model's document by its id.
    if (part.document !== undefined && result.part === part.document) return true;
    const named = result.part.toLowerCase();
    if (part.kind === "Design") return stemOf(named) === stem;
    // A model's checks run on the STEP exported from it, named after its script.
    if (part.document !== undefined && /\.(step|stp)$/.test(named)) return stemOf(named) === stem;
    return named === name || (!named.includes(".") && named === stem);
  });
}

/** The part a study on a copy is about: the one its name begins with, else the only model. */
function studyOwner(
  parts: ReadonlyArray<ProjectFile>,
  result: CheckResult,
): ProjectFile | undefined {
  const copy = stemOf(result.part);
  const named = parts
    .filter((part) => {
      const stem = stemOf(part.name);
      return copy.startsWith(stem) && /[._-]/.test(copy.charAt(stem.length));
    })
    .toSorted((a, b) => b.name.length - a.name.length)[0];
  if (named !== undefined) return named;
  const models = parts.filter((part) => part.document !== undefined);
  const candidates = models.length > 0 ? models : parts;
  return candidates.length === 1 ? candidates[0] : undefined;
}

/**
 * The results with each study on a copy (an agent's `studies/stopped-panel.step`) naming the part
 * it is about, so the part shows the check. A copy that could be of several parts stays as it is.
 */
export function claimStudies(
  parts: ReadonlyArray<ProjectFile>,
  results: ReadonlyArray<CheckResult>,
): CheckResult[] {
  return results.map((result) => {
    const owner = result.onStudyCopy === true ? studyOwner(parts, result) : undefined;
    return owner === undefined ? result : { ...result, part: owner.document ?? owner.name };
  });
}

/**
 * Whether the part changed since this check: its last build is later than the result. A result
 * whose file names no time, or a part the engine has not built, says nothing, so neither marks it.
 */
export function checkOutOfDate(
  result: Pick<CheckResult, "written">,
  part: Pick<ProjectFile, "version">,
): boolean {
  return (
    result.written !== undefined &&
    part.version !== undefined &&
    result.written < Number(part.version)
  );
}

/**
 * The results among `results` still about their part as it is: a check written before the model it
 * checked was last built is of a version since changed, so it neither passes nor fails the part.
 */
export function currentResults(
  parts: ReadonlyArray<ProjectFile>,
  results: ReadonlyArray<CheckResult>,
): CheckResult[] {
  return results.filter(
    (result) =>
      !parts.some((part) => checkOutOfDate(result, part) && resultsFor(part, [result]).length > 0),
  );
}

/**
 * A part's drawing sheets, anywhere in its folder: the engineering drawing's
 * PDF, `bracket_drawing.pdf`, as its script names it.
 */
export function drawingsFor(part: ProjectFile, paths: ReadonlyArray<string>): string[] {
  const stem = stemOf(part.name);
  return paths.filter((path) => {
    // Called for every part over every file, so most paths must stop here.
    if (!/\.pdf$/i.test(path)) return false;
    const name = baseName(path).toLowerCase();
    return (
      (/[._-]drawing\.pdf$/.test(name) && name.slice(0, -"_drawing.pdf".length) === stem) ||
      (/(?:^|[\\/])drawings[\\/]/i.test(path) && name === `${stem}.pdf`)
    );
  });
}

/** How many folders two folder paths share from the top. */
function sharedFolders(a: string, b: string): number {
  const left = a.split("/").filter(Boolean);
  const right = b.split("/").filter(Boolean);
  let count = 0;
  while (count < left.length && left[count] === right[count]) count += 1;
  return count;
}

/**
 * What was made from each part in one group of files, by the part's path: those whose names begin
 * with the part's own. Each file is one part's: the one whose name it begins with most of, then
 * the one in the folder nearest it, so `bracket_v2.nc` is Bracket v2's, not Bracket's.
 */
function namedFor(
  parts: ReadonlyArray<ProjectFile>,
  files: ReadonlyArray<ProjectFile>,
  group: ProjectFile["group"],
): Map<string, ProjectFile[]> {
  const made = new Map<string, ProjectFile[]>();
  for (const file of files) {
    if (file.group !== group) continue;
    // A 0.11 result is named for its folder (`studies/bracket-load/result.glb` is the bracket's).
    const name = (
      folderResult(file.path) === null ? file.name : (file.folder.split("/").at(-1) ?? "")
    ).toLowerCase();
    const owner = parts
      .filter((part) => {
        const stem = stemOf(part.name);
        return name === stem || (name.startsWith(stem) && /[._-]/.test(name.charAt(stem.length)));
      })
      .toSorted(
        (a, b) =>
          stemOf(b.name).length - stemOf(a.name).length ||
          sharedFolders(b.folder, file.folder) - sharedFolders(a.folder, file.folder),
      )[0];
    if (owner !== undefined) made.set(owner.path, [...(made.get(owner.path) ?? []), file]);
  }
  return made;
}

/**
 * What was made to manufacture each part, by the part's path: the CAM jobs, G-code, Gerbers and
 * the like whose names begin with the part's own (`l_bracket.nc`, `servo_power.gerbers.zip`).
 */
export const manufacturingFor = (
  parts: ReadonlyArray<ProjectFile>,
  files: ReadonlyArray<ProjectFile>,
) => namedFor(parts, files, "Manufacturing");

/** Each part's study files, by the part's path: those whose names begin with its own. */
export const studiesFor = (parts: ReadonlyArray<ProjectFile>, files: ReadonlyArray<ProjectFile>) =>
  namedFor(parts, files, "Analysis");

/** The worst status among the results, or null when none has run. */
export function worstStatus(results: ReadonlyArray<CheckResult>): CheckStatus | null {
  return results.reduce<CheckStatus | null>(
    (worst, result) =>
      worst === null || STATUS_RANK[result.status] > STATUS_RANK[worst] ? result.status : worst,
    null,
  );
}

/**
 * What "Propose a fix" writes into the composer: the issue, the fix the check
 * suggests, and the ask to propose and wait. A failed check never changes the
 * part on its own; the engineer says go. `part` is how the ask names the part,
 * a link to its file where the overview knows it; else its file name.
 */
export function proposeFixPrompt(
  result: CheckResult,
  issue: CheckIssue,
  part: string = result.part,
): string {
  const check = lowerName(result.check);
  const suggestion = issue.detail === null ? "" : ` The check adds: ${sentence(issue.detail)}.`;
  return (
    `The ${check} check on ${part} found: ${sentence(issue.summary)}.${suggestion} ` +
    `Propose a fix: ask me with the change you recommend first and what you expect it to give, and wait for my pick before changing the part.`
  );
}
