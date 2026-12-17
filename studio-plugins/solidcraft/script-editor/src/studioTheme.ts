import type { HostContext } from "../../editor/src/bridge";

// Geometry colors used by Studio's CAD viewer (viewportTheme.js and framePresentation.js).
const VIEWPORT = {
  light: { top: "#f3f3f3", bottom: "#dbdbdb", grid: "#c3c9d2bf" },
  dark: { top: "#282e39", bottom: "#282e39", grid: "#8792a51f" },
};
const SELECTION = "#3b8cf0";
const HIGHLIGHT = "#8dc5ff";

export function studioNativeTheme(context: HostContext) {
  const base: "dark" | "light" = context.theme === "light" ? "light" : "dark";
  const viewport = VIEWPORT[base];
  const vars = context.styles?.variables;
  const color = (token: string, light: string, dark: string) => {
    const value = vars?.[token];
    return value && /^#[\da-f]{6}$/i.test(value) ? value : base === "dark" ? dark : light;
  };
  const canvas = color("--color-background-primary", "#ffffff", "#292929");
  const panel = color("--color-background-secondary", "#ffffff", "#303030");
  const raised = color("--color-background-tertiary", "#f5f5f5", "#383838");
  const text = color("--color-text-primary", "#0a0a0a", "#fafafa");
  const muted = color("--color-text-secondary", "#737373", "#adadad");
  const border = color("--color-border-primary", "#e5e5e5", "#3d3d3d");
  const focus = color("--color-ring-primary", "#2c7197", "#62b7ec");
  const radius = vars?.["--border-radius-md"]?.match(/^(\d+(?:\.\d+)?)(px|rem)$/);
  const medium = radius
    ? Math.min(16, Math.round(Number(radius[1]) * (radius[2] === "rem" ? 16 : 1)))
    : 10;
  return {
    format: "solidcraft-theme/1",
    name: base === "dark" ? "Studio Dark" : "Studio Light",
    base,
    colors: {
      app_bar: canvas,
      app_bar_separator: border,
      toolbar: panel,
      panel,
      panel_header: raised,
      border,
      text,
      text_dim: muted,
      accent: focus,
      accent_soft: raised,
      selected_bg: raised,
      selected_ink: text,
      form_ink: text,
      form_dim: muted,
      form_primary: focus,
      dialog_body: panel,
      dialog_footer: raised,
      dialog_rule: border,
      control_fill: canvas,
      control_border: border,
      dialog_label: text,
      hover: raised,
      icon: muted,
      timeline: panel,
      viewport_top: viewport.top,
      viewport_bottom: viewport.bottom,
      grid: viewport.grid,
      grid_major: viewport.grid,
      sel_face: HIGHLIGHT + "73",
      sel_edge: SELECTION,
      sel_edge_rim: SELECTION,
      hover_edge: HIGHLIGHT,
      hover_edge_lit: HIGHLIGHT,
      body_selected: HIGHLIGHT,
    },
    borders: {
      container: { width: 1, color: border },
      control: { width: 1, color: border },
    },
    radii: { radius_md: medium, radius_sm: Math.max(0, medium - 4), control_radius: medium },
    icon_palette: {
      ink: text,
      line: muted,
      solid: [raised, muted, text],
    },
    options: [{ id: "accent", type: "none" }],
  };
}
