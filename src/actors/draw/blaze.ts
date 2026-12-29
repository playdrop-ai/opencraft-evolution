/**
 * Fire on somebody who burns, one draw for everybody. A few cards of flame around the body: drawn in the Pixel look, worked out in Voxel and Toon. In the Real look
 * one card a body, through which one looks into a body of gas (`blaze-gas.ts`) around its limbs as they are posed (`blaze-limbs.ts`).
 */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import type { StyleId } from "../../contract";
import type { FrameNodes, N } from "../../render/types";
import { cell as light } from "../../render/styles/real/cell";
import { burning } from "../../render/styles/real/flame";
import { tileOf } from "../../art/tiles";
import { SIDE } from "../../art/tiles/tile";
import type { Mover } from "../people/motion";
import type { Stand } from "../people/skin";
import { bodyFire, climbAt, RISE } from "./blaze-gas";
import { LIMBS, posed, standing } from "./blaze-limbs";
import { actorMaterial, type MaterialFactory } from "./materials";
import { EYE_FROM, EYE_FULL } from "./nodes";

const { attribute, cameraPosition, cross, float, floor, Fn, mix, mx_noise_float, normalize, positionGeometry, positionView, smoothstep, step, texture, uniformArray, varying, vec2, vec3, vec4 } = TSL as unknown as Record<string, N>;

/** People on fire at once. */
const MOST = 12, BEATS = 8;
/** Cards of one fire: middle, half width, height, how far toward the eye. In the Pixel look: which way the card looks instead. */
const CARDS = [[0.02, 0.6, 1.9, -0.3], [-0.05, 0.56, 1.3, 0.12], [0.06, 0.5, 0.9, 0.34]] as const;
const SIDES = [0, 1, 2, 3].map((q) => [q * Math.PI / 2, 1.6] as const);

/** Real: seconds between two pictures beyond which the last one is no help, and how far a body can get in one: whoever got further was put there. */
const LONGEST = 0.25, STEP = 0.6, FASTEST = 60;
/** Real: metres that gas stays behind a running body for each metre it climbs, at most, and seconds in which it follows a change of pace. */
const TRAILS = 0.3, FOLLOWS = 0.14;
/** Real: a clock starts within so many seconds. Far from 0 the folds of the gas would move in jerks. */
const TURN = 64;
/** Real: how many of those who burn light up what is around them, and how bright fire has to be for the camera (`burning`) when daylight drowns that. */
const LAMPS = 2, DROWNED = 6;
/** What is known of one fire from the last picture. It goes by who burns, never by their place in a list, which is sorted anew in every frame. */
interface Past { x: number; y: number; z: number; clock: number; vx: number; vz: number; tick: number }

/** Real: one square a body. What it covers and where it stands is for `bodyFire` to say. */
function pane(fires: Float32Array, past: Float32Array, wind: Float32Array): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry(); g.instanceCount = 0;
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals();
  for (const [name, data, size] of [["fire", fires, 4], ["past", past, 4], ["wind", wind, 3]] as const) g.setAttribute(name, new THREE.InstancedBufferAttribute(data, size).setUsage(THREE.StreamDrawUsage));
  return g;
}
function cards(pixel: boolean, fires: Float32Array): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry(), spot: number[] = [], card: number[] = [], index: number[] = [];
  (pixel ? SIDES : CARDS).forEach((c, n) => {
    const b = spot.length / 3; index.push(b, b + 1, b + 2, b, b + 2, b + 3);
    for (const [u, v] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) { spot.push(u, v, n); card.push(...(pixel ? [c[0], c[1], 0, 0] : c as unknown as number[])); }
  });
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(spot), 3)); g.setAttribute("card", new THREE.BufferAttribute(new Float32Array(card), 4)); g.setIndex(index);
  // The material starts from a local normal before turning the card to the eye.
  g.computeVertexNormals();
  g.setAttribute("fire", new THREE.InstancedBufferAttribute(fires, 4).setUsage(THREE.StreamDrawUsage)); g.instanceCount = 0;
  return g;
}
function drawing(): THREE.DataTexture {
  const data = new Uint8Array(new ArrayBuffer(SIDE * SIDE * BEATS * 4));
  for (let b = 0; b < BEATS; b++) { const t = tileOf("flames", b); for (let i = 0; i < SIDE * SIDE; i++) data.set([t.rgb[i * 3], t.rgb[i * 3 + 1], t.rgb[i * 3 + 2], t.alpha[i]], (b * SIDE * SIDE + i) * 4); }
  const x = new THREE.DataTexture(data, SIDE, SIDE * BEATS); x.colorSpace = THREE.SRGBColorSpace; x.needsUpdate = true;
  return x;
}

export class Blaze {
  private readonly fires = new Float32Array(MOST * 4);
  private readonly looks = new Map<StyleId, { mesh: THREE.Mesh; sheet: THREE.Texture | null }>();
  private count = 0;
  /** Real, for each fire: how far off its body was in the last picture with the seconds since then, and how its gas leans, with its own clock. */
  private readonly past = new Float32Array(MOST * 4); private readonly wind = new Float32Array(MOST * 3);
  private readonly known = new Map<number, Past>();
  /** Real: where the limbs of each of them are, and whose were laid down last, or -1. */
  private readonly limbs = Array.from({ length: MOST * LIMBS }, () => new THREE.Vector4()); private readonly places = uniformArray(this.limbs, "vec4") as N; private placed = -1;
  private clock: { value: unknown } | null = null; private now = NaN; private tick = 0;
  /** Seconds since the last picture, or -1 if this one does not go on from it. */
  private since = -1;
  /** Looks that were shown since the last count began. The lamps of the Real look only listen while it is among them. */
  private readonly shown = new Set<StyleId>(); private lamps: MaterialFactory["carriedLamps"]; private lighting = false;

  attach(style: StyleId, factory: MaterialFactory, root: THREE.Object3D, frame: Pick<FrameNodes, "time"> & Partial<Pick<FrameNodes, "resolution">>): void {
    this.clock = frame.time as unknown as { value: unknown };
    if (style === "real") { this.lamps = factory.carriedLamps; this.mount(style, pane(this.fires, this.past, this.wind), this.gas(factory, frame.resolution?.y as N | undefined), root, null); return; }
    const pixel = style === "pixel", sheet = pixel ? drawing() : null, time = frame.time as N;
    const fire = attribute("fire", "vec4") as N, card = attribute("card", "vec4") as N, p = positionGeometry as N, seed = fire.w as N;
    const away = cameraPosition.sub(fire.xyz).mul(vec3(1, 0, 1)) as N, to = normalize(away.add(vec3(1e-4, 0, 0))) as N, right = cross(vec3(0, 1, 0), to) as N;
    // Around the body in the Pixel look, turned to the eye elsewhere.
    const out = vec3(card.x.sin(), 0, card.x.cos()) as N, along = vec3(card.x.cos(), 0, card.x.sin().negate()) as N;
    const position = (pixel ? fire.xyz.add(out.mul(0.36)).add(along.mul(p.x.mul(0.5))).add(vec3(0, p.y.mul(card.y), 0)) : fire.xyz.add(right.mul(p.x.mul(card.y).add(card.x))).add(to.mul(card.w)).add(vec3(0, p.y.mul(card.z), 0))) as N;
    const at = varying(vec4(p.x, p.y, p.z, seed), "vFire") as N, size = varying(vec2(card.y, card.z), "vFireSize") as N;
    let color: N, there: N;
    if (sheet) {
      const beat = floor(time.mul(11).add(at.w.mul(3)).add(at.z.mul(5))).mod(BEATS) as N, c = texture(sheet).sample(vec2(at.x.mul(0.499).add(0.5), at.y.mul(0.999).oneMinus().add(beat).div(BEATS))) as N;
      color = c.rgb.mul(c.rgb.sqrt()).mul(0.85); there = step(0.5, c.a) as N;
    } else {
      // Blocks of flame in the Voxel look: every place takes the value of the middle of its cell.
      const cell = vec2(0.05) as N, place = at.xy.mul(size) as N, q = (style === "voxel" ? floor(place.div(cell)).add(0.5).mul(cell) : place) as N, u = q.x.div(size.x) as N, v = q.y.div(size.y) as N, t = time.mul(style === "toon" ? 1.5 : 1.9).add(at.w.mul(7)) as N;
      const n = mx_noise_float(vec3(q.x.mul(4.6).add(at.z.mul(5)), q.y.mul(2.4).sub(t.mul(1.35)), t.mul(0.35).add(at.w))).add(mx_noise_float(vec3(q.x.mul(10).sub(at.z), q.y.mul(5).sub(t.mul(2.6)), t.mul(0.6))).mul(0.5)) as N;
      // Tongues that thin out and tear off toward the top.
      const heat = u.abs().div(v.oneMinus().max(0.02).pow(0.55).mul(smoothstep(-0.25, 0.2, v))).oneMinus().mul(0.85).add(n.mul(1.05)).sub(v.mul(0.5)).sub(0.14) as N;
      const ramp = (a: N, b: N, c: N, d: N, soft: number): N => mix(mix(mix(a, b, smoothstep(float(0.34 - soft), float(0.34 + soft), heat)), c, smoothstep(float(0.62 - soft), float(0.62 + soft), heat)), d, smoothstep(float(0.95 - soft), float(0.95 + soft), heat)) as N;
      color = ramp(vec3(0.52, 0.05, 0.008), vec3(0.8, 0.13, 0.012), vec3(0.86, 0.3, 0.025), vec3(0.9, 0.58, 0.14), style === "toon" ? 0.012 : 0.001);
      there = step(0.27, heat) as N;
    }
    const normal = positionView.negate().normalize() as N, none = float(0) as N;
    const m = actorMaterial(factory, {
      look: style, pass: "solid", position, was: undefined, normal, color, rough: float(1), metal: none, sheen: none, glow: color, open: float(1), light: vec4(0, 1, 1, 1), shed: vec3(0),
      opacity: float(1), shine: none, substance: TSL.int(1), clear: there.mul(smoothstep(EYE_FROM, EYE_FULL, positionView.length())),
    }, `fire-${style}`);
    this.mount(style, cards(pixel, this.fires), m, root, sheet);
  }
  /** Real: gas that shines by itself, and nothing shines on it. */
  private gas(factory: MaterialFactory, rows: N | undefined): THREE.Material {
    const fire = attribute("fire", "vec4") as N, wind = attribute("wind", "vec3") as N, none = float(0) as N, f = bodyFire({ foot: fire.xyz, own: fire.w, clock: wind.z, drift: wind.xy, past: attribute("past", "vec4") as N, limbs: this.places, most: MOST, rows });
    const m = actorMaterial(factory, {
      look: "real", pass: "solid", position: f.position, was: f.was, normal: positionView.negate().normalize(), color: vec3(0), rough: float(1), metal: none, sheen: none, glow: f.light, open: float(1), light: vec4(0, 1, 1, 1), shed: f.light,
      opacity: float(1), shine: none, substance: TSL.int(1), clear: f.hit,
      // What the light of the style leaves behind for the passes after it. It is not asked here, so this says that none of it is the sun's or soft.
      thin: Fn(() => { light.soft.assign(vec3(0)); light.sun.assign(0); return none; })() as N,
    }, "fire-real") as THREE.NodeMaterial;
    m.lights = false; (m as unknown as Record<string, N>).depthNode = f.depth;
    return m;
  }
  private mount(style: StyleId, cards: THREE.InstancedBufferGeometry, m: THREE.Material, root: THREE.Object3D, sheet: THREE.Texture | null): void {
    m.side = THREE.DoubleSide;
    const mesh = new THREE.Mesh(cards, m); mesh.name = `fire-${style}`; mesh.visible = false; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
    root.add(mesh); this.looks.set(style, { mesh, sheet });
  }
  begin(): void {
    const now = Number(this.clock?.value ?? NaN), since = now - this.now;
    // A clock that ran back is that of another world. After a long wait the last picture shows nothing of use either. One that stands still is a pause: nothing moves.
    this.since = since >= 0 && since <= LONGEST ? since : -1; this.now = now; this.tick++; this.count = 0; this.placed = -1;
    for (const [id, p] of this.known) if (this.since < 0 || p.tick < this.tick - 1) this.known.delete(id);
    this.lighting = this.shown.has("real") && (burning.value as number) < DROWNED; this.shown.clear();
  }
  /** Somebody burns here, with their feet at this place. Says how far the gas has climbed, for the body to show the same gas (`blaze-body.ts`), or 0 if there is no fire left for them. */
  add(x: number, y: number, z: number, id: number): number {
    this.placed = -1; if (this.count >= MOST) return 0;
    const i = this.count++, own = (id * 0.618) % 1; this.fires.set([x, y, z, own], i * 4);
    // The shader finds these rows by what stands in the first of them, so that is what it gets of the fire itself: as exact, and no more.
    standing(this.limbs, i * LIMBS); this.limbs[i * LIMBS].fromArray(this.fires, i * 4); this.placed = i;
    const clock = this.follow(i, x, y, z, id, own);
    // One's own numbers for hands end on 0 to 3 over a multiple of 4, and those of others on 0 and 1. The flame hangs at the hips: from there it lights the ground all around.
    if (this.lighting && i < LAMPS) this.lamps?.show(id * 4 + 10, "torch", { place: [x, y + 0.5, z], spin: [0, 0, 0, 1], zoom: 1 });
    return climbAt(clock);
  }
  /** Real: how the body of the last one that was added stands. Without this the fire takes it to stand upright with its arms down. `bony`: one can see between its bones. `plain`: it shows no fire on itself, as players do not. */
  pose(mover: Mover, stand: Stand, bony: boolean, plain = false): void {
    if (this.placed < 0) return;
    const at = this.placed * LIMBS, foot = this.limbs[at]; posed(this.limbs, at, mover, stand, foot.x, foot.y, foot.z, bony, plain);
  }
  /** Tells the shader where this body was in the last picture. Whoever was not in it, or was put somewhere else since, has no such place: the gas begins anew there. */
  private follow(i: number, x: number, y: number, z: number, id: number, own: number): number {
    const dt = Math.max(0, this.since), before = this.known.get(id), p: Past = before ?? { x, y, z, clock: ((Number.isFinite(this.now) ? this.now : 0) % TURN) + Math.abs(own) * 17, vx: 0, vz: 0, tick: this.tick };
    const dx = p.x - x, dy = p.y - y, dz = p.z - z, went = before !== undefined && before.tick === this.tick - 1 && Math.hypot(dx, dy, dz) <= STEP + FASTEST * dt;
    if (!went) p.vx = p.vz = 0;
    else if (dt > 0) { const k = 1 - Math.exp(-dt / FOLLOWS); p.vx += (-dx / dt - p.vx) * k; p.vz += (-dz / dt - p.vz) * k; p.clock += dt; }
    p.x = x; p.y = y; p.z = z; p.tick = this.tick; this.known.set(id, p);
    // Air holds back what has left the body. At a run that is a lean, at any greater speed no more than a strong one.
    const pace = Math.hypot(p.vx, p.vz) / RISE, lean = -TRAILS / (TRAILS * 2 + pace) / RISE;
    if (went) this.past.set([dx, dy, dz, dt], i * 4); else this.past.set([0, 0, 0, -1], i * 4);
    this.wind.set([p.vx * lean, p.vz * lean, p.clock], i * 3);
    return p.clock;
  }
  show(style: StyleId): void {
    const l = this.looks.get(style); if (!l) return;
    this.shown.add(style);
    const g = l.mesh.geometry as THREE.InstancedBufferGeometry; l.mesh.visible = this.count > 0; g.instanceCount = this.count;
    if (this.count) for (const name of ["fire", "past", "wind"]) { const a = g.getAttribute(name) as THREE.InstancedBufferAttribute | undefined; if (a) a.needsUpdate = true; }
  }
  detach(style: StyleId): void {
    const l = this.looks.get(style); if (!l) return;
    if (style === "real") { this.lamps = undefined; this.known.clear(); }
    l.mesh.removeFromParent(); l.mesh.geometry.dispose(); (l.mesh.material as THREE.Material).dispose(); l.sheet?.dispose(); this.looks.delete(style); this.shown.delete(style);
  }
}
