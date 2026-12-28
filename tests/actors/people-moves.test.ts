/** How people move and hold things: one clock of the rules, the same step in every look, hands that reach what they hold. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import type { ActionId, ActorView } from "../../src/contract";
import { holdsOf, OwnArms, seatOf } from "../../src/actors/people/own";
import { HandFeel } from "../../src/actors/draw/stage";
import { bodyOf, fileOf, LEVEL } from "../../src/actors/people/cast";
import { carriedBy, drawBow, placeIn } from "../../src/actors/people/hold";
import { handleOf, Mover } from "../../src/actors/people/motion";
import { writeSkin } from "../../src/actors/people/skin";
import { itemModel } from "../../src/actors/items";
import { buildLook } from "../../src/actors/mesh/build";
import { NOCKS } from "../../src/actors/items/tools";
import { BODIES, LEVELS, modelFor, moves, someone } from "./people-kit";

const ACTIONS: ActionId[] = ["idle", "walk", "run", "jump", "fall", "swim", "glide", "dig", "place", "strike", "hurt", "eat", "rest", "special", "sneak", "climb", "shoot", "block", "sit", "ride", "die"];
const PACE: Partial<Record<ActionId, Partial<ActorView>>> = { walk: { vz: 1.5 }, run: { vz: 5 }, jump: { vy: 6 }, fall: { vy: -7 }, swim: { vz: 1.5 }, sneak: { vz: 1.2 }, glide: { vz: 9 } };
const kit = moves();
/** Matrices of all bones after some time of one deed. */
async function skin(body: (typeof BODIES)[number], level: number, a: ActorView, seconds = 0.6): Promise<{ m: Float32Array; mover: Mover; low: number; high: number }> {
  const model = await modelFor(body, level), mover = new Mover(kit, model, body === "zombie" || body === "skeleton" ? body : null, 3), m = new Float32Array(model.bones.length * 12), dt = 1 / 30;
  for (let t = 0; t < seconds; t += dt) mover.step({ ...a, actionTime: a.actionTime + t, stride: a.stride + t }, dt);
  writeSkin(m, 0, model, mover, { x: 0, y: 0, z: 0, yaw: 0, zoom: 1 });
  const p = model.mesh.attributes.position, b = model.mesh.attributes.bones, w = model.mesh.attributes.pull; let low = 9, high = -9;
  for (let i = 0; i < p.count; i += level > 3 ? 7 : 1) { let y = 0, all = 0; for (let k = 0; k < 4; k++) { const share = w.array[i * w.itemSize + k]; if (!share) continue; const o = b.array[i * b.itemSize + k] * 12 + 4; y += share * (m[o] * p.getX(i) + m[o + 1] * p.getY(i) + m[o + 2] * p.getZ(i) + m[o + 3]); all += share; } y /= all; low = Math.min(low, y); high = Math.max(high, y); }
  return { m, mover, low, high };
}

describe("the motions", () => {
  it("lie in one small file of the four that the kit needs from outside", () => {
    expect(kit.bank).toBeDefined(); expect(LEVELS).toEqual([1, 3, 4, 5]);
  });
  it.each(ACTIONS)("%s keeps every body in one piece, on the ground and under a roof of two blocks", async (action) => {
    for (const level of LEVELS) for (const body of BODIES) {
      const s = await skin(body, level, someone(action, { kind: body === "zombie" || body === "skeleton" ? body : "maker", ...PACE[action] })), name = `${body} ${level}`;
      expect(s.m.every(Number.isFinite), name).toBe(true);
      // Bones turn and never stretch: every row of a turn is as long as one.
      for (let o = 0; o < s.m.length; o += 4) expect(Math.hypot(s.m[o], s.m[o + 1], s.m[o + 2]), name).toBeCloseTo(1, 3);
      if (action === "jump" || action === "fall" || action === "swim" || action === "glide" || action === "climb" || action === "ride" || action === "sit") continue;
      expect(s.low, `${name} under the ground`).toBeGreaterThan(-0.14); expect(s.low, `${name} in the air`).toBeLessThan(0.16); expect(s.high, `${name} through the roof`).toBeLessThan(2.1);
      if (action === "rest" || action === "die") expect(s.high, `${name} lies`).toBeLessThan(0.75);
    }
  });
  it("tell every deed from standing still, and from each other", async () => {
    // The kit has one pose for being in the air, on the way up and down.
    const seen = new Map<string, ActionId>(), same: string[] = [];
    for (const action of ACTIONS.filter((a) => a !== "fall")) { const { mover } = await skin("player", 3, someone(action, { actionTime: 0.1, ...PACE[action] }), 0.2), id = JSON.stringify([mover.pose.rot.map((q) => q.toArray().map((v) => +v.toFixed(2))), mover.tilt.x.toFixed(2)]), twin = seen.get(id); if (twin) same.push(`${twin} = ${action}`); else seen.set(id, action); }
    expect(same).toEqual([]);
  });
  it("go on with the same step when the look changes", async () => {
    const [a, b] = await Promise.all([modelFor("player", 1), modelFor("player", 5)]), first = new Mover(kit, a, null, 3), second = new Mover(kit, b, null, 3), walk = someone("walk", { vz: 1.6 });
    for (let i = 0; i < 40; i++) first.step({ ...walk, stride: i / 20 }, 1 / 30);
    second.follow(first);
    expect(second.animator.stridePhase).toBeCloseTo(first.animator.stridePhase, 5);
  });
});

describe("who wears which body", () => {
  it("follows the choice of a player and the kind of the dead, and has a file for each look", () => {
    expect([bodyOf("maker"), bodyOf("maker", { body: "second" }), bodyOf("maker", { body: "nobody knows this" }), bodyOf("zombie", { body: "second" }), bodyOf("skeleton")]).toEqual(["player", "second", "player", "zombie", "skeleton"]);
    const files = { "./bodies/player4.glb": "whole", "./bodies/player4.phone.glb": "light", "./bodies/player3.glb": "blocks" };
    expect([fileOf("player", 4, false, files), fileOf("player", 4, true, files), fileOf("player", 3, true, files), fileOf("player", 5, true, files)]).toEqual(["whole", "light", "blocks", null]);
    expect(LEVEL).toEqual({ pixel: 1, voxel: 3, toon: 4, real: 5 });
  });
});

describe("things in hands", () => {
  it("are taken by their stick, their handle or on the palm", () => {
    const by = { handle: ["wood_pickaxe", "iron_sword", "torch", "stick", "arrow"], bow: ["bow"], shield: ["shield"], hang: ["bucket", "water_bucket", "lantern"], thing: ["dirt", "bread", "flint_and_steel", "iron_helmet"] };
    for (const [how, keys] of Object.entries(by)) for (const key of keys) expect(handleOf(key), key).toBe(how);
    expect(handleOf(null)).toBeNull();
  });
  it("go to the right hands: the bow left, the shield aside for it, nothing for sleepers and gliders", () => {
    const a = (more: Partial<ActorView>) => carriedBy(someone("idle", more)).map((c) => `${c.side}:${c.key}`);
    expect(a({ held: "iron_sword", offhand: "shield" })).toEqual(["R:iron_sword", "L:shield"]);
    expect(a({ held: "bow", offhand: "shield" })).toEqual(["L:bow"]);
    expect(a({ held: "bread", action: "rest" })).toEqual([]); expect(a({ held: "bread", action: "glide" })).toEqual([]); expect(a({})).toEqual([]);
  });
  it("touch the hand with the place they are held by, whichever way the hand is turned", () => {
    const hand = { place: new THREE.Vector3(1, 1.1, -2), spin: new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4, 1.1, -0.3)), zoom: 1 };
    for (const key of ["iron_sword", "stone_pickaxe", "dirt", "bread", "bucket", "shield"]) for (const side of ["L", "R"] as const) {
      const item = itemModel(key), at = placeIn(hand, item, side), foot = new THREE.Vector3(...item.held.foot).multiplyScalar(at.zoom).applyQuaternion(new THREE.Quaternion(...at.spin)).add(new THREE.Vector3(...at.place));
      expect(foot.distanceTo(hand.place), `${key} ${side}`).toBeLessThan(0.1); expect(Math.hypot(...at.spin)).toBeCloseTo(1, 5);
    }
    // The blade of a sword runs along the grip, away from the little finger.
    const at = placeIn(hand, itemModel("iron_sword"), "R"), blade = new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(...at.spin)), grip = new THREE.Vector3(0, 0, 1).applyQuaternion(hand.spin);
    expect(blade.dot(grip)).toBeGreaterThan(0.99);
  });
  it("draw a bow as far as the hand goes, and both halves of the string end at the tips", () => {
    const bow = { place: [0, 1.4, 0], spin: [0, 0, 0, 1], zoom: 1 } as const, hand = (z: number) => ({ place: new THREE.Vector3(0, 1.4, z), spin: new THREE.Quaternion(), zoom: 1 }), m = new Float32Array(5 * 12);
    const string = (z: number | null) => { const p = drawBow(bow as never, z === null ? null : hand(z)); p.write(m, 0, [0, 0, 0], [0, 0, 0, 1]); return { pulled: m[12 + 11], arrow: Math.hypot(m[24], m[28], m[32]) }; };
    const slack = string(null), half = string(-0.35), full = string(-0.6), far = string(-5);
    expect(slack.arrow).toBeLessThan(0.01); expect(half.arrow).toBeGreaterThan(0.9); expect(full.pulled).toBeLessThan(half.pulled - 0.2); expect(far.pulled).toBeGreaterThan(-0.72); expect(NOCKS).toHaveLength(2);
  });
});

describe("one's own arms", () => {
  const a = (action: ActionId, actionTime = 0, more: Partial<ActorView> = {}) => ({ action, actionTime, draw: 0, offhand: null, ...more });
  it("rest low on the right, and the left one only comes in with something to hold", () => {
    for (const held of [null, "iron_sword", "dirt", "bucket"]) { const h = holdsOf(a("idle"), held, held === "dirt"); expect(h.R!.at[0], String(held)).toBeGreaterThan(0.2); expect(h.R!.at[1]).toBeLessThan(0); expect(h.L).toBeNull(); }
    expect(holdsOf(a("idle", 0, { offhand: "shield" }), "iron_sword").L!.at[0]).toBeLessThan(-0.3);
  });
  it("swing without a jump: in, through and out", () => {
    for (const [action, held] of [["dig", "iron_pickaxe"], ["dig", null], ["strike", "iron_sword"], ["place", "dirt"], ["eat", "bread"]] as const) {
      let was = holdsOf(a("idle"), held).R!, far = 0; const rest = was;
      for (let t = 0; t < 1.3; t += 1 / 120) { const now = holdsOf(a(action, t), held).R!, step = Math.hypot(...now.at.map((v, i) => v - was.at[i])); if (action === "dig" || action === "eat") expect(step, `${action} ${held} at ${t.toFixed(2)}`).toBeLessThan(0.05); far = Math.max(far, Math.hypot(...now.at.map((v, i) => v - rest.at[i]))); was = now; }
      expect(far, `${action} ${held} is seen`).toBeGreaterThan(0.08);
    }
  });
  it("raise the shield, aim the bow and vanish in sleep", () => {
    const shield = (t: number) => holdsOf(a("block", t, { offhand: "shield" }), "iron_sword").L!.at[0];
    expect(shield(0.2)).toBeGreaterThan(shield(0) + 0.15);
    const slack = holdsOf(a("idle"), "bow"), drawn = holdsOf(a("shoot", 0, { draw: 1 }), "bow"); expect(slack.R).toBeNull(); expect(drawn.R!.at[2]).toBeLessThan(drawn.L!.at[2]);
    expect(holdsOf(a("rest"), "bread")).toEqual({ R: null, L: null }); expect(holdsOf(a("glide"), null).L).not.toBeNull();
  });
  it("raise a shield in the right hand like one in the left, mirrored", () => {
    const right = (t: number) => holdsOf(a("block", t), "shield").R!, left = (t: number) => holdsOf(a("block", t, { offhand: "shield" }), "iron_sword").L!;
    for (const t of [0, 0.06, 0.3]) { expect(right(t).at).toEqual([-left(t).at[0], left(t).at[1], left(t).at[2]]); expect(right(t).far[2]).toBeCloseTo(left(t).far[2], 9); }
    expect(right(0).at[0] - right(0.3).at[0]).toBeGreaterThan(0.15);
    // With one in each hand only the right one goes up, as only it is asked.
    expect(holdsOf(a("block", 0.3, { offhand: "shield" }), "shield").L!.at[0]).toBeLessThan(-0.3);
  });
  it("draw what they hold smaller and nearer before a wall, so that nothing dips into it and nobody sees the change", async () => {
    const view = { aspect: 16 / 9, touch: false, calm: true }, still = { x: 0, y: 0, roll: 0, dip: 0, draw: 0 } as never, eye = { x: 0, y: 1.6, z: 0, yaw: 0, pitch: 0, fov: 70 } as never;
    const wall = (off: number) => (_x: number, _y: number, z: number, far: number) => { const t = z < 0 ? off / -z : Infinity; return t <= far ? t : Infinity; };
    for (const level of [1, 3, 4]) {
      const arms = new OwnArms(await modelFor("player", level), kit), one = { ...someone("idle"), stride: 0 } as ActorView;
      for (const held of ["iron_pickaxe", "iron_sword", "torch", "shield", "dirt"]) {
        const free = arms.pose(one, eye, held, still, { ...view, room: wall(9) }).R!, close = arms.pose(one, eye, held, still, { ...view, room: wall(0.3) }).R!;
        expect(close.zoom, `${held} at level ${level}`).toBeLessThanOrEqual(free.zoom); expect(close.zoom).toBeGreaterThan(free.zoom * 0.35);
        // The fist stays at the same place of the picture.
        expect(close.place.x / close.place.z, held).toBeCloseTo(free.place.x / free.place.z, 5); expect((close.place.y - 1.6) / close.place.z).toBeCloseTo((free.place.y - 1.6) / free.place.z, 5);
if (held === "iron_pickaxe" || held === "iron_sword") expect(free.zoom - close.zoom).toBeGreaterThan(0.02);
      }
    }
  });
  it("keep every end of it out of the wall right before one's nose, at rest and through a whole swing, in every look but Real", async () => {
    const view = { aspect: 16 / 9, touch: false, calm: true, room: (_x: number, _y: number, z: number, far: number) => (z < 0 && 0.3 / -z <= far ? 0.3 / -z : Infinity) }, eye = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, fov: 70 } as never, still = { x: 0, y: 0, roll: 0, dip: 0, draw: 0 } as never;
    const p = new THREE.Vector3(), q = new THREE.Quaternion();
    for (const [look, level] of [["pixel", 1], ["voxel", 3], ["toon", 4]] as const) {
      const arms = new OwnArms(await modelFor("player", level), kit);
      for (const key of ["iron_pickaxe", "iron_axe", "iron_sword", "iron_shovel", "iron_hoe", "torch", "shield", "bow", "dirt", "oak_door", "ladder", "bread", "bucket", "lantern"]) {
        const { position } = buildLook(itemModel(key).sculpt, look).solid;
        for (const t of key === "bow" || key === "shield" ? [0] : [-1, 0, 0.08, 0.16, 0.22, 0.3]) {
          const hands = arms.pose({ ...someone(t < 0 ? "idle" : "dig"), actionTime: Math.max(0, t), stride: 0 }, eye, key, still, view), side = hands.R ? "R" : "L", at = placeIn(hands[side]!, itemModel(key), side); let deep = 0;
          if (key === "bow" || key === "shield") at.zoom *= 0.7;
          for (let i = 0; i < position.length; i += 3) deep = Math.min(deep, p.set(position[i], position[i + 1], position[i + 2]).multiplyScalar(at.zoom).applyQuaternion(q.set(...at.spin)).add(p.clone().set(...at.place)).z);
          expect(-deep, `${look} ${key} at ${t}`).toBeLessThan(0.3);
        }
      }
    }
  }, 60_000);
  it("go down a little when one lands in Real, and come back without a swing over the top", async () => {
    const model = await modelFor("player", 5), arms = new OwnArms(model, kit), feel = new HandFeel(), c = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, fov: 70 }, ys: number[] = [], view = { aspect: 16 / 9, touch: false, calm: false };
    // A fall of one block takes 0.29 s and ends at 7 m/s.
    for (let i = 0; i < 150; i++) { const t = i / 60, rise = t > 1 && t < 1.29 ? -24 * (t - 1) : 0; ys.push(arms.pose(someone("idle"), c, null, feel.update(t, c, rise, null, false).now, view).R!.place.y); }
    const rest = ys.at(-1)!, low = Math.min(...ys), high = Math.max(...ys); expect(rest - low).toBeGreaterThan(0.01); expect(rest - low).toBeLessThan(0.04); expect(high - rest).toBeLessThan(0.006);
  });
  it("sit further in and smaller on a narrow screen, and above the buttons of a touch screen", () => {
    const wide = seatOf(16 / 9, false), narrow = seatOf(9 / 19, true); expect(narrow.size).toBeLessThan(wide.size); expect(narrow.wide).toBeLessThan(wide.wide * 0.6); expect(narrow.up).toBeGreaterThan(wide.up);
  });
});
