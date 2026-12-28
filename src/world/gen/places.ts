/**
 * Small places a walk leads past: a cottage without its roof, a broken watchtower, a temple in the sand, a hut on stilts,
 * and a camp somebody has just left. Each has a chest, and a reason to look inside. They are pure functions of the plan, so
 * every chunk they reach into builds its own part of the same place.
 *
 * Models are written looking toward +X: `a` runs to the front, `b` to its right, `h` up from the first cell over the ground.
 */
import { makeState } from "../../contract";
import { BLOCK } from "../../content/blocks";
import { hash3, rand3 } from "../hash";
import { FACING_X, FACING_Z, V_DIMMED, V_HEAD, V_UPPER, opposite, withFacing, type Facing } from "../variants";
import type { Canvas } from "./canvas";
import type { Landmark } from "./layout";
import { CANYON, PEAKS, TAIGA } from "./regions";
import { lying } from "./towers";

const B = BLOCK;

/** Writes in the turned frame of one place. */
class Site {
  private readonly fx: number; private readonly fz: number;
  constructor(private readonly c: Canvas, readonly l: Landmark) { this.fx = FACING_X[l.facing]; this.fz = FACING_Z[l.facing]; }
  set(a: number, b: number, h: number, state: number): void { this.c.set(this.l.x + a * this.fx - b * this.fz, this.l.y + 1 + h, this.l.z + a * this.fz + b * this.fx, state); }
  get(a: number, b: number, h: number): number { return this.c.get(this.l.x + a * this.fx - b * this.fz, this.l.y + 1 + h, this.l.z + a * this.fz + b * this.fx); }
  /** A block that looks along the model's own directions: 0 front, 1 back, 2 right, 3 left. */
  facing(id: number, side: 0 | 1 | 2 | 3, extra = 0): number {
    const f = this.l.facing, right = (f === 0 ? 2 : f === 1 ? 3 : f === 2 ? 1 : 0) as Facing;
    return withFacing(id, side === 0 ? f : side === 1 ? opposite(f) : side === 2 ? right : opposite(right), extra);
  }
  dice(a: number, b: number, h: number): number { return rand3(this.l.seed, a, h, b); }
  /** A log that lies from back to front, or from left to right. */
  beam(log: number, along: boolean): number { return lying(log, along === (this.fx !== 0)); }
}

export function buildPlace(c: Canvas, l: Landmark): void {
  const s = new Site(c, l);
  switch (l.kind) {
    case "house": return house(s);
    case "watch": return watch(s);
    case "shrine": return shrine(s);
    case "hut": return hut(s);
    case "camp": return camp(s);
    case "cave": return;
  }
}

/** Where the smoke of a place rises, or null. Whoever draws it asks the world first whether the fire is still there. */
export function smokeOf(l: Landmark): [number, number, number] | null { return l.kind === "camp" ? [l.x, l.y + 1, l.z] : null; }

/** Walls of cobble with a frame of logs. The roof has fallen in, and grass grows where the floor is gone. */
function house(s: Site): void {
  const wood = s.l.region === TAIGA || s.l.region === PEAKS ? "spruce" : s.l.seed & 64 ? "birch" : "oak", log = B[`${wood}_log`], planks = B[`${wood}_planks`];
  for (let a = -3; a <= 3; a++) for (let b = -4; b <= 4; b++) {
    const edge = Math.abs(a) === 3 || Math.abs(b) === 4, corner = Math.abs(a) === 3 && Math.abs(b) === 4;
    if (!edge) { if (s.dice(a, b, -1) < 0.72) s.set(a, b, -1, planks); continue; }
    // The wall stands highest at the back and has crumbled toward the front.
    const tall = corner ? 4 - (a > 0 && b > 0 ? 2 : 0) : Math.max(1, Math.round(3.4 - (a + 3) * 0.28 - s.dice(a, b, 8) * 1.6));
    s.set(a, b, -1, B.cobblestone);
    for (let h = 0; h < tall; h++) s.set(a, b, h, corner ? log : s.dice(a, b, h) < 0.35 ? B.mossy_cobblestone : B.cobblestone);
    if (a === 3 && Math.abs(b) <= 0) for (let h = 0; h < 4; h++) s.set(a, b, h, 0);
    if (Math.abs(b) === 4 && a === 0 && tall > 1) s.set(a, b, 1, B.glass_pane);
  }
  // One beam still spans the back, with what is left of the roof on it.
  for (let b = -3; b <= 3; b++) { s.set(-3, b, 3, s.beam(log, false)); if (s.dice(1, b, 7) > 0.8) continue; s.set(-3, b, 4, planks); if (s.dice(0, b, 7) < 0.8) s.set(-2, b, 4, makeState(B[`${wood}_slab`])); }
  s.set(-2, -3, 0, s.facing(B.chest, 0)); s.set(-2, 3, 0, s.facing(B.furnace, 0, V_DIMMED)); s.set(-2, 2, 0, B.crafting_table); s.set(-2, -2, 0, B.bookshelf);
  s.set(5, 2, 0, B.hay_bale);
}

/** A square tower of five by five, broken off at a slant. A ladder leads up to what is left of its floor. */
function watch(s: Site): void {
  const stone = [B.stone_bricks, B.cobblestone, B.mossy_stone_bricks];
  for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
    const wall = Math.abs(a) === 2 || Math.abs(b) === 2, tall = 9 - Math.max(0, a + 2) - (b > 0 ? b : 0) + Math.floor(s.dice(a, b, 20) * 2);
    s.set(a, b, -1, B.cobblestone);
    if (!wall) { for (let h = 0; h < 9; h++) s.set(a, b, h, 0); if (!(a === -1 && b === -1) && s.dice(a, b, 21) < 0.85) s.set(a, b, 4, B.oak_planks); continue; }
    for (let h = 0; h < tall; h++) s.set(a, b, h, stone[hash3(s.l.seed, a, h, b) % 3]);
    if (h_window(a, b)) s.set(a, b, 6, 0);
  }
  s.set(2, 0, 0, 0); s.set(2, 0, 1, 0);
  for (let h = 0; h < 5; h++) s.set(-1, -1, h, s.facing(B.ladder, 0));
  s.set(-1, 1, 5, s.facing(B.chest, 0)); s.set(1, 1, 0, s.facing(B.chest, 1));
  for (const [a, b, h] of [[4, 1, 0], [3, 3, 0], [4, 3, 0], [3, -2, 0]] as const) s.set(a, b, h, h ? B.cobblestone : stone[(a + b) & 1 ? 1 : 2]);
  s.set(3, 1, 0, B.stone_brick_slab);
}
const h_window = (a: number, b: number): boolean => (a === -2 && b === 0) || (Math.abs(b) === 2 && a === 0);

/** Three steps of sandstone up to a small open temple. What it kept lies under a lid in its middle. */
function shrine(s: Site): void {
  const red = s.l.region === CANYON, stone = red ? B.red_sandstone : B.sandstone, other = red ? B.sandstone : B.red_sandstone;
  for (let a = -6; a <= 6; a++) for (let b = -6; b <= 6; b++) {
    const far = Math.max(Math.abs(a), Math.abs(b));
    if (far > 6 || (far === 6 && s.dice(a, b, 30) < 0.4)) continue;
    s.set(a, b, -1, stone);
    if (far <= 5) s.set(a, b, 0, far === 5 && Math.abs(b) <= 1 && a > 0 ? s.facing(B.sandstone_stairs, 1) : stone);
    if (far <= 4) s.set(a, b, 1, far === 4 && Math.abs(b) <= 1 && a > 0 ? s.facing(B.sandstone_stairs, 1) : far === 2 ? other : stone);
    for (let h = 2; h < 8; h++) s.set(a, b, h, 0);
  }
  for (const [a, b, tall] of [[3, 3, 4], [-3, 3, 4], [-3, -3, 4], [3, -3, 2]] as const) for (let h = 2; h < 2 + tall; h++) s.set(a, b, h, h === 2 ? other : stone);
  for (let k = -3; k <= 3; k++) { s.set(-3, k, 6, stone); if (k <= 1) s.set(k, 3, 6, stone); if (Math.abs(k) < 3) s.set(k, 0, 6, makeState(B.sandstone_slab)); }
  s.set(0, 0, 1, B.sandstone_slab); s.set(0, 0, 0, s.facing(B.chest, 0));
  s.set(-2, 0, 2, makeState(B.brazier, V_DIMMED));
}

/** Boards on four posts over the mud, under a roof of thatch. */
function hut(s: Site): void {
  for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) {
    const post = Math.abs(a) === 2 && Math.abs(b) === 2, wall = !post && Math.max(Math.abs(a), Math.abs(b)) === 2, inside = Math.max(Math.abs(a), Math.abs(b)) < 2;
    if (post) for (let h = -4; h < 6; h++) s.set(a, b, h, B.spruce_log);
    if (Math.max(Math.abs(a), Math.abs(b)) <= 2 && !post) s.set(a, b, 2, B.spruce_planks);
    if (wall) { const gap = a === 2 && b === 0; for (let h = 3; h < 6; h++) s.set(a, b, h, gap && h < 5 ? 0 : h === 4 && (a === 0 || b === 0) ? B.spruce_fence : B.spruce_planks); }
    if (inside) for (let h = 3; h < 6; h++) s.set(a, b, h, 0);
    s.set(a, b, 6, B.thatch); if (Math.max(Math.abs(a), Math.abs(b)) <= 2) s.set(a, b, 7, B.thatch); if (inside) s.set(a, b, 8, B.thatch);
  }
  // A landing with a ladder at the front.
  for (let b = -1; b <= 1; b++) s.set(3, b, 2, B.spruce_planks);
  for (let h = -1; h <= 2; h++) { s.set(4, 0, h, s.facing(B.ladder, 0)); if (h < 2) s.set(3, 0, h, B.spruce_log); }
  s.set(-1, -1, 3, s.facing(B.chest, 0)); s.set(-1, 1, 3, B.crafting_table); s.set(0, 0, 5, makeState(B.lantern, V_UPPER));
}

/** A fire that still burns, a lean-to of wool or thatch with a bed under it, logs to sit on and a chest. */
function camp(s: Site): void {
  const cloth = s.l.region === TAIGA || s.l.region === PEAKS ? B.thatch : [B.red_wool, B.white_wool, B.yellow_wool, B.blue_wool, B.green_wool][(s.l.seed >>> 3) % 5];
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) s.set(a, b, -1, a || b ? (s.dice(a, b, 40) < 0.6 ? B.coarse_dirt : B.gravel) : B.cobblestone);
  s.set(0, 0, 0, s.facing(B.campfire, 0));
  for (let b = -2; b <= 0; b++) {
    s.set(3, b, 0, s.beam(B.oak_log, false));
    s.set(-5, b, 0, cloth); s.set(-4, b, 1, cloth); s.set(-3, b, 2, cloth);
  }
  for (const b of [-3, 1]) { s.set(-3, b, 0, B.oak_fence); s.set(-3, b, 1, B.oak_fence); s.set(-3, b, 2, cloth); s.set(-4, b, 1, cloth); s.set(-5, b, 0, cloth); }
  s.set(-4, 0, 0, s.facing(B.bed, 3)); s.set(-4, -1, 0, s.facing(B.bed, 3, V_HEAD));
  s.set(-4, -2, 0, s.facing(B.chest, 0)); s.set(1, 4, 0, B.crafting_table); s.set(0, 4, 0, s.beam(B.oak_log, true));
  s.set(-1, -4, 0, B.oak_fence); s.set(-1, -4, 1, B.lantern);
}
