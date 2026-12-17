import { Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import ViewPlaneControl from "../../../../text-to-cad/packages/ui/src/renderers/kit/camera/ViewPlaneControl.js";
import {
  VIEW_PLANE_FACES,
  VIEW_PLANE_FACE_BY_ID,
} from "../../../../text-to-cad/packages/ui/src/renderers/kit/camera/viewportCameraKit.js";
import {
  NxIcon,
  NxIconSprite,
} from "../../../../text-to-cad/packages/ui/src/lib/nxIcons.generated.jsx";
import { cameraOrientation, cubeAngles } from "./cubeCamera";

const tools = [
  ["sketch", "Sketch", "sketch.create"],
  ["extrude", "Extrude", "solid.extrude"],
  ["revolve", "Revolve", "solid.revolve"],
  ["hole", "Hole", "solid.hole"],
  ["blend", "Fillet", "solid.fillet"],
  ["chamfer", "Chamfer", "solid.chamfer"],
  ["shell", "Shell", "solid.shell"],
  ["measure", "Measure", "inspect.measure"],
];

export function StudioControls({ app, ready, scheme, canvas }) {
  const [orientation, setOrientation] = useState(null);
  const [query, setQuery] = useState("");
  const [problem, setProblem] = useState("");
  const camera = useRef(null);
  const drag = useRef(null);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    let timer;
    let previousView;
    let previousCamera;
    const sample = async () => {
      try {
        const { views } = await app.request("engine.execute", {
          command: "tab.view.list",
          params: {},
        });
        if (cancelled) return;
        const view = views.find((candidate) => candidate.active && candidate.kind === "model");
        if (!view) {
          previousCamera = undefined;
          setOrientation(null);
          return;
        }
        if (view.id !== previousView) {
          await app.request("engine.execute", {
            command: "view.set_compass",
            params: { view: view.id, on: false },
          });
          if (cancelled) return;
          previousView = view.id;
        }
        const [next, interaction] = await Promise.all([
          app.request("ui.camera"),
          app.request("ui.selection"),
        ]);
        if (cancelled) return;
        camera.current = next;
        const key = JSON.stringify([
          next.yaw,
          next.pitch,
          next.roll,
          next.frame,
          next.up,
          Boolean(interaction.dialog),
        ]);
        if (key !== previousCamera) {
          previousCamera = key;
          setOrientation(interaction.dialog ? null : cameraOrientation(next));
        }
      } catch {
        if (!cancelled) setOrientation(null);
      } finally {
        if (!cancelled) timer = window.setTimeout(sample, 180);
      }
    };
    void sample();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [app, ready]);

  async function act(method, params) {
    setProblem("");
    try {
      await app.request(method, params);
      canvas()?.focus();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
  }

  return (
    <>
      <NxIconSprite />
      <div className="studio-cad-tools" role="toolbar" aria-label="Modeling tools">
        {tools.map(([icon, label, command]) => (
          <button
            key={command}
            type="button"
            disabled={!ready}
            onClick={() => void act("ui.start", { command })}
          >
            <NxIcon name={icon} />
            <span>{label}</span>
          </button>
        ))}
      </div>
      {ready && orientation && (
        <div className="studio-cube">
          <ViewPlaneControl
            showViewPlane
            meshData
            viewPlaneSize={100}
            viewPlaneOffsetRight={0}
            viewPlaneOffsetTop={0}
            scheme={scheme}
            viewPlaneFaces={VIEW_PLANE_FACES}
            orientation={{ subscribe: () => () => {}, getSnapshot: () => orientation }}
            activateViewPlaneFace={(id) => {
              const direction = VIEW_PLANE_FACE_BY_ID[id]?.direction;
              const current = camera.current;
              if (direction && current) void act("ui.camera", cubeAngles(direction, current));
            }}
            orbitViewCube={(dx, dy, start) => {
              if (start) drag.current = camera.current;
              if (!drag.current) return;
              const pitch = Math.max(
                -Math.PI / 2 + 0.001,
                Math.min(Math.PI / 2 - 0.001, drag.current.pitch + dy * 0.012),
              );
              const next = { yaw: drag.current.yaw + dx * 0.012, pitch };
              drag.current = { ...drag.current, ...next };
              void app.request("ui.camera", next).catch(() => {});
            }}
          />
        </div>
      )}
      <form
        className="studio-command"
        onSubmit={(event) => {
          event.preventDefault();
          if (!ready) return;
          void act("ui.palette", { text: query.trim() });
          setQuery("");
        }}
      >
        <Search aria-hidden="true" />
        <input
          aria-label="Search SolidCraft commands"
          value={query}
          maxLength={160}
          disabled={!ready}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search commands…"
        />
        <button type="submit" disabled={!ready} aria-label="Open command search">
          ↵
        </button>
      </form>
      {problem && (
        <div className="studio-control-error" role="alert">
          {problem}
        </div>
      )}
    </>
  );
}
