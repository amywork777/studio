import { describe, expect, it } from "vite-plus/test";

import { isArchivedPath, partGone, sameIssues } from "./issuesAside";
import type { ProjectModel } from "./projectModels";

const BRACKET = "7dde5cd8-809d-5212-afd0-2a5e48278472";
const MOUNT = "0b9a3c52-3f0e-5d0c-9a55-6d1a1c2b3e4f";
const model = (id: string, name: string): ProjectModel => ({
  id,
  name,
  script: `parts/${name}.py`,
  kind: "Part",
  updated: null,
});

describe("isArchivedPath", () => {
  it.each([
    ["studies/archive/tip-load/result.json", true],
    ["Archived\\tip-load\\result.json", true],
    ["_archive/plate.fea.json", true],
    ["studies/archive-box/result.json", false],
    ["studies/archive.fea.json", false],
  ])("%s: %s", (path, archived) => expect(isArchivedPath(path)).toBe(archived));
});

describe("partGone", () => {
  const read = (paths: string[], models: ProjectModel[] = []) => [{ paths, models }];
  it.each([
    ["a file that is there", "bracket.step", read(["parts/bracket.step"]), false],
    ["a STEP its script still makes", "bracket.step", read(["parts/bracket.py"]), false],
    ["a STEP a model still makes", "arm.step", read([], [model(BRACKET, "arm")]), false],
    ["a file renamed", "bracket.step", read(["parts/mount.py", "parts/mount.step"]), true],
    ["a file only archived", "bracket.step", read(["archive/bracket.step"]), true],
    ["what a renamed part left behind", "bracket.step", read(["studies/bracket.study.json"]), true],
    ["a model that is there", BRACKET, read(["parts/arm.py"], [model(BRACKET, "arm")]), false],
    ["a model renamed", BRACKET, read(["parts/mount.py"], [model(MOUNT, "mount")]), true],
    ["a model with every script removed", BRACKET, read(["README.md"]), true],
    ["a model with the CAD service off", BRACKET, read(["parts/bracket.py"]), false],
    ["a result that names no file", "tip-load", read(["parts/mount.step"]), false],
    ["files still being read", "bracket.step", [{ paths: null, models: [] }], false],
    ["models still being read", "bracket.step", [{ paths: [], models: null }], false],
  ])("%s", (_, part, folders, gone) => expect(partGone(part, folders)).toBe(gone));

  it("looks in every folder of the project", () => {
    expect(partGone("arm.step", [...read(["a.step"]), ...read(["parts/arm.step"])])).toBe(false);
  });
});

describe("sameIssues", () => {
  const tee = {
    root: "/work",
    result: { part: "tee.step", check: "Strength", written: 100 },
    issue: { severity: "error", summary: "It yields under the load" },
    part: { path: "parts/tee.step" },
    aside: null,
  } as const;

  it("lists what several results say of one part once, the newest run first", () => {
    const rerun = { ...tee, result: { ...tee.result, written: 300 } };
    const untimed = { ...tee, result: { part: "tee.step", check: "Strength" } };
    const other = { ...tee, issue: { ...tee.issue, summary: "It bends too far" } };
    expect(sameIssues([untimed, tee, other, rerun])).toEqual([[rerun, tee, untimed], [other]]);
  });

  it.each([
    ["folder", { root: "/other" }],
    ["part", { part: { path: "parts/elbow.step" } }],
    ["check", { result: { ...tee.result, check: "Vibration" } }],
    ["severity", { issue: { ...tee.issue, severity: "warning" as const } }],
    ["reason to be hidden", { aside: "dismissed" as const }],
  ])("keeps another %s apart", (_, change) =>
    expect(sameIssues([tee, { ...tee, ...change }])).toHaveLength(2),
  );
});
