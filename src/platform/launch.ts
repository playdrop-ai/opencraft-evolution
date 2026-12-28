/**
 * What a shared link carries: a world to grow from the same seed, or a room to join. PlayDrop allows 256 characters of
 * letters, digits, "-" and "_". Anyone can write such a link, so everything is checked again when it is read.
 */
import type { Mode } from "./cloud/doc";

export type Launch = { kind: "world"; seed: number; mode: Mode } | { kind: "room"; room: string };

export const LAUNCH_LIMIT = 256;
const ROOM = /^[A-Za-z0-9_-]{1,64}$/;

export function writeLaunch(l: Launch): string {
  if (l.kind === "room" && !ROOM.test(l.room)) throw new Error("launch_room_invalid");
  const text = JSON.stringify(l.kind === "world" ? ["w", l.seed | 0, l.mode === "workshop" ? 1 : 0] : ["r", l.room]);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
/** Null for anything we did not write ourselves. A bad link opens the normal title screen. */
export function readLaunch(payload: string | null | undefined): Launch | null {
  if (!payload || payload.length > LAUNCH_LIMIT || !/^[A-Za-z0-9_-]+$/.test(payload)) return null;
  try {
    const v = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))) as unknown;
    if (!Array.isArray(v)) return null;
    if (v[0] === "w" && Number.isInteger(v[1]) && v[1] === (v[1] | 0)) return { kind: "world", seed: v[1], mode: v[2] === 1 ? "workshop" : "journey" };
    if (v[0] === "r" && typeof v[1] === "string" && ROOM.test(v[1])) return { kind: "room", room: v[1] };
  } catch { /* not ours */ }
  return null;
}
/** Without a host the same value travels in the address after "#", which never reaches a server. */
export const HASH_KEY = "oce=";
export const launchFromHash = (hash: string): Launch | null => {
  const at = hash.indexOf(HASH_KEY);
  return at < 0 ? null : readLaunch(hash.slice(at + HASH_KEY.length));
};
