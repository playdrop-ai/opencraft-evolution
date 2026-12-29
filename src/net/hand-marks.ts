import { DIG_AT, DIG_SWING, STRIKE_TICKS, TICK_HZ, digBlows, type ActionId, type ActorView, type Vec3 } from "../contract";
import { lookVector, rayBox } from "../sim/hands";
import { clamp } from "../sim/num";
import { BODY, REACH } from "../sim/tuning";
import type { WorldPort } from "../sim/world-port";
import { blank, type Track } from "./playout";

interface Mark { start: number; point: Vec3 }
type Look = Pick<ActorView, "x" | "y" | "z" | "yaw" | "pitch">;

/** Poses that show a straight back. In the air and on a ladder one may crouch unseen, and gestures hide it. */
const UPRIGHT: ReadonlySet<ActionId> = new Set(["idle", "walk", "run", "swim", "ride", "rest"] as const);
const strokeAt = (since: number, n: number): number => since + n * DIG_SWING * TICK_HZ;

/** The line of sight of somebody who crouches, `low`, or stands. */
function sight({ x, y, z, yaw, pitch }: Look, low: boolean) {
  const eye = y + (low ? BODY.crouchEye : BODY.eye), d = lookVector(yaw, pitch);
  const land = (world: WorldPort) => world.raycast(x, eye, z, d[0], d[1], d[2], REACH.workshop);
  return {
    land,
    /** Metres to this cell, or Infinity if something else is met. A block that broke meanwhile counts as if it were still there. */
    to: (c: Vec3, world: WorldPort): number => {
      const hit = land(world);
      if (hit && hit.x === c.x && hit.y === c.y && hit.z === c.z) return hit.distance;
      const far = world.get(c.x, c.y, c.z) ? Infinity : rayBox(x, eye, z, d, { x: c.x + 0.5, y: c.y, z: c.z + 0.5 }, 0.5, 1);
      return hit && hit.distance < far ? Infinity : far;
    },
    middle: (c: Vec3): number => Math.hypot(c.x + 0.5 - x, c.y + 0.5 - eye, c.z + 0.5 - z),
    at: (far: number): Vec3 => ({ x: x + d[0] * far, y: eye + d[1] * far, z: z + d[2] * far }),
  };
}

/** The room sends exact hit points already. Tie them to the appropriate swing
 * in delayed playout without extending the wire format. Terrain can be sampled
 * once per stroke. Keep its surface until the pick is clear, even on a break.
 * The picture of a dig does not say whether somebody crouches. The pose before
 * it does, and so does the block that the room says was struck. */
export class HandMarks {
  private readonly hits = new WeakMap<Track, Mark>();
  private readonly digs = new WeakMap<Track, Mark>();
  /** The newest stroke the room has told of. Playout runs late enough for it to come before the pick lands. */
  private readonly blows = new WeakMap<Track, Mark>();
  private readonly low = new WeakSet<Track>();

  hit(track: Track, latest: number, point: Vec3): void {
    this.hits.set(track, { start: latest - STRIKE_TICKS, point });
  }

  /** A crack came with the picture of tick `latest`. Whoever made it saw this block at the moment of the blow, from one height or the other. */
  dug(track: Track, latest: number, { x, y, z }: Vec3, world: WorldPort): void {
    const { action, since } = track.last, cell = { x, y, z };
    if (action !== "dig") return;
    const start = strokeAt(since, Math.max(0, digBlows((latest - since) / TICK_HZ) - 1));
    const look = track.sample(start + DIG_AT * TICK_HZ, blank(track.last), latest), low = this.low.has(track);
    for (const bent of [low, !low]) {
      const eyes = sight(look, bent), far = eyes.to(cell, world);
      if (far === Infinity) continue;
      this.crouch(track, bent);
      this.blows.set(track, { start, point: eyes.at(far) });
      return;
    }
    // Rounding on the wire can carry the look past an edge. The block is certain, so take the nearest place on it.
    const eyes = sight(look, low), p = eyes.at(eyes.middle(cell));
    this.blows.set(track, { start, point: { x: clamp(p.x, x, x + 1), y: clamp(p.y, y, y + 1), z: clamp(p.z, z, z + 1) } });
  }

  at(track: Track, actor: ActorView, since: number, world: WorldPort): Vec3 | undefined {
    if (actor.action === "sneak" || UPRIGHT.has(actor.action)) this.crouch(track, actor.action === "sneak");
    if (actor.action === "strike") {
      const hit = this.hits.get(track);
      // A 10 Hz stream can lead or trail the event by one picture.
      return hit && Math.abs(hit.start - since) <= TICK_HZ / 6 ? hit.point : undefined;
    }
    if (actor.action !== "dig") return;
    const start = strokeAt(since, Math.floor(actor.actionTime / DIG_SWING)), last = this.digs.get(track), blow = this.blows.get(track);
    // The room's word replaces the guess on the way down. A pick that has landed stays where it is.
    if (last?.start === start && (blow?.start !== start || actor.actionTime % DIG_SWING >= DIG_AT)) return last.point;
    if (blow?.start === start) { this.digs.set(track, blow); return blow.point; }
    const eyes = sight(actor, this.low.has(track)), cell = eyes.land(world);
    if (!cell) return;
    const point = eyes.at(cell.distance);
    this.digs.set(track, { start, point });
    return point;
  }

  private crouch(track: Track, low: boolean): void {
    if (low) this.low.add(track); else this.low.delete(track);
  }
}
