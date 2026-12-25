import { useEffect, useState } from "react";
import { isElectron } from "~/env";
import { isMacPlatform } from "~/lib/utils";

const macBridge = () =>
  isElectron && isMacPlatform(navigator.platform) ? window.desktopBridge : undefined;

/** The room the Mac window's own buttons take at the start of a full-window bar, as a CSS width. */
export function useTrafficLightsWidth() {
  const [fullscreen, setFullscreen] = useState(
    () => macBridge()?.getWindowFullscreenState?.() ?? false,
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- follows the Mac window in and out of full screen, where its buttons go
  useEffect(() => macBridge()?.onWindowFullscreenStateChange?.(setFullscreen), []);
  return macBridge() && !fullscreen ? "var(--desktop-window-controls-inset, 90px)" : 0;
}
