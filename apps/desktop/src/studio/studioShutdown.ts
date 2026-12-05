// @effect-diagnostics nodeBuiltinImport:off
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as Electron from "electron";
import { stopStudioEngine } from "./studioEngine.ts";

/** Called after the backend stops, while this app still owns its single-instance lock. */
export async function stopBundledStudioEngine(): Promise<void> {
  const resources = process.resourcesPath;
  const home = process.env.T3CODE_HOME;
  const engineDir = process.env.CAD_ENGINE_DIR;
  if (!resources || !home || !engineDir || !Electron.app.hasSingleInstanceLock()) return;
  const bundle = NodePath.join(resources, "studio");
  if (!NodeFS.existsSync(NodePath.join(bundle, "studio.json"))) return;
  // An externally overridden engine belongs to its owner, even when this app used it.
  if (NodePath.resolve(engineDir) !== NodePath.resolve(home, "cad", "engine")) return;
  await stopStudioEngine({
    python: NodePath.join(
      bundle,
      "python",
      // oxlint-disable-next-line t3code/no-global-process-runtime -- Node-only boundary selecting the bundled executable, as boot does.
      ...(NodeOS.platform() === "win32" ? ["python.exe"] : ["bin", "python3"]),
    ),
    engineDir,
  });
}
