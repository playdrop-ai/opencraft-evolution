/**
 * Where a tool meets what it strikes. Every look draws its own shape: the pick of the Toon look is little more than half as long as that of Real,
 * and a Pixel card reaches a third further. One path of the hand cannot bring all four onto the sight, so the path asks here
 * which point of the thing has to arrive there. `first-contact.test.ts` holds these numbers against the triangles that are drawn.
 */
import * as THREE from "three/webgpu";
import { itemDef } from "../../content/items";
import { itemModel } from "../items";
import { placeIn } from "./hold";
import { handleOf } from "./motion";

/** In the axes of a sculpt: to the side, up the haft, toward the edge. Metres. */
export type Point = readonly [x: number, y: number, z: number];
/** By the level of the body that goes with a look: Pixel, Voxel, Toon, Real. */
type Looks = Readonly<Record<1 | 3 | 4 | 5, Point>>;
/**
 * What bites: the point of a pick, the middle of the edge of an axe or a hoe, the tip of a spade. All five tiers share an outline.
 * A Pixel card stands on its corner, so some end in two corners with nothing between them: of a pick and a hoe it is the lower one, which comes down first, and of a spade the one in line with the haft.
 */
export const BITES: Readonly<Record<string, Looks>> = {
  pickaxe: { 1: [0, 0.351, 0.382], 3: [0.007, 0.368, 0.292], 4: [0, 0.208, 0.214], 5: [0, 0.36, 0.289] },
  axe: { 1: [0, 0.313, 0.42], 3: [0.007, 0.444, 0.194], 4: [0, 0.227, 0.231], 5: [0, 0.436, 0.19] },
  hoe: { 1: [0, 0.374, 0.344], 3: [0.007, 0.493, 0.139], 4: [0, 0.237, 0.219], 5: [0, 0.485, 0.127] },
  shovel: { 1: [0, 0.748, 0], 3: [0.007, 0.708, 0.007], 4: [0, 0.396, -0.024], 5: [0, 0.718, 0.004] },
  sword: { 1: [0, 0.962, 0], 3: [0.007, 0.833, 0.007], 4: [0, 0.562, 0], 5: [0, 0.835, 0] },
};
/** A sword digs with its point and cuts with its edge: half way up the blade, clear of the guard, with enough of it beyond to be seen going through. */
export const CUTS: Looks = { 1: [0, 0.5, 0.076], 3: [0.007, 0.46, 0.042], 4: [0, 0.38, 0.045], 5: [0, 0.46, 0.0405] };
/** Whatever else has a haft hits with it, this far up. */
const CLUB: Point = [0, 0.3, 0];

const known = new Map<string, THREE.Vector3 | null>();
/** That point in the axes of the grip, or null for what is not swung by a haft. It goes the way the thing itself goes, so it is where the picture has it. */
export function workingPoint(key: string | null, level: number, action: "strike" | "dig"): THREE.Vector3 | null {
  if (!key || handleOf(key) !== "handle") return null;
  const id = `${key} ${level} ${action}`, old = known.get(id); if (old !== undefined) return old;
  const kind = itemDef(key)?.tool?.kind ?? "", look = level as keyof Looks, at = (kind === "sword" && action === "strike" ? CUTS : BITES[kind])?.[look] ?? CLUB;
  const { place, spin, zoom } = placeIn({ place: new THREE.Vector3(), spin: new THREE.Quaternion(), zoom: 1, firstPerson: level }, itemModel(key), "R");
  const point = new THREE.Vector3(...at).multiplyScalar(zoom).applyQuaternion(new THREE.Quaternion(...spin)).add(new THREE.Vector3(...place));
  known.set(id, point); return point;
}
