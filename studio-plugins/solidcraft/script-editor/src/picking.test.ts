import { expect, it } from "vite-plus/test";
import { pickBadge } from "./picking";

it.each([
  ["faces", [], null],
  ["faces", ["edges", "vertices"], "faces"],
  ["faces", ["faces", "edges"], "points"],
  ["faces", ["edges"], "filter"],
  ["faces", ["faces", "edges", "vertices"], "filter"],
  ["bodies", ["edges"], "parts"],
  ["sketch", [], "filter"],
])("marks Select for %s without %j", (pickMode, pickOff, badge) => {
  expect(pickBadge({ pickMode, pickOff })).toBe(badge);
});
