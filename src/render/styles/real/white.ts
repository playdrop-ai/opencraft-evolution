/**
 * What the camera of Real takes for white where a flame lights the picture.
 *
 * A torch gives four times as much red as blue. An eye beside it takes a good part of that gold for white, so wool looks like wool and a face like a face. One white for
 * the whole picture cannot do that: it turns everything blue that no flame reaches. So each place is asked for itself, by two signs. The soft copy of the picture tells
 * whether the light around it is that of a flame: as gold as the known light of a torch, and brighter than what lies over all things anyway. The place itself has to be
 * gold as well. What is grey or blue there has its light from elsewhere, or shines by itself, and stays as it is: rock in the dark, a glowing spring, a moonlit path.
 */
import { BLOCK } from "../../../content/blocks";
import { stopsOf } from "./film";
import { lampAt } from "./occupancy";
import { dot, exp2, float, log2, luminance, max, min, mix, pow, smoothstep, vec3, type N } from "./tsl";

/** Light of a torch, the palest of all flames in the game, with its red at 1. Lanterns, camp fires, crystals and lava are more golden, and keep what they have beyond it. */
export const FLAME: readonly [number, number, number] = (() => { const { r, g, b } = lampAt(0, 0, 0, BLOCK.torch); return [1, g / r, b / r]; })();
/** Share of that gold, in stops, that is taken for white: all around under the ground, and by night in the open, where the moon is there to compare. */
export const FORGIVEN = 0.5, OUTSIDE = 0.6;
/** What is left under the ground of the light of any place, whatever its white: as much as the one white for the whole picture left of grey, so the exposure stays where it was. */
export const EVEN = 0.973;
/** Light that reaches every place inside the ground, with none to follow and with some: `restLight` in light.ts. */
const REST = [0.058, 0.024] as const;
/** Radiance of the surroundings against that light from which on something else must shine there. Brown things without a lamp are as gold as grey ones beside it, but dark. */
const LIT = [0.08, 0.3] as const;
/** How gold the surroundings are, 1 being a white wall in the light of a torch, and how gold a place itself. The second range is so wide that no two colours change places. */
const AROUND = [0.3, 0.9] as const, ITSELF = [0, 0.9] as const;
/** Fire itself is not lit by fire. It is told by being brighter than paper, in stops, and deeper in colour than what it shines on. */
const BRIGHT = [0, 1.3] as const, DEEP = [1.2, 1.9] as const;

const STOPS = FLAME.map((v) => Math.log2(v)), LONG = STOPS[1] ** 2 + STOPS[2] ** 2;
const LUMA = [0.2126, 0.7152, 0.0722], SEEN = FLAME.map((v, i) => v * LUMA[i]), LEVEL = SEEN[0] + SEEN[1] + SEEN[2];

/** How far a colour lies from grey toward the light of a torch: 0 grey, 1 as gold as that, below 0 for all that is cooler than grey. */
export const goldOf = (c: N): N => { const l = log2(max(c, vec3(1e-6))).toVar(); return l.y.sub(l.x).mul(STOPS[1] / LONG).add(l.z.sub(l.x).mul(STOPS[2] / LONG)); };

/**
 * A torch raises red over green AND green over blue. Measure both in stops
 * relative to the torch spectrum. Their common share is evidence of amber
 * light. A red wall can raise red just as far, but it reflects blue and green
 * in almost equal amounts. Balancing that as fire erases its colour bounce.
 * Use this for the surroundings only. An object's own paint still contributes
 * smoothly along the full gold axis above.
 */
function amberLight(light: N): N {
  const c = log2(max(light, vec3(1e-6))).toVar();
  return min(c.x.sub(c.y).mul(-1 / STOPS[1]), c.y.sub(c.z).mul(1 / (STOPS[1] - STOPS[2])));
}

/** Light that falls on every place with no lamp near, from the depth of a cave to open ground. `followed`: whether light is followed through the world. */
export const lightOfAll = (followed: N, ground: N, outside: N): N => { const rest = mix(float(REST[0]), float(REST[1]), followed).toVar(); return rest.mul(pow(max(luminance(ground), 1e-3).div(rest), outside)); };
/** How far flames may set the white here, 0 to 1. Under an open sky only once it is dark: the gold of a low sun is that of the hour, and `sky.white` has its say about it. */
export const flamesRule = (night: N, outside: N): N => mix(float(1), smoothstep(0.35, 1, night).mul(OUTSIDE), outside);

/**
 * What to multiply a place with. A white wall in the light of a torch stays as bright as it is, so nothing is taken from the exposure.
 *
 * `own` and `light` are the colours of the place and of its surroundings in light of the land, `exposed` the exposure in stops, `all` from `lightOfAll`, `rule` from `flamesRule`.
 */
export function flameWhite(own: N, light: N, exposed: N, all: N, rule: N): N {
  const gold = goldOf(own).toVar(), lit = smoothstep(AROUND[0], AROUND[1], amberLight(light)).mul(smoothstep(all.mul(LIT[0]), all.mul(LIT[1]), luminance(light)));
  const burns = smoothstep(BRIGHT[0], BRIGHT[1], stopsOf(own).add(exposed)).mul(smoothstep(DEEP[0], DEEP[1], gold));
  const share = lit.mul(smoothstep(ITSELF[0], ITSELF[1], gold)).mul(burns.oneMinus()).mul(rule).mul(FORGIVEN).toVar();
  const gain = exp2(vec3(0, -STOPS[1], -STOPS[2]).mul(share)).toVar();
  return gain.mul(float(LEVEL).div(dot(gain, vec3(SEEN[0], SEEN[1], SEEN[2]))));
}
