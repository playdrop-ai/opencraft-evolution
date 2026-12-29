/**
 * Messages that are plain JSON, in both directions, and the names of the binary ones.
 *
 * What the game reads of a shared world is a GuestSim, with the face of the solo one. `drain()` and `drainCues()` give out
 * what a maker does with their own hands and what the room tells of the others, each thing once, so the app has one way for
 * both. `sim.notice`, the guide, `almanac(sim)` and `titleOf(sim)` read the same as in a solo game, with this maker's own numbers.
 */
import type { Skin } from "../content/avatars";
import type { Mode } from "../sim/snapshot";
import type { Stats } from "../sim/snapshot";
import type { SimEvent, Vec3 } from "../contract";
import type { NoticeId } from "../content/story";
import type { WaylampSite } from "../sim/waylamps";
import type { Fallen } from "../sim/maker";
import type { PingKind } from "./emotes";

/** Client to room. */
export const UP = { inputs: "in", hello: "hi", emote: "emote", ping: "ping", door: "door", bring: "bring" } as const;
/** Room to client. */
export const DOWN = {
  welcome: "welcome", part: "part", edits: "edits", picture: "pic", pack: "pack", box: "box", profile: "me", crew: "crew",
  lamps: "lamps", events: "fx", lines: "say", signs: "sign", emote: "emote", ping: "ping", notice: "notice", bye: "bye", rest: "rest",
} as const;

export interface NewWorld { seed: number; mode: Mode; name: string; /** Bytes of a solo world the founder will upload. */ bring?: number; /** Made up anew for every request, so that the room knows whose request has opened it. */ mark?: string }
export interface JoinOptions { /** World code. */ key: string; create?: NewWorld }

/** First message of every connection. `epoch` and `rev` say which edits this client already holds. */
export interface Hello { v: number; mark: number; gen: number; epoch: string; rev: number }
/** Closing the door to newcomers, sending somebody away, letting everybody sent away back in, or deleting the world with everything in it. */
export type DoorOrder = { lock: boolean } | { kick: number } | { forgive: true } | { remove: true };

export interface CrewMember { id: number; name: string; away: boolean; keeper: boolean; owner: boolean; skin?: Skin }
/**
 * A Waylamp as every end knows it. The welcome holds all of them, later messages only those that changed. `met` says that
 * somebody stood in the hall, `camp` where the old camp of its trail is, `proud` and `tired` how well it was won: the guide,
 * the title and the almanac read them. `fresh`, `road` and `shaken` are for the picture. `fresh` is sent when a flame catches,
 * in seconds, and each end counts it down.
 */
export type LampSite = Omit<WaylampSite, "away" | "vain">;
/** A pack or a box: item number, count and wear per slot, zeros for an empty one. `ack` is the input tick it stands for. */
export interface PackState { ack: number; slots: number[] }
/** The chest or the furnace somebody has open. `fire` is of a furnace: ticks its fuel still burns, ticks it had, and ticks it has been at work. */
export interface BoxState extends PackState { id: string; fire?: readonly [burn: number, full: number, cook: number] }
/**
 * Everything counted for one maker, by the room: what they held (`seen`), found out (`cards`), made, placed, found, ate, lit
 * and lived through (`stats`), and how far they are in the guide. It is sent to that maker alone, on the way in and whenever
 * it changed, every three seconds at most. A client counts ahead for what its own hands do and takes the room's numbers as
 * they are once the room has played that far, which `ack`, an input tick, says. Together with the lamps this is all the
 * almanac and the title read, so nothing else travels for them.
 */
export interface Profile { ack: number; seen: string[]; cards: string[]; stats: Stats; goal: number; home: Vec3; camp: Vec3; /** Where the things of the last faint lie. */ fallen: Fallen | null }
/** A line the game says to this maker, by its id in src/content/story.ts. `next`: after the one that is being read. */
export interface Saying { id: NoticeId; next?: true }

export interface Welcome {
  v: number; code: string; name: string; seed: number; mode: Mode;
  /** Your actor id in this room. */
  you: number;
  tick: number; dayTick: number; days: number;
  epoch: string; rev: number;
  /** How the client gets level: nothing to do, changed cells, or the whole list of edits in `parts` slices. */
  sync: "level" | "edits" | "world"; parts: number;
  /** False when this world lives only as long as the room does. */
  saved: boolean;
  /** A durable world can temporarily fail to save. Include live warnings for arrivals who missed the notice. */
  saveTrouble?: boolean;
  full?: boolean;
  resting?: Resting;
  /** Milliseconds until this room has to hand over to a fresh one. */
  endsIn: number;
  self: Vec3 & { yaw: number; pitch: number; slot: number; health: number; food: number };
  profile: Profile; pack: PackState; lamps: LampSite[]; crew: CrewMember[]; locked: boolean; ownerLock?: boolean;
}
/**
 * "world_full": the world holds as much as it may. Everything in it is kept, but nothing can be added: no building, no
 * digging in fresh ground, nothing more into chests. Taking out and taking down still work. "room_again": that is over.
 * "not_removed": the world its owner wanted to delete is still there. Only the owner is told.
 */
export type NoticeKind = "closing_soon" | "world_full" | "room_again" | "not_saving" | "saving_again" | "locked" | "unlocked" | "not_removed";
export interface Notice { kind: NoticeKind; ownerLock?: boolean; /** Milliseconds left, for closing_soon. */ ms?: number }
/** "rotate": meet again in the next room. "removed": the owner deleted this world. */
export interface Bye { why: "rotate" | "removed" }
/** Why the night does not pass: so many of those who are here rest. `n` is 0 when nobody waits. */
export interface Resting { n: number; of: number }
export interface EmoteNote { from: number; emote: number }
export interface PingNote { from: number; kind: PingKind; x: number; y: number; z: number }
/** The room can deliver an impact before the picture of its swing. */
export type FarEvent = (SimEvent & { contactTick?: number }) | Crack;
/** A crack that a friend makes in a block, and which friend. */
export type Crack = Extract<SimEvent, { type: "digProgress" }> & { by: number };

/** Why joining failed, in words the interface can choose a sentence for. */
export type Refusal = "world_not_found" | "code_taken" | "world_busy" | "world_locked" | "kicked" | "room_full" | "too_many_worlds" | "storage_full"
  | "storage_down" | "bad_request" | "version_mismatch" | "replaced" | "signed_out" | "unreachable" | "world_removed" | "bad_upload" | "old_land";

// ---- world codes ----------------------------------------------------------------------------------------------------

/** No letters or digits that look alike, so a code can be read out loud or copied from a phone. */
export const CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 8;
export function newCode(random: (n: number) => Uint32Array = (n) => crypto.getRandomValues(new Uint32Array(n))): string {
  return [...random(CODE_LENGTH)].map((v) => CODE_LETTERS[v % CODE_LETTERS.length]).join("");
}
/** Always the same code for the same words, so that everybody who knows them meets in one world without telling each other. */
export function codeFrom(words: string): string {
  let a = 0x9e3779b9, b = 0x85ebca6b;
  for (let i = 0; i < words.length; i++) { const c = words.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ (c + i), 0x5bd1e995); a ^= b >>> 15; b ^= a >>> 13; }
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++) { a = Math.imul(a ^ (a >>> 16), 0x45d9f3b); b = Math.imul(b ^ (b >>> 15), 0x2c1b3c6d) + i | 0; code += CODE_LETTERS[((a ^ b) >>> 0) % CODE_LETTERS.length]; }
  return code;
}
/** Accepts a code typed with spaces, dashes or small letters. Returns null for anything else. */
export function readCode(text: unknown): string | null {
  if (typeof text !== "string" || text.length > 24) return null;
  const s = text.toUpperCase().replace(/[\s\-\u2010-\u2015\u2212]/g, "");
  return s.length === CODE_LENGTH && [...s].every((c) => CODE_LETTERS.includes(c)) ? s : null;
}
export const showCode = (code: string): string => `${code.slice(0, 4)}-${code.slice(4)}`;
