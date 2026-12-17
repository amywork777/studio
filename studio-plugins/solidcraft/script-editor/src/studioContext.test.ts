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
  const part = { path: "old.py", revision: 1 } as ScriptSnapshot;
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

it("maps a native face and its normal to the Studio reference behind the context toolbar", async () => {
  const { context, bridge, part } = setup();
  context.context({ "studio/nativeLease": 1, "studio/canAddContext": true });
  const point = [12, 6, 3];
  const normal = [0, 0, 1];
  const request = vi.fn(async (method: string) => {
    if (method === "engine.execute")
      return { items: [{ kind: "face", point, surface: { normal } }] };
    if (method === "ui.worldToScreen") return [[40, 50]];
    return {};
  });
  bridge.call.mockResolvedValueOnce({ selection: [{ selector: "f4" }] });
  const onFaces = vi.fn();
  const app = { request } as unknown as SolidCraft;
  await context.sync(app, part, false, onFaces);
  expect(bridge.call).toHaveBeenCalledWith("editor_selection", { picks: [{ point, normal }] });
  expect(onFaces).toHaveBeenLastCalledWith({
    key: expect.any(String),
    path: "old.py",
    references: ["old.py#f4"],
    anchor: [40, 50],
  });
  await context.sync(app, part, true, onFaces);
  expect(onFaces).toHaveBeenLastCalledWith(undefined);
});
