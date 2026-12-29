/** A placed flame should be on screen for precisely as long as its holder.
 * Read the worker's list alongside the mesh that it describes, even if the
 * editable world or the flood light has already moved on. */
import type { Vec3 } from "../../../contract";
import { lampAt, type Lamp } from "../../core/camps";
import type { TerrainSource } from "../../types";

// Allow movement between updates and a margin beyond the 84 m water reflections.
const REACH = 96, STEP = 6;
// Dense builds can contain thousands of lights. Bound the work downstream,
// especially the search for groups whose light reflects together in water.
const MOST = 384;
const distance = (a: Vec3, b: Vec3): number => (a.x - b.x) ** 2 + (a.z - b.z) ** 2 + (a.y - b.y) ** 2;

export class PlacedLights {
  lamps: Lamp[] = [];
  version = 0;
  private stamp = -1;
  private readonly from = { x: 0, y: 0, z: 0 };

  update(terrain: Pick<TerrainSource, "stamp" | "land">, eye: Vec3): void {
    if (terrain.stamp === this.stamp && distance(eye, this.from) < STEP ** 2) return;
    this.stamp = terrain.stamp;
    this.from.x = eye.x; this.from.y = eye.y; this.from.z = eye.z;
    const next: Lamp[] = [];
    for (const r of terrain.land()) {
      const cells = r.skin?.fixtures;
      if (!cells || r.x > eye.x + REACH || r.x + 32 < eye.x - REACH || r.z > eye.z + REACH || r.z + 32 < eye.z - REACH) continue;
      for (let i = 0; i < cells.length; i += 2) {
        const at = cells[i], x = r.x + (at & 31), z = r.z + ((at >> 5) & 31);
        if ((x - eye.x) ** 2 + (z - eye.z) ** 2 > REACH ** 2) continue;
        const light = lampAt(x, at >> 10, z, cells[i + 1]);
        if (light) next.push(light);
      }
    }
    if (next.length > MOST) {
      next.sort((a, b) => distance(a, eye) - distance(b, eye));
      next.length = MOST;
    }
    if (next.length === this.lamps.length && next.every((a, i) => {
      const b = this.lamps[i];
      return a.x === b.x && a.y === b.y && a.z === b.z && a.id === b.id;
    })) return;
    this.lamps = next;
    this.version++;
  }
}
