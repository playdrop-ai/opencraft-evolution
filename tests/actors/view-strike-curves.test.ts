/** The strokes themselves, before any body or picture has a part in them: their clock is that of the rules, and no pose of them breaks a wrist. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { DIG_AT, DIG_SWING, STRIKE_AT, STRIKE_SECONDS } from "../../src/contract";
import { binds, BITTEN, driven, HAFT, strokeOf } from "../../src/actors/people/contact-strokes";
import { HandFeel } from "../../src/actors/draw/stage";
import { holdsOf, realHolds, type Hold } from "../../src/actors/people/hand-poses";
import { OwnArms } from "../../src/actors/people/own";
import { modelFor, moves, someone } from "./people-kit";

const TOOLS = ["iron_pickaxe", "iron_axe", "iron_hoe", "iron_shovel", "iron_sword", "torch", "stick"];

describe("the strokes of a tool", () => {
  it("hit when the rules do, stay in it while a guest waits for the host, and end where they began", () => {
    for (const key of TOOLS) {
      const { strike, dig } = strokeOf(key);
      for (const [keys, at, long] of [[strike, STRIKE_AT, STRIKE_SECONDS], [dig, DIG_AT, DIG_SWING]] as const) {
        for (let i = 1; i < keys.length; i++) expect(keys[i].t, key).toBeGreaterThan(keys[i - 1].t);
        expect(keys.filter((k) => k.hits).map((k) => k.t), key).toEqual([at]); expect(keys[0].t).toBe(0); expect(keys[keys.length - 1].t).toBe(long);
        const { at: a, far, back } = keys[keys.length - 1]; expect({ at: a, far, back }, key).toEqual({ at: keys[0].at, far: keys[0].far, back: keys[0].back });
      }
      expect({ at: strike[0].at, far: strike[0].far, back: strike[0].back }, key).toEqual(HAFT); expect(strike[3].t, key).toBe(BITTEN);
    }
    expect(BITTEN - STRIKE_AT).toBeCloseTo(0.026, 9);
  });
  it("say clearly in every pose which way the hand is turned", () => {
    // Haft and forearm in one line leave the roll of the hand open: at 168 degrees, as it once was, the wrist broke.
    for (const key of TOOLS) for (const keys of [strokeOf(key).strike, strokeOf(key).dig]) for (const k of keys) {
      const apart = (new THREE.Vector3(...k.far).angleTo(new THREE.Vector3(...k.back)) * 180) / Math.PI; expect(apart, `${key} at ${k.t}`).toBeGreaterThan(60); expect(apart, `${key} at ${k.t}`).toBeLessThan(155);
    }
  });
  it("bring a blade home in Real in one go: no halt after the contact, one rise and one fall of the pace, and no quicker turn of the fist than in the looks that halt", () => {
    const FRAME = 1 / 120, of = (path: typeof realHolds | typeof holdsOf, key: string) => (t: number): Hold => (path === realHolds ? realHolds(someone("strike", { actionTime: t }), key, 0, 0) : holdsOf(someone("strike", { actionTime: t }), key)).R!;
    const hand = (h: Hold): THREE.Vector3 => new THREE.Vector3(...h.at), blade = (h: Hold): THREE.Vector3 => new THREE.Vector3(...h.far).normalize().multiplyScalar(0.6).add(hand(h)), pace = (path: (t: number) => Hold, point: (h: Hold) => THREE.Vector3, t: number): number => point(path(t + FRAME / 2)).distanceTo(point(path(t - FRAME / 2))) / FRAME;
    const spin = ({ far, back }: Hold): THREE.Quaternion => { const z = new THREE.Vector3(...far).normalize(), x = new THREE.Vector3(...back).cross(z).normalize(); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, z.clone().cross(x), z)); };
    const most = (path: (t: number) => Hold): number => { let v = 0; for (let t = BITTEN + FRAME; t < STRIKE_SECONDS; t += FRAME / 4) v = Math.max(v, spin(path(t + FRAME / 2)).angleTo(spin(path(t - FRAME / 2))) / FRAME); return v; };
    const real = of(realHolds, "iron_sword"), shared = of(holdsOf, "iron_sword");
    expect(pace(real, hand, 0.263), "hand on the way back").toBeGreaterThan(1.5); expect(pace(real, hand, STRIKE_SECONDS - FRAME), "softly to rest").toBeLessThan(1); expect(most(real), "turn").toBeLessThan(most(shared)); expect(pace(shared, hand, 0.263), "the others halt").toBeLessThan(0.6);
    for (let t = BITTEN + 0.02; t <= STRIKE_SECONDS - 0.02; t += FRAME) expect(pace(real, blade, t), `blade at ${t.toFixed(4)}`).toBeGreaterThan(1.2);
    let turns = 0, up = true; for (let t = 0.188 + FRAME; t < STRIKE_SECONDS - FRAME; t += FRAME) { const more = pace(real, hand, t + FRAME) > pace(real, hand, t); if (more !== up) { turns++; up = more; } } expect(turns, "changes between faster and slower").toBe(1);
    expect(blade(real(BITTEN)).distanceTo(blade(real(STRIKE_AT))), "stuck").toBeLessThan(0.06);
  });
  it("never jump in the picture of Real: at 120 pictures a second the hand of a blade goes less than eight centimetres from one to the next", async () => {
    for (const [body, aspect, touch] of [["player", 16 / 9, false], ["second", 16 / 9, false], ["player", 412 / 876, true]] as const) {
      const arms = new OwnArms(await modelFor(body, 5, touch), moves()), still = new HandFeel().now, eye = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, fov: 70 };
      const at = (action: "idle" | "strike", t: number): THREE.Vector3 => { const h = arms.pose(someone(action, { actionTime: t }), eye, "iron_sword", still, { dt: 1 / 120, aspect, touch, calm: true }).R!; return h.place.clone().divideScalar(h.zoom); };
      let was = at("idle", 1); for (let n = 0; n < 144; n++) { const t = (n % 48) / 120, now = t < STRIKE_SECONDS ? at("strike", t) : at("idle", t - STRIKE_SECONDS); expect(now.distanceTo(was), `${body} ${aspect.toFixed(2)} frame ${n}`).toBeLessThan(0.08); was = now; }
    }
  });
  it("are bound to the sight at the contact alone, and only gain speed on the way there", () => {
    for (const [action, at, until, long] of [["strike", STRIKE_AT, BITTEN, STRIKE_SECONDS], ["dig", DIG_AT, DIG_AT + 0.03, DIG_SWING]] as const) {
      expect(binds(action, 0)).toBe(0); expect(binds(action, at)).toBe(1); expect(binds(action, until)).toBe(1); expect(binds(action, long - 0.001)).toBe(0);
      for (const key of TOOLS) expect(holdsOf(someone(action, { actionTime: at }), key).R!.contact, `${key} ${action}`).toBe(1);
    }
    let arm = 0, head = 0; for (let n = 1; n <= 20; n++) { const a = driven((n - 1) / 20), b = driven(n / 20); expect(b.arm - a.arm).toBeGreaterThan(arm); expect(b.head - a.head).toBeGreaterThan(head); arm = b.arm - a.arm; head = b.head - a.head; }
    expect(driven(1)).toEqual({ arm: 1, head: 1 }); expect(driven(0.5).head).toBeLessThan(driven(0.5).arm);
  });
});
