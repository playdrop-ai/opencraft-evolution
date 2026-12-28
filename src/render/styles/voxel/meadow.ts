/**
 * Short, decorative ground cover for sunlit turf. The same exposed-face record that draws the
 * ground decides whether a tuft fits. No new cells, height changes, or work for the simulation.
 */
import { BLOCK } from "../../../content/blocks";
import { GROUND_WORDS } from "../../../world/skin";
import { REGION_SIZE } from "../../core/terrain";
import type { LandRegion } from "../../types";
import { sprig, type Plot } from "./sprigs";

export function tuft(bloom: boolean) {
  return sprig(0.23, (box) => {
    // Pairs of stepped tips and a few blades cut short. Keep a little dark space between them.
    box(-2.3, 0, -0.9, 1.65, 4.7, 1.8, "#72a540");
    box(-3.7, 4, -0.9, 1.45, 2.5, 1.5, "#a0ce47");
    box(-0.4, 0, 1.5, 1.8, 6.7, 1.5, "#7dbc48");
    box(-0.4, 6.7, 1.8, 1.5, 1.9, 1.5, "#bef069");
    box(1.85, 0, -1.9, 1.6, 5.3, 1.8, "#8bca4d");
    box(3.15, 4.7, -1.9, 1.45, 2.4, 1.52, "#bada42");
    box(3.3, 0, 1.3, 1.6, 3.9, 1.65, "#a2c521");
    if (bloom) {
      box(0, 0, -1.4, 1.12, 9.1, 1.1, "#81a637");
      box(0, 9.1, -1.4, 4.9, 1.25, 1.8, "#fff7db");
      box(0, 9.1, -3.1, 1.85, 1.25, 1.6, "#fff7db");
      box(0, 9.1, 0.3, 1.85, 1.25, 1.6, "#fff7db");
      box(0, 10.35, -1.4, 1.9, 1.1, 1.9, "#ffaf13");
    }
  });
}

/** Average sky and lamp channels separately, keeping the packed representation used by sprouts. */
function middleLight(a: number, b: number): number {
  let light = 0;
  for (let i = 0; i < 16; i += 4) {
    const total = ((a >>> i) & 15) + ((a >>> (16 + i)) & 15) + ((b >>> i) & 15) + ((b >>> (16 + i)) & 15);
    light |= Math.round(total / 4) << i;
  }
  return light;
}

type Beds = Pick<Plot, "plant" | "count">;
export function scatter(regions: Iterable<LandRegion>, x: number, y: number, z: number, reach: number, capacity: number, grass: Beds, daisies: Beds): void {
  // At most a few hundred cells. A small set of rings avoids sorting or dropping the nearest tufts on steep ground.
  const rings: number[][] = [];
  for (const region of regions) {
    const ground = region.skin?.ground;
    if (!ground?.length || region.x > x + reach || region.z > z + reach || region.x + REGION_SIZE < x - reach || region.z + REGION_SIZE < z - reach) continue;
    for (let i = 0; i < ground.length; i += GROUND_WORDS) {
      const w = ground[i];
      if (((w >>> 18) & 15) !== 10 || (ground[i + 1] & 1023) !== BLOCK.grass_block) continue; // upward, free above
      const a = (w & 31) + region.x, b = ((w >>> 10) & 255) + 1, c = ((w >>> 5) & 31) + region.z;
      const dist2 = (a + 0.5 - x) ** 2 + (b - y) ** 2 + (c + 0.5 - z) ** 2;
      if (dist2 > reach * reach) continue;
      const light = middleLight(ground[i + 2], ground[i + 3]);
      if (light < 0x3000) continue;
      (rings[Math.floor(Math.sqrt(dist2))] ??= []).push(a, b, c, light);
    }
  }
  for (let d = 0; d < rings.length; d++) {
    const ring = rings[d];
    if (!ring) continue;
    const fade = Math.min(1, (reach - d) / 4);
    for (let j = 0; j < ring.length; j += 4) {
      const a = ring[j], b = ring[j + 1], c = ring[j + 2], light = ring[j + 3];
      let hash = Math.imul(a, 73856093) ^ Math.imul(c, 19349663) ^ Math.imul(b, 83492791);
      const roll = () => ((hash = Math.imul(hash, 1664525) + 1013904223 | 0) >>> 0) / 4294967296;
      // Windrows give the meadow some quiet areas. Flowers appear in small pockets.
      const band = Math.sin(a * 0.63 + c * 0.15) + Math.cos(c * 0.47 - a * 0.34);
      const n = Math.floor(1.9 + band * 0.89 + roll() * 1.82);
      for (let k = 0; k < n; k++) {
        if (grass.count + daisies.count >= capacity) return;
        const side = Math.floor(roll() * 4), px = a + 0.21 + (k % 2) * 0.44 + roll() * 0.15;
        const pz = c + 0.18 + ((k >> 1) & 1) * 0.43 + roll() * 0.2;
        const flower = roll() < (band > 1 ? 0.16 : 0.062) && light >= 0xb000;
        const height = (0.62 + roll() * 0.68 + band * 0.113) * fade;
        (flower ? daisies : grass).plant(px, b - 0.022, pz, height, 0.56 + roll() * 0.37, 0.94 + roll() * 0.41, side * Math.PI / 2, light);
      }
    }
  }
}
