import { expect, it, vi } from "vite-plus/test";
import { Player } from "./player";

const cycle = { name: "cycle", steps: 150, duration: 5 };

function fixture() {
  let frame = (_: number) => {};
  vi.stubGlobal("requestAnimationFrame", (next: typeof frame) => ((frame = next), 1));
  vi.stubGlobal("cancelAnimationFrame", () => (frame = () => {}));
  vi.spyOn(performance, "now").mockReturnValue(0);
  const asked: (number | "rest")[] = [];
  const away: boolean[] = [];
  const player = new Player(
    () => ({
      async request<T>(method: string, params?: Record<string, unknown>) {
        asked.push(method === "motion.rest" ? "rest" : (params!.params as { step: number }).step);
        return undefined as T;
      },
    }),
    (next) => away.push(next),
  );
  player.load([cycle]);
  return { player, asked, away, tick: (now: number) => frame(now) };
}
const settled = () => new Promise<void>((resolve) => queueMicrotask(() => queueMicrotask(resolve)));

it("plays a motion by its seconds, and goes round", async () => {
  const { player, asked, tick } = fixture();
  player.play();
  tick(1000);
  await settled();
  tick(5500);
  await settled();
  expect(asked).toEqual([30, 15]);
  player.loop(false);
  tick(12_000);
  await settled();
  expect(player.state().playing).toBe(false);
  expect(asked.at(-1)).toBe(150);
});

it("is as built at its start, and says when it is not", async () => {
  const { player, asked, away } = fixture();
  player.scrub(2);
  await settled();
  player.rest();
  await settled();
  expect(asked).toEqual([60, "rest"]);
  expect(away).toEqual([true, false]);
});

it("skips the poses a slow assembly has no time for", async () => {
  const { player, asked } = fixture();
  player.scrub(1);
  player.scrub(2);
  player.scrub(3);
  await settled();
  await settled();
  expect(asked).toEqual([30, 90]);
});

it("goes on from where it was when the part is rebuilt, unless the motion is gone", async () => {
  const { player, asked } = fixture();
  player.scrub(1);
  await settled();
  player.load([{ ...cycle, steps: 300 }]);
  await settled();
  player.load([{ ...cycle, name: "open" }]);
  await settled();
  expect(asked).toEqual([30, 60, "rest"]);
});
