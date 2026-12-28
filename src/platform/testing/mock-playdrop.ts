/**
 * A stand-in for PlayDrop, used by the tests and by tools/mock-host.html. It follows the public description of the save
 * contract: one document per player, replaced whole, refused when another device saved first or when it is too large.
 * Parties and seats in rooms are in mock-party.ts. The game never imports this file.
 */
import type { Corners, LoginReason, PlaydropSdk, Phase, SdkGlobal, SdkParty } from "../sdk";
import { OneRoom, type MockParties, type MockRooms } from "./mock-party";

const refuse = (code: string, status: number, more: object = {}): Error => Object.assign(new Error(code), { code, status, ...more });

/** The saves on the server, shared by every mock device that plays with it. */
export class MockCloud {
  private readonly rows = new Map<string, { text: string; rev: number }>();
  /** Every accepted or refused write, with its time. */
  readonly writes: { at: number; owner: string; bytes: number; ok: boolean }[] = [];
  limit = 1024 * 1024;
  offline = false;
  read(owner: string): { data: Record<string, unknown> | null; rev: number } {
    if (this.offline) throw refuse("network_error", 0);
    const row = this.rows.get(owner);
    return { data: row ? (JSON.parse(row.text) as Record<string, unknown>) : null, rev: row?.rev ?? 0 };
  }
  write(owner: string, data: unknown, rev: number): number {
    const text = JSON.stringify(data), bytes = new TextEncoder().encode(text).length, entry = { at: Date.now(), owner, bytes, ok: false };
    this.writes.push(entry);
    if (this.offline) throw refuse("network_error", 0);
    if (bytes > this.limit) throw refuse("custom_save_too_large", 413);
    if (rev !== (this.rows.get(owner)?.rev ?? 0)) throw refuse("save_revision_changed", 412);
    this.rows.set(owner, { text, rev: rev + 1 });
    entry.ok = true;
    return rev + 1;
  }
  peek<T = Record<string, unknown>>(owner: string): T | null { const r = this.rows.get(owner); return r ? (JSON.parse(r.text) as T) : null; }
  /** Puts a save there as if another device had written it. */
  put(owner: string, data: unknown): void { this.rows.set(owner, { text: JSON.stringify(data), rev: (this.rows.get(owner)?.rev ?? 0) + 1 }); }
}

export interface MockOptions {
  cloud?: MockCloud;
  userId?: number | null;
  phase?: Phase;
  /** Milliseconds before `init()` answers. Infinity never does. */
  initDelay?: number;
  initError?: string;
  /** Milliseconds for each read and write. */
  latency?: number;
  storage?: "session" | "memory" | "device";
  language?: string; audioAllowed?: boolean; corners?: Corners | null; launchPayload?: string | null; inviteCards?: boolean;
  /** Without them, `onPartyChange` throws `party_unavailable`, as on a host that has no parties. */
  parties?: MockParties | null;
  /** Without them the host has no `multiplayer` at all. */
  rooms?: MockRooms | null;
  /**
   * "messy": every piece of party news comes a second time a moment later, when a newer one may have overtaken it. The
   * guide promises neither order nor single delivery, so the game has to live with both.
   */
  partyNews?: "calm" | "messy";
  /** The host covers and pauses the game while it offers an account, until somebody has signed in or `resume()` is called. */
  promptPauses?: boolean;
}
/** So late the second copy of messy news is, in milliseconds. */
const LATE = 180;
const news = <A extends unknown[]>() => {
  const fns = new Set<(...a: A) => void>();
  return { clear: () => fns.clear(), on: (fn: (...a: A) => void) => { fns.add(fn); return () => { fns.delete(fn); }; }, emit: (...a: A) => { for (const f of [...fns]) f(...a); } };
};
const launchOf = (p: SdkParty): string => `${p.partyId}:${p.launch?.revision}`;
const sleep = (ms: number) => (ms ? new Promise<void>((r) => { if (ms !== Infinity) setTimeout(r, ms); }) : Promise.resolve());

export class MockPlaydrop implements SdkGlobal {
  readonly cloud: MockCloud;
  /** What the game asked for, in order: "init", "ready", "error:…", "unlock:…", "share", "review", "prompt". */
  readonly calls: { at: number; name: string; detail?: unknown }[] = [];
  readonly guest = "guest";
  /** What the SDK in this page keeps of its rooms. */
  private readonly room = new OneRoom((room) => { const { parties, userId } = this.o, { roomId } = room; if (userId !== null) parties?.entered(userId, roomId, room); return (goodbye) => { if (userId !== null) parties?.left(userId, roomId, goodbye); }; });
  private o: Required<MockOptions>;
  private saved: { data: Record<string, unknown> } | null = null;
  private rev = 0; private hydrated = false; private needsRead = false; private epoch = 0;
  private paused = false; private failures: Error[] = [];
  /**
   * Writes sent although the save had never been read. The public guides do not say what a host does with them, so this
   * one does the worst: it replaces what was stored. The game must keep this at 0.
   */
  blindWrites = 0;
  /** This host tells everybody about the session again each time the game asks for a sign-in. */
  loginNews = false;
  private readonly pauseNews = news<[string]>(); private readonly resumeNews = news<[string]>(); private readonly phaseNews = news<[Phase]>();
  private readonly audioNews = news<[boolean]>(); private readonly cornerNews = news<[Corners | null]>();
  private readonly partyNews = news<[SdkParty | null]>();
  private prompting = false; private closeWindow: (() => void) | null = null;
  private readonly authNews = news<[{ isLoggedIn: boolean; userId: number | null; username: string | null }]>();

  constructor(o: MockOptions = {}) {
    this.cloud = o.cloud ?? new MockCloud();
    this.o = {
      cloud: this.cloud, userId: null, phase: "play", initDelay: 0, initError: "", latency: 0, storage: "session", language: "en",
      audioAllowed: true, corners: null, launchPayload: null, inviteCards: true, parties: null, rooms: null, partyNews: "calm", promptPauses: false, ...o,
    };
    this.unwatch = this.o.parties?.watch(() => this.sendParty()) ?? null;
  }
  private readonly unwatch: (() => void) | null;
  /** The page it was made for is gone. */
  retire(): void { this.unwatch?.(); this.room.gone(); }
  private note(name: string, detail?: unknown): void { this.calls.push({ at: Date.now(), name, detail }); }
  count(name: string): number { return this.calls.filter((c) => c.name === name).length; }
  get owner(): string { return this.o.userId === null ? this.guest : `user${this.o.userId}`; }
  private get auth() { return { isLoggedIn: this.o.userId !== null, userId: this.o.userId, username: this.o.userId === null ? null : `player${this.o.userId}` }; }

  // Things a host does.
  pause(reason = "host_overlay"): void { this.paused = true; this.pauseNews.emit(reason); }
  resume(reason = this.prompting ? "auth_prompt" : "host_overlay"): void { this.paused = this.prompting = false; this.resumeNews.emit(reason); }
  setPhase(p: Phase): void { this.o.phase = p; this.phaseNews.emit(p); }
  setAudio(on: boolean): void { this.o.audioAllowed = on; this.audioNews.emit(on); }
  setCorners(c: Corners | null): void { this.o.corners = c; this.cornerNews.emit(c); }
  private partyEpoch = 0;
  /** As with a host session replacement, a listener from the old session cannot be used again. */
  resetPartySession(): void { this.partyEpoch++; this.partyNews.clear(); }
  /** Another player, or null for a guest. News comes before the new save is loaded, as with the real SDK. */
  setPlayer(userId: number | null): void {
    this.resetPartySession();
    this.o.userId = userId; this.saved = null; this.rev = 0; this.hydrated = false; this.needsRead = false; this.epoch++;
    if (userId === null) this.hydrateNow();
    if (this.prompting && userId !== null) this.resume();
    this.authNews.emit(this.auth);
    if (this.o.parties) this.sendParty();
  }
  /** News of the party as the host sees it now. */
  private sendParty(): void {
    const p = this.o.parties!.of(this.o.userId);
    this.roomNews();                                                          // the SDK sees to its rooms before the game hears of it
    this.partyNews.emit(p);
    const epoch = this.partyEpoch;
    if (this.o.partyNews === "messy") setTimeout(() => { if (this.partyEpoch === epoch) this.partyNews.emit(p); }, LATE);
  }
  private roomNews(): void { const p = this.o.parties?.of(this.o.userId); this.room.party(p?.launch ? launchOf(p) : null, p?.launch?.roomId); }
  /** Any news at any time, however wrong. */
  tellParty(p: SdkParty | null): void { this.partyNews.emit(p); }
  /** The player closes the party window. */
  closeParty(): void { const close = this.closeWindow; this.closeWindow = null; close?.(); }
  private prompt(reason?: LoginReason): void { this.note("prompt", reason); if (this.o.promptPauses) { this.prompting = true; this.pause("auth_prompt"); } }
  private get person() { return { id: this.o.userId!, name: `player${this.o.userId}` }; }
  /** The host reads the save again by itself, for example when the network returns. Not every host may do that. */
  reread(): void { this.hydrateNow(); }
  /** The session is renewed for the same player, without any news about it. */
  renewSilently(): void { this.failures = []; }
  /** Another player takes over, and the news of it is late. */
  swapSilently(userId: number | null): void { this.o.userId = userId; this.hydrateNow(); }
  /** The next writes fail with this instead of reaching the server. */
  failNext(code: string, status = 500, more: object = {}): void { this.failures.push(refuse(code, status, more)); }

  private hydrateNow(): void {
    try { const r = this.cloud.read(this.owner); this.saved = r.data && { data: r.data }; this.rev = r.rev; this.hydrated = true; this.needsRead = false; }
    catch { this.needsRead = true; }
  }

  async init(): Promise<PlaydropSdk> {
    this.note("init"); this.room.gone(); this.roomNews();                    // a page that is loaded again brings an SDK that knows nothing of the one before
    await sleep(this.o.initDelay);
    if (this.o.initError) throw refuse(this.o.initError, 0);
    this.hydrateNow();
    const mock = this;
    return {
      host: {
        get phase() { return mock.o.phase; }, get isPaused() { return mock.paused; }, get audioAllowed() { return mock.o.audioAllowed; },
        get reservedCorners() { return mock.o.corners; }, get launchPayload() { return mock.o.launchPayload; },
        get language(): string { if (!mock.o.language) throw refuse("host_locale_unavailable", 0); return mock.o.language; },
        get locale(): string { throw refuse("host_locale_unavailable", 0); },
        ready: () => mock.note("ready"), error: (m) => mock.note("error", m),
        onPause: mock.pauseNews.on, onResume: mock.resumeNews.on, onPhaseChange: mock.phaseNews.on,
        onAudioAllowedChange: mock.audioNews.on, onReservedCornersChange: mock.cornerNews.on,
        async share(options) {
          if (options?.invite && !mock.o.inviteCards) throw refuse("host_share_invite_unsupported", 0);
          if (options?.payload !== undefined && !/^[A-Za-z0-9_-]{1,256}$/.test(options.payload)) throw refuse("host_share_payload_invalid", 0);
          mock.note("share", options);
        },
        async requestReview() { mock.note("review"); },
      },
      me: {
        get isLoggedIn() { return mock.auth.isLoggedIn; }, get userId() { return mock.auth.userId; }, get username() { return mock.auth.username; },
        get appData() { return mock.saved && { data: structuredClone(mock.saved.data), seq: mock.rev }; },
        get saveCapabilities() { return { storage: mock.o.storage, retryAfterMs: 0, needsRead: mock.needsRead }; },
        async login() {
          if (mock.o.userId === null) { mock.prompt(); return; }
          const epoch = mock.epoch;
          mock.note("login");
          await sleep(mock.o.latency);
          if (mock.loginNews && epoch === mock.epoch) mock.authNews.emit(mock.auth);
          if (epoch !== mock.epoch || mock.hydrated) return;
          mock.hydrateNow();
          if (mock.needsRead) throw refuse("network_error", 0);
        },
        // Resolves when the request is sent. What comes of it is only known from `onAuthChange`, or the page is loaded again.
        async promptLogin(options) { mock.prompt(options?.reason); },
        onAuthChange: mock.authNews.on,
        async updateAppData(data) {
          const epoch = mock.epoch, owner = mock.owner, rev = mock.rev, text = JSON.stringify(data);
          await sleep(mock.o.latency);
          if (epoch !== mock.epoch) throw refuse("runtime_app_data_session_changed", 0);
          const failure = mock.failures.shift();
          if (failure) throw failure;
          if (mock.needsRead) {
            mock.blindWrites++;
            if (mock.cloud.offline) throw refuse("network_error", 0);
            mock.cloud.put(owner, JSON.parse(text)); mock.hydrateNow();
            return mock.saved;
          }
          try {
            mock.rev = mock.cloud.write(owner, JSON.parse(text), rev);
            mock.saved = { data: JSON.parse(text) as Record<string, unknown> };
          } catch (error) {
            if ((error as { status: number }).status === 412) mock.hydrateNow();
            throw error;
          }
          return mock.saved;
        },
      },
      achievements: {
        async unlock(key) { mock.note(`unlock:${key}`); },
        async setProgressAtLeast(key, total) { mock.note(`progress:${key}`, total); },
      },
      app: { id: 1, version: "1.0.0" },
      social: {
        /** Resolves when the window has closed, also when nobody was invited. */
        async openParty() {
          mock.note("party");
          if (!mock.o.parties) throw refuse("party_unavailable", 0);
          if (mock.o.userId === null) { mock.prompt("party"); return; }
          mock.pause(); mock.o.parties.open(mock.o.userId);
          await new Promise<void>((done) => { mock.closeWindow = done; });
          mock.resume();
        },
        /** Tells how things stand, and then every change. The SDK has to ask its host first, so nothing is known yet when this returns. */
        onPartyChange(cb) {
          if (!mock.o.parties) throw refuse("party_unavailable", 0);
          let on = true; const off = mock.partyNews.on(cb), { parties } = mock.o, epoch = mock.partyEpoch;
          void sleep(mock.o.latency).then(() => { if (on && epoch === mock.partyEpoch) cb(parties.of(mock.o.userId)); });
          return () => { on = false; off(); };
        },
      },
      ...(mock.o.rooms ? { multiplayer: {
        /** Uses up the seat the party holds for this player. Without one, everybody joins by themselves. Never another room than the party's. */
        join(room: string, options: Record<string, unknown> = {}) {
          mock.note("join", options);
          return mock.room.open(room, undefined, async () => {
            await sleep(mock.o.latency);
            // The host offers an account by itself. The game waits for `onAuthChange` and joins again.
            if (mock.o.userId === null) { mock.prompt("multiplayer"); throw refuse("authentication_required", 401); }
            const back = mock.o.parties?.place(mock.o.userId);
            if (back) try { return { room: await mock.o.rooms!.reconnect(mock.person, room, back) }; } catch { mock.o.parties!.forget(mock.o.userId); throw refuse("party_seat_expired", 0); }
            // A seat was given out by the room itself, which never hears what this page asked for.
            const { person } = mock, seat = await mock.o.parties?.seatFor(person.id) ?? null, party = mock.o.parties?.of(person.id);
            try {
              return { room: await mock.o.rooms!.join({ ...person, party: !!seat, leader: party?.leaderUserId ?? undefined }, room, seat?.roomId ? {} : options, seat?.roomId ?? null), ...(seat?.roomId && party ? { launch: launchOf(party) } : {}) };
            } catch (error) {
              // The host ends this coordinated start on a refused leader join. A later start must survive a late rejection.
              const current = mock.o.parties?.of(person.id);
              if (seat && !seat.roomId && party?.leaderUserId === person.id && current?.launch && launchOf(current) === launchOf(party)) mock.o.parties!.cancel();
              throw error;
            }
          });
        },
        reconnect(room: string, token: string) {
          mock.note("reconnect");
          return mock.room.open(room, token, async () => {
            await sleep(mock.o.latency);
            if (mock.o.userId === null) throw refuse("authentication_required", 401);
            const seat = mock.o.parties?.seat(mock.o.userId);
            if (seat?.roomId && !token.startsWith(`${seat.roomId}:`)) throw refuse("party_reconnect_mismatch", 409);
            // Only the room itself can say that the place is gone. A line that is down says nothing about it, and its own words are passed on.
            try { return { room: await mock.o.rooms!.reconnect(mock.person, room, token) }; } catch (e) { throw [404, 410, 522, 524].includes(Number((e as { code?: unknown }).code)) ? refuse("multiplayer_reconnect_expired", 410) : e; }
          });
        },
      } } : {}),
      device: { async enableControllerInput() { throw refuse("controller_input_unavailable", 0); }, gamepad: () => null },
    };
  }
}
