import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  attachViewerControls,
  viewerControlsHost,
} from "../../../../text-to-cad/packages/ui/src/tab-store/viewerControlsHost";
import {
  DEFAULT_DAMPING_FACTOR,
  stepCameraTransition,
  transitionCameraToViewPreset,
} from "../../../../text-to-cad/packages/ui/src/renderers/kit/camera/runtimeCamera.js";
import {
  turnSense,
  turntableOrbitControls,
} from "../../../../text-to-cad/packages/ui/src/renderers/kit/camera/turntable.js";
import {
  VIEW_CUBE_DRAG_RAD_PER_PX,
  WHEEL_PINCH_DELTA_BOOST,
  applyOrbitDelta,
  clearKeyboardOrbitState,
  getKeyboardOrbitCommand,
  isTrackpadLikeWheelEvent,
  orbitControlsBoostsPinch,
  stepKeyboardOrbit,
} from "../../../../text-to-cad/packages/ui/src/renderers/kit/camera/viewportCameraKit.js";
import {
  ACCELERATED_WHEEL_ZOOM_SPEED,
  COARSE_POINTER_PINCH_ZOOM_SPEED,
  TRACKPAD_PINCH_ZOOM_SPEED,
  restingZoomSpeed,
} from "../../../../text-to-cad/packages/ui/src/renderers/kit/camera/zoomSpeeds.js";
import {
  isProjectionKey,
  pressZoomKey,
} from "../../../../text-to-cad/packages/ui/src/renderers/kit/tools/toolShortcuts.js";
import { cameraOrientation, cubeAngles } from "./cubeCamera";

const PAN_SPEED = 1.35;
// Camera::half_height in SolidCraft. OrbitControls stores ortho zoom separately; fold
// it back into the native camera distance before presenting a frame.
const ORTHOGRAPHIC_SCALE = 0.4;
const coarsePointer = () => matchMedia("(pointer: coarse)").matches;
const position = (event) => [event.clientX, event.clientY];
const passed = new WeakSet();

/** The person's hand on the page. */
export const hand = {
  pressed: false,
  /** A click picks something of the document's. */ picks: true,
  /** Takes the clicks while SolidCraft has nothing of the document's to pick. */ click: undefined,
};
let mounted;
let touched = -Infinity;
window.addEventListener("wheel", () => (touched = performance.now()), {
  capture: true,
  passive: true,
});

const STILL_MS = 250;
/**
 * Waits for the person to let go of the view, for work that holds the page up. A page that is never
 * let go of waits `most` ms.
 */
export async function stillHand(most = 2500) {
  const last = performance.now() + most;
  while (performance.now() < last && (hand.pressed || performance.now() - touched < STILL_MS))
    await new Promise((resolve) => setTimeout(resolve, 30));
}
// Listened for before SolidCraft starts and notes every press for itself: it would take one that
// turns the view for a press held still, and open Select Other.
for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel"])
  window.addEventListener(
    type,
    (event) => {
      hand.pressed = event.buttons > 0;
      if (hand.pressed) touched = performance.now();
      mounted?.[type](event);
    },
    { capture: true, passive: false },
  );
// Another view that opens in the middle of a drag takes the release with it, and parks this one.
for (const type of ["blur", "resize"])
  window.addEventListener(type, () => {
    hand.pressed = false;
  });

/** A press or wheel made over the view that is the view's, handed on by what covers it. */
export function passToView(event) {
  passed.add(event);
  document.getElementById("solidcraft_canvas")?.dispatchEvent(event);
}

export { viewerControlsHost };

// Only the camera and controls from Three, with the native model rectangle as their input
// surface. The SolidCraft canvas remains responsible for every drawn pixel and every hit.
export function mountNativeViewportCamera(app, canvas, onCamera) {
  const events = new AbortController();
  const surface = document.createElement("div");
  const perspective = new THREE.PerspectiveCamera();
  const orthographic = new THREE.OrthographicCamera();
  let native;
  let rect;
  let chrome;
  let cameraFrame = 0;
  let write;
  let dirty = false;
  let gesture;
  let cubeSense = 1;
  let nativeBusy = false;
  let wheelEvents = [];
  let readingWheel = false;
  let touchOwned = false;
  let stepping = false;
  const keyboardOrbitState = {
    pressedKeys: new Map(),
    directionCounts: { left: 0, right: 0, up: 0, down: 0 },
    lastFrameTime: 0,
    sense: 1,
  };

  // OrbitControls reads these from a DOM element and captures its pointers there.
  // The proxy has no layout, hit targets, canvas or renderer of its own.
  Object.defineProperties(surface, {
    clientWidth: { get: () => rect?.width || 1 },
    clientHeight: { get: () => rect?.height || 1 },
    getBoundingClientRect: { value: () => rect },
    setPointerCapture: { value: (id) => canvas.setPointerCapture(id) },
    releasePointerCapture: { value: (id) => canvas.releasePointerCapture(id) },
  });
  const Controls = turntableOrbitControls(OrbitControls);
  const controls = new Controls(perspective, surface);
  controls.zoomToCursor = true;
  controls.enableDamping = true;
  controls.dampingFactor = DEFAULT_DAMPING_FACTOR;
  const detachSettings = attachViewerControls(controls, THREE.MOUSE);
  const runtime = {
    THREE,
    camera: perspective,
    controls,
    keyboardOrbitState,
    requestFrame: schedule,
  };

  /** Takes the view as SolidCraft has it, and its input unless one of its own commands is using it. */
  function sync(camera, bounds, overlays, inUse = false) {
    take(camera, bounds, overlays);
    if (inUse) rect = undefined;
  }

  function take(camera, bounds, overlays) {
    chrome = overlays;
    if (!bounds || !camera) {
      rect = undefined;
      return;
    }
    const outer = canvas.getBoundingClientRect();
    rect = new DOMRect(outer.left + bounds[0], outer.top + bounds[1], bounds[2], bounds[3]);
    if (gesture || cameraFrame || write || readingWheel || nativeBusy) return;
    native = camera;
    const { x, y, z } = cameraOrientation(camera);
    const lens = camera.fov > 0 ? perspective : orthographic;
    const aspect = rect.width / Math.max(1, rect.height);
    lens.zoom = 1;
    if (lens.isPerspectiveCamera) {
      lens.fov = THREE.MathUtils.radToDeg(camera.fov);
      lens.aspect = aspect;
    } else {
      lens.top = camera.distance * ORTHOGRAPHIC_SCALE;
      lens.bottom = -lens.top;
      lens.right = lens.top * aspect;
      lens.left = -lens.right;
    }
    lens.updateProjectionMatrix();
    controls.target.fromArray(camera.target);
    lens.position.set(x[2], y[2], z[2]).multiplyScalar(camera.distance).add(controls.target);
    lens.up.set(x[1], y[1], z[1]);
    lens.lookAt(controls.target);
    lens.updateMatrixWorld();
    runtime.camera = controls.object = lens;
    onCamera(camera);
  }

  function publish() {
    const { camera } = runtime;
    const distance = camera.position.distanceTo(controls.target);
    if (!Number.isFinite(distance) || distance <= 0) return;
    const back = camera.position.clone().sub(controls.target).divideScalar(distance);
    const pose = {
      ...cubeAngles(back.toArray(), native, camera.up.toArray()),
      distance: camera.isOrthographicCamera
        ? camera.top / (camera.zoom * ORTHOGRAPHIC_SCALE)
        : distance,
      target: controls.target.toArray(),
    };
    onCamera({ ...native, ...pose });
    if (write) {
      dirty = true;
      return;
    }
    dirty = false;
    write = app
      .request("ui.camera", pose)
      .catch(() => {})
      .finally(() => {
        write = undefined;
        if (dirty && rect) publish();
      });
  }

  function schedule() {
    if (!cameraFrame && !events.signal.aborted) cameraFrame = requestAnimationFrame(step);
  }

  function step(now) {
    cameraFrame = 0;
    if (!rect || !native) return;
    const transitioning = Boolean(runtime.cameraTransition);
    stepping = true;
    const changing = transitioning ? stepCameraTransition(runtime, now) : controls.update();
    stepping = false;
    const keyboard = stepKeyboardOrbit(runtime, now);
    if (transitioning || changing || keyboard) publish();
    if (changing || keyboardOrbitState.pressedKeys.size) schedule();
  }

  function interrupt() {
    runtime.cameraTransition = null;
    // Finish at this pose, discarding any residual turn or pan from the earlier gesture.
    if (controls._turn) controls._turn.sideways = controls._turn.vertical = 0;
    controls._panOffset.set(0, 0, 0);
  }

  function canUse(event) {
    if (!rect || !native || event.target !== canvas) return false;
    const { clientX: x, clientY: y } = event;
    if (x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom) return false;
    // The feature tree and History are painted over the model rectangle by egui.
    // Give their original inputs back to egui, including scrolling and dragging.
    const outer = canvas.getBoundingClientRect();
    const localX = x - outer.left;
    const localY = y - outer.top;
    if (chrome?.browser && localX <= chrome.browser.x + 18) return false;
    return !chrome?.historyTop || localY < chrome.historyTop;
  }

  function consume(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  async function hit(event) {
    const outer = canvas.getBoundingClientRect();
    const point = position(event).map(
      (value, axis) => (value - (axis ? outer.top : outer.left)) * devicePixelRatio,
    );
    const result = await app
      .request("ui.pick", { pixels: [point], edges: false })
      .catch(() => null);
    return result?.hits?.[0]?.point;
  }

  function depthAt(point) {
    return new THREE.Vector3()
      .fromArray(point)
      .sub(runtime.camera.position)
      .dot(runtime.camera.getWorldDirection(new THREE.Vector3()));
  }

  function press(event) {
    if (
      nativeBusy ||
      !(event.isTrusted || passed.has(event)) ||
      event.button > 2 ||
      !canUse(event) ||
      event.pointerType === "pen"
    )
      return;
    if (gesture && (gesture.start.pointerType !== "touch" || event.pointerType !== "touch")) return;
    consume(event);
    if (gesture) {
      gesture.pointers.add(event.pointerId);
      gesture.moved = true;
      surface.dispatchEvent(new PointerEvent("pointerdown", event));
      return;
    }
    canvas.focus({ preventScroll: true });
    if (event.pointerType === "touch") touchOwned = true;
    interrupt();
    controls.enableDamping = true;
    controls.zoomSpeed = restingZoomSpeed(coarsePointer());
    controls.panSpeed = PAN_SPEED;
    const held = { start: event, pointers: new Set([event.pointerId]), moved: false };
    gesture = held;
    surface.dispatchEvent(new PointerEvent("pointerdown", event));
    const { LEFT, MIDDLE, RIGHT } = controls.mouseButtons;
    const action = [LEFT, MIDDLE, RIGHT][event.button];
    const modified = event.ctrlKey || event.metaKey || event.shiftKey;
    const pans = action === THREE.MOUSE.PAN ? !modified : action === THREE.MOUSE.ROTATE && modified;
    if (pans && runtime.camera.isPerspectiveCamera && event.pointerType !== "touch") {
      void hit(event).then((point) => {
        if (!point || held !== gesture || held.moved) return;
        const depth = depthAt(point);
        if (depth > 0)
          controls.panSpeed =
            (PAN_SPEED * depth) / runtime.camera.position.distanceTo(controls.target);
      });
    }
  }

  function move(event) {
    if (!gesture?.pointers.has(event.pointerId)) return;
    // The release went to another view that opened, or was made outside the window.
    if (!event.buttons) return release(event, false);
    consume(event);
    const start = gesture.start;
    if (
      !gesture.moved &&
      Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) < 3
    )
      return;
    gesture.moved = true;
    controls._onPointerMove(event);
  }

  function release(event, click = true) {
    if (!gesture?.pointers.has(event.pointerId)) return;
    consume(event);
    controls._onPointerUp(event);
    gesture.pointers.delete(event.pointerId);
    if (gesture.pointers.size) return;
    const held = gesture;
    gesture = undefined;
    if (click && hand.click && !held.moved && canUse(event)) hand.click(event);
    else if (click && hand.picks && !held.moved && canUse(event)) {
      // Deliver normal selection and context clicks to egui. Only a drag belongs to Studio.
      const synthetic = (type, source) =>
        new PointerEvent(type, {
          ...positionAsEvent(source),
          bubbles: true,
          pointerType: "mouse",
          pointerId: source.pointerId,
          button: source.button,
          buttons: type === "pointerdown" ? source.buttons : 0,
          shiftKey: source.shiftKey,
          metaKey: source.metaKey,
          ctrlKey: source.ctrlKey,
          altKey: source.altKey,
        });
      canvas.dispatchEvent(synthetic("pointerdown", held.start));
      canvas.dispatchEvent(synthetic("pointerup", event));
    }
  }

  const positionAsEvent = ({ clientX, clientY }) => ({ clientX, clientY });
  const onRelease = (event) => release(event);
  const onCancel = (event) => release(event, false);
  function blur() {
    if (gesture)
      for (const pointerId of gesture.pointers)
        onCancel(new PointerEvent("pointercancel", { pointerId }));
    touchOwned = false;
    clearKeyboardOrbitState(keyboardOrbitState);
  }

  async function runWheel() {
    if (readingWheel || !wheelEvents.length) return;
    readingWheel = true;
    try {
      // Anchor a perspective zoom at the surface Studio would have raycast, using
      // SolidCraft's own pick index instead of asking another viewer for geometry.
      let point;
      if (runtime.camera.isPerspectiveCamera) {
        if (write) await write;
        if (!rect || gesture) return;
        point = await hit(wheelEvents[0]);
      }
      if (!rect || gesture) return;
      const batch = wheelEvents.splice(0);
      const { camera } = runtime;
      if (point) {
        const depth = depthAt(point);
        if (depth > 0)
          controls.target
            .copy(camera.position)
            .addScaledVector(camera.getWorldDirection(new THREE.Vector3()), depth);
      }
      interrupt();
      controls.enableDamping = false;
      for (const event of batch) {
        const pinchSpeed = coarsePointer()
          ? COARSE_POINTER_PINCH_ZOOM_SPEED
          : TRACKPAD_PINCH_ZOOM_SPEED;
        controls.zoomSpeed = orbitControlsBoostsPinch(event, controls)
          ? pinchSpeed / WHEEL_PINCH_DELTA_BOOST
          : isTrackpadLikeWheelEvent(event)
            ? pinchSpeed
            : ACCELERATED_WHEEL_ZOOM_SPEED;
        surface.dispatchEvent(new WheelEvent("wheel", event));
      }
      controls.enableDamping = true;
    } finally {
      wheelEvents = [];
      readingWheel = false;
    }
  }

  function wheel(event) {
    if (nativeBusy || !canUse(event)) return;
    consume(event);
    if (!gesture) {
      wheelEvents.push(event);
      void runWheel();
    }
  }

  async function nativeCameraChange(change) {
    if (nativeBusy) return;
    interrupt();
    nativeBusy = true;
    try {
      if (write) await write;
      await change();
    } catch {
      // An empty view has no bounds to fit.
    } finally {
      nativeBusy = false;
    }
  }

  const fit = () => nativeCameraChange(() => app.request("ui.camera", { fit: true }));
  const zoomBy = (factor) => {
    interrupt();
    const { camera } = runtime;
    if (camera.isOrthographicCamera) {
      camera.zoom *= factor;
      camera.updateProjectionMatrix();
    } else {
      camera.position.sub(controls.target).divideScalar(factor).add(controls.target);
      camera.updateMatrixWorld();
    }
    publish();
  };

  const toggleProjection = () =>
    nativeCameraChange(async () => {
      await app.request("ui.set", { perspective: !(native.fov > 0), autoOrthoFaces: false });
      const next = await app.request("ui.camera");
      // Keep the scale at the target while changing lenses.
      const halfHeight =
        native.distance * (native.fov > 0 ? Math.tan(native.fov / 2) : ORTHOGRAPHIC_SCALE);
      const heightPerDistance = next.fov > 0 ? Math.tan(next.fov / 2) : ORTHOGRAPHIC_SCALE;
      await app.request("ui.camera", { distance: halfHeight / heightPerDistance });
    });

  function keyDown(event) {
    if (!rect || !native || event.target !== canvas || nativeBusy || event.defaultPrevented) return;
    if (isProjectionKey(event)) {
      consume(event);
      if (!event.repeat) void toggleProjection();
      return;
    }
    if (pressZoomKey(event, { zoomBy, fit })) {
      consume(event);
      return;
    }
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    if (event.key.toLowerCase() === "f") {
      consume(event);
      if (!event.repeat) void fit();
      return;
    }
    const key = getKeyboardOrbitCommand(event);
    if (!key) return;
    consume(event);
    const { pressedKeys, directionCounts } = keyboardOrbitState;
    if (pressedKeys.has(key.keyId)) return;
    if (!pressedKeys.size) keyboardOrbitState.sense = turnSense(runtime.camera, controls.target);
    interrupt();
    pressedKeys.set(key.keyId, key.direction);
    directionCounts[key.direction]++;
    schedule();
  }

  function keyUp(event) {
    const { pressedKeys, directionCounts } = keyboardOrbitState;
    const direction = pressedKeys.get(event.key);
    if (!direction) return;
    pressedKeys.delete(event.key);
    directionCounts[direction]--;
  }

  const listen = (type, listener) =>
    window.addEventListener(type, listener, {
      capture: true,
      passive: false,
      signal: events.signal,
    });
  const pointer = {
    pointerdown: press,
    pointermove: move,
    pointerup: onRelease,
    pointercancel: onCancel,
  };
  mounted = pointer;
  listen("blur", blur);
  listen("wheel", wheel);
  const handleTouch = (event) => {
    if (!touchOwned) return;
    consume(event);
    if (!event.touches.length) touchOwned = false;
  };
  listen("touchstart", handleTouch);
  listen("touchmove", handleTouch);
  listen("touchend", handleTouch);
  listen("touchcancel", handleTouch);
  listen("keydown", keyDown);
  listen("keyup", keyUp);
  listen("dblclick", (event) => {
    if (canUse(event))
      void hit(event).then((point) => {
        if (!point && rect) void fit();
      });
  });
  const changed = () => {
    if (!stepping && !runtime.cameraTransition && native && rect) {
      publish();
      if (controls.enableDamping) schedule();
    }
  };
  controls.addEventListener("change", changed);

  return {
    sync,
    runtime,
    toggleProjection() {
      if (native && rect && !nativeBusy) void toggleProjection();
    },
    activate(preset) {
      if (!native || !rect) return;
      interrupt();
      transitionCameraToViewPreset(runtime, preset);
    },
    orbit(dx, dy, starts) {
      if (!native || !rect) return;
      if (starts) {
        interrupt();
        cubeSense = turnSense(runtime.camera, controls.target);
      }
      if (
        applyOrbitDelta(
          runtime,
          -dx * VIEW_CUBE_DRAG_RAD_PER_PX,
          -dy * VIEW_CUBE_DRAG_RAD_PER_PX,
          cubeSense,
        )
      )
        publish();
    },
    dispose() {
      events.abort();
      if (mounted === pointer) mounted = undefined;
      cancelAnimationFrame(cameraFrame);
      dirty = false;
      rect = undefined;
      blur();
      detachSettings();
      controls.dispose();
    },
  };
}
