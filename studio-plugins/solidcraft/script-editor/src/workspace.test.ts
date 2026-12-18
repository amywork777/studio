import { expect, it, vi } from "vite-plus/test";
import type { Bridge } from "../../editor/src/bridge";
import { Workspace } from "./workspace";

it("detects a new agent drawing without mistaking edits to an existing sheet for a new drawing", async () => {
  const original = { name: "Existing", views: [1] };
  const edited = { ...original, views: [1, 2] };
  const created = { name: "Review", views: [3, 4] };
  const call = vi
    .fn()
    .mockResolvedValueOnce({ revision: "a", workspace: { drawings: [original] } })
    .mockResolvedValueOnce({ revision: "b", workspace: { drawings: [edited] } })
    .mockResolvedValueOnce({ revision: "c", workspace: { drawings: [edited, created] } })
    .mockResolvedValueOnce({ revision: "c", workspace: { drawings: [edited, created] } });
  const workspace = new Workspace({ call } as unknown as Bridge);

  const design = '{"features":[{"id":1}]}';
  await workspace.restore(design);
  await expect(workspace.newDrawing()).resolves.toBeUndefined();
  await expect(workspace.newDrawing()).resolves.toBe("Review");
  expect(JSON.parse(await workspace.restore(design))).toEqual({
    features: [{ id: 1 }],
    drawings: [edited, created],
  });
});
