import { describe, expect, it } from "vite-plus/test";

import { dismissalsFile, isDismissed, readDismissals, withDismissed } from "./dismissedIssues";

const RAN = Date.parse("2026-12-20T10:00:00.400Z") / 1000;
const run = { path: "studies/tip-load/result.json", written: RAN };
const yields = { summary: "It yields under the load" };
const bends = { summary: "It bends more than allowed" };
const NOW = new Date("2026-12-20T12:00:00.000Z");

describe("a dismissal in the project's file", () => {
  // As the agent writes one.
  const entry = { result: run.path, issue: yields.summary, dismissedAt: "2026-12-20T10:00:00Z" };
  const read = (change: object, modifiedAt = "2026-12-20T12:00:00.000Z") =>
    readDismissals(JSON.stringify({ dismissed: [{ ...entry, ...change }] }), modifiedAt);

  it.each([
    ["the run it names, to the second", {}, true],
    ["a path written the Windows way", { result: ".\\studies\\tip-load\\result.json" }, true],
    ["everything the result found", { issue: undefined }, true],
    ["another finding", { issue: bends.summary }, false],
    ["another result", { result: "studies/side-load/result.json" }, false],
    ["an earlier run", { dismissedAt: "2026-12-20T09:59:59Z" }, false],
    ["no time", { dismissedAt: undefined }, false],
    ["a time that is not one", { dismissedAt: "today" }, false],
  ])("%s", (_, change, dismissed) =>
    expect(isDismissed(read(change), run, yields)).toBe(dismissed),
  );

  it("never covers a run after the file was written, whatever time it gives", () => {
    const madeUp = read({ dismissedAt: "2027-01-01T00:00:00Z" }, "2026-12-20T11:00:00.000Z");
    expect(isDismissed(madeUp, run, yields)).toBe(true);
    expect(isDismissed(madeUp, { ...run, written: RAN + 7200 }, yields)).toBe(false);
  });

  it.each(["", "{", "null", "[]", '{"dismissed": {}}', '{"dismissed": [null, 1]}'])(
    "reads nothing from %j",
    (contents) => expect(readDismissals(contents)).toEqual([]),
  );
});

describe("withDismissed", () => {
  const finding = { result: run, issue: yields };

  it("dismisses this run only, and restores it, leaving the others", () => {
    const other = { result: { ...run, path: "studies/side-load/result.json" }, issue: bends };
    const both = withDismissed([], [finding, other], true, NOW);
    const kept = readDismissals(dismissalsFile(both), NOW.toISOString());
    expect(isDismissed(kept, run, yields)).toBe(true);
    expect(isDismissed(kept, { ...run, written: RAN + 60 }, yields)).toBe(false);

    const restored = withDismissed(kept, [finding], false, NOW);
    expect(isDismissed(restored, run, yields)).toBe(false);
    expect(isDismissed(restored, other.result, bends)).toBe(true);
  });
});
