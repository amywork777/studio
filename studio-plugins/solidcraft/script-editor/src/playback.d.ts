export interface AnimationClock {
  subscribe: (listener: () => void) => () => void;
  getAnimationClock: () => number;
  setAnimationClock: (value: number) => void;
}
export function createAnimationClock(): AnimationClock;
export function useAnimationClockValue(clock: AnimationClock): number;
export function advanceAnimationElapsed(from: {
  elapsedSec: number;
  deltaSec: number;
  speed: number;
  duration: number;
  loopEnabled: boolean;
}): { elapsedSec: number; playing: boolean };
