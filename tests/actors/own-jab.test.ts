/**
 * The other end of one's own arm in the Real look. The sleeve is open where the shoulder would be, and a blow that reaches further than the
 * arm is long used to pull that hole into the picture. Here the corners round the hole are posed as the graphics card poses them, for every
 * frame of a blow, for bodies with short and with long arms, and for pictures of every shape.
 */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { STRIKE_AT, STRIKE_SECONDS, type ActorView, type FrameView } from "../../src/contract";
import { HandFeel } from "../../src/actors/draw/stage";
import { modelOf, type PersonModel } from "../../src/actors/people/model";
import { OwnArms } from "../../src/actors/people/own";
import { modelFor, moves, openBody, someone } from "./people-kit";

const kit = moves(), FRAME = 1 / 120, CONTACT = Math.round(STRIKE_AT / FRAME);
/** What the lens cuts off, metres of the world. */
const NEAR = 0.05;
interface View { aspect: number; fov: number; touch: boolean }
/** As `App` sets the lens: what the player chose, and more in a narrow picture. */
const lens = (aspect: number, set = 72, touch = false): View => ({ aspect, touch, fov: set + (aspect < 1 ? (1 - aspect) * 26 : 0) });
const VIEWS = { desk: lens(16 / 9), ultrawide: lens(21 / 9), square: lens(1), tall: lens(9 / 16), phone: lens(412 / 876, 72, true), "phone on its side": lens(19.5 / 9, 72, true), "narrow lens": lens(16 / 9, 55), "broad lens": lens(16 / 9, 95) };

/** A body as a PlayDrop profile brings it: with a sleeve of its own, cut aslant at the armpit, and arms `long` times those of ours. */
const hosted = new Map<number, Promise<PersonModel>>();
function guest(long: number): Promise<PersonModel> {
  let m = hosted.get(long); if (m) return m;
  hosted.set(long, (m = openBody("player5.glb").then((file) => {
    const from = Math.abs(file.bones.find((b) => b.name === "armR")!.at[0]), out = (x: number): number => (Math.abs(x) > from ? Math.sign(x) * (from + (Math.abs(x) - from) * long) : x);
    const meshes = file.meshes.map((mesh) => { const { POSITION } = mesh.attributes, data = POSITION.data.slice(); for (let i = 0; i < data.length; i += POSITION.stride) data[i] = out(data[i]); return { ...mesh, attributes: { ...mesh.attributes, POSITION: { ...POSITION, data } } }; });
    return modelOf({ ...file, meshes, bones: file.bones.map((b) => ({ ...b, at: [out(b.at[0]), b.at[1], b.at[2]] as typeof b.at })), extras: { ...file.extras, profile: true } }, kit);
  })));
  return m;
}
const OURS = { player: () => modelFor("player", 5), second: () => modelFor("second", 5), "player on a phone": () => modelFor("player", 5, true) };
const BODIES: Record<string, () => Promise<PersonModel>> = { ...OURS, "a guest": () => guest(1), "a guest with short arms": () => guest(0.8), "a guest with long arms": () => guest(1.2) };

const corners = (model: PersonModel) => { const own = model.mesh.own, { position, bones, pull } = own?.attributes ?? model.mesh.attributes; return { index: model.mesh.arm.array, position, bones, pull }; };
/** The corners round the hole at the right shoulder: of edges that only one triangle has, above the elbow. */
const holes = new Map<PersonModel, number[]>();
function holeOf(model: PersonModel): number[] {
  const known = holes.get(model); if (known) return known;
  const { index, position: p } = corners(model), places = new Map<string, number>(), same = new Map<number, number>(), edges = new Map<string, number[]>(), elbow = Math.abs(model.bones.find((b) => b.name === "forearmR")!.at[0]);
  const place = (i: number): number => { let k = same.get(i); if (k === undefined) { const key = [0, 1, 2].map((a) => Math.round(p.array[i * p.itemSize + a] * 20000)).join(); k = places.get(key); if (k === undefined) places.set(key, (k = places.size)); same.set(i, k); } return k; };
  for (let t = 0; t < index.length; t += 3) for (let k = 0; k < 3; k++) { const a = index[t + k], b = index[t + ((k + 1) % 3)], [x, y] = [place(a), place(b)]; if (x === y) continue; const key = x < y ? `${x},${y}` : `${y},${x}`, e = edges.get(key); if (e) e.push(-1); else edges.set(key, [a, b]); }
  const open = [...new Set([...edges.values()].filter((e) => e.length === 2).flat())].filter((i) => p.array[i * p.itemSize] < 0 && -p.array[i * p.itemSize] < elbow - 0.06);
  expect(open.length).toBeGreaterThan(20); holes.set(model, open); return open;
}
/** Where a corner is once the bones are posed. The eye is at the origin and looks along -Z. */
function posed(model: PersonModel, m: Float32Array, i: number, out: THREE.Vector3): THREE.Vector3 {
  const { position: p, bones, pull } = corners(model), x = p.array[i * p.itemSize], y = p.array[i * p.itemSize + 1], z = p.array[i * p.itemSize + 2]; out.set(0, 0, 0); let all = 0;
  for (let k = 0; k < 4; k++) { const w = pull.array[i * pull.itemSize + k], o = bones.array[i * bones.itemSize + k] * 12; if (!w) continue; all += w; out.x += w * (m[o] * x + m[o + 1] * y + m[o + 2] * z + m[o + 3]); out.y += w * (m[o + 4] * x + m[o + 5] * y + m[o + 6] * z + m[o + 7]); out.z += w * (m[o + 8] * x + m[o + 9] * y + m[o + 10] * z + m[o + 11]); }
  return out.divideScalar(all);
}
/** How far inside the picture a point is, as a share of half of it; below 0 it is outside. */
const inside = (p: THREE.Vector3, v: View): number => { const tall = Math.tan((v.fov * Math.PI) / 360) * -p.z; return p.z > -1e-3 ? -9 : 1 - Math.max(Math.abs(p.x) / (tall * v.aspect), Math.abs(p.y) / tall); };

/** `hole`: how far its nearest corner is in the picture. `palm` in metres of the body from the eye. `lean`: how far the wrist is bent, degrees. */
interface Frame { t: number; hole: number; palm: THREE.Vector3; lean: number }
type Act = readonly [held: string | null, action: ActorView["action"], more?: Partial<ActorView>];
type Moment = readonly [act: Act, t: number];
/** Plays moments one after the other, a frame apart. `free`: the arm as it was before, that brings its shoulder along. */
function film(model: PersonModel, list: readonly Moment[], view: View, { free = false, feel = new HandFeel().now, calm = true, seen = undefined as undefined | ((m: Float32Array, frame: Frame) => void) } = {}): Frame[] {
  const arms = new OwnArms(model, kit), eye: FrameView["camera"] = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, fov: view.fov }, m = new Float32Array(model.bones.length * 12), v = new THREE.Vector3(), all: Frame[] = []; if (free) Object.assign(arms, { rims: { R: [], L: [] } });
  const [fore, hand] = ["forearmR", "handR"].map((name) => model.bones.findIndex((b) => b.name === name)), bone = (n: number): THREE.Vector3 => { const { at } = model.bones[n], o = n * 12; return new THREE.Vector3(...[0, 4, 8].map((r) => m[o + r] * at[0] + m[o + r + 1] * at[1] + m[o + r + 2] * at[2] + m[o + r + 3])); };
  for (const [[held, action, more], t] of list) {
    const h = arms.pose(someone(action, { actionTime: t, ...more }), eye, held, feel, { dt: FRAME, aspect: view.aspect, touch: view.touch, calm }).R; if (!h) continue; arms.write(m, 0);
    let hole = -9; for (const i of holeOf(model)) hole = Math.max(hole, inside(posed(model, m, i, v), view));
    const o = hand * 12, frame = { t, hole, palm: h.place.clone().divideScalar(h.zoom), lean: (bone(hand).sub(bone(fore)).angleTo(v.set(-m[o], -m[o + 4], -m[o + 8])) * 180) / Math.PI }; all.push(frame); seen?.(m, frame);
  }
  return all;
}
const during = (act: Act, from = 0, to = STRIKE_SECONDS): Moment[] => Array.from({ length: Math.floor((to - from) / FRAME + 1e-6) + 1 }, (_, n) => [act, from + n * FRAME]);
const deep = (f: Frame): number => -f.palm.z, most = (all: readonly Frame[], of: (f: Frame) => number): number => Math.max(...all.map(of)), step = (all: readonly Frame[]): number => Math.max(...all.map((f, n) => (n ? f.palm.distanceTo(all[n - 1].palm) : 0)));
const FIST: Act = [null, "strike"], JAB: Act = ["bow", "strike", { draw: 1 }];

describe("the open end of one's own sleeve", () => {
  it("was in the middle of the picture when a fist landed, on every screen", async () => {
    // What this file is for. If it fails, the arm brings its shoulder along no more, and the rest here proves nothing.
    for (const view of Object.values(VIEWS)) expect(film(await modelFor("player", 5), during(FIST), view, { free: true })[CONTACT].hole).toBeGreaterThan(0.35);
  });
  it.each(Object.keys(BODIES))("stays out of every picture through every blow, on %s", async (who) => {
    const model = await BODIES[who](), acts: Act[] = [FIST, JAB, ["iron_sword", "strike"], ["iron_pickaxe", "strike"], ["stone", "strike"], ["water_bucket", "strike"], ["shield", "strike"], [null, "dig"], [null, "place"], ["iron_pickaxe", "dig"], ["stone", "place"]];
    for (const [name, view] of Object.entries(VIEWS)) for (const act of acts) for (const f of film(model, during(act), view)) expect(f.hole, `${act[0]} ${act[1]}, ${name}, ${f.t.toFixed(3)} s`).toBeLessThan(-0.01);
  });
  it.each(["player", "second", "a guest with short arms"])("stays out when %s draws a bow all the way and then punches, on the run", async (who) => {
    const model = await BODIES[who](), run = { vx: 4, stride: 0.4 }, drawn: Act = ["bow", "shoot", { draw: 1, ...run }], jab: Act = ["bow", "strike", { draw: 1, ...run }], feel = { ...new HandFeel().now, x: 0.012, y: 0.012, dip: -0.3 };
    for (const [name, view] of Object.entries(VIEWS)) for (const f of film(model, [...during(drawn, 0, 0.6), ...during(jab), ...during(drawn, 0, 0.3)], view, { feel, calm: false })) expect(f.hole, `${name}, ${f.t.toFixed(3)} s`).toBeLessThan(0);
  });
  it("is not cut open by the lens either", async () => {
    // Where the sleeve leaves the picture it is close to the eye. Closer than this and one would look into it there.
    for (const body of Object.values(OURS)) for (const view of [VIEWS.desk, VIEWS.phone, VIEWS["broad lens"]]) {
      const model = await body(), v = new THREE.Vector3(), mine = [...new Set(model.mesh.arm.array as Iterable<number>)].filter((i) => corners(model).position.array[i * corners(model).position.itemSize] < 0); let least = Infinity;
      film(model, [[FIST, STRIKE_AT]], view, { seen: (m) => { for (const i of mine) if (inside(posed(model, m, i, v), view) > 0) least = Math.min(least, -v.z); } }); expect(least).toBeGreaterThan(NEAR); expect(least).toBeLessThan(1);
    }
  });
});

describe("a blow with an arm of its own length", () => {
  it.each(Object.keys(BODIES))("covers the same point of the picture when it lands, on %s", async (who) => {
    const model = await BODIES[who](); for (const [name, view] of Object.entries(VIEWS)) for (const act of [FIST, JAB, ["water_bucket", "strike"], ["shield", "strike"]] as Act[]) expect(film(model, during(act), view)[CONTACT].palm.angleTo(film(model, during(act), view, { free: true })[CONTACT].palm), `${act[0]}, ${name}`).toBeLessThan(1e-3);
  });
  it.each(Object.keys(OURS) as (keyof typeof OURS)[])("goes out, is furthest at the contact, and comes home, on %s", async (who) => {
    const model = await OURS[who]();
    for (const [name, view] of Object.entries(VIEWS)) {
      const fist = film(model, during(FIST), view), before = film(model, during(FIST), view, { free: true }), back = fist.slice(0, CONTACT).reduce((a, f, n) => (deep(f) < deep(fist[a]) ? n : a), 0);
      // Limited frame by frame it was furthest 17 ms too early, shrank until it landed and grew again after it.
      expect(most(fist, deep), name).toBeLessThan(deep(fist[CONTACT]) + 0.01); for (let n = back + 1; n <= CONTACT; n++) expect(deep(fist[n]), `${name}, picture ${n}`).toBeGreaterThan(deep(fist[n - 1]) - 0.002); for (let n = CONTACT + 3; n < fist.length; n++) expect(deep(fist[n]), `${name}, picture ${n}`).toBeLessThan(deep(fist[n - 1]) + 0.002);
      // It is a thrust still, from the pull back to the end, and no quicker than it was.
      expect(deep(fist[CONTACT]) - deep(fist[back]), name).toBeGreaterThan(0.12); expect(deep(fist[CONTACT]) / deep(before[CONTACT]), name).toBeGreaterThan(0.72); expect(step(fist), name).toBeLessThanOrEqual(step(before));
      // The wrist stays as straight as anybody's.
      expect(most(fist, (f) => f.lean), name).toBeLessThan(35);
      for (const held of ["shield", "water_bucket"]) expect(step(film(model, during([held, "strike"]), view)), `${held}, ${name}`).toBeLessThan(step(film(model, during([held, "strike"]), view, { free: true })) + 0.004);
    }
  });
  it.each(Object.keys(OURS) as (keyof typeof OURS)[])("leaves alone what never reached too far, on %s", async (who) => {
    const model = await OURS[who](), acts: Act[] = [[null, "idle"], ["iron_sword", "idle"], ["stone", "idle"], ["water_bucket", "idle"], ["shield", "idle"], ["bread", "eat"], ["iron_sword", "strike"], ["iron_pickaxe", "strike"], ["iron_pickaxe", "dig"], ["iron_sword", "block", { offhand: "shield" }]];
    for (const [name, view] of Object.entries(VIEWS)) for (const act of acts) { const now = film(model, during(act), view), was = film(model, during(act), view, { free: true }); for (const [n, f] of now.entries()) expect(f.palm.distanceTo(was[n].palm), `${act[0]} ${act[1]}, ${name}, ${f.t.toFixed(3)} s`).toBeLessThan(1e-6); }
    // A blow begins where the hand was, and ends there.
    for (const act of [FIST, ["shield", "strike"], ["water_bucket", "strike"]] as Act[]) for (const t of [0, STRIKE_SECONDS]) { const [now] = film(model, [[act, t]], VIEWS.desk), [was] = film(model, [[act, t]], VIEWS.desk, { free: true }); expect(now.palm.distanceTo(was.palm), `${act[0]} at ${t}`).toBeLessThan(1e-6); }
  });
});
