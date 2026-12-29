/**
 * What the wind does to open water. No lake is ruffled evenly: lanes of still water lie along the wind between lanes that it has taken hold of, wandering and slow, and over these run cat's paws, dark
 * patches some ten metres deep that come and go with each breath. Still water is a mirror, ruffled water takes the light of the high sky, and it is by this that an eye reads a lake from afar.
 *
 * The cat's paws are the fronts of `windAt` in ground/foliage.ts: a gust that bows the grass on the bank goes on over the water, at the same speed and at the same moment.
 */
import type * as THREE from "three/webgpu";
import { BLOW } from "./ground/foliage";
import { dot, log2, max, smoothstep, texture, vec2, type N } from "./tsl";

/** Metres a second at which its fronts walk, as `windAt` has it. tests/render/real-breeze.test.ts holds the two together. */
const PACE = 4.6;
/** Lanes per metre of noise, along the wind and across it, for the wide ones and for the narrower ones that wander by them. They creep downwind by so many metres a second. */
const WIDE = [0.0031, 0.0093] as const, NARROW = [0.0042, 0.0151] as const, WANDER = 0.22, CREEP = 0.35;
/** Side of the noise picture. */
const POINTS = 256;

export interface Breeze {
  /** How much the short waves are roused: 0 in a still lane, near 1 in a ruffled one, more in a front. */
  ruffle: N;
  /** The lanes alone, 0 to 1. Long waves take their time, and know nothing of a single breath. */
  lanes: N;
}
/** `foot`: metres of water that a pixel holds. What is finer than that is read from a coarser level, or far lanes would crawl. */
export function breeze(noise: THREE.Texture, at: N, time: N, foot: N): Breeze {
  const way = vec2(...BLOW), size = max(foot, 1e-3), read = (q: N, tiles: number, least: number): N => (texture(noise, q) as N).level(max(log2(size.mul(tiles * POINTS)), least));
  const down = dot(at, way).sub(time.mul(CREEP)).toVar(), over = dot(at, vec2(-BLOW[1], BLOW[0])).toVar();
  const wide = read(vec2(down.mul(WIDE[0]), over.mul(WIDE[1]).add(0.31)), WIDE[1], 2).toVar(), narrow = read(vec2(down.mul(NARROW[0]), over.mul(NARROW[1]).add(wide.r.mul(WANDER))), NARROW[1], 2.5);
  const lanes = smoothstep(0.36, 0.58, narrow.r.mul(0.6).add(wide.a.mul(0.4))).toVar();
  const large = read(at.sub(way.mul(time.mul(PACE))).mul(0.0187), 0.0187, 3), small = read(at.sub(way.mul(time.mul(PACE * 0.62))).mul(0.043).add(0.37), 0.043, 4), front = smoothstep(0.4, 0.7, large.r.mul(0.62).add(small.g.mul(0.38)));
  return { ruffle: lanes.mul(front.mul(0.85).add(0.45)).toVar(), lanes };
}
