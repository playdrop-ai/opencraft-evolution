/**
 * Moves worlds that earlier versions kept under their own keys on this device into the player's save. The list of what
 * came along is stored in that same save, so a world can never come twice nor be dropped before it is really kept.
 */
import type { CloudSaves } from "../platform";
import { LocalSaves, type WorldSummary } from "../platform/save";
import { landOfWorld } from "./land-version";

type Shelf = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const WORLD = "oce.local.world.", PREFS = "oce.local.prefs", INDEX = "oce.local.index", DONE = "imported";
/** States in which the newest version of everything is kept somewhere that outlives this page. */
const KEPT = new Set(["saved", "device", "offline", "full"]);

export function deviceShelf(): Shelf | null { try { const s = window.localStorage; s.getItem(INDEX); return s; } catch { return null; } }

export interface Imported { worlds: number; /** Still waiting for a free place. */ waiting: number; unreadable?: true }

/** A cloud save can contain the preferences without a large world which
 * only fit on another device. A receipt alone never proves a world arrived. */
function receipts(value: unknown): Map<string, string> {
  const moved = new Map<string, string>();
  if (Array.isArray(value)) for (const pair of value) {
    if (Array.isArray(pair) && pair.length === 2 && pair.every((v) => typeof v === "string")) moved.set(pair[0], pair[1]);
  }
  return moved;
}

/** Safe to retry after a preview or an interruption. No running world is
 * involved. Old keys are removed only after a durable write by this player. */
export async function importLocal(
  saves: CloudSaves, shelf: Shelf | null = deviceShelf(), names: { journey?: string; workshop?: string } = {},
  idle: () => boolean = () => true, onSettings: () => void = () => {},
  claim?: () => Promise<boolean | null>,
): Promise<Imported> {
  const out: Imported = { worlds: 0, waiting: 0 }, session = saves.importSession;
  if (session === null || !shelf) return out;
  const index = shelf.getItem(INDEX), prefs = shelf.getItem(PREFS);
  if ((index === null && prefs === null) || !idle()) return out;
  const old = new LocalSaves(shelf), source = old.worlds();
  // An empty list from a failed read is not proof that the device is empty.
  // Never rewrite a damaged index, even when some of its entries still open.
  try {
    const list: unknown = index === null ? [] : JSON.parse(index);
    if (!Array.isArray(list) || list.length !== source.length || new Set(source.map(w => w.id)).size !== source.length) return { ...out, unreadable: true };
    if (prefs !== null) {
      const settings: unknown = JSON.parse(prefs);
      if (!settings || typeof settings !== "object" || Array.isArray(settings)) return { ...out, unreadable: true };
    }
  } catch { return { ...out, unreadable: true }; }
  if (saves.importingToAccount && source.length) {
    if (!await claim?.() || !idle() || saves.importSession !== session || shelf.getItem(INDEX) !== index || shelf.getItem(PREFS) !== prefs) return out;
  }
  const read: { about: WorldSummary; raw: string | null; state: object; edits: string; gen: number }[] = [];
  for (const about of source.reverse()) {
    try {
      const raw = shelf.getItem(WORLD + about.id), w = await old.open(about.id);
      if (!w?.state || typeof w.state !== "object" || (w.edits != null && typeof w.edits !== "string")) { out.unreadable = true; continue; }
      const edits = w.edits ?? "", gen = landOfWorld(w.state, edits);
      read.push({ about, raw, state: w.state, edits, gen });
    } catch (error) { out.unreadable = true; console.warn("[import] an earlier world could not be read and stays where it is", error); }
  }
  const unchanged = () => session === saves.importSession && shelf.getItem(INDEX) === index && shelf.getItem(PREFS) === prefs
    && read.every(({ about, raw }) => shelf.getItem(WORLD + about.id) === raw);
  if (!idle() || !unchanged()) return out;
  const done = receipts(saves.pref(DONE)), moved = new Map<string, string>();
  const settings = old.pref("settings");
  if (settings && saves.pref("settings") === undefined) { saves.setPref("settings", settings); onSettings(); }
  for (const { about, state, edits, gen } of read) {
    const key = about.id + "@" + about.at, target = done.get(key);
    if (target && saves.removedWorld(target)) continue;
    if (target && saves.worlds().some((w) => w.id === target && w.seed === about.seed)) {
      moved.set(about.id, target); continue;
    }
    if (!saves.canCreateFor(gen)) { out.waiting++; continue; }
    const tick = Number((state as { tick?: unknown }).tick);
    try {
      const id = saves.importWorld({
        name: names[about.mode], seed: about.seed, gen, mode: about.mode, at: about.at,
        edits, day: about.day, ticks: Number.isFinite(tick) && tick > 0 ? tick : 1, state,
      });
      done.set(key, id); moved.set(about.id, id); out.worlds++;
    } catch (error) { out.unreadable = true; console.warn("[import] an earlier world could not be moved and stays where it is", error); }
  }
  if (out.worlds) saves.setPref(DONE, [...done]);
  await saves.flush();
  if (KEPT.has(saves.status.state) && unchanged()) {
    const kept = new Set(saves.worlds().map((w) => w.id));
    const rest = old.worlds().filter((w) => !kept.has(moved.get(w.id) ?? ""));
    if (!rest.length) { shelf.removeItem(INDEX); shelf.removeItem(PREFS); }
    else if (rest.length < old.worlds().length) shelf.setItem(INDEX, JSON.stringify(rest));
    for (const [id, target] of moved) if (kept.has(target)) shelf.removeItem(WORLD + id);
  }
  return out;
}
