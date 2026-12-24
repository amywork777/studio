import type { HostContext } from "../../editor/src/bridge";

import { studioViewport } from "./studioViewport.js";

function lightness(hex: string) {
  const rgb = Number.parseInt(hex.slice(1), 16);
  return (54 * (rgb >> 16) + 183 * ((rgb >> 8) & 255) + 19 * (rgb & 255)) / 256;
}

/** Studio's Preview: a part with no colour of its own near white, on a pale backdrop. */
const picture = {
  light: { viewport_top: "#dee6e9", viewport_bottom: "#e4ecef", body: "#eef0f2" },
  dark: { viewport_top: "#2b2e31", viewport_bottom: "#1d1f21", body: "#d5d8db" },
};

export function studioNativeTheme(context: HostContext, asPicture = false) {
  const base: "dark" | "light" = context.theme === "light" ? "light" : "dark";
  const vars = context.styles?.variables;
  const color = (token: string, light: string, dark: string, darkMinimum = 24) => {
    const value = vars?.[token];
    return value &&
      /^#[\da-f]{6}$/i.test(value) &&
      lightness(value) >= (base === "light" ? 51 : darkMinimum)
      ? value
      : base === "dark"
        ? dark
        : light;
  };
  const canvas = color("--color-background-primary", "#ffffff", "#292929");
  const panel = color("--color-background-secondary", "#ffffff", "#303030");
  const raised = color("--color-background-tertiary", "#f5f5f5", "#383838");
  const text = color("--color-text-primary", "#525252", "#fafafa", 144);
  const muted = color("--color-text-secondary", "#737373", "#adadad", 96);
  const border = color("--color-border-primary", "#e5e5e5", "#3d3d3d");
  const focus = color("--color-ring-primary", "#2c7197", "#62b7ec");
  const iconInk = base === "dark" ? "#62b7ec" : "#2c7197";
  const radius = vars?.["--border-radius-md"]?.match(/^(\d+(?:\.\d+)?)(px|rem)$/);
  const corner = radius
    ? Math.min(16, Math.round(Number(radius[1]) * (radius[2] === "rem" ? 16 : 1)))
    : 10;
  // As see-through as the panels of Studio's own viewer, over the same blur.
  const frost = panel + "d1";
  return {
    format: "solidcraft-theme/1",
    name: base === "dark" ? "Studio Dark" : "Studio Light",
    base,
    colors: {
      app_bar: panel,
      app_bar_hover: raised,
      app_bar_tab_active: raised,
      app_bar_separator: border,
      // Tools stay readable only on a solid ribbon.
      toolbar: panel,
      side_panel: frost,
      panel: frost,
      panel_header: frost,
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
      dialog_bg: frost,
      dialog_border: border,
      dialog_body: frost,
      dialog_footer: frost,
      dialog_rule: border,
      field: canvas,
      control_fill: canvas,
      control_border: border,
      dialog_label: text,
      hover: raised,
      icon: iconInk,
      sketch_fixed: text,
      app_bar_text: iconInk,
      navigator_text: iconInk,
      timeline: panel,
      timeline_item: raised,
      nav_viewport: panel,
      nav_hover: raised,
      nav_press: raised,
      nav_dim: muted,
      nav_tip: panel,
      nav_tip_ink: text,
      nav_tip_key_border: border,
      ...studioViewport(base),
      ...(asPicture ? picture[base] : {}),
    },
    radii: {
      radius_lg: corner,
      radius_md: corner,
      radius_sm: Math.max(0, corner - 4),
      control_radius: corner,
    },
    borders: {
      container: { width: 1, color: border },
      control: { width: 1, color: border },
    },
    icon_palette: {
      ink: iconInk,
      line: iconInk,
      solid: [raised, focus, iconInk],
      sketch: [raised, focus, iconInk],
    },
    options: [
      { id: "accent", type: "none" },
      // SolidCraft counts screen pixels, and twice the spread CSS does for blur(8px).
      {
        id: "blur",
        type: "range",
        default: Math.min(60, Math.round(16 * (globalThis.devicePixelRatio || 1))),
      },
    ],
  };
}
