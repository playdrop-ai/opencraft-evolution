/**
 * Real, before one's own eyes: both hands on a bow, and their way from one thing they do to the next. The rules say how far it is drawn and
 * which gesture plays, and either may change at any tick: a punch takes the hand off a string that stays drawn for them, a tap is over before
 * it could shoot. So each hand sets out from where it was seen last. What is left of that jump fades, and the pose it goes to stays what it
 * is: a blow lands where and when it always did. Metres and seconds, in the axes of the eye.
 */
import * as THREE from "three/webgpu";
import { STRIKE_AT, type ActorView } from "../../contract";
import { BOW } from "../../sim/tuning";
import { ease } from "../rig/pose";

/** The fingers have the string from the moment on at which the rules would shoot. A shorter tap shows a hand that comes up and goes, and no arrow. */
const REACH = BOW.least;
/** Then the string catches up with the rules within this time. */
const CATCH = 0.12;
/** Fingers open and hook in this time. */
const SLIPS = 0.055;
/** A hand that is done falls out of the picture in this time, past the cheek: to the right, down, and back. It comes the same way. */
const FALLS = 0.2, AWAY = new THREE.Vector3(0.11, -0.52, 0.085), TILT = -0.25;
/** How long what is left of a jump takes to fade. A fist is off the string while it still draws back: later, that way would add to the thrust. */
const FADES = { draw: { R: REACH, L: 0.16 }, jab: { R: STRIKE_AT * 0.6, L: 0.12 }, loose: { R: FALLS, L: FALLS } } as const;
const Z = new THREE.Vector3(0, 0, 1), q = new THREE.Quaternion();

/** `at` and `turn`: as it was seen last, if it was. `left`: what it still has to go; for a hand that falls, where it began. */
interface One { at: THREE.Vector3; turn: THREE.Quaternion; seen: boolean; starts: boolean; left: { at: THREE.Vector3; turn: THREE.Quaternion } }
const one = (): One => ({ at: new THREE.Vector3(), turn: new THREE.Quaternion(), seen: false, starts: false, left: { at: new THREE.Vector3(), turn: new THREE.Quaternion() } });

export class BowHands {
  /** What the right hand does: draw, strike, or nothing. */
  mode: "draw" | "jab" | "loose" | null = null;
  /** How far the string is drawn in the picture, and whether the fingers have it. */
  pull = 0; strung = false;
  /** How far the fingers are open, 0 to 1, and whether it is the string that they close on. */
  open = 1; cord = false;
  /** Whether the right hand is in the picture at all. */
  shows = false;
  private since = 0; private clock = 0; private first = false;
  private readonly hands = { R: one(), L: one() };

  /** Nobody saw them a frame ago. The next pose is there at once. */
  forget(): void { this.mode = null; this.hands.R.seen = this.hands.L.seen = false; }

  /** `dt`: seconds since the last frame. */
  step(a: Pick<ActorView, "action" | "actionTime" | "draw">, dt: number): this {
    const draw = a.draw ?? 0, mode = a.action === "strike" ? "jab" : draw > 0 ? "draw" : "loose", { R, L } = this.hands;
    this.since += dt;
    if (mode !== this.mode || (mode === "jab" && a.actionTime < this.clock)) {
      this.first = this.mode === null; this.mode = mode; R.starts = L.starts = true;
      // A release has no clock of its own in the rules: that of a short tap runs on from the draw.
      this.since = this.first ? Infinity : 0; if (this.first) this.open = mode === "draw" ? 0 : 1;
      if (mode !== "loose") this.cord = mode === "draw";
    }
    // A blow keeps the clock of the rules.
    if (mode === "jab") this.since = this.first ? Infinity : a.actionTime;
    this.clock = a.actionTime;
    this.shows = mode !== "loose" || (R.seen && this.since < FALLS); if (!this.shows) R.seen = false;
    this.strung = mode === "draw" && this.since >= REACH; this.pull = mode === "draw" ? draw * ease((this.since - REACH) / CATCH) : 0;
    const wider = !this.shows || mode === "jab" ? 1 : Math.min(1, this.open + dt / SLIPS);
    this.open = mode === "draw" ? Math.min(wider, Math.max(0, (REACH - this.since) / SLIPS)) : wider;
    return this;
  }

  /** Takes the pose a hand is meant to have to the one it has in this frame. The left one first while the bow is drawn: the string moves with it. */
  settle(side: "R" | "L", at: THREE.Vector3, turn: THREE.Quaternion): void {
    const hand = this.hands[side], { left } = hand, falls = this.mode === "loose" && side === "R";
    if (hand.starts) {
      hand.starts = false;
      if (falls) { left.at.copy(hand.at); left.turn.copy(hand.turn); }
      else if (hand.seen) { left.at.subVectors(hand.at, at); left.turn.copy(turn).invert().premultiply(hand.turn); }
      else if (this.first) { left.at.set(0, 0, 0); left.turn.identity(); }
      // It waits just below the lower edge of the picture, and no further down than it falls: a punch leaves it little time to come up.
      else { left.at.copy(AWAY).setY(Math.min(-0.15, Math.max(AWAY.y, 1.05 * (at.z + AWAY.z) - at.y))); left.turn.setFromAxisAngle(Z, TILT); }
    }
    if (falls) {
      const back = ease(this.since / (FALLS / 2)), down = ease(this.since / FALLS);
      turn.copy(left.turn).premultiply(q.setFromAxisAngle(Z, TILT * back));
      // From far ahead it has further to go to the lower edge of the picture.
      at.set(left.at.x + AWAY.x * back, left.at.y + Math.min(AWAY.y, 1.05 * left.at.z - left.at.y) * down, left.at.z + AWAY.z * back);
    } else {
      // A fist goes on turning over until it lands.
      const fade = FADES[this.mode!][side], rest = 1 - ease(this.since / fade), turns = 1 - ease(this.since / (this.mode === "jab" && side === "R" ? STRIKE_AT : fade));
      if (rest > 0) at.addScaledVector(left.at, rest);
      if (turns > 0) turn.premultiply(q.identity().slerp(left.turn, turns));
    }
    hand.at.copy(at); hand.turn.copy(turn); hand.seen = true;
  }
}
