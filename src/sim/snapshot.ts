/** Saved state. World edits are saved by the world; this holds the maker, boxes, furnaces, progress, time and nearby life. */
import type { Creature } from "./creatures/brain";
import type { Keg } from "./blast";
import type { Drop, Shot } from "./drops";
import type { Furnace } from "./furnace";
import type { Slots } from "./inventory";
import { OWN, type Maker } from "./maker";
import type { WaylampSite } from "./waylamps";

/** 1 was the test version, with other blocks, other things and Vigor. Those saves stay in the list and are not opened. */
export const SNAPSHOT_VERSION = 2;
export type Mode = "journey" | "workshop";
type Cell = [number, number, number];
/** [x, y, z, tick]: something at a place that is due. */
export type Due = [number, number, number, number];
export interface Stats {
  faints: number; meals: number; placed: number; rekindled: number; dawns: number;
  made: Record<string, number>; found: Record<string, number>; placedOf: Record<string, number>;
  /** What was eaten, taken out of a furnace, and defeated, by key. */
  eaten: Record<string, number>; smelted: Record<string, number>; beaten: Record<string, number>;
  /** Ripe crops from planted fields, metres on a horse, horses and wolves won over, things hooked with a line, and the longest glide in seconds. */
  reaped: number; ridden: number; horses: number; wolves: number; hooked: number; glided: number;
  /** Young animals that came to pairs somebody fed. */
  raised: number;
  /** Set once a room with a light, a roof and a door has been seen, and once full iron or full diamond was worn, or any armor at all. */
  roofed: number; framed: number; worn: number; iron: number; shine: number;
  /** Times the glider has opened, times the game has explained it, and the tick from which it may do so again. */
  sails: number; sailTold: number; sailNext: number;
}
export const newStats = (): Stats => ({
  faints: 0, meals: 0, placed: 0, rekindled: 0, dawns: 0, made: {}, found: {}, placedOf: {}, eaten: {}, smelted: {}, beaten: {},
  reaped: 0, ridden: 0, horses: 0, wolves: 0, hooked: 0, glided: 0, raised: 0, roofed: 0, framed: 0, worn: 0, iron: 0, shine: 0, sails: 0, sailTold: 0, sailNext: 0,
});

export interface SimSnapshot {
  v: number; seed: number; mode: Mode;
  tick: number; dayTick: number; days: number; rng: number; nextId: number; editHash: number; goal: number;
  /** Which list of goals `goal` counts in. */
  guide: number;
  hush: number; bright: number;
  player: Maker;
  seen: string[]; cards: string[]; stats: Stats;
  containers: [string, Slots][]; furnaces: [string, Furnace][];
  lamps: Cell[];
  waylamps: WaylampSite[];
  creatures: Creature[]; drops: Drop[]; shots: Shot[];
  wet: Cell[]; loose: Cell[];
  /** Leaves that may fall, plants that grow, and kegs that burn. */
  dying: Due[]; grows: Due[]; kegs: Keg[];
}
/** Plain-data deep copy with a fixed key order. */
export const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const LISTS = ["seen", "cards", "containers", "furnaces", "lamps", "waylamps", "creatures", "drops", "shots", "wet", "loose", "dying", "grows", "kegs"] as const;
/** Whether something is a save of the test version 1.x: a real one, but of another game. It is listed, never opened and never deleted by us. */
export const isOldSave = (v: unknown): boolean => { const s = v as { v?: unknown } | null; return !!s && typeof s === "object" && typeof s.v === "number" && s.v >= 1 && s.v < SNAPSHOT_VERSION; };
/** Accepts only a save this version understands, so a damaged file is refused before it touches a running game. */
export function checkSnapshot(v: unknown): SimSnapshot {
  const s = v as SimSnapshot;
  if (isOldSave(v)) throw new Error("This world was made with an earlier test version and cannot be opened.");
  const ok = !!s && typeof s === "object" && s.v === SNAPSHOT_VERSION && Number.isFinite(s.tick) && Number.isFinite(s.dayTick) && Number.isFinite(s.rng)
    && !!s.player && [s.player.x, s.player.y, s.player.z, s.player.health, s.player.food].every(Number.isFinite) && Array.isArray(s.player.slots) && s.player.slots.length === OWN
    && !!s.stats && LISTS.every((k) => Array.isArray(s[k]));
  if (!ok) throw new Error("This save cannot be read by this version of the game.");
  return s;
}
