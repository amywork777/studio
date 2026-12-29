import type { ScopedThreadRef } from "@t3tools/contracts";
import { useEffect } from "react";

import type { ComposerHandleRef } from "~/composerHandleContext";
import { selectActiveRightPanelSurface, useRightPanelStore } from "~/rightPanelStore";
import { ImportDialogHost } from "./ImportDialog";
import { FindButton } from "./FindButton";
import { CadToolsButton } from "./CadToolsButton";
import { EditorModeControl } from "./EditorModeControl";
import { useEditorWindow } from "./editorMode";
import { useOpenWorkspaceStore } from "./openWorkspace";
import { usePanelTabShortcuts } from "./panelTabShortcuts";
import { handToChat } from "./handToChat";
import { surfaceFile } from "./sameFile";
import { setSimpleView, simpleViewToggle, useSimpleView } from "./simpleView";
import { StudioNew } from "./StudioNew";
import { StudioTour } from "./StudioTour";
import { studyMeshKind } from "./partContext";
import { partName } from "./partNames";
import { useLeadPart } from "./useLeadPart";
import { useAddPart } from "./useNewPart";
import { usePartContext } from "./usePartContext";
import { useStudioProjectAt } from "./useStudioProjects";
import { frontViewBusy, pluginViewKey, useViewerEditState } from "./viewerEditState";

/**
 * The part in front of the workspace panel, as the CAD viewer shows it (it may have moved on from
 * the file it opened), else as the view the agent opened names it; null over the Overview, a
 * document, or anything that is not a CAD view. With it, how the project's parts are made, from
 * its setup, which Manufacture leads with. Jobs fall back from it to other parts (`usePartForJobs`).
 */
function usePartInFront(
  threadRef: ScopedThreadRef,
  folder: string | null,
): {
  readonly part: { readonly path: string; readonly kind: string; readonly name?: string } | null;
  readonly process: string | undefined;
  /** What the viewer in front says of its part (`usePartContext`), when it has said. */
  readonly shown: ReturnType<typeof usePartContext>;
} {
  const frontKind = useRightPanelStore(
    (store) => selectActiveRightPanelSurface(store.byThreadKey, threadRef)?.kind ?? null,
  );
  // A view the agent opened names its file only in its id (`surfaceFile`).
  const frontFile = useRightPanelStore((store) => {
    const surface = selectActiveRightPanelSurface(store.byThreadKey, threadRef);
    return surface?.kind === "plugin-app" ? surfaceFile(surface) : null;
  });
  const shown = usePartContext(threadRef, folder);
  const process = useStudioProjectAt(threadRef.environmentId, folder)?.project.brief.process;
  const shownPath = shown?.part.path ?? null;
  const shownKind = shown?.part.kind ?? null;
  const shownName = shown?.part.name ?? null;
  const part =
    frontKind !== "plugin-app"
      ? null
      : shownPath !== null && shownKind !== null
        ? { path: shownPath, kind: shownKind, ...(shownName === null ? {} : { name: shownName }) }
        : frontFile === null
          ? null
          : {
              path: frontFile,
              kind: studyMeshKind(frontFile, folder) ?? partName(frontFile)?.kind ?? "Part",
            };
  return { part, process, shown };
}

/** How a job's part was chosen: on screen, the last one on screen, or the project's lead part. */
type JobPartFrom = "front" | "last" | "lead";

/**
 * The part a job is for, the Toolbox's and ⌘K's: the part in front (`usePartInFront`), else the
 * part last on screen, else the project's lead part, so over a report, a drawing or the Overview
 * the project's jobs are still there.
 */
export function usePartForJobs(
  threadRef: ScopedThreadRef,
  folder: string | null,
  mutationId: string | null,
): {
  readonly part: { readonly path: string; readonly kind: string; readonly name?: string } | null;
  readonly process: string | undefined;
  /** Which of those `part` is; null with no part. */
  readonly from: JobPartFrom | null;
} {
  const { part: front, process, shown } = usePartInFront(threadRef, folder);
  const lead = useLeadPart(threadRef.environmentId, folder, mutationId);
  const part =
    front ??
    (shown !== null
      ? shown.part
      : lead === null
        ? null
        : { path: lead.file.path, kind: lead.file.kind, name: lead.file.title });
  const from = front !== null ? "front" : shown !== null ? "last" : lead !== null ? "lead" : null;
  return { part, process, from };
}

/**
 * The workspace panel's toolbar, at the right end of its tab row: the CAD tools' size (`EditorModeControl`) and
 * Hide or Show CAD tools where the viewer in front has them (`CadToolsButton`, the one way between them), then Find (⌘K). New and
 * Import are the + after the tabs (`NewTabButton`); New's dialog and Import's stay here. ⌘K's and the Toolbox's jobs are
 * for the same part (`usePartForJobs`).
 */
export function StudioPanelBar(props: {
  readonly folder: string | null;
  readonly composerRef: ComposerHandleRef | null;
  readonly threadRef: ScopedThreadRef;
  /** The thread's workspace changes: a part the agent just made can be opened. */
  readonly mutationId: string | null;
  /** The agent is working, or a question waits: the tour holds off (`StudioTour`). */
  readonly chatBusy: boolean;
}) {
  const { folder, threadRef } = props;
  usePanelTabShortcuts(threadRef);
  // Hide CAD tools, by what the CAD view in front says of its part (`viewerEditState.ts`): shown
  // where it has CAD tools to hide, held while a command or sketch is open in it.
  const frontView = useRightPanelStore((store) => {
    const surface = selectActiveRightPanelSurface(store.byThreadKey, threadRef);
    return surface?.kind === "plugin-app" ? pluginViewKey(threadRef, surface.id) : null;
  });
  const simpleView = useSimpleView();
  const toggle = useViewerEditState((store) =>
    simpleViewToggle(frontView === null ? undefined : store.byView[frontView]),
  );
  useEditorWindow(frontView !== null, !simpleView);
  // ⌘K's part, the Toolbox's too.
  const { part: subject, process } = usePartForJobs(threadRef, folder, props.mutationId);
  const addPart = useAddPart(threadRef, folder);
  // Import's dialogs (the scan, the picker's results); its menu items are under the + after the tabs.
  const importHost = <ImportDialogHost environmentId={threadRef.environmentId} />;

  // ⌘K finds jobs for the same part, from over everything (`StudioQuickFind`).
  const setWorkspace = useOpenWorkspaceStore((store) => store.setWorkspace);
  const subjectPath = subject?.path ?? null;
  const subjectKind = subject?.kind ?? null;
  const subjectName = subject?.name ?? null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers this workspace with the open-workspace store for ⌘K while mounted, cleared on unmount
  useEffect(() => {
    if (folder === null) return;
    setWorkspace({
      threadRef,
      folder,
      part:
        subjectPath === null || subjectKind === null
          ? null
          : {
              path: subjectPath,
              kind: subjectKind,
              ...(subjectName === null ? {} : { name: subjectName }),
            },
      process,
    });
    return () => setWorkspace(null);
  }, [folder, process, setWorkspace, subjectKind, subjectName, subjectPath, threadRef]);

  return (
    <div className="flex items-center gap-2" data-studio-toolbar="">
      <StudioTour chatBusy={props.chatBusy} />
      {/* Hide CAD tools, then Find; New and Import are the + after the tabs. */}
      {/* By the view in front and not by its part: Full's way back stays while a part opens. */}
      {frontView === null || simpleView ? null : <EditorModeControl />}
      {toggle === "hidden" ? null : (
        <>
          <CadToolsButton
            shown={!simpleView}
            held={toggle === "held"}
            onChange={(shown) => {
              // As the store has it at the press: a command opened since holds the layout.
              if (frontViewBusy(useViewerEditState.getState().byView, frontView)) return;
              setSimpleView(!shown);
            }}
          />
        </>
      )}
      {importHost}
      <FindButton />
      {props.composerRef === null || folder === null || addPart === null ? null : (
        <StudioNew
          hideButton
          environmentId={threadRef.environmentId}
          cwd={folder}
          onCreate={(job) => {
            if (props.composerRef !== null) handToChat(props.composerRef, job.prompt);
            // The job goes to this chat: the Overview steps back beside it, so the work shows.
            useRightPanelStore.getState().setMaximized(threadRef, false);
          }}
          onNewPart={addPart}
        />
      )}
    </div>
  );
}
