export type EditorMode = "auto" | "narrow" | "full";

export const editorModeKey = "studio-solidcraft-editor-mode";

export function parseEditorMode(value: string | null): EditorMode {
  return value === "narrow" || value === "full" ? value : "auto";
}

export function resolveEditorMode(mode: EditorMode, slotWidth: number): "narrow" | "full" {
  return mode === "auto" ? (slotWidth >= 900 ? "full" : "narrow") : mode;
}

export const toolbarDevKey = "studio-solidcraft-toolbar-dev";
export const toolbarVariantKey = "studio-solidcraft-toolbar-variant";

export type ToolbarVariant = "icons" | "stacked" | "pills" | "rail";

export function parseToolbarVariant(value: unknown): ToolbarVariant {
  return value === "stacked" || value === "pills" || value === "rail" ? value : "icons";
}
