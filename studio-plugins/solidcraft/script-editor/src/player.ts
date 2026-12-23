import type { Motion } from "../../../../apps/web/src/components/workbench/solidcraft/projection";
import type { SolidCraft } from "./runtime";
import { advanceAnimationElapsed, createAnimationClock } from "./playback.js";

interface Playback {
  readonly motions: readonly Motion[];
  /** The motion in hand, where the part has any. */
  readonly motion: Motion | undefined;
  readonly playing: boolean;
  readonly speed: number;
  readonly loop: boolean;
}

/** Shows the script's motions on the model without changing the part. At its start, the part is as built. */
export class Player {
  readonly clock = createAnimationClock();
  private now: Playback = { motions: [], motion: undefined, playing: false, speed: 1, loop: true };
  private listeners = new Set<() => void>();
  private frame = 0;
  private last = 0;
  private wanted: number | undefined;
  private posing = false;

  /** `onAway`: whether the part is shown away from where it is built. */
  constructor(
    private app: () => Pick<SolidCraft, "request">,
    private onAway: (away: boolean) => void,
  ) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  state = () => this.now;

  private set(next: Partial<Playback>) {
    this.now = { ...this.now, ...next };
    for (const listener of this.listeners) listener();
  }

  /** The motions of the part now on screen. A rebuilt part goes on from where the last one was. */
  load(motions: readonly Motion[]) {
    const motion = motions.find(({ name }) => name === this.now.motion?.name);
    const at = this.clock.getAnimationClock();
    this.set({ motions, motion: motion ?? motions[0] });
    if (!motion || at > motion.duration) this.rest();
    else if (at > 0) this.pose(at);
  }

  choose(motion: Motion) {
    this.rest();
    this.set({ motion });
    this.play();
  }

  play() {
    const { motion, playing } = this.now;
    if (!motion || playing) return;
    if (this.clock.getAnimationClock() >= motion.duration) this.clock.setAnimationClock(0);
    this.set({ playing: true });
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  pause() {
    cancelAnimationFrame(this.frame);
    if (this.now.playing) this.set({ playing: false });
  }

  scrub(elapsed: number) {
    this.pause();
    this.seek(elapsed);
  }

  rest() {
    this.pause();
    if (this.clock.getAnimationClock() > 0) this.seek(0);
  }

  speed(speed: number) {
    this.set({ speed });
  }

  loop(loop: boolean) {
    this.set({ loop });
  }

  private tick = (now: number) => {
    const { motion, speed, loop } = this.now;
    if (!motion) return;
    const next = advanceAnimationElapsed({
      elapsedSec: this.clock.getAnimationClock(),
      deltaSec: (now - this.last) / 1000,
      speed,
      duration: motion.duration,
      loopEnabled: loop,
    });
    this.last = now;
    this.seek(next.elapsedSec);
    if (next.playing) this.frame = requestAnimationFrame(this.tick);
    else this.pause();
  };

  private seek(elapsed: number) {
    this.clock.setAnimationClock(elapsed);
    this.onAway(elapsed > 0);
    this.pose(elapsed);
  }

  /** One pose at a time: a slow assembly skips to where the clock is now and never falls behind it. */
  private async pose(elapsed: number) {
    this.wanted = elapsed;
    if (this.posing) return;
    this.posing = true;
    try {
      while (this.wanted !== undefined) {
        const at = this.wanted;
        this.wanted = undefined;
        // An older runtime has no way back to rest but the motion's own start.
        if (at === 0)
          await this.app()
            .request("motion.rest")
            .catch(() => this.show(0));
        else await this.show(at);
      }
    } catch {
      this.pause();
    } finally {
      this.posing = false;
    }
  }

  private async show(at: number) {
    const { motion } = this.now;
    if (!motion) return;
    await this.app().request("engine.execute", {
      command: "motion.play",
      params: {
        study: motion.name,
        step: (at / motion.duration) * motion.steps,
        preview: true,
      },
    });
  }
}
