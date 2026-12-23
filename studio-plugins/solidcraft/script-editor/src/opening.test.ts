import { expect, it } from "vite-plus/test";
import { openingWatch, Unopenable } from "./opening";

it("gives up on a part only when SolidCraft refuses it twice or Studio stays silent", () => {
  const watch = openingWatch();
  expect(watch.failed(new Error("The part is updating. Try again."), 0)).toBe(false);
  expect(watch.failed(new Error("not connected"), 14_999)).toBe(false);
  expect(watch.failed(new Error("not connected"), 15_000)).toBe(true);
  watch.reset();
  expect(watch.failed(new Error("not connected"), 20_000)).toBe(false);
  expect(watch.failed(new Unopenable("bad body"), 20_100)).toBe(false);
  expect(watch.failed(new Unopenable("bad body"), 20_200)).toBe(true);
});
