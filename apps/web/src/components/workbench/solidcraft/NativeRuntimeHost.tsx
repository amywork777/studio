import { CadToolsButton } from "../CadToolsButton";
import { setSimpleView, useSimpleView } from "../simpleView";
import { useViewerEditState } from "../viewerEditState";
import { observeResize } from "~/lib/observeResize";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Button } from "../../ui/button";
import { PluginViewFrame } from "../../plugins/PluginViewFrame";
import { ReadyViewChip } from "./ReadyViewChip";
import {
  retryNativeSwitch,
  nativeHostSnapshot,
  reportNativeFailure,
  reportNativeReady,
  setNativeHostFlush,
  subscribeNativeHost,
} from "./nativeHostStore";
import { editorModeKey, parseEditorMode, resolveEditorMode, type EditorMode } from "./editorMode";

let flushRequest = 0;
const nextFlushId = () => `native-lease-flush-${++flushRequest}`;
/** A fixed portal keeps the iframe browsing context alive when part tabs and routes change. */
export function NativeRuntimeHost() {
  const state = useSyncExternalStore(subscribeNativeHost, nativeHostSnapshot);
  const container = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState(() =>
    parseEditorMode(window.localStorage.getItem(editorModeKey)),
  );
  function chooseMode(next: EditorMode) {
    setMode(next);
    window.localStorage.setItem(editorModeKey, next);
  }
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens for this iframe's import acknowledgment before revealing its leased document
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      const native = container.current?.querySelector("iframe")?.contentWindow;
      if (!native || event.source !== native) return;
      if (typeof event.data?.studioNativeReady === "number")
        reportNativeReady(event.data.studioNativeReady);
      if (event.data?.studioNativeReleased === true) retryNativeSwitch();
      const failed = event.data?.studioNativeFailed;
      if (failed === "runtime" || failed === "document")
        reportNativeFailure(failed, event.data.lease);
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, []);
  const [measured, setMeasured] = useState<{ element: HTMLElement; bounds: DOMRect } | null>(null);
  const bounds = measured?.element === state.lease?.element ? measured?.bounds : null;
  const presentation = resolveEditorMode(mode, bounds?.width ?? 0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- anchors the persistent iframe to its current slot DOM rectangle across resize and scroll
  useLayoutEffect(() => {
    const slot = state.lease?.element;
    if (!slot) return;
    const measure = () => setMeasured({ element: slot, bounds: slot.getBoundingClientRect() });
    measure();
    const stopResize = observeResize(slot, measure);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      stopResize();
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [state.lease?.element]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- owns the native iframe flush transport used by the lease registry before a source switch
  useEffect(() => {
    setNativeHostFlush(
      () =>
        new Promise<void>((resolve, reject) => {
          const destination = container.current?.querySelector("iframe")?.contentWindow;
          if (!destination) {
            reject(new Error("Native editor is not ready to save."));
            return;
          }
          const id = nextFlushId();
          const cleanup = () => {
            window.clearTimeout(timer);
            window.removeEventListener("message", receive);
          };
          const receive = (event: MessageEvent) => {
            if (event.source !== destination || event.data?.id !== id) return;
            cleanup();
            if (event.data.error) reject(new Error(event.data.error.message));
            else resolve();
          };
          const timer = window.setTimeout(() => {
            cleanup();
            reject(new Error("Native save timed out."));
          }, 90000);
          window.addEventListener("message", receive);
          destination.postMessage(
            { jsonrpc: "2.0", id, method: "studio/flush-native", params: { leaving: true } },
            "*",
          );
        }),
    );
    return () => setNativeHostFlush(undefined);
  }, []);
  const lease = state.lease;
  const shown =
    state.ready === state.epoch &&
    !!lease &&
    lease.props.front !== false &&
    lease.element.isConnected &&
    !!bounds?.width &&
    !!bounds?.height &&
    getComputedStyle(lease.element).visibility !== "hidden";
  const expanded = shown && presentation === "full";
  // The expanded portal is a sibling of Studio's root. Keep keyboard focus
  // out of the covered panes while their state stays mounted.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- coordinates the covered Studio DOM with the expanded portal
  useLayoutEffect(() => {
    if (!expanded) return;
    const studio = document.getElementById("root");
    if (!studio) return;
    const wasInert = studio.inert;
    studio.inert = true;
    container.current?.querySelector<HTMLButtonElement>("[data-return-to-studio]")?.focus();
    return () => {
      studio.inert = wasInert;
    };
  }, [expanded]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- acknowledges the iframe's painted visibility so its native scheduler can leave startup mode
  useLayoutEffect(() => {
    if (!shown) return;
    let next = 0;
    const first = requestAnimationFrame(() => {
      next = requestAnimationFrame(() => {
        container.current?.querySelector("iframe")?.contentWindow?.postMessage(
          {
            studioNativeVisible: state.epoch,
            studioNativePresentation: presentation,
          },
          "*",
        );
      });
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(next);
    };
  }, [shown, state.epoch, presentation]);
  const simple = useSimpleView();
  const editKey = lease?.props.editStateKey;
  const held = useViewerEditState(
    (store) => editKey != null && store.byView[editKey]?.busy === true,
  );
  if (!state.target) return null;
  const source = lease?.props.contextTarget ?? lease?.props.target;
  return createPortal(
    <div
      ref={container}
      data-native-runtime-host=""
      data-native-lease={state.epoch}
      data-solidcraft-presentation={shown ? presentation : undefined}
      role={expanded ? "dialog" : undefined}
      aria-label={expanded ? "SolidCraft" : undefined}
      aria-modal={expanded || undefined}
      inert={!shown}
      aria-hidden={!shown}
      style={{
        display: "flex",
        flexDirection: "column",
        position: "fixed",
        zIndex: expanded ? 100 : 20,
        inset: shown && presentation === "full" ? 0 : undefined,
        left: shown && presentation === "narrow" ? bounds!.left : 0,
        top: shown && presentation === "narrow" ? bounds!.top : 0,
        width: shown ? (presentation === "full" ? undefined : bounds!.width) : 640,
        height: shown ? (presentation === "full" ? undefined : bounds!.height) : 480,
        // Exactly zero makes Chromium throttle cross-origin frame work to 1 Hz, including
        // native import/activation. Below display precision keeps it running without a flash.
        opacity: shown ? 1 : 0.001,
        pointerEvents: shown ? "auto" : "none",
      }}
    >
      {shown && (
        <div
          className="flex shrink-0 items-center justify-between gap-2 border-b bg-background px-3 py-1"
          style={expanded ? { paddingLeft: 84 } : undefined}
        >
          <span className="truncate text-sm text-muted-foreground">SolidCraft</span>
          <div className="flex min-w-0 items-center gap-1">
            {source?.threadId != null && (
              <ReadyViewChip
                thread={scopeThreadRef(source.environmentId, source.threadId)}
                held={held}
              />
            )}
            {expanded && (
              <CadToolsButton
                shown={!simple}
                held={held}
                onChange={(visible) => setSimpleView(!visible)}
              />
            )}

            <Button
              size="xs"
              variant="ghost-muted"
              aria-pressed={mode === "auto"}
              onClick={() => chooseMode("auto")}
            >
              Auto
            </Button>
            <Button
              size="xs"
              variant="secondary"
              data-return-to-studio=""
              onClick={() => chooseMode(presentation === "full" ? "narrow" : "full")}
            >
              {presentation === "full" ? "Show Studio chat" : "Expand editor"}
            </Button>
          </div>
        </div>
      )}
      <PluginViewFrame
        key={`${state.target.environmentId}:${state.attempt}`}
        {...lease?.props}
        target={state.target}
        nativeEditor
        nativeLease={state.epoch}
        contextTarget={source}
        front={shown}
        onUnavailable={() => reportNativeFailure("runtime")}
      />
    </div>,
    document.body,
  );
}
