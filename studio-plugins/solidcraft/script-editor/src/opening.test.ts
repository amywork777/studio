import { expect, it } from "vite-plus/test";
import { behindNote, openingWatch, Unopenable, whyNotBuilt } from "./opening";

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

it("says why a script did not build in one line", () => {
  const trail = `Traceback (most recent call last):
  File "/app/cad/edit/tracer.py", line 2188, in trace
    spec.loader.exec_module(module)
  File "C:\\parts\\plate.py", line 5
    WIDTH = (60
            ^
SyntaxError: '(' was never closed
`;
  expect(whyNotBuilt(new Error(trail))).toBe("plate.py, line 5: SyntaxError: '(' was never closed");
  expect(whyNotBuilt(new Error("plate.py: the build failed"))).toBe("plate.py: the build failed");
});

it("blames the script only for what the script did", () => {
  expect(behindNote(new Error("plate.py: the build failed"))).toBe(
    "The script didn’t build, so this is the last model that did. plate.py: the build failed",
  );
  for (const silent of ["The CAD service did not answer.", "the cad server is not running: run it"])
    expect(behindNote(new Error(silent))).toBe(
      "Studio’s CAD service isn’t answering, so this is the last model it built.",
    );
});
