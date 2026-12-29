/** The flame of a torch in the hand, in the Real look: gas in a case that the shader blows up from the solid tongues of the model. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { ITEMS } from "../../src/content/items";
import { itemModel } from "../../src/actors/items";
import { makeMesh } from "../../src/actors/mesh/make";
import { toGeometry } from "../../src/actors/draw/crowd";
import { HEART, TONGUE, actorNodes } from "../../src/actors/draw/nodes";
import { actorMaterial } from "../../src/actors/draw/materials";
import { HEADER, PosePalette } from "../../src/actors/draw/palette";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { objectMaterial } from "../../src/render/styles/real/objects";
import { shaderText } from "../render/shader-text";
import { burning, turn } from "../../src/render/styles/real/flame";
import { positionWorld, vec4 } from "../../src/render/styles/real/tsl";
import { CAVE, NOON, cameraFor, shown, type V3, type View } from "../render/fire-rig";
import { Stages, type Numbers } from "../render/stage-run";

const hex = (c: readonly number[]): string => `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`, ZOOM = 0.368, FOOT = 0.287;
/** The haft leans by `lean` toward +X, with the grip at `at`. */
const poseOf = (lean: number, at: V3): number[] => { const c = Math.cos(lean) * ZOOM, s = Math.sin(lean) * ZOOM; return [c, s, 0, at[0], -s, c, 0, at[1], 0, 0, ZOOM, at[2]]; };

/** The shaders of a torch before a camera, and what its corners hand on. `phase` is the number that tells one thing in play from the next. */
type Nodes = ReturnType<typeof actorNodes>;
function stand(lean: number, camera: THREE.PerspectiveCamera | THREE.OrthographicCamera, time: number, phase = 0, shows: (n: Nodes) => unknown = (n) => vec4(n.gas.xyz, n.clear), casts = false) {
  const palette = new PosePalette(4), frame = new FrameUniforms(), mesh = makeMesh("item:torch", "real", 0).solid, g = toGeometry(mesh, new Float32Array([0])), grip: V3 = [0, 0, 0];
  // A graphics card turns packed whole numbers into 0 to 1 by itself. The runner hands them on as they are, so that is done here.
  for (const [name, a] of Object.entries(g.attributes) as [string, THREE.BufferAttribute][]) if (a.normalized) { const most = a.array instanceof Uint8Array ? 255 : a.array instanceof Int16Array ? 32767 : 0; if (!most) throw new Error(`${name} is packed in a way not known here`); g.setAttribute(name, new THREE.BufferAttribute(Float32Array.from(a.array as ArrayLike<number>, (x) => x / most), a.itemSize)); }
  (g as THREE.InstancedBufferGeometry).instanceCount = 1; palette.begin(); palette.take(1); palette.header(0, { tint: 0, hurt: 0, cell: 1, flutter: 0.01, light: new THREE.Vector4(0, 0, 0, 0), dye: [1, 1, 1], glow: 1, stand: 0, phase, lamp: new THREE.Vector4() }); palette.skin(0, 1, { m: new Float32Array(12), ready: false }, (out, from) => { out.set(poseOf(lean, grip), from); }); palette.data[(HEADER - 2) * 4 + 3] = ZOOM; palette.end();
  (frame.nodes.time as unknown as { value: number }).value = time;
  const n = actorNodes("real", "solid", palette, frame.nodes as never), m = new THREE.MeshBasicNodeMaterial({ transparent: true }); m.positionNode = n.position; m.colorNode = shows(n) as never; if (casts) Object.assign(m, { isShadowPassMaterial: true });
  const st = new Stages(m, g, camera as THREE.PerspectiveCamera), v = Object.fromEntries(Object.entries(st.vertex.geometry(g, 1)).map(([k, a]) => [k, a.slice()])); palette.dispose(); return { mesh, st, v, clock: frame.nodes.time as unknown as { value: number } };
}
/** Draws the torch alone. The runner of the shaders has no triangles, so they are laid out here: the nearest at each pixel is asked for its light and whether the game leaves it out. */
function draw(lean: number, view: View, time: number, phase = 0, shows?: (n: Nodes) => unknown) {
  const { w = 320, h = 240 } = view, camera = cameraFor(view), { mesh, st, v, clock } = stand(lean, camera, time, phase, shows), depth = new Float32Array(w * h).fill(1e9), hit = new Int32Array(w * h).fill(-1), share = new Float32Array(w * h * 3);
  for (let t = 0; t < mesh.index.length; t += 3) {
    const id = [0, 1, 2].map((k) => mesh.index[t + k]), p = id.map((i) => { const q = v.clip[i * 4 + 3]; return [(v.clip[i * 4] / q * 0.5 + 0.5) * w, (0.5 - v.clip[i * 4 + 1] / q * 0.5) * h, q]; }), area = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[2][0] - p[0][0]) * (p[1][1] - p[0][1]); if (!(area < -1e-6)) continue;
    for (let y = Math.max(0, Math.floor(Math.min(...p.map((q) => q[1])))); y <= Math.min(h - 1, Math.max(...p.map((q) => q[1]))); y++) for (let x = Math.max(0, Math.floor(Math.min(...p.map((q) => q[0])))); x <= Math.min(w - 1, Math.max(...p.map((q) => q[0]))); x++) {
      const e = [0, 1, 2].map((k) => { const a = p[(k + 1) % 3], b = p[(k + 2) % 3]; return ((b[0] - a[0]) * (y + 0.5 - a[1]) - (b[1] - a[1]) * (x + 0.5 - a[0])) / area; }); if (Math.min(...e) < 0) continue;
      const c = e.map((s, k) => s / p[k][2]), z = 1 / (c[0] + c[1] + c[2]), i = y * w + x; if (z < depth[i]) { depth[i] = z; hit[i] = t; c.forEach((s, k) => { share[i * 3 + k] = s * z; }); }
    }
  }
  const seen = [...hit.keys()].filter((i) => hit[i] >= 0), given: Record<string, Numbers> = {};
  for (const s of st.pixel.inputs) { const out = new (s.whole ? Uint32Array : Float32Array)(seen.length * s.size), from = v[s.name]; seen.forEach((i, j) => { for (let c = 0; c < s.size; c++) out[j * s.size + c] = from ? [0, 1, 2].reduce((a, k) => a + share[i * 3 + k] * from[mesh.index[hit[i] + k] * s.size + c], 0) : s.size === 4 ? [i % w, Math.floor(i / w), 0.5, 1][c] : s.whole ? 1 : 0; }); given[s.name] = out; }
  const { color } = st.pixel.run(given, seen.length), rgb = new Float32Array(w * h * 3), kept = new Set<number>(), gas = new Set<number>(), rest = given.vActorRest;
  seen.forEach((i, j) => { if (rest[j * 4 + 3] < -0.5) gas.add(i); if (color[j * 4 + 3] < 0.5) return; kept.add(i); for (let c = 0; c < 3; c++) rgb[i * 3 + c] = color[j * 4 + c]; });
  const place = (i: number): V3 => { const q = new THREE.Vector4().fromArray(v.clip, i * 4).applyMatrix4(camera.projectionMatrixInverse).applyMatrix4(camera.matrixWorld); return [q.x / q.w, q.y / q.w, q.z / q.w]; };
  const corners = Array.from({ length: mesh.position.length / 3 }, (_, i) => i).filter((i) => v.vActorRest[i * 4 + 3] < -0.5).map(place);
  /** The same torch at another time and in another picture: four numbers for each pixel of its gas, which come in the order of `gas`. */
  const again = (at: number, picture: number): Float32Array[] => { clock.value = at; turn.value = picture; const c = st.pixel.run(given, seen.length).color; return seen.flatMap((_, j) => (rest[j * 4 + 3] < -0.5 ? [c.slice(j * 4, j * 4 + 4)] : [])); };
  return { w, h, rgb, kept, gas, corners, again, text: st.pixel.text };
}
/** From the grip along the leaning haft to the foot of the flame. */
const footAt = (lean: number): V3 => [Math.sin(lean) * FOOT * ZOOM, Math.cos(lean) * FOOT * ZOOM, 0];
const viewOf = (lean: number): View => { const f = footAt(lean); return { eye: [f[0] + 0.05, f[1] + 0.08, 0.34], at: [f[0], f[1] + 0.035, 0], fov: 40, w: 160, h: 160 }; };

describe("the flame of a torch in the hand", () => {
  it("is told from all other things by its paint", () => {
    const paints = (key: string): unknown[] => itemModel(key).sculpt.groups.map((o) => o.color);
    expect(paints("torch")).toEqual(expect.arrayContaining([hex(TONGUE), hex(HEART)]));
    for (const { key } of ITEMS) if (key !== "torch") for (const c of paints(key)) expect([hex(TONGUE), hex(HEART)], key).not.toContain(c);
    const { paint } = makeMesh("item:torch", "real", 0).solid; let tongue = 0; for (let i = 0; i < paint.length; i += 4) if (TONGUE.every((c, k) => paint[i + k] === c) && paint[i + 3] === 255) tongue++; expect(tongue).toBeGreaterThan(40);
  });
  it("goes up however the haft is held", () => {
    for (const lean of [0, 0.5, 1]) {
      const { corners } = draw(lean, viewOf(lean), 2), f = footAt(lean), top = corners.reduce((a, b) => (b[1] > a[1] ? b : a)), up = top[1] - f[1], off = Math.hypot(top[0] - f[0], top[2] - f[2]);
      expect(up, `lean ${lean}`).toBeGreaterThan(0.08); expect(up).toBeLessThan(0.13); expect(Math.atan2(off, up), `lean ${lean}`).toBeLessThan(0.3);
    }
  });
  it("is orange gas with a golden heart, fits in its case and is no solid thing", () => {
    burning.value = 1; const p = draw(0.35, viewOf(0.35), 2); const all = [...p.kept].filter((i) => p.gas.has(i)).map(shown(p.rgb, CAVE * 2));
    expect(p.rgb.every((v) => Number.isFinite(v) && v >= 0)).toBe(true); expect(all.length).toBeGreaterThan(150);
    // Many pixels of the case are left out, for gas is thin at its edges.
    expect(all.length / p.gas.size).toBeLessThan(0.75);
    const red = all.map((c) => c[0]).sort((a, b) => a - b), blue = all.map((c) => c[2]).sort((a, b) => a - b); expect(red[red.length >> 1]).toBeGreaterThan(0.5); expect(blue[Math.floor(blue.length * 0.98)]).toBeLessThan(0.45);
    // Where the case ends on the screen there is no gas any more.
    let rim = 0, cut = 0; for (const i of p.gas) if ([1, -1, p.w, -p.w].some((d) => !p.gas.has(i + d))) { rim++; if (p.kept.has(i) && p.rgb[i * 3] > 0.3) cut++; } expect(cut / rim).toBeLessThan(0.12);
  });
  it("throws no shadow: before the camera of a shadow map its case is nothing", () => {
    const sun = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10); sun.coordinateSystem = THREE.WebGPUCoordinateSystem; sun.updateProjectionMatrix(); sun.position.set(2, 3, 1); sun.lookAt(0, 0, 0); sun.updateMatrixWorld(true);
    const { v } = stand(0.35, sun, 2), corners = [...Array(v.clip.length / 4).keys()].filter((i) => v.vActorRest[i * 4 + 3] < -0.5), first = corners[0]; expect(corners.length).toBeGreaterThan(40);
    for (const i of corners) for (let k = 0; k < 3; k++) expect(v.clip[i * 4 + k]).toBeCloseTo(v.clip[first * 4 + k], 5);
  });
  it("throws none by the light of a lamp either, whose map has a camera like that of an eye", () => {
    const wide = (casts: boolean): number => { const { v } = stand(0.35, cameraFor(viewOf(0.35)), 2, 0, undefined, casts), corners = [...Array(v.clip.length / 4).keys()].filter((i) => v.vActorRest[i * 4 + 3] < -0.5), at = (k: number): number[] => corners.map((i) => v.clip[i * 4 + k]); expect(corners.length).toBeGreaterThan(40); return Math.max(...[0, 1, 2].map((k) => Math.max(...at(k)) - Math.min(...at(k)))); };
    expect(wide(true)).toBeLessThan(1e-5); expect(wide(false)).toBeGreaterThan(0.05);
  });
  it("is grain that changes from picture to picture only where pictures are averaged, and has a clean edge where they are not", () => {
    /** Share of the pixels drawn that stand alone, and of those that two pictures of the same moment do not share. */
    const loose = (p: ReturnType<typeof draw>): number => { const all = [...p.kept].filter((i) => p.gas.has(i)); return all.filter((i) => [1, -1, p.w, -p.w].filter((d) => p.kept.has(i + d)).length < 2).length / all.length; }, other = (a: ReturnType<typeof draw>, b: ReturnType<typeof draw>): number => [...a.kept].filter((i) => !b.kept.has(i)).length;
    const at = (n: number): ReturnType<typeof draw> => { turn.value = n; try { return draw(0.35, viewOf(0.35), 2); } finally { turn.value = -1; } };
    const still = at(-1), averaged = [at(4), at(5)];
    expect(other(still, at(-1))).toBe(0); expect(other(averaged[0], averaged[1])).toBeGreaterThan(50); expect(loose(still)).toBeLessThan(0.06); expect([...still.kept].filter((i) => still.gas.has(i)).length).toBeGreaterThan(150);
  });
  it("leaves no pixel to chance: over many pictures each is drawn in a fifth of them at least, or never", () => {
    for (const bright of [1.2, 19]) {
      burning.value = bright; try {
        const p = draw(0.35, viewOf(0.35), 2), times = new Int32Array(p.gas.size); for (let n = 0; n < 34; n++) p.again(2, n).forEach((c, i) => { if (c[3] > 0.5) times[i]++; });
        const now = [...times].filter((n) => n > 0), often = now.filter((n) => n / 34 >= 0.2).length, half = now.filter((n) => n < 34).length; expect(now.length).toBeGreaterThan(300); expect((times.length - now.length + often) / times.length, `burning ${bright}`).toBeGreaterThan(0.98);
        // It is gas all the same: many of its pixels let one see through.
        expect(half / now.length).toBeGreaterThan(0.15);
      } finally { turn.value = -1; burning.value = 1; }
    }
  });
  it("tells steadying that its gas was lower a picture ago, the more the higher it is, and that the hand stood still", () => {
    const f = footAt(0.35), p = draw(0.35, viewOf(0.35), 2, 0, (n) => vec4(positionWorld.y.sub(n.was!.y), positionWorld.x.sub(n.was!.x), n.clear, positionWorld.y)); try {
      p.again(2, 1); const all = p.again(2 + 1 / 60, 2).filter((c) => c[2] > 0.5), sunk = (from: number, to: number): number => { const some = all.filter((c) => c[3] - f[1] > from && c[3] - f[1] < to); expect(some.length).toBeGreaterThan(20); return some.reduce((a, c) => a + c[0], 0) / some.length; };
      for (const c of all) expect(Math.abs(c[1])).toBeLessThan(1e-4); const low = sunk(0.005, 0.03), high = sunk(0.05, 0.09); expect(low).toBeGreaterThan(1e-4); expect(high).toBeGreaterThan(low * 1.2); expect(high).toBeLessThan(0.002);
      // The clock stands in a pause, and so does the gas.
      for (const c of p.again(2 + 1 / 60, 3)) expect(Math.abs(c[0])).toBeLessThan(1e-4);
    } finally { turn.value = -1; }
  });
  it("is never cut by its case, however it bends", () => {
    let rim = 0, cut = 0; const p = draw(0.2, viewOf(0.2), 2), order = [...p.gas]; for (let n = 0; n < 24; n++) { const now = p.again(2 + n * 0.37, -1); order.forEach((i, j) => { if (![1, -1, p.w, -p.w].some((d) => !p.gas.has(i + d))) return; rim++; if (now[j][3] > 0.5) cut++; }); } expect(rim).toBeGreaterThan(2000); expect(cut / rim).toBeLessThan(0.02);
  });
  it("has one case around it and not three, so that no pixel walks through it more than once", () => {
    const { corners } = draw(0, viewOf(0), 2), f = footAt(0), out = corners.filter((c) => Math.hypot(c[0] - f[0], c[1] - f[1], c[2] - f[2]) > 1e-4), rings = new Set(out.map((c) => Math.round((c[1] - f[1]) * 2000))); expect(rings.size).toBe(4); expect(out.length).toBeLessThan(corners.length * 0.7);
  });
  it("asks for slopes before it branches, for a graphics card has none behind that", () => {
    // The runner has written `0.0 * (` where the card is asked for one.
    const { text } = draw(0.35, viewOf(0.35), 2), main = text.slice(text.indexOf("fn main(")); let depth = 0, slopes = 0; for (let i = 0; i < main.length; i++) { if (main[i] === "{") depth++; else if (main[i] === "}") depth--; else if (main.startsWith("0.0 * (", i)) { slopes++; expect(depth, main.slice(Math.max(0, i - 80), i + 60)).toBe(1); } } expect(slopes).toBeGreaterThan(1);
  });
  it("does so in the whole material of the game as well", () => {
    const nodes = new FrameUniforms().nodes, palette = new PosePalette(4), m = actorMaterial({ objectMaterial: (o) => objectMaterial(o, nodes as never) }, actorNodes("real", "solid", palette, nodes as never)) as THREE.MeshStandardNodeMaterial; m.lights = false; m.mrtNode = null as never;
    const { fragment } = shaderText(m, false, toGeometry(makeMesh("item:torch", "real", 0).solid, new Float32Array([0]))), main = fragment.slice(fragment.indexOf("fn main(")); let depth = 0, slopes = 0; palette.dispose();
    for (let i = 0; i < main.length; i++) { if (main[i] === "{") depth++; else if (main[i] === "}") depth--; else if (/^(dpdx|dpdy|fwidth)\(/.test(main.slice(i, i + 7))) { slopes++; expect(depth, main.slice(Math.max(0, i - 100), i + 60)).toBe(1); } } expect(slopes).toBeGreaterThan(10);
  });
  it("is not the flame of the next torch", () => {
    const red = (p: ReturnType<typeof draw>): number[] => Array.from({ length: p.w * p.h }, (_, i) => p.rgb[i * 3]), a = red(draw(0.35, viewOf(0.35), 2, 0.1)), b = red(draw(0.35, viewOf(0.35), 2, 7.6)); let d = 0, s = 0; a.forEach((v, i) => { d += Math.abs(v - b[i]); s += v + b[i]; }); expect(d / s).toBeGreaterThan(0.15);
  });
  it("is as bright at noon as the camera asks for, and never still", () => {
    burning.value = 19; const p = draw(0.35, viewOf(0.35), 2), q = draw(0.35, viewOf(0.35), 2.2); burning.value = 1;
    const red = [...p.kept].filter((i) => p.gas.has(i)).map(shown(p.rgb, NOON)).map((c) => c[0]).sort((a, b) => a - b); expect(red[red.length >> 1]).toBeGreaterThan(0.45);
    // Two pictures a fifth of a second apart, without any grain: what differs is the flame itself.
    let d = 0, s = 0; for (let i = 0; i < p.rgb.length; i += 3) { d += Math.abs(p.rgb[i] - q.rgb[i]); s += p.rgb[i] + q.rgb[i]; } expect(d / s).toBeGreaterThan(0.1);
  });
});
