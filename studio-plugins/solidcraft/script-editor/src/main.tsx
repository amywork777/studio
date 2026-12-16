// @effect-diagnostics globalTimers:off globalConsole:off - The standalone plugin runs in a browser without an Effect runtime.
import { createRoot } from "react-dom/client";
import { X } from "lucide-react";
import { createBridge, type HostContext } from "../../editor/src/bridge";
import type { ScriptSnapshot } from "../../../../apps/web/src/components/workbench/solidcraft/scriptPart";
import { start, type SolidCraft } from "./runtime";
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
                  if (!next.unchanged) await load(next);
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

async function load(next: ScriptSnapshot) {
  if (!next.design) throw new Error("No SolidCraft design was returned.");
  const camera =
    part?.path === next.path
      ? await app.request<Record<string, unknown>>("ui.camera")
      : { fit: true };
  let design = next.design;
  try {
    design = await workspace.restore(design);
  } catch (e) {
    console.warn("[SolidCraft] Workspace restore failed", e);
  }
  const timing = (window.__solidcraftLoad ??= {});
  timing.importStart = performance.now();
  const { errors } = await app.request<{ errors: number }>("document.import", {
    text: design,
    name: next.name,
  });
  if (errors) throw new Error("SolidCraft could not rebuild the native features.");
  await app.request("ui.camera", camera);
  baseline = await app.request("document.export");
  part = next;
  failedNativeRevision = undefined;
  timing.importEnd = performance.now();
  window.parent.postMessage({ studioNativeReady: lease }, "*");
}

async function checkNative(current: ScriptSnapshot) {
  const revision = await app.request<Revision>("document.revision");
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
    const result = await bridge.call<{ unchanged?: boolean; revision?: number }>(
      "editor_native_change",
      {
        revision: current.revision,
        before: baseline.text,
        after: exported.text,
      },
    );
    // Acknowledge exactly the export sent, even if the user has edited again meanwhile.
    baseline = exported;
    if (result.revision !== undefined) part = { ...current, revision: result.revision };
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
  if (event.source !== window.parent || event.data?.method !== "studio/flush-native") return;
  const id = event.data.id;
  void enqueue(async () => {
    try {
      if (!part || busy) throw new Error("Wait for the script update to finish before sending.");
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
    const next = await bridge.call<State>("editor_state", { revision: part?.revision });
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
  bridge.onContext((next) => {
    theme(next);
    studio.context(next);
    if (next["studio/nativeLease"] === lease) return;
    lease = next["studio/nativeLease"];
    busy = true;
    render();
    void enqueue(async () => {
      part = undefined;
      failedNativeRevision = undefined;
      workspace.reset();
      busy = true;
      error = notice = "";
      render();
    });
  });
  const timing = (window.__solidcraftLoad ??= {});
  timing.prepareStart = performance.now();
  const [runtime, initial] = await Promise.all([
    start(bridge),
    bridge
      .call<State>("editor_state", {})
      .catch((e) => {
        if (context["studio/nativeLease"] !== lease)
          return { unchanged: true as const, rebuilding: true };
        throw e;
      })
      .then((state) => {
        timing.prepareEnd = performance.now();
        return state;
      }),
  ]);
  app = runtime;
  if (!initial.unchanged && context["studio/nativeLease"] === lease) {
    await load(initial);
    busy = false;
    notice = "";
    render();
    timing.interactive = performance.now();
  }
  // SolidCraft fits on import. Fit again when the Studio side panel takes or releases space.
  const canvas = document.getElementById("solidcraft_canvas")!;
  let fit: number;
  new ResizeObserver(() => {
    clearTimeout(fit);
    fit = window.setTimeout(() => {
      if (part && !busy)
        void enqueue(async () => {
          await app.request("ui.camera", { fit: true });
        });
    }, 120);
  }).observe(canvas);
  await poll();
}

void boot().catch((e) => {
  error = String(e);
  render();
});
