import { expect, it, vi } from "vite-plus/test";
import { Preview } from "./preview";

const mesh = { version: "v1", parts: [], keys: [], bodies: [] };

it("asks once more when the design came first, and not when it made the mesh needless", async () => {
  for (const needless of [false, true]) {
    const preview = new Preview(() => ({}) as never);
    let answer!: (needless: boolean) => void;
    const answered = new Promise<boolean>((resolve) => (answer = resolve));
    const ask = vi.fn(async () => {
      if (ask.mock.calls.length > 1) return mesh;
      answer(needless);
      return { none: true as const };
    });
    expect(await preview.wait(ask, answered)).toEqual(needless ? undefined : mesh);
  }
});

it("gives up on a part that did not open", async () => {
  const preview = new Preview(() => ({}) as never);
  const never = () => new Promise<never>(() => {});
  expect(await preview.wait(never, Promise.reject(new Error("no script")))).toBeUndefined();
});
