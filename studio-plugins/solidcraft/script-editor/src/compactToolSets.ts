import type { CompactWorkspace } from "./compactWorkspaces";

type CompactTool = readonly [label: string, command: string, artwork: string];

const sketch = ["Sketch", "sketch.create", "sketch"] as const;

export const compactToolSets: Record<CompactWorkspace, readonly CompactTool[]> = {
  part: [
    sketch,
    ["Extrude / Cut", "solid.extrude", "extrude"],
    ["Hole", "solid.hole", "hole"],
    ["Fillet", "solid.fillet", "fillet"],
    ["Chamfer", "solid.chamfer", "chamfer"],
    ["Pattern", "solid.pattern.rectangular", "pattern_rect"],
    ["Measure", "inspect.measure", "measure"],
    ["Section View", "inspect.section", "section"],
    ["Delete Face", "face.delete", "delete_face"],
  ],
  assembly: [
    ["Component", "component.create", "component"],
    ["Joint", "joint.create", "joint"],
    ["As-Built Joint", "joint.as_built", "as_built"],
    ["Constraint", "assembly.constraint.create", "constrain"],
    ["Joint Origin", "joint.origin", "joint_origin"],
    ["Rigid Group", "joint.rigid_group", "rigid_group"],
  ],
  motion: [
    ["Motion Study", "motion.study", "play"],
    ["Drive Joints", "joint.drive", "drive"],
    ["Motion Link", "joint.motion_link", "motion_link"],
    ["Trace", "motion.trace", "trace"],
    ["Explode", "explode.create", "explode"],
    ["Contact Set", "contact.create", "contact_new"],
  ],
  drawing: [
    ["Base View", "drawing.view.base.planned", "drawing_base_view"],
    ["Section", "drawing.view.section.planned", "drawing_section_view"],
    ["Detail", "drawing.view.detail.planned", "drawing_detail_view"],
    ["Dimension", "drawing.dimension", "drawing_dimension"],
    ["Note", "drawing.note", "drawing_note"],
    ["Break", "drawing.view.break", "drawing_view_break"],
    ["Center Mark", "drawing.centre_mark", "drawing_centre_mark"],
  ],
  rendering: [
    ["Materials", "render.library.appearance.apply", "appearance"],
    ["Environment", "render.library.environment.apply", "settings"],
    ["Quality", "render.quality.prepare", "settings"],
    ["Render", "render.start", "render_image"],
    ["Background", "render.stage.backdrop", "render_scene"],
    ["Light Rigs", "render.library.studio.prepare", "inspect"],
    ["Effects", "render.effects.describe", "camera"],
  ],
  surfacing: [
    sketch,
    ["Extrude", "surface.extrude", "surface_extrude"],
    ["Loft", "surface.loft", "surface_loft"],
    ["Sweep", "surface.sweep", "surface_sweep"],
    ["Trim", "surface.trim", "surface_trim"],
    ["Stitch", "surface.stitch", "surface_stitch"],
    ["Thicken", "surface.thicken", "surface_thicken"],
  ],
  sheetMetal: [
    sketch,
    ["Flange", "sheet.flange", "flange"],
    ["Fold", "sheet.fold", "fold"],
    ["Unfold", "sheet.unfold", "unfold"],
    ["Flat Pattern", "sheet.flat_pattern", "flat"],
    ["Hem", "sheet.hem", "hem"],
    ["Tab", "sheet.tab", "sheet_tab"],
  ],
  weldments: [
    sketch,
    ["Frame", "frame.member", "frame_member"],
    ["Weld", "weld.create", "weld"],
    ["Gusset", "frame.gusset", "gusset"],
    ["Trim", "frame.trim", "frame_trim"],
    ["End Cap", "frame.end_cap", "end_cap"],
    ["Plate", "frame.plate", "frame_plate"],
  ],
  plastic: [
    ["Boss", "plastic.boss", "boss"],
    ["Snap Fit", "plastic.snap_fit", "snap_fit"],
    ["Lip", "plastic.lip", "lip"],
    ["Rest", "plastic.rest", "rest"],
    ["Plastic Rules", "plastic.manage_rules", "plastic_rule"],
    ["Assign Rule", "plastic.assign_rule", "plastic_assign"],
  ],
  forms: [
    ["Create Form", "form.prototype.create", "surface_patch"],
    ["Pipe", "form.pipe", "edit"],
    ["Surface", "form.surface", "edit"],
    ["Weld", "form.refined_weld", "edit"],
    ["Undo Form Edit", "form.prototype.undo", "undo"],
    ["Redo Form Edit", "form.prototype.redo", "redo"],
  ],
};

export function compactToolbar(workspace: CompactWorkspace) {
  const primaryCount = workspace === "rendering" || workspace === "forms" ? 4 : 5;
  const tools = compactToolSets[workspace];
  return { primary: tools.slice(0, primaryCount), overflow: tools.slice(primaryCount) };
}

export function hasVisibleIcon(rgba: Uint8Array | undefined, size: number): rgba is Uint8Array {
  return (
    rgba?.length === size * size * 4 && rgba.some((value, index) => index % 4 === 3 && value > 0)
  );
}
