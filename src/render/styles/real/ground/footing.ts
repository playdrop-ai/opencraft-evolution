/**
 * How high the drawn ground stands at a place. The rules know blocks alone, so a body walks on their flat tops, while the
 * land one sees rises and falls by up to half a block around them. Bodies and dropped things are lifted or lowered by the
 * difference, and feet meet the ground.
 */
import type { TerrainSource } from "../../../types";
import { shapeAt } from "./shape";

const SIZE = 32, UP = 2;
/** From this height over the ground on it no longer moves what jumps, falls or flies. */
const LEAVE = 0.9;

export class Footing {
  /** Records of the tops in a region, by their place in it. */
  private readonly tops = new WeakMap<Uint32Array, Map<number, number>>();
  private regions = new Map<string, { x: number; z: number; words: Uint32Array }>();
  private stamp = -1;
  constructor(private readonly terrain: Pick<TerrainSource, "land" | "stamp">) {}

  private topsOf(words: Uint32Array): Map<number, number> {
    let map = this.tops.get(words);
    if (!map) { this.tops.set(words, (map = new Map())); for (let i = 0; i + 11 < words.length; i += 12) if (((words[i] >>> 18) & 7) === UP) map.set(words[i] & 0x3ffff, i); }
    return map;
  }

  /** How much higher than the top of its block the ground is under feet at this place, in blocks. `form`: how far the land is grown, 0 or 1. */
  under(x: number, y: number, z: number, form: number): number {
    if (this.stamp !== this.terrain.stamp) {
      this.stamp = this.terrain.stamp; this.regions = new Map();
      for (const r of this.terrain.land()) if (r.skin) this.regions.set(`${r.x},${r.z}`, { x: r.x, z: r.z, words: r.skin.ground });
    }
    const rx = Math.floor(x / SIZE) * SIZE, rz = Math.floor(z / SIZE) * SIZE, r = this.regions.get(`${rx},${rz}`);
    if (!r) return 0;
    const tops = this.topsOf(r.words), i = Math.floor(x) - rx, k = Math.floor(z) - rz, foot = Math.floor(y + 0.05) - 1;
    for (const j of [foot, foot - 1]) {
      const at = j < 0 || j > 255 ? undefined : tops.get(i | (k << 5) | (j << 10)), over = y - j - 1;
      if (at === undefined) continue;
      if (over >= LEAVE) return 0;
      // The land also moves sideways, so the spot that ends up under the feet is asked for in a second try.
      const s = x - Math.floor(x), t = z - Math.floor(z), near = shapeAt(r.words, at, rx, rz, s, t, form).place, hold = (a: number): number => Math.min(1, Math.max(0, a));
      return (shapeAt(r.words, at, rx, rz, hold(s + x - near[0]), hold(t + z - near[2]), form).place[1] - j - 1) * Math.min(1, 1 - over / LEAVE);
    }
    return 0;
  }
}
