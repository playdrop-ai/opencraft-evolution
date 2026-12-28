/** One small dynamic mesh for the lines, floats and wakes of everyone fishing nearby. */
import * as THREE from "three/webgpu";
import { TICK_HZ, type ActorView, type FrameView, type StyleId } from "../../contract";
import { biting, CAST_TIME } from "../../sim/tuning";
import { ROD_TIP } from "../items/tools";
import { rotQ } from "../rig/pose";
import type { MaterialFactory } from "./materials";
import type { Placed } from "./stage";

const MAX_LINES = 8, STEPS = 14, SIDES = 12, TAU = Math.PI * 2;
const thread = new THREE.Color("#e0d3ac"), red = new THREE.Color("#f83b19"), white = new THREE.Color("#fff5cd");
const stem = new THREE.Color("#4f251a"), water = new THREE.Color("#b8f7ff");
const pixelTip = [0, 0.717, 0] as const;
type Tip = { grip: Placed; boxy: boolean | null };
type Point = [number, number, number];

/** Two triangles per length of thread, five float bands and two rings. Allocated only while a rod is in use. */
class Lines {
  private readonly geometry = new THREE.BufferGeometry();
  private readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  private readonly count = 6 * MAX_LINES * (STEPS + SIDES * 7);
  private readonly positions = new THREE.BufferAttribute(new Float32Array(this.count * 3), 3).setUsage(THREE.StreamDrawUsage);
  private readonly colors = new THREE.BufferAttribute(new Float32Array(this.count * 3), 3).setUsage(THREE.StreamDrawUsage);
  private readonly normals = new THREE.BufferAttribute(new Float32Array(this.count * 3), 3).setUsage(THREE.StreamDrawUsage);
  private at = 0;
  constructor(root: THREE.Object3D, factory: MaterialFactory) {
    // Real writes three lighting buffers before mist exists. Participate in the same solid pass as the rod.
    const material = factory.objectMaterial({ key: "angling", vertexColors: true, glow: 0.29, rough: 0.55, doubleSided: true });
    this.mesh = new THREE.Mesh(this.geometry, material);
    this.geometry.setAttribute("normal", this.normals);
    this.geometry.setAttribute("position", this.positions);
    this.geometry.setAttribute("color", this.colors);
    this.mesh.name = "angling"; this.mesh.frustumCulled = false;
    root.add(this.mesh);
  }
  begin(): void { this.at = 0; }
  end(): void {
    this.mesh.visible = this.at > 0;
    if (!this.at) return;
    this.geometry.setDrawRange(0, this.at);
    for (const a of [this.positions, this.colors, this.normals]) {
      a.clearUpdateRanges(); a.addUpdateRange(0, this.at * 3); a.needsUpdate = true;
    }
  }
  dispose(): void { this.mesh.removeFromParent(); this.geometry.dispose(); this.mesh.material.dispose(); }

  private quad(a: Point, b: Point, c: Point, d: Point, ink: THREE.Color, light: number): void {
    const r = ink.r * light, g = ink.g * light, blue = ink.b * light;
    const u = b[0] - a[0], v = b[1] - a[1], w = b[2] - a[2];
    const x = d[0] - a[0], y = d[1] - a[1], z = d[2] - a[2];
    const nx = v * z - w * y, ny = w * x - u * z, nz = u * y - v * x, size = Math.hypot(nx, ny, nz);
    if (size < 1e-10) return;
    for (const p of [a, b, c, c, d, a]) {
      this.normals.setXYZ(this.at, nx / size, ny / size, nz / size);
      this.positions.setXYZ(this.at, p[0], p[1], p[2]);
      this.colors.setXYZ(this.at++, r, g, blue);
    }
  }

  add(a: ActorView, grip: Placed, frame: FrameView, style: StyleId): void {
    const f = a.fishing!, cam = frame.camera;
    const top = rotQ(grip.spin, style === "pixel" ? pixelTip : ROD_TIP);
    const sx = grip.place[0] + top[0] * grip.zoom, sy = grip.place[1] + top[1] * grip.zoom, sz = grip.place[2] + top[2] * grip.zoom;
    const flight = Math.min(1, f.age / CAST_TIME), pulse = f.age / TICK_HZ, dip = biting(f);
    const x = sx + flight * (f.x - sx), z = sz + flight * (f.z - sz);
    const y = sy + flight * (f.y - sy) + 3.6 * flight * (1 - flight);
    const lift = y + (dip ? -0.088 + Math.sin(22 * pulse) * 0.037 : 0.043 + 0.016 * Math.sin(5 * pulse));
    const light = 0.4 + frame.daylight * 0.68;
    // Face the ribbon toward the viewer. Leave a little slack between the cane and the bobber.
    const dx = x - sx, dy = lift + 0.15 - sy, dz = z - sz, vx = cam.x - sx, vy = cam.y - sy, vz = cam.z - sz;
    const nx = dy * vz - dz * vy, ny = dz * vx - dx * vz, nz = dx * vy - dy * vx;
    const k = 1 / Math.max(1e-6, Math.hypot(nx, ny, nz));
    const sag = Math.min(0.19, Math.hypot(dx, dz) * (dip ? 0.003 : 0.012));
    let left: Point = [sx, sy, sz], right = left;
    for (let i = 0; i <= STEPS; i++) {
      const t = i / STEPS, cx = sx + dx * t, cy = sy + dy * t - sag * 4 * t * (1 - t), cz = sz + dz * t;
      const width = Math.max(0.00048, 0.00091 * Math.hypot(cx - cam.x, cy - cam.y, cz - cam.z)) * k;
      const l: Point = [cx + nx * width, cy + ny * width, cz + nz * width];
      const r: Point = [cx - nx * width, cy - ny * width, cz - nz * width];
      if (i) this.quad(left, l, r, right, thread, light);
      left = l; right = r;
    }
    const sides = style === "pixel" ? 4 : style === "voxel" ? 6 : SIDES;
    const band = (n: number, y0: number, y1: number, r0: number, r1: number, color: THREE.Color) => {
      const point = (angle: number, h: number, radius: number): Point => [x + Math.cos(angle) * radius, h, z + Math.sin(angle) * radius];
      for (let j = 0; j < n; j++) {
        const u = j * TAU / n, v = (j + 1) * TAU / n;
        this.quad(point(u, y0, r0), point(v, y0, r0), point(v, y1, r1), point(u, y1, r1), color, color === water ? light : light * (0.77 + 0.23 * Math.cos(u + 1.3)));
      }
    };
    band(sides, lift - 0.086, lift - 0.036, 0.012, 0.067, stem);
    band(sides, lift - 0.036, lift + 0.016, 0.067, 0.076, white);
    band(sides, lift + 0.016, lift + 0.068, 0.076, 0.053, red);
    band(sides, lift + 0.068, lift + 0.083, 0.053, 0.014, red);
    band(sides, lift + 0.083, lift + 0.15, 0.014, 0.012, white);
    if (flight === 1) for (let i = 0; i < 2; i++) {
      const t = ((pulse - CAST_TIME / TICK_HZ) * (dip ? 1.65 : 0.53) + i * 0.5) % 1;
      const r = 0.075 + t * (dip ? 0.55 : 0.32);
      band(SIDES, y + 0.042, y + 0.042, r, r + (1 - t) * (dip ? 0.042 : 0.022), water);
    }
  }
}

export class Angling {
  private readonly grips = new Map<number, Tip[]>();
  private readonly roots = new Map<StyleId, { root: THREE.Object3D; factory: MaterialFactory }>();
  private readonly batches = new Map<StyleId, Lines>();
  attach(style: StyleId, root: THREE.Object3D, factory: MaterialFactory): void { this.roots.set(style, { root, factory }); }
  detach(style: StyleId): void { this.batches.get(style)?.dispose(); this.batches.delete(style); this.roots.delete(style); }
  begin(): void { this.grips.clear(); }
  tip(id: number, grip: Placed, boxy: boolean | null): void {
    const tips = this.grips.get(id) ?? [];
    tips.push({ grip, boxy }); this.grips.set(id, tips);
  }
  show(style: StyleId, frame: FrameView): void {
    let batch = this.batches.get(style);
    if (!batch && !this.grips.size) return;
    if (!batch) {
      const { root, factory } = this.roots.get(style)!;
      this.batches.set(style, batch = new Lines(root, factory));
    }
    batch.begin();
    let count = 0;
    for (const actor of frame.actors) {
      if (!actor.fishing) continue;
      const tip = this.grips.get(actor.id)?.find((t) => t.boxy === null || t.boxy === (style === "pixel"));
      if (!tip) continue;
      batch.add(actor, tip.grip, frame, style);
      if (++count === MAX_LINES) break;
    }
    batch.end();
  }
}
