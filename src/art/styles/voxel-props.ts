/** Fittings on small Voxel models and drawings for distant props.
 * Draw within the boxes in world/shapes. Tile y=0 is the first row at the top. */
import { rnd } from "../noise";
import { blank, ink, put, SIDE, type Tile } from "../tiles/tile";

export interface Fitting {
  tile: Tile;
  metal: Uint8Array;
}

const OAK = ["#bc7035^6", "#cb7b38^7", "#d38740^7", "#dd954b^7", "#e6a657^7"].map(ink);
const EDGE = ink("#8f4825^6"), CRACK = ink("#532b21^5");
const IRON = ink("#404153^8"), BLUE = ink("#58617a^8"), DARK = ink("#292331^7"), GLINT = ink("#99a0ad^9");
const STUD = ink("#ebb34f^9"), GOLD = ink("#df9337^9"), LIGHT = ink("#ffdd7f^9"), KEY = ink("#462729^8");
const HONEY = ink("#dd5b21*4^7"), ORANGE = ink("#ff9526*7^7"), YELLOW = ink("#ffcf4c*9^7"), CORE = ink("#fff7bb*9^7");

/** Two long iron straps, with the studs flush with the outer face. The hasp has its
 * own 2 × 4 box. Continue its mounting plate only one step past its sides. */
function chest(name: string, i: number, j: number) {
  const x = Math.min(i, 15 - i), front = name === "chest_front", lid = name === "chest_top";
  if (front && j >= 5 && j <= 8 && x === 7) {
    if (j === 5) return LIGHT;
    if (j === 7 && i === 8) return KEY;
    return i === 7 ? STUD : GOLD;
  }
  if (front && x === 6 && (j === 6 || j === 7)) return j === 6 ? BLUE : DARK;
  const h = lid ? j - 1 : j - 2;
  if (x === 3 || x === 4) {
    if (h === 0 || h === 13) return DARK;
    if (x === 3 && (h === 1 || h === 6 || h === 11)) return STUD;
    if (!lid && h === 4) return DARK;
    return x === 4 ? IRON : BLUE;
  }
  if (h < 0 || (!lid && h === 4)) return CRACK;
  if (x === 1 || h === 13 || h === 8 || (lid && h === 4)) return EDGE;
  const stripe = rnd(i >> 1, j, 420);
  return OAK[Math.min(4, Math.floor(stripe * 2.4) + (h === 0 || h === 5 || h === 9 ? 2 : h < 8 ? 1 : 0))];
}

/** The two lamps share a five-row pane but have different hangers. Metal must
 * remain solid above the glass where the neck meets the cap. */
function lantern(name: string, i: number, j: number) {
  const x = Math.min(i, 15 - i);
  if (name === "lantern_top") {
    const side = Math.min(x, j, 15 - j);
    return side === 5 ? BLUE : side === 7 ? GOLD : IRON;
  }
  const h = j - (name === "lantern" ? 9 : 7);
  if (h < -2) return i === 7 ? GOLD : STUD;
  if (h === -2) return i === 6 ? GLINT : BLUE;
  if (h === -1) return x === 7 ? DARK : IRON;
  if (h === 0 || h === 6) return x === 5 ? STUD : h === 0 ? BLUE : DARK;
  if (x === 5) return i === 5 ? BLUE : IRON;
  if (h === 5) return x === 6 ? GOLD : DARK;
  if (x === 6) return (i === 6 && h === 2) ? YELLOW : h === 3 ? ORANGE : HONEY;
  if (h === 1) return i === 8 ? ORANGE : HONEY;
  if (h === 2) return i === 8 ? CORE : YELLOW;
  return h === 4 ? YELLOW : CORE;
}

/** The distant field is four intersecting rows per block. Two ears plus
 * a shorter stalk on each row keep air between the grains. The dark roots
 * carry the occlusion of the modelled rows into the drawing. */
function wheat(age: number): Fitting {
  const tile = blank(), metal = new Uint8Array(SIDE * SIDE);
  const ripe = age === 7, height = [2, 3, 5, 7, 9, 10, 12, 15][age];
  const paint = (x: number, h: number, color: string) => put(tile, (15 - h) * SIDE + x, ink(color));
  for (const [x, cut, side] of [[2, 1, 1], [8, 0, -1], [13, 2, -1]]) {
    const tip = Math.max(1, height - cut) - 1;
    for (let h = 0; h <= tip; h++) {
      const shade = h < tip * 0.3;
      paint(x, h, ripe ? shade ? "#4f481d" : "#956226" : shade ? "#294e20" : "#699328");
    }
    if (tip > 2) paint(x + side, Math.floor(tip / 3), ripe ? "#857529" : "#72a835");
    if (tip > 5) paint(x - side, Math.floor(tip / 2), ripe ? "#b78234" : "#92b339");
    if (ripe) {
      for (let j = 0; j < 5; j++) paint(x, tip - j, ["#e3ba64", "#cb9135", "#df9f42", "#b47829", "#a6641d"][j]);
      paint(x + side, tip - 2, "#be8831");
    } else paint(x, tip, "#9fbf3a");
  }
  return { tile, metal };
}

export function voxelFitting(name: string): Fitting | undefined {
  if (/^wheat_[0-7]$/.test(name)) return wheat(Number(name[6]));
  const sample = name.startsWith("chest_") ? chest : name === "lantern" || name === "lantern_top" || name === "lantern_hanging" ? lantern : null;
  if (!sample) return;
  const tile = blank(), metal = new Uint8Array(SIDE * SIDE);
  for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++) {
    const color = sample(name, i, j), at = j * SIDE + i;
    put(tile, at, color);
    if (color === IRON || color === BLUE || color === GOLD || color === LIGHT || color === STUD || color === GLINT || color === DARK) metal[at] = 1;
  }
  return { tile, metal };
}
