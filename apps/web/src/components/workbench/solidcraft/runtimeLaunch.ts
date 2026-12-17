export function editorLaunchUrl(href: string, platform = ""): string {
  const url = new URL(href);
  url.searchParams.set("embed", "editor");
  // macOS Electron's eager WebGPU pipelines stall the first compositor frame. Use
  // SolidCraft's supported renderer fallback; explicit native launch choices win.
  if (
    url.protocol === "mcp-app:" &&
    platform.startsWith("Mac") &&
    !url.searchParams.has("webgpu") &&
    !url.searchParams.has("webgl")
  )
    url.searchParams.set("webgl", "1");
  return url.href;
}
