import type { PluginViewFrameProps, PluginViewTarget } from "../../plugins/PluginViewFrame";

type Slot = { owner: string; element: HTMLElement; props: PluginViewFrameProps };
type Snapshot = {
  target: PluginViewTarget | null;
  lease: Slot | null;
  epoch: number;
  /** Counts restarts of the runtime, so a retry gets a fresh iframe. */
  attempt: number;
  /** The epoch whose document is up, as the iframe reported it. */
  ready: number | null;
  /** The attempt whose first document is laid out in its panel, so the picture over it can go. */
  settled: number | null;
  /** Another view has the panel and everything is saved, so the page can stop drawing. */
  resting: boolean;
};
let snapshot: Snapshot = {
  target: null,
  lease: null,
  epoch: 0,
  attempt: 0,
  ready: null,
  settled: null,
  resting: false,
};
/** What Studio's own viewer shows instead: every part once the runtime failed, or single parts. */
let runtimeFailed: string | null = null;
const failedOwners = new Map<string, string>();
/** Quiet restarts of a runtime that did not come up, before Studio's own viewer stands in. */
const RESTART_DELAYS = [1000, 3000];
let restarts = 0;
let restarting: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const slots = new Map<string, Slot>();
/** Saves the part on screen. True when the page already shows the next one just as it was left. */
type Flush = (next: PluginViewFrameProps | undefined) => Promise<boolean | void>;
let flush: Flush | undefined;
let switching = false;
const emit = () => {
  for (const listener of listeners) listener();
};
export const nativeHostSnapshot = () => snapshot;
export const subscribeNativeHost = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export function prewarmNativeHost(target: PluginViewTarget) {
  if (snapshot.target?.environmentId === target.environmentId) return;
  if (snapshot.lease) return;
  snapshot = { ...snapshot, target, lease: null, epoch: snapshot.epoch + 1, resting: false };
  emit();
}
export function reportNativeReady(epoch: number) {
  if (epoch !== snapshot.epoch) return;
  const recovered =
    runtimeFailed !== null ||
    (snapshot.lease !== null && failedOwners.delete(snapshot.lease.owner));
  runtimeFailed = null;
  restarts = 0;
  if (snapshot.ready === epoch && !recovered) return;
  snapshot = { ...snapshot, ready: epoch };
  emit();
}
export function reportNativeSettled() {
  if (snapshot.settled === snapshot.attempt) return;
  snapshot = { ...snapshot, settled: snapshot.attempt };
  emit();
}
export const nativeSettled = () => snapshot.settled === snapshot.attempt;
export const nativeSlotReady = (owner: string) =>
  snapshot.lease?.owner === owner && snapshot.ready === snapshot.epoch;
export type NativeFailure = "runtime" | "document";
/** Why SolidCraft does not show the part: a stable string, `kind:reason`, or null. */
export function nativeFailure(owner: string): `${NativeFailure}:${string}` | null {
  if (runtimeFailed !== null) return `runtime:${runtimeFailed}`;
  const reason = failedOwners.get(owner);
  return reason === undefined ? null : `document:${reason}`;
}
function restart() {
  clearTimeout(restarting);
  restarting = undefined;
  // The new iframe holds no part yet, so it stays hidden until it says it does.
  snapshot = { ...snapshot, attempt: snapshot.attempt + 1, ready: null, resting: false };
  emit();
}
/** A document failure counts only for the lease that reported it. */
export function reportNativeFailure(kind: NativeFailure, reason: string, epoch?: number) {
  if (kind === "runtime") {
    if (restarting !== undefined || runtimeFailed !== null) return;
    const delay = RESTART_DELAYS[restarts];
    if (delay !== undefined) {
      restarts += 1;
      restarting = setTimeout(restart, delay);
      return;
    }
    runtimeFailed = reason;
  } else if (epoch === snapshot.epoch && snapshot.lease)
    failedOwners.set(snapshot.lease.owner, reason);
  else return;
  emit();
}
export function retryNative(owner: string) {
  failedOwners.delete(owner);
  if (runtimeFailed === null) return emit();
  runtimeFailed = null;
  restarts = 0;
  restart();
}
export function setNativeHostFlush(value: Flush | undefined) {
  flush = value;
}
function desired() {
  return [...slots.values()].find((slot) => slot.props.front !== false) ?? null;
}
async function reconcile() {
  if (switching) return;
  const next = desired();
  if (!next && snapshot.lease?.props.front === false) return;
  if (next?.owner === snapshot.lease?.owner) {
    if (next !== snapshot.lease) {
      snapshot = { ...snapshot, lease: next, resting: false };
      emit();
    }
    return;
  }
  switching = true;
  const { lease } = snapshot;
  const wasUp = lease?.props.front !== false;
  /** Keeps the part being left, up in the next part's place or out of sight. */
  const hold = (element?: HTMLElement) => {
    if (!lease) return;
    const slot = slots.get(lease.owner) ?? lease;
    snapshot = {
      ...snapshot,
      resting: false,
      lease: {
        ...slot,
        element: element ?? slot.element,
        props: { ...slot.props, front: element !== undefined },
      },
    };
    emit();
  };
  try {
    // A part that never came up holds no edit to save, and its iframe may not be there to answer.
    let shown: string | undefined;
    if (snapshot.lease?.props.scriptPart && snapshot.ready === snapshot.epoch) {
      // The tab being left says so a moment before the one picked asks for the panel.
      await Promise.resolve();
      const coming = desired();
      // The page stays up in the next part's place until that part takes over, if it was up.
      hold(wasUp ? coming?.element : undefined);
      if ((await flush?.(coming?.props)) === true) shown = coming?.owner;
    }
    const current = desired();
    if (!current && snapshot.lease) {
      // Overview and files borrow the panel, not the kernel. Keep this one document
      // loaded and hidden so returning to its tab preserves native undo and camera.
      hold();
      snapshot = { ...snapshot, resting: snapshot.ready === snapshot.epoch };
      emit();
      return;
    }
    const target = current?.props.target;
    snapshot = {
      ...snapshot,
      target:
        target && snapshot.target?.environmentId !== target.environmentId
          ? target
          : snapshot.target,
      lease: current,
      resting: false,
      epoch: snapshot.epoch + 1,
      ready: current && current.owner === shown ? snapshot.epoch + 1 : snapshot.ready,
    };
    emit();
  } catch (error) {
    // Keep ownership on the unsaved source; do not redirect a late native mutation into a new part.
    hold();
    console.warn("[SolidCraft] Could not release native document", error);
  } finally {
    switching = false;
  }
}
/** The part that was held open for an unsaved edit can be left now. */
export function retryNativeSwitch() {
  void reconcile();
}
export function updateNativeSlot(owner: string, element: HTMLElement, props: PluginViewFrameProps) {
  slots.set(owner, { owner, element, props });
  void reconcile();
}
export function removeNativeSlot(owner: string) {
  slots.delete(owner);
  void reconcile();
}
