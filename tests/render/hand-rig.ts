/**
 * One's own hands in the Real look with the map of their shadows, without a graphics card. The game's own layer poses arms and items, the shaders
 * of the map and of what reads it run as they are, and only the filling of triangles is done here. Beside it stands the truth: a ray to the sun.
 */
import * as THREE from "three/webgpu";
import type { ActorView, FrameView } from "../../src/contract";
import { ActorLayer } from "../../src/actors/draw/layer";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { profileFor } from "../../src/render/core/quality";
import { HandShadow } from "../../src/render/styles/real/hand-shadow";
import { objectMaterial } from "../../src/render/styles/real/objects";
import { Fn, instanceIndex, storage, textureLoad, vec4, type N } from "../../src/render/styles/real/tsl";
import type { QualityProfile, RenderContext } from "../../src/render/types";
import { someone } from "../actors/people-kit";
import { view } from "../actors/stage-kit";
import { Stages } from "./stage-run";
import { CpuCompute } from "./wgsl-run";

type Uniforms = Record<"right" | "down" | "away" | "start", { value: THREE.Vector3 }> & Record<"points" | "texel" | "deep", { value: number }>;
/** Corners of a drawn mesh in the map: across and down in points, depth in metres. */
export interface Cast { name: string; at: Float32Array; index: ArrayLike<number>; from: number; to: number }
/** Places that a camera sees: where, how the triangle lies, and what the smooth shape says. All in the axes of the eye. */
export interface Seen { count: number; place: Float32Array; facet: Float32Array; wide: number; tall: number; /** Which place each pixel shows, or -1. */ at: Int32Array; mesh: Uint8Array; /** The triangle of each place, and its shares of the first two corners. */ on: Float64Array }

export function handShadow(quality: QualityProfile = profileFor("high", false), light: { x: number } = { x: 1 }) {
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 200), drawn: THREE.Mesh[][] = [], calls: string[] = [], compiled: THREE.Object3D[] = [];
  const renderer = { coordinateSystem: THREE.WebGPUCoordinateSystem, autoClear: false, setRenderTarget: () => { calls.push("target"); }, clear: () => { calls.push("clear"); }, render: (scene: THREE.Scene) => { calls.push("render"); drawn.push(scene.children.filter((o) => o.visible) as THREE.Mesh[]); } };
  const context = { renderer, camera, quality, compile: async (objects: THREE.Object3D[]) => { compiled.push(...objects); }, lightAt: () => new THREE.Vector4(light.x, 0, 0, 0) } as unknown as RenderContext;
  return { hands: new HandShadow(context), camera, drawn, calls, compiled };
}

/** The corners of a shape as a card hands them to a vertex shader: packed whole numbers have become 0 to 1. */
export const cornersFor = (s: Stages, g: THREE.BufferGeometry): Record<string, Float32Array> => Object.fromEntries(s.vertex.inputs.map(({ name, size }) => { const a = g.getAttribute(name), out = new Float32Array(a.count * size); for (let i = 0; i < a.count; i++) for (let k = 0; k < size; k++) out[i * size + k] = a.getComponent(i, k); return [name, out]; }));

export class HandRig {
  readonly root = new THREE.Group(); readonly nodes = new FrameUniforms().nodes; readonly layer = new ActorLayer({ localId: 5, worker: false });
  readonly kit = handShadow(); readonly sun = new THREE.Vector3(); private time = 1; private readonly cpu = new CpuCompute(); private readonly stages = new Map<THREE.Material, Stages>();
  async open(): Promise<this> {
    this.layer.attach({ id: "real", objectMaterial: (look) => objectMaterial(look, this.nodes as never), hands: this.kit.hands }, this.root, { nodes: this.nodes as never, lightAt: (_x, _y, _z, out) => out ?? new THREE.Vector4(1, 0, 0, 0), quality: { tier: "high", mobile: false, viewDistance: 96, shadowDistance: 36 } });
    await this.layer.people.ready("real"); return this;
  }
  get map(): Uniforms { return this.kit.hands as unknown as Uniforms; }

  /** Goes on to the next frame. `sun` points to the light, in the world. */
  frame(held: string | null, sun: readonly [number, number, number], more: Partial<ActorView> = {}, eye: Partial<FrameView["camera"]> = {}, all: Partial<FrameView> = {}): number {
    const f = view((this.time += 1 / 60), [someone("idle", { held, ...more })], { held, camera: { x: 0, y: 1.62, z: 0, yaw: 0, pitch: 0, fov: 70, ...eye }, ...all }), c = this.kit.camera;
    c.position.set(f.camera.x, f.camera.y, f.camera.z); c.rotation.set(f.camera.pitch, f.camera.yaw, 0, "YXZ"); c.updateMatrixWorld();
    this.layer.update("real", f); return this.kit.hands.update(this.sun.set(...sun).normalize(), 1, f);
  }
  /** Frames until a new item is built, uploaded and in the map. */
  async show(held: string | null, sun: readonly [number, number, number], more: Partial<ActorView> = {}, eye: Partial<FrameView["camera"]> = {}): Promise<void> {
    const things = 1 + (held ? 1 : 0) + (more.offhand ? 1 : 0);
    for (let i = 0; i < 400; i++) { if (this.frame(held, sun, more, eye) === things) { for (let k = 0; k < 60; k++) this.frame(held, sun, more, eye); return; } await new Promise((r) => setTimeout(r, 5)); }
    throw new Error(`${held} never came into the map`);
  }

  /**
   * Plain shapes before the eye instead of hands. They and the sun are given in its axes. It stands turned in the world, so that far out their corners and the
   * matrix lose digits as they do in the game.
   */
  put(shapes: readonly THREE.BufferGeometry[], sun: readonly [number, number, number], eye: readonly [number, number, number] = [0, 0, 0]): Cast[] {
    const c = this.kit.camera; this.root.clear(); c.position.set(...eye); c.rotation.set(0.2, 0.7, 0, "YXZ"); c.updateMatrixWorld();
    for (const shape of shapes) {
      const g = new THREE.InstancedBufferGeometry().copy(shape.clone().applyMatrix4(c.matrixWorld) as THREE.InstancedBufferGeometry), mesh = new THREE.Mesh(g, new THREE.NodeMaterial()); g.instanceCount = 1; g.computeBoundingBox(); this.root.add(mesh);
      const { min, max } = g.boundingBox!, corners = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z]); this.kit.hands.cast(mesh, (each) => { each(corners, 0); return true; });
    }
    const f = { camera: { x: eye[0], y: eye[1], z: eye[2] } } as FrameView; this.sun.set(...sun).transformDirection(c.matrixWorld); this.kit.hands.update(this.sun, 1, f); this.kit.hands.update(this.sun, 1, f); return this.casts();
  }

  /** What the vertex shader of the map makes of the meshes that were drawn last. */
  casts(): Cast[] {
    const { points, texel, deep } = this.map, size = points.value;
    return this.kit.drawn.at(-1)!.map((mesh) => {
      const m = mesh.material as THREE.Material, g = mesh.geometry as THREE.InstancedBufferGeometry, count = g.getAttribute("position").count; let s = this.stages.get(m); if (!s) this.stages.set(m, (s = new Stages(m, g, this.kit.hands.camera as never)));
      const { clip } = s.vertex.run(cornersFor(s, g), count), at = new Float32Array(count * 3), index = g.getIndex()!.array, { start, count: most } = g.drawRange;
      for (let i = 0; i < count; i++) { at[i * 3] = (clip[i * 4] * 0.5 + 0.5) * size * texel.value; at[i * 3 + 1] = (0.5 - clip[i * 4 + 1] * 0.5) * size * texel.value; at[i * 3 + 2] = clip[i * 4 + 2] * deep.value; }
      return { name: mesh.name, at, index, from: start, to: Math.min(index.length, start + most) };
    });
  }
  /** Fills the map as a card does, in sixteen bits. */
  fill(casts: readonly Cast[]): Float32Array {
    const { points, texel, deep } = this.map, size = points.value, map = new Float32Array(size * size).fill(1);
    for (const c of casts) for (let t = c.from; t < c.to; t += 3) {
      const [a, b, d] = [0, 1, 2].map((k) => { const i = c.index[t + k] * 3; return [c.at[i] / texel.value, c.at[i + 1] / texel.value, c.at[i + 2] / deep.value]; }), area = (b[0] - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (b[1] - a[1]); if (Math.abs(area) < 1e-12) continue;
      const lo = (k: number): number => Math.max(0, Math.ceil(Math.min(a[k], b[k], d[k]) - 0.5)), hi = (k: number): number => Math.min(size - 1, Math.floor(Math.max(a[k], b[k], d[k]) - 0.5));
      for (let y = lo(1); y <= hi(1); y++) for (let x = lo(0); x <= hi(0); x++) {
        const u = ((x + 0.5 - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (y + 0.5 - a[1])) / area, v = ((b[0] - a[0]) * (y + 0.5 - a[1]) - (x + 0.5 - a[0]) * (b[1] - a[1])) / area; if (u < 0 || v < 0 || u + v > 1) continue;
        // What lies before or behind the map is cut off, and throws nothing.
        const deep = a[2] + u * (b[2] - a[2]) + v * (d[2] - a[2]), z = Math.round(deep * 65535) / 65535, i = y * size + x; if (deep >= 0 && deep <= 1 && z < map[i]) map[i] = z;
      }
    }
    return map;
  }
  /** From the map back to the axes of the eye. */
  back(x: number, y: number, z: number): THREE.Vector3 { const { right, down, away, start } = this.map; return start.value.clone().addScaledVector(right.value, x).addScaledVector(down.value, y).addScaledVector(away.value, z); }

  /** What the player sees of the hands, `every` so many pixels of a picture of 1600 by 900. */
  look(casts: readonly Cast[], every = 4): Seen {
    const wide = 1600 / every, tall = 900 / every, f = tall / 2 / Math.tan((35 * Math.PI) / 180), near = new Float32Array(wide * tall).fill(Infinity), at = new Int32Array(wide * tall).fill(-1), found: { place: THREE.Vector3; facet: THREE.Vector3; mesh: number; on: number[] }[] = [];
    casts.forEach((c, mesh) => {
      const p = Array.from({ length: c.at.length / 3 }, (_, i) => this.back(c.at[i * 3], c.at[i * 3 + 1], c.at[i * 3 + 2]));
      for (let t = c.from; t < c.to; t += 3) {
        const v = [p[c.index[t]], p[c.index[t + 1]], p[c.index[t + 2]]]; if (v.some((q) => q.z > -0.05)) continue;
        const x = v.map((q) => wide / 2 - (q.x / q.z) * f), y = v.map((q) => tall / 2 + (q.y / q.z) * f), area = (x[1] - x[0]) * (y[2] - y[0]) - (y[1] - y[0]) * (x[2] - x[0]); if (Math.abs(area) < 1e-9) continue;
        const facet = v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])); if (facet.lengthSq() < 1e-24) continue; facet.normalize();
        for (let py = Math.max(0, Math.ceil(Math.min(...y) - 0.5)); py <= Math.min(tall - 1, Math.max(...y) - 0.5); py++) for (let px = Math.max(0, Math.ceil(Math.min(...x) - 0.5)); px <= Math.min(wide - 1, Math.max(...x) - 0.5); px++) {
          const X = px + 0.5, Y = py + 0.5, a = ((x[1] - X) * (y[2] - Y) - (y[1] - Y) * (x[2] - X)) / area, b = ((x[2] - X) * (y[0] - Y) - (y[2] - Y) * (x[0] - X)) / area, g = 1 - a - b; if (a < 0 || b < 0 || g < 0) continue;
          const deep = -1 / (a / v[0].z + b / v[1].z + g / v[2].z), o = py * wide + px; if (deep >= near[o]) continue;
          near[o] = deep; at[o] = found.length; found.push({ place: v[0].clone().multiplyScalar(-a / v[0].z).addScaledVector(v[1], -b / v[1].z).addScaledVector(v[2], -g / v[2].z).multiplyScalar(deep), facet, mesh, on: [t, (-a / v[0].z) * deep, (-b / v[1].z) * deep] });
        }
      }
    });
    // Only what is not covered by something nearer.
    const place: number[] = [], facet: number[] = [], mesh: number[] = [], on: number[] = []; for (let o = 0; o < at.length; o++) if (at[o] >= 0) { const s = found[at[o]]; at[o] = mesh.length; place.push(...s.place, 0); facet.push(...s.facet, 0); mesh.push(s.mesh); on.push(...s.on); }
    return { count: mesh.length, place: Float32Array.from(place), facet: Float32Array.from(facet), wide, tall, at, mesh: Uint8Array.from(mesh), on: Float64Array.from(on) };
  }
  /** The same places on the same skin, after it has moved. */
  follow(casts: readonly Cast[], s: Seen): Seen {
    const place = new Float32Array(s.count * 4), facet = new Float32Array(s.count * 4);
    for (let i = 0; i < s.count; i++) {
      const c = casts[s.mesh[i]], [t, a, b] = s.on.subarray(i * 3, i * 3 + 3), v = [0, 1, 2].map((k) => { const o = c.index[t + k] * 3; return this.back(c.at[o], c.at[o + 1], c.at[o + 2]); });
      v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])).normalize().toArray(facet, i * 4); v[0].multiplyScalar(a).addScaledVector(v[1], b).addScaledVector(v[2], 1 - a - b).toArray(place, i * 4);
    }
    return { ...s, place, facet };
  }

  /** The shader's own answer at these places: light that gets there, light from behind that is lost, for each two numbers. */
  share(map: Float32Array, s: Pick<Seen, "count" | "place" | "facet">): Float32Array {
    const size = this.map.points.value, picture = new THREE.DataTexture(map, size, size, THREE.RedFormat, THREE.FloatType), n = Math.ceil(s.count / 64) * 64, room = (from: Float32Array): Float32Array => { const out = new Float32Array(n * 4); out.set(from.subarray(0, s.count * 4)); return out; }, out = new Float32Array(n * 4);
    const place = storage(new THREE.StorageBufferAttribute(room(s.place), 4), "vec4", n).toReadOnly(), facet = storage(new THREE.StorageBufferAttribute(room(s.facet), 4), "vec4", n).toReadOnly(), write = storage(new THREE.StorageBufferAttribute(out, 4), "vec4", n);
    for (let i = s.count; i < n; i++) { (place.value.array as Float32Array)[i * 4 + 2] = -1; (facet.value.array as Float32Array)[i * 4 + 2] = 1; }
    const node = (Fn(() => { const at = place.element(instanceIndex).xyz.toVar(), way = facet.element(instanceIndex).xyz.toVar(); write.element(instanceIndex).assign(vec4(this.kit.hands.share(at, way, undefined, (p: N) => textureLoad(picture, p).x), 0, 0)); }) as unknown as () => { compute(n: number): THREE.ComputeNode })().compute(n);
    this.cpu.compute(node); return Float32Array.from({ length: s.count * 2 }, (_, i) => out[(i >> 1) * 4 + (i & 1)]);
  }

  /**
   * Metres of the nearest thing that a ray to the sun meets, for rays that leave `aside` metres beside each place, in the plane of its facet. 0: none. What is nearer
   * than `least` does not count.
   */
  truth(casts: readonly Cast[], s: Pick<Seen, "count" | "place" | "facet">, asides: readonly (readonly [number, number])[], least = 0.0003): Float32Array {
    const { right, down, away, start, points, texel } = this.map, side = points.value * texel.value, cells = 160, one = side / cells, grid = Array.from({ length: cells * cells }, (): number[] => []), tris: number[][] = [], q = new THREE.Vector3(), n = new THREE.Vector3();
    for (const c of casts) for (let t = c.from; t < c.to; t += 3) {
      const v = [0, 1, 2].flatMap((k) => { const i = c.index[t + k] * 3; return [c.at[i], c.at[i + 1], c.at[i + 2]]; }), cell = (x: number): number => Math.min(cells - 1, Math.max(0, Math.floor(x / one)));
      for (let y = cell(Math.min(v[1], v[4], v[7])); y <= cell(Math.max(v[1], v[4], v[7])); y++) for (let x = cell(Math.min(v[0], v[3], v[6])); x <= cell(Math.max(v[0], v[3], v[6])); x++) grid[y * cells + x].push(tris.length);
      tris.push(v);
    }
    const out = new Float32Array(s.count * asides.length);
    for (let i = 0; i < s.count; i++) {
      q.fromArray(s.place, i * 4).sub(start.value); n.fromArray(s.facet, i * 4); if (n.dot(away.value) > 0) n.negate();
      const X = q.dot(right.value), Y = q.dot(down.value), Z = q.dot(away.value), lit = Math.max(0.05, -n.dot(away.value)), nx = n.dot(right.value) / lit, ny = n.dot(down.value) / lit;
      asides.forEach(([dx, dy], k) => {
        const x = X + dx, y = Y + dy, z = Z + nx * dx + ny * dy; let best = 0; const cx = Math.floor(x / one), cy = Math.floor(y / one); if (cx < 0 || cy < 0 || cx >= cells || cy >= cells) return;
        for (const t of grid[cy * cells + cx]) {
          const [ax, ay, az, bx, by, bz, ex, ey, ez] = tris[t], area = (bx - ax) * (ey - ay) - (ex - ax) * (by - ay); if (Math.abs(area) < 1e-16) continue;
          const u = ((x - ax) * (ey - ay) - (ex - ax) * (y - ay)) / area, v = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / area; if (u < 0 || v < 0 || u + v > 1) continue;
          const gap = z - (az + u * (bz - az) + v * (ez - az)); if (gap > least && (!best || gap < best)) best = gap;
        }
        out[i * asides.length + k] = best;
      });
    }
    return out;
  }
  /** The picture in letters, for whoever wants to see what a number means: dark to light, blank where there is no hand. */
  letters(s: Seen, value: (i: number) => number, box: readonly [number, number, number, number] = [0, 0, 1, 1], step = 1): string {
    const ramp = ".:-=+*#%@", rows: string[] = []; for (let y = Math.floor(box[1] * s.tall); y < box[3] * s.tall; y += step * 2) { let row = ""; for (let x = Math.floor(box[0] * s.wide); x < box[2] * s.wide; x += step) { const i = s.at[y * s.wide + x]; row += i < 0 ? " " : ramp[Math.min(ramp.length - 1, Math.max(0, Math.floor(value(i) * ramp.length)))]; } rows.push(row.trimEnd()); } return rows.join("\n");
  }
  close(): void { this.layer.dispose(); this.kit.hands.dispose(); }
}
