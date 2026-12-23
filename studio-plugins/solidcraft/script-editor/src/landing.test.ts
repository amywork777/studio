import { expect, it } from "vite-plus/test";
import { contextWorkspace, landingMove, openedBecause } from "./landing";

it("opens each document in the workspace it is for", () => {
  expect(contextWorkspace(undefined)).toBe("part");
  expect(contextWorkspace({ parameters: {} })).toBe("part");
  expect(contextWorkspace({ parameters: {}, assembly: { scripted: false } })).toBe("assembly");
  expect(contextWorkspace({ parameters: {}, workspace: "weldments" })).toBe("weldments");
  expect(openedBecause("part")).toBeUndefined();
  expect(openedBecause("assembly")).toBe("Opened in Assemble because this is an assembly");
});

it("never takes an edit or a picked workspace away from the person", () => {
  const landing = { workspace: "drawing", drawing: "Sheet 1" } as const;
  const free = { editing: false, chose: false, current: "part", landing } as const;
  expect(landingMove(free)).toBe("go");
  expect(landingMove({ ...free, editing: true })).toBe("offer");
  expect(landingMove({ ...free, chose: true })).toBe("offer");
  // The sheet itself still needs opening when Drawing is already in front.
  expect(landingMove({ ...free, current: "drawing" })).toBe("go");
  expect(landingMove({ ...free, current: "rendering", landing: { workspace: "rendering" } })).toBe(
    "stay",
  );
});
