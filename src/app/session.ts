/**
 * One running world: the simulation, its clock and the commands on their way to it. It knows nothing of the page, the
 * renderer or the style, so tests drive exactly the code that the game runs.
 */
import type { Command, PlayerInput, SimEvent, Vec3 } from "../contract";
import { Sim, type Mode, type SimCue, type SimView, type SiteHint, type WorldPort } from "../sim";
import { FixedStep } from "./fixed-step";

export interface PlayWorld extends WorldPort {
  readonly spawn: Vec3;
  readonly waylamps: readonly SiteHint[];
  hash(): string;
}
export interface SessionOptions {
  world: PlayWorld; mode: Mode; name?: string; state?: unknown;
  /** The simulation of a shared world, already running. It is never restored and never waits. */
  sim?: Sim;
}
/** The bar of a new Creative world. Every block is one press away in the pack, but the first ones should be at hand. */
export const FIRST_BAR = ["stone_bricks", "bricks", "oak_planks", "oak_log", "oak_stairs", "glass", "white_wool", "torch", "lantern"] as const;
/** The most orders a room takes with one tick. The rest waits for the next one instead of being lost. */
const ORDERS = 4;
/** Reads the devices for one tick. */
export type Sample = (tick: number) => PlayerInput;

export class Session {
  readonly sim: Sim;
  /** A screen is open. Alone, the world waits; a shared one goes on whatever this says. */
  paused = false;
  readonly shared: boolean;
  private readonly pace = new FixedStep();
  private readonly queue: Command[] = [];

  /** Throws when `state` cannot be read. */
  constructor({ world, mode, name, state, sim }: SessionOptions) {
    this.shared = !!sim;
    if (sim) { this.sim = sim; return; }
    this.sim = new Sim({ world, mode, spawn: world.spawn, waylamps: world.waylamps, name });
    if (state) this.sim.restore(state);
  }

  command(c: Command): void { this.queue.push(c); }

  /** Runs the ticks of one frame and returns what happened in them. */
  advance(dt: number, sample: Sample): SimEvent[] {
    const { sim } = this;
    if (this.paused && !this.shared && !sim.player.meal) {
      // Moving a stack or making an item from an open screen must show at once: that costs one tick, not a moving world.
      if (this.queue.length) this.tick(sample);
    } else for (let n = this.pace.advance(dt); n > 0; n--) this.tick(sample);
    return sim.drain();
  }
  /**
   * One frame: its ticks, then the small signs, then the events. The signs come out of the simulation once, and before the
   * events of the same frame, because the sound of an event depends on the sign that explains it.
   */
  frame(dt: number, sample: Sample, sign: (c: SimCue) => void, tell: (e: SimEvent) => void): { events: SimEvent[]; cues: SimCue[] } {
    const events = this.advance(dt, sample), cues = this.sim.drainCues();
    for (const c of cues) sign(c);
    for (const e of events) tell(e);
    return { events, cues };
  }
  private tick(sample: Sample): void {
    this.sim.step(sample(this.sim.tick + 1), this.queue.splice(0, this.shared ? ORDERS : this.queue.length));
  }

  /** The picture between the last tick and the next one. */
  view(): SimView { return this.sim.view(this.pace.alpha); }
}
