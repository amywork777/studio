import { assert, it } from "@effect/vitest";

import { aheadPause, cpuShare } from "./studioMachineLoad.ts";

const power = { onBattery: "false", lowPowerMode: "false", thermalState: "nominal" } as const;

it("waits on battery, when saving power, when hot and when most of the computer is in use", () => {
  assert.isNull(aheadPause(power, 0.4));
  assert.equal(aheadPause({ ...power, onBattery: "true" }, 0), "battery");
  assert.equal(aheadPause({ ...power, lowPowerMode: "true" }, 0), "battery");
  assert.equal(aheadPause({ ...power, thermalState: "serious" }, 0), "busy");
  assert.equal(aheadPause(power, 0.9), "busy");
  // The desktop app has not said: only how busy the cores are counts.
  const unknown = {
    onBattery: "unknown",
    lowPowerMode: "unknown",
    thermalState: "unknown",
  } as const;
  assert.isNull(aheadPause(unknown, 0.4));
});

it("reads how much of every core was in use between two readings", () => {
  const core = (user: number, idle: number) => ({ times: { user, sys: 0, idle } });
  assert.equal(cpuShare([core(0, 0), core(0, 0)], [core(75, 25), core(25, 75)]), 0.5);
  assert.equal(cpuShare([core(5, 5)], [core(5, 5)]), 0);
});
