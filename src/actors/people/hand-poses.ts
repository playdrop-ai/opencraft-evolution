/** First-person hand paths in metres from the eye. These are authored targets.
 * The skin, joint solve and final projection live in own.ts. */
import { itemDef, type ToolKind } from "../../content/items";
import { DIG_AT, DIG_SWING as SWING, STRIKE_AT, STRIKE_SECONDS, type ActorView } from "../../contract";
import { ease } from "../rig/pose";
import { wayOf, type Way } from "./carry";
import { handleOf } from "./motion";

export type P = readonly [right: number, up: number, ahead: number];
/** `far`: the far end of what the fist holds, or the thumb of an open hand. `back`: toward the elbow. */
export interface Hold { at: P; far: P; back: P; contact?: number }
interface Key extends Hold { t: number }
const key = (t: number, at: P, far: P, back: P): Key => ({ t, at, far, back });

const HAFT: Hold = { at: [0.29, -0.245, 0.5], far: [-0.16, 0.84, 0.46], back: [0.2, -0.5, -0.85] };
const PALM: Hold = { at: [0.3, -0.235, 0.6], far: [0.98, 0.06, 0.12], back: [0.12, -0.32, -0.94] };
/** An empty hand is a loose fist with its back to the eye: knuckles ahead, thumb inward, the sleeve behind it. */
export const BARE: Hold = { at: [0.33, -0.23, 0.6], far: [-0.75, 0, 0.65], back: [0.42, -0.5, -0.75] };
/** Real: the same hand while it does nothing. It hangs palm down before the forearm, so the eye sees along its back,
 * past the thumb and over one finger after the other. From straight behind, bent fingers hide under their own knuckles. */
export const EASY: Hold = { at: [0.338, -0.277, 0.589], far: [-0.88, -0.22, -0.43], back: [0.48, -0.47, -0.74] };
/** A whole block is larger than what else lies on a palm, so it is held further off. */
const BLOCK_OFF: P = [-0.02, -0.155, 0.11];
const HANG: Hold = { at: [0.22, -0.07, 0.7], far: [-0.7, 0.05, 0.7], back: [0.1, -0.25, -0.96] };
/** In Real the arm comes in from the side of the pail, palm down over its bail. */
const CARRY: Hold = { at: [0.31, -0.08, 0.69], far: [-0.6, 0, -0.8], back: [0.8, -0.32, -0.6] };
const REST = { handle: HAFT, thing: PALM, hang: HANG, none: BARE } as const;
/** The cutting edge of each Real model meets the sight, while the hand follows the shape of the tool. */
const LIFT: Hold = { at: [0.35, -0.159, 0.456], far: [0.085, 0.99, -0.10], back: [0.42, -0.142, -0.90] };
const WORK: Partial<Record<ToolKind, Hold>> = {
  pickaxe: { at: [0.174, -0.253, 0.594], far: [-0.116, 0.953, 0.281], back: [0.455, 0.303, -0.837] },
  axe: { at: [0.18, -0.248, 0.518], far: [-0.19, 0.813, 0.551], back: [0.512, 0.56, -0.651] },
  hoe: { at: [0.18, -0.248, 0.49], far: [-0.388, 0.823, 0.414], back: [0.467, 0.563, -0.682] },
  shovel: { at: [0.21, -0.21, 0.495], far: [-0.292, 0.292, 0.91], back: [0.72, 0.12, -0.685] },
  sword: { at: [0.20, -0.245, 0.47], far: [-0.240, 0.293, 0.925], back: [0.72, 0.12, -0.685] },
};
/** Accelerate through the cut, hold the edge at impact, then lift the weight again. */
function drive(time: number): number {
  const t = time % SWING, pull = 0.032, stuck = DIG_AT + 0.037;
  return t < DIG_AT ? ease((t - pull) / (DIG_AT - pull)) : ease((SWING - t) / (SWING - stuck));
}
const MOVES: Record<string, readonly Key[]> = {
  "dig handle": [key(0, [0.27, -0.16, 0.45], [-0.04, 0.98, -0.02], [0.25, -0.3, -0.92]), key(0.19, [0.12, -0.2, 0.6], [-0.34, 0.3, 0.89], [0.38, -0.7, -0.6]), key(0.25, [0.13, -0.2, 0.59], [-0.33, 0.36, 0.87], [0.38, -0.7, -0.6]), key(SWING, [0.27, -0.16, 0.45], [-0.04, 0.98, -0.02], [0.25, -0.3, -0.92])],
  "dig thing": [key(0, PALM.at, PALM.far, PALM.back), key(0.18, [0.13, -0.17, 0.68], [0.86, -0.3, 0.4], [0.2, -0.55, -0.8]), key(SWING, PALM.at, PALM.far, PALM.back)],
  "dig none": [key(0, [0.3, -0.19, 0.5], [-0.78, 0.14, 0.6], [0.36, -0.46, -0.81]), key(0.17, [0.07, -0.13, 0.74], [-0.84, 0.3, 0.45], [0.36, -0.44, -0.82]), key(0.23, [0.08, -0.13, 0.73], [-0.84, 0.3, 0.45], [0.36, -0.44, -0.82]), key(SWING, [0.3, -0.19, 0.5], [-0.78, 0.14, 0.6], [0.36, -0.46, -0.81])],
  // A short pull back, a diagonal cut through the eye ray, a moment of
  // resistance, then the weight carries the wrist across the body.
  "strike handle": [
    key(0, HAFT.at, HAFT.far, HAFT.back),
    key(.032, [.36, -.13, .45], [.31, .9, .16], [.28, -.52, -.79]),
    key(STRIKE_AT, [.17, -.14, .69], [-.42, .35, .84], [.46, -.52, -.72]),
    key(STRIKE_AT + .026, [.15, -.156, .68], [-.46, .33, .82], [.46, -.53, -.72]),
    key(.188, [-.075, -.255, .59], [-.87, -.21, .45], [.45, -.62, -.68]),
    key(.263, [.094, -.32, .54], [-.68, .16, .73], [.31, -.63, -.71]),
    key(STRIKE_SECONDS, HAFT.at, HAFT.far, HAFT.back),
  ],
  "strike hang": [
    key(0, HANG.at, HANG.far, HANG.back),
    key(.03, [.31, -.04, .57], HANG.far, HANG.back),
    key(STRIKE_AT, [.05, .04, .91], [-.6, -.15, .79], [.14, -.28, -.95]),
    key(.13, [.04, 0, .89], HANG.far, HANG.back),
    key(STRIKE_SECONDS, HANG.at, HANG.far, HANG.back),
  ],
  "strike thing": [
    key(0, PALM.at, PALM.far, PALM.back),
    key(.03, [.38, -.25, .45], PALM.far, PALM.back),
    key(STRIKE_AT, [.085, -.105, .79], [.89, -.19, .41], [.22, -.54, -.81]),
    key(.125, [.07, -.12, .77], [.86, -.3, .4], [.2, -.55, -.8]),
    key(STRIKE_SECONDS, PALM.at, PALM.far, PALM.back),
  ],
  "strike none": [
    key(0, BARE.at, BARE.far, BARE.back),
    key(.03, [.38, -.24, .56], [-.73, .08, .62], [.4, -.5, -.71]),
    key(STRIKE_AT, [.045, -.06, .92], [-.71, .14, .7], [.24, -.45, -.84]),
    key(.128, [.032, -.08, .9], [-.8, .14, .62], [.36, -.44, -.82]),
    key(STRIKE_SECONDS, BARE.at, BARE.far, BARE.back),
  ],
  "place thing": [key(0, PALM.at, PALM.far, PALM.back), key(0.13, [0.14, -0.15, 0.72], [0.9, -0.1, 0.4], [0.2, -0.55, -0.8]), key(0.34, PALM.at, PALM.far, PALM.back)],
  "place none": [key(0, BARE.at, BARE.far, BARE.back), key(0.13, [0.1, -0.14, 0.74], [-0.84, 0.46, 0.26], [0.28, -0.46, -0.84]), key(0.34, BARE.at, BARE.far, BARE.back)],
  eat: [key(0, [0.07, -0.25, 0.42], [0.95, 0.06, 0.12], [0.3, -0.42, -0.86]), key(0.12, [0.05, -0.205, 0.38], [0.95, 0, 0.2], [0.3, -0.42, -0.86]), key(0.24, [0.07, -0.25, 0.42], [0.95, 0.06, 0.12], [0.3, -0.42, -0.86])],
};
/** The fist behind a shield points where the shield looks, with its back up. */
const SHIELD: Hold = { at: [-0.46, -0.4, 0.62], far: [0.3, 0, 0.95], back: [0.06, 1, 0] }, RAISED: Hold = { at: [-0.19, -0.27, 0.6], far: [0.12, 0, 1], back: [0.03, 1, 0] };
/** A shield is up this many seconds after it was asked for. */
export const RAISES = 0.12;
const LEFT: Hold = { at: [-0.3, -0.25, 0.5], far: [0.14, 0.86, 0.44], back: [-0.2, -0.5, -0.85] }, LEFT_PALM: Hold = { at: [-0.3, -0.27, 0.54], far: [-0.98, 0.06, 0.12], back: [-0.12, -0.32, -0.94] };
const BOW: Hold = { at: [-0.24, -0.23, 0.52], far: [0.5, 0.82, 0.25], back: [-0.3, -0.2, -0.93] }, AIMED: Hold = { at: [0.1, -0.17, 0.72], far: [0.5, 0.86, 0], back: [0.08, -0.1, -1] };
/** Aiming down the shaft leaves the point just below the sight. */
const AIM: Hold = { at: [0.066, -0.125, 0.74], far: [0.33, 0.933, -0.14], back: [0.44, -0.28, -0.85] };
const AIM_TALL: Hold = { at: [0.061, -0.075, 0.8], far: [0.27, 0.953, -0.138], back: [0.135, -0.176, -0.975] };
const STRING: Hold = { at: [0.11, -0.18, 0.61], far: [0.3, 0.95, 0], back: [0.5, -0.4, -0.8] }, CHEEK: Hold = { at: [0.126, -0.2, 0.4], far: [0.3, 0.95, 0], back: [0.6, -0.42, -0.7] };
/** The other hand does the same thing on its own side. */
const mirrored = ({ at, far, back }: Hold): Hold => ({ at: [-at[0], at[1], at[2]], far: [-far[0], far[1], far[2]], back: [-back[0], back[1], back[2]] });
/** Both fists on the bar of a glider, just inside the upper edge. */
const BAR = { R: { at: [0.3, 0.21, 0.52], far: [1, 0.05, 0], back: [0.25, -0.95, -0.1] }, L: { at: [-0.3, 0.21, 0.52], far: [-1, 0.05, 0], back: [-0.25, -0.95, -0.1] } } as const satisfies Record<string, Hold>;

export const mixP = (a: P, b: P, k: number): P => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const mix = (a: Hold, b: Hold, k: number): Hold => (k <= 0 ? a : k >= 1 ? b : { at: mixP(a.at, b.at, k), far: mixP(a.far, b.far, k), back: mixP(a.back, b.back, k) });
function track(keys: readonly Key[], t: number): Hold {
  for (let i = 1; i < keys.length; i++) if (t < keys[i].t) return mix(keys[i - 1], keys[i], ease((t - keys[i - 1].t) / (keys[i].t - keys[i - 1].t)));
  return keys[keys.length - 1];
}
/** Real: as `track` up to the key `from`, and from there to the last one in a single motion. Every number runs on a monotone cubic: it turns
 * round only at a key and never swings past one, and where it goes on the same way it passes the key at speed. */
function flow(keys: readonly Key[], t: number, from: number): Hold {
  const n = keys.findIndex((k) => t < k.t); if (n <= from) return track(keys, t);
  const long = keys[n].t - keys[n - 1].t, s = (t - keys[n - 1].t) / long;
  const run = (of: "at" | "far" | "back", axis: 0 | 1 | 2): number => {
    const slope = (i: number): number => (keys[i][of][axis] - keys[i - 1][of][axis]) / (keys[i].t - keys[i - 1].t);
    const pace = (i: number): number => {
      if (i === from || i === keys.length - 1) return 0;
      const a = slope(i), b = slope(i + 1), share = (keys[i + 1].t - keys[i].t) / (keys[i + 1].t - keys[i - 1].t);
      // Half as fast again as the mean of both sides: between two rests that is one rise and one fall, with the peak at the key. Up to three times either slope it stays monotone.
      return a * b <= 0 ? 0 : Math.sign(a) * Math.min(1.5 * Math.abs(b + (a - b) * share), 3 * Math.abs(a), 3 * Math.abs(b));
    };
    const a = keys[n - 1][of][axis], b = keys[n][of][axis];
    return a + (b - a) * ease(s) + long * s * (1 - s) * (pace(n - 1) * (1 - s) - pace(n) * s);
  };
  const all = (of: "at" | "far" | "back"): P => [run(of, 0), run(of, 1), run(of, 2)];
  return { at: all("at"), far: all("far"), back: all("back") };
}

const moved =(h: Hold, by: P): Hold => ({ ...h, at: [h.at[0] + by[0], h.at[1] + by[1], h.at[2] + by[2]] });

/** The same action plays when drawing and on release. Only the release should recoil. */
export function bowPull(a: Pick<ActorView, "action" | "draw" | "actionTime">): number {
  const draw = a.draw ?? 0;
  return draw > 0 ? draw : a.action === "shoot" ? 1 - ease(a.actionTime / 0.2) : 0;
}

/** What the arms are asked for: the right one, the left one, or neither. Pure, so that tests can read it. `up`: how far a shield is raised, if somebody knows better than the clock of the rules. */
export function holdsOf(a: Pick<ActorView, "action" | "actionTime" | "draw" | "offhand">, held: string | null, block = false, up?: number): { R: Hold | null; L: Hold | null } {
  const all = holds(a, held, up);
  return block && all.R && a.action !== "glide" ? { R: moved(all.R, BLOCK_OFF), L: all.L } : all;
}
function holds(a: Pick<ActorView, "action" | "actionTime" | "draw" | "offhand">, held: string | null, up = a.action === "block" ? ease(a.actionTime / RAISES) : 0): { R: Hold | null; L: Hold | null } {
  const { action, actionTime: t } = a, off = handleOf(a.offhand), how = handleOf(held), kind = how === "handle" || how === "hang" ? how : how ? "thing" : "none", draw = how === "bow" ? bowPull(a) : 0;
  if (action === "rest" || action === "die") return { R: null, L: null };
  if (action === "glide") return BAR;
  if (action === "strike" && (how === "bow" || how === "shield")) {
    // The bow stays in the left hand for a quick jab. A held shield
    // follows the striking hand and returns to its starting pose.
    if (how === "bow") return { L: BOW, R: track(MOVES["strike none"], Math.min(t, STRIKE_SECONDS)) };
    const k = ease(Math.min(t / STRIKE_AT, (STRIKE_SECONDS - t) / (STRIKE_SECONDS - STRIKE_AT)));
    // From a raised one the blow sets out where the shield is, and lands where it always did.
    return { R: moved(mirrored(mix(SHIELD, RAISED, up * (1 - k))), [-.35 * k, .22 * k, .24 * k]), L: off ? LEFT_PALM : null };
  }
  if (how === "bow") { const aims = ease(draw * 4); return { L: mix(BOW, AIMED, aims), R: draw > 0 ? mix(STRING, CHEEK, draw) : null }; }
  const shield = mix(SHIELD, RAISED, up);
  const L = off === "shield" && how !== "shield" ? shield : off === "shield" ? SHIELD : off === "handle" ? LEFT : off ? LEFT_PALM : null;
  const move = action === "eat" ? MOVES.eat : action === "dig" || action === "strike" || action === "place" ? MOVES[`${action} ${kind}`] ?? MOVES[`dig ${kind}`] ?? MOVES["place thing"] : null;
  if (how === "shield" && (!move || action !== "eat")) return { R: mirrored(shield), L };
  if (!move) return { R: REST[kind], L };
  const long = move[move.length - 1].t, goesOn = action === "dig" || action === "eat", now = track(move, goesOn ? t % long : Math.min(t, long));
  // The first swing starts from where the hand is.
  return { R: mix(REST[kind], now, goesOn ? ease(t / 0.09) : 1), L };
}

/** Real: a load in the hollow of the hand. The palm still carries it from below, but leans so far to the eye that this looks over the load onto the ends of
 * the fingers behind it and sees the thumb beside it. */
const CRADLE: Hold = { at: [0.266, -0.157, 0.46], far: [0.889, 0.445, 0.013], back: [0.33, -0.639, -0.687] };
/** The hand comes toward the centre on a narrow screen. Turn the entire grip
 * toward the eye, about the thumb, so the load cannot hide the fingertips. */
const CRADLE_TALL: Hold = { ...CRADLE, at: [0.255, -0.195, 0.45], back: [0.399, -0.785, -0.462] };
/** A block stands on the palm with its front to us (carry.ts), and we look down on it from half way up, a little from the side: front, top and one
 * flank at once, which is how one tells a furnace, a log and a stair from any other cube. The ends of the fingers are behind it, the thumb beside it. */
const STOOD: Hold = { at: [0.254, -0.139, 0.436], far: [0.91, 0.415, -0.007], back: [0.169, -0.386, -0.907] };
/** The same view of it where a narrow screen has the hand nearly straight ahead. */
const STOOD_TALL: Hold = { at: [0.243, -0.186, 0.429], far: [0.855, 0.42, 0.305], back: [0.475, -0.394, -0.787] };
/** What would spill stays upright. */
const LEVEL: Hold = { at: [0.25, -0.2, 0.47], far: [0.93, 0.05, 0.36], back: [0.35, -0.12, -0.93] };
/** Something flat is held up like a book: its face and the thumb to the eye. */
const FACING: Hold = { at: [0.265, -0.2, 0.47], far: [0.41, 0.84, 0.34], back: [0.814, -0.173, -0.555] };
const LAID: Readonly<Record<Way, Hold>> = { cup: CRADLE, block: STOOD, bar: CRADLE, bowl: LEVEL, level: LEVEL, plate: FACING, stems: HAFT };
/** What is held in another way on a narrow screen. */
const LAID_TALL: Readonly<Partial<Record<Way, Hold>>> = { cup: CRADLE_TALL, block: STOOD_TALL, bar: CRADLE_TALL };
/** The left hand hangs a little lower and further off. */
const LEFT_BY: P = [0, -0.02, 0.03];
/** At the mouth the hand comes up by this much, or the lower edge of the picture would cut off the fingers. */
const BITE: P = [0, 0.05, 0.04];
/** What is `AWAY` from its rest by this many metres is wholly on the path that all looks share: blows and blocks land where and when they always did. */
const AWAY = 0.2;
const plus = (a: P, b: P, c: P): P => [a[0] + b[0] - c[0], a[1] + b[1] - c[1], a[2] + b[2] - c[2]];
/** Takes a move made for the flat palm over to another rest. */
function laid(now: Hold, way: Way, eats: boolean, tight: number): Hold {
  const rest = mix(LAID[way], LAID_TALL[way] ?? LAID[way], tight);
  const gone = ease(Math.hypot(now.at[0] - PALM.at[0], now.at[1] - PALM.at[1], now.at[2] - PALM.at[2]) / AWAY);
  const at = mixP(plus(now.at, rest.at, PALM.at), eats ? plus(now.at, BITE, [0, 0, 0]) : now.at, gone);
  // Stalks point up and ahead already. To turn them further would lay them along the forearm.
  return way === "stems" ? { ...now, at, far: rest.far, back: rest.back } : { ...now, at, far: plus(now.far, rest.far, PALM.far), back: plus(now.back, rest.back, PALM.back) };
}

/** The two-hand draw is completed once the bow hand's transform is known. `up`: as in `holdsOf`. */
export function realHolds(a: ActorView, held: string | null, tight: number, lift: number, up?: number): ReturnType<typeof holdsOf> {
  const plan = holdsOf(a, held, false, up);
  if (a.action === "dig" && held) {
    const kind = itemDef(held)?.tool?.kind, edge = kind && WORK[kind];
    if (edge) {
      const contact = drive(a.actionTime);
      plan.R = { ...mix(HAFT, mix(LIFT, edge, contact), ease(a.actionTime / 0.072)), contact };
    }
  }
  // The other looks halt at every key. Here the hand comes home in one go once the hold at contact is over.
  if (a.action === "strike" && handleOf(held) === "handle") plan.R = flow(MOVES["strike handle"], a.actionTime, 3);
  if (a.action === "glide") return plan;
  const bow = handleOf(held) === "bow";
  if (bow && plan.L && a.action !== "strike") plan.L = mix(BOW, mix(AIM, AIM_TALL, tight), lift);
  // The left hand has no part in a blow with a shield: a torch in it stays upright.
  if (a.action === "strike" && handleOf(held) === "shield") plan.L = holdsOf({ ...a, action: "idle" }, held).L;
  if (plan.R && handleOf(held) === "hang") plan.R = { ...CARRY, at: moved(plan.R, [0.09, -0.01, -0.01]).at };
  if (plan.L && !bow && handleOf(a.offhand) === "hang") plan.L = mirrored(CARRY);
  const right = wayOf(held), left = bow ? null : wayOf(a.offhand);
  if (plan.R && right) plan.R = laid(plan.R, right, a.action === "eat", tight);
  if (plan.L && left) plan.L = left === "stems" ? LEFT : moved(mirrored(LAID[left]), LEFT_BY);
  return plan;
}
