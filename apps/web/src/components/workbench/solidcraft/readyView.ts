import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { isDocumentId } from "@t3tools/client-runtime/state/pluginFollow";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { create } from "zustand";
import {
  selectThreadRightPanelState,
  useRightPanelStore,
  type RightPanelSurface,
} from "~/rightPanelStore";
import { surfaceFile } from "../sameFile";
import { frontViewBusy, pluginViewKey, useViewerEditState } from "../viewerEditState";
import { nativeHostSnapshot } from "./nativeHostStore";

type ReadySurface = Parameters<ReturnType<typeof useRightPanelStore.getState>["openProactive"]>[1] &
  RightPanelSurface;

/** What an agent made while the person was mid-edit in SolidCraft, by chat, waiting to be shown. */
export const useReadyView = create<{
  readonly byThread: Readonly<Record<string, ReadySurface>>;
  readonly hold: (threadKey: string, surface: ReadySurface) => void;
  readonly drop: (threadKey: string) => void;
}>()((set) => ({
  byThread: {},
  hold: (threadKey, surface) =>
    set((state) => ({ byThread: { ...state.byThread, [threadKey]: surface } })),
  drop: (threadKey) =>
    set((state) => {
      if (!(threadKey in state.byThread)) return state;
      const { [threadKey]: _gone, ...byThread } = state.byThread;
      return { byThread };
    }),
}));

/** Opens what an agent made, or keeps it ready while a SolidCraft command or sketch is open. */
export function openWhenFree(ref: ScopedThreadRef, surface: ReadySurface, revision: number) {
  const panels = useRightPanelStore.getState();
  const threadKey = scopedThreadKey(ref);
  const front = selectThreadRightPanelState(panels.byThreadKey, ref).activeSurfaceId;
  const key = front === null ? null : pluginViewKey(ref, front);
  const lease = nativeHostSnapshot().lease;
  if (
    front !== surface.id &&
    key !== null &&
    lease?.props.editStateKey === key &&
    lease.props.front !== false &&
    frontViewBusy(useViewerEditState.getState().byView, key)
  ) {
    useReadyView.getState().hold(threadKey, surface);
    return;
  }
  useReadyView.getState().drop(threadKey);
  panels.openProactive(ref, surface, revision);
}

export function readyViewName(surface: RightPanelSurface): string {
  const file = surfaceFile(surface);
  if (file === null || isDocumentId(file)) return "New model";
  return file.split(/[\\/]/).at(-1) || "New model";
}
