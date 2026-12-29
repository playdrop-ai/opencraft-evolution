/**
 * A bow in one's own hands while somebody plays: the rules get the buttons, the layer of the actors draws what they say at 120 pictures a
 * second, and here one reads where both hands, the string and the arrow were. A punch takes the hand off the string, a tap ends before an
 * arrow lies on it, and nothing ever jumps in the picture.
 */
import * as THREE from "three/webgpu";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { STRIKE_AT, STRIKE_SECONDS, TICK_HZ, type ActionId, type ActorView } from "../../src/contract";
import { STRING_AT } from "../../src/actors/items/tools";
import type { Placed } from "../../src/actors/draw/stage";
import { Grips } from "../../src/actors/people/grip";
import type { OwnArms } from "../../src/actors/people/own";
import type { PersonModel } from "../../src/actors/people/model";
import type { Hand } from "../../src/actors/people/skin";
import type { Pose } from "../../src/actors/rig/pose";
import { BOW } from "../../src/sim/tuning";
import { give, quietSim, run } from "../sim-fake-world";
import { serve } from "./people-kit";
import { stage, view } from "./stage-kit";

const PER_TICK = 2, FRAME = 1 / (TICK_HZ * PER_TICK), EDGE = Math.tan((35 * Math.PI) / 180), LEAST = Math.ceil(BOW.least * TICK_HZ);
/** One picture. Places are metres of the body in the axes of the eye. `top`: how high the highest joint of the right hand stands in the picture; its lower edge is at `-EDGE`. */
interface Shown { action: ActionId; time: number; draw: number; R: THREE.Vector3 | null; L: THREE.Vector3; turn: THREE.Quaternion | null; wrist: THREE.Vector3 | null; tips: THREE.Vector3[]; top: number; nock: THREE.Vector3; pull: number; arrow: boolean }
type Buttons = (tick: number) => { use?: boolean; hit?: boolean };

const last = { hands: null as { R: Hand | null; L: Hand | null } | null, bow: null as { at: Placed; off: number[]; size: number } | null };
/** One stage for all of them: a body is opened once. */
let s: ReturnType<typeof stage>, time = 1;
const arms = (): { arms: OwnArms; model: PersonModel } => { const [[model, one]] = (s.layer.people as unknown as { arms: Map<PersonModel, { arms: OwnArms }> }).arms; return { model, arms: one.arms }; };
beforeAll(async () => {
  serve(); s = stage(); s.add("real"); await s.layer.people.ready("real");
  const inside = s.layer as unknown as { show(key: string, at: Placed, pose: Pose, ...more: unknown[]): number }, show = inside.show.bind(s.layer), own = s.layer.people.own.bind(s.layer.people);
  s.layer.people.own = (...ask) => (last.hands = own(...ask));
  inside.show = (key, at, pose, ...more) => { if (key === "bow") last.bow = { at, off: [...pose.off[1]], size: pose.size[2][0] }; return show(key, at, pose, ...more); };
});
afterAll(() => { s.layer.dispose(); vi.unstubAllGlobals(); });

function play(ticks: number, buttons: Buttons, perTick = PER_TICK): { frames: Shown[]; shots: number } {
  const sim = quietSim(), frames: Shown[] = []; let shots = 0;
  give(sim, 0, "bow"); give(sim, 1, "arrow", 9); run(sim, 30);
  const picture = (alpha: number, keep: boolean): void => {
    const a = { ...sim.view(alpha).actors[0], id: 1 } as ActorView, eye = { x: a.x, y: a.y + 1.62, z: a.z, yaw: 0, pitch: 0, fov: 70 }; time += 1 / (TICK_HZ * perTick);
    s.layer.update("real", view(time, [a], { dt: 1 / (TICK_HZ * perTick), held: "bow", camera: eye })); if (!keep) return;
    const { R, L } = last.hands!, { at, off, size } = last.bow!, zoom = L!.zoom, before = (p: THREE.Vector3): THREE.Vector3 => p.clone().sub(new THREE.Vector3(eye.x, eye.y, eye.z)).divideScalar(zoom), { model, arms: one } = arms(), m = new Float32Array(model.bones.length * 12); one.write(m, 0);
    const joints = model.bones.flatMap((b, i) => (R && (b.name === "handR" || b.finger?.side === -1) ? [before(new THREE.Vector3(...[0, 1, 2].map((r) => m[i * 12 + r * 4] * b.at[0] + m[i * 12 + r * 4 + 1] * b.at[1] + m[i * 12 + r * 4 + 2] * b.at[2] + m[i * 12 + r * 4 + 3])))] : []));
    const wrist = R ? joints[model.bones.filter((b) => b.name === "handR" || b.finger?.side === -1).findIndex((b) => b.name === "handR")] : null;
    frames.push({ action: a.action, time: a.actionTime, draw: a.draw ?? 0, R: R && before(R.place), L: before(L!.place), turn: R && R.spin.clone(), wrist, tips: joints, top: Math.max(-9, ...joints.map((p) => p.y / Math.max(0.05, -p.z))),
      nock: before(new THREE.Vector3(off[0], off[1], off[2] + STRING_AT).multiplyScalar(at.zoom).applyQuaternion(new THREE.Quaternion(...at.spin)).add(new THREE.Vector3(...at.place))), pull: Math.hypot(...off), arrow: size > 0.5 });
  };
  picture(0, false); const grips = Grips.of(arms().model); grips.allow(Infinity); grips.string(); grips.empty("R", true); grips.empty("R", false); grips.on("L", "bow");
  // Both hands are at rest when it begins, whatever was played before.
  for (let n = 0; n < 60; n++) picture(0, false);
  for (let tick = 0; tick < ticks; tick++) {
    const { use = false, hit = false } = buttons(tick); run(sim, 1, { secondary: use, primary: hit }); shots += sim.drain().filter((e) => e.type === "shot").length;
    for (let n = 0; n < perTick; n++) picture(n / perTick, true);
  }
  return { frames, shots };
}
/** The longest way of the wrist from one picture of a punch to the next. */
const quickest = (frames: readonly Shown[]): number => Math.max(...frames.map((f, n) => (n && f.action === "strike" && f.wrist && frames[n - 1].wrist ? f.wrist.distanceTo(frames[n - 1].wrist!) : 0)));
/** What has to be true of every picture whatever is done with the buttons. */
function sound(frames: readonly Shown[], name: string): void {
  for (const [n, f] of frames.entries()) {
    const at = `${name}: picture ${n}, ${f.action} ${f.time.toFixed(3)} s, drawn ${f.draw.toFixed(2)}`, was = frames[n - 1];
    if (f.arrow) { expect(f.R, at).not.toBeNull(); expect(f.nock.distanceTo(f.R!), `${at}: from the string to the fingers`).toBeLessThan(0.02); } else expect(f.pull, `${at}: a string that nobody holds`).toBeLessThan(1e-9);
    if (!was) continue;
    // No faster than the blow of a sword, which `real-strike.test.ts` holds to the same number. A jab goes half a metre in 53 ms: that is 0.13 at its quickest, with or without a bow drawn.
    const most = f.action === "strike" ? 0.13 : 0.08;
    expect(f.L.distanceTo(was.L), `${at}: the bow hand`).toBeLessThan(0.08);
    if (f.R && was.R) { expect(f.R.distanceTo(was.R), `${at}: the string hand`).toBeLessThan(most); expect(f.wrist!.distanceTo(was.wrist!), `${at}: its wrist`).toBeLessThan(most + 0.02); expect(f.turn!.angleTo(was.turn!), `${at}: its turn`).toBeLessThan(0.62); }
    // It comes and goes below the picture, never in it.
    else if (f.R || was.R) expect((f.R ? f : was).top, `${at}: the string hand ${f.R ? "comes" : "goes"}`).toBeLessThan(-EDGE);
  }
}

describe("a bow in one's own hands", () => {
  it("lets go of string and arrow for a punch, lands it on time, and takes them up again", async () => {
    const { frames, shots } = play(130, (t) => ({ use: t < 110, hit: t === 62 })), blow = frames.filter((f) => f.action === "strike"), plain = (play(40, (t) => ({ hit: t === 3 }))).frames;
    // It has further to come from the string, and is hardly quicker for that.
    expect(quickest(plain)).toBeGreaterThan(0.1); expect(quickest(frames) / quickest(plain)).toBeLessThan(1.25); sound(plain, "punch at rest"); sound(frames, "punch");
    expect(frames.find((f) => f.action === "strike")!.draw, "the rules keep it drawn").toBeGreaterThan(0.9); expect(blow.length).toBeGreaterThan(STRIKE_AT / FRAME);
    for (const f of blow) { expect(f.arrow, `arrow ${f.time}`).toBe(false); expect(f.pull, `string ${f.time}`).toBe(0); }
    // The fist is where it would be without a bow drawn, when it counts.
    const contact =(list: readonly Shown[]): Shown => list.filter((f) => f.action === "strike").reduce((a, b) => (Math.abs(b.time - STRIKE_AT) < Math.abs(a.time - STRIKE_AT) ? b : a));
    expect(contact(frames).R!.distanceTo(contact(plain).R!)).toBeLessThan(0.004); expect(plain.some((f) => f.arrow)).toBe(false);
    // Drawn all the way before it is let go, and that is one shot.
    const full = Math.max(...frames.slice(0, 124).map((f) => f.pull)), before = frames[2 * 109]; expect(before.arrow).toBe(true); expect(before.pull).toBeCloseTo(full, 3); expect(shots).toBe(1);
  });
  it("shows no arrow for a tap that is too short for a shot, and the hands do not twitch when it ends", async () => {
    for (const ticks of [1, 4, LEAST - 1]) {
      const { frames, shots } = play(50, (t) => ({ use: t < ticks })), name = `${ticks} ticks`, end = frames.findIndex((f, n) => n > 0 && frames[n - 1].draw > 0 && f.draw === 0); sound(frames, name);
      expect(shots, name).toBe(0); expect(frames.some((f) => f.arrow), name).toBe(false); expect(end, name).toBe(ticks * PER_TICK);
      for (const side of ["R", "L"] as const) expect(frames[end][side]!.distanceTo(frames[end - 1][side]!), `${name}: ${side}`).toBeLessThan(0.02);
      expect(frames.at(-1)!.R, name).toBeNull(); expect(frames.at(-1)!.L.distanceTo(frames[0].L), name).toBeLessThan(0.01);
    }
  });
  it("draws, looses and comes to rest, after any time on the string", async () => {
    for (const ticks of [LEAST, 14, 25, 75]) {
      const { frames, shots } = play(ticks + 40, (t) => ({ use: t < ticks })), name = `${ticks} ticks`, end = ticks * PER_TICK; sound(frames, name); expect(shots, name).toBe(1);
      if (ticks > LEAST) expect(frames[end - 1].arrow, name).toBe(true);
      expect(frames[end].arrow, name).toBe(false); expect(frames.at(-1)!.R, name).toBeNull(); expect(frames.at(-1)!.L.distanceTo(frames[0].L), name).toBeLessThan(0.01);
      // The string only ever goes back while it is drawn.
      for (let n = 1; n < end; n++) expect(frames[n].pull, `${name}: picture ${n}`).toBeGreaterThanOrEqual(frames[n - 1].pull - 1e-6);
    }
  });
  it("stays whole when one thing cuts into another", async () => {
    const all: Record<string, [number, Buttons]> = {
      "a shot in the middle of a punch": [120, (t) => ({ use: t < 68, hit: t === 62 })],
      "a punch right after a shot": [100, (t) => ({ use: t < 40, hit: t === 42 })],
      "a draw that begins in a punch": [100, (t) => ({ use: t >= 9 && t < 80, hit: t === 4 })],
      "punch after punch while it is drawn": [160, (t) => ({ use: t < 140, hit: t > 30 && t < 120 })],
      "tap after tap": [90, (t) => ({ use: t % 9 < 6 && t < 60 })],
      "a tap and then a real draw": [90, (t) => ({ use: t < 5 || (t > 8 && t < 60) })],
    };
    const lens = (s.layer as unknown as { ctx: { camera?: { aspect: number } } }).ctx;
    for (const aspect of [16 / 9, 412 / 876]) { lens.camera = { aspect }; for (const [name, [ticks, buttons]] of Object.entries(all)) sound(play(ticks, buttons).frames, `${name}, aspect ${aspect.toFixed(2)}`); }
    lens.camera = undefined;
  });
  it("keeps string, arrow and fingers together at 60 pictures a second as well", async () => {
    const { frames } = play(150, (t) => ({ use: t < 120, hit: t === 62 }), 1);
    for (const f of frames) if (f.arrow) expect(f.nock.distanceTo(f.R!)).toBeLessThan(0.02); else expect(f.pull).toBeLessThan(1e-9);
    expect(frames.filter((f) => f.action === "strike" && f.time <= STRIKE_SECONDS).every((f) => !f.arrow)).toBe(true);
  });
});
