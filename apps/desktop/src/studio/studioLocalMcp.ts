// @effect-diagnostics nodeBuiltinImport:off - desktop lifecycle and the bundled CAD command use Node.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeOS from "node:os";
import * as NodeUtil from "node:util";
import { app, ipcMain } from "electron";
import { startLocalMcp } from "./localMcpServer.ts";

export function installStudioLocalMcp() {
  let running: Awaited<ReturnType<typeof startLocalMcp>> | null = null;
  let changing = false;
  const state = () =>
    running === null
      ? { enabled: false, endpoint: null, token: null }
      : { enabled: true, endpoint: running.endpoint, token: running.token };
  ipcMain.handle("studio:local-mcp:status", state);
  ipcMain.handle("studio:local-mcp:set", async (_event, enabled: unknown) => {
    if (typeof enabled !== "boolean" || changing)
      throw new Error("Wait for the local MCP server to finish changing.");
    changing = true;
    try {
      if (!enabled && running !== null) {
        const previous = running;
        running = null;
        await previous.stop();
      }
      if (enabled && running === null) {
        const directory = process.env.CAD_LAUNCHER_DIR;
        // oxlint-disable-next-line t3code/no-global-process-runtime -- Node-only desktop boundary selecting the bundled launcher.
        if (!directory || NodeOS.platform() === "win32")
          throw new Error(
            "Local CAD connections currently need the Studio Mac app and its bundled CAD tools.",
          );
        const command = NodePath.join(directory, "cad");
        await NodeFSP.access(command);
        const exports = NodePath.join(app.getPath("userData"), "cad-mcp-exports");
        await NodeFSP.mkdir(exports, { recursive: true });
        running = await startLocalMcp(async (tool, model, signal) => {
          const output = NodePath.join(
            exports,
            `${NodeCrypto.randomUUID()}.${tool === "render_view_png" ? "png" : "step"}`,
          );
          const args =
            tool === "inspect_model"
              ? ["model", "inspect", model]
              : tool === "render_view_png"
                ? ["model", "snapshot", model, output]
                : ["model", "export", model, output];
          const result = await NodeUtil.promisify(NodeChildProcess.execFile)(command, args, {
            signal,
            timeout: 120000,
            maxBuffer: 8 * 1024 * 1024,
            env: process.env,
          });
          if (tool === "render_view_png") {
            const bytes = await NodeFSP.readFile(output);
            if (bytes.length > 20 * 1024 * 1024) throw new Error("PNG too large");
            return {
              content: [
                { type: "image", mimeType: "image/png", data: bytes.toString("base64") },
                { type: "text", text: output },
              ],
            };
          }
          return {
            content: [{ type: "text", text: tool === "export_step" ? output : result.stdout }],
          };
        });
      }
      return state();
    } finally {
      changing = false;
    }
  });
  app.once("before-quit", () => {
    void running?.stop();
    running = null;
  });
}
