/** How zombies and skeletons die, on their real bodies in every look: out of the pose they were in, knees first, on the ground all the way, and still before they fade. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import type { ActorView } from "../../src/contract";
import { LEVEL } from "../../src/actors/people/cast";
import type { PersonModel } from "../../src/actors/people/model";
import { Mover } from "../../src/actors/people/motion";
import { worldOf, writeSkin } from "../../src/actors/people/skin";
import { modelFor, moves, someone } from "./people-kit";

const kit = moves(), { J } = kit.module, DEG = 180 / Math.PI, dt = 1 / 60, ZERO = new THREE.Vector3();
/** Seconds after which the layer begins to let a dead body fade (`GOES` in `draw/layer.ts`). */
const FADES = 1.1;
const ALL = (["zombie", "skeleton"] as const).flatMap((kind) => (Object.keys(LEVEL) as (keyof typeof LEVEL)[]).map((look) => [kind, look] as const));
type Kind = (typeof ALL)[number][0];
/** A blow as the rules deal it: shoved that fast to its left and ahead, thrown a hop off the ground, red for a third of a second. */
type Shove = readonly [left: number, ahead: number];

interface Shot { t: number; at: THREE.Vector3[]; /** Lowest corner of the skin, with that of the head and chest and that of the legs alone. */ low: number; chest: number; legs: number; high: number; /** The bone that the highest one is on. */ top: string; knees: number[]; turns: THREE.Quaternion[] }
const JOINTS = Object.values(J) as number[], JOINT = (j: number): string => kit.module.JOINTS[j];
/** Every corner of the skin: how high the lowest one is. The body itself only asks some hundred. */
function skin(model: PersonModel, mover: Mover, y0: number): Pick<Shot, "low" | "chest" | "legs" | "high" | "top"> {
  const m = new Float32Array(model.bones.length * 12); writeSkin(m, 0, model, mover, { x: 0, y: y0, z: 0, yaw: 0, zoom: 1 });
  const { position: p, bones: b, pull: w } = model.mesh.attributes, out = { low: 9, chest: 9, legs: 9, high: -9, top: "" };
  for (let i = 0; i < p.count; i += model.level > 3 ? 3 : 1) {
    let y = 0, all = 0, most = 0, main = 0; for (let k = 0; k < 4; k++) { const s = w.array[i * w.itemSize + k]; if (!s) continue; const n = b.array[i * b.itemSize + k], o = n * 12 + 4; y += s * (m[o] * p.getX(i) + m[o + 1] * p.getY(i) + m[o + 2] * p.getZ(i) + m[o + 3]); all += s; if (s > most) { most = s; main = n; } }
    const { name, finger } = model.bones[main]; y /= all; out.low = Math.min(out.low, y); if (y > out.high) { out.high = y; out.top = name; }
    if (/leg|foot/i.test(name)) out.legs = Math.min(out.legs, y); else if (!finger && !/^(arm|forearm|hand)/.test(name)) out.chest = Math.min(out.chest, y);
  }
  return out;
}
const bend = (at: readonly THREE.Vector3[], hip: number): number => at[hip + 1].clone().sub(at[hip]).angleTo(at[hip + 2].clone().sub(at[hip + 1])) * DEG;

/** Lives for a while, takes a blow or none, is killed as the layer shows it, and is looked at in every frame from the last one of its life on. */
async function dies(kind: Kind, look: keyof typeof LEVEL, how: { life?: Partial<ActorView>; shove?: Shove; after?: number; seed?: number; yaw?: number } = {}): Promise<{ shots: Shot[]; model: PersonModel; mover: Mover }> {
  const model = await modelFor(kind, LEVEL[look]), mover = new Mover(kit, model, kind, how.seed ?? 3), base = { kind, held: kind === "skeleton" ? "bow" : null, ...how.life }; mover.real = look === "real";
  let a = someone("idle", base); mover.step(a, 1); for (let t = 0; t < 0.8; t += dt) { a = someone(how.life?.action ?? "idle", { ...base, actionTime: t, stride: t }); mover.step(a, dt); }
  if (how.shove) for (let t = 0; t < (how.after ?? 0.12); t += dt) { const k = Math.max(0, 1 - t / 0.23); a = someone(how.life?.action ?? "idle", { ...base, actionTime: t, stride: 0.8 + t, y: Math.max(0, 3.5 * t - 16 * t * t), vx: (base.vx ?? 0) + how.shove[0] * k, vz: (base.vz ?? 0) + how.shove[1] * k, hurt: Math.max(0, 1 - 3 * t) }); mover.step(a, dt); }
  const shots: Shot[] = [], see = (t: number): void => {
    const spin = new THREE.Quaternion(), turns: THREE.Quaternion[] = [], at = JOINTS.map((j) => { const p = worldOf(mover, { x: 0, y: a.y, z: 0, yaw: 0, zoom: 1 }, j, ZERO, new THREE.Vector3(), spin); turns.push(spin.clone()); return p; });
    shots.push({ t, at, turns, knees: [bend(at, J.upLegL), bend(at, J.upLegR)], ...skin(model, mover, a.y) });
  };
  see(-dt);
  for (let n = 0; n * dt < 1.5; n++) { const t = n * dt; mover.step({ ...a, action: "die", actionTime: t, vx: 0, vy: 0, vz: 0, held: null, hurt: Math.max(0, 0.8 - t * 1.4) }, dt); see(t); }
  return { shots, model, mover };
}
const f = (x: number): string => x.toFixed(2).padStart(6);
/** What it did, a line for every twentieth of a second. */
const story = (shots: readonly Shot[]): string => ["     t   hips  hipsZ   head  headZ  headX  handL  handR handLZ handRZ  footL  footR footLZ footRZ kneeL kneeR    low  chest   legs   most", ...shots.filter((s, i) => (i % 3 === 0 || i === 1) && s.t < 1).map((s) => { const { t, at, knees, low, chest, legs } = s, i = shots.indexOf(s);
  return [t, at[J.hips].y, at[J.hips].z, at[J.head].y, at[J.head].z, at[J.head].x, at[J.handL].y, at[J.handR].y, at[J.handL].z, at[J.handR].z, at[J.footL].y, at[J.footR].y, at[J.footL].z, at[J.footR].z, ...knees.map((k) => k / 10), low, chest, legs, i ? Math.max(...JOINTS.map((j) => at[j].distanceTo(shots[i - 1].at[j]))) : 0].map(f).join(" "); })].join("\n");
const when = (shots: readonly Shot[], is: (s: Shot) => boolean): number => shots.find((s) => s.t >= 0 && is(s))?.t ?? Infinity;

describe("a zombie or a skeleton that dies", () => {
  it.for(ALL)("(%s, %s) gives at the knees, goes over and lies still, and no frame of it jumps", async ([kind, look], { annotate }) => {
    const { shots } = await dies(kind, look, { life: { action: "walk", vz: 1.2 } }), say = story(shots); await annotate(`\n${say}`);
    const [life] = shots, stood = life.at[J.hips].y, last = shots.at(-1)!;
    // The first frame is that of its life, and none after it moves a joint further than a blow or a fall would.
    shots.slice(1).forEach((s, i) => JOINTS.forEach((j) => { const far = s.at[j].distanceTo(shots[i].at[j]); expect(far, `joint ${JOINT(j)} at ${s.t.toFixed(3)}`).toBeLessThan(i === 0 ? 0.01 : 0.15); }));
    // Nothing goes up before it goes down: not the hips, and above all not the hands.
    let least = stood; for (const s of shots.filter((o) => o.t < 0.7)) { const y = s.at[J.hips].y; expect(y, `hips at ${s.t.toFixed(3)}`).toBeLessThan(least + 0.03); least = Math.min(least, y); }
    for (const s of shots.filter((o) => o.t < 0.5)) for (const h of [J.handL, J.handR]) { expect(s.at[h].y, `${JOINT(h)} at ${s.t.toFixed(3)}`).toBeLessThan(life.at[h].y + 0.12); if (s.t < 0.35) expect(s.at[h].y, `${JOINT(h)} at ${s.t.toFixed(3)}`).toBeLessThan(s.at[J.head].y - 0.15); }
    // Legs before the back: the hips are a quarter lower while the chest is still over them. The Pixel look has legs of one piece, all others have knees, and both bend.
    const sinks = when(shots, (s) => s.at[J.hips].y < stood * 0.75), over = when(shots, (s) => s.at[J.neck].y - s.at[J.hips].y < 0.5 * (life.at[J.neck].y - stood));
    expect(sinks).toBeGreaterThan(0.1); expect(sinks).toBeLessThan(0.36); expect(over - sinks).toBeGreaterThan(0.12);
    if (look !== "pixel") { const knelt = shots.filter((s) => s.t > 0 && s.t < over); for (const k of [0, 1]) expect(Math.max(...knelt.map((s) => s.knees[k])), `knee ${k}`).toBeGreaterThan(70); }
    // Down, on the ground from head to foot, and at rest before it fades.
    expect(over).toBeLessThan(0.7); expect(last.at[J.hips].y).toBeLessThan(0.34); expect(last.high, `top of the ${last.top}`).toBeLessThan(0.62); if (look !== "pixel") for (const j of [J.footL, J.footR]) expect(last.at[j].y, JOINT(j)).toBeLessThan(0.24);
    const calm = shots.filter((s) => s.t > 0.95 && s.t < FADES); for (const s of calm) JOINTS.forEach((j) => expect(s.at[j].distanceTo(last.at[j]), `${JOINT(j)} at ${s.t.toFixed(3)}`).toBeLessThan(0.02));
  });
  it.each(ALL)("(%s, %s) stays on the ground with all of its skin, not in it and not over it", async (kind, look) => {
    for (const how of [{}, { shove: [0, -4.4] as const }, { shove: [4.4, 0] as const, seed: 8 }, { life: { action: "strike" as const, actionTime: 0.1 }, seed: 6 }]) {
      const { shots } = await dies(kind, look, how), say = `${JSON.stringify(how)}\n${story(shots)}`;
      for (const s of shots.filter((o) => o.t > 0.2)) { expect(s.low, `in the ground at ${s.t.toFixed(3)} ${say}`).toBeGreaterThan(-0.035); expect(Math.min(s.chest, s.legs), `in the air at ${s.t.toFixed(3)} ${say}`).toBeLessThan(0.03); }
      // It lies on its chest or shoulder and on its legs, not on one end like a plank against a step.
      const { chest, legs } = shots.at(-1)!; expect(Math.abs(chest - legs), say).toBeLessThan(0.03);
    }
  });
  it.each(["zombie", "skeleton"] as const)("(%s) is no board: back, hips and head turn by themselves, and it comes down on a shoulder", async (kind) => {
    for (const seed of [3, 4]) {
      const { shots } = await dies(kind, "real", { seed }), say = story(shots), own = (s: Shot, a: number, b: number): number => s.turns[a].angleTo(s.turns[b]) * DEG, side = (s: Shot): number => new THREE.Vector3(1, 0, 0).applyQuaternion(s.turns[J.spine2]).y * DEG;
      expect(Math.max(...shots.filter((s) => s.t > 0.2 && s.t < 0.55).map((s) => own(s, J.hips, J.spine2))), say).toBeGreaterThan(24); expect(own(shots.at(-1)!, J.head, J.spine2), say).toBeGreaterThan(30);
      expect(Math.abs(side(shots.at(-1)!)), say).toBeGreaterThan(8); expect(Math.sign(side(shots.at(-1)!)), say).toBe(seed % 2 ? -1 : 1);
      // One knee goes before the other.
      const gives = [0, 1].map((k) => when(shots, (s) => s.knees[k] > 85)); expect(Math.abs(gives[0] - gives[1]), say).toBeGreaterThan(0.015);
    }
  });
  it("falls to the side it was shoved to, and slides on a little when it was on its way", async () => {
    const [left, right] = await Promise.all([dies("zombie", "real", { shove: [4.4, 0] }), dies("zombie", "real", { shove: [-4.4, 0] })]), x = (r: typeof left): number => r.shots.at(-1)!.at[J.head].x; expect(x(left)).toBeGreaterThan(0.1); expect(x(right)).toBeLessThan(-0.1);
    const [walks, stands] = await Promise.all([dies("zombie", "toon", { life: { action: "run", vz: 3 } }), dies("zombie", "toon")]), z = (r: typeof left): number => r.shots.at(-1)!.at[J.hips].z; expect(z(walks) - z(stands)).toBeGreaterThan(0.08); expect(z(walks) - z(stands)).toBeLessThan(0.3);
  });
  it("comes down when it was killed in the middle of a hop, though the rules leave it where it was", async () => {
    for (const look of ["real", "toon"] as const) { const { shots } = await dies("zombie", look, { shove: [0, -4.4], after: 0.1 }), say = story(shots); for (const s of shots.filter((o) => o.t > 0.3)) { expect(s.low, say).toBeLessThan(0.03); expect(s.low, say).toBeGreaterThan(-0.035); } }
  });
  it("is the same at any frame rate, and whoever comes into view meanwhile sees it as far as it is", async () => {
    const model = await modelFor("zombie", 5), at = async (step: number, late = 0): Promise<THREE.Vector3[]> => {
      const m = new Mover(kit, model, "zombie", 3), a = someone("idle", { kind: "zombie", actionTime: 0 }); if (!late) { m.step(a, 1); for (let i = 0; i < 10; i++) m.step(a, 1 / 60); }
      for (let n = Math.ceil(late / step - 1e-9); n * step < 1 + 1e-9; n++) m.step({ ...a, action: "die", actionTime: n * step }, late && n * step < late + step - 1e-9 ? 1 : step); return JOINTS.map((j) => worldOf(m, { x: 0, y: 0, z: 0, yaw: 0, zoom: 1 }, j, ZERO, new THREE.Vector3()));
    };
    const [smooth, slow, late] = [await at(1 / 60), await at(1 / 20), await at(1 / 60, 0.5)]; JOINTS.forEach((j) => { expect(slow[j].distanceTo(smooth[j]), `joint ${j}`).toBeLessThan(1e-4); expect(late[j].distanceTo(smooth[j]), `joint ${j}`).toBeLessThan(0.08); });
  });
  it("leaves the death of a player as it was", async () => {
    const m = new Mover(kit, await modelFor("player", 5), null, 3); m.step(someone("idle"), 1); for (let t = 0; t < 1; t += dt) m.step(someone("die", { actionTime: t }), dt);
    expect(m.lift).toBeCloseTo(0.16 - m.model.skeleton.hipHeight, 5); expect(m.tilt.x).toBeCloseTo(Math.sin(44 / DEG), 5);
  });
});
