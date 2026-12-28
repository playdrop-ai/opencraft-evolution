/**
 * The blocks around the camera as the light tracer sees them: a 128 m cube that wraps around as the player walks.
 * Bricks of 4 x 4 x 4 cells carry one bit a cell, so rays cross empty space four blocks at a time; a byte a cell
 * names the block that was hit. Bricks of one chunk column lie together, which keeps uploads to a few small ranges.
 */
import { CHUNK, HEIGHT, stateVariant, type WorldView } from "../../../contract";
import { LAMP_LIGHT } from "../../../art/bible";
import { BLOCKS, blockDef } from "../../../content/blocks";
import { V_DIMMED } from "../../../world/variants";
import { linear } from "./tsl";

export const SPAN = 128;
const SIDE = SPAN / 4, LAYERS = HEIGHT / 4, CHUNKS = SPAN / CHUNK;
export const BRICKS = SIDE * SIDE * LAYERS;

/** 1 where a block stops or filters light. */
const SOLID = new Uint8Array(1024);
/** 1 where a block is a small lamp, traced on its own. */
const LAMP = new Uint8Array(1024);
for (const b of BLOCKS) {
  SOLID[b.id] = b.id !== 0 && b.shape === "cube" && (b.bucket === "opaque" || b.family === "leaf") ? 1 : 0;
  LAMP[b.id] = !SOLID[b.id] && Math.max(...b.glow) >= 3 && b.shape !== "liquid" ? 1 : 0;
}

/** A lamp that burns. One that was put out keeps its body, but light must not know it. */
const burns = (state: number): boolean => LAMP[state & 0x3ff] === 1 && (stateVariant(state) & V_DIMMED) === 0;

/**
 * Frames a new lamp waits for the mesh it stands in. The world knows a block at once and its mesh comes a moment later, and light on the boards
 * without a lamp looks wrong. Where no word of the mesh comes the lamp burns after that all the same.
 */
export const LAMP_WAITS = 6;

export const brickAt = (x: number, y: number, z: number): number => ((((z & (SPAN - 1)) >> 2) * SIDE + ((x & (SPAN - 1)) >> 2)) * LAYERS) + (y >> 2);
const columnAt = (x: number, z: number): number => (z & (SPAN - 1)) * SPAN + (x & (SPAN - 1));
export const bitAt = (x: number, y: number, z: number): number => (x & 3) | ((z & 3) << 2) | ((y & 3) << 4);

export interface Lamp { x: number; y: number; z: number; r: number; g: number; b: number }
export interface Range { start: number; count: number }

export class Occupancy {
  /** Two words a brick. */
  readonly masks = new Uint32Array(BRICKS * 2);
  /** Sixteen words a brick, a byte a cell. */
  readonly ids = new Uint32Array(BRICKS * 16);
  readonly origin = { x: 0, z: 0 };
  /** Bumps when lamps came or went. */
  lampVersion = 0;
  private readonly bytes = new Uint8Array(this.ids.buffer);
  private readonly held = new Array<string>(CHUNKS * CHUNKS).fill("");
  /** Lamps that burn, by chunk. */
  private readonly lamps = new Map<string, Lamp[]>();
  /** A bit a cell, set where a lamp burns, so that one lit or put out in place is noticed. */
  private readonly lit = new Uint32Array(BRICKS * 2);
  /** The highest cell of each column that something is held in, or a little above it. */
  private readonly tops = new Uint8Array(SPAN * SPAN);
  private readonly dirty = new Set<number>();
  private queue: [number, number][] = [];
  /** Columns whose ground was rebuilt, still to be compared: x, z. */
  private hot: number[] = [];
  /** New lamps whose mesh has not come yet, and how many frames each still waits. */
  private readonly coming = new Map<string, { x: number; y: number; z: number; left: number }>();
  /** Squares of ground whose mesh came in this frame or the one before: a lamp found there is on screen already. */
  private arrived: { x: number; z: number; size: number; left: number }[] = [];
  private scan = 0;
  private ready = false;
  private world: WorldView | null = null;

  /** True once the ground close to the camera is known. */
  get settled(): boolean { return this.ready; }

  /** Lets go of everything when this is another world: its places have the same names, but other blocks. True if so. */
  enter(world: WorldView): boolean {
    const old = this.world;
    if (old === world) return false;
    this.world = world;
    if (!old) return false;
    this.held.fill(""); this.lamps.clear(); this.lampVersion++;
    this.masks.fill(0); this.ids.fill(0); this.lit.fill(0); this.tops.fill(0);
    for (let b = 0; b < BRICKS; b++) this.dirty.add(b);
    this.queue = []; this.hot = []; this.arrived = []; this.coming.clear(); this.ready = false;
    return true;
  }

  /** Follows the camera and loads what is missing, nearest first. `budget` is chunk columns for this call. */
  follow(world: WorldView, x: number, z: number, budget: number): void {
    this.enter(world);
    const cx = Math.round(x / CHUNK) - CHUNKS / 2, cz = Math.round(z / CHUNK) - CHUNKS / 2;
    this.origin.x = cx * CHUNK; this.origin.z = cz * CHUNK;
    if (!this.queue.length || this.scan % 16 === 0) {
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
      this.read(world, a, b); this.held[this.slot(a, b)] = `${a},${b}`;
    }
    this.ready = this.ready || this.held[this.slot(Math.floor(x / CHUNK), Math.floor(z / CHUNK))] !== "";
  }

  /** One changed cell. Returns true when light can tell the difference. */
  set(x: number, y: number, z: number, state: number): boolean {
    const id = state & 0x3ff, brick = brickAt(x, y, z), bit = bitAt(x, y, z), byte = brick * 64 + bit, was = this.bytes[byte];
    const word = brick * 2 + (bit >> 5), flag = 1 << (bit & 31), burnt = (this.lit[word] & flag) !== 0, burning = burns(state);
    if (y < 0 || y >= HEIGHT || (was === (id & 255) && burnt === burning) || this.held[this.slot(Math.floor(x / CHUNK), Math.floor(z / CHUNK))] === "") return false;
    this.bytes[byte] = id;
    if (id && y > this.tops[columnAt(x, z)]) this.tops[columnAt(x, z)] = y;
    this.masks[word] = SOLID[id] ? this.masks[word] | flag : this.masks[word] & ~flag;
    this.dirty.add(brick);
    this.lit[word] = burning ? this.lit[word] | flag : this.lit[word] & ~flag;
    if (burning || burnt) {
      const key = `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`, list = (this.lamps.get(key) ?? []).filter((l) => Math.floor(l.x) !== x || Math.floor(l.y) !== y || Math.floor(l.z) !== z);
      if (burning) list.push(lampAt(x, y, z, id));
      this.lamps.set(key, list); this.lampVersion++;
    }
    return SOLID[id] !== SOLID[was] || burning !== burnt || SOLID[id] === 1;
  }

  idAt(x: number, y: number, z: number): number { return this.bytes[brickAt(x, y, z) * 64 + bitAt(x, y, z)]; }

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
    for (let n = 0; n < 72 && this.hot.length; n++) {
      const hz = this.hot.pop()!, hx = this.hot.pop()!; if (!world.isLoaded(hx, hz)) continue;
      const top = Math.min(HEIGHT - 1, Math.max(world.top(hx, hz) + 2, this.tops[columnAt(hx, hz)]), y0 + 30);
      for (let j = Math.max(0, y0 - 30); j <= top; j++) this.compare(world, hx, j, hz, found, true);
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
    if (!this.ready || this.hot.length > size * size * 6) return;
    for (let k = 0; k < size; k++) for (let i = 0; i < size; i++) this.hot.push(x + i, z + k);
  }
  private compare(world: WorldView, x: number, y: number, z: number, found: (x: number, y: number, z: number) => void, shown = false): void {
    if (y < 0 || y >= HEIGHT || x < this.origin.x || z < this.origin.z || x >= this.origin.x + SPAN || z >= this.origin.z + SPAN) return;
    const s = world.get(x, y, z), brick = brickAt(x, y, z), bit = bitAt(x, y, z), burnt = ((this.lit[brick * 2 + (bit >> 5)] >>> (bit & 31)) & 1) === 1;
    if (!shown && !burnt && burns(s) && !this.arrived.some((a) => x >= a.x && z >= a.z && x < a.x + a.size && z < a.z + a.size)) {
      const key = `${x},${y},${z}`;
      if (!this.coming.has(key)) this.coming.set(key, { x, y, z, left: LAMP_WAITS });
      return;
    }
    if (((s & 255) !== this.bytes[brick * 64 + bit] || burns(s) !== burnt) && this.set(x, y, z, s)) found(x, y, z);
  }

  /** The brightest lamps around a point. */
  nearestLamps(x: number, y: number, z: number, count: number): Lamp[] {
    const all: [number, Lamp][] = [];
    for (const list of this.lamps.values()) for (const l of list) { const d = Math.hypot(l.x - x, l.y - y, l.z - z); if (d < 44) all.push([d - Math.max(l.r, l.g, l.b) * 12, l]); }
    return all.sort((a, b) => a[0] - b[0]).slice(0, count).map((e) => e[1]);
  }

  /** Brick runs that changed since the last call. */
  takeRanges(): Range[] {
    const list = [...this.dirty].sort((a, b) => a - b), out: Range[] = [];
    this.dirty.clear();
    for (const b of list) { const last = out[out.length - 1]; if (last && b - last.start - last.count < 24) last.count = b - last.start + 1; else out.push({ start: b, count: 1 }); }
    return out;
  }

  private slot(cx: number, cz: number): number { return (cz & (CHUNKS - 1)) * CHUNKS + (cx & (CHUNKS - 1)); }
  private wipe(cx: number, cz: number): void {
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      const b = brickAt(cx * CHUNK + i * 4, 0, cz * CHUNK + j * 4);
      this.masks.fill(0, b * 2, (b + LAYERS) * 2); this.lit.fill(0, b * 2, (b + LAYERS) * 2); this.ids.fill(0, b * 16, (b + LAYERS) * 16);
      for (let k = 0; k < LAYERS; k++) this.dirty.add(b + k);
    }
  }
  private read(world: WorldView, cx: number, cz: number): void {
    const x0 = cx * CHUNK, z0 = cz * CHUNK, lamps: Lamp[] = [];
    this.wipe(cx, cz);
    for (let z = z0; z < z0 + CHUNK; z++) for (let x = x0; x < x0 + CHUNK; x++) for (let y = this.tops[columnAt(x, z)] = world.top(x, z); y >= 0; y--) {
      const state = world.get(x, y, z), id = state & 0x3ff;
      if (!id) continue;
      const brick = brickAt(x, y, z), bit = bitAt(x, y, z);
      this.bytes[brick * 64 + bit] = id;
      if (SOLID[id]) this.masks[brick * 2 + (bit >> 5)] |= 1 << (bit & 31);
      else if (burns(state)) { this.lit[brick * 2 + (bit >> 5)] |= 1 << (bit & 31); lamps.push(lampAt(x, y, z, id)); }
    }
    this.lamps.set(`${cx},${cz}`, lamps); if (lamps.length) this.lampVersion++;
  }

  /** The shader's ray walk, in plain code: the reference the tests check. Returns metres to the first solid cell, or -1. */
  march(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, reach: number): { t: number; id: number; axis: number } | null {
    const o = [ox, oy, oz], d = [dx, dy, dz].map((v) => (Math.abs(v) < 1e-5 ? 1e-5 : v)), cell = o.map(Math.floor);
    let t = 0, axis = -1;
    for (let n = 0; n < 96; n++) {
      if (t > reach || cell[1] < 0 || cell[1] >= HEIGHT || cell[0] < this.origin.x || cell[2] < this.origin.z || cell[0] >= this.origin.x + SPAN || cell[2] >= this.origin.z + SPAN) return null;
      const b = brickAt(cell[0], cell[1], cell[2]), lo = this.masks[b * 2], hi = this.masks[b * 2 + 1], empty = lo === 0 && hi === 0;
      if (!empty) { const bit = bitAt(cell[0], cell[1], cell[2]); if (((bit < 32 ? lo : hi) >>> (bit & 31)) & 1) return { t, id: this.idAt(cell[0], cell[1], cell[2]), axis }; }
      const size = empty ? 4 : 1, base = cell.map((c) => (empty ? c & ~3 : c)), at = d.map((v, i) => (base[i] + (v > 0 ? size : 0) - o[i]) / v);
      axis = at[0] < at[1] ? (at[0] < at[2] ? 0 : 2) : at[1] < at[2] ? 1 : 2; t = at[axis];
      for (let i = 0; i < 3; i++) cell[i] = i === axis ? (d[i] > 0 ? base[i] + size : base[i] - 1) : Math.min(base[i] + size - 1, Math.max(base[i], Math.floor(o[i] + d[i] * t)));
    }
    return null;
  }
}

const MADE = linear(LAMP_LIGHT);
function lampAt(x: number, y: number, z: number, id: number): Lamp {
  const def = blockDef(id), [r, g, b] = def.glow, top = Math.max(r, g, b), k = (top / 15) ** 2.2 * (def.key === "waylamp_lit" ? 1.6 : 1), high = def.shape === "plant" ? 0.45 : def.shape === "torch" ? 0.6 : def.key === "waylamp_lit" ? 1.3 : 0.45; // the Waylamp is big: its light comes from above its roof, or its own foot would hide the ground
  // Made lamps share one light. What grows has its own.
  // Warm ones look warmer beside moonlight than their numbers say. Cool lights, such as moonfern, stay as they are.
  const warm = Math.max(0, Math.min(1, (r - b) / r / 0.3)), tint = def.shape === "lamp" ? MADE : [(r / top) ** 0.8, (g / top) ** 0.8 * (1 - 0.14 * warm), (b / top) ** 0.8 * (1 - 0.42 * warm)];
  return { x: x + 0.5, y: y + high, z: z + 0.5, r: tint[0] * k, g: tint[1] * k, b: tint[2] * k };
}
