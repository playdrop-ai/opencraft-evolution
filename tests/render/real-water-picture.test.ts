/**
 * A small pool of blocks with a window and a wall of ice, drawn on the processor by the whole shaders of water and glass as the graphics card gets them, over a picture of
 * the same blocks. So a test can ask what an eye would see: whether a wall stands in the water upside down, whether a lamp keeps its colour through ice, and whether
 * anything shines where there is no light.
 *
 * Left out: shadow maps, clouds and the air, which have tests of their own, and photographs, for which their mean colours stand.
 */
import * as THREE from "three/webgpu";
import { beforeAll, describe, expect, it } from "vitest";
import { BLOCK } from "../../src/content/blocks";
import { decodeTerrain } from "../../src/render/core/decode";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { rememberNodeTypes } from "../../src/render/core/node-types";
import { Fluids } from "../../src/render/styles/real/fluids";
import { buildLooks } from "../../src/render/styles/real/looks";
import { TILES } from "../../src/render/styles/real/stuff";
import { Submerged } from "../../src/render/styles/real/submerged";
import { float, select, vec3, vec4, type N } from "../../src/render/styles/real/tsl";
import { View } from "../../src/render/styles/real/view";
import { cameraFor, luma, type V3 } from "./fire-rig";
import { Boxes, MIDNIGHT, NOON, Rig, colours } from "./light-rig";
import { Stages, type Numbers } from "./stage-run";

/* eslint-disable @typescript-eslint/no-explicit-any */
rememberNodeTypes();
const W = 96, H = 54, LEVEL = 60.875, FAR = 300, NEAR = 0.05;
const NORMALS: readonly V3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const isWater = (state: number): boolean => (state & 1023) === BLOCK.water, isClear = (state: number): boolean => { const id = state & 1023; return id === BLOCK.glass || id === BLOCK.amber_glass || id === BLOCK.ice; };

/** Sixteen metres of water, one deep on the left and three on the right, between stone banks. Behind it a wall of red brick, and beside the eye room for a window. */
function pool(): Boxes {
  const b = new Boxes(60); b.fill([-8, 60, -16], [8, 60, -3], "water").fill([-2, 58, -16], [8, 59, -3], "water");
  b.fill([-6, 61, -18], [0, 64, -17], "bricks"); return b;
}
interface Scene { eye: V3; at: V3; phase: number; /** Light that falls on the land, by the side it lies on. */ sky: number; sun: number; under?: boolean; lamp?: { at: V3; color: V3 }; high?: boolean; mirror?: boolean;
  /** What stands in the sky, where it is not that of the land: a cave has a dark floor and a bright mouth. */ dome?: number; /** A flame: the lamp is not in the picture and has no depth. */ flame?: boolean; /** No way out for the eye, as `air.ts` finds it. */ shut?: boolean;
  /** Camps for a tier that cannot mirror them: place and strength. */ camps?: THREE.Vector4[]; /** Something keeps the sun from the bed and not from the water over it. */ shade?: boolean; /** Clouds, from 0.4 to 1 for none. */ cloud?: number; /** As WebGL draws it, where `quick` in shadows.ts knows nothing of a place. */ webgl?: boolean }
interface Hit { x: number; y: number; p: V3; face: number; state: number; cell: V3 }

class Pool {
  readonly picture = new Float32Array(W * H * 4); readonly deep = new Float32Array(W * H * 4); readonly water: Hit[] = []; readonly glass: Hit[] = [];
  /** What the shaders made of it, three numbers a pixel; everywhere else it is the picture. */
  readonly out: Float32Array;
  constructor(readonly world: Boxes, readonly scene: Scene, frames = 24) {
    const { eye, at, phase, under = false, high = true, mirror = true } = scene, camera = cameraFor({ eye, at, w: W, h: H }), rig = high ? new Rig(world, eye, phase, true) : null, own = rig ?? new Rig(world, eye, phase, true), { sky } = own;
    if (rig) rig.run(frames);
    Object.assign(sky, { clouds: () => vec4(0), cloudsPlain: () => vec4(0) }, scene.cloud ? { cloudShade: () => float(scene.cloud) } : {}); this.see(camera);
    const sunny = (at: N, far: N): N => (scene.shade ? select(at.y.lessThan(LEVEL - 0.01), float(0), far) : far);
    const view = new View(); view.update(camera, W, H, false);
    const nodes = new FrameUniforms().nodes; nodes.underwater.value = under ? 1 : 0; nodes.time.value = 7;
    const data = (a: Float32Array, soft: boolean): THREE.DataTexture => { const t = new THREE.DataTexture(a, W, H, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = soft ? THREE.LinearFilter : THREE.NearestFilter; return t; };
    const looks = buildLooks(), tone = TILES.ice.mean;
    const stuff = { layer: (n: "ice" | "glass_smudge") => TILES[n].layer, facts: () => vec4(0.4, 0.004, 0.3, 1), mean: () => vec4(...tone, 0.1), read: () => vec4(...tone, 0.4), tile: () => ({ albedo: vec3(...tone), height: float(0.4), normal: vec3(0, 0, 1), rough: float(0.1), ao: float(1) }) };
    const fluids = new Fluids({
      vertex: decodeTerrain(), nodes, sky, view, looks, noise: sky.noise, stuff: stuff as never, bounce: rig ? rig.volume : null, solid: data(this.picture, true), depth: data(this.deep, false), mirror, lights: scene.camps ? ({ spots: scene.camps } as never) : null, webgpu: !scene.webgl,
      shadows: { visible: (w: N, _f: N, _n: N, far: N) => sunny(w, far), quick: (w: N, far: N) => (scene.webgl ? far : sunny(w, far)) } as never, air: { see: (c: N) => c, dimSky: (c: N) => c, openness: float(scene.shut ? 0 : 1), mist: null, water: new Submerged(sky, nodes, float(scene.shut ? 0 : 1)), unveil: (c: N) => vec4(c, 1) } as never,
    });
    this.out = Float32Array.from({ length: W * H * 3 }, (_, i) => this.picture[Math.floor(i / 3) * 4 + (i % 3)]);
    this.shade(fluids.water.fragmentNode, this.water, camera, own); this.shade(fluids.glass.fragmentNode, this.glass, camera, own);
  }

  /** Looks along every pixel through the blocks: what is solid goes into the picture, what is clear is noted. */
  private see(camera: THREE.PerspectiveCamera): void {
    const { scene, world } = this, e = scene.eye, v = new THREE.Vector3(), tan = Math.tan((70 * Math.PI) / 360), table = colours(), ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion), dome = [9, 13, 20].map((c) => (c * (scene.dome ?? scene.sky)) / 40);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      v.set((((x + 0.5) / W) * 2 - 1) * tan * (W / H), (1 - ((y + 0.5) / H) * 2) * tan, -1).normalize().applyQuaternion(camera.quaternion);
      const d = [v.x || 1e-9, v.y || 1e-9, v.z || 1e-9] as const, at = (t: number): V3 => [e[0] + d[0] * t, e[1] + d[1] * t, e[2] + d[2] * t], cell = e.map(Math.floor) as [number, number, number]; let t = 0, was = world.get(...cell), metres = FAR, light: readonly number[] = dome, noted = false;
      // The water is not full to the brim, so its top is met on the way and not at the border of a cell.
      const top = (LEVEL - e[1]) / d[1];
      for (let i = 0; i < 240 && t < 120; i++) {
        const next = [0, 1, 2].map((k) => (cell[k] + (d[k] > 0 ? 1 : 0) - e[k]) / d[k]), k = next.indexOf(Math.min(...next)), end = next[k];
        if (isWater(was) && !isWater(world.get(cell[0], cell[1] + 1, cell[2])) && top > t && top < end && !noted) { this.water.push({ x, y, p: at(top), face: 2, state: was, cell: [...cell] }); noted = true; }
        t = end; cell[k] += d[k] > 0 ? 1 : -1; const now = world.get(...cell), face = k * 2 + (d[k] > 0 ? 1 : 0), id = now & 1023;
        if (isClear(now) && id !== (was & 1023) && !noted) { this.glass.push({ x, y, p: at(t), face, state: now, cell: [...cell] }); noted = true; }
        if (id && !isWater(now) && !isClear(now) && !(scene.flame && id === BLOCK.lantern)) {
          const n = NORMALS[face], p = at(t), line = id * 24 + (face === 2 ? 8 : face === 3 ? 16 : 0); let shade = [1, 1, 1].map(() => scene.sky * (0.6 + 0.4 * n[1]) + scene.sun * Math.max(0, n[0] * 0.4 + n[1] * 0.75 + n[2] * 0.5));
          if (scene.lamp) { const to = scene.lamp.at.map((c, i2) => c - p[i2]), far2 = to[0] ** 2 + to[1] ** 2 + to[2] ** 2, slant = Math.max(0, (to[0] * n[0] + to[1] * n[1] + to[2] * n[2]) / Math.sqrt(far2)); shade = shade.map((s, c) => s + (scene.lamp!.color[c] * 72 * slant) / (far2 + 1)); }
          light = scene.lamp && id === BLOCK.lantern ? scene.lamp.color.map((c) => c * 20) : shade.map((s, c) => (s * table[line + c]) / Math.PI); metres = t * v.dot(ahead); break;
        }
        was = now;
      }
      const o = (y * W + x) * 4; this.picture.set([light[0], light[1], light[2], 1], o); this.deep.set([(FAR - (NEAR * FAR) / Math.min(metres, FAR)) / (FAR - NEAR), 0, 0, 1], o);
    }
  }
  private shade(node: N, hits: readonly Hit[], camera: THREE.PerspectiveCamera, rig: Rig): void {
    if (!hits.length) return;
    // The rig hands on the colour that a material is told, so the whole shader goes where that is asked for.
    const m = new THREE.NodeMaterial(), g = new THREE.BufferGeometry(); m.lights = m.fog = false; m.colorNode = node; g.setAttribute("position", new THREE.BufferAttribute(new Uint32Array(16), 4));
    const st = new Stages(m, g, camera), cpu = (st.pixel as any).cpu; cpu.stores = (rig.cpu as any).stores; Object.assign(cpu.clock.renderer, { getRenderTarget: () => null, getDrawingBufferSize: (v: THREE.Vector2) => v.set(W, H), getPixelRatio: () => 1 });
    const { world, scene } = this, beside = (c: V3, by: V3): number => world.get(c[0] + by[0], c[1] + by[1], c[2] + by[2]), light = scene.sky || scene.sun ? 1 : 0;
    const rows = hits.map((h) => {
      const [ox, oy, oz] = h.p, axis = h.face >> 1, along: readonly [V3, V3] = axis === 0 ? [[0, 0, 1], [0, 1, 0]] : axis === 1 ? [[1, 0, 0], [0, 0, 1]] : [[1, 0, 0], [0, 1, 0]], sides = [along[0].map((c) => -c), along[0], along[1].map((c) => -c), along[1]] as unknown as V3[]; let masks = 0;
      sides.forEach((s, i) => { const next = beside(h.cell, s); if (next === 0) masks |= 1 << i; else if ((next & 1023) !== (h.state & 1023)) masks |= 16 << i; });
      const near = scene.lamp ? Math.max(0, 14 - Math.abs(scene.lamp.at[0] - ox) - Math.abs(scene.lamp.at[1] - oy) - Math.abs(scene.lamp.at[2] - oz)) / 15 : 0, lamp = scene.lamp ? scene.lamp.color.map((c) => near * c ** 0.45) : [0, 0, 0];
      return { v_terrainFlat: [(h.state & 1023) | (h.face << 16), masks], v_terrainUv: [axis === 0 ? oz : ox, axis === 1 ? oz : oy, 1], v_terrainLight: [light, ...lamp], v_terrainWorld: h.p, v_waterWorld: h.p, v_bankUV: [ox - Math.floor(ox), oz - Math.floor(oz)], fragCoord: [h.x + 0.5, h.y + 0.5, 0.5, 1], lod: [0] } as Record<string, readonly number[]>;
    });
    const given: Record<string, Numbers> = {};
    for (const s of st.pixel.inputs) { const a = given[s.name] = new (s.whole ? Uint32Array : Float32Array)(hits.length * s.size); if (!/front/i.test(s.name)) rows.forEach((r, i) => { const from = r[s.name]; if (!from) throw new Error(`Nothing is known of ${s.name}`); a.set(from.slice(0, s.size), i * s.size); }); }
    const { color } = st.pixel.run(given, hits.length); hits.forEach((h, i) => this.out.set(color.subarray(i * 4, i * 4 + 3), (h.y * W + h.x) * 3));
  }

  at(x: number, y: number): number[] { const i = (Math.round(y) * W + Math.round(x)) * 3; return [...this.out.subarray(i, i + 3)]; }
  mean(hits: readonly Hit[], where: (h: Hit) => boolean = () => true): number[] { const some = hits.filter(where), sum = [0, 0, 0]; for (const h of some) this.at(h.x, h.y).forEach((c, i) => { sum[i] += c / some.length; }); return sum; }
  get text(): string { const all = [...this.water, ...this.glass], most = Math.max(...all.map((h) => luma(this.at(h.x, h.y)))); const rows = Array.from({ length: H }, () => Array.from({ length: W }, () => " ")); for (const h of all) rows[h.y][h.x] = ".:-=+*#%@"[Math.min(8, Math.floor((luma(this.at(h.x, h.y)) / Math.max(most, 1e-9)) ** 0.45 * 9))]; return `most ${most.toFixed(4)}\n${rows.map((r) => r.join("")).join("\n")}`; }
}

const EYE: V3 = [0.5, 62.6, 1.5], AT: V3 = [0, 60.4, -9], LAMP = { at: [3.5, 61.5, -16.5] as V3, color: [1, 0.72, 0.36] as V3 };
const day = { phase: NOON, sky: 40, sun: 130 }, night = { phase: MIDNIGHT, sky: 0.12, sun: 0.4 };
/** Inside the ground, at any hour. */
const dark = (phase: number) => ({ phase, sky: 0, sun: 0, shut: true });
const lantern = (b: Boxes): Boxes => { b.put(3, 61, -17, "lantern"); return b; };
/** Clear panes on the left and ice on the right, one block thick, between the eye and the pool. */
const window = (b: Boxes): Boxes => b.fill([-4, 61, -2], [0, 64, -2], "glass").fill([1, 61, -2], [5, 64, -2], "ice");
/** The pool under a roof and between walls, shut or with a wide mouth at its far end, and if asked a pane on the left and ice on the right. */
const hall = (mouth: boolean): Boxes => { const b = pool().fill([-12, 66, -22], [12, 68, 6], "stone").fill([-12, 61, -22], [-9, 66, 6], "stone").fill([9, 61, -22], [12, 66, 6], "stone").fill([-12, 61, 4], [12, 66, 6], "stone"); return mouth ? b : b.fill([-12, 61, -22], [12, 66, -19], "stone"); };
const cave = (): Boxes => hall(false).fill([-4, 61, -2], [-2, 64, -2], "glass").fill([2, 61, -2], [5, 64, -2], "ice");
const most = (p: Pool, hits: readonly Hit[]): number => Math.max(...hits.map((h) => luma(p.at(h.x, h.y))));
/** Where a flat pool would show what stands on the plane `z`. */
const mirrorsAt = (h: Hit, z: number): { x: number; y: number } => { const s = (z - h.p[2]) / (h.p[2] - EYE[2]); return { x: h.p[0] + (h.p[0] - EYE[0]) * s, y: LEVEL + (EYE[1] - LEVEL) * s }; };
const behind = (p: Pool, h: Hit): number[] => [...p.picture.subarray((h.y * W + h.x) * 4, (h.y * W + h.x) * 4 + 3)];
/** The lead between two panes is within a hand of the border of a cell. */
const onPane = (h: Hit): boolean => { const u = h.p[0] - Math.floor(h.p[0]), v = h.p[1] - Math.floor(h.p[1]); return Math.min(u, 1 - u, v, 1 - v) > 0.12; };
/** The water in line with the lamp, and beside it. Both lie over the deep, so the bed has no part in it. */
const roads = (p: Pool): [number[], number[]] => { const far = (h: Hit): boolean => h.p[2] < -7 && h.p[2] > -14; return [LAMP.at[0], 0].map((x) => p.mean(p.water, (h) => far(h) && Math.abs(mirrorsAt(h, -16.5).x - x) < 0.8)) as [number[], number[]]; };
const sound = (p: Pool): boolean => p.out.every((c) => Number.isFinite(c) && c >= 0);

describe("a pool at noon", () => {
  let p: Pool; beforeAll(() => { p = new Pool(pool(), { eye: EYE, at: AT, ...day }); });
  it("is drawn whole, and brighter over the shelf than over the deep", () => {
    expect(p.water.length).toBeGreaterThan(600); expect(sound(p)).toBe(true);
    const near = (h: Hit): boolean => h.p[2] > -7, shelf = p.mean(p.water, (h) => near(h) && h.p[0] < -2.5), deep = p.mean(p.water, (h) => near(h) && h.p[0] > -1);
    expect(luma(shelf) / luma(deep), `${shelf} ${deep}`).toBeGreaterThan(1.5); expect(deep[2], "the deep is blue green").toBeGreaterThan(deep[0] * 1.4);
  });
  it("holds the red wall upside down, and the sky beside it", () => {
    const far = p.water.filter((h) => h.p[2] < -9), on = (h: Hit): boolean => { const m = mirrorsAt(h, -17); return m.x > -5.5 && m.x < -0.5 && m.y > 61.4 && m.y < 64.5; }, beside = (h: Hit): boolean => { const m = mirrorsAt(h, -17); return m.x > 1.5 && m.x < 6; };
    const wall = p.mean(far, on), sky = p.mean(far, beside);
    expect(wall[0] / wall[2], `${wall} ${sky}`).toBeGreaterThan((sky[0] / sky[2]) * 1.4); expect(luma(wall)).toBeLessThan(luma(sky));
  });
});

describe("without the light volume and without a mirror of the scene", () => {
  const plain = { high: false, mirror: false };
  it("a pool is lit much as it is with them", () => {
    const p = new Pool(pool(), { eye: EYE, at: AT, ...day, ...plain }), full = new Pool(pool(), { eye: EYE, at: AT, ...day }); expect(sound(p)).toBe(true);
    const ratio = luma(p.mean(p.water)) / luma(full.mean(full.water)); expect(ratio).toBeGreaterThan(0.7); expect(ratio).toBeLessThan(1.4);
  });
  it("a cave stays as dark", () => {
    const p = new Pool(cave(), { eye: EYE, at: AT, ...dark(NOON), ...plain, camps: Array.from({ length: 4 }, () => new THREE.Vector4()) }); expect(sound(p)).toBe(true); expect(most(p, p.water), "water").toBeLessThan(5e-4); expect(most(p, p.glass), "glass and ice").toBeLessThan(5e-4);
  });
  it("a shore has no grain of its own, for no pictures are added up to hide it", () => {
    // Close over the shelf, so that a wave is many pixels long and only the looks for the depth can differ from one to the next.
    const p = new Pool(pool(), { eye: [-6.2, 62.4, -7], at: [-7.4, 60.4, -7.6], ...day, ...plain }), wet = new Set(p.water.filter((h) => h.p[0] < -5).map((h) => h.y * W + h.x)), at = (i: number): number => luma(p.at(i % W, Math.floor(i / W)));
    let grain = 0, light = 0, count = 0; for (const i of wet) if (wet.has(i - 1) && wet.has(i + 1)) { grain += Math.abs(at(i) - (at(i - 1) + at(i + 1)) / 2); light += at(i); count++; }
    // It is 0.07 when every pixel turns its looks its own way.
    expect(count).toBeGreaterThan(1000); expect(grain / light).toBeLessThan(0.04);
  });
  it("a sunny bed carries nets of light and is no brighter for them, and one in the shade carries none", () => {
    const close = (more: Partial<Scene>): Pool => new Pool(pool(), { eye: [-6.2, 62.4, -7], at: [-7.4, 60.4, -7.6], ...day, ...plain, ...more }), lit = close({}), calm = close({ shade: true }); expect(sound(lit)).toBe(true);
    const by = lit.water.map((h) => luma(lit.at(h.x, h.y)) / luma(calm.at(h.x, h.y))), mean = by.reduce((s, x) => s + x, 0) / by.length, about = Math.sqrt(by.reduce((s, x) => s + (x - mean) ** 2, 0) / by.length), told = `${mean.toFixed(3)} and ${about.toFixed(3)} about it, from ${Math.min(...by).toFixed(2)} to ${Math.max(...by).toFixed(2)}`;
    // A pixel of this small picture is four centimetres wide, and holds more than a line.
    expect(by.length).toBeGreaterThan(1000); expect(Math.abs(mean - 1), told).toBeLessThan(0.04); expect(about, told).toBeGreaterThan(0.07); expect(Math.max(...by), told).toBeGreaterThan(1.25); expect(Math.min(...by), told).toBeGreaterThan(0.2);
    /** How far light on the bed departs from what lies there without waves. */
    const drawn = (of: Partial<Scene>): number => { const a = close(of), b = close({ ...of, shade: true }), off = a.water.map((h) => Math.abs(luma(a.at(h.x, h.y)) / luma(b.at(h.x, h.y)) - 1)); return off.reduce((s, x) => s + x, 0) / off.length; };
    const sun = drawn({}); expect(drawn(night), "the moon draws them faintly").toBeLessThan(sun * 0.6); expect(drawn({ cloud: 0.4 }), "a thick cloud leaves no beam").toBeLessThan(1e-6);
    // As much of them as the beam is of all light on the bed: by the numbers of `day`, a quarter of the beam comes through the rim of a cloud.
    const rim = drawn({ cloud: 0.55 }); expect(rim, "the rim of a cloud").toBeGreaterThan(sun * 0.2); expect(rim).toBeLessThan(sun * 0.5);
    // In WebGL too a bed in the shade carries none: it is the same picture there, whatever stands in the light of the bed.
    expect(drawn({ webgl: true }), "WebGL").toBeGreaterThan(sun * 0.9); expect(drawn({ webgl: true })).toBeLessThan(sun * 1.1);
    const plainShade = close({ shade: true, webgl: true }), same = close({ shade: true }); for (const h of same.water) expect(luma(plainShade.at(h.x, h.y))).toBeCloseTo(luma(same.at(h.x, h.y)), 3);
  });
  it("a camp on the far bank lays its road over the pool", () => {
    const p = new Pool(pool(), { eye: EYE, at: AT, ...night, ...plain, camps: [new THREE.Vector4(3.5, 61.5, -16.5, 4), ...Array.from({ length: 3 }, () => new THREE.Vector4())] }), [road, side] = roads(p); expect(sound(p)).toBe(true);
    expect(road[0], `${road} ${side}`).toBeGreaterThan(road[2] * 1.1); expect(luma(road) / luma(side), `${road} ${side}`).toBeGreaterThan(1.5);
  });
});

describe("a pool at night", () => {
  // A flame has no depth, so the mirrored ray goes through it to the sky, and the lamp itself has to say where it is.
  for (const [what, flame] of [["a lantern", false], ["a bare flame before the sky", true]] as const) it(`carries ${what} as a warm road, and stays dark beside it`, () => {
    const p = new Pool(lantern(pool()), { eye: EYE, at: AT, ...night, lamp: LAMP, flame }), [road, side] = roads(p); expect(sound(p)).toBe(true);
    expect(road[0], `${road} ${side}`).toBeGreaterThan(road[2] * 1.1); expect(luma(road) / luma(side), `${road} ${side}`).toBeGreaterThan(1.5);
  });
});

describe("the surface from below", () => {
  let p: Pool; beforeAll(() => { p = new Pool(pool(), { eye: [3.5, 59.3, -4.5], at: [1, 60.4, -12], ...day, under: true }); });
  it("is a mirror for the bed away from the round window, never black and never brighter than the day", () => {
    expect(sound(p)).toBe(true); const flat = p.water.filter((h) => Math.hypot(h.p[0] - 3.5, h.p[2] + 4.5) > (LEVEL - 59.3) * 2.2), all = flat.map((h) => luma(p.at(h.x, h.y)));
    expect(all.length).toBeGreaterThan(200); expect(Math.min(...all)).toBeGreaterThan(0.05); expect(Math.max(...all)).toBeLessThan(30);
  });
  it("lets no sky through a roof, not even at the rim of the picture, where a ray is only half sure of what it met", () => {
    // Without the light volume: only the window is asked about.
    const look = (b: Boxes): { most: number; middle: number } => {
      const eye: V3 = [1, 58.6, -8], q = new Pool(b, { eye, at: [1, 62.6, -10], ...day, under: true, high: false }), over = q.water.filter((h) => Math.hypot(h.p[0] - eye[0], h.p[2] - eye[2]) < (LEVEL - eye[1]) * Math.tan((28 * Math.PI) / 180));
      expect(sound(q)).toBe(true); expect(over.length).toBeGreaterThan(100); const all = over.map((h) => luma(q.at(h.x, h.y))).sort((x, y) => x - y); return { most: all[all.length - 1], middle: all[all.length >> 1] };
    };
    expect(look(pool().fill([-16, 64, -26], [16, 65, 10], "stone")).most).toBeLessThan(look(pool()).middle * 0.5);
  });
  it("shows the wall on the bank where the bent ray meets it, though what lies straight behind the surface there is sky", () => {
    const eye: V3 = [-1, 58.6, -12.5], w = new Pool(pool(), { eye, at: [-1, 62.6, -16], ...day, under: true }); expect(sound(w)).toBe(true);
    /** How high over the sea bed a ray through this place stands when it comes to the wall at z = -16, and how far to the side: straight on, and bent by a flat surface. */
    const meets = (h: Hit, bent: boolean): { x: number; y: number } => {
      const d = h.p.map((c, i) => c - eye[i]), flat = Math.hypot(d[0], d[2]), sin = (flat / Math.hypot(...d)) * (bent ? 1.33 : 1), rise = sin < 1 ? Math.sqrt(1 - sin * sin) / sin : 0, far = -16 - h.p[2], long = d[2] < -1e-3 ? (far / d[2]) * flat : Infinity;
      return { x: h.p[0] + (d[0] * far) / d[2], y: h.p[1] + rise * long };
    };
    const red = (hits: readonly Hit[]): number => { const c = w.mean(hits); return c[0] / c[2]; }, ahead = w.water.filter((h) => h.p[2] < eye[2] - 0.5);
    const wall = ahead.filter((h) => { const b = meets(h, true), s = meets(h, false); return b.x > -5 && b.x < 0 && b.y > 61.2 && b.y < 64.8 && s.y > 65.2; }), sky = ahead.filter((h) => { const b = meets(h, true); return b.x > -5 && b.x < 0 && b.y > 68 && Number.isFinite(b.y); });
    expect(wall.length).toBeGreaterThan(15); expect(sky.length).toBeGreaterThan(15); expect(red(wall), `${w.mean(wall)} ${w.mean(sky)}`).toBeGreaterThan(red(sky) * 1.15);
  });
});

describe("a window of glass and ice", () => {
  const eye: V3 = [0.9, 62.6, 1.8], at: V3 = [0.9, 62, -9];
  it("lets the day through glass nearly whole, and through ice paler and bluer", () => {
    const p = new Pool(window(pool()), { eye, at, ...day }); expect(sound(p)).toBe(true);
    // Before the blue sky ice looks white; what it does to a colour shows before grey stone.
    const grey = (h: Hit): boolean => { const c = behind(p, h); return c[2] < c[0] * 1.3; }, panes = p.glass.filter((h) => (h.state & 1023) === BLOCK.glass && h.face === 4 && onPane(h)), ice = p.glass.filter((h) => (h.state & 1023) === BLOCK.ice && h.face === 4 && onPane(h) && grey(h));
    expect(ice.length).toBeGreaterThan(20);
    const share = panes.map((h) => luma(p.at(h.x, h.y)) / luma(behind(p, h))).sort((a, b) => a - b); expect(share[share.length >> 1], "half of the panes").toBeGreaterThan(0.78); expect(share[share.length >> 1]).toBeLessThan(1.05);
    const through = p.mean(ice), back = [0, 1, 2].map((c) => ice.reduce((s, h) => s + behind(p, h)[c] / ice.length, 0)); expect(through[2] / through[0], `${through} ${back}`).toBeGreaterThan(back[2] / back[0]);
  });
  it("leaves lantern light warm behind both", () => {
    const p = new Pool(window(lantern(pool())), { eye, at, ...night, lamp: LAMP }); expect(sound(p)).toBe(true);
    for (const id of [BLOCK.glass, BLOCK.ice]) { const near = p.glass.filter((h) => (h.state & 1023) === id && onPane(h) && behind(p, h)[0] > 0.05), c = p.mean(near); expect(near.length).toBeGreaterThan(20); expect(c[0], `${id}: ${c}`).toBeGreaterThan(c[1]); expect(c[1]).toBeGreaterThan(c[2]); }
  });
});

describe("a cave without a light", () => {
  for (const [hour, phase] of [["noon", NOON], ["midnight", MIDNIGHT]] as const) it(`shows no water, no glass and no ice at ${hour}: nothing makes light of its own`, () => {
    const p = new Pool(cave(), { eye: EYE, at: AT, ...dark(phase) });
    expect(sound(p)).toBe(true); expect(p.water.length).toBeGreaterThan(50); expect(p.glass.length).toBeGreaterThan(50); expect(most(p, p.water), "water").toBeLessThan(5e-4); expect(most(p, p.glass), "glass and ice").toBeLessThan(5e-4);
  });
  it("is as dark for a diver who looks up at noon, on the best settings and on the plainest", () => {
    for (const best of [true, false]) { const p = new Pool(hall(false), { eye: [3.5, 59.3, -4.5], at: [1, 62.4, -8.5], ...dark(NOON), under: true, high: best, mirror: best }); expect(sound(p)).toBe(true); expect(p.water.length).toBeGreaterThan(1000); expect(most(p, p.water), `best ${best}`).toBeLessThan(5e-4); }
  });
  it("does not take the day in its mouth for what hangs over the pool", () => {
    // Thirty degrees down: the mouth crosses the top of the picture, and rays that leave there have the ceiling before them.
    const p = new Pool(hall(true), { eye: EYE, at: [0.5, 56.8, -8.5], ...dark(NOON), shut: false, dome: 40 }), day = luma([9, 13, 20]), near = p.water.filter((h) => h.p[2] > -4 && mirrorsAt(h, -22).x > 1.5 && mirrorsAt(h, -22).x < 7), all = near.map((h) => luma(p.at(h.x, h.y))).sort((a, b) => a - b);
    expect(p.picture.slice(0, W * 4).filter((_, i) => i % 4 === 2 && _ > 15).length, "the mouth stands at the top").toBeGreaterThan(12); expect(near.length).toBeGreaterThan(20);
    // At this angle water mirrors more than a tenth of what is over it.
    expect(all[all.length >> 1] / day).toBeLessThan(0.025);
  });
});
