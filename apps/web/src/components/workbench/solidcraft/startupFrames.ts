/** Track native frames so a hidden editor can wake a compositor-throttled pending RAF.
 * Idle mode uses real RAF only; each loading epoch adds a bounded timer race. */
export interface StartupFrameHost {
  requestAnimationFrame(callback: FrameRequestCallback): number;
  cancelAnimationFrame(id: number): void;
  setTimeout(callback: () => void, delay: number): number;
  clearTimeout(id: number): void;
  performance: { now(): number };
}
interface FrameEntry {
  frame: number;
  timer?: number | undefined;
  serial: number;
  callback: FrameRequestCallback;
}
interface FrameController {
  start(maximumMs: number): () => void;
}
const controllers = new WeakMap<StartupFrameHost, FrameController>();
let sequence = -1000000;

export function raceStartupFrames(host: StartupFrameHost, maximumMs = 10000): () => void {
  let controller = controllers.get(host);
  if (!controller) {
    const originalRequest = host.requestAnimationFrame;
    const originalCancel = host.cancelAnimationFrame;
    const pending = new Map<number, FrameEntry>();
    let active = false;
    let epoch = 0;
    let deadline: number | undefined;
    const cancelEntry = (entry: FrameEntry) => {
      originalCancel.call(host, entry.frame);
      if (entry.timer !== undefined) host.clearTimeout(entry.timer);
      entry.timer = undefined;
    };
    const finish = (id: number, serial: number, time: number) => {
      const entry = pending.get(id);
      if (!entry || entry.serial !== serial) return;
      pending.delete(id);
      cancelEntry(entry);
      entry.callback.call(host, time);
    };
    const arm = (id: number, entry: FrameEntry) => {
      const serial = ++entry.serial;
      entry.frame = originalRequest.call(host, (time) => finish(id, serial, time));
      if (active)
        entry.timer = host.setTimeout(() => finish(id, serial, host.performance.now()), 16);
    };
    host.requestAnimationFrame = (callback) => {
      const id = --sequence;
      const entry: FrameEntry = { frame: 0, serial: 0, callback };
      pending.set(id, entry);
      arm(id, entry);
      return id;
    };
    host.cancelAnimationFrame = (id) => {
      const entry = pending.get(id);
      if (!entry) {
        originalCancel.call(host, id);
        return;
      }
      pending.delete(id);
      cancelEntry(entry);
    };
    controller = {
      start(maximum) {
        const ownEpoch = ++epoch;
        if (deadline !== undefined) host.clearTimeout(deadline);
        active = true;
        // This also wakes a genuine RAF queued while the editor was idle/hidden.
        for (const [id, entry] of pending) {
          cancelEntry(entry);
          arm(id, entry);
        }
        const stop = () => {
          if (ownEpoch !== epoch || !active) return;
          active = false;
          if (deadline !== undefined) host.clearTimeout(deadline);
          deadline = undefined;
          // The host has revealed the iframe: discard previously starved RAF requests.
          for (const [id, entry] of pending) {
            cancelEntry(entry);
            arm(id, entry);
          }
        };
        deadline = host.setTimeout(stop, maximum);
        return stop;
      },
    };
    controllers.set(host, controller);
  }
  return controller.start(maximumMs);
}
