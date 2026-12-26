import { expect, it, vi } from "vite-plus/test";
import type { PluginViewFrameProps } from "../../plugins/PluginViewFrame";

const props = (environment = "local", front = true) =>
  ({
    target: {
      environmentId: environment,
      threadId: "thread",
      pluginId: "text-to-cad",
      server: "solidcraft",
      tool: "script_editor",
      title: "SolidCraft",
      resourceUri: "ui://studio/solidcraft",
      arguments: {},
    },
    front,
  }) as PluginViewFrameProps;
const element = {} as HTMLElement;

it("adopts the startup target without changing runtime identity, with a new lease epoch", async () => {
  vi.resetModules();
  const host = await import("./nativeHostStore");
  const target = props().target;
  host.prewarmNativeHost(target);
  const warm = host.nativeHostSnapshot();
  host.updateNativeSlot("a", element, props());
  const attached = host.nativeHostSnapshot();
  expect(attached.target).toBe(target);
  expect(attached.epoch).toBeGreaterThan(warm.epoch);
  host.updateNativeSlot("a", element, {
    ...props(),
    scriptPart: {} as PluginViewFrameProps["scriptPart"],
  });
  expect(host.nativeHostSnapshot().epoch).toBe(attached.epoch);
});

it("keeps old write authority until flush finishes then adopts the latest requested slot", async () => {
  vi.resetModules();
  const host = await import("./nativeHostStore");
  host.updateNativeSlot("a", element, {
    ...props(),
    scriptPart: {} as PluginViewFrameProps["scriptPart"],
  });
  host.reportNativeReady(host.nativeHostSnapshot().epoch);
  let finish!: () => void;
  const flush = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  host.setNativeHostFlush(flush);
  host.updateNativeSlot("a", element, {
    ...props("local", false),
    scriptPart: {} as PluginViewFrameProps["scriptPart"],
  });
  host.updateNativeSlot("b", element, props());
  await vi.waitFor(() => expect(flush).toHaveBeenCalledTimes(1));
  expect(host.nativeHostSnapshot().lease).toMatchObject({ owner: "a", props: { front: true } });
  host.removeNativeSlot("b");
  host.updateNativeSlot("c", element, props());
  finish();
  await vi.waitFor(() => expect(host.nativeHostSnapshot().lease?.owner).toBe("c"));
});

it("does not redirect unsaved native changes when a flush fails", async () => {
  vi.resetModules();
  const host = await import("./nativeHostStore");
  host.updateNativeSlot("a", element, {
    ...props(),
    scriptPart: {} as PluginViewFrameProps["scriptPart"],
  });
  host.reportNativeReady(host.nativeHostSnapshot().epoch);
  let unsaved = true;
  host.setNativeHostFlush(async () => {
    if (unsaved) throw new Error("save unavailable");
  });
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  host.removeNativeSlot("a");
  host.updateNativeSlot("b", element, props("remote"));
  await vi.waitFor(() => expect(warning).toHaveBeenCalled());
  expect(host.nativeHostSnapshot().lease).toMatchObject({ owner: "a", props: { front: false } });
  expect(host.nativeHostSnapshot().target?.environmentId).toBe("local");
  unsaved = false;
  host.retryNativeSwitch();
  await vi.waitFor(() => expect(host.nativeHostSnapshot().lease?.owner).toBe("b"));
  warning.mockRestore();
});

it("retains the native document while Overview borrows its slot", async () => {
  vi.resetModules();
  const host = await import("./nativeHostStore");
  const part = {} as PluginViewFrameProps["scriptPart"];
  const target = props().target;
  host.updateNativeSlot("a", element, { ...props(), target, scriptPart: part });
  const epoch = host.nativeHostSnapshot().epoch;
  host.reportNativeReady(epoch);
  const flush = vi.fn(async () => {});
  host.setNativeHostFlush(flush);
  host.updateNativeSlot("a", element, { ...props("local", false), target, scriptPart: part });
  await vi.waitFor(() => expect(host.nativeHostSnapshot().lease?.props.front).toBe(false));
  expect(host.nativeHostSnapshot().lease?.props.scriptPart).toBe(part);
  expect(host.nativeHostSnapshot().epoch).toBe(epoch);
  await vi.waitFor(() => expect(host.nativeHostSnapshot().resting).toBe(true));
  host.updateNativeSlot("a", element, { ...props(), target, scriptPart: part });
  expect(host.nativeHostSnapshot()).toMatchObject({ epoch, resting: false });
  expect(flush).toHaveBeenCalledTimes(1);
});

it("leaves a part that never came up at once: it holds no edit to save", async () => {
  vi.resetModules();
  const host = await import("./nativeHostStore");
  const flush = vi.fn(async () => {});
  host.setNativeHostFlush(flush);
  const scriptPart = {} as PluginViewFrameProps["scriptPart"];
  host.updateNativeSlot("a", element, { ...props(), scriptPart });
  host.removeNativeSlot("a");
  host.updateNativeSlot("b", element, props());
  await Promise.resolve();
  expect(host.nativeHostSnapshot().lease?.owner).toBe("b");
  expect(flush).not.toHaveBeenCalled();
});

it("restarts a runtime that did not come up before any part falls back, then says why", async () => {
  vi.resetModules();
  vi.useFakeTimers();
  try {
    const host = await import("./nativeHostStore");
    host.updateNativeSlot("a", element, props());
    const { epoch, attempt } = host.nativeHostSnapshot();
    host.reportNativeReady(epoch);
    for (const restarts of [1, 2]) {
      host.reportNativeFailure("runtime", "not connected");
      expect(host.nativeFailure("a")).toBeNull();
      vi.runAllTimers();
      expect(host.nativeHostSnapshot()).toMatchObject({ attempt: attempt + restarts, ready: null });
    }
    host.reportNativeFailure("runtime", "not installed");
    expect(host.nativeFailure("a")).toBe("runtime:not installed");
    host.retryNative("a");
    expect(host.nativeFailure("a")).toBeNull();
    expect(host.nativeHostSnapshot().attempt).toBe(attempt + 3);
  } finally {
    vi.useRealTimers();
  }
});

it("keeps a refused part's reason to that part, and drops it once the part comes up", async () => {
  vi.resetModules();
  const host = await import("./nativeHostStore");
  host.updateNativeSlot("a", element, props());
  const { epoch } = host.nativeHostSnapshot();
  host.reportNativeFailure("document", "late", epoch - 1);
  expect(host.nativeFailure("a")).toBeNull();
  host.reportNativeFailure("document", "bad body", epoch);
  expect(host.nativeFailure("a")).toBe("document:bad body");
  expect(host.nativeFailure("b")).toBeNull();
  host.reportNativeReady(epoch - 1);
  expect(host.nativeFailure("a")).toBe("document:bad body");
  host.reportNativeReady(epoch);
  expect(host.nativeFailure("a")).toBeNull();
});

it("keeps the page up when it already shows the next part as it was left", async () => {
  vi.resetModules();
  const host = await import("./nativeHostStore");
  const scriptPart = {} as PluginViewFrameProps["scriptPart"];
  host.updateNativeSlot("a", element, { ...props(), scriptPart });
  host.reportNativeReady(host.nativeHostSnapshot().epoch);
  const next = { ...props(), scriptPart };
  for (const shows of [true, false]) {
    const [owner, other] = shows ? ["b", "a"] : ["a", "b"];
    const flush = vi.fn(async () => shows);
    host.setNativeHostFlush(flush);
    host.removeNativeSlot(other);
    host.updateNativeSlot(owner, element, next);
    await vi.waitFor(() => expect(host.nativeHostSnapshot().lease?.owner).toBe(owner));
    expect(host.nativeSlotReady(owner)).toBe(shows);
  }
});

it("never brings a hidden part back up under the tab of the next one", async () => {
  vi.resetModules();
  const host = await import("./nativeHostStore");
  const scriptPart = {} as PluginViewFrameProps["scriptPart"];
  const fronts: unknown[] = [];
  host.updateNativeSlot("a", element, { ...props(), scriptPart });
  host.reportNativeReady(host.nativeHostSnapshot().epoch);
  host.setNativeHostFlush(async () => {});
  host.updateNativeSlot("a", element, { ...props("local", false), scriptPart });
  await vi.waitFor(() => expect(host.nativeHostSnapshot().resting).toBe(true));
  host.subscribeNativeHost(() => {
    const { lease } = host.nativeHostSnapshot();
    if (lease?.owner === "a") fronts.push(lease.props.front);
  });
  host.updateNativeSlot("b", element, props());
  await vi.waitFor(() => expect(host.nativeHostSnapshot().lease?.owner).toBe("b"));
  expect(fronts).toEqual([false]);
});
