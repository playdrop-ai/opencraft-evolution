/**
 * Mist, raw occlusion and the far mountains have no picture of their own: each is drawn into the corner of the next history and read once. Here the shaders of Real
 * run as the graphics card gets them, and have to give what they would with a picture to themselves.
 */
import * as THREE from "three/webgpu";
import { afterAll, describe, expect, it, vi } from "vitest";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { profileFor } from "../../src/render/core/quality";
import { Air } from "../../src/render/styles/real/air";
import { Post } from "../../src/render/styles/real/post";
import { Ridges } from "../../src/render/styles/real/ridges";
import { SAMPLES, type Outlook, type Survey } from "../../src/render/styles/real/survey";
import { Fn, float, screenUV, texture, uniform, vec3, vec4, type N } from "../../src/render/styles/real/tsl";
import { View } from "../../src/render/styles/real/view";
import { cameraFor } from "./fire-rig";
import { skyOn } from "./real-sky";
import { shaderText } from "./shader-text";
import { readUnset } from "./shader-unset";
import { Stages } from "./stage-run";

/* eslint-disable @typescript-eslint/no-explicit-any */
const noise = new THREE.DataTexture(new Uint8Array(32 * 32 * 4).fill(128), 32, 32); noise.generateMipmaps = true; noise.magFilter = THREE.LinearFilter; noise.minFilter = THREE.LinearMipmapLinearFilter;
const nodes = new FrameUniforms().nodes, sky = Object.assign(skyOn(noise), { cloudShade: () => float(1), clouds: () => vec4(0), cloudsPlain: () => vec4(0) });
const postOf = (view: View, backend = "webgpu", ridges?: Ridges, air: unknown = new Air(sky, nodes)): any => new Post({ quality: { ...profileFor("high", false), tier: "low" }, caps: { backend, hdr: false }, nodes, renderer: { hasFeature: () => true } } as never, view, sky, air as never, {} as never, null, ridges);
/** Poison where nothing was drawn: one read of it shows in any sum. */
const POISON = 1e6;
function picture(w: number, h: number, at: (x: number, y: number) => readonly number[]): THREE.DataTexture {
  const data = new Float32Array(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(at(x, y), (y * w + x) * 4);
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}
const grainy = (x: number, y: number, k: number): number => { const v = Math.sin(x * 12.9898 + y * 78.233 + k * 37.719) * 43758.5453; return v - Math.floor(v); };

/** Runs a full-screen pass over the first `w` by `h` pixels of a target of any size. */
function painter(node: N, camera = new THREE.PerspectiveCamera()): (w: number, h: number, target: readonly [number, number]) => Float32Array {
  // (On this road three writes 1 over the alpha of whatever is not transparent.)
  const m = new THREE.NodeMaterial(); m.lights = m.fog = false; m.transparent = true; m.colorNode = node; const { pixel } = new Stages(m, new THREE.PlaneGeometry(), camera), bound = new THREE.Vector2();
  Object.assign((pixel as any).cpu.clock.renderer, { getRenderTarget: () => null, getDrawingBufferSize: (s: THREE.Vector2) => s.copy(bound), getPixelRatio: () => 1 });
  return (w, h, target) => {
    bound.set(...target); const given = Object.fromEntries(pixel.inputs.map((s) => [s.name, new Float32Array(w * h * s.size)]));
    for (let i = 0; i < w * h; i++) given.fragCoord?.set([(i % w) + 0.5, Math.floor(i / w) + 0.5, 0.5, 1], i * 4);
    return pixel.run(given, w * h).color.slice(0, w * h * 4);
  };
}
const apart = (a: Float32Array, b: ArrayLike<number>): number => a.reduce((most, v, i) => Math.max(most, Math.abs(v - b[i])), 0);

describe("a picture in a corner", () => {
  it("reads as one of its own at every size, to the very edge and beyond it", () => {
    for (const [W, H, w, h] of [[32, 18, 16, 9], [31, 17, 22, 12], [33, 19, 11, 6], [7, 5, 3, 2], [2, 2, 1, 1], [1, 1, 1, 1]]) {
      const view = new View(), post = postOf(view), at = (x: number, y: number): number[] => [0, 1, 2, 3].map((k) => grainy(x, y, k)), size = uniform(new THREE.Vector2(w, h)); view.size.value.set(W, H);
      post.tex.lent.value = picture(W, H, (x, y) => (x < w && y < h ? at(x, y) : [POISON, POISON, POISON, POISON])); const own = picture(w, h, at);
      const where = screenUV.mul(1.3).sub(0.15), both = painter(Fn(() => vec4(post.lent(where, size).sub(texture(own, where).level(0))))())(48, 48, [48, 48]);
      expect(apart(both, new Float32Array(both.length)), `${w} by ${h} in ${W} by ${H}`).toBeLessThan(2e-5); post.dispose();
    }
  }, 60000);

  it("smooths occlusion from its own corner only, as the blur over four by four looks always did", () => {
    const [W, H] = [31, 17], w = W >> 1, h = H >> 1, view = new View(), post = postOf(view), raw = (x: number, y: number): number => grainy(Math.min(w - 1, Math.max(0, x)), Math.min(h - 1, Math.max(0, y)), 0);
    view.size.value.set(W, H); post.shadedSize.value.set(w, h); post.tex.depth.value = picture(W, H, () => [0.99, 0, 0, 1]); post.tex.lent.value = picture(W, H, (x, y) => (x < w && y < h ? [raw(x, y), 1, 0, 1] : [POISON, POISON, POISON, POISON]));
    const smooth = painter(post.q.aoSoft.material.fragmentNode)(w, h, [w, h]), wish = new Float32Array(w * h * 4);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      let sum = 0; for (let y = -1; y <= 2; y++) for (let x = -1; x <= 2; x++) {
        // The steps count whole pixels, so at odd sizes they are a hair shorter than a texel here.
        const u = Math.min(w - 0.5, Math.max(0.5, ((i + 0.5) / w + ((x - 0.5) * 2) / W) * w)) - 0.5, v = Math.min(h - 0.5, Math.max(0.5, ((j + 0.5) / h + ((y - 0.5) * 2) / H) * h)) - 0.5, a = Math.floor(u), b = Math.floor(v), f = u - a, g = v - b;
        sum += (raw(a, b) * (1 - f) + raw(a + 1, b) * f) * (1 - g) + (raw(a, b + 1) * (1 - f) + raw(a + 1, b + 1) * f) * g;
      }
      wish.set([sum / 16, 1, 0, 1], (j * w + i) * 4);
    }
    expect(apart(smooth, wish)).toBeLessThan(1e-4); post.dispose();
  }, 60000);

  it("holds the same occlusion whatever the size of the picture around it", () => {
    const [W, H] = [63, 35], w = W >> 1, h = H >> 1, view = new View(), camera = cameraFor({ eye: [0, 1.6, 0], at: [0, 1, -4], w: W, h: H }), post = postOf(view); view.update(camera, W, H, true); post.shadedSize.value.set(w, h);
    // A post that stands half a metre before a wall.
    const depthOf = (z: number): number => (camera.far - (camera.near * camera.far) / z) / (camera.far - camera.near); post.tex.depth.value = picture(W, H, (x) => [depthOf(x > 24 && x < 36 ? 3 : 3.3), 0, 0, 1]);
    const paint = painter(post.q.ao.material.fragmentNode, camera), own = paint(w, h, [w, h]), corner = paint(w, h, [W, H]), shade = own.filter((_, i) => i % 4 === 0);
    expect(corner).toEqual(own); expect(Math.min(...shade)).toBeLessThan(0.8); expect(Math.max(...shade)).toBeGreaterThan(0.95); post.dispose();
  }, 60000);
});

describe("the far mountains", () => {
  let last: { onmessage?: (e: { data: Survey }) => void; asked?: Outlook } = {};
  vi.stubGlobal("Worker", class { onmessage?: (e: { data: Survey }) => void; asked?: Outlook; constructor() { last = this; } postMessage(where: Outlook): void { this.asked = where; } terminate(): void { /* nothing runs */ } });
  afterAll(() => { vi.unstubAllGlobals(); });
  it("stand in the same place whatever the size of the picture around them", () => {
    const [W, H] = [63, 35], view = new View(), camera = cameraFor({ eye: [0, 90, 0], at: [0, 82, -60], w: W, h: H }), ridges = new Ridges({ world: { seed: 7, generator: {} } } as never, sky, view); view.update(camera, W, H, true);
    const full = (v: number): Uint8Array => new Uint8Array(SAMPLES * 4).fill(v); ridges.update(camera, W, H, 1, 1); last.onmessage!({ data: { ...last.asked!, heights: full(60), normals: full(128), colors: full(90), shade: full(0) } }); ridges.update(camera, W, H, 1, 1);
    expect(ridges.shown).toBe(true); const [w, h] = ridges.size.value.toArray() as [number, number]; expect([w, h]).toEqual([43, 24]);
    const paint = painter((ridges.quad.material as THREE.NodeMaterial).fragmentNode as N, camera), own = paint(w, h, [w, h]), corner = paint(w, h, [W, H]), cover = own.filter((_, i) => i % 4 === 3);
    expect(corner).toEqual(own); expect(cover.filter((a) => a > 0.9).length).toBeGreaterThan(50); expect(cover.filter((a) => a === 0).length).toBeGreaterThan(50); ridges.dispose();
  }, 60000);

  it("cover the sky and nothing near, and when they are off no trace of what else lies there gets into the picture", () => {
    const [W, H] = [31, 17], [w, h] = [22, 12], view = new View(), camera = cameraFor({ eye: [0, 90, 0], at: [0, 90, -60], w: W, h: H }), ridges = new Ridges({ world: null } as never, sky, view); view.update(camera, W, H, true); ridges.size.value.set(w, h);
    const air = { outside: float(1), openness: float(1), mist: null, see: (c: N) => c, behind: (c: N) => c, between: () => vec4(0), water: { surface: float(-1000), wet: () => float(0), caustics: () => float(0), sunk: () => vec3(1) } }, post = postOf(view, "webgpu", ridges, air), strength = (ridges as any).strength;
    const near = (camera.far - (camera.near * camera.far) / 5) / (camera.far - camera.near), all = (...v: number[]): THREE.DataTexture => picture(W, H, () => v), SKY = 8;
    Object.entries({ depth: picture(W, H, (_, y) => [y < SKY ? 1 : near, 0, 0, 1]), color: all(0.2, 0.3, 0.4, 1), soft: all(0.2, 0.3, 0.4, 1), aoSoft: all(1, 1, 0, 1), way: all(8, 0, 0, 1) }).forEach(([name, map]) => { post.tex[name].value = map; });
    post.tex.lent.value = picture(W, H, () => [POISON, POISON, POISON, POISON]); const paint = painter(post.q.lit.material.fragmentNode, camera), draw = (map: THREE.DataTexture, k: number): Float32Array => { post.tex.lent.value = map; strength.value = k; return paint(W, H, [W, H]); };
    const plain = draw(all(0, 0, 0, 0), 0), off = draw(all(POISON, POISON, POISON, POISON), 0), on = draw(picture(W, H, (x, y) => (x < w && y < h ? [5, 4, 3, 1] : [POISON, POISON, POISON, POISON])), 1), cut = SKY * W * 4;
    expect(off).toEqual(plain); expect(plain.every(Number.isFinite)).toBe(true); expect(on.slice(cut)).toEqual(plain.slice(cut));
    // The grain that hides the steps of eleven bits moves each colour by a hundredth at most.
    for (let i = 0; i < cut; i += 4) [5, 4, 3].forEach((c, k) => expect(Math.abs(on[i + k] / c - 1)).toBeLessThan(0.015)); post.dispose(); ridges.dispose();
  }, 60000);

  it("take one picture more in the pass that lays them on, and no two inputs of it begin as the same one", () => {
    const view = new View(), ridges = new Ridges({ world: null } as never, sky, view), count = (post: any): number => { const { fragment } = shaderText(post.q.lit.material, false, false); expect(readUnset(fragment)).toEqual([]); return [...fragment.matchAll(/:\s*texture_/g)].length; };
    const post = postOf(view, "webgpu", ridges), bare = postOf(new View()), inputs = ["depth", "color", "soft", "aoSoft", "way", "lent"].map((n) => post.tex[n].value.uuid);
    expect(new Set(inputs).size).toBe(inputs.length); expect(count(post)).toBe(count(bare) + 1); expect(count(post)).toBeLessThanOrEqual(16); post.dispose(); bare.dispose(); ridges.dispose();
  });
});

it("asks WebGL for the size of the target at every draw, for there a corner is counted from the bottom", () => {
  const canvas = { width: 1, height: 1, style: {}, addEventListener: () => undefined, removeEventListener: () => undefined, getContext: () => null }, renderer = new THREE.WebGPURenderer({ canvas, forceWebGL: true } as any) as any;
  renderer.hasFeature = () => true; renderer.backend.gl = {}; renderer.backend.extensions = { has: () => true, get: () => null };
  const post = postOf(new View(), "webgl2"), material = post.q.ao.material, b = renderer.backend.createNodeBuilder(new THREE.Mesh(new THREE.PlaneGeometry(), material), renderer); b.scene = new THREE.Scene(); b.material = b.context.material = material; b.camera = new THREE.PerspectiveCamera(); b.build();
  expect(b.fragmentShader).toMatch(/\w+\.y - gl_FragCoord\.xy\.y/); expect(b.updateNodes.some((n: { scope?: string }) => n.scope === "size")).toBe(true); post.dispose();
});
