/**
 * One sky for four painters. The rule says how much cloud there is, where the large banks stand and how all of it
 * drifts; a style says what a cloud looks like. So a wipe finds the same bank behind the same landmark on both sides,
 * and every first view has one cloud worth looking at that never closes over the thing it stands beside.
 *
 * At noon clouds take 30 percent of the visible sky, about half of that in the one large bank. With a low sun it may be
 * 55 percent, for that is the hour of clouds; at night 28, so that stars have room.
 *
 * Angles are radians. A compass angle `az` is atan2(x, z), and it grows to the left of somebody who looks along it.
 */
import * as THREE from "three/webgpu";
import type { FrameView, WorldView } from "../../contract";
import { windOf } from "../../world/gen/layout";
import type { N } from "../types";
import { uniform } from "./tsl";

/** A heap of cloud with a flat floor: its middle on the compass, half its width, the height of its floor and of its highest crown. */
export interface Bank { az: number; half: number; floor: number; crown: number; /** Which bulges it has. */ form: number }

export const COVER = { noon: 0.3, low: 0.55, night: 0.28 } as const;
/** How far the middle of the large bank stands from the landmark of the first view. The landmark cuts into its rim. */
const BESIDE = 0.52;
/** The large bank, and three smaller ones that share the rest of the horizon, so that every wide picture has one. */
const HEAPS = [
  { turn: 0, half: 0.44, floor: 0.085, crown: 0.4 }, { turn: 1.5, half: 0.27, floor: 0.09, crown: 0.24 },
  { turn: 3.05, half: 0.34, floor: 0.085, crown: 0.31 }, { turn: 4.62, half: 0.25, floor: 0.1, crown: 0.225 },
] as const;
/** Radians on the compass from the large bank to each bank, for styles that place whole pictures. They lean by a twentieth of one, together with it or not. */
export const BANK_TURNS: readonly number[] = HEAPS.map((h) => h.turn);
/** Blocks a second over a layer of cloud as far up as one block is wide: 0.35 degrees a second overhead, next to nothing at the horizon. */
const DRIFT = 0.006;
/** The banks lean this far to and fro and need this many seconds for it. They never leave their place. */
const LEAN = 0.05, LEAN_TIME = 700;

/** float: share of the visible sky that clouds take now, 0..1. Set your own threshold so that this comes out. */
export const cloudCover: N = uniform(COVER.noon);
/** vec2: how far the wind has carried the small clouds, in units of a layer at height 1. Add it to `dir.xz / dir.y`. */
export const cloudDrift: N = uniform(new THREE.Vector2());
/** Four times vec4: compass direction x and z of the middle, half width, form. The first is the large bank. */
export const bankPlace: readonly N[] = HEAPS.map(() => uniform(new THREE.Vector4(0, 1, 0.3, 0)));
/** Four times vec2: height of the floor and of the highest crown. */
export const bankHeight: readonly N[] = HEAPS.map(() => uniform(new THREE.Vector2(0.09, 0.3)));
/** vec2: compass direction of the landmark of the first view, over which the sky stays open. */
export const skyWindow: N = uniform(new THREE.Vector2(0, 1));

/** Where the wind of a world blows to, unit length. The same eight directions by which the trees of the land lean. */
export function windTo(seed: number): { x: number; z: number } {
  const w = windOf(seed), k = w > 3 ? Math.SQRT1_2 : 1;
  return { x: [1, 0, -1, 0, 1, -1, -1, 1][w] * k, z: [0, 1, 0, -1, 1, 1, -1, -1][w] * k };
}
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Share of the sky under cloud at this hour. */
export function coverAt(dayPhase: number, daylight: number): number {
  const height = Math.sin(dayPhase * Math.PI * 2), low = Math.exp(-9 * height * height);
  return (COVER.night + (COVER.noon - COVER.night) * daylight) * (1 - low) + COVER.low * low;
}

/** What a world tells about its first view. Fixed charts of the dev pages tell nothing. */
interface FirstView { look?: { x: number; z: number }; spawn?: { x: number; z: number }; peak?: { x: number; z: number } }
/** Compass angle of the first view's landmark and of the large bank beside it. The bank takes the side with more room: the one the view looks to. */
export function placeOf(world: (WorldView & FirstView) | null): { landmark: number; bank: number } {
  const { look, spawn, peak } = world ?? {}, ahead = look ? Math.atan2(look.x, look.z) : ((world?.seed ?? 0) % 628) / 100;
  const off = peak && spawn ? wrap(Math.atan2(peak.x - spawn.x, peak.z - spawn.z) - ahead) : 0;
  const landmark = ahead + (Math.abs(off) < 0.7 ? off : 0);
  // Straight ahead: the bank goes to the left, because the hand is on the right.
  return { landmark, bank: landmark + (off > 0.02 ? -BESIDE : BESIDE) };
}
/** All banks at a moment, the large one first. For styles that place pictures instead of asking per pixel. */
export function banksAt(bank: number, seed: number, time: number): Bank[] {
  return HEAPS.map(({ turn, ...h }, i) => ({
    ...h, az: wrap(bank + turn + LEAN * Math.sin((time / LEAN_TIME) * Math.PI * 2 + i * 1.9)), form: ((seed >>> (i * 3)) & 7) * 0.79 + time * 0.0016,
  }));
}

/** How high the crown reaches at `u`, -1..1 across the bank, as a share of its full height. Bulges like a cumulus, nothing at both ends. */
export const crownAt = (u: number, form: number): number =>
  Math.sqrt(Math.max(0, 1 - u * u)) * (0.6 + 0.27 * Math.abs(Math.cos(u * 3.4 + form)) + 0.13 * Math.abs(Math.cos(u * 8.3 + form * 2.3)));
/** The outline of a bank: radians inside it, below 0 outside. */
export function insideAt(b: Bank, az: number, height: number): number {
  const d = wrap(az - b.az), u = Math.sin(d) / Math.sin(b.half);
  if (Math.cos(d) <= 0 || Math.abs(u) >= 1) return -1;
  return Math.min(b.floor + (b.crown - b.floor) * crownAt(u, b.form) - height, height - b.floor);
}

/** Keeps the numbers of the rule up to date. Core calls it once a frame, before any style draws. */
export class SkyRule {
  /** Compass angle of the first view's landmark. */
  landmark = 0;
  /** The banks of this frame, the large one first. */
  banks: readonly Bank[] = [];
  private bank = BESIDE; private seed = 0; private wind = { x: 1, z: 0 };
  constructor() { this.setWorld(null); this.update({ time: 0, dayPhase: 0.25, daylight: 1 }); }

  /** Where the wind of this world blows to, unit length. */
  get blows(): { x: number; z: number } { return this.wind; }

  setWorld(world: WorldView | null): void {
    ({ landmark: this.landmark, bank: this.bank } = placeOf(world));
    this.seed = world?.seed ?? 0;
    this.wind = windTo(this.seed);
    skyWindow.value.set(Math.sin(this.landmark), Math.cos(this.landmark));
  }
  update({ time, dayPhase, daylight }: Pick<FrameView, "time" | "dayPhase" | "daylight">): void {
    cloudCover.value = coverAt(dayPhase, daylight);
    // Clouds go where the wind goes, so the picture of them moves the other way through the field.
    cloudDrift.value.set(-this.wind.x * time * DRIFT, -this.wind.z * time * DRIFT);
    this.banks = banksAt(this.bank, this.seed, time);
    this.banks.forEach((b, i) => { bankPlace[i].value.set(Math.sin(b.az), Math.cos(b.az), b.half, b.form); bankHeight[i].value.set(b.floor, b.crown); });
  }
}
/** The rule of the world on screen. Shared by all styles, like the uniforms above. */
export const skyRule = new SkyRule();
