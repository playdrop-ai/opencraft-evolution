/** Turns a running world into stored pieces and back. */
import { kept, mostHealth, type Creature } from "../src/sim/creatures/index";
import { trimDrops, type Drop } from "../src/sim/drops";
import { CREATURES } from "../src/content/creatures";
import { EditStore, GENERATOR_VERSION, decodeEdits, encodeEdits } from "../src/world";
import { keyOf } from "../src/world/chunks";
import { checkSnapshot, clone, type SimSnapshot } from "../src/sim/snapshot";
import { FURNACE_SLOTS, furnaceTakes, type Furnace } from "../src/sim/furnace";
import { BROOD, DROP, GROW, KEG } from "../src/sim/tuning";
import { CHEST, DAY_TICKS, stateId } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import { FIRST_OTHER } from "../src/net/limits";
import { ByteReader } from "../src/net/bytes";
import { DEEP, ringLit } from "../src/sim/ring";
import { isLamp } from "../src/sim/variants";
import { clamp } from "../src/sim/num";
import { isItem } from "./known";
import { cleanSlots, cleanStack, type SavedMember } from "./member";
import type { Land } from "./land";
import type { SharedSim } from "./shared-sim";
import type { Door, RegionData, StoredWorld, WorldState } from "./store/types";

/** Chunks along one side of a stored square. */
const SIDE = 8;
const square = (x: number, z: number) => `${Math.floor(x / 128)},${Math.floor(z / 128)}`;
export const squareOf = (x: number, z: number): string => square(x, z);
const finite = (v: unknown, lo: number, hi: number, fallback = 0) => (typeof v === "number" && Number.isFinite(v) ? clamp(v, lo, hi) : fallback);

/** Changed cells of one square, in the format solo saves use. */
function squareEdits(land: Land, key: string): Uint8Array {
  const [rx, rz] = key.split(",").map(Number), part = new EditStore();
  for (let cz = rz * SIDE; cz < (rz + 1) * SIDE; cz++) for (let cx = rx * SIDE; cx < (rx + 1) * SIDE; cx++) {
    const k = keyOf(cx, cz);
    for (const [index, state] of land.edits.in(k)) part.addUnseen(k, index, state);
  }
  return part.size ? encodeEdits(part, land.seed, GENERATOR_VERSION) : new Uint8Array(0);
}
/** What a chest is stored as, and a furnace: with the ticks its fuel still burns, the ticks it had, and those it has been at work. */
type StoredBox = [id: string, slots: unknown] | [id: string, slots: unknown, burn: number, full: number, cook: number];
/** Chests and furnaces by square, as JSON. */
export function boxesBySquare(sim: SharedSim): Map<string, string> {
  const groups = new Map<string, StoredBox[]>(), all: StoredBox[] = [...sim.containers];
  for (const [id, f] of sim.furnaces) all.push([id, f.slots, f.burn, f.full, f.cook]);
  for (const box of all.sort(([a], [b]) => (a < b ? -1 : 1))) {
    const [x, , z] = box[0].split(",").map(Number), key = square(x, z), g = groups.get(key);
    if (g) g.push(box); else groups.set(key, [box]);
  }
  return new Map([...groups].map(([k, g]) => [k, JSON.stringify(g)]));
}
export const regionsToSave = (sim: SharedSim, keys: Iterable<string>, boxes: Map<string, string>): RegionData[] =>
  [...keys].map((key) => ({ key, edits: squareEdits(sim.land, key), boxes: boxes.get(key) ?? "" }));

/** What a tame creature, or one that somebody raises, is known by in the next room. The rest of it begins anew. */
const TAME = ["kind", "x", "y", "z", "friend", "trust", "health", "tint", "herd", "owner", "sit", "bare", "kept", "rest", "young"] as const satisfies readonly (keyof Creature)[];
const tame = (c: Creature) => Object.fromEntries(TAME.map((k) => [k, c[k]]));
/** Most entries of each list of land on the move that are stored. */
const MOVING = 2000;
const some = <T>(list: Map<string, T>, most = MOVING): T[] => [...list.values()].slice(0, most);
/** Arrows that can be picked up again, as things that lie there: nothing flies on in the next room. */
const flying = (sim: SharedSim): Drop[] => sim.shots.filter((s) => s.keep && !s.light).map(({ id, item, x, y, z }) => (
  { id, item, count: 1, x, y: Math.min(y, 126), z, px: x, py: y, pz: z, vx: 0, vy: 0, vz: 0, age: 0, hold: 0, ground: false }));
/** Wild creatures find their own way back; tame ones and those that were fed are somebody's, so every one of them is kept. SharedSim.mostTame and BROOD.world say how many there may be. */
export const stateOf = (sim: SharedSim): WorldState => clone({
  tick: sim.tick, dayTick: sim.dayTick, days: sim.days, rng: sim.rng.state, nextId: sim.nextFree, editHash: sim.editHash,
  waylamps: sim.waylamps, creatures: sim.creatures.filter(kept).map(tame), drops: [...sim.drops, ...flying(sim)], wet: some(sim.wet, 400),
  loose: some(sim.loose), dying: some(sim.dying), grows: some(sim.grows, GROW.most), kegs: some(sim.kegs, KEG.most),
});

/**
 * The lamp under the camp. The rules call it up once the other four burn, so a world that was just made does not list it,
 * and without it a room would forget that its price is already paid. It comes after the four in every list.
 */
function deepSite(sim: SharedSim): SharedSim["waylamps"][number] | undefined {
  const d = sim.land.deep;
  if (!d || ringLit(sim) < DEEP) return undefined;
  const site = { index: DEEP, x: d.x, y: d.y, z: d.z, state: "dark" as const, raised: true, sparked: false, braziers: d.braziers.map((b): [number, number, number] => [b.x, b.y, b.z]), away: 0 };
  sim.allLamps.push(site);
  return site;
}
const isPlace = (v: unknown): v is [number, number, number] => Array.isArray(v) && v.length === 3 && v.every(Number.isInteger) && Math.abs(v[0]) < 5e5 && v[1] > 0 && v[1] < 127 && Math.abs(v[2]) < 5e5;
/** Everything a lamp keeps besides its place and its state. What an older world does not know stays open, and the rules find it out again. */
function takeStory(site: SharedSim["waylamps"][number], w: Partial<SharedSim["waylamps"][number]>): void {
  // Posts along the road that somebody took down stay down, and what waits in the hall comes once.
  if (Number.isInteger(w.road)) site.road = w.road! | 0;
  if (w.met === true) site.met = true;
  // The deep storm sheds its bundle once, a storm that lost its strength does not find it again, and a proud win stays one.
  if (w.shaken === true) site.shaken = true;
  if (Number.isInteger(w.tired)) site.tired = clamp(w.tired!, 0, 9999);
  // Each lost visit makes the next one kinder. Nobody can come back to a fight that was still going on when the room ended, so it was one of them.
  const lost = (Number.isInteger(w.lost) ? clamp(w.lost!, 0, 99) : 0) + (w.state === "awake" && w.tried === true ? 1 : 0);
  if (lost) site.lost = lost;
  if (w.proud === true) site.proud = true;
  const c = w.camp;
  if (c && isPlace([c.x, c.y, c.z])) site.camp = { x: c.x, y: c.y, z: c.z, box: isPlace(c.box) ? [...c.box] : null, found: c.found === true };
}
function takeState(sim: SharedSim, s: Partial<WorldState>): void {
  sim.tick = Math.floor(finite(s.tick, 0, 4e9)); sim.dayTick = Math.floor(finite(s.dayTick, 0, DAY_TICKS - 1, sim.dayTick)); sim.days = Math.floor(finite(s.days, 0, 1e6));
  // Actions are timed from the tick they began on, so whole slow steps keep every body in phase.
  sim.tick -= sim.tick % 3;
  sim.nextFree = Math.max(FIRST_OTHER, Math.floor(finite(s.nextId, 0, 4e9, FIRST_OTHER)));
  if (typeof s.rng === "number") sim.rng.state = s.rng >>> 0;
  sim.editHash = finite(s.editHash, 0, 0xffffffff, sim.editHash) >>> 0;
  for (const w of Array.isArray(s.waylamps) ? s.waylamps as Partial<SharedSim["waylamps"][number]>[] : []) {
    const site = sim.waylamps.find((o) => o.index === w?.index) ?? (w?.index === DEEP ? deepSite(sim) : undefined);
    if (!site || !w) continue;
    if (w.state === "lit" || w.state === "dark") site.state = w.state;
    site.raised = w.raised === true; site.sparked = w.sparked === true;
    takeStory(site, w);
    if (site.index === DEEP) continue;                                       // it always stands where the land has it
    if (Number.isInteger(w.y)) site.y = clamp(w.y!, 1, 126);
    if (Array.isArray(w.braziers) && w.braziers.length === 4 && w.braziers.every((b) => Array.isArray(b) && b.length === 3 && b.every(Number.isInteger))) site.braziers = w.braziers.map((b) => [b[0], clamp(b[1], 1, 126), b[2]]);
  }
  const at = (v: { x?: unknown; y?: unknown; z?: unknown }) => [v.x, v.y, v.z].every((n) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) < 5e5);
  for (const v of Array.isArray(s.creatures) ? s.creatures as Partial<Creature>[] : []) {
    if (!v || !(v.friend || v.kept) || !v.kind || !Object.hasOwn(CREATURES, v.kind) || !at(v)) continue;
    const c = sim.addCreature(v.kind, v.x!, v.y!, v.z!);
    c.friend = v.friend === true && CREATURES[v.kind].trust > 0; c.kept = v.kept === true; c.rest = finite(v.rest, 0, BROOD.rest); c.young = finite(v.young, 0, BROOD.grows);
    c.owner = c.friend && typeof v.owner === "string" ? v.owner.slice(0, 40) : ""; c.sit = v.sit === true; c.bare = finite(v.bare, 0, 3600);
    c.trust = finite(v.trust, 0, 99); c.health = finite(v.health, 0.5, mostHealth(c), 1); c.tint = finite(v.tint, 0, 1, 0.5); c.herd = Math.floor(finite(v.herd, 0, 4e9));
  }
  // What the story needs is never cut off, and piles of one kind join before anything is.
  const lying = (Array.isArray(s.drops) ? s.drops as Partial<Drop>[] : []).filter((v) => v && isItem(v.item) && at(v)).slice(-4 * DROP.cap)
    .map((v, id) => ({ v, id, clean: cleanStack({ item: v.item, count: 1, wear: v.wear }) })).filter(({ clean }) => clean)
    .map(({ v, id, clean }) => ({ ...clean, x: v.x, y: v.y, z: v.z, id, by: 0, count: clean!.wear ? 1 : Math.floor(finite(v.count, 1, 9999, 1)), age: finite(v.age, 0, DROP.fell), fell: v.fell === true }) as Drop);
  for (const v of trimDrops(lying)) {
    const d = sim.toss(v.item, v.count, v.x, v.y, v.z, false, v.wear);
    d.age = v.age; if (v.fell) d.fell = true;
  }
  // Cells of land on the move, and when they are due. Something due long from now would wait there for ever.
  const cells = (list: unknown, most: number, more: number, late = 3600 * 60): number[][] => (Array.isArray(list) ? list as unknown[] : []).slice(0, most)
    .filter((c): c is number[] => Array.isArray(c) && c.length === 3 + more && c.every(Number.isInteger) && isPlace(c.slice(0, 3)) && (!more || c[3] <= sim.tick + late));
  for (const c of cells(s.wet, 400, 0)) sim.wet.set(`${c[0]},${c[1]},${c[2]}`, [c[0], c[1], c[2]]);
  for (const c of cells(s.loose, MOVING, 0)) sim.loose.set(`${c[0]},${c[1]},${c[2]}`, [c[0], c[1], c[2]]);
  for (const c of cells(s.dying, MOVING, 1)) sim.dying.set(`${c[0]},${c[1]},${c[2]}`, [c[0], c[1], c[2], c[3]]);
  for (const c of cells(s.grows, GROW.most, 1)) sim.grows.set(`${c[0]},${c[1]},${c[2]}`, [c[0], c[1], c[2], c[3]]);
  // Whoever lit it had a number of the room before, so from now on it is nobody's.
  for (const c of cells(s.kegs, KEG.most, 2)) sim.kegs.set(`${c[0]},${c[1]},${c[2]}`, [c[0], c[1], c[2], c[3], 0]);
}
/** People sent away from one world that are remembered. The oldest are forgiven first. */
const MOST_OUT = 200;
export function takeDoor(v: unknown): Required<Door> {
  const d = (v && typeof v === "object" ? v : {}) as Partial<Door>, list = (l: unknown): unknown[] => (Array.isArray(l) ? l : []);
  const isPerson = (id: unknown): id is string => typeof id === "string" && /^\d{1,16}$/.test(id), people = (l: unknown) => list(l).filter(isPerson);
  return {
    shut: people([d.shut])[0] ?? "", out: people(d.out).slice(-MOST_OUT), inside: people(d.inside),
    left: list(d.left).filter((e): e is [string, number] => Array.isArray(e) && isPerson(e[0]) && Number.isFinite(e[1])),
  };
}
/** Cells of the world as text. An upload could name others, which no maker ever reaches and every save would carry along. */
const isCell = (id: unknown): id is string => {
  if (typeof id !== "string" || !/^-?\d{1,6},\d{1,3},-?\d{1,6}$/.test(id)) return false;
  const [x, y, z] = id.split(",").map(Number);
  return Math.abs(x) < 5e5 && y < 128 && Math.abs(z) < 5e5 && `${x},${y},${z}` === id;
};
/** A furnace from storage or from an upload. What nobody could have put into it is not there. */
function cleanFurnace(slots: unknown, burn: unknown, full: unknown, cook: unknown, at: number): Furnace {
  const inside = cleanSlots(slots, FURNACE_SLOTS);
  for (const i of [0, 1]) if (inside[i] && !furnaceTakes(i, inside[i]!.item) && !(i === 1 && inside[i]!.item === "bucket")) inside[i] = null;
  const long = Math.floor(finite(full, 0, 1e6));
  return { slots: inside, burn: Math.min(long, Math.floor(finite(burn, 0, 1e6))), full: long, cook: Math.floor(finite(cook, 0, 1e4)), at };
}
/** After the changed cells and the clock. Contents of a box that stands nowhere stay behind. */
function takeBoxes(sim: SharedSim, list: unknown): void {
  for (const e of Array.isArray(list) ? list : []) if (Array.isArray(e) && isCell(e[0])) {
    const [x, y, z] = e[0].split(",").map(Number), now = sim.land.change(x, y, z), id = now === undefined ? -1 : stateId(now);
    if (e.length > 2) { if (id < 0 || id === BLOCK.furnace) sim.furnaces.set(e[0], cleanFurnace(e[1], e[2], e[3], e[4], sim.tick)); }
    else if (id < 0 || id === BLOCK.chest) sim.containers.set(e[0], cleanSlots(e[1], CHEST));
  }
}
/** Only lamps somebody set down are tracked, and those are always edits. */
function findLamps(sim: SharedSim): void {
  for (const e of sim.land.edits.list()) if (isLamp(e.state)) {
    const x = e.cx * 16 + (e.index & 15), y = e.index >> 8, z = e.cz * 16 + ((e.index >> 4) & 15);
    sim.lamps.set(`${x},${y},${z}`, [x, y, z]);
  }
}

/** Fills a fresh simulation. No chunk may be loaded yet, so every edit waits for its chunk. */
export function restoreWorld(sim: SharedSim, w: StoredWorld): void {
  for (const r of w.regions) if (r.edits.length) sim.land.importEdits(r.edits);
  if (w.state) takeState(sim, w.state);
  for (const r of w.regions) if (r.boxes) takeBoxes(sim, JSON.parse(r.boxes));
  findLamps(sim);
}

/** Takes in a founder's solo world: changed cells, then its snapshot as JSON. Throws when either cannot be read. What was tame there is a friend of `owner` here. */
export function bringWorld(sim: SharedSim, bytes: Uint8Array, owner = ""): SavedMember {
  const r = new ByteReader(bytes), edits = r.raw(r.uint()), s: SimSnapshot = checkSnapshot(JSON.parse(r.text(bytes.length)));
  r.end();
  // The limit counts while reading: a few bytes can claim more cells than this process has memory for.
  const save = decodeEdits(edits, sim.land.limit);
  if (save.seed !== sim.land.seed || s.seed !== sim.land.seed) throw new Error("this world was made from another seed");
  if (save.generator !== GENERATOR_VERSION) throw new Error("this world was built on land of another shape");
  if (s.containers.length + s.furnaces.length > sim.mostBoxes) throw new Error("this world has more chests than a shared one may hold");
  if (s.creatures.filter((c) => c?.friend).length > sim.mostTame || s.creatures.filter((c) => c?.kept).length > sim.mostKept) throw new Error("this world has more tame creatures than a shared one may hold");
  sim.land.importEdits(edits);
  takeState(sim, { ...s, nextId: FIRST_OTHER, creatures: s.creatures.map((c) => ({ ...c, owner })) });
  takeBoxes(sim, s.containers); takeBoxes(sim, s.furnaces.map(([id, f]) => [id, f?.slots, f?.burn, f?.full, f?.cook]));
  findLamps(sim);
  return { maker: s.player, seen: s.seen, cards: s.cards, stats: s.stats, goal: s.goal, guide: s.guide };
}
