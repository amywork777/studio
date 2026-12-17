export type EditorMode = "auto" | "narrow" | "full";

export const editorModeKey = "studio-solidcraft-editor-mode";

export function parseEditorMode(value: string | null): EditorMode {
  return value === "narrow" || value === "full" ? value : "auto";
}

export function resolveEditorMode(mode: EditorMode, slotWidth: number): "narrow" | "full" {
  return mode === "auto" ? (slotWidth >= 900 ? "full" : "narrow") : mode;
}
