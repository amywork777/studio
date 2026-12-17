import { useEffect, useState } from "react";
import {
  NxIcon,
  NxIconSprite,
} from "../../../../text-to-cad/packages/ui/src/lib/nxIcons.generated.jsx";

const artwork = {
  "sketch.create": "sketch",
  "solid.extrude": "extrude",
  "solid.revolve": "revolve",
  "solid.hole": "hole",
  "solid.fillet": "blend",
  "solid.chamfer": "chamfer",
  "solid.shell": "shell",
  "solid.move": "move",
  "solid.mirror": "mirror",
  "parameters.change": "expressions",
  "construct.plane": "plane",
};

// The labeled native ribbon paints a 28-point icon 16 points below the start
// of its 60-point command tile. Use its published tile centers and keep the
// canvas as the only hit target. Other ribbon configurations use native art.
const ICON_SIZE = 28;
const ICON_OFFSET = 16 - 60 / 2;
const LABELED_ROW_OFFSET = 47;

export function NativeRibbonIcons({ app, palette }) {
  const [icons, setIcons] = useState([]);
  useEffect(() => {
    let cancelled = false;
    let timer;
    let previous = "";
    const sample = async () => {
      try {
        const [handles, { ui, dialog, file_dialog_open: fileDialog }] = await Promise.all([
          app.request("ui.handles", { prefix: "" }),
          app.request("ui.inspect"),
        ]);
        if (cancelled) return;
        const tab = handles.find((item) => item.name === "tab:MODEL");
        const next = [];
        if (
          tab &&
          ui.tab === "MODEL" &&
          ui.layout === "compact" &&
          !ui.paletteOpen &&
          !dialog &&
          !fileDialog
        ) {
          for (const { name, x, y } of handles) {
            if (!name.startsWith("toolbar:") || y - tab.y !== LABELED_ROW_OFFSET) continue;
            const id = name.slice("toolbar:".length);
            if (Object.hasOwn(artwork, id)) next.push({ id, x, y: y + ICON_OFFSET });
          }
        }
        const key = JSON.stringify(next);
        if (key !== previous) {
          previous = key;
          setIcons(next);
        }
      } catch {
        if (!cancelled && previous !== "") {
          previous = "";
          setIcons([]);
        }
      } finally {
        if (!cancelled) timer = window.setTimeout(sample, 240);
      }
    };
    void sample();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [app]);

  return (
    <div
      className="native-ribbon-art"
      aria-hidden="true"
      style={{
        "--nx-blue": palette.accent,
        "--nx-line": palette.toolbar,
        "--ribbon-surface": palette.toolbar,
      }}
    >
      <NxIconSprite />
      {icons.map(({ id, x, y }) => (
        <span
          key={id}
          data-native-ribbon-icon={id}
          style={{
            left: x - ICON_SIZE / 2,
            top: y - ICON_SIZE / 2,
            width: ICON_SIZE,
            height: ICON_SIZE,
          }}
        >
          <NxIcon name={artwork[id]} />
        </span>
      ))}
    </div>
  );
}
