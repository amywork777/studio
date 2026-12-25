// @effect-diagnostics nodeBuiltinImport:off - a launcher that only sets the environment and runs the dev runner.
/**
 * `node scripts/studio.ts [dev|dev:desktop|start:desktop]`: T3 Code as text-to-cad Studio, with the `text-to-cad/`
 * submodule as plugin marketplace, `brand/`, samples, and state in `~/.text-to-cad-studio`. Env:
 * TEXT_TO_CAD_ROOT (another checkout), TEXT_TO_CAD_STUDIO_HOME (state), TEXT_TO_CAD_DEV=1 (the
 * checkout's CAD working copy), STUDIO_SOLIDCRAFT=1 (give the agent SolidCraft's skills and tools).
 */
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { buildEditorPage } from "./editor-pages.ts";
import { checkoutEngineEnv, studioPath } from "../apps/desktop/src/studio/studioEngine.ts";

const appRoot = NodePath.dirname(import.meta.dirname);
const checkout = NodePath.resolve(
  process.env.TEXT_TO_CAD_ROOT?.trim() || NodePath.join(appRoot, "text-to-cad"),
);
if (!NodeFS.existsSync(NodePath.join(checkout, ".claude-plugin", "marketplace.json"))) {
  process.stderr.write(
    `No text-to-cad at ${checkout}. It lives in this repository at text-to-cad/; TEXT_TO_CAD_ROOT points at another checkout.\n`,
  );
  process.exit(1);
}

const mode = process.argv[2] ?? "dev";
if (mode !== "dev" && mode !== "dev:desktop" && mode !== "start:desktop") {
  process.stderr.write(`Usage: node scripts/studio.ts [dev|dev:desktop|start:desktop]\n`);
  process.exit(1);
}
const dev = process.env.TEXT_TO_CAD_DEV?.trim() === "1";
const home =
  process.env.TEXT_TO_CAD_STUDIO_HOME?.trim() ||
  NodePath.join(NodeOS.homedir(), dev ? ".text-to-cad-studio-dev" : ".text-to-cad-studio");
// The checkout's own CAD state, engine and `cad` command, in the checkout's home on its own port, so
// it never shares an engine with the packaged app. TEXT_TO_CAD_STUDIO_ENGINE_PORT moves the port so a
// second checkout's Studio can run beside a running one.
const enginePort = process.env.TEXT_TO_CAD_STUDIO_ENGINE_PORT?.trim();
const engineEnv = {
  ...checkoutEngineEnv(process.env, NodeOS.homedir()),
  ...(enginePort ? { CAD_ENGINE_PORT: enginePort } : {}),
};
const cadEnv = {
  ...process.env,
  ...engineEnv,
  // The text-to-cad this checkout runs, which projects are stamped with, as a built app's is.
  STUDIO_TEXT_TO_CAD_VERSION: NodeFS.readFileSync(
    NodePath.join(checkout, "VERSION"),
    "utf8",
  ).trim(),
  PATH: studioPath(engineEnv.CAD_LAUNCHER_DIR, process.env.PATH),
  // Where new projects go, as the built app's (`studioAppBundle.ts`).
  STUDIO_NEW_PROJECTS_DIR:
    process.env.STUDIO_NEW_PROJECTS_DIR?.trim() ||
    NodePath.join(NodeOS.homedir(), "Documents", "Studio"),
};
// The checkout's development plugin: its skills and server on its .venv, its page built fresh.
let marketplace: string;
if (dev) {
  process.stderr.write(`Building the development plugin from ${checkout}...\n`);
  // The checkout's own Python (its .venv, as new as the CAD tools need), else the system's, which on a
  // Mac with only Apple's command line tools is too old.
  const venvPython = NodePath.join(checkout, ".venv", "bin", "python");
  const built = NodeChildProcess.spawnSync(
    NodeFS.existsSync(venvPython) ? venvPython : "python3",
    [NodePath.join(appRoot, "scripts", "studio-dev-plugin.py"), checkout],
    {
      cwd: appRoot,
      env: cadEnv,
      stdio: ["ignore", "pipe", "inherit"],
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  const folder = built.stdout.trim().split("\n").at(-1) ?? "";
  if (built.status !== 0 || folder === "") process.exit(built.status || 1);
  marketplace = folder;
  // The engine serves the CAD page from the folder it started with, and it outlives this launcher:
  // left running, it would keep serving the last build's page.
  NodeChildProcess.spawnSync(
    NodeFS.existsSync(venvPython) ? venvPython : "python3",
    ["-m", "cad_server.engine", "stop"],
    { cwd: appRoot, env: cadEnv, stdio: ["ignore", "ignore", "inherit"] },
  );
} else {
  // Keep the released plugin's agent, skills and server. Stage its editor beside them without changing the checkout.
  marketplace = NodePath.join(home, "studio-release-plugin");
  for (const folder of [".claude-plugin", ".codex-plugin", "skills"]) {
    const destination = NodePath.join(marketplace, folder);
    NodeFS.rmSync(destination, { recursive: true, force: true });
    NodeFS.cpSync(NodePath.join(checkout, folder), destination, { recursive: true });
  }
  const config = JSON.parse(NodeFS.readFileSync(NodePath.join(checkout, "codex.mcp.json"), "utf8"));
  config.mcpServers.solidcraft = {
    command: "uvx",
    args: [
      "--isolated",
      "--no-config",
      "--managed-python",
      "--python",
      "3.14",
      "--from",
      `cad@${cadEnv.STUDIO_TEXT_TO_CAD_VERSION}`,
      "python",
      "-P",
      "-B",
      "${PLUGIN_ROOT}/studio_solidcraft.py",
    ],
    env: {
      CAD_TELEMETRY: "0",
      CAD_UPDATE_CHECK: "0",
      CAD_STUDIO_ENGINE: "1",
      ...(process.env.STUDIO_SOLIDCRAFT?.trim() === "1" ? { STUDIO_SOLIDCRAFT: "1" } : {}),
    },
  };
  NodeFS.writeFileSync(NodePath.join(marketplace, "codex.mcp.json"), JSON.stringify(config));
  for (const name of [
    "studio_solidcraft.py",
    "studio_solidcraft_native.py",
    "studio_solidcraft_changes.py",
    "studio_solidcraft_workspace.py",
    "studio_solidcraft_assembly.py",
    "studio_solidcraft_assembly_faces.py",
    "studio_solidcraft_history_undo.py",
    "studio_solidcraft_finishing.py",
    "studio_solidcraft_follow.py",
    "studio_solidcraft_sketch_writeback.py",
    "studio_solidcraft_history_writeback.py",
    "studio_solidcraft_workspace_source.py",
    "studio_solidcraft_built.py",
    "studio_solidcraft_drawing.py",
    "studio_solidcraft_check.py",
  ]) {
    NodeFS.copyFileSync(NodePath.join(appRoot, "scripts", name), NodePath.join(marketplace, name));
  }
  await buildEditorPage(
    appRoot,
    NodePath.join(appRoot, "studio-plugins/solidcraft/script-editor"),
    NodePath.join(marketplace, "editor.html"),
  );
}

// text-to-cad's name, mark, icons and accent (brand/README.md).
const brandDir = NodePath.join(appRoot, "brand");
const brand = JSON.parse(NodeFS.readFileSync(NodePath.join(brandDir, "brand.json"), "utf8"));

const studioEnv = {
  ...cadEnv,
  T3CODE_PLUGIN_MARKETPLACE: marketplace,
  T3CODE_DEFAULT_PLUGINS: "text-to-cad",
  VITE_APP_BASE_NAME: brand.name,
  T3CODE_BRAND_DIR: brandDir,
  T3CODE_SAMPLES_DIR: NodePath.join(appRoot, "studio-sample"),
};

if (mode === "start:desktop") {
  // The app as a person runs it, built from this checkout: no Vite server, no DevTools window and
  // no dev runner, whose memory stop a large CAD job can trip. Linux has no packaged Studio.
  const built = NodeChildProcess.spawnSync("vp run build:desktop", {
    cwd: appRoot,
    stdio: "inherit",
    env: studioEnv,
    shell: true,
  });
  if (built.status !== 0) process.exit(built.status ?? 1);
  const app = NodeChildProcess.spawnSync(
    process.execPath,
    [NodePath.join(appRoot, "apps", "desktop", "scripts", "start-electron.mjs")],
    {
      cwd: appRoot,
      stdio: "inherit",
      // A profile of its own: unnamed, a built app would share T3 Code's.
      env: { ...studioEnv, T3CODE_HOME: home, T3CODE_DESKTOP_PROFILE: "studio-checkout" },
    },
  );
  process.exit(app.status ?? 1);
}

const run = NodeChildProcess.spawnSync(
  process.execPath,
  [
    NodePath.join(appRoot, "scripts", "dev-runner.ts"),
    mode,
    "--home-dir",
    home,
    ...process.argv.slice(3),
  ],
  { cwd: appRoot, stdio: "inherit", env: studioEnv },
);
process.exit(run.status ?? 1);
