import { expect, it } from "vite-plus/test";
import { studioNativeTheme } from "./studioTheme";

it("maps the live Studio chrome palette while keeping CAD pick colors", () => {
  const theme = studioNativeTheme({
    theme: "dark",
    styles: {
      variables: {
        "--color-background-primary": "#222234",
        "--color-background-secondary": "#2d2d39",
        "--color-ring-primary": "#abcdff",
        "--border-radius-md": "0.5rem",
      },
    },
  });
  expect(theme.colors.app_bar).toBe("#2d2d39");
  expect(theme.colors.dialog_bg).toBe(theme.colors.panel);
  expect(theme.colors.panel).toBe(`${theme.colors.app_bar}d1`);
  expect(theme.colors.side_panel).toBe(theme.colors.panel);
  expect(theme.colors.toolbar).toBe("#2d2d39");
  expect(theme.colors.drawing_stage).toBe("#2c323d");
  expect(theme.colors.control_fill).toBe("#222234");
  expect(theme.colors.accent).toBe("#abcdff");
  expect(theme.colors.selected_ink).toBe("#fafafa");
  expect(theme.colors.sel_edge).toBe("#3b8cf0");
  expect(theme.colors.sel_face).toBe("#8dc5ff");
  expect(theme.colors.hover_edge_halo).toBe("#8dc5ff59");
  expect(theme.colors.grid).toBe("#8792a51f");
  expect(theme.colors.viewport_top).toBe("#2f3541");
  expect(theme.radii.control_radius).toBe(8);
  expect(theme.base).toBe("dark");
});

it("uses Studio's light scene and rejects colors the native importer cannot read", () => {
  const theme = studioNativeTheme({
    theme: "light",
    styles: { variables: { "--color-text-primary": "var(--foreground)" } },
  });
  expect(theme.colors.text).toBe("#525252");
  expect(theme.colors.viewport_top).toBe("#e9edf3");
  expect(theme.colors.viewport_bottom).toBe("#cdd4df");
});

it("keeps hard black out of both palettes and keeps the light accent", () => {
  const variables = {
    "--color-background-primary": "#000000",
    "--color-background-secondary": "#110e10",
    "--color-text-secondary": "#232323",
    "--color-ring-primary": "#2c7197",
  };
  const light = studioNativeTheme({ theme: "light", styles: { variables } });
  const dark = studioNativeTheme({ theme: "dark", styles: { variables } });
  expect(light.colors.control_fill).toBe("#ffffff");
  expect(light.colors.text_dim).toBe("#737373");
  expect(light.colors.sketch_fixed).toBe("#525252");
  expect(light.colors.accent).toBe("#2c7197");
  expect(dark.colors.control_fill).toBe("#292929");
  expect(dark.colors.app_bar).toBe("#303030");
  expect(dark.colors.text_dim).toBe("#adadad");
});
