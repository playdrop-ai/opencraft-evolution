/**
 * A blow with something that has a haft, laid over what the kit makes of a person who only carries it. The weight goes back, then onto
 * the front foot; the shoulder comes along, and the arm brings the edge to the point that was aimed at. How far one leans and steps
 * follows from how far away that point is. The feet stay on their ground, and the actor stays where the rules have it.
 */
import * as THREE from "three/webgpu";
import { DIG_SWING, type ActorView } from "../../contract";
import type { Mover } from "./motion";
import { sunk, worldOf, type Stand } from "./skin";
import { heldEdge } from "./strike-edge";
import { blowOf, digBeat, ease, LIFTED, strikeBeat, type Beat } from "./strike-path";
import { fistAt, handAt, handy, newBlow, solveBlow, STRETCH, WRIST, type Arm } from "./strike-solve";

export type Swing = "strike" | "dig";
const RAD = Math.PI / 180, UP = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1), DOWN = new THREE.Vector3(0, -1, 0), FINGERS = new THREE.Vector3(-1, 0, 0);
const HANG = new THREE.Quaternion().setFromAxisAngle(Z, Math.PI / 2);
const q = new THREE.Quaternion(), r = new THREE.Quaternion(), s = new THREE.Quaternion(), hand = new THREE.Quaternion(), torso = new THREE.Quaternion(), euler = new THREE.Euler();
const v = new THREE.Vector3(), w = new THREE.Vector3(), fist = new THREE.Vector3(), from = new THREE.Vector3(), pole = new THREE.Vector3(), way = new THREE.Vector3(), aim = new THREE.Vector3(), local = new THREE.Vector3(), wish = new THREE.Vector3();
const over = new THREE.Vector3(), aside = new THREE.Vector3(), ahead = new THREE.Vector3(), line = new THREE.Vector3(), du = new THREE.Vector3(), dv = new THREE.Vector3();
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

/** Spine in degrees forward and to the left, hips in degrees to the left; the rest in lengths of a leg: hips ahead and up, the left foot ahead, the right one behind. */
interface Posture { pitch: number; yaw: number; hips: number; on: number; down: number; step: number; rear: number }
const KEYS = ["pitch", "yaw", "hips", "on", "down", "step", "rear"] as const;
/** Wound up: the chest turned away, the weight behind. */
const BACK: Readonly<Posture> = { pitch: -5, yaw: -26, hips: -9, on: -0.05, down: -0.03, step: 0, rear: 0 };
/** How far a body goes with a blow: a little back from what is too near, and into a long step. */
const NEAR = -0.8, FAR = 1;
/** The weight behind the blow. `push` runs from NEAR to FAR, `rise` is the angle up to the target. */
function behind(push: number, rise: number, out: Posture): Posture {
  const low = ease(0.2, 1.05, -rise), high = ease(0.15, 0.9, rise), k = Math.max(0, push);
  out.pitch = 8 + 23 * push + 20 * low - 10 * high; out.yaw = 13 + 15 * push; out.hips = 8 + 8 * k;
  out.on = 0.06 + 0.29 * push; out.down = -0.03 - 0.12 * k - 0.15 * low; out.step = 0.1 + 0.46 * k; out.rear = 0.02 * k;
  return out;
}
/** So long the pose from before may still show in a blow, and the pose of a blow that was broken off after it. Seconds. */
const INTO = 0.05, OUT = 0.16;
/** Metres in a frame that nothing one strikes at walks: a point that moves so far is another point. */
const LEAP = 0.25;
/** Where one strikes without a target: metres ahead of the eyes. */
const FREE: Readonly<Record<Swing, number>> = { strike: 1.35, dig: 1.15 };

export class Striker {
  /** What the kit made, what was on the screen a frame ago, and what of that is still to run out. */
  private readonly base: THREE.Quaternion[]; private readonly shown: THREE.Quaternion[]; private readonly rest: THREE.Quaternion[];
  private readonly baseAt = new THREE.Vector3(); private readonly shownAt = new THREE.Vector3(); private readonly restAt = new THREE.Vector3();
  private seen = false; private span = 0; private fading = 0; private since = 0;
  private readonly left = new THREE.Vector3(); private readonly right = new THREE.Vector3(); private readonly head = new THREE.Quaternion();
  /** In the world. */
  private readonly target = new THREE.Vector3(); private aimed = false;
  /** Where the target is going, where it was asked for a frame ago, and what is left of a leap that began at `slid` on the clock of the swing. */
  private readonly goal = new THREE.Vector3(); private readonly sought = new THREE.Vector3(); private readonly slip = new THREE.Vector3(); private slid = 0;
  private readonly beat: Beat = { arm: 0, tool: 0, body: 0, show: 0, held: 0 };
  private readonly blow = newBlow(); private readonly full: Posture = { ...BACK }; private readonly now: Posture = { ...BACK };
  private readonly arm: Arm;
  private last = ""; private time = 0;
  /** What the last swing came to: metres the edge has to stay short of its point, how far the body went, and what part of the edge lands. */
  readonly report = { short: 0, push: 0, at: 0 };

  constructor(private readonly mover: Mover) {
    const { skeleton, sockets, level } = mover.model, { J } = mover.moves.module, stiff = level === 1, all = (): THREE.Quaternion[] => mover.pose.rot.map(() => new THREE.Quaternion());
    this.base = all(); this.shown = all(); this.rest = all();
    this.arm = { stiff, palm: sockets.handR, fore: stiff ? 0 : skeleton.offset[J.handR]!.length(),
      upper: stiff ? v.copy(skeleton.restPos[J.handR]!).add(sockets.handR).distanceTo(skeleton.restPos[J.armR]!) : skeleton.offset[J.forearmR]!.length() };
  }

  /** Comes after the pose of the kit and the turn of the whole body. `kind` is null while nobody swings; `stands` tells that both feet are free to. */
  step(a: ActorView, dt: number, kind: Swing | null, stands: boolean, stand: Stand): void {
    const { mover } = this, { pose, fk, model } = mover, t = a.actionTime, mark = kind ? `${kind}|${a.held}` : "";
    const anew = mark !== this.last || (kind === "strike" && t < this.time - 0.04);
    this.last = mark; this.time = t;
    if (dt > 0.5) { this.seen = false; this.span = 0; }
    if (kind || this.span > 0 || anew) {
      const stiff = this.arm.stiff && stands, lift = mover.lift, ground = stiff ? sunk(mover) : 0;
      if (kind) { if (anew) this.aimed = false; this.swing(a, dt, kind, stands, stand, ground); }
      this.runOut(kind, t, dt, anew);
      fk.compute(model.skeleton, pose);
      if (stiff) mover.lift = lift + sunk(mover) - ground;
    }
    pose.rot.forEach((now, i) => this.shown[i].copy(now)); this.shownAt.copy(pose.root); this.seen = true;
  }

  /** What was on the screen a frame ago runs out into what is meant now. In a blow it is gone before the edge lands, or the edge would miss. */
  private runOut(kind: Swing | null, t: number, dt: number, anew: boolean): void {
    const { pose } = this.mover;
    if (anew && this.seen) {
      pose.rot.forEach((now, i) => this.rest[i].copy(now).invert().multiply(this.shown[i])); this.restAt.subVectors(this.shownAt, pose.root);
      const left = kind ? blowOf(kind === "dig") - t : 0;
      this.span = !kind ? OUT : left > 0.004 ? Math.min(INTO, left * 0.6) : INTO; this.since = t; this.fading = 0;
    }
    if (this.span <= 0) return;
    // A blow counts by the clock of the rules, like its beat.
    this.fading = kind ? Math.max(this.fading, t - this.since) : this.fading + (anew ? 0 : dt);
    const left = 1 - ease(0, this.span, this.fading);
    if (left <= 0) { this.span = 0; return; }
    pose.rot.forEach((now, i) => now.multiply(q.identity().slerp(this.rest[i], left))); pose.root.addScaledVector(this.restAt, left);
  }

  private swing(a: ActorView, dt: number, kind: Swing, stands: boolean, stand: Stand, ground: number): void {
    const { mover, beat, blow, arm, full, now } = this, { model, pose, fk, moves: { module: { J } } } = mover, dig = kind === "dig", edge = heldEdge(a.held!, model.level), lift = mover.lift;
    pose.rot.forEach((turn, i) => this.base[i].copy(turn)); this.baseAt.copy(pose.root);
    this.left.copy(fk.pos[J.footL]!); this.right.copy(fk.pos[J.footR]!); this.head.copy(fk.rot[J.head]!);
    if (dig) digBeat(a.actionTime, beat); else strikeBeat(a.actionTime, beat, a.missed);
    this.follow(a, dt, dig, stand);

    // How far the body goes with it. Leaning and stepping only ever bring the shoulder nearer, so halving finds it.
    const firm = stands ? 1 - mover.animator.strideWeight : 0, comfort = handy(arm, edge), rest = model.skeleton.restPos[J.armR]!;
    this.inside(stand, aim); const rise = Math.atan2(aim.y - rest.y, Math.max(0.05, Math.hypot(aim.x - rest.x, aim.z - rest.z)));
    const away = (push: number): number => { this.lay(behind(push, rise, full), 1, firm, stands, lift, ground); return this.shoulder(from).distanceTo(this.inside(stand, aim)); };
    let push = NEAR;
    if (away(NEAR) > comfort) { let near = NEAR, far = FAR; push = FAR; if (away(FAR) < comfort) for (let i = 0; i < 9; i++) { push = (near + far) / 2; if (away(push) < comfort) far = push; else near = push; } }
    away(push);
    solveBlow(blow, arm, edge, from, aim, this.elbow(0, 0, pole).applyQuaternion(fk.rot[J.spine2]!));
    this.report.short = blow.short; this.report.push = push; this.report.at = blow.at;

    // The body at this moment. Whoever digs stands in one place for it and rocks; whoever strikes steps into the blow and out of it.
    for (const id of KEYS) now[id] = mix(BACK[id], full[id], (beat.body + 1) / 2);
    if (dig) { now.step = full.step; now.rear = full.rear; }
    const past = Math.max(0, -beat.arm), up = Math.max(0, beat.arm); now.yaw += 12 * past;
    this.lay(now, beat.show, firm, stands, lift, ground); this.shoulder(from);
    if (!a.offhand) this.balance(beat.body * beat.show);

    // Raised, the fist is over the shoulder with the tool behind it, all in the plane of the blow. Past the target both are low on the other side.
    const whole = arm.upper + arm.fore, raised = Math.max(blow.turn + 0.6, Math.min(blow.turn + 2.1, 1.05 - blow.rise)), laid = Math.max(blow.haft + 0.9, Math.min(blow.haft + 1.95, 2.55 - Math.max(-0.4, blow.rise)));
    const turn = mix(blow.turn, raised, up) - 0.95 * past, haft = mix(blow.haft, laid, Math.max(0, beat.tool)) - 1.5 * Math.max(0, -beat.tool), far = mix(mix(blow.far, whole * 0.66, up), whole * 0.74, past);
    fistAt(blow, from, turn, far, fist); handAt(blow, haft, hand);
    if (arm.stiff) this.point(hand); else this.bend(hand, up, past);
    if (beat.show < 1) for (const j of [J.armR, J.forearmR, J.handR]) pose.rot[j]!.copy(q.copy(this.base[j]).slerp(pose.rot[j]!, beat.show));
    this.gaze();
  }

  /** The point that is struck at: the one that is given, or one ahead of the eyes. From the blow on it stays where it was hit. */
  private follow(a: ActorView, dt: number, dig: boolean, stand: Stand): void {
    const c = a.contact, { held } = this.beat;
    if (c && Number.isFinite(c.x + c.y + c.z)) wish.set(c.x, c.y, c.z);
    else {
      const eye = this.mover.model.eyeHeight, down = -Math.sin(a.pitch), flat = Math.cos(a.pitch), most = FREE[dig ? "dig" : "strike"], d = down > 0 ? Math.min(most, (eye - 0.06) / down) : most;
      wish.set(stand.x + Math.sin(stand.yaw) * flat * d, stand.y + eye - down * d, stand.z + Math.cos(stand.yaw) * flat * d);
    }
    if (!this.aimed) { this.target.copy(wish); this.goal.copy(wish); this.sought.copy(wish); this.slip.set(0, 0, 0); this.aimed = true; return; }
    // What was still to be made up when the blow fell between two frames is made up now.
    if (held >= 1) { this.target.copy(this.goal); this.slip.set(0, 0, 0); this.sought.copy(wish); return; }
    // Down to the blow the edge follows whatever moves. Lifting off, it turns to the next point without a jerk.
    const phase = dig ? a.actionTime % DIG_SWING : a.actionTime, blow = blowOf(dig), exact = !dig ? 1 : held > 0 ? 0 : ease(LIFTED, blow * 0.85, phase);
    this.goal.lerp(wish, 1 - (1 - exact) * Math.exp(-16 * (1 - held) * dt));
    // A point that is lost, or that only comes from the room now, is somewhere else at once. The way there is shared out over what is left until the blow.
    if (this.sought.distanceTo(wish) > LEAP && held === 0 && phase < blow) { this.slip.subVectors(this.target, this.goal); this.slid = Math.max(0, phase - dt); }
    this.sought.copy(wish);
    this.target.copy(this.goal).addScaledVector(this.slip, Math.max(0, Math.min(1, (blow - phase) / (blow - this.slid))));
  }
  /** That point in the space of the pose. */
  private inside(stand: Stand, out: THREE.Vector3): THREE.Vector3 {
    const { model, lift, tilt } = this.mover, hip = model.skeleton.restPos[0]!;
    out.set(this.target.x - stand.x, this.target.y - stand.y, this.target.z - stand.z).divideScalar(stand.zoom); out.y -= hip.y + lift;
    return out.applyQuaternion(q.setFromAxisAngle(UP, stand.yaw).multiply(tilt).invert()).add(hip);
  }

  /** Puts body and legs into a posture, from what the kit made. */
  private lay(p: Posture, show: number, firm: number, stands: boolean, lift: number, ground: number): void {
    // A rider can turn the shoulders, but the pelvis stays in the saddle.
    if (this.mover.mounted) p = { ...p, hips: 0, on: 0, down: 0 };
    const { mover, full } = this, { model: { skeleton }, pose, fk, moves: { module: { J, solveLimb } } } = mover, leg = skeleton.legLen * show;
    pose.rot.forEach((turn, i) => turn.copy(this.base[i])); pose.root.copy(this.baseAt);
    pose.rot[J.hips]!.premultiply(q.setFromAxisAngle(UP, p.hips * show * RAD));
    q.setFromEuler(euler.set((p.pitch * show * RAD) / 3, ((p.yaw - p.hips * 0.5) * show * RAD) / 3, 0, "YXZ")); for (const j of [J.spine, J.spine1, J.spine2]) pose.rot[j]!.premultiply(q);
    // On the move and in the air the legs have their own work.
    pose.root.y += p.down * leg * firm; pose.root.z += p.on * leg * mix(0.35, 1, firm);
    fk.compute(skeleton, pose);
    if (!stands) return;
    // A foot on its way is off the ground.
    const share = full.step > 0 ? Math.max(0, Math.min(1, (p.step * show) / full.step)) : 0;
    v.copy(this.left); v.z += p.step * leg * firm; v.y += 0.05 * Math.sin(Math.PI * share) * firm; solveLimb(skeleton, pose, fk, J.upLegL, v, pole.set(0.18, 0, 1).applyQuaternion(fk.rot[J.hips]!)); fk.compute(skeleton, pose);
    v.copy(this.right); v.z -= p.rear * leg * firm; solveLimb(skeleton, pose, fk, J.upLegR, v, pole.set(-0.18, 0, 1).applyQuaternion(fk.rot[J.hips]!)); fk.compute(skeleton, pose);
    // The stiff legs of a classic body do not bend, so it stands on them as they are.
    if (this.arm.stiff) mover.lift = lift + sunk(mover) - ground;
  }
  private shoulder(out: THREE.Vector3): THREE.Vector3 {
    const { fk, model: { skeleton: { restPos } }, moves: { module: { J } } } = this.mover;
    if (!this.arm.stiff) return out.copy(fk.pos[J.armR]!);
    // The chest of a classic body, as `skin` stands it up.
    torso.copy(fk.rot[J.hips]!).slerp(fk.rot[J.spine2]!, 0.72); euler.setFromQuaternion(torso, "YXZ"); euler.z *= 0.2; torso.setFromEuler(euler);
    return out.copy(restPos[J.armR]!).sub(restPos[J.hips]!).applyQuaternion(torso).add(fk.pos[J.hips]!);
  }

  /** Where the elbow points, in the axes of the chest: down and out at the blow, up and out when the arm is raised. */
  private elbow(up: number, past: number, out: THREE.Vector3): THREE.Vector3 { return out.set(-0.75 - 0.2 * up, -0.7 + 0.6 * up, -0.25 + 0.5 * up + 0.3 * past); }
  private bend(turn: THREE.Quaternion, up: number, past: number): void {
    const { mover, arm } = this, { model: { skeleton }, pose, fk, moves: { module: { J, solveLimb } } } = mover, whole = (arm.upper + arm.fore) * STRETCH;
    v.copy(fist).sub(w.copy(arm.palm).applyQuaternion(turn)).sub(from); if (v.length() > whole) v.setLength(whole);
    solveLimb(skeleton, pose, fk, J.armR, v.add(from), this.elbow(up, past, pole).applyQuaternion(fk.rot[J.spine2]!)); fk.compute(skeleton, pose);
    // A wrist folds only so far, and what is more is left out. At the blow the solver has seen to it that there is none.
    s.copy(fk.rot[J.forearmR]!).invert().multiply(turn); w.copy(FINGERS).applyQuaternion(s);
    const bent = w.angleTo(FINGERS), most = WRIST * RAD;
    if (bent > most) { r.setFromUnitVectors(w, FINGERS); s.premultiply(q.identity().slerp(r, 1 - most / bent)); }
    // The forearm turns the hand over: the wrist itself hardly can.
    r.set(s.x, 0, 0, s.w);
    if (r.lengthSq() > 1e-8) { if (r.w < 0) r.set(-r.x, 0, 0, -r.w); q.identity().slerp(r.normalize(), 0.45); pose.rot[J.forearmR]!.multiply(q); s.premultiply(q.invert()); }
    pose.rot[J.handR]!.copy(s);
  }
  /** A classic arm is one box from the shoulder, so all it can do is point. The way of its joints is found that brings the fist there. */
  private point(turn: THREE.Quaternion): void {
    const { model: { skeleton, sockets }, pose, fk, moves: { module: { J, solveLimb } } } = this.mover;
    wish.subVectors(fist, from).normalize(); way.copy(wish);
    local.copy(skeleton.restPos[J.handR]!).add(sockets.handR).sub(skeleton.restPos[J.armR]!).applyQuaternion(HANG).normalize(); s.copy(torso).invert();
    // Where the fist comes to when the joints lie on a line, against where it should be.
    const miss = (to: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 => out.copy(local).applyQuaternion(r.setFromUnitVectors(DOWN, v.copy(to).applyQuaternion(s))).applyQuaternion(torso).sub(wish);
    let best = Infinity;
    // Straight up the box turns quickly about itself, and going by the error alone runs in circles. There the slopes are measured, and from more than one side.
    for (let side = 0; side < 5 && best > 1e-4; side++) {
      way.copy(wish); if (side) { way.x += side === 1 ? 0.35 : side === 2 ? -0.35 : 0; way.z += side === 3 ? 0.35 : side === 4 ? -0.35 : 0; way.normalize(); } else for (let i = 0; i < 5; i++) way.sub(miss(way, w)).normalize();
      let off = miss(way, w).length();
      for (let i = 0; i < 10 && off > 1e-5; i++) {
        over.set(way.y, -way.x, 0); if (over.lengthSq() < 0.01) over.set(0, way.z, -way.y); over.normalize(); aside.crossVectors(way, over);
        miss(ahead.copy(way).addScaledVector(over, 1e-4).normalize(), du).sub(w).multiplyScalar(1e4); miss(ahead.copy(way).addScaledVector(aside, 1e-4).normalize(), dv).sub(w).multiplyScalar(1e4);
        const uu = du.dot(du), uv = du.dot(dv), vv = dv.dot(dv), du0 = du.dot(w), dv0 = dv.dot(w), det = uu * vv - uv * uv; if (Math.abs(det) < 1e-9) break;
        let gain = 1; const x = (uv * dv0 - vv * du0) / det, y = (uv * du0 - uu * dv0) / det;
        for (; gain > 0.02; gain *= 0.5) { ahead.copy(way).addScaledVector(over, x * gain).addScaledVector(aside, y * gain).normalize(); if (miss(ahead, w).length() < off) break; }
        if (gain <= 0.02) break;
        way.copy(ahead); off = w.length();
      }
      if (off < best) { best = off; line.copy(way); }
    }
    way.copy(line); solveLimb(skeleton, pose, fk, J.armR, v.copy(fk.pos[J.armR]!).addScaledVector(way, skeleton.armLen * 0.95), this.elbow(0, 0, pole)); fk.compute(skeleton, pose);
    pose.rot[J.handR]!.copy(q.copy(fk.rot[J.forearmR]!).invert()).multiply(turn);
  }
  /** The free arm goes the other way. */
  private balance(k: number): void {
    const { pose: { rot }, moves: { module: { J } } } = this.mover, much = Math.abs(k);
    rot[J.armL]!.premultiply(q.setFromAxisAngle(X, 32 * k * RAD)).premultiply(q.setFromAxisAngle(Z, 11 * much * RAD)); rot[J.forearmL]!.premultiply(q.setFromAxisAngle(UP, -26 * much * RAD));
  }
  /** Whatever the chest does, the eyes stay on the work. */
  private gaze(): void {
    const { model: { skeleton }, pose, fk, moves: { module: { J } } } = this.mover;
    fk.compute(skeleton, pose);
    r.copy(fk.rot[J.head]!).invert().premultiply(this.head); if (r.w < 0) r.set(-r.x, -r.y, -r.z, -r.w);
    s.identity().slerp(r, 0.45).multiply(fk.rot[J.neck]!);
    pose.rot[J.neck]!.copy(q.copy(fk.rot[J.spine2]!).invert()).multiply(s); q.identity().slerp(r, 0.95).multiply(fk.rot[J.head]!); pose.rot[J.head]!.copy(s.invert()).multiply(q);
  }

  /** The point of the edge that lands, in the world. */
  edge(key: string, stand: Stand, out: THREE.Vector3): THREE.Vector3 {
    const { mover, report } = this;
    worldOf(mover, stand, mover.moves.module.J.handR, mover.model.sockets.handR, out, q);
    return out.add(v.set(-heldEdge(key, mover.model.level).out, 0, report.at).applyQuaternion(q));
  }
}
