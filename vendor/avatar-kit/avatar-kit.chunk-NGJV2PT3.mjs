import {
  FK,
  J,
  MASK,
  Pose,
  clamp,
  damp,
  eulerDeg,
  lookRotation,
  smoothstep,
  solveLimb
} from "./avatar-kit.chunk-KV6X5PPF.mjs";

// src/bodies/face-landmarks.ts
import { Vector3 } from "three";
var fittedFace = /* @__PURE__ */ new WeakMap();
function fitEyeLandmarks(body, left, right) {
  if (!left || !right) return;
  const a = left.getWorldPosition(new Vector3()), b = right.getWorldPosition(new Vector3());
  const width = a.distanceTo(b);
  const mid = a.lerp(b, 0.5).sub(body.skel.restPos[J.head]);
  const at = (x, y, z) => new Vector3(x, y, z).multiplyScalar(width).add(mid);
  fittedFace.set(body, { temple: at(-0.91, 0.3, 0.28), forehead: at(-0.22, 0.55, 0.25), mouth: at(0, -0.99, 0.32) });
}
var toonContacts = {
  cap: [[-0.098, 0.159, 0.056], [-0.027, 0.157, 0.104], [-0.01, 0.049, 0.12]],
  josh: [[-0.096, 0.216, 0.171], [-0.027, 0.215, 0.226], [-8e-3, 0.102, 0.225]],
  nat: [[-0.101, 0.16, 0.178], [-0.028, 0.159, 0.146], [-6e-3, 0.046, 0.143]],
  foxy: [[-0.12, 0.114, 0.097], [-0.021, 0.165, 0.186], [-2e-3, 4e-3, 0.141]],
  santa: [[-0.105, 0.109, 0.145], [-0.019, 0.184, 0.182], [0, 9e-3, 0.178]],
  vamp: [[-0.127, 0.171, 0.154], [-0.026, 0.213, 0.14], [-0.027, 0.034, 0.145]],
  winter: [[-0.075, 0.146, 0.062], [-0.013, 0.177, 0.079], [4e-3, 0.041, 0.09]],
  spart: [[-0.105, 0.128, 0.133], [-0.048, 0.118, 0.224], [-0.022, 0.023, 0.163]]
};
function fitToonLandmarks(body, skin) {
  const fit = toonContacts[skin];
  if (!fit) return;
  fittedFace.set(body, { temple: new Vector3(...fit[0]), forehead: new Vector3(...fit[1]), mouth: new Vector3(...fit[2]) });
}

// src/lab/src/core/gameplay-contact.ts
import { Quaternion, Vector3 as Vector32 } from "three";
var along = new Vector32();
var palm = new Vector32();
var bend = new Vector32();
var face = new Vector32();
var rotation = new Quaternion();
var parent = new Quaternion();
function orientActionPalm(skel, pose, fk, side, normal, weight, flex = 0.69) {
  const hand = side > 0 ? J.handL : J.handR;
  const forearm = hand - 1;
  along.subVectors(fk.pos[hand], fk.pos[forearm]).normalize();
  palm.set(side * normal[0], normal[1], normal[2]).normalize().applyQuaternion(fk.rot[J.spine2]);
  const parallel = palm.dot(along);
  bend.copy(palm).addScaledVector(along, -parallel);
  if (bend.lengthSq() < 1e-4) return;
  along.addScaledVector(bend.normalize(), -flex * parallel).normalize();
  if (flex === 0) palm.copy(bend);
  face.crossVectors(along, palm).multiplyScalar(-side).normalize();
  lookRotation(face, palm.negate(), rotation);
  rotation.premultiply(parent.copy(fk.rot[forearm]).invert());
  pose.rot[hand].slerp(rotation, weight);
  fk.compute(skel, pose);
}
var target = new Vector32();
var elbow = new Vector32();
var palmDown = [-0.65, -0.65, 0.3];
function reachPickup(body, pose, fk, phase, strength, ground) {
  const weight = strength * smoothstep(0.22, 0.43, phase) * (1 - smoothstep(0.56, 0.77, phase));
  if (weight < 1e-3) return;
  const skel = body.skel;
  if (body.kind === "toon" && body.cast?.level !== 3) {
    eulerDeg(5 * weight, 0, 0, rotation);
    for (const spine of [J.spine, J.spine1, J.spine2]) pose.rot[spine].premultiply(rotation);
    fk.compute(skel, pose);
  }
  const forward = face.set(0, 0, 1).applyQuaternion(fk.rot[J.head]);
  const pitch = Math.atan2(-forward.y, forward.z);
  if (pitch > Math.PI / 6) {
    eulerDeg((30 - pitch * 180 / Math.PI) * weight, 0, 0, rotation);
    pose.rot[J.head].multiply(rotation);
    fk.compute(skel, pose);
  }
  const shoe = fk.pos[J.footR];
  const wrist3 = fk.pos[J.handR];
  const out = body.kind === "toon" ? 0.88 : 0.65;
  target.set(Math.min(wrist3.x, shoe.x - skel.armLen * out), 0, Math.max(wrist3.z, shoe.z + skel.armLen * 0.58));
  target.y = skel.height * (body.kind === "toon" ? 0.073 : 0.102) + (ground?.(target.x, target.z) ?? 0);
  elbow.set(-0.88, 0.15, -0.52);
  solveLimb(skel, pose, fk, J.armR, target, elbow, weight);
  fk.compute(skel, pose);
  orientActionPalm(skel, pose, fk, -1, palmDown, weight);
}
function pushOffFloor(skel, pose, fk, phase, strength, ground, plantShoe = false) {
  const weight = strength * smoothstep(0.12, 0.22, phase) * (1 - smoothstep(0.34, 0.46, phase));
  if (weight < 1e-3) return false;
  if (plantShoe) {
    const hip = fk.pos[J.upLegL];
    target.set(hip.x + skel.legLen * 0.16, skel.restPos[J.footL].y, hip.z + skel.legLen * 0.52);
    target.y += ground?.(target.x, target.z) ?? 0;
    elbow.set(0.48, -0.55, 1);
    solveLimb(skel, pose, fk, J.upLegL, target, elbow, weight);
    fk.compute(skel, pose);
  }
  const shoulder = fk.pos[J.armR];
  target.set(shoulder.x - skel.armLen * 0.24, 0, shoulder.z + skel.armLen * 0.3);
  target.y = skel.height * 0.033 + (ground?.(target.x, target.z) ?? 0);
  elbow.set(-0.8, 0.25, -0.6);
  solveLimb(skel, pose, fk, J.armR, target, elbow, weight);
  fk.compute(skel, pose);
  lookRotation(face.set(1, 0, 0.15), palm.set(0, 1, 0), rotation);
  rotation.premultiply(parent.copy(fk.rot[J.forearmR]).invert());
  pose.rot[J.handR].slerp(rotation, weight);
  fk.compute(skel, pose);
  return true;
}
function clearRecoilHand(skel, pose, fk, phase, blend) {
  const weight = blend * smoothstep(0.05, 0.15, phase) * (1 - smoothstep(0.73, 0.89, phase));
  if (weight < 1e-3) return;
  const head = fk.pos[J.head], wrist3 = fk.pos[J.handR];
  target.copy(wrist3);
  target.x = Math.min(target.x, head.x - skel.armLen * 0.57);
  target.z = Math.max(target.z, head.z + skel.armLen * 0.61);
  elbow.set(-0.8, -0.7, 0);
  solveLimb(skel, pose, fk, J.armR, target, elbow, weight);
  fk.compute(skel, pose);
}
function clearFallenHand(skel, pose, fk, weight) {
  if (weight < 1e-3) return;
  const head = fk.pos[J.head], wrist3 = fk.pos[J.handL];
  target.copy(wrist3);
  target.x = Math.max(target.x, head.x + skel.armLen * 0.99);
  target.z = Math.max(target.z, head.z + skel.armLen * 0.91);
  target.y = Math.min(target.y, head.y + skel.armLen * 0.05);
  elbow.set(0.9, 0.3, -0.4);
  solveLimb(skel, pose, fk, J.armL, target, elbow, weight);
  fk.compute(skel, pose);
  lookRotation(face.set(-1, 0, 0.2), palm.set(0, 1, 0), rotation);
  rotation.premultiply(parent.copy(fk.rot[J.forearmL]).invert());
  pose.rot[J.handL].slerp(rotation, weight);
  fk.compute(skel, pose);
}
var mouthOnToon = {
  nat: [2e-3, 0.039, 0.147],
  josh: [0, 0.097, 0.223],
  vamp: [-0.014, 0.027, 0.145],
  cap: [-8e-3, 0.049, 0.136]
};
var bitePeaks = [0.2, 0.52, 0.84];
var palmIn = [-0.35, 0.35, -1];
function reachBite(body, skin, pose, fk, phase, strength) {
  let bite = 0;
  for (const peak of bitePeaks) bite = Math.max(bite, 1 - smoothstep(0.025, 0.145, Math.abs(phase - peak)));
  if (bite < 1e-3) return;
  const head = fk.pos[J.head], skel = body.skel;
  const handOffset = skel.armLen;
  const measured = fittedFace.get(body);
  if (measured) target.copy(measured.mouth);
  else if (body.kind === "toon") {
    const [x, y, z] = mouthOnToon[skin];
    target.set(x, y, z);
  } else if (body.face) {
    target.copy(body.face.center);
    target.y -= body.face.height * 0.28;
  } else {
    target.copy(body.sockets.eye);
    target.y -= handOffset * 0.16;
  }
  target.x -= handOffset * (measured ? 0.21 : 0.15);
  target.y -= handOffset * (measured ? 0.32 : 0.15);
  const faceDepth = body.kind === "toon" ? skin === "cap" ? 0.3 : 0.23 : 0.19;
  target.z += handOffset * (measured ? 0.13 : faceDepth);
  target.applyQuaternion(fk.rot[J.head]).add(head);
  elbow.set(-0.92, -0.57, 0.14);
  solveLimb(skel, pose, fk, J.armR, target, elbow, bite * strength);
  fk.compute(skel, pose);
  orientActionPalm(skel, pose, fk, -1, palmIn, bite * strength);
}

// src/lab/src/core/animator.ts
import { Quaternion as Quaternion5, Vector3 as Vector36 } from "three";

// src/lab/src/core/actions.ts
var REST_R = [0.2, -0.82, 0.12];
var REST_L = [0.2, -0.82, 0.12];
var ACTIONS = [
  // Social
  {
    id: "wave",
    label: "Wave",
    group: "social",
    duration: 2,
    face: "happy",
    sustain: [0.48, 0.76],
    // A bent-elbow wave: the upper arm out to the side a little below shoulder height, the forearm up, and the hand
    // swung about the elbow from 18 to 42 degrees out (the goals lie on that circle, so the elbow barely moves), at the
    // height of the face. The hand never swings in over the head or up into a hat: big hair, hoods, wide hat brims (the
    // scarecrow's) and a chibi's big head on short arms stay clear. The head no longer rolls toward the
    // raised hand, and the trunk leans away from it only a little (a rigid Standard trunk notches at the waist).
    // The old goals sat at nine tenths of the arm's reach: a straight stick from shoulder to hand.
    keys: [
      { t: 0, handR: REST_R, elbowR: [0.66, -0.86, 0.12], head: [0, 0, 0], spine: [0, 0, 0] },
      { t: 0.2, handR: [0.71, 0.31, 0.2], head: [-3, -5, 0], spine: [0, -4, 1.5] },
      { t: 0.34, handR: [0.8, 0.25, 0.2] },
      { t: 0.48, handR: [0.62, 0.35, 0.2] },
      { t: 0.62, handR: [0.8, 0.25, 0.2] },
      { t: 0.76, handR: [0.62, 0.35, 0.2], head: [-3, -5, 0], spine: [0, -4, 1.5] },
      { t: 1, handR: REST_R, head: [0, 0, 0], spine: [0, 0, 0] }
    ]
  },
  {
    id: "cheer",
    label: "Cheer",
    group: "social",
    duration: 1.9,
    face: "joy",
    keys: [
      { t: 0, handR: REST_R, handL: REST_L, hips: [0, 0, 0], spine: [0, 0, 0], head: [0, 0, 0] },
      { t: 0.14, handR: [0.3, -0.3, 0.45], handL: [0.3, -0.3, 0.45], hips: [0, -0.12, 0], spine: [8, 0, 0] },
      { t: 0.3, handR: [0.48, 0.85, 0.19], handL: [0.53, 0.81, 0.19], hips: [0, 0.04, 0], spine: [-9, 0, 1], head: [-10, 0, -2] },
      { t: 0.45, handR: [0.56, 0.65, 0.22], handL: [0.59, 0.61, 0.21], hips: [0, -0.05, 0] },
      { t: 0.6, handR: [0.51, 0.87, 0.18], handL: [0.45, 0.86, 0.18], hips: [0, 0.04, 0] },
      { t: 0.78, handR: [0.61, 0.74, 0.2], handL: [0.53, 0.69, 0.22], hips: [0, -0.02, 0], spine: [-7, 0, -2], head: [-8, 0, 2] },
      { t: 1, handR: REST_R, handL: REST_L, hips: [0, 0, 0], spine: [0, 0, 0], head: [0, 0, 0] }
    ]
  },
  {
    id: "clap",
    label: "Clap",
    group: "social",
    duration: 1.7,
    face: "happy",
    keys: [
      { t: 0, handR: REST_R, handL: REST_L, spine: [0, 0, 0], head: [0, 0, 0] },
      { t: 0.16, handR: [0.18, -0.21, 0.52], handL: [0.12, -0.19, 0.5], spine: [-3, -4, 1], head: [-3, 2, -1] },
      { t: 0.26, spine: [4, 3, -1], head: [1, -1, 0] },
      { t: 0.37, spine: [-2, -3, 1], head: [-2, 1, 0] },
      { t: 0.48, spine: [3, 2, 0], head: [1, -1, 0] },
      { t: 0.59, spine: [-3, -4, 1], head: [-2, 2, -1] },
      { t: 0.7, spine: [4, 3, -1], head: [1, -1, 0] },
      { t: 0.81, handR: [0.15, -0.25, 0.48], handL: [0.08, -0.23, 0.46], spine: [-1, -2, 0], head: [-1, 1, 0] },
      { t: 1, handR: REST_R, handL: REST_L, spine: [0, 0, 0], head: [0, 0, 0] }
    ]
  },
  {
    id: "point",
    label: "Point",
    group: "social",
    duration: 1.6,
    face: "focused",
    keys: [
      { t: 0, handR: REST_R, spine: [0, 0, 0] },
      { t: 0.09, handR: [0.34, -0.51, 0.4], elbowR: [0.85, -0.5, -0.12] },
      { t: 0.24, handR: [-0.04, -0.03, 0.96], spine: [4, 7, 0], head: [-2, -9, 0] },
      { t: 0.8, handR: [-0.04, -0.01, 0.96], spine: [4, 7, 0], head: [-2, -9, 0] },
      { t: 0.9, handR: [0.34, -0.43, 0.47] },
      { t: 1, handR: REST_R, spine: [0, 0, 0] }
    ]
  },
  {
    id: "dance",
    label: "Dance",
    group: "social",
    duration: 1.6,
    loop: true,
    face: "joy",
    rooted: true,
    keys: [
      { t: 0, hips: [-0.11, -0.035, 0], hipsYaw: -11, spine: [1, 8, 8], head: [0, -7, -5], handR: [0.68, 0.49, 0.28], handL: [0.55, -0.32, 0.38], footL: [0.08, 0, 0], footR: [0.08, 0, 0] },
      { t: 0.25, hips: [0, -0.1, 0], hipsYaw: 0, spine: [5, 0, 0], head: [4, 0, 0], handR: [0.66, 0.05, 0.39], handL: [0.64, -0.04, 0.4], footL: [0.04, 0.11, 0.07], footR: [0.08, 0, 0] },
      { t: 0.5, hips: [0.11, -0.035, 0], hipsYaw: 11, spine: [1, -8, -8], head: [0, 7, 5], handR: [0.55, -0.32, 0.38], handL: [0.68, 0.49, 0.28], footL: [0.08, 0, 0], footR: [0.08, 0, 0] },
      { t: 0.75, hips: [0, -0.1, 0], hipsYaw: 0, spine: [5, 0, 0], head: [4, 0, 0], handR: [0.64, -0.04, 0.4], handL: [0.66, 0.05, 0.39], footL: [0.08, 0, 0], footR: [0.04, 0.11, 0.07] },
      { t: 1, hips: [-0.11, -0.035, 0], hipsYaw: -11, spine: [1, 8, 8], head: [0, -7, -5], handR: [0.68, 0.49, 0.28], handL: [0.55, -0.32, 0.38], footL: [0.08, 0, 0], footR: [0.08, 0, 0] }
    ]
  },
  {
    id: "laugh",
    label: "Laugh",
    group: "social",
    duration: 1.7,
    face: "joy",
    talk: true,
    keys: [
      { t: 0, spine: [0, 0, 0], head: [0, 0, 0], handR: REST_R, handL: REST_L, hips: [0, 0, 0] },
      { t: 0.15, spine: [-12, -3, 0], head: [-14, 3, 1], handR: [0.13, -0.41, 0.41], handL: [0.29, -0.66, 0.25], hips: [0, 0.01, 0] },
      { t: 0.3, spine: [4, 0, 0], head: [-4, 0, 0], hips: [0, -0.03, 0] },
      { t: 0.45, spine: [-12, 0, 0], head: [-14, 0, 0], hips: [0, 0.01, 0] },
      { t: 0.6, spine: [4, 0, 0], head: [-4, 0, 0], hips: [0, -0.03, 0] },
      { t: 0.78, spine: [-8, 3, 0], head: [-10, -3, 1], handR: [0.13, -0.41, 0.41], handL: [0.33, -0.69, 0.22], hips: [0, 0, 0] },
      { t: 1, spine: [0, 0, 0], head: [0, 0, 0], handR: REST_R, handL: REST_L, hips: [0, 0, 0] }
    ]
  },
  {
    id: "salute",
    label: "Salute",
    group: "social",
    duration: 1.5,
    face: "focused",
    keys: [
      { t: 0, handR: REST_R, elbowR: [0.55, -0.86, 0.1], spine: [0, 0, 0] },
      { t: 0.12, handR: [0.51, 0.15, 0.46], elbowR: [1, 0.1, -0.1] },
      { t: 0.22, handR: [0.48, 0.64, 0.44], spine: [-3, 0, 0], head: [-2, 0, 0] },
      { t: 0.78, handR: [0.48, 0.64, 0.44], spine: [-3, 0, 0], head: [-2, 0, 0] },
      { t: 0.9, handR: [0.51, 0.13, 0.46], elbowR: [0.82, -0.49, 0.1] },
      { t: 1, handR: REST_R, elbowR: [0.55, -0.86, 0.1], spine: [0, 0, 0] }
    ]
  },
  {
    id: "shrug",
    label: "Shrug",
    group: "social",
    duration: 1.3,
    face: "smug",
    keys: [
      { t: 0, handR: REST_R, handL: REST_L, head: [0, 0, 0] },
      { t: 0.35, handR: [0.62, -0.24, 0.44], handL: [0.61, -0.19, 0.43], head: [-4, 0, 9] },
      { t: 0.7, handR: [0.62, -0.27, 0.43], handL: [0.61, -0.24, 0.45], head: [-4, 0, 9] },
      { t: 1, handR: REST_R, handL: REST_L, head: [0, 0, 0] }
    ]
  },
  {
    id: "facepalm",
    label: "Facepalm",
    group: "social",
    duration: 1.9,
    face: "sleepy",
    keys: [
      { t: 0, handR: REST_R, head: [0, 0, 0], spine: [0, 0, 0] },
      { t: 0.11, handR: [0.23, -0.27, 0.49] },
      { t: 0.25, handR: [-0.24, 0.38, 0.6], head: [11, -3, 1], spine: [6, 0, 0] },
      { t: 0.75, handR: [-0.26, 0.36, 0.6], head: [16, -3, 4], spine: [8, 0, 0] },
      { t: 0.9, handR: [0.23, -0.27, 0.49] },
      { t: 1, handR: REST_R, head: [0, 0, 0], spine: [0, 0, 0] }
    ]
  },
  {
    id: "flex",
    label: "Flex",
    group: "social",
    duration: 1.9,
    face: "smug",
    keys: [
      { t: 0, handR: REST_R, handL: REST_L, elbowR: [0.55, -0.86, 0.1], elbowL: [0.55, -0.86, 0.1], spine: [0, 0, 0] },
      { t: 0.12, handR: [0.67, -0.12, 0.27], handL: [0.65, -0.13, 0.25], elbowR: [0.86, -0.42, -0.18], elbowL: [0.86, -0.42, -0.18] },
      { t: 0.25, handR: [0.56, 0.46, 0.2], handL: [0.57, 0.45, 0.19], elbowR: [1, 0.1, -0.18], elbowL: [1, 0.1, -0.18], spine: [-7, 0, 0] },
      { t: 0.5, handR: [0.5, 0.49, 0.22], handL: [0.51, 0.5, 0.22], spine: [-9, 7, 0], head: [1, -5, 1] },
      { t: 0.75, handR: [0.56, 0.47, 0.18], handL: [0.54, 0.47, 0.19], elbowR: [1, 0.1, -0.18], elbowL: [1, 0.1, -0.18], spine: [-9, -7, 0], head: [1, 5, -1] },
      { t: 0.88, handR: [0.66, -0.12, 0.27], handL: [0.64, -0.13, 0.25], elbowR: [0.86, -0.42, -0.18], elbowL: [0.86, -0.42, -0.18] },
      { t: 1, handR: REST_R, handL: REST_L, elbowR: [0.55, -0.86, 0.1], elbowL: [0.55, -0.86, 0.1], spine: [0, 0, 0] }
    ]
  },
  {
    id: "sit",
    label: "Sit",
    group: "social",
    duration: 1.8,
    hold: true,
    rooted: true,
    keys: [
      { t: 0, hips: [0, 0, 0], spine: [0, 0, 0], head: [0, 0, 0], handR: REST_R, handL: REST_L, footR: [0, 0, 0], footL: [0, 0, 0] },
      { t: 0.24, hips: [0, -0.27, -0.1], spine: [23, 0, 0], head: [-15, 0, 0], handR: [0.32, -0.59, 0.3], handL: [0.33, -0.59, 0.32], footR: [0.06, 0, 0.06], footL: [0.1, 0.04, 0.12] },
      { t: 0.59, hips: [0, -0.77, -0.16], spine: [14, 0, 0], head: [-9, 0, 0], handR: [0.31, -0.61, 0.41], handL: [0.31, -0.61, 0.41], footR: [0.13, 0, 0.49], footL: [0.14, 0.03, 0.61] },
      { t: 0.88, hips: [0, -0.9, -0.16], spine: [8, 0, -2], head: [-4, 0, 1], handR: [0.23, -0.68, 0.45], handL: [0.24, -0.68, 0.45], footR: [0.16, 0, 0.72], footL: [0.17, 0, 0.7] },
      { t: 1, hips: [0, -0.9, -0.16], spine: [8, 0, -2], head: [-4, 0, 1], handR: [0.23, -0.68, 0.45], handL: [0.24, -0.68, 0.45], footR: [0.16, 0, 0.72], footL: [0.17, 0, 0.7] }
    ]
  },
  // Fight
  {
    id: "punch",
    label: "Punch",
    group: "fight",
    duration: 0.75,
    face: "angry",
    events: [{ t: 0.45, name: "hit" }],
    keys: [
      { t: 0, handR: [0.14, -0.22, 0.48], handL: [0.02, 0.02, 0.61], wristR: [-1, 0, 0], wristL: [-1, 0, 0], spine: [0, 0, 0], hips: [0, 0, 0], footL: [0, 0, 0] },
      { t: 0.25, handR: [0.32, -0.16, 0.27], handL: [0.02, 0.03, 0.59], spine: [0, -21, 0], hips: [0, -0.05, -0.02] },
      { t: 0.45, handR: [-0.19, 0.04, 0.97], handL: [0.08, -0.07, 0.49], wristR: [0, -1, 0], spine: [7, 26, 1], hips: [0, -0.03, 0.07], footL: [0, 0, 0.14] },
      { t: 0.51, handR: [-0.14, 0.03, 0.92], handL: [0.06, -0.04, 0.49], wristR: [0, -1, 0], spine: [5, 22, 1], hips: [0, -0.02, 0.06], footL: [0, 0, 0.14] },
      { t: 0.66, handR: [0.19, -0.13, 0.56], handL: [0.04, -0.04, 0.53], wristR: [-1, 0, 0], spine: [2, 9, 1], hips: [0, -0.01, 0.03], footL: [0, 0, 0.14] },
      { t: 0.83, handR: [0.18, -0.2, 0.52], handL: [0.02, -0.1, 0.55], wristR: [-1, 0, 0], spine: [0, 0, 0], hips: [0, 0, 0], footL: [0, 0, 0.06] },
      { t: 1, handR: REST_R, handL: [0.36, -0.82, 0.14], footL: [0, 0, 0] }
    ]
  },
  {
    id: "swing",
    label: "Swing item",
    group: "fight",
    duration: 0.8,
    face: "angry",
    needs: "one",
    events: [{ t: 0.52, name: "hit" }],
    keys: [
      { t: 0, handL: REST_L, grip: [0, 0, 0], item: [0.12, 0.42, 0.9], spine: [0, 0, 0], hips: [0, 0, 0], footL: [0, 0, 0] },
      { t: 0.3, handL: [0.3, 0.02, 0.47], grip: [0.43, 1.06, -0.16], item: [0.64, 0.74, -0.24], spine: [-5, -22, 0], hips: [0, -0.02, -0.03] },
      { t: 0.42, handL: [0.45, -0.12, 0.12], grip: [0.3, 1.01, 0.26], item: [0.37, 0.51, 0.77], spine: [4, 3, 0], hips: [0, -0.04, 0.03], footL: [0, 0, 0.08] },
      { t: 0.52, handL: [0.49, -0.23, -0.15], grip: [-0.22, 0.65, 0.57], item: [-0.03, -0.11, 0.99], spine: [14, 23, 0], hips: [0, -0.05, 0.07], footL: [0, 0, 0.14] },
      { t: 0.67, handL: [0.38, -0.24, -0.24], grip: [-0.27, 0.42, 0.52], item: [-0.27, -0.58, 0.77], spine: [13, 19, 0], hips: [0, -0.05, 0.06], footL: [0, 0, 0.14] },
      { t: 1, handL: [0.36, -0.82, 0.14], grip: [0, 0, 0], item: [0.12, 0.42, 0.9], spine: [0, 0, 0], hips: [0, 0, 0], footL: [0, 0, 0] }
    ]
  },
  {
    id: "shoot",
    label: "Shoot",
    group: "fight",
    duration: 0.32,
    needs: "two",
    face: "focused",
    events: [{ t: 0.04, name: "fire" }],
    keys: [
      { t: 0, grip: [0, 0, 0], spine: [0, 0, 0] },
      { t: 0.07, grip: [0.045, 0.051, 0.022], spine: [-2, 0, 0] },
      { t: 0.22, grip: [0.11, 0.083, 0.073], spine: [-5, 0, -1] },
      { t: 0.55, grip: [0.032, 0.027, 0.022], spine: [-1, 0, 0] },
      { t: 1, grip: [0, 0, 0], spine: [0, 0, 0] }
    ]
  },
  {
    id: "block",
    label: "Guard",
    group: "fight",
    duration: 0.5,
    hold: true,
    face: "focused",
    keys: [
      { t: 0, handL: REST_L, handR: REST_R, wristL: [-1, 0, 0], wristR: [-1, 0, 0], hips: [0, 0, 0], spine: [0, 0, 0], footL: [0, 0, 0], footR: [0, 0, 0] },
      { t: 0.55, handL: [0.16, -0.08, 0.58], handR: [0.15, -0.17, 0.43] },
      { t: 1, handL: [-0.03, 0.09, 0.69], handR: [0.12, 0.03, 0.51], hips: [0, -0.09, 0], spine: [6, -14, 0], footL: [0, 0, 0.13], footR: [0.05, 0, -0.16] }
    ]
  },
  {
    id: "cast",
    label: "Cast spell",
    group: "fight",
    duration: 1.6,
    face: "focused",
    events: [{ t: 0.6, name: "cast" }],
    keys: [
      { t: 0, handR: REST_R, handL: REST_L, wristR: [-1, 0, 0], wristL: [-1, 0, 0], spine: [0, 0, 0], hips: [0, 0, 0], head: [0, 0, 0] },
      { t: 0.25, handR: [-0.01, -0.22, 0.6], handL: [0.04, -0.26, 0.61], wristR: [-0.7, 0.85, 0], wristL: [-0.8, 0.6, 0], spine: [-5, 0, 0], hips: [0, -0.04, -0.03], head: [8, 0, 0] },
      { t: 0.48, handR: [-0.07, -0.04, 0.66], handL: [0.05, -0.14, 0.68], wristR: [-1, 0.6, 0.18], wristL: [-1, 0.5, 0.12], spine: [-8, 0, 0], hips: [0, -0.05, -0.04], head: [6, 0, 0] },
      { t: 0.6, handR: [0.06, 0.04, 0.93], handL: [0.13, 0.02, 0.91], wristR: [0, -0.4, 1], wristL: [0, -0.4, 1], spine: [11, 0, 0], hips: [0, -0.04, 0.06], head: [-5, 0, 0] },
      { t: 0.78, handR: [0.07, 0.04, 0.9], handL: [0.12, 0.02, 0.88], wristR: [0, -0.4, 1], wristL: [0, -0.4, 1], spine: [9, 0, 0], hips: [0, -0.03, 0.05] },
      { t: 1, handR: REST_R, handL: REST_L, wristR: [-1, 0, 0], wristL: [-1, 0, 0], spine: [0, 0, 0], hips: [0, 0, 0], head: [0, 0, 0] }
    ],
    staffKeys: [
      { t: 0, grip: [0, 0, 0], item: [0.04, 1, 0.1], handL: REST_L, wristL: [-1, 0, 0], spine: [0, 0, 0], hips: [0, 0, 0] },
      { t: 0.29, grip: [0.22, 0.38, 0.06], item: [0.32, 0.94, -0.13], handL: [0.17, -0.19, 0.54], wristL: [-0.65, 0.8, 0.1], spine: [-7, -15, 0], hips: [0, -0.03, -0.04] },
      { t: 0.48, grip: [0.22, 0.52, 0.09], item: [0.31, 0.94, -0.16], handL: [0.12, -0.13, 0.59], spine: [-9, -18, 0] },
      { t: 0.6, grip: [0.08, 0.44, 0.54], item: [0.08, 0.73, 0.68], handL: [0.25, -0.14, 0.62], wristL: [0, -0.4, 1], spine: [10, 13, 0], hips: [0, -0.04, 0.08] },
      { t: 0.78, grip: [0.09, 0.39, 0.49], item: [0.13, 0.78, 0.61], handL: [0.32, -0.26, 0.43], spine: [8, 10, 0] },
      { t: 1, grip: [0, 0, 0], item: [0.04, 1, 0.1], handL: REST_L, wristL: [-1, 0, 0], spine: [0, 0, 0], hips: [0, 0, 0] }
    ]
  },
  { id: "kick", label: "Kick", group: "fight", duration: 1.3, clip: "sport_soccer_kick", face: "angry", rooted: true, events: [{ t: 0.34, name: "hit" }] },
  {
    id: "slash",
    label: "Slash (mocap)",
    group: "fight",
    duration: 1.2,
    clip: "combat_sword_attack",
    face: "angry",
    rooted: true,
    needs: "one",
    events: [{ t: 0.42, name: "hit" }],
    // The mocap drives the step and twist. These keys guide a separately scaled sword
    // around the temple and knees as the shoulder turns underneath it.
    keys: [
      { t: 0, grip: [0.1, 0.11, 0.21], item: [0.19, 0.56, 0.81] },
      { t: 0.17, grip: [0.49, 0.58, 0.17], item: [0.55, 0.8, 0.22] },
      { t: 0.3, grip: [0.73, 0.97, 0.1], item: [0.7, 0.66, -0.28] },
      { t: 0.38, grip: [0.51, 0.92, 0.37], item: [0.68, 0.61, 0.41] },
      { t: 0.42, grip: [-0.25, 0.66, 0.68], item: [-0.04, 0.11, 1], handL: [0.4, -0.41, 0.04] },
      { t: 0.5, grip: [-0.88, 0.28, 0.34], item: [-0.76, -0.25, 0.59], handL: [0.5, -0.49, 0.04] },
      { t: 0.65, grip: [-0.68, 0.16, 0.4], item: [-0.74, 0.13, 0.65], handL: [0.47, -0.6, 0.05] },
      { t: 0.83, grip: [0.25, 0.22, 0.21], item: [0.19, 0.57, 0.8], handL: [0.38, -0.73, 0.11] },
      { t: 1, grip: [0.14, 0.14, 0.21], item: [0.19, 0.56, 0.81], handL: [0.35, -0.82, 0.14] }
    ]
  },
  { id: "hit", label: "Get hit", group: "fight", duration: 0.63, clip: "core_receive_hit", face: "hurt" },
  { id: "knockdown", label: "Knocked down", group: "fight", duration: 1.6, hold: true, clip: "core_death", clipRange: [0.26, 3.12], face: "dizzy", rooted: true },
  { id: "getup", label: "Get up", group: "fight", duration: 1.44, face: "hurt", rooted: true },
  // Work
  {
    id: "pickup",
    label: "Pick up",
    group: "work",
    duration: 1.5,
    rooted: true,
    keys: [
      { t: 0, hips: [0, 0, 0], spine: [0, 0, 0], handR: REST_R, handL: REST_L, head: [0, 0, 0], wristR: [-1, 0, 0], footL: [0, 0, 0], footR: [0, 0, 0] },
      { t: 0.22, hips: [-0.08, -0.3, -0.06], spine: [32, -3, 7], handR: [0.19, -0.64, 0.61], handL: [0.34, -0.39, 0.34], head: [17, -6, 0], footL: [0.15, 0, -0.08], footR: [0.11, 0, 0.15] },
      // avatar-kit patch: Stagger the boots through the low reach.
      { t: 0.43, hips: [-0.045, -0.63, 0.018], footL: [0.23, 0, -0.32], footR: [-0.12, 0, 0.28], spine: [66, -8, 8], handR: [0.32, -0.28, 0.91], handL: [0.36, -0.4, 0.42], head: [6, -8, 0], wristR: [-0.6, -0.45, 0.59] },
      // avatar-kit patch: Stagger the boots through the low reach.
      { t: 0.54, hips: [-0.045, -0.63, 0.018], footL: [0.23, 0, -0.32], footR: [-0.12, 0, 0.28], spine: [66, -8, 8], handR: [0.32, -0.28, 0.91], handL: [0.36, -0.4, 0.42], head: [6, -8, 0] },
      { t: 0.8, hips: [-0.06, -0.2, 0], spine: [19, -4, 4], handR: [0.13, -0.33, 0.51], handL: [0.42, -0.61, 0.19], head: [8, -4, 0], footL: [0.15, 0, -0.08], footR: [0.11, 0, 0.15] },
      { t: 1, hips: [0, 0, 0], spine: [0, 0, 0], handR: [0.11, -0.39, 0.48], handL: [0.36, -0.82, 0.15], head: [3, 0, 0], wristR: [-1, 0, 0], footL: [0, 0, 0], footR: [0, 0, 0] }
    ]
  },
  {
    id: "throw",
    label: "Throw",
    group: "work",
    duration: 1.1,
    face: "focused",
    events: [{ t: 0.5, name: "throw" }],
    keys: [
      { t: 0, handR: REST_R, handL: REST_L, spine: [0, 0, 0], hips: [0, 0, 0], footL: [0, 0, 0], wristR: [-1, 0, 0] },
      { t: 0.3, handR: [0.54, 0.66, -0.42], handL: [0.16, -0.04, 0.61], spine: [-8, -27, 0], hips: [0, -0.04, -0.05], wristR: [-0.15, 0.7, 1], elbowR: [0.91, 0.04, -0.4] },
      { t: 0.43, handR: [0.55, 0.81, 0.36], handL: [0.23, -0.13, 0.38], spine: [0, -3, 0], hips: [0, -0.03, 0.015], wristR: [0, 0.2, 1] },
      { t: 0.5, handR: [0.1, 0.53, 0.81], handL: [0.33, -0.3, 0.09], spine: [10, 16, 0], hips: [0, -0.03, 0.05], footL: [0, 0.01, 0.16], wristR: [0, -0.78, 0.52] },
      { t: 0.67, handR: [-0.22, -0.13, 0.88], handL: [0.43, -0.36, -0.12], spine: [18, 24, 0], hips: [0, -0.04, 0.08], footL: [0, 0, 0.16], wristR: [0, -1, 0] },
      { t: 0.83, handR: [0.27, -0.48, 0.41], handL: [0.41, -0.61, 0.11], wristR: [-1, 0, 0] },
      { t: 1, handR: REST_R, handL: [0.36, -0.82, 0.15], spine: [0, 0, 0], hips: [0, 0, 0], footL: [0, 0, 0], wristR: [-1, 0, 0] }
    ]
  },
  {
    id: "eat",
    label: "Eat",
    group: "work",
    duration: 2.1,
    talk: true,
    face: "happy",
    keys: [
      { t: 0, handR: [0.39, -0.82, 0.15], head: [0, 0, 0], wristR: [-1, 0, 0] },
      { t: 0.2, handR: [-0.23, 0.22, 0.64], head: [8, -4, 0], wristR: [-0.24, 0.2, -1] },
      { t: 0.36, handR: [-0.2, -0.08, 0.67], head: [3, 0, 0], wristR: [-0.62, 0.48, -0.38] },
      { t: 0.52, handR: [-0.23, 0.22, 0.64], head: [8, -4, 0], wristR: [-0.24, 0.2, -1] },
      { t: 0.68, handR: [-0.2, -0.08, 0.67], head: [3, 0, 0], wristR: [-0.62, 0.48, -0.38] },
      { t: 0.84, handR: [-0.23, 0.22, 0.64], head: [8, -4, 0], wristR: [-0.24, 0.2, -1] },
      { t: 1, handR: [0.39, -0.82, 0.15], head: [0, 0, 0], wristR: [-1, 0, 0] }
    ]
  },
  {
    id: "interact",
    label: "Use",
    group: "work",
    duration: 1.15,
    face: "focused",
    keys: [
      { t: 0, handR: REST_R, wristR: [-1, 0, 0], spine: [0, 0, 0], head: [0, 0, 0] },
      { t: 0.25, handR: [0.14, -0.25, 0.42], wristR: [-1, -0.22, 0.07], head: [7, -7, 0] },
      { t: 0.43, handR: [0.12, -0.15, 0.72], wristR: [-1, -0.2, 0.04], spine: [4, -2, 0] },
      { t: 0.51, handR: [0.1, -0.15, 0.94], wristR: [-1, -0.22, 0.08], spine: [7, -2, 0] },
      { t: 0.62, handR: [0.11, -0.16, 0.73], wristR: [-1, -0.24, 0.12], spine: [4, 0, 0] },
      { t: 0.75, handR: [0.14, -0.33, 0.48], wristR: [-0.92, -0.34, 0.14], spine: [2, 0, 0] },
      { t: 1, handR: REST_R, wristR: [-1, 0, 0], spine: [0, 0, 0], head: [0, 0, 0] }
    ]
  }
];
var ACTION_BY_ID = new Map(ACTIONS.map((action) => [action.id, action]));
var FIELDS = ["handR", "handL", "elbowR", "elbowL", "wristR", "wristL", "spine", "head", "hips", "footR", "footL", "grip", "item"];
function createKeySample() {
  const has = {};
  const value = {};
  for (const field of FIELDS) {
    has[field] = false;
    value[field] = [0, 0, 0];
  }
  return { has, value, hipsYaw: 0 };
}
function ease(t) {
  return t * t * (3 - 2 * t);
}
function sampleKeys(keys, t, out) {
  for (const field of FIELDS) {
    let before2 = null;
    let after2 = null;
    for (const key of keys) {
      if (key[field] === void 0) continue;
      if (key.t <= t) before2 = key;
      else if (!after2) after2 = key;
    }
    const target3 = out.value[field];
    if (!before2 && !after2) {
      out.has[field] = false;
      continue;
    }
    out.has[field] = true;
    const a = (before2 ?? after2)[field];
    const b = (after2 ?? before2)[field];
    const span = before2 && after2 ? after2.t - before2.t : 0;
    const k = span > 0 ? ease((t - before2.t) / span) : 0;
    target3[0] = a[0] + (b[0] - a[0]) * k;
    target3[1] = a[1] + (b[1] - a[1]) * k;
    target3[2] = a[2] + (b[2] - a[2]) * k;
  }
  let before = null;
  let after = null;
  for (const key of keys) {
    if (key.hipsYaw === void 0) continue;
    if (key.t <= t) before = key;
    else if (!after) after = key;
  }
  if (!before && !after) out.hipsYaw = 0;
  else {
    const a = (before ?? after).hipsYaw;
    const b = (after ?? before).hipsYaw;
    const span = before && after ? after.t - before.t : 0;
    out.hipsYaw = a + (b - a) * (span > 0 ? ease((t - before.t) / span) : 0);
  }
  return out;
}

// src/lab/src/hit-fall/fall.ts
import { Quaternion as Quaternion4, Vector3 as Vector35 } from "three";

// src/lab/src/hit-fall/pose.ts
import { Quaternion as Quaternion2, Vector3 as Vector33 } from "three";
var JOINTS = [
  "hips",
  "spine",
  "spine1",
  "spine2",
  "neck",
  "head",
  "shoulderL",
  "armL",
  "forearmL",
  "handL",
  "shoulderR",
  "armR",
  "forearmR",
  "handR",
  "upLegL",
  "legL",
  "footL",
  "upLegR",
  "legR",
  "footR"
];
var NJ = JOINTS.length;
var J2 = Object.fromEntries(JOINTS.map((name, index) => [name, index]));
var PARENT = [
  -1,
  0,
  1,
  2,
  3,
  4,
  3,
  6,
  7,
  8,
  3,
  10,
  11,
  12,
  0,
  14,
  15,
  0,
  17,
  18
];
var RestSkeleton = class {
  offset;
  restPos = [];
  armLen;
  legLen;
  hipHeight;
  ankleHeight;
  height;
  constructor(offsets, height) {
    this.offset = offsets.map((o) => o.clone());
    for (let i = 0; i < NJ; i += 1) {
      const p = PARENT[i];
      this.restPos.push(p < 0 ? this.offset[i].clone() : this.restPos[p].clone().add(this.offset[i]));
    }
    this.armLen = this.offset[J2.forearmL].length() + this.offset[J2.handL].length();
    this.legLen = this.offset[J2.legL].length() + this.offset[J2.footL].length();
    this.hipHeight = this.restPos[J2.hips].y;
    this.ankleHeight = this.restPos[J2.footL].y;
    this.height = height;
  }
};
var Pose2 = class {
  rot = [];
  /** Hips offset from the rest position, model space, metres. */
  root = new Vector33();
  constructor() {
    for (let i = 0; i < NJ; i += 1) this.rot.push(new Quaternion2());
  }
  identity() {
    for (const q of this.rot) q.identity();
    this.root.set(0, 0, 0);
    return this;
  }
  copy(other) {
    for (let i = 0; i < NJ; i += 1) this.rot[i].copy(other.rot[i]);
    this.root.copy(other.root);
    return this;
  }
  /** Blend towards `other` by `weight`, optionally per joint through `mask` (0..1 each). */
  blend(other, weight, mask, rootWeight = 1) {
    if (weight <= 0) return this;
    for (let i = 0; i < NJ; i += 1) {
      const w = mask ? weight * mask[i] : weight;
      if (w > 0) this.rot[i].slerp(other.rot[i], Math.min(1, w));
    }
    const rw = (mask ? mask[J2.hips] : 1) * weight * rootWeight;
    if (rw > 0) this.root.lerp(other.root, Math.min(1, rw));
    return this;
  }
};
var FK2 = class {
  pos = [];
  rot = [];
  constructor() {
    for (let i = 0; i < NJ; i += 1) {
      this.pos.push(new Vector33());
      this.rot.push(new Quaternion2());
    }
  }
  compute(skel, pose) {
    for (let i = 0; i < NJ; i += 1) {
      const p = PARENT[i];
      if (p < 0) {
        this.rot[i].copy(pose.rot[i]);
        this.pos[i].copy(skel.offset[i]).add(pose.root);
      } else {
        this.rot[i].multiplyQuaternions(this.rot[p], pose.rot[i]);
        this.pos[i].copy(skel.offset[i]).applyQuaternion(this.rot[p]).add(this.pos[p]);
      }
    }
    return this;
  }
};
var _a = new Vector33();
var _dir = new Vector33();
var _pole = new Vector33();
var _newMid = new Vector33();
var _newEnd = new Vector33();
var _cur = new Vector33();
var _want = new Vector33();
var _q = new Quaternion2();
var _nUpper = new Quaternion2();
var _nMid = new Quaternion2();
var _inv = new Quaternion2();
var _target = new Vector33();
function solveLimb2(skel, pose, fk, upper, target3, poleHint, weight = 1) {
  if (weight <= 0) return;
  const mid = upper + 1;
  const end = upper + 2;
  const parent3 = PARENT[upper];
  const l1 = skel.offset[mid].length();
  const l2 = skel.offset[end].length();
  _a.copy(fk.pos[upper]);
  _target.copy(fk.pos[end]).lerp(target3, Math.min(1, weight));
  _dir.copy(_target).sub(_a);
  let d = _dir.length();
  if (d < 1e-5) return;
  _dir.multiplyScalar(1 / d);
  d = Math.min(Math.max(d, Math.abs(l1 - l2) + 1e-4), (l1 + l2) * 0.9995);
  const cosA = Math.min(1, Math.max(-1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)));
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  _pole.copy(poleHint).addScaledVector(_dir, -poleHint.dot(_dir));
  if (_pole.lengthSq() < 1e-8) {
    _pole.copy(fk.pos[mid]).sub(_a);
    _pole.addScaledVector(_dir, -_pole.dot(_dir));
    if (_pole.lengthSq() < 1e-8) _pole.set(0, 0, 1).addScaledVector(_dir, -_dir.z);
  }
  _pole.normalize();
  _newMid.copy(_a).addScaledVector(_dir, cosA * l1).addScaledVector(_pole, sinA * l1);
  _newEnd.copy(_a).addScaledVector(_dir, d);
  _cur.copy(fk.pos[mid]).sub(_a).normalize();
  _want.copy(_newMid).sub(_a).normalize();
  _q.setFromUnitVectors(_cur, _want);
  _nUpper.multiplyQuaternions(_q, fk.rot[upper]);
  _nMid.multiplyQuaternions(_nUpper, pose.rot[mid]);
  _cur.copy(skel.offset[end]).normalize().applyQuaternion(_nMid);
  _want.copy(_newEnd).sub(_newMid).normalize();
  _q.setFromUnitVectors(_cur, _want);
  _nMid.premultiply(_q);
  const endWorld = fk.rot[end];
  if (parent3 >= 0) _inv.copy(fk.rot[parent3]).invert();
  else _inv.identity();
  pose.rot[upper].multiplyQuaternions(_inv, _nUpper);
  _inv.copy(_nUpper).invert();
  pose.rot[mid].multiplyQuaternions(_inv, _nMid);
  _inv.copy(_nMid).invert();
  pose.rot[end].multiplyQuaternions(_inv, endWorld);
}
var _ex = new Quaternion2();
var _ey = new Quaternion2();
var _ez = new Quaternion2();
var AX = new Vector33(1, 0, 0);
var AY = new Vector33(0, 1, 0);
var AZ = new Vector33(0, 0, 1);
var DEG = Math.PI / 180;
function eulerDeg2(pitch, yaw2, roll, out = new Quaternion2()) {
  _ex.setFromAxisAngle(AX, pitch * DEG);
  _ey.setFromAxisAngle(AY, yaw2 * DEG);
  _ez.setFromAxisAngle(AZ, roll * DEG);
  return out.copy(_ey).multiply(_ex).multiply(_ez);
}
function smoothstep2(edge0, edge1, x) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}
var wrist = new Vector33();
var rotation2 = new Quaternion2();
function reachPalm(skeleton, pose, fk, left, palmOffset, target3, palmOrientation, elbowPole, weight) {
  if (weight <= 0) return;
  const hand = left ? J2.handL : J2.handR;
  wrist.copy(palmOffset).applyQuaternion(palmOrientation).negate().add(target3);
  fk.compute(skeleton, pose);
  solveLimb2(skeleton, pose, fk, left ? J2.armL : J2.armR, wrist, elbowPole, weight);
  fk.compute(skeleton, pose);
  rotation2.copy(fk.rot[PARENT[hand]]).invert().multiply(palmOrientation);
  pose.rot[hand].slerp(rotation2, weight);
}

// src/lab/src/hit-fall/settle.ts
import { Quaternion as Quaternion3, Vector3 as Vector34 } from "three";

// src/lab/src/hit-fall/bounds.ts
var parts = [
  [J2.hips],
  [J2.spine],
  [J2.spine1],
  [J2.spine2],
  [J2.head],
  [J2.shoulderL, J2.shoulderR],
  [J2.armL, J2.armR],
  [J2.forearmL, J2.forearmR],
  [J2.handL, J2.handR],
  [J2.upLegL, J2.upLegR],
  [J2.legL, J2.legR],
  [J2.footL, J2.footR]
];
var shapeIndex = new Int8Array(NJ).fill(-1);
parts.forEach((joints, i) => joints.forEach((j) => {
  shapeIndex[j] = i;
}));
var shapes = {
  standard: [
    [0, 0.04887, 0, 0.08959, 0.04072, 0.04887, 0],
    // hips
    null,
    [0, 0, 0, 0.0733, 0.05701, 0.03258, 0],
    // spine1
    [-27e-5, 0.08343, 4e-5, 0.08745, 0.08887, 0.0525, 5e-3],
    // spine2
    [0, 0.08145, 0, 0.06516, 0.06515, 0.06516, 0],
    // head
    null,
    [0.06007, 0, 611e-5, 0.09468, 0.02443, 0.03665, 0],
    // arm
    [0.07737, 0, 0, 0.08552, 0.02443, 0.02443, 0],
    // forearm
    [0.04072, 0, 0, 0.03258, 0.03258, 0.03258, 0],
    // hand
    [0, -0.09366, 0, 0.04072, 0.10995, 0.04072, 0],
    // upLeg
    [0, -0.08959, 0, 0.03258, 0.09774, 0.03258, 0],
    // leg
    [0, -0.03258, 0.02443, 0.04072, 0.04072, 0.0733, 0]
    // foot
  ],
  enhanced: [
    [-17e-4, 0.03847, 492e-5, 0.09846, 0.04845, 0.06259, 0.01235],
    // hips
    null,
    [8e-5, 13e-4, 7e-4, 0.06525, 0.03577, 0.02388, 0.02337],
    // spine1
    [599e-5, 0.08593, 848e-5, 0.07368, 0.0547, 0.05117, 0.04428],
    // spine2
    [-769e-5, 0.08208, -0.04371, 0.05876, 0.07342, 0.08089, 0.03977],
    // head
    null,
    [0.07784, 424e-5, 28e-4, 0.0762, 0.01288, 795e-5, 0.02259],
    // arm
    [0.08348, 0, 0, 0.05905, 0.02443, 0.02443, 0],
    // forearm
    [0.0436, -0.0105, 69e-5, 0.01946, 0, 0.01079, 0.0311],
    // hand
    [2e-5, -0.09774, 0, 0.04073, 0.08955, 0.04067, 5e-5],
    // upLeg
    [96e-4, -0.0694, 163e-5, 0.03336, 0.09535, 0.03839, 0.01125],
    // leg
    [922e-5, -0.0493, 0.02688, 0.04746, 0.02409, 0.07763, 0]
    // foot
  ],
  toon: [
    [-347e-5, 0.0252, 513e-5, 0.03026, 829e-5, 0.042, 0.01915],
    // hips
    [656e-5, 0.03956, 976e-5, 0.03983, 0, 0.03979, 0.02063],
    // spine
    [574e-5, 0.01931, 0.01649, 0.02741, 0, 0.04605, 0.03447],
    // spine1
    [-206e-5, 0.03744, 569e-5, 89e-5, 73e-4, 0, 599e-5],
    // spine2
    [-27e-5, 0.07582, -377e-5, 0.02288, 0.03355, 0, 0.08728],
    // head
    [0.02743, -0.01766, 26e-5, 81e-4, 768e-5, 0.03138, 0.02669],
    // shoulder
    [0.04346, -0.01087, 8e-5, 0.05061, 233e-5, 0.01381, 0.02055],
    // arm
    [0.05834, -129e-5, -16e-5, 0.04528, 0, 724e-5, 0.02164],
    // forearm
    [0.05309, -0.01264, 49e-4, 0.02892, 0, 0.01178, 0.02114],
    // hand
    [-3e-3, -0.026, -5e-3, 2e-3, 0.044, 0, 0.057],
    // upper thigh includes the seat when folded
    [493e-5, -0.076, -0.0324, 48e-4, 0.10608, 0.01423, 0.03614],
    // leg
    [0.01069, -0.07681, 0.04807, 0.05367, 0.01707, 0.07781, 615e-5]
    // foot
  ],
  // The two native Toon exports have different heads, shoulders, boots and finger weights.
  toonNat: [
    [518e-5, 0.02389, 802e-5, 0.02281, 0, 0.03686, 0.02809],
    // hips
    [66e-5, 0.03615, 901e-5, 0.02266, 0, 0.04065, 0.0187],
    // spine
    [51e-4, 0.01883, 0.0162, 0.01351, 0, 0.04295, 0.03735],
    // spine1
    [-161e-5, 0.03743, 535e-5, 249e-5, 85e-4, 0, 44e-4],
    // spine2
    [76e-5, 0.07463, -34e-4, 0.02458, 0.03294, 0, 0.08724],
    // head
    [0.02733, -0.0163, 231e-5, 749e-5, 585e-5, 0.03096, 0.02978],
    // shoulder
    [0.04919, -696e-5, -484e-5, 0.04157, 61e-5, 136e-5, 0.02969],
    // arm
    [0.05791, -12e-4, 26e-5, 0.04379, 0, 415e-5, 0.02335],
    // forearm
    [0.04417, -0.01442, 81e-5, 0.01638, 0, 424e-5, 0.02945],
    // hand
    [354e-5, -0.06681, -87e-5, 0, 0.06567, 0, 0.07053],
    // upLeg
    [977e-5, -0.10432, -0.02961, 0, 0.06776, 0.01054, 0.04339],
    // leg
    [0.01518, -0.06186, 0.04466, 0.02977, 0.02596, 0.0751, 0.01145]
    // foot
  ],
  toonJosh: [
    [-367e-5, 0.01559, -54e-5, 0.01607, 0, 0.01624, 0.0626],
    // hips
    [-442e-5, 0.03897, -33e-5, 0.03124, 0.01408, 0.06172, 0.01685],
    // spine
    [-481e-5, 0.01724, -731e-5, 0.0234, 0, 0.06179, 0.01618],
    // spine1
    [-211e-5, 0.02043, -23e-4, 0.03337, 296e-5, 0.0633, 591e-5],
    // spine2
    [-0.01632, 0.10634, 0.03729, 794e-5, 0.02862, 0, 0.09551],
    // head
    [0.04748, -0.0182, 328e-5, 72e-5, 0.01055, 0.04255, 0.03295],
    // shoulder
    [0.05036, -532e-5, -553e-5, 0.03906, 114e-5, 499e-5, 0.04217],
    // arm
    [0.05279, -152e-5, -82e-5, 0.0421, 0, 607e-5, 0.02761],
    // forearm
    [0.05691, -0.01322, -47e-4, 0.01383, 114e-5, 867e-5, 0.03523],
    // hand
    [0.01101, -0.06414, 417e-5, 0, 0.06749, 231e-5, 0.06379],
    // upLeg
    [0.01185, -0.10609, -0.0318, 0, 0.07074, 0.01666, 0.04365],
    // leg
    [0.01024, -0.06311, 0.04395, 0.01407, 0.01009, 0.08033, 0.02364]
    // foot
  ]
};
var nativeCorners = {
  toon: [[J2.handL, 0.08148, -0.02368, -0.02832], [J2.handL, 0.07894, -0.02188, -0.02984], [J2.handL, 0.09484, -0.03267, -969e-5]],
  toonNat: [
    [J2.handL, 0.06859, -0.03917, -0.02983],
    [J2.footR, -0.0408, -0.09042, 0.13825],
    [J2.footL, 0.03525, -0.09347, 0.13174],
    [J2.footR, -0.02316, -0.09239, 0.13923],
    [J2.footL, 0.02513, -0.09627, 0.13037]
  ],
  toonJosh: [
    [J2.handL, 0.07264, -0.04146, -0.04614],
    [J2.handL, 0.06884, -0.04947, -0.03922],
    [J2.footL, 0.03905, -0.09177, 0.14629],
    [J2.footR, -0.03651, -0.08847, 0.14228],
    [J2.handR, -0.05844, -0.04753, -0.03808],
    [J2.handL, 0.06391, -0.04632, -0.03582]
  ],
  enhancedNat: [
    [J2.legR, -0.03593, -139e-5, 0.05782],
    [J2.hips, 0.048875, -0.011418, -0.080427],
    [J2.hips, -0.048875, -0.011418, -0.080427],
    [J2.legL, -0.036656, 0.024437, 0.048875],
    [J2.legR, 0.036656, 0.024437, 0.048875],
    [J2.handL, 0.0613, 0.03689, 0.03187],
    [J2.handR, -0.0889, 0.039, 0.0308]
  ],
  enhancedJosh: [
    [J2.handL, 0.06446, 0.05286, 0.0392],
    [J2.handR, -0.0958, 0.0547, 0.034],
    [J2.footL, 0.0448, 0, 0.09775],
    [J2.footR, -0.0448, 0, 0.09775]
  ]
};
function shapeTable(style) {
  if (style === "enhancedNat" || style === "enhancedJosh") return shapes.enhanced;
  return shapes[style === "classic" ? "standard" : style];
}
function support(q, cx, cy, cz, rx, ry, rz) {
  const x = 2 * (q.x * q.y + q.w * q.z);
  const y = 1 - 2 * (q.x * q.x + q.z * q.z);
  const z = 2 * (q.y * q.z - q.w * q.x);
  return x * cx + y * cy + z * cz - Math.abs(x) * rx - Math.abs(y) * ry - Math.abs(z) * rz;
}
function supportOffset(skel, style, joint, rotation3) {
  const p = shapeIndex[joint];
  const b = shapeTable(style)[p];
  if (!b) return 0;
  const cx = parts[p][0] === joint ? b[0] : -b[0];
  let offset = support(rotation3, cx, b[1], b[2], b[3], b[4], b[5]) - b[6];
  const corners = nativeCorners[style];
  if (corners) {
    for (const [j, x, y, z] of corners)
      if (j === joint) offset = Math.min(offset, support(rotation3, x, y, z, 0, 0, 0));
  }
  return skel.height * offset;
}
function segmentBottom(skel, fk, style, joint) {
  return fk.pos[joint].y + supportOffset(skel, style, joint, fk.rot[joint]);
}
function floorOffset(skel, fk, style) {
  const table = shapeTable(style);
  let lowest = Infinity;
  for (let p = 0; p < parts.length; p++) {
    const b = table[p];
    if (!b) continue;
    const joints = parts[p];
    for (let side = 0; side < joints.length; side++) {
      const j = joints[side];
      const offset = support(fk.rot[j], side ? -b[0] : b[0], b[1], b[2], b[3], b[4], b[5]) - b[6];
      lowest = Math.min(lowest, fk.pos[j].y + skel.height * offset);
    }
  }
  const corners = nativeCorners[style];
  if (corners) for (const [j, x, y, z] of corners) {
    const offset = support(fk.rot[j], x, y, z, 0, 0, 0);
    lowest = Math.min(lowest, fk.pos[j].y + skel.height * offset);
  }
  if (style === "toon") {
    lowest = Math.min(
      lowest,
      Math.min(fk.pos[J2.upLegL].y, fk.pos[J2.upLegR].y) - skel.height * 0.071,
      Math.min(fk.pos[J2.legL].y, fk.pos[J2.legR].y) - skel.height * 0.036
    );
  }
  const hip = fk.rot[J2.hips];
  const facingUp = 2 * (hip.y * hip.z - hip.w * hip.x);
  const margin = style === "toonNat" ? 0.011 : style === "toonJosh" ? 6e-3 : style === "toon" ? 35e-4 - 25e-4 * facingUp : table === shapes.enhanced ? 25e-4 : 3e-3;
  return margin - lowest;
}
function rigidBoxBottom(bone, part, unit, slim, overlay) {
  const head = part === 1, torso = part === 0, arm = part === 2 || part === 3;
  const width = head || torso ? 8 : arm && slim ? 3 : 4;
  const extra = overlay ? head ? 0.5 : 0.25 : 0;
  const side = part === 3 ? 1 : -1;
  return bone.position.y + unit * support(
    bone.quaternion,
    arm ? side * (width / 2 - 1) : 0,
    head ? 4 : torso ? 6 : arm ? -4 : -6,
    0,
    width / 2 + extra,
    (head ? 4 : 6) + extra,
    (head ? 4 : 2) + extra
  );
}

// src/lab/src/hit-fall/settle.ts
var up = new Vector34(0, 1, 0);
var axis = new Vector34();
var target2 = new Vector34();
var startRotation = new Quaternion3();
var twist = new Quaternion3();
var world = new Quaternion3();
var parent2 = new Quaternion3();
function restOnFloor(rig, pose, back, style, sideFall = false) {
  const rigid = style === "classic";
  const { skel, fk } = rig;
  fk.compute(skel, pose);
  function spread(j, radians) {
    world.copy(fk.rot[j]).premultiply(twist.setFromAxisAngle(up, radians));
    pose.rot[j].copy(fk.rot[PARENT[j]]).invert().multiply(world);
  }
  const sign = back ? 1 : -1;
  if (rigid) {
    pose.rot[J2.spine].multiply(twist.setFromAxisAngle(up, back ? -0.16 : 0.25));
    fk.compute(skel, pose);
    for (const [joint, side, angle] of [[J2.armL, 1, 0.18], [J2.armR, -1, 0.97]]) {
      axis.set(side, 0, 0).applyQuaternion(fk.rot[joint]);
      if (back && joint === J2.armL) target2.set(-0.52, 0.46, 0.72).normalize();
      else if (back) target2.set(-0.95, 0.18, -0.24).normalize();
      else target2.set(side * Math.sin(angle), 0, -Math.cos(angle));
      world.setFromUnitVectors(axis, target2).multiply(fk.rot[joint]);
      pose.rot[joint].copy(fk.rot[PARENT[joint]]).invert().multiply(world);
      pose.rot[joint + 1].identity();
    }
    spread(J2.upLegL, sign * 0.49);
    const fit = (joint, pitch, yaw2 = 0, roll = 0) => pose.rot[joint].premultiply(eulerDeg2(pitch, yaw2, roll, twist));
    fit(J2.neck, back ? 4 : -16);
    fit(J2.head, back ? -5 : 10.5);
    if (back) fit(J2.armR, 11.22, -6.48, 12.75);
    else {
      fit(J2.armL, 0, 18, -25);
      fit(J2.armR, 0, 0, 15.5);
    }
    fit(J2.upLegL, back ? -29.5 : 17);
    fit(J2.upLegR, back ? 4 : 4.5);
    if (back) {
      pose.rot[J2.head].multiply(twist.setFromAxisAngle(up, -1.3));
      pose.rot[J2.hips].premultiply(twist.setFromAxisAngle(up, -0.42));
    }
    fk.compute(skel, pose);
    return;
  }
  spread(J2.upLegR, -sign * (sideFall ? 0.44 : 0.23));
  spread(J2.upLegL, sign * 0.58);
  spread(J2.armL, sign * 1);
  spread(J2.armR, -sign * 0.28);
  fk.compute(skel, pose);
  if (!rigid) {
    const hip = fk.pos[J2.upLegL], heel = fk.pos[J2.footL];
    target2.copy(heel).lerp(hip, back ? 0.44 : 0.39);
    target2.y = heel.y + skel.legLen * (back ? 0.025 : 0.11);
    axis.set(sideFall ? style === "toon" ? 0.91 : 1.45 : 0.85, sideFall ? style === "toon" ? 0.88 : 0.36 : back ? 0.9 : 0.25, 0);
    solveLimb2(skel, pose, fk, J2.upLegL, target2, axis);
    fk.compute(skel, pose);
    spread(J2.forearmR, sign * 0.55);
    fk.compute(skel, pose);
    const groundShift = rig.floorOffset(pose, fk);
    const floor = -groundShift + 4e-3;
    const easeDown = (pivot, tip, limit, clearanceAtRest = 0) => {
      axis.subVectors(fk.pos[tip], fk.pos[pivot]);
      const length = Math.hypot(axis.x, axis.z);
      if (length < 0.01) return;
      const clearance = segmentBottom(skel, fk, rig.floorProfile ?? style, tip) - floor - clearanceAtRest;
      const drop = Math.min(limit, Math.max(0, clearance / length));
      axis.set(axis.z / length, 0, -axis.x / length);
      startRotation.copy(fk.rot[pivot]);
      parent2.copy(fk.rot[PARENT[pivot]]).invert();
      function lower(angle) {
        twist.setFromAxisAngle(axis, angle).multiply(startRotation);
        pose.rot[pivot].multiplyQuaternions(parent2, twist);
        fk.compute(skel, pose);
      }
      lower(drop);
      if (rig.floorOffset(pose, fk) > groundShift + 1e-4) {
        let low = 0, high = drop;
        for (let i = 0; i < 6; i++) {
          const angle = (low + high) / 2;
          lower(angle);
          if (rig.floorOffset(pose, fk) > groundShift) high = angle;
          else low = angle;
        }
        lower(low);
      }
    };
    easeDown(J2.upLegR, J2.footR, 0.3, style === "toon" ? 0.014 : 0);
    easeDown(J2.legL, J2.footL, 0.34, style === "toon" ? 0.014 : style === "enhanced" ? 7e-3 : 0);
    easeDown(J2.armL, J2.handL, 0.2);
    easeDown(J2.forearmL, J2.handL, 0.32, 0.012);
    easeDown(J2.forearmR, J2.handR, 0.21);
    if (sideFall && back) {
      pose.rot[J2.legR].identity();
      const flex = style === "standard" ? -70 : style === "enhanced" ? -45 : 0;
      const roll = style === "standard" ? -25 : style === "enhanced" ? 42 : 0;
      eulerDeg2(flex, 0, roll, pose.rot[J2.footR]);
      fk.compute(skel, pose);
      axis.subVectors(fk.pos[J2.footR], fk.pos[J2.upLegR]).normalize();
      target2.copy(axis).setY(0).normalize();
      target2.y = -Math.tan(5 * Math.PI / 180);
      target2.normalize();
      world.setFromUnitVectors(axis, target2).multiply(fk.rot[J2.upLegR]);
      pose.rot[J2.upLegR].copy(fk.rot[J2.hips]).invert().multiply(world);
      if (style === "toon") {
        pose.rot[J2.upLegL].multiply(eulerDeg2(-4.5, 0, -5.5, twist));
        pose.rot[J2.spine].multiply(eulerDeg2(0.5, 0, 0, twist));
        pose.rot[J2.armL].multiply(eulerDeg2(-9.5, 0, 0, twist));
        pose.rot[J2.armR].multiply(eulerDeg2(-2, 0, 0, twist));
      }
    }
  }
  fk.compute(skel, pose);
  axis.subVectors(fk.pos[J2.hips], fk.pos[J2.spine2]);
  const heading = Math.atan2(axis.x, axis.z);
  target2.subVectors(fk.pos[J2.shoulderL], fk.pos[J2.shoulderR]);
  const left = Math.sign(Math.cos(heading) * target2.x - Math.sin(heading) * target2.z) || 1;
  function headingAt(j, tip, outward, allowFold = false) {
    axis.subVectors(fk.pos[tip], fk.pos[j]);
    if (Math.hypot(axis.x, axis.z) < 1e-3) return;
    const along2 = axis.x * Math.sin(heading) + axis.z * Math.cos(heading);
    const desired = heading + left * outward + (allowFold && along2 < 0 ? Math.PI : 0);
    spread(j, desired - Math.atan2(axis.x, axis.z));
    fk.compute(skel, pose);
  }
  headingAt(J2.upLegR, J2.legR, -0.1);
  headingAt(J2.legR, J2.footR, -0.1, true);
  headingAt(J2.upLegL, J2.legL, 0.48);
  headingAt(J2.legL, J2.footL, 0.48, true);
  headingAt(J2.armL, J2.forearmL, 0.29);
  headingAt(J2.forearmL, J2.handL, -0.84);
  headingAt(J2.armR, J2.forearmR, -0.87);
  headingAt(J2.forearmR, J2.handR, 0.25);
  fk.compute(skel, pose);
}
function settleLimbs(frame, pose) {
  const t = Math.max(0, Math.min(1, (frame - 34) / 14));
  if (t >= 1) return;
  const tail = smoothstep2(24, 34, frame) * (1 - smoothstep2(0, 1, t));
  function relax(j, radians, delay, yaw2) {
    const a = radians * tail * Math.cos(Math.PI * Math.max(0, t - delay) * 1.55);
    axis.set(yaw2 ? 0 : 1, yaw2 ? 1 : 0, 0);
    pose.rot[j].multiply(parent2.setFromAxisAngle(axis, a));
  }
  relax(J2.legL, 0.19, 0, false);
  relax(J2.legR, 0.08, 0.1, false);
  relax(J2.forearmR, 0.13, 0.08, true);
  relax(J2.armL, -0.11, 0, true);
}

// src/lab/src/hit-fall/fall.ts
var backKeys = [
  {
    t: 0,
    drop: 0.84,
    j: {
      // Reclined seated prop: pelvis & heels share the floor plane so shoulders stay within palm reach.
      [J2.hips]: [-58, 8, -12],
      [J2.spine]: [18, -4, -6],
      [J2.spine1]: [10, -2, -3],
      [J2.spine2]: [6, 0, -2],
      [J2.neck]: [12, -3, 0],
      [J2.head]: [10, -3, 0],
      [J2.upLegR]: [-58, 4, -8],
      [J2.legR]: [84, 0, 0],
      [J2.footR]: [-14, 0, 0],
      [J2.upLegL]: [-48, 8, 12],
      [J2.legL]: [50, 0, 0],
      [J2.footL]: [10, 0, 0],
      [J2.armL]: [48, 8, -66],
      [J2.forearmL]: [0, -18, 0],
      [J2.armR]: [-34, -6, 62],
      [J2.forearmR]: [0, 44, 0]
    }
  },
  {
    t: 0.22,
    drop: 0.8,
    j: {
      // Weight loads onto left palm and planted right foot while left leg tucks smoothly out to the left.
      [J2.hips]: [-42, 10, -12],
      [J2.spine]: [20, -5, -6],
      [J2.spine1]: [12, -2, -3],
      [J2.spine2]: [8, 0, -2],
      [J2.neck]: [8, -4, 0],
      [J2.head]: [6, -4, 0],
      [J2.upLegR]: [-68, 4, -8],
      [J2.legR]: [92, 0, 0],
      [J2.footR]: [-16, 0, 0],
      [J2.upLegL]: [-52, 10, 16],
      [J2.legL]: [64, 0, 0],
      [J2.footL]: [4, 0, 0],
      [J2.armL]: [30, 6, -68],
      [J2.forearmL]: [0, -20, 0],
      [J2.armR]: [-42, -6, 60],
      [J2.forearmR]: [0, 48, 0]
    }
  },
  {
    t: 0.42,
    drop: 0.54,
    j: {
      // Asymmetric crouch/half-kneel: right foot carries weight, left knee low on left side, palm stays braced.
      [J2.hips]: [10, 8, -2],
      [J2.spine]: [20, -4, -2],
      [J2.spine1]: [12, -2, -1],
      [J2.spine2]: [6, -1, 0],
      [J2.neck]: [-10, -3, 0],
      [J2.head]: [-10, -3, 0],
      [J2.upLegR]: [-90, 2, -6],
      [J2.legR]: [98, 0, 0],
      [J2.footR]: [-14, 0, 0],
      [J2.upLegL]: [-44, 12, 18],
      [J2.legL]: [96, 0, 0],
      [J2.footL]: [-18, 0, 0],
      [J2.armL]: [12, 4, -70],
      [J2.forearmL]: [0, -22, 0],
      [J2.armR]: [-38, -6, 60],
      [J2.forearmR]: [0, 44, 0]
    }
  },
  {
    t: 0.64,
    drop: 0.26,
    j: {
      // Push up from planted right foot while trailing left foot steps straight forward on its own side.
      [J2.hips]: [14, 4, 0],
      [J2.spine]: [14, -2, 0],
      [J2.spine1]: [8, -1, 0],
      [J2.spine2]: [4, 0, 0],
      [J2.neck]: [-10, -2, 0],
      [J2.head]: [-7, -1, 0],
      [J2.upLegR]: [-66, 1, -4],
      [J2.legR]: [76, 0, 0],
      [J2.footR]: [-10, 0, 0],
      [J2.upLegL]: [-32, 8, 8],
      [J2.legL]: [58, 0, 0],
      [J2.footL]: [-14, 0, 0],
      [J2.armL]: [-14, 3, -72],
      [J2.forearmL]: [0, -28, 0],
      [J2.armR]: [-22, -3, 70],
      [J2.forearmR]: [0, 34, 0]
    }
  },
  {
    t: 0.84,
    drop: 0.08,
    j: {
      [J2.hips]: [6, 1, 0],
      [J2.spine]: [6, -1, 0],
      [J2.spine1]: [4, 0, 0],
      [J2.spine2]: [2, 0, 0],
      [J2.neck]: [-4, 0, 0],
      [J2.head]: [-2, 0, 0],
      [J2.upLegR]: [-24, 0, -2],
      [J2.legR]: [28, 0, 0],
      [J2.footR]: [-4, 0, 0],
      [J2.upLegL]: [-18, 3, 3],
      [J2.legL]: [22, 0, 0],
      [J2.footL]: [-4, 0, 0],
      [J2.armL]: [-6, 0, -76],
      [J2.forearmL]: [0, -14, 0],
      [J2.armR]: [-8, 0, 76],
      [J2.forearmR]: [0, 16, 0]
    }
  },
  { t: 1, drop: 0, j: {} }
];
var frontKeys = [
  {
    t: 0,
    drop: 0.82,
    j: {
      // Low press from prone: chest stays close to the floor over both planted palms.
      [J2.hips]: [80, -2, -2],
      [J2.spine]: [-4, 1, 0],
      [J2.spine1]: [-2, 0, 0],
      [J2.spine2]: [-2, 0, 0],
      [J2.neck]: [-12, 2, 0],
      [J2.head]: [-10, 2, 0],
      [J2.upLegL]: [-42, 4, 8],
      [J2.legL]: [70, 0, 0],
      [J2.footL]: [-18, 0, 0],
      [J2.upLegR]: [-8, 2, -4],
      [J2.legR]: [18, 0, 0],
      [J2.footR]: [-28, 0, 0],
      [J2.armL]: [-54, 6, -64],
      [J2.forearmL]: [0, -34, 0],
      [J2.armR]: [-54, -6, 64],
      [J2.forearmR]: [0, 34, 0]
    }
  },
  {
    t: 0.2,
    drop: 0.62,
    j: {
      // Intermediate push-up press: torso rises steadily while left knee draws underneath.
      [J2.hips]: [62, -4, -2],
      [J2.spine]: [2, 2, 1],
      [J2.spine1]: [1, 1, 0],
      [J2.spine2]: [0, 0, 0],
      [J2.neck]: [-14, 2, 0],
      [J2.head]: [-12, 2, 0],
      [J2.upLegL]: [-74, 4, 8],
      [J2.legL]: [102, 0, 0],
      [J2.footL]: [-24, 0, 0],
      [J2.upLegR]: [-28, 3, -5],
      [J2.legR]: [48, 0, 0],
      [J2.footR]: [-24, 0, 0],
      [J2.armL]: [-62, 5, -68],
      [J2.forearmL]: [0, -24, 0],
      [J2.armR]: [-60, -5, 68],
      [J2.forearmR]: [0, 26, 0]
    }
  },
  {
    t: 0.4,
    drop: 0.44,
    j: {
      // Hands-and-knees all fours: left knee under hips, right foot coming forward.
      [J2.hips]: [42, -5, -1],
      [J2.spine]: [10, 2, 1],
      [J2.spine1]: [6, 1, 0],
      [J2.spine2]: [3, 0, 0],
      [J2.neck]: [-16, 2, 0],
      [J2.head]: [-12, 2, 0],
      [J2.upLegL]: [-84, 4, 8],
      [J2.legL]: [104, 0, 0],
      [J2.footL]: [-24, 0, 0],
      [J2.upLegR]: [-66, 3, -6],
      [J2.legR]: [82, 0, 0],
      [J2.footR]: [-18, 0, 0],
      [J2.armL]: [-58, 4, -72],
      [J2.forearmL]: [0, -18, 0],
      [J2.armR]: [-52, -4, 70],
      [J2.forearmR]: [0, 24, 0]
    }
  },
  {
    t: 0.62,
    drop: 0.24,
    j: {
      // Right foot planted into asymmetric half-kneel lunge, palms lifting off floor.
      [J2.hips]: [22, -3, 0],
      [J2.spine]: [14, 2, 0],
      [J2.spine1]: [9, 1, 0],
      [J2.spine2]: [5, 0, 0],
      [J2.neck]: [-12, 1, 0],
      [J2.head]: [-8, 1, 0],
      [J2.upLegL]: [-44, 4, 6],
      [J2.legL]: [60, 0, 0],
      [J2.footL]: [-14, 0, 0],
      [J2.upLegR]: [-62, 2, -5],
      [J2.legR]: [72, 0, 0],
      [J2.footR]: [-12, 0, 0],
      [J2.armL]: [-28, 2, -74],
      [J2.forearmL]: [0, -24, 0],
      [J2.armR]: [-24, -2, 72],
      [J2.forearmR]: [0, 30, 0]
    }
  },
  {
    t: 0.82,
    drop: 0.08,
    j: {
      [J2.hips]: [8, -1, 0],
      [J2.spine]: [7, 0, 0],
      [J2.spine1]: [4, 0, 0],
      [J2.spine2]: [2, 0, 0],
      [J2.neck]: [-4, 0, 0],
      [J2.head]: [-2, 0, 0],
      [J2.upLegL]: [-18, 2, 3],
      [J2.legL]: [22, 0, 0],
      [J2.footL]: [-5, 0, 0],
      [J2.upLegR]: [-22, 1, -2],
      [J2.legR]: [26, 0, 0],
      [J2.footR]: [-5, 0, 0],
      [J2.armL]: [-8, 0, -76],
      [J2.forearmL]: [0, -14, 0],
      [J2.armR]: [-8, 0, 76],
      [J2.forearmR]: [0, 16, 0]
    }
  },
  { t: 1, drop: 0, j: {} }
];
function quatLog(q) {
  const sinA = Math.hypot(q.x, q.y, q.z);
  const a = Math.atan2(sinA, q.w);
  const k = sinA > 1e-6 ? a / sinA : 0;
  return [q.x * k, q.y * k, q.z * k];
}
function quatExp(x, y, z) {
  const a = Math.hypot(x, y, z);
  const s = a > 1e-6 ? Math.sin(a) / a : 1;
  return new Quaternion4(x * s, y * s, z * s, Math.cos(a)).normalize();
}
function bakeKeys(keys) {
  const n = keys.length;
  const raw = keys.map((k) => {
    const rot2 = Array.from({ length: 20 }, (_, i) => {
      const a = k.j[i];
      return a ? eulerDeg2(a[0], a[1], a[2]) : new Quaternion4();
    });
    return { t: k.t, drop: k.drop, rot: rot2 };
  });
  for (let i = 1; i < n; i++) {
    for (let j = 0; j < 20; j++) {
      if (raw[i].rot[j].dot(raw[i - 1].rot[j]) < 0) {
        const q = raw[i].rot[j];
        q.set(-q.x, -q.y, -q.z, -q.w);
      }
    }
  }
  const dt = [];
  const secant = [];
  for (let i = 0; i < n - 1; i++) {
    const h = Math.max(1e-6, raw[i + 1].t - raw[i].t);
    dt.push(h);
    secant.push((raw[i + 1].drop - raw[i].drop) / h);
  }
  const slopes = new Array(n).fill(0);
  slopes[0] = secant[0];
  slopes[n - 1] = secant[n - 2];
  for (let i = 1; i < n - 1; i++) {
    const m0 = secant[i - 1], m1 = secant[i];
    if (m0 * m1 <= 0) slopes[i] = 0;
    else {
      const w0 = 2 * dt[i] + dt[i - 1];
      const w1 = dt[i] + 2 * dt[i - 1];
      slopes[i] = (w0 + w1) / (w0 / m0 + w1 / m1);
    }
  }
  const qInv = new Quaternion4(), qRelNext = new Quaternion4(), qRelPrev = new Quaternion4();
  return raw.map((k, i) => {
    const squad = Array.from({ length: 20 }, (_, j) => {
      const q = k.rot[j];
      if (i === 0 || i === n - 1) return q.clone();
      const qPrev = raw[i - 1].rot[j], qNext = raw[i + 1].rot[j];
      qInv.copy(q).invert();
      qRelNext.copy(qInv).multiply(qNext);
      if (qRelNext.w < 0) qRelNext.set(-qRelNext.x, -qRelNext.y, -qRelNext.z, -qRelNext.w);
      qRelPrev.copy(qInv).multiply(qPrev);
      if (qRelPrev.w < 0) qRelPrev.set(-qRelPrev.x, -qRelPrev.y, -qRelPrev.z, -qRelPrev.w);
      const ln = quatLog(qRelNext), lp = quatLog(qRelPrev);
      const avg = quatExp(-0.25 * (ln[0] + lp[0]), -0.25 * (ln[1] + lp[1]), -0.25 * (ln[2] + lp[2]));
      return q.clone().multiply(avg).normalize();
    });
    return { t: k.t, drop: k.drop, dropSlope: slopes[i], rot: k.rot, squad };
  });
}
var bakedRecoveries = {
  back: bakeKeys(backKeys),
  front: bakeKeys(frontKeys)
};
var rigidRiseTiming = [
  [0, 0],
  [2.5, 2.5],
  [7.5, 5.5],
  [14, 10],
  [17, 14],
  [25, 23],
  [36.5, 31],
  [42, 39],
  [47, 49],
  [51, 55],
  [57, 60],
  [64, 65],
  [76, 73],
  [83, 80],
  [94, 94]
];
function rigidRisePhase(tick) {
  let i = 0;
  while (i < rigidRiseTiming.length - 2 && tick > rigidRiseTiming[i + 1][0]) i++;
  const [t, a] = rigidRiseTiming[i], [end, b] = rigidRiseTiming[i + 1];
  const previous = rigidRiseTiming[Math.max(0, i - 1)], nextKey = rigidRiseTiming[Math.min(i + 2, rigidRiseTiming.length - 1)];
  const span = end - t, u = Math.max(0, Math.min(1, (tick - t) / span));
  const v0 = (b - previous[1]) / (end - previous[0]), v1 = (nextKey[1] - a) / (nextKey[0] - t);
  return a + (b - a) * u * u * (3 - 2 * u) + span * u * (1 - u) * ((1 - u) * v0 - u * v1);
}
var pitchJoints = [J2.hips, J2.spine, J2.neck, J2.head, J2.armR, J2.armL, J2.upLegR, J2.upLegL, J2.footR, J2.footL, J2.legR, J2.legL];
var floorFit = {
  classic: { back: [-18, 24, 27.5, 25, 2, 14, 0, 0, 0, 0, 0, 0], front: [19, -22, -38, -11, -17.5, -19, 19, 12, 0, 0, 4, 0.5] },
  standard: { back: [-13.5, 23, 10.5, -32.5, 10, 19.5, 3, 17.5, 0.5, -16.5, 16, -2.5], front: [15.5, -22, -3, 28, 4.5, 5.5, -14.5, -3.5, 1.5, -2, -11.5, -19] },
  enhanced: { back: [-13.5, 23.5, 18, 20, 13, 26.5, 13.5, 24.5, 1, 0, 1.5, -15.5], front: [-9, 8, -9, 26.5, 9, 10, 12, 13, -6.5, -0.5, -12, -16] },
  toon: { back: [-16.6, 23.5, 13.5, 5.5, 9, 14.5, -0.5, -7.5, 32, 27, 19.5, 21.5], front: [-1.5, -17.5, 52, 0, 32, 34, 14, -5.5, -38, -38, -22, 9] }
};
var rot = new Quaternion4();
var next = new Quaternion4();
var yaw = new Quaternion4();
var up2 = new Vector35(0, 1, 0);
var palmRotation = new Quaternion4();
var elbow2 = new Vector35();
var foldFrom = [new Quaternion4(), new Quaternion4()];
var footIds = [J2.footL, J2.footR];
var knee = new Vector35();
var lever = new Vector35();
var lowered = new Vector35();
var wrist2 = new Vector35();
var ankleTargets = [new Vector35(), new Vector35()];
var soleTargets = [new Quaternion4(), new Quaternion4()];
var PI = Math.PI;
var riseFrames = 94;
var squadA = new Quaternion4();
var squadB = new Quaternion4();
function sampleRecovery(landing, phase, pose) {
  const keys = bakedRecoveries[landing];
  const p = Math.max(0, Math.min(1, phase));
  let idx = 0;
  while (idx < keys.length - 2 && p > keys[idx + 1].t) idx++;
  const a = keys[idx], b = keys[idx + 1];
  const span = Math.max(1e-6, b.t - a.t);
  const u = (p - a.t) / span;
  const squadW = 2 * u * (1 - u);
  for (let i = 0; i < pose.rot.length; i++) {
    squadA.copy(a.rot[i]).slerp(b.rot[i], u);
    squadB.copy(a.squad[i]).slerp(b.squad[i], u);
    pose.rot[i].copy(squadA).slerp(squadB, squadW);
  }
  const u2 = u * u, u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = u3 - 2 * u2 + u;
  const h01 = -2 * u3 + 3 * u2;
  const h11 = u3 - u2;
  return h00 * a.drop + h10 * span * a.dropSlope + h01 * b.drop + h11 * span * b.dropSlope;
}
var FallMotion = class {
  constructor(rig, style) {
    this.rig = rig;
    this.style = style;
    this.toeClearance = style === "toon" ? 7e-3 : style === "enhanced" ? 1e-3 : 4e-3;
  }
  entry = new Pose2();
  buckle = new Pose2();
  impact = new Pose2();
  lying = new Pose2();
  recovery = new Pose2();
  planted = [new Vector35(), new Vector35()];
  footRot = [new Quaternion4(), new Quaternion4()];
  rigidStand = 0;
  palms = [new Vector35(), new Vector35()];
  brace = [0, 0];
  cuffTurns = [{ angle: NaN, heading: NaN, tick: 0, lastTick: NaN }, { angle: NaN, heading: NaN, tick: 0, lastTick: NaN }];
  floorHeight = null;
  floorFeet = [new Vector35(), new Vector35()];
  floorSoles = [new Quaternion4(), new Quaternion4()];
  floorKnees = [new Vector35(), new Vector35()];
  riseReady = false;
  foldedSole = new Quaternion4();
  turn = 0;
  sideFall = false;
  landing = "back";
  toeClearance;
  begin(x, z) {
    const { skel, fk } = this.rig;
    this.floorHeight = null;
    this.riseReady = false;
    this.brace.fill(0);
    for (const cuff of this.cuffTurns) {
      cuff.angle = NaN;
      cuff.heading = NaN;
      cuff.lastTick = NaN;
    }
    const back = z <= 0;
    this.sideFall = Math.abs(x) > 0.72;
    this.landing = back ? "back" : "front";
    this.turn = Math.atan2(back ? -x : x, back ? -z : z);
    this.entry.root.copy(fk.pos[J2.hips]).sub(skel.offset[J2.hips]);
    for (let j = 0; j < this.entry.rot.length; j++) {
      this.entry.rot[j].copy(fk.rot[j]);
      if (PARENT[j] >= 0) this.entry.rot[j].premultiply(rot.copy(fk.rot[PARENT[j]]).invert());
    }
    for (let i = 0; i < 2; i++) {
      this.planted[i].copy(fk.pos[footIds[i]]);
      this.footRot[i].copy(fk.rot[footIds[i]]);
    }
    const b = this.buckle.copy(this.entry), l = this.lying.identity();
    const aim = (p, j, pitch, twist2 = 0, roll = 0) => eulerDeg2(pitch, twist2, roll, p.rot[j]);
    const rigid = this.style === "classic";
    const dir = back ? -1 : 1;
    b.root.y -= skel.legLen * (rigid ? 0.03 : 0.22);
    aim(b, J2.hips, dir * (rigid ? 24 : 17), 3, -2);
    aim(b, J2.spine, dir * 10, -8);
    aim(b, J2.head, back ? 16 : -10, 8);
    for (const [i, foot] of footIds.entries()) {
      const s = i === 0 ? 1 : -1;
      aim(b, foot - 2, rigid ? -dir * 3 : back ? -53 + 9 * i : -23 + 11 * i);
      aim(b, foot - 1, rigid ? 0 : back ? 80 - 12 * i : 71 - 17 * i);
      aim(b, foot, rigid ? 0 : -12);
      aim(b, i === 0 ? J2.armL : J2.armR, back ? -44 + 13 * i : -73 + 16 * i, 4 * s, -s * (59 - 4 * i));
      aim(b, i === 0 ? J2.forearmL : J2.forearmR, 0, -s * (back ? 17 : 36));
    }
    if (rigid) {
      aim(b, J2.hips, back ? -14 : 8, 0, back ? -3 : 3);
      aim(b, J2.spine, back ? -12 : 46, -5, 5);
      aim(b, J2.head, back ? 14 : -16);
      for (const foot of footIds) {
        aim(b, foot - 2, back ? 10 : 0);
        aim(b, foot - 1, 0);
      }
      const seat = this.impact.copy(b);
      aim(seat, J2.hips, back ? -18 : 43, 0, back ? -9 : 9);
      aim(seat, J2.spine, back ? 43 : 19);
      aim(seat, J2.head, -18);
      aim(seat, J2.upLegR, back ? -59 : -71);
      aim(seat, J2.upLegL, back ? -69 : 5, 0, back ? 12 : -18);
      aim(seat, J2.armL, back ? 24 : -63, 0, -78);
      aim(seat, J2.armR, back ? -35 : -44, 0, 55);
    }
    if (back && !rigid) {
      b.root.y = this.entry.root.y - skel.legLen * 0.12;
      aim(b, J2.hips, -28, 4, -2);
      aim(b, J2.spine, -10, -6);
      aim(b, J2.neck, 10, 4);
      aim(b, J2.head, 12, 6);
      aim(b, J2.upLegL, -26, 0, 6);
      aim(b, J2.upLegR, -18, 0, -6);
      aim(b, J2.legL, 48);
      aim(b, J2.legR, 38);
      aim(b, J2.footL, -6);
      aim(b, J2.footR, -5);
      aim(b, J2.armL, 44, 10, -64);
      aim(b, J2.forearmL, 0, -18);
      aim(b, J2.armR, -38, -6, 62);
      aim(b, J2.forearmR, 0, 34);
      const seat = this.impact.copy(b);
      aim(seat, J2.hips, this.style === "toon" ? -77 : -68, 3);
      aim(seat, J2.spine, this.style === "toon" ? 45 : 36);
      aim(seat, J2.neck, 15);
      aim(seat, J2.upLegL, -68, -8, 12);
      aim(seat, J2.legL, 46);
      aim(seat, J2.upLegR, -55, 5, -8);
      aim(seat, J2.legR, 31);
      aim(seat, J2.footL, 11);
      aim(seat, J2.footR, 21);
      aim(seat, J2.armL, 87, 12, -62);
      aim(seat, J2.forearmL, 0, -15);
      aim(seat, J2.armR, -30, 0, 53);
      fk.compute(skel, seat);
      const bounds = this.rig.floorProfile ?? this.style;
      let seatFloor = segmentBottom(skel, fk, bounds, J2.hips);
      for (let pass = 0; pass < 2; pass++) {
        for (const [i, foot] of footIds.entries()) {
          const side = i === 0 ? 1 : -1;
          eulerDeg2(-6, 8 * side, 0, soleTargets[i]);
          seat.rot[foot].copy(fk.rot[foot - 1]).invert().multiply(soleTargets[i]);
          fk.compute(skel, seat);
          const soleDepth = fk.pos[foot].y - segmentBottom(skel, fk, bounds, foot);
          const heel = ankleTargets[i].copy(fk.pos[foot - 2]);
          heel.x += side * skel.legLen * 0.11;
          heel.z += skel.legLen * (i === 0 ? 0.72 : 0.88);
          heel.y = seatFloor + soleDepth;
          knee.set(side * 0.22, 1, 0.12);
          solveLimb2(skel, seat, fk, foot - 2, heel, knee);
          fk.compute(skel, seat);
          seat.rot[foot].copy(fk.rot[foot - 1]).invert().multiply(soleTargets[i]);
        }
        seatFloor = Math.min(
          seatFloor,
          segmentBottom(skel, fk, bounds, J2.upLegL),
          segmentBottom(skel, fk, bounds, J2.upLegR)
        );
      }
      const palm2 = this.palms[0].copy(fk.pos[J2.hips]);
      palm2.x += skel.armLen * 0.46;
      palm2.z -= skel.armLen * 0.41;
      palm2.y = seatFloor + skel.height * (this.style === "toon" ? 0.021 : 0.032);
      reachPalm(
        skel,
        seat,
        fk,
        true,
        this.rig.palmOffsets[0],
        palm2,
        eulerDeg2(0, -84, 0, palmRotation),
        elbow2.set(0.8, 0.05, -0.32),
        1
      );
    }
    if (!back && !rigid) {
      const impact = this.impact.copy(b);
      impact.root.y = skel.height * 0.18 - skel.hipHeight;
      aim(impact, J2.hips, 65, 3, 4);
      aim(impact, J2.spine, 17, -7, -3);
      aim(impact, J2.neck, -18);
      aim(impact, J2.head, -8, -8);
      aim(impact, J2.upLegL, -119, -4, 6);
      aim(impact, J2.legL, 139);
      aim(impact, J2.footL, -63);
      aim(impact, J2.upLegR, -14, 8, -6);
      aim(impact, J2.legR, 23);
      aim(impact, J2.footR, -45);
      aim(impact, J2.armL, -15, 4, -72);
      aim(impact, J2.forearmL, 0, -45);
      aim(impact, J2.armR, -22, -6, 56);
      aim(impact, J2.forearmR, 0, 53);
      fk.compute(skel, impact);
      this.rig.root.updateWorldMatrix(true, false);
      for (let i = 0; i < 2; i++) {
        const side = i === 0 ? 1 : -1;
        const target3 = this.palms[i].copy(fk.pos[i === 0 ? J2.armL : J2.armR]);
        target3.x += side * skel.armLen * 0.12;
        target3.z += 0.3 + skel.armLen * (i === 0 ? 0.15 : 0.42);
        target3.applyAxisAngle(up2, this.turn).applyMatrix4(this.rig.root.matrixWorld);
      }
    }
    aim(l, J2.hips, dir * 90, 0, back ? -1 : 2);
    aim(l, J2.spine, back ? 1 : -4);
    aim(l, J2.neck, back ? 5 : -8, back ? -7 : 36);
    aim(l, J2.head, back ? 2 : -4, back ? -5 : 31);
    aim(l, J2.upLegL, back ? -10 : -4, -7, 6);
    aim(l, J2.legL, rigid ? 0 : back ? 21 : 18);
    aim(l, J2.footL, back ? 6 : 27);
    aim(l, J2.upLegR, back ? -3 : -6, 12, -10);
    aim(l, J2.legR, rigid ? 0 : back ? 8 : 29);
    aim(l, J2.footR, back ? 3 : 30);
    aim(l, J2.armL, back ? -6 : -88, 0, back ? -50 : -16);
    aim(l, J2.forearmL, 0, back ? -24 : -80);
    aim(l, J2.armR, back ? -5 : -95, 0, back ? 64 : 22);
    aim(l, J2.forearmR, 0, back ? 12 : 74);
    const fit = floorFit[this.style][this.landing];
    for (const [i, joint] of pitchJoints.entries())
      l.rot[joint].premultiply(eulerDeg2(fit[i], 0, 0, rot));
    if (rigid) {
      for (const [i, foot] of footIds.entries()) {
        const leg = l.rot[foot - 2];
        eulerDeg2(dir * (90 + 2 * i), i ? -9 : 6, 0, leg);
        leg.premultiply(rot.copy(l.rot[J2.hips]).invert());
        l.rot[foot - 1].identity();
      }
    }
    l.root.y = -skel.hipHeight + skel.height * 0.085;
    restOnFloor(this.rig, l, back, this.style, this.sideFall);
    this.rig.fitRestingPose?.(l, back);
    if (rigid) {
      const landed = this.recovery.copy(l);
      landed.rot[J2.hips].premultiply(yaw.setFromAxisAngle(up2, this.turn));
      this.bootShift(landed, knee);
      l.root.add(knee);
      this.impact.root.addScaledVector(knee, 0.78);
    }
    if (!rigid && !back) this.foldedSole.setFromAxisAngle(up2, this.turn).multiply(fk.rot[J2.footL]);
  }
  bootShift(pose, out) {
    const { skel, fk } = this.rig;
    fk.compute(skel, pose);
    const inside = 2 * skel.height / 32.5;
    const edge = this.landing === "back" ? -inside : inside;
    const current = ankleTargets[1].set(inside, 0, edge).applyQuaternion(fk.rot[J2.upLegR]).add(fk.pos[J2.footR]);
    out.set(inside, 0, edge).applyQuaternion(this.footRot[1]).add(this.planted[1]).sub(current).setY(0);
    return out;
  }
  ground(pose, weight, bounce = 0, rigidBrace = 0) {
    if (weight <= 0) return;
    const { fk, skel } = this.rig;
    const offset = this.rig.floorOffset(pose, fk.compute(skel, pose), rigidBrace);
    pose.root.y += (offset + bounce) * weight;
  }
  falling(frame, pose) {
    const f = Math.min(48, frame), rigid = this.style === "classic";
    const sit = this.landing === "back" && !rigid;
    if (f <= 12) pose.copy(this.entry).blend(this.buckle, smoothstep2(0, 12, f));
    else if (f < 24) pose.copy(this.buckle).blend(this.impact, smoothstep2(12, 24, f));
    else {
      const start = 24;
      const body = smoothstep2(start, rigid ? 44 : 38, f);
      pose.copy(this.impact).blend(this.lying, body);
      const head = smoothstep2(start + 5, rigid ? 47 : 43, f);
      pose.rot[J2.spine].premultiply(eulerDeg2((sit ? 22 : -14) * (body - head), 0, 0, rot));
      pose.rot[J2.neck].premultiply(eulerDeg2((sit ? 18 : -12) * (body - head), 0, 0, rot));
    }
    pose.rot[J2.hips].premultiply(yaw.setFromAxisAngle(up2, this.turn * smoothstep2(2, 36, f)));
    if (f > 24) settleLimbs(f, pose);
    if (!rigid && !sit && f > 14 && f < 46) this.braceForwardFall(pose, f);
    const bounce = (rigid ? 0.037 : 0.019) * Math.sin(PI * (rigid ? smoothstep2(41, 48, f) : smoothstep2(36, 45, f))) + (rigid ? 0.075 * Math.sin(PI * smoothstep2(12, 24, f)) : 0);
    if (f === 48 && this.floorHeight !== null) pose.root.y = this.floorHeight;
    else {
      this.ground(pose, smoothstep2(0, 1, f), bounce + (this.style === "toon" ? 2e-3 * smoothstep2(1, 6, f) * (1 - smoothstep2(42, 47, f)) : 0));
      if (f === 48) this.floorHeight = pose.root.y;
    }
    if (this.style === "toon" && sit && this.sideFall && f > 25 && f < 47)
      this.clearSoles(pose, smoothstep2(25, 32, f) * (1 - smoothstep2(39, 47, f)), true);
    this.rig.fk.compute(this.rig.skel, pose);
    return pose;
  }
  braceForwardFall(pose, frame) {
    const { skel, fk } = this.rig;
    const bounds = this.rig.floorProfile ?? this.style;
    const reach = smoothstep2(14, 24, frame);
    const legLoad = reach * (1 - smoothstep2(34, 40, frame));
    const handLoad = reach * (1 - smoothstep2(38, 46, frame));
    const kneeLoad = reach * (1 - smoothstep2(32, 46, frame));
    if (legLoad > 0) {
      this.foldKnee(pose, kneeLoad);
      this.clearSoles(pose, legLoad);
      fk.compute(skel, pose);
      let lowerBody = segmentBottom(skel, fk, bounds, J2.hips);
      for (const foot of footIds) {
        for (let joint = foot - 2; joint <= foot; joint++) {
          lowerBody = Math.min(lowerBody, segmentBottom(skel, fk, bounds, joint));
        }
      }
      const clearance = this.style === "enhanced" ? 0.012 : 4e-3;
      pose.root.y += (clearance - lowerBody) * legLoad;
    } else if (kneeLoad > 0) this.foldKnee(pose, kneeLoad);
    for (let i = 0; i < 2; i++) {
      fk.compute(skel, pose);
      const left = i === 0, side = left ? 1 : -1;
      const arm = left ? J2.armL : J2.armR, hand = left ? J2.handL : J2.handR;
      this.rig.root.worldToLocal(wrist2.copy(this.palms[i]));
      eulerDeg2(0, -side * 84 + this.turn * 180 / PI, 0, palmRotation);
      const clearance = left ? 3e-3 : 0.09 * (1 - smoothstep2(24, 34, frame)) + 5e-3;
      wrist2.y = -supportOffset(skel, bounds, hand, palmRotation) + clearance;
      solveLimb2(skel, pose, fk, arm, wrist2, elbow2.set(side * 0.8, 0.1, -0.3).applyAxisAngle(up2, this.turn), handLoad);
      fk.compute(skel, pose);
      pose.rot[hand].slerp(rot.copy(fk.rot[hand - 1]).invert().multiply(palmRotation), handLoad);
    }
  }
  /** Re-authored Classic back and front rises within rigid limbs: roll gently onto the
   * bracing side, bring the support boot under with wide counterbalanced posture, push off,
   * and uncoil continuously without any one-frame tilt jump. */
  rockToStand(tick, base, pose) {
    const f = rigidRisePhase(tick);
    if (f === 0) {
      this.rigidStand = 0;
      this.brace.fill(0);
      return this.falling(48, pose);
    }
    const { skel, fk } = this.rig;
    const back = this.landing === "back", sign = back ? -1 : 1;
    for (const cuff of this.cuffTurns) cuff.tick = tick;
    const brace = smoothstep2(0, 4.5, tick);
    const lift = smoothstep2(24, riseFrames, f);
    const sideRoll = smoothstep2(0, 26, f) * (1 - smoothstep2(38, 78, f));
    const pitch = sign * 78 * (1 - lift);
    const key = this.recovery.identity();
    eulerDeg2(pitch, -sign * 22 * (1 - lift), 19 * sideRoll, key.rot[J2.hips]);
    key.rot[J2.hips].slerp(rot.identity(), smoothstep2(12, 50, f));
    const torso = next.copy(eulerDeg2(pitch, -sign * 22 * (1 - lift), 19 * sideRoll, rot));
    key.rot[J2.spine].copy(key.rot[J2.hips]).invert().multiply(torso).slerp(rot.identity(), 1 - 1 / 0.72);
    for (let i = 0; i < 2; i++) {
      const side = i ? -1 : 1;
      key.rot[i ? J2.armR : J2.armL].copy(key.rot[J2.hips]).multiply(key.rot[J2.spine]).invert().multiply(eulerDeg2(-sign * (i ? 24 : 16) * (1 - lift), 0, -side * (78 - 10 * lift), rot));
    }
    pose.copy(this.lying).blend(key, smoothstep2(0, 44, f));
    pose.rot[J2.hips].premultiply(yaw.setFromAxisAngle(up2, this.turn * (1 - smoothstep2(34, 70, f))));
    pose.blend(base, smoothstep2(55, riseFrames, f));
    const roll = smoothstep2(0, 55, f), stand = smoothstep2(56, 65, tick);
    this.rigidStand = smoothstep2(0, 6, f) * (1 - smoothstep2(70, riseFrames, f));
    pose.rot[J2.hips].slerp(base.rot[J2.hips], smoothstep2(42, 55, f));
    const progress = Math.sin(roll * PI / 2) * 0.65 + 0.35 * smoothstep2(12, 66, f);
    pose.root.y = this.floorHeight * (1 - progress) + base.root.y * progress;
    for (const [i, foot] of footIds.entries()) {
      const swing = i ? 0 : Math.sin(PI * smoothstep2(20, 63, tick));
      rot.setFromAxisAngle(up2, this.turn).multiply(this.lying.rot[J2.hips]).multiply(this.lying.rot[foot - 2]);
      rot.slerp(next.identity(), roll);
      next.setFromAxisAngle(up2, this.turn * (1 - roll)).multiply(
        eulerDeg2(sign * 90 * (1 - roll), 0, 0, yaw)
      );
      rot.slerp(next, smoothstep2(23, 36, f));
      rot.multiply(eulerDeg2(sign * 18 * swing, 0, 14 * swing, next));
      pose.rot[foot - 2].copy(pose.rot[J2.hips]).invert().multiply(rot);
      pose.rot[foot - 1].identity();
      pose.rot[foot].identity();
      for (let j = foot - 2; j <= foot; j++) pose.rot[j].slerp(base.rot[j], stand);
    }
    pose.root.addScaledVector(this.bootShift(pose, knee), smoothstep2(0, 8, f) * (1 - stand));
    pose.root.x += stand * (base.root.x - pose.root.x);
    pose.root.z += stand * (base.root.z - pose.root.z);
    const sideTurn = Math.sin(this.turn);
    const width = back ? 0.08 : 0.09, depth = 0.45 - 0.04 * sideTurn * sideTurn;
    for (let i = 0; i < 2; i++) {
      this.brace[i] = brace * (1 - smoothstep2(i === 0 ? this.sideFall ? 48 : 45 : back ? 18 : 21, i === 0 ? 92 : back ? 34 : 38, f));
      this.palms[i].set(skel.height * ((i ? -1 : 1) * width + (back ? 0.09 + 0.03 * sideTurn : 0) * sideTurn), 0, sign * skel.height * depth).applyAxisAngle(up2, this.turn).add(this.entry.root);
      if (!back) {
        const correction = Math.sin(this.turn);
        this.palms[i].x -= correction * 0.13 * skel.height;
        this.palms[i].z += correction * correction * 0.11 * skel.height;
      }
    }
    const load = this.brace[0] * smoothstep2(0, 15, f);
    if (load > 0) {
      fk.compute(skel, pose);
      this.leanOverCuff(pose, load, smoothstep2(16, 38, f));
    }
    fk.compute(skel, base);
    next.copy(fk.rot[J2.head]);
    rot.setFromAxisAngle(up2, this.turn);
    for (let j = J2.hips; j <= J2.head; j++) rot.multiply(this.lying.rot[j]);
    rot.slerp(next, smoothstep2(0, 88, f));
    fk.compute(skel, pose);
    pose.rot[J2.head].copy(fk.rot[J2.neck]).invert().multiply(rot);
    fk.compute(skel, pose);
    return pose;
  }
  /** A rigid sleeve has a fixed reach. Turn the shoulder toward the circle
   * where that sleeve can reach its floor mark while the hip stays over the heel. */
  leanOverCuff(pose, weight, roll) {
    const { fk, skel } = this.rig, unit = skel.height / 32.5;
    const torso = next.copy(fk.rot[J2.hips]).slerp(fk.rot[J2.spine2], 0.72);
    const shoulder = lever.set(5, 10, 0).multiplyScalar(unit).applyQuaternion(torso);
    const reach = shoulder.length(), sleeve = this.rig.rigidCuffReach ?? Math.hypot(10, 2) * unit;
    const axis2 = wrist2.copy(this.palms[0]).setY(3e-3).sub(fk.pos[J2.hips]);
    const distance = axis2.length();
    if (distance < 1e-3) return;
    axis2.divideScalar(distance);
    const along2 = Math.max(-reach, Math.min(reach, (reach * reach + distance * distance - sleeve * sleeve) / (2 * distance)));
    const fore = elbow2.set(1.25, 0, this.landing === "back" ? -1 : 1).applyAxisAngle(up2, this.turn);
    const goal = lowered.copy(up2).addScaledVector(fore, 0.35 + 0.35 * roll);
    goal.addScaledVector(axis2, -goal.dot(axis2)).normalize().multiplyScalar(Math.sqrt(Math.max(0, reach * reach - along2 * along2))).addScaledVector(axis2, along2);
    torso.premultiply(rot.setFromUnitVectors(shoulder.normalize(), goal.normalize()));
    rot.copy(fk.rot[J2.hips]).invert().multiply(torso).slerp(yaw.identity(), 1 - 1 / 0.72);
    pose.rot[J2.spine].slerp(rot, weight);
  }
  foldKnee(pose, tuck) {
    if (tuck <= 0) return;
    const { skel, fk } = this.rig;
    fk.compute(skel, pose);
    const hip = fk.pos[J2.upLegL], thigh = skel.offset[J2.legL].length(), shin = skel.offset[J2.footL].length();
    const ky = skel.height * (this.style === "toon" ? 0.051 : this.style === "enhanced" ? 0.043 : 0.037), dy = ky - hip.y;
    knee.set(0.29, 0, 0.96).applyAxisAngle(up2, this.turn).setLength(Math.sqrt(Math.max(0, thigh * thigh - dy * dy)));
    knee.y = dy;
    const shoe = ankleTargets[0].copy(hip).add(knee);
    const shoeY = -supportOffset(skel, this.rig.floorProfile ?? this.style, J2.footL, this.foldedSole) + 0.012;
    const length = Math.sqrt(Math.max(0, shin * shin - (shoeY - ky) ** 2));
    shoe.addScaledVector(elbow2.set(0.2, 0, -0.98).applyAxisAngle(up2, this.turn), length);
    shoe.y = shoeY;
    foldFrom[0].copy(pose.rot[J2.upLegL]);
    foldFrom[1].copy(pose.rot[J2.legL]);
    solveLimb2(skel, pose, fk, J2.upLegL, shoe, knee, 1);
    if (tuck < 1) {
      pose.rot[J2.upLegL].copy(foldFrom[0].slerp(pose.rot[J2.upLegL], tuck));
      pose.rot[J2.legL].copy(foldFrom[1].slerp(pose.rot[J2.legL], tuck));
    }
    fk.compute(skel, pose);
    pose.rot[J2.footL].slerp(rot.copy(fk.rot[J2.legL]).invert().multiply(this.foldedSole), tuck);
  }
  /** After the knee takes weight, let the shoulder lean over the loaded palm. */
  holdPalm(pose, weight) {
    const { fk, skel } = this.rig;
    const bounds = this.rig.floorProfile ?? this.style;
    fk.compute(skel, pose);
    eulerDeg2(0, -84 + this.turn * 180 / PI, 0, palmRotation);
    wrist2.copy(this.rig.palmOffsets[0]).applyQuaternion(palmRotation).negate().add(this.palms[0]);
    wrist2.y = -supportOffset(skel, bounds, J2.handL, palmRotation) + (this.style === "toon" ? 7e-3 : 4e-3);
    const shoulder = fk.pos[J2.armL];
    const excess = shoulder.distanceTo(wrist2) - skel.armLen * 0.988;
    if (excess > 0) {
      lever.subVectors(shoulder, fk.pos[J2.spine]);
      const length = lever.length();
      const y = Math.max(-length * 0.85, lever.y - Math.min(this.landing === "back" ? 0.16 : 0.1, excess * (this.landing === "back" ? 1.25 : 0.9)) * weight);
      lowered.copy(lever).setY(0).setLength(Math.sqrt(Math.max(0, length * length - y * y))).setY(y);
      rot.setFromUnitVectors(lever.normalize(), lowered.normalize()).multiply(fk.rot[J2.spine]);
      next.copy(fk.rot[J2.hips]).invert().multiply(rot);
      pose.rot[J2.spine].slerp(next, weight);
      fk.compute(skel, pose);
    }
    elbow2.set(0.6, 1.5, this.landing === "back" ? -0.47 : -0.26).applyAxisAngle(up2, this.turn);
    solveLimb2(skel, pose, fk, J2.armL, wrist2, elbow2, weight);
    fk.compute(skel, pose);
    rot.copy(fk.rot[J2.forearmL]).invert().multiply(palmRotation);
    pose.rot[J2.handL].slerp(rot, weight);
  }
  /** Keep a rolling shoe's visible toe clear while the two support legs exchange weight. */
  clearSoles(pose, weight, trailingOnly = false, freeLeftOnly = false) {
    const { skel, fk } = this.rig;
    const bounds = this.rig.floorProfile ?? this.style;
    for (const [i, foot] of footIds.entries()) {
      if (trailingOnly && i === 0) continue;
      if (freeLeftOnly && i === 1) continue;
      const margin = skel.height * (trailingOnly ? 0.017 : freeLeftOnly ? 0.017 : this.style === "standard" ? 2e-3 : this.style === "toon" ? 5e-3 : 4e-3);
      fk.compute(skel, pose);
      const amount = (margin - segmentBottom(skel, fk, bounds, foot)) * weight;
      if (amount <= 1e-4) continue;
      ankleTargets[i].copy(fk.pos[foot]);
      ankleTargets[i].y += amount;
      soleTargets[i].copy(fk.rot[foot]);
      knee.subVectors(fk.pos[foot - 1], fk.pos[foot - 2]);
      solveLimb2(skel, pose, fk, foot - 2, ankleTargets[i], knee);
      fk.compute(skel, pose);
      pose.rot[foot].copy(fk.rot[foot - 1]).invert().multiply(soleTargets[i]);
    }
  }
  prepareRise(pose) {
    const { skel, fk } = this.rig;
    pose.copy(this.lying);
    pose.rot[J2.hips].premultiply(yaw.setFromAxisAngle(up2, this.turn));
    if (this.floorHeight === null) {
      this.ground(pose, 1);
      this.floorHeight = pose.root.y;
    }
    pose.root.y = this.floorHeight;
    fk.compute(skel, pose);
    for (const [i, foot] of footIds.entries()) {
      this.floorFeet[i].copy(fk.pos[foot]);
      this.floorSoles[i].copy(fk.rot[foot]);
      this.floorKnees[i].subVectors(fk.pos[foot - 1], fk.pos[foot - 2]).normalize();
    }
    this.riseReady = true;
  }
  rising(frame, base, pose) {
    const { skel, fk } = this.rig;
    const f = Math.min(frame, riseFrames), back = this.landing === "back";
    if (!this.riseReady) this.prepareRise(pose);
    if (this.style === "classic") return this.rockToStand(f, base, pose);
    const progress = 0.7 * smoothstep2(0, riseFrames, f) + 0.3 * f / riseFrames;
    const clip = this.recovery;
    sampleRecovery(this.landing, Math.min(1, f / 82), clip);
    pose.copy(this.lying).blend(clip, smoothstep2(0, 35, f));
    pose.rot[J2.hips].premultiply(yaw.setFromAxisAngle(up2, this.turn * (1 - smoothstep2(22, 74, f))));
    const release = smoothstep2(70, riseFrames, f);
    pose.blend(base, release);
    pose.root.lerpVectors(this.lying.root, base.root, progress);
    pose.root.y = this.floorHeight * (1 - progress) + base.root.y * progress;
    const transfer = smoothstep2(3, 28, f) * (1 - smoothstep2(46, 81, f));
    const lead = back ? 1 : 0;
    pose.root.x += (this.planted[lead].x - skel.restPos[J2.hips].x - pose.root.x) * 0.58 * transfer;
    pose.root.z += (this.planted[lead].z - skel.restPos[J2.hips].z - pose.root.z) * 0.65 * transfer;
    const bounds = this.rig.floorProfile ?? this.style;
    fk.compute(skel, base);
    for (const [i, foot] of footIds.entries()) {
      const step = i === lead ? smoothstep2(0, back ? 23 : 29, f) : smoothstep2(9, 44, f);
      const sole = soleTargets[i].copy(this.floorSoles[i]).slerp(this.footRot[i], step);
      const shoe = ankleTargets[i].lerpVectors(this.floorFeet[i], this.planted[i], step);
      const arc = Math.sin(PI * step);
      shoe.addScaledVector(
        lever.set(i ? -1 : 1, 0, 0).applyAxisAngle(up2, this.turn),
        skel.height * (back ? 0.035 : 0.11) * arc
      );
      shoe.y = this.toeClearance - supportOffset(skel, bounds, foot, sole) + skel.height * (i === lead ? 0.035 : 0.085) * Math.sin(PI * step);
      if (i !== lead && (bounds === "toonNat" || bounds === "toonJosh"))
        shoe.y += skel.height * 0.012 * smoothstep2(0, 8, f) * (1 - step);
      shoe.y += (this.floorFeet[i].y + supportOffset(skel, bounds, foot, this.floorSoles[i]) - this.toeClearance) * (1 - smoothstep2(0, 8, f));
      shoe.lerp(fk.pos[foot], release);
      sole.slerp(fk.rot[foot], release);
    }
    for (const [i, foot] of footIds.entries()) {
      fk.compute(skel, pose);
      knee.set(i ? -0.85 : 1, (back ? 3.4 : 0.7) * (1 - smoothstep2(22, 64, f)) + 0.15, back ? 1 : 0.6).applyAxisAngle(up2, this.turn * (1 - smoothstep2(30, 70, f)));
      knee.lerpVectors(this.floorKnees[i], knee, smoothstep2(0, 10, f));
      if (f > 8 && f < 43) {
        const hip = fk.pos[foot - 2], axis2 = wrist2.subVectors(ankleTargets[i], hip);
        const distance = Math.max(1e-3, axis2.length());
        axis2.divideScalar(distance);
        const thigh = skel.offset[foot - 1].length(), shin = skel.offset[foot].length();
        const along2 = (distance * distance + thigh * thigh - shin * shin) / (2 * distance);
        const radius = Math.sqrt(Math.max(0, thigh * thigh - along2 * along2));
        const pole = elbow2.copy(knee).addScaledVector(axis2, -knee.dot(axis2)).normalize();
        const vertical = lever.copy(up2).addScaledVector(axis2, -axis2.y), capacity = vertical.length();
        const minY = skel.height * 0.08;
        if (radius > 1e-3 && capacity > 1e-3 && hip.y + along2 * axis2.y + radius * pole.y < minY) {
          vertical.divideScalar(capacity);
          const t = Math.min(1, (minY - hip.y - along2 * axis2.y) / (radius * capacity));
          lowered.crossVectors(axis2, vertical);
          knee.copy(vertical).multiplyScalar(t).addScaledVector(
            lowered,
            (pole.dot(lowered) < 0 ? -1 : 1) * Math.sqrt(Math.max(0, 1 - t * t))
          );
        }
      }
      solveLimb2(skel, pose, fk, foot - 2, ankleTargets[i], knee, smoothstep2(0, 9, f));
      fk.compute(skel, pose);
      pose.rot[foot].slerp(rot.copy(fk.rot[foot - 1]).invert().multiply(soleTargets[i]), smoothstep2(0, 9, f));
    }
    if (this.style === "toon" && this.sideFall && f > 0 && f < 8) this.clearSoles(pose, smoothstep2(0, 2, f) * (1 - smoothstep2(6, 8, f)), true);
    if (f > 0 && f < 8) this.clearSoles(pose, smoothstep2(0, 2, f) * (1 - smoothstep2(6, 8, f)));
    for (let i = 0; i < 2; i++) {
      const side = i ? -1 : 1;
      const load = smoothstep2(0, 8, f) * (1 - smoothstep2(i ? 21 : 34, i ? 40 : 53, f));
      this.brace[i] = load;
      this.palms[i].set(side * skel.armLen * 0.53, 4e-3, skel.armLen * (back ? -0.5 : 0.71)).applyAxisAngle(up2, this.turn).add(this.lying.root);
      this.palms[i].y = 4e-3;
      if (!load) continue;
      if (i === 0) this.holdPalm(pose, load);
      else {
        fk.compute(skel, pose);
        eulerDeg2(0, 84 + this.turn * 180 / PI, 0, palmRotation);
        wrist2.copy(this.palms[i]).sub(lever.copy(this.rig.palmOffsets[i]).applyQuaternion(palmRotation));
        wrist2.y = this.toeClearance - supportOffset(skel, bounds, J2.handR, palmRotation);
        elbow2.set(-0.85, 0.65, back ? -0.47 : -0.26).applyAxisAngle(up2, this.turn);
        solveLimb2(skel, pose, fk, J2.armR, wrist2, elbow2, load);
        fk.compute(skel, pose);
        pose.rot[J2.handR].slerp(rot.copy(fk.rot[J2.forearmR]).invert().multiply(palmRotation), load);
      }
    }
    if (f > 0 && f < 56) for (const hand of [J2.handL, J2.handR]) {
      fk.compute(skel, pose);
      const lift = this.toeClearance - segmentBottom(skel, fk, bounds, hand);
      if (lift <= 0) continue;
      wrist2.copy(fk.pos[hand]);
      wrist2.y += lift;
      elbow2.subVectors(fk.pos[hand - 1], fk.pos[hand - 2]);
      solveLimb2(skel, pose, fk, hand - 2, wrist2, elbow2);
    }
    fk.compute(skel, pose);
    return pose;
  }
};

// src/lab/src/core/animator.ts
var _q2 = new Quaternion5();
var _q22 = new Quaternion5();
var _v = new Vector36();
var _v2 = new Vector36();
var _target2 = new Vector36();
var _pole2 = new Vector36();
var _dir2 = new Vector36();
var _up = new Vector36();
var _gripRot = new Quaternion5();
var _handRot = new Quaternion5();
var _frame = new Quaternion5();
var _origin = new Vector36();
var _ankleL = new Vector36();
var _ankleR = new Vector36();
var UP = new Vector36(0, 1, 0);
var SHOULDERS = [J.shoulderL, J.shoulderR];
var SOCKET_ROT_R = new Quaternion5().setFromAxisAngle(new Vector36(0, 0, 1), -Math.PI / 2);
var SOCKET_ROT_L = new Quaternion5().setFromAxisAngle(new Vector36(0, 0, 1), Math.PI / 2);
var SWORD_HAND_TURN = new Quaternion5().setFromAxisAngle(new Vector36(0, 1, 0), Math.PI * 0.155).multiply(new Quaternion5().setFromAxisAngle(new Vector36(1, 0, 0), Math.PI * 0.04));
var SWORD_SOCKET_R = SWORD_HAND_TURN.clone().invert().multiply(SOCKET_ROT_R).multiply(new Quaternion5().setFromAxisAngle(new Vector36(0, 0, 1), -Math.PI * 0.205));
function swordSocket(weight, out) {
  if (weight === 1) return out.copy(SWORD_SOCKET_R);
  return out.copy(SOCKET_ROT_R).slerp(SWORD_SOCKET_R, weight);
}
var SOCKET_ROT_R_INV = SOCKET_ROT_R.clone().invert();
var SOCKET_ROT_L_INV = SOCKET_ROT_L.clone().invert();
var HOLD = {
  one: { grip: [0.2, -0.64, 0.4], dir: [0.12, 0.42, 0.9] },
  two: { grip: [-0.06, -0.44, 0.46], dir: [-0.3, 0.02, 0.95] },
  staff: { grip: [0.3, -0.36, 0.42], dir: [0.04, 1, 0.1] }
};
function airPose() {
  const pose = new Pose();
  eulerDeg(8, 0, 0, pose.rot[J.spine]);
  eulerDeg(-34, 0, -30, pose.rot[J.armL]);
  eulerDeg(-34, 0, 30, pose.rot[J.armR]);
  eulerDeg(0, 35, 0, pose.rot[J.forearmL]);
  eulerDeg(0, -35, 0, pose.rot[J.forearmR]);
  eulerDeg(-69, 0, 0, pose.rot[J.upLegL]);
  eulerDeg(85, 0, 0, pose.rot[J.legL]);
  eulerDeg(8, 0, 0, pose.rot[J.upLegR]);
  eulerDeg(26, 0, 0, pose.rot[J.legR]);
  return pose;
}
var AIR = airPose();
var Animator = class {
  constructor(bank, skel, sockets, armSwingClearance = 0) {
    this.bank = bank;
    this.skel = skel;
    this.sockets = sockets;
    this.armSwingClearance = armSwingClearance;
  }
  pose = new Pose();
  fk = new FK();
  /** Events fired this frame by the current action ("hit", "fire", "cast", "throw"). */
  events = [];
  feet = { left: 0, right: 0 };
  a = new Pose();
  b = new Pose();
  keys = createKeySample();
  phase = Math.random();
  idleTime = Math.random() * 8;
  moving = 0;
  running = 0;
  air = 0;
  landDip = 0;
  landVel = 0;
  crouch = 0;
  strafe = 0;
  lookYaw = 0;
  lookPitch = 0;
  holdWeight = 0;
  shieldWeight = 0;
  groundL = 0;
  groundR = 0;
  action = null;
  actionTime = 0;
  actionWeight = 0;
  fading = null;
  sustained = false;
  setBody(skel, sockets) {
    this.skel = skel;
    this.sockets = sockets;
  }
  /** Set the idle clock and, for a synchronized lineup, its normalized walk/run stride phase. */
  setIdleTime(seconds, stridePhase) {
    this.idleTime = seconds;
    if (stridePhase !== void 0) this.phase = stridePhase;
  }
  get stridePhase() {
    return this.phase;
  }
  /** Move the walk/run stride to another point of its cycle (footwork starts a walk on the foot that should step first). */
  setStridePhase(phase) {
    this.phase = phase - Math.floor(phase);
  }
  /** How much of the pose is the walk/run stride (0 standing, 1 moving), and how much of that is the run. */
  get strideWeight() {
    return this.moving;
  }
  // avatar-kit patch: Expose the eased crouch amount to rigid limbs.
  get crouchWeight() {
    return this.crouch;
  }
  get runWeight() {
    return this.running;
  }
  get currentAction() {
    return this.action?.id ?? null;
  }
  /** The action still contributing to the displayed pose, including its exit blend. */
  get performanceAction() {
    return this.action ?? this.fading;
  }
  get actionPhase() {
    const action = this.performanceAction;
    if (!action) return 0;
    const phase = this.actionTime / action.duration;
    return action.loop ? phase % 1 : clamp(phase, 0, 1);
  }
  get actionBlend() {
    return this.actionWeight;
  }
  /** True while an action that pins the character in place is playing. */
  get rooted() {
    return this.action?.rooted === true;
  }
  play(id) {
    const def = ACTION_BY_ID.get(id);
    if (!def) return false;
    this.action = def;
    this.fading = null;
    this.actionTime = 0;
    this.sustained = false;
    if (id === "getup") this.actionWeight = 1;
    return true;
  }
  stop() {
    if (this.action) this.fading = this.action;
    this.action = null;
    this.sustained = false;
  }
  /**
   * Keep the current action going on its `sustain` stretch (a held wave keeps waving) until play(), stop() or
   * sustain(false). Without a `sustain` stretch, or after sustain(false), the action plays out and ends as usual.
   */
  sustain(on = true) {
    this.sustained = on && this.action?.sustain !== void 0;
  }
  update(input) {
    const { dt } = input;
    const skel = this.skel;
    const bank = this.bank;
    const pose = this.pose;
    const fk = this.fk;
    this.events.length = 0;
    const legScale = skel.legLen / 0.72;
    const walkSpeed = 1.45 * legScale;
    const runSpeed = 4.3 * legScale;
    const moving = smoothstep(0.04, 0.55 * walkSpeed, input.speed);
    const run = smoothstep(walkSpeed * 1.2, runSpeed * 0.82, input.speed);
    this.moving = moving;
    this.running = run;
    const walk = bank.get("core_walk");
    const runClip = bank.get("core_run");
    const natural = walkSpeed * skel.stride.walk + (runSpeed * skel.stride.run - walkSpeed * skel.stride.walk) * run;
    const rate = clamp(input.speed / natural, 0.55, 1.5);
    const cycle = walk.duration + (runClip.duration - walk.duration) * run;
    const backwards = input.moveZ < -0.35 ? -1 : 1;
    if (moving > 1e-3) this.phase = (this.phase + backwards * dt * rate / cycle + 1) % 1;
    this.idleTime += dt;
    bank.sample("core_idle", this.idleTime, skel, pose);
    if (moving > 1e-3) {
      bank.sample("core_walk", (this.phase + (bank.phaseOffset.get("core_walk") ?? 0)) * walk.duration, skel, this.a, true);
      if (run > 1e-3) {
        bank.sample("core_run", (this.phase + (bank.phaseOffset.get("core_run") ?? 0)) * runClip.duration, skel, this.b, true);
        this.a.blend(this.b, run);
      }
      pose.blend(this.a, moving);
    }
    if (this.armSwingClearance) for (const shoulder of SHOULDERS) {
      const arm = shoulder + 1, fore = arm + 1, hand = fore + 1;
      const wrist3 = _v.copy(skel.offset[hand]).applyQuaternion(pose.rot[fore]).add(skel.offset[fore]).applyQuaternion(pose.rot[arm]).add(skel.offset[arm]).applyQuaternion(pose.rot[shoulder]);
      const besideWaist = (1 - smoothstep(0.16, 0.42, Math.abs(wrist3.z) / skel.armLen)) * smoothstep(0.4, 0.63, -wrist3.y / skel.armLen);
      const out = this.armSwingClearance + 12 * run * besideWaist;
      eulerDeg(0, 0, shoulder === J.shoulderL ? out : -out, _q2);
      pose.rot[shoulder].premultiply(_q2);
    }
    const strafeTarget = moving > 0.1 && Math.abs(input.moveX) > 0.15 ? clamp(Math.atan2(input.moveX, Math.abs(input.moveZ) + 0.25) * backwards, -0.9, 0.9) : 0;
    this.strafe = damp(this.strafe, strafeTarget, 10, dt);
    if (Math.abs(this.strafe) > 2e-3) {
      _q2.setFromAxisAngle(UP, this.strafe);
      pose.rot[J.hips].premultiply(_q2);
      _q2.invert();
      pose.rot[J.spine].premultiply(_q2);
    }
    this.air = damp(this.air, input.grounded ? 0 : 1, 14, dt);
    if (this.air > 2e-3) pose.blend(AIR, this.air * 0.9, void 0, 0);
    if (input.landed > 1.5) this.landVel -= Math.min(2.4, input.landed * 0.24);
    this.landVel += (-this.landDip * 140 - this.landVel * 15) * dt;
    this.landDip += this.landVel * dt;
    this.crouch = damp(this.crouch, input.crouch ? 1 : 0, 10, dt);
    let spinePitch = run * 5 + this.crouch * 16;
    let spineYaw = 0;
    let spineRoll = 0;
    let headPitch = 0;
    let headYaw = 0;
    let headRoll = 0;
    let pelvisX = 0;
    let pelvisY = (this.landDip - this.crouch * 0.3) * skel.legLen;
    let pelvisZ = 0;
    let hipsYaw = 0;
    let footLx = 0, footLy = 0, footLz = 0;
    let footRx = 0, footRy = 0, footRz = 0;
    const keys = this.keys;
    let keyWeight = 0;
    let keyed = null;
    const action = this.action;
    if (action) {
      const previous = this.actionTime;
      this.actionTime += dt;
      const duration = action.duration;
      if (this.sustained && action.sustain) {
        const [from, to] = action.sustain, span = (to - from) * duration;
        if (span > 0 && this.actionTime >= to * duration) this.actionTime = from * duration + (this.actionTime - to * duration) % span;
      }
      let t = this.actionTime / duration;
      if (action.loop) t %= 1;
      else if (t >= 1) {
        if (action.hold) t = 1;
        else {
          this.fading = action;
          this.action = null;
        }
      }
      if (this.action) {
        this.actionWeight = damp(this.actionWeight, 1, 16, dt);
        if (action.events) {
          for (const event of action.events) {
            if (previous / duration <= event.t && this.actionTime / duration > event.t) this.events.push(event.name);
          }
        }
        this.applyAction(action, clamp(t, 0, 1), this.actionWeight);
        const actionKeys = input.hold === "staff" ? action.staffKeys ?? action.keys : action.keys;
        if (actionKeys) {
          keyed = action;
          keyWeight = this.actionWeight;
          sampleKeys(actionKeys, clamp(t, 0, 1), keys);
        }
      }
    }
    if (!this.action) {
      this.actionWeight = damp(this.actionWeight, 0, 12, dt);
      if (this.fading && this.actionWeight > 0.01) {
        const fade = this.fading;
        const phase = this.actionPhase;
        this.applyAction(fade, phase, this.actionWeight);
        const fadeKeys = input.hold === "staff" ? fade.staffKeys ?? fade.keys : fade.keys;
        if (fadeKeys) {
          keyed = fade;
          keyWeight = this.actionWeight;
          sampleKeys(fadeKeys, phase, keys);
        }
      } else {
        this.fading = null;
        this.actionWeight = 0;
      }
    }
    if (keyed) {
      const w = keyWeight;
      if (keys.has.spine) {
        spinePitch += keys.value.spine[0] * w;
        spineYaw += keys.value.spine[1] * w;
        spineRoll += keys.value.spine[2] * w;
      }
      if (keys.has.head) {
        headPitch += keys.value.head[0] * w;
        headYaw += keys.value.head[1] * w;
        headRoll += keys.value.head[2] * w;
      }
      if (keys.has.hips) {
        pelvisX += keys.value.hips[0] * skel.legLen * w;
        pelvisY += keys.value.hips[1] * skel.legLen * w;
        pelvisZ += keys.value.hips[2] * skel.legLen * w;
      }
      hipsYaw += keys.hipsYaw * w;
      if (keys.has.footL) {
        footLx = keys.value.footL[0] * skel.legLen * w;
        footLy = keys.value.footL[1] * skel.legLen * w;
        footLz = keys.value.footL[2] * skel.legLen * w;
      }
      if (keys.has.footR) {
        footRx = -keys.value.footR[0] * skel.legLen * w;
        footRy = keys.value.footR[1] * skel.legLen * w;
        footRz = keys.value.footR[2] * skel.legLen * w;
      }
    }
    const aimDeg = input.aimPitch * 180 / Math.PI;
    const aiming = input.hold === "two" || input.firstPerson;
    if (aiming) spinePitch -= aimDeg * (input.firstPerson ? 0.25 : 0.5);
    fk.compute(skel, pose);
    _ankleL.copy(fk.pos[J.footL]);
    _ankleR.copy(fk.pos[J.footR]);
    if (hipsYaw !== 0) {
      _q2.setFromAxisAngle(UP, hipsYaw * Math.PI / 180);
      pose.rot[J.hips].premultiply(_q2);
    }
    if (spinePitch !== 0 || spineYaw !== 0 || spineRoll !== 0) {
      eulerDeg(spinePitch / 3, spineYaw / 3, spineRoll / 3, _q2);
      pose.rot[J.spine].premultiply(_q2);
      pose.rot[J.spine1].premultiply(_q2);
      pose.rot[J.spine2].premultiply(_q2);
    }
    let yawGoal = 0;
    let pitchGoal = 0;
    if (input.firstPerson) pitchGoal = -input.aimPitch * 0.6;
    else if (input.lookIK && input.lookTarget) {
      fk.compute(skel, pose);
      _v.copy(input.lookTarget).sub(fk.pos[J.head]);
      _v2.set(0, 0, 1).applyQuaternion(fk.rot[J.spine2]);
      const facing = Math.atan2(_v2.x, _v2.z);
      const yaw2 = Math.atan2(_v.x, _v.z) - facing;
      const wrapped = Math.atan2(Math.sin(yaw2), Math.cos(yaw2));
      if (Math.abs(wrapped) < 1.9) {
        yawGoal = clamp(wrapped, -1.1, 1.1);
        pitchGoal = clamp(-Math.atan2(_v.y, Math.hypot(_v.x, _v.z)), -0.6, 0.6);
      }
    }
    this.lookYaw = damp(this.lookYaw, yawGoal, 7, dt);
    this.lookPitch = damp(this.lookPitch, pitchGoal, 7, dt);
    const lookPitchDeg = this.lookPitch * 180 / Math.PI + headPitch;
    const lookYawDeg = this.lookYaw * 180 / Math.PI + headYaw;
    if (lookPitchDeg !== 0 || lookYawDeg !== 0 || headRoll !== 0) {
      eulerDeg(lookPitchDeg * 0.4, lookYawDeg * 0.4, headRoll * 0.4, _q2);
      pose.rot[J.neck].premultiply(_q2);
      eulerDeg(lookPitchDeg * 0.6, lookYawDeg * 0.6, headRoll * 0.6, _q2);
      pose.rot[J.head].premultiply(_q2);
    }
    const shieldGuard = input.shield && keyed?.id === "block" ? keyed : null;
    const guardLift = shieldGuard ? keyWeight * smoothstep(0, 1, this.actionTime / shieldGuard.duration) : 0;
    const actionOwnsLeft = keyed !== null && keys.has.handL && !(input.shield && (keyed.group === "fight" || keyed.group === "work"));
    const actionOwnsRight = keyed !== null && keys.has.handR && !(shieldGuard && input.hold);
    const actionOwnsItem = keyed !== null && (keys.has.grip || keys.has.item);
    const armWeight = keyed?.group === "social" && keyed.id !== "clap" && !keyed.hold && !keyed.loop ? keyWeight * smoothstep(0.01, 0.105, this.actionPhase) * (1 - smoothstep(0.86, 0.99, this.actionPhase)) : keyWeight;
    fk.compute(skel, pose);
    if (actionOwnsLeft) {
      this.reach(1, keys.value.handL, keys.has.elbowL ? keys.value.elbowL : null, armWeight);
      fk.compute(skel, pose);
      if (keys.has.wristL && input.hold !== "two") orientActionPalm(skel, pose, fk, 1, keys.value.wristL, keyWeight);
    }
    if (actionOwnsRight) {
      this.reach(-1, keys.value.handR, keys.has.elbowR ? keys.value.elbowR : null, armWeight);
      fk.compute(skel, pose);
      if (keys.has.wristR && !input.hold) {
        const straightWrist = keyed?.id === "punch" || keyed?.id === "interact";
        orientActionPalm(skel, pose, fk, -1, keys.value.wristR, keyWeight, straightWrist ? 0 : void 0);
      }
    }
    const clipOwnsArms = (this.action ?? this.fading)?.clip !== void 0 && (this.action ?? this.fading)?.needs !== void 0;
    let holdGoal = input.hold ? 1 : 0;
    if (actionOwnsRight && !actionOwnsItem) holdGoal *= 1 - armWeight;
    if (clipOwnsArms && !actionOwnsItem) holdGoal *= 1 - this.actionWeight;
    this.holdWeight = damp(this.holdWeight, holdGoal, 14, dt);
    if (input.hold && this.holdWeight > 0.01) {
      const style = input.hold === "two" ? input.twoHandCarry ?? HOLD.two : HOLD[input.hold];
      const arm = skel.armLen;
      let gx = style.grip[0], gy = style.grip[1], gz = style.grip[2];
      let dx = style.dir[0], dy = style.dir[1], dz = style.dir[2];
      if (input.firstPerson) {
        gx = 0.4;
        gy = input.hold === "staff" ? -0.34 : -0.42;
        gz = 0.6;
        if (input.hold !== "staff") {
          dx = input.hold === "two" ? -0.12 : -0.05;
          dy = input.hold === "two" ? 0.02 : 0.3;
          dz = 1;
        }
      }
      if (actionOwnsItem) {
        if (keys.has.grip) {
          gx += keys.value.grip[0] * keyWeight;
          gy += keys.value.grip[1] * keyWeight;
          gz += keys.value.grip[2] * keyWeight;
        }
        if (keys.has.item) {
          dx += (keys.value.item[0] - dx) * keyWeight;
          dy += (keys.value.item[1] - dy) * keyWeight;
          dz += (keys.value.item[2] - dz) * keyWeight;
        }
      }
      if (input.firstPerson) {
        _frame.setFromAxisAngle(_v.set(1, 0, 0), -input.aimPitch);
        _origin.copy(skel.restPos[J.head]).add(this.sockets.eye);
        _origin.x = 0;
        _origin.y += pose.root.y;
        _target2.set(-gx * arm, gy * arm, gz * arm).applyQuaternion(_frame).add(_origin);
      } else {
        _frame.copy(fk.rot[J.spine2]);
        if (input.hold === "two") {
          _q2.setFromAxisAngle(_v.set(1, 0, 0), -input.aimPitch * 0.5);
          _frame.multiply(_q2);
        }
        _origin.copy(fk.pos[J.armR]);
        if (keyed?.id === "slash") {
          _frame.slerp(_q2.identity(), keyWeight);
          _v.copy(skel.restPos[J.armR]).sub(skel.restPos[J.spine2]).add(fk.pos[J.spine2]);
          _origin.lerp(_v, keyWeight);
        }
        _target2.set(-gx * arm, gy * arm, gz * arm).applyQuaternion(_frame).add(_origin);
      }
      _dir2.set(-dx, dy, dz).normalize().applyQuaternion(_frame);
      _up.set(0, 1, 0).applyQuaternion(_frame);
      lookRotation(_dir2, _up, _gripRot);
      _handRot.copy(_gripRot).multiply(SOCKET_ROT_R_INV);
      _v.copy(this.sockets.handR).applyQuaternion(_handRot);
      _target2.sub(_v);
      _pole2.set(-0.75, -0.75, -0.35).applyQuaternion(fk.rot[J.spine2]);
      const w = this.holdWeight;
      solveLimb(skel, pose, fk, J.armR, _target2, _pole2, w);
      fk.compute(skel, pose);
      _q2.copy(fk.rot[J.forearmR]).invert().multiply(_handRot);
      pose.rot[J.handR].slerp(_q2, w);
      fk.compute(skel, pose);
      if (input.hold === "two" && input.support && input.handIK && !actionOwnsLeft) {
        _gripRot.copy(fk.rot[J.handR]).multiply(SOCKET_ROT_R);
        _target2.copy(this.sockets.handR).applyQuaternion(fk.rot[J.handR]).add(fk.pos[J.handR]);
        _v.copy(input.support).applyQuaternion(_gripRot);
        _target2.add(_v);
        _handRot.copy(_gripRot).multiply(SOCKET_ROT_L_INV);
        _v.copy(this.sockets.handL).applyQuaternion(_handRot);
        _target2.sub(_v);
        _pole2.set(0.7, -0.8, -0.1).applyQuaternion(fk.rot[J.spine2]);
        solveLimb(skel, pose, fk, J.armL, _target2, _pole2, w);
        fk.compute(skel, pose);
        _q2.copy(fk.rot[J.forearmL]).invert().multiply(_handRot);
        pose.rot[J.handL].slerp(_q2, w);
        fk.compute(skel, pose);
      }
    }
    const shieldGoal = input.shield && input.hold !== "two" && !actionOwnsLeft ? 1 : 0;
    this.shieldWeight = damp(this.shieldWeight, shieldGoal, 12, dt);
    if (shieldGoal || this.shieldWeight > 0.01) {
      const arm = skel.armLen;
      _frame.copy(fk.rot[J.spine2]);
      const swingClearance = keyed?.id === "swing" ? keyWeight : 0;
      _target2.set(0.24 + 0.04 * guardLift + 0.2 * swingClearance, -0.51 + 0.46 * guardLift - 0.17 * swingClearance, 0.6 + 0.22 * guardLift).multiplyScalar(arm).applyQuaternion(_frame).add(fk.pos[J.armL]);
      _dir2.set(-0.06 - 0.2 * guardLift, 0.08 * guardLift, 1).normalize().applyQuaternion(_frame);
      _up.set(0, 1, 0).applyQuaternion(_frame);
      lookRotation(_dir2, _up, _gripRot);
      _handRot.copy(_gripRot).multiply(SOCKET_ROT_L_INV);
      _v.copy(this.sockets.handL).applyQuaternion(_handRot);
      _target2.sub(_v);
      _pole2.set(0.42 + 0.53 * guardLift, -0.75 + 0.53 * guardLift, -0.38 + 0.59 * guardLift).applyQuaternion(_frame);
      const carryReach = shieldGoal ? 1 : this.shieldWeight;
      solveLimb(skel, pose, fk, J.armL, _target2, _pole2, carryReach);
      fk.compute(skel, pose);
      _q2.copy(fk.rot[J.forearmL]).invert().multiply(_handRot);
      pose.rot[J.handL].slerp(_q2, carryReach);
    } else if (input.shield && actionOwnsLeft) {
      _frame.copy(fk.rot[J.spine2]);
      _dir2.set(0.15, 0, 1).normalize().applyQuaternion(_frame);
      _up.set(0, 1, 0).applyQuaternion(_frame);
      lookRotation(_dir2, _up, _gripRot);
      _handRot.copy(_gripRot).multiply(SOCKET_ROT_L_INV);
      _q2.copy(fk.rot[J.forearmL]).invert().multiply(_handRot);
      pose.rot[J.handL].slerp(_q2, keyWeight);
    }
    let groundL = 0;
    let groundR = 0;
    if (input.feetIK && input.ground && input.grounded) {
      groundL = clamp(input.ground(_ankleL.x, _ankleL.z), -0.45 * skel.legLen, 0.45 * skel.legLen);
      groundR = clamp(input.ground(_ankleR.x, _ankleR.z), -0.45 * skel.legLen, 0.45 * skel.legLen);
    }
    this.groundL = damp(this.groundL, groundL, 16, dt);
    this.groundR = damp(this.groundR, groundR, 16, dt);
    const lowest = Math.min(this.groundL, this.groundR, 0);
    pose.root.x += pelvisX;
    pose.root.y += pelvisY + lowest;
    pose.root.z += pelvisZ;
    const needLegs = this.air < 0.5;
    if (needLegs) {
      const legWeight = 1 - this.air * 2;
      fk.compute(skel, pose);
      _target2.set(_ankleL.x + footLx, _ankleL.y + footLy + this.groundL, _ankleL.z + footLz);
      _pole2.set(0.18, 0, 1).applyQuaternion(fk.rot[J.hips]);
      solveLimb(skel, pose, fk, J.upLegL, _target2, _pole2, legWeight);
      fk.compute(skel, pose);
      _target2.set(_ankleR.x + footRx, _ankleR.y + footRy + this.groundR, _ankleR.z + footRz);
      _pole2.set(-0.18, 0, 1).applyQuaternion(fk.rot[J.hips]);
      solveLimb(skel, pose, fk, J.upLegR, _target2, _pole2, legWeight);
    }
    this.feet.left = this.groundL;
    this.feet.right = this.groundR;
    fk.compute(skel, pose);
    return pose;
  }
  /** Blend in an action's clip (or authored recovery for getup), if it has one. `t` is 0..1 through the action. */
  applyAction(action, t, weight) {
    if (action.id === "getup") {
      const knockdown = ACTION_BY_ID.get("knockdown");
      const endTime = knockdown?.clipRange?.[1] ?? 3.12;
      this.bank.sample(knockdown?.clip ?? "core_death", endTime, this.skel, this.b, false);
      const risePhase = smoothstep(0.08, 0.96, t);
      const drop = sampleRecovery("front", risePhase, this.a);
      const rollIn = smoothstep(0, 0.28, t);
      this.b.blend(this.a, rollIn, MASK.full, 0);
      const carry = 1 - smoothstep(0.06, 0.86, t);
      const targetY = -drop * this.skel.hipHeight;
      this.b.root.set(
        this.b.root.x * carry,
        this.b.root.y + (targetY - this.b.root.y) * smoothstep(0, 0.3, t),
        this.b.root.z * carry
      );
      this.pose.blend(this.b, weight * (1 - smoothstep(0.55, 1, t)), MASK.full, 1);
      return;
    }
    if (!action.clip) return;
    if (action.id === "hit") {
      weight *= 1 - smoothstep(0.63, 1, t);
    }
    const clip = this.bank.get(action.clip);
    const from = action.clipRange ? action.clipRange[0] : 0;
    const to = action.clipRange ? action.clipRange[1] : clip.duration;
    const time = action.reverse ? to + (from - to) * t : from + (to - from) * t;
    this.bank.sample(action.clip, time, this.skel, this.a, false);
    const mask = action.mask === "upper" || this.moving > 0.3 && !action.rooted ? MASK.upper : MASK.full;
    this.pose.blend(this.a, weight, mask, mask === MASK.full ? 1 : 0);
  }
  /** Move one hand to a goal given as [out, up, forward] in arm lengths from the shoulder. */
  reach(side, goal, elbow3, weight) {
    const skel = this.skel;
    const fk = this.fk;
    const arm = side > 0 ? J.armL : J.armR;
    const chest = fk.rot[J.spine2];
    _target2.set(side * goal[0] * skel.armLen, goal[1] * skel.armLen, goal[2] * skel.armLen).applyQuaternion(chest).add(fk.pos[arm]);
    if (elbow3) _pole2.set(side * elbow3[0], elbow3[1], elbow3[2]).applyQuaternion(chest);
    else _pole2.set(side * 0.6, -1, -0.45).applyQuaternion(chest);
    solveLimb(skel, this.pose, fk, arm, _target2, _pole2, weight);
    this.pose.rot[arm + 2].slerp(_q22.identity(), weight);
  }
};

export {
  fittedFace,
  fitEyeLandmarks,
  fitToonLandmarks,
  reachPickup,
  pushOffFloor,
  clearRecoilHand,
  clearFallenHand,
  reachBite,
  ACTIONS,
  ACTION_BY_ID,
  JOINTS,
  J2 as J,
  PARENT,
  RestSkeleton,
  Pose2 as Pose,
  FK2 as FK,
  solveLimb2 as solveLimb,
  eulerDeg2 as eulerDeg,
  smoothstep2 as smoothstep,
  floorOffset,
  rigidBoxBottom,
  riseFrames,
  FallMotion,
  SOCKET_ROT_R,
  SOCKET_ROT_L,
  SWORD_HAND_TURN,
  SWORD_SOCKET_R,
  swordSocket,
  Animator
};
