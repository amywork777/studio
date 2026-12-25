import { act, fakeTimers, render } from "../../../../test/render";
import { expect, it, vi } from "vite-plus/test";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import type { PluginViewTarget } from "../../plugins/PluginViewFrame";
import { TEXT_TO_CAD } from "../library/skillAvailability";
import { ScriptProblem } from "./scriptPart";
import { useScriptPart } from "./useScriptPart";

const fixture = vi.hoisted(() => ({
  part: { identity: "same", script: "/demo/part.py", document: "part" },
  opened: vi.fn((): void => {}),
}));
vi.mock("./scriptPart", () => ({
  designRequest: () => ({}),
  ScriptProblem: class extends Error {},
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

it("retains its ScriptPart across host rerenders with new command and note callbacks", async () => {
  fixture.opened.mockReset();
  const seen: unknown[] = [];
  function Probe({ tick }: { tick: number }) {
    const { part } = useScriptPart(target, undefined, true, () => {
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

it("keeps a part opening while the CAD service is silent, and says why a script did not read", async () => {
  using _timers = fakeTimers();
  fixture.opened.mockReset();
  const fail = (error: Error) =>
    fixture.opened.mockImplementationOnce(() => {
      throw error;
    });
  const seen: { pending: boolean; problem: string | null; part: unknown }[] = [];
  function Probe() {
    const { pending, problem, part } = useScriptPart(target, undefined, true, () => {});
    seen.push({ pending, problem, part });
    return null;
  }
  for (let miss = 0; miss < 3; miss += 1) fail(new Error("not connected"));
  await using screen = await render(<Probe />, { router: false });
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  await wait(3499);
  expect(seen.every(({ pending }) => pending)).toBe(true);
  await wait(1);
  expect(seen.at(-1)).toEqual({ pending: false, problem: null, part: fixture.part });
  await screen.unmount();

  for (let miss = 0; miss < 2; miss += 1) fail(new ScriptProblem("line 4: invalid syntax"));
  await using again = await render(<Probe />, { router: false });
  await wait(1000);
  expect(seen.at(-1)).toMatchObject({ pending: false, problem: "line 4: invalid syntax" });
  // Fixed by the agent, it goes to SolidCraft by itself.
  await wait(10_000);
  expect(seen.at(-1)).toMatchObject({ problem: null, part: fixture.part });
  expect(again.container).toBeTruthy();
});
