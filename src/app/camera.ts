/** Where the eye of the player is: behind the maker's own eyes, over the shoulder, or gliding above the title. */
import type { FrameView, WorldView } from "../contract";
import { blockDef } from "../content/blocks";
import type { SimView } from "../sim";
import { liquidAt } from "../sim/body";

export type Shot = FrameView["camera"];
type Look = { yaw: number; pitch: number };

const BACK = 3.8, SIDE = 1.02, UP = 0.52;
/** Room kept in front of a wall, so the near plane never cuts into it. */
const MARGIN = 0.16;
/** Keeping the head and pack clear takes about a block. A tight corner goes back to the eyes. */
const CLOSE = 0.28;

const ease = (now: number, to: number, rate: number, dt: number) => now + (to - now) * (1 - Math.exp(-rate * dt));
/** Radians and seconds that a blow tips the view aside: quickly there, softly back. The picture itself stays clear. */
export const TIP = { most: 0.075, secs: 0.34 } as const;
export const tipAt = (since: number): number => (since < 0 || since >= TIP.secs ? 0 : TIP.most * Math.sin(Math.PI * Math.sqrt(since / TIP.secs)));
const BOARD = 0.55, calmly = (t: number) => t * t * (3 - 2 * t);

function blocked(w: Pick<WorldView, "get">, x: number, y: number, z: number): boolean {
  const highX = Math.floor(x + MARGIN), highY = Math.floor(y + MARGIN), highZ = Math.floor(z + MARGIN);
  for (let u = Math.floor(x - MARGIN); u <= highX; u++)
    for (let v = Math.floor(y - MARGIN); v <= highY; v++)
      for (let t = Math.floor(z - MARGIN); t <= highZ; t++)
        if (blockDef(w.get(u, v, t)).solid) return true;
  return false;
}

export class CameraRig {
  firstPerson = true;
  /** No widening of the view while running. */
  calm = false;
  private kick = 0;
  private reach = 0;
  private tucked = true;
  get arriving(): boolean { return this.from !== null; }
  get atEyes(): boolean { return this.firstPerson || this.tucked; }
  /** Seconds since the last blow, the side it tips the view to, and how hurt the player was a frame ago. */
  private struck = Infinity; private side = 1; private sore = 0;
  /** What is left of the step into a saddle or out of it, which the simulation makes from one tick to the next. */
  private step = { x: 0, y: 0, z: 0, left: 0, since: Infinity };
  private last: { x: number; y: number; z: number; sits: boolean } | null = null;
  private from: { shot: Shot; left: number; length: number } | null = null;

  setBehind(behind: boolean): void {
    const first = !behind;
    if (this.firstPerson === first) return;
    this.firstPerson = first;
    this.reach = 0; this.tucked = true;
  }
  toggle(): void { this.setBehind(this.firstPerson); }

  /** Start the next shots from another place and drift over, so that a world opens with one movement instead of a cut. */
  glideFrom(shot: Shot, seconds: number): void { this.from = this.calm ? null : { shot: { ...shot }, left: seconds, length: seconds }; }

  /** `rides` says whether the player is in a saddle. The look comes straight from the devices, because even one tick of delay can be felt in the hand. */
  play(view: SimView, look: Look, fov: number, dt: number, world: Pick<WorldView, "get">, rides = false): Shot {
    const me = view.actors[0], fast = !!me && !this.calm && (me.action === "run" || me.action === "glide");
    this.kick = ease(this.kick, fast ? 1 : 0, 7, dt);
    // A blow throws whoever it hits away from where it came from, and the head goes along.
    this.struck += dt;
    if (me && me.hurt > this.sore + 0.4) { this.struck = 0; this.side = me.vx * Math.cos(look.yaw) - me.vz * Math.sin(look.yaw) > 0 ? -1 : 1; }
    this.sore = me?.hurt ?? 0;
    const { x, y, z } = this.settle(view, dt, rides), wide = fov + this.kick * 6;
    let shot: Shot = { x, y, z, yaw: look.yaw, pitch: look.pitch, fov: wide, roll: this.calm ? 0 : this.side * tipAt(this.struck) };
    if (!this.firstPerson) shot = this.behind(shot, dt, world);
    return this.glide(shot, dt);
  }

  /** The eye climbs on and off with the body: it starts where it was and is at its place after half a second. */
  private settle(view: SimView, dt: number, sits: boolean): { x: number; y: number; z: number } {
    const { x, y, z } = view.eye, me = view.actors[0], was = this.last, s = this.step;
    this.last = { x, y, z, sits };
    s.left = Math.max(0, s.left - dt / BOARD);
    s.since = was && was.sits !== sits ? 0 : s.since + dt;
    // The step is spread over the frames of one tick, and may begin a frame after the player is said to sit.
    if (was && me && !this.calm && s.since < 0.08) {
      const k = calmly(s.left), rx = was.x + me.vx * dt - x, ry = was.y + me.vy * dt - y, rz = was.z + me.vz * dt - z, dx = rx + s.x * k, dy = ry + s.y * k, dz = rz + s.z * k, far = Math.hypot(rx, ry, rz);
      // Whoever is suddenly far away has been carried there.
      if (far > 0.1 && far < 6) Object.assign(s, { x: dx, y: dy, z: dz, left: 1 });
    }
    const k = calmly(s.left);
    return { x: x + s.x * k, y: y + s.y * k, z: z + s.z * k };
  }

  private behind(eye: Shot, dt: number, world: Pick<WorldView, "get">): Shot {
    const cp = Math.cos(eye.pitch), s = Math.sin(eye.yaw), c = Math.cos(eye.yaw);
    // From the eye: back along the view, a little to the right and up.
    const dx = s * cp * BACK + c * SIDE, dy = -Math.sin(eye.pitch) * BACK + UP, dz = c * cp * BACK - s * SIDE, length = Math.hypot(dx, dy, dz);
    let free = 1;
    // Test the space occupied by the lens. A single ray can miss a corner clipping into a wide view.
    const steps = Math.ceil(length / 0.11);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      if (blocked(world, eye.x + dx * t, eye.y + dy * t, eye.z + dz * t)) { free = (i - 1) / steps; break; }
    }
    // Retract immediately, then extend gently. Different thresholds prevent flickering at a doorway.
    this.reach = this.calm || free < this.reach ? free : ease(this.reach, free, 9, dt);
    this.tucked = this.reach < (this.tucked ? CLOSE + 0.04 : CLOSE);
    if (this.tucked) return eye;
    return { ...eye, x: eye.x + dx * this.reach, y: eye.y + dy * this.reach, z: eye.z + dz * this.reach };
  }

  private glide(to: Shot, dt: number): Shot {
    const g = this.from;
    if (!g) return to;
    g.left -= dt;
    if (g.left <= 0) { this.from = null; return to; }
    const t = 1 - g.left / g.length, k = t * t * t * (t * (t * 6 - 15) + 10), mix = (a: number, b: number) => a + (b - a) * k;
    const turn = Math.atan2(Math.sin(to.yaw - g.shot.yaw), Math.cos(to.yaw - g.shot.yaw));
    return { x: mix(g.shot.x, to.x), y: mix(g.shot.y, to.y), z: mix(g.shot.z, to.z), yaw: g.shot.yaw + turn * k, pitch: mix(g.shot.pitch, to.pitch), fov: mix(g.shot.fov, to.fov) };
  }
}

/** Whether this eye is under water. The simulation asks the same for its own eye, but one step later, and that would be a picture without the water's veil. */
export const drowned = (eye: { x: number; y: number; z: number }, w: Parameters<typeof liquidAt>[0]): boolean => liquidAt(w, eye.x, eye.y, eye.z) !== 0;

/** A slow look around from above a place, for the title. */
export function overlook(at: { x: number; y: number; z: number }, look: { x: number; z: number }, seconds: number, world: Pick<WorldView, "top" | "isLoaded">): Shot {
  const yaw = Math.atan2(-look.x, -look.z) + Math.sin(seconds * 0.05) * 0.42;
  const x = at.x - look.x * 7, z = at.z - look.z * 7;
  let ground = at.y;
  for (const [dx, dz] of [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]]) if (world.isLoaded(x + dx, z + dz)) ground = Math.max(ground, world.top(x + dx, z + dz) + 1);
  return { x, y: ground + 5.5 + Math.sin(seconds * 0.11) * 0.4, z, yaw, pitch: -0.13, fov: 62 };
}
