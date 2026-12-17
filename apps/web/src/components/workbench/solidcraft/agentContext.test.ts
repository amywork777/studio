import { describe, expect, it, vi } from "vite-plus/test";
import { projectComposerContextForProvider } from "@t3tools/shared/composerContextReferences";
import {
  captureNativeEdits,
  queueNativeEdit,
  registerNativeEditFlush,
  flushNativeEdits,
  flushNativeExports,
} from "./agentContext";

describe("silent native edit context", () => {
  it("does not alter user text and reaches the provider without an inline chip", () => {
    queueNativeEdit("env", "native", "Thickness is now 6 mm.");
    const pending = captureNativeEdits("env", "native");
    const context = pending.attach(undefined)!;
    const text = "Add a slot";
    expect(text).toBe("Add a slot");
    expect(context.records).toHaveLength(1);
    expect(projectComposerContextForProvider({ text, records: context.records })).toContain(
      "Thickness is now 6 mm.",
    );
    expect(projectComposerContextForProvider({ text, records: context.records })).toContain(
      "Add a slot",
    );
    pending.sent();
  });
  it("retains notes on failure and only clears the acknowledged snapshot", () => {
    queueNativeEdit("env", "failure", "Thickness 6");
    const failed = captureNativeEdits("env", "failure");
    expect(captureNativeEdits("env", "failure").attach(undefined)).toEqual(
      failed.attach(undefined),
    );
    queueNativeEdit("env", "failure", "Spacing 60");
    failed.sent();
    expect(JSON.stringify(captureNativeEdits("env", "failure").attach(undefined))).toContain(
      "Spacing 60",
    );
    expect(JSON.stringify(captureNativeEdits("env", "failure").attach(undefined))).not.toContain(
      "Thickness 6",
    );
  });
  it("isolates threads and environments", () => {
    queueNativeEdit("a", "same", "Do not leak");
    expect(captureNativeEdits("b", "same").attach(undefined)).toBeUndefined();
    expect(captureNativeEdits("a", "other").attach(undefined)).toBeUndefined();
  });
});

it("waits for native source saves before capturing context and propagates failure", async () => {
  let finish!: () => void;
  const saved = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const unregister = registerNativeEditFlush("flush", "thread", async () => {
    await saved;
    queueNativeEdit("flush", "thread", "Saved dimension");
  });
  const flushed = flushNativeEdits("flush", "thread");
  expect(captureNativeEdits("flush", "thread").attach(undefined)).toBeUndefined();
  finish();
  await flushed;
  expect(JSON.stringify(captureNativeEdits("flush", "thread").attach(undefined))).toContain(
    "Saved dimension",
  );
  unregister();
  const stop = registerNativeEditFlush("flush", "thread", async () => {
    throw new Error("Cannot save");
  });
  await expect(flushNativeEdits("flush", "thread")).rejects.toThrow("Cannot save");
  stop();
});

it("recovers persisted notes after reload and removes them only on acknowledgement", () => {
  const storage = new Map<string, string>();
  const scope = 'studio-native-edits:["reload","thread"]';
  storage.set(scope, JSON.stringify([{ id: "saved", text: "Thickness 6 from prior app session" }]));
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  try {
    const recovered = captureNativeEdits("reload", "thread");
    expect(JSON.stringify(recovered.attach(undefined))).toContain("prior app session");
    expect(storage.has(scope)).toBe(true);
    recovered.sent();
    expect(storage.has(scope)).toBe(false);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("export barriers request generated files only in the current environment and project", async () => {
  const matching = vi.fn(async () => {});
  const other = vi.fn(async () => {});
  const remote = vi.fn(async () => {});
  const stops = [
    registerNativeEditFlush("export", "a", matching, "/project"),
    registerNativeEditFlush("export", "b", other, "/other"),
    registerNativeEditFlush("remote", "a", remote, "/project"),
  ];
  try {
    await flushNativeExports("export", "/project/");
    expect(matching).toHaveBeenCalledWith({ exports: true });
    expect(other).not.toHaveBeenCalled();
    expect(remote).not.toHaveBeenCalled();
  } finally {
    stops.forEach((stop) => stop());
  }
});
