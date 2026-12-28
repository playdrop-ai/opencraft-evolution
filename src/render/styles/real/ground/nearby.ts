/** Choose the material being worked, then nearby exposed surfaces in a stable order. */
import { HEIGHT, stateId, type Vec3, type WorldView } from "../../../../contract";
import { BLOCK, BLOCKS } from "../../../../content/blocks";
import { LEAVES, MATTER, MATTERS, ORE, PLANTS, PLANT_KINDS, type PlantKind } from "../../../../world/matter";
import { DETAIL, type Name } from "../near-photos";
import { TILE_NAMES } from "../photo-layers";
import { TILES, type CardName } from "../stuff-table";
import type { CraftTable } from "./craft";
import { ORES } from "./minerals";
import { levelOf, pictureOf, takesMoss } from "./maps";

const LEAF: CardName[][] = [[], ["oak_leaves", "oak_boughs"], ["birch_leaves", "birch_boughs"], ["spruce_leaves", "spruce_boughs"]];
// Only recipes using a frond or twig read a photo. Wheat and grass use shaped blades.
const PLANT: Partial<Record<PlantKind, CardName>> = {
  fern: "fern", carrot: "fern", berry: "oak_leaves",
  sapling: "oak_leaves", sapling_birch: "birch_leaves", sapling_spruce: "spruce_leaves",
};
const floor = MATTERS.map((name, i) => i ? levelOf(pictureOf(name).name) : null);
const moss = MATTERS.map(takesMoss);
const RADIUS = 6;
const around: { x: number; y: number; z: number; d: number }[] = [];
for (let x = -RADIUS; x <= RADIUS; x++) for (let y = -RADIUS; y <= RADIUS; y++) for (let z = -RADIUS; z <= RADIUS; z++) {
  const d = x * x + y * y + z * z;
  if (d <= RADIUS * RADIUS) around.push({ x, y, z, d });
}
around.sort((a, b) => a.d - b.d);
const solid = BLOCKS.map((block) => block.bucket === "opaque" && block.shape === "cube");

function exposed(world: WorldView, x: number, y: number, z: number): boolean {
  const open = (a: number, b: number, c: number) => b >= HEIGHT ||
    (b >= 0 && world.isLoaded(a, c) && !solid[stateId(world.get(a, b, c))]);
  return open(x, y + 1, z) || open(x, y - 1, z) || open(x + 1, y, z) || open(x - 1, y, z) || open(x, y, z + 1) || open(x, y, z - 1);
}

export class Nearby {
  private readonly seen = new Uint8Array(BLOCKS.length);
  private readonly names: Name[] = [];
  private x = NaN; private y = NaN; private z = NaN;
  private due = 0;
  private aimed = 0;
  constructor(private readonly table: Pick<CraftTable, "tile">) {}

  find(world: WorldView, at: Vec3, now: number, target?: Vec3 | null): readonly Name[] {
    const x = Math.floor(at.x), y = Math.floor(at.y), z = Math.floor(at.z);
    if (now < this.due) return this.names;
    const read = (a: number, b: number, c: number) => b >= 0 && b < HEIGHT && world.isLoaded(a, c) ? stateId(world.get(a, b, c)) : 0;
    const aimed = target ? read(target.x, target.y, target.z) : 0;
    if (x === this.x && y === this.y && z === this.z && this.aimed === aimed && now < this.due + 600) return this.names;
    this.aimed = aimed;
    this.due = now + 160; this.x = x; this.y = y; this.z = z;
    const names = this.names;
    names.length = 0; this.seen.fill(0);
    let tiles = 0, cards = 0, mossy = false, litter = false;
    const add = (name: Name | undefined | null) => {
      if (!name || names.includes(name)) return;
      if (name in TILES) {
        if (tiles === DETAIL.tiles) return;
        tiles++;
      } else {
        if (cards === DETAIL.cards) return;
        cards++;
      }
      names.push(name);
    };
    const include = (id: number) => {
      this.seen[id] = 1;
      if (BLOCKS[id].bucket === "glass") return;
      if (LEAVES[id]) { for (const leaf of LEAF[LEAVES[id]]) add(leaf); }
      else if (PLANTS[id]) add(PLANT[PLANT_KINDS[PLANTS[id]]]);
      else {
        const matter = MATTER[id];
        add(ORES[ORE[id]]);
        add(floor[matter]);
        mossy ||= moss[matter] && y < 92 + RADIUS;
        litter ||= MATTERS[matter] === "forest_floor";
        if (id === BLOCK.vines) add("birch_leaves");
        add(TILE_NAMES[this.table.tile(id, 0)]);
        add(TILE_NAMES[this.table.tile(id, 1)]);
        add(TILE_NAMES[this.table.tile(id, 2)]);
      }
    };
    if (aimed && aimed < this.seen.length && BLOCKS[aimed].bucket !== "liquid") include(aimed);
    for (const p of around) {
      const a = x + p.x, b = y + p.y, c = z + p.z;
      const id = read(a, b, c);
      if (!id || id >= this.seen.length || this.seen[id] || BLOCKS[id].bucket === "liquid") continue;
      if (solid[id] && !exposed(world, a, b, c)) continue;
      include(id);
      if (names.length === DETAIL.cards + DETAIL.tiles) break;
    }
    // Overlays use spare slots only. A player building on moss still gets the selected block first.
    if (mossy) add("grass_top");
    if (litter) add("dead_leaves");
    return names;
  }
}
