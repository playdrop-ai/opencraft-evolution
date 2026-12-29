/**
 * What a tool knocks out of a block in the Real look: flat shards of rock with powder, splinters and sawdust, clods and crumbs of soil, a spill of
 * sand, fibres of wool. It comes out of the hollow that `styles/real/cracks.ts` draws, in the colour of the matter behind the skin, and in the light
 * of that place. It falls with its weight, hops once and lies still. A few pieces stay at the foot of the wall for some seconds.
 *
 * All of it is in the one pool of loose things (`core/particles.ts`): no draw, no buffer and no clock of its own. Pieces stay far smaller than what one can
 * pick up, never glow (only a brief spark does) and never float, so nobody takes them for a drop. The other looks keep their chips. Nothing here is read by the rules.
 */
import * as THREE from "three/webgpu";
import { BLOCK, BLOCKS, blockDef, type BlockDef } from "../../content/blocks";
import type { ActorView, FrameView, WorldView } from "../../contract";
import { chipAxis } from "../core/impact";
import type { Ground, Paints, ParticleKind, Particles } from "../core/particles";
import { NATURAL, subdued, tonesOf, type Albedo } from "../styles/real/natural";
import { matterOf } from "../../world/matter";
import type { RenderContext } from "../types";
import type { V3 } from "./blows";
import { FOAM, blockPaints, paints } from "./paints";

/** Sides of a block in the order of `Face`. */
const SIDES: readonly V3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
/** What Real leaves of the colour of a piece and of dust (`looseColor` and `objects.ts`). It is divided out here, so that a chip gives back as much light as the wall it came from. */
export const PIECE_SHARE = 0.72 * 0.7, DUST_SHARE = 0.72;
/** Fall of a chip in the pool, m/s², and fall and drag of whatever else is thrown here. Only used to foresee where a piece goes. */
const PULL = 17, WAY: Partial<Record<ParticleKind, readonly [fall: number, drag: number]>> = { grain: [13, 1.4], dust: [0, 3.6], leaf: [2.2, 2.3], hair: [3.2, 3.4], spark: [6.5, 1.1] };
/** The fastest start upward that ends below a ceiling so many metres above. Neither its weight nor the air alone would let the piece get higher. */
export const riseUnder = (kind: ParticleKind, gap: number): number => { const [fall, drag] = WAY[kind] ?? [PULL, 0.35], h = Math.max(0, gap - 0.07); return Math.max(Math.sqrt(2 * fall * h), drag * h); };
/** Metres from the eye past which nothing is thrown, and past which single pieces are finer than a point of the screen. */
const NEAR = 38, FINE = 18;
/** Seconds in which one block answers only once. */
const AGAIN = 0.1;
/** Factor on the life of a piece that lies about, the longest such life in seconds, and how many may lie at once on a strong desktop. */
const LIES = 7.2; export const LONGEST = LIES * 0.95, LYING = 28;
/** Metres down to a floor on which something may still come to lie. */
const DEEP = 4;

/** One sort of piece. `n`: how many at a blow. `speed`: of the slowest and the fastest, m/s. `size` and `last`: factors on what the pool gives this kind. */
interface Throw { kind: ParticleKind; paints: Paints; n: number; speed: readonly [number, number]; size: readonly [number, number]; last: number }
export interface Recipe {
  throws: readonly Throw[];
  /** Dust in the ring round the bite, or null for what is wet, tough or clean. */
  dust: { paints: Paints; n: number; size: number } | null;
  /** What stays on the floor for a while. */
  rest: Throw | null;
  /** The large pieces when the block gives way. */
  lump: Throw | null;
  /** Chance that a hard tool draws a spark. */
  hot: number;
  /** How many times the pieces of one blow come out when the block gives way. */
  whole: number;
}

const thrown = (kind: ParticleKind, p: Paints, n: number, slow: number, fast: number, small: number, large: number, last = 0.9): Throw => ({ kind, paints: p, n, speed: [slow, fast], size: [small, large], last });
const lit = (list: readonly Albedo[], share: number): Paints => list.map((c) => c.map((v) => Math.min(0.88, v) / share) as unknown as Albedo);
const luma = (c: Albedo): number => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
const mean = (list: readonly Albedo[]): Albedo => [0, 1, 2].map((i) => list.reduce((s, c) => s + c[i], 0) / list.length) as unknown as Albedo;

/** Slabs, stairs and doors are made of what their name says. */
const CUT_FROM = /_(slab|stairs|wall|fence|door|fence_gate|trapdoor)$/;
/** Where the photo on a matter is far from the table of measured ones the photo counts, for the chip lies beside it. A seam is named by the rock it lies in. */
const PHOTO: Readonly<Record<string, Albedo>> = { diorite: [0.235, 0.23, 0.22], andesite: [0.112, 0.113, 0.112], dark_stone: [0.066, 0.0655, 0.066], obsidian: [0.0125, 0.0125, 0.0145], clay: [0.168, 0.166, 0.157] };
/** What Real shows of a block, four tones from dark to light, linear: measured matter where there is any, else its painted colour as matter would show it. */
export function shownTones(b: BlockDef): readonly Albedo[] {
  const stem = b.key.replace(CUT_FROM, ""), sides = [b.key, stem, `${stem}s`, `${stem}_planks`].map((k) => NATURAL[k]).find(Boolean), photo = PHOTO[matterOf(b.key)];
  if (sides && !photo) return tonesOf(sides[0]);
  const c = photo ?? subdued(mean(blockPaints(b).bits)); return [0.7, 0.9, 1.1, 1.3].map((k) => c.map((v) => v * k) as unknown as Albedo);
}
/** What a fresh break of a splinter and of a clod takes of its colour (`looseColor`). */
export const FRESH = { wood: 1.25, earth: 0.78 } as const;
/**
 * The pool knows splinters and clods by the list of painted colours of their block (`CUT`), and paint is not matter: that of spruce is less than half as bright as its boards. So of
 * all lists that break the same way the one is taken that looks most like the matter once Real has drawn it.
 */
function likest(want: Albedo, family: keyof typeof FRESH): Paints {
  let best = blockPaints(BLOCKS[BLOCK[family === "wood" ? "oak_planks" : "dirt"]]).bits, least = Infinity; const l = luma(want), k = PIECE_SHARE * FRESH[family];
  for (const b of BLOCKS) if (b.family === family) { const { bits } = blockPaints(b), off = bits.reduce((s, c) => s + Math.hypot(c[0] * k - want[0], c[1] * k - want[1], c[2] * k - want[2]), 0) / bits.length / l + Math.abs(luma(mean(bits)) * k / l - 1); if (off < least) { least = off; best = bits; } }
  return best;
}
/** Powder is paler and greyer than what it was ground from. */
function powder(list: readonly Albedo[]): Paints {
  const c = mean(list), l = luma(c); return lit([1.05, 1.25].map((k) => c.map((v) => (v + (l - v) * 0.2) * k + 0.012) as unknown as Albedo), DUST_SHARE);
}
/** Under turf lies earth, under bark lies wood. */
const UNDER: Readonly<Record<string, string>> = { grass_block: "dirt", forest_floor: "dirt", snowy_grass: "dirt", farmland: "dirt", oak_log: "oak_planks", birch_log: "birch_planks", spruce_log: "spruce_planks" };
/** Rock that breaks too softly for a spark, and soil that is too wet for dust. */
const SOFT = /sandstone|limestone|furnace/, WET = /^(clay|mud)$/, SNOW = /^snow_/;
/** Dull orange, there for a moment. */
const EMBER = paints("#95602c", "#9a7a50");
const STRIKES = /^(stone|iron|gold|diamond)_(pickaxe|axe|shovel|sword|hoe)$/;

function mix(b: BlockDef): Recipe {
  const inner = BLOCKS[BLOCK[UNDER[b.key] ?? b.key]] ?? b, tones = shownTones(b), core = shownTones(inner), own = lit(tones, PIECE_SHARE);
  const breaks = b.family === "wood" || b.family === "earth" ? b.family : null, skin = breaks ? likest(mean(tones), breaks) : own, heart = breaks ? likest(mean(core), breaks) : own, sort = (r: Partial<Recipe>): Recipe => ({ throws: [], dust: null, rest: null, lump: null, hot: 0, whole: 2.2, ...r });
  switch (b.family) {
    case "sand": {
      const loose = b.key === "gravel", dust = { paints: powder(tones), n: 2, size: 0.55 };
      return loose ? sort({ throws: [thrown("chip", own, 5, 0.3, 1.5, 0.24, 0.46), thrown("grain", own, 6, 0.3, 1.8, 0.4, 0.75)], dust, rest: thrown("chip", own, 2, 0.3, 1, 0.24, 0.4), lump: thrown("chip", own, 7, 0, 0, 0.35, 0.6, 1.3) })
        : sort({ throws: [thrown("grain", own, 13, 0.2, 1.7, 0.35, 0.7, 1.1)], dust });
    }
    case "earth": {
      if (SNOW.test(b.key)) return sort({ throws: [thrown("grain", own, 10, 0.4, 2.2, 0.35, 0.8), thrown("chip", skin, 3, 0.3, 1.2, 0.3, 0.55)], dust: { paints: powder(tones), n: 3, size: 0.6 }, rest: thrown("chip", skin, 1, 0.3, 0.9, 0.24, 0.4) });
      const wet = WET.test(b.key), crumbs = lit(core, PIECE_SHARE);
      return sort({ throws: [thrown("chip", heart, 4, 0.25, 1.4, 0.32, 0.62), thrown("grain", crumbs, wet ? 3 : 7, 0.4, 2.1, 0.35, 0.8)], dust: wet ? null : { paints: powder(core), n: 2, size: 0.5 }, rest: thrown("chip", heart, 2, 0.25, 1, 0.26, 0.44), lump: thrown("chunk", heart, 5, 0, 0, 0.32, 0.55) });
    }
    case "wood": return sort({
      throws: [thrown("chip", heart, 4, 0.5, 2.4, 0.34, 0.7), thrown("chip", skin, 2, 0.3, 1.5, 0.3, 0.6), thrown("grain", lit(core, PIECE_SHARE), 3, 0.5, 2, 0.22, 0.42)], dust: { paints: powder(core), n: 1, size: 0.42 },
      rest: thrown("chip", heart, 2, 0.4, 1.3, 0.3, 0.5), lump: thrown("chunk", heart, 4, 0, 0, 0.3, 0.5),
    });
    case "leaf": return sort({ throws: [thrown("leaf", own, 5, 0.5, 1.8, 0.35, 0.65, 0.7)], whole: 2.8 });
    case "plant": return b.solid && b.shape !== "flat" ? sort({ throws: [thrown("chip", own, 5, 0.3, 1.7, 0.25, 0.5), thrown("grain", own, 3, 0.4, 1.6, 0.35, 0.6)], rest: thrown("chip", own, 1, 0.3, 1, 0.24, 0.4) }) : sort({ throws: [thrown("leaf", own, 5, 0.4, 1.4, 0.3, 0.6, 0.6)], whole: 1.4 });
    case "cloth": return sort({ throws: [thrown("hair", own, 8, 0.4, 2.2, 0.8, 1.3)], dust: { paints: powder(tones), n: 1, size: 0.45 } });
    case "glass": return sort({ throws: [thrown("chip", own, 3, 0.4, 1.8, 0.2, 0.42), thrown("chip", own, 6, 0.9, 3, 0.1, 0.24)], dust: b.key === "ice" ? { paints: powder(tones), n: 2, size: 0.42 } : null, rest: thrown("chip", own, 1, 0.4, 1.2, 0.16, 0.3) });
    case "metal": return sort({ throws: [thrown("chip", own, 4, 0.6, 2.4, 0.12, 0.26)], hot: 1, lump: thrown("chip", own, 4, 0, 0, 0.3, 0.5) });
    default: {
      const vein = b.family === "seam" ? lit(blockPaints(b).bits.slice(4).map(subdued), PIECE_SHARE) : null, clean = b.key === "obsidian";
      return sort({
        // Few flat shards, some crumbs, and grit. A seam gives a little of what is in it.
        throws: [thrown("chip", own, 3, 0.35, 1.7, 0.42, 0.72), thrown("chip", own, vein ? 3 : 5, 0.8, 3, 0.16, 0.34), thrown("grain", own, 4, 0.6, 2.6, 0.25, 0.5), ...(vein ? [thrown("chip", vein, 2, 0.5, 2, 0.2, 0.36)] : [])],
        dust: clean ? null : { paints: powder(tones), n: 3, size: 0.55 }, rest: thrown("chip", own, 2, 0.35, 1.2, 0.26, 0.46), lump: thrown("chunk", own, 4, 0, 0, 0.32, 0.55), hot: SOFT.test(b.key) ? 0 : 0.35,
      });
    }
  }
}
const known = new Map<number, Recipe>();
/** What a block gives, worked out at its first blow. */
export function recipeOf(b: BlockDef): Recipe { let r = known.get(b.id); if (!r) known.set(b.id, (r = mix(b))); return r; }

/** The place of a blow: a point on a side of a block, and the open cell before it. */
export interface Bite { at: V3; side: number; cell: V3 }
/** Where a line of sight meets the cell of a block and on which side, or null when it goes past or starts inside. */
export function sideSeen(cell: V3, from: V3, way: V3): { at: V3; side: number } | null {
  let near = 0, side = -1, far = Infinity;
  for (let a = 0; a < 3; a++) {
    const low = cell[a] - from[a];
    if (Math.abs(way[a]) < 1e-6) { if (low > 0 || low < -1) return null; continue; }
    const on = way[a] > 0, first = (on ? low : low + 1) / way[a], last = (on ? low + 1 : low) / way[a];
    if (first > near) { near = first; side = a * 2 + (on ? 1 : 0); }
    far = Math.min(far, last);
  }
  return side >= 0 && near <= far ? { at: [from[0] + way[0] * near, from[1] + way[1] * near, from[2] + way[2] * near], side } : null;
}

export class Mining {
  /** Less motion: fewer pieces, slower, and thinner dust. */
  calm = false;
  private world: WorldView | null = null;
  private clock = 0; private others = 0;
  /** When each of the pieces that lie about is gone for certain. */
  private lying: number[] = [];
  private readonly beats = Array.from({ length: 12 }, () => ({ x: 0, y: -1, z: 0, t: -9 }));
  private last: { x: number; y: number; z: number; side: number; t: number } | null = null;
  private readonly light = new THREE.Vector4(); private readonly low = new THREE.Vector4();
  /** Speed and start of the next piece. */
  private readonly v: [number, number, number] = [0, 0, 0]; private readonly s: [number, number, number] = [0, 0, 0];

  constructor(private readonly p: Particles, private readonly ctx: Pick<RenderContext, "lightAt">, private readonly groundAt: (x: number, y: number, z: number) => Ground) {}

  setWorld(world: WorldView | null): void { this.world = world; this.lying.length = 0; this.last = null; for (const b of this.beats) b.t = -9; }
  step(dt: number): void { this.clock += dt; this.others = 0; if (this.lying.length) this.lying = this.lying.filter((t) => t > this.clock); }
  /** Pieces that may still lie somewhere. */
  get resting(): number { return this.lying.length; }

  private some(n: number): number { return Math.max(1, Math.round(n * this.p.share)); }
  private between([a, b]: readonly [number, number]): number { return a + (b - a) * this.p.random(); }
  private solid(x: number, y: number, z: number): boolean { return this.groundAt(x, y, z) === 1; }
  /** One answer to a blow, also when a tool of the page reports it every frame. Blows on other blocks do not count, or a friend's would swallow one's own. */
  due(x: number, y: number, z: number, eye: FrameView["camera"]): boolean {
    if (Math.hypot(x + 0.5 - eye.x, y + 0.5 - eye.y, z + 0.5 - eye.z) > NEAR) return false;
    let old = this.beats[0]; for (const b of this.beats) { if (b.x === x && b.y === y && b.z === z && this.clock - b.t < AGAIN) return false; if (b.t < old.t) old = b; }
    old.x = x; old.y = y; old.z = z; old.t = this.clock; return true;
  }

  /** The friend who works on a block: whoever digs and looks at it, else the nearest who digs. A room tells only the block. */
  private miner(cell: V3, frame: FrameView): { who: ActorView; seen: ReturnType<typeof sideSeen> } | null {
    let best: { who: ActorView; seen: ReturnType<typeof sideSeen> } | null = null, near = 6.5;
    for (const a of frame.actors) {
      if (a === frame.actors[0] || a.kind !== "maker" || a.action !== "dig") continue;
      const far = Math.hypot(a.x - cell[0] - 0.5, a.y + 1.5 - cell[1] - 0.5, a.z - cell[2] - 0.5); if (far > 6.5) continue;
      const c = Math.cos(a.pitch), seen = sideSeen(cell, [a.x, a.y + 1.55, a.z], [-Math.sin(a.yaw) * c, Math.sin(a.pitch), -Math.cos(a.yaw) * c]), rank = seen ? far - 9 : far;
      if (rank < near) { near = rank; best = { who: a, seen }; }
    }
    return best;
  }
  /** Where a blow fell. One's own is known to the point. Of any other the block is known, so it is the side that whoever strikes looks at; behind a wall it is the open side nearest to them. */
  private bite(cell: V3, frame: FrameView): { bite: Bite; held: string | null; mine: boolean } | null {
    const [x, y, z] = cell, t = frame.target, mine = !!t && t.x === x && t.y === y && t.z === z && t.face < 6, front = (s: number): V3 => [x + SIDES[s][0], y + SIDES[s][1], z + SIDES[s][2]];
    const on = (side: number, p?: { x: number; y: number; z: number }): V3 => [chipAxis(x, SIDES[side][0], p?.x), chipAxis(y, SIDES[side][1], p?.y), chipAxis(z, SIDES[side][2], p?.z)];
    if (mine) return { bite: { at: on(t.face, t.point), side: t.face, cell: front(t.face) }, held: frame.actors[0]?.held ?? frame.held, mine };
    const friend = this.miner(cell, frame), c = frame.camera, from: V3 = friend ? [friend.who.x, friend.who.y + 1.55, friend.who.z] : [c.x, c.y, c.z], held = friend?.who.held ?? null;
    const seen = friend?.seen ?? sideSeen(cell, from, [x + 0.5 - from[0], y + 0.5 - from[1], z + 0.5 - from[2]]);
    if (seen && !this.solid(...front(seen.side))) return { bite: { at: on(seen.side, { x: seen.at[0], y: seen.at[1], z: seen.at[2] }), side: seen.side, cell: front(seen.side) }, held, mine };
    let side = -1, most = -Infinity;
    for (let s = 0; s < 6; s++) { const n = SIDES[s], d = n[0] * (from[0] - x - 0.5) + n[1] * (from[1] - y - 0.5) + n[2] * (from[2] - z - 0.5); if (d > most && !this.solid(...front(s))) { most = d; side = s; } }
    return side < 0 ? null : { bite: { at: on(side), side, cell: front(side) }, held, mine };
  }

  /** Turns a speed away from walls close beside the start, and lets nothing rise through a ceiling. `own`: the axis on which it leaves its block, or -1. */
  private clear(kind: ParticleKind, v: [number, number, number], at: V3, cell: V3, own: number): void {
    for (let a = 0; a < 3; a++) {
      if (a === own || v[a] === 0) continue;
      const up = v[a] > 0, gap = up ? cell[a] + 1 - at[a] : at[a] - cell[a]; if (a === 1 && !up) continue;
      if (!this.solid(cell[0] + (a === 0 ? (up ? 1 : -1) : 0), cell[1] + (a === 1 ? 1 : 0), cell[2] + (a === 2 ? (up ? 1 : -1) : 0))) continue;
      if (a === 1) v[1] = Math.min(v[1], riseUnder(kind, gap)); else if (gap < 0.4) v[a] *= -0.5;
    }
  }
  /** Metres down to a whole block on which a piece can lie, or -1. On half a block or a fence it would seem to float, for the pool only knows cells. */
  private floor(x: number, y: number, z: number): number {
    const fx = Math.floor(x), fy = Math.floor(y), fz = Math.floor(z); if (this.groundAt(fx, fy, fz) !== 0) return -1;
    for (let c = fy - 1; c >= fy - DEEP; c--) { const g = this.groundAt(fx, c, fz); if (g) return g === 1 && blockDef(this.world!.get(fx, c, fz)).shape === "cube" ? y - c - 1 : -1; }
    return -1;
  }
  /** Throws one piece that is to stay. Where it would not lie on firm ground, or enough lie about already, it is one like the others. */
  private leave(t: Throw, x: number, y: number, z: number, v: readonly [number, number, number], light: THREE.Vector4, size: number): void {
    const { p } = this, down = this.lying.length < Math.round(LYING * p.share) ? this.floor(x, y, z) : -1; let last = t.last, lamp = light;
    if (down >= 0) {
      const time = (v[1] + Math.sqrt(v[1] * v[1] + 2 * PULL * down)) / PULL, ex = x + v[0] * time * 0.9, ez = z + v[2] * time * 0.9, there = this.floor(ex, y, ez);
      if (there >= 0) { last = LIES; lamp = this.ctx.lightAt(ex, y - there + 0.3, ez, this.low); this.lying.push(this.clock + LONGEST); }
    }
    p.emit(t.kind, x, y, z, v[0], v[1], v[2], t.paints, lamp, size, last);
  }

  /** A blow that did not yet break its block. `amount`: how far the block is worn down, 0 to 1. */
  strike(e: { x: number; y: number; z: number; amount: number }, frame: FrameView): void {
    const { world, p, v, s } = this, state = world?.get(e.x, e.y, e.z) ?? 0, b = blockDef(state); if (!(e.amount > 0) || !state || b.family === "liquid") return;
    const eye = frame.camera; if (!this.due(e.x, e.y, e.z, eye)) return;
    const found = this.bite([e.x, e.y, e.z], frame); if (!found) return;
    const { bite: { at, side, cell }, held, mine } = found, out = SIDES[side], own = side >> 1, r = recipeOf(b), near = Math.hypot(at[0] - eye.x, at[1] - eye.y, at[2] - eye.z), here = this.groundAt(...cell);
    if (mine) this.last = { x: e.x, y: e.y, z: e.z, side, t: this.clock };
    // One's own blow is always shown in full. Those of many friends share the pool, and each of them still answers.
    const share = (this.calm ? 0.55 : 1) * (mine || ++this.others <= 3 ? 1 : this.others <= 8 ? 0.55 : 0.3), worn = Math.min(1, e.amount), heavy = 0.8 + worn * 0.4, some = (n: number): number => this.some(n * share);
    // With the face close to the wall it flies less far, and never at the eye.
    const pace = (this.calm ? 0.6 : 1) * Math.min(1, Math.max(0.45, near - 0.7)), small = p.share < 0.6 ? 1.2 : 1, rand = (): number => p.random() * 2 - 1;
    const light = this.ctx.lightAt(at[0] + out[0] * 0.4, at[1] + out[1] * 0.4, at[2] + out[2] * 0.4, this.light);
    // Two directions along the side. On a wall the second is up, and most of it goes down and to one side, another one at every blow. On level ground it goes away from the eye.
    const a: V3 = own === 1 ? [1, 0, 0] : [-out[2], 0, out[0]], c: V3 = own === 1 ? [0, 0, 1] : [0, 1, 0], lean = own === 1 ? Math.atan2(at[2] - eye.z, at[0] - eye.x) + rand() * 0.8 : -Math.PI / 2 + rand() * 0.75;
    // To the pool the whole cell of a slab, a fence or a door is solid, and what starts in it hangs there. So pieces start where that cell ends, on the line from the eye, only on
    // top of a slab they stay where they are. Where another such block stands right before the side, they are gone in a moment.
    const deep = this.solid(Math.floor(at[0] + out[0] * 0.03), Math.floor(at[1] + out[1] * 0.03), Math.floor(at[2] + out[2] * 0.03)), flat = deep && side === 2, from = deep && !flat ? cell[own] + (out[own] > 0 ? 0 : 1) : at[own], brief = here === 1 && !flat ? 0.35 : 1;
    // The hollow in the picture grows with every blow, and pieces come out of all of it.
    const start = 0.03 + Math.sqrt(worn) * 0.07, place = (): void => { for (let i = 0; i < 3; i++) s[i] = i === own ? from + out[i] * 0.03 : at[i] + rand() * start; };
    /** Sets start and way of the next piece: a ragged fan, a few all round, most slow and a few fast. */
    const aim = (t: Throw): void => {
      const w = lean + (p.random() < 0.72 ? rand() * 1.05 : rand() * Math.PI), q = p.random(), fast = (t.speed[0] + (t.speed[1] - t.speed[0]) * q * q) * pace, off = fast * (0.45 + p.random() * 0.6), x = Math.cos(w) * fast * 0.75, y = Math.sin(w) * fast * 0.75; place();
      for (let i = 0; i < 3; i++) v[i] = out[i] * off + a[i] * x + c[i] * y;
      // A wall lets go of its pieces with a small jump, or they would only slide down it.
      if (own !== 1) v[1] += (0.25 + p.random() * 0.75) * pace; else if (flat) v[1] = 0;
      this.clear(t.kind, v, s, cell, own);
    };
    if (near <= FINE) {
      for (const t of r.throws) for (let i = some(t.n * heavy); i > 0; i--) { aim(t); p.emit(t.kind, s[0], s[1], s[2], v[0], v[1], v[2], t.paints, light, this.between(t.size) * small, t.last * brief); }
      if (r.rest && brief === 1) for (let i = some(r.rest.n); i > 0; i--) { aim(r.rest); this.leave(r.rest, s[0], s[1], s[2], v, light, this.between(r.rest.size) * small); }
      if (r.hot && here !== 2 && held && STRIKES.test(held) && p.random() < r.hot) for (let i = p.random() < 0.4 ? 2 : 1; i > 0; i--) { place(); for (let k = 0; k < 3; k++) v[k] = out[k] * 1.6 + rand() * (k === own ? 0.8 : 1.6); this.clear("spark", v, s, cell, own); p.emit("spark", s[0], s[1], s[2], v[0], v[1], v[2], EMBER, light, 0.4, 0.42); }
    }
    if (here === 2) { if (blockDef(world!.get(...cell)).key === "water") for (let i = some(3); i > 0; i--) { place(); p.emit("bubble", s[0], s[1], s[2], out[0] * 0.5 + rand() * 0.3, 0.2, out[2] * 0.5 + rand() * 0.3, FOAM, light, 0.6, 0.4); } return; }
    if (!r.dust) return;
    // Powder: a puff in the bite that is gone at once, and a low ring that leaves the middle free and sinks along the wall. From far off only this is seen, and wider.
    const wide = Math.min(2.4, 1 + Math.max(0, near - 6) / 14), size = r.dust.size * (this.calm ? 0.8 : 1), n = some(r.dust.n * heavy), turn = p.random() * 6.283;
    p.emit("dust", at[0] + out[0] * 0.06, at[1] + out[1] * 0.06, at[2] + out[2] * 0.06, out[0] * 0.3, out[1] * 0.3 - (own === 1 ? 0 : 0.2), out[2] * 0.3, r.dust.paints, light, size * wide * 0.85, 0.34);
    for (let i = 0; i < n; i++) {
      const w = turn + ((i + p.random() * 0.6) / n) * 6.283, x = Math.cos(w), y = Math.sin(w), fast = (0.45 + p.random() * 0.6) * pace, d = 0.07 + p.random() * 0.05, off = (0.15 + p.random() * 0.3) * pace;
      for (let k = 0; k < 3; k++) { const along = a[k] * x + c[k] * y; s[k] = at[k] + out[k] * 0.05 + along * d; v[k] = out[k] * off + along * fast; } if (own !== 1) v[1] -= 0.35 * pace;
      this.clear("dust", v, s, cell, own);
      p.emit("dust", s[0], s[1], s[2], v[0], v[1], v[2], r.dust.paints, light, size * wide * (0.8 + p.random() * 0.5), 0.58);
    }
  }

  /** A block gives way. `quiet`: one of many, or nobody's work. `light`: of its brightest side. */
  crumble(x: number, y: number, z: number, b: BlockDef, quiet: boolean, light: THREE.Vector4, target: FrameView["target"]): void {
    const { p, v, last } = this, r = recipeOf(b), cell: V3 = [x, y, z], share = (this.calm ? 0.55 : 1) * (quiet ? 0.3 : 1), some = (n: number): number => this.some(n * share), pace = this.calm ? 0.6 : 1, small = p.share < 0.6 ? 1.2 : 1, rand = (): number => p.random() * 2 - 1;
    // When the last swing removes a block the old face can still be on
    // screen for a frame. Start a share of the fine pieces just in front
    // of that face. The heavier pieces still come out of the whole block.
    const contact = !quiet && target && target.x === x && target.y === y && target.z === z
      && target.face < 6 && target.point ? target : null;
    const normal = contact && SIDES[contact.face];
    const next: V3 | null = normal ? [x + normal[0], y + normal[1], z + normal[2]] : null;
    const point = contact?.point;
    const edge = next && point && this.groundAt(...next) === 0 ? [point.x, point.y, point.z] : null;
    // It comes toward the side that was struck: behind it there is rock.
    const toward = normal ?? (last && last.x === x && last.y === y && last.z === z && this.clock - last.t < 1.5 ? SIDES[last.side] : null), at: [number, number, number] = [0, 0, 0];
    const aim = (spread: number, kind: ParticleKind, front = false): void => {
      for (let i = 0; i < 3; i++) { const o = rand() * spread; at[i] = cell[i] + 0.5 + o; v[i] = (i === 1 ? 0.2 + p.random() * 1.5 : o * (1.4 + p.random() * 2) + rand() * 0.3) * pace; if (toward && i !== 1) v[i] += toward[i] * (0.3 + p.random() * 0.8) * pace; }
      if (front && edge && next && normal) {
        for (let i = 0; i < 3; i++) {
          if (normal[i]) {
            at[i] = cell[i] + 0.5 + normal[i] * 0.54;
            v[i] = normal[i] * (0.75 + p.random() * 1.2) * pace;
          } else {
            at[i] = cell[i] + Math.max(0.06, Math.min(0.94, edge[i] - cell[i] + rand() * 0.11));
          }
        }
        this.clear(kind, v, at, next, -1);
        return;
      }
      // Dust rolls out low.
      if (kind === "dust") { v[0] *= 1.3; v[1] *= 0.35; v[2] *= 1.3; }
      this.clear(kind, v, at, cell, -1);
    };
    for (const t of r.lump ? [r.lump, ...r.throws] : r.throws) { if (quiet && t.kind === "grain" && r.throws.length > 1) continue; for (let i = some(t === r.lump ? t.n : t.n * r.whole); i > 0; i--) { aim(0.36, t.kind, t !== r.lump && i % 3 === 1); p.emit(t.kind, at[0], at[1], at[2], v[0], v[1], v[2], t.paints, light, this.between(t.size) * small, t.last * 1.1); } }
    if (r.rest && !quiet) for (let i = some(r.rest.n * 2); i > 0; i--) { aim(0.34, r.rest.kind); this.leave(r.rest, at[0], at[1], at[2], v, light, this.between(r.rest.size) * small); }
    // Under water no dust hangs.
    if (this.groundAt(x, y + 1, z) === 2 || (toward && this.groundAt(x + toward[0], y + toward[1], z + toward[2]) === 2)) return;
    if (r.dust) for (let i = some(r.dust.n * 2); i > 0; i--) { aim(0.3, "dust", i % 3 === 1); p.emit("dust", at[0], at[1], at[2], v[0], v[1], v[2], r.dust.paints, light, r.dust.size * (1.3 + p.random() * 0.7), 0.72); }
  }
}
