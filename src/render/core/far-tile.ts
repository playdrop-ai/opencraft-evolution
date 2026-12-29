/**
 * One tile of the far land: 32 by 32 blocks as somebody would cut them out of paper. Ground in steps of four blocks,
 * every tree with its true height, the towers over the lamps and the larger ruins. All of it comes from the same rules
 * as the real blocks, so that a hill does not change its shape when the real land arrives. Two tones each: one for what
 * looks up, one for what stands.
 */
import { SEA } from "../../contract";
import { BLOCK } from "../../content/blocks";
import { linearOf } from "../../art/bible";
import { REGION_SIZE } from "./terrain";
import type { Landmark, Layout, WaylampSite } from "../../world/gen/layout";
import { CANYON } from "../../world/gen/regions";
import { Relief } from "../../world/gen/relief";
import { GIANT_REACH, TreeKind, crownFrom, tallOf, treesIn, type Tree } from "../../world/gen/trees";

/** Blocks along one step of the ground. */
export const CELL = 4;
export const ACROSS = REGION_SIZE / CELL;
/** How far the rules of the land look over the edge of a tile: a giant's crown, and the ground beside its trunk. */
export const NEXT = Math.ceil((GIANT_REACH + 1) / CELL) * CELL;
/** At its edge the ground of a tile goes down this far at least: the real land next door has cliffs and hollows of its own, and one would look under the hill and see the sky. */
export const HEM = 16;
/** Directions a face can look, in the order in which they lie in a tile: +X, -X, up, +Z, -Z, down. */
export const FACES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0]] as const;

/** Square roots of linear light, 0-255: far-land.ts squares them again. */
export type Tone = readonly [number, number, number];
export type Pair = readonly [top: Tone, side: Tone];
/** What shows where the ground breaks off, if that is not the same as on top. */
const UNDER: Readonly<Record<string, string>> = { grass_block: "dirt", snowy_grass: "dirt", forest_floor: "dirt", coarse_dirt: "dirt", snow_block: "stone", gravel: "stone", red_sand: "red_sandstone" };
const KEYS = Object.fromEntries(Object.entries(BLOCK).map(([key, id]) => [id, key])) as Record<number, string>;
/** Mean colour of a block from above or from the side, in linear light. */
export type Paint = (key: string, slot: "top" | "side") => readonly number[];
/** The tones of one look. Each holds its own, so that no look can find the colours of another here. There are only as many as kinds of blocks. */
export class Tones {
  private readonly tones = new Map<string, Tone>(); private readonly pairs = new Map<string, Pair>();
  constructor(private readonly paint: Paint) {}
  /** `deep` darkens a tone, for what stands in its own shade. */
  tone(key: string, slot: "top" | "side" = "side", deep = 1): Tone {
    const name = `${key} ${slot} ${deep}`; let t = this.tones.get(name);
    if (!t) this.tones.set(name, (t = this.paint(key, slot).map((v) => Math.round(Math.sqrt(v * deep) * 255)) as unknown as Tone));
    return t;
  }
  /** What looks up, and what shows where it breaks off. One object for one kind, since the ground compares them. */
  pair(top: string, side = top, deepTop = 1, deepSide = 1): Pair {
    const name = `${top} ${side} ${deepTop} ${deepSide}`; let p = this.pairs.get(name);
    if (!p) this.pairs.set(name, (p = [this.tone(top, "top", deepTop), this.tone(side, "side", deepSide)]));
    return p;
  }
  water(): Pair { return this.pair("water", "water", 0.85, 0.85); }
  ground(block: number): Pair { return block === BLOCK.water ? this.water() : this.pair(KEYS[block], UNDER[KEYS[block]]); }
}
/** Mean colours of the drawings, so that far land has the colour of the drawn land it stands for. */
export const DRAWN = new Tones(linearOf);
export const WOOD: Readonly<Record<TreeKind, "oak" | "birch" | "spruce">> = {
  [TreeKind.Oak]: "oak", [TreeKind.BigOak]: "oak", [TreeKind.SwampOak]: "oak", [TreeKind.Umbrella]: "oak", [TreeKind.GiantOak]: "oak", [TreeKind.Birch]: "birch", [TreeKind.Spruce]: "spruce", [TreeKind.GiantSpruce]: "spruce",
};

/** Faces of a tile, sorted by the way they look: `from[f]` to `from[f + 1]` look along `FACES[f]`. Four corners each, in world metres; one tone a face. */
/** What a corner of round land belongs to, so that a look can draw leaves, water and rock each in its own way. */
export const KIND = { land: 255, water: 128, hem: 96, built: 84, trunk: 64, crown: 0 } as const;
export interface FarTile {
  count: number; corners: Float32Array; tones: Uint8Array; from: readonly number[]; top: number;
  /** One a corner, see `crownCorner`. */
  crowns?: Uint8Array;
  /** A tile of round land (far-round.ts) has its own way out and tone for every corner, three numbers each. */
  normals?: Int8Array; shades?: Uint8Array;
  /** What every corner of round land is: `KIND`. */
  kinds?: Uint8Array;
}

/** Not a corner of a crown. */
export const NO_CROWN = 255;
/**
 * Which corner of the box of a crown this is, so that a look may round it off: to which side of its middle it lies along x and
 * z, -1, 1 or 0 where the box is cut at the edge of its tile, whether it is an upper one, and how wide the crown is, in halves
 * of a block from its middle to its nearer sides.
 */
export const crownCorner = (sx: number, sz: number, up: boolean, half: number): number => sx + 1 + (sz + 1) * 3 + (up ? 9 : 0) + Math.min(13, Math.max(1, Math.round(half * 2)) - 1) * 18;

export class Cuts {
  private readonly corners: number[][] = FACES.map(() => []); private readonly tones: number[][] = FACES.map(() => []); private readonly crowns: number[][] = FACES.map(() => []);
  /** The crown that is being cut. */
  private leafy: { x: number; z: number; half: number; halfZ: number; y1: number } | null = null;
  top = 0;
  private readonly x1: number; private readonly z1: number;
  /** Nothing reaches over the edge of its tile: a crown that stands on two of them is cut in two, and meets the real leaves of the next one there. */
  constructor(private readonly x0: number, private readonly z0: number) { this.x1 = x0 + REGION_SIZE; this.z1 = z0 + REGION_SIZE; }
  private put(f: number, t: Tone, ...c: number[]): void {
    this.corners[f].push(...c); this.tones[f].push(...t);
    const o = this.leafy, side = (d: number, half: number): number => (Math.abs(Math.abs(d) - half) < 1e-3 ? Math.sign(d) : 0);
    for (let i = 0; i < 12; i += 3) this.crowns[f].push(o ? crownCorner(side(c[i] - o.x, o.half), side(c[i + 2] - o.z, o.halfZ), c[i + 1] === o.y1, Math.min(o.half, o.halfZ)) : NO_CROWN);
  }
  /** A box of leaves. */
  crown(x: number, z: number, half: number, y0: number, y1: number, top: Tone, side: Tone, halfZ = half): void { this.leafy = { x, z, half, halfZ, y1 }; this.box(x, z, half, y0, y1, top, side, halfZ); this.leafy = null; }
  flat(x0: number, z0: number, x1: number, z1: number, y: number, t: Tone, below = false): void {
    x0 = Math.max(x0, this.x0); z0 = Math.max(z0, this.z0); x1 = Math.min(x1, this.x1); z1 = Math.min(z1, this.z1);
    if (x1 <= x0 || z1 <= z0) return;
    if (below) this.put(5, t, x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1);
    else { this.top = Math.max(this.top, y); this.put(2, t, x0, y, z1, x1, y, z1, x1, y, z0, x0, y, z0); }
  }
  /** A wall at `at` that looks along +X, -X, +Z or -Z, from `a` to `b` along the other axis. */
  wall(f: 0 | 1 | 3 | 4, at: number, a: number, b: number, y0: number, y1: number, t: Tone): void {
    if (y1 <= y0) return;
    if (f === 0) this.put(f, t, at, y0, b, at, y0, a, at, y1, a, at, y1, b);
    else if (f === 1) this.put(f, t, at, y0, a, at, y0, b, at, y1, b, at, y1, a);
    else if (f === 3) this.put(f, t, a, y0, at, b, y0, at, b, y1, at, a, y1, at);
    else this.put(f, t, b, y0, at, a, y0, at, a, y1, at, b, y1, at);
  }
  box(x: number, z: number, half: number, y0: number, y1: number, top: Tone, side: Tone, halfZ = half): void {
    this.flat(x - half, z - halfZ, x + half, z + halfZ, y1, top); this.walls(x, z, half, halfZ, y0, y1, side);
  }
  /** Four sides. Where a thing is cut at the edge of the tile it is closed there: the real one next door may be slimmer, and one would look through it. */
  private walls(x: number, z: number, half: number, halfZ: number, y0: number, y1: number, side: Tone): void {
    const w = Math.max(x - half, this.x0), e = Math.min(x + half, this.x1), n = Math.max(z - halfZ, this.z0), s = Math.min(z + halfZ, this.z1);
    if (e <= w || s <= n) return;
    this.wall(0, e, n, s, y0, y1, side); this.wall(1, w, n, s, y0, y1, side); this.wall(3, s, w, e, y0, y1, side); this.wall(4, n, w, e, y0, y1, side);
  }
  /** Four sides without a lid: what carries a crown. */
  post(x: number, z: number, half: number, y0: number, y1: number, side: Tone): void { this.walls(x, z, half, half, y0, y1, side); }
  done(): FarTile {
    const from = [0]; for (const c of this.corners) from.push(from.at(-1)! + c.length / 12);
    return { count: from.at(-1)!, corners: new Float32Array(this.corners.flat()), tones: new Uint8Array(this.tones.flat()), crowns: new Uint8Array(this.crowns.flat()), from, top: this.top };
  }
}

export function farTile(layout: Layout, rx: number, rz: number): FarTile {
  const x0 = rx * REGION_SIZE, z0 = rz * REGION_SIZE, cuts = new Cuts(x0, z0), land = new Relief(layout, x0 - NEXT, z0 - NEXT, REGION_SIZE + NEXT * 2);
  const n = ACROSS + 2, high = new Int16Array(n * n), skin: Pair[] = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const g = land.at(x0 + (i - 0.5) * CELL, z0 + (j - 0.5) * CELL), wet = g.top + 1 < SEA;
    high[j * n + i] = wet ? SEA : g.top + 1; skin.push(wet ? DRAWN.water() : DRAWN.ground(g.block));
  }
  for (let j = 1; j <= ACROSS; j++) {
    const z = z0 + (j - 1) * CELL;
    for (let i = 1, run = 1; i <= ACROSS; i++) {
      const at = j * n + i, x = x0 + (i - 1) * CELL, y = high[at], [top, side] = skin[at];
      // Level ground along a row is one long face.
      if (i === ACROSS || high[at + 1] !== y || skin[at + 1] !== skin[at]) { cuts.flat(x0 + (run - 1) * CELL, z, x + CELL, z + CELL, y, top); run = i + 1; }
      const foot = (next: number, edge: boolean): number => (edge ? Math.min(high[next], y - HEM) : high[next]);
      cuts.wall(0, x + CELL, z, z + CELL, foot(at + 1, i === ACROSS), y, side); cuts.wall(1, x, z, z + CELL, foot(at - 1, i === 1), y, side);
      cuts.wall(3, z + CELL, x, x + CELL, foot(at + n, j === ACROSS), y, side); cuts.wall(4, z, x, x + CELL, foot(at - n, j === 1), y, side);
    }
  }
  const trees = treesIn(layout, land.at, x0, z0, REGION_SIZE);
  for (const t of trees) {
    let round = 0; for (const o of trees) if ((o.x - t.x) * (o.x - t.x) + (o.z - t.z) * (o.z - t.z) < 60) round++;
    tree(cuts, t, land.at(t.x, t.z).cold > 150, round > 5);
  }
  buildings(cuts, layout, x0, z0);
  return cuts.done();
}
/** Towers and larger ruins of a tile. */
export function buildings(cuts: Cuts, layout: Layout, x0: number, z0: number, tones = DRAWN): void {
  for (const l of layout.landmarksIn(x0 - 8, z0 - 8, REGION_SIZE + 16)) landmark(cuts, l, tones);
  for (const w of layout.waylamps) if (Math.abs(w.x - x0 - REGION_SIZE / 2) < REGION_SIZE && Math.abs(w.z - z0 - REGION_SIZE / 2) < REGION_SIZE) tower(cuts, w, tones);
}

/**
 * A tree as one or two boxes on a post, as tall as the real one. Its crown is a little narrower, for the real one has
 * holes in its rim. In the middle of a wood nobody sees the trunk or the tip of a common tree, and half the faces go.
 */
function tree(cuts: Cuts, t: Tree, snowed: boolean, inside: boolean): void {
  const h = tallOf(t), x = t.x + 0.5, z = t.z + 0.5, y = t.y + 1, wood = WOOD[t.kind], bark = DRAWN.tone(`${wood}_log`), [lit, side] = DRAWN.pair(`${wood}_leaves`, `${wood}_leaves`, 0.86, 0.7), top = snowed ? DRAWN.tone("snow_block", "top", 0.9) : lit;
  switch (t.kind) {
    case TreeKind.Oak: case TreeKind.Birch: {
      const birch = t.kind === TreeKind.Birch, low = y + crownFrom(birch, h) - (birch ? 0 : 1);
      if (inside) { cuts.crown(x, z, 2.2, low, low + 2.8, top, side); return; }
      cuts.post(x, z, 0.5, y - 1, low, bark);
      cuts.crown(x, z, 2.3, low, low + 2, top, side); cuts.crown(x, z, 1.3, low + 2, low + (h > (birch ? 5 : 4) ? 4 : 3), top, side); return;
    }
    // The two roofs of a leaning tree as one.
    case TreeKind.Umbrella: cuts.post(x, z, 0.5, y - 1, y + h + 1, bark); cuts.crown(x, z, 3.4, y + h + 1, y + h + 2.6, top, side); return;
    case TreeKind.SwampOak: cuts.post(x, z, 0.5, y - 1, y + h - 2, bark); cuts.crown(x, z, 2.8, y + h - 2, y + h + 0.5, top, side); return;
    case TreeKind.Spruce:
      if (!inside) cuts.post(x, z, 0.5, y - 1, y + 2.5, bark);
      cuts.crown(x, z, h > 9 ? 2.6 : 2.1, y + 2.5, y + h * 0.55, top, side); cuts.crown(x, z, 1.3, y + h * 0.55, y + h + 1, top, side); return;
    case TreeKind.BigOak: cuts.post(x, z, 0.5, y - 1, y + h - 4, bark); cuts.crown(x, z, 3.9, y + h - 4, y + h - 0.5, top, side); cuts.crown(x, z, 2.3, y + h - 0.5, y + h + 1.5, top, side); return;
    case TreeKind.GiantOak:
      cuts.post(x, z, 1.4, y - 1, y + h * 0.6, bark);
      cuts.crown(x, z, 7.6, y + h * 0.6, y + h - 0.5, top, side, 5.4); cuts.crown(x, z, 5.4, y + h * 0.6, y + h - 0.5, top, side, 7.6); cuts.crown(x, z, 3.9, y + h - 0.5, y + h + 3, top, side); return;
    case TreeKind.GiantSpruce:
      cuts.post(x + 0.5, z + 0.5, 1, y - 1, y + h * 0.3, bark);
      cuts.crown(x + 0.5, z + 0.5, 4.2, y + h * 0.3, y + h * 0.56, top, side); cuts.crown(x + 0.5, z + 0.5, 2.9, y + h * 0.56, y + h * 0.8, top, side); cuts.crown(x + 0.5, z + 0.5, 1.5, y + h * 0.8, y + h + 1, top, side); return;
  }
}

/** The small places that stand higher than the grass. */
function landmark(cuts: Cuts, l: Landmark, tones: Tones): void {
  const x = l.x + 0.5, z = l.z + 0.5, y = l.y + 1, WALL = tones.pair("cobblestone"), SANDSTONE = tones.pair(l.region === CANYON ? "red_sandstone" : "sandstone"), THATCH = tones.pair("thatch");
  switch (l.kind) {
    case "house": { const along = l.facing < 2; cuts.box(x, z, along ? 3.5 : 4.5, y - 1, y + 2.6, ...WALL, along ? 4.5 : 3.5); return; }
    case "watch": cuts.box(x, z, 2.5, y - 1, y + 5, ...WALL); cuts.box(x - 1, z - 1, 1.4, y + 5, y + 9, ...WALL); return;
    case "shrine":
      cuts.box(x, z, 5.5, y - 1, y + 1, ...SANDSTONE); cuts.box(x, z, 4.5, y + 1, y + 2, ...SANDSTONE);
      for (const [a, b] of [[3, 3], [-3, 3], [-3, -3], [3, -3]]) cuts.post(x + a, z + b, 0.5, y + 2, y + 6, SANDSTONE[1]);
      cuts.box(x, z, 3.5, y + 6, y + 7, ...SANDSTONE, 0.5); return;
    case "hut": cuts.post(x, z, 1.8, y - 3, y + 6, tones.tone("spruce_planks")); cuts.box(x, z, 3.5, y + 6, y + 7, ...THATCH); cuts.box(x, z, 2.3, y + 7, y + 8.6, ...THATCH); return;
    case "camp": case "cave": return;
  }
}
/** The open tower over a lamp: four piers and the crowned deck they carry. */
function tower(cuts: Cuts, w: WaylampSite, tones: Tones): void {
  const x = w.x + 0.5, z = w.z + 0.5, y = w.y - 3, [top, side] = tones.pair(w.region === "desert" || w.region === "red_canyon" ? "sandstone" : "stone_bricks");
  for (const a of [-3.5, 3.5]) for (const b of [-3.5, 3.5]) cuts.post(x + a, z + b, 1, y, y + 11.5, side);
  cuts.box(x, z, 5.4, y + 11.5, y + 12.8, top, side); cuts.flat(x - 5.4, z - 5.4, x + 5.4, z + 5.4, y + 11.5, side, true); cuts.box(x, z, 4.5, y + 12.8, y + 14.4, top, side);
}
