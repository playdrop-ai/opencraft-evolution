/** Blows of a maker as others see them: the drawn edge is on the point that was aimed at when the rules say so, by joints alone. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { DIG_AT, DIG_SWING, STRIKE_AT, STRIKE_SECONDS, type ActorView, type StyleId } from "../../src/contract";
import { itemModel } from "../../src/actors/items";
import { buildLook } from "../../src/actors/mesh/build";
import { LEVEL } from "../../src/actors/people/cast";
import { placeIn } from "../../src/actors/people/hold";
import type { PersonModel } from "../../src/actors/people/model";
import { Mover } from "../../src/actors/people/motion";
import { SOCKET, worldOf, type Stand } from "../../src/actors/people/skin";
import { edgeOf, heldEdge } from "../../src/actors/people/strike-edge";
import { modelFor, moves, someone } from "./people-kit";

const kit = moves(), { J, RestSkeleton } = kit.module, LOOKS: StyleId[] = ["pixel", "voxel", "toon", "real"], BODIES = ["player", "second"] as const;
const DEEDS = [["strike", "iron_sword"], ["strike", "iron_axe"], ["dig", "iron_pickaxe"], ["dig", "iron_axe"]] as const;
const deg = (r: number): number => (r * 180) / Math.PI, standOf = (a: ActorView): Stand => ({ x: a.x, y: a.y, z: a.z, yaw: a.yaw + Math.PI, zoom: 1 });
const blowAt = (act: string): number => (act === "dig" ? DIG_AT : STRIKE_AT);

/** The tool as the layer draws it: from the matrices of the hand, through `placeIn`, and nothing of the solver. */
function tool(mover: Mover, a: ActorView) {
  const place = new THREE.Vector3(), spin = new THREE.Quaternion(), stand = standOf(a); worldOf(mover, stand, J.handR, mover.model.sockets.handR, place, spin);
  const spot = placeIn({ place, spin: spin.multiply(SOCKET.R), zoom: 1, bodyLevel: mover.model.level }, itemModel(a.held!), "R"), turn = new THREE.Quaternion(...spot.spin), at = new THREE.Vector3(...spot.place);
  return { size: spot.zoom, fist: place, into: (p: THREE.Vector3): THREE.Vector3 => p.clone().sub(at).applyQuaternion(turn.clone().invert()).divideScalar(spot.zoom), out: (p: THREE.Vector3): THREE.Vector3 => p.clone().applyQuaternion(turn).add(at), edge: new THREE.Vector3(0, 0, 1).applyQuaternion(turn), haft: new THREE.Vector3(0, 1, 0).applyQuaternion(turn) };
}
/** Distance from a point of the world to the part of the tool that cuts. */
function gap(mover: Mover, a: ActorView, c: THREE.Vector3): number {
  const e = edgeOf(a.held!, mover.model.level), t = tool(mover, a), p = t.into(c); return t.size * p.distanceTo(new THREE.Vector3(0, Math.max(e.low, Math.min(e.high, p.y)), e.out));
}
const ahead = (a: ActorView, pitch: number, d: number): THREE.Vector3 => new THREE.Vector3(a.x - Math.sin(a.yaw) * Math.cos(pitch) * d, a.y + 1.62 + Math.sin(pitch) * d, a.z - Math.cos(a.yaw) * Math.cos(pitch) * d);
/** Somebody who carried the tool, then swings up to a moment. */
function swung(model: PersonModel, a: ActorView, until: number, fps = 60, first = 0): Mover {
  const mover = new Mover(kit, model, null, 3); mover.step({ ...a, action: "idle", actionTime: 0 }, 1); for (let i = 0; i < 3; i++) mover.step({ ...a, action: "idle", actionTime: i / 60 }, 1 / 60);
  for (let t = first; t < until - 1e-6; t += 1 / fps) mover.step({ ...a, actionTime: t }, 1 / fps);
  mover.step({ ...a, actionTime: until }, 1 / fps); return mover;
}
const bend = (mover: Mover, a: number, b: number, c: number): number => { const { pos } = mover.fk; return deg(pos[b]!.clone().sub(pos[a]!).angleTo(pos[c]!.clone().sub(pos[b]!))); };
const wrist = (mover: Mover): number => deg(mover.fk.pos[J.handR]!.clone().sub(mover.fk.pos[J.forearmR]!).angleTo(new THREE.Vector3(-1, 0, 0).applyQuaternion(mover.fk.rot[J.handR]!)));

/** No arm is longer than it is, nothing is bent the wrong way, and the feet stay where one stands. */
function sound(mover: Mover, name: string): void {
  const { fk: { pos }, model: { skeleton, level }, pose } = mover;
  for (const [a, b] of [[J.shoulderR, J.armR], [J.armR, J.forearmR], [J.forearmR, J.handR], [J.upLegL, J.legL], [J.legL, J.footL], [J.upLegR, J.legR], [J.legR, J.footR]]) expect(pos[a]!.distanceTo(pos[b]!), `${name}: a bone keeps its length`).toBeCloseTo(skeleton.offset[b]!.length(), 3);
  for (const q of pose.rot) expect(q.length(), name).toBeCloseTo(1, 3);
  if (level > 1) { expect(bend(mover, J.armR, J.forearmR, J.handR), `${name}: the elbow is never straight`).toBeGreaterThan(18); expect(wrist(mover), `${name}: the wrist`).toBeLessThan(61); }
  expect(pose.root.length(), `${name}: the hips stay over the feet`).toBeLessThan(0.46 * skeleton.legLen);
}

describe("a blow of a maker", () => {
  it.each(LOOKS)("has its edge on the point at the tick of the contact in %s, near and far, up and down", async (style) => {
    let landed = 0;
    for (const body of BODIES) for (const [act, held] of DEEDS) for (const pitch of [-1.4, -1, -0.6, -0.25, 0, 0.35, 0.8]) for (const d of [0.6, 0.85, 1.1, 1.35, 1.6, 2.2, 3.2]) {
      const a = someone(act, { held, pitch, x: 12.3, y: 40, z: -7.7, yaw: 0.8 }), c = ahead(a, pitch, d); c.y = Math.max(c.y, a.y);
      // What is inside one's own body is not aimed at.
      if (Math.hypot(c.x - a.x, c.z - a.z) < 0.32 && c.y > a.y + 0.02) continue;
      const mover = swung(await modelFor(body, LEVEL[style]), { ...a, contact: c }, blowAt(act)), { short } = mover.striker!.report, name = `${style} ${body} ${act} ${held} pitch ${pitch} at ${d}`, off = gap(mover, a, c);
      sound(mover, name);
      // Every look and every tool gets to all that is about as far as a block beside one, up to 1.1 m from the eyes, and overhead up to 0.6 m.
      if (d <= (pitch > 0 ? 0.6 : 1.1)) expect(short, `${name}: within reach`).toBe(0);
      if (short === 0) { landed++; expect(off, name).toBeLessThan(0.004); } else expect(Math.abs(off - short), `${name}: as near as it says`).toBeLessThan(0.03);
    }
    expect(landed).toBeGreaterThan(140);
  }, 60_000);

  it("touches it with the mesh that is drawn, not only with a number", async () => {
    const tri = new THREE.Triangle(), near = new THREE.Vector3();
    for (const style of LOOKS) for (const [act, held] of DEEDS) {
      const { position, index } = buildLook(itemModel(held).sculpt, style, 0).solid, a = someone(act, { held }), c = ahead(a, -0.2, 1.1), p = tool(swung(await modelFor("player", LEVEL[style]), { ...a, contact: c }, blowAt(act)), a).into(c); let off = Infinity;
      for (let k = 0; k < index.length; k += 3) { tri.a.fromArray(position, index[k] * 3); tri.b.fromArray(position, index[k + 1] * 3); tri.c.fromArray(position, index[k + 2] * 3); if (tri.getArea() > 1e-10) off = Math.min(off, tri.closestPointToPoint(p, near).distanceTo(p)); }
      expect(off, `${style} ${held}`).toBeLessThan(0.016);
    }
  });

  it("winds up, cuts edge first, bites, and goes on past it, in the time of the rules", async () => {
    for (const style of LOOKS) {
      const a = someone("strike", { held: "iron_sword" }), c = ahead(a, -0.1, 1.15), model = await modelFor("player", LEVEL[style]), e = heldEdge("iron_sword", LEVEL[style]), seen: { p: THREE.Vector3; edge: THREE.Vector3; off: number; hips: number }[] = [];
      const mover = swung(model, { ...a, contact: c }, 0), land = new THREE.Vector3(0, 0, e.out);
      for (let n = 1; n <= 21; n++) { mover.step({ ...a, contact: c, actionTime: n / 60 }, 1 / 60); land.y = mover.striker!.report.at; const t = tool(mover, a); seen[n] = { p: t.out(land), edge: t.edge, off: gap(mover, a, c), hips: mover.fk.pos[J.hips]!.z }; sound(mover, `${style} frame ${n}`); }
      const top = Math.max(seen[2].p.y, seen[3].p.y); expect(top, `${style} raised`).toBeGreaterThan(c.y + 0.25); expect(Math.min(seen[2].p.z, seen[3].p.z), `${style} behind`).toBeLessThan(0.45);
      for (const n of [4, 5]) expect(seen[n].p.clone().sub(seen[n - 1].p).normalize().dot(seen[n - 1].edge.clone().add(seen[n].edge).normalize()), `${style} edge first, frame ${n}`).toBeGreaterThan(0.6);
      expect(seen[5].hips - Math.min(seen[2].hips, seen[1].hips), `${style} weight`).toBeGreaterThan(0.07 * model.skeleton.legLen);
      expect(seen[4].off, `${style} still on its way`).toBeGreaterThan(0.2); expect(seen[5].off).toBeLessThan(0.004); for (const n of [6, 7]) expect(seen[n].off, `${style} stays in, frame ${n}`).toBeLessThan(0.03);
      expect(seen[11].off, `${style} past it`).toBeGreaterThan(0.3); expect(seen[11].p.y).toBeLessThan(c.y - 0.2); expect(seen[11].p.x, "to the left").toBeGreaterThan(0.1);
      // Home again: nothing of it is left at the end.
      const still = new Mover(kit, model, null, 3); still.step({ ...a, action: "idle" }, 1); expect(tool(mover, a).fist.distanceTo(tool(still, a).fist), `${style} carries again`).toBeLessThan(0.06);
    }
  });

  it("is on the point at that tick at every frame rate, and for a friend who is only seen half way through", async () => {
    const model = await modelFor("player", 5);
    for (const [act, held] of DEEDS) for (const fps of [20, 30, 50, 60, 90, 144, 240]) for (const first of [0, 0.03, 0.06]) { const a = someone(act, { held }), c = ahead(a, -0.4, 1.2); expect(gap(swung(model, { ...a, contact: c }, blowAt(act), fps, first), a, c), `${held} at ${fps} from ${first}`).toBeLessThan(0.004); }
  });

  it("lands every stroke of digging, sticks, and comes round without a seam", async () => {
    for (const style of LOOKS) for (const held of ["iron_pickaxe", "iron_axe"]) {
      const a = someone("dig", { held }), c = ahead(a, -0.5, 1.2), mover = swung(await modelFor("player", LEVEL[style]), { ...a, contact: c }, 0), feet = mover.fk.pos[J.footR]!.clone(); let was: THREE.Vector3 | null = null, high = 0;
      const steps = Math.round((DIG_SWING * 3) / 0.005);
      for (let n = 1; n <= steps; n++) {
        const t = n * 0.005, phase = t % DIG_SWING; mover.step({ ...a, contact: c, actionTime: t }, 0.005); const off = gap(mover, a, c), { fist } = tool(mover, a);
        if (Math.abs(phase - DIG_AT) < 1e-6) expect(off, `${style} ${held} at ${t.toFixed(3)}`).toBeLessThan(0.004); else if (phase > DIG_AT && phase < DIG_AT + 0.03) expect(off, `${style} ${held} sticks at ${t.toFixed(3)}`).toBeLessThan(0.03);
        // Fourteen metres a second is what a fist does in a hard stroke.
        if (t > 0.08) { if (was) expect(fist.distanceTo(was), `${style} ${held} jumps at ${t.toFixed(3)}`).toBeLessThan(0.07); high = Math.max(high, off); } was = fist.clone();
      }
      expect(high, `${style} ${held} is lifted`).toBeGreaterThan(0.6); expect(Math.hypot(mover.fk.pos[J.footR]!.x - feet.x, mover.fk.pos[J.footR]!.z - feet.z), "the back foot stays").toBeLessThan(0.05);
    }
  });

  it("follows a target that comes nearer, and lets go of it once it is hit", async () => {
    const model = await modelFor("second", 5), a = someone("strike", { held: "iron_sword" }), mover = swung(model, { ...a, contact: ahead(a, 0, 1.5) }, 0), at = (t: number): THREE.Vector3 => ahead(a, 0, 1.5 - 3 * t);
    for (let n = 1; n <= 5; n++) mover.step({ ...a, contact: at(n / 60), actionTime: n / 60 }, 1 / 60);
    const hit = at(STRIKE_AT); expect(gap(mover, a, hit)).toBeLessThan(0.004);
    // Knocked back, flashing: the blade does not fly after it, and a target that is gone changes nothing.
    mover.step({ ...a, hurt: 1, contact: ahead(a, 0, 2.6), actionTime: 6 / 60 }, 1 / 60); expect(gap(mover, a, hit)).toBeLessThan(0.03);
    mover.step({ ...a, hurt: 0.8, contact: undefined, actionTime: 7 / 60 }, 1 / 60); expect(gap(mover, a, hit)).toBeLessThan(0.03);
  });

  it("does not jump when the point is lost, or only comes from the room, in the middle of a swing", async () => {
    const jumps: string[] = [], rushed: string[] = [];
    for (const style of LOOKS) for (const [act, held] of DEEDS) {
      const model = await modelFor("player", LEVEL[style]), a = someone(act, { held, pitch: -0.15 }), c = ahead(a, -0.15, 2.3), frames = act === "dig" ? 25 : 20;
      // The tip of the tool, frame by frame, with the point known up to a frame or from it on.
      const run = (given: (n: number) => boolean): THREE.Vector3[] => { const mover = swung(model, { ...a, contact: given(0) ? c : undefined }, 0), e = heldEdge(held, LEVEL[style]), tip = new THREE.Vector3(0, e.high, e.out); return Array.from({ length: frames }, (_, i) => { mover.step({ ...a, contact: given(i + 1) ? c : undefined, actionTime: (i + 1) / 60 }, 1 / 60); return tool(mover, a).out(tip); }); };
      const most = (p: THREE.Vector3[], n: number): number => p[n - 1].distanceTo(p[n - 2]), always = run(() => true), never = run(() => false);
      // The last two frames before the blow have to make up whatever is left, or the edge would miss. Told at the very tick,
      // both ends of that frame are given and nothing can be shared out: measured, the tip is then up to 1.21 times as quick as in the quickest frame of a whole swing.
      const last = Math.floor(blowAt(act) * 60 + 1e-6), quickest = Math.max(...always.slice(1).map((_, i) => Math.max(most(always, i + 2), most(never, i + 2))));
      for (const [name, given] of [["lost", (at: number) => (n: number) => n < at], ["late", (at: number) => (n: number) => n >= at]] as const) for (let at = 2; at <= frames; at++) {
        const p = run(given(at)), went = most(p, at), extra = went - Math.max(most(always, at), most(never, at)), what = `${style} ${act} ${held} ${name} at frame ${at}: `;
        const late = at === last || at === last - 1;
        if (!late && extra > 0.12) jumps.push(what + extra.toFixed(3)); if (late && went > quickest * 1.21) rushed.push(`${what}${went.toFixed(3)} over ${quickest.toFixed(3)}`);
      }
      // And it lands, however late it learns where.
      const to = ahead(a, -0.6, 1.05);
      for (let at = 0; at / 60 <= blowAt(act) + 1e-6; at++) {
        const mover = swung(model, { ...a, pitch: 0.2 }, 0); for (let n = 1; n / 60 < blowAt(act) - 1e-6; n++) mover.step({ ...a, pitch: 0.2, contact: n >= at ? to : undefined, actionTime: n / 60 }, 1 / 60);
        mover.step({ ...a, pitch: 0.2, contact: to, actionTime: blowAt(act) }, 1 / 60); expect(gap(mover, a, to), `${style} ${act} ${held} told at frame ${at}`).toBeLessThan(0.004);
      }
    }
    expect(jumps).toEqual([]); expect(rushed).toEqual([]);
  }, 60_000);

  it("goes where one looks when nothing is given", async () => {
    for (const style of LOOKS) for (const [act, held] of DEEDS) {
      let was = -9; for (const pitch of [-1.1, -0.5, 0, 0.5]) { const a = someone(act, { held, pitch }), mover = swung(await modelFor("player", LEVEL[style]), a, blowAt(act)), e = heldEdge(held, LEVEL[style]), p = tool(mover, a).out(new THREE.Vector3(0, mover.striker!.report.at, e.out)); expect(p.y, `${style} ${held} at ${pitch}`).toBeGreaterThan(Math.max(0, was + 0.15)); expect(p.z).toBeGreaterThan(0.3); expect(Math.abs(p.x)).toBeLessThan(0.15); was = p.y; }
    }
  });

  it("works on the move, hurt, in the air, with a shield, and from the back of a mount", async () => {
    const model = await modelFor("player", 5), base = { held: "iron_sword", yaw: 2.2, x: -4, z: 9 } as const;
    for (const more of [{ vx: 3 }, { vz: -4.3 }, { hurt: 0.7 }, { vy: 5 }, { offhand: "shield" }] as Partial<ActorView>[]) { const a = someone("strike", { ...base, ...more }), c = ahead(a, -0.2, 1.05), mover = swung(model, { ...a, contact: c }, STRIKE_AT); expect(gap(mover, a, c), JSON.stringify(more)).toBeLessThan(0.004); sound(mover, JSON.stringify(more)); }
    const a = someone("strike", base), up: Stand = { x: a.x + 0.2, y: a.y + 0.6, z: a.z - 0.3, yaw: a.yaw + Math.PI + 0.3, zoom: 1 }, c = ahead(a, -0.1, 1.2), mover = new Mover(kit, model, null, 3); mover.stand = up;
    mover.step({ ...a, action: "idle" }, 1); for (let n = 0; n <= 5; n++) mover.step({ ...a, contact: c, actionTime: n / 60 }, 1 / 60);
    expect(mover.striker!.report.short).toBe(0); expect(mover.striker!.edge("iron_sword", up, new THREE.Vector3()).distanceTo(c)).toBeLessThan(0.004);
  });

  it("breaks off without a jump, into standing and into the next blow", async () => {
    const model = await modelFor("player", 5), a = someone("dig", { held: "iron_pickaxe" }), c = ahead(a, -0.5, 1.2);
    for (const stop of [0.05, 0.12, DIG_AT, 0.3]) { const mover = swung(model, { ...a, contact: c }, stop); let was = tool(mover, a).fist; for (let n = 1; n < 30; n++) { mover.step({ ...a, action: "idle", actionTime: n / 60 }, 1 / 60); const now = tool(mover, a).fist; expect(now.distanceTo(was), `stopped at ${stop}, frame ${n}`).toBeLessThan(0.16); was = now; } }
    const s = someone("strike", { held: "iron_sword" }), again = swung(model, { ...s, contact: c }, 0.2); for (let n = 0; n <= 5; n++) again.step({ ...s, contact: c, actionTime: n / 60 }, 1 / 60); expect(gap(again, s, c)).toBeLessThan(0.004);
    expect(STRIKE_SECONDS).toBe(0.35);
  });

  it("fits the shapes that profiles of the kit bring: long and short arms, narrow and broad, tall and low hips", async () => {
    const real = await modelFor("player", 5);
    for (const [arms, wide, legs, palm] of [[0.86, 0.9, 0.94, 0.9], [0.94, 1.12, 1.05, 1.1], [1.1, 0.85, 1.06, 1], [1.15, 1.2, 0.9, 1.2]]) {
      const offsets = real.skeleton.offset.map((o, i) => { const v = o.clone(); if (i === J.forearmR || i === J.handR || i === J.forearmL || i === J.handL) v.multiplyScalar(arms); if (i === J.armR || i === J.armL) v.x *= wide; if ([J.legL, J.footL, J.legR, J.footR].includes(i)) v.multiplyScalar(legs); if (i === J.hips) v.y += (real.skeleton.legLen * (legs - 1)); return v; });
      const model = Object.create(real, { skeleton: { value: new RestSkeleton(offsets, real.skeleton.height) }, sockets: { value: { ...real.sockets, handR: real.sockets.handR.clone().multiplyScalar(palm) } } }) as PersonModel;
      for (const [act, held] of DEEDS) for (const pitch of [-1.2, -0.5, 0, 0.4]) for (const d of [0.8, 1.1, 1.3]) { const a = someone(act, { held, pitch }), c = ahead(a, pitch, d); if (Math.hypot(c.x, c.z) < 0.32) continue; const mover = swung(model, { ...a, contact: c }, blowAt(act)), { short } = mover.striker!.report, name = `arms ${arms} ${held} ${pitch} ${d}`; sound(mover, name); expect(Math.abs(gap(mover, a, c) - short), name).toBeLessThan(short ? 0.03 : 0.004); }
    }
  }, 60_000);

  it("leaves the dead and bare fists as they were", async () => {
    const dead = new Mover(kit, await modelFor("zombie", 5), "zombie", 3); expect(dead.striker).toBeNull();
    const fist = new Mover(kit, await modelFor("player", 5), null, 3); fist.step(someone("idle"), 1); fist.step(someone("strike", { actionTime: STRIKE_AT }), 1 / 60); expect(fist.animator.currentAction).toBe("punch");
  });
});
