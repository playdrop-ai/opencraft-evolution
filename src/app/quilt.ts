/** The places a maker has seen, for the map. Kept with the save, never part of the simulation. */
import type { WorldView } from "../contract";
import { stateId } from "../contract";
import { BLOCK, blockDef } from "../content/blocks";
import { REGION_KEYS } from "../world";
import type { Sim } from "../sim";
import type { MapMark, MapView } from "../ui";
import { survey } from "./survey";

export const PATCH = 32;
/** How far a maker sees when a patch is added to the map, in blocks. */
const SIGHT = 26;
/** Enough for a walk of many hours; a save must stay small. */
const MOST = 6000;
const WATER = "water";
const KINDS: readonly string[] = [...REGION_KEYS, WATER];

type Ground = Pick<WorldView, "get" | "top" | "isLoaded"> & { regionAt(x: number, z: number): string };

export class Quilt {
  private readonly patches = new Map<string, number>();
  private readonly flags = new Map<string, MapMark>();
  /** Up to 512 KiB of shaded terrain, made on demand while the map is open. */
  private readonly charts = new Map<string, Uint8ClampedArray<ArrayBuffer>>();

  /** Sews on the patches around a place. Returns true when something new was added. */
  visit(world: Ground, x: number, z: number): boolean {
    let grew = false;
    for (let cz = Math.floor((z - SIGHT) / PATCH); cz <= Math.floor((z + SIGHT) / PATCH); cz++) for (let cx = Math.floor((x - SIGHT) / PATCH); cx <= Math.floor((x + SIGHT) / PATCH); cx++) {
      const key = `${cx}.${cz}`, mx = (cx + 0.5) * PATCH, mz = (cz + 0.5) * PATCH;
      if (this.patches.has(key) || this.patches.size >= MOST || !world.isLoaded(mx, mz)) continue;
      const wet = blockDef(world.get(mx, world.top(mx, mz), mz)).shape === "liquid";
      const kind = KINDS.indexOf(wet ? WATER : world.regionAt(mx, mz));
      if (kind < 0) continue;
      this.patches.set(key, kind); grew = true;
    }
    return grew;
  }

  /** What the map page shows. `yaw` follows the camera. */
  view(sim: Sim, yaw: number): MapView {
    const p = sim.player, seen = (x: number, z: number) => this.patches.has(`${Math.floor(x / PATCH)}.${Math.floor(z / PATCH)}`);
    const marks: MapMark[] = [];
    let budget = 4;
    for (const w of sim.waylamps) if (w.state === "lit" || seen(w.x, w.z)) marks.push({ kind: w.state === "lit" ? "waylampLit" : "waylampDark", x: w.x + 0.5, z: w.z + 0.5 });
    // Whoever has touched no bed yet wakes where the world began.
    marks.push({ kind: p.home.x === p.camp.x && p.home.z === p.camp.z ? "start" : "camp", x: p.home.x, z: p.home.z }, ...this.flags.values());
    if (p.fallen) marks.push({ kind: "lost", x: p.fallen.x, z: p.fallen.z });
    return {
      cell: PATCH, found: this.patches.size, marks, player: { x: p.x, z: p.z, yaw },
      surface: (cx, cz) => {
        const key = `${cx}.${cz}`;
        if (!this.patches.has(key)) return null;
        const known = this.charts.get(key);
        if (known) return known;
        const x = cx * PATCH, z = cz * PATCH;
        if (!sim.world.isLoaded(x, z)) return null;
        if (!budget) return undefined;
        const tile = survey(sim.world, x, z, PATCH);
        if (tile) {
          budget--;
          if (this.charts.size >= 128) this.charts.delete(this.charts.keys().next().value!);
          this.charts.set(key, tile);
        }
        return tile;
      },
      region: (cx, cz) => { const k = this.patches.get(`${cx}.${cz}`); return k === undefined ? null : KINDS[k]; },
    };
  }

  /** The room's snapshot already contains flags that were placed before we joined. */
  shared(world: Pick<import("../world").WorldClient, "forPlaced">): void {
    this.flags.clear();
    world.forPlaced(BLOCK.signal_flag, (x, y, z, state) => this.blockChanged(x, y, z, state));
  }

  /** Signal flags are marks a maker sets on purpose, so they follow the blocks. */
  blockChanged(x: number, y: number, z: number, state: number): void {
    this.charts.delete(`${Math.floor(x / PATCH)}.${Math.floor(z / PATCH)}`);
    const name = `${x}.${y}.${z}`;
    if (stateId(state) === BLOCK.signal_flag) this.flags.set(name, { kind: "flag", x: x + 0.5, z: z + 0.5 }); else this.flags.delete(name);
  }

  save(): { patches: string; flags: string[] } {
    return { patches: [...this.patches].map(([key, kind]) => `${key}.${kind}`).join(" "), flags: [...this.flags.keys()] };
  }
  load(saved: unknown): void {
    const s = saved as { patches?: unknown; flags?: unknown } | null | undefined;
    if (typeof s?.patches === "string") for (const p of s.patches.split(" ")) {
      const [cx, cz, kind] = p.split(".").map(Number);
      if ([cx, cz, kind].every(Number.isInteger) && KINDS[kind]) this.patches.set(`${cx}.${cz}`, kind);
    }
    if (Array.isArray(s?.flags)) for (const name of s.flags) {
      const [x, y, z] = String(name).split(".").map(Number);
      if ([x, y, z].every(Number.isInteger)) this.flags.set(String(name), { kind: "flag", x: x + 0.5, z: z + 0.5 });
    }
  }
}
