// @effect-diagnostics nodeBuiltinImport:off
// Tests the pre-runtime bundle step on real folders, as it runs.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { applyStudioAppBundle, writeFilledCopy } from "./studioAppBundle.ts";
import {
  checkoutEngineEnv,
  STUDIO_DEV_ENGINE_PORT,
  STUDIO_ENGINE_PORT,
  studioEngineEnv,
  studioEngineLimits,
  stopStudioEngine,
} from "./studioEngine.ts";

const made: string[] = [];
const tempDir = (prefix = "studio-app-bundle-") => {
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), prefix));
  made.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of made.splice(0)) NodeFS.rmSync(dir, { recursive: true, force: true });
});

const write = (file: string, content: string) => {
  NodeFS.mkdirSync(NodePath.dirname(file), { recursive: true });
  NodeFS.writeFileSync(file, content);
};

/** A Resources folder with the bundle `scripts/build-studio-app.sh` stages. */
function resources(prefix?: string, extra: Record<string, unknown> = {}): string {
  const dir = tempDir(prefix);
  const bundle = NodePath.join(dir, "studio");
  write(
    NodePath.join(bundle, "studio.json"),
    JSON.stringify({
      name: "Studio",
      home: ".studio-test",
      profile: "studio",
      plugins: ["text-to-cad"],
      ...extra,
    }),
  );
  write(
    NodePath.join(bundle, "marketplace", ".claude-plugin", "marketplace.json"),
    JSON.stringify({ name: "studio-app", plugins: [] }),
  );
  write(
    NodePath.join(bundle, "marketplace", "plugins", "text-to-cad", "codex.mcp.json"),
    JSON.stringify({
      mcpServers: {
        cad: { command: "@@STUDIO_PYTHON@@" },
      },
    }),
  );
  write(
    NodePath.join(bundle, "marketplace", "plugins", "text-to-cad", "skills", "cad", "SKILL.md"),
    "Run `@@STUDIO_PYTHON@@ -m cad_server.cli snapshot part.step part.png`.\n",
  );
  return dir;
}

describe("studioEngineEnv", () => {
  it("gives Studio's CAD server its own folders under its home, and a port of its own", () => {
    const homes = ["/Users/a/.text-to-cad-studio", "/Users/a/.text-to-cad-studio-dev"];
    const release = studioEngineEnv(homes[0]!, { dev: false });
    const dev = studioEngineEnv(homes[1]!, { dev: true });
    for (const [env, home] of [
      [release, homes[0]!],
      [dev, homes[1]!],
    ] as const) {
      const folders = [env.CAD_STATE_DIR, env.CAD_CACHE_DIR, env.CAD_ENGINE_DIR];
      expect(new Set(folders).size).toBe(3);
      for (const folder of [...folders, env.CAD_LAUNCHER_DIR]) {
        expect(folder.startsWith(`${home}/`)).toBe(true);
      }
    }
    // Never a user's CAD server's 3245, nor a port it rolls to from there (64 past it); a checkout's
    // Studio never shares the app's.
    for (const port of [Number(release.CAD_ENGINE_PORT), Number(dev.CAD_ENGINE_PORT)]) {
      expect(port < 3245 || port > 3245 + 64).toBe(true);
    }
    expect(dev.CAD_ENGINE_PORT).toBe(String(STUDIO_DEV_ENGINE_PORT));
    expect(release.CAD_ENGINE_PORT).not.toBe(dev.CAD_ENGINE_PORT);
  });
});

describe("studioEngineLimits", () => {
  it("holds the engine to a few processes and a share of the machine's memory", () => {
    const gb = 2 ** 30;
    expect(studioEngineLimits(36 * gb)).toEqual({
      CAD_ENGINE_WORKERS: "4",
      CAD_ENGINE_MESH_WORKERS: "4",
      CAD_ENGINE_WORKER_RSS_MB: "4608",
      CAD_ENGINE_MEMORY_MB: "2304",
    });
    // A small machine keeps the engine's own floor for one worker, and room for a document.
    expect(studioEngineLimits(8 * gb)).toMatchObject({
      CAD_ENGINE_WORKER_RSS_MB: "2048",
      CAD_ENGINE_MEMORY_MB: "1024",
    });
  });
});

describe("checkoutEngineEnv", () => {
  it("runs a checkout's Studio on its own home and port, whatever its mode", () => {
    for (const env of [{}, { TEXT_TO_CAD_DEV: "1" }]) {
      expect(checkoutEngineEnv(env, "/Users/a")).toEqual(
        studioEngineEnv("/Users/a/.text-to-cad-studio-dev", { dev: true }),
      );
    }
    expect(checkoutEngineEnv({}, "/Users/a").CAD_ENGINE_PORT).not.toBe(String(STUDIO_ENGINE_PORT));
    expect(checkoutEngineEnv({ TEXT_TO_CAD_STUDIO_HOME: "/elsewhere" }, "/Users/a")).toMatchObject({
      CAD_STATE_DIR: "/elsewhere/cad/state",
    });
  });
});

describe("applyStudioAppBundle", () => {
  it("points the app at its own home, name, profile and CAD plugin", () => {
    const res = resources();
    const home = tempDir();
    const env: Record<string, string | undefined> = {};
    const engine = applyStudioAppBundle({ resourcesPath: res, homeDirectory: home, env });
    const studioHome = NodePath.join(home, ".studio-test");
    const marketplace = NodePath.join(studioHome, "studio-app-plugins");
    const python = NodePath.join(res, "studio", "python", "bin", "python3");
    expect(env).toMatchObject({
      T3CODE_HOME: studioHome,
      VITE_APP_BASE_NAME: "Studio",
      T3CODE_DESKTOP_PROFILE: "studio",
      T3CODE_DEFAULT_PLUGINS: "text-to-cad",
      T3CODE_PLUGIN_MARKETPLACE: marketplace,
      STUDIO_NEW_PROJECTS_DIR: NodePath.join(home, "Documents", "Studio"),
    });
    // Its CAD server keeps its state, cache, engine and port apart from a user's own.
    const cad = NodePath.join(studioHome, "cad");
    expect(env).toMatchObject({
      CAD_STATE_DIR: NodePath.join(cad, "state"),
      CAD_CACHE_DIR: NodePath.join(cad, "cache"),
      CAD_ENGINE_DIR: NodePath.join(cad, "engine"),
      CAD_ENGINE_PORT: String(STUDIO_ENGINE_PORT),
      CAD_LAUNCHER_DIR: NodePath.join(studioHome, "bin"),
      // The CAD tools never update themselves past Studio's pin, and send no telemetry of their own.
      CAD_UPDATE_CHECK: "0",
      CAD_TELEMETRY: "0",
      // A `cad mcp` it starts runs Studio's own server, never a global cad's.
      CAD_STUDIO_ENGINE: "1",
      // The app's Python writes no bytecode into the signed app.
      PYTHONDONTWRITEBYTECODE: "1",
    });
    // As it quits, the app stops that engine, by its own Python.
    expect(engine).toEqual({ python, engineDir: NodePath.join(cad, "engine") });
    expect(env.PATH).toBe(NodePath.join(studioHome, "bin"));
    const skill = NodeFS.readFileSync(
      NodePath.join(marketplace, "plugins", "text-to-cad", "skills", "cad", "SKILL.md"),
      "utf8",
    );
    expect(skill).toBe(`Run \`${python} -m cad_server.cli snapshot part.step part.png\`.\n`);
    const config = JSON.parse(
      NodeFS.readFileSync(
        NodePath.join(marketplace, "plugins", "text-to-cad", "codex.mcp.json"),
        "utf8",
      ),
    );
    expect(config.mcpServers.cad.command).toBe(python);
    // Studio's own `cad`, the bundled Python's, where the skills look for it.
    const bin = NodePath.join(studioHome, "bin");
    expect(NodeFS.readFileSync(NodePath.join(bin, "cad"), "utf8")).toBe(
      `#!/bin/sh\nexec '${python}' -P -B -m cad_server.cli "$@"\n`,
    );
    expect(NodeFS.readFileSync(NodePath.join(bin, "cad.cmd"), "utf8")).toBe(
      `@"${python}" -P -B -m cad_server.cli %*\r\n`,
    );
    const installer = NodePath.join(res, "studio", "tools", "studio_freecad.py");
    expect(NodeFS.readFileSync(NodePath.join(bin, "studio-install-freecad"), "utf8")).toBe(
      `#!/bin/sh\nexec '${python}' -P -B '${installer}' "$@"\n`,
    );
  });

  it("runs Windows's Python, quoted in the skills where its folder has a space", () => {
    // As under a Windows user folder like C:\Users\Amy Zhou.
    const res = resources("Studio Test ");
    const home = tempDir();
    applyStudioAppBundle({ resourcesPath: res, homeDirectory: home, env: {}, platform: "win32" });
    const plugin = NodePath.join(
      home,
      ".studio-test",
      "studio-app-plugins",
      "plugins",
      "text-to-cad",
    );
    const python = NodePath.join(res, "studio", "python", "python.exe");
    expect(NodeFS.readFileSync(NodePath.join(plugin, "skills", "cad", "SKILL.md"), "utf8")).toBe(
      `Run \`"${python}" -m cad_server.cli snapshot part.step part.png\`.\n`,
    );
    const config = JSON.parse(NodeFS.readFileSync(NodePath.join(plugin, "codex.mcp.json"), "utf8"));
    expect(config.mcpServers.cad.command).toBe(python);
    expect(NodeFS.readFileSync(NodePath.join(home, ".studio-test", "bin", "cad.cmd"), "utf8")).toBe(
      `@"${python}" -P -B -m cad_server.cli %*\r\n`,
    );
  });

  it("stands in for freecadcmd on a Mac until Studio's FreeCAD is installed, never over it", () => {
    const res = resources();
    const home = tempDir();
    const bin = NodePath.join(home, ".studio-test", "bin");
    const freecadcmd = NodePath.join(bin, "freecadcmd");
    const start = (platform: NodeJS.Platform) =>
      applyStudioAppBundle({ resourcesPath: res, homeDirectory: home, env: {}, platform });
    start("win32");
    expect(NodeFS.existsSync(freecadcmd)).toBe(false);
    start("darwin");
    const standIn = NodeFS.readFileSync(freecadcmd, "utf8");
    expect(standIn).toContain("studio-install-freecad installs FreeCAD for Studio.");
    expect(NodeFS.statSync(freecadcmd).mode & 0o111).not.toBe(0);
    // Studio's FreeCAD, once linked, stays; a link to a deleted one goes back to the stand-in.
    const program = NodePath.join(home, "FreeCAD.app", "freecadcmd");
    write(program, "#!/bin/sh\n");
    NodeFS.rmSync(freecadcmd);
    NodeFS.symlinkSync(program, freecadcmd);
    start("darwin");
    expect(NodeFS.readlinkSync(freecadcmd)).toBe(program);
    NodeFS.rmSync(program);
    start("darwin");
    expect(NodeFS.lstatSync(freecadcmd).isSymbolicLink()).toBe(false);
    expect(NodeFS.readFileSync(freecadcmd, "utf8")).toBe(standIn);
    // A freecadcmd of someone else's is left alone.
    NodeFS.writeFileSync(freecadcmd, "#!/bin/sh\nexec their-freecad\n");
    start("darwin");
    expect(NodeFS.readFileSync(freecadcmd, "utf8")).toBe("#!/bin/sh\nexec their-freecad\n");
  });

  it("points the app at its samples folder when the bundle has one", () => {
    const res = resources();
    const samples = NodePath.join(res, "studio", "sample");
    const sample = NodePath.join(samples, "servo-bracket");
    write(
      NodePath.join(sample, "studio-sample.json"),
      '{ "sample": "servo-bracket", "version": 1 }',
    );
    const env: Record<string, string | undefined> = {};
    applyStudioAppBundle({ resourcesPath: res, homeDirectory: tempDir(), env });
    expect(env.T3CODE_SAMPLES_DIR).toBe(samples);
  });

  it("leaves the samples folder unset without one", () => {
    const env: Record<string, string | undefined> = {};
    applyStudioAppBundle({ resourcesPath: resources(), homeDirectory: tempDir(), env });
    expect(env.T3CODE_SAMPLES_DIR).toBeUndefined();
  });

  it("names the bundled library wheel to the CAD tools when the bundle has one", () => {
    const res = resources();
    const wheels = NodePath.join(res, "studio", "wheels");
    write(NodePath.join(wheels, "cad-0.11.3-py3-none-any.whl"), "");
    const env: Record<string, string | undefined> = {};
    applyStudioAppBundle({ resourcesPath: res, homeDirectory: tempDir(), env });
    expect(env.CAD_UPDATE_FIND_LINKS).toBe(wheels);

    const none: Record<string, string | undefined> = {};
    applyStudioAppBundle({ resourcesPath: resources(), homeDirectory: tempDir(), env: none });
    expect(none.CAD_UPDATE_FIND_LINKS).toBeUndefined();
  });

  it("says the versions the build was given, and none it was not", () => {
    const env: Record<string, string | undefined> = {};
    applyStudioAppBundle({
      resourcesPath: resources(undefined, { version: "0.2.0", textToCad: "0.10.3" }),
      homeDirectory: tempDir(),
      env,
    });
    expect(env.T3CODE_APP_VERSION).toBe("0.2.0");
    expect(env.STUDIO_TEXT_TO_CAD_VERSION).toBe("0.10.3");

    const older: Record<string, string | undefined> = {};
    applyStudioAppBundle({ resourcesPath: resources(), homeDirectory: tempDir(), env: older });
    expect(older.T3CODE_APP_VERSION).toBeUndefined();
    expect(older.STUDIO_TEXT_TO_CAD_VERSION).toBeUndefined();

    const bad: Record<string, string | undefined> = {};
    applyStudioAppBundle({
      resourcesPath: resources(undefined, { version: "0.2.0\nmade up", textToCad: 3 }),
      homeDirectory: tempDir(),
      env: bad,
    });
    expect(bad.T3CODE_APP_VERSION).toBeUndefined();
    expect(bad.STUDIO_TEXT_TO_CAD_VERSION).toBeUndefined();
  });

  it("sends usage counts only from a build made with a usage receiver", () => {
    const env: Record<string, string | undefined> = {};
    applyStudioAppBundle({
      resourcesPath: resources(undefined, { usageUrl: "https://usage.example" }),
      homeDirectory: tempDir(),
      env,
    });
    expect(env.T3CODE_USAGE_URL).toBe("https://usage.example");

    const none: Record<string, string | undefined> = {};
    applyStudioAppBundle({ resourcesPath: resources(), homeDirectory: tempDir(), env: none });
    expect(none.T3CODE_USAGE_URL).toBeUndefined();

    const plain: Record<string, string | undefined> = {};
    applyStudioAppBundle({
      resourcesPath: resources(undefined, { usageUrl: "http://usage.example" }),
      homeDirectory: tempDir(),
      env: plain,
    });
    expect(plain.T3CODE_USAGE_URL).toBeUndefined();
  });

  it("shows Teams only from a build made with a team hub and its key", () => {
    const hub = { teamsUrl: "https://hub.example", teamsKey: "sb_publishable_0123456789abcdef" };
    const env: Record<string, string | undefined> = {};
    applyStudioAppBundle({
      resourcesPath: resources(undefined, { ...hub, reviewUrl: "https://review.example" }),
      homeDirectory: tempDir(),
      env,
    });
    expect(env.STUDIO_TEAMS_URL).toBe("https://hub.example");
    expect(env.STUDIO_TEAMS_KEY).toBe("sb_publishable_0123456789abcdef");
    expect(env.STUDIO_REVIEW_URL).toBe("https://review.example");

    for (const half of [
      { teamsUrl: hub.teamsUrl },
      { ...hub, teamsUrl: "http://hub.example" },
      { ...hub, teamsKey: "short" },
    ]) {
      const none: Record<string, string | undefined> = {};
      applyStudioAppBundle({
        resourcesPath: resources(undefined, half),
        homeDirectory: tempDir(),
        env: none,
      });
      expect(none.STUDIO_TEAMS_URL).toBeUndefined();
    }
  });

  it("leaves what the environment already says", () => {
    const home = tempDir();
    const res = resources();
    write(NodePath.join(res, "studio", "sample", "servo-bracket", "studio-sample.json"), "{}");
    const env: Record<string, string | undefined> = {
      T3CODE_HOME: NodePath.join(home, "elsewhere"),
      T3CODE_SAMPLES_DIR: NodePath.join(home, "my-samples"),
    };
    applyStudioAppBundle({ resourcesPath: res, homeDirectory: home, env });
    expect(env.T3CODE_HOME).toBe(NodePath.join(home, "elsewhere"));
    expect(env.T3CODE_PLUGIN_MARKETPLACE).toBe(
      NodePath.join(home, "elsewhere", "studio-app-plugins"),
    );
    expect(env.T3CODE_SAMPLES_DIR).toBe(NodePath.join(home, "my-samples"));
  });

  it("does nothing without a bundle, as in T3 Code or Studio from a checkout", () => {
    const env: Record<string, string | undefined> = {};
    expect(applyStudioAppBundle({ resourcesPath: tempDir(), homeDirectory: tempDir(), env })).toBe(
      null,
    );
    expect(applyStudioAppBundle({ resourcesPath: undefined, homeDirectory: tempDir(), env })).toBe(
      null,
    );
    expect(env).toEqual({});
  });
});

describe("stopStudioEngine", () => {
  /** A Python that writes down how it was run, as the engine's stop would be. */
  function recordingPython() {
    const dir = tempDir();
    const python = NodePath.join(dir, "python3");
    const record = NodePath.join(dir, "record");
    write(python, `#!/bin/sh\necho "$CAD_ENGINE_DIR $*" >> '${record}'\n`);
    NodeFS.chmodSync(python, 0o755);
    const runs = () =>
      NodeFS.existsSync(record) ? NodeFS.readFileSync(record, "utf8").trim().split("\n") : [];
    return { python, runs };
  }

  it("stops only Studio's engine, whichever engine the environment names", async () => {
    const { python, runs } = recordingPython();
    vi.stubEnv("CAD_ENGINE_DIR", "/Users/a/.cad/engine");
    try {
      await stopStudioEngine({ python, engineDir: "/Users/a/.text-to-cad-studio/cad/engine" });
    } finally {
      vi.unstubAllEnvs();
    }
    expect(runs()).toEqual([
      "/Users/a/.text-to-cad-studio/cad/engine -P -B -m cad_server.engine stop",
    ]);
  });

  it("stops nothing without an engine folder, which would name the person's own engine", async () => {
    const { python, runs } = recordingPython();
    await stopStudioEngine({ python, engineDir: "" });
    expect(runs()).toEqual([]);
  });
});

describe("writeFilledCopy", () => {
  it("rewrites only what changed and drops what the bundle no longer has", () => {
    const source = tempDir();
    const target = tempDir();
    write(NodePath.join(source, "a.md"), "@@STUDIO_PYTHON@@\n");
    write(NodePath.join(target, "old.md"), "left from an earlier version\n");
    writeFilledCopy(source, target, { "@@STUDIO_PYTHON@@": "/Apps/Studio/python3" });
    const first = NodeFS.statSync(NodePath.join(target, "a.md")).mtimeMs;
    expect(NodeFS.readFileSync(NodePath.join(target, "a.md"), "utf8")).toBe(
      "/Apps/Studio/python3\n",
    );
    expect(NodeFS.existsSync(NodePath.join(target, "old.md"))).toBe(false);
    writeFilledCopy(source, target, { "@@STUDIO_PYTHON@@": "/Apps/Studio/python3" });
    expect(NodeFS.statSync(NodePath.join(target, "a.md")).mtimeMs).toBe(first);
  });
});
