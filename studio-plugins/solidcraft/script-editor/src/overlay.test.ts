import { expect, it } from "vite-plus/test";
import { changeMessage, placeCallouts } from "./overlay";

it("names the script and what was picked, with or without a note", () => {
  const chips = [{ reference: "parts/a.py#e3", label: "Edge 39 mm", at: [0, 20, 6.5] }];
  expect(changeMessage(" Round this ", "parts/a.py", chips)).toBe(
    [
      "Round this",
      "",
      "File: parts/a.py",
      "References:",
      "parts/a.py#e3 (Edge 39 mm, centre at 0, 20, 6.5 mm)",
    ].join("\n"),
  );
  expect(changeMessage("", "parts/a.py", [])).toBe("File: parts/a.py");
});

it("lifts each tolerance off its face, clear of the last one, and drops one out of view", () => {
  const at = [{ point: [0, 0, 0], normal: [0, 0, 1] }];
  const requirement = (id: string) => ({ id, at }) as Parameters<typeof placeCallouts>[0][number];
  const placed = placeCallouts(["flat", "wide", "behind"].map(requirement), [
    [100, 200],
    [100, 190],
    [102, 200],
    [102, 190],
    null,
    null,
  ]);
  expect(placed.map(({ id }) => id)).toEqual(["flat", "wide"]);
  expect(placed[0]!.label[1]).toBeLessThan(200);
  expect(placed[0]!.label[1] - placed[1]!.label[1]).toBeGreaterThanOrEqual(22);
});
