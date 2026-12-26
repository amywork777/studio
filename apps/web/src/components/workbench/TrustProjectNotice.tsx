import type { StudioProjectTrustAnswer } from "@t3tools/contracts";

import { Button } from "../ui/button";

/**
 * On the Overview of a project that came from elsewhere, until it is answered: whether Studio may
 * run its parts' scripts before they are opened. The answer is kept, and changed later from the
 * project's ··· menu or its settings.
 */
export function TrustProjectNotice(props: {
  readonly onAnswer: (answer: StudioProjectTrustAnswer) => void;
}) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-muted/40 p-3"
    >
      <span className="flex min-w-0 flex-1 basis-72 flex-col">
        <span className="text-sm font-medium text-foreground">Do you trust this project?</span>
        <span className="text-xs text-muted-foreground">
          Its parts are scripts, which can run anything on your computer. For now, one runs only
          when you open its part. If you trust the project, Studio runs them ahead so parts open
          faster.
        </span>
      </span>
      <Button size="sm" onClick={() => props.onAnswer("trusted")}>
        Trust this project
      </Button>
      <Button variant="ghost" size="sm" onClick={() => props.onAnswer("restricted")}>
        Don’t trust
      </Button>
    </div>
  );
}
