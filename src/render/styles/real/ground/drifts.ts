/**
 * What makes a meadow more than one green: flowers that stand together in drifts, dry blond places, and the wind that is seen to walk over it.
 *
 * Blades (`meadow.ts`) and the turf under them (`shade.ts`) ask the same functions. Close by a drift is made of single flowers. Where those get too small to be seen they fade, and by the same
 * measure the turf takes on their colour, so a drift stays where it is as one walks up to it, and is still there far beyond the last blade.
 *
 * Only desktops with WebGPU have this. Phones and WebGL 2 keep the meadow they had, down to the last read of a picture.
 */
import * as THREE from "three/webgpu";
import { windAt } from "./foliage";
import { If, abs, float, log2, max, min, mix, select, smoothstep, texture, uniform, vec2, vec3, vec4, type N } from "../tsl";

type Colour = readonly [number, number, number];
/**
 * `petals`, `eye`: linear albedo of a flower and of its middle, `wide`: metres from there to its rim, `tall`: how high it stands, in heights of the grass around it, `thick`: share of the blades that are
 * flowers in the middle of a drift, `far`: colour of a drift from where no flower can be told from the next, `much`: how much of the turf that covers.
 */
interface Flower { name: string; petals: Colour; eye: Colour; wide: number; tall: number; thick: number; far: Colour; much: number }
/** The first four stand in drifts, in the order that `driftAt` counts them. Poppies come up singly where it is dry. */
export const FLOWERS: readonly Flower[] = [
  { name: "ox-eye daisy", petals: [0.62, 0.61, 0.55], eye: [0.5, 0.3, 0.02], wide: 0.02, tall: 1.08, thick: 0.2, far: [0.55, 0.53, 0.4], much: 0.3 },
  { name: "buttercup", petals: [0.6, 0.43, 0.022], eye: [0.42, 0.25, 0.015], wide: 0.0125, tall: 1, thick: 0.26, far: [0.52, 0.385, 0.03], much: 0.27 },
  { name: "field scabious", petals: [0.33, 0.265, 0.5], eye: [0.42, 0.36, 0.5], wide: 0.0165, tall: 1.14, thick: 0.2, far: [0.31, 0.25, 0.43], much: 0.33 },
  { name: "knapweed", petals: [0.36, 0.11, 0.27], eye: [0.17, 0.045, 0.13], wide: 0.0145, tall: 1.02, thick: 0.2, far: [0.33, 0.13, 0.24], much: 0.3 },
  { name: "poppy", petals: [0.5, 0.05, 0.018], eye: [0.02, 0.014, 0.018], wide: 0.03, tall: 1.12, thick: 0, far: [0.5, 0.05, 0.018], much: 0 },
];
export const POPPY = FLOWERS.length - 1;
/** Something about the flower of this number. Constants, not a buffer: the ground has none to spare. */
export const ofFlower = (kind: N, what: (f: Flower) => N): N => FLOWERS.reduce((rest: N, f, i) => (i ? select(kind.greaterThan(i - 0.5), what(f), rest) : what(f)), null);

/** Metres from which single flowers give way to the colour of their drift and at which they have, then those from which the turf begins to forget all this and at which it has: all 0 where it knows nothing. Set by the meadow. */
export const farMeadow: N = uniform(new THREE.Vector4(12, 30, 95, 137));
/** Whether a shader is written for a card that all this is meant for. Phones have WebGPU too: the meadow has set `farMeadow` to 0 there before the first shader is written, and none of them holds a word of this. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const hasDrifts = (builder: any): boolean => builder?.renderer?.backend?.isWebGPUBackend === true && farMeadow.value.w > 0;

/** Repeats of the noise per metre, where the middle of its two broad channels lies, and side of its picture. */
const EACH = 0.0097, MIDDLE = [0.498, 0.458] as const, POINTS = 256;
/** Half the width of a drift in steps of the noise, for narrow ones and for wide ones, and how far around the middle of both channels nothing stands. */
const HALF = [0.036, 0.1] as const, GAP = 0.135;

/**
 * Flowers at a place. x: how thick they stand, 0 to 1, y: which (`FLOWERS`). A drift follows a line along which one broad noise stays at its middle, so it winds as the contours of a hill do, and is
 * as long as the other noise is far from its own. Two noises make four arms of a cross with its middle left out: each arm is one flower, and none ever touches the next.
 * `ragged`: a fine noise for its rim. `foot`: metres of turf that a pixel holds.
 */
export function driftAt(noise: THREE.Texture, xz: N, ragged: N, foot: N = float(0)): N {
  const n: N = texture(noise, xz.mul(EACH).add(0.19)).level(max(log2(max(foot, 1e-3).mul(EACH * POINTS)), 2.6)).toVar(), a = n.r.sub(MIDDLE[0]).toVar(), b = n.a.sub(MIDDLE[1]).toVar(), first = abs(a).lessThan(abs(b));
  const half = mix(float(HALF[0]), float(HALF[1]), n.g).toVar(), across = min(abs(a), abs(b)).add(ragged.sub(0.5).mul(0.016)), out = max(abs(a), abs(b));
  return vec2(smoothstep(half, half.mul(0.35), across).mul(smoothstep(GAP, GAP + 0.06, out)), select(first, select(b.greaterThan(0), float(0), float(2)), select(a.greaterThan(0), float(1), float(3))));
}

/** How blond living turf is, 0 to 1: where the meadow is driest (`meadowAt`), with a ragged rim. */
export const blondAt = (field: N, straw: N): N => select(straw, float(0), smoothstep(0.5, 0.82, field.x.add(field.w.sub(0.5).mul(0.16))));
/** Living turf there, half on its way to hay. */
export const blondTint = (blond: N): N => mix(vec3(1), vec3(2.05, 1.38, 2.3), blond.mul(0.5));

/** Metres of turf in one pixel from which drifts and fronts pale, and at which they are gone: finer than that they would crawl. */
const FOOT = [4, 13] as const;
/** The same for what is a hand wide in `meadowAt` (y) and what is a step wide (w), and what they are on the mean there: they go long before the drifts do, or thin turf would break up into dots. */
const CALM = { y: [0.05, 0.4, 0.69], w: [0.2, 1, 0.5] } as const;
/** What a front adds to the brightness of turf, from a lull to its height. */
export const SWEEP = 0.15;
/** Turf beyond the flowers and blades that can be told apart, from its colour without them. `foot`: as in `driftAt`, `sky`: how open it lies, 0 to 1, `straw`: whether it is dry grass, which is blond as it is, `time`: seconds. */
export function meadowFar(noise: THREE.Texture, xz: N, turf: N, here: N, at: { time: N; dist: N; foot: N; sky: N; straw: N }): N {
  const { time, dist, foot, sky, straw } = at, even = (what: N, [from, to, mean]: readonly [number, number, number]): N => mix(what, float(mean), smoothstep(from, to, foot)), field = vec4(here.x, even(here.y, CALM.y), here.z, even(here.w, CALM.w)).toVar(), color = turf.toVar(), keeps = smoothstep(farMeadow.w, farMeadow.z, dist).mul(smoothstep(FOOT[1], FOOT[0], foot)).toVar(), handed = smoothstep(farMeadow.x, farMeadow.y, dist).mul(keeps).toVar();
  color.mulAssign(blondTint(blondAt(field, straw).mul(keeps)));
  If(handed.greaterThan(0.004), () => {
    const bed = driftAt(noise, xz, field.w, foot).toVar(); color.assign(mix(color, ofFlower(bed.y, (f) => vec3(...f.far)), bed.x.mul(ofFlower(bed.y, (f) => float(f.much))).mul(standing(field, sky, straw)).mul(handed)));
    // A front turns the smooth backs of the blades up: the same one that bows those close by, at the same moment.
    color.mulAssign(min(windAt(noise, xz, time).x, 1.25).sub(0.5).mul(SWEEP).mul(handed).add(1));
  });
  return color;
}
/** What a place has for flowers, 0 to 1: they want closed turf and the open sky, and few of them stand among straw. */
export const standing = (field: N, sky: N, straw: N): N => smoothstep(0.35, 0.75, field.y).mul(smoothstep(0.62, 0.95, sky)).mul(select(straw, float(0.35), float(1)));
