import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import type { PluginViewFrameProps } from "../../plugins/PluginViewFrame";
import { Spinner } from "../../ui/spinner";
import { useViewerEditState } from "../viewerEditState";
import {
  nativeSlotReady,
  removeNativeSlot,
  subscribeNativeHost,
  updateNativeSlot,
} from "./nativeHostStore";

export function NativeRuntimeSlot({ owner, ...props }: PluginViewFrameProps & { owner: string }) {
  const element = useRef<HTMLDivElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps this mounted DOM slot and its current source callbacks registered with the persistent iframe owner
  useLayoutEffect(() => {
    if (element.current) updateNativeSlot(owner, element.current, props);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- releases this slot registration on owner change or unmount so the old source is flushed
  useLayoutEffect(() => () => removeNativeSlot(owner), [owner]);
  const ready = useSyncExternalStore(subscribeNativeHost, () => nativeSlotReady(owner));
  const { editStateKey } = props;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the iframe outlives this tab, so the tab forgets what the iframe reported for it
  useLayoutEffect(
    () => () => {
      if (editStateKey !== undefined) useViewerEditState.getState().remove(editStateKey);
    },
    [editStateKey],
  );
  return (
    <div ref={element} className="absolute inset-0 bg-background" data-native-runtime-slot={owner}>
      {!ready && props.front !== false && (
        <div
          aria-busy="true"
          aria-label="Opening SolidCraft"
          className="flex size-full items-center justify-center"
        >
          <Spinner />
        </div>
      )}
    </div>
  );
}
