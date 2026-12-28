/** How things lie in a hand. The hand is where the avatar kit puts it: +Z along what it grips, +Y toward the elbow, +X out of the palm (left hand: into it). */
import * as THREE from "three/webgpu";
import type { ActorView } from "../../contract";
import type { ItemModel } from "../items";
import { BOW_BONES, NOCKS, STRING_AT } from "../items/tools";
import type { Placed } from "../draw/stage";
import { betweenQ, Pose } from "../rig/pose";
import type { V3 } from "../sculpt/prims";
import type { Hand } from "./skin";
import { handleOf } from "./motion";

/** From the axes of a sculpt (haft up +Y, edge +Z) to those of a hand. */
const basis = (x: [number, number, number], y: [number, number, number], z: [number, number, number]): THREE.Quaternion =>
  new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(...x), new THREE.Vector3(...y), new THREE.Vector3(...z)));
const TURN = {
  /** Haft along the grip, the edge away from the elbow. */
  tool: { R: basis([1, 0, 0], [0, 0, 1], [0, -1, 0]), L: basis([1, 0, 0], [0, 0, 1], [0, -1, 0]) },
  /** Lying on the open palm, its front away from the body. */
  palm: { R: basis([0, 0, -1], [1, 0, 0], [0, -1, 0]), L: basis([0, 0, 1], [-1, 0, 0], [0, -1, 0]) },
  /** A board behind which the fist stands up: the grip points where the shield looks. */
  arm: { R: basis([1, 0, 0], [0, 1, 0], [0, 0, 1]), L: basis([1, 0, 0], [0, 1, 0], [0, 0, 1]) },
} as const;
const q = new THREE.Quaternion(), v = new THREE.Vector3(), at = new THREE.Vector3(), e = new THREE.Vector3();

export function placeIn(hand: Hand, item: ItemModel, side: "L" | "R"): Placed {
  const { held } = item, how = item.grip === "tool" ? TURN.tool : item.grip === "arm" ? TURN.arm : TURN.palm, size = hand.zoom * held.zoom;
  // What hangs from a fist hangs straight down, whatever the arm does.
  if (item.grip === "hang") { v.set(0, 0, 1).applyQuaternion(hand.spin); q.setFromAxisAngle(at.set(0, 1, 0), Math.atan2(v.x, v.z)); }
  else q.setFromEuler(new THREE.Euler(...held.turn)).premultiply(how[side]).premultiply(hand.spin);
  // `foot` is the point of the thing that touches the hand; `at` moves it off the middle of the grip, in the axes of the hand.
  at.set(held.at[0] * (side === "L" && item.grip === "palm" ? -1 : 1), held.at[1], held.at[2] + (item.grip === "arm" ? hand.stout ?? 0 : 0)).multiplyScalar(hand.zoom).applyQuaternion(hand.spin);
  v.set(...held.foot).multiplyScalar(-size).applyQuaternion(q).add(at).add(hand.place);
  return { place: [v.x, v.y, v.z], spin: [q.x, q.y, q.z, q.w], zoom: size };
}

/**
 * A pail or a lantern of the Pixel look is a flat card. Hanging straight down from one's own fist it would show its thin side, so there
 * it shows its face, a little from the side, and hangs higher.
 */
export function showFace(spot: Placed, item: ItemModel, yaw: number, up: number): Placed {
  const zoom = spot.zoom * 1.25;
  v.set(...item.held.foot).multiplyScalar(spot.zoom).applyQuaternion(q.set(...spot.spin)).add(at.set(...spot.place));
  at.set(...item.held.foot).multiplyScalar(zoom).applyQuaternion(q.setFromAxisAngle(e.set(0, 1, 0), yaw - 0.5));
  return { place: [v.x - at.x, v.y - at.y + zoom * up, v.z - at.z], spin: [q.x, q.y, q.z, q.w], zoom };
}

/** What somebody holds in which hand. A bow goes to the left one, because the right one pulls the string; the shield makes way for it. */
export function carriedBy(a: Pick<ActorView, "held" | "offhand" | "action">): { key: string; side: "L" | "R" }[] {
  const out: { key: string; side: "L" | "R" }[] = [], bow = handleOf(a.held) === "bow";
  // Asleep and dead hands are empty, and those of a glider hold its bar.
  if (a.action === "glide" || a.action === "rest" || a.action === "die") return out;
  if (a.held) out.push({ key: a.held, side: bow ? "L" : "R" });
  if (a.offhand && !bow) out.push({ key: a.offhand, side: "L" });
  return out;
}

/** Things of one piece, which is nearly everything. */
export const itemPose = new Pose([{ name: "item", parent: -1, at: [0, 0, 0] }]);
const bent = new Pose(BOW_BONES);
/** A bow as the right hand has drawn it: the string follows the fingers and the arrow lies between them and the left fist. */
export function drawBow(bow: Placed, right: Hand | null): Pose {
  bent.reset(); bent.stretch(2, right ? 1 : 0.0001);
  if (!right) return bent;
  v.set(right.place.x - bow.place[0], right.place.y - bow.place[1], right.place.z - bow.place[2]).applyQuaternion(q.set(...bow.spin).invert()).divideScalar(bow.zoom);
  const near = (n: number): number => Math.max(-0.06, Math.min(0.06, n));
  const to: V3 = [near(v.x), near(v.y), Math.min(0, Math.max(-0.5, v.z - STRING_AT))];
  bent.shift(1, ...to);
  NOCKS.forEach((n, i) => {
    const rest: V3 = [-n[0], -n[1], STRING_AT - n[2]], now: V3 = [rest[0] + to[0], rest[1] + to[1], rest[2] + to[2]];
    bent.rot[3 + i] = betweenQ(rest, now); bent.stretch(3 + i, Math.hypot(...now) / Math.hypot(...rest));
  });
  return bent;
}
/** The bar of a glider lies in both fists; its nose points where they point. */
export function wingBetween(r: Hand, l: Hand): Placed {
  // `spin` of a fist has its thumb side outward here; the wing only needs left and right, and stays level.
  const right = at.copy(r.place).sub(l.place).setY(0).normalize(), nose = new THREE.Vector3(0, 1, 0).cross(right).normalize(), up = new THREE.Vector3(0, 1, 0).addScaledVector(nose, 0.12).normalize(), side = new THREE.Vector3().crossVectors(up, nose).normalize();
  q.setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, up, nose.crossVectors(side, up)));
  return { place: [(r.place.x + l.place.x) / 2, (r.place.y + l.place.y) / 2, (r.place.z + l.place.z) / 2], spin: [q.x, q.y, q.z, q.w], zoom: r.zoom };
}
