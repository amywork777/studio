import { CadToolsButton } from "../CadToolsButton";
import { setSimpleView, useSimpleView } from "../simpleView";
import { useViewerEditState } from "../viewerEditState";
import { observeResize } from "~/lib/observeResize";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { PluginViewFrame } from "../../plugins/PluginViewFrame";
import { nativeScope } from "./nativeScope";
import { ReadyViewChip } from "./ReadyViewChip";
import { useTrafficLightsWidth } from "./trafficLights";
import {
  retryNativeSwitch,
  nativeHostSnapshot,
  reportNativeFailure,
  reportNativeReady,
  reportNativeSettled,
  nativeSettled,
  setNativeHostFlush,
  subscribeNativeHost,
} from "./nativeHostStore";
import { EditorModeButtons } from "./EditorModeButtons";
import { resolveEditorMode, useEditorMode } from "./editorMode";
import { takeWantedWorkspace } from "./wantedWorkspace";
import {
  keepIcons,
  keepPicture,
  pictureKey,
  picturePlace,
  readIcons,
  readPicture,
  recentPicture,
  validPicture,
} from "./lastPicture";

let flushRequest = 0;
const nextFlushId = () => `native-lease-flush-${++flushRequest}`;
/** A fixed portal keeps the iframe browsing context alive when part tabs and routes change. */
export function NativeRuntimeHost() {
  const state = useSyncExternalStore(subscribeNativeHost, nativeHostSnapshot);
  const container = useRef<HTMLDivElement>(null);
  const mode = useEditorMode((state) => state.mode);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens for this iframe's import acknowledgment before revealing its leased document
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      const native = container.current?.querySelector("iframe")?.contentWindow;
      if (!native || event.source !== native) return;
      if (typeof event.data?.studioNativeReady === "number")
        reportNativeReady(event.data.studioNativeReady);
      if (event.data?.studioNativeReleased === true) retryNativeSwitch();
      if (typeof event.data?.studioNativeSettled === "number") reportNativeSettled();
      const { lease, epoch } = nativeHostSnapshot();
      const picture = event.data?.studioNativePicture;
      const key = pictureKey(lease?.props.contextTarget, lease?.props.projectFolder);
      if (key && event.data?.lease === epoch && validPicture(picture))
        void keepPicture(key, picture).catch((error) =>
          console.warn("[SolidCraft] The last view could not be kept", error),
        );
      if (event.data?.lease === epoch && validPicture(picture))
        keepIcons(picture.theme, event.data.icons);
      const asked = event.data?.studioNativeAsksView;
      if (typeof asked === "number")
        void (key && asked === epoch ? readPicture(key) : Promise.resolve(null))
          .catch(() => null)
          .then((last) =>
            native.postMessage(
              {
                studioNativeLastView: asked,
                last: last ?? null,
                icons: readIcons(event.data.theme === "dark" ? "dark" : "light"),
              },
              "*",
            ),
          );
      const failed = event.data?.studioNativeFailed;
      if (failed === "runtime" || failed === "document")
        reportNativeFailure(failed, String(event.data.reason ?? ""), event.data.lease);
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, []);
  const [measured, setMeasured] = useState<{ element: HTMLElement; bounds: DOMRect } | null>(null);
  const bounds = measured?.element === state.lease?.element ? measured?.bounds : null;
  /** Where the page was last on screen. It keeps that size out of sight, so nothing is framed again. */
  const [place, setPlace] = useState<DOMRect>();
  const presentation = resolveEditorMode(mode, bounds?.width || place?.width || 0);
  const trafficLights = useTrafficLightsWidth();
  const start = useRef<HTMLDivElement>(null);
  const controls = useRef<HTMLDivElement>(null);
  const [bar, setBar] = useState({ start: 0, end: 0, height: 32 });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- anchors the persistent iframe to its current slot DOM rectangle across resize and scroll
  useLayoutEffect(() => {
    const slot = state.lease?.element;
    if (!slot) return;
    const measure = () => {
      const bounds = slot.getBoundingClientRect();
      setMeasured({ element: slot, bounds });
      if (bounds.width && bounds.height) setPlace(bounds);
    };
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
      (next) =>
        new Promise<boolean>((resolve, reject) => {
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
            else resolve(event.data.result?.shows === true);
          };
          const timer = window.setTimeout(() => {
            cleanup();
            reject(new Error("Native save timed out."));
          }, 90000);
          window.addEventListener("message", receive);
          destination.postMessage(
            {
              jsonrpc: "2.0",
              id,
              method: "studio/flush-native",
              params: { leaving: true, next: next && nativeScope(next) },
            },
            "*",
          );
        }),
    );
    return () => setNativeHostFlush(undefined);
  }, []);
  const lease = state.lease;
  const placed =
    !!lease &&
    lease.props.front !== false &&
    lease.element.isConnected &&
    !!bounds?.width &&
    !!bounds?.height &&
    getComputedStyle(lease.element).visibility !== "hidden";
  const shown = placed && state.ready === state.epoch;
  /** The tab shows how the part was left through the page, until the page has the part itself. */
  const picture = nativeSettled()
    ? undefined
    : recentPicture(pictureKey(lease?.props.contextTarget, lease?.props.projectFolder));
  const behindPicture = !!picture && !!bounds && picturePlace(picture, bounds) !== null;
  const shownFile = lease?.props.scriptPart?.script ?? lease?.props.contextTarget?.file;
  const expanded = shown && presentation === "full";
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the controls drawn over the iframe's own bar so its pills stay clear of them
  useLayoutEffect(() => {
    if (!shown || !start.current || !controls.current) return;
    const before = start.current;
    const after = controls.current;
    return observeResize([before, after], () => {
      const next = {
        start: before.offsetWidth,
        end: after.offsetWidth,
        height: after.offsetHeight,
      };
      setBar((last) =>
        last.start === next.start && last.end === next.end && last.height === next.height
          ? last
          : next,
      );
    });
  }, [shown]);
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
            studioNativeBar: bar,
            studioNativeWorkspace: takeWantedWorkspace(shownFile),
          },
          "*",
        );
      });
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(next);
    };
  }, [shown, state.epoch, presentation, bar, shownFile]);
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
        // In its place before it is shown, so a part is framed once, for the size it is seen at.
        inset: place && presentation === "full" ? 0 : undefined,
        left: place && presentation === "narrow" ? place.left : 0,
        top: place && presentation === "narrow" ? place.top : 0,
        width: place ? (presentation === "full" ? undefined : place.width) : 640,
        height: place ? (presentation === "full" ? undefined : place.height) : 480,
        // Exactly zero makes Chromium throttle cross-origin frame work to 1 Hz, including
        // native import/activation. Below display precision keeps it running without a flash.
        // A page with nothing left to do rests at zero, which spares half a processor core.
        opacity: shown && !behindPicture ? 1 : state.resting ? 0 : 0.001,
        pointerEvents: shown && !behindPicture ? "auto" : "none",
      }}
    >
      {shown && (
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
            <EditorModeButtons presentation={presentation} />
          </div>
        </div>
      )}
      <PluginViewFrame
        key={`${state.target.environmentId}:${state.attempt}`}
        {...lease?.props}
        target={state.target}
        nativeEditor
        nativeLease={state.epoch}
        nativePresentation={placed ? presentation : undefined}
        contextTarget={source}
        front={shown}
        onUnavailable={(reason) => reportNativeFailure("runtime", reason)}
      />
    </div>,
    document.body,
  );
}
