/**
 * The last pass of Real over whole pictures. The soft copies and the film run here as the graphics card gets them (`stage-run.ts`), one after the other, over scenes
 * that are made of a few numbers: a wood in the shade, a trunk before the sky, a wall behind a torch.
 */
import { describe, expect, it } from "vitest";
import * as THREE from "three/webgpu";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { profileFor } from "../../src/render/core/quality";
import { Post } from "../../src/render/styles/real/post";
import { float, uniform, vec4, type N } from "../../src/render/styles/real/tsl";
import { View } from "../../src/render/styles/real/view";
import { FLAME } from "../../src/render/styles/real/white";
import { luma } from "./fire-rig";
import { skyOn } from "./real-sky";
import { shaderText } from "./shader-text";
import { readUnset } from "./shader-unset";
import { Stages, type Numbers } from "./stage-run";

/* eslint-disable @typescript-eslint/no-explicit-any */
type V3 = readonly [number, number, number];
const W = 320, H = 192, PEAK = 3.2, nodes = new FrameUniforms().nodes, sky = skyOn(new THREE.DataTexture(new Uint8Array(4).fill(128), 1, 1)) as any, outside = uniform(1) as any;
const postOf = (backend: "webgpu" | "webgl2", hdr: boolean, view = new View(), steady = true): any => new Post({ quality: { ...profileFor("high", false), tier: "low", post: steady }, caps: { backend, hdr }, nodes, renderer: { hasFeature: () => false } } as never, view, sky, { outside, openness: float(1), mist: null, see: (c: N) => c, behind: (c: N) => c, between: () => vec4(0) } as never, {} as never, null);
const sheet = (w: number, h: number): THREE.DataTexture => { const t = new THREE.DataTexture(new Float32Array(w * h * 4).fill(1), w, h, THREE.RGBAFormat, THREE.FloatType); t.magFilter = t.minFilter = THREE.LinearFilter; return t; };
let size = [W, H];

/** One full-screen pass of a post chain, into a sheet. */
class Pass {
  private readonly stages: Stages; private readonly given: Record<string, Numbers>;
  constructor(quad: THREE.QuadMesh, readonly to: THREE.DataTexture) {
    const m = new THREE.NodeMaterial(), { width: w, height: h } = to.image; m.lights = m.fog = false; m.colorNode = (quad.material as any).fragmentNode; this.stages = new Stages(m, new THREE.PlaneGeometry());
    Object.assign((this.stages.pixel as any).cpu.clock.renderer, { getRenderTarget: () => null, getDrawingBufferSize: (s: THREE.Vector2) => s.set(size[0], size[1]), getPixelRatio: () => 1 });
    this.given = Object.fromEntries(this.stages.pixel.inputs.map((s) => [s.name, new Float32Array(w * h * s.size)])); for (let i = 0; i < w * h; i++) (this.given.fragCoord as Float32Array).set([(i % w) + 0.5, Math.floor(i / w) + 0.5, 0.5, 1], i * 4);
  }
  run(): Float32Array { const { width: w, height: h, data } = this.to.image as unknown as { width: number; height: number; data: Float32Array }; size = [w, h]; data.set(this.stages.pixel.run(this.given, w * h).color.subarray(0, w * h * 4)); return data; }
}
/** The chain from the steadied picture to the screen, at one exposure. */
class Chain {
  private readonly post: any; private readonly full = sheet(W, H); private readonly copies = [4, 8, 16].map((k) => sheet(W / k, H / k)); private readonly downs: Pass[]; private readonly film: Pass; private readonly meter = sheet(1, 1);
  constructor(hdr = false) {
    const view = new View(), camera = new THREE.PerspectiveCamera(70, W / H, 0.05, 300); camera.updateMatrixWorld(); view.update(camera, W, H, true); this.post = postOf("webgpu", hdr, view);
    this.downs = this.copies.map((c) => new Pass(this.post.q.down, c)); this.film = new Pass(this.post.q.film, sheet(W, H));
  }
  /** `paint` gives exposed light. The exposure is that of noon, so the passes get the numbers that they get in play. */
  show(paint: (x: number, y: number) => V3 | number, set = 0.031): Picture {
    const { data } = this.full.image as unknown as { data: Float32Array }; for (let i = 0; i < W * H; i++) { const c = paint(i % W, Math.floor(i / W)); data.set((typeof c === "number" ? [c, c, c] : c).map((v) => v / set), i * 4); }
    (this.meter.image.data as Float32Array).fill(set); const { tex } = this.post;
    this.downs.forEach((d, k) => { const from = k ? this.copies[k - 1] : this.full; tex.from.value = from; this.post.glowSize.value.set(from.image.width, from.image.height); d.run(); });
    tex.still.value = this.full; tex.around.value = this.copies[1]; tex.meterNow.value = this.meter; return new Picture(this.film.run().slice());
  }
}
class Picture {
  constructor(readonly rgb: Float32Array) {}
  /** Mean light of a patch on the screen. Grain and rounding noise go out of it. */
  mean(x0: number, y0: number, x1: number, y1: number, take: (x: number, y: number) => boolean = () => true): number { let sum = 0, n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (take(x, y)) { sum += luma(this.rgb, (y * W + x) * 4); n++; } return sum / n; }
  column(x: number): number { return this.mean(x, 40, x + 1, H - 40); }
}
const code = (v: number): number => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const hour = (night: number, open = 1): void => { sky.night.value = night; sky.evening.value = 0; outside.value = open; };
const tile = (x: number, y: number, wide = 4): boolean => (Math.floor(x / wide) + Math.floor(y / wide)) % 2 === 0;
const plain = new Chain(), wide = new Chain(true);

describe("the film over a picture", () => {
  it("tells the picture and its soft copy apart, or every point would be its own surroundings", () => {
    // The picture, the copy and the meter. Without steadying there is no copy.
    for (const steady of [true, false]) { const { fragment } = shaderText(postOf("webgpu", false, new View(), steady).q.film.material, false, false); expect(fragment.match(/: texture_2d<f32>/g)).toHaveLength(steady ? 3 : 2); }
    const post = postOf("webgpu", false); expect(post.tex.around.value).toBe(post.glow[1].texture); expect(post.tex.around.value).not.toBe(post.tex.still.value);
  });
  it("opens the shade of a wood and leaves in it all the contrast that it has", () => {
    // Two tones a stop apart, on both sides of five stops under white: roots, trunks and leaves away from the sun.
    hour(0); const mid = 2 ** -5, p = plain.show((x, y) => mid * 2 ** (tile(x, y) ? 0.5 : -0.5)), light = p.mean(60, 60, 260, 130, (x, y) => tile(x, y)), dark = p.mean(60, 60, 260, 130, (x, y) => !tile(x, y));
    hour(1); const q = plain.show((x, y) => mid * 2 ** (tile(x, y) ? 0.5 : -0.5)), closed = q.mean(60, 60, 260, 130);
    expect((light + dark) / 2 / closed).toBeGreaterThan(1.6); expect(Math.log2(light / dark)).toBeGreaterThan(1.1); expect(Math.log2(light / dark)).toBeLessThan(2.1);
  });
  it("lets a spot of sun on the ground of a wood shine: the shade around it opens, and the spot neither dims nor flattens into it", () => {
    hour(0); const spot = (x: number, y: number): number => (Math.hypot(x - 160, y - 96) < 5 ? 1 : 2 ** -5), at = (p: Picture): number => p.mean(158, 94, 163, 99), rest = (p: Picture): number => p.mean(60, 60, 100, 130);
    const open = plain.show(spot), sun = plain.show(() => 1); hour(1); const shut = plain.show(spot);
    expect(at(open) / at(sun)).toBeGreaterThan(0.9); expect(at(open) / at(sun)).toBeLessThan(1.1); expect(rest(open) / rest(shut)).toBeGreaterThan(1.6); expect(at(open) / rest(open)).toBeGreaterThan(8);
  });
  it("draws no line along a trunk before the sky or a roof before a cloud", () => {
    hour(0);
    for (const [bright, dark] of [[0.4, 2 ** -5], [1, 2 ** -5], [1.5, 2 ** -3.5], [4, 2 ** -6]]) {
      // Each side is held against a picture that is all of its own tone, at the same place, for the corners of every picture are a little darker.
      const day = plain.show(() => bright), shade = plain.show(() => dark);
      // The surroundings are read in cells of sixteen pixels. An edge lies anywhere in one.
      for (const edge of [160, 165, 171]) {
        const p = plain.show((x) => (x < edge ? bright : dark)), told = `${bright} beside ${dark} at ${edge}`;
        for (let x = 60; x < edge - 1; x++) expect(Math.abs(Math.log2(p.column(x) / day.column(x))), `${told}, light, ${edge - x} from the edge`).toBeLessThan(0.035);
        // Glass spreads a little of the sky over the wood, and that fades out from the edge. Beside the edge the wood is nowhere darker than far off. Some
        // twenty pixels away it may be, by three or four of 255 steps: a cell there can hold a trace of sky that nothing tells from leaves. That has to be soft.
        // (Beside half a picture of flame the glass alone adds 1.6 stops. The surroundings may add a quarter of a stop to that.)
        let last = Infinity; for (let x = edge + 1; x < W - 60; x++) { const v = Math.log2(p.column(x) / shade.column(x)), at = `${told}, shade, ${x - edge} from the edge`; expect(v, at).toBeGreaterThan(x - edge < 10 ? -0.06 : -0.16); expect(v, at).toBeLessThan(bright > 2 ? 1.85 : 0.6); expect(v, at).toBeLessThan(last + 0.07); last = v; }
      }
    }
  });
  it("keeps the contrast of a wood right up to the sky", () => {
    hour(0); const wood = (x: number, y: number): number => 2 ** (-5 + (tile(x, y) ? 0.5 : -0.5)), p = plain.show((x, y) => (x < 171 ? 0.4 : wood(x, y)));
    const contrast = (x0: number, x1: number): number => Math.log2(p.mean(x0, 40, x1, H - 40, (x, y) => tile(x, y)) / p.mean(x0, 40, x1, H - 40, (x, y) => !tile(x, y)));
    const far = contrast(224, 288); for (const x of [176, 184, 192, 200]) { expect(contrast(x, x + 8) / far, `${x - 171} from the edge`).toBeGreaterThan(0.6); expect(contrast(x, x + 8) / far, `${x - 171} from the edge`).toBeLessThan(1.15); }
  });
  it("keeps the stone of a wall behind a torch, and the folds of a cloud before the sun", () => {
    hour(1); const bumps = (x: number, y: number): number => 5 * 2 ** (tile(x, y, 6) ? 0.4 : -0.4), p = plain.show(bumps, 0.6), light = p.mean(60, 60, 260, 130, (x, y) => tile(x, y, 6)), dark = p.mean(60, 60, 260, 130, (x, y) => !tile(x, y, 6));
    // The film that Real had before showed 251 and 253 here.
    expect(code(light) - code(dark)).toBeGreaterThan(7); expect(code(light)).toBeLessThan(252);
  });
  it("lets a flame glow into the dark around it, less and less and in no squares", () => {
    hour(1, 0); const flame: V3 = [4, 1.6, 0.4], dark = 2 ** -8, p = plain.show((x, y) => (Math.hypot(x - 160, y - 96) < 8 ? flame : dark), 0.4), ring = (r: number): number[] => Array.from({ length: 24 }, (_, i) => { const a = (i / 24) * 2 * Math.PI, x = Math.round(160 + Math.cos(a) * r), y = Math.round(96 + Math.sin(a) * r); return p.mean(x - 2, y - 2, x + 3, y + 3); });
    const at = [13, 18, 24, 32, 44].map((r) => { const all = ring(r); return { mean: all.reduce((a, b) => a + b) / 24, spread: Math.max(...all) / Math.min(...all) }; }), rest = p.mean(4, 4, 40, 40);
    expect(at[0].mean).toBeGreaterThan(2 * rest); at.slice(1).forEach((r, i) => expect(r.mean).toBeLessThan(at[i].mean * 1.02)); expect(at[4].mean).toBeLessThan(1.3 * rest); expect(Math.max(...at.map((r) => r.spread))).toBeLessThan(2);
  });
  it("shows white wool beside a torch as warm white, and rock that no flame reaches as grey as ever, with no blue rim between them", () => {
    // Left a wall of grey stone in the light of a torch with wool before it, right rock in the dark.
    hour(1, 0); const lit = (k: number): V3 => [FLAME[0] * k, FLAME[1] * k, FLAME[2] * k], p = plain.show((x, y) => (x >= 200 ? 0.02 : x >= 40 && x < 120 && y >= 60 && y < 130 ? lit(0.71) : lit(0.17)), 0.4), alone = plain.show(() => 0.02, 0.4);
    const mean = (of: Picture, x0: number, y0: number, x1: number, y1: number): number[] => [0, 1, 2].map((k) => { let sum = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) sum += of.rgb[(y * W + x) * 4 + k]; return sum / (x1 - x0) / (y1 - y0); });
    // In numbers of the screen. By hand, one white for the whole picture leaves blue at 0.55 of red here, and green at 0.84.
    const [r, g, b] = mean(p, 64, 80, 96, 110).map(code); expect(b / r).toBeGreaterThan(0.68); expect(b / r).toBeLessThan(0.8); expect(g / r).toBeGreaterThan(0.87); expect(g / r).toBeLessThan(0.96); expect(r).toBeGreaterThan(g); expect(g).toBeGreaterThan(b);
    const far = mean(p, 270, 50, 316, 140), same = mean(alone, 270, 50, 316, 140); far.forEach((v, k) => { expect(v / far[1], `channel ${k}`).toBeGreaterThan(0.97); expect(v / far[1], `channel ${k}`).toBeLessThan(1.03); expect(v / same[k], `channel ${k}, with no flame in the picture`).toBeCloseTo(1, 1); });
    for (let x = 202; x < 262; x += 4) { const c = mean(p, x, 20, x + 4, H - 20); expect(c[2] / c[0], `${x - 200} from the edge`).toBeLessThan(1.03); }
  });
  it("shows the same land on a screen with room above white, and the flame brighter than paper", () => {
    hour(0); const land = (x: number, y: number): V3 => { const s = 2 ** (-6 + (6 * x) / W) * (tile(x, y) ? 1.1 : 0.9) * 0.85; return [s, s * 0.8, s * 0.5]; }, a = plain.show(land), b = wide.show(land);
    for (let x = 0; x < W; x += 20) expect(b.mean(x, 20, x + 20, H - 20) / a.mean(x, 20, x + 20, H - 20)).toBeCloseTo(1, 2);
    const lamp = (x: number, y: number): number => (Math.hypot(x - 160, y - 96) < 10 ? 6 : 0.1), over = wide.show(lamp).mean(155, 91, 166, 102); expect(over).toBeGreaterThan(1.3); expect(over).toBeLessThan(PEAK); expect(plain.show(lamp).mean(155, 91, 166, 102)).toBeLessThan(1);
  });
  it("shows a cave the same by day and by night", () => {
    const rock = (x: number, y: number): number => 2 ** (-9 + (8 * x) / W) * (tile(x, y) ? 1.2 : 0.8); hour(0, 0); const day = plain.show(rock, 0.4); hour(1, 0); const night = plain.show(rock, 0.4); for (let x = 0; x < W; x += 20) expect(night.mean(x, 0, x + 20, H) / day.mean(x, 0, x + 20, H)).toBeCloseTo(1, 2);
  });
  it("rounds for the screen with noise of one step: a night sky does not sparkle and a bright one shows no bands", () => {
    hour(1); for (const [at, most] of [[2 ** -8, 2.6], [2 ** -5, 2.6], [0.3, 3.6]] as const) { const p = plain.show(() => at), all: number[] = []; for (let y = 60; y < 130; y++) for (let x = 60; x < 260; x++) all.push(code(p.rgb[(y * W + x) * 4])); const mean = all.reduce((a, b) => a + b) / all.length, off = all.map((v) => Math.abs(v - mean)).sort((a, b) => a - b); expect(off[Math.floor(all.length * 0.99)], `${at}`).toBeLessThan(most); expect(off[all.length >> 1], `${at}`).toBeGreaterThan(0.2); }
  });
  it("is written for WebGPU and WebGL 2, with steadying and without, and leaves nothing unset", () => {
    for (const backend of ["webgpu", "webgl2"] as const) for (const steady of [true, false]) { const { fragment } = shaderText(postOf(backend, false, new View(), steady).q.film.material, backend === "webgl2", false); expect(readUnset(fragment), `${backend} ${steady}`).toEqual([]); expect(fragment).not.toMatch(/NaN|undefined/); }
  });
});
