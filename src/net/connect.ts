/** The two doors into a room: PlayDrop's own SDK in the published game, a plain Colyseus client during development. */
import { readCode, type JoinOptions, type Refusal } from "./messages";
import { ROOM_NAME } from "./limits";

/** The part of a Colyseus room this game uses. Both doors return one. */
export interface RoomLink {
  /** Tells whether two people are in the same room. Missing where nobody asks. */
  readonly roomId?: string;
  readonly reconnectionToken: string;
  readonly connection: { readonly isOpen: boolean; close(code?: number): void };
  /** Settings of Colyseus' own quick reconnection. */
  reconnection?: { enabled: boolean; minUptime: number; maxEnqueuedMessages: number; maxRetries: number; maxDelay: number };
  send(type: string, message?: unknown): void;
  sendBytes(type: string, bytes: Uint8Array): void;
  onMessage(type: string, callback: (message: never) => void): unknown;
  onDrop(callback: (code: number, reason?: string) => void): unknown;
  onReconnect(callback: () => void): unknown;
  onLeave(callback: (code: number, reason?: string) => void): unknown;
  onError(callback: (code: number, message?: string) => void): unknown;
  leave(consented?: boolean): Promise<unknown>;
}
export interface Connector {
  /**
   * Enters the world with this code, or opens it when `create` is given. It may have to wait for the end of an earlier visit first. `still` is asked
   * when its turn has come: nobody knocks for a player who has gone back meanwhile.
   */
  join(options: JoinOptions, still?: () => boolean): Promise<RoomLink>;
  reconnect(token: string, still?: () => boolean): Promise<RoomLink>;
  /** Who plays, on which build. Null or missing while that is not known; then no ticket back to a held place is kept. */
  who?(): Visitor | null;
  /** Calls back whenever somebody signs in or out. Returns a function that stops it. */
  onWho?(changed: () => void): () => void;
}
/** A ticket back to a held place opens it for whoever shows it, so it is only ever used by this same pair. */
export interface Visitor { user: string; build: string }

/** The part of the PlayDrop SDK used here. Pass `playdrop` from the page. */
export interface PlayDropMultiplayer {
  multiplayer: {
    join(room: string, options?: Record<string, unknown>): Promise<unknown>;
    reconnect(room: string, token: string): Promise<unknown>;
  };
  /** Without these two everything works, but a reloaded page joins anew instead of getting its held place back. */
  me?: { readonly userId: number | null; onAuthChange?(changed: () => void): () => void };
  app?: { readonly id: number | null; readonly version: string | null };
}

/** So long nobody waits for the goodbye of a room. On a dead line it never comes. */
export const GOODBYE = 1200;
/** So long a knock waits for the one before it. PlayDrop itself gives a join up after a minute. */
const TURN = 65_000;
/** What a knock hears whose turn never came. Knocking again would only mean waiting as long once more. */
const NO_TURN = "door_still_taken";
/**
 * PlayDrop's SDK keeps one room of a name for each page. Whoever joins while the page is in a room gets that very room, whatever world they ask for, and
 * whoever joins while a door is still opening gets what the first one asked for. So every knock waits here until the one before it has come to nothing, or
 * has opened a room and that room is left again. Then the room of the world before has written down the maker as well, before the next one is asked.
 */
class OneByOne {
  private last: Promise<unknown> = Promise.resolve();
  private room: RoomLink | null = null;
  async take(knock: () => Promise<RoomLink>, still: () => boolean): Promise<RoomLink> {
    const before = this.last;
    let over!: () => void, timer: ReturnType<typeof setTimeout> | undefined;
    const mine = new Promise<void>((done) => { over = done; });
    this.last = before.then(() => mine);                                       // whoever comes after a knock that gave up still waits for those before it
    try {
      const inTime = await Promise.race([before.then(() => true), new Promise<false>((done) => { timer = setTimeout(() => done(false), TURN); })]);
      if (!inTime) throw new Error(NO_TURN);
      if (!still()) throw new Error("nobody_waits");
      const link = await knock();
      this.watch(link, over);
      return link;
    } catch (e) { over(); throw e; } finally { clearTimeout(timer); }
  }
  /**
   * A room that ended by itself has never been left, and then PlayDrop may keep our place there for a page that is loaded again, and answer the next plain
   * join with it. Saying goodbye once more tells it that nobody comes back for that place. After a real goodbye it changes nothing.
   */
  forget(): void { const { room } = this; this.room = null; void room?.leave(true).catch(() => undefined); }
  private watch(link: RoomLink, over: () => void): void {
    this.room = link;
    const leave = link.leave.bind(link);
    link.leave = (consented = true) => {
      const left = leave(consented);
      void Promise.race([left.catch(() => undefined), new Promise((done) => { setTimeout(done, GOODBYE); })]).then(over);
      return left;
    };
    link.onLeave(over);
  }
}
/** The game asks for its door again when the host turns up late, and that is still the same page. */
const doors = new WeakMap<object, OneByOne>();
export function playdropConnector(sdk: PlayDropMultiplayer): Connector {
  const door = doors.get(sdk) ?? new OneByOne();
  doors.set(sdk, door);
  return {
    join: (options, still = () => true) => door.take(async () => { door.forget(); return await sdk.multiplayer.join(ROOM_NAME, { ...options }) as RoomLink; }, still),
    reconnect: (token, still = () => true) => door.take(async () => await sdk.multiplayer.reconnect(ROOM_NAME, token) as RoomLink, still),
    who: () => { const id = sdk.me?.userId; return id && sdk.app ? { user: String(id), build: `${sdk.app.id ?? ""}@${sdk.app.version ?? ""}` } : null; },
    onWho: (changed) => sdk.me?.onAuthChange?.(() => changed()) ?? (() => undefined),
  };
}

const REFUSALS: readonly Refusal[] = ["world_not_found", "code_taken", "world_busy", "world_locked", "kicked", "room_full", "too_many_worlds", "storage_full", "storage_down", "bad_request", "version_mismatch", "replaced", "signed_out", "world_removed", "old_land"];
/** Reads the reason out of whatever a door threw. Anything unknown counts as not reachable. */
export function refusalOf(error: unknown): Refusal {
  const e = error as { code?: unknown; message?: unknown } | null, words = `${String(e?.code ?? "")} ${String(e?.message ?? "")}`;
  if (words.includes("authentication_required")) return "signed_out";
  return REFUSALS.find((r) => words.includes(r)) ?? "unreachable";
}
/** World codes that came with a refusal: at the limit, the worlds this person already has. */
export const codesIn = (error: unknown): string[] => String((error as { message?: unknown } | null)?.message ?? "").split(" ").slice(1).map(readCode).filter((c) => c !== null);
/** Another knock of this page has not come to an end in all that time. */
export const noTurn = (error: unknown): boolean => String((error as { message?: unknown } | null)?.message ?? "") === NO_TURN;
/** True when a place that was held for us is gone for good, as opposed to a line that is still down. */
export function seatIsGone(error: unknown): boolean {
  const e = error as { code?: unknown; message?: unknown } | null, words = `${String(e?.code ?? "")} ${String(e?.message ?? "")}`;
  return /multiplayer_reconnect_expired|multiplayer_reconnect_unavailable|party_reconnect_mismatch|invalid or expired|already consumed|not found|failed to reconnect|\b52[1-6]\b/i.test(words);
}
