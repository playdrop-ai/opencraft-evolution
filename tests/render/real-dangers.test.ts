/**
 * Emberwisp, Hushling and Dimming in the Real look, drawn on the processor by the shaders of the game: cloth that is more than a black hole, light that a body
 * brings along and that goes out with it, fire that burns by day, and air without the outline of the square it is painted on.
 */
import * as THREE from "three/webgpu";
import { afterEach, describe, expect, it } from "vitest";
import type { ActionId } from "../../src/contract";
import { ACTORS } from "../../src/actors/models";
import { DANGERS, type DangerKey } from "../../src/actors/dangers";
import { dangerNodes } from "../../src/actors/dangers/nodes";
import { KINDS } from "../../src/actors/dangers/rigs";
import { toGeometry } from "../../src/actors/draw/crowd";
import { actorMaterial } from "../../src/actors/draw/materials";
import { PosePalette } from "../../src/actors/draw/palette";
import type { MeshData } from "../../src/actors/mesh/sink";
import { substanceId } from "../../src/actors/sculpt/model";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { cell } from "../../src/render/styles/real/cell";
import { burning, turn } from "../../src/render/styles/real/flame";
import { objectMaterial } from "../../src/render/styles/real/objects";
import { Fn, float, vec4, type N } from "../../src/render/styles/real/tsl";
import { bodyMesh, bodyOf, play, view } from "../actors/herd";
import { cameraFor, luma, NIGHT, NOON, shown, type V3, type View } from "./fire-rig";
import { shaderText } from "./shader-text";
import { readUnset } from "./shader-unset";
import { Stages, type Numbers } from "./stage-run";

const KEYS = Object.keys(DANGERS) as DangerKey[];
/** Nobody carries one. A new Vector4 has a 1 at its end, which is a lantern in the middle of the body. */
const NO_LANTERN = new THREE.Vector4(0, 0, 0, 0);
/** What `Fires` sets for an exposure in the open, near enough. */
const flameAt = (exposure: number): number => (0.8 / exposure) ** 0.92;
interface Shot { action?: ActionId; at?: number; time?: number; level?: 0 | 1 | 2; day?: number; lantern?: THREE.Vector4 }
type Nodes = ReturnType<typeof dangerNodes>;
afterEach(() => { burning.value = 1; turn.value = -1; });

/** The runner hands packed whole numbers on as they are, where a graphics card makes 0 to 1 of them. */
function loose(d: MeshData): THREE.InstancedBufferGeometry {
  const g = toGeometry(d, new Float32Array([0]));
  for (const [name, a] of Object.entries(g.attributes) as [string, THREE.BufferAttribute][]) if (a.normalized) { const most = a.array instanceof Uint8Array ? 255 : 32767; g.setAttribute(name, new THREE.BufferAttribute(Float32Array.from(a.array as ArrayLike<number>, (x) => x / most), a.itemSize)); }
  g.instanceCount = 1; return g;
}
/**
 * One layer of a danger that stands at the origin and looks along +Z, as numbers a pixel: what `give` asks of its nodes. Triangles are laid out here, the
 * nearest wins. `on` is 0 where nothing was drawn.
 */
function draw(kind: DangerKey, layer: "body" | "air", eye: View, give: (n: Nodes) => N, { action = "idle", at = 1, time = 2, level = 1, day = 1, lantern = NO_LANTERN }: Shot = {}) {
  const { w = 96, h = 96 } = eye, meshes = bodyMesh(kind, "real", level), d = layer === "body" ? meshes.solid : meshes.veil!, g = loose(d), camera = cameraFor({ ...eye, w, h }), palette = new PosePalette(4), frame = new FrameUniforms();
  const body = bodyOf(kind), a = view(kind); play(body, a, 1); a.action = action; a.actionTime = 0; play(body, a, at, undefined, undefined, 60, 1);
  palette.begin(); palette.take(ACTORS[kind].bones.length); palette.header(0, { tint: 0.5, hurt: 0, cell: 0.03, flutter: 0, light: new THREE.Vector4(day, 0, 0, 0), dye: [1, 1, 1], glow: 1, stand: 1, phase: 0.4, lamp: lantern }); palette.pose(0, body.pose, [0, 0, 0], [0, 0, 0, 1], { m: new Float32Array(body.pose.n * 12), ready: false }); palette.end();
  const set = (n: N, v: unknown): void => { (n as unknown as { value: unknown }).value = v; }; set(frame.nodes.time, time); set(frame.nodes.daylight, day);
  const n = dangerNodes(layer, palette, frame.nodes as never), m = new THREE.MeshBasicNodeMaterial({ transparent: true, side: THREE.DoubleSide }); m.positionNode = n.position; m.colorNode = give(n) as never;
  const st = new Stages(m, g, camera), v = Object.fromEntries(Object.entries(st.vertex.geometry(g, 1)).map(([k, x]) => [k, x.slice()])), depth = new Float32Array(w * h).fill(1e9), hit = new Int32Array(w * h).fill(-1), share = new Float32Array(w * h * 3);
  for (let t = 0; t < d.index.length; t += 3) {
    const id = [0, 1, 2].map((k) => d.index[t + k]), p = id.map((i) => { const q = v.clip[i * 4 + 3]; return [(v.clip[i * 4] / q * 0.5 + 0.5) * w, (0.5 - v.clip[i * 4 + 1] / q * 0.5) * h, q]; }); if (p.some((q) => q[2] < 0.05)) continue;
    const area = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[2][0] - p[0][0]) * (p[1][1] - p[0][1]); if (layer === "body" ? !(area < -1e-6) : Math.abs(area) < 1e-6) continue;
    for (let y = Math.max(0, Math.floor(Math.min(...p.map((q) => q[1])))); y <= Math.min(h - 1, Math.max(...p.map((q) => q[1]))); y++) for (let x = Math.max(0, Math.floor(Math.min(...p.map((q) => q[0])))); x <= Math.min(w - 1, Math.max(...p.map((q) => q[0]))); x++) {
      const e = [0, 1, 2].map((k) => { const s = p[(k + 1) % 3], r = p[(k + 2) % 3]; return ((r[0] - s[0]) * (y + 0.5 - s[1]) - (r[1] - s[1]) * (x + 0.5 - s[0])) / area; }); if (Math.min(...e) < 0) continue;
      const c = e.map((s, k) => s / p[k][2]), z = 1 / (c[0] + c[1] + c[2]), i = y * w + x; if (z < depth[i]) { depth[i] = z; hit[i] = t; c.forEach((s, k) => { share[i * 3 + k] = s * z; }); }
    }
  }
  const seen = [...hit.keys()].filter((i) => hit[i] >= 0), given: Record<string, Numbers> = {}, out = new Float32Array(w * h * 4), on = new Uint8Array(w * h);
  for (const s of st.pixel.inputs) { const to = new (s.whole ? Uint32Array : Float32Array)(seen.length * s.size), from = v[s.name]; seen.forEach((i, j) => { for (let c = 0; c < s.size; c++) to[j * s.size + c] = from ? [0, 1, 2].reduce((q, k) => q + share[i * 3 + k] * from[d.index[hit[i] + k] * s.size + c], 0) : s.size === 4 ? [i % w, Math.floor(i / w), 0.5, 1][c] : s.whole ? 1 : 0; }); given[s.name] = to; }
  const { color, kept } = st.pixel.run(given, seen.length); seen.forEach((i, j) => { if (kept[j] < 0.5) return; on[i] = 1; out.set(color.subarray(j * 4, j * 4 + 4), i * 4); }); palette.dispose();
  return { w, h, out, on, drawn: seen };
}
type Drawn = ReturnType<typeof draw>;
const middle = (all: number[], at = 0.5): number => { all.sort((a, b) => a - b); return all[Math.min(all.length - 1, Math.floor(all.length * at))]; };
const over = (p: Drawn, take: (i: number) => number, where: (x: number, y: number) => boolean = () => true): number[] => [...p.on.keys()].filter((i) => p.on[i] && where((i % p.w + 0.5) / p.w, (Math.floor(i / p.w) + 0.5) / p.h)).map(take);
/** Light that a layer adds to the picture, and the share of what is behind it that it hides. */
const lightAndCover = (n: Nodes): N => vec4(n.shed.mul(n.opacity), n.opacity);

const CLOTH: Record<"hushling" | "dimming", View> = { hushling: { eye: [0, 1.4, 3], at: [0, 0.9, 0], fov: 40 }, dimming: { eye: [0, 1.7, 6], at: [0, 2.1, 0], fov: 44 } };
const FIRE: View = { eye: [0, 0.6, 1.9], at: [0, 0.55, 0], fov: 34 };

describe("the shaders of our dangers", () => {
  const nodes = new FrameUniforms().nodes, made = (layer: "body" | "air", kind: DangerKey) => { const m = actorMaterial({ objectMaterial: (look) => objectMaterial(look, nodes as never) }, dangerNodes(layer, new PosePalette(4), nodes as never)) as THREE.MeshStandardNodeMaterial; m.lights = false; m.mrtNode = null as never; const mesh = bodyMesh(kind, "real", 2); return { m, g: toGeometry(layer === "body" ? mesh.solid : mesh.veil!, new Float32Array(1)) }; };
  it.each([["WGSL", false], ["GLSL", true]] as const)("read nothing in %s that nobody has set", (_, webgl) => {
    for (const layer of ["body", "air"] as const) { const { m, g } = made(layer, "dimming"), t = shaderText(m, webgl, g); expect(readUnset(t.fragment), layer).toEqual([]); expect(readUnset(t.vertex), layer).toEqual([]); }
  }, 60000);
  it("send no more to a pixel than other bodies do", () => {
    for (const layer of ["body", "air"] as const) { const { m, g } = made(layer, "dimming"); expect(shaderText(m, false, g).vertex.split("struct VaryingsStruct")[1].split("}")[0].match(/@location/g)!.length, layer).toBeLessThanOrEqual(12); }
  }, 60000);
  it("know the three from each other by how many bones they have", () => {
    const bones = KEYS.map((k) => ACTORS[k].bones.length); expect(KEYS).toEqual(["emberwisp", "hushling", "dimming"]); expect(bones[0]).toBeLessThan(bones[1]); expect(bones[1]).toBeLessThan(bones[2]);
    KEYS.forEach((k, i) => { for (const { bone, at } of [KINDS[i].hull, KINDS[i].glow]) { const b = ACTORS[k].bones[bone]; expect(b.name).not.toMatch(/^box-/); expect(Math.hypot(...b.at.map((v, j) => v - at[j]))).toBeLessThan(0.9); } });
  });
});

describe("cloth that hangs in the shade", () => {
  // The packed bodies wear their dark lining outside. From any side one has to see the felt.
  const ROUND = (["hushling", "dimming"] as const).flatMap((kind) => [0, 1, 2, 3].map((side) => [kind, side] as const));
  it.each(ROUND)("of the %s gives back enough light to be seen from side %i, and is still dark cloth", (kind, side) => {
    const [, high, far] = CLOTH[kind].eye, eye: V3 = [far * Math.sin(side * Math.PI / 2), high, far * Math.cos(side * Math.PI / 2)], p = draw(kind, "body", { ...CLOTH[kind], eye }, (n) => vec4(n.color, n.open)), all = over(p, (i) => luma(p.out, i * 4));
    expect(p.out.every(Number.isFinite)).toBe(true); expect(all.length).toBeGreaterThan(900);
    expect(middle(over(p, (i) => p.out[i * 4 + 3])), "open to the sky").toBeGreaterThan(0.45);
    expect(middle(all), "matter").toBeGreaterThan(0.1); expect(middle(all), "matter").toBeLessThan(0.35);
    // Folds, or it would be a cut-out: the paler tenth has twice the light of the darker one.
    expect(middle(all, 0.9) / middle(all, 0.1)).toBeGreaterThan(2);
  }, 60000);
});

describe("the light a danger brings along", () => {
  const lit = (kind: DangerKey, eye: View, shot: Shot = {}): Drawn => { burning.value = flameAt(NIGHT); return draw(kind, "body", eye, (n) => vec4(n.shed, 1), { day: 0, ...shot }); };
  it("falls from the drop into the hood of the Hushling, cold, and leaves its back and its hem dark", () => {
    const from = lit("hushling", CLOTH.hushling), back = lit("hushling", { ...CLOTH.hushling, eye: [0, 1.4, -3] }), top = (p: Drawn) => over(p, (i) => luma(p.out, i * 4), (_, y) => y < 0.32), low = over(from, (i) => luma(from.out, i * 4), (_, y) => y > 0.7);
    expect(middle(top(from), 0.9)).toBeGreaterThan(middle(low, 0.9) * 3); expect(middle(top(from), 0.9)).toBeGreaterThan(middle(top(back), 0.9) * 2);
    const teal = over(from, (i) => i, (_, y) => y < 0.32).sort((a, b) => luma(from.out, b * 4) - luma(from.out, a * 4)).slice(0, 12); for (const i of teal) expect(from.out[i * 4 + 2]).toBeGreaterThan(from.out[i * 4] * 1.5);
  }, 60000);
  it("shines out of the mask of the Dimming in its own colour, not as a white hole", () => {
    // On the mask alone, for the felt beside it smoulders.
    burning.value = flameAt(NIGHT); const p = draw("dimming", "body", { eye: [0, 3.2, 3], at: [0, 3.4, 0.6], fov: 26 }, (n) => vec4(n.shed.mul(n.substance.equal(substanceId("paper")).select(float(1), float(0))), 1), { day: 0 }), slits = over(p, (i) => i).sort((a, b) => luma(p.out, b * 4) - luma(p.out, a * 4)).slice(0, 40).map(shown(p.out, NIGHT, 4)); expect(slits.length).toBe(40);
    for (const c of slits.slice(5)) { expect(c[1]).toBeGreaterThan(0.12); expect(c[0]).toBeLessThan(c[1] * 0.75); }
  }, 60000);
  it("is joined by the lantern of whoever stands before them, on the side that is turned to it", () => {
    for (const kind of ["hushling", "dimming"] as const) {
      // As far off as one stands to strike.
      const [, high, far] = CLOTH[kind].eye, lantern = new THREE.Vector4(0.3, 1, 2, 1), front = CLOTH[kind], back = { ...front, eye: [0, high, -far] as V3 };
      const more = (eye: View): number => { const without = lit(kind, eye), p = lit(kind, eye, { lantern }); return middle(over(p, (i) => luma(p.out, i * 4) - luma(without.out, i * 4))); };
      const alone = lit(kind, front); expect(more(front), kind).toBeGreaterThan(middle(over(alone, (i) => luma(alone.out, i * 4)))); expect(more(back), kind).toBeLessThan(more(front) * 0.5);
    }
  }, 60000);
  it("goes out with the fire of the Emberwisp", () => {
    const eye: View = { eye: [0, 0.75, 0.9], at: [0, 0.3, 0], fov: 30 }, all = (s: Shot): number => { const p = lit("emberwisp", eye, s); return middle(over(p, (i) => luma(p.out, i * 4))); }; expect(all({})).toBeGreaterThan(all({ action: "die", at: 1.4 }) * 1.5);
  }, 60000);
});

describe("the fire of the Emberwisp", () => {
  const fire = (exposure: number, shot: Shot = {}, eye = FIRE): Drawn => { burning.value = flameAt(exposure); return draw("emberwisp", "air", eye, lightAndCover, shot); };
  it("is a flame at noon as it is by night", () => {
    for (const exposure of [NOON, NIGHT]) {
      const p = fire(exposure), seen = shown(p.out, exposure, 4), red = over(p, (i) => seen(i)[0]); expect(p.out.every(Number.isFinite)).toBe(true); expect(red.length, `${exposure}`).toBeGreaterThan(250);
      expect(middle(red, 0.75), `${exposure}`).toBeGreaterThan(0.4);
      const hot = over(p, (i) => i).sort((a, b) => p.out[b * 4] - p.out[a * 4]).slice(0, 60).map(seen); expect(hot.filter((c) => c[2] < c[0] * 0.7).length / hot.length, `${exposure} is no white hole`).toBeGreaterThan(0.8);
    }
  }, 60000);
  it("burns behind and over the coal, so its eyes look out of it", () => {
    let face = 0, above = 0; for (const time of [2, 3.3, 5.1]) { const p = fire(NIGHT, { time }), sum = (from: number, to: number): number => { let s = 0; for (let y = Math.floor(from * p.h); y < to * p.h; y++) for (let x = Math.floor(0.45 * p.w); x < 0.55 * p.w; x++) s += luma(p.out, (y * p.w + x) * 4); return s / ((to - from) * p.h); }; face += sum(0.62, 0.72); above += sum(0.36, 0.5); }
    expect(face).toBeLessThan(above * 0.5);
  }, 60000);
  it("never still and never jumps, and goes out with its bone", () => {
    const apart = (a: Drawn, b: Drawn): number => { let d = 0, s = 0; for (let i = 0; i < a.out.length; i += 4) { d += Math.abs(luma(a.out, i) - luma(b.out, i)); s += luma(a.out, i) + luma(b.out, i); } return d / s; }, now = fire(NIGHT, { time: 3 });
    expect(apart(now, fire(NIGHT, { time: 3.25 }))).toBeGreaterThan(0.1); expect(apart(now, fire(NIGHT, { time: 3 + 1 / 60 }))).toBeLessThan(0.25);
    const sum = (p: Drawn): number => over(p, (i) => luma(p.out, i * 4)).reduce((a, b) => a + b, 0); expect(sum(fire(NIGHT, { action: "die", at: 1.4 }))).toBeLessThan(sum(now) * 0.05);
  }, 60000);
});

describe("the air of our dangers", () => {
  const EYES: [DangerKey, View][] = [["emberwisp", FIRE], ["hushling", { eye: [0, 1.5, 3.4], at: [0, 0.6, 0], fov: 60 }], ["dimming", { eye: [0, 1.7, 7], at: [0, 1.8, 0], fov: 70 }], ["dimming", { eye: [5, 1.7, 4], at: [0, 1.8, 0], fov: 70 }]];
  it.each(EYES)("of the %s has no edge where its square ends", (kind, eye) => {
    const p = draw(kind, "air", eye, lightAndCover), inside = new Set(p.drawn); let rim = 0, most = 0;
    for (const i of p.drawn) { const x = i % p.w, y = Math.floor(i / p.w); if (x === 0 || y === 0 || x === p.w - 1 || y === p.h - 1) continue; if ([1, -1, p.w, -p.w].every((d) => inside.has(i + d))) continue; rim++; most = Math.max(most, p.out[i * 4 + 3]); }
    expect(rim).toBeGreaterThan(20); expect(most).toBeLessThan(0.04); expect(Math.max(...over(p, (i) => p.out[i * 4 + 3]))).toBeGreaterThan(0.15);
  }, 60000);
  it.each(["hushling", "dimming"] as const)("lies about the hem of the %s and leaves free what one aims at", (kind) => {
    const eye = CLOTH[kind], p = draw(kind, "air", { ...eye, fov: eye.fov! + 16 }, lightAndCover), mean = (from: number, to: number): number => { let s = 0, n = 0; for (let y = Math.floor(from * p.h); y < to * p.h; y++) for (let x = Math.floor(0.4 * p.w); x < 0.6 * p.w; x++) { s += p.out[(y * p.w + x) * 4 + 3]; n++; } return s / n; };
    // The plume of the Dimming stands behind it, where its body hides it, and is not asked here.
    if (kind === "hushling") expect(mean(0.2, 0.45)).toBeLessThan(0.03); expect(mean(0.72, 0.85)).toBeGreaterThan(0.04); expect(mean(0.72, 0.85)).toBeLessThan(0.75);
  }, 60000);
  it("asks for the sun beyond the body, whose shadow would else be printed on its square, and lets it leave no shine there", () => {
    const sun = new THREE.Vector3(0.4, 0.8, 0.45).normalize(), high = Math.max(sun.y, 0), L = new THREE.Vector3(sun.x + high * 0.32, sun.y, sun.z + high * 0.36).normalize();
    for (const [kind, eye] of EYES.slice(1, 3)) {
      const { quaternion } = cameraFor({ ...eye, w: 96, h: 96 }), way = draw(kind, "air", eye, (n) => vec4(n.face!.mul(0.5).add(0.5), 1)), asked = draw(kind, "air", eye, (n) => Fn(() => { const thin = n.thin.toVar(); return vec4(cell.sunk, cell.relief, thin, 1); })()), { hull } = KINDS[KEYS.indexOf(kind)];
      const ways = over(way, (i) => new THREE.Vector3(way.out[i * 4] * 2 - 1, way.out[i * 4 + 1] * 2 - 1, way.out[i * 4 + 2] * 2 - 1).applyQuaternion(quaternion).dot(L)); expect(ways.length).toBeGreaterThan(200); expect(Math.min(...ways)).toBeGreaterThan(0.995);
      for (const i of over(asked, (j) => j).slice(0, 40)) { expect(asked.out[i * 4]).toBeGreaterThan(hull.size[0] * 2); expect(asked.out[i * 4 + 1]).toBe(0); expect(asked.out[i * 4 + 2]).toBeCloseTo(0.25, 5); }
    }
  }, 60000);
});
