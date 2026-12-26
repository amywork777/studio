import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";
import type { PluginViewFrameProps } from "../../plugins/PluginViewFrame";
import { selectThreadRightPanelState, useRightPanelStore } from "~/rightPanelStore";
import { pluginViewKey, useViewerEditState } from "../viewerEditState";
import { updateNativeSlot } from "./nativeHostStore";
import { openWhenFree, readyViewName, useReadyView } from "./readyView";

const thread = scopeThreadRef(EnvironmentId.make("local"), ThreadId.make("thread-1"));
const file = (relativePath: string) => ({
  id: `file:${relativePath}` as const,
  kind: "file" as const,
  relativePath,
  revealLine: null,
  revealRequestId: 0,
});
const front = () =>
  selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, thread).activeSurfaceId;
const waiting = () => useReadyView.getState().byThread[scopedThreadKey(thread)];

it("keeps an agent's drawing ready during an edit and opens it once the edit is over", () => {
  openWhenFree(thread, file("parts/clip.md"), 0);
  const editStateKey = pluginViewKey(thread, "file:parts/clip.md");
  updateNativeSlot("a", {} as HTMLElement, { editStateKey } as PluginViewFrameProps);
  useViewerEditState.getState().set(editStateKey, { editable: true, busy: true });
  openWhenFree(thread, file("drawings/bracket.pdf"), 0);
  expect(front()).toBe("file:parts/clip.md");
  expect(waiting() && readyViewName(waiting()!)).toBe("bracket.pdf");
  useViewerEditState.getState().set(editStateKey, { editable: true, busy: false });
  openWhenFree(thread, file("drawings/bracket.pdf"), 0);
  expect(front()).toBe("file:drawings/bracket.pdf");
  expect(waiting()).toBeUndefined();
});
