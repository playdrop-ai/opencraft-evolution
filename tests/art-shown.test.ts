/** Which drawing a block shows on which side, and the colours that everything else takes from the drawings. */
import { describe, expect, it } from "vitest";
import { CRYSTAL_GLOW, DEAD_GLASS, LAMP_LIGHT, SPRING_LIGHT, inkOf, itemTones, linearOf, surfaceFor } from "../src/art/bible";
import { hexToBytes } from "../src/art/color";
import { LAND_NAMES, LAYER_COUNT, PLACES, carriedOn } from "../src/art/layers";
import { placeOnTile, shownOn, unturned, type Shown } from "../src/art/shown";
import { BLOCK, BLOCKS, blockDef } from "../src/content/blocks";
import { ITEMS } from "../src/content/items";
import { AXIS_X, AXIS_Y, AXIS_Z, V_DIMMED, V_DOOR_TOP, V_HEAD, V_OPEN, V_WET } from "../src/world/variants";

const on = (key: string, face: number, v = 0): Shown => shownOn(blockDef(BLOCK[key]), v, face), tiles = (key: string, v = 0): string[] => [0, 1, 2, 3, 4, 5].map((f) => on(key, f, v).tile);
const X = 0, W = 1, TOP = 2, FOOT = 3, S = 4, N = 5;

describe("the sides of blocks", () => {
  it("give grass a green top, dirt below and a side of its own", () => {
    expect(tiles("grass_block")).toEqual(["grass_side", "grass_side", "grass_top", "dirt", "grass_side", "grass_side"]);
    expect(on("snowy_grass", TOP).tile).toBe("snow"); expect(on("sandstone", TOP).tile).not.toBe(on("sandstone", S).tile);
  });
  it("show the rings at the two ends of a log and the bark along it, whichever way it lies", () => {
    for (const [axis, ends] of [[AXIS_Y, [TOP, FOOT]], [AXIS_X, [X, W]], [AXIS_Z, [S, N]]] as const) for (let f = 0; f < 6; f++) expect(on("oak_log", f, axis).tile, `axis ${axis} face ${f}`).toBe((ends as readonly number[]).includes(f) ? "oak_rings" : "oak_bark");
    // Bark runs along the log: the tile lies down where the axis runs to the side.
    expect(on("oak_log", S, AXIS_X).turn % 2).toBe(1); expect(on("oak_log", TOP, AXIS_X).turn % 2).toBe(1); expect(on("oak_log", TOP, AXIS_Z).turn % 2).toBe(0);
  });
  it("turn the mouth of a furnace and the lock of a chest to one side only, and light the mouth", () => {
    for (let facing = 0; facing < 4; facing++) for (const [key, front, cold] of [["furnace", "furnace_lit", "furnace_front"], ["chest", "chest_front", null]] as const) {
      expect(tiles(key, facing).filter((t) => t === front), key).toHaveLength(1); expect(tiles(key, facing).indexOf(front)).toBe([X, W, S, N][facing]);
      if (cold) expect(tiles(key, facing | V_DIMMED).filter((t) => t === cold)).toHaveLength(1);
    }
  });
  it("show both halves of beds and doors, and the handle away from the hinge on both faces of a leaf", () => {
    expect(on("bed", TOP, V_HEAD).tile).toBe("bed_head"); expect(on("bed", TOP).tile).toBe("bed_foot");
    for (let v = 0; v < 4; v++) expect(on("oak_door", v < 2 ? X : S, v).mirror, "a leaf has its handle at the same end from both sides").toBe(!on("oak_door", v < 2 ? W : N, v).mirror);
    for (let v = 0; v < 4; v++) for (const open of [0, V_OPEN]) {
      expect(on("oak_door", S, v | open | V_DOOR_TOP).tile).toBe("oak_door_top"); expect(on("oak_door", S, v | open).tile).toBe("oak_door_foot");
    }
  });
  it("follow the state: wet ground, stages of wheat, slabs in the stuff they are cut from", () => {
    expect(on("farmland", TOP, V_WET).tile).toBe("farmland_wet"); expect(on("farmland", TOP).tile).toBe("farmland_dry");
    expect(new Set([0, 1, 2, 3, 4, 5, 6, 7].map((v) => on("wheat", 6, v).tile)).size).toBe(8);
    for (const [part, whole] of [["oak_slab", "oak_planks"], ["oak_stairs", "oak_planks"], ["cobblestone_slab", "cobblestone"], ["cobblestone_wall", "cobblestone"], ["brick_stairs", "bricks"]] as const) expect(tiles(part), part).toEqual(tiles(whole));
  });
  it("turn wide ground from cell to cell, but nothing that has an up or a joint", () => {
    for (const key of ["dirt", "sand", "gravel", "stone"]) expect(on(key, TOP).loose, key).toBeGreaterThan(1);
    for (const key of ["oak_planks", "bricks", "stone_bricks", "bookshelf", "chest", "crafting_table"]) expect(on(key, S).loose, key).toBe(0);
    for (const key of ["grass_block", "coal_ore", "short_grass"]) expect(on(key, S).loose, `${key}: left for right only`).toBeLessThan(2);
  });
  it("put the first row of a drawing up on walls and to the north on tops", () => {
    expect(placeOnTile(S, 0.1, 0.9)).toEqual([0.1, expect.closeTo(0.1, 9)]); expect(placeOnTile(X, 0.1, 0.9)[0]).toBeCloseTo(0.9, 9); expect(placeOnTile(TOP, 0.2, 0.3)).toEqual([0.2, 0.3]);
    let p: [number, number] = [0.1, 0.2]; for (let k = 0; k < 4; k++) p = unturned({ turn: 1, mirror: false }, ...p); expect(p[0]).toBeCloseTo(0.1, 9); expect(p[1]).toBeCloseTo(0.2, 9);
  });
});

describe("the layer table", () => {
  it("has one layer for every drawing in use, within the 256 that every graphics card has", () => {
    expect(PLACES.size).toBe(LAND_NAMES.length); expect(LAYER_COUNT).toBe(LAND_NAMES.length); expect(LAYER_COUNT).toBeLessThanOrEqual(256);
    for (const b of BLOCKS) if (b.id) for (let f = 0; f < 6; f++) expect(PLACES.has(carriedOn(b.id, f).tile), `${b.key} ${f}`).toBe(true);
  });
});

describe("colours taken from the drawings", () => {
  const luma = (hex: string): number => { const [r, g, b] = hexToBytes(hex); return 0.3 * r + 0.59 * g + 0.11 * b; };
  it("give every block and every item four tones from dark to light", () => {
    for (const b of BLOCKS) if (b.id) for (const slot of ["side", "top", "bottom"] as const) { const s = surfaceFor(b.key, slot); for (let i = 1; i < 4; i++) expect(luma(s.tones[i]), `${b.key} ${slot}`).toBeGreaterThanOrEqual(luma(s.tones[i - 1]) - 0.6); expect(s.accent).toMatch(/^#[0-9a-f]{6}$/); for (const v of [s.rough, s.metal, s.relief]) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); } }
    for (const d of ITEMS) for (const t of itemTones(d.key)) expect(t, d.key).toMatch(/^#[0-9a-f]{6}$/);
    expect(inkOf("oak_planks").family).toBe("wood");
  });
  it("name the grain of an ore and not its stone, and a far meadow green", () => {
    const [r, g, b] = hexToBytes(surfaceFor("gold_ore").accent); expect(r).toBeGreaterThan(b + 80); expect(g).toBeGreaterThan(b + 40);
    const [lr, lg, lb] = linearOf("grass_block", "top"); expect(lg).toBeGreaterThan(lr * 1.2); expect(lg).toBeGreaterThan(lb * 2);
  });
  it("name one light for lamps, one for springs, one for dead glass and one for each crystal", () => {
    const [r, g, b] = hexToBytes(LAMP_LIGHT), spring = hexToBytes(SPRING_LIGHT); expect(r).toBeGreaterThan(g); expect(g).toBeGreaterThan(b); expect(spring[1]).toBeGreaterThan(spring[0] + 70);
    for (let i = 1; i < 4; i++) expect(luma(DEAD_GLASS[i])).toBeGreaterThan(luma(DEAD_GLASS[i - 1]) + 20);
    for (const [key, { color, strength }] of Object.entries(CRYSTAL_GLOW)) { expect(BLOCK[key], key).toBeDefined(); expect(color).toMatch(/^#[0-9a-f]{6}$/); expect(strength).toBeGreaterThan(0); }
  });
});
