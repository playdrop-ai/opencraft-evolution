/**
 * One's own arms in first person. They are the arms of the body that friends see, posed for the eye: every pose says where
 * the grip is, where the far end of the held thing points and which way the elbow lies, in metres to the right of the eye,
 * above it and ahead of it. Shoulders stay out of the picture. The arms are drawn small and close, so they do not dip into walls.
 */
import * as THREE from "three/webgpu";
import { STRIKE_AT, STRIKE_SECONDS, type ActorView, type FrameView } from "../../contract";
import { itemModel } from "../items";
import { ease } from "../rig/pose";
import type { HandFeel } from "../draw/stage";
import type { Moves } from "./kit";
import type { PersonModel } from "./model";
import { handleOf } from "./motion";
import { bend, SOCKET, type Hand } from "./skin";

type P = readonly [right: number, up: number, ahead: number];
/** `far`: the far end of what the fist holds, or the thumb of an open hand. `back`: toward the elbow. */
interface Hold { at: P; far: P; back: P }
interface Key extends Hold { t: number }
const key = (t: number, at: P, far: P, back: P): Key => ({ t, at, far, back });

const HAFT: Hold = { at: [0.29, -0.245, 0.5], far: [-0.16, 0.84, 0.46], back: [0.2, -0.5, -0.85] };
const PALM: Hold = { at: [0.3, -0.235, 0.6], far: [0.98, 0.06, 0.12], back: [0.12, -0.32, -0.94] };
/** An empty hand is a loose fist with its back to the eye: knuckles ahead, thumb inward, the sleeve behind it. */
const BARE: Hold = { at: [0.33, -0.23, 0.6], far: [-0.75, 0, 0.65], back: [0.42, -0.5, -0.75] };
/** How closed that fist is: the fingers curl and one still sees each of them. */
const LOOSE = 0.55;
/** A whole block is larger than what else lies on a palm, so it is held further off. */
const BLOCK_OFF: P = [-0.02, -0.155, 0.11];
/** The Pixel body is a few boxes. Close to the eye they would fill the corner, so it holds everything further off, lower and to the side. */
const BOXY: P = [0.27, -0.17, 0.32];
/** Its empty arm stands further off still: a box that size right before the eye is a beam and not an arm. */
const BOXY_BARE: P = [0.48, -0.27, 0.74];
/** In an upright picture both stand further in. What is held also stands further off along the line of sight, or the edge would cut a pickaxe in two, and lower, or the end of a torch would hang in the air; the arm stands a little closer, or its cut end would show in a blow. */
const BOXY_IN = { bare: -0.14, held: -0.05 }, BOXY_LOW = { bare: 0, held: -0.09 }, BOXY_TIGHT = { bare: -0.08, held: 0.32 };
/** The Voxel body has broad hands. Everything it does lies this much further out along the same line of sight, so that it looks a fifth smaller. */
const CUBED = 1.24;
/** And its empty hand lies lower and to the side, clear of the bar. */
const CUBED_BARE: P = [0.13, -0.07, 0.02];
const HANG: Hold = { at: [0.22, -0.07, 0.7], far: [-0.7, 0.05, 0.7], back: [0.1, -0.25, -0.96] };
const REST = { handle: HAFT, thing: PALM, hang: HANG, none: BARE } as const;
/** Seconds of one swing; it is the stroke of the body that friends see. */
const SWING = 0.42;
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
const LEFT: Hold = { at: [-0.3, -0.25, 0.5], far: [0.14, 0.86, 0.44], back: [-0.2, -0.5, -0.85] }, LEFT_PALM: Hold = { at: [-0.3, -0.27, 0.54], far: [-0.98, 0.06, 0.12], back: [-0.12, -0.32, -0.94] };
const BOW: Hold = { at: [-0.24, -0.23, 0.52], far: [0.5, 0.82, 0.25], back: [-0.3, -0.2, -0.93] }, AIMED: Hold = { at: [0.1, -0.17, 0.72], far: [0.5, 0.86, 0], back: [0.08, -0.1, -1] };
const STRING: Hold = { at: [0.11, -0.18, 0.61], far: [0.3, 0.95, 0], back: [0.5, -0.4, -0.8] }, CHEEK: Hold = { at: [0.126, -0.2, 0.4], far: [0.3, 0.95, 0], back: [0.6, -0.42, -0.7] };
/**
 * In the Pixel look one sees no arms, only the bow. It waits at the right like everything else, and to shoot it comes up before the eye:
 * the arrow points at what the plus lies on, and the bar below hides nothing of it. Fist and string keep together.
 */
const BOXY_BOW = { rest: [0.76, -0.2, 0.36], up: [0.13, 0.03, 0.3] } as const satisfies Record<string, P>;
/** A raised shield stands free of the bar in the Pixel look, where everything else is held lower. */
const BOXY_LIFT = 0.17;
/** The other hand does the same thing on its own side. */
const mirrored = ({ at, far, back }: Hold): Hold => ({ at: [-at[0], at[1], at[2]], far: [-far[0], far[1], far[2]], back: [-back[0], back[1], back[2]] });
/** The ends of what lies in a fist, in its axes: out of the palm, toward the elbow, along the grip. Metres before it is drawn small, measured on the things of all looks. */
const ENDS: Record<"handle" | "bow" | "shield" | "hang" | "thing" | "none", readonly P[]> = {
  handle: [[0, -0.42, 0.6], [0, 0.46, 0.6], [0, -0.28, 0.2], [0, 0, 0.97]], bow: [[0, -0.42, 0.39], [0, -0.42, -0.39], [0, 0.28, 0.39], [0, 0.28, -0.39]],
  shield: [[-0.24, -0.29, 0.11], [0.24, -0.29, 0.11], [-0.24, 0.26, 0.11], [0.24, 0.26, 0.11]], /* Straight down, whatever the fist does, so these are in the axes of the view. */ hang: [[-0.3, -0.56, -0.33], [0.3, -0.56, -0.33], [-0.3, 0.1, -0.33], [0.3, 0.1, -0.33]],
  thing: [[0.3, -0.16, 0.21], [0.3, 0.16, 0.21], [0.3, -0.16, -0.11], [0, -0.16, 0.21], [0, -0.16, -0.11], [0.47, 0, 0.19], [0.47, 0, -0.19]], none: [[0, 0, 0.16], [0, -0.08, 0.1]],
};
/** Never smaller than this share, or the lens would cut what is nearest. */
const LEAST = 0.36;
/** Both fists on the bar of a glider, just inside the upper edge. */
const BAR = { R: { at: [0.3, 0.21, 0.52], far: [1, 0.05, 0], back: [0.25, -0.95, -0.1] }, L: { at: [-0.3, 0.21, 0.52], far: [-1, 0.05, 0], back: [-0.25, -0.95, -0.1] } } as const satisfies Record<string, Hold>;

const mixP = (a: P, b: P, k: number): P => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const mix = (a: Hold, b: Hold, k: number): Hold => (k <= 0 ? a : k >= 1 ? b : { at: mixP(a.at, b.at, k), far: mixP(a.far, b.far, k), back: mixP(a.back, b.back, k) });
function track(keys: readonly Key[], t: number): Hold {
  for (let i = 1; i < keys.length; i++) if (t < keys[i].t) return mix(keys[i - 1], keys[i], ease((t - keys[i - 1].t) / (keys[i].t - keys[i - 1].t)));
  return keys[keys.length - 1];
}

const moved = (h: Hold, by: P): Hold => ({ ...h, at: [h.at[0] + by[0], h.at[1] + by[1], h.at[2] + by[2]] });

/** What the arms are asked for: the right one, the left one, or neither. Pure, so that tests can read it. */
export function holdsOf(a: Pick<ActorView, "action" | "actionTime" | "draw" | "offhand">, held: string | null, block = false): { R: Hold | null; L: Hold | null } {
  const all = holds(a, held);
  return block && all.R && a.action !== "glide" ? { R: moved(all.R, BLOCK_OFF), L: all.L } : all;
}
function holds(a: Pick<ActorView, "action" | "actionTime" | "draw" | "offhand">, held: string | null): { R: Hold | null; L: Hold | null } {
  const { action, actionTime: t } = a, off = handleOf(a.offhand), how = handleOf(held), kind = how === "handle" || how === "hang" ? how : how ? "thing" : "none", draw = how === "bow" ? Math.max(a.draw ?? 0, action === "shoot" ? 1 - ease(t / 0.2) : 0) : 0;
  if (action === "rest" || action === "die") return { R: null, L: null };
  if (action === "glide") return BAR;
  if (action === "strike" && (how === "bow" || how === "shield")) {
    // The bow stays in the left hand for a quick jab. A held shield
    // follows the striking hand and returns to its starting pose.
    if (how === "bow") return { L: BOW, R: track(MOVES["strike none"], Math.min(t, STRIKE_SECONDS)) };
    const k = ease(Math.min(t / STRIKE_AT, (STRIKE_SECONDS - t) / (STRIKE_SECONDS - STRIKE_AT)));
    return { R: moved(mirrored(SHIELD), [-.35 * k, .22 * k, .24 * k]), L: off ? LEFT_PALM : null };
  }
  if (how === "bow") { const up = ease(draw * 4); return { L: mix(BOW, AIMED, up), R: draw > 0 ? mix(STRING, CHEEK, draw) : null }; }
  const shield = mix(SHIELD, RAISED, action === "block" ? ease(t / 0.12) : 0);
  const L = off === "shield" && how !== "shield" ? shield : off === "shield" ? SHIELD : off === "handle" ? LEFT : off ? LEFT_PALM : null;
  const move = action === "eat" ? MOVES.eat : action === "dig" || action === "strike" || action === "place" ? MOVES[`${action} ${kind}`] ?? MOVES[`dig ${kind}`] ?? MOVES["place thing"] : null;
  if (how === "shield" && (!move || action !== "eat")) return { R: mirrored(shield), L };
  if (!move) return { R: REST[kind], L };
  const long = move[move.length - 1].t, goesOn = action === "dig" || action === "eat", now = track(move, goesOn ? t % long : Math.min(t, long));
  // The first swing starts from where the hand is.
  return { R: mix(REST[kind], now, goesOn ? ease(t / 0.09) : 1), L };
}

/** How the picture places them: smaller in a narrow one, further in, and above the buttons of a touch screen. */
export function seatOf(aspect: number, touch: boolean): { size: number; wide: number; up: number; /** 0 in a wide picture, 1 in an upright one. */ tight: number } {
  const k = ease((aspect - 0.6) / 0.9);
  return { size: 0.66 + 0.26 * k, wide: Math.min(1.12, (0.4 + 0.6 * k) * Math.max(1, Math.min(1.12, aspect / 1.78))), up: touch ? 0.05 + 0.06 * (1 - k) : 0, tight: 1 - k };
}
/** How far a hand leans over against its forearm, in radians, and how far a haft may lie aslant in the palm before that. */
const WRIST = 0.6, ASLANT = 0.45;
/** How far a landing moves the hands, for each unit of `dip`, which comes to 0.9 after a fall of one block: a little down, as the comment at `HandFeel` says. */
const DIP = -0.05;
const ZOOM = 0.4, VIEW = Math.tan((35 * Math.PI) / 180);
const REACH = { R: new THREE.Vector3(0.24, -0.5, 0.05), L: new THREE.Vector3(-0.24, -0.5, 0.05) }, POLE = { R: new THREE.Vector3(0.6, -0.8, 0.1), L: new THREE.Vector3(-0.6, -0.8, 0.1) };

const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), m = new THREE.Matrix4(), v = new THREE.Vector3(), w = new THREE.Vector3(), d = new THREE.Vector3(), e = new THREE.Vector3(), s = new THREE.Vector3();
const spinOf = ({ far, back }: Hold, out: THREE.Quaternion): THREE.Quaternion => {
  Z.set(far[0], far[1], -far[2]).normalize(); Y.set(back[0], back[1], -back[2]); X.crossVectors(Y, Z).normalize(); Y.crossVectors(Z, X);
  return out.setFromRotationMatrix(m.makeBasis(X, Y, Z));
};
const from = new THREE.Quaternion(), other = new THREE.Quaternion();
/** The turn that takes one direction with a second one beside it to another such pair. */
const turnTo = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, f: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion => {
  const frame = (x: THREE.Vector3, y: THREE.Vector3, q: THREE.Quaternion) => { X.copy(x).normalize(); Z.crossVectors(X, y).normalize(); Y.crossVectors(Z, X); return q.setFromRotationMatrix(m.makeBasis(X, Y, Z)); };
  frame(a, b, from).invert(); return frame(c, f, out).multiply(from);
};

interface Arm { rot: [THREE.Quaternion, THREE.Quaternion, THREE.Quaternion]; at: [THREE.Vector3, THREE.Vector3, THREE.Vector3]; on: boolean; grip: number; hangs?: boolean }
const arm = (): Arm => ({ rot: [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()], at: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], on: false, grip: 1 });

/** Works out the arms of one body for this frame and writes them like any other pose. */
export class OwnArms {
  private readonly arms = { R: arm(), L: arm() };
  private readonly eye = new THREE.Quaternion(); private readonly place = new THREE.Vector3(); private zoom = 1;
  private readonly spin = { R: new THREE.Quaternion(), L: new THREE.Quaternion() }; private readonly palm = { R: new THREE.Vector3(), L: new THREE.Vector3() };
  constructor(readonly model: PersonModel, private readonly moves: Moves) {}

  pose(a: ActorView, c: FrameView["camera"], held: string | null, feel: HandFeel["now"], view: { aspect: number; touch: boolean; calm: boolean; /** Metres that are free from the eye along a direction. */ room?: (x: number, y: number, z: number, far: number) => number }): { R: Hand | null; L: Hand | null } {
    const seat = seatOf(view.aspect, view.touch), holds = holdsOf(a, held, held !== null && itemModel(held).sculpt.block !== undefined), speed = Math.hypot(a.vx, a.vz), walks = !view.calm && (a.action === "walk" || a.action === "run" || a.action === "sneak" || a.action === "dig") ? Math.min(1, speed / 4) : 0;
    const sway = Math.sin(a.stride * Math.PI * 0.62) * 0.017 * walks, bob = -Math.abs(Math.cos(a.stride * Math.PI * 0.62)) * 0.02 * walks, breath = view.calm ? 0 : Math.sin(a.actionTime * 1.5) * 0.0025;
    const bow = handleOf(held) === "bow", pull = bow ? Math.max(a.draw ?? 0, a.action === "shoot" ? 1 - ease(a.actionTime / 0.2) : 0) : 0;
    this.zoom = ZOOM * seat.size;
    // Posed for a view of 70 degrees. In others they move along the line of sight until they look the same size.
    const away = 0.5 * (VIEW / Math.tan((Math.min(120, Math.max(30, c.fov)) * Math.PI) / 360) - 1);
    this.eye.setFromEuler(new THREE.Euler(c.pitch, c.yaw, 0, "YXZ"));
    const out = { R: null as Hand | null, L: null as Hand | null };
    for (const side of ["R", "L"] as const) {
      const one = this.arms[side], h = holds[side], s1 = side === "R" ? 1 : -1; one.on = h !== null;
      if (!h) continue;
      const x = h.at[0] * seat.wide, near = side === "R" ? 1 : 0.8; one.hangs = side === "R" && handleOf(held) === "hang";
      // The resting Pixel arm sits far to the right and touch controls lift
      // every hand. Ease those offsets out when crossing the reticle.
      const contact = side === "R" && a.action === "strike"
        ? ease(Math.min(a.actionTime / STRIKE_AT, (STRIKE_SECONDS - a.actionTime) / .19)) : 0;
      this.palm[side].set((x + (sway + feel.x) * near) / (0.72 + 0.28 * seat.size), h.at[1] + seat.up * (1 - contact) + bob * near + breath + feel.y * near + feel.dip * DIP - (side === "R" ? feel.draw * 0.42 : 0), -h.at[2]);
      if (this.model.level === 1 && a.action !== "glide") {
        const how = side === "R" && !held ? "bare" : "held", off = how === "bare" ? BOXY_BARE : BOXY;
        this.palm[side].add(v.set((off[0] * seat.wide + BOXY_IN[how] * seat.tight) * s1, off[1] + BOXY_LOW[how] * seat.tight, -off[2]).multiplyScalar(1 - contact * .88)).multiplyScalar(1 + BOXY_TIGHT[how] * seat.tight);
      }
      if (this.model.level === 1 && a.action === "block" && handleOf(side === "R" ? held : a.offhand) === "shield") this.palm[side].y += BOXY_LIFT * ease(a.actionTime / 0.12);
      if (this.model.level === 3 && a.action !== "glide") { if (side === "R" && !held) this.palm[side].add(v.set(CUBED_BARE[0] * seat.wide, CUBED_BARE[1], -CUBED_BARE[2])); this.palm[side].multiplyScalar(CUBED); }
      if (this.model.level === 1 && bow && a.action !== "glide") { const off = mixP(BOXY_BOW.rest, BOXY_BOW.up, ease(pull * 4)); this.palm[side].set(((h.at[0] + off[0]) * seat.wide + (sway + feel.x) * near) / (0.72 + 0.28 * seat.size), h.at[1] + off[1] + seat.up + bob * near + breath + feel.y * near + feel.dip * DIP, -h.at[2] - off[2]); }
      spinOf(h, this.spin[side]).premultiply(from.setFromAxisAngle(Z.set(0, 0, 1), -feel.roll * 0.5));
      one.grip = held || side === "L" || a.action === "dig" || a.action === "strike" || a.action === "glide" ? (side === "R" && handleOf(held) === "thing" ? 0.3 : 1) : LOOSE;
      // A box for an arm would hide what it holds. In the Pixel look one sees the thing alone, as in the games it comes from.
      if (this.model.level === 1 && (side === "R" ? held !== null : true) && a.action !== "glide") one.on = false;
      this.solve(one, side, s1, side === "R" ? held !== null : true);
    }
    // What is nearer is smaller by the same share, so nobody sees it, and nothing in the hand dips into the wall before somebody's nose.
    if (view.room) this.zoom *= this.fits(away, { R: handleOf(held) ?? "none", L: handleOf(bow ? held : a.offhand) ?? "none" }, view.room);
    this.place.set(0, 0, -away * this.zoom).applyQuaternion(this.eye).add(v.set(c.x, c.y, c.z));
    for (const side of ["R", "L"] as const) {
      if (!holds[side]) continue;
      out[side] = { place: this.palm[side].clone().multiplyScalar(this.zoom).applyQuaternion(this.eye).add(this.place), spin: this.eye.clone().multiply(this.spin[side]), zoom: this.zoom };
    }
    return out;
  }
  /** The share of their size at which the ends of what both hands hold stay on this side of every wall. */
  private fits(away: number, kinds: Record<"R" | "L", keyof typeof ENDS>, room: (x: number, y: number, z: number, far: number) => number): number {
    let share = 1;
    for (const side of ["R", "L"] as const) {
      if (!this.arms[side].on && kinds[side] === "none") continue;
      for (const [x, y, z] of ENDS[kinds[side]]) {
        const p = v.set(side === "R" ? x : -x, y, z); if (kinds[side] !== "hang") p.applyQuaternion(this.spin[side]);
        p.add(this.palm[side]); p.z -= away;
        const long = p.length() * this.zoom; if (p.z > -0.05) continue;
        p.normalize().applyQuaternion(this.eye);
        const free = room(p.x, p.y, p.z, long + 0.04) - 0.02; if (free < long) share = Math.min(share, free / long);
      }
    }
    return Math.max(LEAST, share);
  }
  private solve(one: Arm, side: "R" | "L", way: number, holding: boolean): void {
    const { J } = this.moves.module, rest = this.model.skeleton.restPos, [a, b, c] = [rest[J[`arm${side}`]]!, rest[J[`forearm${side}`]]!, rest[J[`hand${side}`]]!], socket = this.model.sockets[`hand${side}`], [q0, q1, q2] = one.rot, [p0, p1, p2] = one.at, palm = this.palm[side];
    q2.copy(this.spin[side]).multiply(from.copy(SOCKET[side]).invert());
    if (this.model.level === 1) {
      // One stiff box from beyond the corner of the picture. The back of the hand and the sleeve look up and inward, to the eye.
      if (holding) d.copy(palm).sub(s.set(way * 0.8, -0.8, -0.3)).normalize(); else d.set(way * -0.36, 0.64, -0.7).normalize();
      turnTo(v.set(-way, 0, 0), w.set(0, 1, 0), d, e.set(-way * (holding ? 0.35 : 0.5), 1, 0.2), q0);
      // With a thing before it the arm lies a little under it. Empty and raised to a blow it sinks, or its cut end would show.
      p0.copy(palm).sub(v.copy(c).add(socket).applyQuaternion(q0)); if (holding) p0.add(v.set(way * 0.02, -0.025, 0)); else p0.y -= Math.max(0, palm.y + 0.5) * 0.7;
      q1.copy(q0); q2.copy(q0); p1.copy(p0); p2.copy(p0);
      return;
    }
    const l1 = a.distanceTo(b), l2 = b.distanceTo(c), long = (l1 + l2) * 0.985, wrist = w;
    const reach = (): void => {
      // What hangs from a fist would hide behind an arm that comes from below, so that arm comes from the side.
      if (one.hangs) s.set(way * 0.8, -0.4, 0.1); else s.copy(REACH[side]);
      wrist.copy(palm).sub(v.copy(socket).applyQuaternion(q2));
      d.copy(wrist).sub(s); if (d.length() > long) { s.copy(wrist).addScaledVector(d.normalize(), -long); d.copy(wrist).sub(s); }
      const far = Math.max(d.length(), Math.abs(l1 - l2) + 0.02); d.normalize();
      // Where the elbow is: on the ring between shoulder and wrist, toward the pole.
      const along = (l1 * l1 - l2 * l2 + far * far) / (2 * far), high = Math.sqrt(Math.max(0, l1 * l1 - along * along)); e.copy(POLE[side]).addScaledVector(d, -POLE[side].dot(d)).normalize().multiplyScalar(high).addScaledVector(d, along).add(s);
    };
    reach();
    if (this.model.level === 5) {
      // A bent wrist pinches the sleeve that is so close before the eye. First the haft lies aslant in the palm, as it does in anybody's; the wrist
      // gives way by so much and no more; past that the whole forearm comes round, and the shoulder, which nobody sees, with it.
      const toward = new THREE.Vector3(0, 1, 0).applyQuaternion(this.spin[side]), goes = new THREE.Vector3(), turned = (): number => Math.acos(Math.min(1, Math.max(-1, goes.copy(e).sub(wrist).normalize().dot(toward)))), over = turned() - WRIST;
      if (over > 0 && holding) { const lean = new THREE.Quaternion().setFromAxisAngle(v.crossVectors(toward, goes).normalize(), Math.min(ASLANT, over)); q2.premultiply(lean); toward.applyQuaternion(lean); reach(); }
      if (turned() > WRIST) {
        const old = s.clone(); goes.addScaledVector(toward, -goes.dot(toward)).normalize().multiplyScalar(Math.sin(WRIST)).addScaledVector(toward, Math.cos(WRIST)); e.copy(wrist).addScaledVector(goes, l2); s.copy(e).addScaledVector(old.sub(e).normalize(), l1);
      }
    }
    const wr = wrist.clone(), el = e.clone(), sh = s.clone(), upper = el.clone().sub(sh), lower = wr.clone().sub(el), hinge = new THREE.Vector3().crossVectors(upper, lower), up = new THREE.Vector3(0, way, 0);
    // The upper arm turns with the hinge of the elbow. The forearm shares the twist of the hand, half of it at the elbow and half at the wrist.
    turnTo(b.clone().sub(a), up, upper, hinge, q0); turnTo(c.clone().sub(b), up, lower, hinge, q1);
    turnTo(c.clone().sub(b), up, lower, up.clone().applyQuaternion(q2), other); q1.slerp(other, 0.5);
    p0.copy(sh).sub(v.copy(a).applyQuaternion(q0)); p1.copy(el).sub(v.copy(b).applyQuaternion(q1)); p2.copy(wr).sub(v.copy(c).applyQuaternion(q2));
  }
  /** Three rows for each bone. What does not belong to an arm that shows goes to a point behind the eye. */
  write(out: Float32Array, at: number): void {
    const { bones } = this.model, turns: THREE.Quaternion[] = [], places: THREE.Vector3[] = [], full = new THREE.Quaternion(), p = new THREE.Vector3(), local = new THREE.Quaternion(), axis = new THREE.Vector3();
    bones.forEach((b, n) => {
      const i = at + n * 12, side = b.finger ? (b.finger.side > 0 ? "L" : "R") : b.name.endsWith("L") ? "L" : "R", one = this.arms[side], part = /^(forearm|hand)/.exec(b.name)?.[1];
      const q = (turns[n] = new THREE.Quaternion()), o = (places[n] = new THREE.Vector3());
      if (b.finger) {
        const up = turns[b.parent] ?? one.rot[2], base = places[b.parent] ?? one.at[2];
        q.copy(up).multiply(local.setFromAxisAngle(axis.set(...b.finger.axis).normalize(), bend(b.finger, one.grip)));
        o.set(...b.at).applyQuaternion(up).add(base).sub(v.set(...b.at).applyQuaternion(q));
      } else { const k = part === "hand" ? 2 : part === "forearm" ? 1 : 0; q.copy(one.rot[k]); o.copy(one.at[k]); }
      const k = one.on && (b.finger || /^(shoulder|arm|forearm|hand|spine2)/.test(b.name)) ? this.zoom : 0;
      full.copy(this.eye).multiply(q); p.copy(o).multiplyScalar(k).applyQuaternion(this.eye).add(k ? this.place : v.set(0, 0, 0.3).applyQuaternion(this.eye).add(this.place));
      const { x, y, z, w: r } = full;
      out[i] = (1 - 2 * (y * y + z * z)) * k; out[i + 1] = 2 * (x * y - z * r) * k; out[i + 2] = 2 * (x * z + y * r) * k; out[i + 3] = p.x;
      out[i + 4] = 2 * (x * y + z * r) * k; out[i + 5] = (1 - 2 * (x * x + z * z)) * k; out[i + 6] = 2 * (y * z - x * r) * k; out[i + 7] = p.y;
      out[i + 8] = 2 * (x * z - y * r) * k; out[i + 9] = 2 * (y * z + x * r) * k; out[i + 10] = (1 - 2 * (x * x + y * y)) * k; out[i + 11] = p.z;
    });
  }
}
