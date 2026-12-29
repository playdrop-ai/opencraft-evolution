/** The blow of a held tool in the Real look, frame by frame at 120 Hz: it lands when it always did, and then comes home without a stop. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { STRIKE_AT, STRIKE_SECONDS, TICK_HZ, type ActorView } from "../../src/contract";
import { HandFeel } from "../../src/actors/draw/stage";
import { holdsOf, realHolds, type Hold } from "../../src/actors/people/hand-poses";
import { OwnArms } from "../../src/actors/people/own";
import { EYE } from "../actors/arms-kit";
import { modelFor, moves, someone } from "../actors/people-kit";

const HZ = 120, FRAME = 1 / HZ, TOOLS = ["iron_sword", "iron_axe", "iron_pickaxe", "torch"];
/** The end of the short hold at contact, the far end of the follow-through, the key on the way back, and rest. */
const HELD = STRIKE_AT + 0.026, KEYS = [HELD, 0.188, 0.263, STRIKE_SECONDS];
const blow = (actionTime: number): ActorView => someone("strike", { actionTime });
const real = (t: number, held = "iron_sword"): Hold => realHolds(blow(t), held, 0, 0).R!, shared = (t: number, held = "iron_sword"): Hold => holdsOf(blow(t), held).R!;
const numbers = (h: Hold): number[] => [...h.at, ...h.far, ...h.back];
/** A point on the blade, metres from the eye. */
const blade = ({ at, far }: Hold): THREE.Vector3 => new THREE.Vector3(...far).normalize().multiplyScalar(0.6).add(new THREE.Vector3(...at));
const hand = ({ at }: Hold): THREE.Vector3 => new THREE.Vector3(...at);
/** Metres a second at a time, over one frame. */
const pace = (path: (t: number) => Hold, point: (h: Hold) => THREE.Vector3, t: number): number => point(path(t + FRAME / 2)).distanceTo(point(path(t - FRAME / 2))) * HZ;

describe("the path of a blow", () => {
  it("is the shared one until the hold at contact is over, to the last digit", () => {
    for (const held of TOOLS) {
      for (let t = 0; t <= HELD; t += FRAME) expect(real(t, held), `${held} at ${t.toFixed(4)}`).toEqual(shared(t, held));
      expect(real(STRIKE_AT, held)).toEqual(shared(STRIKE_AT, held));
    }
    // The edge stays where it met the target for three frames.
    expect(blade(real(HELD)).distanceTo(blade(real(STRIKE_AT)))).toBeLessThan(0.06);
  });
  it("goes through every pose of the shared one, and no number swings past the pose it is on its way to", () => {
    for (const t of KEYS) for (const [i, v] of numbers(real(t)).entries()) expect(v, `number ${i} at ${t}`).toBeCloseTo(numbers(shared(t))[i], 9);
    for (let n = 1; n < KEYS.length; n++) {
      const from = numbers(shared(KEYS[n - 1])), to = numbers(shared(KEYS[n])); let was = from;
      for (let t = KEYS[n - 1] + FRAME / 4; t < KEYS[n]; t += FRAME / 4) {
        const now = numbers(real(t));
        for (let i = 0; i < 9; i++) expect((now[i] - was[i]) * Math.sign(to[i] - from[i]), `number ${i} at ${t.toFixed(4)}`).toBeGreaterThan(-1e-9);
        was = now;
      }
    }
  });
  it("does not stop between the contact and rest", () => {
    expect(pace(real, hand, KEYS[2]), "hand on the way back").toBeGreaterThan(1.5);
    // From the first quick frame after the hold to the last one before rest.
    let least = Infinity, when = 0;
    for (let t = HELD + 0.02; t <= STRIKE_SECONDS - 0.02; t += FRAME) { const v = pace(real, blade, t); if (v < least) { least = v; when = t; } }
    expect(least, `blade at ${when.toFixed(4)}`).toBeGreaterThan(1.2);
    // Once the hand has turned round it gathers speed once and loses it once.
    let turns = 0, up = true;
    for (let t = KEYS[1] + FRAME; t < STRIKE_SECONDS - FRAME; t += FRAME) { const more = pace(real, hand, t + FRAME) > pace(real, hand, t); if (more !== up) { turns++; up = more; } }
    expect(turns, "changes between faster and slower").toBe(1);
  });
  it("turns the fist home no faster than the path with halts, though it does not stop", () => {
    const spin = ({ far, back }: Hold): THREE.Quaternion => { const z = new THREE.Vector3(...far).normalize(), x = new THREE.Vector3(...back).cross(z).normalize(); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, z.clone().cross(x), z)); };
    /** The fastest turn after the hold, radians a second. */
    const most = (path: (t: number) => Hold): number => { let v = 0; for (let t = HELD + FRAME; t < STRIKE_SECONDS; t += FRAME / 4) v = Math.max(v, spin(path(t + FRAME / 2)).angleTo(spin(path(t - FRAME / 2))) * HZ); return v; };
    // 72 against 77. Both come from the last two poses, which lie half a turn of the fist apart.
    expect(most(real)).toBeLessThan(most(shared));
  });
  it("comes to rest softly, and stays there", () => {
    expect(pace(real, hand, STRIKE_SECONDS - FRAME)).toBeLessThan(1);
    expect(real(STRIKE_SECONDS)).toMatchObject(realHolds(someone("idle"), "iron_sword", 0, 0).R!);
    expect(real(STRIKE_SECONDS + 0.05)).toEqual(real(STRIKE_SECONDS));
  });
  it("leaves the path of the other looks as it was, and that of everything else in the hand", () => {
    // Their hand still halts at the key.
    expect(pace(shared, hand, KEYS[2])).toBeLessThan(0.6);
    for (const held of ["bow", "shield"]) for (let t = 0; t <= STRIKE_SECONDS; t += FRAME) expect(realHolds(blow(t), held, 0, 0), held).toEqual(holdsOf(blow(t), held));
    for (let t = 0; t <= STRIKE_SECONDS; t += FRAME) {
      expect(realHolds(blow(t), null, 0, 0)).toEqual(holdsOf(blow(t), null));
      // A pail keeps its own path too, moved a little to the side.
      for (const [i, v] of real(t, "bucket").at.entries()) expect(v, `bucket at ${t.toFixed(4)}`).toBeCloseTo(shared(t, "bucket").at[i] + [0.09, -0.01, -0.01][i], 9);
    }
  });
});

describe("the arm that is drawn", () => {
  it.each([["player", 16 / 9, false], ["second", 16 / 9, false], ["player", 412 / 876, true]] as const)("keeps the fingers of %s and the tool together through three blows on end, and the hand never jumps, aspect %d", async (body, aspect, touch) => {
    const model = await modelFor(body, 5, touch), arms = new OwnArms(model, moves()), feel = new HandFeel().now, out = new Float32Array(model.bones.length * 12);
    const mine = model.bones.flatMap((b, i) => (b.name === "handR" || b.finger?.side === -1 ? [i] : []));
    const turnOf = (bone: number, zoom: number): THREE.Quaternion => { const m = out.subarray(bone * 12); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().set(m[0] / zoom, m[1] / zoom, m[2] / zoom, 0, m[4] / zoom, m[5] / zoom, m[6] / zoom, 0, m[8] / zoom, m[9] / zoom, m[10] / zoom, 0, 0, 0, 0, 1)); };
    const step = (act: ActorView) => {
      const h = arms.pose(act, EYE, "iron_sword", feel, { dt: FRAME, aspect, touch, calm: true }).R!; arms.write(out, 0);
      const back = h.spin.clone().invert();
      return { place: h.place.clone().divideScalar(h.zoom), grip: mine.map((b) => { const m = out.subarray(b * 12); const at = new THREE.Vector3(...[0, 1, 2].map((r) => m[r * 4] * model.bones[b].at[0] + m[r * 4 + 1] * model.bones[b].at[1] + m[r * 4 + 2] * model.bones[b].at[2] + m[r * 4 + 3])); return { at: at.sub(h.place).divideScalar(h.zoom).applyQuaternion(back), turn: back.clone().multiply(turnOf(b, h.zoom)) }; }) };
    };
    let was = step(someone("idle", { actionTime: 1 })); const grip = was.grip;
    // A sword strikes every 24 ticks. Between two blows the hand rests for three of them.
    const beat = (24 / TICK_HZ) * HZ;
    for (let n = 0; n < 3 * beat; n++) {
      const t = (n % beat) * FRAME, now = step(t < STRIKE_SECONDS ? blow(t) : someone("idle", { actionTime: t - STRIKE_SECONDS })), name = `frame ${n}, ${t.toFixed(4)} s`;
      for (const [i, g] of now.grip.entries()) { expect(g.at.distanceTo(grip[i].at), name).toBeLessThan(1e-4); expect(g.turn.angleTo(grip[i].turn), name).toBeLessThan(2e-3); }
      expect(now.place.distanceTo(was.place), `hand at ${name}`).toBeLessThan(0.08);
      was = now;
    }
  });
});
