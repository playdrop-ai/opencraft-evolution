/** Bring the twenty-joint PlayDrop rig and rigid Classic pieces into the same space as OpenCraft's other makers. */
import * as THREE from "three/webgpu";
import type { FileBone, Vec3 } from "../file";
import type { KitModule } from "../kit";
import type { EquippedCharacter } from "./kit";
import { fingerOf } from "../model";

const SCALE = 1.8;
const CLASSIC: Record<string, string> = { body: "spine2", head: "head", rightArm: "armR", leftArm: "armL", rightLeg: "upLegR", leftLeg: "upLegL" };
const names = new Map<string, string>();
for (const [side, suffix] of [["Left", "L"], ["Right", "R"]]) {
  for (const part of ["Shoulder", "Arm", "ForeArm", "Hand", "UpLeg", "Leg", "Foot"]) {
    const local = part === "UpLeg" ? "upLeg" : part.toLowerCase();
    names.set(side + part, local + suffix);
  }
}
for (const part of ["Hips", "Spine", "Spine1", "Spine2", "Neck", "Head"]) names.set(part, part.toLowerCase());
const shortName = (name: string): string => name.replace(/^mixamorig:?/, "");

export class ProfileRig {
  readonly bones: FileBone[];
  readonly scale: number;
  readonly extras: Record<string, unknown>;
  private readonly joint = new Map<string, number>();

  constructor(avatar: EquippedCharacter, kit: KitModule) {
    this.scale = SCALE / avatar.height;
    const { skeleton, sockets } = avatar.motion;
    const point = (v: THREE.Vector3): Vec3 => v.clone().multiplyScalar(this.scale).toArray();
    this.bones = kit.JOINTS.map((name, i): FileBone => {
      this.joint.set(name, i);
      return { name, at: point(skeleton.restPos[i]), turn: [0, 0, 0, 1], parent: -1 };
    });
    this.extras = { tall: SCALE, eye: point(skeleton.restPos[kit.J.head].clone().add(sockets.eye)), palm: point(sockets.handL), profile: true };
    if (avatar.level > 1) {
      // Keep finger chains, so a bare hand closes around an equipped tool.
      avatar.object.traverseVisible((node) => {
        // The kit stores its arm joints in the bind pose. Its presented neutral
        // pose can raise a wrist by over a tenth of a metre. Use the same pose
        // for the elbow and wrist as for their vertices and the finger joints.
        const part = names.get(shortName(node.name));
        if (avatar.level === 5 && part && /^(arm|forearm|hand)[LR]$/.test(part)) {
          const i = this.joint.get(part);
          if (i !== undefined) this.bones[i].at = point(node.getWorldPosition(new THREE.Vector3()));
        }
        if (!fingerOf(node.name) || this.joint.has(node.name) || !node.parent) return;
        this.joint.set(node.name, this.bones.length);
        this.bones.push({
          name: node.name, at: point(node.getWorldPosition(new THREE.Vector3())),
          parent: this.index(node.parent), turn: [0, 0, 0, 1],
        });
      });
    }
  }

  /** Secondary cloth, eyes and accessories follow their closest articulated parent. */
  index(node: THREE.Object3D | null): number {
    for (let b = node; b; b = b.parent) {
      const known = this.joint.get(b.name) ?? this.joint.get(CLASSIC[b.name] ?? names.get(shortName(b.name)) ?? "");
      if (known !== undefined) return known;
    }
    return this.joint.get("head")!;
  }
}

/**
 * A glove may bind the whole end of a finger to the middle joint, even with
 * a working tip in the skeleton. Split those weights once when fitting it.
 * Only a chain with no weighted tip is eligible. Keep every other joint's
 * share, the total of 255 and the artist's original neutral pose.
 */
export class GloveTips {
  private readonly ends: { middle: number; tip: number; slots: number[] }[] = [];
  private readonly slots: number[][] = [];
  private readonly used = new Uint8Array(256);

  constructor(private readonly bones: readonly FileBone[]) {
    bones.forEach(({ name, parent }, tip) => {
      const f = fingerOf(name), middle = parent >= 0 && fingerOf(bones[parent].name);
      if (f?.link !== 2 || !middle || middle.link !== 1) return;
      const slots: number[] = [];
      this.slots[parent] = slots;
      this.ends.push({ middle: parent, tip, slots });
    });
  }

  /** Slot with most weight on each vertex, while the profile is being fitted. */
  add(joints: Uint8Array, slot: number): void {
    const bone = joints[slot];
    this.slots[bone]?.push(slot);
    this.used[bone] = 1;
  }

  fit(joints: Uint8Array, weights: Uint8Array, positions: Float32Array): void {
    const p = new THREE.Vector3();
    for (const { middle, tip, slots } of this.ends) {
      if (this.used[tip] || !slots.length) continue;
      const end = new THREE.Vector3(...this.bones[tip].at);
      const axis = end.clone().sub(new THREE.Vector3(...this.bones[middle].at));
      const radius = Math.min(0.008, axis.length() * 0.4);
      if (radius < 0.001) continue;
      axis.normalize();
      for (const slot of slots) {
        const start = slot - slot % 4, distance = p.fromArray(positions, start / 4 * 3).sub(end).dot(axis);
        if (distance <= -radius) continue;
        let to = -1;
        for (let i = start; i < start + 4; i++) {
          if (joints[i] === tip) { to = i; break; }
          if (weights[i] === 0) to = i;
        }
        if (to === -1) continue;
        const share = Math.round(weights[slot] * THREE.MathUtils.smoothstep(distance, -radius, radius));
        joints[to] = tip;
        weights[to] += share;
        weights[slot] -= share;
      }
    }
  }
}

/** Posed at rest, a skinned mesh may still have a bind matrix. Include it for positions and normals. */
export function influences(mesh: THREE.Mesh, rig: ProfileRig) {
  const influence = (m: THREE.Matrix4, bone: THREE.Object3D) => ({
    index: rig.index(bone), point: m, normal: new THREE.Matrix3().getNormalMatrix(m),
  });
  const skinned = mesh as THREE.SkinnedMesh;
  if (!skinned.isSkinnedMesh) return [influence(mesh.matrixWorld, mesh)];
  const { skeleton, bindMatrix, bindMatrixInverse } = skinned;
  return skeleton.bones.map((bone, i) => {
    const m = new THREE.Matrix4().multiplyMatrices(mesh.matrixWorld, bindMatrixInverse);
    return influence(m.multiply(bone.matrixWorld).multiply(skeleton.boneInverses[i]).multiply(bindMatrix), bone);
  });
}
