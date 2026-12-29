/** A blow that meets nothing: in one's own eyes the tool runs through the place of the contact, while a real hit still bites. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { STRIKE_AT, STRIKE_SECONDS } from "../../src/contract";
import { HandFeel } from "../../src/actors/draw/stage";
import { BITTEN, strokeOf } from "../../src/actors/people/contact-strokes";
import { holdsOf, realHolds, type Hold } from "../../src/actors/people/hand-poses";
import { OwnArms } from "../../src/actors/people/own";
import { modelFor, moves, someone } from "./people-kit";

const FRAME = 1 / 120, BLADES = ["iron_sword", "stick", "torch", "iron_shovel"], TOOLS = [...BLADES, "iron_axe", "iron_pickaxe"];
type Path = (t: number, held: string, missed?: boolean) => Hold;
const real: Path = (actionTime, held, missed) => realHolds(someone("strike", { actionTime, missed }), held, 0, 0).R!;
const shared: Path = (actionTime, held, missed) => holdsOf(someone("strike", { actionTime, missed }), held).R!;
const numbers = (h: Hold): number[] => [...h.at, ...h.far, ...h.back];
const tip = ({ at, far }: Hold): THREE.Vector3 => new THREE.Vector3(...far).normalize().multiplyScalar(0.6).add(new THREE.Vector3(...at));
/** Metres a second of a point on the tool, over one frame from this moment on. */
const pace = (path: Path, t: number, held: string, missed: boolean): number => tip(path(t + FRAME, held, missed)).distanceTo(tip(path(t, held, missed))) / FRAME;

describe("an empty swing in Real", () => {
  it("does not slow down where a hit would hold the blade", () => {
    for (const held of BLADES) {
      const next = strokeOf(held).strike.find((k) => k.t > BITTEN)!.t, mean = tip(real(next, held)).distanceTo(tip(real(STRIKE_AT, held))) / (next - STRIKE_AT);
      let least = Infinity, most = 0;
      for (let t = STRIKE_AT; t < BITTEN; t += FRAME) { least = Math.min(least, pace(real, t, held, true)); most = Math.max(most, pace(real, t, held, false)); }
      // Through the place of the contact it is quicker than on the rest of its way to the next pose.
      expect(most, `${held} bites`).toBeLessThan(2); expect(least, `${held} goes on`).toBeGreaterThan(Math.max(mean, 4));
    }
  });
  it("is the same swing up to the contact, and on time again at the next pose and at rest", () => {
    for (const held of TOOLS) {
      for (let t = 0; t <= STRIKE_AT; t += FRAME / 2) expect(real(t, held, true), `${held} at ${t.toFixed(4)}`).toEqual(real(t, held));
      for (const { t } of strokeOf(held).strike.filter((k) => k.t === STRIKE_AT || k.t > BITTEN)) for (const [i, v] of numbers(real(t, held, true)).entries()) expect(v, `${held}, number ${i} at ${t}`).toBeCloseTo(numbers(real(t, held))[i], 9);
      expect(real(STRIKE_SECONDS, held, true)).toMatchObject(realHolds(someone("idle"), held, 0, 0).R!);
    }
  });
  it("never jumps, never swings past a pose, and lets go of the sight sooner than a hit", () => {
    for (const held of TOOLS) {
      const keys = strokeOf(held).strike.filter((k) => k.t >= STRIKE_AT && k.t !== BITTEN);
      for (let n = 1; n < keys.length; n++) {
        const from = numbers(keys[n - 1]), to = numbers(keys[n]); let was = numbers(real(keys[n - 1].t, held, true));
        for (let t = keys[n - 1].t + FRAME / 4; t < keys[n].t; t += FRAME / 4) {
          const now = numbers(real(t, held, true));
          for (let i = 0; i < 9; i++) { expect((now[i] - was[i]) * Math.sign(to[i] - from[i]), `${held}, number ${i} at ${t.toFixed(4)}`).toBeGreaterThan(-1e-9); expect(Math.abs(now[i] - was[i]), held).toBeLessThan(0.06); }
          was = now;
        }
      }
      expect(real(STRIKE_AT, held, true).contact).toBe(1); expect(real(BITTEN, held).contact).toBe(1); expect(real(BITTEN, held, true).contact).toBeLessThan(1);
    }
  });
  it("leaves every hit as it was, and both hits and misses of the other looks", () => {
    for (const held of TOOLS) for (let t = 0; t <= STRIKE_SECONDS; t += FRAME) {
      expect(real(t, held, false)).toEqual(real(t, held)); expect(shared(t, held, false)).toEqual(shared(t, held));
      if (t <= BITTEN) expect(real(t, held)).toEqual(shared(t, held));
      const age = t > STRIKE_AT ? BITTEN + (t - STRIKE_AT) * (STRIKE_SECONDS - BITTEN) / (STRIKE_SECONDS - STRIKE_AT) : t;
      expect(shared(t, held, true)).toEqual(shared(age, held));
    }
  });
});

describe("the arm that is drawn in Real", () => {
  it.each([["player", 16 / 9, false], ["player", 412 / 876, true]] as const)("carries the sword of %s on through a miss and holds it at a hit, aspect %d", async (body, aspect, touch) => {
    const model = await modelFor(body, 5, touch), still = new HandFeel().now, eye = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, fov: 70 };
    const swing = (missed: boolean): THREE.Vector3[] => {
      const arms = new OwnArms(model, moves()), list: THREE.Vector3[] = [];
      for (let t = 0; t <= STRIKE_SECONDS; t += FRAME) {
        const h = arms.pose(someone("strike", { actionTime: t, missed }), eye, "iron_sword", still, { dt: FRAME, aspect, touch, calm: true }).R!;
        list.push(new THREE.Vector3(0, 0, 0.6).applyQuaternion(h.spin).add(h.place.clone().divideScalar(h.zoom)));
      }
      return list;
    };
    const hit = swing(false), miss = swing(true), at = Math.round(STRIKE_AT / FRAME);
    for (let n = 0; n <= at; n++) expect(miss[n].distanceTo(hit[n]), `frame ${n}`).toBeLessThan(1e-6);
    const way = (list: THREE.Vector3[]): number => list[at + 3].distanceTo(list[at]);
    expect(way(miss)).toBeGreaterThan(3 * way(hit));
    // Nowhere on the way home is it quicker than on the way down.
    const steps = miss.slice(1).map((p, n) => p.distanceTo(miss[n])); expect(Math.max(...steps.slice(at))).toBeLessThan(Math.max(...steps.slice(0, at)));
  });
});
