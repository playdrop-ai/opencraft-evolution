/** Foliage in the Voxel look. Each group of small cubes has one colour break,
 * one lit rim and a darker return. Groups cross the tile boundary. The renderer
 * carves the spaces between them deeper, opening them only at free edges. */
import { rnd } from "../noise";
import { blank, ink, put, SIDE, type Tile } from "../tiles/tile";

const crowns = new Map([
  ["oak_leaves", { seed: 673, colours: ["#244f32", "#38652e", "#51863a", "#679e3b", "#8fb94c"] }],
  ["birch_leaves", { seed: 834, colours: ["#3a622c", "#557f30", "#729b3c", "#8ab43f", "#b2cd56"] }],
  ["spruce_leaves", { seed: 912, colours: ["#1b4039", "#245442", "#326c4c", "#438657", "#5ba466"] }],
]);
const broad = [
  ["  32 ", " 3222", "22111", " 110 ", "  0  "],
  ["  33 ", " 2233", " 122 ", "011  ", " 0   "],
  ["  3  ", " 232 ", "2122 ", " 1100", "  00 "],
  [" 333 ", " 2221", " 1221", "  11 ", "  0  "],
];
const needles = [
  ["  3  ", "  2  ", " 121 ", " 1122", "00 1 "],
  ["   3 ", " 322 ", " 121 ", "121  ", "00 0 "],
];

export function voxelLeaves(name: string): Tile | null {
  const crown = crowns.get(name);
  if (!crown) return null;
  const tile = blank(), { seed } = crown;
  const tones = crown.colours.map((hex, j) => ink(hex + "~^" + (j * 2 + 1)));
  const shapes = name === "spruce_leaves" ? needles : broad;
  for (let j = 0; j < SIDE; j += 4) for (let i = 0; i < SIDE; i += 4) {
    const spray = shapes[Math.floor(rnd(i, j, seed) * shapes.length)];
    const h = rnd(i, j, seed + 1) > 0.54 ? 1 : 0;
    const dx = i + (j % 8 === 0 ? 2 : 0) + Math.floor(rnd(i, j, seed + 2) * 3);
    const dy = j + Math.floor(rnd(i, j, seed + 3) * 3);
    const reverse = rnd(i, j, seed + 4) < 0.5;
    for (let y = 0; y < spray.length; y++) for (let x = 0; x < spray[y].length; x++) {
      const c = spray[y][x];
      if (c === " ") continue;
      const id = ((dy + y) % SIDE) * SIDE + ((dx + (reverse ? 4 - x : x)) % SIDE);
      const tone = tones[Number(c) + h];
      if (tone.high > tile.high[id]) put(tile, id, tone);
    }
  }
  return tile;
}
