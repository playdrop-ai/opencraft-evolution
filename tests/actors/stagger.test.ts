/** What a blow that does not kill does to zombies and skeletons in the looks without a bearing of their own (`fall-reel.ts`). The Real one is in `foes-shape.test.ts`. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import type { ActorView } from "../../src/contract";
import { LEVEL } from "../../src/actors/people/cast";
import { Mover } from "../../src/actors/people/motion";
import { worldOf } from "../../src/actors/people/skin";
import { modelFor, moves, someone } from "./people-kit";

const kit = moves(), { J } = kit.module, dt = 1 / 60, ZERO = new THREE.Vector3(), HERE = { x: 0, y: 0, z: 0, yaw: 0, zoom: 1 };
const LOOKS = ["pixel", "voxel", "toon"] as const, ALL = (["zombie", "skeleton"] as const).flatMap((kind) => LOOKS.map((look) => [kind, look] as const));
type Kind = (typeof ALL)[number][0];
/** Metres a second to its left and ahead. The rules shove with 4.4 at least, and it is braked within a quarter of a second. */
type Shove = readonly [left: number, ahead: number];

interface Shot { t: number; /** How far each joint is from where it would be without the blow. */ off: THREE.Vector3[]; tilt: number }
/** Two of the same body live the same life, and one of them is struck at 0, or every `again` seconds. */
async function struck(kind: Kind, look: (typeof LOOKS)[number], shove: Shove, how: { step?: number; again?: number; life?: Partial<ActorView>; action?: ActorView["action"]; seconds?: number } = {}): Promise<Shot[]> {
  const model = await modelFor(kind, LEVEL[look]), two = [new Mover(kit, model, kind, 3), new Mover(kit, model, kind, 3)], step = how.step ?? dt, action = how.action ?? "idle", shots: Shot[] = [], joints = Object.values(J) as number[]; for (const m of two) m.real = false;
  const yaw = how.life?.yaw ?? 0, base = { kind, held: kind === "skeleton" ? "bow" : null, ...how.life, yaw } as Partial<ActorView>, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  for (const m of two) { m.step(someone("idle", base), 1); for (let i = 0; i < 20; i++) m.step(someone("idle", { ...base, actionTime: i / 30 }), 1 / 30); }
  for (let n = 0; n * step < (how.seconds ?? 1); n++) {
    const t = n * step, since = how.again ? t % how.again : t, k = Math.max(0, 1 - since / 0.23), life = { ...base, actionTime: t };
    // Ahead of it is (fx, fz), and its left is that turned by a quarter.
    two[0].step(someone(action, { ...life, hurt: Math.max(0, 1 - since * 3), vx: (shove[1] * fx + shove[0] * fz) * k, vz: (shove[1] * fz - shove[0] * fx) * k }), step); two[1].step(someone(action, life), step);
    const [a, b] = two.map((m) => joints.map((j) => worldOf(m, HERE, j, ZERO, new THREE.Vector3()))); shots.push({ t, off: a.map((p, i) => p.sub(b[i])), tilt: two[0].tilt.angleTo(two[1].tilt) * 180 / Math.PI });
  }
  return shots;
}
const JOINT = (j: number): number => (Object.values(J) as number[]).indexOf(j), HEAD = JOINT(J.head), FEET = [JOINT(J.footL), JOINT(J.footR)];
const say = (shots: readonly Shot[]): string => shots.filter((_, i) => i % 2 === 0).map(({ t, off, tilt }) => `${t.toFixed(3)} head ${off[HEAD].toArray().map((x) => x.toFixed(3)).join(" ")} hips ${off[JOINT(J.hips)].y.toFixed(3)} feet ${FEET.map((j) => off[j].length().toFixed(3)).join(" ")} tilt ${tilt.toFixed(1)}`).join("\n");

describe("a zombie or a skeleton that lives through a blow", () => {
  it.each(ALL)("(%s, %s) is thrown back and catches itself: seen at a glance, never in one frame, and soon over", async (kind, look) => {
    const shots = await struck(kind, look, [0, -4.4]), story = say(shots), far = shots.map((s) => s.off[HEAD].length()), peak = far.indexOf(Math.max(...far));
    // It starts with the blow, but no frame of it is a switch.
    expect(far[0], story).toBeGreaterThan(0.005); far.forEach((_, i) => expect(shots[i].off[HEAD].distanceTo(i ? shots[i - 1].off[HEAD] : ZERO), `at ${shots[i].t.toFixed(3)}\n${story}`).toBeLessThan(0.11));
    expect(far[peak], story).toBeGreaterThan(0.12); expect(far[peak], story).toBeLessThan(0.45); expect(shots[peak].t, story).toBeGreaterThan(0.03); expect(shots[peak].t, story).toBeLessThan(0.17); expect(shots[peak].off[HEAD].z, story).toBeLessThan(-0.1);
    for (const s of shots.filter((o) => o.t > 0.65)) expect(s.off[HEAD].length(), story).toBeLessThan(0.03);
    // Knees have to give for that, not feet: they stay where they stood.
    if (look !== "pixel") { expect(Math.min(...shots.map((s) => s.off[JOINT(J.hips)].y)), story).toBeLessThan(-0.02); for (const s of shots) for (const j of FEET) expect(s.off[j].length(), story).toBeLessThan(0.03); }
  });
  it("goes where it was shoved to, whichever way it stands", async () => {
    for (const yaw of [0, 2.1]) {
      const [back, on, left, right] = await Promise.all(([[0, -4.4], [0, 4.4], [4.4, 0], [-4.4, 0]] as const).map(async (shove) => { const shots = await struck("zombie", "toon", shove, { life: { yaw } }); return shots[6].off[HEAD]; }));
      expect(back.z).toBeLessThan(-0.08); expect(on.z).toBeGreaterThan(0.08); expect(left.x).toBeGreaterThan(0.08); expect(right.x).toBeLessThan(-0.08);
    }
  });
  it("does not lie down in the air under blow after blow", async () => {
    for (const kind of ["zombie", "skeleton"] as const) { const shots = await struck(kind, "toon", [0, -4.4], { again: 0.3, seconds: 2.4 }); expect(Math.max(...shots.map((s) => s.tilt)), say(shots)).toBeLessThan(35); }
  });
  it("is the same on a slow machine", async () => {
    const [smooth, slow] = await Promise.all([struck("skeleton", "voxel", [0, -4.4]), struck("skeleton", "voxel", [0, -4.4], { step: 1 / 20 })]), most = (shots: readonly Shot[]): number => Math.max(...shots.map((s) => s.off[HEAD].length()));
    expect(most(slow)).toBeGreaterThan(most(smooth) * 0.7); expect(most(slow)).toBeLessThan(most(smooth) * 1.15); expect(slow.at(-1)!.off[HEAD].length()).toBeLessThan(0.03);
  });
  it("still lands its own blow in time when it is struck in the middle of it", async () => {
    const calm = await modelFor("zombie", 4), m = [new Mover(kit, calm, "zombie", 3), new Mover(kit, calm, "zombie", 3)], id = (x: Mover): string => (x.animator as unknown as { action: { id: string } }).action.id; for (const x of m) { x.real = false; x.step(someone("idle", { kind: "zombie" }), 1); }
    for (let t = 0; t < 0.5; t += dt) { m[0].step(someone("strike", { kind: "zombie", actionTime: t, hurt: Math.max(0, 1 - 3 * t), vz: 4.4 * Math.max(0, 1 - t / 0.23) }), dt); m[1].step(someone("strike", { kind: "zombie", actionTime: t }), dt); expect(id(m[0])).toBe(id(m[1])); expect(m[0].animator.pose === m[1].animator.pose).toBe(false); }
    const hand = m.map((x) => worldOf(x, HERE, J.handR, ZERO, new THREE.Vector3())); expect(hand[0].distanceTo(hand[1])).toBeLessThan(0.12);
  });
});
