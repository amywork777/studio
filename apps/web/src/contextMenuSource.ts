import type { ContextMenuSource } from "@t3tools/contracts";

// Chromium uses no button for keyboard context menus and zero clicks for keyboard activation.
export function contextMenuSourceOf(
  event: Pick<MouseEvent, "type" | "button" | "detail">,
): ContextMenuSource {
  return (event.type === "click" ? event.detail === 0 : event.button === -1) ? "keyboard" : "mouse";
}

// Chromium on macOS opens no menu for Shift+F10 or the menu key, so the element asks for one itself;
// the browser's own is held back only where the element's handler took the request.
export function openContextMenuFromKeyboard(
  event: Pick<KeyboardEvent, "key" | "shiftKey" | "currentTarget" | "preventDefault">,
): void {
  if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
  const target = event.currentTarget;
  if (!(target instanceof HTMLElement)) return;
  const rect = target.getBoundingClientRect();
  const request = new PointerEvent("contextmenu", {
    bubbles: true,
    cancelable: true,
    button: -1,
    clientX: rect.left,
    clientY: rect.bottom,
  });
  if (!target.dispatchEvent(request)) event.preventDefault();
}
