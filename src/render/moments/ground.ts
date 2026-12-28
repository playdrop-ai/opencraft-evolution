/**
 * What the renderer knows about the columns around the camera: how high firm ground (or water) is, and how high the
 * crowns above it reach. Leaves then fall from trees and not out of the sky, and nothing floats through a roof. A
 * 64 x 64 map that wraps around in the world, refreshed a few columns a frame.
 */
import * as THREE from "three/webgpu";
import type { WorldView } from "../../contract";
import { blockDef } from "../../content/blocks";

export const SPAN = 64;
/** Columns looked at per frame. The whole map is new after about a second and a half. */
const STEP = 48;

export class GroundMap {
  /** r: first free height above firm ground or water, g: top of the crowns close by, b: 1 over water, a: 1 when known. */
  readonly data = new Uint8Array(SPAN * SPAN * 4);
  readonly texture = new THREE.DataTexture(this.data, SPAN, SPAN, THREE.RGBAFormat, THREE.UnsignedByteType);
  private readonly tops = new Uint8Array(SPAN * SPAN);
  private readonly from = new Int32Array(SPAN * SPAN * 2).fill(1 << 30);
  private at = 0;
  constructor() { this.texture.name = "ground-map"; this.texture.needsUpdate = true; }

  /** `all` fills the map at once, for the first frame and after a jump. */
  update(world: WorldView, cx: number, cz: number, all = false): void {
    const x0 = (Math.floor(cx) | 0) - SPAN / 2, z0 = (Math.floor(cz) | 0) - SPAN / 2, total = SPAN * SPAN;
    for (let n = 0; n < (all ? total : STEP); n++) {
      const i = this.at; this.at = (this.at + 397) % total;       // a stride without common factors walks over every column
      this.column(world, x0 + (i % SPAN), z0 + ((i / SPAN) | 0));
    }
    if (all) for (let n = 0; n < total; n++) this.crown(x0 + (n % SPAN), z0 + Math.floor(n / SPAN));
    this.texture.needsUpdate = true;
  }
  private index(x: number, z: number): number { return (z & (SPAN - 1)) * SPAN + (x & (SPAN - 1)); }

  private column(world: WorldView, x: number, z: number): void {
    const i = this.index(x, z), d = this.data;
    this.from[i * 2] = x; this.from[i * 2 + 1] = z;
    if (!world.isLoaded(x, z)) { d[i * 4 + 3] = 0; return; }
    const top = Math.max(0, Math.min(126, world.top(x, z)));
    let y = top, leafy = false;
    for (; y > 0; y--) {
      const b = blockDef(world.get(x, y, z));
      if (b.family === "leaf") { leafy = true; continue; }
      if (b.shape === "liquid" || (b.solid && b.shape !== "rail" && b.shape !== "gate" && b.shape !== "lamp" && !(leafy && b.family === "wood"))) break;
    }
    d[i * 4] = y + 1; d[i * 4 + 2] = blockDef(world.get(x, y, z)).shape === "liquid" ? 255 : 0; d[i * 4 + 3] = 255;
    this.tops[i] = leafy ? top + 1 : 0;
    this.crown(x, z);
  }
  /** Leaves drift a few blocks away from their tree, so a column takes the highest crown near it. */
  private crown(x: number, z: number): void {
    const i = this.index(x, z);
    let high = 0;
    for (let dx = -6; dx <= 6; dx += 3) for (let dz = -6; dz <= 6; dz += 3) high = Math.max(high, this.tops[this.index(x + dx, z + dz)]);
    this.data[i * 4 + 1] = high;
  }
  /** First free height over a column, or -1 when it is not known. */
  floorAt(x: number, z: number): number {
    const fx = Math.floor(x), fz = Math.floor(z), i = this.index(fx, fz);
    return this.from[i * 2] === fx && this.from[i * 2 + 1] === fz && this.data[i * 4 + 3] ? this.data[i * 4] : -1;
  }
  dispose(): void { this.texture.dispose(); }
}
