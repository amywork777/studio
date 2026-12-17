// @effect-diagnostics nodeBuiltinImport:off - Immutable runtime delivery is also tested without Electron.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeOS from "node:os";
import * as NodeStream from "node:stream";
import * as NodeZlib from "node:zlib";

export const SOLIDCRAFT_ASSET_SCHEME = "studio-solidcraft";
export const SOLIDCRAFT_ASSET_PRIVILEGES = {
  scheme: SOLIDCRAFT_ASSET_SCHEME,
  privileges: {
    standard: true,
    secure: true,
    supportFetchAPI: true,
    corsEnabled: true,
    stream: true,
    codeCache: true,
  },
};

/** Only public, installed runtime bytes: no project paths, documents, tokens or file browsing. */
export function solidcraftAssetServer(
  root = process.env.STUDIO_SOLIDCRAFT_WEB_DIR?.trim() ||
    NodePath.join(NodeOS.homedir(), ".local/share/studio/solidcraft-occt/web"),
) {
  const files = [
    NodePath.join(root, "solidcraft.js"),
    NodePath.join(root, "solidcraft_bg.wasm.gz"),
  ];
  let cached: { stamp: string; version: Promise<string> } | undefined;
  async function version() {
    const stats = await Promise.all(files.map((file) => NodeFSP.stat(file)));
    const stamp = stats.map((s) => `${s.size}:${s.mtimeMs}:${s.ctimeMs}`).join("|");
    if (cached?.stamp !== stamp) {
      cached = {
        stamp,
        version: (async () => {
          const hash = NodeCrypto.createHash("sha256");
          for (const file of files) {
            for await (const bytes of NodeFS.createReadStream(file)) hash.update(bytes);
          }
          return hash.digest("hex");
        })(),
      };
    }
    return cached.version;
  }
  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    if (
      url.protocol !== `${SOLIDCRAFT_ASSET_SCHEME}:` ||
      url.hostname !== "runtime" ||
      url.port ||
      url.username ||
      url.password ||
      url.search ||
      !["GET", "HEAD"].includes(request.method)
    )
      return new Response(null, { status: 404 });
    const match = /^\/([a-f0-9]{64})\/(solidcraft\.js|solidcraft\.wasm)$/.exec(url.pathname);
    if (url.pathname !== "/manifest" && !match) return new Response(null, { status: 404 });
    try {
      const identity = await version();
      const headers = {
        "access-control-allow-origin": "*",
        "x-content-type-options": "nosniff",
      };
      if (!match)
        return Response.json(
          { version: identity, base: `${SOLIDCRAFT_ASSET_SCHEME}://runtime/${identity}/` },
          { headers: { ...headers, "cache-control": "no-store" } },
        );
      if (match[1] !== identity) return new Response(null, { status: 404 });
      const wasm = match[2] === "solidcraft.wasm";
      let body: ReadableStream<Uint8Array> | null = null;
      if (request.method !== "HEAD") {
        const input = NodeFS.createReadStream(files[wasm ? 1 : 0]!, { highWaterMark: 1024 * 1024 });
        if (wasm) {
          // Avoid tens of thousands of tiny protocol messages for the native runtime.
          const decoded = NodeZlib.createGunzip({ chunkSize: 1024 * 1024 });
          input.on("error", (error) => decoded.destroy(error));
          decoded.on("close", () => input.destroy());
          body = NodeStream.Readable.toWeb(input.pipe(decoded)) as ReadableStream<Uint8Array>;
        } else body = NodeStream.Readable.toWeb(input) as ReadableStream<Uint8Array>;
      }
      return new Response(body, {
        headers: {
          ...headers,
          "content-type": wasm ? "application/wasm" : "text/javascript",
          "cache-control": "public, max-age=31536000, immutable",
          etag: `"${identity}"`,
        },
      });
    } catch {
      // An uninstalled/incomplete runtime uses the existing scoped plugin transport.
      return new Response(null, { status: 404 });
    }
  };
}
