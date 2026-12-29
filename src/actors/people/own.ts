/**
 * One's own arms in first person. They are the arms of the body that friends see, posed for the eye: every pose says where
 * the grip is, where the far end of the held thing points and which way the elbow lies, in metres to the right of the eye,
 * above it and ahead of it. Shoulders stay out of the picture. The arms are drawn small and close, so they do not dip into walls.
 */
import * as THREE from "three/webgpu";
import { DIG_AT, DIG_SWING, STRIKE_AT, STRIKE_SECONDS, type ActorView, type FrameView } from "../../contract";
import { itemDef } from "../../content/items";
import { itemModel } from "../items";
import { ease } from "../rig/pose";
import type { HandFeel } from "../draw/stage";
import { BowHands } from "./bow-hands";
import { takenBy } from "./carry";
import { workingPoint } from "./contact-point";
import { Grips, type Closed } from "./grip";
import { BRACE, shieldFace, stringGrip } from "./hold";
import type { Moves } from "./kit";
import type { PersonModel } from "./model";
import { handleOf } from "./motion";
import { hideShoulder, BEHIND, rimOf, SLOPE, STEEP, type Lens } from "./shoulder";
import { bend, SOCKET, type Hand } from "./skin";
import { BARE, bowPull, EASY, holdsOf, mixP, RAISES, realHolds, type Hold, type P } from "./hand-poses";
export { holdsOf } from "./hand-poses";

/** How closed that fist is: the fingers curl and one still sees each of them. */
const LOOSE = 0.55;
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
const RIGHT_FIRST = ["R", "L"] as const, BOW_FIRST = ["L", "R"] as const;
/**
 * In the Pixel look one sees no arms, only the bow. It waits at the right like everything else, and to shoot it comes up before the eye:
 * the arrow points at what the plus lies on, and the bar below hides nothing of it. Fist and string keep together.
 */
const BOXY_BOW = { rest: [0.76, -0.2, 0.36], up: [0.13, 0.03, 0.3] } as const satisfies Record<string, P>;
/** A raised shield stands free of the bar in the Pixel look, where everything else is held lower. */
const BOXY_LIFT = 0.17;
/** The ends of what lies in a fist, in its axes: out of the palm, toward the elbow, along the grip. Metres before it is drawn small, measured on the things of all looks. */
const ENDS: Record<"handle" | "bow" | "shield" | "hang" | "thing" | "none", readonly P[]> = {
  handle: [[0, -0.42, 0.6], /* The heel of an axe: drawn back over the shoulder it is what lies furthest ahead. */ [0, -0.43, 0.3], [0, 0.46, 0.6], [0, -0.28, 0.2], [0, 0, 0.97]], bow: [[0, -0.42, 0.39], [0, -0.42, -0.39], [0, 0.28, 0.39], [0, 0.28, -0.39]],
  shield: [[-0.24, -0.29, 0.11], [0.24, -0.29, 0.11], [-0.24, 0.26, 0.11], [0.24, 0.26, 0.11]], /* Straight down, whatever the fist does, so these are in the axes of the view. */ hang: [[-0.3, -0.56, -0.33], [0.3, -0.56, -0.33], [-0.3, 0.1, -0.33], [0.3, 0.1, -0.33]],
  thing: [[0.3, -0.16, 0.21], [0.3, 0.16, 0.21], [0.3, -0.16, -0.11], [0, -0.16, 0.21], [0, -0.16, -0.11], [0.47, 0, 0.19], [0.47, 0, -0.19]], none: [[0, 0, 0.16], [0, -0.08, 0.1]],
};
/** Real: an empty hand that is open reaches ahead with the ends of its fingers. */
const OPEN_ENDS: readonly P[] = [...ENDS.none, [0.03, -0.08, -0.015]];
/** Never smaller than this share, or the lens would cut what is nearest. */
const LEAST = 0.36;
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

interface Arm { rot: [THREE.Quaternion, THREE.Quaternion, THREE.Quaternion]; at: [THREE.Vector3, THREE.Vector3, THREE.Vector3]; on: boolean; grip: number; hangs?: boolean; /** Whether it holds a haft, and whether that is on its way to a target: then the arm gives way and never the fist. */ tool?: boolean; firm?: boolean; /** Real: how steep it may come up into the picture, and how much further than ever its wrist bends for that, see `shoulder.ts`. */ slope?: number; gives?: number;/** Real: how this hand lies round what it holds, and every finger as it is on its way there. */ close: Closed | null; fingers: Map<number, THREE.Quaternion>;
  adjust?: { from: Closed; target: Closed; pose: Closed; time: number };
  /** Real: whether an empty hand closed on a string a frame ago. */ cord?: boolean;
}
const arm = (): Arm => ({ rot: [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()], at: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], on: false, grip: 1, close: null, fingers: new Map() });
/** Real: an empty hand opens and closes at this rate, a second; a fist is shut well before a blow lands and lets go slowly. */
const SHUTS = 42, OPENS = 7;
/** From the fist that strikes to the open hand at rest, in the axes of the fist, and how far it sinks. All of it is gone when the fist is shut, so a blow stays what it was. */
const EASE_TURN = spinOf(BARE, new THREE.Quaternion()).invert().multiply(spinOf(EASY, new THREE.Quaternion())), EASE_BY = new THREE.Vector3(EASY.at[0] - BARE.at[0], EASY.at[1] - BARE.at[1], BARE.at[2] - EASY.at[2]);
/**
 * Real: a fist at rest is turned about the haft in it by this much, in radians, and the haft with it. The eye then looks at the side where
 * thumb and finger ends close the fist, and at the flat of a blade, and not along the heel of the hand onto a bare haft. A head that
 * reaches far stands further `ASIDE`, metres, and turns less if it does so to both sides, or one end of a pick would lie next to the plus.
 * `UPRIGHT`: the haft leans this much less forward, so that the thumb hides what is right below it.
 */
const SHOWN = 0.82, SHOWN_BROAD = 0.5, ASIDE = 0.05, UPRIGHT = 0.1;
/**
 * Real: in an upright picture a fist stands nearly straight ahead, some 20 degrees from where a wide one has it, and a broad head turns
 * less besides. The eye would look along the edge where the fingers end, and at the land between thumb and haft. There the hand alone lies
 * this much further round the haft, in radians. The tool stays where it is, clear of the plus and of a raised shield, and the hand keeps
 * its hold through every blow.
 */
export const FURTHER = 0.58;
/** In a blow the edge leads: that turn is gone well before it lands, at one rate a second, and from `BACK` seconds after the start it comes again at the other. */
const LEADS = 45, SHOWS = 9, BACK = 0.24;
/** Time in seconds to lower the shield visually. Protection stops immediately. */
const LOWERS = 0.16;

/** The middle line of a haft in one's own fist, in the axes of the eye. */
export interface Haft { a: THREE.Vector3; b: THREE.Vector3; thick: number }

/** Works out the arms of one body for this frame and writes them like any other pose. */
export class OwnArms {
  private readonly arms = { R: arm(), L: arm() };
  /** Camera-space pose at interruption. `ends` is the remaining swing time in seconds.
   * On the first frame of recovery, convert `turn` to the offset from the resting pose. */
  private readonly recovery = { at: new THREE.Vector3(), turn: new THREE.Quaternion(), held: null as string | null, left: 0, ends: Infinity, starts: false };
  /** Real: how far the shield is up, 0 to 1 in even time, and in which hand. `aside`: whether the tool beside it is the one that made way for it. */
  private readonly guard = { up: 0, side: null as "R" | "L" | null, held: null as string | null, aside: false };
  /** Real: both hands on a bow, from one thing they do to the next. */
  private readonly archer = new BowHands();
  private readonly eye = new THREE.Quaternion(); private readonly place = new THREE.Vector3(); private zoom = 1;
  private readonly spin = { R: new THREE.Quaternion(), L: new THREE.Quaternion() }; private readonly palm = { R: new THREE.Vector3(), L: new THREE.Vector3() };
  private readonly grips: Grips | null;
  /** Real: how far each empty hand has closed into a fist. */
  private readonly fist = { R: -1, L: -1 };
  /** Real: how far each haft is turned to the eye, 0 to 1. */
  private readonly shown = { R: -1, L: -1 };
  private readonly last = { action: "", time: 0 };
  /** `ms`: how long a frame may work on how a hand lies on a new thing. */
  constructor(readonly model: PersonModel, private readonly moves: Moves, felt = true, private readonly ms = Infinity) {
    // Fit both local and hosted hands to their own skin. Rigid hands retain the simple bend.
    this.grips = felt && model.level === 5 ? Grips.of(model) : null;
  }

  pose(a: ActorView, c: FrameView["camera"], held: string | null, feel: HandFeel["now"], view: { dt?: number; aspect: number; touch: boolean; calm: boolean; /** Metres that are free from the eye along a direction. */ room?: (x: number, y: number, z: number, far: number) => number }): { R: Hand | null; L: Hand | null } {
    const seat = seatOf(view.aspect, view.touch), real = this.model.level === 5, taken = real ? takenBy : handleOf;
    const begins = a.action === "strike" && (this.last.action !== "strike" || a.actionTime < this.last.time);
    const passed = Math.max(0, view.dt ?? (a.actionTime - (a.action === this.last.action ? this.last.time : 0)));
    const dt = Math.min(0.1, passed), up = real ? this.raised(a, held, passed) : 0;
    this.last.action = a.action;
    this.last.time = a.actionTime;
    const bow = handleOf(held) === "bow", pull = bow ? bowPull(a) : 0, archer = real && bow && a.action !== "glide" && a.action !== "rest" && a.action !== "die" ? this.archer.step(a, passed) : null;
    if (!archer) this.archer.forget();
    const drawing = archer?.mode === "draw", lift = drawing ? ease(pull * 4) : 0;
    const holds = real ? realHolds(a, held, seat.tight, lift, up) : holdsOf(a, held, !!held && itemModel(held).sculpt.block !== undefined);
    if (archer) holds.R = archer.shows ? holds.R ?? BARE : null;
    // Behind a raised shield the hands are still. In Real their sway goes and comes with it, not in one frame.
    const speed = Math.hypot(a.vx, a.vz), walks = !view.calm && (a.action === "walk" || a.action === "run" || a.action === "sneak" || a.action === "dig" || (real && a.action === "block")) ? Math.min(1, speed / 4) * (1 - up) : 0;
    const sway = Math.sin(a.stride * Math.PI * 0.62) * 0.017 * walks, bob = -Math.abs(Math.cos(a.stride * Math.PI * 0.62)) * 0.02 * walks, breath = view.calm ? 0 : Math.sin(a.actionTime * 1.5) * 0.0025;
    this.zoom = ZOOM * seat.size; this.grips?.allow(this.ms);
    // Posed for a view of 70 degrees. In others they move along the line of sight until they look the same size.
    const away = 0.5 * (VIEW / Math.tan((Math.min(120, Math.max(30, c.fov)) * Math.PI) / 360) - 1);
    this.eye.setFromEuler(new THREE.Euler(c.pitch, c.yaw, 0, "YXZ"));
    const tall = VIEW / (1 + 2 * away); this.lens = this.model.level > 1 && a.action !== "glide" ? { tall, wide: tall * view.aspect, away } : null;
    const out ={ R: null as Hand | null, L: null as Hand | null };
    // Pose the bow hand first. The string hand must follow its moving nock exactly.
    for (const side of drawing ? BOW_FIRST : RIGHT_FIRST) {
      const one = this.arms[side], h = holds[side], s1 = side === "R" ? 1 : -1; one.on = h !== null;
      if (!h) {
        if (side === "R") this.recovery.left = 0;
        this.grips?.release(side);
        // What is left of the time goes to its plain grip, or the first thing it takes hold of would swing round in it.
        this.grips?.ready(side);
        one.close = null;
        one.adjust = undefined;
        continue;
      }
      const near = side === "R" ? 1 : 0.8;
      const kind = taken(side === "R" || bow ? held : a.offhand);
      one.hangs = kind === "hang"; [one.slope, one.gives] = kind === "handle" ? [STEEP, 0.3] : kind === "shield" ? [BEHIND, 0.2] : [SLOPE, 0];
      // The resting Pixel arm sits far to the right and touch controls lift
      // every hand. Ease those offsets out when crossing the reticle.
      const work = h.contact ?? 0, aim = side === "R" && (a.action === "strike" || a.action === "dig") ? workingPoint(held, this.model.level, a.action) : null;
      const x = h.at[0] * (seat.wide + work * (1 - seat.wide));
      const contact = side === "R" && a.action === "strike" && !aim
        ? ease(Math.min(a.actionTime / STRIKE_AT, (STRIKE_SECONDS - a.actionTime) / .19)) : work;
      // Whoever turns or walks as the tool lands hits what is under the plus all the same: nothing trails behind, and a tool that is still coming up is up.
      const loose = aim ? 1 - work : 1; one.firm = aim !== null; one.tool = kind === "handle";
      this.palm[side].set((x + (sway + feel.x) * near * loose) / (1 - 0.28 * (1 - seat.size) * (1 - work)), h.at[1] + seat.up * (1 - contact) + (bob * near + breath + feel.y * near + feel.dip * DIP - (side === "R" ? feel.draw * 0.42 : 0)) * loose, -h.at[2]);
      if (a.action !== "glide") this.setOff(this.palm[side], side, held, seat, contact);
      if (this.model.level === 1 && a.action === "block" && handleOf(side === "R" ? held : a.offhand) === "shield") this.palm[side].y += BOXY_LIFT * ease(a.actionTime / 0.12);
      if (this.model.level === 1 && bow && a.action !== "glide") { const off = mixP(BOXY_BOW.rest, BOXY_BOW.up, ease(pull * 4)); this.palm[side].set(((h.at[0] + off[0]) * seat.wide + (sway + feel.x) * near) / (0.72 + 0.28 * seat.size), h.at[1] + off[1] + seat.up + bob * near + breath + feel.y * near + feel.dip * DIP, -h.at[2] - off[2]); }
      spinOf(h, this.spin[side]).premultiply(from.setFromAxisAngle(Z.set(0, 0, 1), -feel.roll * 0.5 * loose));
      one.grip = held || side === "L" || a.action === "dig" || a.action === "strike" || a.action === "glide" ? (side === "R" && taken(held) === "thing" ? 0.3 : 1) : LOOSE;
      // A box for an arm would hide what it holds. In the Pixel look one sees the thing alone, as in the games it comes from.
      if (this.model.level === 1 && (side === "R" ? held !== null : true) && a.action !== "glide") one.on = false;
      if (this.grips) {
        const key = side === "L" ? (bow ? held : a.offhand) : bow ? null : held;
        const blow = side === "L" || drawing || a.action === "strike" || a.action === "glide" || (a.action === "dig" && !archer);
        // An empty hand that reaches for a door leaves its rest for the pose of that reach, still open, and comes back to it.
        const busy = a.action === "glide" || a.action === "eat" ? 1 : a.action === "place" ? ease(Math.min(a.actionTime / 0.1, (0.34 - a.actionTime) / 0.14)) : 0;
        this.feel(this.grips, one, side, a.action === "glide" ? null : key ?? null, blow, a.actionTime, dt, view.calm, archer?.cord && side === "R" ? ease(archer.open) : null, 1 - busy, seat.tight > 0.5 ? FURTHER : 0);
        this.show(one, side, seat.tight, side === "R" && (a.action === "dig" || a.action === "place" || a.action === "eat" || (a.action === "strike" && a.actionTime < BACK)), dt, loose);
      }
      if (drawing && side === "R") this.onString(this.archer.pull, seat.tight);
      else if (real && a.action !== "glide") {
        this.frameHand(side, a, kind, seat, contact, lift);
        // A long blade can hide the whole target on a phone. Roll hand and blade
        // together at rest. The swing takes over before the edge reaches the sight.
        if (side === "R" && seat.tight && held && itemDef(held)?.tool?.kind === "sword") {
          const lean = -0.185 * seat.tight * (1 - contact) * (1 - this.guard.up);
          this.spin.R.premultiply(from.setFromAxisAngle(Z.set(0, 0, 1), lean));
        }
      }
      if (aim && work > 0) this.meet(aim, a, held, seat, work);
      else if (real && side === "R" && a.action === "strike" && !aim) {
        if (begins) this.lands = this.landing(one, a, held, kind, seat);
        this.palm.R.z -= away; this.palm.R.multiplyScalar(1 + (this.lands - 1) * contact).z += away;
      }
      if (side === "R" && !archer && (real || one.tool)) this.recover(a, held, dt);
      archer?.settle(side, this.palm[side], this.spin[side]);
      this.solve(one, side, s1, side === "R" ? held !== null : true);
    }
    // Nothing else is to be done now, so the hand that will come up gets its shapes: on the string, and as a fist.
    if (archer && !holds.R && this.grips?.string() && this.grips.empty("R", true)) this.grips.empty("R", false);
    // What is nearer is smaller by the same share, so nobody sees it, and nothing in the hand dips into the wall before somebody's nose.
    if (view.room) this.zoom *= this.fits(away, { R: taken(held) ?? "none", L: taken(bow ? held : a.offhand) ?? "none" }, view.room);
    this.away = away; this.place.set(0, 0, -away * this.zoom).applyQuaternion(this.eye).add(v.set(c.x, c.y, c.z));
    for (const side of ["R", "L"] as const) {
      if (!holds[side]) continue;
      out[side] = { place: this.palm[side].clone().multiplyScalar(this.zoom).applyQuaternion(this.eye).add(this.place), spin: this.eye.clone().multiply(this.spin[side]), zoom: this.zoom, firstPerson: this.model.level };
    }
    if (archer && out.R) out.R.strung = archer.strung;
    return out;
  }
  /** Nobody looked through these eyes a frame ago: hands on a bow do not come from where they were then. */
  fresh(): void { this.archer.forget(); this.guard.up = this.recovery.left = 0; }
  /**
   * Real: how far a shield is up in this frame. The rules only know whether it is, and their clock starts again at every blow that it stops. Here
   * it goes up by that clock, a blow does not drop it, and it comes down from wherever it is. One that was put away, or went to the other hand, starts anew.
   */
  private raised(a: ActorView, held: string | null, passed: number): number {
    const g = this.guard, blocks = a.action === "block", side = handleOf(held) === "shield" ? "R" : handleOf(a.offhand) === "shield" ? "L" : null;
    if (g.side !== side) { g.side = side; g.up = 0; }
    if (blocks) {
      const more = this.last.action !== "block" ? 0 : a.actionTime < this.last.time ? passed : a.actionTime - this.last.time;
      g.up = Math.min(1, Math.max(g.up + more / RAISES, a.actionTime / RAISES));
    } else g.up = Math.max(0, g.up - passed / LOWERS);
    g.aside = blocks || (g.aside && g.held === held); g.held = held;
    return ease(g.up);
  }
  /** Real: the fingers go where the string is on the bow in the other hand. */
  private onString(pull: number, tight: number): void {
    this.spin.R.copy(this.spin.L).multiply(from.setFromAxisAngle(Z.set(0, 0, 1), 0.36 - tight * 0.18));
    stringGrip(pull, this.palm.R).applyQuaternion(this.spin.L).add(this.palm.L);
  }

  private recover(a: ActorView, held: string | null, dt: number): void {
    const r = this.recovery, duration = 0.14;
    if (a.action === "dig" || a.action === "strike") {
      r.at.copy(this.palm.R); r.turn.copy(this.spin.R); r.starts = true;
      r.ends = a.action === "strike" ? STRIKE_SECONDS - a.actionTime : Infinity; r.held = held;
      // A shield does not swing at a block. It is where `raised` has it, and goes up from there without delay.
      r.left = a.action === "dig" && this.guard.side === "R" ? 0 : duration;
    } else if (r.left > 0) {
      // A block may break at any point in a stroke, and a hit, stopped by a shield or not, may cut short a stroke or a blow. Return hand and tool
      // together, but never delay the next strike or a change of equipment. A blow that was over by now is home already.
      const free = a.action === "hurt" || a.action === "block" ? dt < r.ends
        : r.ends === Infinity && (a.action === "idle" || a.action === "walk" || a.action === "run" || a.action === "sneak" || a.action === "jump" || a.action === "fall");
      if (!free || r.held !== held || a.actionTime > duration) { r.left = 0; return; }
      // Close to 180°, recalculating the shortest path to a moving target can
      // reverse the rotation mid-swing. Pick the direction once per recovery.
      if (r.starts) { r.starts = false; r.turn.multiply(from.copy(this.spin.R).invert()); }
      r.left = Math.max(0, r.left - dt);
      const weight = ease(r.left / duration);
      this.palm.R.lerp(r.at, weight);
      this.spin.R.premultiply(from.identity().slerp(r.turn, weight));
    }
  }
  /** Fit the Real hand and its item as a unit, keeping the strike on the sight. */
  private frameHand(side: "R" | "L", a: ActorView, kind: ReturnType<typeof handleOf>, seat: ReturnType<typeof seatOf>, contact: number, lift: number): void {
    const p = this.palm[side], spin = this.spin[side], sign = side === "R" ? 1 : -1;
    if (kind === "shield") spin.multiply(BRACE[side]);
    const narrow = seat.tight * (1 - contact);
    // A tool stands further off in an upright picture and strikes from there: let go of that at the contact, the hand would draw back as it hits.
    if (kind === "handle") p.z -= 0.18 * seat.tight;
    if (narrow > 0) {
      if (kind === "handle") p.addScaledVector(v.set(-sign * 0.008, -0.095, 0), narrow);
      else if (kind === "bow") p.addScaledVector(v.set(-sign * 0.008, -0.045, -0.095), narrow);
      else p.addScaledVector(v.set(-sign * (kind === "shield" ? 0.038 : 0.015), -0.07, -0.08), narrow);
    }
    if (kind === "bow" && side === "L") p.y -= seat.up * lift;
    // Keep the guard outside the raised shield, even when the two share a narrow screen. An edge is on its target all the same.
    const step = ease(this.guard.up) * (1 - contact);
    if (step <= 0) return;
    if (kind === "shield") p.addScaledVector(v.set(sign * 0.024, -0.035, 0), seat.tight * step);
    else if (side === "R" && kind === "handle" && this.guard.side === "L" && this.guard.aside) {
      p.x += step * (0.065 - 0.026 * seat.tight);
      spin.premultiply(from.setFromAxisAngle(Z.set(0, 0, 1), -0.19 * step));
    }
  }
  /** What a look adds to the common places of the hands: Pixel stands off and to the side, Voxel further out. Both let go of it at the contact. */
  private setOff(palm: THREE.Vector3, side: "R" | "L", held: string | null, seat: ReturnType<typeof seatOf>, contact: number): void {
    if (this.model.level === 1) {
      const how = side === "R" && !held ? "bare" : "held", off = how === "bare" ? BOXY_BARE : BOXY;
      palm.add(v.set((off[0] * seat.wide + BOXY_IN[how] * seat.tight) * (side === "R" ? 1 : -1), off[1] + BOXY_LOW[how] * seat.tight, -off[2]).multiplyScalar(1 - contact * .88)).multiplyScalar(1 + BOXY_TIGHT[how] * seat.tight);
    } else if (this.model.level === 3) {
      if (side === "R" && !held) palm.add(v.set(CUBED_BARE[0] * seat.wide, CUBED_BARE[1], -CUBED_BARE[2]));
      palm.multiplyScalar(CUBED);
    }
  }
  /**
   * Brings the working end of a tool onto the line of sight, in whatever look and picture. The blow is an arc of its own that lands somewhere near: by how
   * much it would miss is asked of its pose at the contact, and the hand makes up for a growing part of that as it falls. Drawn toward the sight
   * by where the tool is NOW it would creep into the target; this way it arrives at full speed.
   */
  private meet(aim: THREE.Vector3, a: ActorView, held: string | null, seat: ReturnType<typeof seatOf>, work: number): void {
    const act = { ...a, actionTime: a.action === "dig" ? DIG_SWING + DIG_AT : STRIKE_AT }, h = (this.model.level === 5 ? realHolds(act, held, seat.tight, 0).R : holdsOf(act, held).R)!;
    this.setOff(d.set(h.at[0], h.at[1], -h.at[2]), "R", held, seat, 1);
    e.copy(aim).applyQuaternion(spinOf(h, other)).add(d);
    this.palm.R.x -= e.x * work; this.palm.R.y -= e.y * work;
  }
  private away = 0;
  /** Real: the edges of the picture, and where each sleeve is open. */
  private lens: Lens | null = null; private readonly rims: { R?: THREE.Vector3[]; L?: THREE.Vector3[] } = {};
  /** Real: the share of its way that the blow of now goes, and that of the pose which was solved last. */
  private lands = 1; private goes = 1;
  /**
   * Real: how far this arm reaches when the blow lands. It is asked once, as the blow begins, and the fist keeps to it all the way: it goes out,
   * is furthest at the contact, and comes home. Limited frame by frame it would be furthest before that, and pump.
   */
  private landing(one: Arm, a: ActorView, held: string | null, kind: ReturnType<typeof handleOf>, seat: ReturnType<typeof seatOf>): number {
    const act = { ...a, actionTime: STRIKE_AT }, h = realHolds(act, held, seat.tight, 0).R; if (!h) return 1;
    const palm = this.palm.R.clone(), spin = this.spin.R.clone(), away = this.lens!.away, bare = !kind || kind === "bow";
    this.palm.R.set((h.at[0] * seat.wide) / (1 - 0.28 * (1 - seat.size)), h.at[1], -h.at[2]); spinOf(h, this.spin.R); this.frameHand("R", act, kind, seat, 1, 0);
    const there = this.palm.R.clone(), goes = (share: number): number => { this.palm.R.copy(there).z -= away; this.palm.R.multiplyScalar(share).z += away; this.solve(one, "R", 1, !bare); return this.goes; };
    // From close by the arm comes up steeper, and that lets it go a little further than it seems from afar.
    // A bare fist reaches as far whether its fingers have been measured by now or not. They move its wrist by a centimetre at most, and that is left free.
    const close = one.close; if (bare) one.close = null;
    let share = goes(1), most = 1; if (share < 0.998) for (let n = 0; n < 6; n++) { const mid = (share + most) / 2; if (goes(mid) > 0.998) share = mid; else most = mid; } else share = 1;
    one.close = close; this.palm.R.copy(palm); this.spin.R.copy(spin); return bare && share < 1 ? share - 0.012 : share;
  }
  /** Real: the haft that one holds, the right one if there are two. */
  haft(): Haft | null {
    for (const side of ["R", "L"] as const) {
      const one = this.arms[side], bar = one.on && one.close?.bar; if (!bar) continue;
      const end = (z: number): THREE.Vector3 => { const p = new THREE.Vector3(0, 0, z).applyQuaternion(this.spin[side]).add(this.palm[side]); p.z -= this.away; return p.multiplyScalar(this.zoom); }; return { a: end(bar.from), b: end(bar.to), thick: bar.thick * this.zoom };
    }
    return null;
  }
  /** The share of their size at which the ends of what both hands hold stay on this side of every wall. */
  private fits(away: number, kinds: Record<"R" | "L", keyof typeof ENDS>, room: (x: number, y: number, z: number, far: number) => number): number {
    let share = 1;
    for (const side of ["R", "L"] as const) {
      if (!this.arms[side].on && kinds[side] === "none") continue;
      for (const [x, y, z] of this.model.level === 5 && kinds[side] === "none" ? OPEN_ENDS : ENDS[kinds[side]]) {
        const p = v.set(side === "R" ? x : -x, y, z); if (this.model.level === 5 && kinds[side] === "shield") p.applyQuaternion(shieldFace[side]);
        if (kinds[side] !== "hang") p.applyQuaternion(this.spin[side]);
        p.add(this.palm[side]); p.z -= away;
        const long = p.length() * this.zoom; if (p.z > -0.05) continue;
        p.normalize().applyQuaternion(this.eye);
        const free = room(p.x, p.y, p.z, long + 0.04) - 0.02; if (free < long) share = Math.min(share, free / long);
      }
    }
    return Math.max(LEAST, share);
  }
  /** Real: turns fist and haft together, so nothing changes in how one lies in the other. `loose`: how much of it is left while the edge goes to its target. */
  private show(one: Arm, side: "R" | "L", tight: number, blow: boolean, dt: number, loose: number): void {
    const wide = one.close?.wide, was = this.shown[side], to = wide !== undefined && !blow ? 1 : 0, now = loose * (this.shown[side] = was < 0 || wide === undefined ? to : was + (to - was) * (1 - Math.exp(-dt * (to < was ? LEADS : SHOWS)))), way = side === "R" ? 1 : -1;
    if (wide === undefined || now <= 0) return;
    const broad = ease((wide.both - 0.15) / 0.13);
    const angle = SHOWN + (SHOWN_BROAD - 0.26 * tight - SHOWN) * broad;
    this.spin[side].premultiply(from.setFromAxisAngle(v.set(1, 0, 0), UPRIGHT * now))
      .multiply(from.setFromAxisAngle(v.set(0, 0, 1), way * now * angle));
    this.palm[side].x += way * now * ASIDE * (1 - 0.85 * tight) * ease((wide.most - 0.13) / 0.1);
    this.palm[side].y += 0.055 * now * tight * broad;
  }
  /** Real: lays the hand round what it holds, or lets an empty one open and close. `idle`: how far an empty one is at rest, 0 to 1, whatever its fingers do. `slip`: how far the fingers are open that go to a string or come from it, 0 to 1; null away from any. */
  private feel(grips: Grips, one: Arm, side: "R" | "L", held: string | null, blow: boolean, time: number, dt: number, calm: boolean, slip: number | null, idle: number, more: number): void {
    const nocking = slip !== null;
    const was = this.fist[side], to = blow ? 1 : 0, shut = (this.fist[side] = was < 0 || held ? to : was + (to - was) * (1 - Math.exp(-dt * (to > was ? SHUTS : OPENS))));
    if (!held) grips.release(side);
    const fit = nocking ? grips.string() : held && (grips.on(side, held, more) ?? grips.first(side, held, more) ?? grips.cradle(side, held));
    const fist = fit || grips.empty(side, true);
    const open = held || slip === 0 ? fist : grips.empty(side, false);
    // From the string to a fist for a punch, and back: another hold in the same hand, which goes over into it from whatever its fingers do now.
    const wasClosed = one.close, swaps = !!wasClosed && !held && nocking !== !!one.cord; one.cord = nocking;
    one.close = fist && open && fist;
    if (one.adjust?.target !== fist) one.adjust = undefined;
    // Until it has been measured an empty hand is the plain fist. From there it opens, and does not leap.
    if (!fist || !open) { if (!held) this.fist[side] = 1; return; }
    grips.ready(side);
    // A first fit and its finished grip share this item's bar, or the way it
    // is carried. Ease in the small corrections to the fingers and palm if the
    // item has already risen.
    const same = wasClosed && ((wasClosed.bar && wasClosed.bar === fist.bar) || (wasClosed.carry && wasClosed.carry === fist.carry));
    if (!one.adjust && wasClosed && (same || swaps) && wasClosed !== fist) {
      const before = swaps ? { ...wasClosed, turns: new Map([...one.fingers].map(([bone, turn]) => [bone, turn.clone()])) } : wasClosed;
      one.adjust = { from: before, target: fist, pose: { ...fist, seat: fist.seat.clone(), lean: fist.lean.clone() }, time: 0 };
    }
    let blend = 1;
    if (one.adjust) {
      const { from, pose } = one.adjust;
      one.adjust.time += dt;
      blend = ease(one.adjust.time / 0.09);
      if (blend >= 1) one.adjust = undefined;
      else { pose.seat.lerpVectors(from.seat, fist.seat, blend); pose.lean.slerpQuaternions(from.lean, fist.lean, blend); one.close = pose; }
    }
    for (const [bone, turn] of open.turns) {
      const q = one.fingers.get(bone) ?? new THREE.Quaternion();
      if (held) q.copy(turn);
      else if (slip !== null) q.copy(fist.turns.get(bone)!).slerp(turn, slip);
      else q.copy(turn).slerp(fist.turns.get(bone)!, shut);
      const before = one.adjust?.from.turns.get(bone); if (before) q.copy(before).slerp(other.copy(q), blend);
      one.fingers.set(bone, q);
      // Nobody's fingers are ever quite still. On a haft they are, or they would sink into it.
      const f = this.model.bones[bone].finger!; if (!calm && !held && !nocking) q.multiply(from.setFromAxisAngle(v.set(...f.axis).normalize(), Math.sin(time * (0.9 + f.nth * 0.13) + f.nth * 1.7 + (f.thumb ? 3 : 0)) * 0.016 * (1 - shut) * (f.link ? 1 : 0.6)));
    }
    if (!held && !nocking && side === "R") {
      const rest = (1 - shut) * idle;
      this.spin.R.multiply(from.identity().slerp(EASE_TURN, rest));
      this.palm.R.addScaledVector(EASE_BY, rest);
    }
  }
  private solve(one: Arm, side: "R" | "L", way: number, holding: boolean): void {
    const { J } = this.moves.module, rest = this.model.skeleton.restPos, [a, b, c] = [rest[J[`arm${side}`]]!, rest[J[`forearm${side}`]]!, rest[J[`hand${side}`]]!], socket = one.close?.seat ?? this.model.sockets[`hand${side}`], [q0, q1, q2] = one.rot, [p0, p1, p2] = one.at, palm = this.palm[side];
    q2.copy(this.spin[side]);
    if (one.close?.turn) q2.multiply(from.setFromAxisAngle(v.set(0, 0, 1), way * one.close.turn));
    q2.multiply(from.copy(SOCKET[side]).invert()); if (one.close) q2.multiply(from.copy(one.close.lean).invert());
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
    // The hands of Voxel and Toon have wrists too. Theirs broke by up to 106 degrees under a tool, and a palm still lies as it always did.
    if (this.model.level === 5 || one.tool) {
      // A bent wrist pinches the sleeve that is so close before the eye. First the haft lies aslant in the palm, as it does in anybody's; the wrist
      // gives way by so much and no more; past that the whole forearm comes round, and the shoulder, which nobody sees, with it.
      const toward = new THREE.Vector3(way, 0, 0).applyQuaternion(q2), goes = new THREE.Vector3(), turned = (): number => Math.acos(Math.min(1, Math.max(-1, goes.copy(e).sub(wrist).normalize().dot(toward)))), over = turned() - WRIST;
      // A hand that has felt for the haft lies aslant on it already.
      if (over > 0 && holding && !one.close && this.model.level === 5) { const lean = new THREE.Quaternion().setFromAxisAngle(v.crossVectors(toward, goes).normalize(), Math.min(ASLANT, over)); q2.premultiply(lean); toward.applyQuaternion(lean); reach(); }
      if (turned() > WRIST) {
        const old = s.clone(); goes.addScaledVector(toward, -goes.dot(toward)).normalize().multiplyScalar(Math.sin(WRIST)).addScaledVector(toward, Math.cos(WRIST)); e.copy(wrist).addScaledVector(goes, l2); s.copy(e).addScaledVector(old.sub(e).normalize(), l1);
      }
      // A blow goes further than the arm is long. Its open end stays out of the picture all the same.
      this.goes = 1;
      if (this.lens) {
        const upper = e.clone().sub(s); turnTo(b.clone().sub(a), new THREE.Vector3(0, way, 0), upper, wrist.clone().sub(e).cross(upper).negate(), q0);
        this.goes = hideShoulder({ palm, hand: wrist, elbow: e, shoulder: s, turn: q0 }, toward, WRIST + (one.gives ?? 0), (this.rims[side] ??= rimOf(this.model, side)), this.lens, side === "R" ? 1 : -1, !!one.hangs, one.slope, one.firm || this.model.level !== 5);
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
        q.copy(up).multiply((one.close && one.fingers.get(n)) || local.setFromAxisAngle(axis.set(...b.finger.axis).normalize(), bend(b.finger, one.grip)));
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
