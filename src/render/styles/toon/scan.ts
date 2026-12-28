/**
 * Looks at the world a little every frame and keeps four things up to date: where turf can grow leaves, how deep
 * open water is, which lamps deserve a halo, and which crystals stand over a glowing lake. The shared mesh carries none
 * of these.
 *
 * It re-reads tiles in a ring around the player instead of listening for edits, so digging, building, streaming and
 * network changes all show up the same way, within about a quarter of a second.
 */
import * as THREE from "three/webgpu";
import { CHUNK, stateId, type WorldView } from "../../../contract";
import { BLOCK, blockDef } from "../../../content/blocks";
import { brightPlaces, lampAt, type Lamp } from "../../core/camps";
import { WaterMap } from "../../core/water-map";

/** One clump of turf leaves: place, seed and light. */
export interface Tuft { x: number; y: number; z: number; seed: number; /** 1 for a block of tall grass, 0 for what grows by itself on a meadow. */ tall: number; sky: number; r: number; g: number; b: number }
/** A Waylamp, burning or not: middle of its cell, at the floor. */
export interface Crown { x: number; y: number; z: number; lit: boolean }
export type { Lamp };

/** A column of crystals over a lake: its middle, how far it reaches to the sides, its foot and head, and how many blocks it has. */
export interface Glint { kind: number; x: number; z: number; r: number; y0: number; y1: number; n: number }
/** How many of them a lake mirrors at once, and how high over the lake they are looked for. */
export const MIRRORED = 10;
const HIGH = 22, SEAMS = new Set<number>([BLOCK.glow_crystal, BLOCK.diamond_ore, BLOCK.umbrite_ore]);

/** Share of the noise that stays bare. The land has tufts of grass of its own, so the glaze between them stays calm. */
const THIN = 0.5;

const hash = (x: number, y: number, z: number): number => {
  let h = Math.imul(x, 0x27d4eb2f) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x1b873593);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
};
/** Smooth 2D noise, only used to gather tufts into drifts with bare glaze between them. */
function drift(x: number, z: number, size: number): number {
  const gx = x / size, gz = z / size, ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz;
  const s = (t: number) => t * t * (3 - 2 * t), a = hash(ix, 7, iz), b = hash(ix + 1, 7, iz), c = hash(ix, 7, iz + 1), d = hash(ix + 1, 7, iz + 1);
  return (a + (b - a) * s(fx)) * (1 - s(fz)) + (c + (d - c) * s(fx)) * s(fz);
}

interface Tile { tufts: Tuft[]; lamps: Lamp[]; crowns: Crown[]; glints: Glint[]; mark: number; seen: number }

export class WorldScan {
  readonly water: WaterMap;
  tufts: Tuft[] = [];
  lamps: Lamp[] = [];
  crowns: Crown[] = [];
  /** What a lake mirrors, ready for the shader: middle x and z, foot, head; and the block it is made of, then its half width. */
  readonly mirrored = { place: Array.from({ length: MIRRORED }, () => new THREE.Vector4(0, 0, -1e4, -1e4)), kind: Array.from({ length: MIRRORED }, () => new THREE.Vector4()) };
  /** Height of the surface of a glowing lake, by tile. */
  private readonly springs = new Map<string, number>();
  /** Goes up whenever `tufts`, `lamps` or `crowns` changed. */
  tuftVersion = 0; lampVersion = 0; crownVersion = 0;

  private readonly tiles = new Map<string, Tile>();
  private ring: Array<[number, number]> = [];
  private cursor = 0; private tick = 0;

  constructor(private leafRange: number, private readonly lampRange: number, private readonly waterRange: number, private density: number) {
    this.water = new WaterMap(waterRange, "toon-water-depth");
    const reach = Math.ceil(Math.max(waterRange, lampRange) / CHUNK);
    for (let z = -reach; z <= reach; z++) for (let x = -reach; x <= reach; x++) if (Math.hypot(x, z) <= reach + 0.5) this.ring.push([x, z]);
    this.ring.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
  }

  /** Another quality: tiles take it over as they come round, the nearest first. */
  tune(leafRange: number, density: number): void { this.leafRange = leafRange; this.density = density; this.cursor = 0; }

  /** `budgetMs` keeps this out of the way of the frame. `yaw` is where the player looks. */
  update(world: WorldView, x: number, z: number, budgetMs: number, yaw = 0): void {
    const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK), end = performance.now() + budgetMs;
    this.tick++;
    let changedTufts = false, changedLamps = false, changedCrowns = false;
    const visit = (dx: number, dz: number) => {
      const tx = cx + dx, tz = cz + dz, key = `${tx},${tz}`;
      if (!world.isLoaded(tx * CHUNK + 8, tz * CHUNK + 8)) return;
      const old = this.tiles.get(key), near = Math.hypot(dx, dz) * CHUNK;
      const next = this.read(world, tx, tz, near <= this.leafRange + CHUNK, near <= this.lampRange + CHUNK);
      if (!old || old.mark !== next.mark) { changedTufts ||= next.tufts.length + (old?.tufts.length ?? 0) > 0; changedLamps ||= next.lamps.length + (old?.lamps.length ?? 0) > 0; changedCrowns ||= next.crowns.length + (old?.crowns.length ?? 0) > 0; }
      this.tiles.set(key, next);
    };
    // The tile underfoot comes round often, because that is where the player digs and builds.
    if (this.tick % 5 === 0) for (const [dx, dz] of this.ring.slice(0, 5)) if (performance.now() < end) visit(dx, dz);
    do {
      const [dx, dz] = this.ring[this.cursor];
      this.cursor = (this.cursor + 1) % this.ring.length;
      visit(dx, dz);
    } while (performance.now() < end && this.cursor !== 0);
    if (this.cursor === 0) for (const [key, t] of this.tiles) if (this.tick - t.seen > 2000) { this.tiles.delete(key); changedTufts = changedLamps = changedCrowns = true; }

    if (changedTufts) { this.tufts = []; for (const t of this.tiles.values()) for (const u of t.tufts) this.tufts.push(u); this.tuftVersion++; }
    if (changedLamps) { this.lamps = []; for (const t of this.tiles.values()) for (const u of t.lamps) this.lamps.push(u); this.lampVersion++; }
    if (changedCrowns) { this.crowns = []; for (const t of this.tiles.values()) this.crowns.push(...t.crowns); this.crownVersion++; }
    if (this.tick % 10 === 1) this.pickMirrored(x, z, yaw);
    this.water.upload();
  }

  private read(world: WorldView, tx: number, tz: number, leaves: boolean, lights: boolean): Tile {
    const tile: Tile = { tufts: [], lamps: [], crowns: [], glints: [], mark: 17, seen: this.tick }, x0 = tx * CHUNK, z0 = tz * CHUNK;
    let lake = -1;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) lake = Math.max(lake, this.springs.get(`${tx + i},${tz + j}`) ?? -1);
    const note = (v: number) => { tile.mark = Math.imul(tile.mark ^ v, 0x01000193) >>> 0; };
    for (let z = z0; z < z0 + CHUNK; z++) for (let x = x0; x < x0 + CHUNK; x++) {
      const top = world.top(x, z);
      // The map holds one water per column. Under a roof that is the glowing lake, if there is one.
      this.water.column(world, x, z, lake > 0 && lake < top && blockDef(world.get(x, top, z)).shape !== "liquid" ? lake : top);
      const lamp = this.findWaylamp(world, x, z, top);
      if (lamp) { tile.crowns.push(lamp); note(((x << 12) ^ (z << 17) ^ (lamp.y << 24)) + (lamp.lit ? 7 : 3)); }
      if (!leaves) continue;
      // Look through a thin roof as well as leaves. Stop in deep solid terrain.
      let above = 0, solid = 0;
      for (let y = top, floor = Math.max(1, top - 26); y >= floor; y--) {
        const s = world.get(x, y, z), turf = s !== 0 && stateId(s) === BLOCK.grass_block;
        if (turf && above === 0) {
          const f = drift(x, z, 7) * 0.65 + drift(x + 90, z, 19) * 0.35, want = Math.max(0, (f - THIN) * 8) * this.density;
          for (let i = 0, n = Math.floor(want + hash(x, y, z)); i < Math.min(4, n); i++) {
            const l = world.light(x, y + 1, z), a = hash(x, y + 31 * i, z + 5), b = hash(x + 11, y + 31 * i, z);
            tile.tufts.push({ x: x + 0.12 + a * 0.76, y: y + 1, z: z + 0.12 + b * 0.76, seed: hash(z, y + i, x), tall: 0, sky: (l >> 12) / 15, r: ((l >> 8) & 15) / 15, g: ((l >> 4) & 15) / 15, b: (l & 15) / 15 });
            note(l ^ (x << 16) ^ (z << 20) ^ (y << 8) ^ i);
          }
          break;
        }
        // Tall grass is a block of its own. Near the eye it gets leaves instead of its card, see `cutoutMaterial`.
        if (s && stateId(s) === BLOCK.short_grass) {
          const l = world.light(x, y, z);
          for (let i = 0; i < 2; i++) tile.tufts.push({ x: x + 0.3 + i * 0.4 + (hash(x, y, z) - 0.5) * 0.3, y, z: z + 0.5 + (hash(z, y + i, x) - 0.5) * 0.55, seed: hash(z, y + i, x), tall: 1, sky: (l >> 12) / 15, r: ((l >> 8) & 15) / 15, g: ((l >> 4) & 15) / 15, b: (l & 15) / 15 });
          note(l ^ (x << 16) ^ (z << 20) ^ (y << 8) ^ 9);
        }
        above = s;
        solid = s && blockDef(s).bucket === "opaque" && blockDef(s).shape === "cube" ? solid + 1 : 0;
        if (solid >= 4) break;
      }
    }
    this.water.shore(x0, z0);
    if (lights) this.readLamps(world, x0, z0, tile, note);
    if (lights && lake > 0) this.readGlints(world, x0, z0, lake, tile);
    return tile;
  }

  /** Gathers crystals that stand free over the lake into columns. */
  private readGlints(world: WorldView, x0: number, z0: number, lake: number, tile: Tile): void {
    for (let z = z0; z < z0 + CHUNK; z++) for (let x = x0; x < x0 + CHUNK; x++) for (let y = lake; y <= lake + HIGH; y++) {
      const kind = stateId(world.get(x, y, z));
      if (!SEAMS.has(kind) || (world.get(x + 1, y, z) && world.get(x - 1, y, z) && world.get(x, y, z + 1) && world.get(x, y, z - 1))) continue;
      const g = tile.glints.find((o) => o.kind === kind && Math.hypot(o.x - x - 0.5, o.z - z - 0.5) < 2.4);
      if (!g) { tile.glints.push({ kind, x: x + 0.5, z: z + 0.5, r: 0.5, y0: y, y1: y + 1, n: 1 }); continue; }
      g.n++; g.y0 = Math.min(g.y0, y); g.y1 = Math.max(g.y1, y + 1);
      g.x += (x + 0.5 - g.x) / g.n; g.z += (z + 0.5 - g.z) / g.n; g.r = Math.max(g.r, Math.hypot(x + 0.5 - g.x, z + 0.5 - g.z) + 0.3);
    }
  }

  /** The columns that count most from here. A lake mirrors what stands ahead, so those come first, then the large ones and the near ones. */
  private pickMirrored(x: number, z: number, yaw: number): void {
    const ahead = (g: Glint) => (-(g.x - x) * Math.sin(yaw) - (g.z - z) * Math.cos(yaw)) / Math.max(0.1, Math.hypot(g.x - x, g.z - z));
    const worth = (g: Glint) => (Math.min(g.n, 14) / (10 + Math.hypot(g.x - x, g.z - z))) * (ahead(g) > 0.2 ? 1 : 0.05), all: Glint[] = [];
    for (const t of this.tiles.values()) for (const g of t.glints) if (g.n > 2) all.push(g);
    all.sort((a, b) => worth(b) - worth(a));
    for (let i = 0; i < MIRRORED; i++) {
      const g = all[i];
      if (g) { this.mirrored.place[i].set(g.x, g.z, g.y0, g.y1); this.mirrored.kind[i].set(g.kind, g.r, 0, 0); } else this.mirrored.place[i].set(0, 0, -1e4, -1e4);
    }
  }

  /** A Waylamp stands in the open, or under the crook of beams or stone that bends over it: look through one overhang. */
  private findWaylamp(world: WorldView, x: number, z: number, top: number): Crown | null {
    let y = top, s = world.get(x, y, z);
    if (blockDef(s).family === "rock" || blockDef(s).family === "wood") {
      while (s && top - y < 9) s = world.get(x, --y, z);
      if (s) return null;
      while (!s && top - y < 30 && y > 1) s = world.get(x, --y, z);
    }
    const id = stateId(s);
    return id === BLOCK.waylamp_dark || id === BLOCK.waylamp_lit ? { x: x + 0.5, y, z: z + 0.5, lit: id === BLOCK.waylamp_lit } : null;
  }

  private readLamps(world: WorldView, x0: number, z0: number, tile: Tile, note: (v: number) => void): void {
    const found = new Set<string>();
    let lake = -1;
    brightPlaces(world, x0, z0, (px, py, pz, s) => {
      if (stateId(s) === BLOCK.glowspring && py > lake) { lake = py; while (stateId(world.get(px, lake + 1, pz)) === BLOCK.glowspring) lake++; }
      const key = `${px},${py},${pz}`, lamp = found.has(key) ? null : lampAt(px, py, pz, s);
      if (!lamp) return;
      found.add(key); tile.lamps.push(lamp); note(s ^ (px << 12) ^ (pz << 17) ^ (py << 24));
    });
    const at = `${x0 / CHUNK},${z0 / CHUNK}`;
    if (lake > 0) this.springs.set(at, lake); else this.springs.delete(at);
  }

  dispose(): void { this.water.dispose(); this.tiles.clear(); }
}
