/**
 * The cuts of `rim-cuts.ts` on the sheets of the live ground, through the vertex stage that the game draws them with (`ground/sheets.ts`, `ground/shape.ts`):
 * no point leaves its block and no seam opens, in whatever net, before and after digging and building. A built game leaves the study of the art lab
 * out of its shader, so both that one and the shader of the development server are asked.
 */
import * as THREE from "three/webgpu";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BLOCK } from "../../src/content/blocks";
import { makeState, type FrameView } from "../../src/contract";
import { rememberNodeTypes } from "../../src/render/core/node-types";
import { profileFor } from "../../src/render/core/quality";
import { GroundSheets, groundUniforms, reachOf, sheetVertex, slidesOf } from "../../src/render/styles/real/ground/sheets";
import { shapeAt } from "../../src/render/styles/real/ground/shape";
import { RIM_CUT } from "../../src/render/styles/real/rim-cuts";
import { vec4 } from "../../src/render/styles/real/tsl";
import { World } from "../../src/world";
import { MATTER } from "../../src/world/matter";
import { GROUND_WORDS } from "../../src/world/skin";
import { shaderText } from "./shader-text";
import { readUnset } from "./shader-unset";
import { Stages } from "./stage-run";
import { Bench, sunAt, type Place, type Tri } from "./sun-bench";

/* eslint-disable @typescript-eslint/no-explicit-any */
type V3 = [number, number, number];
/** As in the game. Shaders come out the same, only sooner. */
rememberNodeTypes();
/** From here on shaders are written as for a built game. The development server is what the tests run as anyway. */
const built = (): void => { vi.stubEnv("DEV", false); };
afterEach(() => { vi.unstubAllEnvs(); });

const world = new World(7), REGIONS = [[2, 2], [3, 2], [2, 3], [3, 3]] as const, top = (x: number, z: number): number => { let y = 120; while (!MATTER[world.get(x, y, z) & 1023]) y--; return y; };
world.load(96, 96, 4);
const land = (): any[] => REGIONS.map(([rx, rz]) => ({ key: `${rx},${rz}`, x: rx * 32, z: rz * 32, minY: 0, maxY: 256, version: 1, skin: world.meshRegion(rx, rz).skin }));
/** Pits, pillars that touch at their edges, a loose stair of rock, planks set into it: all around the corner where four regions meet. */
let edited = false;
function edit(): void {
  if (edited) return; edited = true; const y = top(96, 96); for (let x = 90; x < 103; x++) for (let z = 90; z < 103; z++) for (let h = -2; h < 5; h++) { const n = (Math.imul(x, 73856093) ^ Math.imul(y + h, 19349663) ^ Math.imul(z, 83492791)) >>> 0; if (n % 7 < 3) world.setBlock(x, y + h, z, h > 2 && n % 5 ? 0 : [BLOCK.stone, BLOCK.sandstone, BLOCK.dirt, BLOCK.sand, BLOCK.oak_planks, BLOCK.gravel, 0][n % 11 % 7]); }
  // Ladders, water and a trunk in some of the gaps: what hangs before a side changes that side alone.
  for (let x = 90; x < 103; x++) for (let z = 90; z < 103; z++) for (let h = -2; h < 5; h++) { const n = (Math.imul(x, 19349663) ^ Math.imul(y + h, 83492791) ^ Math.imul(z, 73856093)) >>> 0; if (n % 5 === 0 && !(world.get(x, y + h, z) & 1023)) world.setBlock(x, y + h, z, [BLOCK.ladder, BLOCK.ladder, BLOCK.water, BLOCK.oak_log, BLOCK.snow_block][n % 13 % 5]); }
}

interface Drawn {
  place: Float32Array; flat: Float32Array; cell: Float32Array; out: Float32Array; each: number; count: number;
  /** The records of the sides and what they are counted from. */ words: Uint32Array; x: number; z: number; near: boolean;
}
/** The sheets around an eye as they are drawn, each through its own vertex stage. `form`: 1 for the study of the art lab. */
function drawn(eye: V3, yaws: readonly number[], tier: "high" | "low" = "high", mobile = false, form = 0): Drawn[] {
  const q = profileFor(tier, mobile), u = groundUniforms(), out: Drawn[] = []; u.form.value = form;
  const [near, far] = (["near", "far"] as const).map((kind) => { const m = new THREE.NodeMaterial(), v = sheetVertex(kind, u); m.positionNode = v.local; m.vertexNode = v.clip; m.colorNode = vec4(v.pixel.place.add(v.pixel.flat).add(v.pixel.cell).add(v.pixel.out), v.pixel.bend); return m; });
  const pieces = land(), sheets = new GroundSheets({ land: () => pieces, stamp: 1 } as any, q, { near, far }, u, null), camera = new THREE.PerspectiveCamera(80, 1.78, 0.08, 400); camera.coordinateSystem = THREE.WebGPUCoordinateSystem; camera.updateProjectionMatrix(); camera.position.set(...eye);
  for (const [turn, yaw] of yaws.entries()) {
    camera.rotation.set(-0.35, yaw, 0, "YXZ"); camera.updateMatrixWorld(true); sheets.update({ camera: { x: eye[0], y: eye[1], z: eye[2], yaw, pitch: -0.35, fov: 80 } } as unknown as FrameView, camera, 200, true);
    for (const m of sheets.group.children as THREE.Mesh[]) {
      const g = m.geometry as THREE.InstancedBufferGeometry, kind = m.material === near ? "near" : "far"; if (!m.visible || !g.instanceCount || (kind === "far" && turn)) continue;
      const st = new Stages(m.material as THREE.Material, g, camera); st.mesh.position.copy(m.position); st.mesh.updateMatrixWorld(true);
      const v = st.vertex.geometry(g), take = (name: string): Float32Array => v[`v_ground${kind}${name}`].slice(0, g.getAttribute("position").count * g.instanceCount * 4), cell = take("Cell"), place = take("Place"), flat = take("Flat"), each = g.getAttribute("position").count, keep: number[] = [];
      // What the near lists hold is folded away in the far nets.
      const middle = u.middle.value as THREE.Vector3, r2 = reachOf(q).near ** 2; for (let i = 0; i < g.instanceCount; i++) { const c = i * each * 4; if (kind === "near" || (cell[c] + 0.5 - middle.x) ** 2 + (cell[c + 1] + 0.5 - middle.y) ** 2 + (cell[c + 2] + 0.5 - middle.z) ** 2 >= r2) keep.push(i); }
      const pick = (a: Float32Array): Float32Array => { const to = new Float32Array(keep.length * each * 4); keep.forEach((i, k) => to.set(a.subarray(i * each * 4, (i + 1) * each * 4), k * each * 4)); return to; };
      const words = new Uint32Array(keep.length * GROUND_WORDS); ["skinA", "skinB", "skinC"].forEach((name, part) => { const a = g.getAttribute(name).array; keep.forEach((i, k) => { for (let j = 0; j < 4; j++) words[k * GROUND_WORDS + part * 4 + j] = a[i * 4 + j]; }); });
      out.push({ place: pick(place), flat: pick(flat), cell: pick(cell), out: pick(take("Out")), each, count: keep.length, words, x: m.position.x, z: m.position.z, near: kind === "near" });
    }
  }
  sheets.dispose(); return out;
}
/** How far a point lies from a broken line. */
function off(p: readonly number[], line: readonly (readonly number[])[]): number {
  // Nearly always the other net has the very same point.
  for (const a of line) if (Math.abs(a[0] - p[0]) + Math.abs(a[1] - p[1]) + Math.abs(a[2] - p[2]) < 1e-5) return 0;
  let best = Infinity; for (let i = 0; i + 1 < line.length; i++) { const a = line[i], b = line[i + 1], d = b.map((x, k) => x - a[k]), l = d.reduce((s, x) => s + x * x, 0), t = l ? Math.min(1, Math.max(0, d.reduce((s, x, k) => s + x * (p[k] - a[k]), 0) / l)) : 0; best = Math.min(best, Math.hypot(...d.map((x, k) => a[k] + x * t - p[k]))); }
  return best;
}
/** Every point stays in its block, and along every edge that two sides share both run the same way, whatever nets they are drawn with. */
function check(parts: Drawn[]): { points: number; edges: number; mixed: number; moved: number; gap: number } {
  const lines = new Map<string, { line: number[][]; rows: number }[]>(), got = { points: 0, edges: 0, mixed: 0, moved: 0, gap: 0 };
  for (const { place, flat, cell, each, count } of parts) {
    const n = Math.round(Math.sqrt(each));
    for (let i = 0; i < count; i++) {
      const at = (a: Float32Array, k: number): number[] => { const o = (i * each + k) * 4; return [a[o], a[o + 1], a[o + 2]]; }, c = at(cell, 0).map((x) => Math.floor(x + 0.01));
      for (let k = 0; k < each; k++) {
        const p = at(place, k), f = at(flat, k), far = Math.max(...p.map((x, a) => Math.max(c[a] - x, x - c[a] - 1))); got.points++;
        if (!(far < 1e-4)) throw new Error(`${p} left the block at ${c}`);
        const d = Math.max(...p.map((x, a) => Math.abs(x - f[a]))); if (!(d < RIM_CUT + 1e-4)) throw new Error(`${p} moved ${d}`); if (d > 0.004) got.moved++;
      }
      for (const row of [0, 1, 2, 3]) {
        const ids = Array.from({ length: n }, (_, k) => (row === 0 ? k : row === 1 ? (n - 1) * n + k : row === 2 ? k * n : k * n + n - 1)), ends = [at(flat, ids[0]), at(flat, ids[n - 1])].map((e) => e.map((x) => Math.round(x)).join()).sort().join(" "), list = lines.get(ends) ?? [];
        list.push({ line: ids.map((k) => at(place, k)), rows: n }); lines.set(ends, list);
      }
    }
  }
  for (const [where, list] of lines) for (let i = 1; i < list.length; i++) {
    got.edges++; if (list[i].rows !== list[0].rows) got.mixed++;
    for (const [a, b] of [[list[0].line, list[i].line], [list[i].line, list[0].line]]) for (const p of a) { const gap = off(p, b); got.gap = Math.max(got.gap, gap); if (gap > 1.5e-3) throw new Error(`A gap of ${gap} on the edge ${where} between nets of ${list[0].rows} and ${list[i].rows} rows`); }
  }
  return got;
}

/**
 * The same points asked of `shapeAt`, on which feet stand and with which the tests of shadows draw. Only what lies closer than `within` metres. The far nets show 0.18 of the way a
 * worn side looks, the near ones all of it until their rows slide together, and no more than the far ones where they hand over.
 */
function twin(parts: Drawn[], eye: V3, within: number, form = 0, [from, to]: readonly [number, number] = slidesOf(reachOf(profileFor("high", false))).lumps): { points: number; place: number; bend: number; out: number; last: number } {
  const got = { points: 0, place: 0, bend: 0, out: 0, last: 0 }, start = from + (to - from) * 0.45;
  for (const { place, flat, cell, out, each, count, words, x, z, near } of parts) for (let k = 0; k < each * count; k++) {
    const o = k * 4, away = Math.hypot(...eye.map((e, a) => e - flat[o + a])); if (away > within) continue;
    const at = Math.floor(k / each) * GROUND_WORDS, face = (words[at] >>> 18) & 7, want = shapeAt(words, at, x, z, flat[o + 3], cell[o + 3], form, away); got.points++;
    for (let a = 0; a < 3; a++) got.place = Math.max(got.place, Math.abs(place[o + a] - want.place[a]));
    if (form) got.bend = Math.max(got.bend, Math.abs(place[o + 3] - want.bend)); if (form && !near) continue;
    const gone = Math.min(1, Math.max(0, (away - start) / (to - start))), keeps = form ? 1 : 0.18 + (near ? 0.82 * (1 - gone * gone * (3 - 2 * gone)) : 0), looks = want.out.map((v, a) => v * keeps + (a === face >> 1 ? (face & 1 ? -1 : 1) * (1 - keeps) : 0)), l = Math.hypot(...looks), m = Math.hypot(out[o], out[o + 1], out[o + 2]);
    // A worn rim is paler and bare by as much. The foot of a wall stays as it is.
    if (!form) got.bend = Math.max(got.bend, Math.abs(place[o + 3] - Math.max(want.bend, 0) - Math.min(want.bend, 0) * keeps)); if (near && gone === 1) got.last++; for (let a = 0; a < 3; a++) got.out = Math.max(got.out, Math.abs(out[o + a] / m - looks[a] / l));
  }
  return got;
}

describe("the cuts on the live ground", () => {
  const before = land(), y = top(96, 96) + 2.6;
  it("are what a built game draws, without a word of the study that only the art lab shows, on both kinds of graphics", () => {
    const g = new THREE.BufferGeometry(); for (const [name, size] of [["position", 3], ["even", 2], ["slide", 4]] as const) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(size), size)); for (const name of ["skinA", "skinB", "skinC"]) g.setAttribute(name, new THREE.BufferAttribute(new Uint32Array(4), 4));
    const write = (kind: "near" | "far" | "shadow", webgl: boolean): string => { const m = new THREE.NodeMaterial(), v = sheetVertex(kind, groundUniforms()); m.positionNode = v.local; m.vertexNode = v.clip; m.colorNode = kind === "shadow" ? vec4(0, 0, 0, 1) : vec4(v.pixel.place.add(v.pixel.out), v.pixel.bend); return shaderText(m, webgl, g).vertex; };
    for (const production of [false, true]) { if (production) built(); for (const kind of ["near", "far", "shadow"] as const) for (const webgl of [false, true]) {
      const text = write(kind, webgl), what = `${kind}, ${webgl ? "WebGL 2" : "WebGPU"}, ${production ? "built" : "development"}`;
      for (const part of ["rimChip", "rimBowls", "rimBed"]) expect(text, what).toContain(part); expect(text.includes("groundHills"), what).toBe(!production); expect(readUnset(text), what).toEqual([]); expect(text, what).not.toMatch(/undefined|NaN/);
    } }
  });
  it("stay in their blocks and leave no gap between nets of any fineness, before and after digging and building", () => {
    const seen = drawn([96.3, y, 96.7], [0.4]); built(); const parts = drawn([96.3, y, 96.7], [0.4]), first = check(parts), torn = { ...parts[0], place: parts[0].place.map((x, i) => (i < parts[0].each * 4 && i % 4 === 1 ? x - 0.01 : x)) };
    // The check itself sees a single side that sinks by a centimetre.
    expect(() => check([torn])).toThrow(/gap|left/); edit(); const eye: V3 = [96.3, y + 3, 104.7], after = drawn(eye, [0, 2.6]), then = check(after);
    for (const g of [first, then]) { expect(g.points).toBeGreaterThan(20_000); expect(g.edges).toBeGreaterThan(1000); expect(g.mixed).toBeGreaterThan(20); expect(g.moved).toBeGreaterThan(500); }
    const phone = drawn([101.2, y + 2, 90.4], [2.2], "low", true); expect(check(phone).edges).toBeGreaterThan(300);
    // From a little further off a phone draws whole regions with one cell to a side, next to others with two.
    const wide = drawn([110, y + 2, 84], [2.3], "low", true); expect(wide.some((p) => p.each === 4)).toBe(true); check(wide); expect(check(wide.filter((p) => !p.near)).mixed).toBeGreaterThan(10);
    // The development server shows the very same ground, and so do plain numbers, right through to where the near nets hand over to the far ones.
    expect(seen.length).toBe(parts.length); seen.forEach((s, i) => { expect(s.place).toEqual(parts[i].place); expect(s.out).toEqual(parts[i].out); });
    for (const [list, from, q] of [[after, eye, profileFor("high", false)], [phone, [101.2, y + 2, 90.4], profileFor("low", true)]] as const) { const t = twin(list, from as V3, Infinity, 0, slidesOf(reachOf(q)).lumps); expect(t.points).toBeGreaterThan(20_000); expect(t.last).toBeGreaterThan(100); expect(t.place).toBeLessThan(1e-4); expect(t.bend).toBeLessThan(0.01); expect(t.out).toBeLessThan(0.02); }
  });
  it("leave the study of the art lab where its plain numbers say", () => {
    const eye: V3 = [96.3, y + 3, 96.7], t = twin(drawn(eye, [0.4], "high", false, 1), eye, 8, 1); expect(t.points).toBeGreaterThan(5000); expect(t.place).toBeLessThan(2e-3); expect(t.out).toBeLessThan(0.05);
  });
  it("pin the wall supporting the rails in all four directions, and release it after removal", () => {
    const w = new World(7);
    w.load(112, 112, 2);
    const x = 111, z = 110, y = 108;
    w.setBlock(x, y, z, BLOCK.sandstone);
    const softness = (): number => {
      const g = w.meshRegion(3, 3).skin.ground;
      for (let i = 0; i < g.length; i += GROUND_WORDS) {
        if ((g[i] & 0x3ffff) === ((x - 96) | ((z - 96) << 5) | (y << 10))) return g[i + 5];
      }
      throw Error("Missing sandstone");
    };
    const plain = softness();
    expect(plain).not.toBe(0);
    for (const [direction, [dx, dz, pin]] of [[1, 0, 0xaa], [-1, 0, 0x55], [0, 1, 0xf0], [0, -1, 0x0f]].entries()) {
      w.setBlock(x + dx, y, z + dz, makeState(BLOCK.ladder, direction));
      const fixed = softness();
      for (let i = 0; i < 8; i++) expect((fixed >>> (i * 4)) & 7).toBe(pin & (1 << i) ? 0 : (plain >>> (i * 4)) & 7);
      w.setBlock(x + dx, y, z + dz, 0);
      expect(softness()).toBe(plain);
    }
  });
  it("leave the wall behind leaves and a sideways ladder unchanged", () => {
    const sides = (before: number): Map<string, V3[]> => { const w = new World(7), out = new Map<string, V3[]>(); w.load(112, 112, 1); for (let x = 106; x < 118; x++) for (let h = 0; h < 6; h++) { w.setBlock(x, 108 + h, 110, x < 112 ? BLOCK.sandstone : BLOCK.stone); if (before && x % 2) w.setBlock(x, 108 + h, 111, before); } const g = w.meshRegion(3, 3).skin.ground as Uint32Array; for (let i = 0; i < g.length; i += GROUND_WORDS) if (((g[i] >>> 10) & 255) >= 108) out.set(`${g[i] & 31},${(g[i] >>> 10) & 255},${(g[i] >>> 18) & 7}`, [0, 0.2, 0.5, 0.8, 1].flatMap((s) => [0, 0.2, 0.5, 0.8, 1].map((r) => shapeAt(g, i, 96, 96, s, r, 0).place))); return out; };
    const bare = sides(0); expect(bare.size).toBeGreaterThan(100); for (const before of [BLOCK.ladder, BLOCK.oak_leaves]) expect(sides(before)).toEqual(bare);
  });
  it("leave a trunk its arris: at an edge its two sides look apart, those of sand look the same way", () => {
    const crease = (block: number): number => { const w = new World(7), ways = new Map<string, V3[]>(); w.load(112, 112, 1); for (let h = 0; h < 6; h++) w.setBlock(110, 108 + h, 110, block); const g = w.meshRegion(3, 3).skin.ground as Uint32Array; for (let i = 0; i < g.length; i += GROUND_WORDS) { const h = ((g[i] >>> 10) & 255) - 108, face = (g[i] >>> 18) & 7; if (h < 1 || h > 4 || face === 2 || face === 3) continue; for (const s of [0, 1]) for (const r of [0.2, 0.5, 0.8]) { const { place, out } = shapeAt(g, i, 96, 96, s, r, 0), key = place.map((v) => v.toFixed(5)).join(); ways.set(key, [...(ways.get(key) ?? []), out]); } }
      const turns = [...ways.values()].map(([a, b]) => (Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) * 180) / Math.PI); expect(turns.length).toBe(4 * 4 * 3); return Math.min(...turns); };
    expect(crease(BLOCK.oak_log)).toBeGreaterThan(30); expect(crease(BLOCK.birch_log)).toBeGreaterThan(30); expect(crease(BLOCK.sand)).toBeLessThan(5);
  });
  it("lay sandstone in beds and nothing else, not even soil on rock", () => {
    const codes = (lower: number, upper: number): Set<number> => { const w = new World(7), out = new Set<number>(); w.load(112, 112, 1); for (let x = 106; x < 112; x++) for (let z = 106; z < 112; z++) for (let h = 0; h < 4; h++) w.setBlock(x, 108 + h, z, h < 2 ? lower : upper); const g = w.meshRegion(3, 3).skin.ground as Uint32Array; for (let i = 0; i < g.length; i += GROUND_WORDS) if (((g[i] >>> 10) & 255) >= 108) for (let c = 0; c < 8; c++) out.add((g[i + 7] >>> (10 + c * 2)) & 3); return out; };
    for (const [lower, upper] of [["stone", "dirt"], ["stone", "grass_block"], ["stone", "snow_block"], ["granite", "gravel"], ["dirt", "stone"], ["stone", "sand"]] as const) expect([...codes(BLOCK[lower], BLOCK[upper])], `${upper} on ${lower}`).not.toContain(2);
    expect([...codes(BLOCK.sandstone, BLOCK.sandstone)]).toEqual([2]); expect([...codes(BLOCK.sandstone, BLOCK.dirt)]).toContain(2);
  });
  // The nets that cast are coarser than those that are drawn. Held against a map four times as fine that holds just what is drawn, as in real-shadow-filter.test.ts, here on bare rock and sandstone.
  it.each([[BLOCK.stone, 35], [BLOCK.stone, 12], [BLOCK.sandstone, 35], [BLOCK.sandstone, 12]])("neither spot a cliff with shade nor let light through it (block %i, sun %i degrees high)", async (block, height) => {
    const FINE = [0, 3, 7, 18, 32, 46, 57, 61, 64], CAST = [0, 7, 32, 57, 64], cliff = new World(7), base = 108, spot: V3 = [112, base + 2, 112]; cliff.load(112, 112, 1);
    for (let x = 106; x < 118; x++) for (let z = 106; z < 118; z++) { const high = 1 + (((Math.imul(x >> 1, 73856093) ^ Math.imul(z, 19349663)) >>> 3) % 5); for (let h = 0; h < high; h++) cliff.setBlock(x, base + h, z, block); }
    const words = cliff.meshRegion(3, 3).skin.ground as Uint32Array, sides = Array.from({ length: words.length / GROUND_WORDS }, (_, i) => i * GROUND_WORDS).filter((i) => ((words[i] >>> 10) & 255) >= base);
    const shape = (i: number, rows: readonly number[], away: number) => rows.map((r) => rows.map((q) => shapeAt(words, i, 96, 96, q / 64, r / 64, 0, away)));
    const net = (rows: readonly number[], away: number): Tri[] => sides.flatMap((i) => { const p = shape(i, rows, away).map((r) => r.map((c) => c.place as V3)), out: Tri[] = []; for (let j = 0; j + 1 < rows.length; j++) for (let k = 0; k + 1 < rows.length; k++) out.push([p[j][k], p[j][k + 1], p[j + 1][k + 1]], [p[j][k], p[j + 1][k + 1], p[j + 1][k]]); return out; });
    const light = sunAt(height), at = new THREE.Vector3(...spot), places = sides.flatMap((i) => { const p = shape(i, FINE, 2), w = words[i], out: Place[] = []; if (Math.max(Math.abs(96 + (w & 31) - spot[0]), Math.abs(96 + ((w >>> 5) & 31) - spot[2])) > 3) return out; for (let j = 0; j < 8; j++) for (let k = 0; k < 8; k++) { const c = [p[j][k], p[j][k + 1], p[j + 1][k], p[j + 1][k + 1]], mean = (g: (a: (typeof c)[0]) => readonly number[]): V3 => [0, 1, 2].map((q) => c.reduce((s, a) => s + g(a)[q] / 4, 0)) as V3, o = mean((a) => a.out), l = Math.hypot(...o); out.push({ at: mean((a) => a.place), face: o.map((q) => q / l) as V3 }); } return out; }).filter(({ face: o }) => o[0] * light.x + o[1] * light.y + o[2] * light.z > 0.12);
    // The deepest places of the chips once more, asked right beside the point itself: there the coarse net would stand out in front of the drawn one.
    const deepest = sides.flatMap((i) => { const p = shape(i, FINE, 2), w = words[i], out: Place[] = []; if (Math.max(Math.abs(96 + (w & 31) - spot[0]), Math.abs(96 + ((w >>> 5) & 31) - spot[2])) > 3) return out; for (let j = 0; j < 8; j++) for (let k = 0; k < 8; k++) { const c = [p[j][k], p[j][k + 1], p[j + 1][k], p[j + 1][k + 1]]; c.forEach((own, n) => { if (own.bend > -0.9) return; const mean = (g: (a: (typeof c)[0]) => readonly number[]): V3 => [0, 1, 2].map((q) => c.reduce((s, a, m) => s + g(a)[q] * (m === n ? 0.7 : 0.1), 0)) as V3, o = mean((a) => a.out), l = Math.hypot(...o); out.push({ at: mean((a) => a.place), face: o.map((q) => q / l) as V3 }); }); } return out; }).filter(({ face: o }) => o[0] * light.x + o[1] * light.y + o[2] * light.z > 0.12);
    const fine = new Bench(light, at, 6, 1536).draw(net(FINE, 2), { units: 2, factor: 1.5 }), cast = new Bench(light, at, 6, 614).draw(net(CAST, 100), { units: 6, factor: 1 }), want = fine.ask(places, { turns: 2 }), got = cast.ask(places, { turns: 2 });
    let bright = 0, black = 0; const told = cast.ask(deepest, { turns: 2 }); fine.ask(deepest, { turns: 2 }).forEach((w, i) => { if (w > 0.98) { bright++; if (told[i] < 0.9) black++; } });
    // It was two of a hundred on rock while a chip could be deepest between two rows of the coarse net.
    expect(bright).toBeGreaterThan(200); expect(black / bright).toBeLessThan(0.004);
    let lit = 0, spots = 0, dark = 0, leaks = 0; want.forEach((w, i) => { if (w > 0.98) { lit++; if (got[i] < 0.9) spots++; } else if (w < 0.02) { dark++; if (got[i] > 0.1) leaks++; } });
    // The blurred shape before had 1.2 to 2 parts of a hundred in spots, and up to 1.1 leaking.
    expect(lit).toBeGreaterThan(2000); expect(dark).toBeGreaterThan(2000); expect(spots / lit).toBeLessThan(0.008); expect(leaks / dark).toBeLessThan(0.013);
  });
  it("change nothing but the blocks around an edit", () => {
    const place = (list: any[]): Map<string, string> => new Map(list.flatMap(({ x, z, skin }) => { const g = skin.ground as Uint32Array, out: [string, string][] = []; for (let i = 0; i < g.length; i += GROUND_WORDS) { const cx = x + (g[i] & 31), cz = z + ((g[i] >>> 5) & 31); if (cx < 86 || cx > 106 || cz < 86 || cz > 106) continue; out.push([`${cx},${(g[i] >>> 10) & 255},${cz},${(g[i] >>> 18) & 7}`, [[0, 0], [1, 0.3], [0.1, 1]].map(([s, r]) => shapeAt(g, i, x, z, s, r, 0).place.map((v) => v.toFixed(6)).join()).join(" ")]); } return out; }));
    edit(); const was = place(before), is = place(land()); let same = 0, other = 0;
    for (const [key, at] of was) { const [x, , z] = key.split(",").map(Number); if (x > 88 && x < 104 && z > 88 && z < 104) { if (is.get(key) !== at) other++; continue; } expect(is.get(key), key).toBe(at); same++; }
    expect(same).toBeGreaterThan(100); expect(other).toBeGreaterThan(100);
  });
});
