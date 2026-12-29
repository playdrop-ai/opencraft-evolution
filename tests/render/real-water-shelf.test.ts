/**
 * How deep the water of Real is shown to be (`eased` and `sight` in fluids.ts), asked of the shader itself on the processor, pixel by pixel at the size of a screen: over
 * a deep bed with a post in it, and along a beach. No pixel may differ from the next by the turn of its looks, or a woven net lies on the water. A shore is a shelf from
 * every height, and a post is none.
 *
 * The numbers are taken after the pictures of a moment are added up as post.ts does for an eye that stands still. Waves and the slow noises rest: what is left is the work of
 * the looks alone. Not asked here: how the picture looks on a graphics card, and what a moving camera does to it.
 */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { bedKeep } from "../../src/render/core/hush";
import { rememberNodeTypes } from "../../src/render/core/node-types";
import { Fluids } from "../../src/render/styles/real/fluids";
import { Fn, bool, float, instanceIndex, length, max, pixelNoise, storage, texture, vec4, type N } from "../../src/render/styles/real/tsl";
import { View } from "../../src/render/styles/real/view";
import { cameraFor, type V3 } from "./fire-rig";
import { CpuCompute } from "./wgsl-run";

/* eslint-disable @typescript-eslint/no-explicit-any */
rememberNodeTypes();
const W = 640, H = 360, LEVEL = 60.875, NEAR = 0.05, FAR = 300, SIDE = 64, LOW = 52, TALL = 16;
/** Share of the last pictures that post.ts keeps while one stands still, and how many pictures lie between two that are held against each other. */
const REST = 0.93, LATER = 7;

/** Solid blocks around the middle of a small world. The top of the land is at 61, the water stands a hand below it. */
type Solid = (x: number, y: number, z: number) => boolean;
/** A pool four deep, with a post one block wide. */
const post: Solid = (x, y, z) => y < 57 || (x === 0 && z === -5 && y < 64) || (y < 61 && Math.max(Math.abs(x), Math.abs(z)) > 24);
/** Land for x < 0, then a bed that goes down a block every three metres. The second one has its land a block higher. */
const beach: Solid = (x, y) => y < (x < 0 ? 61 : 60 - Math.min(3, Math.floor(x / 3))), tall: Solid = (x, y, z) => beach(x, y, z) || (x < 0 && y < 62);
/** A bed that goes from one block to two at x = 3, far from any shore. */
const ledge: Solid = (x, y) => y < (x < 3 ? 60 : 59);

interface Look { eye: V3; at: V3; steady?: boolean; /** Pixels to ask, as x, y, width and height. */ patch: readonly [number, number, number, number]; frames?: number }
/** `kept`: how much of the bed shows, added up, `before` the same some pictures earlier, `raw` in one picture alone. `shore`: its share of a shore. `ok`: water is seen there, and a bed under it. */
interface Seen { w: number; h: number; eased: Float32Array; shore: Float32Array; kept: Float32Array; before: Float32Array; raw: Float32Array; own: Float32Array; x: Float32Array; z: Float32Array; ok: boolean[] }

function look(solid: Solid, { eye, at, steady = true, patch: [px, py, w, h], frames = steady ? 40 : 1 }: Look): Seen {
  const camera = cameraFor({ eye, at, w: W, h: H }), view = new View(); view.update(camera, W, H, false);
  // The blocks once as plain numbers, then the depth of every pixel of the whole picture, for the looks go anywhere in it.
  const cells = new Uint8Array(SIDE * SIDE * TALL), half = SIDE / 2; for (let y = 0; y < TALL; y++) for (let z = 0; z < SIDE; z++) for (let x = 0; x < SIDE; x++) cells[(y * SIDE + z) * SIDE + x] = solid(x - half, y + LOW, z - half) ? 1 : 0;
  const v = new THREE.Vector3(), tan = Math.tan((70 * Math.PI) / 360), deep = new Float32Array(W * H * 4);
  /** One metre along the view, through the middle of a pixel. */
  const ray = (x: number, y: number): V3 => { v.set((((x + 0.5) / W) * 2 - 1) * tan * (W / H), (1 - ((y + 0.5) / H) * 2) * tan, -1).applyQuaternion(camera.quaternion); return [v.x || 1e-9, v.y || 1e-9, v.z || 1e-9]; };
  const hit = (d: V3): number => {
    const c = eye.map(Math.floor), next = [0, 1, 2].map((k) => (c[k] + (d[k] > 0 ? 1 : 0) - eye[k]) / d[k]);
    for (let i = 0; i < 200; i++) {
      const k = next[0] < next[1] ? (next[0] < next[2] ? 0 : 2) : next[1] < next[2] ? 1 : 2, t = next[k]; c[k] += d[k] > 0 ? 1 : -1; next[k] += 1 / Math.abs(d[k]);
      const [x, y, z] = [c[0] + half, c[1] - LOW, c[2] + half]; if (y < 0) return t; if (x < 0 || z < 0 || x >= SIDE || z >= SIDE || y >= TALL) return FAR; if (cells[(y * SIDE + z) * SIDE + x]) return t;
    }
    return FAR;
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) deep.set([(FAR - (NEAR * FAR) / Math.max(NEAR, Math.min(hit(ray(x, y)), FAR))) / (FAR - NEAR), 0, 0, 1], (y * W + x) * 4);
  const map = new THREE.DataTexture(deep, W, H, THREE.RGBAFormat, THREE.FloatType); map.minFilter = map.magFilter = THREE.NearestFilter;

  const count = w * h, given = new Float32Array(count * 4), out = new Float32Array(count * 4), x = new Float32Array(count), z = new Float32Array(count), ok: boolean[] = [], from = storage(new THREE.StorageBufferAttribute(given, 4), "vec4", count).toReadOnly(), to = storage(new THREE.StorageBufferAttribute(out, 4), "vec4", count);
  for (let i = 0; i < count; i++) { const [a, b] = [px + (i % w), py + Math.floor(i / w)], r = ray(a, b), t = r[1] < 0 ? (LEVEL - eye[1]) / r[1] : FAR, land = hit(r); ok.push(t < land && land < FAR && t < 30); x[i] = eye[0] + r[0] * t; z[i] = eye[2] + r[2] * t; given.set([a + 0.5, b + 0.5, Math.max(Math.min(t, 30), 0.05), 0], i * 4); }
  const fluids: any = Object.assign(Object.create(Fluids.prototype), { d: { view, mirror: steady, webgpu: true }, depth: texture(map) }), home = view.eye as N;
  const node = (Fn(() => {
    const g: N = from.element(instanceIndex).toVar(), uv = g.xy.div(view.size).toVar(), way = view.worldRay(uv).toVar(), wp = home.add(way.mul(g.z)).toVar(), dist = length(wp.sub(home)).toVar(), behind = fluids.metres(uv).toVar(), bed = home.add(way.mul(behind)).toVar(), below = max(wp.y.sub(bed.y), 0).toVar();
    const p = { wp, dist, dir: wp.sub(home).div(dist).toVar(), z: g.z, top: bool(true), a: vec4(0.5), c: vec4(0.5), grain: pixelNoise(g.xy, view.frame).toVar() }, { eased, shore } = fluids.eased(p, below, bed), through = max(behind.sub(g.z), 0).mul(dist.div(g.z)).toVar();
    to.element(instanceIndex).assign(vec4(eased, bedKeep(eased, fluids.sight(p, eased, below, through)), below, shore).mul(float(1)));
  })() as N).compute(count) as THREE.ComputeNode;
  const cpu = new CpuCompute(), eased = new Float32Array(count), shore = new Float32Array(count), kept = new Float32Array(count), before = new Float32Array(count), raw = new Float32Array(count), own = new Float32Array(count);
  for (let f = 0; f < frames; f++) {
    // The number of the picture starts anew after 64 of them, and here that lies in the middle.
    (view.frame as any).value = steady ? (f + 44) % 64 : 0; cpu.compute(node, count); const keep = Math.min(REST, f / (f + 1)); if (f === frames - LATER) before.set(kept);
    for (let i = 0; i < count; i++) { eased[i] = eased[i] * keep + out[i * 4] * (1 - keep); raw[i] = out[i * 4 + 1]; kept[i] = kept[i] * keep + raw[i] * (1 - keep); own[i] = out[i * 4 + 2]; shore[i] = shore[i] * keep + out[i * 4 + 3] * (1 - keep); }
  }
  return { w, h, eased, shore, kept, before, raw, own, x, z, ok };
}

type Where = (i: number) => boolean;
const all: Where = () => true, few = 100;
/** How much a pixel differs from the mean of its four neighbours, as a share of the light there. The edges of blocks are left out: only where the bed goes on smoothly does it count. */
function grain(s: Seen, of: Float32Array, where = all): number {
  let off = 0, sum = 0, n = 0;
  for (let y = 1; y < s.h - 1; y++) for (let x = 1; x < s.w - 1; x++) { const i = y * s.w + x, by = [i - 1, i + 1, i - s.w, i + s.w]; if (!s.ok[i] || !where(i) || by.some((j) => !s.ok[j] || Math.abs(s.own[j] - s.own[i]) > 0.12)) continue; off += (of[i] - by.reduce((a, j) => a + of[j] / 4, 0)) ** 2; sum += of[i]; n++; }
  expect(n, "pixels that count").toBeGreaterThan(few); return Math.sqrt(off / n) / (sum / n);
}
const mean = (s: Seen, of: Float32Array, where = all): number => { let a = 0, n = 0; of.forEach((v, i) => { if (s.ok[i] && where(i)) { a += v; n++; } }); expect(n, "pixels that count").toBeGreaterThan(30); return a / n; };
/** How much a pixel changes from one picture to one shortly after it. */
const drift = (s: Seen): number => { let a = 0, b = 0; s.ok.forEach((o, i) => { if (o) { a += (s.kept[i] - s.before[i]) ** 2; b += 1; } }); return Math.sqrt(a / b) / mean(s, s.kept); };

describe("a post in deep water", () => {
  it.each([0.15, 0.5, 2])("leaves no net on the water for an eye %f m over it", (high) => {
    const e = LEVEL + high, s = look(post, { eye: [1.5, e, 0.5], at: [1, e - 0.9 - high * 0.4, -3], patch: [250, 200, 72, 60] }), bed: Where = (i) => s.own[i] > 3.8, told = `one ${grain(s, s.raw).toFixed(4)}, all ${grain(s, s.kept).toFixed(4)}, bed ${grain(s, s.kept, bed).toFixed(4)}, drift ${drift(s).toFixed(4)}, deep ${mean(s, s.eased, bed).toFixed(3)}, kept ${mean(s, s.kept, bed).toFixed(3)}`;
    // While every look counted that ended within seven metres it was 0.025, 0.027 and 0.108 added up, and up to 0.4 in one picture. What is left of it lies on the bark of the post.
    expect(grain(s, s.kept), told).toBeLessThan(0.02); expect(grain(s, s.kept, bed), told).toBeLessThan(0.006); expect(grain(s, s.raw), told).toBeLessThan(0.15); expect(drift(s), told).toBeLessThan(0.016);
    // A post is no shore: the bed around it stays as deep as it is.
    expect(Math.abs(mean(s, s.eased, bed) - mean(s, s.own, bed)), told).toBeLessThan(0.12);
  });
  it("keeps deep objects out of sight at grazing angles in a shared world", () => {
    // A shallow ray through more than fourteen metres of water and a steeper
    // one. Sample the middle of the pool so neither ray can reach the far wall.
    const eye: V3 = [8.5, LEVEL + 0.5, 0.5];
    const scan = (slope: number) => look(post, { eye, at: [8.5, LEVEL + 0.5 - slope, -0.5], patch: [284, 175, 72, 10], frames: 8 });
    const s = scan(0.245), near = scan(0.8);
    expect(mean(near, near.own)).toBeGreaterThan(3.8);
    expect(mean(near, near.kept)).toBeGreaterThan(0.1);
    expect(mean(s, s.own)).toBeGreaterThan(3.8);
    expect(mean(s, s.kept)).toBeLessThan(0.001);
  });
});

describe("a beach", () => {
  const stands: readonly (readonly [string, V3, V3])[] = [["from the land", [-1.5, 62.62, 0], [1.5, 60.9, -1.5]], ["along the shore", [1.5, 61.62, 0], [0.8, 60.5, -3]], ["from above", [2, 65.6, 3], [1, 60.8, -1]]];
  /** How deep it is shown between two distances from the shore. */
  const depth = (s: Seen, a: number, b: number): number => mean(s, s.eased, (i) => s.x[i] >= a && s.x[i] < b);
  it.each([["added up", true], ["alone, where no pictures are added up", false]] as const)("is a shelf that falls away over three metres, and the same one from every side: %s", (_, steady) => {
    const half: number[] = [];
    for (const [name, eye, at] of stands) {
      const s = look(beach, { eye, at, steady, patch: [200, 130, 200, 70], frames: steady ? 16 : 1 }), near = depth(s, 0.3, 0.75), one = depth(s, 0.75, 1.25), two = depth(s, 1.25, 2), told = `${name}: ${near.toFixed(2)} ${one.toFixed(2)} ${two.toFixed(2)}`; half.push(one);
      // (Alone it is a stair of a few low steps, one for each look.)
      expect(near, told).toBeLessThan(0.25); expect(one, told).toBeGreaterThan(near + (steady ? 0.05 : 0)); expect(two, told).toBeGreaterThan(one + 0.05); expect(one, told).toBeLessThan(0.45);
    }
    expect(Math.max(...half) - Math.min(...half), half.join()).toBeLessThan(0.12);
  });
  it.each([["wading", [1.5, LEVEL + 0.7, 0]], ["on the bank", [-0.5, LEVEL + 1.7, 0]], ["swimming", [1.5, LEVEL + 0.4, 0]]] as [string, V3][])("goes on along the shore eight to fourteen metres off: %s", (_, eye) => {
    // Low land is grazed for metres there before a look comes down to the height of the water.
    const s = look(beach, { eye, at: [0.6, LEVEL, -10], patch: [270, 165, 100, 32], frames: 16 }), off: Where = (i) => s.z[i] < -8 && s.z[i] > -14, near = mean(s, s.eased, (i) => off(i) && s.x[i] > 0.1 && s.x[i] < 0.6), edge = mean(s, s.shore, (i) => off(i) && s.x[i] < 0.35);
    expect(near, `${near.toFixed(2)}, shore ${edge.toFixed(2)}`).toBeLessThan(0.4); expect(edge).toBeGreaterThan(0.6);
  });
  it("lies before a bank a block higher too, for who stands on it and for who looks at it", () => {
    for (const [eye, at] of [[[-0.2, 63.6, 0], [0.5, 60.9, -1.5]], [[3.5, 61.6, 0], [0, 60.9, -1]]] as [V3, V3][]) { const s = look(tall, { eye, at, patch: [200, 130, 200, 90], frames: 16 }), near = depth(s, 0, 0.6), edge = mean(s, s.shore, (i) => s.x[i] < 0.4); expect(near, `${eye}: ${near.toFixed(2)}, shore ${edge.toFixed(2)}`).toBeLessThan(0.35); expect(edge).toBeGreaterThan(0.6); }
  });
  it("eases the step from one block to two from both sides of it", () => {
    const s = look(ledge, { eye: [3, 63.6, 1.5], at: [3, 60.4, -0.6], patch: [240, 120, 160, 120], frames: 16 }), up = mean(s, s.eased, (i) => Math.abs(s.own[i] - 0.875) < 0.02 && s.x[i] > 2.8), down = mean(s, s.eased, (i) => Math.abs(s.own[i] - 1.875) < 0.02 && s.x[i] < 3.2);
    expect(up, `${up.toFixed(2)} and ${down.toFixed(2)}, of 0.88 and 1.88`).toBeGreaterThan(0.95); expect(down, `${up.toFixed(2)} and ${down.toFixed(2)}`).toBeLessThan(1.8); expect(down).toBeGreaterThan(up);
  });
  it("has its line of bubbles, which the foot of a post has not", () => {
    // The line is drawn from a share of 0.3 on, and in full from 0.6 on.
    const s = look(post, { eye: [1.5, LEVEL + 2, 0.5], at: [0.5, LEVEL, -3.9], patch: [270, 150, 100, 60], frames: 16 }), foot = mean(s, s.shore, (i) => s.x[i] > 0 && s.x[i] < 1 && s.z[i] < -3.8 && s.z[i] > -4); expect(foot, foot.toFixed(2)).toBeLessThan(0.3);
  });
  it("comes all the way up at its edge, for who wades there and for who swims", () => {
    for (const [eye, at] of [[[2, 61.62, 0], [0, 60.9, -1.5]], [[4.5, 61.175, 0], [0, 60.6, -1]]] as [V3, V3][]) for (const steady of [true, false]) { const s = look(beach, { eye, at, steady, patch: [200, 130, 200, 70], frames: steady ? 16 : 1 }); expect(depth(s, 0, 0.25)).toBeLessThan(0.05); }
  });
  it.each([0.15, 0.5, 2])("has no net on it for an eye %f m over the water", (high) => {
    const e = LEVEL + high, s = look(beach, { eye: [4.5, e, 0.5], at: [0, e - 0.6 - high * 0.4, -2.5], patch: [280, 200, 72, 60] }), told = `one ${grain(s, s.raw).toFixed(4)}, all ${grain(s, s.kept).toFixed(4)}, drift ${drift(s).toFixed(4)}`;
    expect(grain(s, s.kept), told).toBeLessThan(0.015); expect(drift(s), told).toBeLessThan(0.02);
  });
  it("has no grain at all where no pictures are added up", () => {
    const s = look(beach, { eye: [1.5, 61.62, 0], at: [0.8, 60.5, -3], steady: false, patch: [200, 130, 200, 70] }); expect(grain(s, s.kept)).toBeLessThan(0.008);
  });
});
