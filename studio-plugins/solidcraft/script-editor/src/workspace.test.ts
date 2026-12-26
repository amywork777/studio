import { expect, it, vi } from "vite-plus/test";
import type { Bridge } from "../../editor/src/bridge";
import { Workspace } from "./workspace";

const design = '{"features":[{"id":1}]}';
const existing = { name: "Existing", views: [1] };
const edited = { ...existing, views: [1, 2] };
const created = { name: "Review", views: [3, 4] };
const state = (revision: string, drawings: object[], show?: object) => ({
  revision,
  workspace: { drawings },
  show,
});

it("finds the sheet an agent made or changed, even after its rebuild reloaded the part", async () => {
  const call = vi.fn().mockResolvedValueOnce(state("a", [existing]));
  const workspace = new Workspace({ call } as unknown as Bridge);
  await workspace.restore(design);
  call.mockResolvedValue(state("b", [edited]));
  await workspace.restore(design);
  await expect(workspace.agentWork()).resolves.toEqual({
    workspace: "drawing",
    drawing: "Existing",
  });
  await expect(workspace.agentWork()).resolves.toBeUndefined();
  call.mockResolvedValue(state("c", [created, edited]));
  await expect(workspace.agentWork()).resolves.toEqual({ workspace: "drawing", drawing: "Review" });
});

it("does not take the person's own sheet for the agent's", async () => {
  const call = vi.fn().mockResolvedValue(state("a", [existing]));
  const workspace = new Workspace({ call } as unknown as Bridge);
  await workspace.restore(design);
  call.mockResolvedValue(state("b", [edited]));
  await workspace.save(JSON.stringify({ drawings: [edited] }));
  await expect(workspace.agentWork()).resolves.toBeUndefined();
});

it("follows an agent's ask to show a workspace once", async () => {
  const call = vi.fn().mockResolvedValue(state("a", [], { id: 5, workspace: "rendering" }));
  const workspace = new Workspace({ call } as unknown as Bridge);
  await workspace.restore(design);
  expect(workspace.asked()).toEqual({ workspace: "rendering" });
  await expect(workspace.agentWork()).resolves.toBeUndefined();
});
