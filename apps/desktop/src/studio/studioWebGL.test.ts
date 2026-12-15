import { expect, it, vi } from "vite-plus/test";
const { app, dialog } = vi.hoisted(() => ({
  app: {
    commandLine: { appendSwitch: vi.fn() },
    once: vi.fn(),
    getGPUFeatureStatus: vi.fn(),
  },
  dialog: { showErrorBox: vi.fn() },
}));
vi.mock("electron", () => ({ app, dialog }));
import { configureStudioWebGL } from "./studioWebGL.ts";

it("checks Windows WebGL after GPU initialization and explains unavailable graphics", () => {
  vi.clearAllMocks();
  configureStudioWebGL("darwin");
  expect(app.once).not.toHaveBeenCalled();
  configureStudioWebGL("win32");
  expect(app.commandLine.appendSwitch).toHaveBeenCalledWith("ignore-gpu-blocklist");
  const check = app.once.mock.calls[0]![1];
  for (const webgl of ["enabled", "unavailable_software"]) {
    app.getGPUFeatureStatus.mockReturnValue({ webgl });
    check();
    expect(dialog.showErrorBox).not.toHaveBeenCalled();
  }
  app.getGPUFeatureStatus.mockReturnValue({ webgl: "unavailable_off" });
  check();
  expect(dialog.showErrorBox).toHaveBeenCalledOnce();
});
