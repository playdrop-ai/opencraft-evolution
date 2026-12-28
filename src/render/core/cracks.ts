/**
 * Cracks of the block under the pick, for the looks that do not paint with tiles. They are the very lines of the Pixel look
 * (src/art/tiles/cracks.ts), so "this far" reads the same everywhere: Voxel sinks the broken texels, Toon draws the lines smooth.
 */
import * as THREE from "three/webgpu";
import { BREAKS, CRACK_STEPS, LINES } from "../../art/tiles/cracks";
import type { N } from "../types";
import { clamp, float, int, ivec2, smoothstep, texture, textureLoad, vec2 } from "./tsl";

/** Texels of the map to one of the tile, and the widest distance to a line that it tells, in blocks. */
const FINE = 4, SIDE = 16 * FINE, REACH = 0.125;

/**
 * r: when this texel of the tile breaks, a sixteenth for every step. g: how far the nearest line is, 1 at REACH. b: when that
 * place on the line breaks, as r. Rows run from the top of a face down, like those of a tile.
 */
export function crackPicture(): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(SIDE * SIDE * 4), late = (t: number): number => Math.round(Math.min(1, t / 16) * 255);
  // Every second bend is left out: longer straight pieces with sharp corners look broken, small ones look scribbled.
  const lines = LINES.map(({ at, pace, way }) => way.split(" ").map((p, n) => { const [x, y] = p.split(",").map(Number); return { x: (x + 0.5) / 16, y: (y + 0.5) / 16, t: at + n * pace }; }).filter((_, n, all) => n % 2 === 0 || n === all.length - 1));
  // The first lines meet in the middle. On tiles they touch there; drawn smooth they would leave a hole.
  for (const line of lines) if (line[0].t < 2) line.unshift({ x: 0.5, y: 0.5, t: line[0].t });
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    const px = (x + 0.5) / SIDE, py = (y + 0.5) / SIDE, i = (y * SIDE + x) * 4; let best = 9, when = 16;
    for (const line of lines) for (let n = 1; n < line.length; n++) {
      const a = line[n - 1], b = line[n], dx = b.x - a.x, dy = b.y - a.y, k = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / (dx * dx + dy * dy))), d = Math.hypot(px - a.x - dx * k, py - a.y - dy * k);
      if (d < best) { best = d; when = a.t + (b.t - a.t) * k; }
    }
    out.set([late(BREAKS[(y >> 2) * 16 + (x >> 2)]), Math.round(Math.min(1, best / REACH) * 255), late(when), 255], i);
  }
  return out;
}
export function crackMap(): THREE.DataTexture {
  const t = new THREE.DataTexture(crackPicture(), SIDE, SIDE, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.name = "cracks"; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true;
  return t;
}

/** How many steps ago something broke that breaks at `when`, below 0 for not yet. `dig` is the progress, 0..1. */
const age = (when: N, dig: N): N => dig.mul(CRACK_STEPS).add(1).sub(when.mul(16));
/** 0 for a whole texel of a face, 1 for one that has been open for a while. `cell` counts from 0 to 15, from the foot up. */
export const crackedCell = (map: THREE.Texture, cell: N, dig: N): N => clamp(age(textureLoad(map, ivec2(int(cell.x), int(float(15).sub(cell.y))).mul(FINE)).r, dig).mul(0.6), 0, 1);
/** 0..1, how much a crack covers this place of a face. Lines open slowly and run out in a point. `soft` is the width of a pixel, in blocks. */
export function crackLine(map: THREE.Texture, at: N, dig: N, wide: number, soft: N): N {
  const tap = texture(map, vec2(at.x, at.y.oneMinus())).level(0), old = age(tap.b, dig), half = clamp(old.mul(0.2), 0, 1).mul(wide);
  return smoothstep(half.add(soft.mul(0.5)), half.sub(soft.mul(0.5)), tap.g.mul(REACH)).mul(clamp(old.mul(3), 0, 1));
}
