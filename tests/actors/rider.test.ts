/** Somebody on a horse, posed frame by frame as the layer does it: the same stage, the same saddle, the same mover, and the hides that are drawn. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import type { ActorView, StyleId } from "../../src/contract";
import type { Pace } from "../../src/actors/beasts/pace";
import { seated } from "../../src/actors/draw/saddle";
import { beatOf, newBody, standOf, type Stand as HorseStand } from "../../src/actors/draw/stage";
import { ACTORS } from "../../src/actors/models";
import { LEVEL } from "../../src/actors/people/cast";
import type { PersonModel } from "../../src/actors/people/model";
import { Mover } from "../../src/actors/people/motion";
import { keepStep } from "../../src/actors/people/rider";
import { worldOf, writeSkin, type Stand } from "../../src/actors/people/skin";
import { bodyMesh, skinned, view } from "./herd";
import { modelFor, moves } from "./people-kit";

const horse = ACTORS.horse, SEATED = 0.09, kit = moves(), { J, RestSkeleton } = kit.module, UP = new THREE.Vector3(0, 1, 0), DEG = 180 / Math.PI;
const LOOKS = Object.entries(LEVEL) as [StyleId, 1 | 3 | 4 | 5][], SIDES = [["L", 1], ["R", -1]] as const;

interface Shot { t: number; mover: Mover; stand: Stand; horse: HorseStand; pace: Pace; saddle: THREE.Vector3; rider: ActorView }
interface Outing {
  model: PersonModel; seconds: number; fps?: number; /** Metres a second at a time. */ speed: (t: number) => number; /** Radians a second to the left. */ turn?: (t: number) => number;
  /** Whether the rider is told the steps of the horse as drawn, or has only its metres. */ told?: boolean; id?: number; /** Seconds in the saddle at the start. */ from?: number;
  change?: (t: number, rider: ActorView, mount: ActorView) => void;
}
function outing(o: Outing, seen: (s: Shot) => void): void {
  const dt = 1 / (o.fps ?? 60), mover = new Mover(kit, o.model, null, 3), body = newBody(horse), mount = view("horse", { id: o.id ?? 7, stride: 812.4 }), rider = view("maker", { id: 1, action: "ride", actionTime: o.from ?? 5 });
  mover.mounted = true;
  for (let i = 0; i * dt <= o.seconds; i++) {
    const t = i * dt, speed = o.speed(t);
    mount.yaw += (o.turn?.(t) ?? 0) * dt; mount.vx = -Math.sin(mount.yaw) * speed; mount.vz = -Math.cos(mount.yaw) * speed;
    if (i) { mount.x += mount.vx * dt; mount.z += mount.vz * dt; mount.stride += speed * dt; rider.actionTime += dt; }
    const did = mount.action; mount.action = speed > 4.5 ? "run" : speed > 0.3 ? "walk" : "idle"; rider.yaw = mount.yaw;
    o.change?.(t, rider, mount);
    // It fades from one action into the next by this clock.
    mount.actionTime = !i ? 1 : mount.action === did ? mount.actionTime + dt : 0;
    Object.assign(rider, { x: mount.x, y: mount.y + 1.15, z: mount.z, vx: mount.vx, vy: mount.vy, vz: mount.vz, stride: mount.stride });
    const its = standOf(body, horse, mount, beatOf(mount), t, 1), on = seated(rider, its.yaw, its.pose, horse, its.at), [x, y, z] = on.at.place;
    const stand = { x, y: y - o.model.skeleton.hipHeight + SEATED, z, yaw: its.yaw + Math.PI, zoom: 1 };
    mover.aside = on.look; mover.stand = stand; if (o.told !== false) keepStep(mover, its.beat.pace!);
    mover.step(rider, i ? dt : 1);
    seen({ t, mover, horse: its, pace: its.beat.pace!, saddle: new THREE.Vector3(x, y, z), rider, stand });
  }
}
/** A shot at every eighth of a stride, or one where the horse stands, once everything has settled. */
function around(o: Omit<Outing, "seconds">, seen: (s: Shot) => void, times = 8): void {
  const done = new Set<number>(), still = o.speed(9) === 0;
  outing({ ...o, seconds: still ? 2.1 : 4 }, (s) => { const n = still ? 0 : Math.floor((s.pace.phase % 1) * times); if (s.t < 2 || done.has(n)) return; done.add(n); seen(s); });
}

/** From the world into the space of the horse: +X its left, +Z where it goes, from the saddle. */
const local = (s: Shot, p: THREE.Vector3): THREE.Vector3 => p.clone().sub(s.saddle).applyAxisAngle(UP, -s.stand.yaw);
/** A joint of the rider there, or a point that it carries. */
const joint = (s: Shot, j: number, off = new THREE.Vector3()): THREE.Vector3 => local(s, worldOf(s.mover, s.stand, j, off, new THREE.Vector3()));
const palmOf = (s: Shot, side: "R" | "L"): THREE.Vector3 => joint(s, J[`hand${side}`], side === "R" ? s.mover.model.sockets.handR : s.mover.model.sockets.handL);
/** Degrees between two bones that meet, 180 when they lie on a line. */
const angle = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3): number => a.clone().sub(b).angleTo(c.clone().sub(b)) * DEG;
const kneeOf = (s: Shot, side: "R" | "L"): number => angle(joint(s, J[`upLeg${side}`]), joint(s, J[`leg${side}`]), joint(s, J[`foot${side}`]));
const elbowOf = (s: Shot, side: "R" | "L"): number => angle(joint(s, J[`arm${side}`]), joint(s, J[`forearm${side}`]), joint(s, J[`hand${side}`]));
const wristOf = (s: Shot, side: "R" | "L"): number => joint(s, J[`hand${side}`]).sub(joint(s, J[`forearm${side}`])).angleTo(new THREE.Vector3(side === "L" ? 1 : -1, 0, 0).applyQuaternion(s.mover.fk.rot[J[`hand${side}`]])) * DEG;
const torsoOf = (s: Shot): number => { const a = joint(s, J.hips), b = joint(s, J.neck); return Math.atan2(b.z - a.z, b.y - a.y) * DEG; };
/** Where the face points: up, and to the left of where the horse goes, in degrees. */
const gazeOf = (s: Shot): [up: number, aside: number] => { const g = new THREE.Vector3(0, 0, 1).applyQuaternion(s.mover.fk.rot[J.head]); return [Math.asin(g.y) * DEG, Math.atan2(g.x, g.z) * DEG]; };
const spread = (n: readonly number[]): number => Math.max(...n) - Math.min(...n);

/** Metres between a point and the hide of the horse beside it, as one look draws it, mane left out. Below zero it is inside; over the back there is nothing to touch. */
function hide(look: StyleId, s: Shot): (p: THREE.Vector3, side: 1 | -1) => number {
  const { solid } = bodyMesh("horse", look, 1), { index, bind, share } = solid, p = skinned(solid, s.horse.pose, s.horse.at.zoom), seat = s.saddle.clone().sub(new THREE.Vector3().fromArray(s.horse.at.place)).applyAxisAngle(UP, -s.stand.yaw);
  const main = (i: number): number => { let best = 0; if (share) for (let k = 1; k < 4; k++) if (share[i * 4 + k] > share[i * 4 + best]) best = k; return bind[i * 4 + (share ? best : bind[i * 4 + 2] > 127 ? 1 : 0)]; };
  const hair = horse.bones.map((b) => /^(mane|forelock|tail)/.test(b.name)), body: number[] = []; for (let i = 0; i < index.length; i += 3) if (!hair[main(index[i])]) body.push(index[i] * 3, index[i + 1] * 3, index[i + 2] * 3);
  return (at, side) => {
    const Y = at.y + seat.y, Z = at.z + seat.z; let far = -Infinity;
    for (let i = 0; i < body.length; i += 3) {
      const a = body[i], b = body[i + 1], c = body[i + 2], ay = p[a + 1] - Y, az = p[a + 2] - Z, by = p[b + 1] - Y, bz = p[b + 2] - Z, cy = p[c + 1] - Y, cz = p[c + 2] - Z;
      if ((ay > 0 && by > 0 && cy > 0) || (ay < 0 && by < 0 && cy < 0) || (az > 0 && bz > 0 && cz > 0) || (az < 0 && bz < 0 && cz < 0)) continue;
      const wa = by * cz - bz * cy, wb = cy * az - cz * ay, wc = ay * bz - az * by, sum = wa + wb + wc;
      if (Math.abs(sum) < 1e-12 || wa * sum < 0 || wb * sum < 0 || wc * sum < 0) continue;
      far = Math.max(far, (side * (wa * p[a] + wb * p[b] + wc * p[c])) / sum - side * seat.x);
    }
    return at.x * side - far;
  };
}
/** Some corners of the rider's own mesh that hang mostly on one of these bones. */
function flesh(s: Shot, bones: RegExp, most = 60): THREE.Vector3[] {
  const { model } = s.mover, m = new Float32Array(model.bones.length * 12), { position: p, bones: b, pull: w } = model.mesh.attributes, own = new Set(model.bones.flatMap((n, i) => (bones.test(n.name) ? [i] : []))), mine: number[] = [];
  writeSkin(m, 0, model, s.mover, s.stand);
  for (let i = 0; i < p.count; i++) for (let k = 0; k < 4; k++) if (w.array[i * w.itemSize + k] > (w.array instanceof Float32Array ? 0.6 : 153) && own.has(b.array[i * b.itemSize + k])) mine.push(i);
  const out: THREE.Vector3[] = [], step = Math.max(1, Math.floor(mine.length / most));
  for (let n = 0; n < mine.length; n += step) {
    const i = mine[n], at = new THREE.Vector3(); let all = 0;
    for (let k = 0; k < 4; k++) { const part = w.array[i * w.itemSize + k]; if (!part) continue; const o = b.array[i * b.itemSize + k] * 12, x = p.getX(i), y = p.getY(i), z = p.getZ(i); all += part; at.x += part * (m[o] * x + m[o + 1] * y + m[o + 2] * z + m[o + 3]); at.y += part * (m[o + 4] * x + m[o + 5] * y + m[o + 6] * z + m[o + 7]); at.z += part * (m[o + 8] * x + m[o + 9] * y + m[o + 10] * z + m[o + 11]); }
    out.push(local(s, at.divideScalar(all)));
  }
  return out;
}
const PARTS = { shin: /^leg/, foot: /^foot/, fist: /^hand|Hand|Starter/ };
/** How deep each part of the rider is in the horse at worst, metres, over a stride. Negative while there is air between them. */
function depths(o: Omit<Outing, "seconds">, look: StyleId, times = 4): Record<string, number> {
  const worst: Record<string, number> = {};
  around(o, (s) => { const skin = hide(look, s); for (const [part, bones] of Object.entries(PARTS)) { const all = flesh(s, bones); for (const [side, k] of SIDES) for (const p of all) if (p.x * k > 0) worst[part + side] = Math.max(worst[part + side] ?? -Infinity, -skin(p, k)); } }, times);
  return worst;
}
/** The largest change of pace of these joints from one frame to the next, metres. */
function jerk(o: Outing, joints: readonly number[], from = 0): number {
  let was: THREE.Vector3[][] = [], most = 0;
  outing(o, (s) => { const now = joints.map((j) => joint(s, j)); if (was.length === 2 && s.t > from) now.forEach((p, i) => { most = Math.max(most, p.clone().sub(was[1][i]).sub(was[1][i].clone().sub(was[0][i])).length()); }); was = [...was, now].slice(-2); });
  return most;
}
const BODY = [J.hips, J.neck, J.head, J.legL, J.legR, J.footL, J.footR], ALL = [...BODY, J.handL, J.handR];
const punch = (at: number) => (t: number, a: ActorView): void => { const hit = t >= at && t < at + 0.42; if (hit !== (a.action === "strike")) { a.action = hit ? "strike" : "ride"; a.actionTime = 0; } };

const leap = (t: number, _: ActorView, c: ActorView): void => { if (t >= 1 && c.y === 0 && t < 1.1 && !c.vy) c.vy = 9.4; if (c.y > 0 || c.vy > 0) { c.y += c.vy / 60; c.vy -= 28 / 60; c.action = "jump"; if (c.y <= 0) { c.y = 0; c.vy = 0; } } };

/** The same person with other limbs: PlayDrop's profiles bring proportions of their own. */
function shaped(model: PersonModel, arms: number, legs: number, back: number): PersonModel {
  const { offset, height } = model.skeleton, scale = new Map([...[J.forearmL, J.handL, J.forearmR, J.handR].map((j) => [j, arms] as const), ...[J.legL, J.footL, J.legR, J.footR].map((j) => [j, legs] as const), ...[J.spine, J.spine1, J.spine2, J.neck].map((j) => [j, back] as const)]);
  const limbs = offset.map((o, j) => o.clone().multiplyScalar(scale.get(j) ?? 1)); limbs[J.hips].y += (offset[J.legL].length() + offset[J.footL].length()) * (legs - 1);
  return Object.create(model, { skeleton: { value: new RestSkeleton(limbs, height) } }) as PersonModel;
}

describe("a rider", () => {
  it.each(LOOKS)("in %s sits at a walk, and rises and folds with a gallop", async (_, level) => {
    for (const who of ["player", "second"] as const) {
      const model = await modelFor(who, level), at = (v: number): { torso: number[]; hips: number[]; knees: number[] } => { const o = { torso: [] as number[], hips: [] as number[], knees: [] as number[] }; around({ model, speed: () => v }, (s) => { o.torso.push(torsoOf(s)); o.hips.push(joint(s, J.hips).y - SEATED); o.knees.push(kneeOf(s, "L"), kneeOf(s, "R")); }); return o; };
      const walk = at(1.6), ride = at(7.6), race = at(9.5), name = `${who} ${level}`;
      for (const v of walk.torso) { expect(v, name).toBeGreaterThan(-3); expect(v, name).toBeLessThan(9); }
      for (const v of walk.hips) expect(Math.abs(v), name).toBeLessThan(0.01);
      for (const v of ride.torso) { expect(v, name).toBeGreaterThan(13); expect(v, name).toBeLessThan(26); }
      for (const v of race.torso) { expect(v, name).toBeGreaterThan(19); expect(v, name).toBeLessThan(34); }
      // Nobody is bolted down, and nobody is thrown about.
      for (const o of [ride, race]) { expect(spread(o.torso), name).toBeGreaterThan(3); expect(spread(o.torso), name).toBeLessThan(9); expect(Math.min(...o.hips), name).toBeGreaterThan(0.004); expect(Math.max(...o.hips), name).toBeLessThan(0.11); }
      if (level > 1) for (const v of [...ride.knees, ...race.knees]) { expect(v, name).toBeGreaterThan(80); expect(v, name).toBeLessThan(130); }
    }
  });
  it("goes up and down less than the back of the horse, whichever foot that set out on", async () => {
    const model = await modelFor("player", 5);
    for (const id of [7, 8, 9, 12]) {
      const back: number[] = [], hips: number[] = [], nose: number[] = [], torso: number[] = [];
      outing({ model, seconds: 4, speed: (t) => Math.min(9.5, 5 * t), id }, (s) => { if (s.t < 3) return; back.push(s.saddle.y); hips.push(s.saddle.y + joint(s, J.hips).y); torso.push(torsoOf(s)); const [x, , , w] = s.horse.pose.global(horse.seat!.bone).q; nose.push(-2 * Math.atan2(x, w)); });
      expect(spread(hips), `horse ${id}`).toBeLessThan(spread(back) * 0.72);
      // The back closes as the forehand comes up.
      const mean = (n: number[]): number => n.reduce((a, b) => a + b, 0) / n.length, a = mean(nose), b = mean(torso), both = nose.reduce((n, v, i) => n + (v - a) * (torso[i] - b), 0) / Math.sqrt(nose.reduce((n, v) => n + (v - a) ** 2, 0) * torso.reduce((n, v) => n + (v - b) ** 2, 0));
      expect(both, `horse ${id}`).toBeGreaterThan(0.6);
    }
  });
  it("keeps the count of the steps with nothing but the metres of the horse", async () => {
    // Where its feet are they cannot tell: see `keepStep`. A stride of the gallop is four metres long.
    const model = await modelFor("player", 5), tops: number[] = []; let was = [NaN, NaN], first = 0, last = 0;
    outing({ model, seconds: 6, speed: (t) => (t < 1 ? 0 : 9.5), told: false }, (s) => { if (s.t < 3) return; first ||= s.pace.phase; last = s.pace.phase; const y = joint(s, J.hips).y; if (was[1] > was[0] && was[1] >= y) tops.push(s.t); was = [was[1], y]; });
    expect(Math.abs(tops.length - (last - first))).toBeLessThan(1.01);
    for (let i = 1; i < tops.length; i++) expect((tops[i] - tops[i - 1]) * 9.5).toBeCloseTo(4, 0);
  });
  it.each(LOOKS.filter(([, level]) => level > 1))("in %s has shins, feet and fists beside the horse and not in it", async (look, level) => {
    // Calves lie on the flank and thighs on the back: cloth gives a little there. In Real the fingers of the left hand are in the mane.
    const deep = { 3: 0.03, 4: 0.02, 5: 0.005 }[level as 3 | 4 | 5];
    for (const who of ["player", "second"] as const) for (const v of [0, 1.6, 7.6, 9.5]) {
      const d = depths({ model: await modelFor(who, level), speed: () => v }, look);
      for (const [side] of SIDES) {
        const name = `${who} ${side} at ${v}`;
        expect(d[`shin${side}`], `shin of ${name}`).toBeLessThan(deep); expect(d[`shin${side}`], `shin of ${name} hangs in the air`).toBeGreaterThan(-0.06);
        expect(d[`foot${side}`], `foot of ${name}`).toBeLessThan(0);
        expect(d[`fist${side}`], `fist of ${name}`).toBeLessThan(level === 5 && side === "L" ? 0.045 : 0.01);
      }
    }
  });
  it("has the legs of a classic body over the edge of the back, and its arms beside the neck", async () => {
    const model = await modelFor("player", 1);
    for (const v of [0, 7.6, 9.5]) around({ model, speed: () => v }, (s) => { const skin = hide("pixel", s); for (const [side, k] of SIDES) { expect(skin(joint(s, J[`foot${side}`]), k)).toBeGreaterThan(0.08); expect(skin(palmOf(s, side), k)).toBeGreaterThan(0.08); } });
  });
  it("rests both fists on the withers with bent elbows and straight wrists, and lets them go along a little", async () => {
    for (const [, level] of LOOKS) for (const who of ["player", "second"] as const) for (const v of [0, 1.6, 7.6, 9.5]) {
      const seen: THREE.Vector3[] = [], name = `${who} ${level} at ${v}`;
      around({ model: await modelFor(who, level), speed: () => v }, (s) => {
        const l = palmOf(s, "L"), r = palmOf(s, "R"); seen.push(l);
        expect(Math.hypot(l.x + r.x, l.y - r.y, l.z - r.z), name).toBeLessThan(0.05); expect(l.z, name).toBeGreaterThan(0.3); expect(l.z, name).toBeLessThan(0.52); expect(l.y, name).toBeGreaterThan(0.17); expect(l.y, name).toBeLessThan(0.36);
        if (level > 1) for (const [side] of SIDES) { expect(elbowOf(s, side), name).toBeGreaterThan(65); expect(elbowOf(s, side), name).toBeLessThan(135); expect(wristOf(s, side), name).toBeLessThan(12); }
      });
      if (v > 7) { const way = ["x", "y", "z"].map((k) => spread(seen.map((p) => p[k as "x"]))); expect(Math.hypot(...way), name).toBeGreaterThan(0.02); expect(Math.hypot(...way), name).toBeLessThan(0.1); }
    }
  });
  it("fits limbs of other lengths", async () => {
    for (const level of [4, 5] as const) for (const [arms, legs, back] of [[0.85, 0.88, 1.08], [1.15, 1.1, 0.92], [0.9, 1.12, 1.1]]) around({ model: shaped(await modelFor("player", level), arms, legs, back), speed: () => 9.5 }, (s) => {
      const skin = hide(level === 4 ? "toon" : "real", s), name = `${level}: ${arms} ${legs} ${back}`;
      for (const [side, k] of SIDES) { expect(skin(joint(s, J[`leg${side}`]), k), name).toBeGreaterThan(0.03); expect(skin(joint(s, J[`foot${side}`]), k), name).toBeGreaterThan(0.03); expect(palmOf(s, side).x * k, name).toBeGreaterThan(0.1); expect(palmOf(s, side).z, name).toBeGreaterThan(0.35); expect(elbowOf(s, side), name).toBeGreaterThan(50); expect(elbowOf(s, side), name).toBeLessThan(135); }
    }, 4);
  });
  it("looks where the player looks, with the hands left on the withers", async () => {
    const model = await modelFor("player", 5), hands: THREE.Vector3[] = [];
    for (const look of [-1, 0, 1]) around({ model, speed: () => 7.6, change: (_, a) => { a.yaw += look; } }, (s) => { const [up, aside] = gazeOf(s); expect(Math.abs(aside - look * DEG)).toBeLessThan(9); expect(Math.abs(up)).toBeLessThan(13); hands.push(palmOf(s, "L")); }, 1);
    for (const h of hands) expect(h.distanceTo(hands[0])).toBeLessThan(0.05);
  });
  it("leans into a bend with the horse, shins at its sides", async () => {
    const model = await modelFor("player", 5);
    for (const way of [1, -1]) outing({ model, seconds: 1.5, speed: () => 9.5, turn: () => 1.4 * way }, (s) => {
      if (s.t < 1 || Math.round(s.t * 60) % 6) return;
      expect((joint(s, J.neck).x - joint(s, J.hips).x) * way).toBeGreaterThan(0.025); const skin = hide("real", s); for (const [side, k] of SIDES) expect(skin(joint(s, J[`leg${side}`]).lerp(joint(s, J[`foot${side}`]), 0.5), k)).toBeGreaterThan(0.03);
    });
  });
  it("carries things beside the neck, and holds on with the other hand", async () => {
    const model = await modelFor("player", 5);
    for (const [more, busy] of [[{ held: "iron_sword" }, "R"], [{ held: "dirt" }, "R"], [{ held: "bow" }, "L"], [{ offhand: "shield" }, "L"]] as const) around({ model, speed: () => 9.5, change: (_, a) => { Object.assign(a, more); } }, (s) => {
      const k = busy === "L" ? 1 : -1, full = palmOf(s, busy), free = palmOf(s, busy === "L" ? "R" : "L"), name = JSON.stringify(more), skin = hide("real", s);
      expect(full.x * k, name).toBeGreaterThan(0.24); expect(skin(full, k), name).toBeGreaterThan(0.06); expect(free.x * -k, name).toBeLessThan(0.2); expect(free.z, name).toBeGreaterThan(0.4);
    }, 4);
  });
  it("never jumps: at a start, at a wall, in a bend, over a fence, getting on, or with something else in hand", async () => {
    const model = await modelFor("player", 5), rides: [string, Omit<Outing, "model" | "seconds">, number][] = [
      ["gallop", { speed: () => 9.5 }, 5], ["metres alone", { speed: () => 9.5, told: false }, 5], ["start and wall", { speed: (t) => (t < 1 ? 0 : t < 3 ? Math.min(9.5, (t - 1) * 13) : 0) }, 35], ["bend", { speed: () => 9.5, turn: (t) => (t > 1 && t < 2 ? 2.5 : 0) }, 16],
      ["fence", { speed: () => 9.5, change: leap }, 32], ["getting on", { speed: () => 0, from: 0 }, 8], ["tools", { speed: () => 9.5, change: (t, a) => { a.held = t > 1 && t < 2 ? "iron_sword" : t > 2.5 ? "dirt" : null; } }, 12], ["shield", { speed: () => 7.6, change: (t, a) => { a.offhand = t > 1 && t < 2 ? "shield" : null; } }, 12],
    ];
    // Millimetres by which the pace of a joint changes from one frame to the next.
    for (const [name, o, most] of rides) expect(jerk({ ...o, model, seconds: 3.5 }, ALL) * 1000, name).toBeLessThan(most);
  });
  it("can stay in the saddle through a blow", async () => {
    const model = await modelFor("player", 5), o: Outing = { model, seconds: 2.5, speed: () => 9.5, change: punch(1) }; let far = 0;
    expect(jerk(o, [J.hips, J.legL, J.legR, J.footL, J.footR, J.handL]) * 1000).toBeLessThan(8);
    outing(o, (s) => { expect(kneeOf(s, "L")).toBeLessThan(130); if (s.rider.action === "strike") far = Math.max(far, joint(s, J.handR).z); });
    expect(far).toBeGreaterThan(0.55);
  });
  it.each([["strike", { held: "iron_sword" }, 0.42], ["dig", { held: "iron_pickaxe" }, 1.2], ["shoot", { held: "bow", draw: 1 }, 1], ["block", { offhand: "shield" }, 1], ["eat", { held: "bread" }, 1], ["hurt", {}, 0.4]] as [ActorView["action"], Partial<ActorView>, number][])("can stay in the saddle to %s", async (action, more, lasts) => {
    for (const level of [4, 5] as const) {
      const o: Outing = { model: await modelFor("player", level), seconds: 3, speed: () => 9.5, change: (t, a) => { Object.assign(a, more); const on = t >= 1 && t < 1 + lasts, to = on ? action : "ride"; if (a.action !== to) { a.action = to; a.actionTime = 0; } } };
      // A blow with a haft fades in from the frame before it, which costs a frame of the gallop.
      expect(jerk(o, [J.hips, J.legL, J.legR, J.footL, J.footR], 0.5) * 1000, `${level}`).toBeLessThan(18);
      outing(o, (s) => { if (s.t > 0.5) for (const [side] of SIDES) { expect(kneeOf(s, side), `${level} at ${s.t}`).toBeGreaterThan(75); expect(kneeOf(s, side), `${level} at ${s.t}`).toBeLessThan(130); } });
    }
  });
  it("gives the same pose for the same moment, whatever the frame rate", async () => {
    const model = await modelFor("player", 5), at = (fps: number): THREE.Vector3[] => { let last: THREE.Vector3[] = []; outing({ model, seconds: 3, speed: () => 9.5, fps }, (s) => { last = ALL.map((j) => joint(s, j)); }); return last; }, slow = at(30), fast = at(120);
    slow.forEach((p, i) => expect(p.distanceTo(fast[i])).toBeLessThan(0.012));
  });
});
