/**
 * What the picture remembers of a walk. A step must be added up from frame to frame: distance times a rate that follows the
 * speed would throw the legs about whenever an animal speeds up. Rules know nothing of it.
 */
export interface Pace {
  /** Seconds that go on through every action. */
  clock: number;
  /** Step cycles so far, and the speed the legs go at, which follows the real one a little late. */
  phase: number; speed: number;
  /** Radians a second to the left, a little late. */
  turn: number;
  rise: number;
  /** 0 on the ground to 1 in the air. */
  air: number;
}
const near = (k: number, dt: number): number => 1 - Math.exp(-dt * k);

export class PaceMemory {
  private readonly now: Pace = { clock: 0, phase: 0, speed: 0, turn: 0, rise: 0, air: 0 };
  private time = NaN; private yaw = 0;
  /** `cycles` tells how many steps a second a speed asks for. */
  step(time: number, seed: number, yaw: number, speed: number, rise: number, aloft: boolean, cycles: (speed: number) => number): Pace {
    const n = this.now, dt = time - this.time;
    if (!(dt >= 0 && dt < 0.5)) Object.assign(n, { clock: seed, phase: seed % 1, speed, turn: 0, rise, air: aloft ? 1 : 0 });
    else if (dt > 0) {
      const turned = Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw)) / dt;
      n.clock += dt;
      n.speed += (speed - n.speed) * near(speed > n.speed ? 7 : 11, dt); if (speed === 0 && n.speed < 0.02) n.speed = 0;
      n.turn += (Math.max(-3, Math.min(3, turned)) - n.turn) * near(6, dt); n.rise += (rise - n.rise) * near(8, dt); n.air += ((aloft ? 1 : 0) - n.air) * near(10, dt);
      n.phase += cycles(n.speed) * dt;
    }
    this.time = time; this.yaw = yaw;
    return { ...n };
  }
}
