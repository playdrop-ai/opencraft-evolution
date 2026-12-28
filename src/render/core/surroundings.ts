/**
 * What the camera stands in, worked out once a frame for all styles: how much open sky is around it, whether it is
 * inside the ground, and how far the land has arrived. Fog then never shows sky where there is rock, and never lets
 * the player see where the loaded land stops.
 */
import { REGION, CHUNK, type FrameView, type WorldView } from "../../contract";
import { blockDef } from "../../content/blocks";
import type { N } from "../types";
import { uniform } from "./tsl";

const SIZE = REGION * CHUNK;

/**
 * float, 0 deep in a cave to 1 under open sky, eased over about a second. Read it wherever a shader mixes in sky or
 * daylight haze: air in a cave is dark, whatever the hour is outside. A surface that sees the sky itself still gets haze.
 */
export const cameraOpen: N = uniform(1);

/**
 * float: blocks to which land is drawn, real or coarse. Behind the real land stands a coarse one of two flat tones
 * (far-land.ts); where it stands this is larger than the view distance, and things stay solid until here.
 */
export const landReach: N = uniform(144);

export class Surroundings {
  /** The camera is under the land, so every cave wall in reach has to be drawn. */
  inside = false;
  /** Fog end for this frame in blocks: the view distance, or less while land is still missing around the camera. */
  reach = 0;
  /** The same with the coarse land behind the real one: how far anything stands. */
  far = 0;
  /** How far the coarse land can go in this world: 0 if there is none. */
  beyond = 0;
  private at = { x: Infinity, y: Infinity, z: Infinity };
  private clock = 0;

  /**
   * `sky` is the sky light at the camera, 0..1. `has` tells whether a region stands. `beyond` is how far the coarse land
   * goes and `rough` tells whether a tile of it stands: where one does, nothing is missing.
   */
  update({ camera: c }: FrameView, world: WorldView | null, sky: number, view: number, has: (rx: number, rz: number) => boolean, beyond = 0, rough: (rx: number, rz: number) => boolean = () => false): void {
    const now = performance.now(), dt = Math.min(0.1, (now - this.clock) / 1000);
    const jumped = this.reach === 0 || Math.hypot(c.x - this.at.x, c.y - this.at.y, c.z - this.at.z) > 12;
    this.clock = now; this.at = { x: c.x, y: c.y, z: c.z };
    const t = Math.min(1, Math.max(0, (sky - 0.12) / 0.68)), open = world ? t * t * (3 - 2 * t) : 1;
    cameraOpen.value = jumped ? open : cameraOpen.value + (open - cameraOpen.value) * Math.min(1, dt * 2.4);
    this.inside = world !== null && sky < 0.8 && world.top(c.x, c.z) > c.y + 1;
    this.beyond = beyond;
    // Only a world that streams can have holes; the fixed charts of the dev pages simply end.
    const streams = world !== null && "stream" in world, most = Math.max(view, beyond), stands = streams ? landAround(c.x, c.z, most, beyond > 0 ? (rx, rz) => has(rx, rz) || rough(rx, rz) : has) : view;
    this.reach = jumped ? Math.min(view, stands) : glide(this.reach, Math.min(view, stands), view, dt);
    // Inside the ground there is no far land: a cave wall must not end in a hill.
    const end = this.inside ? this.reach : Math.max(this.reach, stands);
    this.far = jumped ? end : glide(this.far, end, most, dt * 1.6);
    landReach.value = this.far;
  }
  /** The view distance changed: do not glide there. */
  reset(): void { this.reach = 0; }
}

/** How far an eye that has slipped into the ground looks up for the light it would stand in. */
const SLIPPED = 3;
/**
 * Sky light where the camera is, 0..1. `near` is the smoothed light around it, which is 0 in the middle of solid ground:
 * a film camera a hand below the turf would paint a dark cave sky over the day. It is not in a cave, it only dips in.
 */
export function eyeSky(world: WorldView | null, x: number, y: number, z: number, near: number): number {
  const solid = (up: number): boolean => { const s = world!.get(Math.floor(x), Math.floor(y) + up, Math.floor(z)); if (s === 0) return false; const d = blockDef(s); return d.shape === "cube" && d.bucket === "opaque"; };
  if (!world || near > 0 || !solid(0)) return near;
  for (let up = 1; up <= SLIPPED; up++) if (!solid(up)) return (world.light(Math.floor(x), Math.floor(y) + up, Math.floor(z)) >> 12) / 15;
  return near;
}

const glide = (now: number, goal: number, most: number, dt: number): number => Math.min(most, goal < now ? Math.max(goal, now - dt * 160) : Math.min(goal, now + dt * 70));

/** Blocks from a point to the nearest region that has not arrived, at most `view`. */
export function landAround(x: number, z: number, view: number, has: (rx: number, rz: number) => boolean): number {
  const cx = Math.floor(x / SIZE), cz = Math.floor(z / SIZE), n = Math.ceil(view / SIZE);
  let best = view;
  for (let rz = cz - n; rz <= cz + n; rz++) for (let rx = cx - n; rx <= cx + n; rx++) {
    const dx = Math.max(rx * SIZE - x, 0, x - (rx + 1) * SIZE), dz = Math.max(rz * SIZE - z, 0, z - (rz + 1) * SIZE), d = Math.hypot(dx, dz);
    if (d < best && !has(rx, rz)) best = d;
  }
  // The last twentieth of the fog hides everything already. And closer than 28 the player would stand in a white room;
  // better to see a hill arrive.
  return Math.min(view, Math.max(best * 1.05, 28));
}
