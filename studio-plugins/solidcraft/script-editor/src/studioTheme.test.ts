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
  expect(theme.colors.dialog_bg).toBe(theme.colors.toolbar);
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
  expect(theme.colors.text).toBe("#0a0a0a");
  expect(theme.colors.viewport_top).toBe("#e9edf3");
  expect(theme.colors.viewport_bottom).toBe("#cdd4df");
});
