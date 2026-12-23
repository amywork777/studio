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
};
let snapshot: Snapshot = { target: null, lease: null, epoch: 0, attempt: 0, ready: null };
/** What Studio's own viewer shows instead: every part once the runtime failed, or single parts. */
let runtimeFailed = false;
const failedOwners = new Set<string>();
const listeners = new Set<() => void>();
const slots = new Map<string, Slot>();
let flush: (() => Promise<void>) | undefined;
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
  snapshot = { ...snapshot, target, lease: null, epoch: snapshot.epoch + 1 };
  emit();
}
export function reportNativeReady(epoch: number) {
  if (snapshot.ready === epoch) return;
  snapshot = { ...snapshot, ready: epoch };
  emit();
}
export const nativeSlotReady = (owner: string) =>
  snapshot.lease?.owner === owner && snapshot.ready === snapshot.epoch;
export type NativeFailure = "runtime" | "document";
export function nativeFailure(owner: string): NativeFailure | null {
  return runtimeFailed ? "runtime" : failedOwners.has(owner) ? "document" : null;
}
/** A document failure counts only for the lease that reported it. */
export function reportNativeFailure(kind: NativeFailure, epoch?: number) {
  if (kind === "runtime") runtimeFailed = true;
  else if (epoch === snapshot.epoch && snapshot.lease) failedOwners.add(snapshot.lease.owner);
  else return;
  emit();
}
export function retryNative(owner: string) {
  failedOwners.delete(owner);
  if (runtimeFailed) {
    runtimeFailed = false;
    snapshot = { ...snapshot, attempt: snapshot.attempt + 1 };
  }
  emit();
}
export function setNativeHostFlush(value: (() => Promise<void>) | undefined) {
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
      snapshot = { ...snapshot, lease: next };
      emit();
    }
    return;
  }
  switching = true;
  if (snapshot.lease) {
    const updated = slots.get(snapshot.lease.owner);
    snapshot = {
      ...snapshot,
      lease: updated ?? { ...snapshot.lease, props: { ...snapshot.lease.props, front: false } },
    };
    emit();
  }
  try {
    if (snapshot.lease?.props.scriptPart && !runtimeFailed) await flush?.();
    const current = desired();
    if (!current && snapshot.lease) {
      // Overview and files borrow the panel, not the kernel. Keep this one document
      // loaded and hidden so returning to its tab preserves native undo and camera.
      snapshot = {
        ...snapshot,
        lease: { ...snapshot.lease, props: { ...snapshot.lease.props, front: false } },
      };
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
      epoch: snapshot.epoch + 1,
    };
    emit();
  } catch (error) {
    // Keep ownership on the unsaved source; do not redirect a late native mutation into a new part.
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
