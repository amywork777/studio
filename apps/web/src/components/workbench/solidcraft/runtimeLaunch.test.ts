import { expect, it } from "vite-plus/test";
import { editorLaunchUrl } from "./runtimeLaunch";

it("sets nonpersistent editor mode on the opaque srcdoc document itself", () => {
  expect(editorLaunchUrl("about:srcdoc")).toBe("about:srcdoc?embed=editor");
});
it("preserves desktop runtime origin, other launch options and fragment", () => {
  expect(editorLaunchUrl("mcp-app://view/index.html?webgl&embed=viewer#part")).toBe(
    "mcp-app://view/index.html?webgl=&embed=editor#part",
  );
});
