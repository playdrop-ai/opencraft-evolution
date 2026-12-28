/** Keep only blocks that could project into the nearest sunlight map. */
import type { OrthographicCamera } from "three/webgpu";
import { CHUNK, HEIGHT, REGION } from "../../../../contract";
import { GROUND_WORDS } from "../../../../world/skin";
import { WHOLE } from "./shape";

const SIZE = CHUNK * REGION;
// The game only cuts into blocks. The optional land study can push a point beyond a corner.
const BODY = Math.sqrt(3) * (0.5 + (import.meta.env.DEV ? WHOLE : 0));
const MARGIN = 1;

class Axis {
  x = 0; y = 0; z = 0; offset = 0;

  project(elements: readonly number[], row: number, x: number, z: number): void {
    this.x = elements[row]; this.y = elements[row + 4]; this.z = elements[row + 8];
    this.offset = x * this.x + z * this.z + elements[row + 12];
  }

  /** Bound the shift of every block centre in this region, including a change of sun angle. */
  covers(next: Axis): boolean {
    return Math.abs(this.offset - next.offset) + SIZE * (Math.abs(this.x - next.x) + Math.abs(this.z - next.z))
      + HEIGHT * Math.abs(this.y - next.y) <= MARGIN;
  }

  at(x: number, y: number, z: number): number { return x * this.x + y * this.y + z * this.z + this.offset; }
}

export class ShadowWindow {
  private readonly across = new Axis();
  private readonly up = new Axis();
  private readonly nextX = new Axis();
  private readonly nextY = new Axis();
  private extent = 0;
  private source?: Uint32Array;

  /** Return -1 to reuse the previous upload. Terrain edits replace their region's array. */
  select(words: Uint32Array, x: number, z: number, camera: OrthographicCamera, output: Uint32Array): number {
    const e = camera.matrixWorldInverse.elements;
    this.nextX.project(e, 0, x, z); this.nextY.project(e, 1, x, z);
    // Cascades use a square, symmetric camera. Include every corner and reserve some motion.
    const reach = Math.max(camera.top, camera.right, -camera.left, -camera.bottom) / camera.zoom + BODY + MARGIN;
    if (this.source === words && this.extent === reach && this.across.covers(this.nextX) && this.up.covers(this.nextY)) return -1;
    this.source = words; this.extent = reach;
    Object.assign(this.across, this.nextX); Object.assign(this.up, this.nextY);

    let n = 0;
    for (let i = 0; i < words.length; i += GROUND_WORDS) {
      const w = words[i], a = (w & 31) + 0.5, b = ((w >>> 10) & 255) + 0.5, c = ((w >>> 5) & 31) + 0.5;
      if (Math.abs(this.across.at(a, b, c)) > reach || Math.abs(this.up.at(a, b, c)) > reach) continue;
      for (let k = 0; k < GROUND_WORDS; k++) output[n++] = words[i + k];
    }
    return n / GROUND_WORDS;
  }
}
