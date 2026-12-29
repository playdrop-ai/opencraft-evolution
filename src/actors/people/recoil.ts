/**
 * What a blow does to the legs of a maker. The rules shove whoever is hurt faster than anybody walks, and legs that went along with it would
 * sprint forward while the body flies back. A shove is no step: they stand for it, and the body shows the blow by itself. The dead have the
 * same in `stalk.ts` and `fall-reel.ts`.
 */
import type { ActorView } from "../../contract";

/** Metres a second that legs can win or lose in a second, and the most that is asked of a shove when frames are long. */
const LEGS = 90, ENOUGH = 3;
/** Seconds after the hurt in which its shove may still come in, for a friend's machine shows ways later than wounds, and the longest that legs stand for one. */
const OPEN = 0.3, STANDS = 0.5;
/** Metres a second along the shove below which it is over, and from which somebody went that way already. */
const OVER = 0.3, WENT = 1;
/** Seconds in which the legs find back into their step. */
const FINDS = 0.3;

/** The gait blend in the avatar kit spans roughly the first 0.8 m/s.
 * Cross that range over several frames without delaying world movement. */
const FOOT_ACCEL = 7;
export const settlePace = (previous: number, speed: number, dt: number): number =>
  Math.max(speed, Math.min(.9, previous) - FOOT_ACCEL * dt);

/** A remote shove can still be carrying the body when the initial flinch ends. */
export const slidingBack = (a: ActorView, age: number): boolean =>
  age < STANDS && a.vx * Math.sin(a.yaw) + a.vz * Math.cos(a.yaw) > .05;

export function recoverPace(previous: number, speed: number, dt: number, held: boolean, rate: number): number {
  if (held) return previous * Math.exp(-24 * dt);
  const next = speed + (previous - speed) * Math.exp(-rate * dt);
  // Keep the same foot forward as the stride restarts. Above a walk the
  // normal chase catches up quickly with the real speed of the body.
  return Math.min(next, previous + Math.max(FOOT_ACCEL, 10 * previous) * dt);
}

export class Recoil {
  /** Nobody who comes into view has just been struck. */
  private hurt = 1; private vx = 0; private vz = 0;
  /** How it moved before the hurt, the way of the shove, and how fast it had been running that way itself. */
  private bx = 0; private bz = 0; private x = 0; private z = 0; private own = 0;
  private initial = 0; private open = 0; private left = 0; private finds = 0; private pace = 0;
  /** Whether the legs stand for a shove, whichever way the body goes. */
  get stands(): boolean { return this.left > 0 && this.own === 0; }

  /** Metres a second at which the legs walk, when the body goes at `speed`. Whoever was not shoved lately walks as the rules say, to the letter. */
  step(a: ActorView, dt: number, speed: number): number {
    const fresh = dt > 0.25, dx = a.vx - this.vx, dz = a.vz - this.vz, jump = Math.hypot(dx, dz);
    this.open = fresh ? 0 : Math.max(0, this.open - dt); this.left = fresh ? 0 : Math.max(0, this.left - dt); this.finds = fresh ? 0 : Math.max(0, this.finds - dt);
    if (!fresh && a.hurt - this.hurt > 0.02) { this.open = OPEN; this.bx = this.vx; this.bz = this.vz; }
    // Whoever runs into a wall is stopped, not shoved: then nothing goes the way of the change.
    if (this.open > 0 && jump > Math.min(LEGS * dt, ENOUGH) && a.vx * dx + a.vz * dz > 0) {
      this.x = dx / jump; this.z = dz / jump; this.open = 0; this.left = STANDS;
      this.initial = a.vx * this.x + a.vz * this.z;
      const along = this.bx * this.x + this.bz * this.z; this.own = along > WENT ? Math.hypot(this.bx, this.bz) : 0;
    } else if (this.left > 0) {
      // Remote velocity comes in steps. A shove loses speed, whereas a
      // friend who starts running just after being hurt keeps their pace.
      const along = a.vx * this.x + a.vz * this.z;
      if (along < OVER || (STANDS - this.left >= 0.14 && Math.abs(a.vy) < 0.2 && along >= this.initial * 0.97)) this.left = 0;
    }
    if (this.left > 0) this.finds = FINDS;
    this.hurt = a.hurt; this.vx = a.vx; this.vz = a.vz;
    const to = this.left > 0 ? Math.min(speed, this.own) : speed;
    return (this.pace = this.finds > 0 ? to + (this.pace - to) * Math.exp(-dt * (this.left > 0 ? 24 : 16)) : speed);
  }
}
