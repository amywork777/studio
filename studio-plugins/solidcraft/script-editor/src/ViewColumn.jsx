import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { Check, ChevronDown, RotateCcw } from "lucide-react";
import {
  clipAmount,
  clipAtForAmount,
  normalizeStepClipSettings,
} from "../../../../text-to-cad/packages/core/src/lib/viewer/clipPlane.js";
import {
  OrthographicProjectionIcon,
  PerspectiveProjectionIcon,
} from "../../../../text-to-cad/packages/ui/src/renderers/kit/camera/ProjectionModeIcons.js";
import {
  ShadedModeIcon,
  SolidModeIcon,
  WireframeModeIcon,
  XRayModeIcon,
} from "../../../../text-to-cad/packages/ui/src/renderers/kit/view-settings/DisplayModeOptions.js";
import {
  PROJECTION_SHORTCUT,
  ZOOM_FACTOR,
  pressZoomKey,
  zoomShortcuts,
} from "../../../../text-to-cad/packages/ui/src/renderers/kit/tools/toolShortcuts.js";

// The Studio viewer's own view controls (`renderers/kit/shell/DisplayColumn.jsx` and
// `ZoomControl.jsx`), working SolidCraft. That page's styles are Tailwind's, so the look is in
// `styles.css` here.

// `visualStyle` in SolidCraft, in the viewer's order.
const STYLES = [
  { id: 0, label: "Solid", Icon: SolidModeIcon },
  { id: 1, label: "Shaded", Icon: ShadedModeIcon },
  { id: 3, label: "Hidden edges", Icon: XRayModeIcon },
  { id: 2, label: "Wireframe", Icon: WireframeModeIcon },
];
const PLANES = { x: "YZ", y: "XZ", z: "XY" };
/** Each part's clip, kept while it is rebuilt or another part is in front. */
const clips = new Map();

const focusModel = () =>
  document.getElementById("solidcraft_canvas")?.focus({ preventScroll: true });

/** A button (`trigger`, its props) and what it opens, which goes when the focus or Escape leaves it. */
function Opener({ trigger, children, className, role, label }) {
  const [open, setOpen] = useState(false);
  const wrapper = useRef(null);
  const panel = useRef(null);
  const id = useId();
  useEffect(() => {
    if (open) panel.current?.focus({ preventScroll: true });
  }, [open]);
  const close = () => {
    setOpen(false);
    wrapper.current?.querySelector("button")?.focus({ preventScroll: true });
  };
  return (
    <div
      ref={wrapper}
      className="view-opener"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (!open || event.defaultPrevented) return;
        const rows = [...panel.current.querySelectorAll('[role^="menuitem"]:not(:disabled)')];
        const at = rows.indexOf(document.activeElement);
        if (event.key === "Escape") close();
        else if (role === "menu" && event.key === "ArrowDown") rows[(at + 1) % rows.length].focus();
        else if (role === "menu" && event.key === "ArrowUp") rows.at(at <= 0 ? -1 : at - 1).focus();
        else return;
        event.preventDefault();
      }}
    >
      <button
        type="button"
        {...trigger}
        aria-expanded={open}
        aria-haspopup={role}
        aria-controls={open ? id : undefined}
        onClick={() => {
          trigger.onClick?.();
          setOpen(!open);
        }}
      />
      {open && (
        <div
          ref={panel}
          id={id}
          className={className}
          role={role}
          aria-label={label}
          tabIndex={-1}
          onClick={(event) => {
            if (role !== "menu" || !event.target.closest('[role^="menuitem"]')) return;
            if (event.target.closest("[data-stays]")) return;
            setOpen(false);
            // A press goes back to the model, so its keys work at once.
            if (event.detail) focusModel();
            else close();
          }}
        >
          {children}
        </div>
      )}
    </div>
  );
}

function StyleMenu({ app, style }) {
  const chosen = STYLES.find(({ id }) => id === style) ?? STYLES[0];
  return (
    <Opener
      role="menu"
      className="view-menu"
      label="Style"
      trigger={{
        className: "view-button",
        "aria-label": `Style: ${chosen.label}`,
        "data-tip": "Style",
        "data-view-item": "style",
        children: <chosen.Icon aria-hidden="true" />,
      }}
    >
      {STYLES.map(({ id, label, Icon }) => (
        <button
          type="button"
          key={id}
          role="menuitemradio"
          aria-checked={id === chosen.id}
          onClick={() => void app.request("ui.set", { visualStyle: id }).catch(() => {})}
        >
          <Icon aria-hidden="true" />
          <span>{label}</span>
          {id === chosen.id && <Check aria-hidden="true" />}
        </button>
      ))}
    </Opener>
  );
}

/** The part at rest, as the box the clip is placed in. */
async function modelBounds(app) {
  const { bodies } = await app.request("document.inspect", { measure: true, sketches: false });
  const boxes = bodies.flatMap(({ bbox }) => (bbox ? [bbox] : []));
  if (!boxes.length) return null;
  const every = (pick, side) => [0, 1, 2].map((at) => pick(...boxes.map((box) => box[side][at])));
  return { min: every(Math.min, "min"), max: every(Math.max, "max") };
}

/** The part's clip as SolidCraft's section, one request at a time and always the latest. */
function useClip(app, path, held) {
  const [clip, setClip] = useState(() => clips.get(path) ?? normalizeStepClipSettings());
  const [bounds, setBounds] = useState(null);
  const work = useRef({ next: null, running: false, document: undefined });
  useEffect(() => {
    // A rebuilt part comes back without its section, so it is sent again once the part is up.
    if (held) return;
    let stopped = false;
    let timer;
    let misses = 0;
    // SolidCraft's own chip over the model can take the section away too.
    async function watch() {
      try {
        const now = clips.get(path);
        const { running, document } = work.current;
        if (now?.enabled && !running) {
          const chip = await app.request("ui.handles", { prefix: "viewport_status:Section" });
          misses = chip.length ? 0 : misses + 1;
          if (misses > 2 && !stopped && !work.current.running) {
            misses = 0;
            const { document_id } = await app.request("document.revision");
            if (document_id !== document) send(now);
            else keep({ ...now, enabled: false });
          }
        }
      } catch {
        // The next look tells.
      } finally {
        if (!stopped) timer = window.setTimeout(watch, 200);
      }
    }
    const kept = clips.get(path);
    if (kept?.enabled) send(kept);
    void watch();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [app, path, held]);

  function keep(next) {
    clips.set(path, next);
    setClip(next);
  }
  async function send(next) {
    const queue = work.current;
    queue.next = next;
    if (queue.running) return;
    queue.running = true;
    try {
      while (queue.next) {
        const { enabled, axis, at, invert } = queue.next;
        queue.next = null;
        await app.request("engine.execute", {
          command: "inspect.section",
          params: enabled ? { plane: PLANES[axis], at, flip: invert } : { clear: true },
        });
      }
      queue.document = (await app.request("document.revision")).document_id;
    } catch {
      // The section stays as SolidCraft last drew it, and the watch above reads that back.
    } finally {
      queue.running = false;
    }
  }
  return {
    clip,
    bounds,
    measure: () =>
      void modelBounds(app)
        .then(setBounds)
        .catch(() => {}),
    set(patch) {
      const next = { ...clip, ...patch };
      keep(next);
      if (next.enabled || clip.enabled) void send(next);
    },
  };
}

function Clip({ app, path, held }) {
  const { clip, bounds, measure, set } = useClip(app, path, held);
  const amount = bounds ? clipAmount(clip, bounds) * 100 : 0;
  const [draft, setDraft] = useState();
  const cut = (value) =>
    set({ enabled: value > 0, at: clipAtForAmount(clip, bounds, value / 100) });
  // A cut keeps its share on another axis or side; without one only the setting changes.
  const turn = (patch) =>
    set(
      clip.enabled
        ? { ...patch, at: clipAtForAmount({ ...clip, ...patch }, bounds, amount / 100) }
        : patch,
    );
  const text = amount.toFixed(0);
  const commit = () => {
    const value = Number.parseFloat(draft);
    if (draft !== undefined && draft !== text && Number.isFinite(value))
      cut(Math.min(100, Math.max(0, value)));
    setDraft(undefined);
  };
  return (
    <Opener
      role="dialog"
      className="view-clip"
      label="Clip"
      trigger={{
        className: "view-button",
        "aria-label": "Clip",
        "data-tip": "Clip",
        "data-view-item": "clip",
        "data-changed": clip.enabled || undefined,
        onClick: measure,
        children: (
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M16 4.5a8.5 8.5 0 1 0 0 15" />
            <ellipse cx="16" cy="12" rx="3" ry="7.5" />
          </svg>
        ),
      }}
    >
      <Opener
        role="menu"
        className="view-menu view-axis"
        label="Clip axis"
        trigger={{
          "aria-label": `Clip axis: ${clip.axis.toUpperCase()}`,
          children: (
            <>
              {clip.axis.toUpperCase()}
              <ChevronDown aria-hidden="true" />
            </>
          ),
        }}
      >
        <div className="view-axes">
          {Object.keys(PLANES).map((axis) => (
            <button
              type="button"
              key={axis}
              role="menuitemradio"
              aria-checked={axis === clip.axis}
              data-stays=""
              onClick={() => turn({ axis })}
            >
              {axis.toUpperCase()}
            </button>
          ))}
        </div>
        <hr />
        <button
          type="button"
          role="menuitemcheckbox"
          aria-checked={clip.invert}
          data-stays=""
          onClick={() => turn({ invert: !clip.invert })}
        >
          <span>Reverse</span>
          {clip.invert && <Check aria-hidden="true" />}
        </button>
      </Opener>
      <input
        type="range"
        aria-label="Clip amount"
        min={0}
        max={100}
        step={0.1}
        value={amount}
        disabled={!bounds}
        style={{ "--at": amount / 100 }}
        onChange={(event) => cut(event.target.valueAsNumber)}
      />
      <label>
        <input
          inputMode="decimal"
          aria-label="Clip amount value"
          disabled={!bounds}
          value={draft ?? text}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit();
          }}
        />
        %
      </label>
      <button
        type="button"
        aria-label="Reset clip"
        disabled={!clip.enabled}
        onClick={() => set({ enabled: false })}
      >
        <RotateCcw aria-hidden="true" />
      </button>
    </Opener>
  );
}

/** A drawing's zoom, as a percentage that opens the zoom's menu. */
function SheetZoom({ app, view }) {
  const zoomBy = (factor) => {
    const [x, y, width, height] = view.viewport;
    // `ui.scroll` zooms by e to the 0.0015 for each point.
    void app
      .request("ui.scroll", {
        x: x + width / 2,
        y: y + height / 2,
        delta: Math.log(factor) / 0.0015,
      })
      .catch(() => {});
  };
  const zoom = {
    zoomBy,
    zoomTo100: () => zoomBy(1 / view.zoom),
    fit: () => void app.request("ui.view", { view: "fit" }).catch(() => {}),
  };
  const onKey = useEffectEvent((event) => {
    if (event.target.id !== "solidcraft_canvas" || !pressZoomKey(event, zoom)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  });
  useEffect(() => {
    const listen = (event) => onKey(event);
    window.addEventListener("keydown", listen, true);
    return () => window.removeEventListener("keydown", listen, true);
  }, []);
  const keys = zoomShortcuts(/Mac/.test(navigator.platform) ? "darwin" : "other");
  const shown = `${Math.round(view.zoom * 100)}%`;
  const row = (label, key, run) => (
    <button type="button" role="menuitem" onClick={run}>
      <span>{label}</span>
      <kbd>{key}</kbd>
    </button>
  );
  return (
    <div className="view-zoom" style={{ top: view.below ? 32 : 14, right: 14 + view.right }}>
      <Opener
        role="menu"
        className="view-menu"
        label="Zoom"
        trigger={{
          className: "view-button",
          "aria-label": `Zoom: ${shown}`,
          "data-tip": "Zoom",
          "data-view-item": "zoom",
          children: <span>{shown}</span>,
        }}
      >
        {row("Zoom in", keys.in, () => zoomBy(ZOOM_FACTOR))}
        {row("Zoom out", keys.out, () => zoomBy(1 / ZOOM_FACTOR))}
        {row("Zoom to 100%", keys.actual, zoom.zoomTo100)}
        <hr />
        {row("Zoom to fit", "⇧1", zoom.fit)}
      </Opener>
    </div>
  );
}

/**
 * How the picture is drawn, at the middle of the view's right edge: Style, Projection and Clip. A
 * drawing has its zoom in the corner instead.
 */
export function ViewColumn({ app, path, held, view, toggleProjection }) {
  if (view.kind === "sheet") return <SheetZoom app={app} view={view} />;
  const Projection = view.perspective ? PerspectiveProjectionIcon : OrthographicProjectionIcon;
  const projection = view.perspective ? "Perspective" : "Orthographic";
  const [, top, , height] = view.viewport;
  return (
    <div
      className="view-column"
      role="toolbar"
      aria-orientation="vertical"
      aria-label="View"
      style={{ top, height, right: 8 + view.right }}
    >
      <StyleMenu app={app} style={view.style} />
      <button
        type="button"
        className="view-button"
        aria-label={projection}
        data-tip={`${projection}  ${PROJECTION_SHORTCUT}`}
        data-view-item="projection"
        onClick={(event) => {
          toggleProjection();
          if (event.detail) focusModel();
        }}
      >
        <Projection aria-hidden="true" />
      </button>
      <Clip app={app} path={path} held={held} />
    </div>
  );
}
