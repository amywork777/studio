import { useEffect, useImperativeHandle, useLayoutEffect, useRef } from "react";
import { Check, Redo2, Trash2, Undo2 } from "lucide-react";
import {
  ANNOTATION_PLACEMENTS,
  ANNOTATION_STROKE_WIDTHS,
  AnnotationOverlay,
  DRAWING_ROW_ENTRIES,
  DRAWING_SHORTCUTS,
  annotationColors,
  drawingToolLabel,
  shortcutOfEvent,
  undoShortcuts,
} from "./annotation.js";
import { lay, onScreen, settle } from "./inkSurface";
import { passToView } from "./nativeViewportCamera";
import { Opener } from "./Opener.jsx";

// The Studio viewer's own drawing tools over SolidCraft. The gestures and the session are that
// viewer's; the ink lies on SolidCraft's model through its own pick, and is drawn here.

/** SolidCraft answers at most this many points in one request. */
const PICKS = 1024;

async function hitsUnder(app, marks) {
  const pixels = marks.flatMap((mark) =>
    (mark.points ?? mark.corners).map(({ x, y }) => [x * devicePixelRatio, y * devicePixelRatio]),
  );
  const batches = [];
  for (let at = 0; at < pixels.length; at += PICKS)
    batches.push(app.request("ui.pick", { pixels: pixels.slice(at, at + PICKS), edges: false }));
  return (await Promise.all(batches)).flatMap(({ hits }) => hits);
}

function paintStroke(context, item, points) {
  const path = item.closed ? [...points, points[0]] : points;
  context.globalAlpha = item.opacity ?? 1;
  context.strokeStyle = item.color;
  context.lineCap = context.lineJoin = "round";
  // A pen's line swells and thins, so each of its pieces has a width of its own.
  if (item.widths) {
    for (let index = 1; index < path.length; index++) {
      const [from, to] = [path[index - 1], path[index]];
      if (!from || !to) continue;
      context.lineWidth = (item.width * (item.widths[index - 1] + item.widths[index])) / 2;
      context.beginPath();
      context.moveTo(from.x, from.y);
      context.lineTo(to.x, to.y);
      context.stroke();
    }
    return;
  }
  context.lineWidth = item.width;
  context.beginPath();
  path.forEach((point, index) => {
    if (point) context[index && path[index - 1] ? "lineTo" : "moveTo"](point.x, point.y);
  });
  context.stroke();
}

function paintText(context, item, [from, across, , down]) {
  if (!from || !across || !down) return;
  const { width, height } = item.size;
  context.transform(
    (across.x - from.x) / width,
    (across.y - from.y) / width,
    (down.x - from.x) / height,
    (down.y - from.y) / height,
    from.x,
    from.y,
  );
  context.fillStyle = item.color;
  context.font = `500 ${item.fontPx}px ui-sans-serif, system-ui, sans-serif`;
  context.textBaseline = "middle";
  item.text
    .split("\n")
    .forEach((line, index) => context.fillText(line, 0, (index + 0.5) * item.fontPx * 1.25));
}

function paint(canvas, items, lens) {
  const { clientWidth: width, clientHeight: height } = canvas;
  const ratio = devicePixelRatio;
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  const context = canvas.getContext("2d");
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  if (!lens) return;
  context.beginPath();
  context.rect(...lens.rect);
  context.save();
  context.clip();
  for (const item of items) {
    if (item.on !== lens.on) continue;
    const points = onScreen(item, lens);
    context.save();
    if (item.kind === "text") paintText(context, item, points);
    else paintStroke(context, item, points);
    context.restore();
  }
  context.restore();
}

/**
 * The ink over the view and, while Draw is in hand, the surface its gestures are made on. `lens` is
 * the view now; `ref` is what the change box takes the drawing from and the view tells it moved.
 */
export function Markup({ app, annotation, drawing, lens, hidden, onInked, choose, leave, ref }) {
  const canvas = useRef(null);
  const items = useRef(annotation.items);
  const draw = () => {
    if (canvas.current) paint(canvas.current, items.current, lens.current);
  };
  useImperativeHandle(ref, () => ({
    canvas: () => canvas.current,
    follow: () => {
      if (items.current.length) draw();
    },
    clear: annotation.discard,
  }));
  useLayoutEffect(() => {
    items.current = annotation.items;
    draw();
  });
  useEffect(() => {
    const observer = new ResizeObserver(draw);
    observer.observe(canvas.current);
    return () => observer.disconnect();
  });
  const inked = annotation.items.some((item) => item.on === lens.current?.on);
  useEffect(() => onInked(inked), [inked, onInked]);

  const surface = {
    place(marks) {
      const view = lens.current;
      if (!view) return [];
      const { ink, rays } = lay(marks, view);
      if (rays.length)
        void hitsUnder(app, marks)
          .then((hits) => {
            settle(ink, rays, hits, annotation.style.placement);
            draw();
          })
          .catch(() => {});
      return ink;
    },
    onScreen: (inks) =>
      inks
        .filter((item) => item.on === lens.current?.on)
        .map((item) => ({ ...item, points: onScreen(item, lens.current).filter(Boolean) }))
        .filter(({ points }) => points.length),
    view: () => ({ dispatchEvent: passToView }),
  };
  function onKeyDown(event) {
    if (event.target.matches("textarea")) return;
    const { metaKey, ctrlKey, key, shiftKey } = event;
    const tool = Object.keys(DRAWING_SHORTCUTS).find(
      (id) => DRAWING_SHORTCUTS[id] === shortcutOfEvent(event),
    );
    if ((metaKey || ctrlKey) && key.toLowerCase() === "z") annotation[shiftKey ? "redo" : "undo"]();
    else if (key === "Escape") leave();
    else if (tool) choose(tool);
    else return;
    event.preventDefault();
    event.stopPropagation();
  }
  return (
    <div className="markup" hidden={hidden} onKeyDown={onKeyDown}>
      <canvas ref={canvas} className="markup-ink" aria-hidden="true" />
      {drawing && <AnnotationOverlay annotation={annotation} surface={surface} />}
    </div>
  );
}

const Weight = ({ width }) => (
  <svg viewBox="0 0 18 16" stroke="currentColor" strokeWidth={width} strokeLinecap="round">
    <path d="M3 8h12" />
  </svg>
);
const Swatch = ({ color }) => <i className="strip-colour" style={{ background: color }} />;

/** Draw's own row, under the strip. */
export function DrawRow({ annotation, scheme, flat, choose, t }) {
  const { tool, style } = annotation;
  const erasing = tool === "eraser";
  const keys = undoShortcuts(/Mac/.test(navigator.platform) ? "darwin" : "other");
  const picker = useRef(null);
  useEffect(() => {
    // `change` comes once, as the system's picker closes; React's `onChange` is each drag in it.
    const input = picker.current;
    const changed = () => annotation.selectColor(input.value);
    input.addEventListener("change", changed);
    return () => input.removeEventListener("change", changed);
  });
  const placed =
    ANNOTATION_PLACEMENTS.find(({ value }) => value === style.placement) ??
    ANNOTATION_PLACEMENTS[0];
  const opens = (label, children) => ({
    className: "strip-tool",
    "aria-label": label,
    "data-tip": label,
    disabled: erasing,
    children,
  });
  const act = (label, key, Icon, enabled, run) => (
    <button
      type="button"
      className="strip-tool"
      aria-label={label}
      data-tip={key ? `${label}  ${key}` : label}
      disabled={!enabled}
      onClick={run}
    >
      <Icon aria-hidden="true" />
    </button>
  );
  return (
    <div className="tool-strip" role="group" aria-label={t("annotate.controls")}>
      {DRAWING_ROW_ENTRIES.map(({ id, Icon }) => (
        <button
          type="button"
          className="strip-tool"
          key={id}
          aria-label={drawingToolLabel(id, t)}
          data-tip={`${drawingToolLabel(id, t)}  ${DRAWING_SHORTCUTS[id]}`}
          aria-pressed={tool === id}
          onClick={() => choose(id)}
        >
          <Icon aria-hidden="true" />
        </button>
      ))}
      <Opener
        below
        role="menu"
        className="view-menu strip-colours"
        label={t("annotate.colour")}
        trigger={opens(t("annotate.colour"), <Swatch color={style.color} />)}
      >
        {annotationColors(scheme).map(({ value, key }) => (
          <button
            type="button"
            key={value}
            role="menuitemradio"
            aria-label={t(key)}
            aria-checked={value === style.color}
            onClick={() => annotation.selectColor(value)}
          >
            <Swatch color={value} />
          </button>
        ))}
        <button
          type="button"
          role="menuitem"
          aria-label={t("annotate.customColour")}
          onClick={() => picker.current.showPicker()}
        >
          <Swatch color="conic-gradient(#ff2d55, #ffe600, #39ff14, #00e5ff, #2979ff, #d500f9, #ff2d55)" />
        </button>
      </Opener>
      <input
        ref={picker}
        type="color"
        className="strip-picker"
        defaultValue="#ff2d55"
        tabIndex={-1}
        aria-hidden="true"
      />
      <Opener
        below
        role="menu"
        className="view-menu strip-weights"
        label={t("annotate.strokeWidth")}
        trigger={opens(
          t("annotate.strokeWidth"),
          <svg viewBox="0 0 16 16" stroke="currentColor" strokeLinecap="round" aria-hidden="true">
            <path d="M2.5 3h11" strokeWidth={1} />
            <path d="M2.5 7.5h11" strokeWidth={2} />
            <path d="M2.5 12.5h11" strokeWidth={3.5} />
          </svg>,
        )}
      >
        {ANNOTATION_STROKE_WIDTHS.map(({ value, key }) => (
          <button
            type="button"
            key={value}
            role="menuitemradio"
            aria-label={t(key)}
            aria-checked={value === style.strokeWidth}
            onClick={() => annotation.selectStrokeWidth(value)}
          >
            <span>
              <Weight width={value} />
            </span>
            {value === style.strokeWidth && <Check aria-hidden="true" />}
          </button>
        ))}
      </Opener>
      {!flat && (
        <Opener
          below
          role="menu"
          className="view-menu strip-menu"
          label={t("annotate.placement")}
          trigger={opens(t("annotate.placement"), <placed.Icon aria-hidden="true" />)}
        >
          <small>{t("annotate.placement")}</small>
          {ANNOTATION_PLACEMENTS.map(({ value, key, Icon }) => (
            <button
              type="button"
              key={value}
              role="menuitemradio"
              aria-checked={value === style.placement}
              onClick={() => annotation.selectPlacement(value)}
            >
              <Icon aria-hidden="true" />
              <span>{t(key)}</span>
              {value === style.placement && <Check aria-hidden="true" />}
            </button>
          ))}
        </Opener>
      )}
      {act(t("annotate.undo"), keys.undo, Undo2, annotation.canUndo, annotation.undo)}
      {act(t("annotate.redo"), keys.redo, Redo2, annotation.canRedo, annotation.redo)}
      {act(t("annotate.clear"), "", Trash2, annotation.hasContent, annotation.clear)}
    </div>
  );
}
