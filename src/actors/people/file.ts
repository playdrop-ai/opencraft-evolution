/**
 * Reads the body files that `tools/people/cook.mjs` writes. They are plain GLB files, but only one kind of them, so this small
 * reader does instead of a general one: meshes with one skin, vertices packed by meshoptimizer, pictures inside.
 */
import { unpackFloats, unpackTriangles, unpackVertices } from "./unpack";

export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];
export interface FileAttribute { data: Float32Array | Uint32Array | Uint16Array | Int16Array | Uint8Array | Int8Array; /** Numbers from one vertex to the next. */ stride: number; size: number; normalized: boolean }
export interface FileMesh { name: string; index: Uint32Array | Uint16Array; attributes: Record<string, FileAttribute>; /** Same number: same vertices. */ group: number }
export interface FileBone { name: string; parent: number; /** Place and turn of the joint in the model, at rest. */ at: Vec3; turn: Quat }
export interface BodyFile { level: number; extras: Record<string, unknown>; meshes: FileMesh[]; bones: FileBone[]; /** Bones the vertices speak of, by their number there. */ joints: number[]; pictures: Record<string, Blob> }

interface View { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number; extensions?: { EXT_meshopt_compression?: { buffer: number; byteOffset?: number; byteLength: number; byteStride: number; count: number; mode: string; filter?: string } } }
interface Json {
  asset: { extras?: { playdropCharacter?: { level: number } } & Record<string, unknown> };
  bufferViews: View[]; accessors: { bufferView: number; componentType: number; count: number; type: string; normalized?: boolean }[];
  meshes: { name: string; primitives: { indices: number; attributes: Record<string, number> }[] }[];
  nodes: { name: string; children?: number[]; translation?: Vec3; rotation?: Quat }[]; skins: { joints: number[] }[]; images?: { name: string; mimeType: string; bufferView: number }[];
}
const KIND = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array } as const;
const SIZE: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

export const turnBy = (q: Quat, v: readonly number[]): Vec3 => {
  const [x, y, z, w] = q, a = 2 * (y * v[2] - z * v[1]), b = 2 * (z * v[0] - x * v[2]), c = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * a + y * c - z * b, v[1] + w * b + z * a - x * c, v[2] + w * c + x * b - y * a];
};
export const both = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];

export async function readBody(bytes: ArrayBuffer): Promise<BodyFile> {
  const view = new DataView(bytes);
  if (bytes.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67) throw new Error("not a body file");
  const size = view.getUint32(12, true), json = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, size))) as Json, bin = 28 + size;
  const opened = new Map<number, Uint8Array>();
  const open = (n: number): Uint8Array => {
    let out = opened.get(n);
    if (out) return out;
    const v = json.bufferViews[n], c = v.extensions?.EXT_meshopt_compression;
    if (c) {
      out = (c.mode === "TRIANGLES" ? unpackTriangles : unpackVertices)(c.count, c.byteStride, new Uint8Array(bytes, bin + (c.byteOffset ?? 0), c.byteLength));
      if (c.filter === "EXPONENTIAL") unpackFloats(out);
    } else out = new Uint8Array(bytes.slice(bin + (v.byteOffset ?? 0), bin + (v.byteOffset ?? 0) + v.byteLength));
    opened.set(n, out);
    return out;
  };
  const array = (n: number): FileAttribute => {
    const a = json.accessors[n], raw = open(a.bufferView), Type = KIND[a.componentType as keyof typeof KIND], wide = json.bufferViews[a.bufferView].byteStride ?? SIZE[a.type] * Type.BYTES_PER_ELEMENT;
    return { data: new Type(raw.buffer as ArrayBuffer, raw.byteOffset, raw.byteLength / Type.BYTES_PER_ELEMENT), stride: wide / Type.BYTES_PER_ELEMENT, size: SIZE[a.type], normalized: a.normalized ?? false };
  };
  const meshes = json.meshes.map((m): FileMesh => {
    const p = m.primitives[0];
    return { name: m.name, index: array(p.indices).data as Uint32Array | Uint16Array, attributes: Object.fromEntries(Object.entries(p.attributes).map(([k, n]) => [k, array(n)])), group: p.attributes.POSITION };
  });
  // The first node only holds the others. Joints come parent first.
  const bones: FileBone[] = [], number = new Map<number, number>(), isBone = new Set(json.skins[0].joints);
  const walk = (n: number, parent: number): void => {
    const { name, translation: t = [0, 0, 0], rotation: r = [0, 0, 0, 1], children = [] } = json.nodes[n];
    let me = parent;
    if (isBone.has(n)) {
      const up = bones[parent], at = up ? turnBy(up.turn, t).map((x, k) => x + up.at[k]) as Vec3 : t;
      me = bones.length; number.set(n, me); bones.push({ name, parent, at, turn: up ? both(up.turn, r) : r });
    }
    for (const c of children) walk(c, me);
  };
  walk(0, -1);
  const pictures: Record<string, Blob> = {};
  for (const i of json.images ?? []) { const v = json.bufferViews[i.bufferView]; pictures[i.name] = new Blob([new Uint8Array(bytes, bin + (v.byteOffset ?? 0), v.byteLength)], { type: i.mimeType }); }
  return { level: json.asset.extras?.playdropCharacter?.level ?? 0, extras: json.asset.extras ?? {}, meshes, bones, joints: json.skins[0].joints.map((n) => number.get(n)!), pictures };
}
