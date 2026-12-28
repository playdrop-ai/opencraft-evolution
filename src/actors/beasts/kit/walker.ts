/** Walking and running on legs: two, four, straight or sprawling. A foot on the ground moves back exactly as fast as
 * the body moves forward, so it never slides when the game moves the animal at the speed it passes in. */
import { clamp, lerp, rad, step } from './math';
import { addTurn, type Pose, type Rig } from './rig';
import type { Gait } from './types';

/** `speed` metres per second, `turn` radians per second to the left, `air` 0 on the ground to 1 flying, `climb` metres per second upward. */
export interface Going { speed: number; turn: number; phase: number; time: number; air: number; climb: number }

const TAU = Math.PI * 2, frac = (v: number): number => v - Math.floor(v);

/** The gait at a speed: a blend of walk and run. */
const USUAL: { walk: Partial<Gait>; run: Partial<Gait> } = { walk: { push: 14, curl: 30 }, run: { tail: -12, push: 26, curl: 62 } };
export function gaitAt(rig: Rig, speed: number): Required<Gait> & { run: number; rate: number } {
  const { walk, run } = rig.spec.motion, v = Math.abs(speed), k = step(walk.speed * 1.15, lerp(walk.speed, run.speed, 0.62), v);
  const g = (key: keyof Gait): number => lerp(walk[key] ?? USUAL.walk[key] ?? 0, run[key] ?? USUAL.run[key] ?? 0, k);
  // Slow steps are shorter as well as slower; above full speed the legs go faster, not further.
  const small = v < walk.speed ? lerp(0.42, 1, Math.sqrt(clamp(v / walk.speed))) : v > run.speed ? Math.min(1.12, 1 + (v / run.speed - 1) * 0.3) : 1;
  const stroke = g('stroke') * small, duty = g('duty');
  return { speed: v, duty, stroke, lift: g('lift') * lerp(0.6, 1, clamp(v / walk.speed)), bob: g('bob'), rock: g('rock'), flex: g('flex'), dip: g('dip'),
    nod: g('nod'), reach: g('reach'), sway: g('sway'), tail: g('tail'), push: g('push'), curl: g('curl'), run: k, rate: v * duty / Math.max(0.01, stroke) };
}

export function walkPose(rig: Rig, go: Going): Pose {
  const m = rig.spec.motion, p = rig.neutral(), g = gaitAt(rig, go.speed), on = clamp(Math.abs(go.speed) / (m.walk.speed * 0.35)), way = go.speed < 0 ? -1 : 1;
  const w = TAU * go.phase, id = (n?: string): number => n ? rig.names.indexOf(n) : -1;
  if (on > 0) rig.limbs.forEach((l, i) => {
    const ph = frac(go.phase * way - lerp(l.leg.beat[0], l.leg.beat[1], g.run) + (way < 0 ? 1 : 0)), f = p.feet[i], d = rig.rest[l.ids[3]];
    let along: number, up = 0, tip = 0;
    if (ph < g.duty) {
      const u = ph / g.duty;
      along = g.stroke * (0.5 - u);
      tip = step(0.62, 1, u) * g.push - step(0.16, 0, u) * 4;
    } else {
      // The free foot leaves and lands at the speed of the ground, so there is no jerk.
      const u = (ph - g.duty) / (1 - g.duty), s = g.stroke, v0 = -s * (1 - g.duty) / g.duty, u2 = u * u, u3 = u2 * u;
      along = (2 * u3 - 3 * u2 + 1) * -s / 2 + (u3 - 2 * u2 + u) * v0 + (-2 * u3 + 3 * u2) * s / 2 + (u3 - u2) * v0;
      up = g.lift * Math.sin(Math.PI * u) ** 1.15 * lerp(1, 0.75, u);
      tip = lerp(g.push, 0, step(0.1, 0.95, u)) + Math.sin(Math.PI * Math.min(1, u * 1.25)) ** 2 * g.curl;
    }
    // In a bend the ground turns under the body as well.
    const swing = -go.turn * (along / Math.max(0.2, go.speed || 0.2)) * on, bend = clamp(swing, -0.5, 0.5);
    f[0] = -d[2] * bend * 0; f[2] = along * way * on;
    const x = d[0], z = d[2] + f[2], c = Math.cos(bend), s2 = Math.sin(bend);
    f[0] = x * c + z * s2 - x; f[2] = -x * s2 + z * c - d[2];
    f[1] = up * on; f[3] = tip * on;
  });
  const run = g.run;
  p.run = step(0, 0.35, run) * on;
  p.move[1] = (-g.dip + g.bob * lerp(-Math.cos(2 * w + 0.6), Math.sin(w - 0.9), run)) * on;
  const rock = g.rock * lerp(0.35 * Math.sin(2 * w), Math.cos(w + 0.5), run) * on, flex = g.flex * lerp(0.15 * Math.sin(2 * w), Math.cos(w - 2.4), run) * on;
  addTurn(p, 0, rock, 0, -go.turn * 5 * clamp(go.speed / m.run.speed) * lerp(0.4, 1, run));
  const hips = id(m.hips), chest = id(m.chest);
  addTurn(p, hips, flex, g.sway * Math.sin(w) * on, g.sway * 0.6 * Math.cos(w) * on);
  addTurn(p, chest, -flex, -g.sway * Math.sin(w) * on, -g.sway * 0.5 * Math.cos(w) * on);
  const neck = m.neck ?? [], lean = go.turn * 14;
  for (const n of neck) addTurn(p, id(n), (g.reach * on - rock + flex * 0.7 + g.nod * Math.cos(2 * w * lerp(1, 0.5, run)) * on) / neck.length, lean / neck.length, 0);
  addTurn(p, id(m.head), (-g.reach * 0.8 - rock * 0.2 - g.nod * 0.5 * Math.cos(2 * w)) * on, lean * 0.4);
  const tail = m.tail ?? [], swing = m.tailSwing ?? 8;
  tail.forEach((n, i) => addTurn(p, id(n), (g.tail / tail.length * on + Math.sin(w * (run > 0.5 ? 1 : 2) - i * 0.8) * 2.5 * on), swing * Math.sin(lerp(go.time * 1.4, w, on) - i * 0.7) * lerp(0.45, 1, on) * (0.5 + i / tail.length) - go.turn * 6, 0));
  idle(rig, p, go.time, 1 - on * 0.6);
  return p;
}

/** Breathing, a look around, an ear that flicks, a blink. */
export function idle(rig: Rig, p: Pose, time: number, much: number): void {
  const m = rig.spec.motion, id = (n?: string): number => n ? rig.names.indexOf(n) : -1, b = Math.sin(time * TAU / (m.breath ?? 3.4));
  addTurn(p, id(m.chest), -0.9 * b * much); p.move[1] += 0.004 * b * much * rig.spec.body.height;
  const look = (s: number): number => { const t = time / 4.3 + s, i = Math.floor(t), f = step(0, 0.16, t - i), r = (k: number): number => frac(Math.sin((k + s) * 91.7) * 4373.1) * 2 - 1; return lerp(r(i - 1), r(i), f); };
  const neck = m.neck ?? [];
  for (const n of neck) addTurn(p, id(n), (1.6 * b + look(3) * 4) * much / neck.length, look(0) * 16 * much / neck.length);
  addTurn(p, id(m.head), look(5) * 5 * much, look(0) * 9 * much, look(8) * 4 * much);
  (m.ears ?? []).forEach((n, i) => { const t = frac(time / 2.7 + i * 0.37), f = t < 0.09 ? Math.sin(t / 0.09 * TAU) : 0; addTurn(p, id(n), f * 14, f * 16 * (i ? -1 : 1)); });
  const t = frac(time / 3.9);
  p.eyes = Math.max(p.eyes, t < 0.045 ? Math.sin(t / 0.045 * Math.PI) : 0);
}

/** How far the phase moves in dt. */
export const stepPhase = (rig: Rig, speed: number, dt: number): number => gaitAt(rig, speed).rate * dt;
export const degrees = (r: number): number => r / rad;

/** What an animal file passes to `defineAnimal`: how this body moves. */
export interface Mover { pose(rig: Rig, go: Going): Pose; step(rig: Rig, speed: number, dt: number, air: number): number }
export const walker: Mover = { pose: walkPose, step: stepPhase };
