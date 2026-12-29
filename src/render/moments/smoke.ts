/**
 * Fires in the open: a thin column of smoke over the campfire of a camp, seen from 80 blocks away, and over any that
 * somebody has built nearby, with flames between its logs. The land says where the camps are (`smokeOf`), the light of
 * the land where the others burn; once a fire is out or carried off, its smoke ends.
 *
 * One draw for all of them. A puff's way up depends on the clock and its own number alone, so the same column stands in
 * all four styles, cut from what each is made of: squares of whole texels, a few small cubes, painted puffs, soft
 * clouds. All of them are the same warm grey. Each look adds its own flames, see flames.ts. Real
 * burns by itself (styles/real/ground/fires.ts).
 */
import * as THREE from "three/webgpu";
import { HEIGHT, stateId, stateVariant, type FrameView, type StyleId, type WorldView } from "../../contract";
import { BLOCK, blockDef } from "../../content/blocks";
import { smokeOf } from "../../world/gen/places";
import type { Landmark } from "../../world/gen/layout";
import { V_DIMMED } from "../../world/variants";
import type { N, RenderContext, SceneLayer, StyleRenderer } from "../types";
import { Fn, attribute, cameraPosition, clamp, cos, exp, float, floor, fract, max, min, mix, mx_noise_float as noise, normalLocal, normalize, positionGeometry, rgb, select, sin, smoothstep, step, uniform, varying, vec2, vec3, vec4 } from "../core/tsl";
import { LampWatch } from "../core/camps";
import { sunSideAt } from "../core/evening";
import { looseColor } from "../core/particles";
import { windTo } from "../core/sky-rule";
import { Hearths, hearths } from "./flames";
import { SHAPE, puffPosition, spare, useTurnedNormal, viewRow } from "./shapes";

/** Columns at once, and what one is made of. */
export const COLUMNS = 6, PUFFS = 30;
/** Metres: how high a column stands, how wide it is at the foot and at the top, and how far the wind has carried the top. */
export const TALL = 13.5, FOOT = 0.5, HEAD = 1.5, LEAN = 4.6;
/** Seconds a puff needs to the top. It starts slowly, so the small puffs over the stone stand close and leave no gaps. */
const RISE = 13;
export const CROWD = 1.22;
/** Metres of air between the stone and the lowest puff, where the flame shows. */
export const CLEAR = 0.5;
/** Columns farther away than this are given up, and after this many blocks of walking the land is asked again. */
const FAR = 96, WALK = 16;
/** Right beside the fire: shares of the height from which a puff gets smaller, and at which nothing of it is left. */
const WEARS = [0.05, 0.4] as const;
/** Beside the fire only one puff in so many is there, and larger for it: single puffs with air between them. */
const THIRD = 3;
/** How far around the player fires are found by their light, in metres, and how many frames pass between two chunks. */
const NEAR = 48, PAUSE = 4;
/** From this many metres on a column is as wide as it gets. */
const FULL = 34;
/** Height of the embers over the floor of the cell. */
const EMBERS = 0.3;

/** Soft cards show less of themselves than hard bodies, and beads need to sink into each other. Real's are so wide and thin that a dozen lie over each other everywhere. */
const BODY: Record<StyleId, number> = { pixel: 1, voxel: 1.25, toon: 1.5, real: 2.7 };
/** The grey of smoke, in the shade and in the sun. */
const ASH = ["#837d79", "#dcd5cf"] as const;
/** Share of the light behind it that a painted puff lets through. */
const THIN = 0.62;
/** How far a puff sits beside the middle line, as a share of the width. Beads on one line would be a string of pearls. */
const BESIDE: Record<StyleId, number> = { pixel: 0.3, voxel: 0.3, toon: 0.32, real: 0.17 };

/** Middle of the column at a share 0..1 of its height, as metres downwind: upright over the fire, then bent over. */
export const leanAt = (k: number): number => LEAN * k ** 1.6;
/** Width of the column there. */
export const widthAt = (k: number): number => FOOT + (HEAD - FOOT) * k;

/** Texels along the side of a puff in Pixel, and which of them it covers: rows from the top, first and last. */
const TEXELS = 8, RAGGED: readonly (readonly [from: number, rows: number, left: number, right: number])[] = [[0, 2, 0, 5], [2, 4, 0, 7], [6, 2, 2, 7]];
/** The cubes of a puff in Voxel: middle and side. They lie apart, or many puffs would grow into one string of balls. */
const CUBES: readonly (readonly [number, number, number, number])[] = [[-0.27, -0.1, 0.06, 0.34], [0.07, 0.12, -0.2, 0.38], [0.31, -0.15, 0.13, 0.27], [-0.05, -0.24, 0.27, 0.23], [0.13, 0.37, 0.1, 0.22], [-0.26, 0.25, -0.15, 0.2]];
/**
 * One puff of size 1. Pixel has a square of whole texels with two corners out, Voxel a loose handful of small cubes that stay square to
 * the land. Toon paints a puff and Real a cloud on a card.
 */
export function puffGeometry(style: StyleId): THREE.BufferGeometry {
  if (style === "real" || style === "toon") return new THREE.PlaneGeometry(1, 1);
  const parts = style === "pixel" ? RAGGED.map(([y, rows, a, b]) => new THREE.PlaneGeometry((b - a + 1) / TEXELS, rows / TEXELS).translate((a + b + 1) / 2 / TEXELS - 0.5, 0.5 - (y + rows / 2) / TEXELS, 0))
    : CUBES.map(([x, y, z, side]) => new THREE.BoxGeometry(side, side, side).translate(x, y, z));
  const position: number[] = [], normal: number[] = [];
  for (const part of parts) { const q = part.toNonIndexed(); position.push(...q.getAttribute("position").array); normal.push(...q.getAttribute("normal").array); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  return g;
}

/** What a generated world can tell about its landmarks. Fixed charts of the dev pages have none. */
interface Land { landmarksIn(x0: number, z0: number, size: number): readonly Landmark[] }
const landOf = (world: WorldView | null): Land | null => {
  const w = world as (WorldView & { landmarksIn?: Land["landmarksIn"]; generator?: { layout?: Land } }) | null;
  return w?.landmarksIn ? (w as unknown as Land) : w?.generator?.layout?.landmarksIn ? w.generator.layout : null;
};
interface Fire { x: number; y: number; z: number; alive: number }

/** Height of the first solid ceiling, with the sky light at the smoke's foot
 * in its low four bits. One column serves every wisp of the fire. */
export function smokeRoom(world: WorldView, x: number, y: number, z: number): number {
  let gap = 1;
  while (gap < TALL + 2 && (y + gap >= HEIGHT || !blockDef(world.get(x, y + gap, z)).solid)) gap++;
  const sky = y + 1 >= HEIGHT ? 15 : (world.light(x, y + 1, z) >>> 12) & 15;
  return gap * 16 + sky;
}

export class Smoke implements SceneLayer {
  readonly fires: Fire[] = [];
  /** Less motion: the smoke climbs at half its speed and the flame stands still. */
  calm = false;
  private readonly foot = new THREE.InstancedBufferAttribute(new Float32Array(COLUMNS * PUFFS * 4), 4);
  private readonly own = new THREE.InstancedBufferAttribute(new Float32Array(COLUMNS * PUFFS * 4), 4);
  private readonly bodies = new Map<StyleId, THREE.InstancedBufferGeometry>();
  private readonly meshes = new Map<StyleId, THREE.Mesh>();
  private readonly clock: N = uniform(0); private readonly wind: N = uniform(new THREE.Vector2(1, 0)); private readonly dusk: N = uniform(0);
  /** Compass direction of the sun, for the lit side of a column. */
  private readonly sun: N = uniform(new THREE.Vector2(1, 0));
  private world: WorldView | null = null; private land: Land | null = null;
  private x = Infinity; private z = Infinity; private wait = 0;
  private readonly watch = new LampWatch(NEAR); private seen = 0; private count = 0;
  /** Camps the land has told of. */
  private camps: (readonly [number, number, number])[] = [];
  private readonly flames = new Hearths(COLUMNS);
  private readonly flameEye = new THREE.Vector3(Infinity, Infinity, Infinity);

  constructor() {
    const o = this.own.array as Float32Array;
    for (let c = 0; c < COLUMNS; c++) for (let i = 0; i < PUFFS; i++) {
      // Place in the queue, a number of its own, and the column's own beat.
      o.set([i / PUFFS, (i * 0.618034 + c * 0.37) % 1, 0, (c * 0.41) % 1], (c * PUFFS + i) * 4);
    }
  }

  setWorld(world: WorldView | null): void {
    this.watch.setWorld(world); this.count = this.wait = 0;
    this.world = world; this.land = landOf(world); this.fires.length = 0; this.camps = []; this.x = this.z = Infinity;
    const w = windTo(world?.seed ?? 0);
    this.wind.value.set(w.x, w.z); this.flameEye.set(Infinity, Infinity, Infinity); this.lay();
  }
  get burning(): number { return this.fires.length; }
  edited(x: number, y: number, z: number, before: number, state: number): void { this.watch.edit(x, y, z, before, state); }

  step(frame: FrameView, dt: number): void {
    const { x, z } = frame.camera, { world } = this;
    this.clock.value = this.calm ? frame.time * 0.5 : frame.time; this.dusk.value = 1 - frame.daylight;
    this.flames.tick(this.calm ? 0 : frame.time);
    if (!world) return;
    const s = frame.sunDir, flat = (Math.hypot(s.x, s.z) || 1) / Math.abs(sunSideAt(frame.dayPhase));
    this.sun.value.set(s.x / flat, s.z / flat);
    const moved = Math.max(Math.abs(x - this.x), Math.abs(z - this.z)), first = moved > 60;
    let changed = false;
    if (world.isLoaded !== undefined && this.count++ % PAUSE === 0) this.watch.step(world, x, z);
    if (moved > WALK) { this.x = x; this.z = z; this.camps = this.land?.landmarksIn(Math.floor(x) - FAR, Math.floor(z) - FAR, FAR * 2).map(smokeOf).filter((c) => c !== null) ?? []; }
    if (moved > WALK || this.seen !== this.watch.version) {
      this.seen = this.watch.version;
      const built = this.watch.lamps.filter((l) => l.id === BLOCK.campfire).map((l) => [Math.floor(l.x), Math.floor(l.y), Math.floor(l.z)] as const);
      const near = [...new Map([...this.camps, ...built].map((c) => [c.join(), c])).values()]
        .map((c) => ({ c, d: Math.hypot(c[0] + 0.5 - x, c[2] + 0.5 - z) })).filter((f) => f.d < FAR + 12).sort((p, q) => p.d - q.d).slice(0, COLUMNS);
      const kept = near.map(({ c }) => this.fires.find((f) => f.x === c[0] && f.y === c[1] && f.z === c[2]) ?? { x: c[0], y: c[1], z: c[2], alive: 0 });
      this.fires.splice(0, this.fires.length, ...kept); this.wait = 0; changed = true;
    }
    // A fire that is out or gone, or whose land has not arrived, does not smoke. Every thirtieth frame is often enough to look.
    if (--this.wait <= 0) { this.wait = 30; for (const f of this.fires) { const state = world.get(f.x, f.y, f.z); this.lit.set(f, stateId(state) === BLOCK.campfire && !(stateVariant(state) & V_DIMMED)); } }
    // While the clock is held for a picture no fire can grow, so it simply burns.
    for (const f of this.fires) {
      const goal = this.lit.get(f) ? 1 : 0, now = first || dt === 0 ? goal : f.alive + Math.max(-dt / 2.5, Math.min(dt / 2.5, goal - f.alive));
      if (now !== f.alive) { f.alive = now; changed = true; }
    }
    // Select flames again after a short walk or climb without having to search for landmarks again.
    if (changed || (this.watch.lamps.length && this.flameEye.distanceToSquared(frame.camera) >= 4)) {
      this.flameEye.set(x, frame.camera.y, z);
      this.lay();
    }
  }
  private readonly lit = new WeakMap<Fire, boolean>();

  private lay(): void {
    const p = this.foot.array as Float32Array;
    this.fires.forEach((f, c) => { for (let i = 0; i < PUFFS; i++) p.set([f.x + 0.5, f.y + EMBERS, f.z + 0.5, f.alive], (c * PUFFS + i) * 4); });
    const { x, y, z } = this.flameEye;
    this.foot.needsUpdate = true;
    this.flames.lay(hearths(this.fires, this.watch.lamps, x, y, z));
    for (const g of this.bodies.values()) g.instanceCount = this.fires.length * PUFFS;
  }

  attach(style: StyleRenderer, root: THREE.Group, _ctx: RenderContext): void {
    const soft = style.id === "real", flat = style.id === "pixel" || style.id === "toon", { clock, wind } = this;
    let body = this.bodies.get(style.id);
    if (!body) {
      const cut = puffGeometry(style.id);
      body = new THREE.InstancedBufferGeometry();
      if (cut.index) body.setIndex(cut.index);
      for (const [name, a] of Object.entries(cut.attributes)) body.setAttribute(name, a);
      body.setAttribute("foot", this.foot); body.setAttribute("own", this.own);
      body.instanceCount = this.fires.length * PUFFS;
      this.bodies.set(style.id, body);
    }
    const foot = attribute("foot", "vec4"), own = attribute("own", "vec4");
    const state = varying(vec4(0, 0, 0, 0), "v_smokeState"), sunny = varying(float(0), "v_smokeSun"), light = varying(vec4(1, 0, 0, 0), "v_smokeLight");
    const position = Fn(() => {
      const beat = style.id === "pixel" ? floor(clock.mul(12)).div(12) : clock;
      // Puffs leave a fire as they like: every one a little sooner or later than its turn.
      const way = fract(own.x.add(own.y.mul(soft ? 0.018 : 0.17)).add(beat.div(RISE)).add(own.w)).toVar(), k = way.pow(CROWD).toVar(), a = own.y.mul(6.2832).toVar();
      // Seen from far away the column is a sign in the sky; who stands beside the fire sees a loose string of small puffs.
      const slim = clamp(foot.xyz.sub(cameraPosition).length().div(FULL), soft ? 0.42 : 0.3, 1).toVar();
      // There a puff wears away on its first metres, or a chain of balloons would hang over the fire.
      const whole = slim.sub(0.3).div(0.7).toVar(), lasts = fract(own.y.mul(3.71)).mul(0.5).add(0.5), wears = mix(float(WEARS[0]), lasts.mul(0.6), whole), ends = mix(float(WEARS[1]), lasts, whole);
      // Smoke: a slow snake round the bent middle line. Puffs keep to one side of it, so that the column has two edges.
      const wide = k.mul(HEAD - FOOT).add(FOOT).toVar(), bow = k.pow(1.6).mul(LEAN).toVar(), snake = sin(clock.mul(0.5).sub(k.mul(7)).add(own.w.mul(40))).mul(k).mul(0.55).toVar();
      const side = vec2(wind.y.negate(), wind.x), about = side.mul(sin(a)).add(wind.mul(cos(a))).toVar(), aside = side.mul(snake).add(wind.mul(bow)).add(about.mul(wide).mul(slim).mul(BESIDE[style.id]));
      const smoke = vec3(aside.x, k.mul(TALL - CLEAR).add(CLEAR), aside.y);
      // Born small over the embers, whole after a metre, worn away higher up, every one at a height of its own, so that the column thins out.
      const puff = wide.mul(mix(float(0.6), float(0.95), fract(own.y.mul(7.3)))).mul(BODY[style.id]).mul(slim).mul(soft ? 1 : mix(step(fract(own.x.mul(PUFFS / THIRD).add(0.5 / THIRD)), 1 / THIRD).mul(1.6), float(1), whole.mul(3).min(1))).mul(smoothstep(0, soft ? 0.036 : 0.02, k)).mul(smoothstep(ends, wears, k)).toVar();
      const size = puff.mul(foot.w).toVar();
      if (soft) {
        const space = floor(own.z.div(16)).sub(EMBERS).sub(smoke.y);
        size.assign(min(size, max(space, 0)));
      }
      // -1 on the shaded side of the whole column, 1 on the sunny one: across puffs, so that they melt into one body.
      const lit = (away: N): void => { sunny.assign(about.mul(BESIDE[style.id]).add(away.div(wide)).dot(this.sun).mul(2)); };
      state.assign(vec4(0, k, own.y, foot.w));
      // The fire lights the smoke from below, and by day the sky does the rest.
      const warm = exp(k.mul(-9)).mul(foot.w).mul(this.dusk.mul(0.65).add(0.35));
      const open = soft ? fract(own.z.div(16)).mul(16 / 15) : float(1);
      light.assign(vec4(open, warm.mul(0.9), warm.mul(0.42), warm.mul(0.14)));
      const at = foot.xyz.add(smoke).toVar();
      // In Pixel the corners that are out of a puff are one texel of the land wide, or two, three and more high up.
      const whole16 = select(size.lessThan(0.09), float(0), max(floor(size.mul(3.4).add(0.35)).mul(0.25), 0.25));
      const p = positionGeometry, big = (style.id === "pixel" ? whole16 : spare(at, size, 0.3)).toVar();
      if (soft || flat) lit(viewRow(0).xz.mul(p.x).mul(size)); else lit(p.xz.mul(size));
      if (soft) return puffPosition({ place: vec4(at, size), turn: vec4(a, a.add(clock.mul(own.y.sub(0.5)).mul(0.5)), 0, SHAPE.puff), fly: vec4(0) }, 1.75);
      if (flat) { normalLocal.assign(normalize(vec3(0, 1, 0).add(viewRow(2).mul(0.5)))); return at.add(viewRow(0).mul(p.x).add(viewRow(1).mul(p.y)).mul(big)); }
      return at.add(p.mul(vec3(1.06, 0.88, 1.06)).mul(big));
    })();
    // A lit side and a shaded one, so that the column stands out from snow, trees and sky alike.
    const ash = mix(rgb(ASH[0]), rgb(ASH[1]), style.id === "pixel" ? floor(sunny.mul(1.5).add(1.5).clamp(0, 2.99)).mul(0.5) : smoothstep(-0.8, 0.7, sunny.add(state.z.sub(0.5).mul(0.2))));
    let material: THREE.Material;
    if (soft) {
      const at = varying(positionGeometry.xy.mul(2)), number = state.z;
      material = style.objectMaterial({
        key: "smoke", diffuseOnly: true, rough: 1, opacity: 0.99, positionNode: position, lightNode: light,
        colorNode: Fn(() => {
          useTurnedNormal();
          // Smoke has no bodies, only wisps: every card is torn by a noise of its own that curls on while it climbs, and shows a tenth of itself.
          const far = at.length(), curl = vec3(at.mul(1.15).add(number.mul(37)), clock.mul(0.22).add(number.mul(11))).toVar(), broad = noise(curl).toVar(), wisp = broad.mul(0.62).add(noise(curl.mul(2.6).add(broad.mul(1.7))).mul(0.38));
          const cloud = smoothstep(1, 0.05, far).mul(smoothstep(-0.32, 0.5, wisp.sub(far.mul(0.25)))).mul(mix(float(0.3), float(0.085), state.y.pow(0.6)));
          return vec4(ash.mul(mix(vec3(0.6, 0.46, 0.35), vec3(1), light.x)), cloud.mul(state.w).mul(0.76));
        })(),
      });
    } else if (style.id === "toon") {
      const at = varying(positionGeometry.xy.mul(2)), number = state.z;
      material = style.objectMaterial({
        key: "smoke", diffuseOnly: true, rough: 1, opacity: THIN, positionNode: position, lightNode: light,
        colorNode: Fn(() => {
          // Three round strokes of a brush, laid differently for every puff, with a soft edge and a darker belly.
          const stroke = (k: number, r: number, off: number): N => { const a = number.mul(37).add(k * 2.1); return at.sub(vec2(a.cos(), a.sin().mul(0.7)).mul(off)).length().sub(r); };
          const body = min(stroke(0, 0.56, 0.24), min(stroke(1, 0.46, 0.42), stroke(2, 0.4, 0.46))).toVar(), cloud = smoothstep(0.1, -0.16, body);
          const belly = smoothstep(-0.12, -0.3, at.y.add(body.mul(0.4))).mul(0.45);
          return vec4(mix(ash, rgb(ASH[0]), belly), cloud.mul(mix(float(1), float(0.3), smoothstep(0.15, 0.9, state.y))).mul(state.w));
        })(),
      });
    } else material = style.objectMaterial({ key: "smoke", diffuseOnly: true, rough: 0.95, doubleSided: true, positionNode: position, lightNode: light, colorNode: looseColor(style.id, vec4(ash, 0), float(0)) });
    const mesh = new THREE.Mesh(body, material);
    mesh.name = "smoke"; mesh.frustumCulled = false; mesh.visible = false; mesh.userData.instances = true; if (soft || style.id === "toon") mesh.renderOrder = 4;
    root.add(mesh); this.meshes.set(style.id, mesh);
    if (style.id !== "real") root.add(this.flames.mesh(style.id));
  }
  update(style: StyleId, _frame: FrameView): void {
    const m = this.meshes.get(style);
    if (!m) return;
    m.visible = this.fires.some((f) => f.alive > 0.01);
    const world = this.world;
    if (style !== "real" || !m.visible || !world) return;
    // Reuse the spare component. A newly placed roof can stop the plume
    // immediately without forcing a mesh or a material change.
    const data = this.own.array as Float32Array;
    for (let c = 0; c < this.fires.length; c++) {
      const f = this.fires[c], head = c * PUFFS * 4 + 2;
      if (f.alive <= 0.01) continue;
      const room = smokeRoom(world, f.x, f.y, f.z);
      if (data[head] === room) continue;
      for (let i = 0; i < PUFFS; i++) data[head + i * 4] = room;
      this.own.needsUpdate = true;
    }
  }
  detach(style: StyleId): void { this.meshes.delete(style); }
  dispose(): void { for (const g of this.bodies.values()) g.dispose(); this.bodies.clear(); this.flames.dispose(); }
}
