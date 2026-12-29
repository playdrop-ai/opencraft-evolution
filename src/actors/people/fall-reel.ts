/**
 * What a blow that does not kill does to the dead in the looks that have no bearing of their own (see `stalk.ts` for the Real one): the chest is
 * thrown where it was pushed and the head comes after it, the knees give, the arms lag behind, and both feet stay where they stood. It is laid
 * over whatever they do, so a blow of theirs still lands when the rules say so. The way of the last shove is kept for the fall, too.
 */
import * as THREE from "three/webgpu";
import type { ActorView } from "../../contract";
import type { Touch } from "./fall-ground";
import type { Mover } from "./motion";
import { Sway } from "./stalk";
import { recoverPace, slidingBack } from "./recoil";

const RAD = Math.PI / 180, clamp = (x: number): number => Math.min(1, Math.max(0, x));
/** Metres a second of a shove that is felt in full, and the least that legs could not have done themselves. */
const SHOVE = 2.6, LEAST = 1.2;
/** What a hurt without a shove, by fire or thorns, has of a full blow. */
const WINCE = 0.72;
/** Seconds in which a blow goes through a body. In no time at all it would be a switch: a head a hand's breadth further in the very first frame. */
const SINKS_IN = 0.016;
/** Degrees a second for the hips and all above them, metres a second for the knees, and how loose each is. Bones are lighter and rattle longer. */
const BODY = { zombie: { hit: 580, knees: 1.6, back: [15, 0.5], neck: [19, 0.36] }, skeleton: { hit: 680, knees: 1.35, back: [18.5, 0.36], neck: [24, 0.28] } } as const;
const q = new THREE.Quaternion(), un = new THREE.Quaternion(), e = new THREE.Euler(), hip = new THREE.Vector3(), to = new THREE.Vector3(), pole = new THREE.Vector3();
const ankles = [new THREE.Vector3(), new THREE.Vector3()], soles = [new THREE.Quaternion(), new THREE.Quaternion()];

export class Reel {
  /** The way of the last shove in its own axes, and how many seconds ago it was. */
  readonly way = { back: 1, left: 0 }; age = 9;
  /** Metres a second at which the legs walk, and for how many seconds they stand yet. A shove is no step: legs that ran with it would be somewhere else in one frame. */
  pace = 0; stun = 0; private shoved = false;
  private readonly back: Sway; private readonly side: Sway; private readonly twist: Sway; private readonly neck: Sway; private readonly knees = new Sway(13.5, 0.62);
  /** Nobody who comes into view has just been struck. */
  private hurt = 1; private vx = 0; private vz = 0;
  /** The blow of the moment: for how long more of it may come in, how fast it went before, how much has been given. */
  private open = 0; private bx = 0; private bz = 0; private given = 0; private turn: 1 | -1;
  constructor(private readonly kind: "zombie" | "skeleton", seed: number) {
    const { back, neck } = BODY[kind]; this.back = new Sway(back[0], back[1]); this.side = new Sway(back[0], back[1]); this.twist = new Sway(back[0] * 0.9, back[1]); this.neck = new Sway(neck[0], neck[1]); this.turn = seed % 2 ? 1 : -1;
  }
  /** What of the blow has not reached the back, the side, the twist, the neck and the knees yet. */
  private readonly due = [0, 0, 0, 0, 0];
  still(): void { for (const s of [this.back, this.side, this.twist, this.neck, this.knees]) s.still(); this.due.fill(0); this.open = 0; }

  /** Follows the hurt and the speed that the rules show. A shove may come in some frames after the wound, and then the rest of it is given. */
  step(a: ActorView, dt: number, speed: number): void {
    const b = BODY[this.kind], fresh = dt > 0.25; if (fresh) this.still(); this.age += dt; this.open = Math.max(0, this.open - dt); this.stun = Math.max(0, this.stun - dt);
    if (!fresh && a.hurt - this.hurt > 0.02) { if (this.open < 0.15) { this.given = 0; this.shoved = false; this.turn = this.turn === 1 ? -1 : 1; this.bx = this.vx; this.bz = this.vz; } this.open = 0.3; }
    if (this.open > 0) {
      // Whoever runs into a wall is stopped, not shoved: then nothing goes the way of the change.
      const dx = a.vx - this.bx, dz = a.vz - this.bz, jump = Math.hypot(dx, dz), pushed = jump > LEAST && a.vx * dx + a.vz * dz > 0;
      if (pushed && jump > 0.5 * SHOVE) { const fx = -Math.sin(a.yaw), fz = -Math.cos(a.yaw); this.way.back = -(dx * fx + dz * fz) / jump; this.way.left = (dx * fz - dz * fx) / jump; this.age = 0; if (!this.shoved) { this.shoved = true; this.stun = 0.24; } }
      const whole = Math.max(this.given, pushed ? WINCE + (1 - WINCE) * clamp(jump / SHOVE) : WINCE), push = whole - this.given, { back, left } = this.age < 0.3 ? this.way : { back: 1, left: 0 };
      if (push > 0.001) {
        // Blow after blow must not add up to somebody who lies in the air.
        const { due } = this, hit = Math.min(b.hit * push, Math.max(0, b.hit * 1.15 - Math.hypot(this.back.v + due[0], this.side.v + due[1]))); this.given = whole;
        due[0] += hit * back; due[1] += hit * left; due[2] += this.turn * hit * 0.55; due[3] += hit * 0.7 * back; due[4] += b.knees * push;
      }
    }
    this.hurt = a.hurt; this.vx = a.vx; this.vz = a.vz;
    // Whoever was not shoved lately walks as the rules say, to the letter.
    if (!fresh && slidingBack(a, this.age)) this.stun = Math.max(this.stun, dt);
    this.pace = fresh || (this.stun <= 0 && this.age > .8) ? speed : recoverPace(this.pace, speed, dt, this.stun > 0, 20);
    // In steps short enough that a slow machine shows the same swing.
    const n = fresh ? 0 : Math.ceil(dt * 120), h = dt / Math.max(1, n);
    const comes = 1 - Math.exp(-h / SINKS_IN), all = [this.back, this.side, this.twist, this.neck, this.knees];
    for (let i = 0; i < n; i++) { all.forEach((s, k) => { const v = this.due[k] * comes; s.v += v; this.due[k] -= v; }); this.neck.step(h, 0.75 * this.back.step(h)); this.side.step(h); this.twist.step(h); this.knees.step(h); }
  }

  /** Lays it over the pose of this frame. `stands`: both feet carry it. Whoever swims or climbs is only thrown about. */
  lay(mover: Mover, stands: boolean, touch: Touch): void {
    const back = this.back.x, left = this.side.x, round = this.twist.x, low = Math.max(0, this.knees.x);
    if (Math.abs(back) + Math.abs(left) + Math.abs(round) + Math.abs(this.neck.x) < 0.05 && low < 5e-4) return;
    const { pose, fk, tilt, model: { skeleton, level }, moves: { module: { J, solveLimb } } } = mover, legs = [J.upLegL, J.upLegR], before = level === 1 && stands ? touch.ask(mover).low : 0;
    hip.copy(skeleton.restPos[J.hips]!); legs.forEach((leg, n) => { ankles[n].copy(fk.pos[leg + 2]!).sub(hip).applyQuaternion(tilt); soles[n].copy(tilt).multiply(fk.rot[leg + 2]!); });
    tilt.premultiply(q.setFromEuler(e.set(-back * RAD, 0, -left * RAD, "YXZ"))); un.copy(tilt).invert();
    // The back bends on where the hips stop, the head stays behind and overtakes it.
    q.setFromEuler(e.set(-back * 0.16 * RAD, round * 0.33 * RAD, -left * 0.12 * RAD, "YXZ")); for (const j of [J.spine, J.spine1, J.spine2]) pose.rot[j]!.premultiply(q);
    q.setFromEuler(e.set((back * 0.35 + this.neck.x * 0.5) * RAD, -round * 0.4 * RAD, left * 0.35 * RAD, "YXZ")); for (const j of [J.neck, J.head]) pose.rot[j]!.premultiply(q);
    const drop = stands ? low : 0; mover.lift -= drop; fk.compute(skeleton, pose);
    if (stands) {
      legs.forEach((leg, n) => {
        to.copy(ankles[n]); to.y += drop; to.applyQuaternion(un).add(hip); pole.set(n ? -0.18 : 0.18, 0, 1).applyQuaternion(fk.rot[J.hips]!); solveLimb(skeleton, pose, fk, leg, to, pole, 1);
      });
      fk.compute(skeleton, pose); legs.forEach((leg, n) => pose.rot[leg + 2]!.copy(fk.rot[leg + 1]!).invert().multiply(un).multiply(soles[n]));
    }
    // Loose arms are left behind by the chest, and fall a little open.
    const far = (Math.abs(back) + Math.abs(left)) / 16;
    for (const [arm, s] of [[J.armL, 1], [J.armR, -1]] as const) {
      const chest = fk.rot[J.spine2]!, size = skeleton.armLen; to.set(s * 0.12 * far, -0.2 * far + s * round * 0.004, back * 0.006).multiplyScalar(size).applyQuaternion(chest).add(fk.pos[arm + 2]!);
      pole.copy(fk.pos[arm + 1]!).sub(fk.pos[arm]!); solveLimb(skeleton, pose, fk, arm, to, pole, 1);
    }
    fk.compute(skeleton, pose);
    // Legs of one piece do not bend, so they are set down as they are.
    if (level === 1 && stands) mover.lift += before - touch.ask(mover).low;
  }
}
