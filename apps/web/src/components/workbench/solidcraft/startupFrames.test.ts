import { expect, it } from "vite-plus/test";
import { raceStartupFrames, type StartupFrameHost } from "./startupFrames";
function setup() {
  let next = 0;
  const frames = new Map<number, FrameRequestCallback>();
  const timers = new Map<number, () => void>();
  const host: StartupFrameHost = {
    requestAnimationFrame: (callback) => {
      const id = ++next;
      frames.set(id, callback);
      return id;
    },
    cancelAnimationFrame: (id) => {
      frames.delete(id);
    },
    setTimeout: (callback) => {
      const id = ++next;
      timers.set(id, callback);
      return id;
    },
    clearTimeout: (id) => {
      timers.delete(id);
    },
    performance: { now: () => 123 },
  };
  const stop = raceStartupFrames(host);
  return { host, frames, timers, stop };
}
it("lets a timer wake a throttled frame and ignores the cancelled RAF", () => {
  const { host, frames, timers, stop } = setup();
  const seen: number[] = [];
  host.requestAnimationFrame((time) => seen.push(time));
  const late = [...frames.values()][0]!;
  [...timers.values()].at(-1)!();
  late(999);
  expect(seen).toEqual([123]);
  expect(frames.size).toBe(0);
  stop();
  expect(timers.size).toBe(0);
});
it("uses normal frame timestamps and cancels the fallback timer", () => {
  const { host, frames, timers, stop } = setup();
  let time = 0;
  host.requestAnimationFrame((value) => {
    time = value;
  });
  const fallback = [...timers.values()].at(-1)!;
  [...frames.values()][0]!(42);
  fallback();
  expect(time).toBe(42);
  expect(timers.size).toBe(1);
  stop();
});
it("reschedules starved RAFs after visibility and preserves cancellation", () => {
  const { host, frames, timers, stop } = setup();
  let called = false;
  const id = host.requestAnimationFrame(() => {
    called = true;
  });
  const old = [...frames.values()][0]!;
  stop();
  expect(timers.size).toBe(0);
  old(1);
  expect(called).toBe(false);
  host.cancelAnimationFrame(id);
  expect(called).toBe(false);
  expect(frames.size).toBe(0);
});
it("bounds fallback work and uses only genuine RAF while idle", () => {
  const { host, timers, frames } = setup();
  [...timers.values()][0]!();
  expect(timers.size).toBe(0);
  host.requestAnimationFrame(() => {});
  expect(timers.size).toBe(0);
  expect(frames.size).toBe(1);
});
it("wakes a hidden pending frame on a later load and ignores an older stop", () => {
  const { host, timers, frames, stop } = setup();
  stop();
  let calls = 0;
  host.requestAnimationFrame(() => {
    calls++;
  });
  const stale = [...frames.values()][0]!;
  const latestStop = raceStartupFrames(host);
  stop();
  stale(0);
  expect(calls).toBe(0);
  expect(timers.size).toBe(2);
  [...timers.values()][0]!();
  expect(calls).toBe(1);
  latestStop();
  expect(timers.size).toBe(0);
});
