import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { noteViewCall, shownView } from "./shownModels";

const ref = { environmentId: "env-1" as EnvironmentId, threadId: ThreadId.make("thread-A") };
const sync = (model: string, revision: string) => ({
  ...ref,
  pluginId: "text-to-cad",
  server: "cad",
  name: "cad_sync",
  arguments: { view: "v", surface: "thread", model },
  result: {
    structuredContent: {
      events: [],
      catalog: { revision },
    },
  },
});

describe("shown models", () => {
  it("keeps a background viewer's sync from replacing the active part", () => {
    noteViewCall(sync("/work/bracket.step", "1"));
    noteViewCall({ ...sync("/work/assembly.step", "2"), front: false });
    expect(shownView(ref)?.path).toBe("/work/bracket.step");
    noteViewCall({ ...sync("/work/assembly.step", "2"), front: true });
    expect(shownView(ref)?.path).toBe("/work/assembly.step");
  });

  it("follows what the thread's viewer syncs, waking only on a change", () => {
    noteViewCall(sync("/work/bracket.step", "1"));
    const first = shownView(ref);
    expect(first).toMatchObject({ path: "/work/bracket.step", revision: "1" });
    // The next second's sync says the same: the same answer, nothing re-renders.
    noteViewCall(sync("/work/bracket.step", "1"));
    expect(shownView(ref)).toBe(first);

    // A model is shown by its document id, and its rebuild moves the catalog's revision.
    const model = "0b9c3c1e-5d0a-5f8e-9a43-2f1d6c7b8a90";
    noteViewCall(sync(model, "m1"));
    expect(shownView(ref)).toMatchObject({ path: model, revision: "m1" });
    noteViewCall(sync(model, "m2"));
    expect(shownView(ref)).toMatchObject({ path: model, revision: "m2" });
    noteViewCall(sync("/work/plate.step", "4"));
    expect(shownView(ref)).toMatchObject({ path: "/work/plate.step", revision: "4" });
  });

  it("ignores alternating background polls, including Windows paths, until that tab is selected", () => {
    const foreground = { ...sync("C:\\Projects\\display.step", "1"), front: true };
    const background = { ...sync("C:\\Projects\\other.step", "2"), front: false };
    noteViewCall(foreground);
    const selected = shownView(ref);
    for (let poll = 0; poll < 4; poll++) {
      noteViewCall(background);
      expect(shownView(ref)).toBe(selected);
      noteViewCall(foreground);
      expect(shownView(ref)).toBe(selected);
    }
    noteViewCall({ ...background, front: true });
    expect(shownView(ref)?.path).toBe(background.arguments.model);
    noteViewCall({ ...foreground, front: false });
    expect(shownView(ref)?.path).toBe(background.arguments.model);
  });

  it("keeps the last model when the view goes home or a call is not a sync", () => {
    noteViewCall(sync("/work/bracket.step", "2"));
    noteViewCall({ ...sync("/work/bracket.step", "2"), arguments: { view: "v", model: null } });
    noteViewCall({ ...sync("/work/other.step", "9"), name: "cad_http" });
    expect(shownView(ref)?.path).toBe("/work/bracket.step");
  });
});
