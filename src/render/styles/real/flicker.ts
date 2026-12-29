/**
 * Flames that breathe. The light of a torch swells and sinks by a few hundredths, each flame in its own time.
 *
 * Only what a pixel gets straight from a flame knows of it: the light on a surface, its mirror image and the glow in the air (`bounce.ts`). What walls hand on to each other
 * is found over many frames and stays even, or a whole room would boil.
 *
 * It is a plain sum of the clock of the picture and of the place of the flame, so it is the same at every frame rate. Wherever that clock does not run as in play, all flames
 * burn evenly: when it is held for a capture, after a pause or another style, and for players who asked for less motion.
 */
import { BLOCK } from "../../../content/blocks";
import type { Lamp } from "./occupancy";

/** The most that a flame gains or loses. */
export const MOST = 0.04;
/** Three breaths laid over each other: how often in a second, and their share. Slow ones lead, for steadying smooths the fast ones away. */
const BREATHS = [[0.41, 0.5], [1.07, 0.32], [2.6, 0.18]] as const;
/** How lively each fire is. Glass keeps the wind from a lantern, coals behind a grate only glow, and what is no fire is not here: a Waylamp, and all that grows. */
const LIVELY = new Map<number, number>([[BLOCK.torch, 1], [BLOCK.campfire, 1], [BLOCK.brazier, 1], [BLOCK.jack_o_lantern, 0.7], [BLOCK.furnace, 0.5], [BLOCK.lantern, 0.35]]);
/** Seconds in which it comes in and goes out, the longest step of the clock that still is play (`app.ts` cuts them at a tenth), and frames between two looks at the setting. */
const COMES = 1.5, GOES = 0.25, LONGEST = 0.11, ASKS = 60;

/** Whether the player asked for less motion, in the game or in the system: as `moments.ts` asks. */
const lessMotion = (): boolean => (typeof document !== "undefined" && typeof document.querySelector === "function" && document.querySelector('[data-motion="less"]') !== null)
  || (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);

/** -1 to 1 for a flame at a time. `own`, 0 to 1, tells it from all others. */
export function breath(time: number, own: number): number {
  let sum = 0;
  for (let i = 0; i < BREATHS.length; i++) sum += BREATHS[i][1] * Math.sin(2 * Math.PI * (BREATHS[i][0] * (0.85 + 0.3 * own) * time + own * (3.7 + 7.1 * i)));
  return sum;
}

export class LivingFlames {
  private time = NaN;
  /** How far the flames have come to life, 0 to 1. */
  private life = 0;
  private still = false;
  private frames = 0;

  constructor(private readonly asks: () => boolean = lessMotion) {}

  /** Once a frame. `time`: clock of the picture. `dt`: seconds since the last frame, which go on while that clock is held. */
  follow(time: number, dt: number): void {
    const gone = time - this.time; this.time = time;
    if (this.frames++ % ASKS === 0) this.still = this.asks();
    // After a leap there is no telling where they were. It comes with a new picture, so they may start afresh.
    if (gone > LONGEST || gone < 0) this.life = 0;
    else if (gone > 0 && !this.still) this.life = Math.min(1, this.life + gone / COMES);
    else this.life = Math.max(0, this.life - dt / GOES);
  }

  /** What to multiply the light of a lamp with. A flame in a hand is known by who holds it, for its place changes with every step. */
  gain(lamp: Lamp): number {
    const lively = this.life > 0 ? LIVELY.get(lamp.state & 0x3ff) ?? 0 : 0; if (!lively) return 1;
    const seed = "holder" in lamp ? (lamp as Lamp & { holder: number }).holder * 7.31 + 1.7 : lamp.x * 12.9898 + lamp.y * 4.1414 + lamp.z * 78.233;
    return 1 + MOST * lively * this.life * breath(this.time, Math.abs(Math.sin(seed) * 43758.5453) % 1);
  }
}
