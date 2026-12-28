/**
 * Who sits on whom, and how they get there. The simulation puts a rider into the saddle from one tick to the next and only
 * knows their place. Here the picture is made of it: the rider sits on the back of the pose the mount has right now, leans
 * with it, and both slide from where they were last seen to where they belong.
 */
import type { ActorView } from "../../contract";
import { ease, eulerQ, mulQ, rotQ, type Pose, type Quat } from "../rig/pose";
import type { V3 } from "../sculpt/prims";
import type { ActorModel } from "../models";
import type { Placed } from "./stage";

const BUSY = new Set<ActorView["action"]>(["dig", "place", "strike", "eat", "hurt", "special"]);
/** Finds the mount under everyone who rides. `was` tells who sat on whom a frame ago: they may then drift further apart. */
export function mounts(actors: readonly ActorView[], modelOf: (a: ActorView) => ActorModel, was: ReadonlyMap<number, number>): Map<number, number> {
  const found = new Map<number, number>(), taken = new Set<number>();
  for (const a of actors) {
    // Hands may be busy in the saddle, and are while one climbs into it.
    if (a.kind !== "maker") continue;
    // The rules name the rider of every mount.
    const named = actors.find((m) => m.rider === a.id && modelOf(m).seat);
    if (named) { found.set(a.id, named.id); taken.add(named.id); continue; }
    if (!(a.action === "ride" || a.action === "rest" || BUSY.has(a.action))) continue;
    let best = -1, least = Infinity;
    for (const m of actors) {
      const under = modelOf(m), seat = under.seat;
      if (!seat || taken.has(m.id) || m.rider !== undefined) continue;
      const high = seat.at[1] * (under.fit?.zoom ?? 1);
      // Friends are shown a little late, and mount and rider not always by the same amount: the faster, the more room.
      const near = was.get(a.id) === m.id ? 3 : 1, late = 0.11, d = Math.hypot(a.x - m.x, a.z - m.z), h = Math.min(Math.abs(a.y - m.y - high), Math.abs(a.y - m.y - high + 0.45));
      if (d < 0.35 * near + late * Math.hypot(m.vx, m.vz) && h < 0.25 * near + late * Math.abs(m.vy) && d + h < least) { least = d + h; best = m.id; }
    }
    if (best >= 0) { found.set(a.id, best); taken.add(best); }
  }
  return found;
}

/**
 * The `leap` of a body: see `Slide`. A maker is lifted by blocks as they climb on, and the mount rises to meet them by a third
 * of one, both within a tick. Infinity for everyone else, and while nobody is close enough.
 */
export function leapOf(a: ActorView, actors: readonly ActorView[], modelOf: (a: ActorView) => ActorModel): number {
  const maker = a.kind === "maker", seat = modelOf(a).seat !== undefined;
  return (maker || seat) && actors.some((m) => (maker ? modelOf(m).seat !== undefined : m.kind === "maker") && Math.hypot(m.x - a.x, m.y - a.y, m.z - a.z) < 5) ? (maker ? 30 : 8) : Infinity;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** How much of the lean of the mount the rider follows. The rest is balance. */
const WITH = 0.72;
/** Where the rider sits: on the back of the mount as it is posed now. Turned the way it flies, looking where they look. */
export function seated(rider: ActorView, mountYaw: number, pose: Pose, model: ActorModel, at: Placed): { at: Placed; look: number } {
  const seat = model.seat!, rest = model.bones[seat.bone].at, { q, p } = pose.global(seat.bone);
  const o = rotQ(q, [seat.at[0] - rest[0], seat.at[1] - rest[1], seat.at[2] - rest[2]]), w = rotQ(at.spin, [(p[0] + o[0]) * at.zoom, (p[1] + o[1]) * at.zoom, (p[2] + o[2]) * at.zoom]);
  const off = wrap(rider.yaw - mountYaw), look = Math.max(-1.15, Math.min(1.15, off)), full = mulQ(at.spin, q), level = eulerQ(0, mountYaw + Math.PI, 0);
  return { at: { place: [at.place[0] + w[0], at.place[1] + w[1], at.place[2] + w[2]], spin: between(level, full, WITH), zoom: 1 }, look };
}
/** Between two turns that lie close together. */
function between(a: Quat, c: Quat, t: number): Quat {
  const s = a[0] * c[0] + a[1] * c[1] + a[2] * c[2] + a[3] * c[3] < 0 ? -t : t, q = [0, 1, 2, 3].map((i) => a[i] * (1 - t) + c[i] * s), l = Math.hypot(...q) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

/** Seconds from the ground into the saddle and back, and how high one swings over the edge of the wing on the way. */
export const BOARD = 0.55;
const HOP = 0.32, FAR = 6;
/** What is left of the way from where a body was last seen to where it belongs. */
export class Slide {
  /** Seconds since it climbed on or off. */
  since = Infinity;
  private on: number | null = null; private time = NaN; private place: V3 = [0, 0, 0]; private yaw = 0; private from: V3 = [0, 0, 0]; private turned = 0; private hop = 0; private pace: V3 = [0, 0, 0]; private aim: V3 = [0, 0, 0];
  /**
   * `on` names the partner, or 0 for none. Answers how far beside its place the body is shown, and how far it is still
   * turned away. Whoever is new, far away or has not been seen for a while just stands where they belong. The
   * tick in which that happens is itself shown in between, so where someone might climb on, a place that runs off `leap`
   * blocks a second faster than the body moves counts as well. `speed` is how the body moves, if that is known better than by looking.
   */
  step(time: number, on: number, place: V3, yaw: number, hop: boolean, leap = Infinity, speed?: V3): { off: V3; yaw: number; k: number } {
    const dt = time - this.time, known = dt >= 0 && dt < 0.3 && this.on !== null;
    const v = speed ?? this.pace, q = this.aim, jump = known && Math.hypot(place[0] - q[0] - v[0] * dt, place[1] - q[1] - v[1] * dt, place[2] - q[2] - v[2] * dt) > Math.max(0.05, leap * dt);
    if (!known) this.since = Infinity;
    else if (on !== this.on || jump) {
      // It goes on at the pace it had: a flier would seem to stop for the length of one frame.
      const d: V3 = [this.place[0] + v[0] * dt - place[0], this.place[1] + v[1] * dt - place[1], this.place[2] + v[2] * dt - place[2]];
      if (Math.hypot(...d) < FAR) { this.from = d; this.turned = wrap(this.yaw - yaw); this.since = 0; this.hop = hop ? HOP * (on || jump ? 1 : 0.4) : 0; } else this.since = Infinity;
    } else this.since += dt;
    const k = ease(this.since / BOARD), left = 1 - k, up = this.since < BOARD ? Math.sin((Math.PI * this.since) / BOARD) ** 2 * this.hop : 0;
    const off: V3 = k >= 1 ? [0, 0, 0] : [this.from[0] * left, this.from[1] * left + up, this.from[2] * left], turn = k >= 1 ? 0 : this.turned * left;
    const now: V3 = [place[0] + off[0], place[1] + off[1], place[2] + off[2]], was = this.place;
    this.pace = known && dt > 0 ? [(now[0] - was[0]) / dt, (now[1] - was[1]) / dt, (now[2] - was[2]) / dt] : known ? this.pace : [0, 0, 0];
    this.on = on; this.time = time; this.aim = [place[0], place[1], place[2]]; this.place = now; this.yaw = yaw + turn;
    return { off, yaw: turn, k };
  }
}
