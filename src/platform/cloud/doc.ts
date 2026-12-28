/**
 * The one JSON document PlayDrop keeps for each player: every world slot, plus small progress. Each write replaces it
 * whole, so everything that must survive has to be in here. World records are never changed in place; a new version is a
 * new object with a new stamp. That makes "has this changed?" a comparison of two short strings.
 *
 * A stamp is "lane:number", and it also tells what came before. Every page has lanes of its own for each world. It gives
 * the next number of a lane only to a version that contains the one before it, and opens another lane for any other. So
 * who contains number 400 of a lane contains 1 to 399 as well, and one short text stands for hours of play. No clock is
 * involved, and nothing has to be guessed: a stamp of an unknown lane is unknown.
 */
export const SAVE_VERSION = 1;
/** Our own limit: the document stays clearly below 1 MiB (1,048,576 bytes), whoever is playing. */
export const SAVE_LIMIT = 1_000_000;
/** Above this the interface should start to say that space is running out. */
export const SAVE_WARN = 512 * 1024;
export const MAX_WORLDS = 8;
export const NAME_LENGTH = 32;
/** So many lanes a version can name. One visit takes one, or two when another device plays the same world meanwhile. */
export const LANES = 32;

export type Mode = "journey" | "workshop";
/** The maker, packs and creatures of a world: compressed text, or the plain object when it is small. */
export type Packed = string | object;

/** The current world and up to four distinct recent histories. Keep this
 * bounded so one conflicted world cannot consume the entire save indefinitely. */
export const MAX_CHECKPOINTS = 4;
/** A reversible checkpoint. Keep the pack together with the exact world
 * it came from. No nested checkpoints, no new world slot, no double spending. */
export interface Checkpoint {
  branch: string;
  stamp: string; day: number; ticks: number; at: number;
  regions: Record<string, string>; state: Packed;
}
export function checkpoint(w: SavedWorld): Checkpoint {
  if (w.state === null) throw new Error("empty_checkpoint");
  const { stamp, day, ticks, at, regions, state } = w;
  return { branch: w.branch ?? "", stamp, day, ticks, at, regions, state };
}

export interface SavedWorld {
  branch?: string;
  alternates?: Checkpoint[];
  name: string; seed: number;
  /** Version of the world generator that made the land. */
  gen: number;
  mode: Mode; day: number;
  /** Simulation ticks played. The longer history wins when two devices disagree. */
  ticks: number;
  /** Milliseconds: created, last played. */
  made: number; at: number;
  stamp: string;
  /** Edits by draw region ("rx,rz"), in the world module's own format as base64. */
  regions: Record<string, string>;
  state: Packed | null;
  /**
   * Parts that could not be read, word for word: a region under its key, or "state". They are never used, only kept in
   * case somebody can mend them, and they go when the world is deleted. The cloud holds them while there is room, this
   * device in any case.
   */
  broken?: Record<string, Packed>;
  /**
   * What this version contains: the last stamp of each lane, newest first. Only that tells whether one version simply
   * followed another or both have something new. The list is short; a lane that fell off counts as unrelated, and then both
   * are joined and nothing is taken away.
   */
  past?: string[];
  /** The same for a guest's versions, from the times that guest signed in. They do not fall off with the others, because the guest may be back with them. */
  guest?: string[];
  /**
   * Only in a version nobody played: it joins the versions with these stamps, or gives one of them a number because its name
   * was taken, and has nothing of its own. Several pages may do that with the same versions, each under a stamp the others
   * have never seen. So whether a deletion covers it is asked of these.
   */
  of?: string[];
}
/** When a world was deleted, and which versions of it, as in `past`. A version they do not cover has something new and stays. */
export interface Gone { at: number; was: string[] }
export interface SaveDoc {
  saveVersion: number;
  worlds: Record<string, SavedWorld>;
  /** Deleted worlds, so another device cannot bring them back by accident. */
  gone: Record<string, Gone>;
  /** Best progress for each achievement. */
  goals: Record<string, number>;
  prefs: Record<string, unknown>;
  /** The player has been asked for a review once. */
  asked: boolean;
  /** Worlds this version cannot read. Kept word for word, never dropped. */
  unread: Record<string, unknown>;
}

export const blankDoc = (): SaveDoc => ({ saveVersion: SAVE_VERSION, worlds: {}, gone: {}, goals: {}, prefs: {}, asked: false, unread: {} });

export const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const texts = (v: unknown): v is string[] => Array.isArray(v) && v.every((s) => typeof s === "string");

function readWorld(v: unknown): SavedWorld | null {
  if (!record(v)) return null;
  const packed = (s: unknown) => typeof s === "string" || record(s);
  const valid = (alt: unknown) => record(alt) && typeof alt.stamp === "string" && typeof alt.branch === "string"
    && [alt.at, alt.day, alt.ticks].every(num) && record(alt.regions) && Object.values(alt.regions).every(r => typeof r === "string") && packed(alt.state);
  const ok = (v.branch === undefined || typeof v.branch === "string") &&
    (v.alternates === undefined || (Array.isArray(v.alternates) && v.alternates.every(valid)))
    && typeof v.name === "string" && typeof v.stamp === "string" && (v.mode === "journey" || v.mode === "workshop")
    && [v.seed, v.gen, v.day, v.ticks, v.made, v.at].every(num)
    && record(v.regions) && Object.values(v.regions).every((r) => typeof r === "string")
    && (v.state === null || packed(v.state))
    && (v.broken === undefined || (record(v.broken) && Object.values(v.broken).every(packed)))
    && [v.past, v.guest, v.of].every((l) => l === undefined || texts(l));
  return ok ? (v as unknown as SavedWorld) : null;
}

/** Reads any stored value. Throws only for a save made by a newer game, which must never be overwritten. */
export function readDoc(data: unknown): SaveDoc {
  const doc = blankDoc();
  if (!record(data)) return doc;
  if (num(data.saveVersion) && data.saveVersion > SAVE_VERSION) throw new Error("save_from_newer_game");
  if (record(data.worlds)) for (const [id, v] of Object.entries(data.worlds)) {
    const world = readWorld(v);
    if (world) doc.worlds[id] = world; else doc.unread[id] = v;
  }
  if (record(data.unread)) for (const [id, v] of Object.entries(data.unread)) {
    const world = readWorld(v);
    if (world && !doc.worlds[id]) doc.worlds[id] = world; else if (!world) doc.unread[id] = v;
  }
  if (record(data.gone)) for (const [id, g] of Object.entries(data.gone)) if (record(g) && num(g.at) && texts(g.was)) doc.gone[id] = { at: g.at, was: g.was };
  if (record(data.goals)) for (const [key, n] of Object.entries(data.goals)) if (num(n)) doc.goals[key] = n;
  if (record(data.prefs)) doc.prefs = data.prefs;
  doc.asked = data.asked === true;
  return doc;
}

/** UTF-8 size without building the bytes. */
export function utf8Size(text: string): number {
  let n = text.length;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c > 0x7f) n += c > 0x7ff && (c < 0xd800 || c > 0xdfff) ? 2 : 1;   // a surrogate pair is 4 bytes for 2 units
  }
  return n;
}
const sizes = new WeakMap<SavedWorld, number>();
/** Bytes one world adds to the document. Remembered, because records never change. */
export function worldSize(id: string, w: SavedWorld): number {
  let n = sizes.get(w);
  if (n === undefined) sizes.set(w, (n = utf8Size(JSON.stringify(w))));
  return n + utf8Size(JSON.stringify(id)) + 2;
}
/** Fields in a fixed order: a database may hand back the same object with its keys in another one. */
const steady = (v: unknown): unknown => (Array.isArray(v) ? v.map(steady)
  : record(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, steady(v[k])])) : v);
export const metaText = (d: SaveDoc): string => JSON.stringify(steady([d.gone, d.goals, d.prefs, d.asked, d.unread]));
export function docSize(d: SaveDoc): number {
  let n = utf8Size(JSON.stringify({ ...d, worlds: {} }));
  for (const [id, w] of Object.entries(d.worlds)) n += worldSize(id, w);
  return n;
}
const split = (stamp: string): [lane: string, n: number] => {
  const i = stamp.lastIndexOf(":");
  return i < 0 ? [`:${stamp}`, 0] : [stamp.slice(0, i), parseInt(stamp.slice(i + 1), 36)];   // without a number it stands for itself alone
};
/** The version with this stamp is one of `line`, or came before one of them in the same lane. */
export function covers(line: readonly string[], stamp: string): boolean {
  const [lane, n] = split(stamp);
  return line.some((s) => { const [l, m] = split(s); return s === stamp || (l === lane && m >= n); });
}
/** A world and every version it is known to contain. */
export const lineOf = (w: SavedWorld): string[] => [w.stamp, ...(w.past ?? []), ...(w.guest ?? [])];
export const contains = (w: SavedWorld, older: SavedWorld): boolean => covers(lineOf(w), older.stamp);
/** Several lines as one, by turns, and from each lane only the last stamp. */
export function joinLines(...lines: readonly (readonly string[])[]): string[] {
  const last = new Map<string, string>();
  for (let i = 0; lines.some((l) => i < l.length); i++) for (const l of lines) if (i < l.length) {
    const [lane, n] = split(l[i]), had = last.get(lane);
    if (had === undefined || n > split(had)[1]) last.set(lane, l[i]);
  }
  return [...last.values()];
}
/**
 * The `past` of a version made from these. `cloud` is the stamp of the version in the cloud, where other devices start
 * from: it stays in the list however many lanes have come since.
 */
export function pastOf(from: readonly SavedWorld[], cloud?: string): string[] {
  const all = joinLines(...from.map((w) => [w.stamp, ...(w.past ?? [])])), short = all.slice(0, LANES);
  return cloud !== undefined && covers(all, cloud) && !covers(short, cloud) ? [...short, cloud] : short;
}
/**
 * The `of` of a version that only puts these together. Never shortened: a missing stamp would claim that there is less in it
 * than there is. When the list gets long, the version counts as something new instead.
 */
export function madeOf(...from: readonly SavedWorld[]): { of?: string[] } {
  const of = joinLines(...from.map((w) => w.of ?? [w.stamp]));
  return of.length <= LANES ? { of } : {};
}
/** The last few of a guest's versions, newest at the end. */
export const guestsOf = (stamps: readonly string[]): string[] => joinLines([...stamps].reverse()).slice(0, 4).reverse();
export const sameValue = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(steady(a)) === JSON.stringify(steady(b));
/** Both, and where they differ under one name, the second one with a "+". For things we cannot read and must not judge. */
export function keepBoth<T>(a: Readonly<Record<string, T>>, b: Readonly<Record<string, T>>): Record<string, T> {
  const out = { ...a };
  for (const [name, v] of Object.entries(b)) {
    let key = name.replace(/\++$/, "");
    while (key in out && !sameValue(out[key], v)) key += "+";
    out[key] = v;
  }
  return out;
}
/** The stored version of a world is an older one, or had to leave out the broken parts for want of room. */
export const lacks = (stored: SavedWorld | undefined, w: SavedWorld): boolean =>
  stored?.stamp !== w.stamp || (!!w.broken && !sameValue(stored.broken, w.broken));
/** Same content, judged by stamps. Broken parts do not count: a world is saved when everything readable of it is. */
export function sameDoc(a: SaveDoc, b: SaveDoc): boolean {
  const ids = Object.keys(a.worlds);
  return ids.length === Object.keys(b.worlds).length && ids.every((id) => a.worlds[id].stamp === b.worlds[id]?.stamp) && metaText(a) === metaText(b);
}

/** A player's name for a world: one line, no control characters, never empty. */
export function cleanName(text: string, fallback: string): string {
  const name = [...text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim()].slice(0, NAME_LENGTH).join("").trim();
  return name || fallback;
}
/** Adds a number when another world already has the name. */
export function freeName(name: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((n) => n.toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  for (let i = 2; ; i++) {
    const tail = ` ${i}`, next = [...name].slice(0, NAME_LENGTH - tail.length).join("").trimEnd() + tail;
    if (!used.has(next.toLowerCase())) return next;
  }
}
