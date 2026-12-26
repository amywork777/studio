import {
  AXIS_COLORS,
  GRID_COLORS,
  SELECTION_COLORS,
  VIEWPORT_LOOKS,
} from "../../../../text-to-cad/packages/core/src/lib/viewportTheme.js";
import { PART_HOVER_HIGHLIGHT_BLEND } from "../../../../text-to-cad/packages/core/src/lib/viewer/partHighlight.js";

const withOpacity = (color, opacity) =>
  color +
  Math.round(255 * opacity)
    .toString(16)
    .padStart(2, "0");

export function studioViewport(scheme) {
  const { canvas, gradient } = VIEWPORT_LOOKS[scheme];
  const [top, bottom] = gradient;
  const grid = GRID_COLORS[scheme];
  const axes = AXIS_COLORS[scheme];
  const selection = SELECTION_COLORS[scheme];
  const hover = withOpacity(selection.hover, PART_HOVER_HIGHLIGHT_BLEND);
  const gridInk = withOpacity(grid.color, grid.opacity);
  return {
    viewport_top: top,
    viewport_bottom: bottom,
    drawing_stage: canvas,
    grid: gridInk,
    grid_major: gridInk,
    axis_x: axes.x,
    axis_y: axes.y,
    axis_z: axes.z,
    sel_face: selection.fill,
    sel_edge: selection.outline,
    sel_edge_rim: selection.outline,
    sel_vertex: selection.outline,
    sel_profile: selection.fill,
    sel_profile_edge: selection.outline,
    hover_edge: selection.hover,
    hover_edge_lit: selection.hover,
    hover_edge_halo: hover,
    hover_feature_edge: selection.hover,
    hover_profile: hover,
    hover_profile_edge: selection.hover,
    body_selected: selection.fill,
  };
}
