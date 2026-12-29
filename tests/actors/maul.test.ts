/** A zombie's blow and what it does to a maker, as they are seen: hands that arrive with the harm, and legs that do not sprint because of a shove. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import type { ActorView } from "../../src/contract";
import { LEVEL } from "../../src/actors/people/cast";
import { LANDS, RAISED } from "../../src/actors/people/maul";
import type { PersonModel } from "../../src/actors/people/model";
import { Mover } from "../../src/actors/people/motion";
import { worldOf, writeSkin, type Stand } from "../../src/actors/people/skin";
import { ZOMBIE_WINDUP } from "../../src/contract";
import { FLOOR, give, quietSim, run } from "../sim-fake-world";
import { modelFor, moves, someone } from "./people-kit";

const kit = moves(), { J } = kit.module, dt = 1 / 60, HERE: Stand = { x: 0, y: 0, z: 0, yaw: 0, zoom: 1 }, ZERO = new THREE.Vector3();
const LOOKS = Object.keys(LEVEL) as (keyof typeof LEVEL)[];
const spot = (m: Mover, joint: number, stand = HERE): THREE.Vector3 => worldOf(m, stand, joint, ZERO, new THREE.Vector3());
const standOf = (a: ActorView): Stand => ({ x: a.x, y: a.y, z: a.z, yaw: a.yaw + Math.PI, zoom: 1 });
async function mover(body: "zombie" | "player", look: keyof typeof LEVEL): Promise<Mover> { const m = new Mover(kit, await modelFor(body, LEVEL[look]), body === "zombie" ? body : null, 3); m.real = look === "real"; return m; }
it.each(LOOKS)("raises the torch during a sustained brazier hold in %s", async (look) => {
  const m = await mover("player", look);
  const hand = (frame: number) => {
    m.step(someone("place", { held: "torch", actionTime: frame * dt }), dt);
    return spot(m, J.handR).y;
  };
  let low = Infinity, high = -Infinity;
  for (let frame = 0; frame < 110; frame++) {
    const y = hand(frame);
    if (frame >= 18 && frame < 30) low = Math.min(low, y);
    if (frame >= 75) high = Math.max(high, y);
  }
  expect(high - low).toBeGreaterThan(0.28);
});

/** Every drawn corner of a body between the belt and the chin. */
function corners(m: Mover, stand: Stand): THREE.Vector3[] {
  const model: PersonModel = m.model, s = new Float32Array(model.bones.length * 12), { position: p, bones: b, pull: w } = model.mesh.attributes, out: THREE.Vector3[] = []; writeSkin(s, 0, model, m, stand);
  for (let i = 0; i < p.count; i += model.level > 3 ? 3 : 1) {
    const at = [0, 0, 0]; let all = 0;
    for (let k = 0; k < 4; k++) { const share = w.array[i * w.itemSize + k]; if (!share) continue; all += share; const o = b.array[i * b.itemSize + k] * 12; for (let r = 0; r < 3; r++) at[r] += share * (s[o + r * 4] * p.getX(i) + s[o + r * 4 + 1] * p.getY(i) + s[o + r * 4 + 2] * p.getZ(i) + s[o + r * 4 + 3]); }
    const y = at[1] / all - stand.y; if (y > 0.8 && y < 1.45) out.push(new THREE.Vector3(at[0] / all, at[1] / all, at[2] / all));
  }
  return out;
}

describe("a zombie's blow", () => {
  it.each(LOOKS)("(%s) shows its arms high first, and brings them down as far ahead as they go when the rules say so", async (look) => {
    const m = await mover("zombie", look), life = { kind: "zombie", vz: 2.7 } as const; m.step(someone("run", life), 1); for (let i = 0; i < 30; i++) m.step(someone("run", { ...life, actionTime: i * dt }), dt);
    const seen: { t: number; y: number; z: number }[] = [];
    for (let i = 0; i * dt < LANDS + 0.19; i++) { m.step(someone("strike", { kind: "zombie", actionTime: i * dt }), dt); const p = spot(m, J.handR); seen.push({ t: i * dt, y: p.y, z: p.z }); }
    const at = (t: number) => seen[Math.round(t / dt)], far = Math.max(...seen.map((s) => s.z)), say = seen.map((s) => `${s.t.toFixed(2)} ${s.y.toFixed(2)} ${s.z.toFixed(2)}`).join("\n");
    expect(LANDS).toBe(ZOMBIE_WINDUP); expect(at(RAISED).y, say).toBeGreaterThan(1.35); expect(at(RAISED).z, say).toBeLessThan(0.45);
    expect(at(LANDS).z, say).toBeGreaterThan(0.75); expect(at(LANDS).z, say).toBeGreaterThan(far - 0.03); expect(at(LANDS).y, say).toBeLessThan(at(RAISED).y - 0.25);
    // It is not over at once: the hands stay there for a moment.
    expect(at(LANDS + 0.08).z, say).toBeGreaterThan(0.65);
  });
});

/** Legs that walk or run while somebody is thrown, at most. */
async function thrown(look: keyof typeof LEVEL, a: (t: number) => Partial<ActorView>, before: Partial<ActorView> = {}, step = dt, seconds = 0.45): Promise<{ run: number; walk: number; mover: Mover; last: number }> {
  const m = await mover("player", look), base = { held: "iron_sword" }; m.step(someone("idle", { ...base, ...before }), 1); for (let i = 0; i < 30; i++) m.step(someone(before.action ?? "idle", { ...base, ...before, actionTime: i * dt }), dt);
  let run = 0, walk = 0; for (let t = 0; t < seconds; t += step) { m.step(someone("hurt", { ...base, actionTime: t, hurt: Math.max(0, 1 - 3 * t), ...a(t) }), step); if (t > 0.12) { run = Math.max(run, m.animator.runWeight); walk = Math.max(walk, m.animator.strideWeight); } }
  return { run, walk, mover: m, last: m.animator.strideWeight };
}
const fades = (t: number): number => Math.max(0, 6 - 20 * t);

describe("a maker who is thrown back", () => {
  it.each(LOOKS)("(%s) does not run, whichever way the shove goes and whatever the hands do", async (look) => {
    for (const more of [(t: number) => ({ vz: -fades(t) }), (t: number) => ({ vx: fades(t) }), (t: number) => ({ vz: fades(t) }), (t: number) => ({ vz: -fades(t), action: "strike" as const })]) { const s = await thrown(look, more); expect(s.run).toBeLessThan(0.02); expect(s.walk).toBeLessThan(0.05); }
  });
  it("shows the blow with the chest and stays on both feet", async () => {
    const still = await thrown("real", () => ({ action: "idle", hurt: 0 }), {}, dt, 0.2), hit = await thrown("real", (t) => ({ vz: -fades(t) }), {}, dt, 0.2);
    expect(spot(still.mover, J.head).distanceTo(spot(hit.mover, J.head))).toBeGreaterThan(0.08); for (const j of [J.footL, J.footR]) expect(spot(hit.mover, j).y).toBeLessThan(0.2);
  });
  it("is the same on a slow machine, and on a friend's that sees the shove after the wound", async () => {
    expect((await thrown("real", (t) => ({ vz: -fades(t) }), {}, 1 / 20)).walk).toBeLessThan(0.05);
    const late = await thrown("real", (t) => ({ vz: t < 0.1 ? 0 : -fades(t - 0.1) * Math.min(1, (t - 0.08) * 20) }), {}, dt, 0.4); expect(late.run).toBeLessThan(0.05);
  });
  it("runs on when struck from behind, walks on through thorns, and starts to walk while burning", async () => {
    const away = { action: "run", vz: 5.6 } as const; expect((await thrown("real", (t) => ({ vz: 5.6 + fades(t) }), away)).last).toBeGreaterThan(0.9);
    const walk = { action: "walk", vz: 3 } as const; expect((await thrown("real", () => walk, walk)).last).toBeGreaterThan(0.9);
    expect((await thrown("real", (t) => ({ action: "walk", vz: Math.min(4.3, 50 * t) }))).last).toBeGreaterThan(0.9);
  });
  it("finds back into the step as soon as they walk again", async () => {
    const s = await thrown("real", (t) => (t < 0.3 ? { vz: -fades(t) } : { action: "walk", vz: 4.3 }), {}, dt, 0.8); expect(s.last).toBeGreaterThan(0.95);
  });
});

it.each(LOOKS)("(%s) in a fight by the rules the hands are at the chest when it hurts, and nobody sprints backwards", async (look) => {
  const sim = quietSim(), p = sim.player; sim.dayTick = 14000; p.shield = 0; give(sim, 0, "iron_sword"); const c = sim.addCreature("zombie", 0.5, FLOOR + 1, -4); Object.assign(c, { ground: true, angry: 5 });
  const foe = await mover("zombie", look), hero = await mover("player", look); let gap = 9, was = 9, hits = 0, since = 99, ran = 0, first = true;
  for (let i = 0; i < 260 && hits < 2; i++) {
    const { actors } = sim.view(1), me = actors[0], it = actors[1]; hero.step(me, first ? 1 : dt); foe.step(it, first ? 1 : dt); first = false;
    if (since++ < 24) ran = Math.max(ran, hero.animator.runWeight);
    // Where the zombie is, it looks along +z at somebody who stands there.
    const reach = Math.max(...corners(foe, standOf(it)).map((v) => v.z)), front = corners(hero, standOf(me)).filter((v) => Math.abs(v.x - me.x) < 0.14).map((v) => v.z);
    // The chest of the Pixel look is one box, with no corner in its middle.
    const chest = front.length ? Math.min(...front) : spot(hero, J.spine2, standOf(me)).z - 0.12; was = gap; gap = chest - reach;
    const health = p.health; run(sim, 1); if (p.health < health) { hits++; since = 0; const now = sim.view(1).actors[1]; expect(now.action).toBe("strike"); expect(now.actionTime).toBeCloseTo(LANDS + dt, 1); /* Arms of one piece, as in the Pixel look, reach a little less far. */ expect(Math.min(gap, was), `gap ${gap.toFixed(3)}`).toBeLessThan(look === "pixel" ? 0.15 : 0.12); expect(Math.min(gap, was), `gap ${gap.toFixed(3)}`).toBeGreaterThan(-0.12); }
  }
  expect(hits).toBe(2); expect(ran).toBeLessThan(0.05);
});
