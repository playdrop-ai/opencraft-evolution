/**
 * Fire on somebody who burns, in the Real look: drawn on the processor by the shaders of the game. It has to be bright at noon and by night, leave the face free,
 * move as gas does, and tell the averaging of the pictures where it was, whoever burns and wherever they stand in the list.
 */
import * as THREE from "three/webgpu";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StyleId } from "../../src/contract";
import { Blaze } from "../../src/actors/draw/blaze";
import { PIPE, RISE } from "../../src/actors/draw/blaze-gas";
import type { ActorLook, MaterialFactory } from "../../src/actors/draw/materials";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { burning, turn } from "../../src/render/styles/real/flame";
import { objectMaterial } from "../../src/render/styles/real/objects";
import { Fn, output, positionWorld, property, uniform, vec4, type N } from "../../src/render/styles/real/tsl";
import { View as Eye } from "../../src/render/styles/real/view";
import { CAVE, NIGHT, NOON, cameraFor, rays, shown, type V3, type View } from "../render/fire-rig";
import { shaderText } from "../render/shader-text";
import { readUnset } from "../render/shader-unset";
import { rememberNodeTypes } from "../../src/render/core/node-types";
import { Stages, type Numbers } from "../render/stage-run";

// Compile the shared limb and flame expressions with the same type cache as the browser.
rememberNodeTypes();

/** What `Fires` sets for an exposure in the open, near enough. */
const flameAt = (exposure: number): number => (0.8 / exposure) ** 0.92;
afterEach(() => { burning.value = 1; turn.value = -1; });

type Give = (look: ActorLook, material: THREE.NodeMaterial) => N;
type Who = readonly (readonly [id: number, x: number, y: number, z: number])[];
const light: Give = (l) => l.actor.shed, place: Give = () => positionWorld, way: Give = (l) => l.actor.was!.sub(positionWorld), deep: Give = (_, m) => vec4((m as unknown as { depthNode: N }).depthNode).xxx;
/** A fire with a clock of its own. `step` is one frame of the game: the hour, and who burns where. */
function hearth(more: Partial<MaterialFactory> = {}, styles: readonly StyleId[] = ["real"]) {
  const blaze = new Blaze(), root = new THREE.Group(), clock = uniform(0), looks = new Map<StyleId, ActorLook>(); let material!: THREE.NodeMaterial;
  for (const style of styles) blaze.attach(style, { objectMaterial: (l) => { const m = new THREE.MeshBasicNodeMaterial(); looks.set(style, l as ActorLook); if (style === "real") material = m; return m; }, ...more }, root, { time: clock } as never);
  const mesh = (style: StyleId) => root.getObjectByName(`fire-${style}`) as THREE.Mesh<THREE.InstancedBufferGeometry, THREE.Material>, g = mesh("real").geometry, stages = new Map<Give, Stages>();
  const step = (time: number, who: Who, as: StyleId = "real"): void => { clock.value = time; blaze.begin(); for (const [id, x, y, z] of who) blaze.add(x, y, z, id); blaze.show(as); };
  /** What the shader is told of one who burns: how far off they were, the seconds since, how their gas leans and their clock. */
  const told = (id: number) => { const f = g.getAttribute("fire").array, i = [...Array(g.instanceCount).keys()].find((k) => Math.abs(f[k * 4 + 3] - ((id * 0.618) % 1)) < 1e-5)!, p = g.getAttribute("past").array, w = g.getAttribute("wind").array; return { went: [...p.slice(i * 4, i * 4 + 3)], dt: p[i * 4 + 3], lean: [w[i * 3], w[i * 3 + 1]], clock: w[i * 3 + 2] }; };
  /** All fires before a camera. The card of each is flat, so what its corners hand on is even across it and can be asked for at any pixel. */
  const draw = (view: View, give: Give = light) => {
    const { w = 80, h = 96 } = view, camera = cameraFor({ ...view, w, h }), all = rays({ ...view, w, h }), eye = new THREE.Vector3(...view.eye);
    let st = stages.get(give); if (!st) { const m = new THREE.MeshBasicNodeMaterial({ transparent: true }), look = looks.get("real")!; m.positionNode = look.positionNode as never; m.colorNode = vec4(give(look, material), look.actor.clear) as never; st = new Stages(m, g, camera); stages.set(give, st); }
    if (st.camera !== camera) st.camera.copy(camera);
    const v = Object.fromEntries(Object.entries(st.vertex.geometry(g)).map(([k, a]) => [k, a.slice()])), back = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert(), out = new Float32Array(w * h * 3), on = new Uint8Array(w * h); let rim = 0, asked = 0;
    const corner = (i: number): THREE.Vector3 => { const c = new THREE.Vector4().fromArray(v.clip, i * 4).applyMatrix4(back); return new THREE.Vector3(c.x, c.y, c.z).divideScalar(c.w); };
    for (let k = 0; k < g.instanceCount; k++) {
      const a = corner(k * 4), x = corner(k * 4 + 1).sub(a), y = corner(k * 4 + 3).sub(a), n = x.clone().cross(y), hits: number[] = [], us: number[] = [], vs: number[] = [];
      for (let i = 0; i < w * h; i++) { const d = new THREE.Vector3().fromArray(all, i * 4), t = a.clone().sub(eye).dot(n) / d.dot(n), p = eye.clone().addScaledVector(d, t).sub(a), u = p.dot(x) / x.lengthSq(), q = p.dot(y) / y.lengthSq(); if (t > 0 && u >= 0 && u <= 1 && q >= 0 && q <= 1) { hits.push(i); us.push(u); vs.push(q); } }
      if (!hits.length) continue;
      const given: Record<string, Numbers> = {}; asked += hits.length;
      for (const s of st.pixel.inputs) { const from = v[s.name], to = new (s.whole ? Uint32Array : Float32Array)(hits.length * s.size); if (from) hits.forEach((_, j) => { for (let c = 0; c < s.size; c++) { const at = (m: number): number => from[(k * 4 + m) * s.size + c]; to[j * s.size + c] = at(0) + (at(1) - at(0)) * us[j] + (at(3) - at(0)) * vs[j]; } }); else if (s.size === 4) hits.forEach((i, j) => { to[j * 4] = i % w; to[j * 4 + 1] = Math.floor(i / w); }); given[s.name] = to; }
      const { color } = st.pixel.run(given, hits.length);
      hits.forEach((i, j) => { if (color[j * 4 + 3] < 0.5) return; on[i] = 1; for (let c = 0; c < 3; c++) out[i * 3 + c] = color[j * 4 + c]; if (Math.min(us[j], 1 - us[j], vs[j], 1 - vs[j]) < 0.008) rim++; });
    }
    return { w, h, rgb: out, on, rim, asked, camera, all };
  };
  return { blaze, root, g, mesh, step, told, draw, looks };
}
type Picture = ReturnType<ReturnType<typeof hearth>["draw"]>;
const FRONT: View = { eye: [0, 1.62, 3.2], at: [0, 1, 0], fov: 46 }, SIDE: View = { ...FRONT, eye: [3.2, 1.62, 0] }, IDS = [3, 8, 21, 34];
const lit = (p: Picture): number[] => [...p.on.keys()].filter((i) => p.on[i]), mean = (v: readonly number[]): number => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length), middle = (v: number[]): number => v.sort((a, b) => a - b)[v.length >> 1];
/** Where a pixel looks at the upright plane through a body at the origin: metres to the side, and metres from the feet. */
const spot = (p: Picture, i: number): [side: number, up: number] => { const e = p.camera.position, d = [0, 1, 2].map((k) => p.all[i * 4 + k]), t = -(e.x * e.x + e.z * e.z) / (e.x * d[0] + e.z * d[2]), x = e.x + d[0] * t, z = e.z + d[2] * t; return [(x * e.z - z * e.x) / Math.hypot(e.x, e.z), e.y + d[1] * t]; };
/** Share of a part of the body, or of the room beside it, that fire covers. */
const covered = (p: Picture, inside: (side: number, up: number) => boolean): number => mean([...p.on.keys()].filter((i) => inside(...spot(p, i))).map((i) => p.on[i]));
const FACE = (s: number, y: number): boolean => Math.abs(s) < 0.12 && y > 1.5 && y < 1.8, CHEST = (s: number, y: number): boolean => Math.abs(s) < 0.14 && y > 1.15 && y < 1.5;

describe("fire on a body, as one sees it", () => {
  it.each([["noon", NOON], ["a cave", CAVE], ["night", NIGHT]])("is bright at %s, orange to gold, without one dark pixel", (_, exposure) => {
    const f = hearth(); burning.value = flameAt(exposure);
    for (const id of IDS) for (const view of [FRONT, SIDE]) {
      f.step(4 + id, [[id, 0, 0, 0]]); const p = f.draw(view), s = shown(p.rgb, exposure), all = lit(p).map(s); expect(all.length).toBeGreaterThan(250);
      expect(Math.min(...all.map((c) => c[0]))).toBeGreaterThan(0.8); for (const [r, g, b] of all) { expect(r).toBeGreaterThan(g - 1e-3); expect(g).toBeGreaterThan(b - 1e-3); }
      const green = middle(all.map((c) => c[1])); expect(green).toBeGreaterThan(0.28); expect(green).toBeLessThan(0.7);
    }
  }, 60000);
  it("clings to legs and hips, and leaves chest and face free from every side", () => {
    const f = hearth(), face: number[] = [], chest: number[] = [], sides: number[] = [], whole: number[] = [];
    for (const id of IDS) for (const view of [FRONT, SIDE]) for (const t of [4, 5.3]) {
      f.step(t + id, [[id, 0, 0, 0]]); const p = f.draw(view); face.push(covered(p, FACE)); chest.push(covered(p, CHEST)); whole.push(covered(p, (s, y) => Math.abs(s) < 0.22 && y > 0.1 && y < 1.8));
      sides.push(covered(p, (s, y) => Math.abs(s) > 0.15 && Math.abs(s) < 0.32 && y > 0.2 && y < 1.1));
    }
    expect(mean(face)).toBeLessThan(0.06); expect(mean(chest)).toBeLessThan(0.12); expect(mean(whole)).toBeLessThan(0.55); expect(mean(sides)).toBeGreaterThan(0.45);
  }, 60000);
  it("thins out toward its tips, some of them over the shoulders", () => {
    const f = hearth(), rows = [[0.2, 0.8], [0.8, 1.4], [1.4, 1.9], [1.9, 2.2]].map(([from, to]) => { const all: number[] = []; for (const id of IDS) for (const t of [4, 5.3, 6.1]) { f.step(t + id, [[id, 0, 0, 0]]); all.push(covered(f.draw({ ...FRONT, w: 40, h: 60 }), (s, y) => Math.abs(s) < 0.5 && y > from && y < to)); } return mean(all); });
    expect(rows[0]).toBeGreaterThan(rows[1]); expect(rows[1]).toBeGreaterThan(rows[2]); expect(rows[2]).toBeGreaterThan(rows[3]); expect(rows[2]).toBeGreaterThan(0.02);
  }, 60000);
  it("never shows the edge of its card, from near, far or above, or at a run", () => {
    const f = hearth(), eyes: [View, number][] = [[FRONT, 0], [{ eye: [0, 1.62, 1.1], at: [0, 1.1, 0], fov: 80 }, 0], [{ eye: [0.4, 4.2, 1.2], at: [0, 1, 0], fov: 60 }, 0], [{ eye: [0, 1.62, 14], at: [0, 1, 0], fov: 14 }, 0], [FRONT, 7]];
    for (const [view, pace] of eyes) { for (let k = 0; k <= 20; k++) f.step(9 + k / 60, [[3, ((k - 20) * pace) / 60, 0, 0]]); const p = f.draw(view), name = `${view.eye} at ${pace} m/s`; expect(lit(p).length, name).toBeGreaterThan(40); expect(p.rim, name).toBe(0); }
  }, 60000);
  it("is found by steadying: another share of thin gas in every picture, each of them bright", () => {
    const f = hearth(); burning.value = flameAt(NOON); f.step(7, [[3, 0, 0, 0]]); const once = f.draw(FRONT), often = new Float32Array(once.on.length), pictures = 16; let same = 0, before: Uint8Array | null = null;
    for (let k = 0; k < pictures; k++) {
      turn.value = k; const p = f.draw(FRONT), s = shown(p.rgb, NOON), all = lit(p); for (const i of all) { often[i] += 1 / pictures; expect(s(i)[0]).toBeGreaterThan(0.8); }
      if (before) { const was = before; same += all.filter((i) => was[i]).length / all.length / (pictures - 1); } before = p.on;
    }
    // What is dense stays, what is thin comes and goes, and where pictures are not averaged the same gas is there.
    expect(same).toBeGreaterThan(0.4); expect(same).toBeLessThan(0.97); expect(mean(lit(once).map((i) => often[i]))).toBeGreaterThan(0.6);
    expect(mean([...often.keys()].filter((i) => FACE(...spot(once, i))).map((i) => often[i]))).toBeLessThan(0.1);
  }, 60000);
});

describe("what fire tells of its way", () => {
  /** Shares of the way that is told: at 0 a pixel looks at its own place in the last picture, at 1 where it is told to. `apart` says how unlike the two pictures are then. */
  const PACES = [0, 0.5, 1, 1.5], TOLD = 2;
  /** The mean of many pictures of one moment, as steadying makes it: green, by how much of a pixel is fire. */
  const steady = (f: ReturnType<typeof hearth>, view: View): Float32Array => { const all = new Float32Array(view.w! * view.h!), n = 12; for (let k = 0; k < n; k++) { turn.value = k; const p = f.draw(view), s = shown(p.rgb, NOON); for (const i of lit(p)) all[i] += s(i)[1] / n; } turn.value = -1; return all; };
  function apart(f: ReturnType<typeof hearth>, view: View, t: number, dt: number, id: number, step: V3): number[] {
    for (let k = 8; k >= 1; k--) f.step(t - k * dt, [[id, -k * step[0], -k * step[1], -k * step[2]]]); const old = steady(f, view);
    f.step(t, [[id, 0, 0, 0]]); const now = steady(f, view), at = f.draw(view, place), to = f.draw(view, way), all = lit(at), { w, h } = at, from = (x: number, y: number): number => { const x0 = Math.floor(x), y0 = Math.floor(y), a = x - x0, b = y - y0, o = (i: number, j: number): number => i >= 0 && i < w && j >= 0 && j < h ? old[j * w + i] : 0; return (o(x0, y0) * (1 - a) + o(x0 + 1, y0) * a) * (1 - b) + (o(x0, y0 + 1) * (1 - a) + o(x0 + 1, y0 + 1) * a) * b; };
    return PACES.map((share) => mean(all.map((i) => { const p = new THREE.Vector3(...[0, 1, 2].map((c) => at.rgb[i * 3 + c] + to.rgb[i * 3 + c] * share) as [number, number, number]).project(at.camera); return Math.abs(now[i] - from((p.x * 0.5 + 0.5) * w - 0.5, (0.5 - p.y * 0.5) * h - 0.5)); })));
  }
  it("finds the same gas in the last picture, for one who stands and for one who runs", () => {
    const f = hearth(), front = { ...FRONT, w: 60, h: 72 }, side = { ...SIDE, w: 60, h: 72 }, ids = IDS.slice(0, 2); burning.value = flameAt(NOON);
    const over = (all: number[][]): number[] => PACES.map((_, k) => mean(all.map((a) => a[k])));
    const stand = over(ids.map((id) => apart(f, front, 5 + id, 1 / 30, id, [0, 0, 0]))), run = over(ids.map((id) => apart(f, front, 5 + id, 1 / 60, id, [0.13, 0, 0]))), fall = over(ids.map((id) => apart(f, side, 5 + id, 1 / 60, id, [0, -0.2, 0.05])));
    // A body that goes takes all of its fire along. The gas of one who stands climbs, but its tongues stay rooted: what is told is near the best that one way a pixel can do.
    for (const [name, all, most] of [["stands", stand, 1], ["runs", run, 0.3], ["falls", fall, 0.3]] as const) { expect(all[TOLD], `${name}: ${all}`).toBeLessThan(all[0] * most); expect(all[TOLD], `${name}: ${all}`).toBeLessThan(Math.min(...all) * 1.1); }
  }, 60000);
  it("only ever says that gas came from below, slower about the legs than over the hips, and never faster than it climbs", () => {
    const f = hearth(), dt = 0.05; f.step(1, [[3, 0, 0, 0]]); f.step(1 + dt, [[3, 0, 0, 0]]); const p = f.draw(FRONT, way), up = (from: number, to: number): number[] => lit(p).filter((i) => { const y = spot(p, i)[1]; return y > from && y < to; }).map((i) => p.rgb[i * 3 + 1]), all = up(-1, 3);
    expect(Math.max(...all)).toBeLessThan(1e-3); expect(Math.min(...all)).toBeGreaterThan(-RISE * dt); expect(mean(up(1.2, 2))).toBeLessThan(mean(up(0, 0.6)) * 1.5);
  }, 60000);
  it("goes by who burns, wherever they stand in the list", () => {
    const f = hearth(); f.step(1, [[3, 0, 0, 0], [8, 2, 0, 0], [21, 5, 1, 0]]); f.step(1 + 1 / 60, [[21, 5, 1.1, 0], [8, 2.1, 0, 0], [3, 0, 0, 0.05]]);
    for (const [id, went] of [[3, [0, 0, -0.05]], [8, [-0.1, 0, 0]], [21, [0, -0.1, 0]]] as const) { went.forEach((v, k) => expect(f.told(id).went[k], `${id}`).toBeCloseTo(v, 5)); expect(f.told(id).dt).toBeCloseTo(1 / 60, 5); }
    // One goes, and those behind them move up.
    f.step(1 + 2 / 60, [[8, 2.2, 0, 0], [3, 0, 0, 0.1]]); expect(f.told(8).went[0]).toBeCloseTo(-0.1, 5); expect(f.told(3).went[2]).toBeCloseTo(-0.05, 5);
  });
  it("has no last place for whoever was not in the last picture, or was put elsewhere", () => {
    const f = hearth(), dt = 1 / 60, none = { went: [0, 0, 0], dt: -1, lean: [-0, -0] }, begun = (id = 3): void => { const { went, dt: since, lean } = f.told(id); expect({ went, dt: since, lean: lean.map(Math.abs) }).toEqual({ ...none, lean: [0, 0] }); };
    f.step(1, [[3, 0, 0, 0]]); begun(); f.step(1 + dt, [[3, 0.1, 0, 0]]); expect(f.told(3).dt).toBeGreaterThan(0);
    // Out for one picture: the number may be somebody else's by now.
    f.step(1 + 2 * dt, []); f.step(1 + 3 * dt, [[3, 0.2, 0, 0]]); begun();
    // Fast is not far: 40 metres a second go on, five metres within a picture do not.
    f.step(1 + 4 * dt, [[3, 0.2 + 40 * dt, 0, 0]]); expect(f.told(3).went[0]).toBeCloseTo(-40 * dt, 4); f.step(1 + 5 * dt, [[3, 5.9, 0, 0]]); begun();
    // A long wait, and a clock that runs back as in a world that is opened anew.
    f.step(1 + 6 * dt, [[3, 5.9, 0, 0]]); f.step(3, [[3, 5.9, 0, 0]]); begun(); f.step(3 + dt, [[3, 5.9, 0, 0]]); expect(f.told(3).dt).toBeGreaterThan(0); f.step(0.5, [[3, 5.9, 0, 0]]); begun();
  });
  it("stands still in a pause, and goes on from there", () => {
    const f = hearth(); for (let k = 0; k < 10; k++) f.step(2 + k / 60, [[3, k * 0.1, 0, 0]]); const last = f.told(3); expect(last.lean[0]).toBeLessThan(-0.05); expect(Math.hypot(...last.lean)).toBeLessThan(0.3);
    const still = f.draw({ ...FRONT, eye: [0.9, 1.62, 3.2], at: [0.9, 1, 0] });
    for (let k = 0; k < 3; k++) { f.step(2 + 9 / 60, [[3, 0.9, 0, 0]]); const { went, dt, lean, clock } = f.told(3); expect({ went: went.map(Math.abs), dt, lean, clock }).toEqual({ went: [0, 0, 0], dt: 0, lean: last.lean, clock: last.clock }); }
    const view = { ...FRONT, eye: [0.9, 1.62, 3.2] as V3, at: [0.9, 1, 0] as V3 }; expect(f.draw(view).rgb).toEqual(still.rgb); expect(Math.max(...f.draw(view, way).rgb.map(Math.abs))).toBeLessThan(1e-4);
    f.step(2 + 10 / 60, [[3, 1, 0, 0]]); expect(f.told(3).went[0]).toBeCloseTo(-0.1, 5); expect(f.told(3).clock - last.clock).toBeCloseTo(1 / 60, 4);
  }, 60000);
  it("lies outside of the last picture at first sight, so that steadying begins anew", () => {
    const view = new Eye(), f = hearth(), before: Give = (l) => vec4(view.old(l.actor.was!), 0, 0).xyz; view.before.value.multiplyMatrices(cameraFor({ ...FRONT, w: 80, h: 96 }).projectionMatrix, cameraFor({ ...FRONT, w: 80, h: 96 }).matrixWorldInverse);
    const places = (): number[][] => { const p = f.draw(FRONT, before); return lit(p).map((i) => [p.rgb[i * 3], p.rgb[i * 3 + 1]]); }, seen = (p: number[]): boolean => p.every((v) => v > 0 && v < 1);
    f.step(1, [[3, 0, 0, 0]]); expect(places().some(seen)).toBe(false); f.step(1 + 1 / 60, [[3, 0.05, 0, 0]]); expect(places().every(seen)).toBe(true);
  }, 60000);
});

describe("fire in the depth of the picture", () => {
  it("lies around the body, before it and behind it, and never behind it where the body hides it", () => {
    const f = hearth(), near = 0.05, far = 300, before: number[] = [], beside: number[] = [];
    for (const id of IDS) { f.step(5 + id, [[id, 0, 0, 0]]); const p = f.draw(FRONT, deep), ahead = p.camera.getWorldDirection(new THREE.Vector3()); for (const i of lit(p)) { const m = (near * far) / (far - p.rgb[i * 3] * (far - near)), d = new THREE.Vector3().fromArray(p.all, i * 4), z = p.camera.position.z + d.z * (m / d.dot(ahead)), [s, y] = spot(p, i); expect(Math.abs(z)).toBeLessThan(PIPE.wide + 0.02); (Math.abs(s) < 0.1 && y < 1.5 ? before : beside).push(z); } }
    expect(Math.min(...before)).toBeGreaterThan(0.08); expect(Math.min(...beside)).toBeLessThan(-0.1); expect(Math.max(...beside)).toBeGreaterThan(0.1);
  }, 60000);
});

describe("the material of fire on a body", () => {
  const nodes = new FrameUniforms().nodes, NAMES = ["toldLight", "toldSoft", "toldWay"];
  /** The material of the game with all it writes for the passes after it. */
  const made = () => { const f = hearth({ objectMaterial: (l) => objectMaterial(l, nodes as never) }), m = f.mesh("real").material as THREE.MeshStandardNodeMaterial, told = NAMES.map((n) => property("vec4", n)), { soft, way: went } = (m.mrtNode as unknown as { outputNodes: Record<string, N> }).outputNodes; m.outputNode = Fn(() => { told[0].assign(output); told[1].assign(soft); told[2].assign(went); return output.add(told[1]).add(told[2]); })() as never; return { f, m }; };
  it.each([["WGSL", false], ["GLSL", true]] as const)("reads nothing in %s that nobody has set, writes depth and asks for no light", (_, webgl) => {
    const { f, m } = made(), t = shaderText(m, webgl, f.g); expect(readUnset(t.fragment)).toEqual([]); expect(readUnset(t.vertex)).toEqual([]); expect(t.fragment).toMatch(webgl ? /gl_FragDepth\s*=/ : /@builtin\(\s*frag_depth\s*\)/); expect(t.fragment).not.toMatch(/undefined|NaN/); expect(m.lights).toBe(false); expect(m.depthWrite).toBe(true); expect(m.transparent).toBe(false);
  }, 60000);
  it("hands on its own light, none of it soft or the sun's, and the way of a body", () => {
    const { f, m } = made(); burning.value = flameAt(NOON); f.step(1, [[3, 0, 0, 0]]); f.step(1 + 1 / 60, [[3, 0.05, 0, 0]]);
    const camera = cameraFor({ ...FRONT, w: 40, h: 60 }), st = new Stages(m, f.g, camera, NAMES), v = st.vertex.geometry(f.g), count = 41 * 41, given: Record<string, Numbers> = {};
    for (const s of st.pixel.inputs) { const from = v[s.name], to = new (s.whole ? Uint32Array : Float32Array)(count * s.size); for (let i = 0; i < count; i++) { const a = (i % 41) / 40, b = Math.floor(i / 41) / 40; for (let c = 0; c < s.size; c++) to[i * s.size + c] = from ? from[c] + (from[s.size + c] - from[c]) * a + (from[3 * s.size + c] - from[c]) * b : s.size === 4 ? [i % 41, Math.floor(i / 41), 0.5, 1][c] : s.whole ? 1 : 0; } given[s.name] = to; }
    const r = st.pixel.run(given, count), on = [...Array(count).keys()].filter((i) => r.kept[i] > 0.5); expect(on.length).toBeGreaterThan(80); expect(on.length).toBeLessThan(count * 0.5);
    for (const i of on) { const s = [0, 1, 2].map((c) => r.toldLight[i * 4 + c]); expect(s[0]).toBeGreaterThan(5); expect(s[0]).toBeGreaterThan(s[2]); expect([...r.toldSoft.subarray(i * 4, i * 4 + 3)]).toEqual([0, 0, 0]); expect(Math.abs(r.toldWay[i * 4])).toBeLessThan(4); expect(r.toldWay[i * 4] !== 0 || r.toldWay[i * 4 + 1] !== 0).toBe(true); }
  }, 60000);
});

describe("what fire on a body costs, and whom it lights", () => {
  it("is one draw a look, twelve fires at most, and only the Real look has a past", () => {
    const f = hearth({}, ["pixel", "voxel", "toon", "real"]), crowd: Who = Array.from({ length: 15 }, (_, i) => [20 + i, i - 7, 0, 0]);
    expect(f.root.children.map((o) => o.name)).toEqual(["fire-pixel", "fire-voxel", "fire-toon", "fire-real"]);
    for (const [style, corners] of [["pixel", 24], ["voxel", 18], ["toon", 18], ["real", 6]] as const) {
      f.step(1, crowd, style); const { geometry, visible } = f.mesh(style); expect([style, visible, geometry.instanceCount, geometry.index!.count]).toEqual([style, true, 12, corners]);
      expect([style, Object.keys(geometry.attributes).sort()]).toEqual([style, style === "real" ? ["fire", "normal", "past", "position", "wind"] : ["card", "fire", "normal", "position"]]); expect([style, f.looks.get(style)!.actor.was !== undefined]).toEqual([style, style === "real"]);
      f.step(1.01, [], style); expect(f.mesh(style).visible).toBe(false);
    }
  });
  it("lights the ground around two of them by night, not at noon and not in other looks", () => {
    const show = vi.fn(), f = hearth({ carriedLamps: { show } as never }, ["voxel", "real"]), who: Who = [[3, 0, 0, 0], [8, 2, 0, 0], [21, 4, 0, 0]], asked = (exposure: number, as: StyleId): unknown[] => { burning.value = flameAt(exposure); f.step(1, who, as); show.mockClear(); f.step(1.01, who, as); return show.mock.calls.map(([id, item, at]) => [id, item, at.place]); };
    expect(asked(NIGHT, "real")).toEqual([[22, "torch", [0, 0.5, 0]], [42, "torch", [2, 0.5, 0]]]); expect(asked(NOON, "real")).toEqual([]); expect(asked(NIGHT, "voxel")).toEqual([]);
    f.blaze.detach("real"); expect(asked(NIGHT, "voxel")).toEqual([]);
  });
});
