/**
 * The leading light of a cave. Crystals and lava are no lamps: their light comes to a wall with all other soft light, from wall to wall, and what is soft alone shows no relief.
 * But mostly it comes from one side. The rays of a face know from where (`relight.ts`), so that part of it can be told from the rest: it falls on each slope of the rock at its own angle,
 * and ledges, joints and the hollow under a pick keep it off what lies behind them.
 *
 * Nothing is added. The part is taken out of the soft light first, and a level face that nothing shades has the same light as before, to the last digit. There is one direction for all
 * three colours and one measure, so no hue can shift. It throws no gleam: a mean direction is no flame, and one would see a light where none is.
 *
 * What a face keeps is the mean direction of its light, each ray by its brightness. That mean is the shorter the more the light is spread, which tells the share of it that leads: light
 * that comes evenly from all sides has none, and where two lights cancel each other it fades out by itself.
 */
import { Fn, If, clamp, dot, exp2, float, log2, luminance, max, min, normalize, property, select, sign, smoothstep, sqrt, uint, uvec4, vec3, vec4, type N } from "./tsl";

/** What the ground hands to the light beside `cell`: the way to the leading light, what it brings to a surface that faces it, and the place where the light was asked (1 in the fourth number where it was). */
export const led = { dir: property("vec3", "realLeadDir") as N, light: property("vec3", "realLeadLight") as N, spot: property("vec4", "realLeadSpot") as N };

/** Who knows about light: `BounceVolume`. `share`: how far it is there yet, 0 to 1. `look`: the side of a block, as faces are numbered. */
export interface Leads { readonly share: N; spot(world: N, face: N): N; lead(spot: N, look: N): { dir: N; light: N } }

/** How far the way in which soft light is asked for leans from the slope back to the face. */
export const LEAN = 0.35;
/** Sky in the flood fill from which on nothing leads any more, and up to which all does: by day and in the open everything stays as it is. */
const DAY = [0.12, 0.34] as const;
/** Metres from the eye between which it fades out, before the nets of the ground change to those without relief. */
const ENDS = [13, 20] as const;
/** Light that comes in flat is many times stronger on a slope that faces it. It is taken to be no more than so many times as strong. */
const MOST = 3.5;
/** How steep it must come in, as the sine of its height over the face: nothing of what is lower, all of what is higher. */
const FLAT = [0.04, 0.2] as const;
/** The mean height of light that comes evenly from all sides, by what it gives to a face. */
export const EVEN = 2 / 3;

/** A mean direction in the frame of its face (right, ahead, out of it), and how bright the light is, in one word: a byte each, the brightness by its logarithm. Without light it is 0. */
export function keepMean(m: N, bright: N): N {
  const q = uvec4(clamp(vec4(m.xy.mul(127).add(127.5), m.z.mul(255).add(0.5), log2(max(bright, 1e-9)).add(14).mul(8.2).add(1.5)), 0, 255)).toVar();
  return select(bright.greaterThan(2 ** -14), q.x.bitOr(q.y.shiftLeft(uint(8))).bitOr(q.z.shiftLeft(uint(16))).bitOr(q.w.shiftLeft(uint(24))), uint(0));
}
export function readMean(word: N): { mean: N; bright: N } {
  const byte = (n: number): N => float(word.shiftRight(uint(n)).bitAnd(uint(255))), b = byte(24).toVar();
  return { mean: vec3(byte(0).sub(127).div(127), byte(8).sub(127).div(127), byte(16).div(255)), bright: select(b.greaterThan(0), exp2(b.sub(1).div(8.2).sub(14)), float(0)) };
}
/**
 * The mean of four such words at once, each by its brightness and a weight of its own. Bytes are mixed as they are, and only the outcome is turned into a direction. What all four have in common in
 * their brightness falls out of a mean, so it is never worked out. A trace of even light, far below any other, stands in where nothing else is.
 */
export function meanOf(words: N, weights: N): N {
  const byte = (n: number): N => vec4(words.shiftRight(uvec4(n)).bitAnd(uvec4(255))), b = vec4(words.shiftRight(uvec4(24))).toVar(), w = weights.mul(min(b, 1)).mul(exp2(b.div(8.2))).toVar(), trace = 1e-15;
  const sum = vec3(dot(byte(0), w), dot(byte(8), w), dot(byte(16), w)).add(vec3(127, 127, EVEN * 255).mul(trace)).div(dot(w, vec4(1)).add(trace)).toVar();
  return vec3(sum.xy.sub(127).div(127), sum.z.div(255));
}

/** Even light and light from one direction that together have this mean: the direction, in the same frame, and the share of the second. */
export const leading: N = Fn(([m]: N[]) => {
  const b = m.z.sub(EVEN).toVar(), share = clamp(b.mul(1.2).add(sqrt(b.mul(b).mul(9).add(dot(m.xy, m.xy).mul(5))).mul(0.6)), 1e-3, 1).toVar(), up = b.div(share).add(EVEN).toVar();
  return vec4(normalize(vec3(m.xy.div(share), clamp(up, 0.05, 1))), share.mul(smoothstep(FLAT[0], FLAT[1], up)));
}).setLayout({ name: "leadingLight", type: "vec4", inputs: [{ name: "m", type: "vec3" }] });
/** What the share of a light brings to a surface that faces it. `up`: how steeply it comes in on the face that all of it was counted on. */
export const squarely = (light: N, share: N, up: N): N => light.mul(share).div(max(up, 1 / MOST));

/** Finds the leading light of a place on the ground, for `lit` and for the relief. Returns the way to it and its strength. `sky`: 0 to 1. */
export function findLead(by: Leads, world: N, face: N, look: N, sky: N, dist: N): N {
  led.dir.assign(vec3(0, 1, 0)); led.light.assign(vec3(0)); led.spot.assign(vec4(0));
  const much = smoothstep(DAY[1], DAY[0], sky).mul(smoothstep(ENDS[1], ENDS[0], dist)).mul(by.share).toVar();
  If(much.greaterThan(0), () => {
    const spot = by.spot(world, face).toVar(), { dir, light } = by.lead(spot, look); led.spot.assign(vec4(spot, 1)); led.dir.assign(dir); led.light.assign(light.mul(much));
  });
  return vec4(led.dir, max(led.light.x, max(led.light.y, led.light.z)));
}

/**
 * Soft light on a slope once its leading part comes from where it does. `soft`: all of it, as `gather` tells it. `kept`: what the relief leaves of the leading part.
 * `gather` mixes the light of three sides, and the leading light has its part in each of them: that much is taken out, never more than there is, by one measure for all colours.
 *
 * Where light runs along a wall, a slope that faces it stands in the way of the light for the ground behind. In a row of ridges it gets what falls on the level ground under itself and under
 * the slope that lies in its shade, twice its own at the most. The pictures lean more than their heights can shade, and without that bound they would make light of their own.
 */
export function lit(soft: N, n: N, face: N, kept: N, { dir, light }: { dir: N; light: N } = led): N {
  const way = normalize(n.add(face.mul(LEAN))).toVar(), had = dot(way.mul(way), max(dir.mul(sign(way)), 0)).toVar(), there = soft.add(1e-7).div(light.mul(had).add(1e-7)).toVar();
  const falls = max(min(dot(n, dir), dot(n, face).mul(dot(face, dir)).mul(2)), 0);
  return soft.add(light.mul(min(min(there.x, min(there.y, there.z)), 1)).mul(falls.mul(kept).sub(had)));
}
