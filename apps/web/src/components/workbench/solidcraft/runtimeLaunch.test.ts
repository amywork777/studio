import { expect, it } from "vite-plus/test";
import { editorLaunchUrl } from "./runtimeLaunch";

it("sets nonpersistent editor mode on the opaque srcdoc document itself", () => {
  expect(editorLaunchUrl("about:srcdoc")).toBe("about:srcdoc?embed=editor");
});
it("preserves desktop runtime origin, other launch options and fragment", () => {
  expect(editorLaunchUrl("mcp-app://view/index.html?webgl&embed=viewer#part")).toBe(
    "mcp-app://view/index.html?webgl=&embed=editor#part",
  );
  expect(editorLaunchUrl("mcp-app://view/index.html", "MacIntel")).toBe(
    "mcp-app://view/index.html?embed=editor&webgl=1",
  );
  expect(editorLaunchUrl("mcp-app://view/index.html?webgpu", "MacIntel")).toBe(
    "mcp-app://view/index.html?webgpu=&embed=editor",
  );
  expect(editorLaunchUrl("mcp-app://view/index.html", "Win32")).toBe(
    "mcp-app://view/index.html?embed=editor",
  );
  expect(editorLaunchUrl("about:srcdoc", "MacIntel")).toBe("about:srcdoc?embed=editor");
});
