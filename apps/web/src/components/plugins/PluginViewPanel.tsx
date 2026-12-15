import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useState } from "react";

import type { PluginAppSurface } from "~/rightPanelStore";
import { TitleBlock } from "../workbench/TitleBlock";
import { pluginFileHandlers } from "@t3tools/client-runtime/state/plugins";
import { useSimpleView } from "../workbench/simpleView";
import {
  PartEditor,
  PartEditorBar,
  usePartEditable,
  usePartScript,
} from "../workbench/solidcraft/PartEditor";
import { useOpenInWorkbench, useSwapViewForDocument } from "../workbench/useOpenInWorkbench";
import { pluginEnvironment } from "~/state/plugins";
import { useEnvironmentQuery } from "~/state/query";
import { pluginViewKey } from "../workbench/viewerEditState";
import { viewerFocusPlace } from "../workbench/references/viewerFocus";
import { PluginViewFrame } from "./PluginViewFrame";

const isAbsolute = (path: string) => path.startsWith("/") || /^[A-Za-z]:[\\/]/.test(path);

/**
 * A plugin view as a right-panel tab, running against the thread's plugin servers. In a new
 * thread, which the server has no record of until its first message, a file is named by its
 * absolute path in the project (`draftWorkspaceRoot`), or by that project's folder when it opens
 * no file, and the view keeps what it opened with once the thread is sent, so it is not opened again.
 */
export default function PluginViewPanel(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly surface: PluginAppSurface;
  readonly draftWorkspaceRoot?: string | undefined;
  readonly onSendMessage?: ((text: string) => Promise<void>) | undefined;
  /** Whether the view is the tab in front beside its chat (Studio keeps others mounted behind it). */
  readonly front?: boolean;
  readonly onAddContext?: ((content: ReadonlyArray<unknown>) => void) | undefined;
  /** The thread's folder and its latest file changes, for the title block's checks. */
  readonly workspaceRoot?: string | undefined;
  readonly workspaceMutationId?: string | null | undefined;
}) {
  const { surface, draftWorkspaceRoot } = props;
  const named =
    surface.file === undefined || draftWorkspaceRoot === undefined || isAbsolute(surface.file)
      ? surface.file
      : `${draftWorkspaceRoot.replace(/[\\/]+$/, "")}/${surface.file}`;
  const [opened, setOpened] = useState<{
    readonly id: string;
    readonly file: string | undefined;
    readonly workspace: string | undefined;
  } | null>(null);
  if (opened?.id !== surface.id) {
    setOpened({ id: surface.id, file: named, workspace: draftWorkspaceRoot });
  }
  const file = opened?.id === surface.id ? opened.file : named;
  // A view that opens no file (a model by its document id) names a new thread's project instead.
  const workspace = opened?.id === surface.id ? opened.workspace : draftWorkspaceRoot;
  // A file the view asks for (a CAD view's Open Part) opens beside the thread in a tab of its own,
  // and what the view says of its part is kept by this tab, for Studio's bar (`StudioPanelBar`).
  const threadRef = scopeThreadRef(props.environmentId, props.threadId);
  const openInWorkbench = useOpenInWorkbench(threadRef);
  const swapViewForDocument = useSwapViewForDocument(threadRef);
  // A part with a script beside it opens in the part editor (SolidCraft's) in place of the CAD
  // view's edit mode; the AI layout keeps the CAD view, and either way is one press from the other.
  const plugins = useEnvironmentQuery(
    pluginEnvironment.list({ environmentId: props.environmentId, input: {} }),
  ).data?.plugins;
  const cadPluginId =
    plugins === undefined ? undefined : pluginFileHandlers(plugins, "part.step")[0]?.pluginId;
  const simple = useSimpleView();
  const script = usePartScript({
    environmentId: props.environmentId,
    file,
    source: surface.arguments.source,
    folder: workspace ?? props.workspaceRoot,
    mutationId: props.workspaceMutationId,
  });
  const editable = usePartEditable(
    props.environmentId,
    props.threadId,
    !simple && script !== undefined && surface.pluginId === cadPluginId ? script : null,
  );
  const [inViewer, setInViewer] = useState(false);
  if (editable === true && !inViewer && script !== undefined) {
    return (
      <>
        <TitleBlock
          environmentId={props.environmentId}
          threadId={props.threadId}
          pluginId={surface.pluginId}
          cwd={props.workspaceRoot}
          mutationId={props.workspaceMutationId}
        />
        <PartEditor
          key={surface.id}
          environmentId={props.environmentId}
          threadId={props.threadId}
          file={script}
          front={props.front ?? true}
          onAddContext={props.onAddContext}
          onShowViewer={() => setInViewer(true)}
        />
      </>
    );
  }
  return (
    <>
      <TitleBlock
        environmentId={props.environmentId}
        threadId={props.threadId}
        pluginId={surface.pluginId}
        cwd={props.workspaceRoot}
        mutationId={props.workspaceMutationId}
      />
      {editable === true ? (
        <PartEditorBar switchLabel="Back to the part editor" onSwitch={() => setInViewer(false)} />
      ) : null}
      <PluginViewFrame
        key={surface.id}
        target={{
          environmentId: props.environmentId,
          threadId: props.threadId,
          pluginId: surface.pluginId,
          server: surface.server,
          tool: surface.tool,
          title: surface.title,
          resourceUri: surface.resourceUri,
          arguments: surface.arguments,
          ...(file === undefined ? {} : { file }),
          ...(workspace === undefined ? {} : { workspace }),
        }}
        onSendMessage={props.onSendMessage}
        onAddContext={props.onAddContext}
        onOpenFile={(path, options) =>
          options?.replace === true ? swapViewForDocument(surface.id, path) : openInWorkbench(path)
        }
        editStateKey={pluginViewKey(threadRef, surface.id)}
        focusPlace={viewerFocusPlace(threadRef, surface)}
        front={props.front ?? true}
      />
    </>
  );
}
