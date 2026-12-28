/** One instanced draw for the red leather bands and brass tags of nearby tame wolves. */
import * as THREE from "three/webgpu";
import { attribute, varying } from "three/tsl";
import type { StyleId } from "../../contract";
import { WOLF_NECK } from "../beasts";
import { eulerQ, mulQ, rotQ, type Pose } from "../rig/pose";
import type { V3 } from "../sculpt/prims";
import { onJoint } from "./fetch";
import type { MaterialFactory } from "./materials";
import type { Placed } from "./stage";

const CAPACITY = 24;
const tilt = (pixel: boolean) => pixel ? Math.PI / 2 : Math.atan2(0.78, 0.62);
const turn = [eulerQ(tilt(false), 0, 0), eulerQ(tilt(true), 0, 0)];
const tan = "#ffbc46", gold = "#f5ac32", brass = "#bb6516", berry = "#c51618", edge = "#711717";

/** The neck runs along +Y here. The charm hangs down the chest, independently of the band's tilt. */
export function collarGeometry(style: StyleId): THREE.BufferGeometry {
  const pixel = style === "pixel", voxel = style === "voxel";
  const points: number[] = [], colors: number[] = [], indices: number[] = [];
  const paint = new THREE.Color();
  function quad(color: string, a: V3, b: V3, c: V3, d: V3): void {
    const i = points.length / 3;
    paint.set(color);
    for (const v of [a, b, c, d]) { points.push(...v); colors.push(paint.r, paint.g, paint.b); }
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  function box(color: string, center: V3, dims: V3, pitch = 0, roll = 0): void {
    const spin = mulQ(eulerQ(pitch, 0, 0), eulerQ(0, 0, roll));
    const v = (x: number, y: number, z: number): V3 => {
      const p = rotQ(spin, [dims[0] * x / 2, dims[1] * y / 2, dims[2] * z / 2]);
      return [center[0] + p[0], center[1] + p[1], center[2] + p[2]];
    };
    const a = v(-1, -1, 1), b = v(1, -1, 1), c = v(1, 1, 1), d = v(-1, 1, 1);
    const e = v(-1, -1, -1), f = v(1, -1, -1), g = v(1, 1, -1), h = v(-1, 1, -1);
    quad(color, a, b, c, d); quad(color, f, e, h, g); quad(color, d, c, g, h);
    quad(color, e, f, b, a); quad(color, b, f, g, c); quad(color, e, a, d, h);
  }
  const rx = pixel ? 0.269 : 0.189, rz = pixel ? 0.224 : 0.219;
  if (pixel) {
    box(berry, [0, 0, 0], [rx * 2, 0.087, rz * 2]);
    box(edge, [0, -0.033, 0], [rx * 2 + 0.004, 0.022, rz * 2 + 0.005]);
  } else if (voxel) {
    // Two rows of actual little cubes follow the stepped outline of the neck.
    const d = 0.032;
    for (let x = -6; x <= 6; x++) for (let z = -7; z <= 7; z++) {
      const r = (x * d / rx) ** 2 + (z * d / rz) ** 2;
      if (r < 0.74 || r > 1.12) continue;
      box((x + z) % 3 ? berry : "#ef3124", [d * x, 0.015, d * z], [d, d, d]);
      box((x - z) % 4 ? "#a41116" : "#be2117", [d * x, -0.017, d * z], [d, d, d]);
    }
  } else {
    // Cross section from the inner rim to the red band and back, with both edges turned in.
    const section: [number, number, string][] = [[-0.041, -0.035, edge], [-0.041, -0.006, edge], [-0.032, 0, berry],
      [0.027, 0, "#fb492d"], [0.038, -0.006, edge], [0.038, -0.035, edge]];
    const segments = style === "real" ? 32 : 16;
    function ring(i: number, [y, r]: typeof section[number]): V3 {
      const t = i * Math.PI * 2 / segments;
      return [Math.sin(t) * (rx + r), y, Math.cos(t) * (rz + r)];
    }
    for (let i = 0; i < segments; i++) for (let j = 0; j < section.length; j++) {
      const a = section[j], b = section[(j + 1) % section.length];
      quad(a[2], ring(i, a), ring(i + 1, a), ring(i + 1, b), ring(i, b));
    }
    for (const side of [-1, 1]) for (const t of [0.49, 1.12, 1.8, 2.48]) {
      box(gold, [side * rx * Math.sin(t), 0, rz * Math.cos(t)], [0.021, 0.02, 0.021]);
    }
  }
  // The tag sits just in front of the ruff.
  const angle = -tilt(pixel), roll = pixel || voxel ? 0 : Math.PI / 4;
  const front = (y: number, z: number): V3 => {
    const v = rotQ(eulerQ(angle, 0, 0), [0, y, z]);
    return [0, v[1], rz + v[2]];
  };
  box(brass, front(-0.017, 0.012), [0.036, 0.082, 0.034], angle);
  box(brass, front(-0.075, 0.028), [0.092, 0.092, 0.028], angle, roll);
  box(tan, front(-0.072, 0.043), [0.084, 0.084, 0.012], angle, roll);
  box("#10c5cb", front(-0.072, 0.054), [0.048, 0.048, 0.014], angle, roll);
  return new THREE.BufferGeometry()
    .setAttribute("position", new THREE.Float32BufferAttribute(points, 3))
    .setAttribute("color", new THREE.Float32BufferAttribute(colors, 3)).setIndex(indices);
}

function make(style: StyleId, root: THREE.Object3D, factory: MaterialFactory) {
  const glow = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4).setUsage(THREE.StreamDrawUsage);
  const geometry = collarGeometry(style).setAttribute("collarLight", glow);
  geometry.computeVertexNormals();
  const material = factory.objectMaterial({ key: "wolf-collar", vertexColors: true, rough: 0.61, lightNode: varying(attribute("collarLight", "vec4")) });
  const mesh = new THREE.InstancedMesh(geometry, material, CAPACITY);
  mesh.name = "wolf-collars"; mesh.frustumCulled = false; mesh.instanceMatrix.setUsage(THREE.StreamDrawUsage);
  root.add(mesh);
  return { mesh, glow };
}

export class Collars {
  private readonly batches = new Map<StyleId, { root: THREE.Object3D; factory: MaterialFactory; batch?: ReturnType<typeof make> }>();
  private readonly wolves: { pose: Pose; at: Placed; light: THREE.Vector4 }[] = [];
  private readonly transform = new THREE.Object3D();
  attach(style: StyleId, root: THREE.Object3D, factory: MaterialFactory): void { this.batches.set(style, { root, factory }); }
  detach(style: StyleId): void {
    const mesh = this.batches.get(style)?.batch?.mesh;
    if (mesh) { mesh.removeFromParent(); mesh.geometry.dispose(); mesh.material.dispose(); mesh.dispose(); }
    this.batches.delete(style);
  }
  begin(): void { this.wolves.length = 0; }
  add(pose: Pose, at: Placed, light: THREE.Vector4): boolean {
    if (this.wolves.length >= CAPACITY) return false;
    this.wolves.push({ pose, at, light: light.clone() });
    return true;
  }
  show(style: StyleId): void {
    const slot = this.batches.get(style);
    if (!slot || (!slot.batch && !this.wolves.length)) return;
    const { mesh, glow } = slot.batch ??= make(style, slot.root, slot.factory);
    mesh.count = this.wolves.length; mesh.visible = mesh.count > 0;
    if (!mesh.visible) return;
    const t = this.transform, pixel = style === "pixel";
    for (const [i, { pose, at, light }] of this.wolves.entries()) {
      const neck = onJoint(pixel ? WOLF_NECK.pixel : WOLF_NECK.sculpt, pose, at);
      t.position.set(...neck.place); t.scale.setScalar(neck.zoom);
      t.quaternion.set(...mulQ(neck.spin, turn[Number(pixel)]));
      t.updateMatrix(); mesh.setMatrixAt(i, t.matrix);
      glow.setXYZW(i, light.x, light.y, light.z, light.w);
    }
    mesh.instanceMatrix.needsUpdate = glow.needsUpdate = true;
  }
}
