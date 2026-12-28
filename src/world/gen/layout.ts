/**
 * The plan of one world: the valley where everybody begins, the four lamp towers and the trails to them, and the small
 * places in between. All of it is known from the seed before a single block is laid.
 *
 * `column` answers what the land is like at a place with all of that in it. It is the only door to the shape of the land:
 * the blocks, the far hills and the map ask here, so they always agree.
 */
import { CHUNK, SEA, type Vec3 } from "../../contract";
import { hash2, mix, ramp, rand2, seedOf } from "../hash";
import { RAW, Raw, newColumn, rawAt, sculpt, settle, shape, type Column } from "./climate";
import { BEACH, BIRCH, CANYON, DESERT, FOREST, PEAKS, PLAINS, REGION_KEYS, SWAMP, TAIGA, type RegionKey } from "./regions";
import { layTrail, type Trail } from "./trails";
import { planWell, type DeepSite } from "./well";

export type { Column, Trail };
export { newColumn };

export interface WaylampSite {
  readonly index: number; readonly region: RegionKey;
  /** The cell of the lamp. */
  readonly x: number; readonly y: number; readonly z: number;
  /** The empty cells on the four plinths. */
  readonly braziers: readonly Vec3[];
  /** Where the trail ends, at the edge of the paved round. */
  readonly arrive: Vec3;
}
/** A cottage without a roof, a broken watchtower, a temple in the sand, a hut on stilts, a camp somebody has just left, and the mouth of the first cave. */
export type LandmarkKind = "house" | "watch" | "shrine" | "hut" | "camp" | "cave";
export interface Landmark {
  readonly kind: LandmarkKind;
  /** Middle, and the highest solid cell of the levelled ground there. */
  readonly x: number; readonly y: number; readonly z: number;
  /** The way its front looks, one of the four. */
  readonly facing: 0 | 1 | 2 | 3;
  readonly reach: number; readonly region: number; readonly seed: number;
}
/** Level ground: `top` is its highest solid cell, `inner` where it is flat, `outer` where the wild land is back. */
interface Pad { readonly x: number; readonly z: number; readonly top: number; readonly inner: number; readonly outer: number }
/** What touches a chunk. `points` are trail number and place on it, in pairs. */
interface Near { readonly pads: readonly Pad[]; readonly points: Int32Array }

/** Highest solid cell of the camp ground: a low rise, from which one looks down on the lake. */
export const CAMP = SEA + 4;
/** Nothing of the first valley lies farther out than this. */
const HOME = 262;
/** The lake, the mountain behind it and the rock with the first cave, as steps ahead and to the right of the camp. */
const LAKE_AT = [43, -5, 19, 31] as const, PEAK_AT = [158, 14, 88] as const, ROCK_AT = [20, 23, 10.5] as const;
/** The cave runs from the rock away from the camp and down: steps ahead, right, height and how wide it is. */
const CAVE_WAY = [[14, 17, 46.3, 1.9], [17, 24, 45.2, 2.2], [17, 34, 42, 2.1], [12, 45, 37, 2.3], [14, 56, 31, 2.3], [21, 65, 26, 2.6], [20, 74, 22, 5.5]] as const;

/** Places for the first three trees, the best ones first. Which of them are free depends on where the trails run. */
const HOME_TREES = [[-2, -9], [7, -12.5], [-9, -8.5], [1, -10], [-6, -9], [-11, -5], [-11, 0], [-10, 5]] as const;

const PLACE_GRID = 176, PLACE_REACH: Record<LandmarkKind, number> = { house: 6, watch: 5, shrine: 7, hut: 5, camp: 6, cave: 0 };
const PLACES_IN: Record<number, readonly LandmarkKind[]> = {
  [PLAINS]: ["house", "camp", "watch"], [FOREST]: ["camp", "house", "watch"], [BIRCH]: ["camp", "house"], [TAIGA]: ["camp", "watch", "house"],
  [PEAKS]: ["watch", "camp"], [DESERT]: ["shrine", "shrine", "camp"], [CANYON]: ["shrine", "camp", "shrine"], [SWAMP]: ["hut"], [BEACH]: ["camp"],
};
/** Radius of the paved round of a tower, and distance of its four plinths along both axes. */
export const TOWER_ROUND = 9, PLINTH = 6;
/** Half the width of a trail, and where its cutting ends. */
export const TRAIL_CORE = 1.6, TRAIL_EDGE = 7;
/** At most this many lamp spots along a trail: they are remembered as bits. */
const ROAD_SPOTS = 28;

/** Sixteen directions by exact steps, for trigonometry differs in its last digits from engine to engine. */
const TURNS: readonly (readonly [number, number])[] = (() => {
  const c = 0.9238795325112867, s = 0.3826834323650898, out: [number, number][] = [[1, 0]];
  for (let i = 1; i < 16; i++) { const [x, z] = out[i - 1]; out.push([x * c - z * s, x * s + z * c]); }
  return out;
})();
/** Index of the direction the wind of a world blows to: +X, +Z, -X, -Z, then the four between. */
export const windOf = (seed: number): number => hash2(seed ^ 0x214, 0, 0) & 7;

export class Layout {
  readonly seed: number;
  /** Unit direction of the first view, and the one to its right. */
  readonly look: { readonly x: number; readonly z: number };
  readonly side: { readonly x: number; readonly z: number };
  readonly spawn: Vec3;
  /** Middle of the mountain behind the lake, which the first view looks at. */
  readonly peak: { readonly x: number; readonly z: number };
  readonly waylamps: readonly WaylampSite[];
  readonly trails: readonly Trail[];
  /** Up to 28 cells of ground beside each trail, from the tower back to the camp. */
  readonly roads: readonly (readonly Vec3[])[];
  /** The hall under the camp. */
  readonly deep: DeepSite;
  /** What lies close to the camp, the first cave before all. */
  readonly home: readonly Landmark[];
  /** Where the trees stand that everybody finds within ten steps: mostly to the left of the first view, never on a trail. */
  readonly homeTrees: readonly { readonly x: number; readonly z: number }[];
  /** Balls of air that make the first cave, in world coordinates. */
  readonly cave: readonly { readonly x: number; readonly y: number; readonly z: number; readonly r: number }[];

  private readonly raw = new Float64Array(RAW);
  private readonly probe = newColumn();
  private readonly places = new Map<number, Landmark | null>();
  private readonly nears = new Map<number, Near>();
  private readonly fixed: Pad[] = [];
  private readonly points = new Map<number, number[]>();

  constructor(seed: number | string) {
    this.seed = seedOf(seed);
    const [x, z] = TURNS[hash2(this.seed ^ 0x31, 0, 0) % 16];
    this.look = { x, z }; this.side = { x: -z, z: x };
    this.spawn = { x: 0.5 - x * 4, y: CAMP + 1, z: 0.5 - z * 4 };
    this.peak = { x: this.outX(PEAK_AT[0], PEAK_AT[1]), z: this.outZ(PEAK_AT[0], PEAK_AT[1]) };
    this.deep = planWell(CAMP);
    this.fixed.push({ x: 0, z: 0, top: CAMP, inner: 4.8, outer: 7.2 });
    this.cave = this.digCave();
    this.waylamps = this.findTowers();
    for (const w of this.waylamps) this.fixed.push({ x: w.x, z: w.z, top: w.y - 3, inner: TOWER_ROUND + 2, outer: TOWER_ROUND + 13 });
    this.trails = this.waylamps.map((w) => this.trailTo(w));
    this.trails.forEach((t, k) => this.index(t, k));
    this.roads = this.trails.map((t) => this.spotsOf(t));
    this.homeTrees = HOME_TREES.map(([a, b]) => ({ x: Math.round(this.outX(a, b)), z: Math.round(this.outZ(a, b)) })).filter(({ x, z }) => (this.trailAt(x, z)?.d ?? 9) > 3.2).slice(0, 3);
    const [a, b] = ROCK_AT, mouth: Landmark = { kind: "cave", x: Math.round(this.outX(CAVE_WAY[0][0], CAVE_WAY[0][1])), y: 45, z: Math.round(this.outZ(CAVE_WAY[0][0], CAVE_WAY[0][1])), facing: 0, reach: 6, region: PLAINS, seed: hash2(this.seed, a, b) };
    const near = this.landmarksIn(-300, -300, 600).sort((p, q) => p.x * p.x + p.z * p.z - q.x * q.x - q.z * q.z);
    this.home = [mouth, ...near.slice(0, 6)];
  }

  /** World place of so many steps ahead and to the right of the camp. */
  private outX(ahead: number, right: number): number { return ahead * this.look.x + right * this.side.x; }
  private outZ(ahead: number, right: number): number { return ahead * this.look.z + right * this.side.z; }

  // ---- the shape of the land -------------------------------------------------------------------------------------

  /** Everything about one column. Slow noises are worked out here; terrain.ts, which needs 256 at once, hands them in. */
  column(x: number, z: number, col: Column): Column {
    // First what stands near: planning places reads heights of its own into the same noises.
    const near = this.near(Math.floor(x) >> 4, Math.floor(z) >> 4);
    rawAt(this.seed, x, z, this.raw);
    return this.finish(x, z, this.raw, col, near);
  }
  finish(x: number, z: number, raw: Float64Array, col: Column, near: Near): Column {
    this.wild(x, z, raw, col);
    if (near.points.length) this.tread(x, z, near.points, col);
    for (const p of near.pads) {
      const dx = x - p.x, dz = z - p.z, d = Math.sqrt(dx * dx + dz * dz);
      if (d >= p.outer) continue;
      const w = ramp(p.outer, p.inner, d);
      col.height = mix(col.height, p.top + 0.5, w); col.wild *= 1 - w;
      if (w > 0.5) col.bare = 0;
    }
    settle(col);
    return col;
  }
  /** Height without trails and places, by which those are planned. */
  private bareHeight = (x: number, z: number): number => { rawAt(this.seed, x, z, this.raw); this.wild(x, z, this.raw, this.probe); return this.probe.height; };
  private wild(x: number, z: number, raw: Float64Array, col: Column): void {
    shape(raw, 0, col);
    const r2 = x * x + z * z;
    if (r2 < HOME * HOME) this.valley(x, z, raw, col);
    sculpt(raw, 0, col, r2 < 2500 ? ramp(18, 48, Math.sqrt(r2)) : 1);
  }

  /** The first valley: a meadow at the edge of a wood, a lake ahead with a mountain behind it, and a rock with a cave to the right. */
  private valley(x: number, z: number, raw: Float64Array, col: Column): void {
    const a = x * this.look.x + z * this.look.z, b = x * this.side.x + z * this.side.z, r = Math.sqrt(x * x + z * z), fold = raw[Raw.Fold], patch = raw[Raw.Wood];
    const pa = a - PEAK_AT[0], pb = b - PEAK_AT[1], far = Math.sqrt(pa * pa + pb * pb) / PEAK_AT[2] + fold * 0.1, w = Math.max(ramp(208, 128, r + fold * 16), ramp(1.25, 0.9, far));
    if (w <= 0) return;
    const la = (a - LAKE_AT[0]) / LAKE_AT[2], lb = (b - LAKE_AT[1]) / LAKE_AT[3], lake = Math.sqrt(la * la + lb * lb) + fold * 0.14 + patch * 0.06 + raw[Raw.Bay] * 0.3 + raw[Raw.Fray] * 0.14;
    const ka = a - ROCK_AT[0], kb = b - ROCK_AT[1], rock = ramp(1, 0.62, Math.sqrt(ka * ka + kb * kb * 0.7) / ROCK_AT[2] + fold * 0.12 + raw[Raw.Fray] * 0.12);
    const mount = ramp(1.02, 0.05, far), ridge = 1 - Math.min(1, Math.abs(raw[Raw.Ridge]) * 1.9), behind = ramp(26, 90, r) * ramp(0.95, 1.5, lake);
    let h = SEA + 4.8 + fold * 1.4 * ramp(9, 30, r) + behind * (3 + 7 * ramp(-0.4, 0.5, raw[Raw.Hill]));
    // The meadow falls gently toward the lake, or its own bank would hide the water from somebody who stands at the camp.
    h = mix(h, SEA + 1.4 + fold * 0.3, ramp(3, 11, a) * ramp(2.6, 1.9, lake));
    h = mix(SEA - 5.2 + fold, h, ramp(0.72, 1.3, lake)) + rock * 8.5 + mount * (40 + 14 * ridge);
    col.height = mix(col.height, h, w);
    col.wild = mix(col.wild, (0.5 + 2.4 * behind + 13 * mount) * ramp(0.9, 1.5, lake), w);
    col.bed *= 1 - w; col.shore = mix(col.shore, ramp(1.1, 1.42, lake + patch * 0.45), w); col.bare = mix(col.bare, Math.max(rock, ramp(0.4, 0.75, mount)), w); col.cold *= 1 - w; col.hilly = mix(col.hilly, Math.min(1, behind * 0.42 + mount * 1.1), w);
    if (w < 0.5) return;
    const edge = -10.5 + patch * 4 - Math.max(0, a - 12) * 0.2, woods = a > 64 || a < -17 + patch * 6 || b < edge;
    if (mount > 0.4) col.region = PEAKS;
    else if (woods && r > 8) { col.region = patch > 0.12 ? BIRCH : FOREST; col.patch = Math.max(col.patch, -0.1); }
    else { col.region = PLAINS; col.patch = Math.min(col.patch, r > 60 ? 1 : 0.2); }
  }

  /** Cuts the trail into the slope, or banks it up. Where there is water it leaves the land alone: boards go over it. */
  private tread(x: number, z: number, points: Int32Array, col: Column): void {
    let best = TRAIL_EDGE * TRAIL_EDGE, y = 0;
    for (let i = 0; i < points.length; i += 2) {
      const t = this.trails[points[i]], k = points[i + 1], dx = t.xs[k] - x, dz = t.zs[k] - z, d = dx * dx + dz * dz;
      if (d < best) { best = d; y = t.ys[k]; }
    }
    if (best >= TRAIL_EDGE * TRAIL_EDGE) return;
    const w = ramp(TRAIL_EDGE, TRAIL_CORE + 1, Math.sqrt(best)) * ramp(SEA - 1.6, SEA - 0.1, col.height);
    col.height = mix(col.height, y, w); col.wild *= 1 - w;
  }
  /** Distance to the nearest trail and what it is like there, or null when none is near. */
  trailAt(x: number, z: number): { d: number; y: number; along: number } | null {
    const { points } = this.near(x >> 4, z >> 4);
    let best = TRAIL_EDGE * TRAIL_EDGE, y = 0, along = -1;
    for (let i = 0; i < points.length; i += 2) {
      const t = this.trails[points[i]], k = points[i + 1], dx = t.xs[k] - x, dz = t.zs[k] - z, d = dx * dx + dz * dz;
      if (d < best) { best = d; y = t.ys[k]; along = k; }
    }
    return along < 0 ? null : { d: Math.sqrt(best), y, along };
  }

  /** Pads and trail points that a chunk has to know about. */
  near(cx: number, cz: number): Near {
    const key = (cx + 32768) * 65536 + cz + 32768, hit = this.nears.get(key);
    if (hit) return hit;
    const x0 = cx * CHUNK, z0 = cz * CHUNK, touches = (p: Pad): boolean => p.x + p.outer > x0 && p.x - p.outer < x0 + CHUNK && p.z + p.outer > z0 && p.z - p.outer < z0 + CHUNK;
    const pads = this.fixed.filter(touches);
    // While the plan is being made there are no small places yet: the towers come first, and the places keep off them.
    if (this.home) for (const l of this.landmarksIn(x0 - 16, z0 - 16, CHUNK + 32)) { const p = padOf(l); if (touches(p)) pads.push(p); }
    const near: Near = { pads, points: Int32Array.from(this.points.get(key) ?? []) };
    if (!this.home) return near;
    if (this.nears.size > 4096) this.nears.clear();
    this.nears.set(key, near);
    return near;
  }
  /** Whether a place lies between the camp and the lake, where nothing tall may stand in the first view. */
  inView(x: number, z: number): boolean { const a = x * this.look.x + z * this.look.z; return a > -4 && a < 27 && Math.abs(x * this.side.x + z * this.side.z) < 3 + a * 0.62; }
  /** Whether trees, boulders and big plants may stand here: not on a trail, in a place or at the camp. */
  isFree(x: number, z: number, margin = 1): boolean {
    const near = this.near(x >> 4, z >> 4);
    for (const p of near.pads) { const dx = x - p.x, dz = z - p.z, r = p.inner + margin; if (dx * dx + dz * dz < r * r) return false; }
    if (near.points.length) { const t = this.trailAt(x, z); if (t && t.d < TRAIL_CORE + 1 + margin) return false; }
    return true;
  }

  // ---- the towers and the trails -----------------------------------------------------------------------------------

  /** One tower to each side of the first view, on ground that is level enough, dry, and if possible in a region of its own. */
  private findTowers(): WaylampSite[] {
    const first = TURNS.findIndex(([x, z]) => x === this.look.x && z === this.look.z), taken = new Set<number>(), out: WaylampSite[] = [], col = newColumn();
    for (let index = 0; index < 4; index++) {
      let best = Infinity, bx = 0, bz = 0, by = SEA, region = PLAINS;
      // Ahead lies the mountain, so the two towers there stand well to its sides.
      for (let k = -1; k <= 1; k++) for (let far = 176; far <= 320; far += 24) {
        const [dx, dz] = TURNS[(first + [3, 13, 6, 10][index] + k + 16) % 16], x = Math.round(dx * far) + 0, z = Math.round(dz * far) + 0;
        rawAt(this.seed, x, z, this.raw); this.wild(x, z, this.raw, col); settle(col);
        const h = col.height, kind = col.region;
        let rough = 0;
        for (let j = 0; j < 8; j++) { const [ex, ez] = TURNS[j * 2]; rough = Math.max(rough, Math.abs(this.bareHeight(x + ex * 13, z + ez * 13) - h)); }
        const score = rough * 3 + (h < SEA + 1.5 ? 60 + (SEA - h) * 8 : 0) + Math.max(0, h - 70) * 2 + Math.abs(far - 220) * 0.06 + (taken.has(kind) ? 20 : 0) + (kind === PLAINS ? 8 : 0) + (out.some((w) => (w.x - x) * (w.x - x) + (w.z - z) * (w.z - z) < 180 * 180) ? 60 : 0) + rand2(this.seed ^ 0x35, index * 16 + k, far) * 4;
        if (score < best) { best = score; bx = x; bz = z; by = Math.max(SEA + 1, Math.min(84, Math.ceil(h) - 1)); region = kind; }
      }
      taken.add(region);
      const d = Math.sqrt(bx * bx + bz * bz), ax = Math.round(bx - (bx / d) * (TOWER_ROUND + 1)), az = Math.round(bz - (bz / d) * (TOWER_ROUND + 1));
      out.push({
        index, region: REGION_KEYS[region], x: bx, y: by + 3, z: bz,
        braziers: [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([i, j]) => ({ x: bx + i * PLINTH, y: by + 4, z: bz + j * PLINTH })),
        arrive: { x: ax, y: by + 1, z: az },
      });
    }
    return out;
  }
  private trailTo(w: WaylampSite): Trail {
    const d = Math.sqrt(w.x * w.x + w.z * w.z), sx = (w.x / d) * 7, sz = (w.z / d) * 7;
    return layTrail(this.bareHeight, sx, sz, CAMP + 0.5, w.arrive.x, w.arrive.z, w.y - 2.5);
  }
  /** Notes every point of a trail in all the chunks whose ground it changes. */
  private index(t: Trail, k: number): void {
    for (let i = 0; i < t.count; i++) {
      const x = t.xs[i], z = t.zs[i];
      for (let cz = Math.floor((z - TRAIL_EDGE) / CHUNK); cz * CHUNK <= z + TRAIL_EDGE; cz++) for (let cx = Math.floor((x - TRAIL_EDGE) / CHUNK); cx * CHUNK <= x + TRAIL_EDGE; cx++) {
        const key = (cx + 32768) * 65536 + cz + 32768;
        let list = this.points.get(key);
        if (!list) this.points.set(key, (list = []));
        list.push(k, i);
      }
    }
  }
  private spotsOf(t: Trail): Vec3[] {
    const out: Vec3[] = [], every = Math.max(9, Math.ceil((t.count - 24) / ROAD_SPOTS)), col = newColumn();
    for (let i = t.count - 12, n = 0; i > 12; i -= every, n++) {
      const dx = t.xs[i + 3] - t.xs[i - 3], dz = t.zs[i + 3] - t.zs[i - 3], len = Math.sqrt(dx * dx + dz * dz) || 1, s = (n % 2 ? 2.6 : -2.6) / len;
      const x = Math.round(t.xs[i] - dz * s), z = Math.round(t.zs[i] + dx * s);
      out.push({ x, y: Math.ceil(this.column(x + 0.5, z + 0.5, col).height) - 1, z });
    }
    return out;
  }
  private digCave(): { x: number; y: number; z: number; r: number }[] {
    const out: { x: number; y: number; z: number; r: number }[] = [];
    for (let i = 0; i + 1 < CAVE_WAY.length; i++) {
      const [a0, b0, y0, r0] = CAVE_WAY[i], [a1, b1, y1, r1] = CAVE_WAY[i + 1];
      for (let k = 0; k < 8; k++) { const t = k / 8, a = mix(a0, a1, t), b = mix(b0, b1, t); out.push({ x: this.outX(a, b), y: mix(y0, y1, t), z: this.outZ(a, b), r: mix(r0, r1, t) }); }
    }
    const [a, b, y, r] = CAVE_WAY[CAVE_WAY.length - 1];
    out.push({ x: this.outX(a, b), y, z: this.outZ(a, b), r });
    return out;
  }

  // ---- the small places ----------------------------------------------------------------------------------------------

  /** Places whose middle lies in a square. */
  landmarksIn(x0: number, z0: number, size: number): Landmark[] {
    const out: Landmark[] = [];
    for (let j = Math.floor(z0 / PLACE_GRID); j * PLACE_GRID < z0 + size; j++) for (let i = Math.floor(x0 / PLACE_GRID); i * PLACE_GRID < x0 + size; i++) {
      const l = this.place(i, j);
      if (l && l.x >= x0 && l.x < x0 + size && l.z >= z0 && l.z < z0 + size) out.push(l);
    }
    return out;
  }
  private place(i: number, j: number): Landmark | null {
    const key = (i + 32768) * 65536 + j + 32768, hit = this.places.get(key);
    if (hit !== undefined) return hit;
    const made = this.seek(i, j);
    if (this.places.size > 4096) this.places.clear();
    this.places.set(key, made);
    return made;
  }
  /** Four tries in a square of the land, and the first level and dry spot far from everything else gets something. */
  private seek(i: number, j: number): Landmark | null {
    if (rand2(this.seed ^ 0x41, i, j) > 0.82) return null;
    const col = newColumn();
    for (let k = 0; k < 4; k++) {
      const h = hash2(this.seed ^ (0x42 + k), i, j), x = i * PLACE_GRID + 12 + (h % (PLACE_GRID - 24)), z = j * PLACE_GRID + 12 + ((h >>> 12) % (PLACE_GRID - 24));
      if (x * x + z * z < 90 * 90 || this.waylamps.some((w) => (w.x - x) * (w.x - x) + (w.z - z) * (w.z - z) < 40 * 40) || this.trailNear(x, z)) continue;
      rawAt(this.seed, x, z, this.raw); this.wild(x, z, this.raw, col); settle(col);
      const kinds = PLACES_IN[col.region];
      if (!kinds || (col.height < SEA + 1.2 && col.region !== SWAMP) || col.height > 92) continue;
      const kind = kinds[hash2(this.seed ^ 0x46, i, j) % kinds.length], reach = PLACE_REACH[kind];
      let low = col.height, high = low;
      const region = col.region, height = col.height;
      for (let t = 0; t < 8; t++) { const y = this.bareHeight(x + TURNS[t * 2][0] * reach, z + TURNS[t * 2][1] * reach); low = Math.min(low, y); high = Math.max(high, y); }
      if (high - low > 7) continue;
      return { kind, x, z, y: Math.max(SEA, Math.ceil(height) - 1), facing: ((h >>> 24) & 3) as 0 | 1 | 2 | 3, reach, region, seed: h | 0 };
    }
    return null;
  }
  private trailNear(x: number, z: number): boolean {
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (this.points.has((((x >> 4) + dx) + 32768) * 65536 + (z >> 4) + dz + 32768)) return true;
    return false;
  }
}
const padOf = (l: Landmark): Pad => ({ x: l.x, z: l.z, top: l.y, inner: l.reach, outer: l.reach + 9 });
