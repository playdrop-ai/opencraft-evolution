/** Reading and writing the player's document through the SDK, and what its errors mean for us. */
import type { PlaydropSdk } from "../sdk";
import { codeOf, within } from "../signal";

export type Trouble =
  /** Someone else saved first: read, merge, write again. */
  | "conflict"
  /** Too many writes: wait. */
  | "limited"
  /** The document or the game's storage is full: stop until it is smaller. */
  | "full"
  /** The player changed or the session ended: wait for the host to say who is playing. */
  | "session"
  /** Offline or a passing fault: try later. */
  | "offline";

export function troubleOf(error: unknown): Trouble {
  const code = codeOf(error), status = (error as { status?: number } | null)?.status;
  if (/save_revision_changed|invalid_save_revision|round_progress_applied/.test(code) || status === 412) return "conflict";
  if (/session_changed|E_RUNTIME_AUTH_REQUIRED|authentication_required/.test(code) || status === 401) return "session";
  if (/too_large|quota_exceeded|too_deep/.test(code) || status === 413 || status === 507) return "full";
  if (/rate_limited/.test(code) || status === 429) return "limited";
  return "offline";
}
export const waitOf = (error: unknown): number => { const ms = (error as { retryAfterMs?: unknown } | null)?.retryAfterMs; return typeof ms === "number" && ms > 0 ? ms : 0; };

export interface SaveBackend {
  /** The stored data. Throws when it could not be read; "nothing saved yet" is an answer, not an error. Never writes. */
  read(): Promise<unknown>;
  /** Replaces the stored data. Refuses with a conflict when it is no longer what was read last. */
  write(data: Record<string, unknown>): Promise<void>;
  /** Milliseconds the host asks us to wait before the next write. */
  wait(): number;
}

interface Asked { userId: number | null; answer: Promise<void>; at: number }
const asked = new WeakMap<PlaydropSdk, Asked>();
/**
 * Resolves when the host has finished signing this player in. The host may report the session again while it answers, and
 * each report makes us read anew. So one answer counts for a while, or we would ask for ever.
 */
function signedIn(sdk: PlaydropSdk, userId: number | null): Promise<void> {
  const last = asked.get(sdk);
  if (last?.userId === userId && Date.now() - last.at < 10_000) return last.answer;
  const now: Asked = { userId, at: Infinity, answer: Promise.resolve().then(() => within(sdk.me.login(), 20_000, "save_read_timeout")) };
  asked.set(sdk, now);
  now.answer.then(() => { now.at = Date.now(); }, () => { now.at = -Infinity; });
  return now.answer;
}

/**
 * The save of one player. Null when this session cannot store anything beyond the visit: the copy on this device is then
 * the save.
 *
 * The public guides (read on 2026-12-23) name three moments at which `me.appData` holds the stored save: after `init()`,
 * after `onAuthChange` and after a write. They name no call that reads it again when that failed, and do not say what a
 * write does to a save nobody has read; it may replace it. So while `needsRead` is true we only look, and never write.
 */
export function sdkBackend(sdk: PlaydropSdk, userId: number | null): SaveBackend | null {
  const me = sdk.me;
  if (me.saveCapabilities?.storage === "memory") return null;
  /** Revision of the save as we last saw it. Undefined on hosts that do not tell. */
  let seen: unknown;
  const revision = () => me.appData?.revision ?? me.appData?.seq;
  // News of another player may come late. The worlds of one must never reach the save of another.
  const check = () => { if ((me.isLoggedIn ? me.userId : null) !== userId) throw new Error("save_session_changed"); };
  const unread = () => !!me.saveCapabilities?.needsRead;
  return {
    async read() {
      check();
      // Right after a sign-in the account's save is still on its way. `login()` resolves once it is there.
      if (!me.appData && me.isLoggedIn) { await signedIn(sdk, userId); check(); }
      const saved = me.appData;                        // looking at it also lifts the SDK's guard after a conflict
      if (unread()) throw new Error("save_read_failed");
      seen = revision();
      return saved?.data ?? null;
    },
    async write(data) {
      check();
      if (unread()) throw new Error("save_read_failed");
      if (revision() !== seen) throw new Error("save_revision_changed");
      await within(me.updateAppData(data), 30_000, "save_write_timeout");
      seen = revision();
    },
    wait: () => me.saveCapabilities?.retryAfterMs ?? 0,
  };
}
