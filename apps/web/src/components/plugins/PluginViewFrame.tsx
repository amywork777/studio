import { snapshotCache } from "../workbench/solidcraft/nativeSnapshotCache";
import { NativeRuntimeSlot } from "../workbench/solidcraft/NativeRuntimeSlot";
import { OpeningPart } from "../workbench/solidcraft/OpeningPart";
import { registerNativeEditFlush } from "../workbench/solidcraft/agentContext";
import { failureReason } from "../workbench/solidcraft/failureReason";
import {
  nativeFailure,
  retryNative,
  subscribeNativeHost,
} from "../workbench/solidcraft/nativeHostStore";
import { useSolidCraft } from "../workbench/solidcraft/useSolidCraft";
import { useScriptPart } from "../workbench/solidcraft/useScriptPart";
import type { ScriptPart } from "../workbench/solidcraft/scriptPart";
import { viewFailure, viewFailureRequest } from "../workbench/cadToolsCause";
import { partLabel } from "../workbench/partNames";
import { hasEngineeringSurfaces, isEngineeringInterface } from "../workbench/studioInterface";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  PluginOperationError,
  type EnvironmentId,
  type PluginViewDocument,
  type ThreadId,
} from "@t3tools/contracts";
import {
  makeMcpAppHost,
  McpAppHostRefusal,
  mcpAppStyleVariables,
  mcpResourceBytes,
  type McpAppCallToolResult,
  type McpAppHost,
  type McpAppHostContext,
} from "@t3tools/client-runtime/mcp-apps";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { readMcpAppCsp } from "@t3tools/shared/mcpApp";
import * as Schema from "effect/Schema";
import { useStableCallback } from "~/hooks/useStableCallback";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import { APP_BASE_NAME, APP_VERSION } from "~/branding";
import { requestConfirmDialog } from "~/confirmDialog";
import { isElectron } from "~/env";
import { useHtmlRenderTheme } from "~/hooks/useHtmlRenderTheme";
import { observeResize } from "~/lib/observeResize";
import { useEnvironment } from "~/state/environments";
import { pluginEnvironment } from "~/state/plugins";
import { useAtomCommand } from "~/state/use-atom-command";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { reportPluginViewCall } from "./pluginViewCalls";
import {
  PLUGIN_VIEW_SRCDOC_SANDBOX,
  PLUGIN_VIEW_STAGED_SANDBOX,
  readPluginViewsBridge,
  srcdocPluginViewHtml,
  stagedPluginViewHtml,
  stagedPluginViewOrigin,
} from "./pluginViewHost";
import { setSimpleView, useSimpleView, viewerEditLayout } from "../workbench/simpleView";
import { sendsWithoutAsking } from "./sendWithoutAsking";
import {
  frontViewBusy,
  heardBuilds,
  useViewerEditState,
  type ViewerEditState,
} from "../workbench/viewerEditState";
import { modelsChanged } from "../workbench/useFolderModels";
import {
  takeViewerFocus,
  useViewerFocus,
  type ViewerFocusPlace,
} from "../workbench/references/viewerFocus";
import { useViewerSelect, useViewerSelectStore } from "../workbench/references/viewerSelect";
import { useViewerWorking } from "../workbench/references/viewerWorking";
import { useOpenChatFile } from "../workbench/useOpenInWorkbench";
import { useViewerControls } from "../workbench/viewerControls";
import { ViewerFrameControls } from "../workbench/viewerFrame/ViewerFrameControls";
import { withViewerFrame } from "../workbench/viewerFrame/viewerFrame";
import { nativeScope } from "../workbench/solidcraft/nativeScope";

/** What opens one plugin view: the tool whose result is the view, and where it runs. */

export interface PluginViewTarget {
  readonly environmentId: EnvironmentId;
  /** The thread whose server process the view talks to; null for an environment-wide view. */
  readonly threadId: ThreadId | null;
  readonly pluginId: string;
  readonly server: string;
  readonly tool: string;
  readonly title: string;
  readonly resourceUri: string;
  readonly arguments: Record<string, unknown>;
  /** Workspace-relative file the view opens. */
  readonly file?: string;
  /** A new thread's project folder, which the server cannot look up until the thread is sent. */
  readonly workspace?: string;
}

/** Largest file a view may hand the user through `ui/download-file`. */
const MAX_DOWNLOAD_BYTES = 25 * 1024 * 1024;

const refusal = (result: {
  readonly cause: Parameters<typeof squashAtomCommandFailure>[0]["cause"];
}) => {
  const error = squashAtomCommandFailure(result);
  return new McpAppHostRefusal({
    message:
      error instanceof Error && error.message.trim() !== "" ? error.message : "Request failed.",
  });
};

const isPluginOperationError = Schema.is(PluginOperationError);

/**
 * A tool call that ran out of time, answered as the plugin's own error rather than a refusal: the
 * host carries the view's calls, its server was only slow, so the view says that and keeps calling.
 */
const timedOut = (result: {
  readonly cause: Parameters<typeof squashAtomCommandFailure>[0]["cause"];
}): McpAppCallToolResult | null => {
  const error = squashAtomCommandFailure(result);
  return isPluginOperationError(error) && error.reason === "timed_out"
    ? { isError: true, content: [{ type: "text", text: error.message }] }
    : null;
};

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

type Loaded =
  | { readonly _tag: "loading" }
  | { readonly _tag: "error"; readonly message: string }
  | { readonly _tag: "ready"; readonly document: PluginViewDocument };

/**
 * On desktop the view's document gets its own `mcp-app://` origin so workers and storage work; in
 * a browser it runs in an opaque-origin `srcdoc` frame.
 */
export interface PluginViewFrameProps {
  readonly target: PluginViewTarget;
  readonly scriptPart?: ScriptPart | undefined;
  readonly nativeEditor?: boolean;
  readonly nativeLease?: number;
  /** How SolidCraft is laid out, once it has its place on the page. */
  readonly nativePresentation?: "narrow" | "full" | undefined;
  /** The native editor itself did not open. */
  readonly onUnavailable?: (reason: string) => void;
  readonly contextTarget?: PluginViewTarget | undefined;
  /** Sends text to the thread as the user, after the user approves it. */
  readonly onSendMessage?: ((text: string) => Promise<void>) | undefined;
  /**
   * Takes what the view adds to the chat (`ui/update-model-context`, the CAD
   * viewer's "Add to chat") into the composer; without it the view is told no.
   */
  readonly onAddContext?: ((content: ReadonlyArray<unknown>) => void) | undefined;
  /** Opens a file beside the thread in a view of its own (a CAD view's Open Part); without it the view is told no. */
  readonly onOpenFile?:
    | ((path: string, options?: { readonly replace?: boolean }) => void)
    | undefined;
  /**
   * Where Studio's bar finds what this CAD view says of its part, for Simple view
   * (`workbench/viewerEditState.ts`); without it the view is not asked.
   */
  readonly editStateKey?: string | undefined;
  /**
   * Where Studio's references ask this CAD view to show a part's feature (its chat and its tab's
   * file, `workbench/references/viewerFocus.ts`); without it the view is asked nothing.
   */
  readonly focusPlace?: ViewerFocusPlace | null | undefined;
  /** Studio: the part this file was made from, which the mode row over it opens. */
  readonly sourcePart?: string | null | undefined;
  readonly projectFolder?: string | undefined;
  /** Studio: whether this view is the tab in front beside its chat (a kept one behind is not). */
  readonly front?: boolean | undefined;
}
export function PluginViewFrame(props: PluginViewFrameProps) {
  const { target } = props;
  const contextTarget = props.contextTarget ?? target;
  const theme = useHtmlRenderTheme();
  const boxRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [loaded, setLoaded] = useState<Loaded>({ _tag: "loading" });
  const [generation, setGeneration] = useState(0);
  // Desktop: the staged URL; browser: the srcdoc. One of them, once ready.
  const [frame, setFrame] = useState<
    { readonly src: string; readonly origin: string } | { readonly srcdoc: string } | null
  >(null);
  const [closed, setClosed] = useState(false);

  const openView = useAtomCommand(pluginEnvironment.openView, { reportFailure: false });
  const request = useAtomCommand(pluginEnvironment.request, { reportFailure: false });
  // A view restored with its window asks once the app has reached its server, not before: asked
  // early, it would answer "not connected". Once open, a dropped connection leaves the view as it is.
  const phase = useEnvironment(target.environmentId)?.connection.phase;
  const [reached, setReached] = useState(false);
  if (!reached && (phase === undefined || phase === "connected")) setReached(true);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- observes the frame box's DOM size, which the view hears as its container dimensions
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    setSize({ width: box.clientWidth, height: box.clientHeight });
    return observeResize(box, ([entry]) => {
      if (entry) {
        setSize({
          width: Math.round(entry.contentRect.width),
          height: Math.round(entry.contentRect.height),
        });
      }
    });
  }, []);

  const unavailable = useStableCallback((reason: string) => props.onUnavailable?.(reason));
  const argumentsKey = JSON.stringify(target.arguments);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the environment's server to run the view's tool once it is reached, again on a new target or Try again, dropping a superseded answer
  useEffect(() => {
    if (!reached) return;
    let cancelled = false;
    // oxlint-disable-next-line react/set-state-in-effect -- Each (re)open starts from a loading state.
    setLoaded({ _tag: "loading" });
    setFrame(null);
    void openView({
      environmentId: target.environmentId,
      input: {
        threadId: target.threadId,
        pluginId: target.pluginId,
        server: target.server,
        tool: target.tool,
        arguments: JSON.parse(argumentsKey) as Record<string, unknown>,
        ...(target.file === undefined ? {} : { file: target.file }),
        ...(target.workspace === undefined ? {} : { workspace: target.workspace }),
      },
    }).then((result) => {
      if (cancelled) return;
      if (result._tag === "Success") {
        setLoaded({ _tag: "ready", document: result.value });
      } else if (!isAtomCommandInterrupted(result)) {
        const { message } = refusal(result);
        setLoaded({ _tag: "error", message });
        unavailable(message);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    openView,
    reached,
    target.environmentId,
    target.threadId,
    target.pluginId,
    target.server,
    target.tool,
    target.file,
    target.workspace,
    argumentsKey,
    unavailable,
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- Bumped by "Try again" to reopen.
    generation,
  ]);

  const document_ = loaded._tag === "ready" ? loaded.document : null;
  const launchResult = document_?.toolResult as McpAppCallToolResult | undefined;
  const launchMeta = launchResult?._meta;
  const launchToken =
    launchMeta && typeof launchMeta === "object" && "dev.texttocad/httpToken" in launchMeta
      ? launchMeta["dev.texttocad/httpToken"]
      : null;
  const add = props.onAddContext;
  const note = useStableCallback((text: string) =>
    add?.([{ type: "text", text, _meta: { "openai/title": "Hand edit · SolidCraft" } }]),
  );
  const solidCraft = useSolidCraft(target.environmentId);
  const {
    part: opened,
    pending,
    problem,
    scripted,
    retry: retryPart,
    owner: nativeOwner,
    setModel,
  } = useScriptPart(
    target,
    props.projectFolder,
    solidCraft === true && !props.nativeEditor && !props.scriptPart,
    add ? note : undefined,
    reached,
    generation,
    typeof launchToken === "string" && launchToken ? launchToken : null,
    props.front,
  );
  // SolidCraft is the only canvas of a part it can open. Studio's viewer stands in when it cannot.
  const hostFailure = useSyncExternalStore(subscribeNativeHost, () => nativeFailure(nativeOwner));
  const failure = problem !== null ? (`document:${problem}` as const) : hostFailure;
  const part = failure === null ? opened : null;
  const nativePending = failure === null && pending;
  const nativeCovered = part !== null || nativePending;

  // The document becomes a frame: staged on desktop, inline elsewhere.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- stages the document with the desktop bridge and releases the staged URL when the document changes or the frame unmounts
  useEffect(() => {
    if (document_ === null || nativeCovered || solidCraft === null) {
      // oxlint-disable-next-line react/set-state-in-effect -- A part SolidCraft shows gives up its staged viewer.
      setFrame(null);
      return;
    }
    const bridge = readPluginViewsBridge();
    if (bridge === null) {
      // The srcdoc is ready at once; staging is async.
      setFrame({
        srcdoc: withViewerFrame(srcdocPluginViewHtml(document_), target.file, solidCraft),
      });
      return;
    }
    let cancelled = false;
    let staged: string | null = null;
    void bridge
      .stage(
        withViewerFrame(stagedPluginViewHtml(document_), target.file, solidCraft),
        document_.csp,
      )
      .then(
        (url) => {
          staged = url;
          if (cancelled) {
            void bridge.release(url);
            return;
          }
          setFrame({ src: url, origin: stagedPluginViewOrigin(url) });
        },
        () => {
          if (!cancelled) setLoaded({ _tag: "error", message: "The view could not be staged." });
        },
      );
    return () => {
      cancelled = true;
      if (staged !== null) void bridge.release(staged);
    };
  }, [document_, nativeCovered, solidCraft, target.file]);

  const simple = useSimpleView();
  // Studio: the CAD views take Simple view's layout, or the full workspace's (`workbench/simpleView.ts`).
  const editLayout = viewerEditLayout(simple || part !== null);
  // Studio: where a reference opens this part's view (`workbench/references/viewerFocus.ts`), and
  // its script, where no feature of the part holds the cited line.
  const focus = useViewerFocus(props.focusPlace);
  // Studio: the picks a chat's message carried, to select again (`workbench/references/viewerSelect.ts`).
  const select = useViewerSelect(props.focusPlace, props.front ?? true);
  // Studio: the chat beside it has a turn running, so the view says the part is being changed.
  const working = useViewerWorking(props.focusPlace?.threadKey);
  const openChatFile = useOpenChatFile(
    props.focusPlace == null || contextTarget.threadId === null
      ? null
      : scopeThreadRef(contextTarget.environmentId, contextTarget.threadId),
  );
  // How the mouse moves the view, from this device's Settings, Engineering.
  const viewerControls = useViewerControls();
  const live = {
    theme,
    size,
    props,
    request,
    editLayout,
    focus,
    select,
    working,
    openChatFile,
    viewerControls,
    nativeCovered,
  };
  const latest = useRef(live);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes committed props and state to the long-lived MCP App host, which reads them asynchronously
  useEffect(() => {
    latest.current = live;
  });
  const hostRef = useRef<McpAppHost | null>(null);
  const flushId = useRef(0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the live editor's write barrier for the next agent turn
  useEffect(() => {
    if (!props.scriptPart) return;
    return registerNativeEditFlush(
      contextTarget.environmentId,
      contextTarget.threadId ?? "",
      (options) =>
        new Promise<void>((resolve, reject) => {
          const destination = frameRef.current?.contentWindow;
          if (!destination) {
            reject(new Error("SolidCraft is not ready to save edits."));
            return;
          }
          const id = `studio-flush-${++flushId.current}`;
          const cleanup = () => {
            window.removeEventListener("message", receive);
            window.clearTimeout(timer);
          };
          const receive = (event: MessageEvent) => {
            if (event.source !== destination || event.data?.id !== id) return;
            cleanup();
            if (event.data.error)
              reject(new Error(event.data.error.message ?? "SolidCraft edits could not be saved."));
            else resolve();
          };
          const timer = window.setTimeout(() => {
            cleanup();
            reject(new Error("SolidCraft is still saving edits. Try sending again."));
          }, 90000);
          window.addEventListener("message", receive);
          destination.postMessage(
            { jsonrpc: "2.0", id, method: "studio/flush-native", params: options ?? {} },
            "*",
          );
        }),
      contextTarget.workspace,
    );
  }, [
    props.scriptPart,
    contextTarget.environmentId,
    contextTarget.threadId,
    contextTarget.workspace,
  ]);
  // `openai/modelContext` as the view last heard it. The view keeps what it added and
  // resends all of it until the host says the context is gone (null), as a sent message does.
  const modelContext = useRef<{ readonly taken: number } | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- owns the MCP App host and the window message listener for the frame's document, torn down on a new document or unmount
  useEffect(() => {
    if (frame === null || document_ === null) return;
    const targetOrigin = "origin" in frame ? frame.origin : "*";
    const contentWindow = () => frameRef.current?.contentWindow ?? null;
    // What the view says of its part, kept while this host is up and forgotten once it is gone and
    // can hear no more: closed, reloaded or opened on another file, the view holds nothing.
    const editKey = props.editStateKey;
    const forgetEditState = () => {
      if (editKey !== undefined) useViewerEditState.getState().remove(editKey);
    };
    // What a reference asked it to show goes with it too, so a view opened later is not asked it.
    const forgetFocus = () => {
      const { focus: asked, props: current } = latest.current;
      if (asked !== null && current.focusPlace) takeViewerFocus(current.focusPlace, asked.nonce);
    };
    const hostContext = (): McpAppHostContext => {
      const current = latest.current;
      return {
        theme: current.theme.appearance,
        styles: { variables: mcpAppStyleVariables(current.theme.variables) },
        displayMode: "inline",
        availableDisplayModes: ["inline"],
        containerDimensions: { width: current.size.width, height: current.size.height },
        platform: isElectron ? "desktop" : "web",
        locale: navigator.language,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        userAgent: `t3-code/${APP_VERSION}`,
        deviceCapabilities: {
          touch: window.matchMedia("(pointer: coarse)").matches,
          hover: window.matchMedia("(hover: hover)").matches,
        },
        safeAreaInsets: { top: 0, right: 0, bottom: 0, left: 0 },
        "openai/modelContext": modelContext.current,
        "studio/editLayout": current.editLayout,
        "studio/canAddContext":
          current.props.front !== false && current.props.onAddContext !== undefined,
        "studio/nativeLease": current.props.nativeLease,
        "studio/nativePresentation": current.props.nativePresentation,
        "studio/nativeScope": nativeScope(current.props),
        "studio/focus": current.focus,
        "studio/select": current.select,
        "studio/working": current.working,
        "studio/viewerControls": current.viewerControls,
        // SolidCraft's canvas has its grid on.
        "studio/gridDefault": true,
      } as McpAppHostContext;
    };
    const call = async (
      method: "tools/call" | "resources/read",
      params: Record<string, unknown>,
    ): Promise<unknown> => {
      const { target: current } = latest.current.props;
      const result = await latest.current.request({
        environmentId: current.environmentId,
        input: {
          threadId: current.threadId,
          pluginId: current.pluginId,
          server: current.server,
          method,
          params,
        },
      });
      if (result._tag !== "Success") {
        const late = method === "tools/call" ? timedOut(result) : null;
        if (late !== null) return late;
        throw refusal(result);
      }
      return result.value.result;
    };
    const ask = async (message: string) => {
      const approved = await requestConfirmDialog(message);
      if (approved === undefined) {
        throw new McpAppHostRefusal({
          message: `${APP_BASE_NAME} could not ask for approval here.`,
        });
      }
      if (approved !== true) throw new McpAppHostRefusal({ message: "Declined by the user." });
    };
    const csp = readMcpAppCsp(document_.csp);
    const host = makeMcpAppHost({
      app: {
        attachmentId: "",
        server: target.server,
        tool: target.tool,
        resourceUri: target.resourceUri,
        ...(csp === undefined ? {} : { csp }),
      },
      hostVersion: APP_VERSION,
      // A staged view has a real origin to address; a srcdoc view's is opaque,
      // where the window reference alone scopes delivery.
      post: (message) => contentWindow()?.postMessage(message, targetOrigin),
      hostContext,
      // The user opened this view of a plugin they installed, so its calls to
      // its own server run without a prompt each.
      callTool: async (input) => {
        const activeProps = latest.current.props;
        if (
          activeProps.nativeLease !== undefined &&
          input.arguments?._studioLease !== activeProps.nativeLease
        )
          throw new Error("The native document lease changed.");
        const editor = activeProps.scriptPart;
        if (latest.current.props.nativeEditor && !editor) {
          if (input.name === "editor_state")
            return { content: [], structuredContent: { unchanged: true, rebuilding: true } };
          throw new Error("The part is opening.");
        }
        if (editor) {
          const structuredContent = await editor.call(input.name, input.arguments ?? {});
          return { content: [], structuredContent };
        }
        if (input.name === "cad_sync" && !latest.current.nativeCovered) {
          const model = input.arguments?.model;
          setModel(typeof model === "string" && !input.arguments?.closed ? model : null);
        }
        const result = (await call("tools/call", {
          name: input.name,
          arguments: input.arguments,
        })) as McpAppCallToolResult;
        const { target: current } = latest.current.props;
        reportPluginViewCall({
          environmentId: current.environmentId,
          threadId: current.threadId,
          pluginId: current.pluginId,
          server: current.server,
          name: input.name,
          front: latest.current.props.front,
          arguments: input.arguments,
          result,
        });
        return result;
      },
      readResource: ({ uri }) => call("resources/read", { uri }),
      openLink: async (url) => {
        if (document.activeElement !== frameRef.current || !navigator.userActivation?.isActive) {
          throw new McpAppHostRefusal({ message: "Links open only from a click in the view." });
        }
        window.open(url, "_blank", "noopener,noreferrer");
      },
      sendMessage: async (text) => {
        const send = latest.current.props.onSendMessage;
        if (send === undefined) throw new McpAppHostRefusal({ message: "Messages need a thread." });
        const { target: current } = latest.current.props;
        const atItsPress = sendsWithoutAsking({
          studio: hasEngineeringSurfaces(),
          pluginId: current.pluginId,
          focused: document.activeElement === frameRef.current,
          activated: navigator.userActivation?.isActive === true,
        });
        if (!atItsPress) await ask(`Send this message from ${current.title}?\n${text}`);
        await send(text);
      },
      updateModelContext: async (context) => {
        const add = latest.current.props.onAddContext;
        if (
          add === undefined ||
          (latest.current.props.nativeEditor && latest.current.props.front === false)
        ) {
          throw new McpAppHostRefusal({ message: "Plugin views cannot add model context here." });
        }
        const content = context.content ?? [];
        if (content.length === 0) return;
        add(content);
        // Taken into the composer, so the context is spent: once this answer has gone, tell
        // the view (a change to null) so its next addition carries only what is new.
        const taken = (modelContext.current?.taken ?? 0) + 1;
        setTimeout(() => {
          modelContext.current = { taken };
          hostRef.current?.updateHostContext();
          modelContext.current = null;
          hostRef.current?.updateHostContext();
        }, 0);
      },
      requestDisplayMode: async () => "inline",
      ...(props.onOpenFile === undefined && !props.nativeEditor
        ? {}
        : {
            openFile: async (path: string, options?: { readonly replace?: boolean }) => {
              const open = latest.current.props.onOpenFile;
              if (open === undefined)
                throw new McpAppHostRefusal({ message: "Files open only beside a thread." });
              open(path, options);
            },
          }),
      // The native iframe is hosted before it has a part, so what it reports goes to the live lease.
      ...(editKey === undefined && !props.nativeEditor
        ? {}
        : {
            onEditState: (state: ViewerEditState) => {
              const { props: current, nativeCovered } = latest.current;
              const editKey = current.editStateKey;
              if (editKey === undefined) return;
              if (current.nativeEditor || !nativeCovered)
                useViewerEditState.getState().set(editKey, state);
              // CAD mode built a part: Home, the Overview and Cmd+K list it as it now is.
              if (heardBuilds(editKey, state.builds)) modelsChanged();
            },
            // A double-click on a face with the CAD tools hidden shows them, the feature that made
            // the face selected (`text-to-cad/.../edit/editLayout.js`). One on empty space, which
            // asks for the AI layout, hides nothing: only Hide CAD tools does.
            requestEditLayout: async (layout: "manual" | "ai") => {
              if (layout === "ai") return;
              const editKey = latest.current.props.editStateKey ?? null;
              if (frontViewBusy(useViewerEditState.getState().byView, editKey)) {
                throw new McpAppHostRefusal({ message: "Finish or cancel the command first" });
              }
              setSimpleView(false);
            },
          }),
      ...(props.focusPlace == null && !props.nativeEditor
        ? {}
        : {
            onFocusTaken: ({ nonce, found }: { nonce: number; found: boolean }) => {
              const { focus: asked, props: current, openChatFile } = latest.current;
              if (!current.focusPlace) return;
              takeViewerFocus(current.focusPlace, nonce);
              // No feature holds the line (a constant, a helper's line, a build that failed): the
              // script opens there, as Simple view opens it, so the press is never lost.
              if (!found && asked?.nonce === nonce) openChatFile(asked.path, asked.line);
            },
            onSelectTaken: ({ nonce, found, missing }) =>
              useViewerSelectStore.getState().answer(nonce, { found, missing }),
          }),
      downloadFile: async (files) => {
        await ask(`Save ${files.map((file) => file.name).join(", ")} from ${target.title}?`);
        for (const file of files) {
          let bytes: Uint8Array | undefined;
          let mimeType = file.mimeType ?? "application/octet-stream";
          if (file._tag === "embedded") {
            bytes = file.bytes;
          } else {
            const read = (await call("resources/read", { uri: file.uri })) as {
              readonly contents?: ReadonlyArray<unknown>;
            };
            const content = read?.contents?.[0];
            bytes = mcpResourceBytes(content);
            const declared = (content as { readonly mimeType?: unknown } | undefined)?.mimeType;
            if (typeof declared === "string") mimeType = declared;
          }
          if (bytes === undefined) {
            throw new McpAppHostRefusal({ message: `${file.name} has no contents.` });
          }
          if (bytes.byteLength > MAX_DOWNLOAD_BYTES) {
            throw new McpAppHostRefusal({ message: `${file.name} is too large to save.` });
          }
          saveBlob(new Blob([bytes.slice()], { type: mimeType }), file.name);
        }
      },
      onRequestTeardown: () => {
        void host.teardown().then(() => {
          forgetEditState();
          forgetFocus();
          setClosed(true);
        });
      },
      onSizeChanged: () => {
        // The view fills a fixed box; its preferred height does not apply.
      },
    });
    hostRef.current = host;
    host.setToolCall({
      arguments: document_.toolInput,
      result: document_.toolResult as McpAppCallToolResult | undefined,
    });
    const receive = (event: MessageEvent) => {
      if (event.source === null || event.source !== contentWindow()) return;
      if (targetOrigin !== "*" && event.origin !== targetOrigin) return;
      if (event.data?.studioNativeSnapshot === true) {
        const { id, lease, key, snapshot } = event.data;
        const current = () =>
          latest.current.props.nativeLease === lease && event.source === contentWindow();
        if (
          typeof lease !== "number" ||
          typeof id !== "string" ||
          id.length > 100 ||
          typeof key !== "string" ||
          !current()
        )
          return;
        void snapshotCache(key, snapshot, current).then(
          (value) => {
            if (current())
              contentWindow()?.postMessage(
                { studioNativeSnapshotReply: id, lease, value },
                targetOrigin,
              );
          },
          () => {
            if (current())
              contentWindow()?.postMessage(
                { studioNativeSnapshotReply: id, lease, value: null },
                targetOrigin,
              );
          },
        );
        return;
      }
      host.receive(event.data);
    };
    window.addEventListener("message", receive);
    return () => {
      window.removeEventListener("message", receive);
      void host.teardown();
      hostRef.current = null;
      forgetEditState();
      forgetFocus();
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- A new document needs a new host; the rest is read through `latest`.
  }, [frame, document_]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- resends the host context to the view's frame when its theme, size, layout, focus ask or mouse changes
  useEffect(() => {
    hostRef.current?.updateHostContext();
  }, [
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- Context changes trigger a resend.
    theme,
    size,
    editLayout,
    focus,
    select,
    working,
    viewerControls,
    props.nativeLease,
    props.nativePresentation,
    props.front,
  ]);

  const reload = () => {
    setClosed(false);
    setGeneration((value) => value + 1);
  };

  return (
    // Opening a view focuses the view, not the panel's first tab, whose tooltip that focus opens:
    // its iframe has nothing focusable on this side.
    <div
      ref={boxRef}
      tabIndex={-1}
      data-workspace-focus-default=""
      className="relative flex min-h-0 flex-1 flex-col outline-none"
    >
      {failure !== null && scripted && !closed ? (
        <div
          role="status"
          className="flex items-center justify-between gap-2 border-b px-3 py-1 text-muted-foreground text-xs"
        >
          <span className="line-clamp-3 min-w-0 break-words">
            {failure.startsWith("runtime:")
              ? "SolidCraft couldn’t start"
              : "SolidCraft couldn’t open this part"}
            , so it is shown in Studio’s viewer. {failureReason(failure)}
          </span>
          <Button
            size="xs"
            variant="ghost-muted"
            onClick={() => {
              retryNative(nativeOwner);
              if (problem !== null) retryPart();
            }}
          >
            Try again
          </Button>
        </div>
      ) : null}
      {closed ? (
        <Notice
          text={`${isEngineeringInterface() ? partLabel(target.title) : target.title} was closed`}
          action={reload}
          actionLabel="Reopen"
        />
      ) : loaded._tag === "error" ? (
        isEngineeringInterface() ? (
          <FailureCard
            name={partLabel(target.title)}
            message={loaded.message}
            retry={reload}
            ask={props.onSendMessage}
          />
        ) : (
          <Notice text={loaded.message} action={reload} actionLabel="Try again" />
        )
      ) : frame === null || nativeCovered ? (
        <div className="flex flex-1 items-center justify-center">
          <Spinner />
        </div>
      ) : (
        // The controls over the view stay clear of the notice above it.
        <div className="relative flex min-h-0 flex-1 flex-col">
          {"srcdoc" in frame && !props.scriptPart && !props.nativeEditor ? (
            // Outside the desktop app a view has no origin of its own, so views that start
            // workers from blob: URLs (the CAD viewer does) fail to load their content.
            <p className="text-muted-foreground border-b px-3 py-1.5 text-xs">
              If this view stays blank, open it in the {APP_BASE_NAME} desktop app.
            </p>
          ) : null}
          <iframe
            // The desktop locks a view's frame to its original staging origin.
            // A newly staged document needs its own browsing context.
            key={"src" in frame ? frame.src : "inline"}
            ref={frameRef}
            aria-label={target.title}
            className="block min-h-0 w-full flex-1 border-0"
            style={{ colorScheme: theme.appearance }}
            sandbox={"src" in frame ? PLUGIN_VIEW_STAGED_SANDBOX : PLUGIN_VIEW_SRCDOC_SANDBOX}
            {...("src" in frame ? { src: frame.src } : { srcDoc: frame.srcdoc })}
          />
          {!props.nativeEditor && (
            <ViewerFrameControls
              key={`controls:${"src" in frame ? frame.src : "inline"}`}
              box={boxRef}
              frame={frameRef}
              front={props.front !== false}
              part={props.sourcePart ?? null}
              openPart={props.onOpenFile}
              target={target}
              folder={props.projectFolder}
              reopen={reload}
              solidCraft={solidCraft === true}
              editStateKey={props.editStateKey}
            />
          )}
        </div>
      )}
      {!closed && (part || nativePending) && !props.nativeEditor ? (
        <div className="absolute inset-0 z-10 flex flex-col bg-background">
          <NativeRuntimeSlot
            owner={nativeOwner}
            contextTarget={target}
            projectFolder={props.projectFolder}
            scriptPart={part ?? undefined}
            nativeEditor
            onAddContext={props.onAddContext}
            onSendMessage={props.onSendMessage}
            onOpenFile={props.onOpenFile}
            focusPlace={props.focusPlace}
            editStateKey={props.editStateKey}
            front={props.front}
            target={{
              environmentId: target.environmentId,
              threadId: target.threadId,
              pluginId: target.pluginId,
              server: "solidcraft",
              tool: "script_editor",
              title: "SolidCraft",
              resourceUri: "ui://studio/solidcraft",
              arguments: {},
            }}
          />
        </div>
      ) : null}
      {!closed && nativePending && !props.nativeEditor ? (
        <div className="absolute inset-0 z-10">
          <OpeningPart target={target} projectFolder={props.projectFolder} />
        </div>
      ) : null}
    </div>
  );
}

/**
 * Studio: a view that did not open, as a card: what was not done, why in plain words, and one
 * thing to do: try again, or ask Studio's agent to fix it with the reason as it came.
 */
function FailureCard(props: {
  readonly name: string;
  readonly message: string;
  readonly retry: () => void;
  readonly ask: ((text: string) => Promise<void>) | undefined;
}) {
  const failure = viewFailure(props.message, props.name);
  const ask = failure.action === "ask" ? props.ask : undefined;
  return (
    <div className="flex flex-1 items-center justify-center px-6">
      <div
        role="alert"
        className="flex max-w-sm flex-col items-start gap-1 rounded-md border border-border px-4 py-3"
        data-view-failure=""
      >
        <p className="text-sm font-medium text-foreground">{failure.headline}</p>
        <p className="text-xs text-muted-foreground">{failure.why}</p>
        <Button
          className="mt-2"
          size="xs"
          variant="outline"
          onClick={
            ask === undefined
              ? props.retry
              : () => void ask(viewFailureRequest(props.name, props.message))
          }
        >
          {ask === undefined ? "Try again" : "Ask Studio to fix it"}
        </Button>
      </div>
    </div>
  );
}

function Notice(props: { text: string; actionLabel: string; action: () => void }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
      <p className="text-muted-foreground text-xs">{props.text}</p>
      <Button size="xs" variant="outline" onClick={props.action}>
        {props.actionLabel}
      </Button>
    </div>
  );
}
