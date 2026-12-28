/**
 * The bare land as one sees it from afar: how high it stands and what lies on top, column by column, without making any
 * blocks. It asks the same noises as terrain.ts, so a far hill has its true shape. Caves are left out, for nobody sees
 * them from there.
 */
import { SEA } from "../../contract";
import { BLOCK } from "../../content/blocks";
import { hash2, mix, noise2, unit } from "../hash";
import { RAW, SNOW_LINE, newColumn, rawAt } from "./climate";
import type { Layout } from "./layout";
import { BEACH, CANYON, DESERT, LAKE, PEAKS, RIVER, SWAMP } from "./regions";
import { frayAt, hillAt, rockiness, snowiness } from "./terrain";
import type { Ground } from "./trees";

const STEP = 4, B = BLOCK;

export class Relief {
  private readonly n: number; private readonly x0: number; private readonly z0: number;
  private readonly raw: Float64Array;
  private readonly hills = new Map<number, Float32Array>();
  private readonly here = new Float64Array(RAW);
  private readonly col = newColumn();
  /** Written anew by every question. */
  private readonly ground = { top: 0, block: 0, region: 0, woods: 0, cold: 0 };

  /** A square of the land. Its corner and size have to be whole steps of four blocks. */
  constructor(private readonly layout: Layout, x0: number, z0: number, size: number) {
    this.x0 = x0; this.z0 = z0; this.n = size / STEP + 1;
    this.raw = new Float64Array(this.n * this.n * RAW);
    for (let j = 0, k = 0; j < this.n; j++) for (let i = 0; i < this.n; i++, k += RAW) rawAt(layout.seed, x0 + i * STEP, z0 + j * STEP, this.raw, k);
  }

  /** The 3D noise at one level of nodes. Most of the land needs two or three of the thirty-three levels. */
  private level(l: number): Float32Array {
    let v = this.hills.get(l);
    if (!v) {
      v = new Float32Array(this.n * this.n);
      for (let j = 0, k = 0; j < this.n; j++) for (let i = 0; i < this.n; i++, k++) v[k] = hillAt(this.layout.seed, this.x0 + i * STEP, l * STEP, this.z0 + j * STEP);
      this.hills.set(l, v);
    }
    return v;
  }

  /** What a tree or a painter has to know about a column. `block` is the skin of the ground, or water. */
  readonly at = (x: number, z: number): Ground => {
    const { n, raw, here, col, ground, layout } = this, i = (x - this.x0) >> 2, j = (z - this.z0) >> 2, k = j * n + i, fx = (x & 3) / STEP, fz = (z & 3) / STEP;
    for (let r = 0; r < RAW; r++) {
      const p = raw[k * RAW + r], q = raw[(k + 1) * RAW + r], s = raw[(k + n) * RAW + r], t = raw[(k + n + 1) * RAW + r];
      here[r] = mix(p + (q - p) * fx, s + (t - s) * fx, fz);
    }
    layout.finish(x, z, here, col, layout.near(x >> 4, z >> 4));
    const h = col.height, w = col.wild, sure = Math.max(1, Math.floor(h - w));
    let y = Math.ceil(h + w);
    for (; y >= sure; y--) {
      const a = this.level(y >> 2), b = this.level((y >> 2) + 1);
      const low = mix(a[k] + (a[k + 1] - a[k]) * fx, a[k + n] + (a[k + n + 1] - a[k + n]) * fx, fz), high = mix(b[k] + (b[k + 1] - b[k]) * fx, b[k + n] + (b[k + n + 1] - b[k + n]) * fx, fz);
      if (h - y + w * (low + (high - low) * ((y & 3) / STEP)) > 0) break;
    }
    ground.top = y; ground.region = col.region; ground.woods = Math.round(col.woods * 255); ground.cold = Math.round(col.cold * 255);
    ground.block = this.skin(x, z, y);
    return ground;
  };
  private skin(x: number, z: number, y: number): number {
    const { region, cold } = this.ground, { seed } = this.layout;
    if (y + 1 < SEA) return B.water;
    if (region === BEACH || region === LAKE || region === RIVER) return region === BEACH && cold > 100 ? B.gravel : B.sand;
    if (region === CANYON) return B.red_sand;
    if (region === SWAMP) return B.grass_block;
    const dice = unit(hash2(seed ^ 0x61, x, z)), slow = noise2(seed ^ 0x62, x / 17, z / 17), fray = frayAt(seed, x, z);
    if (region === DESERT) return rockiness(this.col.bare, slow, fray, dice) > 0.62 ? B.sandstone : B.sand;
    const white = snowiness(cold, y, slow, fray, dice) > SNOW_LINE, rock = rockiness(this.col.bare, slow, fray, dice);
    if (rock > (region === PEAKS ? 0.62 : 0.58)) return white && rock < 1.05 ? B.snow_block : B.stone;
    if (rock > 0.5 && !white && region === PEAKS) return B.gravel;
    return white ? B.snow_block : cold > 150 ? B.snowy_grass : B.grass_block;
  }
}
