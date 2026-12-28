/** One body in one look, ready to be drawn: its triangles, its two pictures and the lengths of its bones. */
import * as THREE from "three/webgpu";
import { suitMesh, type SuitMesh } from "../armor";
import type { BodySockets, RestSkeleton } from "./kit-types";
import type { KitModule } from "./kit";
import { ownArms } from "./arms";
import type { BodyFile, FileAttribute, FileMesh, Vec3 } from "./file";
import { Pictures } from "../pictures";

/** A bone that turns with the kit's joints (`joint`), or a link of a finger that bends by itself. */
export interface Bone { name: string; joint: number; parent: number; /** Place at rest. */ at: Vec3; finger: Finger | null }
export interface Finger { side: 1 | -1; thumb: boolean; /** 0 at the knuckle, 2 at the tip. */ link: number; /** 0 index … 3 little. */ nth: number; /** What it bends about, at rest. */ axis: Vec3 }
export interface Mesh { index: THREE.BufferAttribute; /** Few triangles, for far away and for shadows. */ far: THREE.BufferAttribute; /** Both arms alone, for one's own eyes. */ arm: THREE.BufferAttribute; attributes: Record<string, THREE.BufferAttribute>; /** Corners of `arm`, where they are not those of the body. */ own?: Record<string, THREE.BufferAttribute> }

export interface PersonModel {
  /** Height at rest. Hosted profiles have different proportions even at the same scale. */
  readonly eyeHeight: number;
  level: number;
  mesh: Mesh;
  /** Armor that fits this body. */
  suit: SuitMesh;
  bones: readonly Bone[];
  skeleton: RestSkeleton; sockets: BodySockets;
  /** As they lie on the card now: whole while somebody is near, or small copies. */
  readonly paint: THREE.Texture; readonly surface: THREE.Texture | null; readonly pictures: Pictures;
  /** Triangles near and far. */
  size: readonly [number, number];
  dispose(): void;
}

const FINGER = /^(?:mixamorig:?)?(Left|Right)Hand(Thumb|Index|Middle|Ring|Pinky)([1-3])$/, STUB = /^Starter(Thumb|Index|Middle|Ring|Little)Base\.?([LR])$/;
const NTH: Record<string, number> = { Index: 0, Middle: 1, Ring: 2, Pinky: 3, Little: 3, Thumb: 0 };

/** Which finger a bone belongs to, by its name, and the hinge it bends about: across the hand, so that it closes toward the palm. */
export function fingerOf(name: string): Finger | null {
  const a = FINGER.exec(name), b = a ? null : STUB.exec(name);
  if (!a && !b) return null;
  const side = (a ? a[1] === "Left" : b![2] === "L") ? 1 : -1, kind = a ? a[2] : b![1], thumb = kind === "Thumb";
  // Arms point straight out at rest and palms look down. Fingers fold about the line front to back, the thumb about a slanted one.
  return { side, thumb, link: a ? Number(a[3]) - 1 : 0, nth: NTH[kind], axis: thumb ? [0.25, side * 0.85, -side * 0.45] : [0, 0, -side] };
}

/** The file fills small vectors up to four bytes, and so do the cards: the fourth number comes along unread. */
const attributeOf = (a: FileAttribute, normalized = a.normalized): THREE.BufferAttribute => new THREE.BufferAttribute(a.data, a.stride, normalized);

/** Triangles whose corners all hang on the given bones. */
export function partOf(index: ArrayLike<number>, joints: FileAttribute, weights: FileAttribute, own: (bone: number) => boolean): Uint32Array {
  const main = (v: number): number => { let best = 0, bone = 0; for (let k = 0; k < 4; k++) { const w = weights.data[v * weights.stride + k]; if (w > best) { best = w; bone = joints.data[v * joints.stride + k]; } } return bone; };
  const out: number[] = [];
  for (let t = 0; t < index.length; t += 3) if (own(main(index[t])) && own(main(index[t + 1])) && own(main(index[t + 2]))) out.push(index[t], index[t + 1], index[t + 2]);
  return Uint32Array.from(out);
}

export async function modelOf(file: BodyFile, { module: { JOINTS, RestSkeleton } }: { module: KitModule }, light = false, whole = false): Promise<PersonModel> {
  const { bones, joints } = file, crisp = file.level < 4, by = (name: string): number => bones.findIndex((b) => b.name === name);
  const at = (name: string): THREE.Vector3 => { const n = by(name); if (n < 0) throw new Error(`a body without ${name}`); return new THREE.Vector3(...bones[n].at); };
  const near = file.meshes.find((m) => m.name === "body")!, far = file.meshes.find((m) => m.name === "body.far") ?? near;
  // Only bones that skin hangs on, in the order the vertices count them.
  const moving = Number((file.extras as { moving?: number }).moving ?? joints.length), slots = joints.slice(0, moving);
  const mine: Bone[] = slots.map((n) => {
    const b = bones[n], joint = (JOINTS as readonly string[]).indexOf(b.name);
    let up = b.parent; while (up >= 0 && !slots.includes(up)) up = bones[up].parent;
    return { name: b.name, joint, parent: joint >= 0 ? -1 : slots.indexOf(up), at: b.at, finger: joint >= 0 ? null : fingerOf(b.name) };
  });
  const rest = JOINTS.map((n) => at(n)), parents = [-1, 0, 1, 2, 3, 4, 3, 6, 7, 8, 3, 10, 11, 12, 0, 14, 15, 0, 17, 18];
  const tall = Number((file.extras as { tall?: number }).tall ?? 1.8), eye = (file.extras as { eye?: Vec3 }).eye ?? [0, 1.62, 0.09];
  const skeleton = new RestSkeleton(rest.map((p, i) => (parents[i] < 0 ? p.clone() : p.clone().sub(rest[parents[i]]))), tall);
  /** Middle of the closed hand: between wrist and knuckles, a little under the palm. */
  const palm = (side: "L" | "R"): THREE.Vector3 => {
    const own = (file.extras as { palm?: Vec3 }).palm, s = side === "L" ? 1 : -1;
    if (own) return new THREE.Vector3(own[0] * s, own[1], own[2]);
    const knuckles = mine.filter((b) => b.finger && !b.finger.thumb && b.finger.link === 0 && b.finger.side === s), hand = at(`hand${side}`);
    if (!knuckles.length) return new THREE.Vector3(s * 0.07, -0.02, 0);
    const mid = knuckles.reduce((v, b) => v.add(new THREE.Vector3(...b.at)), new THREE.Vector3()).divideScalar(knuckles.length).sub(hand);
    return mid.multiplyScalar(0.86).add(new THREE.Vector3(0, -0.32 * mid.length(), 0));
  };
  const head = at("head");
  const sockets: BodySockets = { handR: palm("R"), handL: palm("L"), headTop: new THREE.Vector3(0, tall - head.y, 0), eye: new THREE.Vector3(...eye).sub(head), back: new THREE.Vector3(0, 0.05, -0.14) };
  const a = near.attributes, armBones = new Set(mine.map((b, i) => (/^(arm|forearm|hand)[LR]$/.test(b.name) || b.finger ? i : -1)));
  const index = (m: FileMesh["index"] | Uint32Array) => new THREE.BufferAttribute(m, 1);
  const mesh: Mesh = {
    index: index(near.index), far: index(far.index), arm: index(partOf(near.index, a.JOINTS_0, a.WEIGHTS_0, (b) => armBones.has(b))),
    // Bone numbers go as shares of 255: both backends pass small whole numbers that way without a second path.
    attributes: { position: attributeOf(a.POSITION), normal: attributeOf(a.NORMAL), uv: attributeOf(a.TEXCOORD_0), color: attributeOf(a.COLOR_0), bones: attributeOf(a.JOINTS_0, true), pull: attributeOf(a.WEIGHTS_0) },
  };
  // Kit profiles already include high-detail hands and sleeves.
  if (file.level === 5 && !file.extras.profile) { const own = ownArms(mesh, mine, light); if (own) { mesh.arm = own.index; mesh.own = own.attributes; } }
  const { paint, surface } = file.pictures, pictures = await Pictures.of([{ blob: paint, color: true, crisp }, ...(surface ? [{ blob: surface, color: false, crisp }] : [])], whole);
  const model: PersonModel = {
    level: file.level, eyeHeight: eye[1], mesh, suit: null as unknown as SuitMesh, bones: mine, skeleton, sockets, pictures, size: [near.index.length / 3, far.index.length / 3], dispose: () => pictures.dispose(),
    get paint() { return pictures.textures[0]; }, get surface() { return pictures.textures[1] ?? null; },
  };
  model.suit = await suitMesh(model, light);
  return model;
}
