/**
 * Real, before one's own eyes: where an arm ends. The sleeve is open at the shoulder, and a blow is aimed further ahead than an arm is long.
 * The shoulder then came along into the picture, and one looked into the hole. A body does two things about that, and so does this: the arm
 * swings down about the wrist until its end is below the picture, no further than the wrist bends; and what is still missing the fist
 * stays short, on its own line of sight, so that it covers the same point of the picture. An arm whose end is out of sight is left alone.
 * All of it follows from the pose alone, without a memory or a search, so it never jumps. Metres of the body, in the axes of the eye.
 */
import * as THREE from "three/webgpu";
import type { PersonModel } from "./model";

/** Half of the picture at one metre, upward and to the side, and how far behind the origin the lens stands. */
export interface Lens { tall: number; wide: number; away: number }
/** The joints of an arm, and how the upper arm is turned. */
export interface Limb { palm: THREE.Vector3; hand: THREE.Vector3; elbow: THREE.Vector3; shoulder: THREE.Vector3; turn: THREE.Quaternion }

/**
 * The arm keeps this much of an angle to the steepest way out of the picture, radians: from right below, a thrust would look like an uppercut.
 * A shield hides most of the arm `BEHIND` it. Below a haft it may come nearly that way: the edge of a tool is on its target, so there the
 * arm gives way before the hand does.
 */
export const SLOPE = 0.35, BEHIND = 0.1, STEEP = 0.05;
/** The rim stays this far beyond the edge. */
const SPARE = 0.012;
/** Over this way the fist slows down before it is as far as it gets, or it would hit a wall in the air. */
const SOFT = 0.015;
/** An arm that leaves through the other edge is let go over this way. */
const GIVES = 0.04;
/** However short an arm is, its fist goes this share of the way. */
const LEAST = 0.55;

/**
 * The corners of the rim that can come into the picture first, from the joint of the shoulder, in the axes of the body at rest: a few out of
 * some hundred, whatever the cut looks like. Measured once for a body. Ours have a ring, that of a guest runs aslant from the armpit up.
 */
export function rimOf(model: PersonModel, side: "R" | "L"): THREE.Vector3[] {
  const at = (name: string): THREE.Vector3 => new THREE.Vector3(...model.bones.find((b) => b.name === name + side)!.at), joint = at("arm"), along = at("forearm").sub(joint), { own, arm, index, attributes } = model.mesh, p = (own?.attributes ?? attributes).position, way = side === "R" ? -1 : 1, rim: THREE.Vector3[] = [];
  const far = (i: number): number => p.array[i * p.itemSize] * way, keep = (i: number): void => { rim.push(new THREE.Vector3().fromArray(p.array, i * p.itemSize).sub(joint)); };
  if (own) {
    // Woven here: its first ring is the hole.
    let first = Infinity; for (let i = 0; i < p.count; i++) if (far(i) > 0) first = Math.min(first, far(i));
    for (let i = 0; i < p.count; i++) if (far(i) > 0 && far(i) < first + 0.003) keep(i);
  } else {
    // Cut out of a whole body: the rim is where arm and trunk share a corner.
    const uses = new Int32Array(p.count), end = Math.abs(joint.x) + Math.abs(along.x) * 0.8; for (let k = 0; k < index.count; k++) uses[index.array[k]]++; for (let k = 0; k < arm.count; k++) uses[arm.array[k]]--;
    for (let k = 0; k < arm.count; k++) { const i = arm.array[k]; if (uses[i] > 0 && far(i) > 0 && far(i) < end) keep(i); uses[i] = 0; }
  }
  // What lies furthest toward the elbow, and that way with a lean to each of twelve sides.
  const best = new Set<THREE.Vector3>(), y = along.normalize().clone().cross(new THREE.Vector3(0, 0, 1)).normalize(), z = along.clone().cross(y), d = new THREE.Vector3();
  for (const lean of rim.length ? [0.35, 0.8] : []) for (let k = 0; k < 12; k++) { const a = (k * Math.PI) / 6; d.copy(along).multiplyScalar(Math.cos(lean)).addScaledVector(y, Math.sin(lean) * Math.cos(a)).addScaledVector(z, Math.sin(lean) * Math.sin(a)); best.add(rim.reduce((m, q) => (q.dot(d) > m.dot(d) ? q : m))); }
  return [...best];
}

const out = new THREE.Vector3(), other = new THREE.Vector3(), arm = new THREE.Vector3(), fore = new THREE.Vector3(), axis = new THREE.Vector3(), eye = new THREE.Vector3(), p = new THREE.Vector3(), q = new THREE.Vector3(), spin = new THREE.Quaternion(), rises: number[] = [], turns: number[] = [];
const soft = (x: number): number => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); }, arc = (x: number): number => Math.acos(Math.min(1, Math.max(-1, x)));

/**
 * Takes the open end out of the picture. `toward`: where the back of the hand asks for the forearm, and `wrist`: how far that may lean away
 * from it. `aside`: this arm comes from the side and not from below. `stays`: the fist holds what is on its target now, so only the arm may
 * give way. Moves the whole limb, and says what share of its way the fist goes.
 */
export function hideShoulder({ palm, hand, elbow, shoulder, turn }: Limb, toward: THREE.Vector3, wrist: number, rim: readonly THREE.Vector3[], lens: Lens, way: 1 | -1, aside: boolean, slope = SLOPE, stays = false): number {
  if (!rim.length) return 1;
  // Straight out through the edge that the arm crosses, and through the other one.
  const below = aside ? other : out, beside = aside ? out : other; below.set(0, -1, lens.tall).normalize(); beside.set(way, 0, lens.wide).normalize(); eye.set(0, 0, lens.away);
  arm.copy(shoulder).sub(hand); axis.crossVectors(arm, out); if (axis.lengthSq() < 1e-10) return 1; axis.normalize();
  // Swung by an angle, a corner is `rises * cos + turns * sin` further out than the wrist.
  const from = hand.dot(out) - eye.dot(out), aslant = hand.dot(other) - eye.dot(other); let past = Infinity; rises.length = turns.length = 0;
  for (const r of rim) { p.copy(r).applyQuaternion(turn).add(arm); rises.push(p.dot(out)); turns.push(q.crossVectors(axis, p).dot(out)); past = Math.min(past, aslant + p.dot(other)); }
  const gate = soft((SPARE - past) / GIVES + 1); if (gate <= 0) return 1;
  // How far it may swing: to the slope, and to where the wrist is bent as far as it goes.
  fore.copy(elbow).sub(hand).normalize(); const still = toward.dot(axis) * fore.dot(axis), b = toward.dot(fore) - still, c = toward.dot(q.crossVectors(axis, fore)), span = Math.hypot(b, c);
  const bends = span < 1e-6 ? 0 : Math.atan2(c, b) + arc((Math.cos(wrist) - still) / span), most = Math.max(0, Math.min(arm.angleTo(out) - slope, bends)), cos = Math.cos(most), sin = Math.sin(most);
  // How deep in the picture the palm is, how deep it may be, and what it does about that.
  const deep = eye.dot(out) - palm.dot(out), back = from + deep; let limit = Infinity; for (let i = 0; i < rises.length; i++) limit = Math.min(limit, rises[i] * cos + turns[i] * sin); limit += back - SPARE;
  // Both as metres along the line of sight: a palm just above the edge would have to come a long way for little.
  const reach = palm.distanceTo(eye), free = deep > 1e-4 ? (reach * limit) / deep : Infinity, over = Math.max(0, SOFT - Math.abs(reach - free)) / SOFT;
  const share = stays ? 1 : 1 + (Math.min(1, Math.max(LEAST, (Math.min(reach, free) - (over * over * SOFT) / 4) / reach)) - 1) * gate;
  let swing = 0; for (let i = 0; i < rises.length; i++) swing = Math.max(swing, Math.atan2(turns[i], rises[i]) - arc((SPARE + deep * share - back) / Math.hypot(rises[i], turns[i]))); swing = Math.min(most, swing) * gate;
  if (share < 1) { p.copy(palm).sub(eye).multiplyScalar(share - 1); palm.add(p); hand.add(p); elbow.add(p); shoulder.add(p); }
  if (swing > 0) { spin.setFromAxisAngle(axis, swing); elbow.sub(hand).applyQuaternion(spin).add(hand); shoulder.sub(hand).applyQuaternion(spin).add(hand); turn.premultiply(spin); }
  return share;
}
