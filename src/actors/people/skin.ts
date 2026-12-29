/** From a pose to the matrices the graphics card skins with: one turn and one shift for each bone, on top of the body at rest. */
import * as THREE from "three/webgpu";
import type { Mover } from "./motion";
import type { Finger, PersonModel } from "./model";

const root = new THREE.Quaternion(), turn = new THREE.Quaternion(), local = new THREE.Quaternion(), at = new THREE.Vector3(), v = new THREE.Vector3(), w = new THREE.Vector3(), torso = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0), axis = new THREE.Vector3();
const HANG = { L: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2), R: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2) };
const euler = new THREE.Euler(), leg = new THREE.Quaternion(), foot = new THREE.Vector3();
const turns: THREE.Quaternion[] = [], places: THREE.Vector3[] = [];

/** Bend of a finger's link in radians for a hand that is `g` closed. A fist rolls up tighter toward the little finger. */
export function bend(f: Finger, g: number): number {
  const deg = f.thumb ? [6 + 22 * g, 10 + 26 * g, 6 + 34 * g][f.link] : [7 + (62 + f.nth * 3) * g, 12 + 78 * g, 8 + 48 * g][f.link];
  return deg * Math.PI / 180;
}

/** A hand in the world: where the middle of the grip is and how the thing in it is turned, far end along +Z. */
export interface Hand { place: THREE.Vector3; spin: THREE.Quaternion; zoom: number; /** Model level for an item seen on a whole body. */ bodyLevel?: number; /** First-person model level, when the item needs to fit in the local view. */ firstPerson?: number; /** Real, first person: whether these fingers have the string of the bow in the other hand. */ strung?: boolean;/** How much further than a real one the fist reaches ahead, in metres: a shield lies before it. */ stout?: number }
export const STOUT: Readonly<Record<number, number>> = { 1: 0.1, 3: 0.05 };
/** From the axes of a hand joint to those of a grip. */
export const SOCKET = { R: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2), L: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2) };

export interface Stand { x: number; y: number; z: number; /** Turn about the vertical; 0 looks along +Z, as the models do. */ yaw: number; zoom: number }

/**
 * Writes three rows for each bone, `n * 12` numbers. Points in space afterwards: `worldOf`.
 * A classic body has six stiff parts instead of joints: they follow the line from shoulder to hand and from hip to foot.
 */
export function writeSkin(out: Float32Array, from: number, model: PersonModel, mover: Mover, stand: Stand): void {
  const { fk, tilt } = mover, { J } = mover.moves.module, rest = model.skeleton.restPos, hip = rest[J.hips]!;
  root.setFromAxisAngle(UP, stand.yaw).multiply(tilt);
  // Where the origin of the model ends up when it leans about the hips.
  const base = v.copy(hip).negate().applyQuaternion(root).add(w.set(0, hip.y + mover.lift, 0)); base.set(stand.x + base.x * stand.zoom, stand.y + base.y * stand.zoom, stand.z + base.z * stand.zoom);
  const bx = base.x, by = base.y, bz = base.z;
  if (model.level === 1) upright(torso.copy(fk.rot[J.hips]!).slerp(fk.rot[J.spine2]!, 0.72));
  model.bones.forEach((b, n) => {
    const q = (turns[n] ??= new THREE.Quaternion()), p = (places[n] ??= new THREE.Vector3());
    if (model.level === 1) stiff(b.name, q, p, model, mover);
    else if (b.joint >= 0) { q.copy(fk.rot[b.joint]!); p.copy(fk.pos[b.joint]!).sub(at.set(...b.at).applyQuaternion(q)); }
    else {
      const up = turns[b.parent] ?? turns[0], f = b.finger;
      if (f) { const side = f.side > 0 ? "L" : "R"; local.setFromAxisAngle(axis.set(...f.axis).normalize(), bend(f, mover.grip[side] * (f.link ? 1 : mover.knuckle[side]))); } else local.identity();
      q.copy(up).multiply(local);
      // The knuckle stays where the bone before carries it.
      p.set(...b.at).applyQuaternion(up).add(places[b.parent]).sub(at.set(...b.at).applyQuaternion(q));
    }
    turn.copy(root).multiply(q);
    const { x, y, z, w: s } = turn, k = stand.zoom, i = from + n * 12;
    at.copy(p).applyQuaternion(root);
    out[i] = (1 - 2 * (y * y + z * z)) * k; out[i + 1] = 2 * (x * y - z * s) * k; out[i + 2] = 2 * (x * z + y * s) * k; out[i + 3] = bx + at.x * k;
    out[i + 4] = 2 * (x * y + z * s) * k; out[i + 5] = (1 - 2 * (x * x + z * z)) * k; out[i + 6] = 2 * (y * z - x * s) * k; out[i + 7] = by + at.y * k;
    out[i + 8] = 2 * (x * z - y * s) * k; out[i + 9] = 2 * (y * z + x * s) * k; out[i + 10] = (1 - 2 * (x * x + y * y)) * k; out[i + 11] = bz + at.z * k;
  });
}

/** Weight on one leg moves the hips of a body with joints. A chest of one piece would lean over like a post, so little of it is left. */
const upright = (q: THREE.Quaternion): THREE.Quaternion => { euler.setFromQuaternion(q, "YXZ"); euler.z *= 0.2; return q.setFromEuler(euler); };

/** One of the six boxes. Turns are laid on the box as it hangs: arms down, though the file has them stretched out like every body. */
function stiff(name: string, q: THREE.Quaternion, p: THREE.Vector3, model: PersonModel, { fk, moves }: Mover): void {
  const { J } = moves.module, rest = model.skeleton.restPos, hip = fk.pos[J.hips]!;
  // A point of the chest box, wherever the box is now.
  const onTorso = (j: number): THREE.Vector3 => at.copy(rest[j]!).sub(rest[J.hips]!).applyQuaternion(torso).add(hip);
  if (name === "spine2") { q.copy(torso); p.copy(hip).sub(at.copy(rest[J.hips]!).applyQuaternion(q)); return; }
  if (name === "head") { upright(q.copy(fk.rot[J.head]!)); p.copy(onTorso(J.head)); p.sub(at.copy(rest[J.head]!).applyQuaternion(q)); return; }
  const side = name.endsWith("L") ? "L" as const : "R" as const, isArm = name.startsWith("arm"), top = isArm ? J[`arm${side}`] : J[`upLeg${side}`], end = isArm ? J[`hand${side}`] : J[`foot${side}`];
  const way = w.copy(fk.pos[end]!).sub(fk.pos[top]!).normalize();
  if (isArm) {
    local.copy(torso).invert(); q.copy(torso).multiply(turn.setFromUnitVectors(DOWN, way.applyQuaternion(local))).multiply(HANG[side]);
    p.copy(onTorso(top));
  } else {
    // The thigh counts as well, or a rider's straight legs would hang down.
    axis.copy(DOWN).applyQuaternion(fk.rot[top]!); way.lerp(axis, 0.45).normalize();
    local.copy(fk.rot[J.hips]!).invert(); q.copy(fk.rot[J.hips]!).multiply(turn.setFromUnitVectors(DOWN, way.applyQuaternion(local)));
    p.copy(fk.pos[top]!);
  }
  p.sub(at.copy(rest[top]!).applyQuaternion(q));
}

/** How far the stiff legs of a classic body would reach into the ground, because they do not bend where the pose bends the knees. */
export function sunk(mover: Mover): number {
  const { J } = mover.moves.module, rest = mover.model.skeleton.restPos; let low = 0;
  for (const [name, top] of [["legL", J.upLegL], ["legR", J.upLegR]] as const) {
    stiff(name, leg, foot, mover.model, mover);
    // The toe and the heel of the box.
    for (const z of [0.12, -0.12]) low = Math.min(low, at.set(rest[top]!.x, 0, z).applyQuaternion(leg).add(foot).y);
  }
  return -low;
}

/** Where a point of the body stands in the world: `joint` and an offset in its own space. For hands, lamps and the eyes. */
export function worldOf(mover: Mover, stand: Stand, joint: number, offset: THREE.Vector3, place: THREE.Vector3, spin?: THREE.Quaternion): THREE.Vector3 {
  const hip = mover.model.skeleton.restPos[0]!;
  root.setFromAxisAngle(UP, stand.yaw).multiply(mover.tilt);
  place.copy(offset).applyQuaternion(mover.fk.rot[joint]!).add(mover.fk.pos[joint]!);
  if (mover.model.level === 1 && spin) classicHand(mover, joint, offset, place);
  place.sub(hip).applyQuaternion(root).add(w.set(0, hip.y + mover.lift, 0)).multiplyScalar(stand.zoom); place.x += stand.x; place.y += stand.y; place.z += stand.z;
  spin?.copy(root).multiply(mover.fk.rot[joint]!);
  return place;
}
/** A stiff arm does not reach where the bent one would, so what it holds goes to the end of the box. */
function classicHand(mover: Mover, joint: number, offset: THREE.Vector3, place: THREE.Vector3): void {
  const { J } = mover.moves.module, side = joint === J.handL ? "L" as const : joint === J.handR ? "R" as const : null;
  if (!side) return;
  upright(torso.copy(mover.fk.rot[J.hips]!).slerp(mover.fk.rot[J.spine2]!, 0.72));
  stiff(`arm${side}`, turns[0] ??= new THREE.Quaternion(), places[0] ??= new THREE.Vector3(), mover.model, mover);
  place.copy(mover.model.skeleton.restPos[joint]!).add(offset).applyQuaternion(turns[0]).add(places[0]);
}
