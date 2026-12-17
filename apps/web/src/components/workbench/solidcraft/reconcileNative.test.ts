import { expect, it, vi } from "vite-plus/test";
import { reconcileNative } from "./reconcileNative";

const baseline = {
  document_id: "part",
  revision: 7,
  text: JSON.stringify({
    params: [
      { name: "WIDTH", expr: "60" },
      { name: "half", expr: "35" },
    ],
  }),
};
const changes = {
  parameters: [
    { name: "WIDTH", expression: "64" },
    { name: "half", expression: "WIDTH/2+3" },
  ],
};
it("sends one conditional native transaction and acknowledges exactly its returned document", async () => {
  const saved = { ...baseline, revision: 8, text: "updated native document" };
  const request = vi.fn().mockResolvedValue({ applied: true, ...saved });
  expect(await reconcileNative(request, baseline, changes)).toEqual(saved);
  expect(request).toHaveBeenCalledExactlyOnceWith("document.parameters.reconcile", {
    document_id: "part",
    revision: 7,
    parameters: changes.parameters,
  });
});
it("retains pending source intent when a newer native edit wins the revision check", async () => {
  const request = vi.fn().mockResolvedValue({ applied: false });
  expect(await reconcileNative(request, baseline, changes)).toBeNull();
  expect(baseline.revision).toBe(7);
});
it("does not add undo entries for already equal parameters", async () => {
  const request = vi.fn();
  expect(
    await reconcileNative(request, baseline, { parameters: [{ name: "WIDTH", expression: "60" }] }),
  ).toBe(baseline);
  expect(request).not.toHaveBeenCalled();
});
it("does not acknowledge incomplete native replies", async () => {
  await expect(
    reconcileNative(vi.fn().mockResolvedValue({ applied: true }), baseline, changes),
  ).rejects.toThrow("incomplete");
});
