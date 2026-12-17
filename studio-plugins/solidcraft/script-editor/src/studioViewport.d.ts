type ViewportColor =
  | "viewport_top"
  | "viewport_bottom"
  | "grid"
  | "grid_major"
  | "axis_x"
  | "axis_y"
  | "axis_z"
  | "sel_face"
  | "sel_edge"
  | "sel_edge_rim"
  | "sel_vertex"
  | "sel_profile"
  | "sel_profile_edge"
  | "hover_edge"
  | "hover_edge_lit"
  | "hover_edge_halo"
  | "hover_feature_edge"
  | "hover_profile"
  | "hover_profile_edge"
  | "body_selected";

export function studioViewport(scheme: "light" | "dark"): Record<ViewportColor, string>;
