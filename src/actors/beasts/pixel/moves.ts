/** How boxes walk: stiff legs that swing from the hip, a head that nods, a body that tips over. */
import { clamp01, ease, TAU, type Beat } from "../../rig/pose";
import type { BoxPose } from "../beast";

/** Bones by number: every four-legged box animal lists them in this order. */
export const Q = { body: 0, head: 1, frontLeft: 2, frontRight: 3, backLeft: 4, backRight: 5, tail: 6 } as const;
export interface Gait4 {
  /** Speed at which the legs swing out in full, m/s, and how far that is, radians. */
  full: number; swing: number;
  /** How far the head goes down to graze: turn in radians, texels down and ahead. */
  graze: readonly [turn: number, down: number, ahead: number];
  /** Half the width of the body and the height of its middle, texels: it falls on its side. */
  half: number; middle: number;
  /** Texels its horns stand out beyond the body: on its side the head is held up by that much. */
  horns?: number;
  /** Lying down: texels the body sinks, and how far the folded legs come up so that they lie on the ground and not in it. */
  lie: readonly [sink: number, lift: number];
  /** Radians the tail hangs out, at rest and at speed. */
  tail?: readonly [number, number];
  /** Hind legs under it, front legs straight. */
  sits?: boolean;
}
export const time = (b: Beat): number => b.pace?.clock ?? b.t;
export function fourLegs(g: Gait4) {
  return (p: BoxPose, b: Beat): void => {
    const speed = b.pace?.speed ?? b.speed, phase = (b.pace?.phase ?? b.stride) * TAU, k = Math.min(1, speed / g.full), t = time(b), swing = Math.sin(phase) * g.swing * Math.sqrt(k), run = clamp01((speed - g.full) / g.full);
    // Legs that stand across from each other go together; in a gallop the front pair and the back pair do.
    const back = Math.sin(phase - run * 1.9) * g.swing * Math.sqrt(k), sides = 1 - run * 1.75;
    p.turn(Q.frontLeft, swing); p.turn(Q.frontRight, -swing * sides); p.turn(Q.backLeft, -back); p.turn(Q.backRight, back * sides);
    const hop = Math.abs(Math.sin(phase)) * 0.9 * k + run * 1.2 * Math.max(0, Math.sin(phase));
    p.shift(Q.body, 0, hop, 0);
    let nod = Math.sin(t * 0.9) * 0.05 + Math.sin(phase * 2) * 0.04 * k, look = Math.sin(t * 0.37) > 0.55 && k < 0.1 ? Math.sin(t * 1.1) * 0.35 : 0, down = 0, ahead = 0;
    if (b.regard) { look = Math.max(-0.9, Math.min(0.9, b.regard.yaw)) * b.regard.k; nod += b.regard.pitch * b.regard.k; }
    if (b.action === "eat") { const e = ease(b.t / 0.35); nod = g.graze[0] * e + Math.sin(b.t * 9) * 0.06 * e; down = g.graze[1] * e; ahead = g.graze[2] * e; look = 0; }
    if (b.action === "strike" || b.action === "special") { const h = Math.sin(Math.min(1, b.t / 0.4) * Math.PI); nod -= 0.45 * h; ahead += 2.5 * h; }
    if (b.action === "hurt") { const h = Math.sin(Math.min(1, b.t / 0.3) * Math.PI); nod -= 0.35 * h; p.shift(Q.body, 0, hop + h * 1.2, -h); }
    if (b.action === "rest") { const e = ease(b.t / 0.6); p.shift(Q.body, 0, -g.lie[0] * e, 0); for (const l of [Q.frontLeft, Q.frontRight, Q.backLeft, Q.backRight]) { p.turn(l, (l < Q.backLeft ? -0.5 : 0.5) * Math.PI * e); p.shift(l, 0, g.lie[1] * e, 0); } nod += 0.12 * e; }
    if (b.action === "sit" && g.sits) { const e = ease(b.t / 0.35); p.turn(Q.body, -0.62 * e); p.shift(Q.body, 0, -1.9 * e, -0.5 * e); p.turn(Q.frontLeft, 0.62 * e); p.turn(Q.frontRight, 0.62 * e); p.turn(Q.backLeft, -0.95 * e); p.turn(Q.backRight, -0.95 * e); nod += 0.62 * e; }
    p.turn(Q.head, nod, look); p.shift(Q.head, b.action === "die" ? -(g.horns ?? 0) * clamp01(b.t / 0.5) : 0, -down, ahead);
    if (g.tail) p.turn(Q.tail, g.tail[0] + (g.tail[1] - g.tail[0]) * Math.max(k * 0.28, run), 0, Math.sin(t * 1.6) * 0.16 * (1 - k) + Math.sin(phase) * 0.12 * k);
    if (b.action === "die") { const e = clamp01(b.t / 0.5) ** 2; p.turn(Q.body, 0, 0, (-Math.PI / 2) * e); p.shift(Q.body, 0, -(g.middle - g.half) * e, 0); }
  };
}
