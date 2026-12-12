import { app, dialog } from "electron";

export function configureStudioWebGL(platform: string): void {
  if (platform !== "win32") return;
  // Chromium may block otherwise usable Windows drivers before trying WebGL.
  app.commandLine.appendSwitch("ignore-gpu-blocklist");
  app.once("gpu-info-update", () => {
    const status = app.getGPUFeatureStatus().webgl;
    if (status !== "disabled_off" && status !== "unavailable_off") return;
    dialog.showErrorBox(
      "3D graphics are unavailable",
      "Studio could not enable WebGL. Update your graphics driver from Intel, AMD, or NVIDIA, restart Windows, and reopen Studio. If you are using Remote Desktop, try opening Studio directly on the computer. If this continues, include your GPU model and driver version in a support report.",
    );
  });
}
