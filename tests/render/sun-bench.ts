/**
 * A sun map without a graphics card, for tests of Real's shadows: triangles are drawn into sixteen bits of depth as a card does it, and the
 * filter that reads them is the shader itself, run by `CpuCompute`.
 */
import * as THREE from "three/webgpu";
import { Fn, float, floor, fract, instanceIndex, ivec2, mix, step, storage, texture, textureLoad, uniform, vec2, vec4, type N } from "../../src/render/styles/real/tsl";
import { DEPTH, seat, shade, turnOf, type SunMap } from "../../src/render/styles/real/shadow-filter";
import { CpuCompute } from "./wgsl-run";

export type V3 = readonly [number, number, number];
export type Tri = readonly [V3, V3, V3];
/** A place on a surface and the way it looks. */
export interface Place { at: V3; face: V3 }
/** How a material shifts what it draws: whole steps of the depth, and shares of the slope from one point to the next. */
export interface Push { units: number; factor: number }

/** The twelve triangles of a box. */
export function box(a: V3, b: V3): Tri[] {
  const p = (i: number): V3 => [i & 1 ? b[0] : a[0], i & 2 ? b[1] : a[1], i & 4 ? b[2] : a[2]];
  return [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]].flatMap(([i, j, k, l]): Tri[] => [[p(i), p(j), p(k)], [p(i), p(k), p(l)]]);
}

export class Bench {
  readonly camera: THREE.OrthographicCamera;
  readonly matrix = new THREE.Matrix4();
  readonly data: Float32Array;
  private readonly picture: THREE.DataTexture;
  private readonly cpu = new CpuCompute();

  /** `halves`: the projection of WebGL, whose depth runs from -1 to 1. */
  constructor(readonly light: THREE.Vector3, middle: THREE.Vector3, readonly radius: number, readonly size: number, readonly halves = false) {
    const c = this.camera = new THREE.OrthographicCamera(-radius, radius, radius, -radius, 0, DEPTH); c.coordinateSystem = halves ? THREE.WebGLCoordinateSystem : THREE.WebGPUCoordinateSystem; c.updateProjectionMatrix();
    c.lookAt(-light.x, -light.y, -light.z); c.position.copy(middle).addScaledVector(light, DEPTH / 2); c.updateMatrixWorld();
    this.matrix.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    this.data = new Float32Array(size * size).fill(1); this.picture = new THREE.DataTexture(this.data, size, size, THREE.RedFormat, THREE.FloatType);
  }
  get texel(): number { return (this.radius * 2) / this.size; }

  /** Place in points of the map, and depth from 0 to 1. */
  at(p: V3): V3 { const v = new THREE.Vector3(...p).applyMatrix4(this.matrix); return [(v.x * 0.5 + 0.5) * this.size, (v.y * -0.5 + 0.5) * this.size, this.halves ? v.z * 0.5 + 0.5 : v.z]; }

  draw(tris: readonly Tri[], push: Push = { units: 0, factor: 0 }): this {
    const { size, data } = this; this.picture.needsUpdate = true;
    for (const t of tris) {
      const [a, b, c] = t.map((p) => this.at(p)), area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]); if (Math.abs(area) < 1e-9) continue;
      const zx = ((b[2] - a[2]) * (c[1] - a[1]) - (c[2] - a[2]) * (b[1] - a[1])) / area, zy = ((c[2] - a[2]) * (b[0] - a[0]) - (b[2] - a[2]) * (c[0] - a[0])) / area, off = push.units / 65536 + push.factor * Math.max(Math.abs(zx), Math.abs(zy));
      const from = (k: 0 | 1): number => Math.max(0, Math.floor(Math.min(a[k], b[k], c[k]))), to = (k: 0 | 1): number => Math.min(size - 1, Math.ceil(Math.max(a[k], b[k], c[k])));
      for (let y = from(1); y <= to(1); y++) for (let x = from(0); x <= to(0); x++) {
        const px = x + 0.5, py = y + 0.5, u = ((px - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (py - a[1])) / area, v = ((b[0] - a[0]) * (py - a[1]) - (px - a[0]) * (b[1] - a[1])) / area;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const z = Math.round(Math.min(1, Math.max(0, a[2] + zx * (px - a[0]) + zy * (py - a[1]) + off)) * 65535) / 65535, i = y * size + x; if (z < data[i]) data[i] = z;
      }
    }
    return this;
  }

  /**
   * Share of light at each place by the shader itself. `turns`: how many turns of the pattern are averaged, as steadying does it over some pictures. `plane`: 0 for leaves.
   */
  ask(places: readonly Place[], { taps = 16, least = 1.25, soft = true, turns = 8, plane = 1, play = undefined as number | undefined, thin = undefined as number | undefined } = {}): Float32Array {
    // Whole groups of 64 run, and what is too many would be written over the last place.
    const n = Math.ceil(places.length / 64) * 64, from = new Float32Array(n * 8), out = new Float32Array(n * 4);
    places.forEach(({ at, face }, i) => { from.set(at, i * 8); from.set(face, i * 8 + 4); });
    const read = storage(new THREE.StorageBufferAttribute(from, 4), "vec4", n * 2).toReadOnly(), write = storage(new THREE.StorageBufferAttribute(out, 4), "vec4", n), angle = uniform(0), extent = uniform(this.radius), points = uniform(this.size), texel = uniform(this.texel), matrix = uniform(this.matrix);
    const held = (at: N): N => textureLoad(texture(this.picture), ivec2(at)).x;
    const map: SunMap = {
      matrix, extent, points, texel, play, thin, held,
      // Four comparisons, weighed by how near they lie: what a comparing sampler does.
      lit: (at, depth) => { const p = at.mul(points).sub(0.5).toVar(), i = floor(p).toVar(), f = fract(p).toVar(), one = (x: number, y: number): N => step(depth, held(i.add(vec2(x, y)))); return mix(mix(one(0, 0), one(1, 0), f.x), mix(one(0, 1), one(1, 1), f.x), f.y); },
    };
    const node = (Fn(() => {
      const world = read.element(instanceIndex.mul(2)).xyz.toVar(), face = read.element(instanceIndex.mul(2).add(1)).xyz.toVar();
      const s = seat(map, world, face, plane === 1 ? null : float(plane), this.halves); write.element(instanceIndex).assign(vec4(shade(map, s, turnOf(angle), taps, least, soft), s.at));
    }) as unknown as () => { compute(n: number): THREE.ComputeNode })().compute(n);
    const sum = new Float32Array(n); for (let t = 0; t < turns; t++) { angle.value = (t / turns) * Math.PI * 2; this.cpu.compute(node); for (let i = 0; i < n; i++) sum[i] += out[i * 4] / turns; }
    return sum.subarray(0, places.length);
  }
}

/** Toward a sun so many degrees high, from a side that no wall faces squarely. */
export function sunAt(height: number, side = 35): THREE.Vector3 { const h = (height * Math.PI) / 180, a = (side * Math.PI) / 180; return new THREE.Vector3(Math.cos(h) * Math.cos(a), Math.sin(h), Math.cos(h) * Math.sin(a)).normalize(); }
