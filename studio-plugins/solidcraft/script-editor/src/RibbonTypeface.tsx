// @effect-diagnostics globalTimers:off - This browser-only paint layer follows the native renderer.
import { useEffect, useRef, useState } from "react";
import { fittedRibbonTabs, fittedTextScale, type RibbonHandle } from "./ribbonTabMetrics";
import type { SolidCraft } from "./runtime";

type Paint = {
  readonly toolbar: string;
  readonly text: string;
  readonly hover: string;
  readonly selected_ink: string;
  readonly accent_soft: string;
};

export function RibbonTypeface({
  app,
  font,
  palette,
}: {
  app: SolidCraft;
  font: string;
  palette: Paint;
}) {
  const layer = useRef<HTMLCanvasElement>(null);
  const [tabs, setTabs] = useState<ReturnType<typeof fittedRibbonTabs>>([]);

  useEffect(() => {
    let stopped = false;
    let timer: number;
    let previous = "";
    async function sample() {
      try {
        const [handles, status] = await Promise.all([
          app.request<RibbonHandle[]>("ui.handles", { prefix: "" }),
          app.request<{
            ui: { tab: string; layout: string; paletteOpen: boolean };
            viewport: [number, number, number, number];
            file_dialog_open?: boolean;
          }>("ui.inspect"),
        ]);
        if (stopped) return;
        const next =
          status.ui.tab === "MODEL" &&
          status.ui.layout === "compact" &&
          !status.ui.paletteOpen &&
          !status.file_dialog_open
            ? fittedRibbonTabs(handles, status.viewport[2])
            : [];
        const key = JSON.stringify(next);
        if (key !== previous) {
          previous = key;
          setTabs(next);
        }
      } catch {
        if (!stopped && previous !== "") {
          previous = "";
          setTabs([]);
        }
      } finally {
        if (!stopped) timer = window.setTimeout(sample, 240);
      }
    }
    void sample();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [app]);

  useEffect(() => {
    const canvas = layer.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    let hovered = "";
    let frame = 0;
    function paint() {
      if (!canvas || !context) return;
      const dpr = window.devicePixelRatio;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.textAlign = "center";
      context.textBaseline = "middle";
      for (const tab of tabs) {
        const active = tab.id === "MODEL";
        context.fillStyle = active
          ? palette.accent_soft
          : hovered === tab.id
            ? palette.hover
            : palette.toolbar;
        // Cover the native ink within the tile, leaving its edges and corners.
        context.fillRect(tab.x - tab.width / 2 - 2, tab.y - 8, tab.width + 4, 16);
        context.font = `${active ? 600 : 400} 13px ${font}`;
        context.fillStyle = active ? palette.selected_ink : palette.text;
        const advance = context.measureText(tab.label).width;
        context.save();
        context.translate(tab.x, tab.y);
        context.scale(fittedTextScale(tab.width, advance), 1);
        context.fillText(tab.label, 0, 0);
        context.restore();
      }
    }
    function move(event: PointerEvent) {
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      const next =
        tabs.find((tab) => x >= tab.left && x <= tab.right && Math.abs(y - tab.y) <= 11)?.id ?? "";
      if (hovered === next) return;
      hovered = next;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(paint);
    }
    paint();
    const resize = new ResizeObserver(paint);
    resize.observe(canvas);
    window.addEventListener("pointermove", move);
    return () => {
      resize.disconnect();
      window.removeEventListener("pointermove", move);
      cancelAnimationFrame(frame);
    };
  }, [font, palette, tabs]);

  return (
    <canvas
      ref={layer}
      className="ribbon-typeface"
      aria-hidden="true"
      data-fitted-labels={tabs.length}
    />
  );
}
