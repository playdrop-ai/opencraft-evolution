/**
 * A copy of the save on this device. With no host it is the save. With a host it covers what the cloud does not have yet:
 * the last seconds before the page closed, a failed write, a guest who signs in and gets a fresh page.
 * PlayDrop's own apps may clear it when they close, so it is a safety net there and not the main store.
 *
 * Several tabs, and even several versions of the game, may use it at once. So a page only ever replaces or removes a text
 * that it wrote itself or has taken in. Anything else stays, and this page writes under the next key instead.
 */
import type { Page } from "../page";
import { SAVE_VERSION, readDoc, record, type SaveDoc, type SavedWorld } from "./doc";

export interface MirrorCopy {
  at: number;
  /** Stamps of the worlds as the cloud had them when this was written. */
  synced: Record<string, string>;
  /**
   * Those versions themselves, for worlds in `doc` that have changed since. With them another device's changes can be told
   * from ours exactly, even after this page is gone. Missing when there was no room.
   */
  roots?: Record<string, SavedWorld>;
  doc: SaveDoc;
}
/** Why a copy cannot be read: written by a newer version of the game, or damaged. */
export type Unread = "newer" | "damaged";
/** Normally there is one copy. More appear when a page found something under the first key that it must not touch. */
export interface Found { copies: MirrorCopy[]; unread: Unread | null }

/** One slot for guests and one for each account, so nobody on a shared device opens another person's worlds. */
export const ownerKey = (userId: number | null): string => (userId === null ? "guest" : `a${userId}`);
const keysOf = (owner: string): string[] => ["", ".2", ".3", ".4"].map((n) => `oce.saves.${owner}${n}`);

function open(text: string): MirrorCopy | Unread {
  let v: unknown;
  try { v = JSON.parse(text); } catch { return "damaged"; }
  if (!record(v) || !record(v.doc)) return "damaged";
  if (typeof v.doc.saveVersion === "number" && v.doc.saveVersion > SAVE_VERSION) return "newer";
  if (typeof v.at !== "number") return "damaged";
  return { at: v.at, synced: (record(v.synced) ? v.synced : {}) as Record<string, string>, roots: readDoc({ worlds: v.roots }).worlds, doc: readDoc(v.doc) };
}
/** Every text begins with a mark of its own, so a page can tell at a glance whether it has seen it. */
const markOf = (text: string): string => /^\{"by":"([\w.]+)"/.exec(text)?.[1] ?? text;

export class Mirror {
  private readonly page = Math.random().toString(36).slice(2, 10);
  private count = 0;
  /** By key, the mark of the last text this page wrote or took in, and of the last one it could not read. */
  private readonly ours = new Map<string, string>();
  private readonly closed = new Map<string, { mark: string; why: Unread }>();

  constructor(private readonly storage: Page["storage"]) {}
  get available(): boolean { return !!this.storage; }

  /** Every copy of this player. */
  read(owner: string): Found { return this.look(owner, () => true); }
  /** Only copies that another page wrote and this one has not seen yet. */
  news(owner: string): Found { return this.look(owner, (key, mark) => this.ours.get(key) !== mark); }

  private look(owner: string, wanted: (key: string, mark: string) => boolean): Found {
    const found: Found = { copies: [], unread: null };
    for (const key of keysOf(owner)) {
      const text = this.get(key);
      if (text === null) continue;
      const mark = markOf(text), shut = this.closed.get(key);
      if (!wanted(key, mark)) continue;
      const got = shut?.mark === mark ? shut.why : open(text);
      if (typeof got === "string") { this.closed.set(key, { mark, why: got }); found.unread = found.unread === "newer" ? "newer" : got; continue; }
      this.ours.set(key, mark);
      found.copies.push(got);
    }
    return found;
  }

  /**
   * False when nothing was written, for example because the storage is full. The previous copy then stays. Take in
   * `news()` first; a text that this page has not seen is never replaced.
   */
  write(owner: string, copy: MirrorCopy): boolean {
    const mark = `${this.page}.${(++this.count).toString(36)}`, keys = keysOf(owner);
    const key = keys.find((k) => { const text = this.get(k); return text === null || this.ours.get(k) === markOf(text); });
    if (!this.storage || !key) return false;
    try { this.storage.setItem(key, JSON.stringify({ by: mark, ...copy })); } catch { return false; }
    this.ours.set(key, mark);
    this.drop(keys.filter((k) => k !== key));            // what this page took in from there is in the copy just written
    return true;
  }
  /** Nothing here is needed any more. Copies this page has not seen stay. */
  clear(owner: string): void { this.drop(keysOf(owner)); }

  private drop(keys: string[]): void {
    for (const k of keys) {
      const text = this.get(k);
      if (text === null || this.ours.get(k) !== markOf(text)) continue;
      try { this.storage?.removeItem(k); this.ours.delete(k); } catch { /* it is read again next time, which does no harm */ }
    }
  }
  private get(key: string): string | null { try { return this.storage?.getItem(key) ?? null; } catch { return null; } }
}
