import { useEffect } from "react";
import { create } from "zustand";

import { foldSidebarForPart, showSidebar } from "./sidebarFold";

const STORAGE_KEY = "studio:editor-mode";

/**
 * How much room the CAD tools take: Narrow folds the ribbon to the commands used most, for a part
 * beside the chat; Full is the whole ribbon and the design tree across the window; Auto leaves the
 * window as it is and takes the ribbon that fits the panel's width.
 */
export const EDITOR_MODES = ["auto", "narrow", "full"] as const;
export type EditorMode = (typeof EDITOR_MODES)[number];

export function readEditorMode(): EditorMode {
  try {
    const kept = globalThis.localStorage?.getItem(STORAGE_KEY);
    return EDITOR_MODES.find((mode) => mode === kept) ?? "auto";
  } catch {
    return "auto";
  }
}

/** One choice across projects, kept on this device. `chatAsks`: the open chat waits on an answer. */
const useEditorModeStore = create<{ readonly mode: EditorMode; readonly chatAsks: boolean }>()(
  () => ({ mode: readEditorMode(), chatAsks: false }),
);

export const useEditorMode = (): EditorMode => useEditorModeStore((store) => store.mode);
export const editorMode = (): EditorMode => useEditorModeStore.getState().mode;

export function setEditorMode(mode: EditorMode): void {
  useEditorModeStore.setState({ mode });
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, mode);
  } catch {
    // Storage full or blocked: the choice still holds for the session.
  }
}

/** The agent asked something, or was answered: Full steps aside while it waits, so the question shows. */
export function setChatAsks(chatAsks: boolean): void {
  useEditorModeStore.setState({ chatAsks });
}

/** A job written into the chat's composer needs the chat on screen: Full goes back to Auto. */
export function showChatBesideEditor(): void {
  if (editorMode() === "full") setEditorMode("auto");
}

/** Whether the CAD view takes the whole window: Full, with a view and its CAD tools up, and no question waiting. */
export function fillsWindow(state: {
  readonly mode: EditorMode;
  readonly viewInFront: boolean;
  readonly toolsShown: boolean;
  readonly chatAsks: boolean;
}): boolean {
  return state.mode === "full" && state.viewInFront && state.toolsShown && !state.chatAsks;
}

/**
 * Full, while this panel is up. The window's own layout is CSS on the page (`brand/theme.css`,
 * `data-studio-editor`), so the view is never mounted again and the part and an open command stay;
 * the sidebar folds as it does for any part, and comes back if it was open.
 */
export function useEditorWindow(viewInFront: boolean, toolsShown: boolean): void {
  const full = useEditorModeStore((store) =>
    fillsWindow({ mode: store.mode, chatAsks: store.chatAsks, viewInFront, toolsShown }),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- marks the page and folds the sidebar, both outside this component, while Full holds
  useEffect(() => {
    if (!full) return;
    const page = document.documentElement;
    const sidebarWasOpen =
      document.querySelector('[data-sidebar-state="expanded"]:not([data-mobile])') !== null;
    page.dataset.studioEditor = "full";
    foldSidebarForPart();
    return () => {
      delete page.dataset.studioEditor;
      if (sidebarWasOpen) showSidebar();
    };
  }, [full]);
}
