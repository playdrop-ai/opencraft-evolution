/** One's own empty hand in the Real look: it hangs open and palm down, shows its thumb and each of its fingers, and is the same fist as ever before a blow lands. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { STRIKE_AT } from "../../src/contract";
import { HandFeel } from "../../src/actors/draw/stage";
import { OwnArms } from "../../src/actors/people/own";
import { armOf, boneAt, EYE, THUMB, told, type Posed } from "./arms-kit";
import { modelFor, moves, someone } from "./people-kit";

const BODIES = ["player", "second"] as const, view = { aspect: 16 / 9, touch: false, calm: true };
/** The three joints of a finger of the right hand, 0 to 3, or of the thumb, 4, in the axes of the eye and in metres of the body. */
function joints(p: Posed, n: number): THREE.Vector3[] {
  const all = p.model.bones.filter((b) => b.finger?.side === -1 && (n === 4 ? b.finger.thumb : !b.finger.thumb && b.finger.nth === n)).sort((a, b) => a.finger!.link - b.finger!.link);
  expect(all).toHaveLength(3); return all.map((b) => boneAt(p, b.name).divideScalar(p.hands.R!.zoom));
}
const wristOf = (p: Posed): THREE.Vector3 => boneAt(p, "handR").divideScalar(p.hands.R!.zoom);
/** How far a finger is bent at its knuckle and at its middle joint, in degrees. */
function bends(p: Posed, n: number): { knuckle: number; middle: number } {
  const [a, b, c] = joints(p, n), palm = a.clone().sub(wristOf(p)), first = b.clone().sub(a), second = c.clone().sub(b);
  return { knuckle: (palm.angleTo(first) * 180) / Math.PI, middle: (first.angleTo(second) * 180) / Math.PI };
}
/** A direction of the body at rest, as the hand carries it. */
function carried(p: Posed, axis: 0 | 1 | 2): THREE.Vector3 {
  const m = p.bones.subarray(p.model.bones.findIndex((b) => b.name === "handR") * 12); return new THREE.Vector3(m[axis], m[4 + axis], m[8 + axis]).normalize();
}

describe.each(BODIES)("the empty hand of %s", (body) => {
  it("hangs open, each finger bent a little, and closes to a fist", async () => {
    const open = await armOf(null, { body }), shut = await armOf(null, { body, act: someone("strike", { actionTime: STRIKE_AT }) });
    for (const n of [0, 1, 2, 3]) {
      const now = bends(open, n), then = bends(shut, n);
      // It was 40 to 57 degrees at the knuckles and 58 to 71 behind them: a paw.
      expect(now.knuckle, `knuckle ${n}`).toBeGreaterThan(8); expect(now.knuckle, `knuckle ${n}`).toBeLessThan(38); expect(now.middle, `middle ${n}`).toBeGreaterThan(16); expect(now.middle, `middle ${n}`).toBeLessThan(48);
      expect(then.knuckle, `fist ${n}`).toBeGreaterThan(55); expect(then.middle, `fist ${n}`).toBeGreaterThan(80);
    }
    expect(bends(open, 3).middle).toBeGreaterThan(bends(open, 0).middle + 3);
  });
  it("lies palm down and points ahead, with its back and its thumb to the eye", async () => {
    const p = await armOf(null, { body }), back = carried(p, 1), thumb = carried(p, 2), ahead = joints(p, 1)[0].sub(wristOf(p)).normalize();
    expect(back.y).toBeGreaterThan(0.7); expect(back.z).toBeGreaterThan(0.25); expect(thumb.x).toBeLessThan(-0.7); expect(thumb.z).toBeGreaterThan(0.2);
    expect(ahead.z).toBeLessThan(-0.6); expect(ahead.x).toBeLessThan(0); expect(ahead.y).toBeGreaterThan(0.1); expect(ahead.y).toBeLessThan(0.7);
  });
  it("shows its thumb, clear of the index finger, and every finger beside the next", async () => {
    const p = await armOf(null, { body }), { s, is } = told(p, null), count = new Array<number>(8).fill(0);
    for (let o = 0; o < s.hit.length; o++) if (s.hit[o]) count[is(o)]++;
    for (const [n, least] of [[1, 450], [2, 400], [3, 260], [4, 120], [THUMB, 650]] as const) expect(count[n], `part ${n}`).toBeGreaterThan(least);
    const thumb = joints(p, 4)[2], [knuckle, middle] = joints(p, 0), near = new THREE.Line3(knuckle, middle).closestPointToPoint(thumb, true, new THREE.Vector3()).distanceTo(thumb);
    expect(near).toBeGreaterThan(0.03); expect(near).toBeLessThan(0.08);
    // Between the last joint of the thumb and the middle one of the index finger the land shows through.
    const { zoom } = p.hands.R!, f = 450 / Math.tan((35 * Math.PI) / 180), spot = (v: THREE.Vector3): readonly [number, number] => { const z = -v.z * zoom; return [800 + ((v.x * zoom) / z) * f - 960, 450 - ((v.y * zoom) / z) * f - 495]; };
    const a = spot(thumb), b = spot(middle); let free = 0; for (let k = 0; k <= 200; k++) { const x = Math.floor(a[0] + ((b[0] - a[0]) * k) / 200), y = Math.floor(a[1] + ((b[1] - a[1]) * k) / 200); expect(x >= 0 && x < s.wide && y >= 0 && y < s.tall).toBe(true); if (is(y * s.wide + x) < 0) free++; }
    expect((free / 200) * Math.hypot(b[0] - a[0], b[1] - a[1])).toBeGreaterThan(8);
  });
});

/** How far the hand is from the pose that its deed asks for, frame after frame: radians, and metres of the body. */
async function strays(ms = Infinity): Promise<(action: "idle" | "strike" | "place", actionTime: number) => { turn: number; place: number }> {
  const model = { ...(await modelFor("player", 5)) }, arms = new OwnArms(model, moves(), true, ms), plain = new OwnArms(model, moves(), false), feel = new HandFeel().now;
  return (action, actionTime) => { const act = someone(action, { actionTime }), a = arms.pose(act, EYE, null, feel, view).R!, b = plain.pose(act, EYE, null, feel, view).R!; return { turn: a.spin.angleTo(b.spin), place: a.place.distanceTo(b.place) / a.zoom }; };
}
it("reaches for a door open, in the pose of that reach, and comes back to its rest", async () => {
  const off = await strays(), rest = off("idle", 1), from = off("place", 0), there = off("place", 0.13), back = off("place", 0.34);
  expect(from.turn).toBeCloseTo(rest.turn, 5); expect(there.turn).toBeLessThan(0.001); expect(there.place).toBeLessThan(0.001); expect(back.turn).toBeCloseTo(rest.turn, 5);
});
it("opens out of the plain fist once it has been measured, and does not leap", async () => {
  const off = await strays(0.5); let was = off("idle", 0).turn, most = 0, t = 0;
  // Half a millisecond a frame: the work on the hand goes on over many of them. It has an end, however slow the machine is.
  for (let n = 0; n < 20000 && was < 1; n++) { t += 1 / 60; const now = off("idle", t).turn; most = Math.max(most, now - was); was = now; }
  expect(was).toBeGreaterThan(1); expect(most).toBeLessThan(0.3);
});
it("strikes from the open hand as it did from a fist: turn and place are those of the blow when it lands", async () => {
  const off = await strays(), rest = off("idle", 1); expect(rest.turn).toBeGreaterThan(0.8);
  // The first frame of a blow starts where the hand was.
  const first = off("strike", 0); expect(first.turn).toBeCloseTo(rest.turn, 5); expect(first.place).toBeCloseTo(rest.place, 5);
  let last = first; for (let t = 1; t <= 5; t++) { const now = off("strike", (t * STRIKE_AT) / 5); expect(now.turn).toBeLessThan(last.turn); last = now; }
  expect(last.turn).toBeLessThan(0.06); expect(last.place).toBeLessThan(0.004);
});
