/**
 * A fist in the Real look as the picture shows it: round the handle of a shield, and round every haft in an upright picture. A fist straight
 * ahead of the eye is seen along the edge where its fingers end, so what counts is how much of the handle they cover there.
 */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { STRIKE_SECONDS } from "../../src/contract";
import { HandFeel } from "../../src/actors/draw/stage";
import { Grips } from "../../src/actors/people/grip";
import { holdsOf } from "../../src/actors/people/hand-poses";
import { FURTHER, OwnArms } from "../../src/actors/people/own";
import { armOf, boneAt, EYE, firstOfSleeve, HELD, mainBone, PALM, senseOf, shoot, thingOf, THUMB, told, type Posed } from "./arms-kit";
import { modelFor, moves, someone } from "./people-kit";

type Side = "R" | "L";
/** The pictures of a desk and of a phone held upright, with the lens that `App` gives them. */
const VIEWS = { wide: { aspect: 16 / 9, touch: false, size: { wide: 1600, tall: 900, fov: 72 } }, tall: { aspect: 412 / 876, touch: true, size: { wide: 824, tall: 1752, fov: 72 + (1 - 412 / 876) * 26 } } } as const;
type View = (typeof VIEWS)[keyof typeof VIEWS];
const HAFTS = ["iron_sword", "iron_pickaxe", "iron_axe", "torch"] as const;
/** As in `own-arms-real.test.ts`, millimetres: how deep a palm and a finger may give way, and how far off the nearest skin of a finger may be. */
const BED = -10, PAD = -6, OFF = 2.5;
/** A wrist gives way by this much, degrees, and then the forearm comes round. `cut` looks at what that costs. */
const WRIST = 35;
const look = (view: View, side: Side, held: string | null, act: ReturnType<typeof someone>, body: "player" | "second", small = false): Promise<Posed> => armOf(held, { act, side, body, small, aspect: view.aspect, touch: view.touch, camera: { ...EYE, fov: view.size.fov } });

/** How near each finger, the thumb last, and the palm come to what is held, or to the part of it that `only` names, millimetres. */
function contact(p: Posed, key: string, side: Side, only?: string): { fingers: number[]; palm: number } {
  const sleeve = firstOfSleeve(p), sense = senseOf(p.hands[side]!, key, side, only), near = [9, 9, 9, 9, 9, 9], wrist = Math.abs(p.model.bones.find((b) => b.name === `hand${side}`)!.at[0]);
  for (const i of new Set(p.index as unknown as Iterable<number>)) { if (i >= sleeve || Math.abs(p.rest[i * 3]) < wrist + 0.03) continue; const f = p.model.bones[mainBone(p, i)].finger, n = f ? (f.thumb ? 4 : f.nth) : 5; near[n] = Math.min(near[n], sense(p.at[i * 3], p.at[i * 3 + 1], p.at[i * 3 + 2]) * 1000); }
  return { fingers: near.slice(0, 5), palm: near[5] };
}
/** The share of the handle beside the fingers that each of them covers, the thumb last. `land`: points of the land that show through the closed hand. `through`: skin behind the cuff. */
function seen(p: Posed, key: string, side: Side, view: View, only?: string): { over: number[]; land: number; through: number } {
  const hand = p.hands[side]!, box = side === "L" ? [0, 0.5, 0.6, 1] : [0.4, 0.5, 1, 1], { s, is } = told(p, thingOf(hand, key, side), box, view.size), bare = shoot([thingOf(hand, key, side, only)], { ...view.size, box }), cuff = Math.abs(p.model.bones.find((b) => b.name === `hand${side}`)!.at[0]) + 0.004;
  let x0 = s.wide, x1 = 0, y0 = s.tall, y1 = 0, through = 0, handle = 0, land = 0;
  for (let o = 0; o < s.hit.length; o++) { const n = is(o); if (n > HELD && n <= PALM && s.along[o] < cuff) through++; if (n > HELD && n <= THUMB) { const x = o % s.wide, y = Math.floor(o / s.wide); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }
  // Land that no path from the rim of the hand reaches is a window in it.
  const over = [0, 0, 0, 0, 0], free = new Uint8Array(s.hit.length), todo: number[] = [], visit = (x: number, y: number): void => { const o = y * s.wide + x; if (x < x0 || x > x1 || y < y0 || y > y1 || free[o] || is(o) >= 0) return; free[o] = 1; todo.push(x, y); };
  for (let x = x0; x <= x1; x++) { visit(x, y0); visit(x, y1); } for (let y = y0; y <= y1; y++) { visit(x0, y); visit(x1, y); }
  while (todo.length) { const y = todo.pop()!, x = todo.pop()!; visit(x + 1, y); visit(x - 1, y); visit(x, y + 1); visit(x, y - 1); }
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const o = y * s.wide + x, n = is(o); if (n < 0 && !free[o]) land++; if (bare.hit[o]) { handle++; if (n > HELD && n <= THUMB) over[n - 1]++; } }
  return { over: over.map((n) => n / handle), land, through };
}
/** How far the hand leans over against the forearm, degrees. */
function wristOf(p: Posed, side: Side): number {
  const hand = boneAt(p, `hand${side}`), fore = hand.clone().sub(boneAt(p, `forearm${side}`)), m = p.bones.subarray(p.model.bones.findIndex((b) => b.name === `hand${side}`) * 12);
  return (fore.angleTo(hand.clone().set(m[0], m[4], m[8]).multiplyScalar(side === "L" ? 1 : -1)) * 180) / Math.PI;
}
/** Corners at the open end of the sleeve that lie in the picture. */
function cut(p: Posed, view: View): number {
  const half = Math.tan((view.size.fov * Math.PI) / 360), from = firstOfSleeve(p), all = [...new Set(p.index as unknown as Iterable<number>)].filter((i) => i >= from), end = Math.min(...all.map((i) => Math.abs(p.rest[i * 3]))) + 0.012; expect(all.length).toBeGreaterThan(200);
  return all.filter((i) => { const x = p.at[i * 3], y = p.at[i * 3 + 1], z = -p.at[i * 3 + 2]; return Math.abs(p.rest[i * 3]) < end && z > 0.02 && Math.abs(x / z) < half * view.aspect && Math.abs(y / z) < half; }).length;
}
const sum = (l: readonly number[]): number => l.reduce((a, b) => a + b, 0);
function holds(p: Posed, key: string, side: Side, name: string, bed = BED, only?: string): void {
  const { fingers, palm } = contact(p, key, side), on = only ? contact(p, key, side, only) : { fingers, palm }; expect(Math.min(...fingers), `${name}: the deepest finger`).toBeGreaterThan(PAD); expect(palm, `${name}: the palm`).toBeGreaterThan(bed);
  expect(Math.max(...on.fingers), `${name}: the furthest finger`).toBeLessThan(OFF); expect(on.palm, `${name}: the palm`).toBeLessThan(0);
}

describe("a fist behind a shield", () => {
  it.each([["wide", "player"], ["wide", "second"], ["tall", "player"], ["tall", "second"]] as const)("covers the handle with every finger, at rest and raised, in a %s picture of %s", async (name, body) => {
    const view = VIEWS[name], close = Grips.of(await modelFor(body, 5)).on("L", "shield")!, now = close.turn!;
    for (const [side, action] of [["L", "idle"], ["L", "block"], ["R", "block"]] as const) {
      const ask = (): Promise<Posed> => look(view, side, side === "L" ? "iron_sword" : "shield", someone(action, { offhand: side === "L" ? "shield" : null }), body), p = await ask(), { over, through } = seen(p, "shield", side, view, "grip"), what = `${side} ${action}`;
      for (const [n, share] of over.entries()) expect(share, `${what}: finger ${n}`).toBeGreaterThan(0.05); expect(sum(over.slice(0, 4)), `${what}: the fingers`).toBeGreaterThan(0.42);
      expect(wristOf(p, side), what).toBeLessThan(WRIST); if (action === "block") holds(p, "shield", side, what, BED, "grip");
      // KNOWN GAP: `arms.ts` weaves no left sleeve for the second body, so there is no cuff to look at. Drop this condition once it does.
      if (body !== "second" || side === "R") { expect(through, what).toBeLessThan(12); expect(cut(p, view), what).toBe(0); }
      // The same fist, turned back to where it was before.
      if (side === "L") { close.turn = 0; try { expect(sum(seen(await ask(), "shield", side, view, "grip").over.slice(0, 4)), `${what}: before`).toBeLessThan(sum(over.slice(0, 4)) * 0.85); } finally { close.turn = now; } }
    }
  });
  it("stands the same way round the handle while its fit is still being worked out", async () => {
    // In a game a frame has a few milliseconds for this. The hand swung round by the whole turn when the first shield ever was fitted.
    const model = { ...await modelFor("player", 5) }, kit = moves(), feel = new HandFeel().now, view = { aspect: 16 / 9, touch: false, calm: true }, bone = model.bones.findIndex((b) => b.name === "handL") * 12, out = new Float32Array(model.bones.length * 12), m = new THREE.Matrix4();
    new OwnArms(model, kit).pose(someone("idle"), EYE, "iron_sword", feel, view);
    const arms = new OwnArms(model, kit, true, 0.5), grips = Grips.of(model), known = (): boolean => { grips.allow(-1); return grips.on("L", "shield") !== null; }; let was: THREE.Quaternion | null = null, most = 0, frames = 0;
    for (let after = 0; after < 3 && frames < 20000; frames++) {
      arms.pose(someone("idle", { offhand: "shield" }), EYE, "iron_sword", feel, view); arms.write(out, 0); const o = out.subarray(bone), k = 1 / Math.hypot(o[0], o[4], o[8]);
      const q = new THREE.Quaternion().setFromRotationMatrix(m.set(o[0] * k, o[1] * k, o[2] * k, 0, o[4] * k, o[5] * k, o[6] * k, 0, o[8] * k, o[9] * k, o[10] * k, 0, 0, 0, 0, 1)); if (was) most = Math.max(most, q.angleTo(was)); was = q; if (known()) after++;
    }
    expect(frames).toBeGreaterThan(5); expect(most).toBeLessThan(0.02);
  });
  it("strikes alone: what the left hand holds meanwhile stays as it was, to the point", async () => {
    const model = await modelFor("player", 5), feel = new HandFeel().now;
    for (const { aspect, touch } of [VIEWS.wide, VIEWS.tall]) for (const offhand of ["torch", "iron_pickaxe", "shield", "lantern", "apple", "stone", "wheat"]) {
      const arms = new OwnArms(model, moves()), out = new Float32Array(model.bones.length * 12), mine = model.bones.flatMap((b, i) => (b.name === "handL" || b.finger?.side === 1 ? [i] : []));
      const pose = (action: "idle" | "strike", actionTime: number) => { const { L, R } = arms.pose(someone(action, { actionTime, offhand }), EYE, "shield", feel, { dt: 1 / 60, aspect, touch, calm: true }); arms.write(out, 0); return { L: L!, R: R!, bones: mine.flatMap((b) => [...out.subarray(b * 12, b * 12 + 12)]) }; };
      const rest = pose("idle", 1); let far = 0;
      for (let t = 0; t <= STRIKE_SECONDS; t += 1 / 60) {
        const now = pose("strike", t), name = `${offhand} at ${t.toFixed(3)}, aspect ${aspect.toFixed(2)}`; far = Math.max(far, now.R.place.distanceTo(rest.R.place) / now.R.zoom);
        expect(now.L.spin.angleTo(rest.L.spin), name).toBeLessThan(1e-6); expect(now.L.place.distanceTo(rest.L.place), name).toBeLessThan(1e-9);
        for (const [i, v] of now.bones.entries()) expect(v, name).toBeCloseTo(rest.bones[i], 6);
      }
      expect(far, "the shield itself strikes").toBeGreaterThan(0.25);
    }
    // The other looks keep the blow they had.
    expect(holdsOf(someone("strike", { actionTime: 0.1, offhand: "torch" }), "shield").L).toEqual(holdsOf(someone("idle", { offhand: "apple" }), "shield").L);
  });
  it("and on a haft that has no bar in it, a turn is there from the start as well", async () => {
    const grips = Grips.of({ ...await modelFor("player", 5) }); expect(grips.ready("R")).toBeTruthy();
    for (const key of ["shears", "grapple", "iron_sword"]) { grips.allow(-1); expect(grips.on("R", key, FURTHER), key).toBeNull(); const early = grips.first("R", key, FURTHER)!; grips.allow(Infinity); expect(early.turn, key).toBe(grips.on("R", key, FURTHER)!.turn); expect(early.turn, key).toBeGreaterThan(0.9); }
    grips.allow(-1); expect(grips.on("R", "apple")).toBeNull(); expect(grips.first("R", "apple")).toBeNull();
  });
});

describe("a fist round a haft in an upright picture", () => {
  // The body of a phone has far fewer corners, and between them stay a few points of a phone's own size.
  it.each([["player", false, 10], ["second", false, 10], ["player", true, 25], ["second", true, 25]] as const)("of %s (small: %s) covers it, and no land shows between thumb and haft", async (body, small, most) => {
    for (const key of HAFTS) {
      const p = await look(VIEWS.tall, "R", key, someone("idle"), body, small), { over, land, through } = seen(p, key, "R", VIEWS.tall);
      // It was 0.15 on a pickaxe. The land came to 20 points beside a sword and 77 beside a pickaxe, and to 160 and 127 on a phone.
      expect(sum(over.slice(0, 4)), `${key}: the fingers`).toBeGreaterThan(0.27); expect(over[4], `${key}: the thumb`).toBeGreaterThan(0.03); expect(land, `${key}: land`).toBeLessThan(most);
      expect(through, key).toBeLessThan(12); expect(wristOf(p, "R"), key).toBeLessThan(WRIST); expect(cut(p, VIEWS.tall), key).toBe(0);
      // The slim oval of a sword lies half a millimetre deeper in the palm than in a wide picture.
      holds(p, key, "R", key, BED - 1);
    }
  });
  it("keeps its hold in a blow and on the left", async () => {
    for (const act of [someone("strike", { actionTime: 0.09 }), someone("dig", { actionTime: 0.2 })]) { const p = await look(VIEWS.tall, "R", "iron_pickaxe", act, "player"); holds(p, "iron_pickaxe", "R", act.action); expect(wristOf(p, "R"), act.action).toBeLessThan(WRIST); expect(cut(p, VIEWS.tall), act.action).toBe(0); }
    const left = await look(VIEWS.tall, "L", null, someone("idle", { offhand: "torch" }), "player"), { land, through } = seen(left, "torch", "L", VIEWS.tall); holds(left, "torch", "L", "left torch"); expect(land).toBeLessThan(10); expect(through).toBeLessThan(12); expect(cut(left, VIEWS.tall)).toBe(0);
  });
  it("is a fit of its own for a haft alone, and leaves the one of a wide picture as it was", async () => {
    const grips = Grips.of(await modelFor("player", 5)), wide = grips.on("R", "iron_sword")!; expect(wide.turn! * 180 / Math.PI).toBeCloseTo(20, 9);
    expect(grips.on("R", "iron_sword", FURTHER)!.turn).toBeCloseTo(wide.turn! + FURTHER, 9); expect(grips.on("R", "iron_sword")).toBe(wide);
    for (const key of ["apple", "lantern", "shield"]) expect(grips.on("R", key, FURTHER), key).toBe(grips.on("R", key));
  });
});
