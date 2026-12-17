import { render } from "../../../../test/render";
import { expect, it, vi } from "vite-plus/test";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import type { PluginViewTarget } from "../../plugins/PluginViewFrame";
import { TEXT_TO_CAD } from "../library/skillAvailability";
import { useScriptPart } from "./useScriptPart";

const fixture = vi.hoisted(() => ({ part: { identity: "same" }, opened: vi.fn() }));
vi.mock("./scriptPart", () => ({
  ScriptPart: {
    open: async () => {
      fixture.opened();
      return fixture.part;
    },
  },
}));
vi.mock("~/state/use-atom-command", () => ({
  useAtomCommand: () => async () => ({ _tag: "Success" }),
}));
vi.mock("../viewerEditState", () => ({ useViewerEditState: () => true }));

it("retains its ScriptPart across host rerenders with new command and note callbacks", async () => {
  const target: PluginViewTarget = {
    environmentId: EnvironmentId.make("test"),
    threadId: ThreadId.make("thread"),
    pluginId: TEXT_TO_CAD,
    server: "cad",
    tool: "cad_show",
    title: "Part",
    resourceUri: "ui://part",
    arguments: { source: "part" },
  };
  const seen: unknown[] = [];
  function Probe({ tick }: { tick: number }) {
    const { part } = useScriptPart(target, "view", true, () => {
      void tick;
    });
    seen.push(part);
    return null;
  }
  await using screen = await render(<Probe tick={0} />, { router: false });
  expect(seen.at(-1)).toBe(fixture.part);
  await screen.rerender(<Probe tick={1} />);
  expect(seen.at(-1)).toBe(fixture.part);
  expect(fixture.opened).toHaveBeenCalledTimes(1);
});
