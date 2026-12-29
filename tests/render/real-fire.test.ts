/** Fire of the Real look as a body in space: what an eye sees of it by day and in the dark, from all sides and from one moment to the next. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { BLOCK } from "../../src/content/blocks";
import { makeState } from "../../src/contract";
import { lampAt, type Lamp } from "../../src/render/core/camps";
import { burning, flame, postAt, sieve, turn } from "../../src/render/styles/real/flame";
import { Fires, burningFor } from "../../src/render/styles/real/ground/fires";
import { float, uniform, vec2, vec4 } from "../../src/render/styles/real/tsl";
import { View } from "../../src/render/styles/real/view";
import { modelOf } from "../../src/world/shapes";
import { V_WALL } from "../../src/world/variants";
import { CAVE, NIGHT, NOON, ask, cameraFor, luma, rays, shown, type Picture, type V3, type View as Look } from "./fire-rig";
import { shaderText } from "./shader-text";
import { readUnset } from "./shader-unset";
import { Stages, type Numbers } from "./stage-run";

const TORCH = [0.085, 0.42] as const, SKY: V3 = [7, 9, 13], DARK: V3 = [0.02, 0.015, 0.01];
/** One flame before an even background. `through` keeps what comes through it from behind. */
function burn(view: Look, size: readonly [number, number], time: number, own: number, behind: V3, bright = 1): Picture & { through: Float32Array } {
  const { w = 320, h = 240 } = view, way = rays(view), n = w * h, out = ask(n, [way], (d) => flame(vec4(...view.eye, 0).xyz, d.xyz, vec2(...size), float(99), float(time), float(own), float(0.5), float(20))), rgb = new Float32Array(n * 3), through = new Float32Array(n);
  for (let i = 0; i < n; i++) { through[i] = out[i * 4 + 3]; for (let k = 0; k < 3; k++) rgb[i * 3 + k] = out[i * 4 + k] * bright + behind[k] * out[i * 4 + 3]; }
  return { w, h, rgb, through };
}
const front: Look = { eye: [0, 0.25, 0.8], at: [0, 0.22, 0], fov: 50, w: 60, h: 80 };
/** Shown colour of all places where the flame covers more than a tenth of what is behind it. */
const lit = (p: ReturnType<typeof burn>, exposure: number): [number, number, number][] => {
  const seen = shown(p.rgb, exposure);
  return [...p.through].flatMap((v, i) => (v < 0.9 ? [seen(i)] : []));
};
/** The value of one channel that a share `q` of all places stays below. */
const share = (all: [number, number, number][], q: number, k: number): number => all.map((c) => c[k]).sort((a, b) => a - b)[Math.floor(q * (all.length - 1))];
/** How far two pictures are apart, 0 for the same and 1 for nothing in common. */
const apart = (a: Picture, b: Picture): number => { let d = 0, s = 0; for (let i = 0; i < a.rgb.length; i += 3) { d += Math.abs(luma(a.rgb, i) - luma(b.rgb, i)); s += luma(a.rgb, i) + luma(b.rgb, i); } return d / s; };

describe("a flame", () => {
  it("has deep red edges and a golden heart in the dark, and is nowhere white", () => {
    const p = burn(front, TORCH, 3, 0.3, DARK), all = lit(p, CAVE * 2);
    expect(p.rgb.every(Number.isFinite)).toBe(true); expect(all.length).toBeGreaterThan(300);
    expect(share(all, 0.1, 0)).toBeLessThan(0.3); expect(share(all, 0.1, 1)).toBeLessThan(0.08);
    expect(share(all, 0.5, 0)).toBeGreaterThan(0.6); expect(share(all, 0.5, 0)).toBeLessThan(0.9); expect(share(all, 0.5, 1)).toBeLessThan(0.4);
    expect(share(all, 0.9, 1)).toBeGreaterThan(0.5); expect(share(all, 1, 2)).toBeLessThan(0.4);
  });
  it("stands out before a blue sky at noon once it is as bright as the film asks for", () => {
    const sky = shown(SKY, NOON)(0), at = (bright: number): [number, number, number][] => lit(burn(front, TORCH, 3, 0.3, SKY, bright), NOON), all = at(20);
    expect(share(all, 0.5, 0) - sky[0]).toBeGreaterThan(0.35); expect(share(all, 0.5, 0) - share(all, 0.5, 2)).toBeGreaterThan(0.35);
    // With the light it has at night it would be a dark smudge up there.
    expect(share(at(1), 0.5, 0)).toBeLessThan(sky[0]);
  });
  it("moves from one moment to the next and never jumps", () => {
    const at = (t: number): Picture => burn(front, TORCH, 3 + t, 0.3, DARK), now = at(0), frame = apart(now, at(1 / 60)), later = apart(now, at(0.25));
    expect(frame).toBeGreaterThan(0.01); expect(frame).toBeLessThan(0.25); expect(later).toBeGreaterThan(frame * 1.5);
  });
  it("is as bright with the few steps it gets far off as with the many it gets close by", () => {
    const way = rays(front), n = way.length / 4, light = (steps: number): number => { let all = 0; for (const jump of [0.1, 0.3, 0.5, 0.7, 0.9]) { const out = ask(n, [way], (d) => flame(vec4(...front.eye, 0).xyz, d.xyz, vec2(...TORCH), float(99), float(3), float(0.3), float(jump), float(steps))); for (let i = 0; i < n; i++) all += luma(out, i * 4); } return all; };
    const many = light(40); expect(light(18) / many).toBeGreaterThan(0.85); expect(light(18) / many).toBeLessThan(1.15); expect(light(7) / many).toBeGreaterThan(0.7); expect(light(7) / many).toBeLessThan(1.3);
  });
  it("is hidden where the head of its torch stands before it, and nowhere else", () => {
    // Four lines of sight from 0.8 metres off: at the middle of the head, over its top, past its side, and down on it from above.
    const from = Float32Array.from([0, 0.03, 0.8, 0, 0, 0.2, 0.8, 0, 0.2, 0.03, 0.8, 0, 0, 0.8, 0.001, 0]), dir = Float32Array.from([0, 0, -1, 0, 0, 0, -1, 0, 0, 0, -1, 0, 0, -1, 0, 0]), out = ask(4, [from, dir], (f, d) => vec4(postAt(f.xyz, d.xyz, float(0.061), float(0.073)), 0, 0, 0));
    expect(out[0]).toBeCloseTo(0.8 - 0.061, 3); expect(out[4]).toBe(99); expect(out[8]).toBe(99); expect(out[12]).toBeCloseTo(0.8 - 0.073, 3);
  });
  it("is thinned out so that the averaging of the pictures finds gas in every one of them, and gets its due over a few", () => {
    const n = 40, at = Float32Array.from({ length: n * n * 4 }, (_, i) => [(i >> 2) % n + 700.5, Math.floor((i >> 2) / n) + 300.5, 0, 0][i & 3]), cover = 0.22, sum = new Float32Array(n * n);
    try {
      for (let k = 0; k < 32; k++) {
        turn.value = k; const drawn = ask(n * n, [at], (p) => vec4(sieve(p.xy), 0, 0, 0)).filter((_, i) => i % 4 === 0).map((v) => (cover > v ? 1 : 0)); drawn.forEach((v, i) => { sum[i] += v / 32; });
        for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) { const i = y * n + x; expect(drawn[i] + drawn[i - n - 1] + drawn[i - n + 1] + drawn[i + n - 1] + drawn[i + n + 1], `picture ${k}, ${x} ${y}`).toBeGreaterThan(0); }
      }
    } finally { turn.value = -1; }
    for (const s of sum) expect(Math.abs(s - cover)).toBeLessThan(0.07);
  });
  it("is another shape from another side, and leaves the air around it alone", () => {
    const p = burn(front, TORCH, 3, 0.3, DARK);
    expect(apart(p, burn({ ...front, eye: [0.8, 0.25, 0] }, TORCH, 3, 0.3, DARK))).toBeGreaterThan(0.15);
    for (let y = 0; y < p.h; y++) for (const x of [0, p.w - 1]) expect(p.through[y * p.w + x]).toBe(1);
  });
});

/** The fires of the land as the graphics card gets them. The card of a flame is flat, so what its corners hand on is even across it and can be asked for at any pixel. */
function draw(lamps: Lamp[], view: Look, time: number, wall?: number): { through: Float32Array; rgb: Float32Array; cards: number; missed: number } {
  const clock = uniform(time), { w = 320, h = 240 } = view, camera = cameraFor(view), eyes = new View(); eyes.update(camera, w, h, false);
  // `wall`: something flat and solid across the whole view, so many metres ahead, in the depth that a graphics card would have kept of it.
  const { near, far } = camera, depth = new THREE.DataTexture(new Float32Array(4).fill(wall ? (far - (near * far) / wall) / (far - near) : 0), 1, 1, THREE.RGBAFormat, THREE.FloatType);
  const fires = new Fires({ time: clock }, wall ? { depth, view: eyes, webgpu: true } : undefined); fires.update(lamps, 1, { x: view.eye[0], z: view.eye[2] });
  // The runner reads the colour of a surface. The fire writes its pixels itself, so both of its graphs are lent to a plain material.
  const own = fires.mesh.material as THREE.NodeMaterial, plain = new THREE.MeshBasicNodeMaterial({ transparent: true }); plain.positionNode = own.positionNode; plain.colorNode = own.fragmentNode as THREE.MeshBasicNodeMaterial["colorNode"];
  const g = fires.mesh.geometry as THREE.InstancedBufferGeometry, st = new Stages(plain, g, camera), v = Object.fromEntries(Object.entries(st.vertex.geometry(g)).map(([k, a]) => [k, a.slice()])), size = g.getAttribute("size").array, way = rays(view);
  const rgb = new Float32Array(w * h * 3), through = new Float32Array(w * h).fill(1), back = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert(), eye = new THREE.Vector3(...view.eye); let cards = 0, missed = 0;
  const corner = (i: number): THREE.Vector3 => { const c = new THREE.Vector4().fromArray(v.clip, i * 4).applyMatrix4(back); return new THREE.Vector3(c.x, c.y, c.z).divideScalar(c.w); };
  for (let k = 0; k < g.instanceCount; k++) {
    if (size[k * 4 + 3] > 0) continue;
    const a = corner(k * 4), x = corner(k * 4 + 1).sub(a), y = corner(k * 4 + 2).sub(a), n = x.clone().cross(y), hits: number[] = [], us: number[] = [], vs: number[] = []; cards++;
    for (let i = 0; i < w * h; i++) { const d = new THREE.Vector3().fromArray(way, i * 4), t = a.clone().sub(eye).dot(n) / d.dot(n), p = eye.clone().addScaledVector(d, t).sub(a), u = p.dot(x) / x.lengthSq(), q = p.dot(y) / y.lengthSq(); if (t > 0 && u >= 0 && u <= 1 && q >= 0 && q <= 1) { hits.push(i); us.push(u); vs.push(q); } }
    if (!hits.length) continue;
    const given: Record<string, Numbers> = {};
    for (const s of st.pixel.inputs) { const from = v[s.name], out = new (s.whole ? Uint32Array : Float32Array)(hits.length * s.size); if (from) hits.forEach((_, j) => { for (let c = 0; c < s.size; c++) { const at = (m: number): number => from[(k * 4 + m) * s.size + c]; out[j * s.size + c] = at(0) + (at(1) - at(0)) * us[j] + (at(2) - at(0)) * vs[j]; } }); else if (s.size === 4) hits.forEach((i, j) => { out[j * 4] = i % w; out[j * 4 + 1] = Math.floor(i / w); }); given[s.name] = out; }
    const { color, kept } = st.pixel.run(given, hits.length);
    hits.forEach((i, j) => { if (!kept[j]) return; for (let c = 0; c < 3; c++) rgb[i * 3 + c] = color[j * 4 + c] + rgb[i * 3 + c] * (1 - color[j * 4 + 3]); through[i] *= 1 - color[j * 4 + 3]; if (color[j * 4 + 3] > 0.05 && (us[j] < 0.01 || us[j] > 0.99 || vs[j] < 0.01 || vs[j] > 0.99)) missed++; });
  }
  fires.dispose(); return { rgb, through, cards, missed };
}
const lampOf = (key: string, variant = 0): Lamp => lampAt(0, 0, 0, makeState(BLOCK[key], variant))!;

describe("the fires of the land", () => {
  it("are as bright as the camera asks for, by day, by night and below the ground", () => {
    expect(burningFor(NOON, 1)).toBeGreaterThan(15); expect(burningFor(NOON, 1)).toBeLessThan(24);
    expect(burningFor(NIGHT, 1)).toBeLessThan(1.6); expect(burningFor(1.06, 1)).toBeGreaterThan(0.6);
    // Under the ground it is dark at noon too.
    expect(burningFor(NOON, 0)).toBeCloseTo(burningFor(1.06, 0), 5); expect(burningFor(NOON, 0)).toBeLessThan(1.6);
    // In a room with windows the camera opens up to 3.4 times as far as outside. A flame there is neither bleached nor a ghost, whether it does so or stays halfway.
    for (const openness of [0.13, 0.2, 0.3]) for (const opened of [1.5, 3.4]) { const at = burningFor(NOON, openness) * NOON * opened; expect(at, `${openness} ${opened}`).toBeGreaterThan(0.35); expect(at, `${openness} ${opened}`).toBeLessThan(1.3); }
    for (const open of [NOON, 0.2, NIGHT]) { let last = 0; for (let o = 0; o <= 1; o += 0.02) { const b = burningFor(open, o); expect(b, `${open} ${o}`).toBeGreaterThanOrEqual(last * (open < 0.65 ? 0.999 : 0)); last = b; } }
  });
  it("end where something solid stands in them, once they are told the depth of the land", () => {
    // A campfire two metres ahead. What stands behind it hides nothing, what stands before it hides all, and what stands in its middle hides a part.
    const view: Look = { eye: [0.5, 0.64, 2.5], at: [0.5, 0.64, 0.5], fov: 50, w: 60, h: 60 }, gas = (wall?: number): number => draw([lampOf("campfire")], view, 5, wall).through.reduce((n, t) => n + 1 - t, 0), all = gas();
    // (a hearth burns clear: about two thirds of what is behind it come through, so it covers less than half of what four stacked cards did.)
    expect(all).toBeGreaterThan(35); expect(gas(50) / all).toBeCloseTo(1, 3); expect(gas(1.2)).toBe(0); expect(gas(2) / all).toBeGreaterThan(0.3); expect(gas(2) / all).toBeLessThan(0.95);
  });
  it("updates every flame with the camera, including frame zero when averaging wraps", () => {
    const fires = new Fires({ time: uniform(0) });
    try {
      for (const [frame, open] of [[-1, 1], [63, 0], [0, 1], [0, 0], [-1, 0]]) {
        fires.setLight(NOON, open, frame);
        expect([burning.value, turn.value]).toEqual([burningFor(NOON, open), frame]);
      }
    } finally { burning.value = 1; turn.value = -1; fires.dispose(); }
  });
  it("can be written for both kinds of graphics card, with and without the depth of the land", () => {
    for (const webgl of [false, true]) for (const deep of [false, true]) {
      // (three asks a live card about a depth picture when it writes WGSL. There is none here, so there it gets a plain one.)
      const depth = webgl ? new THREE.DepthTexture(4, 4) : new THREE.Texture(), fires = new Fires({ time: uniform(0) }, deep ? { depth, view: new View(), webgpu: !webgl } : undefined), t = shaderText(fires.mesh.material as THREE.Material, webgl, fires.mesh.geometry), name = `${webgl ? "GLSL" : "WGSL"} ${deep}`;
      expect(readUnset(t.vertex), name).toEqual([]); expect(readUnset(t.fragment), name).toEqual([]); expect(t.reads(burning), name).toBe(true); expect(t.reads(turn), name).toBe(true); expect(/texture(Sample\w*)?\s*\(/.test(t.fragment.slice(t.fragment.lastIndexOf("main"))), name).toBe(deep); fires.dispose();
    }
  });
  it("burn on the head of a torch, on the floor and on every wall", () => {
    burning.value = 1;
    for (const variant of [0, V_WALL, V_WALL | 1, V_WALL | 2, V_WALL | 3]) {
      const state = makeState(BLOCK.torch, variant), m = modelOf(state), [x0, , z0, x1, y1, z1] = m.parts[0].map((v) => v / 16), f = variant & 3, lean = m.lean / 16, head: V3 = [(x0 + x1) / 2 + (f < 2 ? (f ? -lean : lean) : 0), y1, (z0 + z1) / 2 + (f > 1 ? (f === 3 ? -lean : lean) : 0)];
      const view: Look = { eye: [head[0], head[1] + 0.1, head[2] + 1.4], at: [head[0], head[1] + 0.1, head[2]], fov: 40, w: 60, h: 60 }, p = draw([lampOf("torch", variant)], view, 3); let x = 0, y = 0, all = 0;
      for (let i = 0; i < p.through.length; i++) { const k = 1 - p.through[i]; x += k * ((i % 60) - 29.5); y += k * (29.5 - Math.floor(i / 60)); all += k; }
      const metre = 60 / (2 * 1.4 * Math.tan((20 * Math.PI) / 180)); expect(all).toBeGreaterThan(30); expect(Math.abs(x / all / metre), `torch ${variant}`).toBeLessThan(0.05); expect(Math.abs(y / all / metre), `torch ${variant}`).toBeLessThan(0.12);
    }
  });
  it("fit on their cards from the front, from above, from below and from close by", () => {
    for (const key of ["torch", "brazier", "campfire"]) for (const eye of [[0.5, 1, 2.2], [0.6, 2.6, 0.9], [1.6, 0.1, 0.4], [0.9, 0.9, 0.9]] as V3[]) {
      const p = draw([lampOf(key)], { eye, at: [0.5, 0.75, 0.5], fov: 75, w: 120, h: 100 }, 5), from = `${key} from ${eye.join(" ")}`; expect(p.cards, "one card for all of its tongues").toBe(1); expect(p.rgb.every(Number.isFinite), from).toBe(true); expect(p.missed, from).toBe(0);
      expect(p.through.filter((t) => t < 0.8).length, from).toBeGreaterThan(15);
    }
  });
});
