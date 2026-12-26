import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

import { useHtmlRenderTheme } from "~/hooks/useHtmlRenderTheme";
import { mcpAppStyleVariables } from "@t3tools/client-runtime/mcp-apps";
import { observeResize } from "~/lib/observeResize";
import { EditorModeButtons } from "../solidcraft/EditorModeButtons";
import { resolveEditorMode, useEditorMode } from "../solidcraft/editorMode";
import { useTrafficLightsWidth } from "../solidcraft/trafficLights";
import type { PluginViewTarget } from "../../plugins/PluginViewFrame";
import { useViewerEditState } from "../viewerEditState";
import { useCheckRun } from "./checkRun";
import { useHasScript } from "./sourcePart";
import { wantWorkspace } from "../solidcraft/wantedWorkspace";

/** Over the whole window in place: the box keeps its spot in the page, so its iframe never reloads. */
const wholeWindow = {
  inset: "0",
  width: "100vw",
  height: "100dvh",
  maxWidth: "none",
  maxHeight: "none",
  margin: "0",
  padding: "0",
  border: "0",
  overflow: "hidden",
} as const;

/**
 * Studio's end of a viewer's top row (`viewerChrome.js` draws the rest in the viewer's page): the
 * same size buttons SolidCraft's row has, and the part its modes open.
 */
export function ViewerFrameControls({
  box,
  frame,
  front,
  part,
  openPart,
  target,
  folder,
  reopen,
  solidCraft,
  editStateKey,
}: {
  box: RefObject<HTMLDivElement | null>;
  frame: RefObject<HTMLIFrameElement | null>;
  front: boolean;
  part: string | null;
  openPart: ((path: string) => void) | undefined;
  target: PluginViewTarget;
  folder: string | undefined;
  reopen: () => void;
  /** Whether SolidCraft shows the parts. Without it a part has the viewer's own toolbar and no row here. */
  solidCraft: boolean;
  editStateKey: string | undefined;
}) {
  const canRun = useCheckRun(frame, target, folder, part, reopen);
  const [drawn, setDrawn] = useState(false);
  const [width, setWidth] = useState(0);
  const mode = useEditorMode((state) => state.mode);
  const start = useRef<HTMLDivElement>(null);
  const controls = useRef<HTMLDivElement>(null);
  const trafficLights = useTrafficLightsWidth();
  const scripted = useHasScript(target.environmentId, folder, target.file);
  const editable = useViewerEditState(
    (store) => editStateKey !== undefined && store.byView[editStateKey]?.editable === true,
  );
  const ownScreen = !solidCraft && (editable || scripted !== false);
  const presentation = mode === "auto" && !solidCraft ? "narrow" : resolveEditorMode(mode, width);
  const expanded = drawn && !ownScreen && front && presentation === "full";

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- hears the viewer page's row being drawn and the mode picked on it
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow) return;
      if (event.data?.studioViewerChrome === true) setDrawn(true);
      const wanted: unknown = event.data?.studioViewerMode;
      if (typeof wanted !== "string" || part === null || !openPart) return;
      if (solidCraft) wantWorkspace(part, wanted);
      openPart(part);
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [frame, part, openPart, solidCraft]);

  // The box's width in the panel, which a whole-window box no longer has.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the panel the box sits in to choose its size
  useLayoutEffect(() => {
    const panel = box.current?.parentElement;
    if (!panel) return;
    return observeResize(panel, () => setWidth(panel.clientWidth));
  }, [box]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- moves the box to the browser's top layer and back
  useLayoutEffect(() => {
    const element = box.current;
    if (!element || !expanded) return;
    element.setAttribute("popover", "manual");
    Object.assign(element.style, wholeWindow);
    element.showPopover();
    controls.current?.querySelector<HTMLButtonElement>("[data-return-to-studio]")?.focus();
    return () => {
      element.hidePopover();
      element.removeAttribute("popover");
      for (const name of Object.keys(wholeWindow)) element.style[name as "inset"] = "";
    };
  }, [box, expanded]);

  const theme = useHtmlRenderTheme();
  const colors = mcpAppStyleVariables(theme.variables);
  // The two SolidCraft's row takes that the viewer's page has its own values for.
  // SolidCraft can't draw near-black text, so its light text is this grey (`studioTheme.ts`).
  const ink = theme.appearance === "light" ? "#525252" : colors["--color-text-primary"];
  const raised = colors["--color-background-tertiary"];
  const canOpen = part !== null && openPart !== undefined;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the viewer's page how much of its row these controls cover
  useLayoutEffect(() => {
    if (!drawn) return;
    const before = start.current;
    const after = controls.current;
    const send = () => {
      frame.current?.contentWindow?.postMessage(
        {
          studioViewerBar: {
            start: before?.offsetWidth ?? 0,
            end: after?.offsetWidth ?? 0,
            height: after?.offsetHeight ?? 0,
            hasPart: canOpen,
            ink,
            raised,
            look: theme.appearance,
            ownScreen,
            canRun,
            part: part?.replace(/^.*[\\/]|\.[^.]+$/g, ""),
          },
        },
        "*",
      );
    };
    send();
    return before && after ? observeResize([before, after], send) : undefined;
  }, [drawn, frame, ownScreen, canOpen, canRun, part, ink, raised, theme.appearance]);

  if (!drawn || ownScreen) return null;
  return (
    <div
      className="@container pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-between"
      style={{ height: expanded ? "var(--workspace-topbar-height)" : 32 }}
    >
      <div ref={start} style={{ width: expanded ? trafficLights : 0 }} />
      <div
        ref={controls}
        className="pointer-events-auto flex min-w-0 items-center gap-1 pr-1.5 pl-3"
        style={
          expanded
            ? { paddingRight: "max(0.375rem, var(--workspace-native-controls-inset))" }
            : undefined
        }
      >
        <EditorModeButtons presentation={expanded ? "full" : "narrow"} auto={solidCraft} />
      </div>
    </div>
  );
}
