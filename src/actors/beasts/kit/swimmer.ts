/** Swimming. A wave runs from the shoulders to the tail and grows on its way, so the head stays calm and the tail does the work.
 * The gait is read like this: `stroke` metres swum in one full tail beat, `sway` degrees the tail swings, `reach` degrees the
 * nose is held down, `flex` degrees the head counters the tail, `duty` 1. `spine` lists the bones from head to tail,
 * `wings` the breast fins. */
import { clamp, lerp, step } from './math';
import { addTurn, type Pose, type Rig } from './rig';
import { gaitAt, type Going, type Mover } from './walker';

const TAU = Math.PI * 2;
/** Beats per second of a body that hangs in the water without going anywhere. */
const IDLE = 0.24;
/** Share of a wave that fits on the body when it cruises, and when it hurries: then the body bends into an S. */
const CRUISE = 0.62, HURRY = 0.8;

/** `gape` is how far the mouth hangs open, in degrees: sharks swim with their teeth showing. */
export function swimPose(rig: Rig, go: Going, gape = 0): Pose {
  const m = rig.spec.motion, p = rig.neutral(), g = gaitAt(rig, go.speed), v = Math.abs(go.speed), on = clamp(v / (m.walk.speed * 0.6));
  const id = (n: string): number => rig.names.indexOf(n), spine = (m.spine ?? []).map(id).filter(i => i >= 0);
  const far = rig.rest.map(r => r[2]), front = Math.max(...spine.map(i => far[i])), back = Math.min(...spine.map(i => far[i]));
  const s = (i: number): number => (front - far[i]) / Math.max(0.01, front - back), middle = s(0);
  const swing = g.sway * lerp(0.42, 1, on), turn = clamp(go.turn, -2.6, 2.6) * lerp(0.75, 1, on), bend = clamp(turn * 34, -62, 62), waves = lerp(CRUISE, HURRY, g.run), beat = TAU * go.phase;
  /** Which way the body points at a bone, degrees: the wave, and the curve of the turn from the nose back. */
  const heading = (i: number): number => {
    const u = s(i), grow = lerp(0.1, 1, u ** 1.7);
    return swing * grow * Math.sin(beat - TAU * u * waves) + bend * (middle - u) * 0.9 - g.flex * lerp(0.4, 1, on) * step(0.35, 0, u) * Math.sin(beat - TAU * waves * 0.72);
  };
  // Nose up to climb, down to dive; a bank into the bend; a roll with every beat; a slow rise and fall while it hangs in the water.
  const tilt = clamp(Math.atan2(go.climb, Math.max(0.9, v)) * 180 / Math.PI * 0.85, -58, 58), root = heading(0);
  p.move[0] = -g.bob * lerp(0.5, 1, on) * Math.sin(beat - TAU * (middle * waves - 0.22));
  p.move[1] = Math.sin(go.time * 0.9) * 0.022 * rig.spec.body.height * (1 - on * 0.7);
  addTurn(p, 0, g.reach * on - tilt + Math.sin(go.time * 0.9 + 1.1) * 1.2 * (1 - on), root, -turn * lerp(9, 24, g.run) + Math.sin(go.time * 0.63) * 1.6 * (1 - on) + root * 0.25 + lerp(3, 4.5, g.run) * on * Math.sin(beat - 0.6));
  for (const i of spine) if (i) {
    // The body curves up and down a little as well when it climbs or dives.
    const over = rig.parent[i], held = spine.includes(over) ? heading(over) : root;
    addTurn(p, i, -tilt * 0.12 * (s(over) > s(i) ? 1 : -0.6), heading(i) - held, 0);
  }
  // Breast fins: they breathe at rest, lie back along the body at speed, and steer.
  const wings = m.wings ?? [];
  wings.forEach((w, k) => {
    const side = wings.length > 1 ? (k % 2 ? -1 : 1) : 1, slow = Math.sin(go.time * 1.1 + k * 0.5), row = Math.sin(beat + (side > 0 ? 0 : 0.6)), fold = g.run * on;
    const up = lerp(slow * 5, row * 2.5, on) - turn * side * 7, roll = clamp(tilt * 0.35, -16, 16) - turn * side * 6 + slow * 2 * (1 - on);
    addTurn(p, id(w.inner), -roll, side * 24 * fold, side * (up - 9 * fold));
    if (w.outer !== w.inner) addTurn(p, id(w.outer), 0, side * 14 * fold, side * (lerp(Math.sin(go.time * 1.1 + k * 0.5 - 0.9) * 6, Math.sin(beat - 0.9) * 4, on) + 2));
  });
  // The mouth works slowly, so water runs over the gills.
  if (m.jaw) addTurn(p, id(m.jaw), gape * (1 + 0.3 * Math.sin(go.time * 1.3) + 0.3 * g.run * on) + 0.5 + 0.5 * Math.sin(go.time * 1.3));
  return p;
}

export const swimStep = (rig: Rig, speed: number, dt: number): number => {
  const v = Math.abs(speed), on = clamp(v / (rig.spec.motion.walk.speed * 0.6));
  return (Math.max(gaitAt(rig, speed).rate, 0) * on + IDLE * (1 - on)) * dt;
};
export const swim = (gape: number): Mover => ({ pose: (rig, go) => swimPose(rig, go, gape), step: swimStep });
export const swimmer: Mover = swim(0);
