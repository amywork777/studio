import { EnvironmentId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";

import { useImportProjects } from "./useImportProjects";

const commands = vi.hoisted(() => ({
  register: vi.fn(),
  createNew: vi.fn(),
  save: vi.fn(),
  copy: vi.fn(),
}));
vi.mock("~/lib/utils", () => ({ newProjectId: () => "registered" }));
vi.mock("~/state/projects", () => ({
  projectEnvironment: { create: "register", createNew: "createNew" },
}));
vi.mock("~/state/use-atom-command", () => ({
  useAtomCommand: (name: "register" | "createNew") => commands[name],
}));
vi.mock("./useProjectFolders", () => ({
  useEnvironmentFolders: () => [],
  folderProject: () => null,
}));
vi.mock("./useStudioProjects", () => ({ useSaveStudioProject: () => commands.save }));
vi.mock("./studioImportBridge", () => ({ readStudioImport: () => ({ copy: commands.copy }) }));

it("opens the copied model in the new project, including the name chosen to avoid overwriting", async () => {
  for (const command of Object.values(commands)) command.mockReset();
  commands.createNew.mockResolvedValue({
    _tag: "Success",
    value: { workspaceRoot: "/projects/knob", projectId: "new-project" },
  });
  commands.save.mockResolvedValue("knob");
  commands.copy.mockResolvedValue(["/projects/knob/knob (2).gsl"]);
  const result = await useImportProjects(EnvironmentId.make("local"))({
    projects: [],
    placements: [
      {
        file: { path: "/downloads/knob.gsl", kind: "model", size: 100, modifiedMs: 1 },
        to: "new",
      },
    ],
    newProjectName: "Knob",
  });
  // The files came from elsewhere, so the project made for them is not trusted.
  expect(commands.createNew).toHaveBeenCalledWith({
    environmentId: "local",
    input: { name: "Knob", startsRestricted: true },
  });
  expect(result).toEqual({
    made: 1,
    first: "new-project",
    firstFiles: ["/projects/knob/knob (2).gsl"],
  });
});
