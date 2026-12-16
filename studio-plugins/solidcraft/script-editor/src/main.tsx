// @effect-diagnostics globalTimers:off - The standalone plugin runs in a browser without an Effect runtime.
import { createRoot } from "react-dom/client";
import { X } from "lucide-react";
import { createBridge, type HostContext } from "../../editor/src/bridge";
import type { ScriptSnapshot } from "../../../../apps/web/src/components/workbench/solidcraft/scriptPart";
import { start, type SolidCraft } from "./runtime";

const bridge = createBridge();
const root = createRoot(document.getElementById("root")!);
type State = ScriptSnapshot | { unchanged: true; rebuilding?: boolean };
type Revision = { document_id: string; revision: number };
let part: ScriptSnapshot | undefined;
let app: SolidCraft;
let baseline: Revision & { text: string };
let busy = false;
let notice = "";
let error = "";
let unsaved = false;

// The edit service accepts one operation at a time. Keep the revision displayed when
// Enter was pressed, even when a poll is already reloading a newer version.
let pending = Promise.resolve();
function enqueue(operation: () => Promise<void>) {
  pending = pending.then(operation).catch((e) => {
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
          <span>{unsaved ? `Native preview not saved to script. ${message}` : message}</span>
          {unsaved || error ? (
            <button
              onClick={() =>
                void enqueue(async () => {
                  busy = true;
                  render();
                  const next = await bridge.call<State>("editor_state", { force: true });
                  if (!next.unchanged) {
                    await load(next);
                    busy = false;
                    notice = "";
                  } else {
                    notice = "Rebuilding from script…";
                  }
                  unsaved = false;
                  error = "";
                  render();
                })
              }
            >
              {unsaved ? "Discard preview" : "Reload from script"}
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
  const { errors } = await app.request<{ errors: number }>("document.import", {
    text: next.design,
    name: next.name,
  });
  if (errors) throw new Error("SolidCraft could not rebuild the native features.");
  await app.request("ui.camera", camera);
  baseline = await app.request("document.export");
  part = next;
}

async function checkNative(current: ScriptSnapshot) {
  const revision = await app.request<Revision>("document.revision");
  if (revision.revision === baseline.revision && revision.document_id === baseline.document_id)
    return;
  const context = await app.request<{ active_sketch: number | null }>("document.inspect", {
    measure: false,
    sketches: false,
  });
  if (context.active_sketch !== null && context.active_sketch !== undefined) return;
  const exported = await app.request<typeof baseline>("document.export");
  try {
    const result = await bridge.call<{ unchanged?: boolean }>("editor_native_change", {
      revision: current.revision,
      before: baseline.text,
      after: exported.text,
    });
    if (result.unchanged) {
      baseline = exported;
      return;
    }
    busy = true;
    notice = "Rebuilding from script…";
  } catch (e) {
    unsaved = true;
    error = String(e);
  }
  render();
}

async function poll() {
  await enqueue(async () => {
    if (unsaved) return;
    if (part && !busy) await checkNative(part);
    if (unsaved) return;
    const next = await bridge.call<State>("editor_state", { revision: part?.revision });
    if (!next.unchanged) {
      busy = true;
      render();
      await load(next);
      busy = false;
      error = notice = "";
      render();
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
  theme(await bridge.initialize());
  bridge.onContext(theme);
  app = await start(bridge);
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
