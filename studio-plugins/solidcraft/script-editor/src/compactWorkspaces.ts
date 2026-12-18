export const compactWorkspaces = {
  part: { label: "Part Design", tab: "MODEL" },
  assembly: { label: "Assembly", tab: "ASSEMBLE" },
  motion: { label: "Motion", tab: "ASSEMBLE" },
  drawing: { label: "Drawing", tab: "DRAWING LAYOUT" },
  rendering: { label: "Rendering", tab: "RENDER" },
  surfacing: { label: "Surfacing", tab: "SURFACE" },
  sheetMetal: { label: "Sheet Metal", tab: "SHEET METAL" },
  weldments: { label: "Weldments", tab: "WELDMENTS" },
  plastic: { label: "Plastic", tab: "MODEL" },
  forms: { label: "Forms", tab: "SURFACE" },
} as const;

export type CompactWorkspace = keyof typeof compactWorkspaces;

export function compactWorkspaceForTab(
  tab: string,
  current: CompactWorkspace,
  editingForm = false,
): CompactWorkspace {
  if (tab.startsWith("DRAWING ")) return "drawing";
  if (tab === "RENDER") return "rendering";
  if (editingForm) return "forms";

  // Plastic and Forms share their parent tabs in the native ribbon.
  if ((tab === "MODEL" && current === "plastic") || (tab === "SURFACE" && current === "forms"))
    return current;
  if (tab === "ASSEMBLE MODE") return current === "motion" ? "motion" : "assembly";

  // Sketching and the shared inspection tabs don't change the modeling workspace.
  if (
    tab === "SKETCH" ||
    tab === "INSPECT" ||
    tab === "INSERT" ||
    tab === "MANAGE" ||
    tab === "ANNOTATE" ||
    tab === "VIEW"
  )
    return current;

  // Motion is a subset of SolidCraft's Assembly ribbon.
  if (tab === "ASSEMBLE") return current === "motion" ? "motion" : "assembly";
  for (const workspace of Object.keys(compactWorkspaces) as CompactWorkspace[]) {
    if (compactWorkspaces[workspace].tab === tab) return workspace;
  }
  return "part";
}
