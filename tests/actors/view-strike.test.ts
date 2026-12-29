/**
 * One's own blows as the picture has them: the pose of `OwnArms`, the tool laid into that hand by `placeIn`, its drawn triangles, and the camera of the game.
 * Where a tool bites is read off the drawn shape itself here, not off the table that the pose works with. A distance in the picture is given in halves of its height.
 */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { DIG_AT, DIG_SWING, STRIKE_AT, STRIKE_SECONDS, type ActionId, type ActorView, type StyleId } from "../../src/contract";
import { HandFeel } from "../../src/actors/draw/stage";
import { itemModel } from "../../src/actors/items";
import { buildLook } from "../../src/actors/mesh/build";
import { LEVEL } from "../../src/actors/people/cast";
import { BITTEN } from "../../src/actors/people/contact-strokes";
import { placeIn } from "../../src/actors/people/hold";
import type { PersonModel } from "../../src/actors/people/model";
import { OwnArms } from "../../src/actors/people/own";
import { rimOf } from "../../src/actors/people/shoulder";
import { modelFor, moves, someone } from "./people-kit";

type V = THREE.Vector3; type Feel = HandFeel["now"];
const STYLES: readonly StyleId[] = ["pixel", "voxel", "toon", "real"], TOOLS = ["iron_pickaxe", "iron_axe", "iron_hoe", "iron_shovel", "iron_sword"], CHOPS = ["iron_pickaxe", "iron_axe", "iron_hoe"], BLOWS = ["strike", "dig"] as const;
const SCREENS = [{ name: "21:9", aspect: 21 / 9, touch: false }, { name: "16:9", aspect: 16 / 9, touch: false }, { name: "4:3", aspect: 4 / 3, touch: true }, { name: "square", aspect: 1, touch: true }, { name: "phone", aspect: 412 / 876, touch: true }], [, WIDE, , , PHONE] = SCREENS;
type Screen = (typeof SCREENS)[number]; type Blow = (typeof BLOWS)[number];
const HIT = { strike: STRIKE_AT, dig: DIG_AT }, LONG = { strike: STRIKE_SECONDS, dig: DIG_SWING }, NEAR = 0.05, ON = 0.04;
const kit = moves(), still = new HandFeel().now;

/** The corners of the drawn tool, and the middle of those that bite: the last centimetre of the point or the edge. */
const shapes = new Map<string, { all: V[]; tip: V }>();
function shape(key: string, style: StyleId): { all: V[]; tip: V } {
  const id = `${key} ${style}`, old = shapes.get(id); if (old) return old;
  const { position: p } = buildLook(itemModel(key).sculpt, style, 0).solid, all = Array.from({ length: p.length / 3 }, (_, i) => new THREE.Vector3(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]));
  const axis = /sword|shovel/.test(key) ? "y" : "z", end = Math.max(...all.map((q) => q[axis])), last = all.filter((q) => q[axis] > end - 0.01);
  // A Pixel card stands on its corner and ends in several, with nothing between them. The middle one of them bites, or the lower of two; of two side by side, the one in line with the haft.
  const ends = [...last].sort((a, b) => (Math.abs(a.y - b.y) > 0.01 ? a.y - b.y : Math.abs(a.z) - Math.abs(b.z))).filter((q, i, all) => !all.slice(0, i).some((o) => Math.hypot(o.y - q.y, o.z - q.z) < 0.01)), one = ends[(ends.length - 1) >> 1];
  const bites = style === "pixel" ? last.filter((q) => Math.hypot(one.y - q.y, one.z - q.z) < 0.01) : last;
  const made = { all, tip: bites.reduce((s, q) => s.add(q), new THREE.Vector3()).divideScalar(bites.length) }; shapes.set(id, made); return made;
}
interface Frame { t: number; tip: V; flat: V; hand: V; spin: THREE.Quaternion; zoom: number; tool: { place: V; spin: THREE.Quaternion; zoom: number }; bones: Float32Array; see: (p: V) => V; deep: (p: V) => number }
interface More { dt?: number; feel?: Feel; calm?: boolean; who?: Partial<ActorView>; room?: () => number }
/** A pair of eyes somewhere in the world, looking aslant. */
class Eyes {
  readonly arms: OwnArms; readonly camera: THREE.PerspectiveCamera; private readonly bones: Float32Array; at = { x: 12.5, y: 41.6, z: -7.25, yaw: 0.7, pitch: -0.35 };
  constructor(readonly model: PersonModel, readonly style: StyleId, readonly key: string, readonly screen: Screen) {
    this.arms = new OwnArms(model, kit); this.bones = new Float32Array(model.bones.length * 12);
    this.camera = new THREE.PerspectiveCamera(72 + (screen.aspect < 1 ? (1 - screen.aspect) * 26 : 0), screen.aspect, NEAR, 400);
  }
  frame(action: ActionId, t: number, more: More = {}): Frame {
    const { key, style, camera, screen, at } = this;
    camera.position.set(at.x, at.y, at.z); camera.rotation.set(at.pitch, at.yaw, 0, "YXZ"); camera.updateMatrixWorld(); camera.updateProjectionMatrix();
    const h = this.arms.pose(someone(action, { actionTime: t, held: key, ...more.who }), { ...at, fov: camera.fov }, key, more.feel ?? still, { dt: more.dt ?? 1 / 60, aspect: screen.aspect, touch: screen.touch, calm: more.calm ?? true, room: more.room }).R!;
    this.arms.write(this.bones, 0);
    const q = placeIn(h, itemModel(key), "R"), tool = { place: new THREE.Vector3(...q.place), spin: new THREE.Quaternion(...q.spin), zoom: q.zoom }, see = (p: V): V => { const n = p.clone().project(camera); return n.set(n.x * screen.aspect, n.y, 0); };
    const tip = shape(key, style).tip.clone().multiplyScalar(tool.zoom).applyQuaternion(tool.spin).add(tool.place), inverse = camera.matrixWorldInverse.clone();
    // The hand in metres of the body, seen from the eye: it is drawn small and close, and that size is no movement.
    return { t, tip, flat: see(tip), hand: h.place.clone().applyMatrix4(inverse).divideScalar(h.zoom), spin: camera.quaternion.clone().invert().multiply(h.spin), zoom: h.zoom, tool, bones: this.bones.slice(), see, deep: (p) => -p.clone().applyMatrix4(inverse).z };
  }
  /** Lets go of whatever went before: a second of rest. */
  settle(more: More = {}): Frame { for (let n = 0; n < 9; n++) this.frame("idle", 1 + n / 10, { ...more, dt: 0.1 }); return this.frame("idle", 2, more); }
  /** A blow from rest, picture by picture. */
  blow(action: Blow, rate = 60, upTo = LONG[action]): Frame[] {
    this.settle(); const out: Frame[] = []; for (let n = 0; n / rate <= upTo + 1e-6; n++) out.push(this.frame(action, n / rate, { dt: 1 / rate })); return out;
  }
}
const eyes = async (style: StyleId, key: string, screen: Screen): Promise<Eyes> => new Eyes(await modelFor("player", LEVEL[style]), style, key, screen);
/** Every tool on every one of these screens, each in one pair of hands. */
async function each(style: StyleId, screens: readonly Screen[], run: (one: Eyes, key: string, screen: Screen) => void): Promise<void> {
  for (const screen of screens) for (const key of TOOLS) run(await eyes(style, key, screen), key, screen);
}
const put = (f: Frame, p: V): V => p.clone().multiplyScalar(f.tool.zoom).applyQuaternion(f.tool.spin).add(f.tool.place);
/** How far the sight is from what bites, in the picture. The edge of a blade is a line: any of it will do that is well clear of guard and tip. */
function misses(f: Frame, key: string, style: StyleId, action: Blow): number {
  if (!(/sword/.test(key) && action === "strike")) return Math.hypot(f.flat.x, f.flat.y);
  const { all, tip } = shape(key, style), blade = all.filter((q) => q.y > tip.y * 0.45 && q.y < tip.y * 0.85), z = Math.max(...(blade.length ? blade : all.filter((q) => q.y > tip.y * 0.3)).map((q) => q.z));
  const a = f.see(put(f, new THREE.Vector3(tip.x, tip.y * 0.4, z))), b = f.see(put(f, new THREE.Vector3(tip.x, tip.y * 0.85, z)));
  return new THREE.Line3(a, b).closestPointToPoint(new THREE.Vector3(), true, new THREE.Vector3()).length();
}
const row = (model: PersonModel, name: string): number => model.bones.findIndex((b) => b.name === name) * 12;
const carry = (b: Float32Array, i: number, p: V): V => new THREE.Vector3(...[0, 4, 8].map((r) => b[i + r] * p.x + b[i + r + 1] * p.y + b[i + r + 2] * p.z + b[i + r + 3]));
/** Where a bone has the joint of another one, or its own. */
const joint = (model: PersonModel, b: Float32Array, name: string, of = name): V => carry(b, row(model, name), new THREE.Vector3(...model.bones[row(model, of) / 12].at));
/** The corners at the shoulder end of the right arm, on the body at rest. That of Voxel is made of boxes of its own and shares no corner with the trunk, so there it is what lies closest to the trunk. */
function shoulderEnd(model: PersonModel): V[] {
  const socket = new THREE.Vector3(...model.bones[row(model, "armR") / 12].at), rim = rimOf(model, "R"); if (rim.length) return rim.map((r) => r.clone().add(socket));
  const { own, arm, attributes } = model.mesh, p = (own?.attributes ?? attributes).position, all = [...new Set(arm.array)].map((i) => new THREE.Vector3().fromArray(p.array, i * p.itemSize)).filter((q) => q.x < 0), most = Math.max(...all.map((q) => q.x));
  return all.filter((q) => q.x > most - 0.03);
}

describe("one's own blow in the picture", () => {
  it("keeps a resting sword clear of the target in a tall frame", async () => {
    for (const screen of [PHONE, { name: "portrait", aspect: 9 / 16, touch: false }, { name: "portrait touch", aspect: 9 / 16, touch: true }]) {
      for (const key of ["iron_sword", "diamond_sword"]) {
        const one = await eyes("real", key, screen), frame = one.settle();
        const xs = shape(key, "real").all.map((p) => frame.see(put(frame, p)).x / screen.aspect);
        // The crossguard sits below the sight. Keep the cutting edge above it
        // to the right of the target while the sword is lowered.
        const blade = shape(key, "real").all.filter((p) => p.y > 0.28);
        expect(blade.length).toBeGreaterThan(0);
        const edge = blade.map((p) => frame.see(put(frame, p)).x / screen.aspect);
        expect(Math.min(...edge), `${screen.name} with ${key}`).toBeGreaterThan(0.15);
        expect(Math.max(...xs), `${screen.name} with ${key}`).toBeLessThan(1);
      }
    }
  });
  for (const style of STYLES) {
    it(`puts the drawn point or edge on the sight at the moment the rules land it, in ${style} and every shape of picture`, () => each(style, SCREENS, (one, key, screen) => {
      for (const action of BLOWS) {
        const name = `${key} ${action} ${screen.name}`, rest = misses(one.settle(), key, style, action); one.frame(action, 0);
        const f = one.frame(action, HIT[action]);
        expect(misses(f, key, style, action), name).toBeLessThan(ON);
        expect(f.deep(f.tip), `${name}: before the near plane`).toBeGreaterThan(NEAR);
        if (screen.aspect > 1.7) expect(rest, `${name}: and not at rest`).toBeGreaterThan(0.15);
        // The second stroke of a miner lands like the first.
        if (action === "dig") expect(misses(one.frame(action, DIG_SWING + DIG_AT), key, style, action), `${name}, again`).toBeLessThan(ON);
      }
    }), 60000);

    it(`drives it in and stops it dead in ${style}: quickest right before the contact, still right after`, () => each(style, [WIDE, PHONE], (one, key, screen) => {
      const RATE = 240;
      for (const action of BLOWS) {
        const film = one.blow(action, RATE), name = `${key} ${action} ${screen.name}`;
        const pace = film.map((f, i) => (i ? f.hand.distanceTo(film[i - 1].hand) * RATE : 0)), turn = film.map((f, i) => (i ? f.spin.angleTo(film[i - 1].spin) * RATE : 0));
        const hit = Math.round(HIT[action] * RATE), falls = Math.ceil((action === "strike" ? 0.034 : 0.082) * RATE), way = pace.slice(falls + 1, hit + 1), last = pace[hit - 1];
        // An ease would have the last of these near zero. This is above the mean of the way down, and nothing on it was much quicker.
        expect(last, `${name}: hand`).toBeGreaterThan(way.reduce((s, v) => s + v, 0) / way.length); expect(last, `${name}: quickest`).toBeGreaterThan(Math.max(...way) * 0.85);
        expect(turn[hit - 1], `${name}: head`).toBeGreaterThan(Math.max(...turn.slice(falls + 1, hit + 1)) * 0.75);
        const after = pace.slice(hit + 2, hit + 6), swings = turn.slice(hit + 2, hit + 6);
        expect(Math.max(...after), `${name}: arrested`).toBeLessThan(last * 0.3); expect(Math.max(...swings), `${name}: head arrested`).toBeLessThan(turn[hit - 1] * 0.3);
      }
    }), 60000);

    it(`draws back first, is thrown back or goes through, and comes home without a leap, in ${style}`, () => each(style, [WIDE, PHONE], (one, key, screen) => {
      const RATE = 120, idle = one.settle(), film = one.blow("strike", RATE), name = `${key} ${screen.name}`, hit = Math.round(STRIKE_AT * RATE), after = film.slice(Math.ceil(BITTEN * RATE));
      expect(Math.max(...film.slice(1, hit).map((f) => f.flat.y)), `${name}: gathers`).toBeGreaterThan(idle.flat.y + 0.12);
      if (CHOPS.includes(key)) expect(Math.max(...after.slice(0, 8).map((f) => f.flat.y)), `${name}: thrown back`).toBeGreaterThan(film[hit].flat.y + 0.08);
      else {
        const goes = after.slice(0, 14).map((f) => f.flat);
        expect(Math.min(...goes.map((p) => p.y)), `${name}: goes through`).toBeLessThan(film[hit].flat.y - 0.2); expect(Math.min(...goes.map((p) => p.x)), `${name}: and across`).toBeLessThan(film[hit].flat.x - 0.02);
      }
      const home = one.frame("strike", STRIKE_SECONDS, { dt: 1 / RATE }), rest = one.frame("idle", 0, { dt: 1 / RATE });
      expect(rest.hand.distanceTo(home.hand), `${name}: home`).toBeLessThan(0.012); expect(rest.spin.angleTo(home.spin), `${name}: home, turned`).toBeLessThan(0.12);
      // In so short a time even the quickest hand goes three centimetres at most. A leap would be whole.
      const fine = one.blow("strike", 480); for (let i = 1; i < fine.length; i++) expect(fine[i].hand.distanceTo(fine[i - 1].hand), `${name} at ${fine[i].t.toFixed(3)}`).toBeLessThan(0.035);
    }), 60000);

    it(`keeps the tool in the same grip and out of the lens all the way, in ${style}`, () => each(style, [WIDE, PHONE], (one, key, screen) => {
      const { all } = shape(key, style), i = row(one.model, "handR");
      for (const action of BLOWS) {
        let first: V[] | null = null;
        for (const f of one.blow(action, 120)) {
          const at = `${key} ${action} ${screen.name} at ${f.t.toFixed(3)}`, b = f.bones; let near = Infinity;
          for (const q of all) { const p = put(f, q), deep = f.deep(p); if (deep <= 0 || deep >= near) continue; const n = f.see(p); if (Math.abs(n.x) < screen.aspect && Math.abs(n.y) < 1) near = deep; }
          expect(near, `${at}: cut by the lens`).toBeGreaterThan(NEAR);
          if (style === "pixel") continue;
          // Two points of the tool in the axes of the drawn hand, in metres of the body.
          const hand = new THREE.Matrix4().set(b[i], b[i + 1], b[i + 2], b[i + 3], b[i + 4], b[i + 5], b[i + 6], b[i + 7], b[i + 8], b[i + 9], b[i + 10], b[i + 11], 0, 0, 0, 1).invert();
          const grip = [put(f, new THREE.Vector3()).applyMatrix4(hand), put(f, new THREE.Vector3(0, 0.3, 0)).applyMatrix4(hand)]; first ??= grip;
          for (const n of [0, 1]) expect(grip[n].distanceTo(first[n]), `${at}: slips in the hand`).toBeLessThan(0.004);
        }
      }
    }), 60000);
  }

  for (const style of ["voxel", "toon", "real"] as const) it(`has an arm behind it that is whole and bends as a wrist does, in ${style}`, () => each(style, [WIDE, PHONE], (one, key, screen) => {
    const { model } = one, h = row(model, "handR"), a = row(model, "armR"), rim = shoulderEnd(model); expect(rim.length).toBeGreaterThan(3);
    for (const action of BLOWS) for (const f of one.blow(action, 120)) {
      const at = `${key} ${action} ${screen.name} at ${f.t.toFixed(3)}`, b = f.bones, elbow = joint(model, b, "forearmR"), wrist = joint(model, b, "handR");
      expect(joint(model, b, "forearmR", "handR").distanceTo(wrist) / f.zoom, `${at}: hand off the forearm`).toBeLessThan(0.002);
      expect(joint(model, b, "armR", "forearmR").distanceTo(elbow) / f.zoom, `${at}: forearm off the arm`).toBeLessThan(0.002);
      expect((wrist.clone().sub(elbow).angleTo(new THREE.Vector3(-b[h], -b[h + 4], -b[h + 8])) * 180) / Math.PI, `${at}: wrist`).toBeLessThan(52);
      // Where the sleeve is cut off at the shoulder is never in the picture.
      for (const r of rim) { const p = carry(b, a, r); if (f.deep(p) < NEAR) continue; const n = f.see(p); expect(Math.abs(n.x) < screen.aspect && Math.abs(n.y) < 1, `${at}: open sleeve at ${n.x.toFixed(2)}, ${n.y.toFixed(2)}`).toBe(false); }
    }
  }), 60000);
});

describe("one's own blow out of something else", () => {
  for (const style of STYLES) {
    it(`lands on the sight whatever the eyes and the feet are doing, in ${style}`, () => each(style, [WIDE, PHONE], (one, key, screen) => {
      // Turning fast, landing from a fall, and with the tool only just taken in hand.
      const wild: Feel = { x: 0.055, y: -0.045, roll: 0.132, dip: 0.9, draw: 0.75 }, busy: Record<string, More> = { turning: { feel: wild }, running: { calm: false, who: { vx: 3, vz: 3, stride: 1.3 } }, shielded: { who: { offhand: "shield" } }, "at a wall": { room: () => 0.3 } };
      for (const action of BLOWS) for (const [how, more] of Object.entries(busy)) {
        one.settle(more); for (let n = 0; n / 60 < HIT[action]; n++) { one.at.yaw += 0.05; one.at.pitch += 0.002; one.frame(action, n / 60, more); }
        expect(misses(one.frame(action, HIT[action], more), key, style, action), `${key} ${action} ${screen.name} ${how}`).toBeLessThan(ON);
      }
    }), 60000);

    it(`follows one blow with the next, and a blow with a stroke at a block, in ${style}`, () => each(style, [WIDE, PHONE], (one, key, screen) => {
      for (const [a, b] of [["strike", "strike"], ["strike", "dig"], ["dig", "strike"]] as const) {
        one.blow(a, 60); for (let n = 0; n / 60 < HIT[b]; n++) one.frame(b, n / 60);
        expect(misses(one.frame(b, HIT[b]), key, style, b), `${key} ${a}, ${b} ${screen.name}`).toBeLessThan(ON);
      }
    }), 60000);

    it(`brings hand and tool home from a stroke that is cut short, in ${style}`, () => each(style, [WIDE, PHONE], (one, key, screen) => {
      for (const [action, then] of [["dig", "idle"], ["dig", "walk"], ["strike", "hurt"]] as const) for (const part of [0.3, 0.6, 1]) {
        one.settle(); const rest = one.frame(then, 0.2), stop = HIT[action] * part, name = `${key} ${action}, ${then} from ${stop.toFixed(3)} ${screen.name}`, from = one.blow(action, 60, stop).at(-1)!; let was = from;
        for (let n = 0; n < 12; n++) { const now = one.frame(then, n / 60); if (!n) expect(now.hand.distanceTo(from.hand), `${name}: leaps`).toBeLessThan(0.06); expect(now.hand.distanceTo(was.hand), name).toBeLessThan(0.12); was = now; }
        // The turn that shows a haft to the eye in Real comes back more slowly than the hand.
        expect(was.hand.distanceTo(rest.hand), `${name}: home`).toBeLessThan(style === "real" ? 0.02 : 0.005);
      }
    }), 60000);
  }
});
