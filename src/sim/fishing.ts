/** A cast lives on the maker. It never changes a liquid cell and leaves no unattended traps in a saved world. */
import { stateId, type FishingLine } from "../contract";
import { addItem } from "./inventory";
import { eyeHeight, type Maker } from "./maker";
import type { Sim } from "./sim";
import { CAST_TIME, biting, seconds } from "./tuning";
import { isFalling, liquidLevel, WATER } from "./variants";
import { wear } from "./vitals";
import { liquidAhead } from "./water-ray";

function openWater(sim: Sim, x: number, y: number, z: number): boolean {
  const s = sim.world.get(x, y, z);
  return stateId(s) === WATER && !isFalling(s) && liquidLevel(s) === 0 && sim.world.get(x, y + 1, z) === 0;
}

function splash(sim: Sim, p: Maker, at: FishingLine, strength: number): void {
  sim.emit({ type: "splash", x: at.x, y: at.y, z: at.z, by: p.id, strength });
}

/** Cast against the visible surface. A rock between the rod and a lake stops the cast. */
export function cast(sim: Sim, p: Maker, d: readonly [number, number, number], reach: number): void {
  const y = p.y + eyeHeight(p);
  const obstruction = sim.world.raycast(p.x, y, p.z, ...d, reach);
  const cell = liquidAhead(sim, p, d, obstruction?.distance ?? reach);
  if (!cell || y <= cell.y + 0.9 || !openWater(sim, cell.x, cell.y, cell.z)) { sim.say("fish_water"); return; }
  const x = cell.x + 0.5, z = cell.z + 0.5;
  const school = sim.creatures.some((a) => a.kind === "fish" && a.health > 0 && Math.hypot(a.x - x, a.y - cell.y, a.z - z) < 5);
  const variation = Math.abs((cell.x * 17 + cell.z * 31 + sim.tick) % 101) / 100;
  p.fishing = { x, y: cell.y + 0.9, z, age: 0, wait: seconds((school ? 2.6 : 4.8) + variation * 1.6) };
  sim.gesture(p, "place", 0.28);
  sim.say("fish_wait");
}

/** A missed strike leaves the float in place. Moving too far, closing the water or stowing the rod ends the cast. */
export function tendLine(sim: Sim, p: Maker, reach: number, pressing: boolean): void {
  const line = p.fishing;
  if (!line) return;
  const { x, y, z } = line;
  const eye = p.y + eyeHeight(p), dx = x - p.x, dy = y - eye, dz = z - p.z;
  const far = Math.hypot(dx, dy, dz);
  const snagged = (pressing || line.age % seconds(0.25) === 0) && far > 0 &&
    sim.world.raycast(p.x, eye, p.z, dx / far, dy / far, dz / far, far);
  if (!reach || far > reach + 1 || snagged || !openWater(sim, Math.floor(x), Math.floor(y), Math.floor(z))) {
    p.fishing = null;
    if (reach) sim.say("fish_left");
    return;
  }
  const before = biting(line);
  if (before && pressing) return; // A press on the last visible tick still counts.
  line.age++;
  if (line.age === CAST_TIME) splash(sim, p, line, 0.22);
  if (!before && biting(line)) splash(sim, p, line, 0.72);
}

export function reel(sim: Sim, p: Maker): void {
  const line = p.fishing;
  if (!line) return;
  p.fishing = null;
  sim.gesture(p, "place", 0.24);
  if (!biting(line)) { sim.say("fish_left"); return; }
  // The browser can predict the cast and dip. Only solo and the room award a catch.
  if (sim.rules !== "all") return;
  splash(sim, p, line, 0.9);
  wear(sim, p, p.slot);
  if (addItem(p.slots, "raw_trout", 1)) sim.toss("raw_trout", 1, p.x, p.y + 0.8, p.z);
  else sim.gained("raw_trout", 1);
  sim.say("fish_caught");
}
