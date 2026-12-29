/**
 * Real look: the skin of what one eats, for `wear.ts`. A peel is streaked from pole to pole, has pale pores and is waxed, but no mirror. A crust is blistered, floured, and torn
 * open where the baker cut it, down to a crumb full of holes. A root is dry, ringed, and keeps the soil in its rings. The mesh brings the large forms along
 * (`items/grown.ts`), and here is what is finer than its corners. All of it is laid out in the rest pose, in metres, and each grain fades by its own size on the screen.
 */
import * as TSL from "three/tsl";
import type { N } from "../../render/types";
import { hash33 } from "../../render/styles/real/tsl";
import { FOOD, SCORES, TORN } from "../items/grown";
import { drawable, grain, line, lineRise } from "./grain";

const { dot, float, floor, fract, If, int, max, mix, smoothstep, sqrt, step, vec2, vec3 } = TSL as unknown as Record<string, N>;

/** The variables of `wear`. `color`, `rough` and `slope` are read and then written. */
export interface Eaten { at: N; dx: N; dy: N; color: N; rough: N; slope: N }

/** `food`: one of `FOOD`. */
export function eaten(food: N, h: Eaten): void {
  If(food.equal(int(FOOD.fruit)), () => { fruit(h); }).ElseIf(food.equal(int(FOOD.crust)), () => { crust(h); }).Else(() => { root(h); });
}

/** Linear paint. Nothing that is red here is without some green and blue: a noon sun would make a lamp of it. The first two are those of `ripened`, by which a corner says how ripe it is. */
const UNRIPE = [0.503, 0.392, 0.107], RIPE = [0.301, 0.041, 0.031], DEEP = [0.148, 0.014, 0.016], CORK = [0.27, 0.165, 0.062], PORE = [0.6, 0.47, 0.27];
const colour = (c: readonly number[]): N => vec3(c[0], c[1], c[2]) as N;
/** Green for each part of red, in what is unripe and in what is ripe. */
const LEAN = [UNRIPE[1] / UNRIPE[0], RIPE[1] / RIPE[0]] as const;

function fruit({ at, dx, dy, color, rough, slope }: Eaten): void {
  // Its core is the axis. What runs from pole to pole comes together there, and is finer than the picture before it does.
  const out = at.xz.length().max(0.005).toVar() as N, way = at.xz.div(out).toVar() as N, point = max(dx.length(), dy.length()).toVar() as N, DENT = 118, THREAD = 30;
  const broad = grain(at.mul(34).add(7.3)).mul(drawable(dx, dy, vec3(34))).toVar() as N, dent = grain(at.mul(DENT).add(2.9)).toVar() as N, seeDent = drawable(dx, dy, vec3(DENT)).toVar() as N;
  const stripe = grain(vec3(way.x.mul(8), at.y.mul(11), way.y.mul(8)).add(5.7)).x.mul(drawable(dx, dy, vec3(float(8).div(out), 11, float(8).div(out)))).toVar() as N, thread = grain(vec3(way.x.mul(THREAD), at.y.mul(19), way.y.mul(THREAD)).add(1.3)).x.mul(drawable(dx, dy, vec3(float(THREAD).div(out), 19, float(THREAD).div(out)))).toVar() as N;

  const ripe = color.y.div(color.x.max(0.01)).sub(LEAN[1]).div(LEAN[0] - LEAN[1]).oneMinus().clamp(0, 1).toVar() as N, streak = stripe.mul(0.5).add(thread.mul(0.45)).toVar() as N;
  const blush = smoothstep(0.2, 0.78, ripe.add(streak.mul(0.6)).add(broad.x.mul(0.15))).toVar() as N, deep = blush.mul(smoothstep(0, 0.6, streak.add(ripe).sub(0.72))).mul(0.62) as N;
  const peel = mix(mix(colour(UNRIPE), colour(RIPE), blush), colour(DEEP), deep).mul(streak.mul(0.2).add(broad.x.mul(0.12)).add(1)) as N;

  // Pores, each a pale spot of about a millimetre. One that is smaller than a point of the screen is drawn as large as one and as much weaker.
  const CELL = 0.0062, s = at.div(CELL).toVar() as N, luck = hash33(floor(s).add(4096)).toVar() as N, wide = fract(luck.x.mul(17.3)).mul(0.0006).add(0.0007).toVar() as N, shown = max(wide, point.mul(0.75)).toVar() as N, share = wide.div(shown).toVar() as N;
  const pore = smoothstep(0.45, 1, fract(s).sub(luck.mul(0.6).add(0.2)).length().mul(CELL).div(shown)).oneMinus().mul(share.mul(share)).toVar() as N;

  // Cork creeps out of the hollow of the stalk in rays, and what is left of the flower is dry.
  const edge = at.xz.length().add(thread.mul(0.004)).add(stripe.mul(0.005)).toVar() as N, dry = max(smoothstep(0.012, 0.03, edge).oneMinus().mul(step(0.06, at.y)).mul(0.8), smoothstep(0.009, 0.021, edge).oneMinus().mul(step(at.y, 0.04))).toVar() as N;
  color.assign(mix(mix(peel, colour(PORE), pore.mul(0.55)), colour(CORK).mul(thread.mul(0.5).add(1)), dry));

  // The skin lies over its flesh in shallow dimples, so a light on it has a rim that is not quite round. A noise is 0 along lines, which are the soft ridges between them.
  const rise = dent.yzw.mul(dent.x.div(sqrt(dent.x.mul(dent.x).add(0.02)))).mul(seeDent.mul(-0.042)).add(broad.yzw.mul(0.028)).toVar() as N; slope.addAssign(vec2(dot(rise, dx), dot(rise, dy)));
  // Wax, rubbed by hands, and dull below, where it is not. As clear as it was, all of its underside was a white rim: the sky, seen at a flat angle.
  const under = smoothstep(0.01, 0.048, at.y).oneMinus() as N;
  rough.assign(float(0.43).add(broad.x.mul(0.06)).add(dent.x.mul(seeDent).mul(0.05)).add(pore.mul(0.14)).add(under.mul(0.2)).add(dry.mul(0.34)).clamp(0.36, 0.92));
}

const CREAM = [0.62, 0.47, 0.275], TOAST = [0.36, 0.195, 0.068], SCORCH = [0.115, 0.046, 0.017], FLOUR = [0.6, 0.535, 0.43];
function crust({ at, dx, dy, color, rough, slope }: Eaten): void {
  // `p`: across the cuts, up, and along them. The same sum as `scored` in items/grown.ts, for each point of the screen.
  const { cos, sin, apart, shift, long, wide } = SCORES, laid = (v: N): N => vec3(v.x.mul(cos).sub(v.z.mul(sin)), v.y, v.x.mul(sin).add(v.z.mul(cos))).toVar() as N, p = laid(at), px = laid(dx), py = laid(dy), point = max(dx.length(), dy.length()).toVar() as N;
  const nth = floor(p.x.div(apart).add(0.5)).clamp(-1, 1).toVar() as N, l = p.z.sub(nth.mul(shift)).div(long).toVar() as N, lens = l.mul(l).oneMinus().max(0).toVar() as N, warp = grain(at.mul(135).add(3.1)).mul(drawable(dx, dy, vec3(135))).toVar() as N;
  const half = sqrt(lens.mul(sqrt(lens))).mul(nth.mul(nth).mul(TORN[2]).add(nth.mul(TORN[1])).add(TORN[0]).mul(wide)).max(1e-4).toVar() as N;
  // A tear has no straight border.
  const aside = p.x.sub(nth.mul(apart)).add(warp.x.mul(0.0013)).toVar() as N, q = aside.div(half).toVar() as N, past = aside.abs().sub(half).toVar() as N, soft = point.mul(0.8).max(0.0005).toVar() as N, on = smoothstep(0.02, 0.12, lens).mul(smoothstep(0.052, 0.064, at.y)).toVar() as N;
  const cut = smoothstep(soft.negate(), soft, past.negate()).mul(on).toVar() as N;

  // The crumb was drawn out across the cut as it opened, and is full of holes. It is deepest and least lit under the lip, and where it comes up again it has been toasted.
  // Light gets down there from crumb to crumb and takes more of its colour each time, blue first. A shade that was only grey let the blue of the sky make olive of it.
  const SHADE = vec3(0.95, 0.8, 0.66), PULL = vec3(120, 120, 290), HOLE = 330, torn = grain(p.mul(PULL).add(6.3)).toVar() as N, seeTorn = drawable(px, py, PULL).toVar() as N, holes = grain(p.mul(HOLE).add(1.7)).toVar() as N, hole = smoothstep(0.06, 0.42, holes.x).mul(drawable(px, py, vec3(HOLE))).toVar() as N;
  const crumb = mix(colour(CREAM), colour(TOAST), smoothstep(-0.1, 1, q.add(torn.x.mul(seeTorn).mul(0.5))).mul(0.62)).mul(torn.x.mul(seeTorn).mul(0.34).add(1)).mul(hole.mul(-0.5).add(1)).mul(mix(SHADE, vec3(1), smoothstep(-1, -0.45, q))) as N;

  const BLISTER = 225, mottle = grain(at.mul(46).add(8.8)).mul(drawable(dx, dy, vec3(46))).toVar() as N, blister = grain(at.mul(BLISTER).add(4.4)).toVar() as N, seeBlister = drawable(dx, dy, vec3(BLISTER)).toVar() as N, bump = smoothstep(0.1, 0.46, blister.x).mul(seeBlister).toVar() as N;
  // Blisters are the first to brown. A lip that stands free burns, and the other border of a cut only browns. Flour lies in drifts, and has been burnt off where the cuts are.
  const lip = smoothstep(0.0006, 0.0056, past).oneMinus().mul(on).mul(mix(float(0.88), float(0.34), step(0, q))).toVar() as N, bare = smoothstep(0.002, 0.009, past).mul(on).add(on.oneMinus()).toVar() as N;
  const dust = smoothstep(0.06, 0.6, mottle.y.mul(0.3).add(warp.x.mul(0.3)).add(blister.x.mul(seeBlister).mul(0.18))).mul(smoothstep(0.02, 0.07, at.y)).mul(bare).mul(0.46).toVar() as N;
  const shell = mix(mix(color.mul(mottle.x.mul(0.3).add(blister.x.mul(seeBlister).mul(0.16)).add(1)).mul(mix(vec3(1), vec3(0.66, 0.54, 0.44), bump.mul(0.7))), colour(SCORCH), lip), colour(FLOUR), dust) as N;
  color.assign(mix(shell, crumb, cut));

  const taut = blister.yzw.mul(seeBlister.mul(0.06)).add(warp.yzw.mul(0.04)).mul(cut.oneMinus()).toVar() as N, open = torn.yzw.mul(vec3(0.41, 0.41, 1)).mul(seeTorn.mul(0.12)).sub(holes.yzw.mul(hole.mul(0.13))).mul(cut).toVar() as N;
  slope.addAssign(vec2(dot(taut, dx).add(dot(open, px)), dot(taut, dy).add(dot(open, py))));
  rough.assign(mix(float(0.62).add(mottle.x.mul(0.08)).sub(bump.mul(0.07)).add(dust.mul(0.6)), float(0.94), cut).clamp(0.48, 0.97));
}

const SOIL = [0.112, 0.056, 0.023], DUST = [0.23, 0.13, 0.062];
function root({ at, dx, dy, color, rough, slope }: Eaten): void {
  const RING = vec3(36, 410, 36), SCAR = vec3(95, 540, 95), FIBRE = vec3(340, 22, 340), PATCH = vec3(52, 38, 52), THIN = 120;
  const ring = grain(at.mul(RING).add(2.7)).toVar() as N, gate = grain(at.mul(PATCH).add(4.1)).mul(drawable(dx, dy, PATCH)).toVar() as N, scar = smoothstep(0.24, 0.52, grain(at.mul(SCAR).add(8.3)).x).mul(drawable(dx, dy, SCAR)).toVar() as N, fibre = grain(at.mul(FIBRE).add(1.9)).toVar() as N;
  // Rings go only part of the way round. Soil stays in them, and as dust on what lies between.
  const seeRing = drawable(dx, dy, RING).toVar() as N, seeFibre = drawable(dx, dy, FIBRE).toVar() as N, thin = line(ring.x, THIN).toVar() as N, there = smoothstep(-0.34, 0.16, gate.x).mul(seeRing).toVar() as N, crease = thin.mul(there).toVar() as N;
  const dust = smoothstep(-0.02, 0.5, gate.y.mul(0.35).add(ring.x.mul(seeRing).mul(0.2))).mul(0.36).toVar() as N;
  const flesh = color.mul(fibre.x.mul(seeFibre).mul(0.09).add(gate.x.mul(0.14)).add(ring.x.mul(seeRing).mul(0.26)).add(1)) as N;
  // Pale dashes across it are where hairs came out.
  color.assign(mix(mix(mix(flesh, color.mul(vec3(1.16, 1.34, 1.6)), scar.mul(0.5)), colour(DUST), dust), colour(SOIL), crease.mul(0.76)));
  const rise = ring.yzw.mul(vec3(0.088, 1, 0.088)).mul(lineRise(ring.x, thin, THIN).mul(there).mul(-0.036)).add(gate.yzw.mul(0.03)).add(fibre.yzw.mul(vec3(1, 0.065, 1)).mul(seeFibre.mul(0.03))).toVar() as N; slope.addAssign(vec2(dot(rise, dx), dot(rise, dy)));
  rough.assign(float(0.6).add(crease.mul(0.22)).add(dust.mul(0.5)).add(fibre.x.mul(seeFibre).mul(0.05)).sub(gate.x.mul(0.05)).clamp(0.46, 0.95));
}
