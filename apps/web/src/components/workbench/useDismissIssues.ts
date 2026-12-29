import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { type EnvironmentId, STUDIO_DISMISSED_ISSUES_FILE } from "@t3tools/contracts";

import { projectEnvironment } from "~/state/projects";
import { useAtomCommand } from "~/state/use-atom-command";
import { useAtomQueryRunner } from "~/state/use-atom-query-runner";
import { toastManager } from "../ui/toast";
import type { CheckIssue, CheckResult } from "./checkResults";
import { dismissalsFile, readDismissals, withDismissed } from "./dismissedIssues";
import { refreshDismissals } from "./useProjectChecks";

/** One change at a time: each reads the file the one before it wrote. */
let last: Promise<void> = Promise.resolve();

/** Dismisses findings of a folder's checks, or opens them again, in the file the folder keeps. */
export function useDismissIssues(environmentId: EnvironmentId) {
  const read = useAtomQueryRunner(projectEnvironment.readFile, {
    reportFailure: false,
    refresh: true,
  });
  const write = useAtomCommand(projectEnvironment.writeFile, { reportFailure: false });
  return (
    root: string,
    findings: ReadonlyArray<{ readonly result: CheckResult; readonly issue: CheckIssue }>,
    dismiss: boolean,
  ) => {
    const change = async () => {
      const file = { cwd: root, relativePath: STUDIO_DISMISSED_ISSUES_FILE };
      const held = await read({ environmentId, input: { ...file, allowMissing: true } });
      const written =
        held._tag === "Failure"
          ? held
          : await write({
              environmentId,
              input: {
                ...file,
                contents: dismissalsFile(
                  withDismissed(
                    readDismissals(held.value.contents, held.value.modifiedAt),
                    findings,
                    dismiss,
                    new Date(),
                  ),
                ),
              },
            });
      if (written._tag === "Success") return refreshDismissals(environmentId, root);
      const failure = squashAtomCommandFailure(written);
      toastManager.add({
        type: "error",
        title: dismiss ? "Could not dismiss the issue" : "Could not restore the issue",
        description: failure instanceof Error ? failure.message : undefined,
      });
    };
    last = last.then(change, change);
    return last;
  };
}
