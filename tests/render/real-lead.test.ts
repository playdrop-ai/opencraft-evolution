/**
 * The leading light of a cave (`lead.ts`): which way most of the soft light of crystals and lava comes from, and what rock that leans, or lies behind a ledge of its own, gets of it.
 * It is held against light that is followed ray by ray through the same blocks. All of it runs in the shaders of the game itself, on the processor.
 */
import { lights } from "three/tsl";
import * as THREE from "three/webgpu";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { BLOCK } from "../../src/content/blocks";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { profileFor } from "../../src/render/core/quality";
import { TerrainStore } from "../../src/render/core/terrain";
import { immutableLocals } from "../../src/render/core/wgsl-locals";
import { Air } from "../../src/render/styles/real/air";
import { MatterTable } from "../../src/render/styles/real/ground/maps";
import { shadeGround } from "../../src/render/styles/real/ground/shade";
import { groundUniforms, sheetVertex } from "../../src/render/styles/real/ground/sheets";
import { KeyLamps, LEAD } from "../../src/render/styles/real/key-lamp";
import { keepMean, leading, lit, readMean, type Leads } from "../../src/render/styles/real/lead";
import { RealLight, registerLight } from "../../src/render/styles/real/light";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { WORDS } from "../../src/render/styles/real/relight";
import { SunShadows } from "../../src/render/styles/real/shadows";
import { Stuff, TILES, type TileName } from "../../src/render/styles/real/stuff";
import { useCell } from "../../src/render/styles/real/surface";
import { axisOf, matterTable } from "../../src/render/styles/real/tracer";
import { float, int, select, uniform, vec4, type N } from "../../src/render/styles/real/tsl";
import { View } from "../../src/render/styles/real/view";
import type { RenderContext } from "../../src/render/types";
import { World } from "../../src/world";
import { GROUND_WORDS } from "../../src/world/skin";
import { Boxes, MIDNIGHT, Rig, colours, luma } from "./light-rig";
import { readUnset } from "./shader-unset";
import { Stages, type Numbers } from "./stage-run";

/* eslint-disable @typescript-eslint/no-explicit-any */
vi.stubGlobal("document", { baseURI: "http://localhost/" });
type P3 = readonly [number, number, number];
const table = matterTable(colours()), Y = 70;
const LOOK: readonly P3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const dot = (a: P3, b: P3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], mean = (a: readonly number[]): number => a.reduce((s, v) => s + v, 0) / a.length, rms = (a: readonly number[]): number => Math.sqrt(mean(a.map((v) => v * v)));

/** A cave of andesite, 15 wide, 7 high and 13 deep, with whatever `more` puts in. */
const cave = (more: (w: Boxes) => void, high = true): Rig => { const w = new Boxes(110).fill([-9, Y - 2, -8], [9, Y + 8, 8], "andesite").fill([-7, Y, -6], [7, Y + 6, 6], 0); more(w); return new Rig(w, [0.5, Y + 1.7, 0.5], MIDNIGHT, high).run(70); };
const pool = (w: Boxes): unknown => w.fill([2, Y - 1, -2], [5, Y - 1, 1], "lava"), crystals = (w: Boxes): void => { w.put(-8, Y + 3, 0, "glow_crystal"); w.put(-8, Y + 3, 1, "glow_crystal"); };

interface Ray { dir: P3; light: number[] }
/** Light from all sides of a place on a face, evenly spread: what each ray ends on sends back what the volume says it does. */
function seen(r: Rig, p: P3, n: P3, count = 16000): Ray[] {
  const axis = n.findIndex((c) => c !== 0), sign = n[axis], from = p.map((c, i) => c + n[i] * 1e-3), out: Ray[] = [], u = (axis + 1) % 3, v = (axis + 2) % 3;
  for (let i = 0; i < count; i++) {
    const up = (i + 0.5) / count, a = i * 2.399963, flat = Math.sqrt(1 - up * up), d = [0, 0, 0]; d[axis] = sign * up; d[u] = flat * Math.cos(a); d[v] = flat * Math.sin(a);
    const hit = r.volume.occupancy.march(from[0], from[1], from[2], d[0], d[1], d[2], 60), light = [0, 0, 0];
    if (hit) {
      const s = d[hit.axis] > 0 ? -1 : 1, line = hit.id * 24 + (hit.axis === 1 ? (s > 0 ? 8 : 16) : 0), cell = from.map((c, k) => Math.floor(c + d[k] * hit.t + (k === hit.axis ? s * 0.5 : 0))), f = r.face(cell[0], cell[1], cell[2], hit.axis * 2 + (s > 0 ? 0 : 1));
      for (let c = 0; c < 3; c++) light[c] = table[line + 4 + c] + (f ? (table[line + c] * (f.soft[c] + f.lamps[c])) / Math.PI : 0);
    }
    out.push({ dir: d as unknown as P3, light });
  }
  return out;
}
/** What falls on a facet there that looks `n`. */
const falls = (rays: readonly Ray[], n: P3): number[] => rays.reduce((s, { dir, light }) => { const k = Math.max(dot(dir, n), 0) * 2 * Math.PI / rays.length; return s.map((v, c) => v + light[c] * k); }, [0, 0, 0]);

/** The side of a block by its number, as the shader has it. */
const faceOf = (look: N): N => axisOf(int(look).shiftRight(int(1))).mul(select(int(look).bitAnd(int(1)).equal(int(1)), float(-1), float(1)));
/** Soft light on facets as it was before, and as it is with its leading part told from the rest: `w` is the side, `v` what the relief leaves of that part. `lead`: the way to it, and the share of all light it has. */
const asks = (r: Rig) => ({
  before: r.ask((p, n) => { const face = faceOf(p.w).toVar(); return vec4(r.volume.gather(r.volume.spot(p.xyz, face), n.xyz, face).xyz, 1); }),
  after: r.ask((p, n) => { const face = faceOf(p.w).toVar(), spot = r.volume.spot(p.xyz, face).toVar(), { dir, light } = r.volume.lead(spot, int(p.w)); return vec4(lit(r.volume.gather(spot, n.xyz, face).xyz.toVar(), n.xyz, face, n.w, { dir: dir.toVar(), light: light.toVar() }), 1); }),
  lead: r.ask((p) => { const face = faceOf(p.w).toVar(), spot = r.volume.spot(p.xyz, face).toVar(), { dir, light } = r.volume.lead(spot, int(p.w)), one = light.toVar(), all = r.volume.gather(spot, face, face).toVar(); return vec4(dir, one.g.mul(dir.dot(face)).div(all.g.max(1e-9))); }),
});
/** Facets that lean from a side by so many degrees, each to eight sides. One and the fourth after it lean opposite ways. */
function facets(look: number, leans: readonly number[]): P3[] {
  const n = LOOK[look], a = look >> 1, u = a === 0 ? 1 : 0, v = a === 2 ? 1 : 2;
  return leans.flatMap((lean) => Array.from({ length: 8 }, (_, k): P3 => { const c = Math.cos((lean * Math.PI) / 180), s = Math.sin((lean * Math.PI) / 180), f = [0, 0, 0]; f[a] = n[a] * c; f[u] = s * Math.cos((k * Math.PI) / 4); f[v] = s * Math.sin((k * Math.PI) / 4); return f as unknown as P3; }));
}
const spots: [string, P3, number][] = [];
for (const x of [-5.5, -3.2, -0.5, 1.7, 4.4]) spots.push(["back", [x, Y + 1.3, -6], 4], ["back high", [x, Y + 4.6, -6], 4], ["floor", [x, Y, 2.3], 2], ["roof", [x, Y + 7, 1.4], 3]);
for (const z of [-4.5, -1.2, 2.6]) spots.push(["left", [-7, Y + 2.4, z], 0], ["right", [8, Y + 3.3, z], 1]);

describe("what the leading light is", () => {
  it("fits into a word, and one direction and even light are told apart by the mean of both", () => {
    const r = cave(() => undefined), through = r.ask((p) => { const { mean, bright } = readMean(keepMean(p.xyz, p.w).toVar()); return vec4(mean, bright); }), split = r.ask((p) => leading(p.xyz));
    for (const m of [[0, 0, 1], [0.7, -0.6, 0.3], [-1, 0, 0], [0.013, 0.2, 0.667]] as P3[]) for (const b of [2e-4, 0.03, 1, 700]) { const [got] = through({ p: m, n: m, w: b }); m.forEach((c, i) => expect(Math.abs(got[i] - c)).toBeLessThan(0.0041)); expect(got[3] / b).toBeGreaterThan(0.95); expect(got[3] / b).toBeLessThan(1.05); }
    expect(through({ p: [0.3, 0.3, 0.6], n: [0, 0, 1], w: 0 })[0][3]).toBe(0);
    for (const share of [0.1, 0.5, 0.9, 1]) for (const d of [[0, 0, 1], [0.6, 0, 0.8], [-0.5, 0.7, 0.51]] as P3[]) { const l = Math.hypot(...d), w = d.map((c) => c / l), [got] = split({ p: [w[0] * share, w[1] * share, w[2] * share + (1 - share) * (2 / 3)], n: d }); w.forEach((c, i) => expect(got[i]).toBeCloseTo(c, 3)); expect(got[3]).toBeCloseTo(share, 3); }
    expect(split({ p: [0, 0, 2 / 3], n: [0, 0, 1] })[0][3]).toBeLessThan(0.002);
    // A cave without any light has none that leads, and nothing comes out of nothing.
    const { after, lead } = asks(r); for (const [, p, look] of spots) { expect(after({ p, n: facets(look, [30])[2], w: look, v: 1 })[0].slice(0, 3)).toEqual([0, 0, 0]); expect(lead({ p, n: LOOK[look], w: look })[0].every(Number.isFinite)).toBe(true); }
    r.dispose();
  }, 60_000);

  it("is none where light comes evenly from all sides", () => {
    const w = new Boxes(110).fill([-3, Y - 1, -3], [3, Y + 5, 3], "glow_crystal").fill([-2, Y, -2], [2, Y + 4, 2], 0), r = new Rig(w, [0.5, Y + 1.7, 0.5], MIDNIGHT).run(30), { lead, before } = asks(r), at: P3[] = [[0.5, Y, 0.5], [-2, Y + 2.5, 0.5], [0.5, Y + 2.5, -2]], looks = [2, 0, 4];
    at.forEach((p, i) => { expect(luma(before({ p, n: LOOK[looks[i]], w: looks[i] })[0])).toBeGreaterThan(1); expect(lead({ p, n: LOOK[looks[i]], w: looks[i] })[0][3]).toBeLessThan(0.12); }); r.dispose();
  }, 60_000);

  it("costs medium settings nothing: no memory, and no line in their shaders", () => {
    const w = new Boxes(110), [high, medium] = [true, false].map((h) => new Rig(w, [0, Y, 0], MIDNIGHT, h).volume as any); expect(high.relight.stride - medium.relight.stride).toBe(2); expect(medium.relight.stride).toBe(WORDS); expect(high.bytes).toBeLessThan(18.5e6);
  });
});

describe.each([["lava", pool], ["crystal", crystals], ["both", (w: Boxes): void => { pool(w); crystals(w); w.put(-3, Y + 7, 3, "glow_crystal"); }]] as const)("cut rock in a cave lit by %s", (name, build) => {
  let r: Rig, before: (...at: any[]) => number[][], after: typeof before, lead: typeof before;
  beforeAll(() => { r = cave(build); ({ before, after, lead } = asks(r)); }, 60_000);
  afterAll(() => r.dispose());

  it("gets the light that rays bring it, closer than before on every side, and is nowhere much brighter than they or the light of before say", () => {
    const err: Record<string, { was: number[]; is: number[] }> = {}, off: number[] = [], over: number[] = [];
    for (const [where, p, look] of spots) {
      const n = LOOK[look], rays = seen(r, p, n), E = luma(falls(rays, n)), all = facets(look, [20, 35]), at = all.map((f) => ({ p, n: f, w: look, v: 1 })), own = luma(before({ p, n, w: look })[0]), was = before(...at).map((c) => luma(c) / own), is = after(...at).map((c) => luma(c) / own), [d] = lead({ p, n, w: look });
      const m = [0, 0, 0]; for (const { dir, light } of rays) dir.forEach((c, i) => { m[i] += c * luma(light) * dot(dir, n); }); const flat = (q: readonly number[]): P3 => q.slice(0, 3).map((c, i) => (n[i] ? 0 : c)) as unknown as P3, a = flat(m), b = flat(d); /* Straight from ahead there is no side to speak of. And where the few rays of a face have missed a small crystal far away, the volume does not know its light, let alone from where it comes. */ if (d[3] > 0.3 && Math.hypot(...a) > 0.15 * rays.reduce((s, q) => s + luma(q.light) * dot(q.dir, n), 0) && Math.abs(own / E - 1) < 0.3) off.push((Math.acos(Math.min(1, dot(a, b) / Math.hypot(...a) / Math.hypot(...b))) * 180) / Math.PI);
      const e = (err[where] ??= { was: [], is: [] }); all.forEach((f, i) => { const t = luma(falls(rays, f)) / E; e.was.push(Math.min(3, was[i]) - Math.min(3, t)); e.is.push(Math.min(3, is[i]) - Math.min(3, t)); over.push(is[i] / Math.max(was[i], t)); });
    }
    const what = Object.entries(err).map(([w, e]) => `${name} ${w}: ${rms(e.was).toFixed(3)} -> ${rms(e.is).toFixed(3)}`);
    for (const [w, e] of Object.entries(err)) expect(rms(e.is), `${w}\n${what.join("\n")}`).toBeLessThan(rms(e.was)); for (const w of ["back", "back high"]) expect(rms(err[w].is), what.join("\n")).toBeLessThan(rms(err[w].was) * 0.5);
    expect(mean(off)).toBeLessThan(8); expect(Math.max(...off)).toBeLessThan(30); expect(Math.max(...over)).toBeLessThan(1.25);
  }, 60_000);

  it("leaves level rock as it was, takes its shade from the light that is there, and keeps its hue", () => {
    const level = spots.map(([, p, look]) => ({ p, n: LOOK[look], w: look, v: 1 })), a = before(...level), b = after(...level); a.forEach((c, i) => { for (let k = 0; k < 3; k++) expect(Math.abs(b[i][k] - c[k])).toBeLessThanOrEqual(c[k] * 2e-5 + 1e-7); });
    const dark = after(...level.map((q) => ({ ...q, v: 0 }))), shares = lead(...level).map((c) => c[3]); dark.forEach((c, i) => { for (let k = 0; k < 3; k++) expect(c[k]).toBeGreaterThanOrEqual(0); expect(luma(c) / luma(a[i])).toBeGreaterThan(1 - shares[i] - 0.05); expect(luma(c) / luma(a[i])).toBeLessThan(1 - shares[i] + 0.05); });
    // Two slopes that lean opposite ways cover the ground between them: together they get what lies level there, and no more than before.
    let gain = 0, hue = 0, changed = 0; for (const { p, w } of level) {
      const f = facets(w, [15, 25]), at = f.map((n) => ({ p, n, w, v: 1 })), was = before(...at), is = after(...at), part = (c: number[]): number[] => c.slice(0, 3).map((v) => v / (c[0] + c[1] + c[2]));
      for (let k = 0; k < f.length; k++) { for (let c = 0; c < 3; c++) expect(is[k][c]).toBeGreaterThanOrEqual(0); if (k % 8 < 4) gain = Math.max(gain, (luma(is[k]) + luma(is[k + 4])) / (luma(was[k]) + luma(was[k + 4]))); part(is[k]).forEach((v, c) => { hue = Math.max(hue, Math.abs(v - part(was[k])[c])); }); changed = Math.max(changed, Math.abs(luma(is[k]) / luma(was[k]) - 1)); }
    }
    expect(gain).toBeLessThan(1.03); expect(hue).toBeLessThan(0.03); expect(changed).toBeGreaterThan(0.3);
  }, 60_000);

  it("stands still while nothing changes, and runs over the borders of blocks without a step", () => {
    const line = Array.from({ length: 401 }, (_, i): P3 => [-4 + i * 0.02, Y + 2.35, -6]), [up] = facets(4, [30]).slice(2), at = line.map((p) => ({ p, n: up, w: 4, v: 0.4 })), b = after(...at).map(luma), a = before(...at).map(luma), step = (v: number[]): number => Math.max(...v.slice(1).map((q, i) => Math.abs(q - v[i]) / Math.max(q, v[i])));
    expect(step(b)).toBeLessThan(step(a) + 0.02); r.run(9); expect(after(...at).map(luma)).toEqual(b);
  }, 60_000);
});

describe("the ground of a cave, as it is drawn", () => {
  const PX = 64, NAMES = Object.keys(TILES) as TileName[], LAYERS = Math.max(...NAMES.map((n) => TILES[n].layer)) + 1, SHOWN = ["realNormal", "realKeyRelief", "realKeyLamp", "realRelief", "realOpen"], camera = new THREE.PerspectiveCamera(), nodes = new FrameUniforms().nodes, noise = buildNoiseTexture();
  let stuff: Stuff, matter: MatterTable, colour: THREE.DataArrayTexture, surface: THREE.DataArrayTexture, words: Uint32Array;
  beforeAll(async () => {
    const picture = (): THREE.DataArrayTexture => { const t = new THREE.DataArrayTexture(new Float32Array(PX * PX * LAYERS * 4), PX, PX, LAYERS); t.format = THREE.RGBAFormat; t.type = THREE.FloatType; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; return t; };
    stuff = new Stuff({} as THREE.WebGPURenderer, { size: 512, blocks: "bc7" }); colour = picture(); surface = picture(); stuff.colour.value = colour; stuff.surface.value = surface; stuff.texels.value = PX * PX; for (const n of (stuff as any).numbers as THREE.Vector4[]) n.w = 1;
    vi.spyOn(stuff, "when").mockResolvedValue(true); matter = new MatterTable(stuff); await new Promise((done) => setTimeout(done));
    // What a side of stone with nothing but stone around it tells the shader.
    const world = new World(7); world.load(112, 112, 1); for (let x = 108; x < 111; x++) for (let y = 108; y < 111; y++) world.setBlock(x, y, 110, BLOCK.stone); const g = world.meshRegion(3, 3).skin.ground as Uint32Array;
    for (let i = 0; i < g.length; i += GROUND_WORDS) if (((g[i] >>> 10) & 255) === 109 && (g[i] & 31) === 13 && ((g[i] >>> 5) & 31) === 14 && ((g[i] >>> 18) & 7) === 4) words = g.slice(i, i + GROUND_WORDS);
  }, 60_000);
  /** Level grooves, four to the picture, or none. Red is their lower half and blue the upper one, and each leans as it is cut. */
  function paint(cut: boolean): void {
    const c = colour.image.data as Float32Array, s = surface.image.data as Float32Array;
    for (let l = 0; l < LAYERS; l++) for (let y = 0; y < PX; y++) for (let x = 0; x < PX; x++) { const o = ((l * PX + y) * PX + x) * 4, p = y % 16, upper = cut && p >= 5 && p < 8, lower = cut && p >= 8 && p < 11; c.set([lower ? 0.4 : 0.1, 0.1, upper ? 0.4 : 0.1, upper || lower ? 0.1 : 0.95], o); s.set([0.5, upper ? 0.3 : lower ? 0.7 : 0.5, 0.7, 1], o); }
    colour.needsUpdate = surface.needsUpdate = true;
  }
  function ground(sky: Rig["sky"], leads: Leads | null, full = false): THREE.NodeMaterial {
    const m = full ? new THREE.MeshStandardNodeMaterial() : new THREE.NodeMaterial(), u = groundUniforms(), v = sheetVertex("near", u); u.form.value = 0; m.fog = false; m.positionNode = v.local; m.vertexNode = v.clip; m.userData.keyLamp = true;
    m.colorNode = shadeGround({ maps: stuff, table: matter.texture, noise, sky, nodes, ground: u, reach: uniform(22), blades: uniform(new THREE.Vector2(10, 20)), key: new KeyLamps(sky), leads: () => leads }, v.pixel, true, 12); if (full) useCell(m as THREE.MeshStandardNodeMaterial, nodes, true, undefined, true); return m;
  }
  const sheet = (): THREE.BufferGeometry => { const g = new THREE.BufferGeometry(); for (const [name, size] of [["position", 3], ["even", 2], ["slide", 4]] as const) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(size), size)); for (const name of ["skinA", "skinB", "skinC"]) g.setAttribute(name, new THREE.BufferAttribute(new Uint32Array(4), 4)); return g; };
  const WIDE = 24, places = (x: number, y: number): P3[] => Array.from({ length: WIDE * WIDE }, (_, i): P3 => [x + ((i % WIDE) + 0.5) / WIDE, y + (Math.floor(i / WIDE) + 0.5) / WIDE, -6]);
  /** A block of the back wall, seen from two metres before it. */
  function look(of: Stages, x: number, y: number, open = 0): Record<string, Float32Array> {
    camera.position.set(x + 0.5, y + 0.5, -4); camera.updateMatrixWorld(true); const at = places(x, y), n = at.length, given: Record<string, Numbers> = { Place: new Float32Array(n * 4), Out: new Float32Array(n * 4), Flat: new Float32Array(n * 4), Cell: new Float32Array(n * 4), Light: new Float32Array(n * 4), Words: new Uint32Array(n * 4) };
    at.forEach((p, i) => { given.Place.set([...p, 0], i * 4); given.Out.set([0, 0, 1, 0], i * 4); given.Flat.set([...p, p[0] - x], i * 4); given.Cell.set([x, y, -7, p[1] - y], i * 4); given.Light.set([open, 0, 0, 0], i * 4); given.Words.set([words[1], words[6], words[7], words[0] & 0x7fffff], i * 4); });
    const { pixel } = of, out = pixel.run(Object.fromEntries(pixel.inputs.map(({ name, size, whole }) => [name, name.startsWith("v_groundnear") ? given[name.slice(12)] : new (whole ? Uint32Array : Float32Array)(n * size)])), n); return Object.fromEntries(Object.entries(out).map(([k, a]) => [k, a.slice()]));
  }
  /** The stages of the ground with the light of a cave: the pictures that its shaders wrote belong to both. */
  const stagesIn = (r: Rig, leads: Leads | null): Stages => { const s = new Stages(ground(r.sky, leads), sheet(), camera, SHOWN); (s.pixel as any).cpu.stores = (r.cpu as any).stores; return s; };
  const halves = (got: Record<string, Float32Array>, value: (i: number) => number): { lower: number; upper: number; level: number } => { const pick = (is: (r: number, b: number) => boolean): number => mean(Array.from({ length: WIDE * WIDE }, (_, i) => i).filter((i) => is(got.color[i * 4] / got.color[i * 4 + 1], got.color[i * 4 + 2] / got.color[i * 4 + 1])).map(value)); return { lower: pick((r, b) => r > b * 2), upper: pick((r, b) => b > r * 2), level: pick((r, b) => r < b * 1.3 && b < r * 1.6) }; };

  it("has the shade of its own relief on the side where lava or a crystal is, and none where it is level or open to the sky", () => {
    // A pool at the foot of the wall, and crystals in the roof right before it: their light runs along the wall.
    const low = cave((w) => { w.fill([2, Y - 1, -6], [5, Y - 1, -4], "lava"); }), high = cave((w) => { w.fill([-1, Y + 7, -6], [1, Y + 7, -5], "glow_crystal"); }), said: string[] = [];
    for (const [name, r] of [["lava", low], ["crystal", high]] as const) {
      const [x, y] = name === "lava" ? [3, Y + 4] : [0, Y + 2], of = stagesIn(r, r.volume), plain = stagesIn(r, null); paint(true); const got = look(of, x, y), kept = halves(got, (i) => got.realKeyRelief[i]), what = `${name} ${JSON.stringify(kept)}`;      expect(got.realKeyLamp.subarray(0, WIDE * WIDE).every((v) => v === LEAD), what).toBe(true); expect(kept.level, what).toBeGreaterThan(0.9); if (name === "lava") expect(kept.lower, what).toBeLessThan(kept.upper - 0.2); else expect(kept.upper, what).toBeLessThan(kept.lower - 0.2);
      // All together, on the slopes and in the shade that the ground itself has found.
      const { before, after } = asks(r), at = places(x, y).map((p, i) => ({ p, n: [...got.realNormal.subarray(i * 3, i * 3 + 3)] as unknown as P3, w: 4, v: got.realKeyRelief[i] })), was = before(...at).map(luma), is = after(...at).map(luma), level = mean(before(...at.map((q) => ({ ...q, n: LOOK[4] }))).map(luma)), spread = (v: number[]): number => rms(v.map((q) => q / mean(v) - 1));
      said.push(`${name}: light on it varies by ${spread(was).toFixed(3)} -> ${spread(is).toFixed(3)}, against a level wall its mean ${(mean(was) / level).toFixed(3)} -> ${(mean(is) / level).toFixed(3)}, its brightest ${(Math.max(...was) / level).toFixed(2)} -> ${(Math.max(...is) / level).toFixed(2)}, its darkest ${(Math.min(...was) / level).toFixed(2)} -> ${(Math.min(...is) / level).toFixed(2)}`);
      expect(spread(is), said.join("\n")).toBeGreaterThan(spread(was) * 1.5); expect(mean(is), said.join("\n")).toBeLessThan(Math.max(level, mean(was)) * 1.01); expect(Math.max(...is), said.join("\n")).toBeLessThan(Math.max(level * 2.2, ...was));
      // By day not a digit of it changes.
      for (const open of [0.34, 0.6, 1]) { const a = look(of, x, y, open), b = look(plain, x, y, open); for (const k of ["color", ...SHOWN]) expect(a[k], `${k} under ${open}`).toEqual(b[k]); }
      paint(false); const even = look(of, x, y); expect(Math.min(...even.realKeyRelief.subarray(0, WIDE * WIDE))).toBeGreaterThan(0.999); r.dispose();
    }
  }, 60_000);

  it("stays within what every card has, in the light of the style", () => {
    const r = new Rig(new Boxes(110), [0, Y, 0], MIDNIGHT), { sky, volume: bounce } = r, view = new View(), air = new Air(sky, nodes), card = { coordinateSystem: THREE.WebGPUCoordinateSystem, info: { render: { drawCalls: 0, triangles: 0 } }, hasCompatibility: () => true };
    const shadows = new SunShadows({ renderer: card, caps: { backend: "webgpu", mobile: false }, quality: profileFor("high", false), nodes, terrain: new TerrainStore(), world: null, camera } as unknown as RenderContext, { coverage: () => vec4(1).x }, true), light = new RealLight({ sky, openness: air.openness, shadows, bounce, frame: view.frame, pulse: nodes.pulse, hush: nodes.hush, time: nodes.time });
    const canvas = { width: 1, height: 1, style: {}, addEventListener: () => undefined, removeEventListener: () => undefined, getContext: () => null }, SIZE: Record<string, number> = { bool: 4, f32: 4, i32: 4, u32: 4, vec2: 8, vec3: 16, vec4: 16, mat2x2: 16, mat3x3: 48, mat4x4: 64 };
    const write = (leads: Leads | null): { text: string; n: Record<string, number> } => {
      const renderer = new THREE.WebGPURenderer({ canvas } as any) as any, material = ground(sky, leads, true); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.hasFeature = renderer.hasCompatibility = () => true; registerLight(renderer);
      const b = renderer.backend.createNodeBuilder(new THREE.Mesh(sheet(), material), renderer); b.scene = new THREE.Scene(); b.material = b.context.material = material; b.camera = camera; b.lightsNode = lights([light]); b.build();
      const text = b.fragmentShader as string, count = (q: RegExp): number => [...text.matchAll(q)].length, main = immutableLocals(text); let room = 0; for (const [, type] of main.slice(main.indexOf("fn main(")).matchAll(/\bvar\s+\w+\s*:\s*(\w+)/g)) room += SIZE[type] ?? 0;
      return { text, n: { storage: count(/var<storage/g), uniforms: count(/var<uniform>/g), pictures: count(/:\s*texture_/g), samplers: count(/:\s*sampler/g), room, letters: text.length } };
    };
    const was = write(null), is = write(bounce), what = `${JSON.stringify(was.n)} -> ${JSON.stringify(is.n)}`;
    expect(readUnset(is.text), what).toEqual([]); expect(is.text).toMatch(/=[^;=]*\brealLeadLight\b/); expect(was.text).not.toContain("realLead"); expect(was.text).not.toContain("keyLeadAt");
    expect(is.n.pictures, what).toBe(was.n.pictures); expect(is.n.samplers, what).toBe(was.n.samplers); expect(is.n.storage, what).toBeLessThanOrEqual(8); expect(is.n.uniforms, what).toBeLessThanOrEqual(12); expect(is.n.pictures, what).toBeLessThanOrEqual(16); expect(is.n.samplers, what).toBeLessThanOrEqual(16); expect(is.n.room, what).toBeLessThan(8192);
  }, 60_000);
});
