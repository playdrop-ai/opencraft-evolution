/**
 * Hair, horn and wet skin of the real look, seen from close by. All of it lies on the tile of close detail (`pelt.ts`) or on numbers of the skin itself, so it goes where the skin goes, and all of
 * it fades to its own mean where it gets finer than the picture. These are parts of the pixel stage: they are called inside a `Fn`, and slopes over the screen are handed in, for none may be asked
 * for inside a branch.
 */
import * as TSL from "three/tsl";
import type { N } from "../../render/types";
import { HAIRS, MEAN } from "./pelt";

const { clamp, dot, float, floor, If, max, mix, sign, sin, smoothstep, vec2, vec3 } = TSL as unknown as Record<string, N>;

/** Place on the tile, how it runs over the screen, and which way on the skin each of its two numbers grows, for each metre. */
export interface Laid { at: N; dx: N; dy: N; u: N; v: N }
/** The tufts: the same tile read this much larger. A quarter, for that closes round every limb: see `closed` in `anatomy.ts`. */
const TUFT = 0.25;
/** Steepest slant of the hair against the tile that is followed, as sideways by onward. */
const SLANT = 1.25;
/** How far aside the slope of a hair is measured, in tiles: about half its width. */
const ASIDE = 0.45 / HAIRS;

/** Falls from 1 at `a` to 0 at `b`. The shading language knows no smooth step that runs downhill. */
export const falling = (a: number, b: number, x: N): N => smoothstep(a, b, x).oneMinus() as N;
/** Tilts a normal at most as far as `most`, for a tilt that lies in the skin. */
export const held = (tilt: N, most: number): N => tilt.mul(float(most).div(max(tilt.length(), most))) as N;

/**
 * Hair along `way`. On the tile it runs along v, and the tile runs along the limb, which is not quite how hair lies. So the tile is slanted in steps, each a picture that still closes round the limb, and
 * between two steps one goes over into the other. Single hairs show close by, tufts from further off; each is at home on the skin and only fades, so nothing grows or swims as one walks.
 * Hands back how high the hair stands (its mean is MEAN), its own tone about 0, and the tilt of the surface across it.
 */
export function combed(pelt: N, laid: Laid, way: N): { high: N; tone: N; tilt: N } {
  const { at, dx, dy, u, v } = laid, du = dot(u, way).toVar() as N, dv = dot(v, way).toVar() as N;
  const slant = clamp(du.mul(dv).negate().div(dv.mul(dv).add(1e-3)), -SLANT, SLANT).mul(2).toVar() as N, first = floor(slant.add(0.5)).toVar() as N, off = slant.sub(first).toVar() as N, share = smoothstep(0.3, 0.5, off.abs()).mul(0.5).toVar() as N;
  const tap = (step: N): N => {
    const k = step.mul(0.5).toVar() as N, c = vec2(at.x.add(at.y.mul(k)), at.y).toVar() as N, gx = vec2(dx.x.add(dx.y.mul(k)), dx.y).toVar() as N, gy = vec2(dy.x.add(dy.y.mul(k)), dy.y).toVar() as N;
    const far = c.mul(TUFT).add(0.37).toVar() as N, fx = gx.mul(TUFT).toVar() as N, fy = gy.mul(TUFT).toVar() as N, beside = c.add(vec2(ASIDE, 0)).toVar() as N, farBeside = far.add(vec2(ASIDE, 0)).toVar() as N;
    const hair = pelt.sample(c).grad(gx, gy).toVar() as N, tuft = pelt.sample(far).grad(fx, fy).toVar() as N, hair1 = pelt.sample(beside).grad(gx, gy).x as N, tuft1 = pelt.sample(farBeside).grad(fx, fy).x as N, lift = tuft.x.mul(1.2).add(1 - 1.2 * MEAN).toVar() as N;
    return vec3(hair.x.mul(lift), hair.w.sub(0.5).add(tuft.w.sub(0.5).mul(0.8)), hair1.sub(hair.x).mul(lift).mul(0.9).add(tuft1.sub(tuft.x).mul(1.1)));
  };
  const all = tap(first).toVar() as N;
  If(share.greaterThan(0.001), () => { all.assign(mix(all, tap(first.add(sign(off))), share)); });
  // Where a limb is cut straight across, as on a chest from the front, the tile has nothing to say across the hair. There the coat is plain.
  const across = u.add(v.mul(slant.mul(0.5))).toVar() as N, wide = across.length().toVar() as N, sound = smoothstep(2, 5, wide).toVar() as N;
  return { high: mix(float(MEAN), all.x, sound).toVar() as N, tone: all.y.mul(sound).toVar() as N, tilt: across.div(max(wide, 1e-4)).mul(clamp(all.z, -0.34, 0.34).mul(sound).negate()).toVar() as N };
}

/**
 * Sun that a coat throws at the eye. A hair is a thin rod: it shines all along a cone about itself, not in one spot, so the light lies across the hair as a band. The body under it says where on the
 * animal that is, and hair by hair the band breaks up. `lean`: how the tip of this hair stands. This is a broad sheen; nothing in it is sharp enough to sparkle.
 */
export function gleam(g: { way: N; normal: N; face: N; eye: N; sun: N; lean: N }): N {
  const half = g.eye.add(g.sun).toVar() as N, h = half.div(max(half.length(), 1e-3)).toVar() as N, rod = g.way.add(g.face.mul(g.lean.add(0.16))).normalize() as N, t = dot(rod, h).toVar() as N;
  const cone = t.mul(t).oneMinus().max(0).pow(11) as N, body = dot(g.normal, h).max(0).pow(7) as N;
  return cone.mul(body).mul(smoothstep(-0.05, 0.4, dot(g.face, g.sun))) as N;
}
/** The loose hair on the outline when the sun stands behind the animal. */
export const fringe = (face: N, eye: N, sun: N): N => dot(face, eye).abs().oneMinus().clamp(0, 1).pow(4).mul(smoothstep(0.1, 0.95, dot(eye, sun).negate())) as N;

/** Small round bumps of bare skin, from the blue of the tile: how high, and the tilt they give. */
export function pebbles(pelt: N, laid: Laid): { high: N; tilt: N } {
  const at = laid.at.toVar() as N, dx = laid.dx.toVar() as N, dy = laid.dy.toVar() as N, right = at.add(vec2(0.008, 0)).toVar() as N, up = at.add(vec2(0, 0.008)).toVar() as N;
  const high = pelt.sample(at).grad(dx, dy).z.toVar() as N, a = pelt.sample(right).grad(dx, dy).z.sub(high) as N, b = pelt.sample(up).grad(dx, dy).z.sub(high) as N, turn = laid.u.div(max(laid.u.length(), 1e-4)).mul(a).add(laid.v.div(max(laid.v.length(), 1e-4)).mul(b)) as N;
  return { high, tilt: held(turn.mul(-1.5), 0.3).toVar() as N };
}

/**
 * Rings across a horn or a hoof, `per` for each unit of `at`, a little uneven as years are. `rise`: which way `at` grows on the skin. They go before they get finer than two points of the screen.
 * How high the surface stands, -1 to 1, and its tilt.
 */
export function rings(at: N, dx: N, dy: N, rise: N, per: number, deep: N): { high: N; tilt: N } {
  const phase = at.mul(per * Math.PI * 2).toVar() as N, turn = phase.add(sin(phase.mul(0.31)).mul(1.3)).toVar() as N, seen = falling(0.9, 2.4, max(dx.abs(), dy.abs()).mul(per * Math.PI * 2)).mul(deep).toVar() as N;
  return { high: sin(turn).mul(seen).toVar() as N, tilt: rise.div(max(rise.length(), 1e-4)).mul(sin(turn.add(Math.PI / 2)).mul(seen).mul(-0.3)).toVar() as N };
}
