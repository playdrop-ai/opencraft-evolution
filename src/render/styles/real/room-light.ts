/**
 * Daylight under a roof where no light is followed on the graphics card (WebGL 2, phones).
 *
 * The flood fill knows how many steps it is to the sky, and not how much of the sky can be seen. Under a hole of three blocks a whole room counts as nearly open, and a roof of slabs is no roof to
 * it at all. So the blocks around the eye are kept here, one cell for each, and light is carried through them on the processor: for each of a few fixed directions once through all cells, each
 * taking what the three cells before it hand on. What reaches a wall goes back into the room in the colour of that wall with the next round. A cell never gives on more than it got, so no light is
 * made, and a room that is shut goes dark by itself.
 *
 * Only daylight is carried: sky, sun and moon. Lamps stay with the flood fill. In the open the flood fill is right about the sky as well, and nothing is changed there. Everything stands in the
 * grid of the world and always looks along the same directions, so a still place gives a still picture, whichever way one looks. No pass is drawn for it.
 *
 * Where light is followed until the quality is lowered in play, one of these stands by (`BounceVolume.stand`). It has no memory of its own until then, and pixels bind nothing more for it: it is read
 * through the place of the picture that it stands in for.
 */
import * as THREE from "three/webgpu";
import { HEIGHT, type Vec3, type WorldView } from "../../../contract";
import { BLOCK, BLOCKS } from "../../../content/blocks";
import { openSkyAt } from "./around";
import { LAND } from "./light";
import { HIGH, LOW, MATTERS, PASSES, SHARED, WHOLE, matterOf } from "./occupancy";
import type { Sky } from "./sky";
import { matterTable } from "./tracer";
import { If, abs, clamp, float, fract, max, min, select, smoothstep, step, texture3D, uniform, vec3, type N } from "./tsl";

/** Cells each way, directions for each eighth of the sphere (bands of height, and steps around in each), and directions a frame: while light is being found, while one walks, and to keep up with the sun. */
export const SIZES = {
  full: { x: 48, y: 28, z: 48, bands: 4, round: 3, haste: 4, walk: 2, calm: 1 },
  few: { x: 40, y: 24, z: 40, bands: 3, round: 2, haste: 2, walk: 1, calm: 1 },
} as const;
/** The grid moves in steps of so many cells, once the eye is so far from its middle: level, and up or down. */
const STEP = [4, 2] as const, SLACK = [3, 1.5] as const;
/** Metres over which it gives way to the flood fill toward its rim: level, and up or down. */
const FADE = [7, 3] as const;
/** Share of the sky that level ground sees, from which on a place is open and up to which it lies under a roof. The foot of a high wall sees one half. */
const OPEN = 0.55, SHUT = 0.3;
/** Share of light that finds its way through one block of leaves, as rays on the graphics card have it. */
const GAPS = 0.52;
/** What stands in for walls under a roof past the rim of the grid. */
const FAR_WALL = 0.2;
/**
 * How much a cell counts in the picture that shares its space with a slab, stairs or a door that is shut. Its light can be that of the other side, and the filter mixes neighbours: with this little
 * it is only heard where there is no one else.
 */
const HALF = 1 / 2048, ONE = THREE.DataUtils.toHalfFloat(1);
/** Rounds of light at full speed after something was built, and rounds before anything is shown in a new place. */
const HASTE = 6, FIRST = 3;
/** Cells each way from the eye that are asked for daylight, and the least of it that counts, as a share of the sky, before a frame carries a second round (`settle`). */
const NEAR = 10, DAYLIT = 2e-3;
/** Frames between two pictures while light changes, how fast they follow it for each second, and what counts as no change. */
const BEAT = 3, PACE = 7, STILL = 0.012;
/** Rows of the picture for each of the six sides: one more at both ends, so that the filter can go around. */
const rows = (y: number): number => y + 2;

const AIR = 0, FULL = 1, LEAVES = 5;
/** How each kind of matter stands in the way: 0 not at all, 1 to 4 as `bodyIn` has it, 5 for leaves. */
const KIND = Uint8Array.from(MATTERS, (m) => (m.body === PASSES ? AIR : m.body === WHOLE ? (BLOCKS[m.block].family === "leaf" ? LEAVES : FULL) : m.body));
/** What keeps the sky from all below it. A door is no roof. */
const ROOF = Uint8Array.from(MATTERS, (m, i) => (KIND[i] !== AIR && KIND[i] !== LEAVES && BLOCKS[m.block].shape !== "door" ? 1 : 0));
const SHARE = Float32Array.from({ length: 16 }, (_, level) => (level / 15) ** 1.6);
const AROUND = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const;

type P3 = readonly [number, number, number];
const ease = (a: number, b: number, v: number): number => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const luma = (c: THREE.Vector3): number => c.x * 0.2126 + c.y * 0.7152 + c.z * 0.0722;
const wrapped = (v: number, n: number): number => ((v % n) + n) % n;

interface Way {
  /** Toward where the light comes from, and four ways around it that stand for its patch of the sky. */
  readonly dir: P3; readonly near: readonly P3[];
  /** For each axis: the share of a cell's light that comes from the cell before it along that axis, and what light from there gives to a side that looks along it. */
  readonly mix: P3; readonly gain: P3;
}
/** Directions, the same in each eighth of the sphere. `gain` comes to pi for each side of a block, so even light from everywhere arrives whole. */
function waysOf(bands: number, round: number): Way[] {
  const at = (b: number, r: number): P3 => { const y = b / bands, a = (r / round) * (Math.PI / 2), l = Math.sqrt(1 - y * y); return [Math.cos(a) * l, y, Math.sin(a) * l]; };
  const first = Array.from({ length: bands * round }, (_, i) => { const row = Math.floor(i / round), b = row + 0.5, r = (i % round) + (row & 1 ? 0.68 : 0.32); return { dir: at(b, r), near: [at(b - 0.25, r - 0.25), at(b + 0.25, r - 0.25), at(b - 0.25, r + 0.25), at(b + 0.25, r + 0.25)] }; });
  const all = [0, 1, 2].map((axis) => first.reduce((s, w) => s + w.dir[axis], 0) * 4), out: Way[] = [];
  for (const w of first) for (let e = 0; e < 8; e++) {
    const turn = (v: P3): P3 => [e & 1 ? -v[0] : v[0], e & 2 ? -v[1] : v[1], e & 4 ? -v[2] : v[2]], sum = w.dir[0] + w.dir[1] + w.dir[2], [x, y, z] = w.dir;
    out.push({ dir: turn(w.dir), near: w.near.map(turn), mix: [x / sum, y / sum, z / sum], gain: [(x / all[0]) * Math.PI, (y / all[1]) * Math.PI, (z / all[2]) * Math.PI] });
  }
  return out;
}

export class RoomLight {
  /** 0 until the light of a place has been found, then 1. */
  readonly share = uniform(0);
  /** (Missing, as all that is kept for each cell, until one that stands by is needed: see `open`.) */
  picture!: THREE.Data3DTexture;
  /** What the last frame has cost: directions carried through the grid, cells of the world that were looked at, and whether a picture went to the graphics card. */
  sweeps = 0; looks = 0; sent = false;

  private readonly size: (typeof SIZES)["full" | "few"];
  private readonly nx: number; private readonly ny: number; private readonly nz: number; private readonly layer: number;
  private ways!: readonly Way[];
  private readonly eye = uniform(new THREE.Vector3());
  private table!: Float32Array;
  private half!: Uint16Array<ArrayBuffer>;

  // ---- One number for each cell. A cell of the world keeps its place while the grid moves over it. ----
  private matter!: Uint8Array; private level!: Uint8Array;
  /** A bit for each way a wall can look: +x, -x, +y, -y, +z, -z, set where light that goes that way starts at a wall instead of in the cell before. */
  private walls!: Uint8Array;
  /** 0 where no daylight can be: in rock, and where the flood fill knows of none. 1 in open air, which only hands light on, and 2 where it is kept as well: at walls, in leaves and under a roof. */
  private live!: Uint8Array;
  /** Light on its way through a cell along the direction at hand, and how much of it is the open sky itself. The share of the sun that gets there. */
  private beam!: Float32Array; private sunned!: Float32Array;
  /** Light arriving on each of the six sides: as this round finds it, as the last one did, and as shown. What a wall gives back of it, as radiance. */
  private sum!: Float32Array; private soft!: Float32Array; private shown!: Float32Array; private back!: Float32Array;
  /** What leaves scatter into their own cell. */
  private haze!: Float32Array;
  /** Share of the sky over level ground, in this round, in the last one and as shown. How far a place lies under a roof, as found and as shown. */
  private rising!: Float32Array; private up!: Float32Array; private toldUp!: Float32Array; private under!: Float32Array; private told!: Float32Array;
  /** For each column the height from which on nothing but leaves is over it. */
  private roofs!: Int16Array;

  private readonly origin = { x: 0, y: 0, z: 0 };
  /** Where a row, a line and a layer of the grid begin, counted from its corner. */
  private X!: Int32Array; private Y!: Int32Array; private Z!: Int32Array;
  private world: WorldView | null = null;
  private way = 0; private low = 1; private high = 1; private rounds = 0; private hurry = 0; private asleep = true; private moved = false;
  /** Of each side the part of all light from around it that this round has asked for already, and the same for the sky over level ground. */
  private readonly done = new Float64Array(6); private doneUp = 0;
  private strip = 0; private frame = 0; private beat = 0; private waits = 0;
  /** Cells whose light is not that of the flood fill, or was not a moment ago. */
  private active!: Int32Array; private count = 0; private unrest = false;
  /** Hollows, by their place in the world, that were just made and have no light from it yet. Frames for which more of the grid is looked through, for a change in one place can bring light to a whole room. */
  private readonly dug = new Set<number>(); private rush = 0;
  private readonly hour = { sun: new THREE.Vector3(), color: new THREE.Vector3(), up: new THREE.Vector3() };
  private readonly glow = [0, 0, 0]; private readonly wall = [0, 0, 0]; private readonly spare = [0, 0, 0];

  /**
   * `mean`: the colours of the blocks (looks.ts). `few`: a device with little time to spare. `lent`: the node of a three-dimensional picture that nobody needs while this light is shown. It is read
   * through that one then, and stands by until it is opened.
   */
  constructor(private readonly sky: Sky, private readonly mean: Float32Array, few: boolean, private readonly lent: N | null = null) {
    const { x, y, z } = (this.size = few ? SIZES.few : SIZES.full); this.nx = x; this.ny = y; this.nz = z; this.layer = x * z; if (!lent) this.open();
  }
  /** Makes room for all cells, once, and hands out the picture. */
  open(): THREE.Data3DTexture {
    if (this.picture) return this.picture;
    const { size, nx: x, ny: y, nz: z } = this, n = x * y * z, bytes = (): Uint8Array => new Uint8Array(n), numbers = (each: number): Float32Array => new Float32Array(n * each);
    this.ways = waysOf(size.bands, size.round); this.table = matterTable(this.mean);
    this.matter = bytes(); this.level = bytes(); this.walls = bytes(); this.live = bytes(); this.beam = numbers(4); this.sunned = numbers(1); this.sum = numbers(18); this.soft = numbers(18); this.shown = numbers(18); this.back = numbers(18); this.haze = numbers(3);
    this.rising = numbers(1); this.up = numbers(1); this.toldUp = numbers(1); this.under = numbers(1); this.told = numbers(1); this.active = new Int32Array(n); this.roofs = new Int16Array(x * z); this.X = new Int32Array(x); this.Y = new Int32Array(y); this.Z = new Int32Array(z);
    this.half = new Uint16Array(x * rows(y) * 6 * z * 4);
    const t = (this.picture = new THREE.Data3DTexture(this.half, x, rows(y) * 6, z)); t.name = "real-room"; t.format = THREE.RGBAFormat; t.type = THREE.HalfFloatType; t.magFilter = t.minFilter = THREE.LinearFilter;
    t.wrapS = t.wrapR = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true; return t;
  }

  // ---- Shader -----------------------------------------------------------------------------------------------------

  /** Metres from the eye at which its light is gone: short of the rim, of the filter, and of the farthest that the eye gets from the middle. */
  private reach(cells: number, way: 0 | 1): number { return cells / 2 - 1.5 - SLACK[way]; }
  /** Fades out before the grid may end. It counts from the eye itself, for the grid moves in steps, and light would jump with it. */
  private inside(p: N): N {
    const d = abs(p.sub(this.eye)).toVar(), wide = this.reach(this.nx, 0), high = this.reach(this.ny, 1);
    return min(smoothstep(wide, wide - FADE[0], max(d.x, d.z)), smoothstep(high, high - FADE[1], d.y)).mul(step(p.y, HEIGHT - 0.5)).mul(this.share);
  }

  /**
   * Daylight that arrives on a surface that looks `dir`. `p`: the middle of the open cell before it. `share`: how much of the word of the flood fill it replaces, 0 in the open and far off. `sky`: how
   * much of the sky is seen from there, in levels of the flood fill. Three reads, and none far off. While it only stands by, a pixel asks one question and is done.
   */
  at(p: N, dir: N): { light: N; share: N; sky: N } {
    const light = vec3(0).toVar(), share = float(0).toVar(), sky = float(0).toVar(), { lent, nx, ny, nz } = this, row = rows(ny);
    const read = (p: N, dir: N): void => {
      const near = this.inside(p).toVar();
      If(near.greaterThan(0), () => {
        const x = p.x.div(nx), z = p.z.div(nz), y = fract(p.y.div(ny)).mul(ny).add(1).toVar(), way = dir.mul(dir).toVar();
        const one = (look: N): N => { const at = vec3(x, float(look).mul(row).add(y).div(row * 6), z); return (lent ? lent.sample(at) : texture3D(this.picture, at)).level(0).toVar(); };
        // All three are filtered alike. So what the last numbers say of the cells around can be told apart: whether they are open, how far they lie under a roof, and how much sky they see.
        const a = one(select(dir.x.greaterThan(0), float(0), float(1))), b = one(select(dir.y.greaterThan(0), float(2), float(3))), c = one(select(dir.z.greaterThan(0), float(4), float(5))), some = max(b.w, 1e-7).toVar();
        light.assign(a.xyz.mul(way.x).add(b.xyz.mul(way.y)).add(c.xyz.mul(way.z)).div(some)); sky.assign(clamp(c.w.div(some), 0, 1));
        share.assign(near.mul(clamp(b.w.div(max(a.w, 1e-7)), 0, 1)).mul(smoothstep(HALF * 0.1, HALF * 0.5, a.w)));
      });
    };
    if (lent) If(this.share.greaterThan(0), () => { read(p.toVar(), dir.toVar()); }); else read(p, dir);
    return { light, share, sky };
  }

  // ---- The same in plain code -------------------------------------------------------------------------------------

  /** How much of the word of the flood fill is replaced in a cell. */
  private word(c: number, x: number, y: number, z: number): number {
    if (c < 0 || this.told[c] <= 0) return 0; const e = this.eye.value as THREE.Vector3, wide = this.reach(this.nx, 0), high = this.reach(this.ny, 1);
    return this.told[c] * (this.share.value as number) * Math.min(1 - ease(wide - FADE[0], wide, Math.max(Math.abs(x + 0.5 - e.x), Math.abs(z + 0.5 - e.z))), 1 - ease(high - FADE[1], high, Math.abs(y + 0.5 - e.y)));
  }
  /** How much of the sky is seen from a cell, in levels of the flood fill from 0 to 1. `was`: what that says itself. */
  seen(x: number, y: number, z: number, was: number): number { const c = this.find(x, y, z), k = this.word(c, x, y, z); return k > 0 ? was + (this.toldUp[c] ** 0.625 - was) * k : was; }
  /** Lays what is known over `out`, the daylight that the flood fill has for a side of a cell that looks along these numbers. */
  over(x: number, y: number, z: number, dx: number, dy: number, dz: number, out: Float32Array | number[]): void {
    const c = this.find(x, y, z), k = this.word(c, x, y, z); if (k <= 0) return;
    const { shown } = this, l = dx * dx + dy * dy + dz * dz, a = c * 18 + (dx > 0 ? 0 : 3), b = c * 18 + (dy > 0 ? 6 : 9), d = c * 18 + (dz > 0 ? 12 : 15);
    for (let i = 0; i < 3; i++) out[i] += ((dx * dx * shown[a + i] + dy * dy * shown[b + i] + dz * dz * shown[d + i]) / l - out[i]) * k;
  }
  /** What a ray from the eye meets, for `SkyAccess`: as `Occupancy.march`, but for true shapes. A ray that leaves the grid under a roof has met something as well. */
  march(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, reach: number): { t: number; id: number; axis: number } | null {
    const sx = dx < 0 ? -1 : 1, sy = dy < 0 ? -1 : 1, sz = dz < 0 ? -1 : 1, ix = 1 / Math.max(Math.abs(dx), 1e-9), iy = 1 / Math.max(Math.abs(dy), 1e-9), iz = 1 / Math.max(Math.abs(dz), 1e-9);
    let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz), tx = (dx < 0 ? ox - x : x + 1 - ox) * ix, ty = (dy < 0 ? oy - y : y + 1 - oy) * iy, tz = (dz < 0 ? oz - z : z + 1 - oz) * iz, roofed = false;
    for (;;) {
      let t: number, axis: number; if (tx < ty && tx < tz) { t = tx; axis = 0; tx += ix; x += sx; } else if (ty < tz) { t = ty; axis = 1; ty += iy; y += sy; } else { t = tz; axis = 2; tz += iz; z += sz; }
      if (t > reach) return null; const c = this.find(x, y, z); if (c < 0) return roofed ? { t, id: BLOCK.stone, axis } : null;
      const m = this.matter[c], kind = KIND[m]; roofed = y < this.roofs[c % this.layer]; if (kind === AIR) continue;
      // The free half of a slab lets it pass, unless it comes out through the slab itself.
      if (kind === LOW || kind === HIGH) { const way = kind === LOW ? 1 : -1, cut = y + 0.5; if ((oy + dy * t - cut) * way >= 0 && (oy + dy * Math.min(tx, ty, tz) - cut) * way >= 0) continue; }
      return { t, id: MATTERS[m].block, axis };
    }
  }

  // ---- Each frame -------------------------------------------------------------------------------------------------

  /** Lets go of everything. The flood fill has the word until there is light for the new place. */
  forget(): void { this.share.value = 0; this.world = null; this.asleep = true; this.count = 0; this.unrest = false; this.sweeps = this.looks = 0; this.sent = false; }
  dispose(): void { this.picture?.dispose(); }

  /**
   * Follows the eye. `cut`: the eye or the hour has jumped, and nothing known so far is true. Comes after the sky of this frame. `atOnce`: light of a new place is shown in this very frame, which
   * takes one frame longer than others. Else the flood fill has the word until all of it has been found bit by bit.
   */
  update(world: WorldView | null, eye: Vec3, dt: number, cut: boolean, atOnce = false): void {
    this.sweeps = this.looks = 0; this.sent = false; this.frame++;
    if (!world || !Number.isFinite(eye.x + eye.y + eye.z) || !world.isLoaded(Math.floor(eye.x), Math.floor(eye.z))) { if (this.world) this.forget(); return; }
    (this.eye.value as THREE.Vector3).set(eye.x, eye.y, eye.z);
    if (cut || world !== this.world || !this.follow(world, eye)) { this.enter(world, eye); if (atOnce) this.settle(eye); }
    this.compare(world, eye); this.watch();
    // (Where nothing lies under a roof all of it is only a search for one, and takes its time.)
    for (let n = this.hurry > 0 ? this.size.haste : this.moved && this.count > 0 ? this.size.walk : this.size.calm; n > 0 && !this.asleep; n--) this.sweep();
    if (this.rounds >= FIRST) this.share.value = Math.min(1, (this.share.value as number) + Math.max(dt, 0.016) * 2.5);
    this.waits += dt; if (++this.beat >= BEAT) { if (this.unrest) this.show(this.waits); this.beat = this.waits = 0; }
    if (this.sent) this.picture.needsUpdate = true;
  }

  // ---- The blocks -------------------------------------------------------------------------------------------------

  /** The place of a cell of the world, or -1 where the grid does not reach. */
  private find(x: number, y: number, z: number): number {
    const i = x - this.origin.x, j = y - this.origin.y, k = z - this.origin.z; return this.world && i >= 0 && j >= 0 && k >= 0 && i < this.nx && j < this.ny && k < this.nz ? this.X[i] + this.Y[j] + this.Z[k] : -1;
  }
  private place(x: number, y: number, z: number): void {
    const { origin: o, nx, ny, nz } = this; o.x = x; o.y = y; o.z = z;
    for (let i = 0; i < nx; i++) this.X[i] = wrapped(x + i, nx); for (let j = 0; j < ny; j++) this.Y[j] = wrapped(y + j, ny) * this.layer; for (let k = 0; k < nz; k++) this.Z[k] = wrapped(z + k, nz) * nx;
  }
  private corner(v: number, n: number, by: number): number { return Math.round(v / by) * by - n / 2; }

  /** Begins in a new place, in the dark: light that comes in is found within a round, and light that is not there would take many to go. */
  private enter(world: WorldView, eye: Vec3): void {
    const { nx, ny, nz } = this; this.world = world; this.place(this.corner(eye.x, nx, STEP[0]), this.corner(eye.y, ny, STEP[1]), this.corner(eye.z, nz, STEP[0]));
    this.dug.clear(); this.rush = 0; for (const all of [this.beam, this.sunned, this.sum, this.soft, this.shown, this.back, this.haze, this.rising, this.up, this.toldUp, this.under, this.told, this.done]) all.fill(0);
    this.live.fill(0); this.doneUp = 0; this.way = 0; this.rounds = 0; this.hurry = HASTE + FIRST; this.asleep = false; this.moved = true; this.count = 0; this.unrest = false; this.share.value = 0;
    this.read(world, 0, 0, 0, nx, ny, nz, false); this.join(0, 0, 0, nx, ny, nz); this.remember();
  }
  /**
   * Finds the light of a new place and shows it, all in one go. A round finds what comes from the sky and the sun, and that is all there is to know of a place that is dark. In a room with daylight
   * most of it comes from the walls, and it would begin half dark: there a second round is worth the time that it adds to this one frame. The rest comes in bit by bit, as it always does.
   */
  private settle(eye: Vec3): void {
    const round = (): void => { const { rounds } = this; while (this.rounds === rounds && !this.asleep) this.sweep(); };
    round(); if (this.daylit(Math.floor(eye.x), Math.floor(eye.y), Math.floor(eye.z))) round(); this.show(0); this.share.value = 1;
  }
  /** Whether a place lies under a roof and daylight comes in there: looks straight ahead in all six directions, as far as the next wall. */
  private daylit(x: number, y: number, z: number): boolean {
    const { under, soft, walls } = this, least = DAYLIT * luma(this.sky.up.value as THREE.Vector3);
    for (let side = 0; side < 6; side++) for (let n = 0, by = side & 1 ? 1 : -1, axis = side >> 1; n <= NEAR; n++) {
      const c = this.find(axis === 0 ? x + n * by : x, axis === 1 ? y + n * by : y, axis === 2 ? z + n * by : z); if (c < 0 || under[c] === 0) break;
      for (let q = c * 18; q < c * 18 + 18; q++) if (soft[q] > least) return true; if (walls[c] & (1 << side)) break;
    }
    return false;
  }
  /** Moves the grid with the eye. False if it has gone too far for that. */
  private follow(world: WorldView, eye: Vec3): boolean {
    const { origin: o, nx, ny, nz } = this, off = (v: number, at: number, n: number, slack: number, by: number): number => (Math.abs(v - at - n / 2) > slack ? this.corner(v, n, by) - at : 0);
    const dx = off(eye.x, o.x, nx, SLACK[0], STEP[0]), dy = off(eye.y, o.y, ny, SLACK[1], STEP[1]), dz = off(eye.z, o.z, nz, SLACK[0], STEP[0]); if (!dx && !dy && !dz) return true;
    if (Math.abs(dx) > nx / 3 || Math.abs(dy) > ny / 3 || Math.abs(dz) > nz / 3) return false;
    this.place(o.x + dx, o.y + dy, o.z + dz); this.moved = true; this.asleep = false;
    // A round that is under way ends in the layers of the world that it began with. Others would be judged by a part of it.
    if (dy && this.way > 0) { const to = (j: number): number => Math.min(ny - 2, Math.max(1, j - dy)); if (this.low > 1) this.low = to(this.low); if (this.high < ny - 2) this.high = to(this.high); }
    // The cells of the old rim were never lit, only looked at, so what is new begins one cell further in. Where two sides are new, each corner is read once.
    const ends = (d: number, n: number): P3 => (d > 0 ? [1, n - d - 1, n] : d < 0 ? [-1, 0, 1 - d] : [0, 0, 0]), rest = ([way, from, to]: P3, n: number): [number, number] => (way > 0 ? [0, from] : way < 0 ? [to, n] : [0, n]);
    const x = ends(dx, nx), y = ends(dy, ny), z = ends(dz, nz), [a, b] = rest(x, nx), [c, d] = rest(z, nz);
    if (dx) this.fresh(world, x[1], 0, 0, x[2], ny, nz); if (dz) this.fresh(world, a, 0, z[1], b, ny, z[2]); if (dy) this.fresh(world, a, y[1], c, b, y[2], d);
    return true;
  }
  /** Reads a box of cells that has come into the grid and gives it the light that the flood fill takes it for, until rounds have been there. */
  private fresh(world: WorldView, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    const { nx, ny, nz } = this; this.read(world, x0, y0, z0, x1, y1, z1, true); this.join(Math.max(0, x0 - 1), Math.max(0, y0 - 1), Math.max(0, z0 - 1), Math.min(nx, x1 + 1), Math.min(ny, y1 + 1), Math.min(nz, z1 + 1));
  }

  /** The height from which on nothing but leaves is over a column. */
  private roofOf(world: WorldView, x: number, z: number): number { let y = Math.min(HEIGHT - 1, world.top(x, z)); while (y >= 0) { const s = world.get(x, y, z); if (s && ROOF[matterOf(s)]) break; y--; } return y + 1; }

  /** `lit`: with a first guess of its light. */
  private read(world: WorldView, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, lit: boolean): void {
    const { origin: o, X, Y, Z, matter, level } = this, sides = AROUND.map(([x, y, z]) => { const out = [0, 0, 0]; openSkyAt(this.sky, x, y, z, out); return out; });
    for (let k = z0; k < z1; k++) for (let i = x0; i < x1; i++) {
      const x = o.x + i, z = o.z + k, column = X[i] + Z[k], loaded = world.isLoaded(x, z), top = loaded ? world.top(x, z) : -1, roof = (this.roofs[column] = loaded ? this.roofOf(world, x, z) : 0);
      for (let j = y0; j < y1; j++) {
        const y = o.y + j, c = column + Y[j], state = loaded && y >= 0 && y <= top ? world.get(x, y, z) : 0, m = state ? matterOf(state) : 0;
        // (Land that has not come yet counts as open.)
        matter[c] = m; level[c] = !loaded || y >= HEIGHT ? 15 : y < 0 ? 0 : world.light(x, y, z) >> 12; this.live[c] = 0;
        if (lit) {
          const share = KIND[m] === FULL ? 0 : SHARE[level[c]], open = y >= roof ? 1 : 0, at = c * 18; this.beam.fill(0, c * 4, c * 4 + 4); this.sunned[c] = open; this.up[c] = this.toldUp[c] = share > 0 ? open : 0; this.rising[c] = this.up[c] * this.doneUp; this.told[c] = this.under[c] = 0;
          if (share > 0) for (let s = 0; s < 6; s++) for (let n = 0; n < 3; n++) { const v = sides[s][n] * share, q = at + s * 3 + n; this.soft[q] = this.shown[q] = v; this.sum[q] = v * this.done[s]; }
          else { this.soft.fill(0, at, at + 18); this.shown.fill(0, at, at + 18); this.sum.fill(0, at, at + 18); }
        }
        this.write(c);
      }
    }
    this.looks += (x1 - x0) * (y1 - y0) * (z1 - z0); this.sent = true;
  }

  /** Finds the walls around the cells of a box, and what they give back. */
  private join(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void { for (let j = y0; j < y1; j++) for (let k = z0; k < z1; k++) for (let i = x0; i < x1; i++) this.wallsAt(i, j, k); }
  /** The matter of the wall that a side looks away from, or -1 where the next cell is open to this one. */
  private behind(i: number, j: number, k: number, c: number, side: number): number {
    const own = KIND[this.matter[c]]; if ((side === 2 && own === LOW) || (side === 3 && own === HIGH)) return this.matter[c];
    const by = side & 1 ? 1 : -1, x = side < 2 ? i + by : i, y = side === 2 || side === 3 ? j + by : j, z = side > 3 ? k + by : k; if (x < 0 || y < 0 || z < 0 || x >= this.nx || y >= this.ny || z >= this.nz) return -1;
    const m = this.matter[this.X[x] + this.Y[y] + this.Z[z]], kind = KIND[m]; return kind === FULL || kind === SHARED || (kind === LOW && side === 3) || (kind === HIGH && side === 2) ? m : -1;
  }
  private wallsAt(i: number, j: number, k: number): void {
    const { X, Y, Z, matter } = this, x = X[i], y = Y[j], z = Z[k], c = x + y + z, own = KIND[matter[c]], open = own !== FULL; let bits = 0;
    if (open) {
      // As `behind` has it, in the order of the sides. Most cells have air all around them.
      const a = i > 0 ? KIND[matter[X[i - 1] + y + z]] : AIR, b = i < this.nx - 1 ? KIND[matter[X[i + 1] + y + z]] : AIR, low = j > 0 ? KIND[matter[x + Y[j - 1] + z]] : AIR, high = j < this.ny - 1 ? KIND[matter[x + Y[j + 1] + z]] : AIR, d = k > 0 ? KIND[matter[x + y + Z[k - 1]]] : AIR, e = k < this.nz - 1 ? KIND[matter[x + y + Z[k + 1]]] : AIR;
      if (a | b | low | high | d | e | own) bits = (a === FULL || a === SHARED ? 1 : 0) | (b === FULL || b === SHARED ? 2 : 0) | (own === LOW || low === FULL || low === SHARED || low === HIGH ? 4 : 0) | (own === HIGH || high === FULL || high === SHARED || high === LOW ? 8 : 0) | (d === FULL || d === SHARED ? 16 : 0) | (e === FULL || e === SHARED ? 32 : 0);
    }
    this.walls[c] = bits; const live = open && this.level[c] > 0 ? 2 : 0; if (this.live[c] && !live) this.clear(c, open); this.live[c] = live; if (live && (bits || own === LEAVES)) this.reflect(i, j, k, c);
  }
  /** A cell that no daylight reaches any more. `open`: it goes dark as everything does. A block that was set has no light at once. */
  private clear(c: number, open: boolean): void {
    const at = c * 18; this.beam.fill(0, c * 4, c * 4 + 4); this.soft.fill(0, at, at + 18); this.sum.fill(0, at, at + 18); this.sunned[c] = this.up[c] = this.rising[c] = this.under[c] = 0;
    if (open) this.unrest = true; else { this.shown.fill(0, at, at + 18); this.told[c] = 0; }
  }

  /** What walls and leaves give back of the light that reached them in the last round. */
  private reflect(i: number, j: number, k: number, c: number): void {
    const { soft, back, table, haze } = this, L = this.sky.lightVector, power = this.sky.lightColor.value as THREE.Vector3, at = c * 18, bits = this.walls[c], lit = this.sunned[c];
    if (bits) for (let side = 0; side < 6; side++) {
      if (!(bits & (1 << side))) continue; const m = this.behind(i, j, k, c, side) * 24 + (side === 2 ? 8 : side === 3 ? 16 : 0), q = at + side * 3, slant = lit > 0 ? Math.max(0, (side < 2 ? L.x : side < 4 ? L.y : L.z) * (side & 1 ? -1 : 1)) * lit : 0;
      back[q] = (table[m] * (soft[q] + power.x * slant)) / Math.PI; back[q + 1] = (table[m + 1] * (soft[q + 1] + power.y * slant)) / Math.PI; back[q + 2] = (table[m + 2] * (soft[q + 2] + power.z * slant)) / Math.PI;
    }
    if (KIND[this.matter[c]] !== LEAVES) return; const m = this.matter[c] * 24;
    for (let n = 0; n < 3; n++) { let sum = 0; for (let side = 0; side < 6; side++) sum += soft[at + side * 3 + n]; haze[c * 3 + n] = ((1 - GAPS) * table[m + n] * (sum / 6 + power.getComponent(n) * lit * 0.25)) / Math.PI; }
  }

  /** No word of an edit reaches a style. So the space within reach is looked through in every other frame, and the rest a slice at a time. */
  private compare(world: WorldView, eye: Vec3): void {
    const { origin: o, nx, ny, nz } = this, R = 5, ex = Math.floor(eye.x), ey = Math.floor(eye.y), ez = Math.floor(eye.z);
    const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, by: number): void => {
      for (let z = Math.max(z0, o.z); z <= Math.min(z1, o.z + nz - 1); z++) for (let x = Math.max(x0, o.x); x <= Math.min(x1, o.x + nx - 1); x++) if (world.isLoaded(x, z)) for (let y = y0; y <= y1; y += by) if (y >= o.y && y >= 0 && y < o.y + ny && y < HEIGHT) this.changed(world, x, y, z);
    };
    box(ex - R, ey - R + (this.frame & 1), ez - R, ex + R, ey + R, ez + R, 2);
    for (let n = this.rush > 0 ? 3 : 1; n > 0; n--) { this.strip = (this.strip + 1) % nz; box(o.x, o.y, o.z + this.strip, o.x + nx - 1, o.y + ny - 1, o.z + this.strip, 1); } if (this.rush > 0) this.rush--;
  }
  private changed(world: WorldView, x: number, y: number, z: number): void {
    this.looks++; const c = this.find(x, y, z), s = world.get(x, y, z), m = s ? matterOf(s) : 0, was = this.matter[c], light = world.light(x, y, z) >> 12, i = x - this.origin.x, j = y - this.origin.y, k = z - this.origin.z;
    if (m === was && light === this.level[c]) return; this.level[c] = light; const key = ((x & 4095) * 4096 + (z & 4095)) * HEIGHT + y;
    if (m === was) {
      const lit = light > 0 && KIND[m] !== FULL; if (lit === this.live[c] > 0) return;
      // The world tells the light of a new hollow some frames after the hollow itself.
      if (lit) { if (this.dug.delete(key)) this.borrow(i, j, k, c); else this.dawn(c); }
      this.wallsAt(i, j, k); if (lit) { this.write(c); this.sent = true; } this.asleep = false; this.moved = true; return;
    }
    this.matter[c] = m; this.roofs[this.X[i] + this.Z[k]] = this.roofOf(world, x, z); this.dug.delete(key); this.rush = this.nz;
    // Where a block was taken, the new hollow begins with the light beside it, or it would be black for a moment.
    if (KIND[was] === FULL && KIND[m] !== FULL) { if (light > 0) this.borrow(i, j, k, c); else { if (this.dug.size > 256) this.dug.clear(); this.dug.add(key); } }
    this.wallsAt(i, j, k); for (const [e, f, g] of AROUND) if (i + e >= 0 && j + f >= 0 && k + g >= 0 && i + e < this.nx && j + f < this.ny && k + g < this.nz) this.wallsAt(i + e, j + f, k + g);
    this.write(c); this.sent = true; this.asleep = false; this.hurry = HASTE;
  }
  /** Daylight comes to a place that had none. It stays as dark as it was until a round has been there. The flood fill would have the word until then, and a room that is opened would flash. */
  private dawn(c: number): void {
    const { told, toldUp, under, shown } = this, was = told[c]; for (let q = c * 18; q < c * 18 + 18; q++) shown[q] *= was; toldUp[c] *= was; told[c] = under[c] = 1; if (was === 0 && this.count < this.active.length) this.active[this.count++] = c;
  }
  private borrow(i: number, j: number, k: number, c: number): void {
    const near: number[] = [], { nx, ny, nz } = this; for (const [e, f, g] of AROUND) { const x = i + e, y = j + f, z = k + g; if (x < 1 || y < 1 || z < 1 || x > nx - 2 || y > ny - 2 || z > nz - 2) continue; const n = this.X[x] + this.Y[y] + this.Z[z]; if (this.live[n]) near.push(n); }
    if (!near.length) return this.dawn(c); const mean = (all: Float32Array, each = 1, q = 0): number => { let sum = 0; for (const n of near) sum += all[n * each + q]; return sum / near.length; };
    for (let q = 0; q < 18; q++) { this.soft[c * 18 + q] = mean(this.soft, 18, q); this.shown[c * 18 + q] = mean(this.shown, 18, q); this.sum[c * 18 + q] = this.soft[c * 18 + q] * this.done[Math.floor(q / 3)]; }
    this.up[c] = mean(this.up); this.rising[c] = this.up[c] * this.doneUp; this.toldUp[c] = mean(this.toldUp); this.under[c] = mean(this.under); this.told[c] = mean(this.told); if (this.told[c] > 0 && this.count < this.active.length) this.active[this.count++] = c;
  }

  // ---- The light --------------------------------------------------------------------------------------------------

  private remember(): void { const { hour, sky } = this; hour.sun.copy(sky.lightVector); hour.color.copy(sky.lightColor.value as THREE.Vector3); hour.up.copy(sky.up.value as THREE.Vector3); }
  /** The sun moves on. A round is due when that begins to show. */
  private watch(): void {
    const { hour, sky } = this, far = (a: THREE.Vector3, b: THREE.Vector3): boolean => a.distanceTo(b) > 0.02 * Math.max(a.length(), b.length());
    if (hour.sun.dot(sky.lightVector) < 0.99985 || far(hour.color, sky.lightColor.value as THREE.Vector3) || far(hour.up, sky.up.value as THREE.Vector3)) { this.remember(); this.asleep = false; }
  }

  /**
   * Before the first direction of a round: which layers have to be gone through, and where the sun falls. Above the last block all is sky, below the last hollow all is rock. False where there is
   * nothing in between, on bare level ground and deep below it: then no light has to be carried.
   */
  private begin(): boolean {
    const { ny, matter, live, Y, layer, origin: o } = this, every = (all: Uint8Array, j: number, value: number): boolean => { for (let c = Y[j]; c < Y[j] + layer; c++) if (all[c] !== value) return false; return true; };
    let high = ny - 2, low = 1, most = 0; for (const roof of this.roofs) if (roof > most) most = roof;
    if (most <= o.y + ny - 1) while (high > 2 && every(matter, high, 0) && every(matter, high + 1, 0)) high--;
    while (low <= high && every(live, low, 0) && every(live, low - 1, 0)) low++;
    this.low = low; this.high = high; if (low <= high) { this.shine(); return true; }
    this.finish(); this.rounds = Math.max(this.rounds, FIRST); this.asleep = true; this.hurry = 0; return false;
  }
  /** Goes over the cells of the rim that a direction comes in through. */
  private rim([x, y, z]: P3, each: (c: number, column: number, y: number) => void): void {
    const { nx, nz, X, Y, Z, low, high, origin: o } = this, one = (i: number, j: number, k: number): void => { const column = X[i] + Z[k]; each(column + Y[j], column, o.y + j); };
    for (let j = low - 1; j <= high + 1; j++) { for (let k = 0; k < nz; k++) one(x > 0 ? nx - 1 : 0, j, k); for (let i = 0; i < nx; i++) one(i, j, z > 0 ? nz - 1 : 0); }
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) one(i, y > 0 ? high + 1 : low - 1, k);
  }
  /** Light of the sun, as a share, from cell to cell. */
  private shine(): void {
    const { nx, nz, X, Y, Z, live, walls, sunned, matter, roofs, low, high } = this, { x, y, z } = this.sky.lightVector, all = Math.abs(x) + Math.abs(y) + Math.abs(z), a = Math.abs(x) / all, b = Math.abs(y) / all, d = Math.abs(z) / all, ix = x > 0 ? 1 : -1, iy = y > 0 ? 1 : -1, iz = z > 0 ? 1 : -1, bx = x > 0 ? 2 : 1, by = y > 0 ? 8 : 4, bz = z > 0 ? 32 : 16;
    this.rim([x, y, z], (c, column, at) => { sunned[c] = at >= roofs[column] ? 1 : 0; });
    for (let j = iy > 0 ? high : low; j >= low && j <= high; j -= iy) for (let k = iz > 0 ? nz - 2 : 1; k > 0 && k < nz - 1; k -= iz) for (let i = ix > 0 ? nx - 2 : 1; i > 0 && i < nx - 1; i -= ix) {
      const c = X[i] + Y[j] + Z[k], w = walls[c]; if (!live[c]) { sunned[c] = 0; continue; }
      const v = (w & bx ? 0 : sunned[X[i + ix] + Y[j] + Z[k]] * a) + (w & by ? 0 : sunned[X[i] + Y[j + iy] + Z[k]] * b) + (w & bz ? 0 : sunned[X[i] + Y[j] + Z[k + iz]] * d); sunned[c] = KIND[matter[c]] === LEAVES ? v * GAPS : v;
    }
  }

  /** Carries the light of the next direction through all cells, away from where it comes from. */
  private sweep(): void {
    if (this.way === 0 && !this.begin()) return;
    const way = this.ways[this.way], { nx, nz, X, Y, Z, beam, live, walls, matter, back, haze, sum, rising, level, roofs, glow, wall, spare, sky, low, high } = this, [x, y, z] = way.dir, [a, b, d] = way.mix, [ga, gb, gd] = way.gain, ground = sky.ground.value as THREE.Vector3, seen = y > 0 ? 1 : 0; this.sweeps++;
    // What comes in at the rim: the sky, or the land below it. Under a roof there is a wall somewhere behind, in the light of the last place that is known.
    glow[0] = glow[1] = glow[2] = 0; if (seen) for (const n of way.near) { sky.glowAt(n[0], n[1], n[2], spare); for (let c = 0; c < 3; c++) glow[c] += spare[c] / 4; } else for (let c = 0; c < 3; c++) glow[c] = (ground.getComponent(c) * LAND[c]) / Math.PI;
    openSkyAt(sky, -x, -y, -z, wall);
    this.rim(way.dir, (c, column, at) => { const q = c * 4; if (at >= roofs[column]) { beam[q] = glow[0]; beam[q + 1] = glow[1]; beam[q + 2] = glow[2]; beam[q + 3] = seen; } else { const share = (SHARE[level[c]] * FAR_WALL) / Math.PI; beam[q] = wall[0] * share; beam[q + 1] = wall[1] * share; beam[q + 2] = wall[2] * share; beam[q + 3] = 0; } });
    const ix = x > 0 ? 1 : -1, iy = y > 0 ? 1 : -1, iz = z > 0 ? 1 : -1, sx = x > 0 ? 1 : 0, sy = y > 0 ? 3 : 2, sz = z > 0 ? 5 : 4, bx = 1 << sx, by = 1 << sy, bz = 1 << sz, any = bx | by | bz, tx = x > 0 ? 0 : 3, ty = y > 0 ? 6 : 9, tz = z > 0 ? 12 : 15, gu = seen ? gb / Math.PI : 0;
    for (let j = iy > 0 ? high : low; j >= low && j <= high; j -= iy) for (let k = iz > 0 ? nz - 2 : 1; k > 0 && k < nz - 1; k -= iz) {
      const row = Y[j] + Z[k], rowY = Y[j + iy] + Z[k], rowZ = Y[j] + Z[k + iz];
      for (let i = ix > 0 ? nx - 2 : 1; i > 0 && i < nx - 1; i -= ix) {
        const at = X[i], c = row + at, kept = live[c]; if (kept === 0) continue;
        const w = walls[c]; let p = (row + X[i + ix]) * 4, q = (rowY + at) * 4, s = (rowZ + at) * 4, r: number, g: number, l: number, u: number;
        if ((w & any) === 0) { r = beam[p] * a + beam[q] * b + beam[s] * d; g = beam[p + 1] * a + beam[q + 1] * b + beam[s + 1] * d; l = beam[p + 2] * a + beam[q + 2] * b + beam[s + 2] * d; u = beam[p + 3] * a + beam[q + 3] * b + beam[s + 3] * d; }
        else {
          const home = c * 18; u = 0;
          if (w & bx) { p = home + sx * 3; r = back[p] * a; g = back[p + 1] * a; l = back[p + 2] * a; } else { r = beam[p] * a; g = beam[p + 1] * a; l = beam[p + 2] * a; u = beam[p + 3] * a; }
          if (w & by) { q = home + sy * 3; r += back[q] * b; g += back[q + 1] * b; l += back[q + 2] * b; } else { r += beam[q] * b; g += beam[q + 1] * b; l += beam[q + 2] * b; u += beam[q + 3] * b; }
          if (w & bz) { s = home + sz * 3; r += back[s] * d; g += back[s + 1] * d; l += back[s + 2] * d; } else { r += beam[s] * d; g += beam[s + 1] * d; l += beam[s + 2] * d; u += beam[s + 3] * d; }
        }
        // (Leaves keep light, and yet a wood is no room: the sky counts as seen through them.)
        if (KIND[matter[c]] === LEAVES) { const h = c * 3; r = r * GAPS + haze[h]; g = g * GAPS + haze[h + 1]; l = l * GAPS + haze[h + 2]; }
        const o = c * 4; beam[o] = r; beam[o + 1] = g; beam[o + 2] = l; beam[o + 3] = u; rising[c] += gu * u; if (kept === 1) continue; const e = c * 18;
        sum[e + tx] += ga * r; sum[e + tx + 1] += ga * g; sum[e + tx + 2] += ga * l; sum[e + ty] += gb * r; sum[e + ty + 1] += gb * g; sum[e + ty + 2] += gb * l; sum[e + tz] += gd * r; sum[e + tz + 1] += gd * g; sum[e + tz + 2] += gd * l;
      }
    }
    this.done[x > 0 ? 0 : 1] += ga / Math.PI; this.done[y > 0 ? 2 : 3] += gb / Math.PI; this.done[z > 0 ? 4 : 5] += gd / Math.PI; this.doneUp += gu;
    if (++this.way === this.ways.length) this.finish();
  }

  /** After the last direction: all light has been found once more, and the walls hand it on. */
  private finish(): void {
    const { nx, ny, nz, layer, X, Y, Z, live, walls, matter, sum, soft, rising, up, under, told, active, low, high } = this, least = 3e-4 * luma(this.sky.up.value as THREE.Vector3) + 1e-6; let most = 0, count = 0;
    // Layers that were left out hold open sky or nothing at all. The flood fill has the word there, also where a roof was until now. (Below, what has come to light since this round began waits for the next.)
    for (let j = 1; j < ny - 1; j++) if (j < low || j > high) {
      const from = Y[j], to = from + layer; sum.fill(0, from * 18, to * 18); rising.fill(0, from, to); for (let c = from; c < to; c++) if (told[c] > 0 || under[c] > 0) { if (j > high || !live[c]) { under[c] = 0; up[c] = live[c] ? 1 : 0; } active[count++] = c; }
    }
    for (let j = low; j <= high; j++) for (let k = 1; k < nz - 1; k++) for (let i = 1; i < nx - 1; i++) {
      const c = X[i] + Y[j] + Z[k]; if (!live[c]) { if (told[c] > 0) active[count++] = c; continue; } const at = c * 18, shut = 1 - ease(SHUT, OPEN, rising[c]);
      // What only handed light on until now has none of its own to show. It keeps some from the next round on.
      if (live[c] === 1) { up[c] = Math.min(1, rising[c]); rising[c] = 0; if (shut > 0) { live[c] = 2; most = 1; } continue; }
      if (shut === 0 && told[c] === 0 && !walls[c] && KIND[matter[c]] !== LEAVES) live[c] = 1;
      if (shut > 0) for (let q = at + 1; q < at + 18; q += 3) { const was = soft[q], now = sum[q], off = Math.abs(now - was) / (Math.max(now, was) + least); if (off > most) most = off; }
      for (let q = at; q < at + 18; q++) { soft[q] = sum[q]; sum[q] = 0; }
      up[c] = Math.min(1, rising[c]); rising[c] = 0; under[c] = shut; if (shut > 0 || told[c] > 0) active[count++] = c; this.reflect(i, j, k, c);
    }
    this.count = count; this.unrest = count > 0; this.way = 0; this.done.fill(0); this.doneUp = 0; this.rounds++; if (this.hurry > 0) this.hurry--; else { this.moved = most > 4 * STILL; if (most < STILL) this.asleep = true; }
  }

  // ---- The picture ------------------------------------------------------------------------------------------------

  /** Lets what is shown follow what was found, or a wall would change at a stroke with every round. */
  private show(dt: number): void {
    const { active, count, soft, shown, under, told, up, toldUp } = this, k = (this.share.value as number) > 0 ? 1 - Math.exp(-dt * PACE) : 1, least = 2e-4 * luma(this.sky.up.value as THREE.Vector3) + 1e-6; let calm = true;
    for (let n = 0; n < count; n++) {
      const c = active[n], at = c * 18; let off = Math.max(Math.abs(under[c] - told[c]), Math.abs(up[c] - toldUp[c])); for (let q = at; q < at + 18; q++) { const by = Math.abs(soft[q] - shown[q]) / (soft[q] + least * 100); if (by > off) off = by; }
      // Too little to be seen, and no reason to send the picture again.
      if (off < 0.002 && (under[c] > 0 || told[c] === 0)) continue;
      const by = off < 0.006 ? 1 : k; for (let q = at; q < at + 18; q++) shown[q] += (soft[q] - shown[q]) * by; told[c] += (under[c] - told[c]) * by; toldUp[c] += (up[c] - toldUp[c]) * by; if (by < 1) calm = false; this.write(c); this.sent = true;
    }
    if (calm) this.unrest = false;
  }
  /** Puts a cell into the picture, six sides one over the other. The rows at both ends of a side repeat those of the other end. */
  private write(c: number): void {
    const { nx, ny, layer, half, shown, told } = this, to = THREE.DataUtils.toHalfFloat, kind = KIND[this.matter[c]], x = c % nx, z = Math.floor((c % layer) / nx), y = Math.floor(c / layer), row = rows(ny), open = kind === FULL || kind === LEAVES ? 0 : kind === AIR ? 1 : HALF, k = open * told[c], twin = y === 0 ? ny * nx * 4 : y === ny - 1 ? -ny * nx * 4 : 0;
    const free = open === 1 ? ONE : open > 0 ? to(open) : 0, shut = k > 0 ? to(k) : 0, above = k > 0 ? to(k * this.toldUp[c] ** 0.625) : 0;
    for (let side = 0; side < 6; side++) {
      const from = c * 18 + side * 3, at = ((z * row * 6 + side * row + 1 + y) * nx + x) * 4; if (k > 0) { half[at] = to(Math.min(shown[from] * k, 60000)); half[at + 1] = to(Math.min(shown[from + 1] * k, 60000)); half[at + 2] = to(Math.min(shown[from + 2] * k, 60000)); } else half[at] = half[at + 1] = half[at + 2] = 0;
      half[at + 3] = side < 2 ? free : side < 4 ? shut : above; if (twin) for (let n = 0; n < 4; n++) half[at + twin + n] = half[at + n];
    }
  }
}
