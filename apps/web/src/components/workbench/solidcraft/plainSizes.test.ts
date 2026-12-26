import { expect, it } from "vite-plus/test";

import { plainSizes } from "./plainSizes";

const sized = (distance: string, units = "mm") =>
  JSON.parse(plainSizes(JSON.stringify({ units, features: [{ distance, name: "5 mm" }] })))
    .features[0];

it.each([
  ["1 mm", "1"],
  ["0.5 in", "12.7"],
  ["-2.5mm", "-2.5"],
  ["45 deg", "45"],
  ["WIDTH / 2 + 1 cm", "WIDTH / 2 + 10"],
  ["3", "3"],
  ["Bracket 5 mm", "Bracket 5 mm"],
  ["F7:side:Line2|F7:top", "F7:side:Line2|F7:top"],
])("writes %s as %s, and leaves names alone", (from, to) => {
  expect(sized(from)).toEqual({ distance: to, name: "5 mm" });
});

it("leaves a design that is not in millimetres alone", () => {
  expect(sized("1 mm", "in").distance).toBe("1 mm");
});
