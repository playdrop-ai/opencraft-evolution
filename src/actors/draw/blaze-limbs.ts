/**
 * Where the limbs of somebody who burns are in this picture, as the shader of the fire wants them (`blaze-gas.ts`): fire has its roots on arms, legs and back as they
 * are posed, not on a post in the middle of them.
 */
import * as THREE from "three/webgpu";
import type { Mover } from "../people/motion";
import { worldOf, type Stand } from "../people/skin";

type V3 = readonly [number, number, number];

/**
 * Rows of four numbers for each fire. The first says whose they are: feet and number. Then twice six for four limbs at a time, x, y and z of where they begin and
 * of the way to where they end: back, shoulders and thighs, then shins and forearms. The last: middle of the skull, and `size`, with 2 on top for bare bones, all of it below 0 for a body
 * that does not draw the last of the gas itself.
 */
export const LIMBS = 14;

/** Somebody who just stands there, metres from the feet: until a body has arrived nobody knows better. */
const STANDING: readonly V3[] = [
  [0, 0.95, 0], [0, 1.48, 0], [-0.17, 1.42, 0], [0.17, 1.42, 0], [0.075, 0.92, 0], [0.05, 0.48, 0.01], [-0.075, 0.92, 0], [-0.05, 0.48, 0.01],
  [0.05, 0.48, 0.01], [0.048, 0.045, 0], [-0.05, 0.48, 0.01], [-0.048, 0.045, 0], [0.25, 1.1, -0.02], [0.27, 0.82, 0.04], [-0.25, 1.1, -0.02], [-0.27, 0.82, 0.04],
];
/** From which joint to which each of them goes, and how much further: shins down to the sole, forearms over the palm. */
const JOINTS = [
  ["hips", "neck", 0.95], ["armR", "armL", 1], ["upLegL", "legL", 1], ["upLegR", "legR", 1], ["legL", "footL", 1.08], ["legR", "footR", 1.08], ["forearmL", "handL", 1.25], ["forearmR", "handR", 1.25],
] as const;
/** Height of the middle of the skull on a body at rest. */
const SKULL = 1.63;

const STILL: readonly number[] = STANDING.flatMap((p) => [...p]), points: number[] = [...STILL], none = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();

function lay(out: readonly THREE.Vector4[], at: number, p: readonly number[], head: V3, kind: number): void {
  for (let four = 0; four < 2; four++) for (let c = 0; c < 3; c++) {
    const from = out[at + 1 + four * 6 + c], way = out[at + 4 + four * 6 + c];
    for (let k = 0; k < 4; k++) { const i = (four * 4 + k) * 6 + c; from.setComponent(k, p[i]); way.setComponent(k, p[i + 3] - p[i]); }
  }
  out[at + 13].set(head[0], head[1], head[2], kind);
}

export function standing(out: readonly THREE.Vector4[], at: number): void { lay(out, at, STILL, [0, 1.64, 0.02], 1); }

/** The same for a body in its pose. `x`, `y`, `z`: the feet that the fire was given. `bony`: one can see between its bones. `plain`: its own shader knows of no fire. */
export function posed(out: readonly THREE.Vector4[], at: number, mover: Mover, stand: Stand, x: number, y: number, z: number, bony: boolean, plain = false): void {
  const { J } = mover.moves.module, here: Stand = { ...stand, x: stand.x - x, y: stand.y - y, z: stand.z - z };
  JOINTS.forEach(([from, to, far], i) => {
    worldOf(mover, here, J[from], none, a); worldOf(mover, here, J[to], none, b); b.sub(a).multiplyScalar(far).add(a);
    [a.x, a.y, a.z, b.x, b.y, b.z].forEach((v, c) => { points[i * 6 + c] = v; });
  });
  worldOf(mover, here, J.head, b.set(0, SKULL - mover.model.skeleton.restPos[J.head].y, 0.01), a);
  lay(out, at, points, [a.x, a.y, a.z], (stand.zoom + (bony ? 2 : 0)) * (plain ? -1 : 1));
}
