/**
 * What floats in the air of a region: seeds over the plains, a leaf here and there under the crowns of a forest, snow
 * that drifts over the peaks, spores and at dusk fireflies in the swamp, dust that the wind drives over sand and canyon.
 *
 * One draw. Every piece has a fixed place in a box of air that repeats through the world, so it depends on nothing but
 * the clock and the seed: the same leaf falls past the same tree in all four styles and in every capture. Pieces stay
 * above ground, out of houses, and away from the eye.
 */
import * as THREE from "three/webgpu";
import type { FrameView, StyleId } from "../../contract";
import { LAMP_LIGHT } from "../../art/bible";
import type { N, RenderContext, SceneLayer, StyleRenderer } from "../types";
import { Fn, abs, attribute, cos, float, floor, fract, hexLinear, ivec2, max, min, mix, mod, select, sin, smoothstep, step, textureLoad, uniform, varying, vec2, vec3, vec4 } from "../core/tsl";
import { hushCoverAt } from "../core/hush";
import { GroundMap, SPAN } from "./ground";
import { looseColor } from "../core/particles";
import { SHAPE, shapeGeometry, shapePosition } from "./shapes";
import { eyeAt } from "./view";

export interface Drift {
  shape: number; count: number; size: number;
  /** Side in metres of the box of air around the eye that they fill. */
  wide: number;
  /** Metres per second: wind along x and z, and how fast it sinks (negative rises). */
  wind: readonly [number, number]; fall: number;
  /** Metres it swings to the side, and turns per second. */
  swing: number; spin: number;
  /** Heights above the ground it keeps to. With `crowns` it falls from the treetops instead. */
  low: number; high: number; crowns?: boolean;
  colors: readonly [string, string, string];
  glow: number;
  /** Blinks like something alive. */
  blink?: boolean;
}
/** By region; what is missing here has clear air. The swamp has a second set for the blue hour. */
export const DRIFTS: Readonly<Record<string, Drift>> = {
  plains: { shape: SHAPE.leaf, count: 130, size: 0.1, wide: 36, wind: [0.55, 0.28], fall: 0, swing: 0.4, spin: 0.25, low: 0.35, high: 4.6, colors: ["#fdfaf0", "#f3f5e4", "#fff2cf"], glow: 0.15 },
  forest: { shape: SHAPE.leaf, count: 150, size: 0.14, wide: 40, wind: [0.3, 0.16], fall: 0.55, swing: 0.5, spin: 0.5, low: 0, high: 12, crowns: true, colors: ["#6f9a3c", "#8aa84a", "#b39a45"], glow: 0.05 },
  birch_forest: { shape: SHAPE.leaf, count: 260, size: 0.13, wide: 42, wind: [0.4, 0.2], fall: 0.6, swing: 0.55, spin: 0.55, low: 0, high: 12, crowns: true, colors: ["#d9bc4c", "#e9d06a", "#a8b04c"], glow: 0.08 },
  snowy_peaks: { shape: SHAPE.bead, count: 640, size: 0.09, wide: 34, wind: [1.5, 0.55], fall: 0.85, swing: 0.3, spin: 0.2, low: 0, high: 14, colors: ["#ffffff", "#e6f1fb", "#f6fbff"], glow: 0.12 },
  desert: { shape: SHAPE.chip, count: 240, size: 0.045, wide: 34, wind: [2.6, 1.1], fall: 0, swing: 0.25, spin: 0.7, low: 0.05, high: 1.4, colors: ["#efe0ae", "#dcc88f", "#fbf0cc"], glow: 0.1 },
  red_canyon: { shape: SHAPE.chip, count: 300, size: 0.05, wide: 34, wind: [3.1, 1.3], fall: 0, swing: 0.25, spin: 0.7, low: 0.05, high: 1.8, colors: ["#e8a676", "#c97a48", "#f6cfa8"], glow: 0.1 },
  swamp: { shape: SHAPE.bead, count: 180, size: 0.06, wide: 32, wind: [0.12, 0.08], fall: 0, swing: 0.5, spin: 0.1, low: 0.2, high: 3.2, colors: ["#dfe8b4", "#c6d79c", "#ece2ac"], glow: 0.2 },
  swamp_dusk: { shape: SHAPE.bead, count: 170, size: 0.095, wide: 36, wind: [0, 0], fall: 0, swing: 1.1, spin: 0, low: 0.35, high: 2.6, colors: ["#d8ff8a", "#fff08a", LAMP_LIGHT], glow: 3.4, blink: true },
};
/** Which drift a place and hour has, or null. `hush` is how strong the Hush is: under it the air stands still and empty. */
export function driftFor(region: string, phase: number): string | null {
  if (region === "swamp" && phase > 0.425 && phase < 0.97) return "swamp_dusk";
  return region in DRIFTS ? region : null;
}
/**
 * What Pixel keeps of it: snow, which is weather, and the fireflies of the evening. A small square of any other kind reads as
 * a hole in the picture there and not as a seed or a leaf, so its air is clear by day.
 */
export const IN_PIXEL: ReadonlySet<string> = new Set(["snowy_peaks", "swamp_dusk"]);
/** Side of a flake or a firefly in Pixel: two texels. */
const PIXEL_SIZE = 2 / 16;
/** How many pieces a look draws of a drift. */
export const piecesOf = (style: StyleId, key: string | null, scale: number): number => (!key || (style === "pixel" && !IN_PIXEL.has(key)) ? 0 : Math.round(DRIFTS[key].count * scale));
/** Share of the pieces that show: none under a closed Hush, less in the dark, all in clear daylight. */
export function driftShare(key: string, daylight: number, hush: number): number {
  const night = DRIFTS[key].blink ? 1 : 0.35 + 0.65 * daylight;
  return night * (1 - hushCoverAt(hush));
}

const MOST = 640;
/** Metres from the eye inside which nothing floats, and from which on everything does. One leaf closer than that would be a red patch over the view. */
export const AIR_FROM = 2.1, AIR_FULL = 3.6;
/** Height of the box of air in metres. */
const TALL = 14;
/** Numbers 0..1 that fill space evenly, so that few pieces never leave holes or clumps. */
export function seedAt(i: number, out: Float32Array, at: number): void {
  out[at] = (0.5 + i * 0.8191725134) % 1; out[at + 1] = (0.5 + i * 0.6710436067) % 1; out[at + 2] = (0.5 + i * 0.5497004779) % 1; out[at + 3] = (0.5 + i * 0.4502995221 * 1.7) % 1;
}

export class AirLife implements SceneLayer {
  readonly ground = new GroundMap();
  /** Less motion: fewer pieces, and slow ones. */
  calm = false;
  private readonly seeds = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  private readonly bodies = new Map<StyleId, THREE.InstancedBufferGeometry>();
  private readonly meshes = new Map<StyleId, THREE.Mesh>();
  private readonly clock: N = uniform(0);
  /** wind x, sink, wind z, swing. */
  private readonly move: N = uniform(new THREE.Vector4());
  /** low, high, from crowns, size. */
  private readonly room: N = uniform(new THREE.Vector4(0, 4, 0, 0.05));
  /** share, glow, blink, spin. */
  private readonly mood: N = uniform(new THREE.Vector4());
  private readonly shape: N = uniform(1);
  private readonly wide: N = uniform(30);
  private readonly paints: N[] = [0, 1, 2].map(() => uniform(new THREE.Vector3(1, 1, 1)));
  private key: string | null = null;
  private share = 0;
  private scale = 1;
  private x = Infinity; private z = Infinity;

  constructor() { for (let i = 0; i < MOST; i++) seedAt(i, this.seeds.array as Float32Array, i * 4); }

  /** `scale` 0..1 thins the air on weak devices. */
  setScale(scale: number): void { this.scale = scale; }
  get showing(): string | null { return this.share > 0.01 ? this.key : null; }

  step(frame: FrameView, dt: number, world: RenderContext["world"], open: number): void {
    const { x, z } = frame.camera, jumped = Math.abs(x - this.x) + Math.abs(z - this.z) > 12;
    this.x = x; this.z = z;
    const want = world && open > 0.05 && !frame.underwater ? driftFor(frame.region, frame.dayPhase) : null;
    if (want !== this.key) {
      // The old one thins out first; only then may shape and colour change.
      this.share = jumped ? 0 : Math.max(0, this.share - dt / 1.4);
      if (this.share <= 0 && want !== this.key) { this.key = want; if (want) this.dress(DRIFTS[want]); }
    }
    if (this.key && want === this.key) {
      const goal = driftShare(this.key, frame.daylight, frame.hush) * open * (this.calm ? 0.5 : 1);
      this.share = jumped ? goal : this.share + Math.max(-dt / 1.4, Math.min(dt / 1.4, goal - this.share));
    }
    this.mood.value.x = this.share;
    // The clock of the air is its own, so slow motion does not make every piece jump.
    this.clock.value = this.calm ? frame.time * 0.35 : frame.time;
    if (world && this.key) this.ground.update(world, x, z, jumped);
    for (const [style, g] of this.bodies) g.instanceCount = piecesOf(style, this.key, this.scale);
  }

  private dress(d: Drift): void {
    this.move.value.set(d.wind[0], d.fall, d.wind[1], d.swing);
    this.room.value.set(d.low, d.high, d.crowns ? 1 : 0, d.size);
    this.mood.value.set(this.mood.value.x, d.glow, d.blink ? 1 : 0, d.spin);
    this.shape.value = d.shape; this.wide.value = d.wide;
    d.colors.forEach((c, i) => this.paints[i].value.set(...hexLinear(c)));
    for (const g of this.bodies.values()) this.pick(g, d.shape);
  }
  /** Draws only the part of the geometry that this drift is made of. */
  private pick(g: THREE.BufferGeometry, shape: number): void {
    const parts = g.userData.parts as Record<number, { start: number; count: number }>, part = parts[shape] ?? parts[SHAPE.chip];
    g.setDrawRange(part.start, part.count);
  }

  /** Height of the ground at a place, blended between columns so nothing hops up a step; y crown, z known. */
  private floorAt(at: N): N {
    const p = at.sub(0.5), c = floor(p), f = p.sub(c), load = (dx: number, dz: number): N => textureLoad(this.ground.texture, ivec2(mod(c.add(vec2(dx, dz)), SPAN)));
    return mix(mix(load(0, 0), load(1, 0), f.x), mix(load(0, 1), load(1, 1), f.x), f.y).mul(255);
  }

  attach(style: StyleRenderer, root: THREE.Group, _ctx: RenderContext): void {
    let body = this.bodies.get(style.id);
    if (!body) {
      const cutting = shapeGeometry(style.id);
      body = new THREE.InstancedBufferGeometry();
      for (const [name, a] of Object.entries(cutting.attributes)) body.setAttribute(name, a);
      body.userData.parts = cutting.userData.parts;
      body.setAttribute("seed", this.seeds);
      body.instanceCount = 0;
      if (this.key) this.pick(body, DRIFTS[this.key].shape); else this.pick(body, SHAPE.leaf);
      this.bodies.set(style.id, body);
    }
    const { move, room, mood, clock } = this, seed = attribute("seed", "vec4"), own = fract(seed.w.mul(7.13).add(seed.x));
    const gleam = varying(float(1), "v_airGleam"), shade = varying(float(1), "v_airShade");
    const position = Fn(() => {
      const t = clock, a = own.mul(40), falls = step(0.01, abs(move.y)).toVar();
      const sway = vec3(sin(t.mul(0.9).add(a)), sin(t.mul(1.3).add(a.mul(1.7))).mul(0.35), cos(t.mul(0.71).add(a.mul(0.6)))).mul(move.w);
      const wide = vec3(this.wide, TALL, this.wide), eye = eyeAt;
      const drift = seed.xyz.mul(wide).add(vec3(move.x, move.y.negate(), move.z).mul(t).mul(own.mul(0.5).add(0.75)));
      // The same air again and again in every direction: a piece that leaves the box at one side enters at the other.
      const p = mod(drift.sub(eye).add(wide.mul(0.5)), wide).sub(wide.mul(0.5)).add(eye).toVar();
      const spot = p.xz.add(sway.xz).toVar(), land = this.floorAt(spot).toVar(), foot = land.x, crown = land.y;
      const hover = foot.add(mix(room.x, room.y, seed.y.mul(seed.y))).add(sway.y);
      const y = select(falls.greaterThan(0.5), p.y.add(sway.y), hover).toVar();
      const roof = select(room.z.greaterThan(0.5), min(crown.sub(0.4), foot.add(room.y)), foot.add(room.y)).toVar();
      const above = y.sub(foot), place = vec3(spot.x, y, spot.y).toVar(), away = place.sub(eye).toVar(), near = away.length();
      const flat = max(abs(p.x.sub(eye.x)), abs(p.z.sub(eye.z)));
      const seen = step(fract(own.mul(13.7)), mood.x).mul(step(240, land.w)).mul(smoothstep(0.02, 0.16, above)).mul(smoothstep(0, 0.5, roof.sub(y).add(falls.oneMinus())))
        .mul(smoothstep(AIR_FROM, AIR_FULL, near)).mul(smoothstep(this.wide.mul(0.5), this.wide.mul(0.5).sub(2.5), flat));
      const beat = smoothstep(0.1, 0.85, sin(t.mul(own.mul(0.8).add(1.1)).add(a.mul(3))).mul(0.5).add(0.5)), light = mix(float(1), beat, mood.z);
      gleam.assign(light);
      // Under a crown the sky is hidden, and a seed that shone there like one in the open would be a white hole in the shade.
      shade.assign(mix(float(1), float(0.3), smoothstep(0.5, 3, crown.sub(y)).mul(step(1.5, above.add(crown.sub(y))))));
      // In Real a seed is as small as a seed.
      const size = (style.id === "pixel" ? float(PIXEL_SIZE) : room.w.mul(style.id === "real" ? 0.36 : 1).mul(own.mul(0.6).add(0.7))).mul(seen).mul(mix(float(1), light.mul(0.7).add(0.3), mood.z));
      return shapePosition(style.id, {
        place: vec4(place, size), turn: vec4(a, sin(t.mul(mood.w).mul(3).add(a)).mul(0.9).add(t.mul(mood.w).mul(own.sub(0.5))).add(a), 0, this.shape),
        fly: vec4(vec3(move.x, 0, move.z), own),
      });
    })();
    const pick = varying(fract(seed.w.mul(3.71))), hue = select(pick.lessThan(0.4), this.paints[0], select(pick.lessThan(0.75), this.paints[1], this.paints[2]));
    const material = style.objectMaterial({
      key: "air-life", diffuseOnly: true, rough: 0.9, doubleSided: true, positionNode: position, lightNode: vec4(style.id === "real" ? shade : float(1), mood.y.mul(gleam).mul(0.12), mood.y.mul(gleam).mul(0.1), mood.y.mul(gleam).mul(0.05)),
      colorNode: looseColor(style.id, vec4(hue, mood.y.mul(gleam)), float(0)),
    });
    const mesh = new THREE.Mesh(body, material);
    mesh.name = "air-life"; mesh.frustumCulled = false; mesh.visible = false; mesh.userData.instances = true;
    root.add(mesh);
    this.meshes.set(style.id, mesh);
  }
  update(style: StyleId, _frame: FrameView): void { const m = this.meshes.get(style); if (m) m.visible = this.share > 0.01; }
  detach(style: StyleId): void { this.meshes.delete(style); }
  dispose(): void { for (const g of this.bodies.values()) g.dispose(); this.bodies.clear(); this.ground.dispose(); }
}

