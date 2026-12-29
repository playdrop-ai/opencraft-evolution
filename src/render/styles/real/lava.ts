/**
 * Lava: slabs of cooled crust that ride on the melt as whole pieces, and the melt itself, seen deep in the cracks between them. The slabs drift together and
 * nothing on them slides, so they have weight. Where it is hot below, and that stays where it is in the world, cracks gape as a slab comes over it and close
 * again behind. On the sides the skin is drawn out into long strands that sink. Uses the same noise tile as the water.
 */
import type { Texture } from "three/webgpu";
import { burning, soot } from "./flame";
import { If, Loop, abs, cameraPosition, clamp, dot, exp, float, floor, fract, hash33, int, ivec3, length, log2, max, min, mix, normalize, select, sin, smoothstep, texture, vec2, vec3, vec4, type N } from "./tsl";

/** Slabs a metre, how fast they drift east and south, and how fast the strands of a fall sink, in metres a second. Lava is as heavy as stone and thick as honey. */
const SLABS = 1.08, DRIFT = [0.034, -0.051] as const, SINKS = 0.3;
/** How deep the melt lies under the top of the crust, in metres. */
const DEEP = 0.053;
/** What a pixel is wide, one metre off: seventy degrees over a thousand lines. */
const PIXEL = 0.0014;

/** The slab at a place: xy the way to its nearest border, z how far that is, w a number of its own. Two walks: first whose slab it is, then the borders with all around. */
export function slab(q: N): N {
  const p = floor(q).toVar(), f = fract(q).toVar(), least = float(9).toVar(), own = vec2(0).toVar(), home = vec2(0).toVar(), out = vec4(0, 1, 9, 0).toVar();
  const seed = (cell: N): N => hash33(ivec3(p.add(cell), 43));
  Loop({ start: int(-1), end: int(2), name: "row" }, { start: int(-1), end: int(2), name: "col" }, ({ row, col }: { row: N; col: N }) => {
    const cell = vec2(float(col), float(row)).toVar(), r = seed(cell).toVar(), to = cell.add(r.xy.mul(0.8).add(0.1)).sub(f).toVar(), d = dot(to, to).toVar();
    If(d.lessThan(least), () => { least.assign(d); own.assign(to); home.assign(cell); out.w.assign(r.z); });
  });
  // Two slabs can touch across a whole cell between them, so this walk goes two cells out.
  Loop({ start: int(-2), end: int(3), name: "row2" }, { start: int(-2), end: int(3), name: "col2" },({ row2, col2 }: { row2: N; col2: N }) => {
    const cell = home.add(vec2(float(col2), float(row2))).toVar(), to = cell.add(seed(cell).xy.mul(0.8).add(0.1)).sub(f).toVar(), apart = to.sub(own).toVar();
    If(dot(apart, apart).greaterThan(1e-4), () => { const way = normalize(apart).toVar(), d = dot(own.add(to).mul(0.5), way).toVar(); If(d.lessThan(out.z), () => { out.xyz.assign(vec3(way, d)); }); });
  });
  return out;
}

/**
 * `world`: the place, `top`: on the level surface and not on a side. What may be told besides: `eye`, and `shore`, 1 where the melt meets rock and has gone
 * cold, going to 0 away from it.
 */
export function lava(noise: Texture, world: N, top: N, time: N, more: { eye?: N; shore?: N } = {}): N {
  const eye: N = more.eye ?? cameraPosition, to = world.sub(eye).toVar(), far = max(length(to), 0.05).toVar(), look = to.div(far).toVar();
  // Width of a pixel on the surface. Slopes from pixel to pixel cannot be asked for in here, so it is worked out from how far off and how flat one looks.
  const pixel = far.mul(PIXEL).div(select(top, max(abs(look.y), 0.08).sqrt(), float(0.7))).toVar();
  const field = (p: N, tiles: number): N => texture(noise, p.mul(tiles)).level(max(log2(pixel.mul(tiles * 256)), 0));
  // The skin has its own places, and all that is drawn on it moves with them. A fall is one skin through all its blocks, long drawn.
  const skin = select(top, world.xz.sub(vec2(DRIFT[0], DRIFT[1]).mul(time)), vec2(world.x.add(world.z).mul(1.5), world.y.add(time.mul(SINKS)).mul(0.36))).toVar();
  const ground = select(top, world.xz, vec2(world.x.add(world.z), world.y.mul(0.2)).add(37)).toVar(), below = field(ground, 0.037).toVar(), rough = field(skin, 0.31).toVar(), grit = field(skin, 1.7).toVar();
  const shore = (more.shore ?? float(0)) as N, hot = smoothstep(0.32, 0.73, below.r.mul(0.7).add(below.a.mul(0.3)).add(sin(time.mul(0.11).add(below.g.mul(9))).mul(0.05)).add(select(top, float(0), float(0.12)))).mul(0.62).add(0.38).mul(shore.oneMinus()).toVar();
  const s = slab(skin.mul(SLABS).add(rough.ra.sub(0.5).mul(0.42)).add(grit.ra.sub(0.5).mul(0.035))).toVar(), way = s.xy, metres = float(1 / SLABS);
  // Half the width of a crack in metres. It breathes, each slab in its own time.
  const span = mix(float(0.018), float(0.082), hot.mul(hot)).mul(shore.mul(-0.8).add(1)).toVar();
  const wide = span.mul(sin(time.mul(0.37).add(s.w.mul(40))).mul(0.16).add(1)).mul(rough.b.mul(0.9).add(0.55)).toVar(), d = s.z.mul(metres).toVar();
  // The line of sight goes on down into a crack: across it by so much, until it meets the melt or the other wall.
  const slide = select(top, dot(look.xz, way).div(max(look.y.negate(), 0.22)).mul(DEEP), float(0)).toVar(), sunk = abs(d.sub(slide)).toVar();
  // A crack finer than a pixel gives its share of light and no more, or far lava would be all sparks.
  const soft = max(pixel, 0.006).toVar(), opened = clamp(wide.sub(d).div(soft).add(0.5), 0, 1).mul(min(wide.mul(2).div(soft), 1)).toVar(), wall = smoothstep(wide.mul(0.75), wide.mul(1.5).add(0.012), sunk).mul(select(top, float(1), float(0))).toVar();

  // The melt: brightest where it is torn open, with a skin that forms on it at once and is pulled into threads.
  const flow = field(skin.add(vec2(DRIFT[1], DRIFT[0]).mul(time.mul(0.9))).add(rough.ar.mul(0.3)), 0.83).toVar(), threads = smoothstep(0.09, 0.015, abs(flow.r.sub(flow.a.mul(0.35)).sub(0.33))).mul(hot).toVar();
  const heat = mix(float(0.71), float(1.05), hot).add(flow.g.sub(0.5).mul(0.24)).sub(threads.mul(0.34)).sub(wall.mul(0.235)).add(smoothstep(wide, 0, d).mul(0.08)).toVar(), melt = soot(heat).mul(2.55).toVar();

  // The crust: dull rock, folded like cloth where it was pushed together, broken at its edges, with ash in the folds.
  const inner = max(d.sub(wide), 0).toVar(), lean = s.w.mul(6.2832).toVar(), push = vec2(sin(lean), sin(lean.add(1.5708))).toVar(), fold = dot(skin, push).mul(21).add(rough.r.mul(17)).add(rough.g.mul(5)).toVar(), calm = smoothstep(0.075, 0.02, pixel).toVar();
  const ropes = sin(fold).mul(smoothstep(0.42, 0.62, rough.a)).mul(calm).mul(select(top, float(1), float(0.4))).toVar(), edge = exp(inner.mul(-13)).toVar(), tilt = push.mul(sin(fold.add(1.5708))).mul(ropes.abs().mul(0.5)).add(way.mul(edge).mul(0.95)).add(grit.ra.sub(0.5).mul(0.9).mul(calm)).add(push.yx.mul(s.w.sub(0.5)).mul(0.24)).toVar();
  const n = normalize(vec3(tilt.x, 1, tilt.y)).toVar(), rock = mix(vec3(0.021, 0.0185, 0.019), vec3(0.075, 0.066, 0.062), smoothstep(0.35, 0.8, grit.b.mul(0.6).add(rough.g.mul(0.4))).mul(ropes.mul(0.3).add(0.7))).toVar();
  // By day it lies in the light of the sky. How much there is of that shows in what the camera is set to, the same number that fire goes by.
  const day = max(burning.sub(1.5), 0).mul(2.4), sky = dot(n, vec3(0.36, 0.8, 0.48)).max(0).mul(0.75).add(0.25).mul(edge.mul(-0.35).add(1)).toVar();
  // The glow of a crack falls on the slopes that look toward it, and close to it the rock itself is still red.
  const facing = max(dot(tilt, way).mul(0.7).add(0.42), 0), glow = exp(inner.div(wide.mul(1.7).add(0.03)).negate()).mul(min(wide.mul(26), 1)).toVar();
  const ember = vec3(1, 0.11, 0.004).mul(glow.mul(glow)).mul(0.42).mul(grit.g.mul(0.8).add(0.4)).add(vec3(1, 0.27, 0.03).mul(glow).mul(facing).mul(rock).mul(5.5)).toVar();
  // Fine splits in the crust that only just show red.
  const split = smoothstep(0.035, 0.006, abs(rough.a.sub(grit.r.mul(0.16)).sub(0.42))).mul(calm).mul(hot.mul(0.8).add(0.08)).mul(glow.mul(0.8).add(0.2)).toVar(); ember.addAssign(vec3(1, 0.13, 0.006).mul(split).mul(0.3));
  const crust = ember.mul(burning).add(rock.mul(day).mul(sky)).add(rock.mul(0.03)).toVar();
  const near = mix(crust, melt.mul(burning), opened).toVar();
  // So far off that whole slabs are smaller than a pixel there is only what they come to together.
  const footprint = pixel.mul(SLABS).toVar();
  // Average the hot and cold patches too, or their variation at grazing angles flashes on the horizon.
  const heatAtRange = mix(hot, shore.oneMinus().mul(0.64), smoothstep(0.06, 0.35, footprint).mul(0.8)).toVar();
  const share = mix(float(0.018), float(0.082), heatAtRange.mul(heatAtRange)).mul(shore.mul(-0.8).add(1)).mul(3.96 * SLABS);
  const all = rock.mul(day).mul(0.8).mul(share.oneMinus()).add(soot(mix(float(0.66), float(1), heatAtRange)).mul(2.55).mul(share).mul(burning));
  return mix(near, all, smoothstep(0.06, 0.22, footprint));
}
