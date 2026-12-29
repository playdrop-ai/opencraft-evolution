/**
 * Beds of carrots in Real, asked of their own shaders: is there green over every root when no picture of a leaf has arrived, at every age and from near and far,
 * and does a leaf stay as green when a pixel no longer tells its leaflets apart.
 */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { profileFor } from "../../src/render/core/quality";
import { lace } from "../../src/render/styles/real/ground/lace";
import { Plants } from "../../src/render/styles/real/ground/plants";
import { CUT, KINDS, ROWS, TEXELS, cookbook, tipOf, type Part, type RowName } from "../../src/render/styles/real/ground/recipes";
import { groundUniforms } from "../../src/render/styles/real/ground/sheets";
import { float, int, select, texture, uniform, uv, vec3, vec4, type N } from "../../src/render/styles/real/tsl";
import { grown, noise, type Stand } from "./foliage-rig";
import { shaderText } from "./shader-text";
import { Stages, type Numbers } from "./stage-run";

/* eslint-disable @typescript-eslint/no-explicit-any */
const AGES = ["carrot_shoot", "carrot_leaves", "carrot_green", "carrot"] as const;
const blank = (): THREE.DataArrayTexture => { const t = new THREE.DataArrayTexture(new Float32Array(4 * 4 * 32 * 4), 4, 4, 32); t.type = THREE.FloatType; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };

/** A bed of `wide` by `wide` squares of one age around 8, 60, 8, before any sheet of leaves is there. The eye looks at its middle from `back` metres, `up` degrees above it. */
function bed(kind: RowName, wide: number, back: number, up: number, tier: "high" | "low" = "high", mobile = false) {
  const camera = new THREE.PerspectiveCamera(65, 16 / 9, 0.08, 400), a = (up * Math.PI) / 180, middle = new THREE.Vector3(8 + (wide % 2) / 2, 60.15, 8 + (wide % 2) / 2); camera.coordinateSystem = THREE.WebGPUCoordinateSystem; camera.updateProjectionMatrix();
  camera.position.set(middle.x + Math.cos(a) * back * 0.4, middle.y + Math.sin(a) * back, middle.z + Math.cos(a) * back * 0.917); camera.lookAt(middle); camera.updateMatrixWorld(true);
  const row = ROWS.indexOf(kind), plants: number[] = [], from = 8 - Math.floor(wide / 2);
  for (let x = from; x < from + wide; x++) for (let z = from; z < from + wide; z++) plants.push((x | (z << 5) | (60 << 10) | ((row & 15) << 18) | ((row >> 4) << 29)) >>> 0, 0xf000 | (32 << 16));
  const ground = groundUniforms(); (ground.eye.value as THREE.Vector3).copy(camera.position); ground.form.value = 0; ground.pixel.value = Math.tan((65 * Math.PI) / 360) / 1080;
  const colour = blank(), surface = blank(), stuff = { when: () => Promise.resolve(false), read: (map: string, layer: N, at: N) => texture(map === "cardColour" ? colour : surface, at).depth(int(layer)).grad(vec3(0).xy, vec3(0).xy) };
  const nodes = { time: uniform(12), hush: uniform(0), cameraPos: uniform(camera.position.clone()), sunDir: uniform(new THREE.Vector3(0.4, 0.8, 0.4)), daylight: uniform(1) }, land = [{ x: 0, z: 0, skin: { plants: Uint32Array.from(plants), ground: new Uint32Array(0) } }];
  const all = new Plants({ nodes, noise, terrain: { land: () => land, stamp: 1 }, ground, stuff } as any, profileFor(tier, mobile));
  all.update({ camera: { ...camera.position, yaw: 0, pitch: 0 } } as any, camera); return { camera, plants: all };
}
/** What is seen of it: 0 nothing, 1 leaf, 2 root, over a grid of points that a pixel of `tall` rows would have. */
function seen({ camera, plants }: ReturnType<typeof bed>, tall: number): { grid: Uint8Array; cols: number; leaf: number; root: number; mean: number[] } {
  const cols = Math.round((tall * 16) / 9), grid = new Uint8Array(cols * tall), depth = new Float32Array(cols * tall).fill(Infinity), tone = new Float32Array(cols * tall * 3), mean = [0, 0, 0]; let leaf = 0, root = 0;
  for (const mesh of plants.meshes.filter((m) => m.visible)) {
    const o = grown({ camera } as Stand, mesh), bends = o.each / 2 - 1, across = 24, along = 60, n = o.count * across * along, given: Record<string, Numbers> = {}, clip = new Float32Array(n * 4);
    const spread = (from: ArrayLike<number>, size: number, to: Numbers): void => { let k = 0; for (let i = 0; i < o.count; i++) for (let v = 0; v < along; v++) for (let u = 0; u < across; u++, k++) { const a = (u + 0.5) / across, y = ((v + 0.5) / along) * bends, b = Math.min(bends - 1, Math.floor(y)), f = y - b, p = i * o.each + b * 2; for (let c = 0; c < size; c++) to[k * size + c] = (from[p * size + c] * (1 - a) + from[(p + 1) * size + c] * a) * (1 - f) + (from[(p + 2) * size + c] * (1 - a) + from[(p + 3) * size + c] * a) * f; } };
    for (const slot of o.st.pixel.inputs) { const to = new (slot.whole ? Uint32Array : Float32Array)(n * slot.size); if (o.v[slot.name]) spread(o.v[slot.name], slot.size, to); else if (/front/i.test(slot.name)) to.fill(1); given[slot.name] = to; }
    spread(o.v.clip, 4, clip); const { color, kept } = o.st.pixel.run(given, n);
    for (let k = 0; k < n; k++) {
      const w = clip[k * 4 + 3], x = Math.floor((clip[k * 4] / w * 0.5 + 0.5) * cols), y = Math.floor((0.5 - clip[k * 4 + 1] / w * 0.5) * tall), at = y * cols + x; if (kept[k] === 0 || w <= 0 || x < 0 || y < 0 || x >= cols || y >= tall || w >= depth[at]) continue;
      depth[at] = w; grid[at] = color[k * 4] > color[k * 4 + 1] * 1.6 ? 2 : 1; for (let c = 0; c < 3; c++) tone[at * 3 + c] = color[k * 4 + c];
    }
  }
  grid.forEach((g, i) => { if (g === 1) { leaf++; for (let c = 0; c < 3; c++) mean[c] += tone[i * 3 + c]; } else if (g === 2) root++; });
  return { grid, cols, leaf, root, mean: mean.map((c) => c / Math.max(1, leaf)) };
}

const book = cookbook(), partsOf = (name: RowName, v: number): Part[] => { const row = ROWS.indexOf(name) * KINDS + v; return Array.from({ length: book.count[row] }, (_, i) => { const a = book.data.subarray((row * book.width + i * TEXELS) * 4); return { at: [a[0], a[1], a[2]], length: a[3], yaw: a[4], from: a[5], to: a[6], wide: a[7], color: [a[8], a[9], a[10]], cut: a[11], tip: [a[12], a[13], a[14]], thin: a[15] }; }); };

describe("a compound leaf", () => {
  // The same sum as in the game, with a pixel as large as the test wants it.
  const size = uniform(new THREE.Vector2()), own = uniform(0), m = new THREE.MeshBasicNodeMaterial(), at = uv(); m.colorNode = vec4(select(lace(at.x.mul(2).sub(1), at.y, own, size.x, size.y).gone, float(0), float(1)), 0, 0, 1); const st = new Stages(m, new THREE.PlaneGeometry());
  const COLS = 120, LINES = 240, given: Record<string, Numbers> = {}; for (const slot of st.pixel.inputs) given[slot.name] = slot.size === 2 ? Float32Array.from({ length: COLS * LINES * 2 }, (_, i) => i % 2 ? (Math.floor(i / 2 / COLS) + 0.5) / LINES : (((i / 2) % COLS) + 0.5) / COLS) : new Float32Array(COLS * LINES * slot.size);
  /** Rows from the foot to the tip. */
  const cover = (pixel: number, chance = 0.3): { line: (y: number) => string; share: number } => { (size.value as THREE.Vector2).set(pixel / 0.1, pixel / 0.45); own.value = chance; const c = st.pixel.run(given, COLS * LINES).color, bits = Array.from({ length: COLS * LINES }, (_, i) => c[i * 4] > 0.5 ? "#" : "."); return { line: (y) => bits.slice(y * COLS, (y + 1) * COLS).join(""), share: bits.filter((b) => b === "#").length / bits.length }; };
  const runs = (line: string): number => line.match(/#+/g)?.length ?? 0;
  it("has a bare stalk, and above it leaflets with air between them and lobes along them", () => {
    const { line, share } = cover(0.0005); for (const y of [2, 20, 40]) { expect(runs(line(y))).toBe(1); expect(line(y).match(/#/g)!.length).toBeLessThan(6); }
    const open = Array.from({ length: 120 }, (_, i) => runs(line(80 + i))); expect(open.filter((n) => n >= 5).length, "lines that cross several leaflets").toBeGreaterThan(70); expect(share).toBeGreaterThan(0.17); expect(share).toBeLessThan(0.42);
  });
  it("grows together with distance, never loses its midrib and stays about as green", () => {
    const near = cover(0.0005), far = cover(0.03); for (let y = 0; y < LINES; y += 7) expect(far.line(y).slice(50, 70)).toContain("#");
    expect(Math.max(...Array.from({ length: 100 }, (_, i) => runs(far.line(90 + i))))).toBeLessThanOrEqual(3); for (const pixel of [0.002, 0.004, 0.008, 0.016, 0.03]) for (const chance of [0.1, 0.5, 0.9]) { const k = cover(pixel, chance).share / near.share; expect(k, `${pixel} m`).toBeGreaterThan(0.85); expect(k, `${pixel} m`).toBeLessThan(1.5); }
  });
});

describe("a bed of carrots", () => {
  it("never asks for a picture, and roots every leaf at a crown", () => {
    for (const [age, name] of AGES.entries()) for (let v = 0; v < KINDS; v++) {
      const parts = partsOf(name, v), leaves = parts.filter((p) => p.cut === CUT.lace); expect(parts.every((p) => ([CUT.lace, CUT.blade, CUT.ball, CUT.dome] as number[]).includes(p.cut))).toBe(true); expect(leaves.length / 4).toBe([3, 5, 6, 6][age]);
      for (const p of leaves) { expect(p.tip[1]).toBeGreaterThan(p.tip[0]); expect(p.at[1]).toBeLessThan(0.012); expect(Math.hypot(Math.abs(p.at[0]) - 0.24, Math.abs(p.at[2]) - 0.24)).toBeLessThan(0.07); const [x, y, z] = tipOf(p); expect(Math.hypot(x, z)).toBeLessThan(0.9); expect(y).toBeGreaterThan(0); }
      expect(parts.some((p) => p.cut === CUT.ball), "orange tells that it is ripe").toBe(age === 3);
    }
  });
  it.each([["WebGPU", false], ["WebGL 2", true]] as const)("measures its pixels on %s before anything branches, as both the picture and the shadow maps have to", (_, webgl) => {
    const { plants } = bed("carrot", 1, 2, 30);
    for (const mesh of [plants.meshes[0], plants.cast]) {
      const { fragment } = shaderText(mesh.material as THREE.Material, webgl, mesh.geometry), main = fragment.slice(fragment.search(webgl ? /void main\s*\(/ : /@fragment/)), at = [...main.matchAll(/\bfwidth\s*\(/g)].map((m) => m.index); expect(at.length, mesh.name).toBeGreaterThanOrEqual(2);
      for (const i of at) { const before = main.slice(main.indexOf("{"), i); expect(before.split("{").length - before.split("}").length, `${mesh.name}: ${main.slice(i - 40, i + 40)}`).toBe(1); }
    }
  });
  it("keeps to its triangles, near and far", () => {
    // Before, with whole crowns left out: a ripe square 600 close by and 60 far off, a green one 240 and 24.
    const spent = (name: RowName, back: number): number => bed(name, 1, back, 20).plants.triangles; expect(spent("carrot", 2)).toBeLessThanOrEqual(600); expect(spent("carrot", 10)).toBeLessThanOrEqual(300); expect(spent("carrot", 40)).toBeLessThanOrEqual(64);
    for (const name of AGES.slice(0, 3)) { expect(spent(name, 2), name).toBeLessThanOrEqual(240); expect(spent(name, 40), name).toBeLessThanOrEqual(48); }
  });
  it.each([["close by", 2.2, 35], ["in the middle of the field", 8, 16], ["at its far end", 22, 9]] as const)("is green %s although no sheet of leaves has arrived", (_, back, up) => {
    const tall = back > 10 ? 540 : 270, s = AGES.map((name) => seen(bed(name, 3, back, up), tall));    s.forEach((x, i) => { expect(x.leaf, AGES[i]).toBeGreaterThan(30); expect(x.mean[1], AGES[i]).toBeGreaterThan(x.mean[0] * 1.4); expect(x.mean[1], AGES[i]).toBeGreaterThan(0.1); });
    expect(s[1].leaf).toBeGreaterThan(s[0].leaf); expect(s[2].leaf).toBeGreaterThan(s[1].leaf); expect(s[3].leaf, "leaves over roots").toBeGreaterThan(s[3].root * 3); expect(s[3].root, "a hint of orange").toBeGreaterThan(4);
  });
});
