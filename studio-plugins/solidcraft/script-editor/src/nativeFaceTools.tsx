import { useRef, useState } from "react";
import { PenLine, Plus, X } from "lucide-react";
import type { Bridge } from "../../editor/src/bridge";
import { captureCanvas } from "./capture";
import type { SolidCraft } from "./runtime";
import type { NativeFaceContext } from "./studioContext";

export function NativeFaceTools({
  face,
  bridge,
  app,
  owns,
}: {
  face: NativeFaceContext;
  bridge: Bridge;
  app: SolidCraft;
  owns: () => boolean;
}) {
  const [annotating, setAnnotating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ink = useRef<HTMLCanvasElement>(null);
  const viewport = document.getElementById("solidcraft_canvas");
  const width = viewport?.clientWidth ?? window.innerWidth;
  const height = viewport?.clientHeight ?? window.innerHeight;
  async function add() {
    setBusy(true);
    setError("");
    try {
      const content: unknown[] = [
        {
          type: "text",
          text: [`File: ${face.path}`, "References:", ...face.references].join("\n"),
          _meta: { "openai/title": "CAD face selection" },
        },
      ];
      if (ink.current)
        content.push({
          type: "image",
          mimeType: "image/png",
          data: await captureCanvas(ink.current),
          _meta: { "openai/title": "CAD face annotation" },
        });
      if (!owns()) return;
      await bridge.addContext(content);
      if (!owns()) return;
      setAnnotating(false);
      await app.request("engine.execute", { command: "select.set", params: { items: [] } });
    } catch (e) {
      if (owns()) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (owns()) setBusy(false);
    }
  }
  return (
    <>
      {annotating && (
        <canvas
          ref={ink}
          className="face-ink"
          aria-label="Draw on selected face"
          width={width}
          height={height}
          onPointerDown={(event) => {
            if (busy || event.button !== 0) return;
            const canvas = event.currentTarget;
            canvas.setPointerCapture(event.pointerId);
            const ctx = canvas.getContext("2d")!;
            ctx.beginPath();
            ctx.moveTo(event.nativeEvent.offsetX, event.nativeEvent.offsetY);
            ctx.lineWidth = 3;
            ctx.lineCap = "round";
            ctx.lineJoin = "round";
            ctx.strokeStyle = "#ff4765";
          }}
          onPointerMove={(event) => {
            const canvas = event.currentTarget;
            if (!canvas.hasPointerCapture(event.pointerId)) return;
            const ctx = canvas.getContext("2d")!;
            ctx.lineTo(event.nativeEvent.offsetX, event.nativeEvent.offsetY);
            ctx.stroke();
          }}
        />
      )}
      <div
        role="toolbar"
        aria-label="Selection"
        className="face-tools"
        style={{
          left: Math.max(100, Math.min(width - 100, face.anchor[0])),
          top: Math.max(52, face.anchor[1] - 42),
        }}
      >
        {annotating ? (
          <button type="button" disabled={busy} onClick={() => setAnnotating(false)}>
            <X /> Cancel
          </button>
        ) : (
          <button type="button" disabled={busy} onClick={() => setAnnotating(true)}>
            <PenLine /> Annotate
          </button>
        )}
        <button type="button" disabled={busy} onClick={() => void add()}>
          <Plus /> Add to context
        </button>
        {error && <span role="alert">{error}</span>}
      </div>
    </>
  );
}
