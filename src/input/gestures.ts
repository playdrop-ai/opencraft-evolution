/**
 * Turns one finger (or an uncaptured mouse drag) into look, tap and hold. Pure and clock-free, so it is
 * tested without a browser. A finger that stays put digs; one that moves looks; a quick tap places.
 */
export const TAP_MS = 230;
export const HOLD_MS = 260;
export const SLOP = 11;          // CSS px a resting thumb may wander
export const STEADY = 15;        // CSS px a digging thumb may roll before the view follows it
const SETTLE_MS = 260;           // a digging thumb that rests this long is steady again

export type GesturePhase = "pending" | "look" | "hold" | "done";

export class LookGesture {
  phase: GesturePhase = "pending";
  x: number; y: number;
  private readonly x0: number; private readonly y0: number;
  private dx = 0; private dy = 0;
  private far = 0;
  /** While holding: where the thumb settled, and whether it has moved off to sweep along a wall. */
  private restX = 0; private restY = 0; private movedAt = 0; private step = 0;
  sweeping = false;
  /** How often a holding thumb has come to rest. Each time it lies on something else. */
  rests = 0;

  constructor(x: number, y: number, private readonly startedAt: number, private readonly canHold = true) {
    this.x = this.x0 = x; this.y = this.y0 = y;
  }

  move(x: number, y: number): void {
    if (this.phase === "done") return;
    const stepX = x - this.x, stepY = y - this.y;
    this.x = x; this.y = y;
    this.far = Math.max(this.far, Math.hypot(x - this.x0, y - this.y0));
    if (this.phase === "pending") {
      const far = Math.hypot(x - this.x0, y - this.y0);
      if (far < SLOP) return;
      this.phase = "look";
      // Drop only the slop distance, or the view would jump. The rest counts: on a slow phone a whole flick can arrive as one event.
      const keep = (far - SLOP) / far;
      this.dx += (x - this.x0) * keep; this.dy += (y - this.y0) * keep;
      return;
    }
    // Looking also works while holding, so a player can sweep along a wall without lifting. A thumb that only rolls
    // under its own weight must not: the block under the aim would change and its digging start again.
    if (this.phase === "hold") {
      this.step += Math.hypot(stepX, stepY);
      if (!this.sweeping) {
        const off = Math.hypot(x - this.restX, y - this.restY);
        if (off < STEADY) return;
        const keep = (off - STEADY) / off;
        this.sweeping = true;
        this.dx += (x - this.restX) * keep; this.dy += (y - this.restY) * keep;
        return;
      }
    }
    this.dx += stepX; this.dy += stepY;
  }

  /** Call every frame. Returns 0..1 while a hold is forming, and 1 once it is active. */
  charge(now: number): number {
    if (this.phase === "hold") {
      if (this.step > 1.5) this.movedAt = now;
      else if (this.sweeping && now - this.movedAt > SETTLE_MS) this.settle(now);
      this.step = 0;
      return 1;
    }
    if (this.phase !== "pending" || !this.canHold) return 0;
    const amount = (now - this.startedAt) / HOLD_MS;
    if (amount >= 1) { this.phase = "hold"; this.settle(now); return 1; }
    return Math.max(0, amount);
  }

  /** Returns true when the finger was a tap. `slack` lets a hasty one wander: a strike in a fight is rarely a clean tap. */
  end(now: number, slack = 0): boolean {
    const tap = now - this.startedAt <= TAP_MS && (this.phase === "pending" || (this.phase === "look" && this.far < slack));
    this.phase = "done";
    return tap;
  }
  private settle(now: number): void { this.sweeping = false; this.rests++; this.restX = this.x; this.restY = this.y; this.movedAt = now; this.step = 0; }

  takeLook(): [number, number] {
    const out: [number, number] = [this.dx, this.dy];
    this.dx = this.dy = 0;
    return out;
  }
}

/** Radial dead zone with a smooth restart, so small pushes are slow and there is no step at the edge. */
export function shapeStick(x: number, y: number, dead = 0.16, power = 1): [number, number] {
  const len = Math.hypot(x, y);
  if (len <= dead) return [0, 0];
  const t = Math.min(1, (len - dead) / (1 - dead)) ** power;
  return [(x / len) * t, (y / len) * t];
}
