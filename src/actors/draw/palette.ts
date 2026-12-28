/**
 * Every pose on screen lives in one small float texture: a header and one 3x4 matrix per bone, now and last frame.
 * One upload a frame serves all actors, items and styles, and it works the same on WebGPU and WebGL 2.
 */
import * as THREE from "three/webgpu";
import type { V3 } from "../sculpt/prims";
import type { Pose, Quat } from "../rig/pose";

export const WIDTH = 256;
/** Header texels: [tint, hurt, cell, flutter] [light: sky, r, g, b] [dye rgb, glow] [time offset, stand, bones, zoom] [lamp x, y, z, strength]. */
export const HEADER = 5;

export interface Header { tint: number; hurt: number; cell: number; flutter: number; light: THREE.Vector4; dye: readonly [number, number, number]; glow: number; /** 1 for bodies in the world, 0 for what is in one's own hands. */ stand: number; phase: number; /** Nearest carried lantern: world place and strength, 0 for none. */ lamp: THREE.Vector4 }

export class PosePalette {
  readonly data: Float32Array;
  readonly texture: THREE.DataTexture;
  private used = 0;
  readonly capacity: number;
  private made = false;
  constructor(rows = 96) {
    this.capacity = WIDTH * rows;
    this.data = new Float32Array(this.capacity * 4);
    this.texture = new THREE.DataTexture(this.data, WIDTH, rows, THREE.RGBAFormat, THREE.FloatType);
    this.texture.minFilter = this.texture.magFilter = THREE.NearestFilter;
    this.texture.generateMipmaps = false;
    this.texture.needsUpdate = true;
    // The first upload makes the texture and must be whole. Both backends then copy as many rows as the image says it has,
    // so later uploads send only the rows in use: a few kilobytes a frame instead of 393.
    this.texture.onUpdate = () => { this.made = true; };
  }
  begin(reserved = 0): void { this.used = reserved; }
  /**
   * After a lost device the texture is made anew, as large as its image says it is at that moment. That can be before the
   * next frame is written: while the shaders are built, or in a frame without anybody. So the image is whole from here on
   * until the new texture is there; made with the rows of the last frame it would refuse every larger upload for good.
   */
  renew(): void { this.made = false; this.whole(); }
  private whole(): void { (this.texture.image as { height: number }).height = this.capacity / WIDTH; this.texture.needsUpdate = true; }
  /** Texels one entry takes. */
  static cost(bones: number): number { return HEADER + bones * 6; }
  /** Room for a pose, or -1 when the texture is full. Whoever matters most asks first: oneself, then all others from near to far. */
  take(bones: number): number {
    const at = this.used, n = PosePalette.cost(bones);
    if (at + n > this.capacity) return -1;
    this.used = at + n;
    return at;
  }
  header(at: number, h: Header): void {
    const d = this.data, i = at * 4;
    d[i] = h.tint; d[i + 1] = h.hurt; d[i + 2] = h.cell; d[i + 3] = h.flutter;
    d[i + 4] = h.light.x; d[i + 5] = h.light.y; d[i + 6] = h.light.z; d[i + 7] = h.light.w;
    d[i + 8] = h.dye[0]; d[i + 9] = h.dye[1]; d[i + 10] = h.dye[2]; d[i + 11] = h.glow;
    d[i + 12] = h.phase; d[i + 13] = h.stand; d[i + 14] = 0; d[i + 15] = 1;
    d[i + 16] = h.lamp.x; d[i + 17] = h.lamp.y; d[i + 18] = h.lamp.z; d[i + 19] = h.lamp.w;
  }
  /** The head of one entry for another one: the same body in a second look. */
  copy(from: number, to: number): void { this.data.copyWithin(to * 4, from * 4, (from + HEADER) * 4); }
  /** People have no cubes of their own: the third number of their header says what they wear. */
  wear(at: number, code: number): void { this.data[at * 4 + 2] = code; }
  /** Writes the pose, and last frame's pose from `last`, which is then replaced with this one. */
  pose(at: number, pose: Pose, place: V3, spin: Quat, last: { m: Float32Array; ready: boolean }, zoom = 1): void {
    const n = pose.n * 12, now = (at + HEADER) * 4;
    this.data[(at + 3) * 4 + 2] = pose.n; this.data[(at + 3) * 4 + 3] = zoom;
    pose.write(this.data, now, place, spin, zoom);
    this.data.set(last.ready ? last.m : this.data.subarray(now, now + n), now + n);
    last.m.set(this.data.subarray(now, now + n)); last.ready = true;
  }
  /** Like `pose`, for whoever works out the matrices alone: `write` puts `bones` times twelve numbers at the place it is given. */
  skin(at: number, bones: number, last: { m: Float32Array; ready: boolean }, write: (out: Float32Array, from: number) => void): void {
    const n = bones * 12, now = (at + HEADER) * 4;
    this.data[(at + 3) * 4 + 2] = bones; this.data[(at + 3) * 4 + 3] = 1;
    write(this.data, now);
    this.data.set(last.ready ? last.m : this.data.subarray(now, now + n), now + n);
    last.m.set(this.data.subarray(now, now + n)); last.ready = true;
  }
  /** Sends what was written this frame, if anything was. */
  end(): void {
    if (!this.used) return;
    const image = this.texture.image as { height: number };
    image.height = this.made ? Math.ceil(this.used / WIDTH) : this.capacity / WIDTH;
    this.texture.needsUpdate = true;
  }
  dispose(): void { this.texture.dispose(); }
}
