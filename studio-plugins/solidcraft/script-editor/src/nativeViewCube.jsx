import { useEffect, useRef, useState } from "react";
import ViewPlaneControl from "../../../../text-to-cad/packages/ui/src/renderers/kit/camera/ViewPlaneControl.js";
import {
  VIEW_PLANE_FACES,
  VIEW_PLANE_FACE_BY_ID,
} from "../../../../text-to-cad/packages/ui/src/renderers/kit/camera/viewportCameraKit.js";
import { cameraOrientation, cubeAngles } from "./cubeCamera";

// The native axes have a 116-point box. Its published Home point is 37 points
// left and 37 up from the compass centre, which is lifted 4 points in the box.
const SIZE = 116;

export function NativeViewCube({ app, scheme }) {
  const [cube, setCube] = useState(null);
  const camera = useRef(null);
  useEffect(() => {
    let stopped = false;
    let timer;
    let replacing;
    let previous = "";
    const setCompass = (view, on) =>
      app.request("engine.execute", { command: "view.set_compass", params: { view, on } });
    async function sample() {
      try {
        const [{ views }, status] = await Promise.all([
          app.request("engine.execute", { command: "tab.view.list", params: {} }),
          app.request("ui.inspect"),
        ]);
        if (stopped) return;
        const view = views.find((entry) => entry.active && entry.kind === "model");
        const signature = JSON.stringify([
          view?.id,
          status.viewport,
          status.ui.layout,
          Boolean(status.dialog),
        ]);
        if (replacing && replacing.signature !== signature) {
          await setCompass(replacing.view, true);
          replacing = undefined;
          // Let the native compass publish the new Home anchor first.
          setCube(null);
          previous = "";
          return;
        }
        if (!view || status.ui.layout !== "compact") return;
        if (!replacing) {
          const handles = await app.request("ui.handles", { prefix: "axis_view:home" });
          if (stopped) return;
          const home = handles.find((handle) => handle.name === "axis_view:home");
          if (!home) return;
          await setCompass(view.id, false);
          if (stopped) {
            void setCompass(view.id, true).catch(() => {});
            return;
          }
          replacing = { signature, view: view.id, x: home.x - 21, y: home.y - 17 };
        }
        const next = await app.request("ui.camera");
        if (stopped) return;
        camera.current = next;
        const key = JSON.stringify([next.yaw, next.pitch, next.roll, next.up, next.frame]);
        if (key !== previous) {
          previous = key;
          setCube({ x: replacing.x, y: replacing.y, orientation: cameraOrientation(next) });
        }
      } catch {
        if (!stopped) setCube(null);
      } finally {
        if (!stopped) timer = window.setTimeout(sample, 240);
      }
    }
    void sample();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      if (replacing) void setCompass(replacing.view, true).catch(() => {});
    };
  }, [app]);

  if (!cube) return null;
  return (
    <div
      className="native-view-cube"
      style={{ left: cube.x, top: cube.y, width: SIZE, height: SIZE }}
    >
      <ViewPlaneControl
        showViewPlane
        meshData
        viewPlaneOffsetLeft={0}
        viewPlaneOffsetTop={0}
        viewPlaneSize={SIZE}
        scheme={scheme}
        viewPlaneFaces={VIEW_PLANE_FACES}
        orientation={{ subscribe: () => () => {}, getSnapshot: () => cube.orientation }}
        activateViewPlaneFace={(id) => {
          const direction = VIEW_PLANE_FACE_BY_ID[id]?.direction;
          if (direction && camera.current) {
            void app.request("ui.camera", cubeAngles(direction, camera.current)).catch(() => {});
          }
        }}
      />
    </div>
  );
}
