// @effect-diagnostics globalTimers:off - The standalone plugin runs in a browser without an Effect runtime.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Box, CodeXml, Layers, PencilRuler, SlidersHorizontal, X } from "lucide-react";
import { createBridge, type HostContext } from "../../editor/src/bridge";
import type { ScriptSnapshot } from "../../../../apps/web/src/components/workbench/solidcraft/scriptPart";
import { changedSize } from "../../../../apps/web/src/components/workbench/solidcraft/projection";
import { start, type SolidCraft } from "./runtime";

const bridge = createBridge();
const root = createRoot(document.getElementById("root")!);
type Panel = "Dimensions" | "Script";
type State = ScriptSnapshot | { unchanged: true; rebuilding?: boolean };
type Revision = { document_id: string; revision: number };
let part: ScriptSnapshot | undefined;
let app: SolidCraft;
let baseline: Revision & { text: string };
let busy = false;
let notice = "";
let error = "";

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
  const [panel, setPanel] = useState<Panel | null>(null);
  const current = part;
  const message = error || notice;
  return (
    <>
      <header>
        <Box size={15} />
        <strong>SolidCraft</strong>
        <span className="name">{current?.name}</span>
        {(["Dimensions", "Script"] as const).map((tab) => (
          <button
            key={tab}
            aria-pressed={panel === tab}
            onClick={() => setPanel(panel === tab ? null : tab)}
          >
            {tab === "Script" ? <CodeXml /> : <SlidersHorizontal />}
            {tab}
          </button>
        ))}
      </header>
      <main>
        <section inert={busy || !current} aria-busy={busy}>
          <canvas id="solidcraft_canvas" tabIndex={0} />
        </section>
        {current && panel && (
          <aside className={panel === "Script" ? "source" : ""}>
            <div className="heading">
              <strong>{panel}</strong>
              <button aria-label="Close panel" onClick={() => setPanel(null)}>
                <X />
              </button>
            </div>
            {panel === "Script" ? (
              <>
                {current.source ? (
                  <>
                    <div className="filename">{current.source.name}</div>
                    <ol>
                      {current.source.text.split("\n").map((line, index) => (
                        <li key={`${current.source?.name}:${index + 1}`}>{line}</li>
                      ))}
                    </ol>
                  </>
                ) : (
                  <p>Script unavailable.</p>
                )}
              </>
            ) : (
              <fieldset disabled={busy}>
                {current.parameters.map((p) => (
                  <Size
                    key={p.name}
                    id={p.name}
                    label={p.label}
                    value={p.expression}
                    unit={p.unit}
                  />
                ))}
                {current.timeline.map((f) => (
                  <details open key={f.id}>
                    <summary>
                      <Layers />
                      {f.name} {f.name !== f.type && <small>{f.type}</small>}
                    </summary>
                    {f.sketch && (
                      <div className="sketch">
                        <PencilRuler />
                        {f.sketch.label} · {f.sketch.plane}
                      </div>
                    )}
                    {current.dimensions
                      .filter((d) => f.rows.includes(d.row))
                      .map((d) => (
                        <Size
                          key={d.id}
                          id={d.id}
                          label={d.name}
                          value={d.display}
                          unit={d.unit ?? ""}
                        />
                      ))}
                  </details>
                ))}
                {current.dimensions
                  .filter((d) => !current.timeline.some((f) => f.rows.includes(d.row)))
                  .map((d) => (
                    <Size
                      key={d.id}
                      id={d.id}
                      label={d.name}
                      value={d.display}
                      unit={d.unit ?? ""}
                    />
                  ))}
              </fieldset>
            )}
          </aside>
        )}
        {message && (
          <div className="notice" role={error ? "alert" : "status"}>
            {message}
            {!busy && (
              <button
                aria-label="Dismiss"
                onClick={() => {
                  error = notice = "";
                  render();
                }}
              >
                <X />
              </button>
            )}
          </div>
        )}
      </main>
    </>
  );
}

function Size({
  id,
  label,
  value,
  unit,
}: {
  id: string;
  label: string;
  value: string;
  unit: string;
}) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const input = event.currentTarget.querySelector("input")!;
        const expression = input.value;
        const revision = part?.revision;
        if (revision !== undefined && expression !== value)
          void enqueue(() => write(id, expression, revision));
      }}
    >
      <label>
        {label}
        <input
          key={part?.revision}
          aria-label={`New value for ${label}`}
          defaultValue={value}
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.currentTarget.value = value;
              e.currentTarget.blur();
            }
          }}
          onBlur={(e) => {
            e.currentTarget.value = value;
          }}
        />
      </label>
      <small>{unit}</small>
    </form>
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
  if (errors) throw new Error("SolidCraft could not rebuild the imported solid.");
  await app.request("ui.camera", camera);
  baseline = await app.request("document.export");
  part = next;
}

async function write(name: string, expression: string, revision: number) {
  if (!part || busy) return;
  busy = true;
  error = "";
  notice = "Rebuilding from script…";
  render();
  try {
    await bridge.call("editor_change", { name, expression, revision });
  } catch (e) {
    error = String(e);
    notice = "";
    busy = false;
    await load(part);
    render();
  }
}

async function checkNative(current: ScriptSnapshot) {
  const revision = await app.request<Revision>("document.revision");
  if (revision.revision === baseline.revision && revision.document_id === baseline.document_id)
    return;
  const exported = await app.request<typeof baseline>("document.export");
  const change =
    exported.document_id === baseline.document_id
      ? changedSize(baseline.text, exported.text)
      : null;
  if (change === undefined) {
    baseline = exported;
    return;
  }
  const size = change && [...current.parameters, ...current.dimensions][change.index];
  if (change && size) {
    await write("param" in size ? size.param : size.name, change.expression, current.revision);
    return;
  }
  await load(current);
  notice = "Structural edit undone. Ask the agent to change the feature in the script.";
  render();
}

async function poll() {
  await enqueue(async () => {
    if (part && !busy) await checkNative(part);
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
