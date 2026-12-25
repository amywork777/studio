// @effect-diagnostics globalTimers:off globalFetch:off - The standalone plugin runs in a browser without an Effect runtime.
import { raceStartupFrames } from "../../../../apps/web/src/components/workbench/solidcraft/startupFrames";
import { editorLaunchUrl } from "../../../../apps/web/src/components/workbench/solidcraft/runtimeLaunch";
import type { Bridge } from "../../editor/src/bridge";
import { evaluator } from "./evaluator";
import { stillHand } from "./nativeViewportCamera.js";

export interface SolidCraft {
  /** Works a design out away from the page's thread. Older installed runtimes have no such call. */
  evaluate?: ReturnType<typeof evaluator>;
  /** It has not started, so it has no icons to give yet. */
  readonly starting?: boolean;
  toolbarIcon?(name: string, dark: boolean, size: number): Uint8Array;
  finishStartupFrames?(): void;
  beginNativeLoad?(): void;
  request<T>(method: string, params?: Record<string, unknown>): Promise<T>;
}

declare global {
  interface Window {
    solidcraft?: SolidCraft;
    __solidcraftLoad?: Record<string, number>;
    __solidcraftRuntimeIdentity?: string;
    __solidcraftRequests?: { method: string; start: number; end: number }[];
  }
}

// Start compiling as chunks arrive instead of retaining the compressed runtime in the frame.
function asset(bridge: Bridge, name: string) {
  let index = 0;
  // Bound read-ahead to four chunks: overlap IPC without retaining the 118 MB asset.
  const read = () =>
    bridge.readChunk(`ui://studio/solidcraft/${name}/${index++}`).then(
      (data) => ({ data }),
      (error: unknown) => ({ error }),
    );
  const pending = Array.from({ length: 4 }, read);
  return new ReadableStream<Uint8Array<ArrayBuffer>>({
    async pull(controller) {
      const reply = await pending.shift()!;
      if ("error" in reply) {
        controller.error(reply.error);
        return;
      }
      const data = atob(reply.data);
      const bytes = new Uint8Array(data.length);
      for (let j = 0; j < data.length; j++) bytes[j] = data.charCodeAt(j);
      controller.enqueue(bytes);
      if (bytes.length < 1024 * 1024) {
        if (name.endsWith("wasm.gz"))
          (window.__solidcraftLoad ??= {}).wasmTransferEnd = performance.now();
        controller.close();
      } else pending.push(read());
    },
  });
}

async function installedAssets(): Promise<string | undefined> {
  if (window.location.protocol !== "mcp-app:") return;
  try {
    const response = await fetch("studio-solidcraft://runtime/manifest", {
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) return;
    const manifest = await response.json();
    if (
      typeof manifest.version === "string" &&
      /^[a-f0-9]{64}$/.test(manifest.version) &&
      manifest.base === `studio-solidcraft://runtime/${manifest.version}/`
    ) {
      window.__solidcraftRuntimeIdentity = manifest.version;
      return manifest.base;
    }
  } catch {
    // Web and older desktop hosts retain the scoped MCP resource transport.
  }
}

export async function start(bridge: Bridge): Promise<SolidCraft> {
  const timing = (window.__solidcraftLoad ??= {});
  let stopFrameRace = () => {};
  timing.runtimeStart = performance.now();
  // Resolve against this document, not srcdoc's inherited parent base URL. The explicit
  // about:srcdoc query is permitted while retaining the sandbox's opaque origin.
  history.replaceState(null, "", editorLaunchUrl(window.location.href, navigator.platform));
  const installed = await installedAssets();
  if (!installed) {
    const manifest = JSON.parse(await bridge.readText("ui://studio/solidcraft/runtime-manifest"));
    if (typeof manifest.wasm === "string" && /^[a-f0-9]{64}$/.test(manifest.wasm))
      window.__solidcraftRuntimeIdentity = manifest.wasm;
  }
  timing.assetsReady = performance.now();
  timing.directAssets = installed ? 1 : 0;
  const glueResponse = installed
    ? await fetch(`${installed}solidcraft.js`)
    : new Response(asset(bridge, "solidcraft.js"), {
        headers: { "Content-Type": "text/javascript" },
      });
  if (!glueResponse.ok)
    throw new Error("SolidCraft runtime changed during startup. Reopen the editor.");
  const glue = await glueResponse.blob();
  timing.glueReady = performance.now();
  const url = URL.createObjectURL(glue);
  let toolbarIcon: SolidCraft["toolbarIcon"];
  let evaluate: SolidCraft["evaluate"];
  try {
    const { default: init, studio_toolbar_icon, studio_evaluate } = await import(url);
    toolbarIcon = studio_toolbar_icon;
    timing.wasmInitStart = performance.now();
    const response = installed
      ? await fetch(`${installed}solidcraft.wasm`)
      : new Response(
          asset(bridge, "solidcraft_bg.wasm.gz").pipeThrough(new DecompressionStream("gzip")),
          { headers: { "Content-Type": "application/wasm" } },
        );
    if (!response.ok)
      throw new Error("SolidCraft runtime changed during startup. Reopen the editor.");
    timing.wasmResponse = performance.now();
    // A stable versioned Response URL lets Chromium reuse its compiled-code cache.
    // Module instances cannot be stored in IndexedDB or sent across this sandbox.
    const compiled = await WebAssembly.compileStreaming(response);
    timing.wasmCompileEnd = performance.now();
    if (studio_evaluate) evaluate = evaluator(await glue.text(), compiled);
    // SolidCraft holds the page up while it starts, and the part may already be on screen and in use.
    await stillHand();
    stopFrameRace = raceStartupFrames(window);
    try {
      await init({ module_or_path: compiled });
      timing.wasmInitEnd = performance.now();
      const firstFrameDeadline = performance.now() + 30000;
      while (!window.solidcraft) {
        if (performance.now() > firstFrameDeadline)
          throw new Error("SolidCraft failed to initialize its native frame.");
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      timing.nativeFrameProbeStart = performance.now();
      await window.solidcraft.request("document.revision");
      timing.nativeFrameProbeEnd = performance.now();
    } catch (error) {
      stopFrameRace();
      throw error;
    }
  } finally {
    URL.revokeObjectURL(url);
  }
  const deadline = performance.now() + 30000;
  while (!window.solidcraft) {
    if (performance.now() > deadline)
      throw new Error("SolidCraft failed to start. Check WebGPU or WebGL2 support.");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  timing.runtimeReady = performance.now();
  const native = window.solidcraft;
  return {
    ...(toolbarIcon ? { toolbarIcon } : {}),
    ...(evaluate ? { evaluate } : {}),
    beginNativeLoad() {
      stopFrameRace = raceStartupFrames(window);
    },
    finishStartupFrames() {
      stopFrameRace();
      timing.nativeFrameVisible ??= performance.now();
    },
    async request<T>(method: string, params?: Record<string, unknown>): Promise<T> {
      const began = performance.now();
      try {
        return await native.request<T>(method, params);
      } finally {
        const end = performance.now();
        const requests = (window.__solidcraftRequests ??= []);
        if (requests.length < 32) requests.push({ method, start: began, end });
        const key = `request:${method}`;
        timing[key] = (timing[key] ?? 0) + end - began;
        timing[`${key}:count`] = (timing[`${key}:count`] ?? 0) + 1;
      }
    },
  };
}
