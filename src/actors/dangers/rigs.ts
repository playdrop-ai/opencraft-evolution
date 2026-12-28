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
/** Where the coal sits in the box of its fire, which is a ball of size one: height, half width, half height. */
export const AIR = { coal: [(0.29 - 0.5) / 0.46, 0.115 / 0.3, 0.115 / 0.46] } as const;
