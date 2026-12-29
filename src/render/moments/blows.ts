/**
 * What a blow knocks out of a body in the Real look: hair out of a hide, down out of a hen, chips off a bone, rags and old dust out of the
 * dead, embers out of a coal. Nothing glows that is not on fire, so a blow in a cave is as dark as the cave. The other looks keep their sparks.
 *
 * The rules strike a box. What one sees is thinner than that box, or longer, so the place is looked for once more along the same line of
 * sight: it stays under the reticle and lies on the skin. Nothing here is read by the rules.
 */
import type { ActorView } from "../../contract";
import { BROOD } from "../../sim/tuning";
import type { Paints, ParticleKind } from "../core/particles";
import { FOAM, paints } from "./paints";

export type V3 = readonly [number, number, number];
type Struck = Pick<ActorView, "x" | "y" | "z" | "yaw" | "young">;

/** A body as thick as it looks: everything within `r` of a line that runs `long` ahead and behind, from `low` to `high`. Metres. */
interface Hull { r: number; long: number; low: number; high: number }
/** One kind of piece. */
export interface Throw {
  kind: ParticleKind; paints: Paints;
  /** Pieces on a strong desktop. */
  n: number;
  /** Metres a second of the slowest and the fastest. */
  speed: readonly [number, number];
  /** How far they scatter: 0 all one way, 1 half of all ways. */
  wide: number; scale: number; last: number;
}
export interface Matter { hull: Hull; throws: readonly Throw[] }

const trunk = (r: number, long: number, at: number): Hull => ({ r, long, low: at, high: at }), upright = (r: number, low: number, high: number): Hull => ({ r, long: 0, low, high });
const thrown = (kind: ParticleKind, p: Paints, n: number, slow: number, fast: number, wide: number, scale = 1, last = 1): Throw => ({ kind, paints: p, n, speed: [slow, fast], wide, scale, last });
/** The cloud right where it landed, there at once and gone at once, and the dust that drifts off. */
const dusty = (p: Paints, n: number): Throw[] => [thrown("dust", p, 2, 0.1, 0.4, 0.4, 1.1, 0.42), thrown("dust", p, n, 0.5, 1.7, 0.7, 0.72, 0.68)];
const EARTH = paints("#a99a80", "#8f8068"), LINT = paints("#cfc7b8", "#b8ae9c");

/** Colours are those of the pelts as they lie in the light, not of the toys: no white is whiter than wool, and none is more than half as strong as it could be. */
export const MATTER: Readonly<Record<ActorView["kind"], Matter>> = {
  cow: { hull: trunk(0.34, 0.55, 0.92), throws: [thrown("hair", paints("#3a302a", "#cfc6b8", "#54443a", "#b5a896"), 15, 1.2, 4.4, 0.75), ...dusty(EARTH, 3)] },
  pig: { hull: trunk(0.24, 0.45, 0.5), throws: [thrown("hair", paints("#cdb09f", "#b39482"), 9, 1.2, 4, 0.75, 0.85), ...dusty(EARTH, 4), thrown("grain", paints("#5a4836", "#453627"), 4, 1, 3, 0.7)] },
  sheep: { hull: trunk(0.3, 0.35, 0.8), throws: [thrown("hair", paints("#d8d0c0", "#c3b9a6", "#e2dccf"), 17, 0.9, 3.4, 0.85, 1.25), ...dusty(LINT, 3)] },
  chicken: { hull: trunk(0.14, 0.1, 0.38), throws: [thrown("leaf", paints("#ddd6c6", "#c9bfac", "#b98f5c"), 7, 1, 3.2, 0.9, 0.5, 0.55), thrown("hair", LINT, 7, 0.9, 3, 0.9, 0.7), ...dusty(LINT, 1)] },
  horse: { hull: trunk(0.33, 0.6, 1.16), throws: [thrown("hair", paints("#7a5638", "#4c3625", "#96734f"), 15, 1.2, 4.4, 0.75), ...dusty(EARTH, 3)] },
  wolf: { hull: trunk(0.16, 0.42, 0.58), throws: [thrown("hair", paints("#958e84", "#68625b", "#c4bcae"), 17, 1.2, 4.2, 0.8, 1.15), ...dusty(EARTH, 2)] },
  fish: { hull: trunk(0.06, 0.15, 0.12), throws: [thrown("chip", paints("#9caab0", "#c2cbcc"), 7, 0.8, 2.4, 0.8, 0.4, 0.8), thrown("bubble", FOAM, 5, 0.3, 1, 0.8, 0.8, 0.5)] },
  // Dry all through: old linen, the soil it lay in, flakes. Nothing that was ever wet.
  zombie: { hull: upright(0.17, 0.2, 1.72), throws: [thrown("leaf", paints("#6b604a", "#4d4536", "#837659"), 5, 0.9, 3, 0.75, 0.42, 0.5), thrown("grain", paints("#54432f", "#3c3024", "#6f5d44"), 9, 1.2, 4, 0.7, 0.95), ...dusty(paints("#a3937a", "#8a7c63"), 4)] },
  skeleton: { hull: upright(0.13, 0.2, 1.74), throws: [thrown("chip", paints("#c9bea1", "#aea183", "#ddd3ba"), 12, 1.8, 5.2, 0.7, 0.52), ...dusty(paints("#c4b99e", "#a89c80"), 3)] },
  spider: { hull: trunk(0.3, 0.35, 0.42), throws: [thrown("hair", paints("#352c26", "#53453a"), 11, 1.3, 4.2, 0.8, 0.9), thrown("chip", paints("#2a231f", "#40352d"), 5, 1.6, 4.4, 0.7, 0.4), ...dusty(EARTH, 2)] },
  // Coal: what glows is small and orange, what does not is black.
  emberwisp: { hull: upright(0.19, 0.25, 0.4), throws: [thrown("spark", paints("#95531d", "#8a4315", "#a4662b"), 9, 1.8, 5, 0.8, 0.8, 0.6), thrown("chip", paints("#26201d", "#3a332f"), 7, 1.5, 4, 0.75, 0.5), ...dusty(paints("#5a534d", "#474039"), 3)] },
  hushling: { hull: upright(0.28, 0.4, 1.45), throws: [thrown("leaf", paints("#4a4457", "#352f41", "#5f586c"), 6, 0.8, 2.8, 0.8, 0.5, 0.55), thrown("mote", paints("#2f5a56"), 2, 0.4, 1.2, 0.8, 0.7, 0.4), ...dusty(paints("#7a7585", "#5e596a"), 4)] },
  dimming: { hull: upright(1.05, 1, 3.3), throws: [thrown("leaf", paints("#4b4a4f", "#36353a", "#64605e"), 9, 0.9, 3.4, 0.9, 0.7, 0.6), ...dusty(paints("#8f8a82", "#6f6b66"), 7)] },
  maker: { hull: upright(0.19, 0.2, 1.7), throws: [thrown("leaf", paints("#6d7682", "#83735b"), 4, 0.9, 2.8, 0.75, 0.4, 0.5), ...dusty(LINT, 4)] },
};
/** Filings, where a blade meets a breastplate. */
const STEEL: Throw = thrown("spark", paints("#8f6a3c", "#9a8260"), 7, 2, 5.4, 0.7, 0.6, 0.5);
const PLATED = /^(iron|gold|golden|diamond|chain|copper|steel)/;

const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
const unit = (x: number, y: number, z: number, or: V3 = [0, 1, 0]): V3 => { const l = Math.hypot(x, y, z); return l > 1e-5 ? [x / l, y / l, z / l] : or; };
/** From a place to the skin of a body, less than 0 inside it, and the way out of it there. */
function skinAt({ r, long, low, high }: Hull, a: Struck, x: number, y: number, z: number): { far: number; out: V3 } {
  const k = a.young ? BROOD.size : 1, fx = -Math.sin(a.yaw), fz = -Math.cos(a.yaw), dx = x - a.x, dy = y - a.y, dz = z - a.z, t = clamp(dx * fx + dz * fz, -long * k, long * k), ox = dx - fx * t, oy = dy - clamp(dy, low * k, high * k), oz = dz - fz * t;
  return { far: Math.hypot(ox, oy, oz) - r * k, out: unit(ox, oy, oz) };
}

/** Metres along the line of sight in which the skin is looked for, before the place on the box and behind it, and how finely. */
const BEFORE = 1.1, BEHIND = 1.3, STRIDE = 0.05;
/**
 * Where a blow that meets the box of a body at `at` meets the body. `way`: unit, from whoever strikes. `room`: metres between the two; the
 * place never comes nearer to an eye than an arm's length. A blow past the trunk, at a leg or a head, lands where it passes closest.
 */
export function meet(kind: ActorView["kind"], a: Struck, at: V3, way: V3, room = Infinity): { at: V3; out: V3 } {
  const { hull } = MATTER[kind], from = -Math.min(BEFORE, Math.max(0, room - 0.45)), far = (s: number): number => skinAt(hull, a, at[0] + way[0] * s, at[1] + way[1] * s, at[2] + way[2] * s).far;
  let best = Infinity, s = 0;
  for (let k = from; k <= BEHIND; k += STRIDE) {
    const d = far(k); if (d < best) { best = d; s = k; }
    if (d <= 0) { let lo = Math.max(from, k - STRIDE), hi = k; for (let i = 0; i < 5; i++) { const mid = (lo + hi) / 2; if (far(mid) <= 0) hi = mid; else lo = mid; } s = lo; break; }
  }
  const p: V3 = [at[0] + way[0] * s, at[1] + way[1] * s, at[2] + way[2] * s]; return { at: p, out: skinAt(hull, a, ...p).out };
}

export interface Blow {
  at: V3; /** Out of the skin. */ out: V3; /** From whoever strikes, unit. */ way: V3;
  /** A blade goes on to the side after it has met something, an arrow does not. */
  sweeps: boolean;
  /** What the rules took, in points. */
  amount: number;
  /** Metres from the eye. */
  far: number;
  /** Under water no dust hangs and nothing burns. */
  wet: boolean;
  worn?: ActorView["worn"];
}
export interface Pool { random(): number; emit(kind: ParticleKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, paints: Paints, scale: number, last: number): void }

/** Metres from the eye past which single hairs and crumbs are finer than a point of the screen. The cloud is seen from any distance. */
export const FINE = 18;
/**
 * Throws what a body of this kind loses. It comes back off the skin and follows the blade: most of it in one ragged fan and a part of it
 * straight up, a few pieces fast and the most of them slow. `some` says how many this device draws. Returns the number of pieces.
 */
export function spray(kind: ActorView["kind"], b: Blow, some: (n: number) => number, pool: Pool): number {
  const { throws } = MATTER[kind], { at, out, way } = b, heavy = clamp(0.8 + b.amount * 0.05, 0.8, 1.25), r = (): number => pool.random() * 2 - 1, small = some(100) < 60 ? 1.2 : 1, plated = kind === "maker" && b.worn?.some((w) => !!w && PLATED.test(w));
  // Off the skin, back toward the blow, a little up. Then along the cut: to the left of whoever strikes, for the right hand draws the blade across.
  const back = unit(out[0] * 0.6 - way[0] * 0.55, out[1] * 0.4 - way[1] * 0.3 + 0.22, out[2] * 0.6 - way[2] * 0.55), left = b.sweeps ? unit(way[2], 0, -way[0], [0, 0, 0]) : ([0, 0, 0] as V3), tilt = r() * 0.3; let sent = 0;
  for (const t of plated ? [...throws, STEEL] : throws) {
    const cloud = t.kind === "dust", hot = t.kind === "spark" || t.kind === "mote", as: ParticleKind = b.wet && (cloud || hot) ? "bubble" : t.kind;
    if (b.far > FINE && !cloud && !hot) continue;
    const wide = Math.min(3, 1 + Math.max(0, b.far - 6) / 14) * (cloud ? 1 : small);
    for (let i = some(t.n * heavy); i > 0; i--) {
      const along = pool.random() < 0.68 ? 0.85 : -0.15, up = along > 0 ? tilt : 0.55, x = back[0] + left[0] * along + r() * t.wide, y = back[1] + up + r() * t.wide * 0.8, z = back[2] + left[2] * along + r() * t.wide;
      // Nothing flies into the body it came from.
      const into = Math.min(0, x * out[0] + y * out[1] + z * out[2] - 0.12), d = unit(x - out[0] * into, y - out[1] * into, z - out[2] * into, out), q = pool.random(), v = (t.speed[0] + (t.speed[1] - t.speed[0]) * q * q) * heavy;
      pool.emit(as, at[0] + out[0] * 0.03 + r() * 0.045, at[1] + out[1] * 0.03 + r() * 0.045, at[2] + out[2] * 0.03 + r() * 0.045, d[0] * v, d[1] * v, d[2] * v, as === t.kind ? t.paints : FOAM, t.scale * wide, t.last); sent++;
    }
  }
  return sent;
}
