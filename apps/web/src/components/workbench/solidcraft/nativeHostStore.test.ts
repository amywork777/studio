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
  expect(host.nativeHostSnapshot().lease?.owner).toBe("a");
  expect(flush).toHaveBeenCalledTimes(1);
  host.removeNativeSlot("b");
  host.updateNativeSlot("c", element, props());
  finish();
  await Promise.resolve();
  expect(host.nativeHostSnapshot().lease?.owner).toBe("c");
});

it("does not redirect unsaved native changes when a flush fails", async () => {
  vi.resetModules();
  const host = await import("./nativeHostStore");
  host.updateNativeSlot("a", element, {
    ...props(),
    scriptPart: {} as PluginViewFrameProps["scriptPart"],
  });
  let unsaved = true;
  host.setNativeHostFlush(async () => {
    if (unsaved) throw new Error("save unavailable");
  });
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  host.removeNativeSlot("a");
  host.updateNativeSlot("b", element, props("remote"));
  await Promise.resolve();
  expect(host.nativeHostSnapshot().lease?.owner).toBe("a");
  expect(host.nativeHostSnapshot().target?.environmentId).toBe("local");
  unsaved = false;
  host.retryNativeSwitch();
  await Promise.resolve();
  expect(host.nativeHostSnapshot().lease?.owner).toBe("b");
  warning.mockRestore();
});

it("retains the native document while Overview borrows its slot", async () => {
  vi.resetModules();
  const host = await import("./nativeHostStore");
  const part = {} as PluginViewFrameProps["scriptPart"];
  const target = props().target;
  host.updateNativeSlot("a", element, { ...props(), target, scriptPart: part });
  const epoch = host.nativeHostSnapshot().epoch;
  const flush = vi.fn(async () => {});
  host.setNativeHostFlush(flush);
  host.updateNativeSlot("a", element, { ...props("local", false), target, scriptPart: part });
  await Promise.resolve();
  expect(host.nativeHostSnapshot().lease?.props.scriptPart).toBe(part);
  expect(host.nativeHostSnapshot().epoch).toBe(epoch);
  host.updateNativeSlot("a", element, { ...props(), target, scriptPart: part });
  expect(host.nativeHostSnapshot().epoch).toBe(epoch);
  expect(flush).toHaveBeenCalledTimes(1);
});
