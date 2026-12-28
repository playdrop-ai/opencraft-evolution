// Cut out of avatar-kit.chunk-5ZFOPH7T.mjs of the package, word for word: the bank of motions and how somebody stands.
import { FK, J, NJ, Pose, eulerDeg, solveLimb } from "./avatar-kit.chunk-KV6X5PPF.mjs";

// src/lab/src/core/clips.ts
import * as THREE from "three";
var FPS = 30;
var _upright = new THREE.Quaternion();
var IDLE_UPRIGHT = [J.neck, J.head];
var _q = new THREE.Quaternion();
var _q0 = new THREE.Quaternion();
var _q1 = new THREE.Quaternion();
var ClipBank = class {
  clips = /* @__PURE__ */ new Map();
  /** Phase shift per locomotion clip so walk and run put the same foot forward at the same phase. */
  phaseOffset = /* @__PURE__ */ new Map();
  get(id) {
    const clip = this.clips.get(id);
    if (!clip) throw new Error(`clip_unknown:${id}`);
    return clip;
  }
  /** Sample a clip at `time` seconds into `out`, fitted to the target skeleton's size. */
  sample(id, time, skel, out, forceLoop) {
    const clip = this.get(id);
    const loop = forceLoop ?? clip.loop;
    const t = loop ? (time % clip.duration + clip.duration) % clip.duration : Math.min(Math.max(time, 0), clip.duration);
    const f = Math.min(t * FPS, clip.frames - 1);
    const i0 = Math.floor(f);
    const i1 = Math.min(i0 + 1, clip.frames - 1);
    const a = f - i0;
    const rot = clip.rot;
    const idle = id === "core_idle";
    const jointCount = idle ? J.upLegL : NJ;
    for (let j = 0; j < jointCount; j += 1) {
      const o0 = (i0 * NJ + j) * 4;
      const o1 = (i1 * NJ + j) * 4;
      _q0.set(rot[o0], rot[o0 + 1], rot[o0 + 2], rot[o0 + 3]);
      _q1.set(rot[o1], rot[o1 + 1], rot[o1 + 2], rot[o1 + 3]);
      out.rot[j].copy(_q0).slerp(_q1, a);
    }
    if (idle) {
      for (const j of IDLE_UPRIGHT) out.rot[j].slerp(_upright, 0.55);
      sampleIdleLegs(skel, t / clip.duration, out);
      return out;
    }
    const r0 = i0 * 3;
    const r1 = i1 * 3;
    const scale = skel.hipHeight;
    out.root.set(
      (clip.root[r0] + (clip.root[r1] - clip.root[r0]) * a) * scale,
      (clip.root[r0 + 1] + (clip.root[r1 + 1] - clip.root[r0 + 1]) * a) * scale,
      (clip.root[r0 + 2] + (clip.root[r1 + 2] - clip.root[r0 + 2]) * a) * scale
    );
    return out;
  }
};
var idleJoints = [J.hips, J.upLegL, J.legL, J.footL, J.upLegR, J.legR, J.footR];
var idleStances = /* @__PURE__ */ new WeakMap();
var weightIntervals = 24;
var KNEE_LOCKED_DEG = 3;
var KNEE_CENTRE_DEG = 8;
function buildIdleStances(skel) {
  const pose = new Pose();
  const fk = new FK(), ankle = new THREE.Vector3(), knee = new THREE.Vector3();
  const ankles2 = [new THREE.Vector3(), new THREE.Vector3()];
  return Array.from({ length: weightIntervals + 1 }, (_, i) => {
    const weight = 2 * i / weightIntervals - 1;
    pose.identity();
    pose.root.set(0.075 * weight, 0, -0.012 + 6e-3 * weight).multiplyScalar(skel.legLen);
    eulerDeg(1, -2.5 * weight, 4 * weight, pose.rot[J.hips]);
    for (const [k, upper] of [J.upLegL, J.upLegR].entries()) {
      const side2 = upper === J.upLegL ? 1 : -1;
      ankles2[k].copy(skel.restPos[upper + 2]);
      ankles2[k].x += side2 * 0.025 * skel.legLen;
      ankles2[k].z += side2 * 0.042 * skel.legLen;
    }
    fk.compute(skel, pose);
    const bend2 = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(KNEE_CENTRE_DEG, KNEE_LOCKED_DEG, Math.abs(weight)));
    let drop = Infinity;
    for (const [k, upper] of [J.upLegL, J.upLegR].entries()) {
      const l1 = skel.offset[upper + 1].length(), l2 = skel.offset[upper + 2].length();
      const reach = l1 * l1 + l2 * l2 + 2 * l1 * l2 * Math.cos(bend2);
      const hip = fk.pos[upper], at = ankles2[k];
      const across = (hip.x - at.x) ** 2 + (hip.z - at.z) ** 2;
      drop = Math.min(drop, at.y + Math.sqrt(Math.max(0, reach - across)) - hip.y);
    }
    pose.root.y = Math.min(0, drop);
    for (const [k, upper] of [J.upLegL, J.upLegR].entries()) {
      const side2 = upper === J.upLegL ? 1 : -1;
      ankle.copy(ankles2[k]);
      knee.set(0.13 * side2, 0, 1);
      solveLimb(skel, pose, fk.compute(skel, pose), upper, ankle, knee);
      fk.compute(skel, pose);
      pose.rot[upper + 2].copy(fk.rot[upper + 1]).invert();
    }
    return { root: pose.root.clone(), rotations: idleJoints.map((j) => pose.rot[j].clone()) };
  });
}
function sampleIdleLegs(skel, phase, out) {
  let stances = idleStances.get(skel);
  if (!stances) {
    stances = buildIdleStances(skel);
    idleStances.set(skel, stances);
  }
  const beat = phase * Math.PI * 2;
  const swing = Math.sin(beat + 0.32 * Math.sin(beat));
  const weight = swing * (1.4 - 0.4 * swing * swing);
  const index = (1 + weight) * 0.5 * weightIntervals;
  const i = Math.min(weightIntervals - 1, Math.floor(index));
  const from = stances[i], to = stances[i + 1], t = index - i;
  out.rot[J.spine].premultiply(out.rot[J.hips]);
  out.root.lerpVectors(from.root, to.root, t);
  for (let k = 0; k < idleJoints.length; k++) {
    out.rot[idleJoints[k]].slerpQuaternions(from.rotations[k], to.rotations[k], t);
  }
  _q.identity().slerp(out.rot[J.hips], 0.6).invert();
  out.rot[J.spine].premultiply(_q);
}

// Ours: motions.bin holds what the kit works out from a body at every start, once and for all. See README.md.
/** Turns the bytes of motions.bin into a bank for `Animator`. */
function readMotions(bytes) {
  const long = new DataView(bytes).getUint32(0, true), list = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, long))), bank = new ClipBank();
  let at = 4 + long;
  for (const { phase, ...clip } of list) {
    const root = new Float32Array(bytes, at, clip.frames * 3), turns = new Int16Array(bytes, at + root.byteLength, clip.frames * NJ * 4);
    at += root.byteLength + turns.byteLength;
    bank.clips.set(clip.id, { ...clip, root, rot: Float32Array.from(turns, (n) => n / 32767) });
    if (phase) bank.phaseOffset.set(clip.id, phase);
  }
  return bank;
}
export { ClipBank, readMotions };
