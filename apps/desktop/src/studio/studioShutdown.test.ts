// @effect-diagnostics nodeBuiltinImport:off
import * as NodeEvents from "node:events";
import * as NodeChildProcess from "node:child_process";
import { afterEach, expect, it, vi } from "vite-plus/test";
import * as Electron from "electron";
import { stopBundledStudioEngine } from "./studioShutdown.ts";
import { stopStudioEngine } from "./studioEngine.ts";

vi.mock("electron", () => ({ app: { hasSingleInstanceLock: vi.fn() } }));
vi.mock("node:fs", () => ({ existsSync: () => true }));
vi.mock("node:child_process", () => ({ spawn: vi.fn(), spawnSync: vi.fn() }));

// The stop helper may hang independently of the daemon it asks to drain.
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("keeps shutdown pending without blocking and bounds an unresponsive stop helper", async () => {
  vi.useFakeTimers();
  const child = Object.assign(new NodeEvents.EventEmitter(), { kill: vi.fn() });
  vi.mocked(NodeChildProcess.spawn).mockReturnValue(
    child as unknown as NodeChildProcess.ChildProcess,
  );
  let done = false;
  const stopping = stopStudioEngine({ python: "missing-python", engineDir: "/owned/engine" });
  expect(stopping).toBeInstanceOf(Promise);
  void stopping.then(() => {
    done = true;
  });
  await Promise.resolve();
  expect(done).toBe(false);
  await vi.advanceTimersByTimeAsync(20_000);
  await stopping;
  expect(child.kill).toHaveBeenCalledExactlyOnceWith("SIGKILL");
});

it("clears the deadline after the helper exits, so a later PID is never signalled", async () => {
  vi.useFakeTimers();
  const child = Object.assign(new NodeEvents.EventEmitter(), { kill: vi.fn() });
  vi.mocked(NodeChildProcess.spawn).mockReturnValue(
    child as unknown as NodeChildProcess.ChildProcess,
  );
  const stopping = stopStudioEngine({ python: "missing-python", engineDir: "/owned/engine" });
  child.emit("exit", 0);
  await stopping;
  await vi.advanceTimersByTimeAsync(20_000);
  expect(child.kill).not.toHaveBeenCalled();
});

it.each([
  { locked: false, engine: "/studio/cad/engine" },
  { locked: true, engine: "/someone-else/cad/engine" },
])("leaves another instance's engine alone: %s", async ({ locked, engine }) => {
  const descriptor = Object.getOwnPropertyDescriptor(process, "resourcesPath");
  Object.defineProperty(process, "resourcesPath", { configurable: true, value: "/app/resources" });
  vi.stubEnv("T3CODE_HOME", "/studio");
  vi.stubEnv("CAD_ENGINE_DIR", engine);
  vi.mocked(Electron.app.hasSingleInstanceLock).mockReturnValue(locked);
  vi.mocked(NodeChildProcess.spawn).mockClear();
  try {
    await stopBundledStudioEngine();
    expect(NodeChildProcess.spawn).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllEnvs();
    if (descriptor) Object.defineProperty(process, "resourcesPath", descriptor);
    else Reflect.deleteProperty(process, "resourcesPath");
  }
});
