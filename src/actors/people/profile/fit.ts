/**
 * A PlayDrop profile starts in the host's Avatar Kit. At rest, fit it once into the same compact,
 * instanced vertex format as the local bodies. Each look can then light it and pose it as usual.
 */
import * as THREE from "three/webgpu";
import type { BodyFile, FileAttribute, FileMesh } from "../file";
import type { Moves } from "../kit";
import type { EquippedCharacter } from "./kit";
import { Atlas } from "./atlas";
import { GloveTips, ProfileRig, influences } from "./rig";

type Surface = THREE.MeshStandardMaterial;
interface Piece { mesh: THREE.Mesh; start: number; end: number; material: Surface }

function piecesOf(root: THREE.Object3D): Piece[] {
  const out: Piece[] = [];
  root.traverseVisible((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    const { geometry: g, material } = mesh, count = g.index?.count ?? g.attributes.position.count;
    const append = (m: THREE.Material, from: number, length: number): void => {
      // The game uses a single opaque pass with cutouts. Omit clear visor overlays.
      if (!m?.visible || (m.transparent && m.opacity < 0.65)) return;
      const start = Math.max(from, g.drawRange.start), end = Math.min(from + length, count, g.drawRange.start + g.drawRange.count);
      if (end > start) out.push({ mesh, material: m as Surface, start, end });
    };
    if (Array.isArray(material)) for (const group of g.groups) append(material[group.materialIndex ?? 0], group.start, group.count);
    else append(material, 0, count);
  });
  return out;
}

const attribute = (data: FileAttribute["data"], size: number, normalized = true): FileAttribute => ({ data, stride: size, size, normalized });
const byte = (v: number): number => Math.round(Math.min(1, Math.max(0, v)) * 255);
const pause = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

/** A coarse index shares the exact same vertices, material and animation. Shadows use it too. */
export async function distant(index: Uint32Array, positions: Float32Array, bones: Uint8Array, patches: Uint16Array, stride: number): Promise<Uint32Array> {
  if (index.length < 40_000) return index;
  const remap = new Uint32Array(positions.length / 3), seen = new Map<number, number>();
  let slice = performance.now();
  for (let i = 0; i < remap.length; i++) {
    if ((i & 4095) === 0 && performance.now() - slice > 4) { await pause(); slice = performance.now(); }
    const x = Math.round(positions[3 * i] * stride), y = Math.round(positions[3 * i + 1] * stride), z = Math.round(positions[3 * i + 2] * stride);
    // Keep unrelated materials and UV islands separate when they share a seam in space.
    const key = (((patches[i] * 256 + bones[i * 4]) * 512 + x) * 512 + y) * 512 + z;
    const first = seen.get(key);
    if (first === undefined) seen.set(key, i);
    remap[i] = first ?? i;
  }
  const result = new Uint32Array(index.length);
  let count = 0;
  for (let i = 0; i < index.length; i += 3) {
    const a = remap[index[i]], b = remap[index[i + 1]], c = remap[index[i + 2]];
    if (a !== b && a !== c && b !== c) { result[count++] = a; result[count++] = b; result[count++] = c; }
  }
  return result.slice(0, count);
}

export async function fitProfile(avatar: EquippedCharacter, moves: Moves, small: boolean): Promise<BodyFile> {
  avatar.teleport(0, 0, 0, 0);
  avatar.presentPose(new moves.module.Pose().identity(), null, 0);
  avatar.object.updateMatrixWorld(true);
  const parts = piecesOf(avatar.object), count = parts.reduce((n, p) => n + p.end - p.start, 0);
  if (!count || count > 900_000 || parts.length > 256) throw new Error("unsupported_profile_mesh");
  const rig = new ProfileRig(avatar, moves.module);
  const tips = avatar.level === 5 ? new GloveTips(rig.bones) : null;
  const atlas = new Atlas(parts.map((p) => p.material), avatar.level, small);
  const pictures = atlas.pictures();
  void pictures.catch(() => undefined); // Geometry work may yield while the browser encodes the atlas.
  const total = parts.reduce((n, p) => n + Math.min(p.end - p.start, p.mesh.geometry.attributes.position.count), 0);
  const index = new Uint32Array(count), positions = new Float32Array(total * 3), normals = new Int8Array(total * 4);
  const patches = new Uint16Array(total), coords = new Uint16Array(total * 2), colors = new Uint8Array(total * 4), joints = new Uint8Array(total * 4), weights = new Uint8Array(total * 4);
  const at = new THREE.Vector3(), normal = new THREE.Vector3(), point = new THREE.Vector3(), dir = new THREE.Vector3();
  const temp = new THREE.Vector3(), uv = new THREE.Vector2();
  let vertex = 0, written = 0, slice = performance.now();

  for (const [piece, { mesh, material, start, end }] of parts.entries()) {
    const g = mesh.geometry, a = g.attributes, links = influences(mesh, rig), area = atlas.colorOf(material);
    const bone = a.skinIndex, pull = a.skinWeight;
    const remap = new Int32Array(a.position.count).fill(-1);
    const tint = material.color ?? new THREE.Color(1, 1, 1), color = material.vertexColors && a.color;
    area.map?.updateMatrix();
    for (let n = start; n < end; n++) {
      if ((n & 2047) === 0 && performance.now() - slice > 4) { await pause(); slice = performance.now(); }
      const i = g.index ? g.index.getX(n) : n;
      if (remap[i] >= 0) { index[written++] = remap[i]; continue; }
      const v = vertex++;
      index[written++] = remap[i] = v;
      at.fromBufferAttribute(a.position, i);
      if (a.normal) normal.fromBufferAttribute(a.normal, i); else normal.set(0, 1, 0);
      point.setScalar(0); dir.setScalar(0);
      let remaining = 255, largest = 0;
      for (let k = 0; k < (pull ? 4 : 1); k++) {
        const w = pull ? pull.getComponent(i, k) : 1;
        if (w <= 0) continue;
        const link = links[bone ? bone.getComponent(i, k) : 0];
        point.addScaledVector(temp.copy(at).applyMatrix4(link.point), w);
        dir.addScaledVector(temp.copy(normal).applyMatrix3(link.normal), w);
        const slot = v * 4 + k;
        joints[slot] = link.index;
        remaining -= weights[slot] = byte(w);
        if (weights[slot] > weights[4 * v + largest]) largest = k;
      }
      // Any rounding error left here becomes an offset in world space as the maker walks away.
      weights[4 * v + largest] += remaining;
      tips?.add(joints, 4 * v + largest);
      point.multiplyScalar(rig.scale).toArray(positions, v * 3);
      dir.normalize();
      normals[4 * v] = Math.round(dir.x * 127); normals[4 * v + 1] = Math.round(dir.y * 127); normals[4 * v + 2] = Math.round(dir.z * 127);
      if (area.map && a.uv) area.map.transformUv(uv.set(a.uv.getX(i), a.uv.getY(i)));
      else uv.set(0.5, 0.5);
      patches[v] = (piece << 6) | (Math.min(7, Math.max(0, uv.x * 8)) << 3) | Math.min(7, Math.max(0, uv.y * 8));
      coords[2 * v] = Math.round(65535 * (area.x + area.w * uv.x));
      coords[2 * v + 1] = Math.round(65535 * (area.y + area.h * uv.y));
      colors[4 * v] = byte(Math.sqrt(tint.r * (color ? color.getX(i) : 1)));
      colors[4 * v + 1] = byte(Math.sqrt(tint.g * (color ? color.getY(i) : 1)));
      colors[4 * v + 2] = byte(Math.sqrt(tint.b * (color ? color.getZ(i) : 1)));
      colors[4 * v + 3] = 255;
    }
  }
  tips?.fit(joints, weights, positions);
  const body: FileMesh = {
    name: "body", group: 0, index, attributes: {
      POSITION: attribute(positions.subarray(0, vertex * 3), 3, false), NORMAL: attribute(normals.subarray(0, vertex * 4), 4),
      TEXCOORD_0: attribute(coords.subarray(0, vertex * 2), 2), COLOR_0: attribute(colors.subarray(0, vertex * 4), 4),
      JOINTS_0: attribute(joints.subarray(0, vertex * 4), 4, false), WEIGHTS_0: attribute(weights.subarray(0, vertex * 4), 4),
    },
  };
  const far = await distant(index, positions.subarray(0, vertex * 3), joints, patches, small ? 34 : 46);
  return {
    level: avatar.level, extras: rig.extras, meshes: [body, { ...body, name: "body.far", index: far }],
    bones: rig.bones, joints: rig.bones.map((_, i) => i), pictures: await pictures,
  };
}
