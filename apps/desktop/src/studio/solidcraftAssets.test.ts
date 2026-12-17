// @effect-diagnostics nodeBuiltinImport:off - Real compressed runtime files exercise the Node-only asset server.
import { afterEach, expect, it } from "vite-plus/test";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeZlib from "node:zlib";
import { solidcraftAssetServer } from "./solidcraftAssets.ts";

const folders: string[] = [];
afterEach(async () => {
  await Promise.all(
    folders.splice(0).map((path) => NodeFSP.rm(path, { recursive: true, force: true })),
  );
});
async function runtime() {
  const root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "studio-runtime-test-"));
  folders.push(root);
  const wasm = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]);
  await NodeFSP.writeFile(NodePath.join(root, "solidcraft.js"), "export default () => {};");
  await NodeFSP.writeFile(NodePath.join(root, "solidcraft_bg.wasm.gz"), NodeZlib.gzipSync(wasm));
  return { root, wasm, serve: solidcraftAssetServer(root) };
}
it("serves a stable versioned WASM response that compiles, without base64 transport", async () => {
  const { serve, wasm } = await runtime();
  const manifest = await (await serve(new Request("studio-solidcraft://runtime/manifest"))).json();
  const response = await serve(new Request(`${manifest.base}solidcraft.wasm`));
  expect(response.headers.get("content-type")).toBe("application/wasm");
  expect(response.headers.get("cache-control")).toContain("immutable");
  expect(new Uint8Array(await response.clone().arrayBuffer())).toEqual(wasm);
  await expect(WebAssembly.compileStreaming(response)).resolves.toBeInstanceOf(WebAssembly.Module);
  const next = await (await serve(new Request("studio-solidcraft://runtime/manifest"))).json();
  expect(next).toEqual(manifest);
});
it("invalidates both assets together and refuses old versions and arbitrary paths", async () => {
  const { serve, root } = await runtime();
  const first = await (await serve(new Request("studio-solidcraft://runtime/manifest"))).json();
  await NodeFSP.writeFile(
    NodePath.join(root, "solidcraft.js"),
    "export default () => 'new runtime';",
  );
  const next = await (await serve(new Request("studio-solidcraft://runtime/manifest"))).json();
  expect(next.version).not.toBe(first.version);
  for (const url of [
    `${first.base}solidcraft.wasm`,
    `${next.base}../secret`,
    `${next.base}solidcraft.js?path=/etc/passwd`,
    "studio-solidcraft://another/manifest",
    "studio-solidcraft://runtime/etc/passwd",
  ])
    expect((await serve(new Request(url))).status).toBe(404);
  expect((await serve(new Request(`${next.base}solidcraft.wasm`, { method: "POST" }))).status).toBe(
    404,
  );
});
