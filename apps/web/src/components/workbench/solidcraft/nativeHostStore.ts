import type { PluginViewFrameProps, PluginViewTarget } from "../../plugins/PluginViewFrame";

type Slot = { owner: string; element: HTMLElement; props: PluginViewFrameProps };
type Snapshot = { target: PluginViewTarget | null; lease: Slot | null; epoch: number };
let snapshot: Snapshot = { target: null, lease: null, epoch: 0 };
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
  snapshot = { target, lease: null, epoch: snapshot.epoch + 1 };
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
    if (snapshot.lease?.props.scriptPart) await flush?.();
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
export function updateNativeSlot(owner: string, element: HTMLElement, props: PluginViewFrameProps) {
  slots.set(owner, { owner, element, props });
  void reconcile();
}
export function removeNativeSlot(owner: string) {
  slots.delete(owner);
  void reconcile();
}
