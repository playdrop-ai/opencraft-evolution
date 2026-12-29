/**
 * Fit the Avatar Kit run to the maker's travel. The source capture has a
 * planted ankle at 0.145 and 0.645 of the stride. Like a distance-driven
 * locomotion clip, a shoe goes back as far as the world goes by while planted.
 * The swing, recovery, torso, head and shoulders still come from the capture.
 */
import * as THREE from "three/webgpu";
import type { Mover } from "./motion";

const v = new THREE.Vector3(), pole = new THREE.Vector3(), dir = new THREE.Vector3(), side = new THREE.Vector3();
const q = new THREE.Quaternion(), turn = new THREE.Quaternion(), basis = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);
const smooth = (x: number, a: number, b: number): number => THREE.MathUtils.smoothstep(x, a, b);
const cycle = (t: number): number => t - Math.floor(t + 0.5);
const stride = (speed: number): number => 2.82 + 0.57 * smooth(speed, 3.95, 5.65);

/** A leg-length change on a look switch mustn't turn a jog into a scramble.
 * The kit advances the cycle by speed / (native run speed * clip duration). */
export function fitSpeed(mover: Mover, speed: number, blend: number): number {
  if (blend === 0) return speed;
  const { skeleton } = mover.model;
  const native = 4.3 * skeleton.legLen / 0.72 * skeleton.stride.run;
  const rate = speed * mover.moves.bank.get("core_run").duration / stride(speed);
  return THREE.MathUtils.lerp(speed, rate * native, blend);
}

function plant(m: Mover, s: number, phase: number, travel: number, blend: number): void {
  const t = cycle(phase - (s > 0 ? .145 : .645)), d = Math.abs(t);
  const { moves: { module: { J, solveLimb } }, fk, pose, model: { skeleton } } = m;
  const leg = s > 0 ? J.upLegL : J.upLegR, foot = leg + 2, shin = leg + 1;
  const sole = skeleton.restPos[foot]!, contact = 1 - smooth(d, .066, .156);
  const hip = fk.pos[leg]!, ankle = fk.pos[foot]!;
  // Ease into the heel and out over the toe. At mid-stance the foot rests
  // directly under its hip, ready for the other leg to pass.
  const roll = smooth(d, .063, .134);
  v.set(s * Math.min(.097, Math.abs(skeleton.restPos[leg]!.x) + .006), sole.y + .006 + roll * .081, sole.z - t * travel);
  v.lerp(ankle, 1 - contact);
  // A retargeted heel can come up nearly as high as the hip. At that point
  // the captured twist throws the knee sideways. Use the foot's arc and a
  // pole perpendicular to it in the sagittal plane, even during recovery.
  const height = (hip.y - v.y) / skeleton.legLen;
  v.y -= (1 - smooth(height, .08, .52)) * .13 * skeleton.legLen;
  v.lerp(ankle, 1 - blend);
  pole.set(s * .043, v.z - hip.z, hip.y - v.y).normalize();
  if (blend < .999) {
    // The solver blends the endpoint only. Ease the knee guide as well.
    dir.subVectors(v, hip).normalize();
    side.subVectors(fk.pos[shin]!, hip);
    side.addScaledVector(dir, -side.dot(dir)).normalize();
    pole.lerp(side, 1 - blend);
  }
  solveLimb(skeleton, pose, fk, leg, v, pole);
  if (contact <= 0) return;
  fk.compute(skeleton, pose);
  q.setFromAxisAngle(UP, .058 * s);
  turn.copy(fk.rot[shin]!).invert().multiply(q);
  pose.rot[foot]!.slerp(turn, blend * contact * (1 - roll));
}

/** A hafted tool has weight. Bring the elbow back as the opposite shoe
 * leaves the ground and keep the fist ahead of the thigh. Let the shaft
 * follow the forearm, so the wrist stays near its neutral angle. */
function carry(m: Mover, phase: number, blend: number): void {
  const { moves: { module: { J, solveLimb } }, fk, pose, model: { skeleton } } = m;
  const forward = .5 - .5 * Math.sin((phase - .139) * Math.PI * 2);
  const arm = skeleton.armLen;
  v.set(-.22 + .03 * forward, -.74 + .24 * forward, .145 + .52 * forward).multiplyScalar(arm).add(fk.pos[J.armR]!);
  solveLimb(skeleton, pose, fk, J.armR, v, pole.set(-.43, -.88, -.65), blend);
  fk.compute(skeleton, pose);
  // Local -X runs through the knuckles. Local +Z follows the handle.
  dir.copy(fk.pos[J.handR]!).sub(fk.pos[J.forearmR]!).normalize();
  side.crossVectors(dir, UP).normalize();
  v.crossVectors(side, dir);
  const bend = .52 - .04 * forward;
  // Roll the forearm out so the high end passes beside the face.
  v.applyAxisAngle(dir, .47);
  side.crossVectors(dir, v).normalize();
  v.applyAxisAngle(side, -bend);
  dir.crossVectors(side, v);
  q.setFromRotationMatrix(basis.makeBasis(dir, side, v));
  turn.copy(fk.rot[J.forearmR]!).invert().multiply(q);
  pose.rot[J.handR]!.slerp(turn, blend);
}

export function fitRun(m: Mover, speed: number, weight: number, tool: boolean): void {
  if (weight <= 0) return;
  const { pose, animator, model: { skeleton }, fk } = m;
  const phase = animator.stridePhase, travel = stride(speed);
  // The kit retargets the arc of the stride. Its donor's extra clearance
  // leaves shorter boots airborne even at full compression.
  pose.root.y -= .094 * skeleton.legLen * weight;
  fk.compute(skeleton, pose);
  plant(m, 1, phase, travel, weight);
  plant(m, -1, phase, travel, weight);
  if (tool) carry(m, phase, weight);
}
