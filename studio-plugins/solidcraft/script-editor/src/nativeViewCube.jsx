import { useEffect, useRef, useState } from "react";
import ViewPlaneControl from "../../../../text-to-cad/packages/ui/src/renderers/kit/camera/ViewPlaneControl.js";
import {
  VIEW_PLANE_FACES,
  VIEW_PLANE_FACE_BY_ID,
  createViewPlaneOrientationStore,
  getActiveViewPlaneFaceId,
} from "../../../../text-to-cad/packages/ui/src/renderers/kit/camera/viewportCameraKit.js";
import { cameraOrientation } from "./cubeCamera";
import { mountNativeViewportCamera, viewerControlsHost } from "./nativeViewportCamera";

export function setNativeViewerControls(value) {
  viewerControlsHost.set(value);
}

// The native axes have a 116-point box. Its published Home point is 37 points
// left and 37 up from the compass centre, which is lifted 4 points in the box.
const NATIVE_SIZE = 116;
// The size Studio's other views draw it, in the same corner.
const SIZE = 82;
const RIGHT = 2;
const UP = 6;

export function NativeViewCube({ app, scheme, drop, onCamera }) {
  const [cube, setCube] = useState(null);
  const [active, setActive] = useState("");
  const [orientation] = useState(() => createViewPlaneOrientationStore());
  const controller = useRef(null);
  useEffect(() => {
    const canvas = document.getElementById("solidcraft_canvas");
    if (!canvas) return;
    let stopped = false;
    let timer;
    let replacing;
    const input = mountNativeViewportCamera(app, canvas, (camera) => {
      orientation.set(cameraOrientation(camera));
      setActive(getActiveViewPlaneFaceId(input.runtime));
      onCamera?.();
    });
    controller.current = input;
    const setCompass = (view, on) =>
      app.request("engine.execute", { command: "view.set_compass", params: { view, on } });
    async function sample() {
      try {
        const [{ views }, status, camera] = await Promise.all([
          app.request("engine.execute", { command: "tab.view.list", params: {} }),
          app.request("ui.inspect"),
          app.request("ui.camera"),
        ]);
        if (stopped) return;
        const view = views.find((entry) => entry.active && entry.kind === "model");
        // Drawing, flat views and native modeling gestures use their own tools.
        const modeling =
          view &&
          !status.home &&
          !status.tool &&
          !status.dialog &&
          !status.forms_prototype?.active &&
          !status.render?.active &&
          !status.file_dialog_open &&
          !status.windows?.length &&
          !status.ui.paletteOpen &&
          status.ui.tab !== "SKETCH";
        if (modeling) {
          const [browser, nav] = await Promise.all([
            status.ui.showBrowser ? app.request("ui.handles", { prefix: "browser:" }) : [],
            status.ui.showNavigationBar ? app.request("ui.handles", { prefix: "nav:slot:" }) : [],
          ]);
          if (stopped) return;
          input.sync(camera, status.viewport, {
            browser: browser.find(
              ({ name }) => name === "browser:magnifier" || name === "browser:search:clear",
            ),
            navigation: nav,
            historyTop: status.ui.showTimeline && nav.length ? nav[0].y + 20 : undefined,
          });
        } else {
          input.sync(null, null);
        }
        const signature = JSON.stringify([view?.id, status.viewport, status.ui.layout]);
        if (replacing && replacing.signature !== signature) {
          await setCompass(replacing.view, true);
          replacing = undefined;
          // Let the native compass publish the new Home anchor first.
          if (stopped) return;
          setCube(null);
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
          setCube({ x: replacing.x, y: replacing.y });
        }
      } catch {
        if (!stopped) input.sync(null, null);
      } finally {
        if (!stopped) timer = window.setTimeout(sample, 160);
      }
    }
    void sample();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      controller.current = null;
      input.dispose();
      if (replacing) void setCompass(replacing.view, true).catch(() => {});
    };
  }, [app, orientation, onCamera]);

  if (!cube) return null;
  return (
    <div
      className="native-view-cube"
      style={{
        left: cube.x + NATIVE_SIZE - SIZE + RIGHT,
        top: cube.y + drop - UP,
        width: SIZE,
        height: SIZE,
      }}
    >
      <ViewPlaneControl
        showViewPlane
        meshData
        viewPlaneOffsetLeft={0}
        viewPlaneOffsetTop={0}
        viewPlaneSize={SIZE}
        scheme={scheme}
        viewPlaneFaces={VIEW_PLANE_FACES}
        activeViewPlaneFace={active}
        orientation={orientation}
        activateViewPlaneFace={(id) => {
          const preset = VIEW_PLANE_FACE_BY_ID[id];
          if (preset) controller.current?.activate(preset);
        }}
        orbitViewCube={(dx, dy, starts) => controller.current?.orbit(dx, dy, starts)}
      />
    </div>
  );
}
