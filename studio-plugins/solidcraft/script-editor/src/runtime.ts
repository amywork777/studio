// @effect-diagnostics globalTimers:off - The standalone plugin runs in a browser without an Effect runtime.
import type { Bridge } from "../../editor/src/bridge";

export interface SolidCraft {
  request<T>(method: string, params?: Record<string, unknown>): Promise<T>;
}

declare global {
  interface Window {
    solidcraft?: SolidCraft;
  }
}

// Start compiling as chunks arrive instead of retaining the compressed runtime in the frame.
function asset(bridge: Bridge, name: string) {
  let index = 0;
  return new ReadableStream<Uint8Array<ArrayBuffer>>({
    async pull(controller) {
      const data = atob(await bridge.readChunk(`ui://studio/solidcraft/${name}/${index++}`));
      const bytes = new Uint8Array(data.length);
      for (let j = 0; j < data.length; j++) bytes[j] = data.charCodeAt(j);
      controller.enqueue(bytes);
      if (bytes.length < 1024 * 1024) controller.close();
    },
  });
}

export async function start(bridge: Bridge): Promise<SolidCraft> {
  // The staged mcp-app document owns its origin. Start in SolidCraft's non-persistent editor mode.
  history.replaceState(null, "", "?embed=editor");
  const glue = await new Response(asset(bridge, "solidcraft.js"), {
    headers: { "Content-Type": "text/javascript" },
  }).blob();
  const stream = asset(bridge, "solidcraft_bg.wasm.gz").pipeThrough(
    new DecompressionStream("gzip"),
  );
  const url = URL.createObjectURL(glue);
  try {
    const { default: init } = await import(url);
    await init({
      module_or_path: new Response(stream, { headers: { "Content-Type": "application/wasm" } }),
    });
  } finally {
    URL.revokeObjectURL(url);
  }
  const deadline = performance.now() + 30000;
  while (!window.solidcraft) {
    if (performance.now() > deadline)
      throw new Error("SolidCraft failed to start. Check WebGPU or WebGL2 support.");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return window.solidcraft;
}
