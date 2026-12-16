// @effect-diagnostics globalTimers:off globalConsole:off - The standalone plugin runs in a browser without an Effect runtime.
import { createRoot } from "react-dom/client";
import { X } from "lucide-react";
import { createBridge, type HostContext } from "../../editor/src/bridge";
import type { ScriptSnapshot } from "../../../../apps/web/src/components/workbench/solidcraft/scriptPart";
import { start, type SolidCraft } from "./runtime";
import { NativeSessions } from "../../../../apps/web/src/components/workbench/solidcraft/nativeSessions";
import { persistentSnapshots } from "./nativeSnapshotPort";
import { Workspace } from "./workspace";
import { StudioContext } from "./studioContext";

const bridge = createBridge();
const workspace = new Workspace(bridge);
const studio = new StudioContext(bridge);
const root = createRoot(document.getElementById("root")!);
type State = ScriptSnapshot | { unchanged: true; rebuilding?: boolean; revision?: number };
type Revision = { document_id: string; revision: number };
let part: ScriptSnapshot | undefined;
let app: SolidCraft;
let sessions: NativeSessions<ScriptSnapshot, ReturnType<Workspace["checkpoint"]>>;
let scope = "";
let baseline: Revision & { text: string };
let busy = false;
let notice = "";
let error = "";
let failedNativeRevision: string | undefined;
let lease: number | undefined;

// The edit service accepts one operation at a time. Keep the revision displayed when
// Enter was pressed, even when a poll is already reloading a newer version.
let pending = Promise.resolve();
function enqueue(operation: () => Promise<void>) {
  const epoch = lease;
  pending = pending
    .then(() => (epoch === lease ? operation() : undefined))
    .catch((e) => {
      if (epoch !== lease) return;
      error = String(e);
      render();
      window.parent.postMessage({ studioNativeReady: epoch }, "*");
    });
  return pending;
}

function Editor() {
  const message = error || notice;
  return (
    <main>
      <section inert={busy || !part} aria-busy={busy}>
        <canvas id="solidcraft_canvas" tabIndex={0} />
      </section>
      {message && (
        <div className="notice" role={error ? "alert" : "status"}>
          <span>{message}</span>
          {error ? (
            <button
              onClick={() =>
                void enqueue(async () => {
                  busy = true;
                  render();
                  const next = await bridge.call<State>("editor_state", { force: true });
                  if (!next.unchanged) await load(next, true);
                  busy = false;
                  error = notice = "";
                  render();
                })
              }
            >
              Reload from script
            </button>
          ) : (
            !busy && (
              <button
                aria-label="Dismiss"
                onClick={() => {
                  error = notice = "";
                  render();
                }}
              >
                <X />
              </button>
            )
          )}
        </div>
      )}
    </main>
  );
}

function render() {
  root.render(<Editor />);
}
function theme(context: HostContext) {
  document.documentElement.dataset.theme = context.theme ?? "dark";
  for (const [key, value] of Object.entries(context.styles?.variables ?? {}))
    document.documentElement.style.setProperty(key, value);
}

async function load(next: ScriptSnapshot, force = false) {
  app.beginNativeLoad?.();
  const epoch = lease;
  const ownScope = scope;
  if (!next.design) throw new Error("No SolidCraft design was returned.");
  const camera =
    part?.path === next.path
      ? await app.request<Record<string, unknown>>("ui.camera")
      : { fit: true };
  // A fresh sidecar CAS token is required even when the geometry source stayed unchanged.
  const design = await workspace.restore(next.design);
  const timing = (window.__solidcraftLoad ??= {});
  timing.importStart = performance.now();
  const loaded = await sessions.load(
    ownScope,
    { ...next, design },
    workspace.checkpoint(),
    workspace.identity(),
    () => epoch === lease && ownScope === scope,
    force,
  );
  if (epoch !== lease || ownScope !== scope) return;
  workspace.resume(loaded.workspace);
  baseline = loaded.baseline;
  if (!loaded.hit) await app.request("ui.camera", camera);
  if (epoch !== lease || ownScope !== scope) return;
  part = next;
  failedNativeRevision = undefined;
  timing.importEnd = performance.now();
  timing.nativeSessionHit = loaded.hit ? 1 : 0;
  timing.nativeSnapshotHits = sessions.persistentHits;
  timing.nativeSessionActivations = (timing.nativeSessionActivations ?? 0) + (loaded.hit ? 1 : 0);
  timing.nativeSessionImports = (timing.nativeSessionImports ?? 0) + (loaded.hit ? 0 : 1);
  window.parent.postMessage({ studioNativeReady: epoch }, "*");
  if (!loaded.hit) sessions.flushSnapshot(() => epoch === lease && ownScope === scope);
}

async function readPart() {
  const cached = !part ? sessions.candidate(scope) : undefined;
  const expected = part ?? cached;
  const next = await bridge.call<State>("editor_state", {
    revision: expected?.revision,
    sourceFiles: expected?.sourceFiles,
  });
  // The host rechecked actual source hashes before returning unchanged, not just a local revision counter.
  if (next.unchanged && !next.rebuilding && cached) return cached;
  return next;
}

async function checkNative(current: ScriptSnapshot) {
  const revision = await app.request<Revision>("document.revision");
  if (revision.document_id !== baseline.document_id) {
    // Native document navigation cannot change which Studio source this lease may write.
    await app.request("engine.execute", {
      command: "document.activate",
      params: { document_id: baseline.document_id },
    });
    return;
  }
  if (revision.revision === baseline.revision && revision.document_id === baseline.document_id) {
    failedNativeRevision = undefined;
    return;
  }
  const key = `${revision.document_id}:${revision.revision}`;
  if (key === failedNativeRevision) return;
  const context = await app.request<{ active_sketch: number | null }>("document.inspect", {
    measure: false,
    sketches: false,
  });
  if (context.active_sketch !== null && context.active_sketch !== undefined) return;
  const exported = await app.request<typeof baseline>("document.export");
  try {
    try {
      await workspace.save(exported.text);
    } catch (e) {
      console.warn("[SolidCraft] Workspace save failed", e);
    }
    const result = await bridge.call<{
      unchanged?: boolean;
      revision?: number;
      sourceFiles?: Record<string, string>;
    }>("editor_native_change", {
      revision: current.revision,
      before: baseline.text,
      after: exported.text,
    });
    // Acknowledge exactly the export sent, even if the user has edited again meanwhile.
    baseline = exported;
    if (result.revision !== undefined)
      part = {
        ...current,
        revision: result.revision,
        sourceFiles: result.sourceFiles ?? current.sourceFiles,
      };
    failedNativeRevision = undefined;
    if (!result.unchanged) {
      try {
        await workspace.save(exported.text, true);
      } catch (e) {
        console.warn("[SolidCraft] Workspace source refresh failed", e);
      }
    }
  } catch (e) {
    // Keep SolidCraft's native result and undo history. Unsupported drift is diagnostic only.
    failedNativeRevision = key;
    console.warn("[SolidCraft] Background script sync failed; native preview retained", e);
  }
}

// The host waits here before sending a turn so the agent reads acknowledged source.
window.addEventListener("message", (event: MessageEvent) => {
  if (event.source !== window.parent) return;
  if (
    typeof event.data?.studioNativeVisible === "number" &&
    event.data.studioNativeVisible === lease
  ) {
    app?.finishStartupFrames?.();
    return;
  }
  if (event.data?.method !== "studio/flush-native") return;
  const id = event.data.id;
  void enqueue(async () => {
    try {
      if (part && busy) throw new Error("Wait for the script update to finish before sending.");
      if (part) {
        const context = await app.request<{ active_sketch: number | null }>("document.inspect", {
          measure: false,
          sketches: false,
        });
        if (context.active_sketch !== null && context.active_sketch !== undefined)
          throw new Error("Finish editing the native sketch before sending.");
        for (let attempt = 0; attempt < 8; attempt++) {
          await checkNative(part);
          if (failedNativeRevision) throw new Error("Native edits could not sync to the script.");
          const current = await app.request<Revision>("document.revision");
          if (
            current.revision === baseline.revision &&
            current.document_id === baseline.document_id
          )
            break;
          if (attempt === 7) throw new Error("Finish editing the native feature before sending.");
        }
      }
      if (event.data?.params?.exports === true) await bridge.call("editor_exports");
      if (part)
        await sessions.acknowledge(part, baseline, workspace.checkpoint(), workspace.identity());
      window.parent.postMessage({ jsonrpc: "2.0", id, result: {} }, "*");
    } catch (e) {
      window.parent.postMessage({ jsonrpc: "2.0", id, error: { message: String(e) } }, "*");
    }
  });
});

async function poll() {
  await enqueue(async () => {
    if (part && !busy) {
      await checkNative(part);
      try {
        await studio.sync(app, part, busy);
      } catch (e) {
        console.warn("[SolidCraft] Studio context sync failed", e);
      }
    }
    const next = await readPart();
    if (!next.unchanged) {
      busy = true;
      render();
      await load(next);
      busy = false;
      error = notice = "";
      render();
      (window.__solidcraftLoad ??= {}).interactive ??= performance.now();
    } else if (next.rebuilding) {
      busy = true;
      notice = "Rebuilding from script…";
      render();
    }
  });
  setTimeout(poll, 650);
}

async function boot() {
  notice = "Opening SolidCraft…";
  busy = true;
  render();
  const context = await bridge.initialize();
  theme(context);
  studio.context(context);
  lease = context["studio/nativeLease"];
  scope = context["studio/nativeScope"] ?? "";
  bridge.onContext((next) => {
    theme(next);
    studio.context(next);
    if (next["studio/nativeLease"] === lease) return;
    lease = next["studio/nativeLease"];
    scope = next["studio/nativeScope"] ?? "";
    busy = true;
    render();
    void enqueue(async () => {
      part = undefined;
      failedNativeRevision = undefined;
      workspace.reset();
      busy = true;
      error = notice = "";
      render();
      if (sessions) {
        const next = await readPart();
        if (!next.unchanged) {
          await load(next);
          busy = false;
          render();
        }
      }
    });
  });
  const timing = (window.__solidcraftLoad ??= {});
  timing.prepareStart = performance.now();
  let preparationError: unknown;
  const [runtime, initial] = await Promise.all([
    start(bridge),
    bridge
      .call<State>("editor_state", {})
      .catch((e) => {
        if (context["studio/nativeLease"] !== lease)
          return { unchanged: true as const, rebuilding: true };
        preparationError = e;
        return { unchanged: true as const };
      })
      .then((state) => {
        timing.prepareEnd = performance.now();
        return state;
      }),
  ]);
  app = runtime;
  sessions = new NativeSessions(
    app,
    3,
    persistentSnapshots(() => lease),
  );
  if (preparationError !== undefined && context["studio/nativeLease"] === lease) {
    error = String(preparationError);
    notice = "";
    busy = false;
    render();
    window.parent.postMessage({ studioNativeReady: lease }, "*");
  }
  if (!initial.unchanged && context["studio/nativeLease"] === lease) {
    await enqueue(async () => {
      await load(initial);
      busy = false;
      notice = "";
      render();
      timing.interactive = performance.now();
    });
  }
  // SolidCraft fits on import. Fit again when the Studio side panel takes or releases space.
  const canvas = document.getElementById("solidcraft_canvas")!;
  let fit: number;
  new ResizeObserver(() => {
    clearTimeout(fit);
    fit = window.setTimeout(() => {
      if (part && !busy)
        void enqueue(async () => {
          if (!window.__solidcraftLoad?.nativeSessionHit)
            await app.request("ui.camera", { fit: true });
        });
    }, 120);
  }).observe(canvas);
  await poll();
}

void boot().catch((e) => {
  error = String(e);
  render();
  window.parent.postMessage({ studioNativeReady: lease }, "*");
});
