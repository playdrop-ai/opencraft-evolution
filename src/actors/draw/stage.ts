/** Turns ActorViews and DropViews into placed poses. Knows nothing about styles: every look shows the same stage. */
import type { ActorView, DropView, FrameView } from "../../contract";
import { PaceMemory } from "../beasts/pace";
import { ACTORS, bodyKey, type ActorModel } from "../models";
import { itemModel, type ItemModel } from "../items";
import { Slide } from "./saddle";
import { clamp01, ease, eulerQ, mulQ, Pose, rotQ, spell, type Beat, type Quat } from "../rig/pose";
import type { V3 } from "../sculpt/prims";
import { BROOD } from "../../sim/tuning";

export interface Placed { place: V3; spin: Quat; zoom: number }
/** What is remembered about one body between frames: the pose it fades from, and last frame's matrices. */
export interface Body {
  pose: Pose; from: Pose; action: string; after: string; faded: boolean; seen: number;
  /** For bodies that fold up when they leave the world: how they were last seen, and since when they are gone. */
  left?: { view: ActorView; since: number };
  last: { m: Float32Array; ready: boolean };
  /** The way into a saddle and out of it; what a walk remembers; when it was posed last, and how it stood then. */
  slide: Slide; pace: PaceMemory | null; posed: number; stand: Stand | null;
}
export interface Stand { beat: Beat; pose: Pose; at: Placed; yaw: number }
export const memory = (bones: number) => ({ m: new Float32Array(bones * 12), ready: false });
export const newBody = (model: ActorModel): Body => ({
  pose: new Pose(model.bones), from: new Pose(model.bones), action: "", after: "", faded: false, seen: -1,
  last: memory(model.bones.length),
  slide: new Slide(), pace: model.paces ? new PaceMemory() : null, posed: -1, stand: null,
});

/** Seconds to blend out of the previous action. Blows and flinches cut in fast. */
const FADE: Partial<Record<string, number>> = { strike: 0.06, hurt: 0.05, jump: 0.09, rest: 0.3 };

/** A young one has the body of a grown one at the size of the rules, with a head that is large for it. */
const HEAD = 1.45;
export const shareOf = (a: Pick<ActorView, "young">): number => (a.young ? BROOD.size : 1);
/** Small legs take more steps for the same way. */
export const beatOf = (a: ActorView): Beat => {
  const k = 1 / shareOf(a);
  // The simulation keeps thinking while the model plays a short recoil.
  const recoil = a.hurt > .45 && a.action !== "die" && a.action !== "rest";
  return { action: recoil ? "hurt" : a.action, t: recoil ? (1 - a.hurt) / 3 : a.actionTime, stride: a.stride * k, speed: Math.hypot(a.vx, a.vz) * k, rise: a.vy, pitch: a.pitch, hurt: a.hurt, tint: a.tint ?? 0.5, young: a.young };
};
/** Gentle creatures that look up at a visitor: height of the head, and how far the neck turns. */
const CURIOUS: Partial<Record<string, readonly [number, number]>> = { cow: [1.2, 0.8], pig: [0.7, 0.6], sheep: [1.1, 0.8], chicken: [0.6, 1.1], horse: [1.8, 0.8], wolf: [0.75, 1] };
/** They glance over for some seconds, then go back to their own business. Depends on nothing but the view and the clock. */
export function regard(a: ActorView, c: { x: number; y: number; z: number }, time: number): Beat["regard"] {
  const how = CURIOUS[a.kind], tall = shareOf(a); if (!how || a.action !== "idle") return undefined;
  const dx = c.x - a.x, dz = c.z - a.z, d = Math.hypot(dx, dz), near = clamp01((8 - d) / 2) * clamp01((d - 0.6) / 0.5);
  if (near === 0) return undefined;
  const raw = Math.atan2(dx, dz) - a.yaw - Math.PI, yaw = Math.atan2(Math.sin(raw), Math.cos(raw));
  // Someone straight behind is not seen; the head never snaps from one side to the other.
  const seen = clamp01((2.4 - Math.abs(yaw)) / 0.5), k = near * seen * spell(time + a.id * 3.7, 9.5, 0.4, 5.6, 0.45);
  return k > 0 ? { yaw: Math.max(-how[1], Math.min(how[1], yaw)), pitch: Math.max(-0.5, Math.min(0.35, -Math.atan2(c.y - a.y - how[0] * tall, d))), k } : undefined;
}
/** Poses a body for this frame. The same view always gives the same pose, apart from the short fade between actions. */
export function poseBody(body: Body, model: ActorModel, beat: Beat): Pose {
  if (body.action !== beat.action) {
    if (body.action) { body.from.copy(body.pose); body.faded = true; }
    body.after = body.action; body.action = beat.action;
  }
  beat.after = body.after;
  model.animate(body.pose.reset(), beat);
  if (beat.young) model.bones.forEach((b, i) => { if (b.name === "head" || b.name === "box-head") body.pose.stretch(i, HEAD); });
  if (body.faded) {
    const k = ease(beat.t / (FADE[beat.action] ?? 0.16));
    if (k >= 1) body.faded = false; else body.pose.mix(body.from, 1 - k);
  }
  return body.pose;
}

/** Models face +Z, the simulation's yaw 0 looks along -Z. */
export const placeActor = (a: Pick<ActorView, "x" | "y" | "z" | "yaw" | "young">, model: ActorModel): Placed =>
  ({ place: [a.x, a.y + (model.fit?.lift ?? 0), a.z], spin: eulerQ(0, a.yaw + Math.PI, 0), zoom: (model.fit?.zoom ?? 1) * shareOf(a) });

/**
 * Poses and places a body for one frame: a mount rises to meet whoever climbs on, and steps go on from the frame before.
 * `on` is the id of the rider, 0 for none.
 */
export function standOf(body: Body, model: ActorModel, a: ActorView, beat: Beat, time: number, on: number, leap = Infinity): Stand {
  const s = body.slide.step(time, on, [a.x, a.y, a.z], a.yaw, false, leap, model.seat ? [a.vx, a.vy, a.vz] : undefined), yaw = a.yaw + s.yaw;
  if (body.pace && model.paces) beat.pace = body.pace.step(time, (a.id * 2.39996) % 31.4, yaw, a.action === "climb" ? Math.abs(a.vy) : beat.speed, a.vy, !model.swims && (a.action === "fall" || a.action === "jump"), (v) => model.paces!(v));
  return (body.stand = { beat, pose: poseBody(body, model, beat), at: placeActor({ x: a.x + s.off[0], y: a.y + s.off[1], z: a.z + s.off[2], yaw, young: a.young }, model), yaw });
}

/**
 * What the arms remember in first person. They trail behind when the view turns, are pressed down by a landing and
 * swing back up, and drop out of the picture for a moment when something else is taken in hand.
 */
export class HandFeel {
  readonly now = { x: 0, y: 0, roll: 0, dip: 0, draw: 0 };
  private yaw = 0; private pitch = 0; private rise = 0; private speed = 0; private since = 1; private item: string | null = null; private time = NaN;
  update(time: number, c: FrameView["camera"], rise: number, item: string | null, calm: boolean): this {
    const n = this.now, dt = time - this.time, first = !(dt >= 0 && dt < 0.5);
    if (first) { Object.assign(n, { x: 0, y: 0, roll: 0, dip: 0, draw: 0 }); this.speed = 0; this.since = 1; this.item = item; }
    else if (dt > 1e-4) {
      const turned = Math.atan2(Math.sin(c.yaw - this.yaw), Math.cos(c.yaw - this.yaw)) / dt, tilted = (c.pitch - this.pitch) / dt, k = 1 - Math.exp(-dt * 9), limit = (v: number, m: number) => Math.max(-m, Math.min(m, v));
      n.x += (limit(-turned * 0.013, 0.055) - n.x) * k; n.y += (limit(-tilted * 0.011, 0.045) - n.y) * k; n.roll = n.x * 2.4;
      if (this.rise < -3 && rise > -0.6) this.speed += Math.min(1.5, -this.rise / 8) * 26;
      // A damped spring, in steps small enough for a slow phone.
      for (let left = Math.min(dt, 0.1); left > 0; left -= 0.008) { const h = Math.min(left, 0.008); this.speed += (-190 * n.dip - 17 * this.speed) * h; n.dip += this.speed * h; }
      if (item !== this.item) { this.item = item; this.since = 0; } else this.since += dt;
      n.draw = 1 - ease(this.since / 0.26);
      if (calm) { n.x = n.y = n.roll = n.dip = 0; }
    }
    this.time = time; this.yaw = c.yaw; this.pitch = c.pitch; this.rise = rise;
    return this;
  }
}

export interface DropMemory { /** Which way it was turned when it came into view. */ yaw: number; x: number; y: number; z: number; time: number; air: number; seen: number; last: { m: Float32Array; ready: boolean } }
/** A dropped thing never lies edge-on to whoever comes upon it: it shows its broad side, turned a little its own way. */
export const newDrop = (d?: DropView, eye?: { x: number; z: number }, bones = 1): DropMemory => {
  const own = ((d?.id ?? 0) * 0.618034) % 1;
  return { yaw: d && eye ? Math.atan2(eye.x - d.x, eye.z - d.z) + (own < 0.5 ? -0.25 - own * 1.1 : 0.25 + (own - 0.5) * 1.1) : own * Math.PI * 2, x: 0, y: 0, z: 0, time: -1, air: 0, seen: -1, last: memory(bones) };
};
/** How high above the ground the middle of a thing hangs, and how many copies of it a stack shows. */
const HANGS = 0.27;
export const copiesOf = (count = 1): number => (count > 32 ? 4 : count > 16 ? 3 : count > 1 ? 2 : 1);
/** Things on the ground hang a little above it, turn slowly and bob. In flight they tumble. A stack shows some copies, `copy` tells which. */
export function placeDrop(d: DropView, m: DropMemory, time: number, item: ItemModel, copy = 0): Placed {
  if (d.flight) {
    // The shaft is modelled along +Z. Keep its centre on the simulated path,
    // including steep shots whose feathers are closest to the eye.
    const [x, y, z] = d.flight;
    return { place: [d.x, d.y, d.z], spin: eulerQ(-Math.atan2(y, Math.hypot(x, z)), Math.atan2(x, z), 0), zoom: item.drop.zoom };
  }
  const dt = m.time < 0 ? 0 : time - m.time, speed = dt > 1e-4 ? Math.hypot(d.x - m.x, d.y - m.y, d.z - m.z) / dt : 0;
  if (dt > 1e-4) m.air += (Math.min(1, Math.max(0, (speed - 3) / 4)) - m.air) * Math.min(1, dt * 14);
  if (dt > 1e-4 || m.time < 0) { m.x = d.x; m.y = d.y; m.z = d.z; m.time = time; }
  const own = (d.id * 0.618034) % 1, { zoom, mid, turn } = item.drop, spread = copy ? [Math.sin(copy * 2.4 + own * 6) * 0.075, copy * 0.035, Math.cos(copy * 2.4 + own * 6) * 0.075] : [0, 0, 0];
  // The feather is thin. A full turn leaves only a white line over the fallen foe.
  // Let it flutter around its initial broadside as it settles.
  const tumble = d.item === "feather"
    ? eulerQ(0.15 * Math.sin(d.age * 4), m.yaw + 0.16 * Math.sin(d.age * 3), -0.21 + 0.15 * Math.sin(d.age * 5))
    : eulerQ(m.air * Math.sin(d.age * 7) * 0.5, m.yaw + d.age * 1.1, 0);
  const spin = mulQ(tumble, eulerQ(turn[0], turn[1], turn[2])), c = rotQ(spin, [mid[0] * zoom, mid[1] * zoom, mid[2] * zoom]);
  return { place: [d.x + spread[0] - c[0], d.y + HANGS + Math.sin(d.age * 2 + own * 6.3) * 0.05 + spread[1] - c[1], d.z + spread[2] - c[2]], spin, zoom };
}
export const modelOf = (a: Pick<ActorView, "kind" | "shorn">): ActorModel => ACTORS[bodyKey(a)];
export { itemModel };
