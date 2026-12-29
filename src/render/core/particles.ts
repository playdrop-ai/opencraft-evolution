/**
 * One small pool of loose matter for the whole game, moved on the CPU and drawn instanced. The pool lives outside the
 * styles, so a switch never restarts an effect; what a bit of it looks like is the business of moments/shapes.ts.
 */
import * as THREE from "three/webgpu";
import { BLOCKS } from "../../content/blocks";
import type { FrameView, StyleId } from "../../contract";
import { blockPaints } from "../moments/paints";
import { CUT, SHAPE, isCut, puffPosition, shapeGeometry, shapeInputs, shapePosition, useTurnedNormal, viewRow } from "../moments/shapes";
import type { N, RenderContext, SceneLayer, StyleRenderer } from "../types";
import { Fn, abs, attribute, cameraViewMatrix, cos, dot, float, floor, fract, max, mix, normalLocal, normalize, positionGeometry, positionWorld, rgb, sin, smoothstep, sqrt, step, uniform, varying, vec2, vec3, vec4 } from "./tsl";

/**
 * chunk: heavy pieces of a broken block. chip: crumbs while digging. grain: sand and snow. dust: a soft cloud.
 * smoke: a lamp that went out. spark, mote: glow. speck: a grain of dust in lamplight, as large as one texel. leaf: falls slowly and rocks. drop: water in the air. drip: a drop
 * that waits for its splash. bubble: air under water. fetch: flies to the maker. hair: a lock out of a coat, only where Real is on screen.
 */
export type ParticleKind = "chunk" | "chip" | "grain" | "dust" | "smoke" | "spark" | "mote" | "speck" | "leaf" | "drop" | "drip" | "bubble" | "fetch" | "hair";
/** Linear colours to pick from. */
export type Paints = readonly (readonly [number, number, number])[];

interface Motion {
  shape: number; gravity: number; drag: number; life: readonly [number, number]; size: readonly [number, number];
  /** Speed sideways and up at the start. */
  speed: number; lift: number; glow: number; bounce: number; spin: number;
  /** Metres per second of slow swinging, for leaves, motes and bubbles. */
  sway: number;
}
const MOTION: Readonly<Record<ParticleKind, Motion>> = {
  chunk: { shape: SHAPE.chip, gravity: 19, drag: 0.35, life: [0.7, 1.35], size: [0.13, 0.23], speed: 2.1, lift: 3.1, glow: 0, bounce: 0.34, spin: 8, sway: 0 },
  chip: { shape: SHAPE.chip, gravity: 17, drag: 0.6, life: [0.45, 0.95], size: [0.055, 0.12], speed: 2.2, lift: 2.4, glow: 0, bounce: 0.3, spin: 11, sway: 0 },
  grain: { shape: SHAPE.bead, gravity: 13, drag: 1.4, life: [0.35, 0.8], size: [0.035, 0.075], speed: 1.7, lift: 2.0, glow: 0, bounce: 0.05, spin: 6, sway: 0 },
  dust: { shape: SHAPE.puff, gravity: -0.25, drag: 3.6, life: [0.55, 1.15], size: [0.14, 0.26], speed: 1.5, lift: 0.5, glow: 0, bounce: 0, spin: 0.8, sway: 0 },
  smoke: { shape: SHAPE.puff, gravity: -1.1, drag: 1.6, life: [1.1, 2.0], size: [0.09, 0.17], speed: 0.22, lift: 0.5, glow: 0, bounce: 0, spin: 0.7, sway: 0.2 },
  spark: { shape: SHAPE.streak, gravity: 6.5, drag: 1.1, life: [0.35, 0.85], size: [0.05, 0.1], speed: 2.8, lift: 2.7, glow: 3.2, bounce: 0.45, spin: 5, sway: 0 },
  mote: { shape: SHAPE.bead, gravity: -0.16, drag: 0.7, life: [1.8, 3.6], size: [0.028, 0.06], speed: 0.25, lift: 0.14, glow: 2.4, bounce: 0, spin: 1, sway: 0.22 },
  speck: { shape: SHAPE.bead, gravity: -0.05, drag: 0.7, life: [2.2, 3.4], size: [0.0625, 0.0625], speed: 0.1, lift: 0.05, glow: 0, bounce: 0, spin: 0.4, sway: 0.16 },
  leaf: { shape: SHAPE.leaf, gravity: 2.2, drag: 2.3, life: [1.3, 2.8], size: [0.1, 0.17], speed: 1.5, lift: 1.4, glow: 0, bounce: 0, spin: 2.6, sway: 0.75 },
  drop: { shape: SHAPE.bead, gravity: 15, drag: 0.35, life: [0.5, 1.1], size: [0.04, 0.095], speed: 1.7, lift: 4.2, glow: 0, bounce: 0, spin: 0, sway: 0 },
  drip: { shape: SHAPE.bead, gravity: 13, drag: 0.1, life: [2.4, 2.4], size: [0.045, 0.06], speed: 0, lift: 0, glow: 0.25, bounce: 0, spin: 0, sway: 0 },
  bubble: { shape: SHAPE.bead, gravity: -4.5, drag: 3.2, life: [1.6, 3.4], size: [0.035, 0.085], speed: 0.35, lift: 0.2, glow: 0.35, bounce: 0, spin: 0, sway: 0.35 },
  fetch: { shape: SHAPE.chip, gravity: 0, drag: 0, life: [0.24, 0.34], size: [0.05, 0.08], speed: 0.9, lift: 1.3, glow: 0.6, bounce: 0, spin: 9, sway: 0 },
  // Torn out fast, stopped by the air at once, and then it sinks.
  hair: { shape: SHAPE.chip + CUT.hair, gravity: 3.2, drag: 3.4, life: [0.55, 1.15], size: [0.045, 0.085], speed: 1.6, lift: 1.2, glow: 0, bounce: 0, spin: 4.5, sway: 0.3 },
};
const KINDS = Object.keys(MOTION) as ParticleKind[], MOTIONS = KINDS.map((k) => MOTION[k]), NUMBER = Object.fromEntries(KINDS.map((k, i) => [k, i])) as Record<ParticleKind, number>;
const DROP = NUMBER.drop, DRIP = NUMBER.drip, BUBBLE = NUMBER.bubble, FETCH = NUMBER.fetch, DUST = NUMBER.dust, SMOKE = NUMBER.smoke, CHUNK = NUMBER.chunk, CHIP = NUMBER.chip;
/** The colours of a block are one list for good, so they also tell what a chip was broken from (`CUT`). Filled while Real is put together, for it alone asks, and working out all colours at the first blow would be felt. */
const cuts = new Map<Paints, number>();
const learnCuts = (): void => { if (!cuts.size) for (const b of BLOCKS) if (b.family === "wood" || b.family === "earth") cuts.set(blockPaints(b).bits, b.family === "wood" ? CUT.splinter : CUT.clod); };

/** Most the pool can hold; a tier may allow less. */
export const POOL = 768;
/** What lies in a cell: open air, something to land on, or water. */
export type Ground = 0 | 1 | 2;

/** A row of numbers per instance that only sends what is in use. */
class Row extends THREE.InstancedBufferAttribute {
  private readonly range = { start: 0, count: 0 };
  constructor() { super(new Float32Array(POOL * 4), 4); }
  get data(): Float32Array { return this.array as Float32Array; }
  send(instances: number): void {
    if (!instances) return;
    this.range.count = instances * 4;
    this.updateRanges.length = 0; this.updateRanges.push(this.range);
    this.needsUpdate = true;
  }
}

export class Particles implements SceneLayer {
  /** World place and size. */
  private readonly place = new Row();
  /** Linear colour and emitted share. */
  private readonly tint = new Row();
  /** Axis, angle, age 0..1, shape. */
  private readonly turn = new Row();
  /** Velocity, and a number 0..1 of its own. */
  private readonly fly = new Row();
  /** Light where it started: sky, r, g, b. */
  private readonly light = new Row();
  private readonly life = new Float32Array(POOL * 2);         // left, total
  private readonly size = new Float32Array(POOL);
  private readonly kind = new Uint8Array(POOL);
  private readonly bodies = new Map<StyleId, THREE.InstancedBufferGeometry>();
  private readonly soft = new THREE.InstancedBufferGeometry();
  private readonly meshes = new Map<StyleId, { body: THREE.Mesh; puffs: THREE.Mesh | null }>();
  private count = 0;
  private puffs = 0;
  private limit = POOL;
  private seed = 1;
  private freshPaint = false;
  private readonly spare = new THREE.Vector4();
  /** Seconds of the last step: a bit was that much of its velocity further back. */
  private readonly pace: N = uniform(0);

  /** The look on screen: the first that is drawn after a step. One that is only warmed up is drawn after it. Null before the first picture. */
  look: StyleId | null = null;
  private stepped = true;
  /** Where fetched things fly to. */
  readonly home = new THREE.Vector3();
  /** Set by core once the block table is known. */
  groundAt: (x: number, y: number, z: number) => Ground = () => 0;
  /** A drip or a drop met `ground`. Set by the moments, which draw a ring there. */
  onImpact: (x: number, y: number, z: number, ground: Ground, drip: boolean) => void = () => undefined;

  constructor() {
    const flat = new THREE.PlaneGeometry(1, 1);
    this.soft.setIndex(flat.getIndex()); this.soft.setAttribute("position", flat.getAttribute("position")); this.soft.setAttribute("normal", flat.getAttribute("normal"));
    this.equip(this.soft);
  }
  private equip(g: THREE.InstancedBufferGeometry): void {
    g.setAttribute("place", this.place); g.setAttribute("tint", this.tint); g.setAttribute("turn", this.turn); g.setAttribute("fly", this.fly); g.setAttribute("glint", this.light);
    g.instanceCount = 0;
  }

  setLimit(limit: number): void { this.limit = Math.min(POOL, limit); this.count = Math.min(this.count, this.limit); }
  /** How much a device may throw at once, 1 on a strong desktop. Recipes scale their amounts by it. */
  get share(): number { return Math.min(1, Math.max(0.4, this.limit / 512)); }
  get alive(): number { return this.count; }
  clear(): void { this.count = this.puffs = 0; this.show(); }

  /** Repeatable, so a capture at a fixed moment always shows the same chips. */
  random(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  /** One particle with a given velocity. `scale` multiplies its size, `last` its life. Returns its slot. */
  emit(kind: ParticleKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, paints: Paints, light: THREE.Vector4, scale = 1, last = 1): number {
    const k = NUMBER[kind], m = MOTIONS[k];
    // When the pool is full an old slot is reused: fresh effects matter more than old dust.
    const i = this.count < this.limit ? this.count++ : Math.floor(this.random() * this.limit), j = i * 4;
    const paint = paints[Math.floor(this.random() * paints.length)] ?? WHITE, life = (m.life[0] + this.random() * (m.life[1] - m.life[0])) * last;
    const { place: { data: p }, tint: { data: c }, turn: { data: t }, fly: { data: f }, light: { data: l } } = this;
    p[j] = x; p[j + 1] = y; p[j + 2] = z; p[j + 3] = 0;
    c[j] = paint[0]; c[j + 1] = paint[1]; c[j + 2] = paint[2]; c[j + 3] = m.glow;
    t[j] = this.random() * 6.283; t[j + 1] = this.random() * 6.283; t[j + 2] = 0; t[j + 3] = m.shape + (k === CHIP || k === CHUNK ? cuts.get(paints) ?? 0 : 0);
    f[j] = vx; f[j + 1] = vy; f[j + 2] = vz; f[j + 3] = this.random();
    l[j] = light.x; l[j + 1] = light.y; l[j + 2] = light.z; l[j + 3] = light.w;
    this.life[i * 2] = this.life[i * 2 + 1] = life;
    this.size[i] = (m.size[0] + this.random() * (m.size[1] - m.size[0])) * scale;
    this.kind[i] = k;
    this.freshPaint = true;
    return i;
  }

  /**
   * Throw a handful. `spread` is half the size in blocks of the area they start in, `out` how strongly they fly away
   * from its middle, `up` a push on top.
   */
  burst(kind: ParticleKind, x: number, y: number, z: number, amount: number, paints: Paints, ctx: Pick<RenderContext, "lightAt">, spread = 0.35, out = 1, up = 0, scale = 1): void {
    const m = MOTION[kind], light = ctx.lightAt(x, y, z, this.spare);
    for (let n = 0; n < amount; n++) {
      const a = this.random() * Math.PI * 2, r = (0.3 + this.random() * 0.7) * m.speed * out;
      const ox = (this.random() - 0.5) * 2 * spread, oy = (this.random() - 0.5) * 2 * spread, oz = (this.random() - 0.5) * 2 * spread;
      this.emit(kind, x + ox, y + oy, z + oz, Math.cos(a) * r + ox * 2 * out, m.lift * (0.35 + this.random() * 0.85) + up, Math.sin(a) * r + oz * 2 * out, paints, light, scale);
    }
  }

  /** Moves everything by `dt` seconds. Core calls it once a frame, however many styles draw. */
  step(dt: number): void {
    this.stepped = true; this.pace.value = Math.max(0, dt); if (dt <= 0) { this.show(); return; }
    const p = this.place.data, v = this.fly.data, t = this.turn.data, { life, size, kind, home } = this;
    this.puffs = 0;
    for (let i = 0; i < this.count; i++) {
      const left = (life[i * 2] -= dt);
      if (left <= 0) { this.remove(i--); continue; }
      const k = kind[i], m = MOTIONS[k], j = i * 4, age = 1 - left / life[i * 2 + 1], own = v[j + 3];
      if (k === FETCH) {
        // First a hop, then straight and ever faster into the maker's hand, wherever that is by now.
        const pull = age * age * age, reach = Math.min(1, dt / Math.max(left, dt));
        for (let a = 0; a < 3; a++) { p[j + a] += v[j + a] * dt * (1 - pull) + (home.getComponent(a) - p[j + a]) * Math.max(reach * age, pull * 0.5); }
      } else {
        const drag = Math.exp(-m.drag * dt);
        v[j] *= drag; v[j + 2] *= drag; v[j + 1] = v[j + 1] * drag - m.gravity * dt;
        let sx = 0, sz = 0;
        if (m.sway) { const w = own * 40 + left * 2.7; sx = Math.sin(w) * m.sway; sz = Math.cos(w * 0.83 + own * 9) * m.sway; }
        const ny = p[j + 1] + v[j + 1] * dt, nx = p[j] + (v[j] + sx) * dt, nz = p[j + 2] + (v[j + 2] + sz) * dt;
        const ground = this.groundAt(Math.floor(nx), Math.floor(ny), Math.floor(nz));
        if (k === BUBBLE) {
          if (ground !== 2) { life[i * 2] = 0; if (ground === 0 && own < 0.4) this.onImpact(nx, Math.floor(ny), nz, 2, false); this.remove(i--); continue; }
        } else if ((k === DROP || k === DRIP) && ground && v[j + 1] < 0) {
          if (k === DRIP || own < 0.3) this.onImpact(nx, Math.floor(ny) + 1, nz, ground, k === DRIP);
          this.remove(i--); continue;
        } else if (ground === 1) {
          // Whatever it was heading into stops it; on the floor it hops and then lies still.
          if (v[j + 1] < 0 && this.groundAt(Math.floor(p[j]), Math.floor(ny), Math.floor(p[j + 2])) === 1) {
            v[j + 1] = v[j + 1] < -1.2 ? -v[j + 1] * m.bounce : 0; v[j] *= 0.55; v[j + 2] *= 0.55;
            p[j] += v[j] * dt; p[j + 2] += v[j + 2] * dt;
          } else { v[j] *= -0.3; v[j + 2] *= -0.3; p[j + 1] = ny; }
        } else {
          p[j] = nx; p[j + 1] = ny; p[j + 2] = nz;
          if (ground === 2 && m.gravity > 4) { v[j + 1] = Math.max(v[j + 1], -1.1); v[j] *= 0.9; v[j + 2] *= 0.9; }
        }
      }
      const still = v[j + 1] === 0 && m.bounce > 0;
      if (!still) t[j + 1] += m.spin * dt * (0.6 + own * 0.8);
      t[j + 2] = age;
      if (k === DUST || k === SMOKE) { this.puffs++; p[j + 3] = size[i] * (0.6 + age * 1.1) * Math.min(1, (1 - age) * 2.6); }
      else p[j + 3] = size[i] * Math.min(1, age * 12 + 0.45) * Math.min(1, (1 - age) * 3.5);
    }
    this.show();
  }

  private show(): void {
    for (const g of this.bodies.values()) g.instanceCount = this.count;
    this.soft.instanceCount = this.count;
    this.place.send(this.count); this.turn.send(this.count); this.fly.send(this.count);
    if (this.freshPaint) { this.freshPaint = false; this.tint.send(this.count); this.light.send(this.count); }
  }

  private remove(i: number): void {
    const last = --this.count;
    if (i === last) return;
    for (const r of [this.place, this.tint, this.turn, this.fly, this.light]) r.data.copyWithin(i * 4, last * 4, last * 4 + 4);
    this.life.copyWithin(i * 2, last * 2, last * 2 + 2);
    this.size[i] = this.size[last]; this.kind[i] = this.kind[last];
    this.freshPaint = true;
  }

  attach(style: StyleRenderer, root: THREE.Group, _ctx: RenderContext): void {
    let body = this.bodies.get(style.id);
    if (!body) {
      const cut = shapeGeometry(style.id);
      body = new THREE.InstancedBufferGeometry();
      for (const [name, a] of Object.entries(cut.attributes)) body.setAttribute(name, a);
      this.equip(body);
      this.bodies.set(style.id, body);
    }
    const input = shapeInputs(), paint = varying(attribute("tint", "vec4")), light = varying(attribute("glint", "vec4")).add(paint.a.mul(0.4)), shape = varying(input.turn.w);
    const material = style.objectMaterial({
      key: "particles", diffuseOnly: true, rough: 0.85, doubleSided: true, positionNode: shapePosition(style.id, input), wasNode: positionWorld.sub(varying(input.fly.xyz.mul(this.pace))), lightNode: light, colorNode: looseColor(style.id, paint, shape, varying(positionGeometry.y), style.id === "real" ? { at: varying(positionGeometry), own: varying(input.fly.w) } : undefined),
    });
    const mesh = new THREE.Mesh(body, material);
    mesh.name = "particles"; mesh.frustumCulled = false; mesh.visible = false; mesh.userData.instances = true;
    root.add(mesh);
    let puffs: THREE.Mesh | null = null;
    if (style.id === "real") {
      learnCuts();
      // Dust that light falls through: the one thing a hard shape cannot be here.
      const age = varying(input.turn.z), own = varying(input.fly.w), corner = positionGeometry.xy.mul(2), at = varying(corner), spin = input.turn.y;
      // The same place in the picture, once the card has been turned.
      const seen = varying(vec2(corner.x.mul(cos(spin)).sub(corner.y.mul(sin(spin))), corner.x.mul(sin(spin)).add(corner.y.mul(cos(spin)))));
      puffs = new THREE.Mesh(this.soft, style.objectMaterial({
        key: "puffs", diffuseOnly: true, rough: 1, opacity: 0.99, positionNode: puffPosition(input), lightNode: light,
        colorNode: Fn(() => {
          useTurnedNormal();
          // A round cloud with a torn rim: three lobes that belong to this puff alone.
          const lobe = at.sub(vec2(own.mul(9).sin(), own.mul(17).cos()).mul(0.34)).length(), bite = at.sub(vec2(own.mul(31).sin(), own.mul(23).cos()).mul(0.5)).length();
          const body = smoothstep(0.1, 1, at.length()).oneMinus().mul(smoothstep(0.15, 0.95, lobe).oneMinus().mul(0.7).add(smoothstep(0.1, 0.8, bite).oneMinus().mul(0.5)));
          // It is round to the light of the room: one side of it lies toward the lamp and the other in its own shade. And it wears away from its rim, not all at once.
          const bulge = sqrt(max(dot(seen, seen).oneMinus(), 0)); normalLocal.assign(normalize(normalLocal.mul(0.6).add(viewRow(0).mul(seen.x)).add(viewRow(1).mul(seen.y)).add(viewRow(2).mul(bulge.mul(0.5)))));
          return vec4(paint.rgb, max(body.sub(age.mul(0.24)), 0).mul(age.mul(-0.85).add(1)).mul(0.68).min(0.6));
        })(),
      }));
      puffs.name = "puffs"; puffs.frustumCulled = false; puffs.visible = false; puffs.renderOrder = 4;
      root.add(puffs);
    }
    this.meshes.set(style.id, { body: mesh, puffs });
  }

  update(style: StyleId, _frame: FrameView): void {
    if (this.stepped) { this.stepped = false; this.look = style; }
    const m = this.meshes.get(style);
    if (!m) return;
    m.body.visible = this.count > 0;
    if (m.puffs) m.puffs.visible = this.puffs > 0;
  }

  detach(style: StyleId): void { this.meshes.delete(style); }
  dispose(): void { for (const g of this.bodies.values()) g.dispose(); this.bodies.clear(); this.soft.dispose(); }
}

const WHITE: readonly [number, number, number] = [1, 1, 1];

/**
 * Colour of a loose thing. Toon's sparks are filings of its brass; everywhere else a spark is hot. Toon's shards, whose
 * height above their own rim is `height`, take some of the wire of their block with them, so they stand out on any ground.
 * `piece`, for what flies off a block in Real: the place on it before it was turned, and its own number.
 */
export function looseColor(style: StyleId, paint: N, shape: N, height?: N, piece?: { at: N; own: N }): N {
  return Fn(() => {
    if (style === "real") useTurnedNormal();
    const streak = step(2.5, shape).mul(step(shape, 3.5));
    // Pixel has flat light, so dust in the colour of its ground would vanish on it.
    const shard = height && style === "toon" ? mix(paint.rgb.mul(1.3).add(0.05), rgb("#ffdf9a"), smoothstep(0.075, 0.055, abs(height)).mul(step(shape, 0.5)).mul(0.9)) : paint.rgb;
    const base = vec3(style === "toon" ? mix(shard, rgb("#ffd67a"), streak.mul(0.75)) : style === "pixel" ? mix(paint.rgb, rgb("#fff0d4"), step(3.5, shape).mul(0.42)) : paint.rgb).toVar();
    if (style === "real" && piece) {
      // One side of a chip is the old skin of its block. The others are fresh breaks: stone pale, wood in long fibres, soil dark and damp.
      const splinter = isCut(shape, CUT.splinter).toVar(), clod = isCut(shape, CUT.clod), lock = isCut(shape, CUT.hair).toVar(), hard = step(shape, 0.5).mul(step(paint.a, 0.01)).mul(lock.oneMinus()), skin = smoothstep(0.08, 0.2, piece.at.y);
      const speck = floor(piece.at.mul(mix(vec3(9), vec3(26, 26, 1.6), splinter)).add(piece.own.mul(40))), tone = fract(sin(dot(speck, vec3(12.9, 78.2, 37.7))).mul(43758.5)), grey = vec3(dot(base, vec3(0.2126, 0.7152, 0.0722)));
      const fresh = mix(mix(mix(base, grey, 0.25).mul(1.32), base.mul(1.25), splinter), base.mul(0.78), clod);
      base.assign(mix(base, mix(fresh, base.mul(0.9), skin).mul(tone.mul(0.34).add(0.83)), hard));
      // Hair is dark at its root and bleached at its tip.
      base.mulAssign(mix(float(1), smoothstep(-0.5, 0.5, piece.at.z).mul(0.5).add(0.85), lock));
    }
    if (style === "real") {
      // Air under water is a thin bright rim round the colour of the water behind it, with one small light at the top. Bubbles are the only beads that glow this much.
      const facing = abs(cameraViewMatrix.mul(vec4(normalize(normalLocal), 0)).z), air = step(abs(shape.sub(2)), 0.5).mul(step(0.3, paint.a)).mul(step(paint.a, 0.4)), top = smoothstep(0.86, 0.94, normalize(normalLocal).dot(vec3(0.27, 0.9, 0.34)));
      base.assign(mix(base, mix(base.mul(vec3(0.1, 0.34, 0.36)), base.mul(0.75), smoothstep(0.8, 0.3, facing).max(top)), air));
    }
    // Fresh breaks lie in no corner of their own, so Real would show them too bright; its lamps burn brighter instead.
    return style === "real" ? base.mul(paint.a.mul(3.4).add(mix(float(0.7), float(1), step(0.01, paint.a)))) : base.mul(paint.a.add(1));
  })();
}
