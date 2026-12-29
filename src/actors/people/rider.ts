/**
 * Somebody on a horse. The layer sets the hips on the back of the mount and turns them the way it goes; what the body makes of that is
 * laid over the pose of the kit here. The horse is posed once more for it, so that shins lie at its sides and fists at its withers
 * wherever it has them now. At a walk one sits. In a gallop the hips leave the saddle, knees and hips take the blows, the back folds as
 * the forehand comes up and opens as it goes down, and the head stays with what the eyes are on.
 */
import * as THREE from "three/webgpu";
import type { ActorView } from "../../contract";
import { horse } from "../beasts";
import { PaceMemory, type Pace } from "../beasts/pace";
import { clamp01, lerp, Pose, rotQ, TAU } from "../rig/pose";
import type { V3 } from "../sculpt/prims";
import { carriedBy } from "./hold";
import type { Mover } from "./motion";

type Side = "R" | "L";
/** An arm as the kit had it, seen from the shoulder. */
interface Held { hand: THREE.Vector3; elbow: THREE.Vector3; turn: THREE.Quaternion }
interface Ride {
  /** Of the view a frame ago. */
  time: number; stride: number; action: string;
  /** Seconds in the saddle, and how far the body has settled into it. */
  clock: number; settled: number;
  readonly own: PaceMemory; drawn: Pace | null;
  /** How much of a gallop the body is in, how much of a race, and how far it leans into a bend. A horse may stop at a wall within a frame, and nobody's back does. */
  run: number; fast: number; roll: number;
  /** 1 for a hand that has nothing to do but hold on, and what the other one last did. `beside`: what it carries stays out of the horse's neck. */
  readonly free: Record<Side, number>; readonly held: Record<Side, Held>; beside: number;
}
const RAD = Math.PI / 180, SIDES = ["R", "L"] as const;
/** Seconds until a body has settled, and until a hand has gone over to a tool or back to the reins; a blow does not wait that long. How fast the seat follows the gait. */
const SETTLES = 0.35, HANDS = 0.24, BLOW = 0.07, SEAT = 6;
/** The middle of the hips over the back of the horse: `people` seats them that high. */
const SEATED = 0.09;
/**
 * By level, metres from the middle of the horse: a fist at its withers, a shin at its side; how far the knee turns out, and how long the leg
 * hangs. Classic limbs are boxes, cubes are thick, and so are the necks they hold on to.
 */
const ASTRIDE: Readonly<Record<number, readonly [fist: number, shin: number, knee: number, long: number]>> = { 1: [0.32, 0.52, 0.62, 1], 3: [0.225, 0.45, 1.3, 0.86], 4: [0.135, 0.365, 0.78, 1], 5: [0.155, 0.32, 0.5, 1] };
/** Height of the fists and how far ahead they are, in the space of the horse at rest: at a walk, and given forward in a gallop. */
const WITHERS = [1.72, 0.45] as const, GIVEN = [1.715, 0.55] as const;
/** A hand that carries something comes no closer to the middle of the neck, metres. */
const CLEAR = 0.33;
/** Short arms take the reins shorter: no wrist is further from its shoulder than this share of the arm, and it slows down over so many metres before. Classic arms are stiff. */
const REACH = 0.89, SOFT = 0.03;

const rides = new WeakMap<Mover, Ride>(), under = new Pose(horse.bones), zoom = horse.fit!.zoom, saddle = horse.seat!;
const bone = (name: string): number => horse.bones.findIndex((b) => b.name === name), CHEST = bone("chest"), NECK = bone("neck");
const smooth = (a: number, b: number, x: number): number => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const v = new THREE.Vector3(), w = new THREE.Vector3(), seat = new THREE.Vector3(), goal = new THREE.Vector3(), pole = new THREE.Vector3(), ahead = new THREE.Vector3(), up = new THREE.Vector3(), rest = new THREE.Vector3(), carried = new THREE.Vector3();
const q = new THREE.Quaternion(), r = new THREE.Quaternion(), s = new THREE.Quaternion(), body = new THREE.Quaternion(), grip = new THREE.Quaternion(), gaze = new THREE.Quaternion(), e = new THREE.Euler(), m = new THREE.Matrix4();
const was = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];

const arm = (): Held => ({ hand: new THREE.Vector3(), elbow: new THREE.Vector3(), turn: new THREE.Quaternion() });
const rideOf = (mover: Mover): Ride => {
  let ride = rides.get(mover);
  if (!ride) rides.set(mover, (ride = { time: NaN, stride: 0, action: "", clock: 0, settled: 0, own: new PaceMemory(), drawn: null, run: 0, fast: 0, roll: 0, free: { R: 1, L: 1 }, held: { R: arm(), L: arm() }, beside: 1 }));
  return ride;
};
/** Goes from 0 to 1 or back in even steps, which `smooth` then rounds off. */
const toward = (now: number, on: boolean, by: number): number => clamp01(now + (on ? by : -by));
/**
 * Hands over the steps of the mount as it is drawn in this frame, before the rider moves. The legs of an animal are added up from frame to
 * frame, from a start of their own (see beasts/pace.ts): its metres alone tell how often they go, and never where they are.
 */
export function keepStep(mover: Mover, drawn: Pace): void { rideOf(mover).drawn = drawn; }

/** A point of the horse as it stands now, in the space of the rider: from its own ground, so that two of them can be compared. */
function onHorse(b: number, at: V3, out: THREE.Vector3): THREE.Vector3 {
  const { q: turn, p } = under.global(b), from = horse.bones[b].at, o = rotQ(turn, [at[0] - from[0], at[1] - from[1], at[2] - from[2]]);
  return out.set(p[0] + o[0], p[1] + o[1], p[2] + o[2]).multiplyScalar(zoom);
}

/** Comes after the pose of the kit. `speed` is how fast the mount goes over the ground; `a.stride`, its way in metres, only counts the steps where `keepStep` told none. */
export function applyRiding(mover: Mover, a: ActorView, speed: number): void {
  const { model: { skeleton, sockets, level }, pose, fk, moves: { module: { J, solveLimb } } } = mover, { rot } = pose, ride = rideOf(mover), [fist, shin, knee, long] = ASTRIDE[level] ?? ASTRIDE[5];

  // How long ago the last frame was. Whoever comes back to the reins from other work settles anew.
  const past = a.actionTime - ride.time, anew = !(past >= 0), dt = anew ? 0 : Math.min(past, 0.1), went = a.stride - ride.stride, begins = (anew && (ride.action === a.action || !ride.action)) || past > 0.5;
  ride.settled = begins ? clamp01(a.actionTime / SETTLES) : Math.min(1, ride.settled + dt / SETTLES);
  ride.clock += anew ? 0 : past; ride.time = a.actionTime; ride.stride = a.stride; ride.action = a.action;
  const pace = ride.drawn ?? ride.own.step(ride.clock, 0, a.yaw - mover.aside, speed, a.vy, Math.abs(a.vy) > 0.6, (at) => (dt > 0 && went > 0 && went < 3 ? (horse.paces!(at) / Math.max(at, 0.1)) * (went / dt) : 0));
  ride.drawn = null;
  const busy = carriedBy({ held: a.held, offhand: a.offhand, action: "ride" }).map((c) => c.side), works = a.action !== "ride", by = begins ? 1 : dt / (works ? BLOW : HANDS);
  const free: Record<Side, boolean> = { R: !works && !busy.includes("R"), L: !busy.includes("L") && a.action !== "shoot" && a.action !== "block" };
  for (const side of SIDES) ride.free[side] = toward(ride.free[side], free[side], by);
  ride.beside = toward(ride.beside, !works, by);

  // The horse goes over from walk to gallop between these speeds, and so does its rider. `beat` is 1 at that point of the stride.
  const near = begins ? 1 : 1 - Math.exp(-SEAT * dt);
  ride.run += (smooth(1.9, 6.6, pace.speed) - ride.run) * near; ride.fast += (smooth(7.6, 9.5, pace.speed) - ride.fast) * near;
  const { run, fast } = ride, walk = clamp01(pace.speed) * (1 - run), show = smooth(0, 1, ride.settled), turn = pace.phase * TAU, beat = (at: number): number => Math.cos(turn - at * TAU);
  horse.animate(under.reset(), { action: "run", t: 0, stride: 0, speed: pace.speed, rise: pace.rise, pitch: 0, hurt: 0, tint: 0, pace });
  body.set(...under.global(saddle.bone).q); e.setFromQuaternion(body, "YXZ");
  ride.roll += (e.z - ride.roll) * near;
  const nose = e.x, { roll } = ride, leap = Math.max(-11, Math.min(13, pace.rise * 1.6)) * pace.air;
  onHorse(saddle.bone, saddle.at, seat);

  // What the kit made of the eyes, and of an arm that has work. One that comes back from it sets out from where it was.
  fk.compute(skeleton, pose); gaze.copy(fk.rot[J.head]!);
  for (const side of SIDES) if (!free[side]) { const k = ride.held[side], top = fk.pos[J[`arm${side}`]]!; k.hand.copy(fk.pos[J[`hand${side}`]]!).sub(top); k.elbow.copy(fk.pos[J[`forearm${side}`]]!).sub(top).addScaledVector(k.hand, -0.5).normalize(); k.turn.copy(fk.rot[J[`hand${side}`]]!); }

  // Hips: over the saddle in a gallop, where they go up and down less than it does. Whoever has a tool in hand sits up for it.
  const tall = 0.7 + 0.3 * smooth(0, 1, Math.min(ride.free.R, ride.free.L)), fold = (1 + 21 * run + 8 * fast) * tall + 4 * run * beat(0.94) + 1.2 * walk * Math.cos(2 * turn) + leap;
  v.set(0, SEATED + run * (0.055 - 0.045 * beat(0.4)) + 0.05 * pace.air, run * (0.012 * beat(0.2) - 0.03)).applyQuaternion(body); v.y -= SEATED;
  pose.root.lerp(v, show);
  rot[J.hips]!.slerp(q.setFromEuler(e.set(fold * 0.5 * RAD + nose * 0.35, 0, roll * 0.85, "YXZ")), show);
  // The blow runs up the back: each joint gives a little later than the one below. The shoulders come round with a look aside, and go further into a bend than the horse.
  [J.spine, J.spine1, J.spine2].forEach((j, n) => rot[j]!.premultiply(q.setFromEuler(e.set((fold / 6 + 0.9 * run * beat(1 + 0.05 * n)) * show * RAD, (mover.aside * 0.25 * show) / 3, (roll * 0.6 * show) / 3, "YXZ"))));
  fk.compute(skeleton, pose);
  // The neck takes half of what the back did, the head the rest.
  r.copy(fk.rot[J.head]!).invert().premultiply(gaze); if (r.w < 0) r.set(-r.x, -r.y, -r.z, -r.w);
  s.identity().slerp(r, 0.45).multiply(fk.rot[J.neck]!); rot[J.neck]!.copy(q.copy(fk.rot[J.spine2]!).invert()).multiply(s);
  q.identity().slerp(r, 0.94).multiply(fk.rot[J.head]!); rot[J.head]!.copy(s.invert()).multiply(q);

  /** Bends a limb to `goal`, lets `end` turn what is at the end of it, and hands it over as far as the body has settled. */
  const solve = (top: number): void => { solveLimb(skeleton, pose, fk, top, goal, pole); fk.compute(skeleton, pose); };
  const bend = (top: number, end: () => void): void => {
    for (let i = 0; i < 3; i++) was[i].copy(rot[top + i]!);
    solve(top); end();
    if (show < 1) for (let i = 0; i < 3; i++) rot[top + i]!.copy(q.copy(was[i]).slerp(rot[top + i]!, show));
  };
  fk.compute(skeleton, pose);
  const hips = skeleton.restPos[J.hips]!, leg = skeleton.offset[J.legL]!.length() + skeleton.offset[J.footL]!.length();
  for (const side of SIDES) {
    const out = side === "L" ? 1 : -1, top = J[`upLeg${side}`];
    // Shins hang at the sides of the horse and stay there. Between them and the hips the knee gives.
    // A classic leg has no knee: it lies over the edge of the back and points ahead.
    if (level === 1) goal.set(out * shin, -0.1, 0.36);
    else goal.set(out * shin, SEATED + skeleton.restPos[top]!.y - hips.y - leg * long * lerp(0.79, 0.665, run), lerp(0.05, -0.03, run));
    goal.applyQuaternion(body).add(hips); goal.y -= SEATED;
    pole.set(out * knee, 0.3, 1).applyQuaternion(body);
    bend(top, () => {
      // An ankle folds only so far, so the toe comes down a little under a shin that leans back.
      v.copy(skeleton.offset[top + 2]!).applyQuaternion(fk.rot[top + 1]!); const leans = Math.atan2(-v.z, -v.y) / RAD + 5 + 4 * run * beat(0.94);
      rot[top + 2]!.setFromEuler(e.set((6 * Math.log1p(Math.exp((leans - 27) / 6)) - leans) * RAD, out * 13 * RAD, 0, "YXZ"));
    });
  }

  const high = lerp(WITHERS[0], GIVEN[0], run), forth = lerp(WITHERS[1], GIVEN[1], run), whole = level === 1 ? Infinity : REACH * (skeleton.offset[J.forearmL]!.length() + skeleton.offset[J.handL]!.length());
  for (const side of SIDES) {
    const out = side === "L" ? 1 : -1, top = J[`arm${side}`], palm = side === "L" ? sockets.handL : sockets.handR, k = ride.held[side], holds = smooth(0, 1, ride.free[side]), at: V3 = [(out * fist) / zoom, high, forth];
    // The withers carry the fists; a part of the way they go along with the neck, as reins and a mane ask for it.
    onHorse(CHEST, at, rest).lerp(onHorse(NECK, at, w), 0.35).sub(seat).add(hips); rest.y -= SEATED;
    carried.copy(k.hand).add(fk.pos[top]!); carried.x += out * Math.max(0, CLEAR - carried.x * out) * smooth(0, 1, ride.beside);
    pole.set(out * 0.62, -0.62, -0.6); if (holds < 1) pole.lerp(k.elbow, 1 - holds);
    /** Closes the hand on its place, fingers along `ahead`, thumb up and a little in. */
    const hold = (): void => {
      up.set(out * 0.88, 0.47, 0); up.addScaledVector(ahead, -up.dot(ahead)).normalize(); w.copy(ahead).multiplyScalar(out);
      grip.setFromRotationMatrix(m.makeBasis(w, up, v.crossVectors(w, up)));
      goal.copy(rest).sub(v.copy(palm).applyQuaternion(grip));
      const far = v.copy(goal).sub(fk.pos[top]!).length(), over = Math.max(0, far - whole + SOFT);
      goal.addScaledVector(v, -(over < 2 * SOFT ? (over * over) / (4 * SOFT) : over - SOFT) / far);
      if (holds < 1) { goal.lerp(carried, 1 - holds); grip.slerp(k.turn, 1 - holds); }
    };
    ahead.set(0, -0.3, 1).normalize(); hold();
    bend(top, () => {
      // A straight wrist needs the forearm, and that needs the wrist: twice round is close enough.
      for (let i = 0; i < 2; i++) { ahead.multiplyScalar(0.25).addScaledVector(v.copy(fk.pos[top + 2]!).sub(fk.pos[top + 1]!).normalize(), 0.75).normalize(); hold(); solve(top); }
      // The forearm turns the hand over: the wrist itself hardly can.
      s.copy(fk.rot[top + 1]!).invert().multiply(grip); r.set(s.x, 0, 0, s.w);
      if (r.lengthSq() > 1e-8) { if (r.w < 0) r.set(-r.x, 0, 0, -r.w); q.identity().slerp(r.normalize(), 0.5); rot[top + 1]!.multiply(q); s.premultiply(q.invert()); }
      rot[top + 2]!.copy(s);
    });
  }
}
