/**
 * How deep open water is, column by column, for styles that draw water in one pass with the land and so cannot measure
 * it. The shared mesh does not tell. It re-reads the land in a ring around the player instead of listening for edits, so
 * digging, building, streaming and network changes all show up the same way.
 */
import * as THREE from "three/webgpu";
import { CHUNK, type WorldView } from "../../contract";
import { blockDef } from "../../content/blocks";
import type { N, TerrainVertex } from "../types";
import { BED_UNKNOWN } from "./hush";
import { abs, float, floor, ivec2, mod, select, texture, textureLoad } from "./tsl";

/** Water stands this much lower than the top of its cell. */
const LOW = 0.125;
/** Neighbour columns within five blocks, nearest first. */
const RINGS = Array.from({ length: 121 }, (_, i) => { const x = (i % 11) - 5, z = Math.floor(i / 11) - 5; return [x, z, Math.hypot(x, z)] as const; }).filter((r) => r[2] > 0 && r[2] <= 5).sort((a, b) => a[2] - b[2]);

export class WaterMap {
  /** Red: depth in blocks times 16. Green: height of the surface. Blue: blocks to the nearest bank times 50. Wraps around the world. */
  readonly texture: THREE.DataTexture;
  readonly size: number;
  private readonly bytes: Uint8Array;
  private readonly ring: Array<[number, number]> = [];
  private cursor = 0; private dirty = false; private sinceUpload = 0;

  constructor(reach: number, name = "water-depth") {
    this.size = reach <= 60 ? 128 : reach <= 124 ? 256 : 512;
    this.bytes = new Uint8Array(this.size * this.size * 4);
    this.texture = new THREE.DataTexture(this.bytes as Uint8Array<ArrayBuffer>, this.size, this.size, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.texture.wrapS = this.texture.wrapT = THREE.RepeatWrapping;
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter;
    this.texture.name = name;
    this.texture.needsUpdate = true;
    const n = Math.ceil(reach / CHUNK);
    for (let z = -n; z <= n; z++) for (let x = -n; x <= n; x++) if (Math.hypot(x, z) <= n + 0.5) this.ring.push([x, z]);
    this.ring.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
  }

  /** Walks some chunks of the ring, for a style that has no scan of its own. `budgetMs` keeps it out of the way of the frame. */
  follow(world: WorldView, x: number, z: number, budgetMs: number): void {
    const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK), end = performance.now() + budgetMs;
    do {
      const [dx, dz] = this.ring[this.cursor];
      this.cursor = (this.cursor + 1) % this.ring.length;
      this.read(world, cx + dx, cz + dz);
    } while (performance.now() < end && this.cursor !== 0);
    this.upload();
  }

  /** Reads one chunk of columns, if it is there. */
  read(world: WorldView, cx: number, cz: number): void {
    const x0 = cx * CHUNK, z0 = cz * CHUNK;
    if (!world.isLoaded(x0 + 8, z0 + 8)) return;
    for (let z = z0; z < z0 + CHUNK; z++) for (let x = x0; x < x0 + CHUNK; x++) this.column(world, x, z, world.top(x, z));
    this.shore(x0, z0);
  }

  column(world: WorldView, x: number, z: number, top: number): void {
    let y = top;
    while (y > 1 && y > top - 14) { const s = world.get(x, y, z); if (s && blockDef(s).shape === "liquid") break; if (s && blockDef(s).shape === "cube" && blockDef(s).bucket === "opaque") { y = -1; break; } y--; }
    let depth = 0;
    if (y > 1 && blockDef(world.get(x, y, z)).shape === "liquid") while (depth < 15 && blockDef(world.get(x, y - depth, z)).shape === "liquid") depth++;
    const o = this.at(x, z), d = depth * 16, h = depth ? y + 1 : 0;
    if (this.bytes[o] !== d || this.bytes[o + 1] !== h) { this.bytes[o] = d; this.bytes[o + 1] = h; this.dirty = true; }
  }

  /** How far each water column of a chunk is from dry land, from the depths next to it. Chunks come round again, so borders settle. */
  shore(x0: number, z0: number): void {
    for (let z = z0; z < z0 + CHUNK; z++) for (let x = x0; x < x0 + CHUNK; x++) {
      const o = this.at(x, z);
      let far = 0;
      if (this.bytes[o]) { far = 5; for (const [dx, dz, d] of RINGS) if (!this.bytes[this.at(x + dx, z + dz)]) { far = d - 0.5; break; } }
      const v = Math.round(far * 50);
      if (this.bytes[o + 2] !== v) { this.bytes[o + 2] = v; this.dirty = true; }
    }
  }
  private at(x: number, z: number): number { const m = this.size - 1; return ((z & m) * this.size + (x & m)) * 4; }

  /** Sends what changed to the graphics card, every sixth time it is asked at most. */
  upload(): void { if (this.dirty && ++this.sinceUpload >= 6) { this.texture.needsUpdate = true; this.dirty = false; this.sinceUpload = 0; } }
  /** Depth in blocks at a column, for tests. */
  depthAt(x: number, z: number): number { return Math.max(0, this.bytes[this.at(x, z)] / 16 - LOW); }
  /** The ring stays current in CPU memory and uploads again on the first frame back. */
  trim(): void { this.texture.dispose(); this.texture.needsUpdate = true; }
  dispose(): void { this.texture.dispose(); }
}

/**
 * What a point on the water knows about it: whether its column is on the map at all (water under a roof is not), blocks of
 * water below it, and blocks to the bank, 5 at most. `at` is world xz, read with smoothing; `v` is the surface itself.
 */
export function waterBelow(map: WaterMap, v: TerrainVertex, at: N): { known: N; depth: N; shore: N } {
  const height = textureLoad(map.texture, ivec2(mod(floor(v.worldPosition.xz.sub(v.normal.xz.mul(0.01))), float(map.size)))).y.mul(255);
  const known = abs(height.sub(v.worldPosition.y)).lessThan(1.6).and(v.normal.y.greaterThan(0.5)).toVar(), read = texture(map.texture, at.div(map.size)).toVar();
  return { known, depth: select(known, read.x.mul(255 / 16).sub(LOW).max(0), float(BED_UNKNOWN)).toVar(), shore: select(known, read.z.mul(255 / 50), float(5)).toVar() };
}
