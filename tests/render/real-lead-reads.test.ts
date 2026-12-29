/**
 * How a pixel looks up the leading light (`lead.ts`). All rock of a cave does it, so it has to be short: here it is held against the same question asked the long way, corner by corner, in memory
 * that is filled with anything a card can find there. The shaders of the game run on the processor, and a read outside of a buffer stops them.
 */
import * as THREE from "three/webgpu";
import { afterAll, describe, expect, it } from "vitest";
import { FACES, GX, GY, GZ, LATE } from "../../src/render/styles/real/faces";
import { EVEN, leading, readMean, squarely } from "../../src/render/styles/real/lead";
import { ROW, WORDS } from "../../src/render/styles/real/relight";
import { axisOf } from "../../src/render/styles/real/tracer";
import { Fn, If, dot, float, floor, fract, instanceIndex, int, ivec3, max, select, storage, texture3D, uvec3, vec3, vec4, type N } from "../../src/render/styles/real/tsl";
import { Boxes, MIDNIGHT, Rig, type Asked } from "./light-rig";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Lead = { dir: N; light: N };
const LED_AT = WORDS + 1, SIDES = 6;

/** The long way: every corner finds its own cell, its face and its word, and each way along the wall is a vector. */
function plainly(volume: any, spot: N, look: N): Lead {
  const { relight } = volume, axis = int(look).shiftRight(int(1)).toVar(), right = axisOf(select(axis.equal(int(0)), int(1), int(0))).toVar(), ahead = axisOf(select(axis.equal(int(2)), int(1), int(2))).toVar(), out = axisOf(axis).mul(select(int(look).bitAnd(int(1)).equal(int(1)), float(-1), float(1))).toVar();
  const q = spot.sub(right.add(ahead).mul(0.5)).toVar(), low = floor(q).toVar(), part = q.sub(low).toVar(), u = dot(part, right).toVar(), v = dot(part, ahead).toVar(), sum = vec4(0).toVar();
  for (const [i, k] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    const cell = uvec3(ivec3(low.add(right.mul(i)).add(ahead.mul(k))).bitAnd(ivec3(GX - 1, GY - 1, GZ - 1))).toVar(), { home, is } = relight.faceAt(cell.z.mul(GY).add(cell.y).mul(GX).add(cell.x), look);
    If(is, () => { const { mean, bright } = readMean(relight.told.element(home.add(LED_AT)).toVar()); sum.addAssign(vec4(mean, 1).mul(bright.mul(i ? u : u.oneMinus()).mul(k ? v : v.oneMinus()))); });
  }
  const { x, y, z, w } = leading(select(sum.w.greaterThan(0), sum.xyz.div(max(sum.w, 1e-12)), vec3(0, 0, EVEN))).toVar();
  const c: N = texture3D(relight.light, vec3(spot.x.div(GX), float(look).mul(ROW).add(1).add(fract(spot.y.div(GY)).mul(GY)).div(ROW * 6), spot.z.div(GZ))).level(0).toVar();
  return { dir: right.mul(x).add(ahead.mul(y)).add(out.mul(z)), light: squarely(c.xyz.div(max(c.w, 1e-3)), w, z) };
}

/** The same numbers each time. */
function dice(seed: number): () => number { let s = seed; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return ((s >>> 8) + 0.5) / 2 ** 24; }; }

describe("the leading light of a pixel", () => {
  const r = new Rig(new Boxes(110), [0, 70, 0], MIDNIGHT), volume = r.volume as any, { relight, list } = volume, roll = dice(5);
  afterAll(() => r.dispose());

  /** Fills the memory: faces with a number, among them the first and the last one, none, and such that found no room. Their words are any that `keepMean` can write. */
  function litter(): void {
    const told = list.told as Uint16Array, kept = relight.kept.value.array as Uint32Array, light = r.cpu.texels(relight.light);
    for (let i = 0; i < told.length; i++) { const k = roll(); told[i] = k < 0.2 ? 0 : k < 0.3 ? LATE : k < 0.31 ? 1 : k < 0.32 ? FACES : 1 + Math.floor(roll() * FACES); }
    for (let n = 0; n < FACES; n++) { const top = Math.floor(roll() * 256); kept[n * relight.stride + LED_AT] = roll() < 0.1 || !top ? 0 : ((top << 24) | Math.floor(roll() * 2 ** 24)) >>> 0; }
    for (let i = 0; i < light.length; i += 4) { const a = [0, 0.12, 1][Math.floor(roll() * 3)]; light.set([roll() * 4 * a, roll() * 4 * a, roll() * 4 * a, a], i); }
  }
  const ways = (of: (spot: N, look: N) => Lead): ((...at: Asked[]) => number[][])[] => [r.ask((p) => { const { dir, light } = of(p.xyz, int(p.w)); return vec4(dir, light.y); }), r.ask((p) => vec4(of(p.xyz, int(p.w)).light, 1))];

  it("is the same as when each of the four faces is asked on its own, on all six sides, over the ends of the grid and beside faces that are not there", () => {
    litter();
    // Anywhere, left and right of nought, on and between the middles of cells and right at the ends, where the grid begins anew.
    const n = SIDES * 1500, at = Array.from({ length: n }, (_, i): Asked => { const p = [roll() * 260 - 130, roll() * 120, roll() * 260 - 130], end = [GX, GY, GZ]; return { p: p.map((c, a) => (i % 5 === 1 ? Math.round(c * 2) / 2 : i % 5 === 2 ? Math.round(c / end[a]) * end[a] + (roll() - 0.5) * 2 : c)) as unknown as Asked["p"], n: [0, 0, 1], w: i % SIDES }; });
    const [ours, ourLight] = ways((s, l) => volume.lead(s, l)).map((ask) => ask(...at)), [theirs, theirLight] = ways((s, l) => plainly(volume, s, l)).map((ask) => ask(...at)); let off = 0, faint = 0, strong = 0;
    ours.forEach((o, i) => { for (let c = 0; c < 3; c++) { off = Math.max(off, Math.abs(o[c] - theirs[i][c])); const a = ourLight[i][c], b = theirLight[i][c]; faint = Math.max(faint, Math.abs(a - b) / Math.max(b, 1e-3)); strong = Math.max(strong, b); } expect(Math.hypot(o[0], o[1], o[2])).toBeCloseTo(1, 4); });
    expect(off).toBeLessThan(2e-5); expect(faint).toBeLessThan(2e-5); expect(strong).toBeGreaterThan(1);
  });

  it("is that of even light, straight ahead and without strength, where no face is known", () => {
    litter(); (list.told as Uint16Array).forEach((_, i, all) => { all[i] = i % 2 ? LATE : 0; }); const [ask, light] = ways((s, l) => volume.lead(s, l));
    for (let look = 0; look < SIDES; look++) { const at: Asked = { p: [3.2, 70.6, -4.1], n: [0, 0, 1], w: look }, [d] = ask(at); [0, 1, 2].forEach((c) => expect(d[c]).toBeCloseTo(c === look >> 1 ? (look & 1 ? -1 : 1) : 0, 5)); expect(Math.max(...light(at)[0].slice(0, 3))).toBeLessThan(5e-3); }
  });

  it("asks for eight words, and for none of them in turn: there is no loop, and nothing it has to wait for but the four numbers of the faces", () => {
    const node = (of: (spot: N, look: N) => Lead): THREE.ComputeNode => { const from = storage(new THREE.StorageBufferAttribute(new Float32Array(16), 4), "vec4", 4).toReadOnly(), to = storage(new THREE.StorageBufferAttribute(new Float32Array(16), 4), "vec4", 4); return (Fn(() => { const p: N = from.element(instanceIndex.bitAnd(3)).toVar(), { dir, light } = of(p.xyz, int(p.w)); to.element(instanceIndex.bitAnd(3)).assign(vec4(dir, light.y)); })() as N).compute(1) as THREE.ComputeNode; };
    const canvas = { width: 1, height: 1, style: {}, addEventListener: () => undefined, removeEventListener: () => undefined, getContext: () => null }, renderer = new THREE.WebGPURenderer({ canvas } as any) as any; renderer.hasFeature = () => true;
    const cost = (of: (spot: N, look: N) => Lead): Record<string, number> => {
      const n = node(of), b = renderer.backend.createNodeBuilder(n, renderer); b.build(); r.cpu.compute(n); const text = b.computeShader as string, count = (t: string, q: RegExp): number => [...t.matchAll(q)].length, js = r.cpu.source(n).replace(/>>>0|\|0\b/g, "");
      // The processor has to wrap whole numbers by hand, which is no work for a card: that is left out of the sums.
      return { reads: count(text, /\.value\[/g) - 2, loops: count(text, /\bfor \(|\bloop\b|\bwhile\b/g), branches: count(text, /\bif \(/g), pictures: count(text, /textureSample/g), sums: count(js.slice(js.indexOf("function main")), /[-+*/&|<>?]+|\b(?:min|max|floor|pow|sqrt|fround)\b/g) };
    };
    const ours = cost((s, l) => volume.lead(s, l)), theirs = cost((s, l) => plainly(volume, s, l)), what = `${JSON.stringify(theirs)} -> ${JSON.stringify(ours)}`;
    expect(ours.reads, what).toBe(8); expect(ours.loops, what).toBe(0); expect(ours.pictures, what).toBe(1); expect(ours.branches, what).toBeLessThan(theirs.branches / 3); expect(ours.sums, what).toBeLessThan(theirs.sums * 0.8);
  });
});
