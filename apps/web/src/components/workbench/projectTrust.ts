import type { EnvironmentId, ProjectId, StudioProjectTrustAnswer } from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";

import { useEnvironmentQuery } from "~/state/query";
import { studioProjectsEnvironment } from "~/state/studioProjects";
import { useAtomCommand } from "~/state/use-atom-command";
import { folderProject, useEnvironmentFolders } from "./useProjectFolders";
import { useStudioProjectAt } from "./useStudioProjects";

/**
 * Whether Studio may run a project's part scripts before the person opens them: `trusted`; `ask`
 * while nobody has said; `restricted` once they said no; `reading` until the server answers; and
 * `unknown` where it can't be told. Only `trusted` runs anything.
 */
export type ProjectTrust = "trusted" | "ask" | "restricted" | "reading" | "unknown";

/** A project is trusted only when every one of its folders is; a no to any of them is a no. */
export function trustOf(
  projectIds: ReadonlyArray<ProjectId | null>,
  answers: Readonly<Record<string, StudioProjectTrustAnswer>>,
): Exclude<ProjectTrust, "reading"> {
  if (projectIds.length === 0 || projectIds.includes(null)) return "unknown";
  const given = projectIds.map((id) => answers[id!]);
  if (given.includes("restricted")) return "restricted";
  return given.every((answer) => answer === "trusted") ? "trusted" : "ask";
}

/** The trust of these projects of one environment, and how to answer (null where it isn't allowed). */
export function useTrustOf(
  environmentId: EnvironmentId,
  projectIds: ReadonlyArray<ProjectId | null>,
): {
  readonly trust: ProjectTrust;
  readonly answer: ((answer: StudioProjectTrustAnswer) => void) | null;
} {
  const known = projectIds.filter((id) => id !== null);
  const [first, ...rest] = known;
  const query = useEnvironmentQuery(
    first === undefined
      ? null
      : studioProjectsEnvironment.trust({ environmentId, input: { projectIds: known } }),
  );
  const send = useAtomCommand(studioProjectsEnvironment.answerTrust, { reportFailure: true });
  const allowed = useAtomValue(studioProjectsEnvironment.answerTrust.permissionAtom(environmentId));
  const trust =
    first !== undefined && query.data === null
      ? query.error === null
        ? "reading"
        : "unknown"
      : trustOf(projectIds, query.data?.answers ?? {});
  return {
    trust,
    answer:
      !allowed || first === undefined || trust === "reading" || trust === "unknown"
        ? null
        : (answer) => void send({ environmentId, input: { projectIds: [first, ...rest], answer } }),
  };
}

/** The trust of the Studio project the folder `cwd` is in: all its folders, or that one alone. */
export function useProjectTrust(environmentId: EnvironmentId, cwd: string | null) {
  const studio = useStudioProjectAt(environmentId, cwd);
  const knownFolders = useEnvironmentFolders(environmentId);
  const folders = studio?.project.folders ?? (cwd === null ? [] : [cwd]);
  return useTrustOf(
    environmentId,
    folders.map((folder) => folderProject(knownFolders, folder)?.id ?? null),
  );
}
