/** One maker in a shared world: the body plus everything a solo game keeps once and a shared one keeps per person. */
import { CARRIED, GRID, MOST, SLOT, type Vec3 } from "../src/contract";
import { PIECES, itemDef } from "../src/content/items";
import { CREATURES } from "../src/content/creatures";
import type { PackState, Profile } from "../src/net/messages";
import { itemNumber } from "../src/net/picture";
import { FIRST_MAKER } from "../src/net/limits";
import type { NoticeId } from "../src/content/story";
import { GUIDE_VERSION } from "../src/sim/guide";
import { OWN, createMaker, type Maker } from "../src/sim/maker";
import type { RayHit } from "../src/sim/world-port";
import type { Slots } from "../src/sim";
import { clone, newStats, type Stats } from "../src/sim/snapshot";
import { addItem, stackOf } from "../src/sim/inventory";
import { clamp } from "../src/sim/num";
import { isBlock, isItem, isRecipe } from "./known";

export class Member {
  seen = new Set<string>();
  cards = new Set<string>();
  stats: Stats = newStats();
  goal = 0;
  open: { station: string; x: number; y: number; z: number } | null = null;
  aim: RayHit | null = null;
  hush = 0; bright = 15;
  /** False while the connection is gone, or silent long enough that nobody can be at the controls. */
  present = false;
  /** Grows whenever the rules move this maker somewhere else, so its client does not try to smooth the jump. */
  moved = 0;
  /** Latest crack this maker is making, for the others to see. */
  digging: { x: number; y: number; z: number; amount: number } | null = null;

  /** Just let in: whether there is still room where the maker stood has not been looked at yet, see SharedSim.find(). */
  unsure = false;
  /** Lines this maker was told, and at which tick. */
  readonly lines = new Map<NoticeId, number>();

  /** This maker has had a hand in the chest or furnace that is open. Their client has guessed what came of it, and is shown it again. */
  boxAgain = false;

  constructor(readonly seat: number, readonly userId: string, public name: string, public maker: Maker) { this.maker.id = this.id; }
  get id(): number { return FIRST_MAKER + this.seat; }

  /** `ack` is the input tick all of it stands for. */
  profile(ack: number): Profile { return { ack, seen: [...this.seen], cards: [...this.cards], stats: this.stats, goal: this.goal, home: this.maker.home, camp: this.maker.camp, fallen: this.maker.fallen }; }
  pack(ack: number): PackState { return { ack, slots: packSlots(this.maker.slots) }; }
}
/** Three numbers a slot: what, how many, and how worn. */
export const packSlots = (slots: Slots): number[] => slots.flatMap((s) => (s ? [itemNumber(s.item), s.count, s.wear ?? 0] : [0, 0, 0]));

/** What is stored for a maker between visits. */
export interface SavedMember { maker: Maker; seen: string[]; cards: string[]; stats: Stats; goal: number; /** Which list of goals `goal` counts in. Older saves do not say. */ guide?: number }
export const saveMember = (m: Member): SavedMember =>
  clone({ maker: { ...m.maker, ride: 0, rest: 0, dig: null, kindle: null, grapple: null, fishing: null, meal: null, row: null, draw: 0, guard: 0, pressDone: false, useWas: false }, seen: [...m.seen], cards: [...m.cards], stats: m.stats, goal: m.goal, guide: GUIDE_VERSION });

const num = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? clamp(v, lo, hi) : fallback);
const point = (v: unknown, fallback: Vec3): Vec3 => {
  const p = v as Partial<Vec3> | null | undefined;
  return { x: num(p?.x, -480000, 480000, fallback.x), y: num(p?.y, 1, 126, fallback.y), z: num(p?.z, -480000, 480000, fallback.z) };
};
/** Things made, found and placed are counted by item or block; no other name gets in, or "constructor" would count from a function. */
const counts = (v: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (v && typeof v === "object") for (const [k, n] of Object.entries(v)) if ((isItem(k) || isBlock(k)) && typeof n === "number" && Number.isFinite(n)) out[k] = clamp(Math.floor(n), 0, 1e9);
  return out;
};
const kinds = (v: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (v && typeof v === "object") for (const [k, n] of Object.entries(v)) if (Object.hasOwn(CREATURES, k) && typeof n === "number" && Number.isFinite(n)) out[k] = clamp(Math.floor(n), 0, 1e9);
  return out;
};
const whole = (most: number) => (v: unknown): number => Math.floor(num(v, 0, most, 0));
/**
 * How each counter is read. All of `Stats` is named here, also what other files of the rules add to it: a counter that is missing does not
 * compile, because it would be stored and then forgotten at the next visit.
 */
const STATS: { [K in keyof Required<Stats>]: (v: unknown) => Required<Stats>[K] } = {
  faints: whole(1e9), meals: whole(1e9), placed: whole(1e9), rekindled: whole(1e9), dawns: whole(1e9), made: counts, found: counts, placedOf: counts,
  // How far the lesson about the glider has come. The tick is one of this world's, and that clock is kept as well.
  sails: whole(4e9), sailTold: whole(4e9), sailNext: whole(4e9),
  roofed: whole(1), framed: whole(3), worn: whole(1), iron: whole(1), shine: whole(1), hooked: whole(1e9), reaped: whole(1e9), horses: whole(1e9), wolves: whole(1e9), raised: whole(1e9),
  eaten: counts, smelted: counts, beaten: kinds, ridden: (v) => num(v, 0, 1e9, 0), glided: (v) => num(v, 0, 1e6, 0),
};
/** What was never counted stays open, as in a new game. */
function readStats(v: unknown): Stats {
  const from = (v && typeof v === "object" ? v : {}) as Partial<Stats>;
  return Object.assign(newStats(), Object.fromEntries(Object.entries(STATS).filter(([k]) => from[k as keyof Stats] !== undefined).map(([k, read]) => [k, read(from[k as keyof Stats])])));
}
/** One stack from storage or from an uploaded world: an unknown thing vanishes, a count is cut to its real limit, and what is worn out is gone. */
export function cleanStack(v: unknown): Slots[number] {
  const s = v as { item?: unknown; count?: unknown; wear?: unknown } | null | undefined, def = isItem(s?.item) ? itemDef(s.item) : undefined;
  if (!def) return null;
  const last = def.tool?.wear ?? def.armor?.wear ?? 0, wear = last ? Math.floor(num(s!.wear, 0, 1e6, 0)) : 0;
  return last && wear >= last ? null : stackOf(def.key, Math.floor(num(s!.count, 1, def.stack, 1)), wear || undefined);
}
export const cleanSlots = (v: unknown, size: number): Slots => { const from = Array.isArray(v) ? v : []; return Array.from({ length: size }, (_, i) => cleanStack(from[i])); };
/** What somebody carries. Only armor is worn, and what lay in the grid is back in the pack. Where that is full it stays, and falls at their feet as they come in. */
function cleanPack(v: unknown): Slots {
  const slots = cleanSlots(v, OWN), loose: Slots = [];
  for (let i = SLOT.armor; i < SLOT.offhand; i++) if (slots[i] && itemDef(slots[i]!.item)?.armor?.piece !== PIECES[i - SLOT.armor]) { loose.push(slots[i]); slots[i] = null; }
  for (let i = SLOT.grid; i < SLOT.grid + GRID; i++) { loose.push(slots[i]); slots[i] = null; }
  const over = loose.map((s) => { const left = s ? addItem(slots, s.item, s.count, s.wear) : 0; return left ? stackOf(s!.item, left, s!.wear) : null; }).filter((s) => s);
  return slots.slice(0, CARRIED).concat(Array.from({ length: GRID }, (_, i) => over[i] ?? null));
}

/** Builds a member from stored data. Nothing in it is trusted, because it may come from an upload or an older build. */
export function loadMember(seat: number, userId: string, name: string, spawn: Vec3, saved: unknown): Member {
  const s = (saved && typeof saved === "object" ? saved : {}) as Partial<SavedMember>, from = (s.maker ?? {}) as Partial<Maker>;
  const at = s.maker ? point(from, spawn) : spawn, maker = createMaker(at);
  maker.home = point(from.home, spawn);
  maker.yaw = num(from.yaw, -4, 4, 0); maker.pitch = num(from.pitch, -1.56, 1.56, 0); maker.slot = Math.floor(num(from.slot, 0, SLOT.pack - 1, 0));
  maker.camp = point(from.camp, spawn); maker.fallen = from.fallen ? { ...point(from.fallen, spawn), minutes: 1 } : null;
  maker.health = num(from.health, 1, MOST.health, MOST.health); maker.food = num(from.food, 0, MOST.food, MOST.food); maker.lasting = num(from.lasting, 0, maker.food, 0); maker.effort = num(from.effort, 0, 4, 0);
  maker.air = num(from.air, 0, 1, 1);
  maker.slots = cleanPack(from.slots);
  const m = new Member(seat, userId, name, maker);
  if (Array.isArray(s.seen)) m.seen = new Set(s.seen.filter(isItem));
  if (Array.isArray(s.cards)) m.cards = new Set(s.cards.filter(isRecipe));
  m.stats = readStats(s.stats);
  // A place in another list of goals says nothing about this one. From the top, everything that is done is passed at once.
  m.goal = s.guide === GUIDE_VERSION ? Math.floor(num(s.goal, 0, 1000, 0)) : 0;
  return m;
}
