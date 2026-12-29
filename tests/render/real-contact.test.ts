/**
 * The short shadows of Real take the light of the sun and no other, and only where something stands in its way. The light of the style and the pass that lays the shade
 * on it run here as the graphics card gets them (`stage-run.ts`). What they leave of a pixel is held against the same pixel with the sun gone.
 */
import { lights } from "three/tsl";
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { profileFor } from "../../src/render/core/quality";
import { cell } from "../../src/render/styles/real/cell";
import { RealLight, registerLight } from "../../src/render/styles/real/light";
import { Submerged } from "../../src/render/styles/real/submerged";
import { Post } from "../../src/render/styles/real/post";
import { useCell } from "../../src/render/styles/real/surface";
import { Fn, float, output, positionWorld, property, uniform, vec3, vec4, type N } from "../../src/render/styles/real/tsl";
import { View, isLand, ownWay, readWay, stillWay, sunIn } from "../../src/render/styles/real/view";
import { ask, cameraFor, luma, type V3 } from "./fire-rig";
import { skyOn } from "./real-sky";
import { shaderText } from "./shader-text";
import { readUnset } from "./shader-unset";
import { Stages, type Numbers } from "./stage-run";
import { sunAt } from "./sun-bench";

/* eslint-disable @typescript-eslint/no-explicit-any */
const W = 160, H = 90, NEAR = 0.05, FAR = 300, EYE: V3 = [0, 1.6, 0];
// Empty rays above the box also run the sky shader, including its lower-detail lookups.
const noise = new THREE.DataTexture(new Uint8Array(32 * 32 * 4).fill(128), 32, 32);
noise.generateMipmaps = true;
noise.magFilter = THREE.LinearFilter; noise.minFilter = THREE.LinearMipmapLinearFilter;
const nodes = new FrameUniforms().nodes, sky = Object.assign(skyOn(noise), { cloudShade: () => float(1), clouds: () => vec4(0), cloudsPlain: () => vec4(0) });
(sky.lightColor as any).value.set(150, 140, 120);
const shineFrom = (v: THREE.Vector3): V3 => (sky.lightDir as any).value.copy(v).normalize().toArray();

interface Matter { color?: V3; metal?: number; rough?: number; glow?: V3; thin?: number; normal?: V3 }
interface Seen { out: number[]; soft: number[]; way: number[] }
const PLAIN = { color: [0.3, 0.28, 0.25], metal: 0, rough: 0.8, glow: [0, 0, 0], thin: 0, normal: [0, 1, 0] }, TORCH: V3 = [60, 38, 16];
const MATTERS: Record<string, Matter> = { stone: {}, snow: { color: [0.83, 0.86, 0.9], rough: 0.6 }, "polished metal": { color: [0.8, 0.75, 0.6], metal: 1, rough: 0.25 }, "a leaf": { color: [0.1, 0.2, 0.05], thin: 0.5, normal: [0.3, -0.4, 0.86] }, ember: { glow: [9, 3, 0.6] } };

/** The light of the style on one point: that of the sun, of its surroundings, of a mirrored room and of a torch beside it. */
class Lit {
  private readonly open = uniform(1); private readonly torch = uniform(new THREE.Vector3()) as any; private readonly stages: Stages;
  private readonly matter = { color: uniform(new THREE.Vector3()), metal: uniform(0), rough: uniform(0), glow: uniform(new THREE.Vector3()), thin: uniform(0), normal: uniform(new THREE.Vector3()) } as Record<string, any>;
  constructor(kind: "still" | "land" | "body", diffuseOnly = false) {
    const { open, torch, matter } = this, m = new THREE.MeshStandardNodeMaterial(), told = ["Way", "Out"].map((n) => property("vec4", `told${n}`));
    const bounce = { lampsApart: true, share: float(1), rooted: () => float(1), shore: () => float(0), amid: (w: N) => w, gather: () => vec4(12, 13, 15, 1), shine: () => vec4(4, 4.3, 5, 1), unlit: () => float(0), lamps: (_w: N, _f: N, _t: N, _n: N, _l: N, each: (dir: N, light: N) => void) => each(vec3(-0.5, 0.7, 0.5).normalize(), torch) };
    const light = new RealLight({ sky, openness: float(1), shadows: { visible: () => open } as never, bounce: bounce as never, frame: float(1), pulse: nodes.pulse, hush: nodes.hush, time: nodes.time });
    let node!: new (light: THREE.Light) => unknown; registerLight({ library: { getLightNodeClass: () => null, addLight: (n: typeof node) => { node = n; } } } as never); (m as any).lightsNode = lights([new node(light)] as never);
    m.colorNode = Fn(() => {
      for (const c of ["corner", "stopped", "body", "sunk", "spark"] as const) cell[c].assign(0); for (const c of ["sky", "open", "relief"] as const) cell[c].assign(1); cell.lamp.assign(vec3(0)); cell.toGrid.assign(vec3(0));
      for (const c of ["metal", "rough", "glow", "thin", "normal"] as const) cell[c].assign(matter[c]); cell.face.assign(matter.normal); return vec4(matter.color, 1);
    })() as never;
    m.fog = false; m.userData = { diffuseOnly, loose: true, sparkle: true }; useCell(m, nodes, true, kind === "body" ? positionWorld.sub(vec3(0.004, 0, 0)) : undefined, kind === "land");
    const { way } = (m.mrtNode as any).outputNodes; m.outputNode = Fn(() => { told[0].assign(way); told[1].assign(output); return output; })() as never;
    this.stages = new Stages(m, new THREE.PlaneGeometry(), cameraFor({ eye: EYE, at: [0.2, 0, -2] }), ["toldWay", "toldOut", "realSoft"]);
  }
  see(matter: Matter, sun: boolean, torch: V3 = TORCH): Seen {
    for (const [k, v] of Object.entries({ ...PLAIN, ...matter })) { const u = this.matter[k]; if (typeof v === "number") u.value = v; else u.value.set(...v); }
    this.open.value = sun ? 1 : 0; this.torch.value.set(...torch); const { pixel, camera } = this.stages, toEye = new THREE.Vector3(-0.2, 1.6, 2).applyQuaternion(camera.quaternion.clone().invert()).toArray();
    const given: Record<string, readonly number[]> = { v_positionWorld: [0.2, 0, -2], v_positionViewDirection: toEye, v_normalViewGeometry: [0, 0, 1], lod: [0], fragCoord: [80.5, 45.5, 0.5, 1] }, r = pixel.run(Object.fromEntries(pixel.inputs.map((s) => [s.name, Float32Array.from(given[s.name])])), 1);
    return { out: [...r.toldOut.subarray(0, 3)], soft: [...r.realSoft.subarray(0, 3)], way: [...r.toldWay.subarray(0, 2)] };
  }
}
const shareOf = (way: readonly number[]): number => ask(1, [Float32Array.of(...way, 0, 0)], (w) => vec4(sunIn(w), 0, 0, 0))[0];

/** Metres from a point to a box along a direction. */
function meets(p: V3, d: V3, [lo, hi]: readonly [V3, V3]): number { let near = 1e-6, far = Infinity; for (let k = 0; k < 3; k++) { const a = (lo[k] - p[k]) / d[k], b = (hi[k] - p[k]) / d[k]; near = Math.max(near, Math.min(a, b)); far = Math.min(far, Math.max(a, b)); } return near < far ? near : Infinity; }

const postOf = (backend: "webgpu" | "webgl2", view = new View()): any => new Post({ quality: { ...profileFor("high", false), tier: "low", post: true }, caps: { backend, hdr: false }, nodes, renderer: { hasFeature: () => false } } as never, view, sky, { outside: float(1), openness: float(1), water: new Submerged(sky, nodes, float(1)), mist: null, see: (c: N) => c, behind: (c: N) => c, between: () => vec4(0) } as never, {} as never, null);

/** The pass that puts light, shade and air together, over a level floor with a box on it. A pixel is as wide as one of 900 lines at 70 degrees. */
class Shade {
  /** Where each pixel meets the floor, or null; and whether it shows the box. */
  readonly floor: (V3 | null)[] = []; readonly onBox: boolean[] = []; private readonly stages: Stages; private readonly given: Record<string, Numbers>;
  private readonly maps = Object.fromEntries(["depth", "color", "soft", "aoSoft", "way"].map((n) => { const t = new THREE.DataTexture(new Float32Array(W * H * 4), W, H, THREE.RGBAFormat, THREE.FloatType); t.name = n; return [n, t]; }));
  constructor(at: V3, box: readonly [V3, V3]) {
    const fov = 8, camera = cameraFor({ eye: EYE, at, w: W, h: H, fov }), view = new View(), ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion), tan = Math.tan((fov * Math.PI) / 360), post = postOf("webgpu", view); view.update(camera, W, H, true);
    for (let i = 0; i < W * H; i++) {
      const u = ((i % W) + 0.5) / W + view.shift.value.x, v = (Math.floor(i / W) + 0.5) / H + view.shift.value.y, d = new THREE.Vector3((u * 2 - 1) * tan * (W / H), (1 - v * 2) * tan, -1).normalize().applyQuaternion(camera.quaternion), way = d.toArray() as V3;
      const floor = way[1] < 0 ? -EYE[1] / way[1] : Infinity, hit = meets(EYE, way, box), t = Math.min(floor, hit), z = t * d.dot(ahead);
      this.floor.push(floor < hit && z < 26 ? [EYE[0] + way[0] * t, 0, EYE[2] + way[2] * t] : null); this.onBox.push(hit < floor); this.fill("depth", i, z < FAR ? (FAR - (NEAR * FAR) / z) / (FAR - NEAR) : 1); this.fill("aoSoft", i, 1, 1, 0, 1);
    }
    for (const [n, t] of Object.entries(this.maps)) post.tex[n].value = t;
    const m = new THREE.NodeMaterial(); m.lights = m.fog = false; m.colorNode = post.q.lit.material.fragmentNode; this.stages = new Stages(m, new THREE.PlaneGeometry(), camera);
    Object.assign((this.stages.pixel as any).cpu.clock.renderer, { getRenderTarget: () => null, getDrawingBufferSize: (s: THREE.Vector2) => s.set(W, H), getPixelRatio: () => 1 });
    this.given = Object.fromEntries(this.stages.pixel.inputs.map((s) => [s.name, new Float32Array(W * H * s.size)])); for (let i = 0; i < W * H; i++) (this.given.fragCoord as Float32Array).set([(i % W) + 0.5, Math.floor(i / W) + 0.5, 0.5, 1], i * 4);
  }
  private fill(map: string, i: number, ...v: number[]): void { (this.maps[map].image.data as Float32Array).set(v, i * 4); }
  /** Brightness of each pixel when all are made of one matter in one light. */
  lay({ out, soft, way }: Seen): Float64Array { for (let i = 0; i < W * H; i++) { this.fill("color", i, ...out); this.fill("soft", i, ...soft); this.fill("way", i, ...way); } const { color } = this.stages.pixel.run(this.given, W * H); return Float64Array.from({ length: W * H }, (_, i) => luma(color, i * 4)); }
}
const mean = (all: readonly number[]): number => all.reduce((a, b) => a + b, 0) / all.length;

describe("the light that a short shadow may take", () => {
  it("is that of the sun, whatever the matter, beside a torch, in a lit room and on what glows", () => {
    shineFrom(sunAt(40));
    for (const [kind, plain] of [["still", false], ["land", false], ["body", false], ["still", true]] as const) { const lit = new Lit(kind, plain); for (const [name, matter] of Object.entries(MATTERS)) for (const torch of [[0, 0, 0], TORCH, [900, 600, 250]] as V3[]) {
      // Without a shine metal is black.
      if (plain && matter.metal) continue;
      const on = lit.see(matter, true, torch), off = lit.see(matter, false, torch), hard = luma(on.out) - luma(on.soft), share = shareOf(on.way), told = `${name}, ${kind}, torch ${torch[0]}`;
      expect(on.soft, told).toEqual(off.soft); expect(hard, told).toBeGreaterThan(0); expect(Math.abs(share - (luma(on.out) - luma(off.out)) / hard), told).toBeLessThan(kind === "body" ? 1 / 126 + 1e-4 : 1e-4); expect(shareOf(off.way), told).toBe(0);
    } }
  }, 60000);
  it("leaves the torch, the ember and the mirrored room as bright in the shade of a stone as without a sun", () => {
    const at: V3 = [0, 0, -3], box: [V3, V3] = [[-0.08, 0, -3.08], [0.08, 0.1, -2.92]], shade = new Shade(at, box), L = shineFrom(new THREE.Vector3(-0.6, 0.45, -0.3));
    for (const kind of ["still", "body"] as const) { const lit = new Lit(kind); for (const name of ["stone", "polished metal", "ember"]) {
      const on = lit.see(MATTERS[name], true), off = lit.see(MATTERS[name], false), bright = shade.lay(on), low = luma(off.out), full = luma(on.out), told = `${name}, ${kind}`; expect(low - luma(off.soft), told).toBeGreaterThan(0.1 * full);
      let dark = 0; shade.floor.forEach((p, i) => { if (!p) return; expect(bright[i], told).toBeGreaterThan(low - 0.01 * full); if (meets(p, L, box) < 0.12 && bright[i] < low + 0.01 * full) dark++; }); expect(dark, told).toBeGreaterThan(20);
    } }
  }, 60000);
});

describe("what stands in the way of the sun", () => {
  const lit = new Lit("still"), on = lit.see({}, true, [0, 0, 0]), off = lit.see({}, false, [0, 0, 0]), left = (v: number): number => (v - luma(off.out)) / (luma(on.out) - luma(off.out));
  it("is a pebble, near and far, but never level ground itself, not even under the last light ahead", () => {
    for (const z of [3, 6, 10, 22]) { const r = z * 0.012, pebble: [V3, V3] = [[-r, 0, -z - r], [r, r * 1.2, -z + r]], shade = new Shade([0, 0, -z], pebble), shut: number[] = [];
      // The picture does not tell how deep a thing is. The walk takes it to be a hand deep, so ground whose light passes that close is let off.
      const hand = Math.max(0.22, z * 0.055) * 0.22 + 0.06, about: [V3, V3] = [[-r - hand, 0, -z - r - hand], [r + hand, r * 1.2 + hand, -z + r + hand]]; let seen = 0;
      for (const height of [4, 10, 20, 35]) for (const side of [-90, -45, 0, 90]) {
        const L = shineFrom(sunAt(height, side)), bright = shade.lay(on), open: number[] = [], told = `${z} m, sun ${height} high, ${side} aside`;
        shade.floor.forEach((p, i) => { if (!p) return; if (meets(p, L, pebble) < 0.13) shut.push(left(bright[i])); else if (meets(p, L, about) === Infinity) open.push(left(bright[i])); });
        if (open.length) expect(Math.min(...open), told).toBeGreaterThan(0.999); seen += open.length;
      }
      expect(seen, `${z} m`).toBeGreaterThan(50000); expect(shut.length, `${z} m`).toBeGreaterThan(20); expect(mean(shut), `${z} m`).toBeLessThan(0.35);
    }
  }, 60000);
  it("is not the wall itself when the sun rakes along it, nor the leaf itself when the sun shines through it", () => {
    const wall = new Shade([0.65, 1.5, -10], [[0.7, 0, -20], [2, 4, -2]]), leaf = new Shade([0, 1.6, -4], [[-3, 0, -4.02], [3, 4, -4]]);
    for (const [name, shade, suns] of [["wall", wall, [[-0.1, 0.3, -1], [-0.25, 0.7, -1], [-0.3, 0.1, -1]]], ["leaf", leaf, [[0.1, 0.5, -1], [0.6, 0.2, -0.5]]]] as const) for (const sun of suns) { shineFrom(new THREE.Vector3(...sun)); const bright = shade.lay(on), seen = [...bright].filter((_, i) => shade.onBox[i]).map(left); expect(seen.length, name).toBeGreaterThan(4000); expect(mean(seen), `${name}, ${sun}`).toBeGreaterThan(0.995); }
  }, 60000);
});

describe("the two numbers beside the colour", () => {
  const view = new View(), camera = cameraFor({ eye: EYE, at: [0, 1.6, -5], w: 1600, h: 900 }), place = (p: V3): number[] => { const v = new THREE.Vector3(...p).project(camera); return [v.x / 2 + 0.5, 0.5 - v.y / 2]; };
  it("tell the way of a body, standing, creeping, racing or come from behind, and the share of the sun, and nothing takes one for the other", () => {
    view.update(camera, 1600, 900, false); const is: V3 = [0.3, 1.2, -4], steps: V3[] = [[0, 0, 0], [0.0008, 0, 0], [-0.0014, 0.0008, 0], [0.03, -0.02, 0.01], [-2, 1, 0], [40, 0, 0], [0, 0, 9]], cases = steps.flatMap((s) => [0, 0.1, 0.5, 0.77, 1].map((sun) => ({ s, sun })));
    const was = Float32Array.from(cases.flatMap(({ s, sun }) => [is[0] + s[0], is[1] + s[1], is[2] + s[2], sun])), kept = ask(cases.length, [was], (w) => vec4(ownWay(w.xyz, vec3(...is), w.w), 0, 0)), read = ask(cases.length, [kept], (k) => { const { body, way } = readWay(k); return vec4(way, sunIn(k), body.select(float(1), float(0)).add(isLand(k).select(float(2), float(0)))); });
    cases.forEach(({ s, sun }, i) => {
      const told = `${s}, ${sun}`, a = place([was[i * 4], was[i * 4 + 1], was[i * 4 + 2]]), b = place(is); expect(read[i * 4 + 3], told).toBe(1); expect(Math.abs(read[i * 4 + 2] - sun), told).toBeLessThan(1 / 125);
      // What is stored has to be a half float that no graphics card takes for 0.
      for (const k of [0, 1]) { const v = kept[i * 4 + k], way = a[k] - b[k]; expect(THREE.DataUtils.fromHalfFloat(THREE.DataUtils.toHalfFloat(v)), told).toBe(v); expect(Math.abs(v), told).toBeGreaterThanOrEqual(1 / 16384); if (s[2] < 1 && Math.abs(s[0]) < 3) expect(Math.abs(read[i * 4 + k] - way), told).toBeLessThan(Math.max(1 / 16000, Math.abs(way) / 250)); }
      if (s[2] > 1) expect(Math.max(Math.abs(read[i * 4]), Math.abs(read[i * 4 + 1])), told).toBeGreaterThan(1);
    });
  });
  it("tell of still things and bent land that they stand, and of the sky nothing", () => {
    const suns = [0, 0.25, 1, 0], given = Float32Array.from(suns.flatMap((s) => [s, 0, 0, 0]));
    for (const [name, write, land] of [["still", (s: N) => stillWay(s, false), 0], ["land", (s: N) => stillWay(s, true), 2], ["sky", () => vec4(0).xy, 0]] as const) {
      const r = ask(4, [given], (g) => { const k = vec4(write(g.x), 0, 0).toVar(), { body, way } = readWay(k); return vec4(way, sunIn(k), body.select(float(1), float(0)).add(isLand(k).select(float(2), float(0)))); });
      suns.forEach((s, i) => expect([...r.subarray(i * 4, i * 4 + 4)], name).toEqual([0, 0, name === "sky" ? 0 : s, land]));
    }
  });
  it("are written and read in WebGL as in WebGPU, with nothing left unset", () => {
    for (const backend of ["webgpu", "webgl2"] as const) { const webgl = backend === "webgl2", post = postOf(backend), write = new THREE.NodeMaterial(); write.lights = false; write.fragmentNode = vec4(ownWay(positionWorld.sub(0.1), positionWorld, positionWorld.x), stillWay(positionWorld.y, true)) as never;
      for (const [name, m] of [["write", write], ["lit", post.q.lit.material], ["still", post.q.still.material]] as const) { const { fragment } = shaderText(m, webgl, false); expect(fragment, name).toContain(webgl ? "packHalf2x16" : "pack2x16float"); expect(readUnset(fragment), `${backend} ${name}`).toEqual([]); } }
  });
});
