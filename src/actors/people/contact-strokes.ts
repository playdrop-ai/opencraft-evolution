/**
 * The swings of everything with a haft, for one's own eyes. A blow gathers, falls faster and faster, and is stopped by what it hits: the hand
 * must be at its quickest in the picture before the contact, and still in the one after it. An ease into the contact looks like a tool that is laid down.
 *
 * `far` is where the haft points and `back` where the elbow lies. They stand well apart wherever a tool strikes: with a blade that runs on
 * in the line of the forearm nothing says which way the hand is turned, and the wrist breaks. Between two poses the edge goes ahead.
 */
import { itemDef } from "../../content/items";
import { DIG_AT, DIG_SWING, STRIKE_AT, STRIKE_SECONDS } from "../../contract";
import { ease } from "../rig/pose";
import type { Hold, P } from "./hand-poses";

/** `hits`: what comes to this pose is driven into it. */
export interface Key extends Hold { t: number; hits?: boolean }
const key = (t: number, h: Hold, hits = false): Key => ({ t, at: h.at, far: h.far, back: h.back, ...(hits ? { hits } : {}) });
const pose = (at: P, far: P, back: P): Hold => ({ at, far, back });

export const HAFT: Hold = pose([0.29, -0.245, 0.5], [-0.16, 0.84, 0.46], [0.2, -0.5, -0.85]);

/** The arm starts first and the head of the tool comes after it: over the way down the hand goes as the first power of time, the tool turns as the second. */
const ARM = 1.35, HEAD = 2.1;
export const driven = (u: number): { arm: number; head: number } => ({ arm: u ** ARM, head: u ** HEAD });

/** Share the time before contact between the lift and the faster cutting arc. */
const DRAWN = STRIKE_AT * 0.47;
/** It stays in what it hit for this long. Whoever plays as a guest waits here for the answer of the host. */
export const BITTEN = STRIKE_AT + 0.026;
/** A miner lifts the tool to here, holds its weight for a moment, and lets it fall. */
const LIFTED = 0.08, STUCK = DIG_AT + 0.034, FREED = 0.268;

interface Stroke { strike: readonly Key[]; dig: readonly Key[] }
/** `top`: lifted, `over`: drawn back all the way, `hit`: at contact, `off`: thrown back by it, `low`: where its weight takes it before the hand has it again. */
function chop(top: Hold, over: Hold, hit: Hold, off: Hold, low: Hold): Stroke {
  return {
    strike: [key(0, HAFT), key(DRAWN, top), key(STRIKE_AT, hit, true), key(BITTEN, hit), key(0.158, off), key(0.25, low), key(STRIKE_SECONDS, HAFT)],
    dig: [key(0, top), key(LIFTED, over), key(DIG_AT, hit, true), key(STUCK, hit), key(FREED, off), key(DIG_SWING, top)],
  };
}
/** Digs with a point that lies ahead of the hand: it is pulled back and thrust. */
const thrust = (top: Hold, over: Hold, hit: Hold, off: Hold): readonly Key[] => [key(0, top), key(LIFTED, over), key(DIG_AT, hit, true), key(STUCK, hit), key(FREED, off), key(DIG_SWING, top)];

/** The point comes down on it from above and behind the shoulder. */
const PICK = chop(
  pose([0.335, -0.155, 0.47], [0.15, 0.94, -0.28], [0.3, -0.42, -0.86]),
  pose([0.345, -0.135, 0.455], [0.18, 0.9, -0.4], [0.3, -0.5, -0.81]),
  pose([0.142, -0.28, 0.57], [-0.12, 0.97, 0.2], [0.35, -0.3, -0.89]),
  pose([0.185, -0.215, 0.525], [-0.03, 0.99, -0.09], [0.33, -0.36, -0.87]),
  pose([0.25, -0.275, 0.505], [-0.13, 0.9, 0.36], [0.26, -0.44, -0.86]),
);
/** An axe falls a little across, so that one sees the cheek of its head. */
const AXE = chop(
  pose([0.34, -0.15, 0.47], [0.24, 0.92, -0.27], [0.32, -0.42, -0.85]),
  pose([0.35, -0.13, 0.455], [0.29, 0.87, -0.39], [0.32, -0.5, -0.8]),
  pose([0.17, -0.31, 0.56], [-0.22, 0.93, 0.24], [0.4, -0.3, -0.86]),
  pose([0.2, -0.245, 0.52], [-0.08, 0.99, -0.04], [0.37, -0.36, -0.85]),
  pose([0.25, -0.285, 0.505], [-0.15, 0.89, 0.38], [0.28, -0.44, -0.86]),
);
const THRUST = thrust(
  pose([0.3, -0.215, 0.4], [-0.1, 0.62, 0.77], [0.62, -0.1, -0.76]),
  pose([0.31, -0.21, 0.365], [-0.11, 0.58, 0.8], [0.62, -0.08, -0.77]),
  pose([0.21, -0.23, 0.5], [-0.28, 0.35, 0.894], [0.7, -0.08, -0.71]),
  pose([0.24, -0.215, 0.455], [-0.22, 0.4, 0.88], [0.69, 0.05, -0.71]),
);
/** From over the shoulder down across the target. It stops there for a moment, then goes through and ends low, and the arm goes out of the picture with it. */
const CUT: readonly Key[] = [
  key(0, HAFT),
  key(DRAWN, pose([0.34, -0.145, 0.495], [0.21, 0.88, -0.36], [0.35, -0.55, -0.76])),
  key(STRIKE_AT, pose([0.2, -0.3, 0.62], [-0.5, 0.75, 0.43], [0.35, 0.45, -0.8]), true),
  key(BITTEN, pose([0.19, -0.312, 0.62], [-0.525, 0.732, 0.435], [0.34, 0.43, -0.81])),
  // It is drawn toward the body all through the turn, or the blade would halt where the hand turns round.
  key(0.188, pose([0.09, -0.45, 0.535], [-0.62, 0.28, 0.73], [0.3, 0.1, -0.95])),
  key(0.263, pose([0.19, -0.347, 0.465], [-0.39, 0.57, 0.62], [0.25, -0.2, -0.9])),
  key(STRIKE_SECONDS, HAFT),
];
/** A spade hits with the end of its blade, twice as far from the hand as the edge of a sword. It lies flatter, or the hand would have to dive for it. */
const SWAT: readonly Key[] = [
  CUT[0],
  CUT[1],
  key(STRIKE_AT, pose([0.2, -0.3, 0.55], [-0.28, 0.42, 0.865], [0.62, 0.3, -0.72]), true),
  key(BITTEN, pose([0.195, -0.31, 0.55], [-0.295, 0.405, 0.865], [0.61, 0.28, -0.73])),
  key(0.188, pose([0.08, -0.4, 0.5], [-0.55, 0.12, 0.83], [0.42, 0.42, -0.8])),
  key(0.263, pose([0.2, -0.33, 0.45], [-0.33, 0.52, 0.72], [0.5, 0, -0.87])),
  key(STRIKE_SECONDS, HAFT),
];
const STROKES: Readonly<Record<string, Stroke>> = { pickaxe: PICK, hoe: PICK, axe: AXE, shovel: { strike: SWAT, dig: THRUST }, sword: { strike: CUT, dig: THRUST } };
/** A torch, a stick or a rod is swung like a blade and digs like a pick. */
const OTHER: Stroke = { strike: CUT, dig: PICK.dig };
export const strokeOf = (held: string | null): Stroke => STROKES[(held && itemDef(held)?.tool?.kind) || ""] ?? OTHER;

/** How far the working end is bound to the sight, 0 to 1: it comes to it as the arm falls, stays while the tool is stuck, and is let go with it. */
export function binds(action: "strike" | "dig", time: number): number {
  const [from, at, stuck, free] = action === "strike" ? [DRAWN, STRIKE_AT, BITTEN, 0.23] : [LIFTED, DIG_AT, STUCK, 0.36], t = action === "dig" ? time % DIG_SWING : time;
  return t <= from ? 0 : t < at ? driven((t - from) / (at - from)).arm : t <= stuck ? 1 : 1 - ease((t - stuck) / (free - stuck));
}
