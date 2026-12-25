import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";
import { pictureKey, picturePlace, validIcons, validPicture } from "./lastPicture";

const picture = {
  image: new Blob(["x"], { type: "image/webp" }),
  theme: "light",
  page: { width: 900, height: 700 },
  at: { left: 0, top: 32, width: 900, height: 668 },
};

it("never takes another project's part of the same name for this one", () => {
  const environmentId = EnvironmentId.make("one");
  const target = {
    environmentId,
    threadId: ThreadId.make("chat"),
    file: "parts/a.step",
    arguments: {},
  };
  expect(pictureKey(target, "/x")).not.toBe(pictureKey(target, "/y"));
  expect(pictureKey(target, undefined)).toBe("one\nchat\nparts/a.step");
  expect(pictureKey({ ...target, threadId: null }, undefined)).toBeNull();
  expect(pictureKey({ environmentId, threadId: null, arguments: {} }, "/x")).toBeNull();
  const opened = { environmentId, threadId: null, arguments: { source: "parts/a.step" } };
  expect(pictureKey(opened, "/x")).toBe(pictureKey(target, "/x"));
});

it.each([
  [picture, true],
  [{ ...picture, image: new Blob(["<svg/>"], { type: "image/svg+xml" }) }, false],
  [{ ...picture, image: "data:image/webp;base64,AA" }, false],
  [{ ...picture, at: { ...picture.at, width: Number.NaN } }, false],
  [{ ...picture, theme: "blue" }, false],
  [null, false],
])("takes only a picture from the page (%#)", (value, valid) =>
  expect(validPicture(value)).toBe(valid),
);

it("puts the picture where SolidCraft will draw, or fills a panel that has changed size", () => {
  expect(picturePlace(picture, { width: 901, height: 700 })).toBe(picture.at);
  expect(picturePlace(picture, { width: 600, height: 500 })).toEqual({
    left: 0,
    top: 32,
    width: 600,
    height: 468,
  });
  const panels = { tree: [250, 400], full: true } as const;
  expect(picturePlace({ ...picture, panels }, { width: 900, height: 700 })).toBe(picture.at);
  expect(picturePlace({ ...picture, panels }, { width: 600, height: 500 })).toBeNull();
});

it("keeps only drawings the page made of its tools", () => {
  const hole = "data:image/png;base64,iVBORw0KGgo=";
  expect(validIcons({ hole, sketch: "https://example.com/a.png", "a b": hole, fillet: 3 })).toEqual(
    { hole },
  );
  expect(validIcons(null)).toEqual({});
});
