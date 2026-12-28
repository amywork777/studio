import { isDocumentId } from "@t3tools/client-runtime/state/pluginFollow";

import type { CheckIssue, CheckResult } from "./checkResults";
import { SOLIDCRAFT_DESIGN } from "./partNames";
import type { ProjectModel } from "./projectModels";

/** Why an issue is not among the open ones: its result was archived, its part is gone, or the person dismissed it. */
export type AsideReason = "archived" | "gone" | "dismissed";

export const ASIDE_LABELS: Record<AsideReason, string> = {
  archived: "Archived",
  gone: "Part not in the project",
  dismissed: "Dismissed",
};

const ARCHIVE_FOLDER = /^_?archive[ds]?$/i;

/** Whether a file was put away, in an archive folder at any depth: `studies/archive/tip-load/result.json`. */
export const isArchivedPath = (path: string) =>
  path
    .split(/[\\/]/)
    .slice(0, -1)
    .some((segment) => ARCHIVE_FOLDER.test(segment));

/** The project's folders as read; `models` is null until the CAD service has listed them. */
export interface PartSources {
  readonly paths: ReadonlyArray<string> | null;
  readonly models: ReadonlyArray<ProjectModel> | null;
}

const baseName = (path: string) => (path.split(/[\\/]/).at(-1) ?? path).toLowerCase();
const stemOf = (name: string) => name.replace(/\.[^.]+$/, "");
const makesPart = (path: string) => /\.py$/i.test(path) || SOLIDCRAFT_DESIGN.test(path);

/**
 * Whether the part a result names was renamed or removed. False wherever that is not certain: a
 * folder still being read, or a result that names no file (its `part` is then its own stem).
 */
export function partGone(part: string, folders: ReadonlyArray<PartSources>): boolean {
  if (folders.some((folder) => folder.paths === null || folder.models === null)) return false;
  const paths = folders.flatMap((folder) => folder.paths ?? []).filter((p) => !isArchivedPath(p));
  const models = folders.flatMap((folder) => folder.models ?? []);
  if (isDocumentId(part)) {
    // With scripts but no models at all, the CAD service is off or has built none of them.
    if (models.length === 0 && paths.some(makesPart)) return false;
    return !models.some((model) => model.id === part);
  }
  if (!part.includes(".")) return false;
  const name = baseName(part);
  const stem = stemOf(name);
  return (
    !paths.some((path) => {
      const file = baseName(path);
      // A STEP is exported from the script or design of its name, and may not be kept.
      return file === name || (makesPart(path) && stemOf(file) === stem);
    }) && !models.some((model) => model.name.toLowerCase() === stem)
  );
}

/**
 * An issue as its dismissal remembers it: this finding of this run. A later run of the check that
 * finds it again is news, and shows.
 */
export const issueKey = (
  root: string,
  result: Pick<CheckResult, "path" | "written">,
  issue: Pick<CheckIssue, "severity" | "summary" | "detail">,
) =>
  JSON.stringify([
    root,
    result.path,
    result.written ?? null,
    issue.severity,
    issue.summary,
    issue.detail,
  ]);
