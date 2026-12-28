/**
 * Small signs for the picture and the sound: moments that change nothing in the world by themselves, so no block edit and
 * no SimEvent tells of them. They are neither saved nor part of the hash, and nobody has to listen: only the newest are
 * kept. Read them once a frame with `sim.drainCues()`.
 *
 * `step` and `digProgress` keep coming as events. Their cues add the key of the block, which the events leave out.
 */
import type { CreatureKind } from "../contract";
import type { Refusal } from "./laying";

interface At { x: number; y: number; z: number }
export type SimCue = At & (
  /** A brazier has just caught. No storm can put it out for `secs` seconds. */
  | { type: "flameHolds"; lamp: number; secs: number }
  /** A storm put a flame out and is weaker for it. `tired` counts the flames, `pace` is what is left of its speed, 0..1. */
  | { type: "stormTires"; lamp: number; id: number; tired: number; pace: number }
  /** A deep flame turned to gold, the `gold`-th of four. */
  | { type: "flameGold"; lamp: number; gold: number }
  /** A storm draws breath: its gust comes after `secs` seconds, over the place given here. */
  | { type: "stormBreath"; lamp: number; id: number; secs: number }
  /** Something that lay quiet has noticed a maker: something of the night, a wolf that was struck, a storm in its lamp. */
  | { type: "woken"; id: number; kind: CreatureKind }
  | { type: "befriended"; id: number; kind: CreatureKind }
  /** One stroke at a block, five a second while digging. `amount` runs from 0 to 1. */
  | { type: "digStroke"; block: string; amount: number }
  /** One step of the maker on a block. */
  | { type: "footfall"; block: string }
  /** The warm air of the Well has caught somebody who was falling at `speed` metres a second. */
  | { type: "warmAir"; speed: number }
  /** An old camp beside a trail is lit again. */
  | { type: "waycampLit"; lamp: number }
  /**
   * A press that wanted to set down `block` in this cell and could not. `room`: something is in the way. `ground`: nothing
   * carries it there. `self`: the maker stands in the cell. `height`: the world ends there. Once a press, never while a row is drawn.
   */
  | { type: "cantPlace"; why: Refusal; block: string }
);
/** Signs kept for somebody who does not listen. */
export const MOST_CUES = 64;
