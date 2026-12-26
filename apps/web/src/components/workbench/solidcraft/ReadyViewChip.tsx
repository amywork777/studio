import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { X } from "lucide-react";
import { useRightPanelStore } from "~/rightPanelStore";
import { Button } from "../../ui/button";
import { readyViewName, useReadyView } from "./readyView";

export function ReadyViewChip({ thread, held }: { thread: ScopedThreadRef; held: boolean }) {
  const threadKey = scopedThreadKey(thread);
  const surface = useReadyView((state) => state.byThread[threadKey]);
  const drop = useReadyView((state) => state.drop);
  if (!surface) return null;
  return (
    <div role="status" className="flex min-w-0 items-center gap-1 text-muted-foreground text-xs">
      <span className="truncate">{readyViewName(surface)} is ready</span>
      <Button
        size="xs"
        variant="secondary"
        disabled={held}
        title={held ? "Finish or cancel the command first" : undefined}
        onClick={() => {
          const panels = useRightPanelStore.getState();
          drop(threadKey);
          panels.openProactive(thread, surface, panels.getUserActionRevision(thread));
        }}
      >
        Show
      </Button>
      <Button
        size="icon-xs"
        variant="ghost-muted"
        aria-label="Dismiss"
        onClick={() => drop(threadKey)}
      >
        <X />
      </Button>
    </div>
  );
}
