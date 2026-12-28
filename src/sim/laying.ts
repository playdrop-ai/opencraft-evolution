/**
 * Setting blocks down. One plan says where a held block would go, how it would stand and what is in its way. Placing, the
 * marks that show a block before it is set, and the rows a held button draws all ask that same plan, so they cannot differ.
 */
import type { BlockState, Face } from "../contract";
import { makeState, stateId, stateVariant } from "../contract";
import { BLOCK, blockDef, standsOn, type Shape } from "../content/blocks";
import { placedBlock } from "../content/items";
import type { Sim } from "./sim";
import type { RayHit, WorldPort } from "./world-port";
import { eyeHeight, type Maker } from "./maker";
import { takeFrom } from "./inventory";
import { clamp, len3 } from "./num";
import { BODY, REACH, ROW, seconds } from "./tuning";
import {
  AXIS_X, AXIS_Y, AXIS_Z, V_DOOR_FLIP, V_DOOR_TOP, V_HEAD, V_HIGH, V_KEPT, V_UPPER, V_WALL, WATER, bedStep, facingOf, facingStep, facingToward, hasSide, isLeaves, isLiquid, isReplaceable, isSturdy, isUpper,
  lookFacing, opposite, type Facing,
} from "./variants";

export const NORMAL: readonly (readonly [number, number, number])[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]];
type Look = readonly [number, number, number];

/** Why a block will not go down: something is in the way, nothing carries it, your own body is there, or the world ends. */
export type Refusal = "room" | "ground" | "self" | "height";
export interface Plan { x: number; y: number; z: number; state: BlockState; why: Refusal | null }

/** Water right beside the block a cane stands on. */
const watered = (w: WorldPort, x: number, y: number, z: number): boolean => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => stateId(w.get(x + a, y - 1, z + b)) === WATER);
/** Whether a plant of any shape can live in a cell: the right ground below, water beside a cane, nothing solid beside a cactus. */
export function thrives(w: WorldPort, state: BlockState, x: number, y: number, z: number): boolean {
  const below = w.get(x, y - 1, z), { key } = blockDef(state);
  if (!standsOn(state, below)) return false;
  if (key === "lily_pad") return !isLiquid(w.get(x, y, z));
  if (key === "sugar_cane") return blockDef(below).key === "sugar_cane" || watered(w, x, y, z);
  if (key === "cactus") return [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([a, b]) => !blockDef(w.get(x + a, y, z + b)).solid);
  return true;
}
const PLANTS: ReadonlySet<string> = new Set(["plant", "crop", "flat"]);
export const isPlant = (state: BlockState): boolean => { const d = blockDef(state); return PLANTS.has(d.shape) || d.key === "cactus"; };

/** Chooses the variant for a block from how it is set down. Returns -1 when nothing carries it there. */
function stateFor(w: WorldPort, id: number, x: number, y: number, z: number, face: Face, hitY: number, yaw: number): BlockState {
  const def = blockDef(id), look = lookFacing(yaw), fresh = def.fresh ?? 0;
  const below = w.get(x, y - 1, z), above = w.get(x, y + 1, z);
  const high = face === 3 || (face !== 2 && hitY - Math.floor(hitY) > 0.5);
  // The wall that was clicked, as a facing away from it.
  const wall = face === 0 ? 0 : face === 1 ? 1 : face === 4 ? 2 : face === 5 ? 3 : -1;
  const leans = (f: number) => { const [fx, fz] = facingStep(f as Facing); return hasSide(w.get(x - fx, y, z - fz)); };
  if (isPlant(id)) return thrives(w, id, x, y, z) ? makeState(id) : -1;
  switch (def.shape) {
    case "half": return makeState(id, high ? V_UPPER : 0);
    case "stair": return makeState(id, look | (high ? V_UPPER : 0));
    case "chest": return makeState(id, opposite(look));
    case "station": return isSturdy(below) ? makeState(id, opposite(look)) : -1;
    case "ladder": {
      // Prefer the wall that was clicked, then whichever wall is ahead, then a ladder above to hang from.
      const at = wall >= 0 ? wall : opposite(look);
      return leans(at) ? makeState(id, at) : stateId(above) === id ? above : -1;
    }
    case "torch": {
      if (wall >= 0 && leans(wall)) return makeState(id, V_WALL | wall);
      if (isSturdy(below)) return makeState(id);
      const at = [opposite(look), look, 0, 1, 2, 3].find(leans);
      return at === undefined ? -1 : makeState(id, V_WALL | at);
    }
    // Two doors side by side open like one: the second has its hinge on the other side.
    case "door": {
      if (!isSturdy(below)) return -1;
      const f = opposite(look), [fx, fz] = facingStep(f), twin = (s: number) => { const n = w.get(x + fz * s, y, z - fx * s); return stateId(n) === id && facingOf(n) === f && (stateVariant(n) & V_DOOR_FLIP) === 0; };
      return makeState(id, f | (twin(1) || twin(-1) ? V_DOOR_FLIP : 0));
    }
    // A gate spans the way of whoever sets it down. A trapdoor hinges on the side that was aimed at; set on a floor or a ceiling it opens toward them.
    case "gate": return makeState(id, look);
    case "hatch": return makeState(id, (wall >= 0 ? wall : opposite(look)) | (high ? V_HIGH : 0));
    case "bed": { const [fx, fz] = facingStep(look); return isSturdy(below) && isSturdy(w.get(x + fx, y - 1, z + fz)) ? makeState(id, look) : -1; }
    case "layer": return isSturdy(below) ? makeState(id) : -1;
    case "lamp":
      if (def.key === "signal_flag") return isSturdy(below) ? makeState(id, opposite(look)) : -1;
      if (def.key !== "lantern") return isSturdy(below) ? makeState(id) : -1;
      if (face === 3 && isSturdy(above)) return makeState(id, V_UPPER);
      return isSturdy(below) ? makeState(id) : isSturdy(above) ? makeState(id, V_UPPER) : -1;
    default:
      if (def.turn === "axis") return makeState(id, face < 2 ? AXIS_X : face > 3 ? AXIS_Z : AXIS_Y);
      if (def.turn === "front") return makeState(id, opposite(look) | fresh);
      return makeState(id, isLeaves(id) ? V_KEPT : fresh);
  }
}
/** Whether a block may stand in a cell just as it is, without being turned or hung differently. */
function carried(w: WorldPort, state: BlockState, x: number, y: number, z: number): boolean {
  if (isPlant(state)) return thrives(w, state, x, y, z);
  switch (blockDef(state).shape) {
    case "layer": return isSturdy(w.get(x, y - 1, z));
    case "ladder": { const [fx, fz] = facingStep((stateVariant(state) & 3) as Facing); return hasSide(w.get(x - fx, y, z - fz)) || stateId(w.get(x, y + 1, z)) === stateId(state); }
    default: return true;
  }
}
/** The other cell of a door or a bed, with what stands in it, or null for whatever fills one cell. */
export function partner(state: BlockState, x: number, y: number, z: number): { x: number; y: number; z: number; state: BlockState } | null {
  const id = stateId(state), v = stateVariant(state), { shape } = blockDef(state);
  if (shape === "door") return { x, y: y + (v & V_DOOR_TOP ? -1 : 1), z, state: makeState(id, v ^ V_DOOR_TOP) };
  if (shape === "bed") { const [fx, fz] = bedStep(state); return { x: x + fx, y, z: z + fz, state: makeState(id, v ^ V_HEAD) }; }
  return null;
}
const inBody = (p: Maker, x: number, y: number, z: number, tall: number): boolean =>
  p.x + BODY.half > x + 0.001 && p.x - BODY.half < x + 0.999 && p.z + BODY.half > z + 0.001 && p.z - BODY.half < z + 0.999 && p.y + BODY.height > y + 0.001 && p.y < y + tall - 0.001;

/** What setting `item` against `hit` comes to for somebody who looks along `d`. Null when the item is no block or the land there is not known yet. */
export function planAt(sim: Sim, p: Maker, hit: RayHit, item: string, d: Look): Plan | null {
  const id = placedBlock(item), w = sim.world;
  if (!id) return null;
  const def = blockDef(id), hitY = p.y + eyeHeight(p) + d[1] * hit.distance, [nx, ny, nz] = NORMAL[hit.face];
  let { x, y, z } = hit;
  // A slab laid against the open side of the same slab makes one whole block.
  const pair = (s: BlockState, upper: boolean) => def.full !== undefined && stateId(s) === id && isUpper(s) === upper;
  const own = w.get(x, y, z);
  if ((hit.face === 2 && pair(own, false)) || (hit.face === 3 && pair(own, true))) return { x, y, z, state: makeState(BLOCK[def.full!]), why: sim.occupied(x, y, z, 1) ? (inBody(p, x, y, z, 1) ? "self" : "room") : null };
  if (!isReplaceable(own)) { x += nx; y += ny; z += nz; }
  if (!w.isLoaded(x, z)) return null;
  const there = w.get(x, y, z);
  if (def.full && stateId(there) === id) return { x, y, z, state: makeState(BLOCK[def.full]), why: sim.occupied(x, y, z, 1) ? (inBody(p, x, y, z, 1) ? "self" : "room") : null };
  const state = stateFor(w, id, x, y, z, hit.face, hitY, p.yaw), other = state < 0 ? null : partner(state, x, y, z), tall = def.shape === "door" ? 2 : 1;
  const why: Refusal | null = y < 1 || y + tall > 127 ? "height"
    : !isReplaceable(there) || stateId(there) === id || (other && (!w.isLoaded(other.x, other.z) || !isReplaceable(w.get(other.x, other.y, other.z)))) ? "room"
      : state < 0 ? "ground"
        : def.solid && (sim.occupied(x, y, z, tall) || (def.shape === "bed" && sim.occupied(other!.x, y, other!.z, 1))) ? (inBody(p, x, y, z, tall) || (def.shape === "bed" && inBody(p, other!.x, y, other!.z, 1)) ? "self" : "room") : null;
  return { x, y, z, state: state < 0 ? makeState(id, def.fresh ?? 0) : state, why };
}

/** Carries a plan out: takes the block from the pack and sets it. */
function lay(sim: Sim, p: Maker, at: Plan, slot = p.slot): boolean {
  const { x, y, z, state } = at;
  const other = partner(state, x, y, z);
  if (!sim.canLay(state, other ? 2 : 1)) return false;
  if (sim.mode === "journey" && !takeFrom(p.slots, slot, 1)) return false;
  // The half that needs the other one goes down last, so neither ever stands alone.
  if (other) sim.half = [x, y, z];
  sim.setBlock(x, y, z, state, p.id);
  if (other) { sim.setBlock(other.x, other.y, other.z, other.state, p.id); sim.half = null; }
  sim.planted(x, y, z);
  sim.stats.placed++;
  sim.gesture(p, "place", 0.22);
  return true;
}

/** Sets a block from the bar or the other hand where the maker aims, and begins a row if it is a block that repeats. */
export function place(sim: Sim, p: Maker, hit: RayHit, item: string, d: Look, slot = p.slot): { done: boolean; plan: Plan | null } {
  const plan = planAt(sim, p, hit, item, d);
  if (!plan || plan.why || !lay(sim, p, plan, slot)) return { done: false, plan };
  const { x, y, z, state } = plan, gap = p.y - y - 1;
  if (!REPEATS.has(blockDef(state).shape) || SINGLE.has(blockDef(state).key) || stateId(state) !== placedBlock(item) || slot !== p.slot) p.pressDone = true;
  else p.row = { item, x, y, z, state, face: hit.face, ex: p.x, ey: p.y + eyeHeight(p), ez: p.z, under: gap > -0.01 && gap < 1 && over(p, x, z), dir: -1, n: 0, pitch: p.pitch, still: 0, age: 0 };
  return { done: true, plan };
}

// ---- rows ------------------------------------------------------------------------------------------------------------

/**
 * A row being drawn: hold place after a block and it goes on from there, straight along one axis, up to the cell the view
 * has moved to. The view leads and the row follows, so its speed never makes a wrong block: it waits where somebody looks.
 * Everything here comes from the held button, the view and the feet, which the room gets anyway, and beats are counted in
 * ticks played, so a browser and a room that is behind lay the same row.
 */
export interface Row {
  item: string;
  /** The first block, which all others copy, and the side it was set against. */
  x: number; y: number; z: number; state: BlockState; face: number;
  /** Where the eyes were at that moment, and whether the block went down right under the feet. */
  ex: number; ey: number; ez: number; under: boolean;
  /** Direction as a face number once the second block is down, -1 before. */
  dir: number;
  /** Cells from the first block to the farthest one so far. */
  n: number;
  /** Pitch one tick ago, and for how many ticks it has rested. */
  pitch: number; still: number;
  /** Ticks since the first block. */
  age: number;
}
/** Building blocks repeat. What stands alone does not: doors, gates, trapdoors, lamps, flags, chests, beds, and the things somebody works at. */
const REPEATS: ReadonlySet<string> = new Set<Shape>(["cube", "half", "stair", "pane", "rail", "wall", "plant", "crop", "ladder", "layer"]);
/** Cubes that somebody sets one of. */
const SINGLE: ReadonlySet<string> = new Set(["crafting_table", "furnace", "powder_keg", "jack_o_lantern"]);
/** Of those, the ones that are piled up as well as laid side by side. */
const PILES: ReadonlySet<string> = new Set<Shape>(["cube", "pane", "rail", "wall", "ladder"]);
/** How far back a row looks for a block that somebody or the room has taken out again. */
const MEND = 12;

const dot = (a: Look, b: Look) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Look, b: Look): Look => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const size = (a: Look) => Math.sqrt(dot(a, a));
const over = (p: Maker, x: number, z: number): boolean => p.x + BODY.half > x && p.x - BODY.half < x + 1 && p.z + BODY.half > z && p.z - BODY.half < z + 1;
export const reachOf = (sim: Sim): number => (sim.mode === "workshop" ? REACH.workshop : REACH.dig);

/**
 * How far in one direction the view has moved from the first block, in cells. Think of the finished row as an endless beam:
 * the view passes through it from `near` to `most`. Only `near` counts for laying, so a row never runs ahead of somebody
 * who looks at the front, the top or the ground of a cell. A row that comes toward the eye hides its own end, so once its
 * direction is settled `mid` takes a point halfway in. `miss` is how far the view goes past the beam.
 */
function lead(eye: Look, d: Look, at: Look, dir: number, far: number, mid = 1): { near: number; most: number; miss: number } {
  const axis = dir >> 1, sign = dir & 1 ? -1 : 1, b = (axis + 1) % 3, c = (axis + 2) % 3, along = (s: number) => (eye[axis] + d[axis] * s - at[axis] - 0.5) * sign;
  let s0 = 0, s1 = far;
  for (const i of [b, c]) {
    if (Math.abs(d[i]) < 1e-9) { if (eye[i] < at[i] || eye[i] > at[i] + 1) s1 = -1; continue; }
    const u = (at[i] - eye[i]) / d[i], v = (at[i] + 1 - eye[i]) / d[i];
    s0 = Math.max(s0, Math.min(u, v)); s1 = Math.min(s1, Math.max(u, v));
  }
  if (s0 <= s1) { const p = along(s0), q = along(s1); return { near: p < q ? p : p + (q - p) * mid, most: Math.max(p, q), miss: 0 }; }
  const eb = at[b] + 0.5 - eye[b], ec = at[c] + 0.5 - eye[c], sq = d[b] * d[b] + d[c] * d[c], s = sq < 1e-9 ? 0 : clamp((eb * d[b] + ec * d[c]) / sq, 0, far);
  const mb = Math.max(0, Math.abs(d[b] * s - eb) - 0.5), mc = Math.max(0, Math.abs(d[c] * s - ec) - 0.5), t = along(s);
  return { near: t, most: t, miss: Math.sqrt(mb * mb + mc * mc) };
}
const cells = (l: { near: number }) => Math.floor(Math.max(0, l.near) + 0.5 - ROW.margin);

/** How far the view is, as a sine, from the picture of a line that starts `v` away from the eye and runs in one direction. */
function apart(d: Look, v: Look, dir: Look): number {
  const n = cross(v, dir), s = size(n);
  if (s < 1e-6) return 1;
  const out = dot(d, n) / s, q: Look = [d[0] - n[0] / s * out, d[1] - n[1] / s * out, d[2] - n[2] / s * out];
  if (dot(cross(v, q), n) >= 0) return Math.abs(out);
  // Behind the start of the line the start itself is nearest.
  return dot(d, v) < 0 ? 1 : size(cross(d, v)) / size(v);
}

/**
 * How far a row reaches under somebody who backs out over a drop on it. They look down at their own feet, and from there the
 * view never gets ahead of the row, so it goes by the body: the cell that it already hangs over comes next. 0 for nobody.
 */
function overhang(sim: Sim, p: Maker, row: Row, dir: number, d: Look): number {
  const side = dir >> 1 === 0;
  if ((!side && dir >> 1 !== 2) || !p.ground || d[1] > -ROW.down || Math.abs(p.y - row.y - 1) > 0.01 || !blockDef(row.state).solid) return 0;
  if (side ? p.z + BODY.half <= row.z || p.z - BODY.half >= row.z + 1 : p.x + BODY.half <= row.x || p.x - BODY.half >= row.x + 1) return 0;
  const from = side ? row.x : row.z, at = side ? p.x : p.z, n = NORMAL[dir];
  const k = Math.floor((dir & 1 ? from + 1 - at : at - from) + BODY.half - ROW.hang);
  return k > 0 && isReplaceable(sim.world.get(row.x + n[0] * k, row.y, row.z + n[2] * k)) ? k : 0;
}

/** Direction of a row and how many cells it should reach by now, or null while the view has not left the first block. */
function heading(sim: Sim, p: Maker, row: Row, d: Look): { dir: number; goal: number } | null {
  const eye: Look = [p.x, p.y + eyeHeight(p), p.z], at: Look = [row.x, row.y, row.z], far = reachOf(sim) + 1, piles = PILES.has(blockDef(row.state).shape);
  // A pillar grows under the feet of whoever jumps or rises on it.
  const pillar = piles && row.under && over(p, row.x, row.z) ? Math.floor(p.y + 0.01) - row.y - 1 : 0;
  if (row.dir >= 0) {
    const l = lead(eye, d, at, row.dir, far, 0.5), goal = l.miss < 2 ? cells(l) : 0;
    return { dir: row.dir, goal: Math.max(goal, row.dir === 2 ? pillar : overhang(sim, p, row, row.dir, d)) };
  }
  // A first block against the edge underfoot leads out, away from what it was set against.
  const out = overhang(sim, p, row, row.face, d);
  if (out > 0) return { dir: row.face, goal: out };
  // Before the second block: which of the possible rows is the view following?
  const w = sim.world, centre: Look = [row.x + 0.5 - eye[0], row.y + 0.5 - eye[1], row.z + 0.5 - eye[2]], went: Look = [eye[0] - row.ex, eye[1] - row.ey, eye[2] - row.ez];
  const borne = isSturdy(w.get(row.x, row.y - 1, row.z));
  let side = -1, high = -1, least = Infinity, sideOff = 1, highOff = 1, up = 0;
  for (let dir = 0; dir < 6; dir++) {
    const upright = dir >> 1 === 1, n = NORMAL[dir], l = lead(eye, d, at, dir, far);
    if ((upright && !piles) || l.most < 0.25 || l.miss >= 1) continue;
    const next = w.get(row.x + n[0], row.y + n[1], row.z + n[2]);
    if (stateId(next) !== stateId(row.state) && !isReplaceable(next)) continue;
    const off = apart(d, centre, n);
    if (upright) { if (off < highOff) { high = dir; highOff = off; up = l.near; } continue; }
    // Seen end on, a row that goes away lies behind almost every point, so that counts against it. Going its way and lying on something speak for it.
    const cost = off + Math.max(0.3 * dot(d, n), -0.05 * dot(d, n)) - 0.35 * clamp(dot(went, n), 0, 1) + (borne && !isSturdy(w.get(row.x + n[0], row.y - 1, row.z + n[2])) ? 0.1 : 0);
    if (cost < least) { side = dir; least = cost; sideOff = off; }
  }
  if (side >= 0 && high >= 0) {
    // Farther away and higher up can look the same in a picture. What the maker does tells them apart.
    const rose = Math.abs(went[1]), walked = Math.abs(went[side < 2 ? 0 : 2]);
    if (Math.abs(sideOff - highOff) > 0.1) { if (sideOff < highOff) high = -1; }
    else if (Math.max(rose, walked) > 0.75) { if (walked > rose) high = -1; }
    // From above, or against the side of a block, it means farther. So does a view that comes to rest low.
    else if (row.face >> 1 === side >> 1 || d[1] < -0.5) high = -1;
    // Whoever still sees a spot on the row that lies in reach means that spot. Beyond it, a view that shows most of the
    // next cell up means up. In between it may only be passing through, so the row waits for it to rest.
    else {
      const k = cells(lead(eye, d, at, side, far)), n = NORMAL[side], top: Look = [centre[0] + n[0] * k, centre[1] + 0.5, centre[2] + n[2] * k];
      if (up < 0.5 + ROW.margin || (k > 0 && size(top) <= reachOf(sim))) { if (row.still < 5) return null; high = -1; }
    }
  }
  const dir = high >= 0 ? high : side, goal = dir < 0 ? 0 : cells(lead(eye, d, at, dir, far));
  return goal > 0 ? { dir, goal } : pillar > 0 ? { dir: 2, goal: pillar } : null;
}

/**
 * Whoever lets go late has long looked up at the next thing and wants no second block on top. So a column that the view alone
 * asks for takes a moment longer to begin than a row to the side. Rising on it, or beside it, needs no such proof.
 */
const waits = (p: Maker, row: Row, dir: number): boolean =>
  dir >> 1 === 1 && row.n === 0 && row.age < seconds(ROW.rise) && Math.abs(p.y + eyeHeight(p) - row.ey) < 0.5 && !(row.under && p.y > row.y + 1.99);

/**
 * A stair set down at a corner, with the view halfway between two sides, may stand along the row it begins. Such a row would
 * be a saw instead of the edge of a roof. Then it means the other side that the maker saw. Whoever stood right behind it
 * wanted it as it is.
 */
function turned(row: Row, dir: number): BlockState {
  const v = stateVariant(row.state), side = dir >> 1 === 0;
  if (blockDef(row.state).shape !== "stair" || dir >> 1 === 1 || (facingStep((v & 3) as 0 | 1 | 2 | 3)[0] !== 0) !== side) return row.state;
  const x = row.x + 0.5 - row.ex, z = row.z + 0.5 - row.ez, across = side ? z : x;
  if (Math.abs(across) < 0.45 * Math.abs(side ? x : z)) return row.state;
  return makeState(stateId(row.state), (v & ~3) | (side ? facingToward(0, across) : facingToward(across, 0)));
}

/** The next block of a row, or null while there is none to lay: the view rests, or something is in the way, or it is too far. */
export function nextOf(sim: Sim, p: Maker, row: Row, d: Look): { dir: number; n: number; plan: Plan } | null {
  const to = heading(sim, p, row, d);
  if (!to || waits(p, row, to.dir)) return null;
  const n = NORMAL[to.dir], id = stateId(row.state), w = sim.world, reach = reachOf(sim), ey = p.y + eyeHeight(p);
  for (let k = Math.max(1, row.n - MEND); k <= to.goal; k++) {
    const x = row.x + n[0] * k, y = row.y + n[1] * k, z = row.z + n[2] * k, there = w.get(x, y, z);
    if (stateId(there) === id) continue;
    const dx = p.x - clamp(p.x, x, x + 1), dy = ey - clamp(ey, y, y + 1), dz = p.z - clamp(p.z, z, z + 1);
    if (y < 1 || y > 126 || dx * dx + dy * dy + dz * dz > reach * reach || !w.isLoaded(x, z) || !isReplaceable(there) || !carried(w, row.state, x, y, z)) return null;
    if (blockDef(id).solid && sim.occupied(x, y, z, 1)) return null;
    return { dir: to.dir, n: k, plan: { x, y, z, state: row.dir < 0 ? turned(row, to.dir) : row.state, why: null } };
  }
  return null;
}

/** Ends a row because its maker has been carried off. A button that is still down has done its work and sets nothing in the new place. */
export function dropRow(p: Maker): void { p.row = null; p.pressDone = p.useWas; }
/** One tick of a row. */
export function drawRow(sim: Sim, p: Maker, row: Row, d: Look): void {
  const ready = p.useCooldown <= 0, next = ready ? nextOf(sim, p, row, d) : null;
  // A column that waits knows its way already, wherever the view goes on to.
  if (ready && !next && row.dir < 0) { const to = heading(sim, p, row, d); if (to && waits(p, row, to.dir)) row.dir = to.dir; }
  row.still = Math.abs(p.pitch - row.pitch) < 0.003 ? row.still + 1 : 0;
  row.pitch = p.pitch; row.age++;
  if (!next || !lay(sim, p, next.plan)) return;
  const { state } = next.plan;
  if (state !== row.state) { if (sim.world.get(row.x, row.y, row.z) === row.state) sim.setBlock(row.x, row.y, row.z, state, p.id); row.state = state; }
  row.dir = next.dir; row.n = Math.max(row.n, next.n);
  // Whoever walks or flies along it never leaves the row behind.
  const speed = len3(p.vx, p.vy, p.vz);
  p.useCooldown = seconds(Math.min(row.n + 1 < ROW.from ? ROW.beat : ROW.quick, 0.6 / Math.max(speed, 1)));
}
