/** Bones of our own three dangers. The bakery binds the sculptures to them, and every look moves by them. */
import { defineRig } from "../sculpt/model";
import type { V3 } from "../sculpt/prims";

type Spec = Record<string, readonly [string | null, V3]>;
/** The same bone on both sides: L at +X, which is a body's own left. */
const pairs = (spec: Spec): Spec => {
  const out: Spec = {};
  for (const [name, [parent, at]] of Object.entries(spec)) {
    if (!name.endsWith("*")) { out[name] = [parent, at]; continue; }
    for (const [side, s] of [["L", 1], ["R", -1]] as const) out[name.replace("*", side)] = [parent?.replace("*", side) ?? null, [at[0] * s, at[1], at[2]]];
  }
  return out;
};
const rig = (spec: Spec) => defineRig(pairs(spec) as Record<string, readonly [null, V3]>);

export const EMBER = rig({
  root: [null, [0, 0, 0]], coal: ["root", [0, 0.29, 0]], fire: ["root", [0, 0.2, 0]],
  tongue0: ["fire", [0, 0.26, -0.04]], tongue1: ["fire", [0.08, 0.24, -0.02]], tongue2: ["fire", [-0.08, 0.24, -0.02]], tongue3: ["fire", [0, 0.2, -0.09]],
});
export const HUSH = rig({
  root: [null, [0, 0, 0]], body: ["root", [0, 1.28, -0.03]], head: ["body", [0, 1.38, 0.02]], mid: ["body", [0, 0.95, -0.04]], low: ["mid", [0, 0.6, -0.1]], hem: ["low", [0, 0.28, -0.16]],
  "arm*": ["body", [0.12, 1.26, -0.01]], "fore*": ["arm*", [0.25, 1.05, 0.12]], "hand*": ["fore*", [0.24, 1, 0.38]], drop: ["head", [0, 1.49, 0.14]], smoke: ["low", [0, 0.34, -0.14]],
});
export const DIM = rig({
  root: [null, [0, 0, 0]], body: ["root", [0, 2.75, -0.18]], neck: ["body", [0, 3.3, 0.1]], head: ["neck", [0, 3.42, 0.42]], mid: ["body", [0, 2, -0.12]], low: ["mid", [0, 1.2, -0.12]], hem: ["low", [0, 0.5, -0.2]],
  "arm*": ["body", [0.62, 3.05, 0.02]], "elbow*": ["arm*", [1.08, 1.92, 0.2]], "hand*": ["elbow*", [1.09, 1.12, 0.9]], "claw*": ["hand*", [1.1, 0.95, 1.12]],
  "feel*": ["head", [0.16, 3.9, 0.6]], "tip*": ["feel*", [0.74, 4.42, 0.84]], smoke: ["low", [0, 0.55, -0.15]], plume: ["body", [0, 3.1, -0.5]],
});

/** A round body inside of the air around a danger. A line of sight ends there, so that no smoke and no fire is seen through what stands in it. */
interface Hull { bone: number; at: V3; /** Half width and half height, metres. A little less than the body has, for that is not round. */ size: readonly [number, number] }
/** The light a danger brings along: it falls on its own cloth, claws and crust, and moves with the bone it hangs on. */
interface Glow { bone: number; at: V3; /** Linear colour. */ tint: V3; /** Light given back by white matter one metre away. */ power: number; /** Square metres added to the square of the distance: how large the source is. */ soft: number; /** Metres after which nothing of it is left. */ reach: number }
export interface Kind { hull: Hull; glow: Glow; /** How much wider its smoke lies than the box it was baked with. */ wide: number; /** Colour of the inside of its cloth, sRGB, as in tools/beasts/dangers/cast.ts. */ lining: V3 }
/**
 * In the order of how many bones they have, which is how a shader tells them apart: Emberwisp, Hushling, Dimming.
 * The coal is lit by the flames over it, the hood by the cold drop inside, and the Dimming by what shines out of its mask.
 */
export const KINDS: readonly [Kind, Kind, Kind] = [
  { hull: { bone: EMBER.b.coal as number, at: [0, 0.29, 0], size: [0.104, 0.104] }, glow: { bone: EMBER.b.fire as number, at: [0, 0.47, -0.02], tint: [1, 0.34, 0.06], power: 0.08, soft: 0.01, reach: 0.8 }, wide: 1, lining: [0, 0, 0] },
  { hull: { bone: HUSH.b.low as number, at: [0, 0.55, -0.06], size: [0.62, 1.3] }, glow: { bone: HUSH.b.drop as number, at: [0, 1.49, 0.14], tint: [0.35, 0.92, 1], power: 0.04, soft: 0.004, reach: 1 }, wide: 1.7, lining: [0x14 / 255, 0x13 / 255, 0x16 / 255] },
  { hull: { bone: DIM.b.mid as number, at: [0, 1.3, -0.1], size: [0.9, 2.9] }, glow: { bone: DIM.b.head as number, at: [0, 3.42, 0.98], tint: [0.5, 1, 0.9], power: 0.06, soft: 0.2, reach: 2.8 }, wide: 1.15, lining: [0x14 / 255, 0x12 / 255, 0x12 / 255] },
];
