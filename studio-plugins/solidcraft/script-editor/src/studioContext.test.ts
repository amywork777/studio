import { afterEach, expect, it, vi } from "vite-plus/test";
import { StudioContext } from "./studioContext";
import type { Bridge } from "../../editor/src/bridge";
import type { SolidCraft } from "./runtime";
import type { ScriptSnapshot } from "../../../../apps/web/src/components/workbench/solidcraft/scriptPart";

const capture = vi.hoisted(() => vi.fn());
vi.mock("./capture", () => ({ captureCanvas: capture }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function setup() {
  vi.stubGlobal("window", { addEventListener: vi.fn() });
  const bridge = { call: vi.fn().mockResolvedValue({}), notify: vi.fn(), openFile: vi.fn() };
  const context = new StudioContext(bridge as unknown as Bridge);
  context.context({ "studio/nativeLease": 1, "studio/nativeScope": "old" });
  const app = {
    request: vi.fn(async (method: string) => (method === "engine.execute" ? { items: [] } : {})),
  };
  const part = { path: "old.py", file: "parts/old.py", revision: 1 } as ScriptSnapshot;
  const switchPart = () =>
    context.context({ "studio/nativeLease": 2, "studio/nativeScope": "new" });
  return { bridge, context, app, part, switchPart };
}

it("does not publish an old model after native selection waits across a lease switch", async () => {
  const { context, bridge, app, part, switchPart } = setup();
  const wait = Promise.withResolvers<unknown>();
  app.request.mockImplementationOnce(() => wait.promise as Promise<{ items: never[] }>);
  const sync = context.sync(app as unknown as SolidCraft, part, false);
  switchPart();
  wait.resolve({ items: [] });
  await sync;
  expect(bridge.call).not.toHaveBeenCalled();
  expect(bridge.notify).not.toHaveBeenCalled();
});

it("does not send a captured old canvas to a new part", async () => {
  const { context, bridge, app, part, switchPart } = setup();
  const wait = Promise.withResolvers<string>();
  capture.mockImplementation(() => {
    switchPart();
    return wait.promise;
  });
  bridge.call.mockResolvedValue({ events: [{ type: "capture", requestId: "old-capture" }] });
  const sync = context.sync(app as unknown as SolidCraft, part, false);
  await vi.waitFor(() => expect(capture).toHaveBeenCalledOnce());
  wait.resolve("old-png");
  await sync;
  expect(bridge.call.mock.calls.map((call) => call[0])).toEqual(["editor_sync"]);
});

it("ignores pending old host events returned after the context changes", async () => {
  const { context, bridge, app, part, switchPart } = setup();
  bridge.call.mockImplementation(async () => {
    switchPart();
    return { events: [{ type: "show", launch: { model: "old-request.py" } }] };
  });
  await context.sync(app as unknown as SolidCraft, part, false);
  expect(bridge.openFile).not.toHaveBeenCalled();
});

it("names picked faces and edges as the script does, and leaves a command its own picks", async () => {
  const { context, bridge, part } = setup();
  context.context({ "studio/nativeLease": 1 });
  const point = [12, 6, 3];
  const normal = [0, 0, 1];
  const request = vi.fn(async (method: string) =>
    method === "engine.execute"
      ? {
          items: [
            { kind: "face", point, surface: { normal }, component: { name: "Base" } },
            { kind: "edge", point: [0, 0, 5], length_mm: 10 },
          ],
        }
      : {},
  );
  bridge.call.mockResolvedValueOnce({
    selection: [
      { selector: "f4", type: "plane", size: 30, center: [1, 2, 3.3333] },
      { selector: "e2", type: "line", size: 10 },
    ],
  });
  const onPicks = vi.fn();
  const app = { request } as unknown as SolidCraft;
  await context.sync(app, part, false, onPicks);
  expect(bridge.call).toHaveBeenCalledWith("editor_selection", {
    picks: [
      { point, normal },
      { type: "edge", point: [0, 0, 5], length: 10 },
    ],
  });
  expect(onPicks).toHaveBeenLastCalledWith({
    key: expect.any(String),
    references: [
      { reference: "parts/old.py#f4", label: "Flat face on Base", at: [1, 2, 3.33] },
      { reference: "parts/old.py#e2", label: "Edge 10 mm" },
    ],
  });
  await context.sync(app, part, true, onPicks);
  expect(onPicks).toHaveBeenLastCalledWith(undefined);
});
