/**
 * The powder keg. Its force spreads from cell to cell and is used up by whatever is in the way, so a wall shelters what is behind it
 * and water takes nearly all of it. What a blast may break is asked cell by cell: a shared world says no to everything that
 * somebody has built.
 */
import { stateId } from "../contract";
import { BLOCK, blockDef, lootOf } from "../content/blocks";
import { boxOf } from "./creatures/index";
import type { Sim } from "./sim";
import { len3 } from "./num";
import { BODY, KEG, seconds } from "./tuning";
import { harm } from "./vitals";

/** [x, y, z, tick at which it goes off, who lit it]. */
export type Keg = [number, number, number, number, number];
const key = (x: number, y: number, z: number) => `${x},${y},${z}`;

/** Lights the fuse of a keg. False when it burns already, or when enough of them do. */
export function lightKeg(sim: Sim, x: number, y: number, z: number, by: number, secs: number = KEG.fuse): boolean {
  if (stateId(sim.world.get(x, y, z)) !== BLOCK.powder_keg || sim.kegs.has(key(x, y, z)) || sim.kegs.size >= KEG.most) return false;
  sim.kegs.set(key(x, y, z), [x, y, z, sim.tick + seconds(secs), by]);
  sim.emit({ type: "fuse", x, y, z, seconds: secs });
  return true;
}
/** Sets off whatever is due. A keg that was dug up in time does nothing. */
export function tendKegs(sim: Sim): void {
  if (!sim.kegs.size) return;
  let n = 0;
  for (const [k, [x, y, z, due, by]] of [...sim.kegs]) {
    if (due > sim.tick) continue;
    // A stack of them goes off within a moment, and never in one step, or everything would stand still for it.
    if (n >= KEG.pass) break;
    if (!sim.world.isLoaded(x, z)) continue;
    sim.kegs.delete(k); n++;
    if (stateId(sim.world.get(x, y, z)) === BLOCK.powder_keg) explode(sim, x, y, z, by);
  }
}

const R = Math.ceil(KEG.radius), SIDE = R * 2 + 1;
const STEPS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const;
/** How much force a cell takes on top of the way through it. */
const stops = (state: number): number => { const d = blockDef(state); return d.shape === "liquid" ? 6 : d.toughness === Infinity ? Infinity : Math.min(20, d.toughness * 0.35); };

function explode(sim: Sim, x: number, y: number, z: number, by: number): void {
  const w = sim.world, cx = x + 0.5, cy = y + 0.5, cz = z + 0.5;
  sim.setBlock(x, y, z, 0, by);
  // Bodies first, while the walls that shelter them still stand.
  const seen = (tx: number, ty: number, tz: number, d: number) => d < 0.6 || w.raycast(cx, cy, cz, (tx - cx) / d, (ty - cy) / d, (tz - cz) / d, d - 0.3) === null;
  const force = (tx: number, ty: number, tz: number) => { const d = len3(tx - cx, ty - cy, tz - cz), f = 1 - d / (KEG.radius * 2); return f <= 0 ? 0 : KEG.harm * f * f * (seen(tx, ty, tz, d) ? 1 : 0.25); };
  for (const c of [...sim.creatures]) { const h = force(c.x, c.y + boxOf(c).height / 2, c.z); if (h >= 0.5) sim.strike(c, h, cx, cz, false, by); }
  sim.eachMaker((p) => { if (!sim.mayHarm(p, by)) return; const h = force(p.x, p.y + BODY.height / 2, p.z); if (h >= 0.5) harm(sim, p, h, "blast", cx, cz, 11); });

  const left = new Float32Array(SIDE * SIDE * SIDE), at = (a: number, b: number, c: number) => ((b + R) * SIDE + c + R) * SIDE + a + R;
  left[at(0, 0, 0)] = KEG.radius * 1.25;                                 // it goes round corners, so a slant costs more steps than metres
  const edge: [number, number, number][] = [[0, 0, 0]], hit: [number, number, number][] = [];
  for (const [a, b, c] of edge) for (const [i, j, k] of STEPS) {
    const nx = a + i, ny = b + j, nz = c + k;
    if (Math.abs(nx) > R || Math.abs(ny) > R || Math.abs(nz) > R || nx * nx + ny * ny + nz * nz > KEG.radius * KEG.radius || y + ny < 1 || !w.isLoaded(x + nx, z + nz)) continue;
    const rest = left[at(a, b, c)] - 1 - stops(w.get(x + nx, y + ny, z + nz)), n = at(nx, ny, nz);
    if (!(rest > left[n])) continue;
    if (left[n] === 0) hit.push([nx, ny, nz]);
    left[n] = rest; edge.push([nx, ny, nz]);
  }
  for (const [a, b, c] of hit) {
    const px = x + a, py = y + b, pz = z + c, s = w.get(px, py, pz), d = blockDef(s);
    if (!s || d.shape === "liquid" || sim.isSiteBrazier(px, py, pz)) continue;
    if (stateId(s) === BLOCK.powder_keg) { const lit = sim.kegs.get(key(px, py, pz)), soon = sim.tick + seconds(KEG.chain); if (lit) lit[3] = Math.min(lit[3], soon); else lightKeg(sim, px, py, pz, by, KEG.chain); continue; }
    if (!sim.mayBlast(px, py, pz, by)) continue;
    const falls = sim.rng.chance(KEG.leaves) && sim.mode === "journey" ? lootOf(s, d.tool, 4, () => sim.rng.next()) : [];
    sim.breakBlock(px, py, pz, by, null);
    for (const l of falls) sim.toss(l.item, l.count, px + 0.5, py + 0.4, pz + 0.5);
  }
  sim.emit({ type: "exploded", x: cx, y: cy, z: cz, radius: KEG.radius });
}
