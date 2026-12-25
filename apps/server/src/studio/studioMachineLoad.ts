/** Whether the computer has room for work nobody asked for, such as getting parts ready early. */
import * as NodeOS from "node:os";

import type { HostPowerSnapshot, StudioAheadPause } from "@t3tools/contracts";
import * as Effect from "effect/Effect";

/** Above this share of every core in use, work done ahead would slow what the person is doing. */
const BUSY_SHARE = 0.7;
const SAMPLE = "250 millis";

export type CpuTimes = ReadonlyArray<{ readonly times: Readonly<Record<string, number>> }>;

/** The share of all cores in use between two readings of `os.cpus()`; 0 where neither moved. */
export function cpuShare(before: CpuTimes, after: CpuTimes): number {
  const sum = (cpus: CpuTimes) =>
    cpus.reduce(
      (total, { times }) => {
        const all = Object.values(times).reduce((ms, each) => ms + each, 0);
        return { all: total.all + all, idle: total.idle + (times.idle ?? 0) };
      },
      { all: 0, idle: 0 },
    );
  const from = sum(before);
  const to = sum(after);
  const all = to.all - from.all;
  return all <= 0 ? 0 : 1 - (to.idle - from.idle) / all;
}

/** Why work ahead waits now, or null. What the desktop app has not reported never holds it back. */
export function aheadPause(
  power: Pick<HostPowerSnapshot, "onBattery" | "lowPowerMode" | "thermalState">,
  share: number,
): StudioAheadPause | null {
  if (power.onBattery === "true" || power.lowPowerMode === "true") return "battery";
  const hot = power.thermalState === "serious" || power.thermalState === "critical";
  return hot || share > BUSY_SHARE ? "busy" : null;
}

/** `os.cpus()` counts the same on macOS and Windows, where `os.loadavg()` is always zero. */
export const readCpuShare = Effect.gen(function* () {
  const before = NodeOS.cpus();
  yield* Effect.sleep(SAMPLE);
  return cpuShare(before, NodeOS.cpus());
});
