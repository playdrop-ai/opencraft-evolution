/**
 * A zombie's blow as every look shows it: arms up and the back drawn away for a moment, then down and forward with a long step, so that the
 * hands are on whoever stands at arm's length in the very frame in which the rules hurt them. The Real look bends its own way there, see `stalk.ts`.
 */
import { ZOMBIE_WINDUP } from "../../contract";
import { ACTS } from "./acts";
import type { ActionDef, KeyPose } from "./kit-types";

/** Seconds after the blow began at which the hands arrive, and until which they stay up. */
export const LANDS = ZOMBIE_WINDUP, RAISED = 0.12;
/** Seconds of the whole deed, and how near its end the clock may come: past it the kit would let go of it. */
const LASTS = 0.6, LEFT = 0.08;
/** How far the arms have come down, 0 to 1: slowly at first. */
export const falls = (t: number): number => Math.min(1, Math.max(0, (t - RAISED) / (LANDS - RAISED))) ** 1.35;
/** How far the body goes along: metres of the hips ahead and down, and of the left foot ahead. */
export const STEP = { ahead: 0.38, down: 0.13, foot: 0.52 };

const [up, , out] = ACTS.maul.keys as readonly KeyPose[];
const DOWN = { handR: [-0.1, 0.24, 0.97], handL: [-0.06, 0.16, 0.96], wristR: [0, -0.7, 0.7], wristL: [0, -0.7, 0.7], spine: [30, 0, 0], head: [-22, 0, 0], hips: [0, -STEP.down, STEP.ahead], footL: [0.03, 0, STEP.foot], footR: [0.04, 0, -0.08] };
export const MAUL = {
  ...ACTS.maul, duration: LASTS,
  keys: [{ ...up, t: 0 }, { ...up, t: RAISED / LASTS, hips: [0, -0.02, -0.05] }, { ...DOWN, t: LANDS / LASTS }, { ...out, t: 1, footL: [0, 0, 0], footR: [0, 0, 0] }],
} as unknown as ActionDef;
export const maulTime = (t: number): number => Math.min(t, LASTS - LEFT);
