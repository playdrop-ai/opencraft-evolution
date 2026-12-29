import { describe, expect, it } from "vitest";
import { HEIGHT, type WorldView } from "../../src/contract";
import { BLOCK } from "../../src/content/blocks";
import { MatterTable, ROW } from "../../src/render/styles/real/ground/maps";
import { MATTERS, type MatterName } from "../../src/world/matter";
import { CraftTable } from "../../src/render/styles/real/ground/craft";
import type { Stuff } from "../../src/render/styles/real/stuff";
import { Nearby } from "../../src/render/styles/real/ground/nearby";
import { DETAIL, nextUpload, type Name } from "../../src/render/styles/real/near-photos";
import { TILES } from "../../src/render/styles/real/stuff-table";

it.each(["andesite", "oak_end", "red_sand", null])("keeps every face on the mean colour when a second map is missing (%s)", async (missing) => {
  const when = async (...names: string[]) => !names.some((name) => name === missing);
  const table = new MatterTable({ when } as unknown as Stuff);
  try {
    await Promise.resolve();
    const { data, width } = table.texture.image;
    const ready = (matter: MatterName) => (data as Float32Array)[4 * (width * ROW.more + MATTERS.indexOf(matter)) + 2];
    expect(ready("stone")).toBe(1);
    for (const rock of ["sandstone", "dark_stone", "bedrock", "basalt"] as const) expect(ready(rock)).toBe(missing === "andesite" ? 0 : 1);
    expect(ready("oak_bark")).toBe(missing === "oak_end" ? 0 : 1);
    expect(ready("red_sand")).toBe(missing === "red_sand" ? 0 : 1); expect(ready("sand")).toBe(1);
  } finally { table.dispose(); }
});

it("lays the ripples of red sand on level places only, and walls of it in plain sand of the same colour", () => {
  const table = new MatterTable({ when: async () => false } as unknown as Stuff);
  try {
    const { data, width } = table.texture.image, row = (matter: MatterName, r: number) => [...(data as Float32Array).slice(4 * (width * r + MATTERS.indexOf(matter)), 4 * (width * r + MATTERS.indexOf(matter)) + 4)];
    const { sand, red_sand } = TILES, wall = row("red_sand", ROW.place), tint = row("red_sand", ROW.tint), level = row("red_sand", ROW.level);
    expect(wall[0]).toBe(sand.layer); expect(level[0]).toBe(red_sand.layer);
    for (let i = 0; i < 3; i++) { expect(tint[i] * sand.mean[i]).toBeCloseTo(red_sand.mean[i], 4); expect(level[i + 1]).toBeCloseTo(1, 4); }
    // Copies of the ripples slide along them and never across. Plain sand has neither ripples nor that limit.
    expect(row("red_sand", ROW.lies).slice(1, 3)).toEqual([1, 0]); expect(row("sand", ROW.level)[0]).toBe(-1); expect(row("sand", ROW.lies).slice(1, 3)).toEqual([1, 1]);
  } finally { table.dispose(); }
});

const camera = { x: 2.5, y: 3, z: 4 };
const table = { tile(id: number) {
  if (id === BLOCK.dirt) return TILES.dirt.layer;
  if (id === BLOCK.sand) return TILES.sand.layer;
  return TILES.stone.layer;
} };
const fixture = (get: WorldView["get"]): WorldView => ({
  seed: 7, get, top: () => 0, light: () => 0, isLoaded: (x) => x >= 0,
});

describe("nearby materials", () => {
  it("avoids unloaded columns, the world boundary and buried mineral seams", () => {
    const world = fixture((x, y) => {
      if (x < 0 || y < 0 || y >= HEIGHT) throw new Error("unavailable cell");
      if (y === 0) return BLOCK.iron_ore;
      return y < 3 ? BLOCK.stone : 0;
    });
    expect(new Nearby(table).find(world, camera, 0)).toEqual(["stone", "grass_top"]);
    expect(new Nearby(table).find(world, { ...camera, y: HEIGHT - 1 }, 0)).toEqual([]);
  });

  it("gives a mined face priority, updates when a block breaks, and keeps the rest steady", () => {
    let face = BLOCK.sand;
    const world = fixture((x, y) => x === 5 && y === 3 ? face : y === 2 ? BLOCK.dirt : 0);
    const near = new Nearby(table), target = { x: 5, y: 3, z: 4 };
    expect(near.find(world, camera, 10)).toEqual(["dirt", "sand", "grass_top"]);
    expect(near.find(world, camera, 171, target)).toEqual(["sand", "dirt", "grass_top"]);
    face = BLOCK.iron_ore;
    expect(near.find(world, camera, 191, target)).toEqual(["sand", "dirt", "grass_top"]);
    expect(near.find(world, camera, 342, target)).toEqual(["ore_iron", "stone", "dirt", "grass_top"]);
    face = 0;
    expect(near.find(world, camera, 610, null)).toEqual(["dirt", "grass_top"]);
  });

  it("follows the actual floor and wall layers, with spare space for moss and fallen leaves", () => {
    const actual = new CraftTable({ when: async () => false } as unknown as Stuff);
    const find = (id: number) => new Nearby(actual).find(fixture((_, y) => y === 2 ? id : 0), camera, 0);
    try {
      for (const name of ["sandstone", "red_sandstone", "dark_stone"] as const) {
        expect(find(BLOCK[name])).toEqual(expect.arrayContaining([name, "andesite"]));
      }
      expect(find(BLOCK.red_sand)).toEqual(expect.arrayContaining(["red_sand", "sand"])); expect(find(BLOCK.sand)).not.toContain("red_sand");
      expect(find(BLOCK.forest_floor)).toContain("dead_leaves");
      expect(find(BLOCK.glass)).toEqual([]);
      expect(find(BLOCK.glass_pane)).toEqual([]);
      expect(find(BLOCK.diamond_block)).toContain("glass_smudge");
      expect(find(BLOCK.stone)).toEqual(["stone", "grass_top"]);
    } finally { actual.dispose(); }
  });

  it("keeps vegetation separate and never replaces a needed material", () => {
    const world = fixture((x, y) => y === 3 && x === 2 ? BLOCK.oak_leaves : 0);
    expect(new Nearby(table).find(world, camera, 0)).toEqual(["oak_leaves", "oak_boughs"]);
    const held: (Name | undefined)[] = Array(DETAIL.tiles).fill("dirt");
    held[1] = "clay";
    held.push("oak_leaves");
    const failed = new Set<Name>(["stone"]);
    expect(nextUpload(["dirt", "stone", "sand"], held, failed)).toEqual({ index: 1, layer: 1, name: "sand" });
    expect(nextUpload(["dirt", "clay", "sand"], held, failed)).toBeNull();
    expect(nextUpload(["stone", "oak_leaves", "fern"], held, failed)).toEqual({ index: DETAIL.tiles + 1, layer: 1, name: "fern" });
  });
});
