/** Everything a client says is looked at here before any rule sees it. */
import { CARRIED, CHEST, SLOT, type Command } from "../src/contract";
import { EMOTES, PINGS, type PingKind } from "../src/net/emotes";
import type { DoorOrder, Hello, JoinOptions, NewWorld } from "../src/net/messages";
import { readCode } from "../src/net/messages";
import type { Mode } from "../src/sim";
import { isItem, isRecipe } from "./known";

const whole = (v: unknown, lo: number, hi: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
const isBag = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
/** Slot numbers as SLOT has them: what somebody carries and their grid, the slot of the result, and those of whatever is open. */
const isOwn = (v: unknown): v is number => whole(v, 0, SLOT.result - 1), isBox = (v: unknown): v is number => whole(v, SLOT.box, SLOT.box + CHEST - 1);
const isSlot = (v: unknown): v is number => isOwn(v) || isBox(v), isFrom = (v: unknown): v is number => isSlot(v) || v === SLOT.result;
const isCarried = (v: unknown): v is number => whole(v, 0, CARRIED - 1);

/** Returns a clean command with nothing in it but what it needs, or null for one no honest client sends. Whether it may happen is for the rules to say. */
export function checkCommand(v: unknown, mode: Mode): Command | null {
  if (!isBag(v)) return null;
  switch (v.type) {
    case "moveStack": return isFrom(v.from) && isSlot(v.to) && whole(v.count, 1, 999) ? { type: "moveStack", from: v.from, to: v.to, count: v.count } : null;
    case "sendStack": return isFrom(v.from) ? { type: "sendStack", from: v.from } : null;
    case "dropStack": return isSlot(v.slot) && whole(v.count, 1, 999) ? { type: "dropStack", slot: v.slot, count: v.count } : null;
    case "layRecipe": return isRecipe(v.recipe) && typeof v.all === "boolean" ? { type: "layRecipe", recipe: v.recipe, all: v.all } : null;
    case "clearGrid": return { type: "clearGrid" };
    case "craft": return typeof v.all === "boolean" && (v.to === undefined || isCarried(v.to)) ? { type: "craft", all: v.all, ...(v.to === undefined ? {} : { to: v.to }) } : null;
    // Only a page in Creative ever asks for this.
    case "take": return mode === "workshop" && isItem(v.item) && whole(v.count, v.to === undefined ? 1 : 0, 999) && (v.to === undefined || isCarried(v.to)) ? { type: "take", item: v.item, count: v.count, ...(v.to === undefined ? {} : { to: v.to }) } : null;
    case "eat": return isCarried(v.slot) ? { type: "eat", slot: v.slot } : null;
    case "rest": return { type: "rest" };
    case "closeContainer": return { type: "closeContainer" };
    default: return null;
  }
}

export function checkHello(v: unknown): Hello | null {
  if (!isBag(v)) return null;
  const { v: version, mark, gen, epoch, rev } = v;
  return whole(version, 0, 1e6) && whole(mark, 0, 0xffffffff) && whole(gen, 0, 1e6) && typeof epoch === "string" && epoch.length <= 40 && whole(rev, 0, 0xffffffff)
    ? { v: version, mark, gen, epoch, rev } : null;
}
export const checkEmote = (v: unknown): number | null => (whole(v, 0, EMOTES.length - 1) ? v : null);
export function checkPing(v: unknown): { kind: PingKind; x: number; y: number; z: number } | null {
  if (!isBag(v)) return null;
  const { kind, x, y, z } = v, known = PINGS.find((p) => p.id === kind);
  return known && whole(x, -500000, 500000) && whole(y, 0, 127) && whole(z, -500000, 500000) ? { kind: known.id, x, y, z } : null;
}
export function checkDoor(v: unknown): DoorOrder | null {
  if (!isBag(v)) return null;
  if (typeof v.lock === "boolean") return { lock: v.lock };
  if (v.remove === true) return { remove: true };
  if (v.forgive === true) return { forgive: true };
  return whole(v.kick, 11, 18) ? { kick: v.kick } : null;
}

/** Names are shown to others, so control characters and odd lengths go. */
export const cleanName = (v: unknown, fallback: string): string => {
  // Cut between whole characters: half of one is not text any more, and neither a client nor the database wants it.
  const s = typeof v === "string" ? [...v.slice(0, 400).replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "").trim()].slice(0, 24).join("").trim() : "";
  return s || fallback;
};
export function checkJoin(v: unknown, mostBytes: number): JoinOptions | null {
  if (!isBag(v)) return null;
  const key = readCode(v.key);
  // The host finds a room by the text as it was sent. In another spelling the same world would be opened a second time, past everybody who writes it properly.
  if (!key || key !== v.key) return null;
  if (v.create === undefined || v.create === null) return { key };
  if (!isBag(v.create)) return null;
  const { seed, mode, name, bring, mark } = v.create;
  if (!whole(seed, -0x80000000, 0xffffffff) || (mode !== "journey" && mode !== "workshop")) return null;
  if (bring !== undefined && !whole(bring, 1, mostBytes)) return null;
  if (mark !== undefined && (typeof mark !== "string" || mark.length > 40)) return null;
  const create: NewWorld = { seed, mode, name: cleanName(name, "Shared world") };
  if (bring !== undefined) create.bring = bring;
  if (mark !== undefined) create.mark = mark;
  return { key, create };
}

/** Allows a steady rate with a small burst. Counts in server steps, so it needs no clock of its own. */
export class Allowance {
  private left: number;
  constructor(private readonly perStep: number, private readonly most: number) { this.left = most; }
  step(): void { this.left = Math.min(this.most, this.left + this.perStep); }
  take(n = 1): boolean { if (this.left < n) return false; this.left -= n; return true; }
  get now(): number { return this.left; }
}

/** Ten seconds of play, in ticks: a client that is so far ahead of the clock sends nonsense. And a minute, the most that silence may hold back for later. */
const MOST_AHEAD = 600, MOST_BEHIND = 3600;
/**
 * Tells a client that plays more ticks than time allows from one whose ticks come late. A page plays none in advance and leaves out what it slept
 * through, so however much a line or this process held back and then hands over at once, all of it together is never more than the time that went by.
 * This goes by the clock: a server that is short of time leaves steps out, and the friends would be blamed for them.
 */
export class Pace {
  private ahead = 0; private last = performance.now();
  /** `behind`: so many ticks at most are kept back for later. */
  constructor(private readonly behind = MOST_BEHIND) {}
  /** Takes in so many ticks. True when they are too many. A clock may run a twentieth too fast, as in `Seat.ticks`. */
  over(ticks: number): boolean {
    const now = performance.now();
    this.ahead = Math.max(-this.behind, this.ahead - (now - this.last) * 0.063) + ticks; this.last = now;
    return this.ahead > MOST_AHEAD;
  }
  /** Ticks that have not been taken in yet although their time has gone by. */
  get left(): number { this.over(0); return Math.max(0, Math.floor(-this.ahead)); }
}

/** Honest clients never earn a strike; a few are forgiven, a stream of them ends the connection. */
export class Strikes {
  private n = 0;
  add(weight = 1): boolean { this.n += weight; return this.n >= 10; }
  step(): void { this.n = Math.max(0, this.n - 0.02); }
}
