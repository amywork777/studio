import { useLayoutEffect, useRef } from "react";
import type { PluginViewFrameProps } from "../../plugins/PluginViewFrame";
import { removeNativeSlot, updateNativeSlot } from "./nativeHostStore";

export function NativeRuntimeSlot({ owner, ...props }: PluginViewFrameProps & { owner: string }) {
  const element = useRef<HTMLDivElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps this mounted DOM slot and its current source callbacks registered with the persistent iframe owner
  useLayoutEffect(() => {
    if (element.current) updateNativeSlot(owner, element.current, props);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- releases this slot registration on owner change or unmount so the old source is flushed
  useLayoutEffect(() => () => removeNativeSlot(owner), [owner]);
  return (
    <div
      ref={element}
      className="absolute inset-0 bg-background"
      data-native-runtime-slot={owner}
    />
  );
}
