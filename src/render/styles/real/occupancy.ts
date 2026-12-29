/**
 * The blocks around the camera as the light tracer sees them: a 128 m cube that wraps around as the player walks.
 * Bricks of 4 x 4 x 4 cells carry one bit a cell, so rays cross empty space four blocks at a time; a byte a cell
 * names the matter that was hit. Bricks of one chunk column lie together, which keeps uploads to a few small ranges.
 */
import { CHUNK, HEIGHT, makeState, stateVariant, type WorldView } from "../../../contract";
import { LAMP_LIGHT } from "../../../art/bible";
import { BLOCK, BLOCKS, blockDef, type BlockDef } from "../../../content/blocks";
import { linksAt } from "../../../world/shapes";
import { FACING_X, FACING_Z, V_DIMMED, V_HIGH, V_WALL, facingOf, isOpen, isUpper } from "../../../world/variants";
import { lampAt as flameAt } from "../../core/camps";
import { leafOf, meets, nameOf, shapesOf } from "./true-shapes";
import { linear } from "./tsl";

export const SPAN = 128;
const SIDE = SPAN / 4, LAYERS = HEIGHT / 4, CHUNKS = SPAN / CHUNK;
/** Chunks from the camera to the corner of the grid that light is kept in. */
const NEAR = 3.3;
export const BRICKS = SIDE * SIDE * LAYERS;

/**
 * How a block stands in the way of light. A WHOLE one fills its cell, and no light is kept inside. The others stop rays too but share the
 * cell with air: the lower or the upper half of it, or all of it as far as a ray can tell (stairs, a chest, a door that is shut).
 */
export const PASSES = 0, WHOLE = 1, LOW = 2, HIGH = 3, SHARED = 4;
const bodyOf = (b: BlockDef, state = makeState(b.id)): number => {
  // Lava lets no light through and is bright itself: rays end on its skin, not on the bed below it.
  if (b.key === "lava" || (b.id !== 0 && b.shape === "cube" && (b.bucket === "opaque" || b.family === "leaf"))) return WHOLE;
  if (b.shape === "half") return isUpper(state) ? HIGH : LOW;
  // Open it leaves the cell to the air, but for the leaf at its side: see `leaf` below.
  if (b.shape === "hatch") return isOpen(state) ? PASSES : stateVariant(state) & V_HIGH ? HIGH : LOW;
  if (b.shape === "bed") return LOW;
  return b.shape === "stair" || b.shape === "chest" || (b.shape === "door" && !isOpen(state)) ? SHARED : PASSES;
};

/**
 * One kind of matter a ray can tell apart. `state`: a block state that looks like it. `cold`: it gives no light, whatever its block says. `leaf`: the side of the cell that the leaf of a door or
 * of an open hatch stands on, as `facing` counts them, or -1. Every ray stops at such a leaf and at nothing else in its cell.
 */
export interface Matter { readonly block: number; readonly state: number; readonly body: number; readonly cold: boolean; readonly leaf: number }
const matterFrom = (state: number): Matter => {
  const b = blockDef(state), body = bodyOf(b, state);
  return { block: b.id, state, body, cold: b.shape === "cube" && body === WHOLE && Math.max(...b.glow) > 0 && (stateVariant(state) & V_DIMMED) !== 0, leaf: leafOf(state) };
};
/** The line in `MATTERS` for each block and each of its 64 variants. */
const LINES = new Uint8Array(BLOCKS.length * 64);
/**
 * First the blocks, under their own numbers. After them come those that a variant turns into something else: the slab in the upper half of its
 * cell, the furnace that has gone out, and stairs, gates and the leaves of doors and hatches for each way they can stand. All of them have to fit in a byte.
 */
export const MATTERS: readonly Matter[] = (() => {
  const all: Matter[] = BLOCKS.map((b) => matterFrom(makeState(b.id))), name = (m: Matter): string => `${m.body} ${m.cold} ${nameOf(m.state)}`;
  for (const b of BLOCKS) {
    const own = new Map<string, number>([[name(all[b.id]), b.id]]);
    for (let v = 0; v < 64; v++) {
      const m = matterFrom(makeState(b.id, v)), key = name(m); let line = own.get(key);
      if (line === undefined) { line = all.length; own.set(key, line); all.push(m); }
      LINES[b.id * 64 + v] = line;
    }
  }
  return all;
})();
const BODY = Uint8Array.from(MATTERS, (m) => m.body), LEAF_AT = Int8Array.from(MATTERS, (m) => m.leaf);
/** The boxes of all that has a shape of its own, for the rays of lamps: see true-shapes.ts. */
export const SHAPES = shapesOf(MATTERS.map((m) => m.state));
/** 1 for matter that some ray may stop at. That is more than what has a `body`: soft light passes a fence, a wall and a gate as if they were air, and the light of a lamp does not. */
const STANDS = Uint8Array.from(MATTERS, (m, i) => (m.body !== PASSES || SHAPES.first[i] >= 0 ? 1 : 0));
/** What keeps the open sky from whatever lies below it. Crowns let it through, and a door is no roof. */
const ROOF = Uint8Array.from(MATTERS, (m) => (m.body !== PASSES && BLOCKS[m.block].family !== "leaf" && BLOCKS[m.block].shape !== "door" ? 1 : 0));
/**
 * Full blocks with a fire inside and one open side: how high the middle of the opening lies, and how strong its light is straight ahead, against a bare flame of the same level. Coals
 * glow low behind a grate, and a carved rind keeps most of its candle to itself. The face of a gourd counts a little over its middle: a slab before it hides the grin and not the eyes.
 */
const OPENINGS = new Map<number, readonly [high: number, share: number]>([[BLOCK.furnace, [0.3, 0.25]], [BLOCK.jack_o_lantern, [0.55, 0.3]]]);
/** Whether a block sends its light out of one side only. It is followed as a lamp there, and its walls are as dark as any other. */
export const opens = (id: number): boolean => OPENINGS.has(id);
/** 1 where matter that fills its cell shines by itself, on all sides. */
const SHINES = Uint8Array.from(MATTERS, (m) => (m.body === WHOLE && !m.cold && !opens(m.block) && BLOCKS[m.block].shape === "cube" && Math.max(...BLOCKS[m.block].glow) > 0 ? 1 : 0));
/** 1 for ice and glass that fill their cell. Rays pass through them, but they have a surface, and light falls on it. */
const CLEAR = Uint8Array.from(MATTERS, (m) => (BLOCKS[m.block].shape === "cube" && BLOCKS[m.block].bucket === "glass" ? 1 : 0));
/** 1 for matter that rays pass through and that has a surface of its own: what lies against it is no open air. */
const FILLED = Uint8Array.from(MATTERS, (m, i) => (CLEAR[i] || BLOCKS[m.block].shape === "liquid" ? 1 : 0));
/** 1 where a block is a small lamp, traced on its own. */
const LAMP = Uint8Array.from(BLOCKS, (b) => (opens(b.id) || (bodyOf(b) !== WHOLE && Math.max(...b.glow) >= 3 && b.shape !== "liquid") ? 1 : 0));

/** The line in `MATTERS` that stands for a block state. */
export const matterOf = (state: number): number => LINES[(state & 0x3ff) * 64 + stateVariant(state)];
/** How a block state stands in the way of soft light. */
export const bodyIn = (state: number): number => BODY[matterOf(state)];

/** A lamp that burns. One that was put out keeps its body, but light must not know it. */
const burns = (state: number): boolean => LAMP[state & 0x3ff] === 1 && (stateVariant(state) & V_DIMMED) === 0;

/**
 * Frames a new lamp waits for the mesh it stands in. The world knows a block at once and its mesh comes a moment later, and light on the boards
 * without a lamp looks wrong. Where no word of the mesh comes the lamp burns after that all the same.
 */
export const LAMP_WAITS = 6;
/**
 * Metres from the eye within which lamps are followed. One in the corner of the grid lights what is shown there from so far, and it is as far as the blocks are sure to be
 * known. Whoever uses the list fades them out before that: see `strength` in bounce.ts.
 */
export const LAMP_SIGHT = 56;

export const brickAt = (x: number, y: number, z: number): number => ((((z & (SPAN - 1)) >> 2) * SIDE + ((x & (SPAN - 1)) >> 2)) * LAYERS) + (y >> 2);
const columnAt = (x: number, z: number): number => (z & (SPAN - 1)) * SPAN + (x & (SPAN - 1));
export const bitAt = (x: number, y: number, z: number): number => (x & 3) | ((z & 3) << 2) | ((y & 3) << 4);

/** `foot`: squared slope of the shade beneath it, 0 where it shines to all sides. Below 0 it is an opening and shines out of one side: minus one more than its `facing`. See `pastFoot`. */
export interface Lamp { x: number; y: number; z: number; r: number; g: number; b: number; state: number; foot: number }
export interface Range { start: number; count: number }

export class Occupancy {
  /** Two words a brick, with a bit for each cell where some ray may stop. Behind them a byte a column: the lowest height there with nothing but air and leaves above it. */
  readonly masks = new Uint32Array(BRICKS * 2 + (SPAN * SPAN) / 4);
  /** Sixteen words a brick, a byte a cell. */
  readonly ids = new Uint32Array(BRICKS * 16);
  readonly origin = { x: 0, z: 0 };
  /** Bumps when lamps came or went. */
  lampVersion = 0;
  /** Told of every box of cells that was read or changed, by its first and its last cell. */
  changed: (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => void = () => undefined;
  private readonly bytes = new Uint8Array(this.ids.buffer);
  private readonly roofs = new Uint8Array(this.masks.buffer, BRICKS * 8);
  private roofsMoved = true;
  private readonly held = new Array<string>(CHUNKS * CHUNKS).fill("");
  /** Lamps that burn, by chunk. */
  // Index a source by its owning cell. The centre of a flame can lie in another cell, or move within its own.
  private readonly lamps = new Map<string, Map<number, Lamp>>();
  /** A bit a cell, set where a lamp burns, so that one lit or put out in place is noticed. */
  private readonly lit = new Uint32Array(BRICKS * 2);
  /** The highest cell of each column that something is held in, or a little above it. */
  private readonly tops = new Uint8Array(SPAN * SPAN);
  private readonly dirty = new Set<number>();
  private queue: [number, number][] = [];
  /** Squares of ground that were rebuilt and are still to be compared: the column that is next, and how many are left. */
  private hot: { x: number; z: number; size: number; next: number; left: number }[] = [];
  /** New lamps whose mesh has not come yet, and how many frames each still waits. */
  private readonly coming = new Map<string, { x: number; y: number; z: number; left: number }>();
  /** Squares of ground whose mesh came in this frame or the one before: a lamp found there is on screen already. */
  private arrived: { x: number; z: number; size: number; left: number }[] = [];
  private scan = 0;
  private ready = false;
  private world: WorldView | null = null;

  /** True while all the ground around the camera is known, as far as the world has it. */
  get settled(): boolean { return this.ready; }

  /** Lets go of everything when this is another world: its places have the same names, but other blocks. True if so. */
  enter(world: WorldView): boolean {
    const old = this.world;
    if (old === world) return false;
    this.world = world;
    if (!old) return false;
    this.forget(); return true;
  }
  /** Lets go of everything, to read it again: after a pause nobody can tell what was built in the meantime. */
  forget(): void {
    this.held.fill(""); this.lamps.clear(); this.lampVersion++;
    this.masks.fill(0); this.ids.fill(0); this.lit.fill(0); this.tops.fill(0); this.roofsMoved = true;
    for (let b = 0; b < BRICKS; b++) this.dirty.add(b);
    this.queue = []; this.hot = []; this.arrived = []; this.coming.clear(); this.ready = false;
  }

  /** Follows the camera and loads what is missing, nearest first. `budget` is chunk columns for this call. */
  follow(world: WorldView, x: number, z: number, budget: number): void {
    this.enter(world);
    const cx = Math.round(x / CHUNK) - CHUNKS / 2, cz = Math.round(z / CHUNK) - CHUNKS / 2, moved = this.origin.x !== cx * CHUNK || this.origin.z !== cz * CHUNK;
    this.origin.x = cx * CHUNK; this.origin.z = cz * CHUNK;
    if (!this.queue.length || moved || this.scan % 16 === 0) {
      this.queue = [];
      for (let j = 0; j < CHUNKS; j++) for (let i = 0; i < CHUNKS; i++) {
        const a = cx + i, b = cz + j, key = `${a},${b}`, slot = this.slot(a, b);
        if (this.held[slot] === key) continue;
        // Forget what the wrapped window held here before, or its walls would stand in the wrong place.
        if (this.held[slot]) { this.lamps.delete(this.held[slot]); this.held[slot] = ""; this.wipe(a, b); this.lampVersion++; }
        if (world.isLoaded(a * CHUNK, b * CHUNK)) this.queue.push([a, b]);
      }
      const mx = x / CHUNK - 0.5, mz = z / CHUNK - 0.5;
      this.queue.sort((p, q) => Math.hypot(p[0] - mx, p[1] - mz) - Math.hypot(q[0] - mx, q[1] - mz));
    }
    this.scan++;
    for (let n = 0; n < budget && this.queue.length; n++) {
      const [a, b] = this.queue.shift()!;
      this.held[this.slot(a, b)] = `${a},${b}`; this.read(world, a, b);
    }
    // Nobody looks for light while land that is there still counts as air: it would come in through every wall that is missing.
    const next = this.queue[0];
    this.ready = this.held[this.slot(Math.floor(x / CHUNK), Math.floor(z / CHUNK))] !== "" && (!next || Math.hypot(next[0] + 0.5 - x / CHUNK, next[1] + 0.5 - z / CHUNK) > NEAR);
  }

  /** One changed cell. Returns true when light can tell the difference. */
  set(x: number, y: number, z: number, state: number): boolean {
    if (y < 0 || y >= HEIGHT || this.held[this.slot(Math.floor(x / CHUNK), Math.floor(z / CHUNK))] === "" || !this.differs(x, y, z, state)) return false;
    const matter = matterOf(state), stops = BODY[matter] !== PASSES, brick = brickAt(x, y, z), bit = bitAt(x, y, z), word = brick * 2 + (bit >> 5), flag = 1 << (bit & 31), column = columnAt(x, z);
    const was = this.bytes[brick * 64 + bit], stopped = BODY[was] !== PASSES, burnt = (this.lit[word] & flag) !== 0, burning = burns(state);
    // Ice and glass have a surface where they meet open air: it comes and goes with them, and with water that stands against them.
    const surface = CLEAR[was] !== CLEAR[matter] || (FILLED[was] !== FILLED[matter] && [-1, 1].some((d) => this.clear(x + d, y, z) || this.clear(x, y + d, z) || this.clear(x, y, z + d)));
    this.bytes[brick * 64 + bit] = matter; this.dirty.add(brick);
    if (matter && y > this.tops[column]) this.tops[column] = y;
    this.masks[word] = STANDS[matter] ? this.masks[word] | flag : this.masks[word] & ~flag;
    if (stops && ROOF[matter]) this.roof(column, Math.max(this.roofs[column], y + 1)); else if (this.roofs[column] === y + 1) this.roof(column, this.roofUnder(x, y, z));
    this.lit[word] = burning ? this.lit[word] | flag : this.lit[word] & ~flag;
    if (burning || burnt) {
      const key = this.held[this.slot(x >> 4, z >> 4)], list = this.lamps.get(key) ?? new Map<number, Lamp>();
      if (burning) list.set(brick * 64 + bit, lampAt(x, y, z, state));
      else list.delete(brick * 64 + bit);
      this.lamps.set(key, list); this.lampVersion++;
    }
    if (stops || stopped || surface) this.changed(x, y, z, x, y, z);
    return STANDS[matter] === 1 || STANDS[was] === 1 || burning || burnt;
  }
  private differs(x: number, y: number, z: number, state: number): boolean {
    const brick = brickAt(x, y, z), bit = bitAt(x, y, z), word = brick * 2 + (bit >> 5), flag = 1 << (bit & 31);
    const cell = brick * 64 + bit, burning = burns(state);
    return this.bytes[cell] !== matterOf(state) || ((this.masks[word] & flag) !== 0) !== (STANDS[matterOf(state)] === 1)
      || ((this.lit[word] & flag) !== 0) !== burning
      || (burning && this.lamps.get(this.held[this.slot(x >> 4, z >> 4)])?.get(cell)?.state !== state);
  }
  private roof(column: number, y: number): void { if (this.roofs[column] !== y) { this.roofs[column] = y; this.roofsMoved = true; } }
  private roofUnder(x: number, y: number, z: number): number { while (y > 0 && !(this.body(x, y - 1, z) && ROOF[this.matter(x, y - 1, z)])) y--; return y; }

  /** Whether the land of this column has been read. Until then its cells look like air, and nobody should believe them. */
  knows(x: number, z: number): boolean { return this.held[this.slot(x >> 4, z >> 4)] !== ""; }
  /** The block that stands in a cell. */
  idAt(x: number, y: number, z: number): number { return MATTERS[this.matter(x, y, z)].block; }
  private matter(x: number, y: number, z: number): number { return this.bytes[brickAt(x, y, z) * 64 + bitAt(x, y, z)]; }
  /** What stands in a cell, as a block state that looks like it. */
  private readonly stateAt = (x: number, y: number, z: number): number => MATTERS[this.matter(x, y, z)].state;
  /** How the cell stands in the way of soft light. Nothing does above and below the world. */
  body(x: number, y: number, z: number): number {
    if (y < 0 || y >= HEIGHT) return PASSES;
    const brick = brickAt(x, y, z), bit = bitAt(x, y, z);
    return (this.masks[brick * 2 + (bit >> 5)] >>> (bit & 31)) & 1 ? BODY[this.bytes[brick * 64 + bit]] : PASSES;
  }
  /** A door or vertical hatch occupies one side of its cell. Its jambs and sill are exposed on the other side. */
  hasLeaf(x: number, y: number, z: number): boolean { return y >= 0 && y < HEIGHT && LEAF_AT[this.matter(x, y, z)] >= 0; }
  /** Whether ice or glass fills the cell. */
  clear(x: number, y: number, z: number): boolean { return y >= 0 && y < HEIGHT && CLEAR[this.matter(x, y, z)] === 1; }
  /** Whether water, ice or glass fills it. */
  filled(x: number, y: number, z: number): boolean { return y >= 0 && y < HEIGHT && FILLED[this.matter(x, y, z)] === 1; }
  /** Whether a block that fills its cell gives light there. */
  shines(x: number, y: number, z: number): boolean { return y >= 0 && y < HEIGHT && SHINES[this.matter(x, y, z)] === 1; }
  /** Whether nothing but air and leaves stands above a point. */
  underSky(x: number, y: number, z: number): boolean { return y >= this.roofs[columnAt(Math.floor(x), Math.floor(z))]; }

  /**
   * Looks for blocks that changed. No event reaches a style, so the space the player can touch is compared often and
   * the rest a strip at a time.
   */
  findEdits(world: WorldView, x: number, y: number, z: number, frame: number, found: (x: number, y: number, z: number) => void): void {
    for (const [key, c] of this.coming) if (--c.left < 0) { this.compare(world, c.x, c.y, c.z, found, true); this.coming.delete(key); }
    this.arrived = this.arrived.filter((a) => --a.left >= 0);
    const R = 7, x0 = Math.floor(x), y0 = Math.floor(y), z0 = Math.floor(z);
    for (let j = -R + (frame & 1); j <= R; j += 2) for (let k = -R; k <= R; k++) for (let i = -R; i <= R; i++) this.compare(world, x0 + i, y0 + j, z0 + k, found);
    const strip = frame % (SPAN * 4), sx = this.origin.x + (strip % SPAN), part = strip >> 7, zs = this.origin.z + part * 32;
    // Ground that was just rebuilt goes first, or a lamp lit by a friend across the square would wait for its strip.
    // Half of the time is for the nearest square and half for all of them in turn, or somebody who never stops building would keep the others waiting. Each is read down to
    // the bottom: a mine far below may be what changed.
    if (this.hot.length) {
      const far = (h: { x: number; z: number; size: number }): number => Math.max(Math.abs(h.x + h.size / 2 - x), Math.abs(h.z + h.size / 2 - z)), near = this.hot.reduce((a, b) => (far(b) < far(a) ? b : a)), next = this.hot.shift()!; this.hot.push(next);
      for (let n = 0; n < 72; n++) {
        const square = (n % 2 === 0 && next.left > 0) || near.left <= 0 ? next : near; if (square.left <= 0) break;
        const hx = square.x + (square.next % square.size), hz = square.z + Math.floor(square.next / square.size); square.next = (square.next + 1) % (square.size * square.size); square.left--;
        if (!this.within(hx, hz) || !world.isLoaded(hx, hz)) continue;
        const top = Math.min(HEIGHT - 1, Math.max(world.top(hx, hz) + 2, this.tops[columnAt(hx, hz)]));
        for (let j = 0; j <= top; j++) this.compare(world, hx, j, hz, found, true);
      }
      this.hot = this.hot.filter((h) => h.left > 0);
    }
    for (let k = 0; k < 32; k++) {
      // What stood higher than the ground does now is gone, and has to go here too.
      if (!world.isLoaded(sx, zs + k)) continue;
      const top = world.top(sx, zs + k), column = columnAt(sx, zs + k), high = Math.max(top + 2, this.tops[column]);
      for (let j = Math.max(0, top - 24); j <= Math.min(HEIGHT - 1, high); j++) this.compare(world, sx, j, zs + k, found);
      this.tops[column] = top;
    }
  }
  /** The mesh of this square of ground was built anew, so something in it may have changed. */
  rebuilt(x: number, z: number, size: number): void {
    this.arrived.push({ x, z, size, left: 2 });
    for (const c of this.coming.values()) if (c.x >= x && c.z >= z && c.x < x + size && c.z < z + size) c.left = 0;
    // Land that is not known yet will be read whole. One that waits already goes on where it is and then all the way round, or steady building would hold it at its first rows.
    let known = false; for (let k = z; k < z + size; k += CHUNK) for (let i = x; i < x + size; i += CHUNK) known ||= this.within(i, k) && this.knows(i, k);
    if (!known) return;
    const waits = this.hot.find((h) => h.x === x && h.z === z && h.size === size);
    if (waits) waits.left = size * size; else this.hot.push({ x, z, size, next: 0, left: size * size });
  }
  private within(x: number, z: number): boolean { return x >= this.origin.x && z >= this.origin.z && x < this.origin.x + SPAN && z < this.origin.z + SPAN; }
  private compare(world: WorldView, x: number, y: number, z: number, found: (x: number, y: number, z: number) => void, shown = false): void {
    if (y < 0 || y >= HEIGHT || !this.within(x, z)) return;
    const s = world.get(x, y, z);
    if (!this.differs(x, y, z, s)) return;
    const brick = brickAt(x, y, z), bit = bitAt(x, y, z), burnt = ((this.lit[brick * 2 + (bit >> 5)] >>> (bit & 31)) & 1) === 1;
    if (!shown && !burnt && burns(s) && !this.arrived.some((a) => x >= a.x && z >= a.z && x < a.x + a.size && z < a.z + a.size)) {
      const key = `${x},${y},${z}`;
      if (!this.coming.has(key)) this.coming.set(key, { x, y, z, left: LAMP_WAITS });
      return;
    }
    if (this.set(x, y, z, s)) found(x, y, z);
  }

  /** The brightest lamps around a point. */
  nearestLamps(x: number, y: number, z: number, count: number): Lamp[] {
    const all: [number, Lamp][] = [];
    for (const list of this.lamps.values()) for (const l of list.values()) if (Math.hypot(l.x - x, l.y - y, l.z - z) < LAMP_SIGHT) all.push([rankOf(l, x, y, z), l]);
    return all.sort((a, b) => a[0] - b[0]).slice(0, count).map((e) => e[1]);
  }

  /** Brick runs that changed since the last call. */
  takeRanges(): Range[] {
    const list = [...this.dirty].sort((a, b) => a - b), out: Range[] = [];
    this.dirty.clear();
    for (const b of list) { const last = out[out.length - 1]; if (last && b - last.start - last.count < 24) last.count = b - last.start + 1; else out.push({ start: b, count: 1 }); }
    return out;
  }
  /** Whether the height of the land changed anywhere since the last call. */
  takeRoofs(): boolean { const moved = this.roofsMoved; this.roofsMoved = false; return moved; }

  private slot(cx: number, cz: number): number { return (cz & (CHUNKS - 1)) * CHUNKS + (cx & (CHUNKS - 1)); }
  private wipe(cx: number, cz: number): void {
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      const b = brickAt(cx * CHUNK + i * 4, 0, cz * CHUNK + j * 4);
      this.masks.fill(0, b * 2, (b + LAYERS) * 2); this.lit.fill(0, b * 2, (b + LAYERS) * 2); this.ids.fill(0, b * 16, (b + LAYERS) * 16);
      for (let k = 0; k < LAYERS; k++) this.dirty.add(b + k);
    }
    for (let z = 0; z < CHUNK; z++) for (let x = 0; x < CHUNK; x++) this.roof(columnAt(cx * CHUNK + x, cz * CHUNK + z), 0);
  }
  private read(world: WorldView, cx: number, cz: number): void {
    const x0 = cx * CHUNK, z0 = cz * CHUNK, lamps = new Map<number, Lamp>();
    this.wipe(cx, cz);
    for (let z = z0; z < z0 + CHUNK; z++) for (let x = x0; x < x0 + CHUNK; x++) {
      const column = columnAt(x, z); let roof = 0;
      for (let y = this.tops[column] = world.top(x, z); y >= 0; y--) {
        const state = world.get(x, y, z), id = state & 0x3ff;
        if (!id) continue;
        const brick = brickAt(x, y, z), bit = bitAt(x, y, z), matter = matterOf(state);
        this.bytes[brick * 64 + bit] = matter;
        if (STANDS[matter]) { this.masks[brick * 2 + (bit >> 5)] |= 1 << (bit & 31); if (!roof && ROOF[matter]) roof = y + 1; }
        // Not one or the other: a furnace stops light and burns.
        if (burns(state)) { this.lit[brick * 2 + (bit >> 5)] |= 1 << (bit & 31); lamps.set(brick * 64 + bit, lampAt(x, y, z, state)); }
      }
      this.roof(column, roof);
    }
    this.lamps.set(`${cx},${cz}`, lamps); if (lamps.size) this.lampVersion++;
    this.changed(x0, 0, z0, x0 + CHUNK - 1, HEIGHT - 1, z0 + CHUNK - 1);
  }

  /**
   * The shader's ray walk in plain code: the reference the tests check. The cell a ray starts in never stops it, but for what `meets` finds there, and crowns count as closed.
   * `tip`: for a ray that looks for a lamp, how far off its flame is. It meets everything in its true shape, and also on the last stretch behind `reach`, where whole blocks are not asked.
   * Returns metres to the first thing in the way, or null. A leaf or a true shape is told by the side where the ray came into its cell.
   */
  march(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, reach: number, tip = 0): { t: number; id: number; axis: number } | null {
    // Keep the traversal scalar. Every eye sample walks several bricks, and
    // allocating vectors for each crossing adds up to a great deal of garbage.
    const vx = Math.abs(dx) < 1e-5 ? 1e-5 : dx, vy = Math.abs(dy) < 1e-5 ? 1e-5 : dy, vz = Math.abs(dz) < 1e-5 ? 1e-5 : dz;
    const lamp = tip > 0, last = Math.max(reach, tip);
    let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz), t = 0, axis = -1;
    for (let n = 0; n < 96; n++) {
      if (t > last || y < 0 || y >= HEIGHT || !this.within(x, z)) return null;
      const b = brickAt(x, y, z), empty = this.masks[b * 2] === 0 && this.masks[b * 2 + 1] === 0;
      const size = empty ? 4 : 1, mask = -size, x0 = x & mask, y0 = y & mask, z0 = z & mask;
      const tx = (x0 + (vx > 0 ? size : 0) - ox) / vx;
      const ty = (y0 + (vy > 0 ? size : 0) - oy) / vy;
      const tz = (z0 + (vz > 0 ? size : 0) - oz) / vz;
      // Equal distances cross Z, then Y, then X, as in the shader.
      const next = tx < ty ? (tx < tz ? 0 : 2) : (ty < tz ? 1 : 2);
      const end = next === 0 ? tx : next === 1 ? ty : tz;
      const bit = bitAt(x, y, z);
      if (!empty && ((this.masks[b * 2 + (bit >> 5)] >>> (bit & 31)) & 1) === 1) {
        const matter = this.bytes[b * 64 + bit], id = MATTERS[matter].block, body = BODY[matter], leaf = LEAF_AT[matter];
        if (leaf >= 0 || (lamp && SHAPES.first[matter] >= 0)) {
          const links = SHAPES.turns[matter] ? linksAt(this.stateAt, x, y, z, MATTERS[matter].state) : 0;
          const near = meets(SHAPES.bodies[SHAPES.first[matter] + links], x, y, z, ox, oy, oz, vx, vy, vz, last, n === 0, lamp);
          if (near > 0) return n === 0 ? { t: near, id, axis: leaf === 0 || leaf === 1 ? 0 : 2 } : { t, id, axis };
        } else if (n > 0 && t <= reach && body !== PASSES) {
          // Half a cell is met from the side, or on its cut face.
          const way = body === LOW ? 1 : body === HIGH ? -1 : 0, cut = y + 0.5;
          if (way === 0 || (oy + vy * t - cut) * way < 0) return { t, id, axis };
          if ((oy + vy * end - cut) * way < 0 && (cut - oy) / vy <= reach) return { t: (cut - oy) / vy, id, axis: 1 };
        }
      }
      axis = next; t = end;
      if (empty) {
        x = Math.min(x0 + 3, Math.max(x0, Math.floor(ox + vx * t)));
        y = Math.min(y0 + 3, Math.max(y0, Math.floor(oy + vy * t)));
        z = Math.min(z0 + 3, Math.max(z0, Math.floor(oz + vz * t)));
      }
      if (axis === 0) x = vx > 0 ? x0 + size : x0 - 1;
      else if (axis === 1) y = vy > 0 ? y0 + size : y0 - 1;
      else z = vz > 0 ? z0 + size : z0 - 1;
    }
    return null;
  }
}

/** What a lamp counts for at a place, the lowest first: its distance in metres, and up to twelve less for a bright one. */
export const rankOf = (l: Lamp, x: number, y: number, z: number): number => Math.hypot(l.x - x, l.y - y, l.z - z) - Math.max(l.r, l.g, l.b) * 12;

const MADE = linear(LAMP_LIGHT);
export function lampAt(x: number, y: number, z: number, state: number): Lamp {
  const def = blockDef(state), [r, g, b] = def.glow, top = Math.max(r, g, b), way = def.key === "waylamp_lit", facing = facingOf(state);
  const flame = flameAt(x, y, z, state), inside = OPENINGS.get(def.id), k = (top / 15) ** 2.2 * (way ? 1.6 : inside?.[1] ?? 1);
  // Match the visible flame even on a wall. Only the tall Waylamp shines from above its own roof.
  const height = way ? y + 1.3 : flame?.y ?? y + (inside?.[0] ?? 0.45);
  // A torch on a wall leans, and its fire stands two sixteenths further out than the middle of its stick. The light of an opening starts a little before it: what lies in
  // the plane of the front, or behind that, gets none.
  const leans = def.key === "torch" && (stateVariant(state) & V_WALL) !== 0, out = leans ? 0.125 : inside ? 0.54 : 0;
  // Made lamps share one light. What grows has its own.
  // Warm ones look warmer beside moonlight than their numbers say. Cool lights, such as moonfern, stay as they are.
  const warm = Math.max(0, Math.min(1, (r - b) / r / 0.3)), tint = def.shape === "lamp" ? MADE : [(r / top) ** 0.8, (g / top) ** 0.8 * (1 - 0.14 * warm), (b / top) ** 0.8 * (1 - 0.42 * warm)];
  // A cone of shade under the flame. Width of the soft outer edge per metre down,
  // from a thin torch handle to the bowl of a brazier. Plants shine in every direction. So does a torch
  // on a wall: its stick leans back, and what little it shades is the wall behind it, not the floor.
  const slope = way ? 0.52 : def.key === "brazier" ? 1.18 : def.key === "campfire" ? 2.15
    : def.key === "lantern" ? 2.14 : def.key === "torch" && !leans ? 0.31 : 0;
  return {
    state, foot: inside ? -1 - facing : slope * slope, x: (flame?.x ?? x + 0.5) + FACING_X[facing] * out, y: height, z: (flame?.z ?? z + 0.5) + FACING_Z[facing] * out,
    r: tint[0] * k, g: tint[1] * k, b: tint[2] * k,
  };
}
