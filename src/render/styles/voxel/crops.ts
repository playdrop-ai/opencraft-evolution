/** The Voxel crop shapes and placement. */
import { GROWTH, isRootCrop, wheatScale, type Growth, type CropCell } from "../../core/crops";
import { sprig, type Plot } from "./sprigs";

const ROWS = 3;
export const plantsPerTile = (stage: Growth) => isRootCrop(stage) ? 4 : ROWS * ROWS;

/** Leave air under the fronds so all four shoulders remain visible. Close
 * leaves branch in steps of a fortieth of a block. One wider tier takes
 * their place further away, without changing the position of the carrot. */
function carrot(stage: Growth, fine: boolean) {
  const ripe = stage === "carrot", small = stage === "carrot_shoot";
  const top = small ? 8 : stage === "carrot_leaves" ? 13 : ripe ? 25 : 18;
  return sprig(top / 40, box => {
    const base = ripe ? 5 : 0, blade = top - base;
    if (ripe) {
      box(0, 0, 0, 9, 3, 9, "#db561c");
      box(0, 3, 0, 7, 2.3, 7, "#ff8b1c");
      if (fine) {
        box(1.25, 5.3, 0.3, 3.6, 0.8, 4.5, "#ffb32b");
        box(-2.15, 3.4, 3.54, 2, 0.72, 0.42, "#df5d14");
      }
    }
    box(0, base, 0, 1.65, blade * 0.71, 1.65, "#3c762d");
    box(0, base + blade * 0.69, 0, 2.5, blade * 0.31, 1.5, "#9cd543");
    for (const side of [-1, 1]) {
      const y = base + blade * (side === 1 ? 0.17 : 0.29), length = blade * 0.24;
      box(1.6 * side, y, 0, 2.2, length, 1.52, "#428128");
      box(3.7 * side, y + length * 0.6, 0, 2.5, length, 1.64, "#62af33");
      if (!small) {
        box(5.72 * side, y + length * 1.28, 0, 2.4, length * 0.9, 1.56, "#a7d146");
        box(0, base + 1.52, side * 2, 1.5, blade * 0.37, 2.6, "#33762c");
        box(0, base + blade * 0.34, side * 4.52, 1.72, blade * 0.28, 2.5, "#72ae32");
      }
      if (fine && !small) {
        box(2 * side, base + blade * 0.62, 0, 2.56, blade * 0.15, 1.4, "#73b034");
        box(3 * side, base + blade * 0.76, 0, 1.3, blade * 0.13, 1.12, "#95d33b");
        box(3.7 * side, y + length * 0.7, 1.5, 2.28, 1.45, 1.45, "#91c939");
        box(0, base + blade * 0.58, side * 5.9, 1.58, 1.74, 1.52, "#b7da4f");
      }
    }
  });
}

/** Model units are 1/40 m. Stagger the grains on opposite sides and let a fine awn catch the light at the top. */
export function culm(stage: Growth) {
  if (isRootCrop(stage)) return carrot(stage, true);
  return sprig(1, (box) => {
    const ripe = stage === "wheat", sprout = stage === "wheat_short";
    const leaf = (side: number, bottom: number, color: string, tip: string): void => {
      box(1.15 * side, bottom, 0, 1.3, 3, 1.3, color);
      box(2.45 * side, bottom + 1.6, 0, 1.3, 3, 1.3, color);
      box(3.6 * side, bottom + 3.6, 0, 1, 2.7, 1, tip);
      box(4.55 * side, bottom + 5.5, 0, 0.9, 1.6, 0.95, tip);
    };
    box(0, 0, 0, 1, sprout ? 10 : 14, 1, ripe ? "#94913f" : "#55843b");
    leaf(-1, sprout ? 2 : 5, ripe ? "#a8a244" : "#609939", ripe ? "#c5b64b" : "#93c442");
    leaf(1, sprout ? 5 : 11, ripe ? "#c4a143" : "#78aa38", ripe ? "#e3ba51" : "#bed649");
    if (!sprout) {
      box(0, 14, 0, 1, 10, 1, ripe ? "#d9a43c" : "#9fbd3c");
      box(0, 17, 1.1, 1, 4, 1.2, ripe ? "#d8aa48" : "#87ba40");
      box(0, 20, 2.2, 0.94, 4.5, 1, ripe ? "#efc25c" : "#a6cb49");
      if (ripe) {
        box(0, 24, 0, 1.15, 10, 1.25, "#dc9328");
        for (let i = 0; i < 6; i++) {
          const side = i % 2 === 0 ? -1 : 1;
          box(side * 1.09, 23 + 1.65 * i, 0, 1.05, 2.6, 2.05, ["#ba7d2c", "#d69633", "#e2ac42", "#ffd66a", "#edb34a", "#ffe693"][i]);
        }
        box(0, 34, 0, 1.28, 2.6, 1.4, "#ffce55");
        box(-0.19, 36.6, 0, 0.63, 3, 0.61, "#ffe498");
        box(-1.41, 32.2, 0, 0.55, 4.3, 0.6, "#f4bf58");
        box(1.45, 33.84, 0, 0.56, 3.6, 0.6, "#ffe18b");
      } else {
        box(0.04, 24, 0, 1.1, 3.5, 1.15, "#b1c441");
        box(0.68, 27.5, 0, 0.8, 2.4, 1, "#c1d34c");
      }
    }
  });
}

/** At a distance individual grains are a pixel or less. Keep each stem and
 * both leaf tips in position. One tapered stack replaces the husks and awns. */
export function straw(stage: Growth) {
  if (isRootCrop(stage)) return carrot(stage, false);
  return sprig(1, (box) => {
    const ripe = stage === "wheat", sprout = stage === "wheat_short";
    box(0, 0, 0, 1.1, sprout ? 10 : 14, 1.1, ripe ? "#88833e" : "#55843b");
    box(-2.2, sprout ? 3 : 6, 0, 2, 6, 1.3, ripe ? "#b9ab49" : "#7ab23c");
    box(2.5, sprout ? 6 : 12, 0, 2, 6, 1.3, ripe ? "#d8b24a" : "#9ac83c");
    if (sprout) return;
    box(0, 14, 0, 1.2, ripe ? 10 : 16, 1.2, ripe ? "#d9a43c" : "#a7bf40");
    box(0, 18, 1.6, 1.1, 6, 1.8, ripe ? "#efc25c" : "#a6cb49");
    if (ripe) {
      box(-0.17, 23, 0, 2.9, 5.4, 2, "#cc9039");
      box(0.13, 28.4, 0, 2.8, 5.6, 2, "#efb94a");
      box(0, 34, 0, 1.15, 5.5, 1.1, "#ffd979");
    }
  });
}

export function sow(plot: Plot, cell: CropCell): void {
  const { x, y, z, light } = cell;
  let h = (Math.imul(x, 73856093) ^ Math.imul(z, 19349663) ^ Math.imul(y, 83492791)) | 0;
  const unit = () => ((h = Math.imul(h, 1664525) + 1013904223 | 0) >>> 0) / 4294967296;
  if (isRootCrop(GROWTH[cell.stage])) {
    for (let i = 0; i < 4; i++) {
      const a = x + 0.25 + (i & 1) * 0.5 + (unit() - 0.5) * 0.085;
      const b = z + 0.25 + (i >> 1) * 0.5 + (unit() - 0.5) * 0.085;
      plot.plant(a, y - 1 / 16, b, 0.85 + 0.15 * unit(), 0.88 + 0.19 * unit(),
        0.82 + 0.25 * unit(), Math.floor(unit() * 4) * Math.PI / 2, light);
    }
    return;
  }
  const size = (0.94 + unit() * 0.08) * wheatScale(cell.age);
  for (let j = 0; j < ROWS * ROWS; j++) {
    const a = x + 0.195 + (j % ROWS) * 0.305 + (unit() - 0.5) * 0.14;
    const b = z + 0.25 + Math.floor(j / ROWS) * 0.25 + (unit() - 0.5) * 0.13;
    const angle = Math.floor(unit() * 4) * Math.PI / 2;
    const height = size * (0.78 + unit() * 0.22), tint = 0.67 + 0.41 * unit();
    plot.plant(a, y - 1 / 16, b, height, 0.78 + 0.24 * unit(), tint, angle, light);
  }
}
