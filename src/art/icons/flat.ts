/** The picture of a tool, an item or a plant: its drawing from the front, with the depth its look gives it. */
import type { StyleId } from "../../contract";
import { FINE, type Picture } from "./canvas";
import type { Skin, Spot } from "./skins";

/** One drawing, or a door's two halves one above the other. Nothing else has more than one. */
export function paintFlat(p: Picture, skins: readonly Skin[], style: StyleId): void {
  const n = p.size * FINE, tall = skins.length, spot: Spot = [0, 0, 0, 0, 0], margin = style === "toon" ? 0.045 : style === "voxel" ? 0.03 : 0, room = 1 - margin * 2;
  const at = (x: number, y: number): boolean => {
    const u = (x - 0.5) * tall + 0.5, v = y * tall, k = Math.floor(v);
    if (u < 0 || u >= 1 || k < 0 || k >= tall) { spot[3] = 0; return false; }
    skins[k](u, v - k, spot);
    return spot[3] > 0.5;
  };
  // Voxel things are a texel thick: their flank shows below and to the right.
  const thick = style === "voxel" ? 0.045 : 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = ((i + 0.5) / n - margin) / room, y = ((j + 0.5) / n - margin) / room;
    let k = 1, a = 0;
    if (at(x + thick * 0.4, y + thick * 0.4)) a = 1;
    else if (spot[3] > 0.12 && style !== "voxel") a = spot[3];
    else if (thick) for (const d of [0.34, 0.67, 1]) if (at(x + thick * (0.4 - d), y + thick * (0.4 - d))) { a = 1; k = 0.56; break; }
    if (!a) continue;
    if (style === "real") k = 1.08 - (x + y) * 0.13;
    k = k * (1 - spot[4]) + spot[4];
    p.add(Math.floor(i / FINE), Math.floor(j / FINE), Math.min(255, spot[0] * k), Math.min(255, spot[1] * k), Math.min(255, spot[2] * k), a);
  }
}
