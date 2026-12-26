import { create } from "zustand";

export type EditorMode = "auto" | "narrow" | "full";

const editorModeKey = "studio-solidcraft-editor-mode";

export function parseEditorMode(value: string | null): EditorMode {
  return value === "narrow" || value === "full" ? value : "auto";
}

export function resolveEditorMode(mode: EditorMode, slotWidth: number): "narrow" | "full" {
  return mode === "auto" ? (slotWidth >= 900 ? "full" : "narrow") : mode;
}

/** One size choice for SolidCraft and Studio's viewers, kept on this device. */
export const useEditorMode = create<{
  readonly mode: EditorMode;
  readonly choose: (mode: EditorMode) => void;
}>()((set) => ({
  mode: parseEditorMode(globalThis.localStorage?.getItem(editorModeKey) ?? null),
  choose: (mode) => {
    set({ mode });
    globalThis.localStorage?.setItem(editorModeKey, mode);
  },
}));
