// @effect-diagnostics globalTimers:off - The standalone plugin runs in a browser without an Effect runtime.
import { editorLaunchUrl } from "../../../../apps/web/src/components/workbench/solidcraft/runtimeLaunch";
import type { Bridge } from "../../editor/src/bridge";

export interface SolidCraft {
  request<T>(method: string, params?: Record<string, unknown>): Promise<T>;
}

declare global {
  interface Window {
    solidcraft?: SolidCraft;
    __solidcraftLoad?: Record<string, number>;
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
      if (bytes.length < 1024 * 1024) controller.close();
      else pending.push(read());
    },
  });
}

export async function start(bridge: Bridge): Promise<SolidCraft> {
  const timing = (window.__solidcraftLoad ??= {});
  timing.runtimeStart = performance.now();
  // Resolve against this document, not srcdoc's inherited parent base URL. The explicit
  // about:srcdoc query is permitted while retaining the sandbox's opaque origin.
  history.replaceState(null, "", editorLaunchUrl(window.location.href));
  const glue = await new Response(asset(bridge, "solidcraft.js"), {
    headers: { "Content-Type": "text/javascript" },
  }).blob();
  timing.glueReady = performance.now();
  const url = URL.createObjectURL(glue);
  try {
    const { default: init } = await import(url);
    timing.wasmInitStart = performance.now();
    await init({
      module_or_path: new Response(
        asset(bridge, "solidcraft_bg.wasm.gz").pipeThrough(new DecompressionStream("gzip")),
        { headers: { "Content-Type": "application/wasm" } },
      ),
    });
  } finally {
    URL.revokeObjectURL(url);
  }
  timing.wasmInitEnd = performance.now();
  const deadline = performance.now() + 30000;
  while (!window.solidcraft) {
    if (performance.now() > deadline)
      throw new Error("SolidCraft failed to start. Check WebGPU or WebGL2 support.");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  timing.runtimeReady = performance.now();
  return window.solidcraft;
}
