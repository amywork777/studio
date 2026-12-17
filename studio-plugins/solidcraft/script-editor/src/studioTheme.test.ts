import { expect, it } from "vite-plus/test";
import { studioNativeTheme } from "./studioTheme";

it("maps the live Studio chrome palette and radius while keeping CAD pick colors", () => {
  const theme = studioNativeTheme({
    theme: "dark",
    styles: {
      variables: {
        "--color-background-primary": "#222234",
        "--color-ring-primary": "#abcdff",
        "--border-radius-md": "0.5rem",
      },
    },
  });
  expect(theme.colors.app_bar).toBe("#222234");
  expect(theme.colors.accent).toBe("#abcdff");
  expect(theme.colors.selected_ink).toBe("#fafafa");
  expect(theme.colors.sel_edge).toBe("#3b8cf0");
  expect(theme.radii.radius_md).toBe(8);
  expect(theme.base).toBe("dark");
});

it("uses Studio's light scene and rejects colors the native importer cannot read", () => {
  const theme = studioNativeTheme({
    theme: "light",
    styles: { variables: { "--color-text-primary": "var(--foreground)" } },
  });
  expect(theme.colors.text).toBe("#0a0a0a");
  expect(theme.colors.viewport_top).toBe("#f3f3f3");
  expect(theme.colors.viewport_bottom).toBe("#dbdbdb");
});
