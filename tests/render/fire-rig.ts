/**
 * Fire, lanterns and lava of Real, drawn on the processor by the shaders of the game itself (`wgsl-run.ts`), so that a test can ask what an eye would see.
 * A picture is linear light, three numbers a pixel.
 */
import * as THREE from "three/webgpu";
import { Fn, float, instanceIndex, storage, vec4, type N } from "../../src/render/styles/real/tsl";
import { develop } from "../../src/render/styles/real/film";
import { CpuCompute } from "./wgsl-run";

export type V3 = readonly [number, number, number];
export interface View { eye: V3; at: V3; fov?: number; w?: number; h?: number }
export interface Picture { w: number; h: number; rgb: Float32Array }

/** What the camera of Real is set to in the open at noon, in the open at night beside a fire, and under the ground beside one. */
export const NOON = 0.031, NIGHT = 0.6, CAVE = 0.4;

/** Run the actual film shader on an exposed patch, without the neighbours,
 * atmosphere or screen dither. There is only one colour curve to keep in sync. */
function meter() {
  const width = 4096, cpu = new CpuCompute();
  const input = new Float32Array(width * 4), output = new Float32Array(width * 4);
  const from = storage(new THREE.StorageBufferAttribute(input, 4), "vec4", width).toReadOnly();
  const to = storage(new THREE.StorageBufferAttribute(output, 4), "vec4", width);
  const node = (Fn(() => {
    to.element(instanceIndex).assign(vec4(develop(from.element(instanceIndex).xyz, 1), 1));
  })() as N).compute(width) as THREE.ComputeNode;
  return (rgb: ArrayLike<number>, exposure: number, stride: 3 | 4) => {
    const count = rgb.length / stride, screen = new Float32Array(count * 4);
    for (let i = 0; i < count; i += width) {
      const n = Math.min(count - i, width);
      for (let j = 0; j < n; j++) for (let k = 0; k < 3; k++) input[j * 4 + k] = rgb[(i + j) * stride + k] * exposure;
      cpu.compute(node, n);
      screen.set(output.subarray(0, n * 4), i * 4);
    }
    return (i: number): [number, number, number] => [screen[4 * i], screen[4 * i + 1], screen[4 * i + 2]];
  };
}
let expose: ReturnType<typeof meter> | undefined;
export const shown = (rgb: ArrayLike<number>, exposure: number, stride: 3 | 4 = 3) => (expose ??= meter())(rgb, exposure, stride);

export const cameraFor = ({ eye, at, fov = 70, w = 320, h = 240 }: View): THREE.PerspectiveCamera => { const c = new THREE.PerspectiveCamera(fov, w / h, 0.05, 300); c.coordinateSystem = THREE.WebGPUCoordinateSystem; c.updateProjectionMatrix(); c.position.set(...eye); c.lookAt(...at); c.updateMatrixWorld(true); return c; };
/** Unit directions through the middles of all pixels, four numbers each. */
export function rays(view: View): Float32Array {
  const { fov = 70, w = 320, h = 240 } = view, c = cameraFor(view), out = new Float32Array(w * h * 4), v = new THREE.Vector3(), tan = Math.tan((fov * Math.PI) / 360);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) v.set((((x + 0.5) / w) * 2 - 1) * tan * (w / h), (1 - ((y + 0.5) / h) * 2) * tan, -1).normalize().applyQuaternion(c.quaternion).toArray(out, (y * w + x) * 4);
  return out;
}

/** Asks a piece of shader for four numbers at every place of some lists of four numbers. */
export function ask(count: number, given: readonly Float32Array[], body: (...given: N[]) => N): Float32Array {
  const out = new Float32Array(count * 4), to = storage(new THREE.StorageBufferAttribute(out, 4), "vec4", count), from = given.map((a) => storage(new THREE.StorageBufferAttribute(a, 4), "vec4", count).toReadOnly());
  new CpuCompute().compute((Fn(() => { to.element(instanceIndex).assign(vec4(body(...from.map((f) => f.element(instanceIndex).toVar()))).mul(float(1))); })() as N).compute(count));
  return out;
}

export const luma = (c: ArrayLike<number>, i = 0): number => c[i] * 0.2126 + c[i + 1] * 0.7152 + c[i + 2] * 0.0722;
