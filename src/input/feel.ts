/**
 * How a thumb and a stick turn the head, and how much help the aim gets. Pure and clock-free, so every curve
 * is tested without a browser.
 */
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** A slow thumb aims finely, a flick turns round. `speed` in CSS px per second. */
export function thumbGain(speed: number): number {
  const t = clamp((speed - 90) / 1410, 0, 1);
  return 0.74 + 1.01 * t * t * (3 - 2 * t);
}

/** Spreads clumps of finger events over a few hundredths of a second. Nothing is lost: what is held back comes with the next frames. */
export class SmoothLook {
  private x = 0; private y = 0; private speed = 0;
  add(dx: number, dy: number): void { this.x += dx; this.y += dy; }
  /** CSS px to turn by in this frame, sped up or slowed down by how fast the thumb goes. */
  take(dx: number, dy: number, dt: number): [number, number] {
    const s = clamp(dt, 0.004, 0.1);
    this.speed += (Math.hypot(dx, dy) / s - this.speed) * (1 - Math.exp(-s / 0.03));
    const gain = thumbGain(this.speed);
    this.add(dx * gain, dy * gain);
    const share = Math.abs(this.x) + Math.abs(this.y) < 0.25 ? 1 : 1 - Math.exp(-s / 0.012), out: [number, number] = [this.x * share, this.y * share];
    this.x -= out[0]; this.y -= out[1];
    return out;
  }
  clear(): void { this.x = this.y = this.speed = 0; }
}

const RISE = 0.045, EDGE = 0.94, WAIT = 0.16, GROW = 0.4, BOOST = 0.65;
/**
 * The right stick. Speed builds up over a few frames and stops at once; a stick held against its rim sideways
 * goes faster after a moment, so turning round is quick while the small movements stay small.
 */
export class StickTurn {
  private x = 0; private y = 0; private rim = 0;
  /** Takes the shaped stick, returns -1.65..1.65 sideways and -1..1 up and down. */
  update(x: number, y: number, dt: number): [number, number] {
    // A thumb that pushes sideways always slips a little up or down.
    if (Math.abs(y) < Math.abs(x) * 0.14) y = 0;
    this.rim = Math.abs(x) > EDGE ? this.rim + dt : 0;
    const wantX = x * (1 + BOOST * clamp((this.rim - WAIT) / GROW, 0, 1)), k = 1 - Math.exp(-dt / RISE);
    const go = (now: number, want: number) => (Math.abs(want) < Math.abs(now) || want * now < 0 ? want : now + (want - now) * k);
    this.x = go(this.x, wantX); this.y = go(this.y, y);
    return [this.x, this.y];
  }
  clear(): void { this.x = this.y = this.rim = 0; }
}

/** A body that can be aimed at. `y` is where its feet are. */
export interface AimBody { x: number; y: number; z: number; wide: number; tall: number; foe?: boolean }
/** Where to look to face it, and how large it looks from here, as angles from the middle to the side. */
export interface AimSpot { yaw: number; pitch: number; size: number; halfYaw: number; halfPitch: number; far: number; foe: boolean }

/** The body nearest to the middle of the view, within reach and within a hand's width of the aim. */
export function pickAim(eye: { x: number; y: number; z: number }, yaw: number, pitch: number, bodies: Iterable<AimBody>, reach: number, visible?: (body: AimBody) => boolean): AimSpot | null {
  let best: AimSpot | null = null, least = 0.2;
  for (const b of bodies) {
    const dx = b.x - eye.x, dy = b.y + b.tall / 2 - eye.y, dz = b.z - eye.z, flat = Math.hypot(dx, dz), far = Math.hypot(flat, dy);
    if (far > reach + b.wide / 2 || far < 0.3) continue;
    const spot = { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, flat), size: Math.atan2(Math.max(b.wide, b.tall) / 2, far),
      halfYaw: Math.atan2(b.wide / 2, flat), halfPitch: Math.atan2(b.tall / 2, far), far, foe: !!b.foe };
    const off = Math.max(0, Math.hypot(wrap(spot.yaw - yaw) * Math.cos(pitch), spot.pitch - pitch) - spot.size);
    if (off < least && (!visible || visible(b))) { least = off; best = spot; }
  }
  return best;
}

/**
 * The aim slows down on a body and leans toward it, but only while the player turns: a view that moves by itself feels
 * broken. Returns the turn to make instead of the one asked for. Small bodies get the most help.
 */
export function helpAim(dx: number, dy: number, yaw: number, pitch: number, spot: AimSpot): [number, number] {
  const ex = -wrap(spot.yaw - yaw), ey = -(spot.pitch - pitch), off = Math.hypot(ex * Math.cos(pitch), ey), edge = spot.size + 0.09;
  if (off > edge) return [dx, dy];
  const near = 1 - off / edge, small = clamp(1.25 - spot.size * 2.2, 0.35, 1), turn = Math.hypot(dx, dy);
  const away = dx * ex + dy * ey < 0;
  // Leaving is never held back as much as arriving.
  const drag = 1 - (away ? 0.22 : 0.45) * small * Math.min(1, near * 2);
  const lean = away ? 0 : Math.min(off, turn * 0.35 * small);
  return [dx * drag + (off ? (ex / off) * lean : 0), dy * drag + (off ? (ey / off) * lean : 0)];
}

/** What a step ahead needs to know about the world: how high a cell stands, 0 for air, 0.5 for a half, 1 for a full block. */
export type HeightAt = (x: number, y: number, z: number) => number;
const ARM = 3.3;
/** How far beside a foe a strike may go and still land: a thumb has no sight line, a trigger has a stick to aim with. */
export const NEAR_MISS = { thumb: 0.2, pad: 0.1 };
/**
 * A strike that would just miss a foe within arm's reach. Returns the small turn that lands it, or null when the strike
 * is too far off to have been meant for it. A zero turn means it is already on the foe.
 */
export function landStrike(yaw: number, pitch: number, spot: AimSpot | null, miss = NEAR_MISS.pad): [number, number] | null {
  if (!spot?.foe || spot.far > ARM) return null;
  // Looking down at something by the feet, a wide turn moves the aim only a little.
  const ex = wrap(spot.yaw - yaw), ey = spot.pitch - pitch;
  // A tall foe's shoulders are much narrower than its height. Measure
  // misses outside each edge, then land inside the actual silhouette.
  const dx = Math.max(0, Math.abs(ex) - spot.halfYaw) * Math.cos(pitch);
  const dy = Math.max(0, Math.abs(ey) - spot.halfPitch);
  if (Math.hypot(dx, dy) > miss) return null;
  const turn = (e: number, half: number) => Math.sign(e) * Math.max(0, Math.abs(e) - half * .6);
  return [turn(ex, spot.halfYaw), turn(ey, spot.halfPitch)];
}

const HALF = 0.31, RISE_TIME = 0.17;            // half a body, and the seconds a jump needs to clear a block
/**
 * True when the way ahead is one block high with room on top, so that a walker on glass or with a controller hops up
 * without a button. It looks as far ahead as the jump needs, or the block would stop the walker first.
 */
export function stepAhead(height: HeightAt, p: { x: number; y: number; z: number; vx?: number; vz?: number }, yaw: number, moveX: number, moveZ: number): boolean {
  const len = Math.hypot(moveX, moveZ);
  if (len < 0.35) return false;
  const s = Math.sin(yaw), c = Math.cos(yaw), wx = (moveX * c - moveZ * s) / len, wz = (-moveX * s - moveZ * c) / len;
  const y = Math.floor(p.y + 0.05), hx = Math.floor(p.x), hz = Math.floor(p.z), far = HALF + 0.12 + Math.hypot(p.vx ?? 0, p.vz ?? 0) * RISE_TIME;
  if (height(hx, y + 2, hz) !== 0) return false;
  for (let d = HALF; ; d = Math.min(far, d + 0.3)) {
    const x = Math.floor(p.x + wx * d), z = Math.floor(p.z + wz * d);
    if (x !== hx || z !== hz) {
      const rise = y + height(x, y, z) - p.y;
      if (rise > 0.6) return rise <= 1.05 && height(x, y + 1, z) === 0 && height(x, y + 2, z) === 0;
    }
    if (d >= far) return false;
  }
}
