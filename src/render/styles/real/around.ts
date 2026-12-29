/**
 * What metal mirrors: the world around the eye, by direction. Metal has no colour but that of its surroundings. Mirrored as one even light they make chalk of it by day and clay in a cave.
 *
 * A few rays a frame are followed from the eye through the blocks, always along the same directions of the world, so nothing here knows which way the player looks and a still place
 * gives a still picture. What they find is blurred as steel of three grades of dullness blurs it, and kept behind the sky in its picture (sky.ts). No pass is drawn for it.
 *
 * A pixel already knows how much light reaches its place, from the volume or from the flood fill, but only from far and wide. So what is kept is no light. It is how many times more comes
 * from one direction than that light says: 1 all round in an even room. A dull metal keeps its brightness, one in the shade stays in the shade, and nothing here has to be as exact as
 * the light of the land.
 */
import * as THREE from "three/webgpu";
import { HEIGHT, stateId, type Vec3, type WorldView } from "../../../contract";
import { BLOCK, BLOCKS } from "../../../content/blocks";
import { SPRING_HUE, springShareAt } from "../../core/lamps";
import { SKY_WIDTH } from "./atmosphere";
import { EMBER, LAMP_POWER, LAMP_STAND_IN, LAND } from "./light";
import { PASSES, bodyIn, matterOf } from "./occupancy";
import { LAMP_CORE } from "./relight";
import type { RoomLight } from "./room-light";
import { SPARE_AT, TABLE_ROWS, type Sky } from "./sky";
import { matterTable } from "./tracer";
import { abs, clamp, dot, floor, float, max, mix, sqrt, step, texture, uniform, vec2, vec3, type N } from "./tsl";

/** Cells along one side of the square on which all directions lie, and rays for each cell. They take turns, so every cell hears of a change within one round. */
const SIDE = 16, CELLS = SIDE * SIDE, EACH = 4;
export const WAYS = CELLS * EACH;
/** Dullness of the metals that the surroundings are blurred for, in even steps, and cells along a square with its rim. The filter reads the rim where the square is folded. */
export const GRADES = [0.3, 0.5, 0.7] as const, TILE = SIDE + 2;
/** What one frame may cost: rays, and cells of the square to blur. The second line is for phones and low settings. */
export const BUDGET = { full: { rays: 64, cells: 32 }, few: { rays: 24, cells: 12 } } as const;
/** How far a ray looks, and how far the sun is looked for from where it ends, in metres. */
const REACH = 32, SUN_REACH = 20;
/** Bounds of what is kept: no side of a tool is a black hole, and a torch is no hole in the picture. How far one colour may leave the others. */
const LEAST = 0.3, MOST = 12, HUE = 2;
/** Lamps that are mirrored one by one where no pixel lights itself by them, and from how near. */
const FLAMES = 8, FLAME_SIGHT = 20;
/** How fast the picture follows, for each second. */
const HASTE = 9;
/** What a deep lake throws back of the light that enters it, and what stands in for walls too far off to be looked at. */
const WATER = [0.012, 0.035, 0.04], FAR_WALL = 0.2;
/** Without light that is followed, a place may be dark where bright land can be seen. This share of what the eye sees around it is laid under both sides of the comparison. */
const FILL = 0.25;
/**
 * How fast that follows which rock hands on to rock, for each second. It lies on whole walls, and a crystal far off is met by one ray or by two as the eye moves: any faster and the walls would
 * tremble with it.
 */
const CALM = 3;
/**
 * How much of what other rock hands on to it rock hands on again at most. Each wall on the way takes a round of rays, so with all that snow gives back a white room would glow on for ten seconds
 * after its lamp is gone.
 */
const AGAIN = 0.4;
/**
 * `HELD`: how many crystals are remembered that the eye can see and that light rock past the end of their flood fill. `NARROW`: square of the metres over which the light of one is spread, for the
 * flood fill knows what it does to all close around it.
 */
const HELD = 36, NARROW = 9;
/** Numbers kept for each of the six lights that stand for the rock around: colour, brightness, weight, place and spread. */
const PARTS = 9;
/** How much of a patch still stands before a surface that looks past its middle, against its mean square spread: as for a normal distribution, a third of it for each axis. */
const TURN = 2 / (3 * Math.PI);
/** A crystal that rays have met: the middle of its block, its light at one metre, the way its side looks that was met last, and the frame of that. */
interface Ember { readonly x: number; readonly y: number; readonly z: number; readonly light: readonly number[]; nx: number; ny: number; nz: number; met: number }

type Rgb = Float32Array | number[];
/** A flame as `PlacedLights` tells of it: its middle, and its light from 0 to 1. */
export interface Flame { readonly x: number; readonly y: number; readonly z: number; readonly r: number; readonly g: number; readonly b: number }
const luma = (c: ArrayLike<number>, i = 0): number => c[i] * 0.2126 + c[i + 1] * 0.7152 + c[i + 2] * 0.0722;
const clip = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
const ease = (a: number, b: number, v: number): number => { const t = clip((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** The direction at a place of the square, 0 to 1 each way: an octahedron, opened from below. Returns how much of the sphere a patch there covers, against its size on the square. */
function wayAt(u: number, v: number, out: Float32Array, at: number): number {
  const a = u * 2 - 1, b = v * 2 - 1, y = 1 - Math.abs(a) - Math.abs(b), x = y < 0 ? (1 - Math.abs(b)) * (a < 0 ? -1 : 1) : a, z = y < 0 ? (1 - Math.abs(a)) * (b < 0 ? -1 : 1) : b, l = Math.hypot(x, y, z);
  out[at] = x / l; out[at + 1] = y / l; out[at + 2] = z / l; return 4 / l ** 3;
}
/** The cell at a place that may lie one step outside. The square is folded at its rim: it goes on at the same edge, mirrored about the middle of it. */
function folded(i: number, j: number): number {
  if (i < 0 || i >= SIDE) { i = i < 0 ? 0 : SIDE - 1; j = SIDE - 1 - j; }
  if (j < 0 || j >= SIDE) { j = j < 0 ? 0 : SIDE - 1; i = SIDE - 1 - i; }
  return j * SIDE + i;
}

/** All that never changes: directions, how much of the sphere each cell covers, and what weighs how much in a blur. The same for every `Around`. */
interface Plan {
  /** Of the rays, four for each cell, and of the middles of the cells. */
  readonly ways: Float32Array; readonly middles: Float32Array;
  readonly wide: Float32Array;
  /** For each cell of a square with its rim, the cell it holds. */
  readonly rim: Uint16Array;
  /** How the light of each side of a cube is put together from the cells: +x, -x, +y, -y, +z, -z, as `BounceVolume` has them. */
  readonly sides: Float32Array;
  /** For each grade and each cell, the share of all cells in what metal mirrors there. */
  readonly lobes: Float32Array;
}
let plan: Plan | null = null;
function planned(): Plan {
  if (plan) return plan;
  const ways = new Float32Array(WAYS * 3), middles = new Float32Array(CELLS * 3), patch = new Float32Array(WAYS), wide = new Float32Array(CELLS), rim = new Uint16Array(TILE * TILE), sides = new Float32Array(6 * CELLS), lobes = new Float32Array(GRADES.length * CELLS * CELLS);
  for (let c = 0; c < CELLS; c++) {
    const i = c % SIDE, j = Math.floor(c / SIDE); wayAt((i + 0.5) / SIDE, (j + 0.5) / SIDE, middles, c * 3);
    for (let s = 0; s < EACH; s++) { const d = c * EACH + s; patch[d] = wayAt((i + 0.25 + (s & 1) * 0.5) / SIDE, (j + 0.25 + (s >> 1) * 0.5) / SIDE, ways, d * 3) / WAYS; wide[c] += patch[d]; }
  }
  for (let j = 0; j < TILE; j++) for (let i = 0; i < TILE; i++) rim[j * TILE + i] = folded(i - 1, j - 1);
  /** Makes a run of weights add up to 1. */
  const even = (all: Float32Array, at: number): void => { let sum = 0; for (let c = 0; c < CELLS; c++) sum += all[at + c]; for (let c = 0; c < CELLS; c++) all[at + c] /= sum; };
  for (let side = 0; side < 6; side++) {
    for (let d = 0; d < WAYS; d++) sides[side * CELLS + Math.floor(d / EACH)] += Math.max(0, ways[d * 3 + (side >> 1)] * (side & 1 ? -1 : 1)) * patch[d];
    even(sides, side * CELLS);
  }
  // Seen from straight ahead, as such blurs are made: GGX with the eye on the normal, and every direction weighed by how squarely it meets the metal.
  const a2 = GRADES.map((r) => r ** 4);
  for (let o = 0; o < CELLS; o++) {
    const x = middles[o * 3], y = middles[o * 3 + 1], z = middles[o * 3 + 2];
    for (let d = 0; d < WAYS; d++) {
      const cos = x * ways[d * 3] + y * ways[d * 3 + 1] + z * ways[d * 3 + 2]; if (cos <= 0) continue;
      for (let k = 0; k < a2.length; k++) lobes[(k * CELLS + o) * CELLS + (d >> 2)] += (cos * patch[d]) / (((1 + cos) / 2) * (a2[k] - 1) + 1) ** 2;
    }
    for (let k = 0; k < a2.length; k++) even(lobes, (k * CELLS + o) * CELLS);
  }
  return (plan = { ways, middles, wide, rim, sides, lobes });
}

/** `openSky` of light.ts in plain code. */
export function openSkyAt(sky: Sky, x: number, y: number, z: number, out: Rgb): void {
  const sun = sky.sunDir.value as THREE.Vector3, bx = sun.x + 1e-5, bz = sun.z + 1e-5, side = ((x * bx + y * 1e-5 + z * bz) / Math.hypot(bx, 1e-5, bz)) * 0.5 + 0.5, high = clip(y, 0, 1), open = clip(y + 1, 0, 1), low = clip((1 - y) / 2, 0, 1) * (1 - 0.35 * clip(-y, 0, 1));
  const up = sky.up.value as THREE.Vector3, toward = sky.toward.value as THREE.Vector3, away = sky.away.value as THREE.Vector3, ground = sky.ground.value as THREE.Vector3;
  for (let c = 0; c < 3; c++) { const from = away.getComponent(c), wall = from + (toward.getComponent(c) - from) * side; out[c] = (wall + (up.getComponent(c) - wall) * high) * open + ground.getComponent(c) * LAND[c] * low; }
}
/** `lampLight` of light.ts in plain code. */
export function lampLightAt(r: number, g: number, b: number, out: Rgb): void {
  const spring = springShareAt(r, g, b), most = Math.max(r, g, b), x = r + (SPRING_HUE[0] * most - r) * spring, y = g + (SPRING_HUE[1] * most - g) * spring, z = b + (SPRING_HUE[2] * most - b) * spring, top = Math.max(x, y, z, 1e-3);
  const E = EMBER, apart = x - y, flame = ease(E.warm[0], E.warm[1], apart / top) * ease(E.over[0], E.over[1], (x - z) / top), power = top ** 2.2 * LAMP_POWER;
  const warm = clip(((x - z) / top) * 2.6, 0, 1), violet = ease(0.45, 0.8, (z - y) / top), cool = ((1 - flame) * power) / (top + 0.45);
  const tint = (c: number, w: number, v: number): number => (1 + (w - 1) * warm) * (1 + (v - 1) * violet) * (1 + (SPRING_HUE[c] - 1) * spring * 0.6) * cool;
  out[0] = (x + 0.45) * tint(0, 1.05, 1.6); out[1] = (y + 0.45) * tint(1, 0.74, 0.9); out[2] = (z + 0.45) * tint(2, 0.38, 2.6);
  if (flame <= 0) return;
  // A warm lamp gets back the steps it has lost on the way.
  const whole = Math.max(top, E.full), lost = whole - top, bend = E.bends[0] + ease(E.lava[0], E.lava[1], apart) * E.bends[1] + (1 - ease(0, E.dry, y)) * E.bends[2], green = Math.min((y + lost) / whole, 1 - E.green), blue = Math.max(Math.min((z + lost) / whole, green - E.blue), 0.02), k = 1.05 * flame * power;
  out[0] += k; out[1] += green ** bend * k; out[2] += blue ** bend * k;
}

export class Around {
  /** 1 while the picture is that of this place, 0 while there is none. */
  readonly share = uniform(0);
  /** Without light that is followed: what lies under the light of the flood fill, as radiance. See `FILL`. */
  readonly fill = uniform(new THREE.Vector3());
  /**
   * The same for all other matter: the rock around the eye that hands light on, as six lights that stand where it is, by the way it lies: +x, -x, +y, -y, +z, -z. `at`: the middle of that light in the
   * world, and the mean square of how far it spreads about it. `light`: its strength, as irradiance at one metre, and its size as seen from the eye, in square metres over pi. See `handed`.
   */
  readonly relay = Array.from({ length: 6 }, () => ({ at: uniform(new THREE.Vector4(0, 0, 0, 1)), light: uniform(new THREE.Vector4()) }));
  /** What the last frame has cost: rays, those toward sun and lamps among them, and cells of the world they went through. */
  rays = 0; steps = 0;

  private readonly plan = planned();
  private readonly table: Float32Array;
  private readonly budget: { readonly rays: number; readonly cells: number };
  /** Light from each direction, as radiance: of every ray, the mean of each cell, and the same with the flames in it. */
  private readonly seen = new Float32Array(WAYS * 3); private readonly calm = new Float32Array(CELLS * 3); private readonly full = new Float32Array(CELLS * 3);
  private readonly cube = new Float32Array(18);
  /** For `handed`: where each ray ended and how many metres off, and what rock sends back there. That is `seen` with lamps as bright as pixels have them, and without crystals. */
  private readonly spot = new Float32Array(WAYS * 3); private readonly depth = new Float32Array(WAYS); private readonly rock = new Float32Array(WAYS * 3); private readonly send = [0, 0, 0];
  /** Of the six lights, `PARTS` sums each (see `lay`): of this frame, and as they are kept. In doubles, for places far out in the world are squared here. */
  private readonly sum = new Float64Array(6 * PARTS); private readonly kept = new Float64Array(6 * PARTS); private readonly near = [0, 0, 0];
  private readonly embers = new Map<number, Ember>(); private readonly post = new THREE.Vector3(); private frame = 0;
  /** How many times more light there is than far and wide, for each grade, cell and colour: as last worked out, and as shown. */
  private readonly goal = new Float32Array(GRADES.length * CELLS * 3).fill(1); private readonly shown = new Float32Array(GRADES.length * CELLS * 3).fill(1);
  private readonly hit = { t: 0, axis: 0, x: 0, y: 0, z: 0 };
  private readonly out = [0, 0, 0]; private readonly lobe = [0, 0, 0]; private readonly mean = [0, 0, 0]; private readonly lamp = [0, 0, 0]; private readonly mirrored = [0, 0, 0];
  private flames: { readonly of: Flame; readonly power: number }[] = [];
  private world: WorldView | null = null;
  private ray = 0; private cell = 0;

  /**
   * `mean`: the colours of the blocks (looks.ts). `plain`: no light is followed through the world on this device, and the picture is held against the flood fill
   * instead of the volume. `few`: a device with little time to spare. `room`: who knows better than the flood fill how much daylight there is under a roof. Pixels ask it as well.
   */
  constructor(private readonly sky: Sky, mean: Float32Array, private readonly plain: boolean, few: boolean, private readonly room: RoomLight | null = null) { this.table = matterTable(mean); this.budget = few ? BUDGET.few : BUDGET.full; }

  /** Lets go of the picture at once. What mirrored it mirrors the even light of its place until there is another. */
  forget(): void { this.share.value = 0; this.world = null; this.ray = this.cell = this.frame = 0; this.flames = []; this.embers.clear(); this.kept.fill(0); for (const { light } of this.relay) (light.value as THREE.Vector4).setScalar(0); }

  /**
   * Follows the eye. `level`: light at the eye as `lightAt` gives it. `cut`: the eye or the hour has jumped, and nothing known so far is true. `lamps`: only where pixels do not
   * light themselves by each lamp, or its shine would lie on the metal twice.
   */
  update(world: WorldView | null, eye: Vec3, level: { readonly x: number; readonly y: number; readonly z: number; readonly w: number }, dt: number, cut: boolean, lamps: readonly Flame[] = []): void {
    this.rays = this.steps = 0;
    if (cut || world !== this.world) this.forget();
    // Land that has not come yet looks like open air from inside, and a cave would mirror the day. A ray from a place that is no number would never end.
    if (!world || !Number.isFinite(eye.x + eye.y + eye.z) || !world.isLoaded(Math.floor(eye.x), Math.floor(eye.z))) { if (this.world) this.forget(); return; }
    const first = !this.world, { rays, cells } = this.budget, wet = this.liquid(world.get(Math.floor(eye.x), Math.floor(eye.y), Math.floor(eye.z))); this.world = world; this.post.set(eye.x, eye.y, eye.z);
    // One that was mined is dark at once.
    for (const [key, e] of this.embers) { const s = world.get(Math.floor(e.x), Math.floor(e.y), Math.floor(e.z)); if (!s || Math.max(...BLOCKS[stateId(s)].glow) <= 0) this.embers.delete(key); }
    if (first || this.ray % CELLS < rays) this.choose(world, eye, lamps);
    this.frame++; this.recall(world, eye);
    // A new place is looked at all round before it is shown. One ray speaks for its whole cell then, and the others follow.
    for (let n = first ? CELLS : rays; n > 0; n--) { this.look(world, eye, wet, first); this.ray = (this.ray + 1) % WAYS; }
    this.gather(eye);
    const k = first ? 1 : 1 - Math.exp(-dt * HASTE); if (this.plain) { this.underlay(k); this.hand(eye, first ? 1 : 1 - Math.exp(-dt * CALM)); }
    for (let n = first ? CELLS : cells; n > 0; n--) { this.blur((this.cell * 97) % CELLS, level); this.cell = (this.cell + 1) % CELLS; }
    for (let i = 0; i < this.shown.length; i++) this.shown[i] += (this.goal[i] - this.shown[i]) * k;
    this.write(); this.share.value = 1;
  }

  /** How many times more light comes from a direction than the light far and wide says, for metal of this dullness. Two reads. */
  ratio(dir: N, rough: N): N {
    const flat = dir.xz.div(abs(dir.x).add(abs(dir.y)).add(abs(dir.z))).toVar(), place = mix(flat, vec2(1).sub(abs(flat.yx)).mul(step(vec2(0), flat).mul(2).sub(1)), step(dir.y, 0)).mul(0.5).add(0.5).mul(SIDE).add(vec2(1, SPARE_AT + 1)).toVar();
    const grade = clamp(float(rough).sub(GRADES[0]).div(GRADES[1] - GRADES[0]), 0, GRADES.length - 1).toVar(), whole = floor(grade.min(GRADES.length - 1.001)).toVar();
    const read = (k: N): N => texture(this.sky.table, place.add(vec2(k.mul(TILE), 0)).div(vec2(SKY_WIDTH, TABLE_ROWS))).level(0).rgb;
    return mix(read(whole), read(whole.add(1)), grade.sub(whole));
  }

  /**
   * Without light that is followed: irradiance that the rock around the eye sends to a surface at `world` that looks `n`. The six lights stand where that rock is, so a wall far from the eye is lit
   * by what shines in front of it, and one that looks away from all of it stays dark. No reads.
   *
   * Each is a patch, not a point. The square of how far off it is on the mean is that to its middle plus its spread, and by the same spread a part of it still stands before a surface that looks
   * past its middle (`TURN`). Close by, such a patch would be brighter than the rock that it stands for. But from no place does rock fill more than the half of all directions, and by that all is
   * divided where the sizes come to more (`full`).
   */
  handed(world: N, n: N): N {
    const sum = vec3(0).toVar(), full = float(0).toVar();
    for (const { at, light } of this.relay as { at: N; light: N }[]) {
      const off = at.xyz.sub(world).toVar(), d2 = dot(off, off).add(at.w).toVar(), ahead = dot(n, off).toVar(), part = ahead.add(sqrt(ahead.mul(ahead).add(at.w.mul(TURN)))).div(d2.mul(sqrt(d2)).mul(2)).toVar();
      sum.addAssign(light.xyz.mul(part)); full.addAssign(light.w.mul(part));
    }
    return sum.div(max(full, 1)).mul(this.share);
  }
  /** `handed` in plain code, for a side of a block: `axis` 0 to 2, and `back` 1 or -1 along it. */
  private handedAt(x: number, y: number, z: number, axis: number, back: number, out: Rgb): void {
    let full = 0; out[0] = out[1] = out[2] = 0;
    for (const { at, light } of this.relay) {
      const a = at.value as THREE.Vector4, l = light.value as THREE.Vector4; if (l.w <= 0) continue;
      const dx = a.x - x, dy = a.y - y, dz = a.z - z, d2 = dx * dx + dy * dy + dz * dz + a.w, ahead = (axis === 0 ? dx : axis === 1 ? dy : dz) * back, part = (ahead + Math.sqrt(ahead * ahead + a.w * TURN)) / (2 * d2 * Math.sqrt(d2));
      out[0] += l.x * part; out[1] += l.y * part; out[2] += l.z * part; full += l.w * part;
    }
    if (full > 1) { out[0] /= full; out[1] /= full; out[2] /= full; }
  }

  // ---- Looking ----------------------------------------------------------------------------------------------------

  private liquid(state: number): boolean { return state !== 0 && BLOCKS[stateId(state)].shape === "liquid"; }

  /**
   * From cell to cell until something stands in the way. Returns its block state, or 0 where the ray ends in the open, at the end of the known land or of its reach. `hit` then holds
   * how far that is, the axis along which the ray came in, and the last cell before it. The cell it starts in never stops it. `wet`: water does not either.
   */
  private walk(world: WorldView, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, reach: number, wet: boolean): number {
    const { hit } = this, sx = dx < 0 ? -1 : 1, sy = dy < 0 ? -1 : 1, sz = dz < 0 ? -1 : 1, ix = 1 / Math.max(Math.abs(dx), 1e-9), iy = 1 / Math.max(Math.abs(dy), 1e-9), iz = 1 / Math.max(Math.abs(dz), 1e-9);
    let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz), tx = (dx < 0 ? ox - x : x + 1 - ox) * ix, ty = (dy < 0 ? oy - y : y + 1 - oy) * iy, tz = (dz < 0 ? oz - z : z + 1 - oz) * iz, cx = x >> 4, cz = z >> 4;
    this.rays++; hit.x = x; hit.y = y; hit.z = z;
    for (;;) {
      if (tx < ty && tx < tz) { hit.t = tx; hit.axis = 0; tx += ix; x += sx; } else if (ty < tz) { hit.t = ty; hit.axis = 1; ty += iy; y += sy; } else { hit.t = tz; hit.axis = 2; tz += iz; z += sz; }
      if (hit.t > reach || (y >= HEIGHT && sy > 0)) return 0;
      if (x >> 4 !== cx || z >> 4 !== cz) { cx = x >> 4; cz = z >> 4; if (!world.isLoaded(x, z)) return 0; }
      const state = world.get(x, y, z); this.steps++;
      if (state && (bodyIn(state) !== PASSES || (!wet && this.liquid(state)))) return state;
      hit.x = x; hit.y = y; hit.z = z;
    }
  }

  /** What light falls on a side that looks this way, in the cell `cx`, `cy`, `cz` with that light. `sun`: how squarely the sun meets it, 0 in the shade. */
  private falls(light: number, cx: number, cy: number, cz: number, x: number, y: number, z: number, sun: number, out: Rgb): void {
    const { lamp, sky } = this, open = ((light >> 12) / 15) ** 1.6, power = sky.lightColor.value as THREE.Vector3;
    openSkyAt(sky, x, y, z, out); lampLightAt(((light >> 8) & 15) / 15, ((light >> 4) & 15) / 15, (light & 15) / 15, lamp);
    for (let c = 0; c < 3; c++) out[c] *= open; this.room?.over(cx, cy, cz, x, y, z, out);
    for (let c = 0; c < 3; c++) out[c] += power.getComponent(c) * sun + lamp[c];
  }

  /** Follows the next ray and keeps what it finds. */
  private look(world: WorldView, eye: Vec3, wet: boolean, alone: boolean): void {
    const { plan: { ways }, seen, calm, out, hit, sky } = this, cell = ((this.ray % CELLS) * 97) % CELLS, d = cell * EACH + Math.floor(this.ray / CELLS), x = ways[d * 3], y = ways[d * 3 + 1], z = ways[d * 3 + 2];
    const state = this.walk(world, eye.x, eye.y, eye.z, x, y, z, REACH, wet), { t, axis, x: px, y: py, z: pz } = hit, light = world.light(px, py, pz);
    if (state) this.surface(world, state, axis, light, x, y, z, eye.x + x * t, eye.y + y * t, eye.z + z * t, px, py, pz);
    else if (py >= HEIGHT || py > world.top(px, pz)) {
      if (y > 0) sky.glowAt(x, y, z, out); else { const ground = sky.ground.value as THREE.Vector3; for (let c = 0; c < 3; c++) out[c] = (ground.getComponent(c) * LAND[c]) / Math.PI; }
    } else {
      // Under a roof there is a wall somewhere behind, in the light of the last place that was seen.
      this.falls(light, px, py, pz, -x, -y, -z, 0, out); for (let c = 0; c < 3; c++) out[c] *= FAR_WALL / Math.PI;
    }
    // Rock that lies in the day hands nothing on: how far that reaches into a cave the flood fill knows as well.
    const { spot, depth, rock, send } = this, roofed = py < HEIGHT && py <= world.top(px, pz), far = state || roofed ? clip(t, 0.01, REACH) : 0, day = (light >> 12) / 15, inside = 1 - ease(0.02, 0.25, this.room?.seen(px, py, pz, day) ?? day);
    for (let s = alone ? 0 : d % EACH; s < (alone ? EACH : (d % EACH) + 1); s++) { const at = cell * EACH + s; depth[at] = far; spot[at * 3] = eye.x + x * far; spot[at * 3 + 1] = eye.y + y * far; spot[at * 3 + 2] = eye.z + z * far; for (let c = 0; c < 3; c++) { seen[at * 3 + c] = out[c]; rock[at * 3 + c] = state ? send[c] * inside : roofed ? out[c] * inside : 0; } }
    for (let c = 0; c < 3; c++) { let sum = 0; for (let s = 0; s < EACH; s++) sum += seen[(cell * EACH + s) * 3 + c]; calm[cell * 3 + c] = sum / EACH; }
  }

  /** What a block sends back along the ray that met it at a place, into `out`. `px`, `py`, `pz`: the last cell before it. */
  private surface(world: WorldView, state: number, axis: number, light: number, x: number, y: number, z: number, hx: number, hy: number, hz: number, px: number, py: number, pz: number): void {
    const { out, mirrored, sky, table } = this, L = sky.lightVector, back = (axis === 0 ? x : axis === 1 ? y : z) > 0 ? -1 : 1, nx = axis === 0 ? back : 0, ny = axis === 1 ? back : 0, nz = axis === 2 ? back : 0;
    const slant = nx * L.x + ny * L.y + nz * L.z, sun = slant > 0 && light >> 12 > 0 && this.walk(world, hx + nx * 0.02, hy + ny * 0.02, hz + nz * 0.02, L.x, L.y, L.z, SUN_REACH, true) === 0 ? slant : 0; this.falls(light, px, py, pz, nx, ny, nz, sun, out);
    const at = matterOf(state) * 24 + (axis !== 1 ? 0 : back > 0 ? 8 : 16), { send, lamp } = this, liquid = this.liquid(state);
    if (!liquid || stateId(state) === BLOCK.lava) {
      const cool = this.plain ? Math.max(springShareAt(((light >> 8) & 15) / 15, ((light >> 4) & 15) / 15, (light & 15) / 15), ease(0.05, 0.4, ((light & 15) - ((light >> 4) & 15)) / 15)) : 0, more = LAMP_STAND_IN + (-0.25 - LAMP_STAND_IN) * cool;
      // What other rock hands on to this one it hands on as well, so light goes from wall to wall, one more with each round.
      const { near } = this; this.handedAt(hx, hy, hz, axis, back, near);
      for (let c = 0; c < 3; c++) { send[c] = (table[at + c] * (out[c] + lamp[c] * more) + Math.min(table[at + c], AGAIN) * near[c]) / Math.PI + (liquid ? table[at + 4 + c] : 0); out[c] = (table[at + c] * out[c]) / Math.PI + table[at + 4 + c]; }
      if (this.plain && !liquid && table[at + 4] + table[at + 5] + table[at + 6] > 0) this.meet(state, Math.floor(hx - nx * 0.5), Math.floor(hy - ny * 0.5), Math.floor(hz - nz * 0.5), nx, ny, nz);
      return;
    }
    // Water shows the sky, the more the flatter it is looked at, and a little of its own depth. A glowing spring shines through it.
    const share = 0.02 + 0.98 * (1 - Math.abs(axis === 0 ? x : axis === 1 ? y : z)) ** 5, day = (light >> 12) / 15, open = (this.room?.seen(px, py, pz, day) ?? day) ** 1.6; openSkyAt(sky, axis === 0 ? -x : x, axis === 1 ? -y : y, axis === 2 ? -z : z, mirrored);
    for (let c = 0; c < 3; c++) send[c] = out[c] = (WATER[c] * out[c] * (1 - share) + mirrored[c] * open * share) / Math.PI + table[at + 4 + c];
  }

  /** Keeps a crystal that a ray has met. A ray may miss it from the next step on, so small and far off as it is, and with it a whole wall would change its light. */
  private meet(state: number, x: number, y: number, z: number, nx: number, ny: number, nz: number): void {
    const key = ((x & 1023) * 1024 + (z & 1023)) * HEIGHT + y, known = this.embers.get(key); if (known) { known.met = this.frame; known.nx = nx; known.ny = ny; known.nz = nz; return; }
    // Where there are more of them the farthest gives way.
    if (this.embers.size >= HELD) {
      const { post } = this, off = (e: { x: number; y: number; z: number }): number => (e.x - post.x) ** 2 + (e.y - post.y) ** 2 + (e.z - post.z) ** 2; let last = -1, most = off({ x: x + 0.5, y: y + 0.5, z: z + 0.5 });
      for (const [k, e] of this.embers) if (off(e) > most) { most = off(e); last = k; } if (last < 0) return; this.embers.delete(last);
    }
    const [r, g, b] = BLOCKS[stateId(state)].glow, light = [0, 0, 0]; lampLightAt(r / 15, g / 15, b / 15, light);
    this.embers.set(key, { x: x + 0.5, y: y + 0.5, z: z + 0.5, light: light.map((v) => v * (1 + (r >= b ? LAMP_STAND_IN : -0.25))), nx, ny, nz, met: this.frame });
  }
  /**
   * Lets go of crystals that are out of sight. In each frame one more ray is sent, to the one that was met longest ago, if a whole round of rays has gone by without it. One that rays still meet is
   * left alone: its middle may be hidden, and it would come and go.
   */
  private recall(world: WorldView, eye: Vec3): void {
    let key = -1, e: Ember | null = null; for (const [k, one] of this.embers) if (!e || one.met < e.met) { key = k; e = one; } if (!e || this.frame - e.met <= Math.ceil(WAYS / this.budget.rays)) return;
    // It is sent to just behind the side that was seen. Crystals lie flush in the rock, and on the way to the middle of one seen at a slant its neighbour would stand before it.
    const dx = e.x + e.nx * 0.48 - eye.x, dy = e.y + e.ny * 0.48 - eye.y, dz = e.z + e.nz * 0.48 - eye.z, far = Math.hypot(dx, dy, dz), state = far < REACH && far > 0.05 ? this.walk(world, eye.x, eye.y, eye.z, dx / far, dy / far, dz / far, far, true) : 0, { hit } = this;
    const met = state && Math.abs(hit.x + (hit.axis === 0 ? Math.sign(dx) : 0) + 0.5 - e.x) + Math.abs(hit.y + (hit.axis === 1 ? Math.sign(dy) : 0) + 0.5 - e.y) + Math.abs(hit.z + (hit.axis === 2 ? Math.sign(dz) : 0) + 0.5 - e.z) < 0.5;
    if (met) e.met = this.frame; else this.embers.delete(key);
  }

  /** The nearest flames that can be seen from the eye. */
  private choose(world: WorldView, eye: Vec3, lamps: readonly Flame[]): void {
    const near: { of: Flame; far: number }[] = [];
    for (const lamp of lamps) { const far = Math.hypot(lamp.x - eye.x, lamp.y - eye.y, lamp.z - eye.z); if (far < FLAME_SIGHT) near.push({ of: lamp, far }); }
    this.flames = near.sort((a, b) => a.far - b.far).slice(0, FLAMES).filter(({ of, far }) => far < 0.6 || this.walk(world, eye.x, eye.y, eye.z, (of.x - eye.x) / far, (of.y - eye.y) / far, (of.z - eye.z) / far, far - 0.5, true) === 0)
      .map(({ of }) => { const top = Math.max(of.r, of.g, of.b, 1e-3); return { of, power: (LAMP_CORE * top ** 2.2) / top }; });
  }

  // ---- Blurring ---------------------------------------------------------------------------------------------------

  /** Lays the flames over what was seen, each as so much light from one direction, and sums up what comes from the six sides. */
  private gather(eye: Vec3): void {
    const { calm, full, cube, plan: { sides } } = this; full.set(calm);
    for (const { of, power } of this.flames) {
      const x = of.x - eye.x, y = of.y - eye.y, z = of.z - eye.z, far = Math.hypot(x, y, z), fade = Math.max(0, 1 - (far / FLAME_SIGHT) ** 2), k = (power * fade) / (far * far + 1); if (far > 0.05) this.shine(x, y, z, of.r * k, of.g * k, of.b * k);
    }
    for (let side = 0; side < 6; side++) { let r = 0, g = 0, b = 0; for (let c = 0; c < CELLS; c++) { const w = sides[side * CELLS + c]; r += w * full[c * 3]; g += w * full[c * 3 + 1]; b += w * full[c * 3 + 2]; } cube[side * 3] = r; cube[side * 3 + 1] = g; cube[side * 3 + 2] = b; }
  }
  /** Shares the light of a small source between the four cells around its direction, so that it glides from one to the next as the eye moves. */
  private shine(x: number, y: number, z: number, r: number, g: number, b: number): void {
    const { full, plan: { wide } } = this, l = Math.abs(x) + Math.abs(y) + Math.abs(z), a = x / l, c = z / l, u = y < 0 ? (1 - Math.abs(c)) * (a < 0 ? -1 : 1) : a, v = y < 0 ? (1 - Math.abs(a)) * (c < 0 ? -1 : 1) : c;
    const s = (u * 0.5 + 0.5) * SIDE - 0.5, t = (v * 0.5 + 0.5) * SIDE - 0.5, i = Math.floor(s), j = Math.floor(t), fs = s - i, ft = t - j;
    for (let k = 0; k < 4; k++) { const at = folded(i + (k & 1), j + (k >> 1)), w = ((k & 1 ? fs : 1 - fs) * (k >> 1 ? ft : 1 - ft)) / wide[at]; full[at * 3] += r * w; full[at * 3 + 1] += g * w; full[at * 3 + 2] += b * w; }
  }
  private underlay(k: number): void { const { cube } = this, v = this.fill.value as THREE.Vector3; for (let c = 0; c < 3; c++) { let sum = 0; for (let side = 0; side < 6; side++) sum += cube[side * 3 + c]; v.setComponent(c, v.getComponent(c) + ((sum / 6) * FILL - v.getComponent(c)) * k); } }

  /**
   * Makes six lights of the rock around the eye that hands light on. Only rock: the sky is known to the flood fill, and so is what a flame sends to the walls. What the walls send back of both is in
   * here. All of it is kept as sums, and the sums follow slowly, so a light glides to where the eye finds it next.
   */
  private hand(eye: Vec3, k: number): void {
    const { spot, depth, rock, sum, kept, plan: { ways, wide } } = this; sum.fill(0);
    for (let d = 0; d < WAYS; d++) {
      const l = luma(rock, d * 3), open = wide[d >> 2] / EACH, q = depth[d] ** 2; if (l * q <= 0) continue;
      this.lay(ways[d * 3], ways[d * 3 + 1], ways[d * 3 + 2], spot[d * 3], spot[d * 3 + 1], spot[d * 3 + 2], (open * q) / (2 * Math.PI), rock[d * 3], rock[d * 3 + 1], rock[d * 3 + 2], l, open * q, l * open);
    }
    for (const { x, y, z, light } of this.embers.values()) {
      // They fade out toward the end of what rays can see.
      const dx = x - eye.x, dy = y - eye.y, dz = z - eye.z, d2 = dx * dx + dy * dy + dz * dz, far = Math.sqrt(d2) || 1, fade = 1 - ease(0.5, 1, d2 / REACH ** 2), l = luma(light);
      if (fade > 0) this.lay(dx / far, dy / far, dz / far, x, y, z, NARROW, light[0], light[1], light[2], l, fade, (l * fade) / (d2 + NARROW));
    }
    for (let i = 0; i < kept.length; i++) kept[i] += (sum[i] - kept[i]) * k;
    this.relay.forEach(({ at, light }, side) => {
      const i = side * PARTS, w = kept[i + 4], strong = luma(kept, i); if (w <= 1e-12) { (light.value as THREE.Vector4).setScalar(0); return; }
      const x = kept[i + 5] / w, y = kept[i + 6] / w, z = kept[i + 7] / w; (at.value as THREE.Vector4).set(x, y, z, Math.max(kept[i + 8] / w - x * x - y * y - z * z, 0.05));
      (light.value as THREE.Vector4).set(kept[i], kept[i + 1], kept[i + 2], (strong * w) / kept[i + 3] / Math.PI);
    });
  }
  /**
   * Shares a patch of light between the three of the six that its direction from the eye lies between, by the squares of it, which come to 1. `r`, `g`, `b`: how bright it is. `size`: how large, in
   * square metres. `w`: what of it arrives at the eye, and that is its weight for where the light stands. So at the eye there is as much of it as arrives there, and far off as much as all of it sends.
   */
  private lay(dx: number, dy: number, dz: number, x: number, y: number, z: number, spread: number, r: number, g: number, b: number, bright: number, size: number, w: number): void {
    const { sum } = this, off = x * x + y * y + z * z + spread;
    for (let axis = 0; axis < 3; axis++) {
      const to = axis === 0 ? dx : axis === 1 ? dy : dz, i = (axis * 2 + (to < 0 ? 1 : 0)) * PARTS, part = to * to, s = part * size, v = part * w;
      sum[i] += r * s; sum[i + 1] += g * s; sum[i + 2] += b * s; sum[i + 3] += v * bright; sum[i + 4] += v; sum[i + 5] += v * x; sum[i + 6] += v * y; sum[i + 7] += v * z; sum[i + 8] += v * off;
    }
  }

  /** Works out one cell for every grade: what metal mirrors there, against the light far and wide that its pixels start from. */
  private blur(o: number, level: { readonly x: number; readonly y: number; readonly z: number; readonly w: number }): void {
    const { plan: { lobes, middles }, full, cube, goal, lobe, mean, lamp } = this, x = middles[o * 3], y = middles[o * 3 + 1], z = middles[o * 3 + 2]; let faint = 0; for (let side = 0; side < 6; side++) faint += luma(cube, side * 3) / 6;
    if (this.plain) {
      const fill = this.fill.value as THREE.Vector3, open = clip(level.x, 0, 1) ** 1.6, { post } = this; openSkyAt(this.sky, x, y, z, mean); lampLightAt(level.y, level.z, level.w, lamp);
      for (let c = 0; c < 3; c++) mean[c] *= open; this.room?.over(Math.floor(post.x), Math.floor(post.y), Math.floor(post.z), x, y, z, mean);
      for (let c = 0; c < 3; c++) mean[c] = (mean[c] + lamp[c]) / Math.PI + fill.getComponent(c);
    } else { const a = x > 0 ? 0 : 3, b = y > 0 ? 6 : 9, e = z > 0 ? 12 : 15; for (let c = 0; c < 3; c++) mean[c] = x * x * cube[a + c] + y * y * cube[b + c] + z * z * cube[e + c]; }
    // Where hardly any light is, a trace of it is no colour and no direction.
    faint = faint * 0.02 + 1e-5; const far = luma(mean) + faint;
    for (let k = 0; k < GRADES.length; k++) {
      let r = 0, g = 0, b = 0; for (let c = 0, at = (k * CELLS + o) * CELLS; c < CELLS; c++, at++) { const w = lobes[at]; r += w * full[c * 3]; g += w * full[c * 3 + 1]; b += w * full[c * 3 + 2]; }
      lobe[0] = r; lobe[1] = g; lobe[2] = b; const near = luma(lobe) + faint, more = clip(near / far, LEAST, MOST), to = (k * CELLS + o) * 3;
      for (let c = 0; c < 3; c++) goal[to + c] = more * clip(((lobe[c] + faint) * far) / ((mean[c] + faint) * near), 1 / HUE, HUE);
    }
  }

  /** Puts the squares behind the sky, side by side, each with its rim. */
  private write(): void {
    const { shown, plan: { rim }, sky: { spare, table } } = this, half = THREE.DataUtils.toHalfFloat, one = half(1);
    for (let k = 0; k < GRADES.length; k++) for (let j = 0; j < TILE; j++) for (let i = 0; i < TILE; i++) {
      const at = (j * SKY_WIDTH + k * TILE + i) * 4, from = (k * CELLS + rim[j * TILE + i]) * 3;
      spare[at] = half(shown[from]); spare[at + 1] = half(shown[from + 1]); spare[at + 2] = half(shown[from + 2]); spare[at + 3] = one;
    }
    table.needsUpdate = true;
  }
}
