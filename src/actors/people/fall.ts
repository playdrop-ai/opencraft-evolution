/**
 * How the two common dead die, in every look. The blow jolts them, one knee gives and then the other, the arms let go of whatever they were
 * doing, the body sinks on its knees, turns over one shoulder and comes down on it, and what is still loose settles. It begins with the pose
 * they were in, so nothing jumps, and it is over before the layer lets them fade.
 *
 * The rules hold the clock, as for every deed. Heights are not written down: the skin is asked where it touches (`fall-ground.ts`), and the
 * body rests on that. Players fall as they always did.
 */
import * as THREE from "three/webgpu";
import type { ActorView } from "../../contract";
import { ARM, CHEST, LEG, SEAT, Touch } from "./fall-ground";
import { Reel } from "./fall-reel";
import type { Pose } from "./kit-types";
import type { Mover } from "./motion";

type Six = readonly [number, number, number, number, number, number];
/** Seconds after the last blow: jolted, one knee gone, on the knees, on the way over, down, settled. Before the first is the pose of life. */
const AT = [0, 0.09, 0.22, 0.34, 0.52, 0.7, 0.93] as const, KNEES = AT[3], DOWN = AT[5], STILL = AT[6];
/**
 * A number on its way through these moments, without a stop at any of them. With `lands` it arrives at the ground at full speed: a body does
 * not brake before it hits.
 */
class Way {
  private readonly v: readonly number[]; private readonly into: number[] = []; private readonly out: number[] = [];
  constructor(v: Six, lands = false, from = 0) {
    this.v = [from, ...v]; const rise = (i: number): number => (this.v[i + 1] - this.v[i]) / (AT[i + 1] - AT[i]);
    this.v.forEach((_, i) => { const a = i ? rise(i - 1) : 0, b = i < AT.length - 1 ? rise(i) : 0, m = a * b > 0 ? (2 * a * b) / (a + b) : 0, hits = lands && AT[i] === DOWN; this.into.push(hits ? a * 1.2 : m); this.out.push(hits ? 0 : m); });
  }
  at(t: number): number {
    let i = 0; while (i < AT.length - 2 && t > AT[i + 1]) i++;
    const h = AT[i + 1] - AT[i], x = Math.min(1, Math.max(0, (t - AT[i]) / h)), y = 1 - x;
    return this.v[i] * y * y * (1 + 2 * x) + this.v[i + 1] * x * x * (3 - 2 * x) + h * (this.out[i] * x * y * y - this.into[i + 1] * x * x * y);
  }
}
/** The whole body about its hips, in degrees: forward, over to the side it falls to, turned that way, and rolled on that shoulder. `ahead`: leg lengths that the hips go. */
const BODY = { pitch: new Way([-3, 2, 15, 45, 86, 86], true), side: new Way([2, 7, 11, 11, 3, 0]), turn: new Way([3, 8, 14, 20, 24, 25]), roll: new Way([0, 3, 7, 13, 17, 13], true), ahead: new Way([-0.03, 0.02, 0.09, 0.16, 0.2, 0.2]) };
/** The back: bent forward, turned, bent to the side. The head: nodding, turned away from the ground, tipped. */
const BACK = { bend: new Way([-5, 12, 31, 26, 4, 5], true), turn: new Way([13, 19, 15, 13, 11, 9]), tip: new Way([2, 6, 9, 6, 3, 4]) };
const HEAD = { nod: new Way([12, 4, 28, 14, -14, -7], true), turn: new Way([-8, -3, 8, 22, 40, 48]), tip: new Way([3, 9, 10, 6, 2, 5]) };
type Leg = Record<"up" | "out" | "spin" | "knee" | "sole", Way>;
/** Legs: thigh forward, thigh out, turned outward about itself, knee, sole down. The one on the side it falls to gives first, and ends drawn up beside the body with the shin flat on the ground. */
const LEAD: Leg = { up: new Way([20, 52, 24, 14, 12, 14], false, 4), out: new Way([4, 8, 11, 16, 24, 26], false, 3), spin: new Way([2, 6, 10, 32, 76, 86]), knee: new Way([42, 100, 106, 98, 46, 42], false, 8), sole: new Way([-14, -26, 18, 54, 46, 40]) };
const LAST: Leg = { up: new Way([10, 44, 26, 10, 4, 5], false, 4), out: new Way([3, 5, 7, 8, 7, 7], false, 3), spin: new Way([1, 3, 5, 10, 16, 20]), knee: new Way([24, 86, 106, 94, 22, 12], false, 8), sole: new Way([-8, -22, 18, 56, 54, 52]) };
/** Legs of one piece have no knees to give. They slip away behind, one after the other, until the body is low enough to go over. */
const none = new Way([0, 0, 0, 0, 0, 0]), SLIP: readonly [lead: Leg, last: Leg] = [
  { up: new Way([-9, -34, -46, -19, 3, 3]), out: new Way([4, 9, 12, 12, 12, 12], false, 2), spin: none, knee: none, sole: none }, { up: new Way([-2, -20, -40, -24, 1, 2]), out: new Way([3, 5, 8, 8, 8, 8], false, 2), spin: none, knee: none, sole: none }];
/** Hands: out, up and ahead of the shoulder, in arm lengths, as in `acts.ts`. The near one ends beside the body, the other is thrown over in front of it. */
const NEAR = { out: new Way([0.26, 0.36, 0.34, 0.4, 0.46, 0.48]), up: new Way([-0.56, -0.7, -0.84, -0.74, -0.6, -0.64]), on: new Way([0.58, 0.4, 0.2, 0.28, 0.22, 0.14]), pole: [0.75, -0.25, -0.6] as const };
const OVER = { out: new Way([0.3, 0.46, 0.4, 0.48, 0.52, 0.56]), up: new Way([-0.6, -0.74, -0.78, -0.42, -0.02, 0.1]), on: new Way([0.6, 0.44, 0.3, 0.48, 0.5, 0.36]), pole: [0.95, -0.25, -0.3] as const };
/** Seconds in which the back, the legs and the arms leave the pose of life. The blow is in the back, so that goes first. */
const LEAVES = { back: 0.13, legs: 0.2, arms: 0.24 };
/** What a body of flesh and one of bones alone make of it: how much faster it falls, and degrees that the chest springs back from the ground. */
const KIND = { zombie: { pace: 1, springs: 2.6 }, skeleton: { pace: 1.07, springs: 4.5 } } as const;
/** Metres that whoever was on the way still slides, at most. */
const SLIDES = 0.2;
const SIDES = ["L", "R"] as const; type Side = (typeof SIDES)[number];
/** What only the skin can say, in radians: how much further this body has to lean until chest and legs both lie, how much each leg has to sink, and how much more the knees bend. */
interface Fit { lean: number; L: number; R: number; bend: number }

const RAD = Math.PI / 180, clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x)), ease = (x: number): number => { const t = clamp(x); return t * t * (3 - 2 * t); };
const q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), w = new THREE.Vector3(), way = new THREE.Vector3(), pole = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0);
const turned = (x: number, y: number, z: number, order: "YXZ" | "ZXY" = "YXZ"): THREE.Quaternion => q.setFromEuler(e.set(x * RAD, y * RAD, z * RAD, order));

export class Fall {
  private readonly reel: Reel;
  private readonly touch: Touch;
  /** The last pose of life, and where the hands and elbows were from the shoulder, in the axes of the chest. */
  private readonly was: Pose; private readonly tilt = new THREE.Quaternion(); private lift = 0; private sink = 0; private known = false;
  private readonly hands = { L: new THREE.Vector3(), R: new THREE.Vector3() }; private readonly elbows = { L: new THREE.Vector3(), R: new THREE.Vector3() }; private readonly root = new THREE.Vector3();
  private dying = false; private side: 1 | -1 = 1;
  /** How far from the ground its soles were then, how high the hips are then and on its knees, how high a blow had thrown it, and the way it was going, in its own axes. */
  private gap = 0; private high = 0; private knelt = 0; private hop = 0; private left = 0; private ahead = 0;
  /** What makes it lie flat, and the pose in which it then stays. */
  private flat: Fit = { lean: 0, L: 0, R: 0, bend: 0 }; private readonly end: Pose; private readonly endTilt = new THREE.Quaternion(); private endLift: number | null = null;
  private floor = 0; private last = 0; private calm = 0; private vx = 0; private vz = 0;
  /** Where the hips are, as seen from outside: `pose.root` turns with the body. */
  private readonly hips = new THREE.Vector3();
  /** -1 to 1, so that no two fall alike. */
  private readonly own: number;
  constructor(private readonly mover: Mover, private readonly kind: "zombie" | "skeleton", private readonly seed: number) {
    const { Pose } = mover.moves.module; this.touch = new Touch(mover.model); this.reel = new Reel(kind, seed); this.was = new Pose(); this.end = new Pose(); this.own = ((seed * 0.618034) % 1) * 2 - 1;
  }

  /** Before the pose of a frame is made: sees the blow, and says whether the legs have to stand for it. */
  feel(a: ActorView, dt: number, speed: number): { readonly pace: number; readonly stun: number } { this.reel.step(a, dt, speed); return this.reel; }
  /**
   * After the pose of a frame is made: lays the last blow over it, or takes over for good. `reels`: nobody else shows the blow. `stands`: on both
   * feet. `sink`: metres that the body is already drawn lower than the rules have it.
   */
  step(a: ActorView, dt: number, reels: boolean, stands: boolean, sink: number): void {
    const { mover, reel } = this;
    if (a.action === "die") { if (!this.dying) this.begin(a, dt <= 0.25); this.die(a.actionTime * KIND[this.kind].pace); return; }
    this.dying = false; if (reels) reel.lay(mover, stands, this.touch);
    this.was.copy(mover.pose); this.tilt.copy(mover.tilt); this.lift = mover.lift; this.sink = sink; this.known = true;
    this.calm = Math.abs(a.y - this.last) < 0.004 ? this.calm + dt : 0; this.last = a.y; if (this.calm > 0.05 || reel.age > 0.6) this.floor = a.y; this.vx = a.vx; this.vz = a.vz;
  }

  private begin(a: ActorView, seen: boolean): void {
    const { mover, reel, touch, was, hands, elbows } = this, { fk, pose, model: { skeleton }, moves: { module: { J } } } = mover; this.dying = true; this.known &&= seen; this.endLift = null;
    // It falls to where it was pushed last, if that was to a side.
    this.side = reel.age < 0.8 && Math.abs(reel.way.left) > 0.35 ? (reel.way.left > 0 ? 1 : -1) : this.seed % 2 ? 1 : -1;
    this.gap = this.hop = this.left = this.ahead = 0; this.root.set(0, 0, 0);
    if (this.known) {
      pose.copy(was); mover.tilt.copy(this.tilt); mover.lift = this.lift + this.sink; fk.compute(skeleton, pose); this.gap = clamp(touch.ask(mover).low, -0.25, 0.25);
      this.root.copy(was.root).applyQuaternion(this.tilt); this.high = skeleton.hipHeight + mover.lift + this.root.y; q.copy(fk.rot[J.spine2]!).invert();
      for (const s of SIDES) { const arm = fk.pos[J[`arm${s}`]]!; hands[s].copy(fk.pos[J[`hand${s}`]]!).sub(arm).applyQuaternion(q).divideScalar(skeleton.armLen); elbows[s].copy(fk.pos[J[`forearm${s}`]]!).sub(arm).applyQuaternion(q).normalize(); }
      // The rules take it out of the world in the middle of a hop, and there it would hang. Higher than a hop is a ledge.
      const rise = a.y - this.floor; this.hop = reel.age < 0.6 && rise > 0 && rise < 0.5 ? rise : 0;
      const fx = -Math.sin(a.yaw), fz = -Math.cos(a.yaw); this.ahead = this.vx * fx + this.vz * fz; this.left = this.vx * fz - this.vz * fx;
    }
    // How this body lies and how high it kneels, before anything of it is shown: on the way there it only has to go there.
    mover.lift = 0; this.flat = this.lies(DOWN, { lean: 0, L: 0, R: 0, bend: 0 }, 8); this.shape(KNEES, this.flat); this.knelt = this.above();
  }
  /** Height of the hips over the ground when the pose of now stands on it. */
  private above(): number { return this.mover.model.skeleton.hipHeight + this.hips.y - this.touch.ask(this.mover).low; }

  private die(t: number): void {
    const { mover, touch } = this, { pose, fk, tilt, model: { skeleton, level } } = mover;
    if (this.endLift !== null && t >= STILL) { pose.copy(this.end); tilt.copy(this.endTilt); mover.lift = this.endLift; fk.compute(skeleton, pose); return; }
    const flat = ease((t - DOWN + 0.17) / 0.22), gap = this.gap * (1 - ease(t / 0.2)); let fit = this.flat; mover.lift = 0;
    if (t >= DOWN) fit = this.lies(t, fit, 6);
    else {
      this.shape(t, fit);
      // It sinks as fast as it falls, and nobody grows while they die: legs that come together out of a step would lift the hips. So the knees bend as much more as that takes.
      if (this.known && level > 1 && t < KNEES) {
        const most = this.high + (this.knelt - this.high) * (t / KNEES) ** 2 - gap;
        if (this.above() > most) { let least = 0, enough = 0.9; for (let n = 0; n < 7; n++) { const half = (least + enough) / 2; this.shape(t, { ...fit, bend: half }); if (this.above() > most) least = half; else enough = half; } this.shape(t, { ...fit, bend: enough }); }
      }
    }
    // The chest springs back a little from the ground, while the legs stay.
    const up = clamp((t - DOWN) / 0.18); if (up > 0 && up < 1) { const back = KIND[this.kind].springs * RAD * Math.sin(up * Math.PI) * (1 - up); this.shape(t, { ...fit, lean: fit.lean - back, L: fit.L - back, R: fit.R - back }); }
    const lift = gap - touch.ask(mover).low;
    // Arms lie on the ground, not in it, and not above it.
    for (const side of SIDES) {
      let raise = 0; this.limp(side, t, 0, flat); fk.compute(skeleton, pose); touch.ask(mover);
      const hangs = Math.max(0, touch.y[ARM[side]] + lift) * (1 - flat);
      for (let n = 0; n < 5; n++) { const by = hangs - touch.y[ARM[side]] - lift; if (Math.abs(by) < 0.003) break; raise += by; this.limp(side, t, raise, flat); fk.compute(skeleton, pose); touch.ask(mover); }
    }
    // What was drawn lower already stays so, the rest of the hop falls.
    mover.lift = lift - Math.min(this.hop, this.sink + 5 * t * t);
    if (t >= STILL) { this.end.copy(pose); this.endTilt.copy(tilt); this.endLift = mover.lift; }
  }

  /** Down on the chest and the seat, however thick they are, with both legs beside them. Leaves the body in that pose. */
  private lies(t: number, from: Fit, tries: number): Fit {
    const { mover, touch, side } = this, { fk, tilt, moves: { module: { J } } } = mover, fit = { ...from }; this.shape(t, fit);
    for (let n = 0; n < tries; n++) {
      const { x, y, z } = touch.ask(mover), a = side * BODY.turn.at(t) * RAD, span = (x[CHEST] - x[SEAT]) * Math.sin(a) + (z[CHEST] - z[SEAT]) * Math.cos(a), leans = Math.atan2(y[CHEST] - y[SEAT], Math.max(0.3, span)), low = Math.min(y[CHEST], y[SEAT]);
      fit.lean = clamp(fit.lean + leans, -0.6, 0.6);
      // What the trunk turns the legs turn with it, so that is taken back at the hip.
      for (const s of SIDES) { const hip = v.copy(fk.pos[J[`upLeg${s}`]]!).sub(mover.model.skeleton.restPos[J.hips]!).applyQuaternion(tilt), far = Math.hypot(x[LEG[s]] - hip.x, z[LEG[s]] - hip.z); fit[s] = clamp(fit[s] + leans + 0.9 * Math.atan2(y[LEG[s]] - low, Math.max(0.3, far)), -0.7, 0.7); }
      this.shape(t, fit);
    }
    return fit;
  }

  /** Trunk, head and legs `t` seconds after the blow, and the body as a whole. */
  private shape(t: number, fit: Fit): void {
    const { mover, was, side: s, own, hips } = this, { pose, fk, tilt, model: { skeleton, level }, moves: { module: { J } } } = mover, { rot } = pose, leaves = (seconds: number): number => (this.known ? ease(t / seconds) : 1), back = leaves(LEAVES.back), legs = leaves(LEAVES.legs), more = 1 + 0.2 * own, over = ease((t - KNEES) / (DOWN - KNEES));
    // A box lies on its face, or it would stand on an edge. And a head that is one is so deep that the neck has to give for it.
    const flatly = level === 1 ? 1 - over : 1, box = level === 1 ? 4 * over : 0;
    const lay = (j: number, k: number): void => { if (this.known) rot[j]!.copy(was.rot[j]!).slerp(q, k); else rot[j]!.copy(q); };
    turned(0, 0, 0); lay(J.hips, legs); turned(BACK.bend.at(t) / 3, -s * BACK.turn.at(t) * more * flatly / 3, -s * BACK.tip.at(t) * flatly / 3); for (const j of [J.spine, J.spine1, J.spine2]) lay(j, back);
    turned((HEAD.nod.at(t) * flatly + box) / 2, -s * HEAD.turn.at(t) * flatly / 2, -s * HEAD.tip.at(t) * flatly / 2); lay(J.neck, back); lay(J.head, back);
    for (const x of SIDES) {
      const leg = J[`upLeg${x}`], l = x === "L" ? 1 : -1, lead = l === s, g = level === 1 ? SLIP[lead ? 0 : 1] : lead ? LEAD : LAST, bend = fit.bend * (lead ? 0.6 : 1);
      turned(-g.up.at(t), l * g.spin.at(t), l * g.out.at(t), "ZXY"); lay(leg, legs); turned(g.knee.at(t), 0, 0); lay(leg + 1, legs); turned(g.sole.at(t), 0, 0); lay(leg + 2, legs);
      if (bend) { rot[leg]!.multiply(q.setFromAxisAngle(X, -bend)); rot[leg + 1]!.multiply(q.setFromAxisAngle(X, 2 * bend)); rot[leg + 2]!.multiply(q.setFromAxisAngle(X, -bend)); }
      if (fit[x]) rot[leg]!.premultiply(q.setFromAxisAngle(X, -fit[x] * over));
    }
    const turn = s * BODY.turn.at(t); q2.setFromEuler(e.set(0, -s * BODY.roll.at(t) * flatly * RAD, 0)); turned(BODY.pitch.at(t) + (fit.lean / RAD) * over, turn, -s * BODY.side.at(t)).multiply(q2);
    if (this.known) tilt.copy(this.tilt).slerp(q, legs); else tilt.copy(q);
    // Nobody stops dead in the middle of a step: what is left of the way runs out while the knees give.
    const runs = 0.09 * (1 - Math.exp(-t / 0.09)), far = Math.hypot(this.left, this.ahead) * runs, slide = runs * Math.min(1, SLIDES / Math.max(far, 1e-6));
    hips.set(this.left * slide + this.root.x * (1 - legs), this.root.y * (1 - clamp(t / KNEES) ** 2), this.ahead * slide + this.root.z * (1 - legs) + BODY.ahead.at(t) * skeleton.legLen);
    pose.root.copy(hips).applyQuaternion(q2.copy(tilt).invert()); fk.compute(skeleton, pose);
    // The shoulders are asked for the ground too, so the arms never stay in whatever pose the deed left them.
    for (const x of SIDES) { this.limp(x, t, 0, 0); fk.compute(skeleton, pose); }
  }

  /** One arm that nobody holds up any more, its hand `raise` metres higher than it would hang, and its palm on the ground as far as the body is `flat`. */
  private limp(side: Side, t: number, raise: number, flat: number): void {
    const { mover, was, known } = this, { pose, fk, tilt, model: { skeleton, level }, moves: { module: { J, solveLimb } } } = mover, { rot } = pose, l = side === "L" ? 1 : -1, g = l === this.side ? NEAR : OVER, shoulder = J[`shoulder${side}`], arm = shoulder + 1, fore = shoulder + 2, hand = shoulder + 3, k = known ? ease(t / LEAVES.arms) : 1;
    // Always from the same start, so that the arm of a frame does not depend on the one before.
    for (const j of [shoulder, arm, fore, hand]) if (known) rot[j]!.copy(was.rot[j]!); else rot[j]!.identity();
    for (const j of [shoulder, arm, fore]) rot[j]!.slerp(q.identity(), k); rot[hand]!.slerp(q.setFromAxisAngle(w.set(0, 0, 1), -l * 14 * RAD), k); fk.compute(skeleton, pose);
    const chest = fk.rot[J.spine2]!; way.set(l * g.out.at(t), g.up.at(t), g.on.at(t)); pole.set(l * g.pole[0], g.pole[1], g.pole[2]); if (known) { way.lerpVectors(this.hands[side], way, k); pole.lerpVectors(this.elbows[side], pole, k); }
    way.multiplyScalar(skeleton.armLen).applyQuaternion(chest).add(fk.pos[arm]!); if (raise) way.add(v.set(0, raise, 0).applyQuaternion(q2.copy(tilt).invert()));
    // An arm of one piece goes where its upper half goes, so an elbow would leave it standing in the air.
    if (level === 1) { const from = v.copy(fk.pos[arm]!), far = way.sub(from).length(); way.multiplyScalar(1 + (skeleton.armLen * 0.995 / Math.max(far, 0.01) - 1) * k).add(from); }
    q.copy(rot[hand]!); solveLimb(skeleton, pose, fk, arm, way, pole.applyQuaternion(chest), 1); rot[hand]!.copy(q);
    if (flat <= 0) return;
    // The palm turns to the ground, half of that from the elbow.
    fk.compute(skeleton, pose); q2.copy(tilt).multiply(fk.rot[hand]!);
    const along = v.copy(X).applyQuaternion(q2), down = w.copy(UP).negate().addScaledVector(along, along.y), palm = way.copy(UP).negate().applyQuaternion(q2); if (down.lengthSq() < 0.05) return; down.normalize();
    const angle = Math.atan2(pole.crossVectors(palm, down).dot(along), palm.dot(down)); q.setFromAxisAngle(X, angle * flat * (1 - ease((Math.abs(angle) - 2.2) / 0.8)) * 0.5); rot[fore]!.multiply(q); rot[hand]!.premultiply(q);
  }
}
