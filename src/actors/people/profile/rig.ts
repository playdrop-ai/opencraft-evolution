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
