import { expect, it } from "vite-plus/test";
import { nativeSnapshotKey, validSnapshot } from "./nativeSnapshotCache";

it("binds persistent snapshots to source, scope, design, runtime and workspace CAS", async () => {
  const key = (
    scope = "env",
    files = { a: "1", b: "2" },
    design = "design",
    runtime = "runtime",
    cas = "cas",
  ) => nativeSnapshotKey(scope, files, design, runtime, cas);
  const original = await key();
  expect(await key("env", { b: "2", a: "1" })).toBe(original);
  for (const value of await Promise.all([
    key("other"),
    key("env", { a: "changed", b: "2" }),
    key("env", undefined, "changed"),
    key("env", undefined, undefined, "changed"),
    key("env", undefined, undefined, undefined, "changed"),
  ]))
    expect(value).not.toBe(original);
});
it("refuses incompatible, unbounded and mis-keyed values before storage", () => {
  const key = "a".repeat(64);
  const value = { format: "solidcraft-evaluated/1", source_key: key, data: "YWJj", bytes: 3 };
  expect(validSnapshot(key, value)).toBe(true);
  expect(validSnapshot("b".repeat(64), value)).toBe(false);
  expect(validSnapshot(key, { ...value, bytes: 64 * 1024 * 1024 + 1 })).toBe(false);
  expect(validSnapshot(key, { ...value, format: "old" })).toBe(false);
});
