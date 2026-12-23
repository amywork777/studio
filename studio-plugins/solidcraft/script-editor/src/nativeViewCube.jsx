import { useEffect, useRef, useState } from "react";
import ViewPlaneControl from "../../../../text-to-cad/packages/ui/src/renderers/kit/camera/ViewPlaneControl.js";
import {
  VIEW_PLANE_FACES,
  VIEW_PLANE_FACE_BY_ID,
  createViewPlaneOrientationStore,
  getActiveViewPlaneFaceId,
} from "../../../../text-to-cad/packages/ui/src/renderers/kit/camera/viewportCameraKit.js";
import { cameraOrientation } from "./cubeCamera";
import { ViewColumn } from "./ViewColumn.jsx";
import { mountNativeViewportCamera, viewerControlsHost } from "./nativeViewportCamera";

export function setNativeViewerControls(value) {
  viewerControlsHost.set(value);
}

// The native axes have a 116-point box. Its published Home point is 37 points
// left and 37 up from the compass centre, which is lifted 4 points in the box.
const NATIVE_SIZE = 116;
/** That box's corner beside the chat, from the canvas's top right: no toolbar moves it there. */
const NARROW = { right: 120, top: 4 };
// The size Studio's other views draw it, in the same corner.
const SIZE = 82;
const RIGHT = 2;
const UP = 6;
/** The Browser's width, and History's height along the bottom. */
const BROWSER = 250;
const HISTORY = 41;
/** Half of the floating command search. */
const SEARCH = 82;

const compass = (app, view, on) =>
  app.request("engine.execute", { command: "view.set_compass", params: { view, on } });

export async function hideNativeCube(app) {
  const { views } = await app.request("engine.execute", { command: "tab.view.list", params: {} });
  const view = views.find((entry) => entry.active && entry.kind === "model");
  if (view) await compass(app, view.id, false);
}

export function NativeViewCube({ app, path, held, scheme, drop, onCamera }) {
  const [shown, setShown] = useState(null);
  const [cube, setCube] = useState(null);
  const [active, setActive] = useState("");
  const [orientation] = useState(() => createViewPlaneOrientationStore());
  const controller = useRef(null);
  const narrow = drop > 0;
  useEffect(() => {
    if (held) return;
    const canvas = document.getElementById("solidcraft_canvas");
    if (!canvas) return;
    let stopped = false;
    let timer;
    let replacing;
    let hidden;
    const input = mountNativeViewportCamera(app, canvas, (camera) => {
      orientation.set(cameraOrientation(camera));
      setActive(getActiveViewPlaneFaceId(input.runtime));
      onCamera?.();
    });
    controller.current = input;
    const setCompass = (view, on) => compass(app, view, on);
    async function sample() {
      try {
        const [{ views }, status, camera] = await Promise.all([
          app.request("engine.execute", { command: "tab.view.list", params: {} }),
          app.request("ui.inspect"),
          app.request("ui.camera"),
        ]);
        if (stopped) return;
        const front = views.find((entry) => entry.active);
        const view = front?.kind === "model" ? front : undefined;
        // Studio's view column stands in for SolidCraft's bar.
        if (status.ui.showNavigationBar)
          void app
            .request("engine.execute", {
              command: "view.navigation_bar",
              params: { visible: false },
            })
            .catch(() => {});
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
        const handles = status.ui.showBrowser
          ? await app.request("ui.handles", { prefix: "browser:" })
          : [];
        if (stopped) return;
        const browser = handles.find(
          ({ name }) => name === "browser:magnifier" || name === "browser:search:clear",
        );
        const covered =
          status.home ||
          status.dialog ||
          status.render?.active ||
          status.file_dialog_open ||
          status.windows?.length;
        const sheet = front?.kind === "sheet" && status.sheet_page?.zoom > 0;
        const [search] = sheet ? await app.request("ui.handles", { prefix: "palette:search" }) : [];
        if (stopped) return;
        const next =
          covered || !(view || sheet)
            ? null
            : {
                kind: front.kind,
                style: status.ui.visualStyle,
                perspective: camera?.fov > 0,
                zoom: status.sheet_page?.zoom,
                viewport: status.viewport,
                // SolidCraft's floating search reaches the corner in some layouts.
                below: search?.x + SEARCH > canvas.clientWidth - 62,
                right: browser?.x > canvas.clientWidth / 2 ? BROWSER : 0,
              };
        const drawn = JSON.stringify(next);
        setShown((now) => (JSON.stringify(now) === drawn ? now : next));
        if (modeling) {
          input.sync(camera, status.viewport, {
            browser,
            historyTop: status.ui.showTimeline ? canvas.clientHeight - HISTORY : undefined,
          });
        } else {
          input.sync(null, null);
        }
        if (narrow) {
          if (!view || status.ui.layout !== "compact") return;
          if (hidden !== view.id) await setCompass(view.id, false);
          hidden = view.id;
          const at = { x: canvas.clientWidth - NARROW.right, y: NARROW.top };
          if (!stopped) setCube((now) => (now?.x === at.x && now.y === at.y ? now : at));
          return;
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
          if (!home) {
            // Its place under the full ribbon is only told while it shows.
            await setCompass(view.id, true);
            return;
          }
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
    };
  }, [app, orientation, onCamera, held, narrow]);

  return (
    <>
      {shown && (
        <ViewColumn
          app={app}
          path={path}
          held={held}
          view={shown}
          toggleProjection={() => controller.current?.toggleProjection()}
        />
      )}
      {cube && (
        <div
          className="native-view-cube"
          inert={held}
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
      )}
    </>
  );
}
