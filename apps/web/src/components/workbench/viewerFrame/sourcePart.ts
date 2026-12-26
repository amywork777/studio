import type { EnvironmentId } from "@t3tools/contracts";

import { projectEnvironment } from "~/state/projects";
import { useEnvironmentQuery } from "~/state/query";
import { parseCheckResult } from "../checkResults";

const fileName = (path: string) => path.split(/[\\/]/).at(-1) ?? path;
const stem = (path: string) =>
  fileName(path)
    .replace(/\.[^.]+$/, "")
    .toLowerCase();

/** The file relative to its folder, or null when it is somewhere else. */
export function within(root: string, file: string): string | null {
  const path = file.replaceAll("\\", "/");
  const folder = `${root.replaceAll("\\", "/").replace(/\/+$/, "")}/`;
  if (path.startsWith(folder)) return path.slice(folder.length);
  return path.startsWith("/") || /^[A-Za-z]:\//.test(path) ? null : path;
}

/**
 * The part a file shows: the one its result names, else the part of the same name. Null when
 * neither is in the folder or two could be meant, so nothing opens a part by a guess.
 */
export function sourcePart(
  file: string,
  named: string | null,
  paths: ReadonlyArray<string>,
): string | null {
  const wanted = named === null ? stem(file) : fileName(named).toLowerCase();
  const parts = paths.filter(
    (path) =>
      path !== file &&
      /\.(step|stp)$/i.test(path) &&
      (named === null ? stem(path) : fileName(path).toLowerCase()) === wanted,
  );
  return parts.length === 1 ? parts[0]! : null;
}

/**
 * Whether a file opens on the viewer's own part screen, which has its toolbar: a part script, or the
 * STEP one writes beside itself. Null while the folder's files are not known.
 */
export function hasScript(file: string, paths: ReadonlyArray<string> | undefined): boolean | null {
  if (/\.py$/i.test(file)) return true;
  if (!/\.(step|stp|xbf)$/i.test(file)) return false;
  return paths === undefined ? null : paths.includes(file.replace(/\.[^.]+$/, ".py"));
}

export function useHasScript(
  environmentId: EnvironmentId,
  cwd: string | undefined,
  file: string | undefined,
): boolean | null {
  const path = cwd === undefined || file === undefined ? null : within(cwd, file);
  const listing = useEnvironmentQuery(
    cwd === undefined || path === null
      ? null
      : projectEnvironment.listEntries({ environmentId, input: { cwd } }),
  );
  return path === null
    ? false
    : hasScript(
        path,
        listing.data?.entries.map((entry) => entry.path),
      );
}

export function useSourcePart(
  environmentId: EnvironmentId,
  cwd: string | undefined,
  file: string | undefined,
): string | null {
  const path = cwd === undefined || file === undefined ? null : within(cwd, file);
  const listing = useEnvironmentQuery(
    cwd === undefined || path === null
      ? null
      : projectEnvironment.listEntries({ environmentId, input: { cwd } }),
  );
  const paths = (listing.data?.entries ?? [])
    .filter((entry) => entry.kind === "file" && entry.ignored !== true)
    .map((entry) => entry.path);
  const answer = path !== null && /\.glb$/i.test(path) ? path.replace(/\.glb$/i, ".json") : null;
  const hasAnswer = answer !== null && paths.includes(answer);
  const result = useEnvironmentQuery(
    cwd !== undefined && hasAnswer
      ? projectEnvironment.readFile({ environmentId, input: { cwd, relativePath: answer } })
      : null,
  );
  if (path === null) return null;
  if (!hasAnswer) return sourcePart(path, null, paths);
  const contents = result.data?.contents;
  const check = contents === undefined ? null : parseCheckResult(answer, contents);
  return check === null ? null : sourcePart(path, check.part, paths);
}
