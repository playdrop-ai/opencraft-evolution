/**
 * The beat of a swing: what the body, the arm and the tool do at a moment of it. The clock is that of the rules alone, without any
 * easing of our own, so at the tick of the blow every number here is that of the blow itself, at every frame rate.
 */
import { DIG_AT, DIG_SWING, STRIKE_AT, STRIKE_SECONDS } from "../../contract";

export interface Beat {
  /** The arm: 1 raised, 0 on the target, -1 past it. */ arm: number;
  /** The same for the tool about the fist. It comes later than the arm, and lands with it. */ tool: number;
  /** The weight: -1 wound up on the back foot, 1 behind the blow. */ body: number;
  /** How much of all this shows over the way the thing is carried. */ show: number;
  /** Whether the target is held where it was hit, 1, or may still move, 0. */ held: number;
}
const clamp = (x: number): number => Math.max(0, Math.min(1, x));
export const ease = (from: number, to: number, x: number): number => { const t = clamp((x - from) / (to - from)); return t * t * (3 - 2 * t); };

/** Raised at this moment. The start of a blow is short: five ticks for all of it. */
const RAISED = STRIKE_AT * 0.36;
/** The edge stays in what it hit for so long, then goes on. */
const BITE = 0.034;
const PAST = 0.215;
/** Digging: raised, and how long the tooth sticks. */
export const LIFTED = 0.07, STUCK = 0.036;

/** Where the edge gives after it has landed: a small shock back through the arm, gone before the tool moves on. */
const shock = (since: number, long: number): number => (since <= 0 || since >= long ? 0 : Math.sin((since / long) * Math.PI) * (1 - since / long));

export function strikeBeat(t: number, out: Beat, missed = false): Beat {
  if (t <= STRIKE_AT) {
    const u = clamp((t - RAISED) / (STRIKE_AT - RAISED));
    out.arm = 1 - Math.pow(u, 1.3); out.tool = 1 - Math.pow(u, 1.8); out.body = -1 + 2 * ease(0, 0.94, u); out.show = 1; out.held = 0;
    return out;
  }
  const past = missed ? 1 - Math.pow(1 - clamp((t - STRIKE_AT) / (PAST - STRIKE_AT)), 2)
    : ease(STRIKE_AT + BITE, PAST, t);
  const back = missed ? 0 : shock(t - STRIKE_AT, BITE);
  out.arm = 0.012 * back - past; out.tool = 0.03 * back - past; out.body = 1 - 0.3 * past;
  out.show = 1 - ease(PAST - 0.02, STRIKE_SECONDS, t); out.held = 1;
  return out;
}

/** Goes round without a seam: the end of one stroke is the start of the next. */
export function digBeat(t: number, out: Beat): Beat {
  const c = ((t % DIG_SWING) + DIG_SWING) % DIG_SWING;
  out.show = 1;
  if (c >= LIFTED && c <= DIG_AT + 1e-9) {
    const u = clamp((c - LIFTED) / (DIG_AT - LIFTED));
    out.arm = 1 - Math.pow(u, 1.5); out.tool = 1 - Math.pow(u, 2.1); out.body = -1 + 2 * ease(0, 0.95, u); out.held = 0;
    return out;
  }
  const since = c > DIG_AT ? c - DIG_AT : c + DIG_SWING - DIG_AT, whole = DIG_SWING - DIG_AT + LIFTED, up = since - STUCK, long = whole - STUCK, back = shock(since, STUCK);
  // The haft pries the tooth loose first, then the arm lifts it and the weight goes back.
  out.arm = 0.008 * back + ease(0.03, long * 0.96, up); out.tool = 0.02 * back + ease(0, long * 0.8, up); out.body = 1 - 2 * ease(0.02, long, up); out.held = 1 - ease(0, long * 0.7, up);
  return out;
}
/** The tick of the blow of this stroke, in seconds of its own clock. */
export const blowOf = (dig: boolean): number => (dig ? DIG_AT : STRIKE_AT);
