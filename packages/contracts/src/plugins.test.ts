import { expect, it } from "vite-plus/test";
import * as Schema from "effect/Schema";
import { PluginViewDocument } from "./plugins.ts";

const decodeView = Schema.decodeUnknownSync(PluginViewDocument);
const encodeView = Schema.encodeSync(PluginViewDocument);

it("preserves a native editor's explicit WASM permission through the view transport", () => {
  const view = {
    html: "<!doctype html>",
    csp: { resourceDomains: ["blob:"], wasmUnsafeEval: true },
    toolInput: {},
    toolResult: {},
  };
  expect(decodeView(encodeView(view))).toEqual(view);
});
