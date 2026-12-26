import { useImperativeHandle, useRef, useState } from "react";
import { Check, ChevronDown, X } from "lucide-react";
import { OrthographicProjectionIcon } from "../../../../text-to-cad/packages/ui/src/renderers/kit/camera/ProjectionModeIcons.js";
import { PreviewIcon } from "../../../../text-to-cad/packages/ui/src/renderers/kit/shell/PreviewIcon.jsx";
import { ToolModeIcon } from "../../../../text-to-cad/packages/ui/src/renderers/kit/tools/select/modeGlyphs.jsx";
import { drawStripTool, toolFamily, useAnnotationSession, useI18n } from "./annotation.js";
import { DrawRow, Markup } from "./Markup.jsx";
import { focusModel, Opener } from "./Opener.jsx";
import { PICK_FILTERS, PICK_MODES, pickBadge } from "./picking";

// The Studio viewer's tool strip (`renderers/kit/tools/FloatingToolBar.js`) working SolidCraft: the
// tools every view has. A view's own tools are in the ribbon.

export const MEASURE = "inspect.measure";

function SelectMenu({ view, pick, t }) {
  const faces = view.pickMode === "faces";
  return (
    <Opener
      below
      role="menu"
      className="view-menu strip-menu"
      label={t("select.filter")}
      trigger={{
        className: "strip-more",
        "aria-label": "What a click picks",
        "data-tip": "What a click picks",
        children: <ChevronDown aria-hidden="true" />,
      }}
    >
      <small>What a click picks</small>
      {PICK_MODES.map(([mode, label]) => (
        <button
          type="button"
          key={mode}
          role="menuitemradio"
          aria-checked={mode === view.pickMode}
          onClick={() => pick({ pickMode: mode })}
        >
          <span>{label}</span>
          {mode === view.pickMode && <Check aria-hidden="true" />}
        </button>
      ))}
      {faces && (
        <>
          <hr />
          {PICK_FILTERS.map(([id, label]) => {
            const on = !view.pickOff.includes(id);
            return (
              <button
                type="button"
                key={id}
                role="menuitemcheckbox"
                aria-checked={on}
                data-stays=""
                onClick={() =>
                  pick({
                    pickOff: on
                      ? [...view.pickOff, id]
                      : view.pickOff.filter((other) => other !== id),
                  })
                }
              >
                <span>{label}</span>
                {on && <Check aria-hidden="true" />}
              </button>
            );
          })}
        </>
      )}
    </Opener>
  );
}

/** The switches a view of the model has, as the viewer's Display card lays them out. */
function DisplayCard({ view, set, close, t }) {
  const rows = [
    ["showGrid", t("display.showGrid"), true],
    ["showOrigin", "Show origin", false],
    ["showSketches", "Show sketches", true],
  ];
  return (
    <div
      className="display-card"
      role="dialog"
      aria-label={t("display.label")}
      onKeyDown={(event) => {
        if (event.key === "Escape") close();
      }}
    >
      <header>
        <span>{t("display.label")}</span>
        <button type="button" aria-label={t("display.close")} onClick={close}>
          <X aria-hidden="true" />
        </button>
      </header>
      {rows.map(([key, label]) => (
        <label key={key}>
          <span>{label}</span>
          <input
            type="checkbox"
            role="switch"
            checked={view[key]}
            onChange={(event) => set({ [key]: event.target.checked })}
          />
        </label>
      ))}
      <footer>
        <button
          type="button"
          disabled={rows.every(([key, , usual]) => view[key] === usual)}
          onClick={() => set(Object.fromEntries(rows.map(([key, , usual]) => [key, usual])))}
        >
          {t("settings.reset")}
        </button>
      </footer>
    </div>
  );
}

/**
 * The strip at the top of the view, centred in what the Browser leaves of it, with Draw's row under
 * it. `view` is what SolidCraft last said of itself; none while its own sheet or menu is up.
 */
export function ToolStrip({
  app,
  view,
  held,
  scheme,
  lens,
  onInked,
  panel,
  preview,
  previewing,
  ref,
}) {
  const { t } = useI18n();
  const [mode, setMode] = useState(null);
  const [display, setDisplay] = useState(false);
  const annotation = useAnnotationSession(mode);
  const markup = useRef(null);
  // What was just pressed shows at once, before SolidCraft is next asked.
  const [ahead, setAhead] = useState({});
  const [seen, setSeen] = useState(view);
  if (view !== seen) {
    setSeen(view);
    setAhead({});
    // A command started from anywhere puts the drawing tool down.
    if (view?.command && !seen?.command) setMode(null);
  }
  useImperativeHandle(ref, () => ({
    canvas: () => markup.current?.canvas() ?? null,
    follow: () => markup.current?.follow(),
    clear() {
      markup.current?.clear();
      setMode(null);
    },
  }));
  const ink = (
    <Markup
      ref={markup}
      app={app}
      annotation={annotation}
      drawing={Boolean(mode) && Boolean(view) && !held && !previewing}
      hidden={previewing}
      lens={lens}
      onInked={onInked}
      choose={choose}
      leave={() => {
        setMode(null);
        focusModel();
      }}
    />
  );
  function choose(id) {
    annotation.selectTool(id);
    setMode(toolFamily(id));
  }
  if (!view || previewing) return ink;

  const now = { ...view, ...ahead };
  const model = view.kind === "model";
  const set = (patch) => {
    setAhead({ ...ahead, ...patch });
    void app.request("ui.set", patch).catch(() => {});
  };
  const measuring = now.command === MEASURE;
  const leaveCommand = () => {
    setAhead({ ...ahead, command: null });
    return app.request("ui.key", { key: "Escape" }).catch(() => {});
  };
  const select = () => {
    if (now.command) void leaveCommand();
    setMode(null);
    focusModel();
  };
  const measure = () => {
    setMode(null);
    focusModel();
    if (measuring) return void leaveCommand();
    setAhead({ ...ahead, command: MEASURE });
    void app.request("ui.start", { command: MEASURE }).catch(() => {});
  };
  const pen = drawStripTool({
    toolMode: mode,
    annotation,
    t,
    takeFamily(family) {
      if (mode) return select();
      if (now.command) void leaveCommand();
      setMode(family);
    },
  });
  const tile = (label, icon, onClick, pressed, tip = label) => (
    <button
      type="button"
      className="strip-tool"
      aria-label={label}
      data-tip={tip}
      aria-pressed={pressed}
      onClick={onClick}
    >
      {icon}
    </button>
  );
  const selecting = !mode && !now.command;
  const selectTile = tile(
    t("tool.select"),
    <ToolModeIcon tool="select" mode={model ? pickBadge(now) : null} aria-hidden="true" />,
    select,
    selecting,
  );
  return (
    <>
      {ink}
      <div
        className="tool-strips"
        inert={held}
        style={{
          top: view.top + 8,
          "--tree-left": `${view.left}px`,
          "--tree-right": `${view.right}px`,
        }}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || !display) return;
          setDisplay(false);
          event.stopPropagation();
        }}
      >
        <div className="tool-strip" role="group" aria-label={t("toolbar.tools")}>
          {model && !view.rendering ? (
            <span className="strip-split" data-active={selecting || undefined}>
              {selectTile}
              <SelectMenu
                view={now}
                t={t}
                pick={(patch) => {
                  if (!selecting) select();
                  set(patch);
                }}
              />
            </span>
          ) : (
            selectTile
          )}
          {tile(pen.label, pen.icon, pen.onSelect, pen.active, pen.tooltip)}
          {model &&
            !view.rendering &&
            tile(
              t("tool.measure"),
              <ToolModeIcon tool="measure" mode={null} aria-hidden="true" />,
              measure,
              measuring,
            )}
          {panel &&
            tile(
              view.browser ? "Hide panel" : "Show panel",
              <svg
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.33"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <rect x="1" y="2" width="14" height="12" rx="3" />
                <path d="M5 5v6" />
              </svg>,
              panel,
            )}
          {model &&
            tile(
              t("display.label"),
              <OrthographicProjectionIcon aria-hidden="true" />,
              () => setDisplay(!display),
              display,
            )}
          {model && tile("Preview", <PreviewIcon aria-hidden="true" />, preview)}
        </div>
        {mode && (
          <DrawRow annotation={annotation} scheme={scheme} flat={!model} choose={choose} t={t} />
        )}
      </div>
      {display && model && (
        <div
          className="display-place"
          inert={held}
          style={{ top: view.top + 5, right: view.right + 5 }}
        >
          <DisplayCard view={now} set={set} close={() => setDisplay(false)} t={t} />
        </div>
      )}
    </>
  );
}
