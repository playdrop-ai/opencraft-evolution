/**
 * The shared worlds a player knows. They stand in the save as the setting "shared", newest first, one entry for each:
 *
 *   [code, name, "journey" or "workshop", 1 for one's own or 0, time, optional generation for a durable world]     a world to go back to
 *   [code, 0, "", 0, time]                                               it was taken off the list
 *
 * The code is the only way to a shared world, so two devices that both changed the list must not take one from the other.
 * That is why it is joined world by world: what happened last to each of them counts. Entries of older saves have no time.
 */
import { readCode } from "../../net/messages";

export const KNOWN = "shared";
/** Worlds of other people that are remembered. One's own never make room for them. */
export const MOST_VISITED = 6;
/** Worlds of one's own the game itself puts on the list. A player can have far fewer, so this only stops a broken list from growing. */
export const MOST_OWNED = 12;
/** Enough to cover any device that was away for a while. */
const MOST_GONE = 24;

export interface KnownWorld { code: string; name: string; mode: "journey" | "workshop"; mine: boolean; at: number; gone: boolean; gen?: number }

export function readKnown(list: unknown): KnownWorld[] {
  return Array.isArray(list) ? list.flatMap((v: unknown) => {
    const [text, name, mode, mine, at, gen] = Array.isArray(v) ? v as unknown[] : [], code = readCode(text), gone = name === 0;
    if (!code || !(gone || typeof name === "string")) return [];
    return [{ code, name: gone ? "" : String(name).slice(0, 32), mode: mode === "workshop" ? "workshop" as const : "journey" as const, mine: !gone && mine === 1, at: typeof at === "number" && Number.isFinite(at) ? at : 0, gone, ...(!gone && typeof gen === "number" && Number.isSafeInteger(gen) && gen > 0 ? { gen } : {}) }];
  }) : [];
}
export function writeKnown(list: readonly KnownWorld[], owned = MOST_OWNED): unknown[] {
  const left = { own: owned, visited: MOST_VISITED, gone: MOST_GONE };
  return list.filter((w) => left[w.gone ? "gone" : w.mine ? "own" : "visited"]-- > 0).map((w) => (w.gone ? [w.code, 0, "", 0, w.at] : [w.code, w.name, w.mode, w.mine ? 1 : 0, w.at, ...(w.gen ? [w.gen] : [])]));
}
const joined = (a: KnownWorld, b: KnownWorld): KnownWorld => {
  const [last, other] = a.at > b.at || (a.at === b.at && (b.gone || (a.name > b.name || (a.name === b.name && (a.gen ?? 0) >= (b.gen ?? 0))))) ? [a, b] : [b, a];
  return last.gone || other.gone ? last : { ...last, name: last.name || other.name, mine: last.mine || other.mine };
};
/** Both lists as one. The same from either side, and never without a world of one's own that nobody took off. */
export function joinKnown(mine: unknown, theirs: unknown): unknown[] {
  const all = new Map<string, KnownWorld>();
  for (const w of [...readKnown(mine), ...readKnown(theirs)]) { const had = all.get(w.code); all.set(w.code, had ? joined(had, w) : w); }
  return writeKnown([...all.values()].sort((a, b) => b.at - a.at || (a.code < b.code ? -1 : 1)), Infinity);
}
