/**
 * Finds the quiet things that go on around the camera: water that drips from cave ceilings, and crystals and lamps that show
 * a grain of the dust about them. It walks a box of cells, a few a frame, and remembers what
 * it finds. Which cell drips, and when, follows from its place alone.
 */
import type { WorldView } from "../../contract";
import { CRYSTAL_GLOW } from "../../art/bible";
import { BLOCK, blockDef } from "../../content/blocks";
import { V_DIMMED } from "../../world/variants";
import { stateVariant } from "../../contract";

export type SpringKind = "drip" | "crystal" | "lamp";
export interface Spring { kind: SpringKind; x: number; y: number; z: number; /** Seconds between two, and where in that time it starts. */ every: number; phase: number; turn: number; state: number; live: boolean }

const WIDE = 28, TALL = 14, CELLS = WIDE * WIDE * TALL;
export const SPRINGS = 40;
/** 0..1 from a cell. */
export function chance(x: number, y: number, z: number, salt = 0): number {
  let h = Math.imul(x | 0, 0x5f356495) ^ Math.imul(y | 0, 0x32c5a9d3) ^ Math.imul(z | 0, 0x41c64e6d) ^ Math.imul(salt + 7, 0x2545f491);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}
const CRYSTALS: ReadonlySet<number> = new Set(Object.keys(CRYSTAL_GLOW).map((key) => BLOCK[key]));

/** What goes on in a cell, or null. A ceiling needs rock above, dark air and some depth to fall through. */
export function springAt(w: WorldView, x: number, y: number, z: number): { kind: SpringKind; every: number } | null {
  const s = w.get(x, y, z);
  if (s === 0) {
    if (chance(x, y, z) > 0.045 || w.light(x, y, z) >> 12 > 1) return null;
    const above = blockDef(w.get(x, y + 1, z));
    if (above.family !== "rock" && above.family !== "seam" && above.family !== "earth") return null;
    for (let d = 1; d <= 3; d++) if (w.get(x, y - d, z) !== 0) return null;
    return { kind: "drip", every: 2.2 + chance(x, y, z, 1) * 5 };
  }
  const id = s & 0x3ff;
  if (CRYSTALS.has(id)) {
    if (chance(x, y, z) > 0.4) return null;
    return w.get(x + 1, y, z) === 0 || w.get(x - 1, y, z) === 0 || w.get(x, y + 1, z) === 0 || w.get(x, y, z + 1) === 0 || w.get(x, y, z - 1) === 0 ? { kind: "crystal", every: 1.1 + chance(x, y, z, 1) * 2.2 } : null;
  }
  const b = blockDef(s);
  if ((b.shape === "lamp" || b.shape === "torch" || b.key === "campfire") && b.glow[0] > 0 && !(stateVariant(s) & V_DIMMED)) return { kind: "lamp", every: b.key === "waylamp_lit" ? 0.3 : 0.75 + chance(x, y, z, 1) * 0.7 };
  return null;
}

export class Scout {
  readonly springs: Spring[] = Array.from({ length: SPRINGS }, () => ({ kind: "drip", x: 0, y: 0, z: 0, every: 1, phase: 0, turn: 0, state: 0, live: false }));
  private at = 0;
  /** Looks at `cells` cells, and forgets what is gone or too far. */
  look(w: WorldView, cx: number, cy: number, cz: number, time: number, cells = 170): void {
    const x0 = (Math.floor(cx) | 0) - WIDE / 2, y0 = (Math.floor(cy) | 0) - 5, z0 = (Math.floor(cz) | 0) - WIDE / 2;
    for (let n = 0; n < cells; n++) {
      this.at = (this.at + 4561) % CELLS;                    // no common factor with the box: every cell gets its turn
      const x = x0 + (this.at % WIDE), z = z0 + (((this.at / WIDE) | 0) % WIDE), y = y0 + ((this.at / (WIDE * WIDE)) | 0);
      const s = w.get(x, y, z);
      if (s === 0 && chance(x, y, z) > 0.045) continue;
      const found = springAt(w, x, y, z);
      if (found) this.keep(found.kind, found.every, x, y, z, s, time);
    }
    for (const s of this.springs) if (s.live && (Math.abs(s.x - cx) > WIDE * 0.6 || Math.abs(s.z - cz) > WIDE * 0.6 || Math.abs(s.y - cy) > TALL || w.get(s.x, s.y, s.z) !== s.state)) s.live = false;
  }
  private keep(kind: SpringKind, every: number, x: number, y: number, z: number, state: number, time: number): void {
    let free: Spring | null = null;
    for (const s of this.springs) { if (s.live) { if (s.x === x && s.y === y && s.z === z) return; } else free ??= s; }
    if (!free) return;
    free.kind = kind; free.every = every; free.x = x; free.y = y; free.z = z; free.state = state; free.live = true;
    free.phase = chance(x, y, z, 2) * every;
    free.turn = Math.floor((time + free.phase) / every);
  }
  /** Calls `give` for each spring whose turn has come. */
  due(time: number, give: (s: Spring) => void): void {
    for (const s of this.springs) {
      if (!s.live) continue;
      const turn = Math.floor((time + s.phase) / s.every);
      if (turn !== s.turn) { s.turn = turn; give(s); }
    }
  }
}
