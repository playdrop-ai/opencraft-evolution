/**
 * Fire on somebody who burns belongs to their body: it rises from the limbs where those are, keeps out from between the legs, shows finer folds in a finer picture, and
 * lights the skin and cloth it burns on. Real look, run on the processor by the shaders of the game. What it looks like otherwise is asked in `blaze.test.ts`.
 */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import { afterEach, describe, expect, it } from "vitest";
import { Blaze } from "../../src/actors/draw/blaze";
import { HEART } from "../../src/actors/draw/blaze-body";
import { climbAt, RISE } from "../../src/actors/draw/blaze-gas";
import { LIMBS, posed, standing } from "../../src/actors/draw/blaze-limbs";
import type { ActorLook } from "../../src/actors/draw/materials";
import { PosePalette } from "../../src/actors/draw/palette";
import { FoeLook } from "../../src/actors/people/foes";
import type { Mover } from "../../src/actors/people/motion";
import type { Stand } from "../../src/actors/people/skin";
import { blankPictures, skinNodes } from "../../src/actors/people/surface";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { burning, turn } from "../../src/render/styles/real/flame";
import { uniform, vec4, type N } from "../../src/render/styles/real/tsl";
import { cameraFor, NOON, type V3 } from "../render/fire-rig";
import { rememberNodeTypes } from "../../src/render/core/node-types";
import { Stages, type Numbers } from "../render/stage-run";

// Compile the shared limb and flame expressions with the same type cache as the browser.
rememberNodeTypes();

afterEach(() => { burning.value = 1; turn.value = -1; });
const mean = (v: readonly number[]): number => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length), IDS = [3, 8, 21, 34];

// ---- A body in a pose ------------------------------------------------------------------------------------------------
type Joints = Record<string, V3>;
const UPRIGHT: Joints = {
  hips: [0, 0.95, 0], neck: [0, 1.48, 0], head: [0, 1.55, 0], armL: [0.17, 1.42, 0], armR: [-0.17, 1.42, 0], forearmL: [0.25, 1.1, 0], forearmR: [-0.25, 1.1, 0], handL: [0.27, 0.87, 0], handR: [-0.27, 0.87, 0],
  upLegL: [0.075, 0.92, 0], upLegR: [-0.075, 0.92, 0], legL: [0.05, 0.48, 0], legR: [-0.05, 0.48, 0], footL: [0.05, 0.08, 0], footR: [-0.05, 0.08, 0],
};
/** Arms out ahead, as the walking dead hold them, and legs far apart. */
const REACHING: Joints = { ...UPRIGHT, forearmL: [0.17, 1.38, 0.25], forearmR: [-0.17, 1.38, 0.25], handL: [0.15, 1.38, 0.5], handR: [-0.15, 1.38, 0.5] };
const ASTRIDE: Joints = { ...UPRIGHT, upLegL: [0.09, 0.92, 0], upLegR: [-0.09, 0.92, 0], legL: [0.16, 0.48, 0], legR: [-0.16, 0.48, 0], footL: [0.22, 0.08, 0], footR: [-0.22, 0.08, 0] };
/** As much of a mover as says where its joints are: none of them is turned. */
function mover(joints: Joints): Mover {
  const names = Object.keys(joints), at = names.map((n) => new THREE.Vector3(...joints[n])), rest = names.map((n) => new THREE.Vector3(...UPRIGHT[n]));
  return { moves: { module: { J: Object.fromEntries(names.map((n, i) => [n, i])) } }, fk: { pos: at, rot: names.map(() => new THREE.Quaternion()) }, tilt: new THREE.Quaternion(), lift: 0, model: { level: 2, skeleton: { restPos: rest } } } as unknown as Mover;
}
const HERE: Stand = { x: 0, y: 0, z: 0, yaw: 0, zoom: 1 };

describe("the limbs that a fire is told of", () => {
  const list = (): THREE.Vector4[] => Array.from({ length: LIMBS * 2 }, () => new THREE.Vector4(7, 7, 7, 7)), four = (v: THREE.Vector4, to: readonly number[]): void => v.toArray().forEach((x, i) => expect(x).toBeCloseTo(to[i], 5));
  it("lie where the joints are, from the feet, and touch no other fire", () => {
    const out = list(); posed(out, LIMBS, mover(REACHING), { ...HERE, x: 40, y: 12, z: -9 }, 40, 12, -9, false);
    // The first row is the fire's own, and so are all of those before it.
    for (const v of out.slice(0, LIMBS + 1)) four(v, [7, 7, 7, 7]);
    // Back, shoulders and thighs: across, then up. Then the ways to where they end.
    four(out[LIMBS + 1], [0, -0.17, 0.075, -0.075]); four(out[LIMBS + 2], [0.95, 1.42, 0.92, 0.92]); four(out[LIMBS + 4], [0, 0.34, -0.025, 0.025]);
    // Forearms go ahead, and over the palm.
    expect(out[LIMBS + 9].z).toBeCloseTo(0.25, 5); expect(out[LIMBS + 12].z).toBeCloseTo(0.25 * 1.25, 5); expect(out[LIMBS + 8].w).toBeCloseTo(1.38, 5);
    expect(out[LIMBS + 13].y).toBeGreaterThan(1.5); expect(out[LIMBS + 13].w).toBe(1);
  });
  it("turn with the body, shrink with it, and say what is bare bone", () => {
    const out = list(); posed(out, 0, mover(REACHING), { ...HERE, yaw: Math.PI / 2, zoom: 0.5 }, 0, 0, 0, true);
    expect(out[10].z).toBeCloseTo(0.25 * 1.25 * 0.5, 5); expect(out[12].z).toBeCloseTo(0.02 * 1.25 * 0.5, 5); expect(out[2].x).toBeCloseTo(0.475, 5); expect(out[13].w).toBeCloseTo(2.5, 5);
    // A player's own shader shows no fire, so the gas has to come closer to them.
    posed(out, 0, mover(REACHING), HERE, 0, 0, 0, false, true); expect(out[13].w).toBe(-1);
  });
  it("are those of somebody upright until a body is there", () => { const out = list(); standing(out, 0); expect(out[2].x).toBeGreaterThan(0.8); expect(out[5].x).toBeGreaterThan(0.4); expect(out[8].x).toBeLessThan(0.6); expect(out[13].w).toBe(1); four(out[0], [7, 7, 7, 7]); });
});

// ---- The gas around it -----------------------------------------------------------------------------------------------
const N = 96, FRONT: V3 = [0, 1.1, 3], SIDE: V3 = [3, 1.1, 0];
interface Seen { on: boolean; side: number; up: number; column: number }
/** The card of one fire, asked at even places. `rows`: how many pixels high the picture is. `side` and `up`: where each looks at the upright plane through the body. */
function rig(rows = 1080) {
  const blaze = new Blaze(), root = new THREE.Group(), time = uniform(0), resolution = uniform(new THREE.Vector2((rows * 16) / 9, rows)); let look!: ActorLook;
  blaze.attach("real", { objectMaterial: (l) => { look = l as ActorLook; return new THREE.MeshBasicNodeMaterial(); } }, root, { time, resolution } as never);
  const g = (root.children[0] as THREE.Mesh).geometry as THREE.InstancedBufferGeometry, stages = new Map<V3, Stages>();
  return (eye: V3, id: number, clock: number, joints?: Joints): Seen[] => {
    time.value = clock; blaze.begin(); blaze.add(0, 0, 0, id); if (joints) blaze.pose(mover(joints), HERE, false); blaze.show("real");
    let st = stages.get(eye); if (!st) { const m = new THREE.MeshBasicNodeMaterial({ transparent: true }); m.positionNode = look.positionNode as never; m.colorNode = vec4(look.actor.shed, look.actor.clear) as never; st = new Stages(m, g, cameraFor({ eye, at: [0, 1, 0], fov: 46 })); stages.set(eye, st); }
    const v = Object.fromEntries(Object.entries(st.vertex.geometry(g)).map(([k, a]) => [k, a.slice()])), across = (from: Float32Array, size: number, c: number, i: number): number => from[c] + (from[size + c] - from[c]) * ((i % N) + 0.5) / N + (from[3 * size + c] - from[c]) * (Math.floor(i / N) + 0.5) / N, given: Record<string, Numbers> = {};
    for (const { name, size, whole } of st.pixel.inputs) { const from = v[name], to = new (whole ? Uint32Array : Float32Array)(N * N * size); for (let i = 0; i < N * N; i++) for (let c = 0; c < size; c++) to[i * size + c] = from ? across(from, size, c, i) : size === 4 ? [i % N, Math.floor(i / N), 0.5, 1][c] : whole ? 1 : 0; given[name] = to; }
    const { color } = st.pixel.run(given, N * N), far = Math.hypot(eye[0], eye[2]), ahead = [-eye[0] / far, -eye[2] / far];
    return Array.from({ length: N * N }, (_, i) => { const d = [0, 1, 2].map((c) => across(v.vFireAt, 4, c, i) - eye[c]), t = far / (d[0] * ahead[0] + d[2] * ahead[1]), x = eye[0] + d[0] * t, z = eye[2] + d[2] * t; return { on: color[i * 4 + 3] > 0.5, side: eye === SIDE ? z : x, up: eye[1] + d[1] * t, column: i % N }; });
  };
}
const share = (seen: readonly Seen[], inside: (side: number, up: number) => boolean): number => mean(seen.filter((s) => inside(s.side, s.up)).map((s) => Number(s.on)));

describe("fire goes by how the body stands", () => {
  it("burns on arms that are held out, and not in the empty air where there are none", () => {
    const see = rig(), over = (z: number, y: number): boolean => z > 0.27 && z < 0.48 && y > 1.42 && y < 1.56, out: number[] = [], down: number[] = [];
    for (const id of IDS) for (const t of [4, 5.3]) { out.push(share(see(SIDE, id, t + id, REACHING), over)); down.push(share(see(SIDE, id, t + id, UPRIGHT), over)); }
    expect(mean(out)).toBeGreaterThan(0.1); expect(mean(out)).toBeGreaterThan(mean(down) * 3);
  }, 60000);
  it("keeps to the outside of legs that stand apart", () => {
    const see = rig(), between: number[] = [], beside: number[] = [];
    for (const id of IDS) for (const t of [4, 5.3]) { const p = see(FRONT, id, t + id, ASTRIDE); between.push(share(p, (x, y) => Math.abs(x) < 0.05 && y > 0.15 && y < 0.5)); beside.push(share(p, (x, y) => Math.abs(x) > 0.23 && Math.abs(x) < 0.33 && y > 0.15 && y < 0.5)); }
    expect(mean(beside)).toBeGreaterThan(0.25); expect(mean(between)).toBeLessThan(mean(beside) * 0.4);
  }, 60000);
  it("shows finer folds where the picture is fine enough for them", () => {
    /** How often a line across the card goes in and out of the fire, for each of its places that burn. */
    const torn = (rows: number): number => { const see = rig(rows); let turns = 0, on = 0; for (const id of IDS) { const p = see(FRONT, id, 4 + id); p.forEach((s, i) => { if (s.on) on++; if (s.column && s.on !== p[i - 1].on) turns++; }); } expect(on).toBeGreaterThan(400); return turns / on; };
    expect(torn(1440)).toBeGreaterThan(torn(40) * 1.05);
  }, 60000);
  it("tells the body how far it has climbed, or 0 when there is no fire left for them", () => {
    const blaze = new Blaze(), time = uniform(0), dt = 1 / 30; blaze.attach("real", { objectMaterial: () => new THREE.MeshBasicNodeMaterial() }, new THREE.Group(), { time } as never);
    time.value = 2; blaze.begin(); const before = blaze.add(0, 0, 0, 3); time.value = 2 + dt; blaze.begin(); const now = blaze.add(0, 0, 0, 3); expect(before).toBeGreaterThanOrEqual(1); expect(now - before).toBeCloseTo(RISE * dt, 4); expect(climbAt(0)).toBe(1);
    for (let i = 1; i < 12; i++) expect(blaze.add(i, 0, 0, 40 + i)).toBeGreaterThanOrEqual(1); expect(blaze.add(20, 0, 0, 60)).toBe(0); expect(() => blaze.pose(mover(UPRIGHT), HERE, false)).not.toThrow();
  });
});

// ---- The body itself -------------------------------------------------------------------------------------------------
const nodes = new FrameUniforms().nodes, COUNT = 256, FEET: V3 = [0, -1.2, -3];
/** The runner of the shaders takes no smoothstep that falls. On a card such a one is the same as one minus the rising one. */
function rising(text: string): string {
  for (const m of [...text.matchAll(/smoothstep\( (-?[\d.]+), (-?[\d.]+), /g)].reverse()) if (Number(m[1]) > Number(m[2])) { const from = m.index + m[0].length; let to = from; for (let open = 1; open; to++) open += text[to] === "(" ? 1 : text[to] === ")" ? -1 : 0; text = `${text.slice(0, m.index)}( 1.0 - smoothstep( ${m[2]}, ${m[1]}, ${text.slice(from, to)} )${text.slice(to)}`; }
  return text;
}
/** What a strip of a zombie sends out by itself, colour by colour. Its middle is at `at`, metres from the feet; `rest` is the same place on the body at rest. `climb` is 0 when it does not burn. */
function body() {
  const corner = new THREE.BufferGeometry(); for (const [name, size, whole] of [["position", 3, false], ["normal", 4, true], ["uv", 2, true], ["color", 4, true], ["bones", 4, true], ["pull", 4, true], ["aBase", 1, false]] as const) corner.setAttribute(name, new THREE.BufferAttribute(whole ? new Uint8Array(3 * size) : new Float32Array(3 * size), size, whole));
  const one = (...v: number[]): N => { const t = new THREE.DataTexture(Uint8Array.from(v, (x) => Math.round(x * 255)), 1, 1); t.needsUpdate = true; return (TSL as unknown as Record<string, N>).texture(t); };
  const foe = new FoeLook("zombie"); foe.on.value = 1; const n = skinNodes("real", new PosePalette(), nodes, { ...blankPictures("real"), paint: one(0.45, 0.42, 0.36, 1), surface: one(128 / 255, 128 / 255, 0.9, 1) }, null, foe), m = new THREE.MeshBasicNodeMaterial();
  m.positionNode = n.position as never; m.colorNode = vec4(n.shed, 1) as never; const st = new Stages(m, corner); (st.pixel as { text: string }).text = rising(st.pixel.text);
  return ({ at, rest = at, climb, facing = [0, 0, 1], wide = 0.3 }: { at: V3; rest?: V3; climb: number; facing?: V3; wide?: number }): number[][] => {
    const strip = (from: V3): Float32Array => Float32Array.from({ length: COUNT * 3 }, (_, i) => from[i % 3] + (i % 3 === 0 ? ((Math.floor(i / 3) + 0.5) / COUNT - 0.5) * wide : 0)), seen = strip([FEET[0] + at[0], FEET[1] + at[1], FEET[2] + at[2]]);
    const given: Record<string, readonly number[] | Float32Array> = { v_positionWorld: seen, v_positionView: seen, vActorNormal: facing, vActorLight: [1, 0, 0, 0], vActorLamp: [FEET[0], FEET[1] + HEART, FEET[2], 0], vPersonState: [0, 1, climb, 0], vPersonUv: [0.5, 0.5, 0, 0], vPersonTone: [1, 1, 1, 1], vPersonRest: Float32Array.from({ length: COUNT * 4 }, (_, i) => (i % 4 === 3 ? 1 : rest[i % 4])) };
    const { color } = st.pixel.run(Object.fromEntries(st.pixel.inputs.map(({ name, size, whole }) => { const v = given[name], a = new (whole ? Uint32Array : Float32Array)(COUNT * size); for (let i = 0; i < a.length; i++) a[i] = v ? v[i % v.length] : whole ? 1 : 0; return [name, a as Numbers]; })), COUNT);
    const out = [0, 1, 2].map((c) => Array.from({ length: COUNT }, (_, i) => color[i * 4 + c])); expect(out.flat().every((v) => Number.isFinite(v) && v >= 0)).toBe(true); return out;
  };
}

describe("a body that burns", () => {
  const look = body(), LEG: V3 = [0, 0.6, 0.06], SHIN: V3 = [0.06, 0.6, 0.06], FACE: V3 = [0, 1.62, 0.1], CLIMBS = [9, 11.3, 14.2, 17.7], noon = (): void => { burning.value = (0.8 / NOON) ** 0.92; };
  const red = (more: Partial<Parameters<typeof look>[0]>): number => mean(CLIMBS.map((climb) => mean(look({ at: LEG, rest: SHIN, climb, ...more })[0])));
  it("sends out nothing of a fire it does not have, however bright fire is just now", () => { const at = { at: LEG, rest: SHIN, climb: 0 }, before = look(at); noon(); expect(look(at)).toEqual(before); expect(red({})).toBeGreaterThan(red({ climb: 0 }) + 1); });
  it("is warm all over, and hottest at the edges", () => {
    noon(); for (const climb of CLIMBS) { const [r, g, b] = look({ at: LEG, rest: SHIN, climb }).map(mean); expect(r).toBeGreaterThan(g * 1.3); expect(g).toBeGreaterThan(b); }
    expect(red({ facing: [0.995, 0, 0.1] })).toBeGreaterThan(red({}) * 1.2);
  });
  it("is lit in the face, but shows no gas before it", () => { noon(); const face = red({ at: FACE, rest: FACE, wide: 0.1 }); expect(face).toBeGreaterThan(0.2); expect(face).toBeLessThan(red({}) * 0.6); });
  it("shows folds that climb at the pace of the gas around it", () => {
    // A third of a metre in the measure of the folds is 14 centimetres at the knee: there the picture of before comes back, and where it was is another one.
    noon(); const lift = 0.3, y = (LEG[1] + 0.733) * Math.exp(lift / 2.933) - 0.733, at = { rest: SHIN, wide: 0.5 }, off = (a: number[], b: number[]): number => mean(a.map((v, i) => Math.abs(v - b[i])));
    const pairs = CLIMBS.map((climb) => { const [old] = look({ ...at, at: LEG, climb }), [up] = look({ ...at, at: [LEG[0], y, LEG[2]], climb: climb + lift }), [same] = look({ ...at, at: LEG, climb: climb + lift }); return [off(old, up), off(old, same)]; });
    expect(mean(pairs.map((p) => p[0]))).toBeLessThan(mean(pairs.map((p) => p[1])) * 0.5);
  });
});
