/**
 * Playing in a shared world, from the first knock on the door to leaving it. Holds the connection, the world and the
 * maker together through dropped lines, a full room, and the hand-over every room makes before the host closes it.
 */
import { GENERATOR_VERSION } from "../world";
import { SendBudget } from "./budget";
import { GOODBYE, codesIn, noTurn, seatIsGone, refusalOf, type Connector, type RoomLink, type Visitor } from "./connect";
import { decodeChanges } from "./edits";
import { EMOTES, type PingKind } from "./emotes";
import { GuestSim } from "./guest-sim";
import { encodeInputs } from "./inputs";
import { Ledger, type NetWorld } from "./ledger";
import { BATCH_TICKS, CLOSE, CONTENT_MARK, LONGEST_HOLE, MAX_BATCH, MAX_CLIENT_FRAME, MAX_ORDERS, NET_VERSION, PING_RANGE, SEAT_HOLD } from "./limits";
import { DOWN, UP, newCode, readCode, type Bye, type CrewMember, type EmoteNote, type FarEvent, type Hello, type JoinOptions, type LampSite, type NewWorld, type Notice, type PackState, type BoxState, type PingNote, type Profile, type Refusal, type Saying, type Resting, type Welcome } from "./messages";
import { ByteWriter } from "./bytes";
import { decodePicture } from "./picture";
import { decodeSigns } from "./signs";
import type { SimSnapshot } from "../sim";

export type Status = "joining" | "playing" | "reconnecting" | "moving" | "closed";
export interface TokenBox { read(): string | null; write(value: string): void; clear(): void }

export interface TogetherOptions {
  connector: Connector;
  /**
   * Code of the world to enter, in whatever way somebody typed it. Leave it out to open a new one with `create`, or leave both out to follow your PlayDrop
   * party: the host then puts you into the world your friend is in, and without such a party you get "world_not_found".
   */
  code?: string;
  /** Opens a new world, or this one if the code is free. */
  create?: NewWorld;
  /** A solo world to bring along, from soloBytes(). */
  bring?: Uint8Array;
  /** Builds the land for a seed and its edits: a WorldClient in the browser, a World in tests. */
  makeWorld(seed: number, edits: Uint8Array): NetWorld;
  /**
   * Where the ticket back to a held place is kept across a page reload. Defaults to sessionStorage. The ticket is good
   * for one player on one build and is thrown away when either changes, when somebody signs out, and on leaving.
   */
  tokens?: TokenBox;
  /** Do not go back to a held place: the host has a new seat for us, as it does when a party starts. Without `create`, that may be in a world of any code. */
  anew?: boolean;
  /**
   * Asked when a room lets us in. PlayDrop may answer with one of another world than the one we named: where a page was before it was loaded again, or where
   * a party meets. `wrong` counts how often in a row that has happened, so 0 is our own world. True to stay in another one. Otherwise that place is given up
   * and the door is asked once more, and the second no ends the visit.
   */
  accept?: (room: string, code: string, wrong: number) => boolean;
  /** This room has let us in although nobody waits for it any more. True to hear its code before we leave, by way of `accept`: that may have been our only seat. */
  asks?: () => boolean;
  /** The page was in this world until it was loaded again. A door that is shut for the moment is then waited for, as a page that had stayed open would. */
  back?: boolean;
  /** For such a knock: something else waits behind it, so the next no is the last one. */
  hurry?: () => boolean;
  /** Ends the knock at once, whatever the door still answers. No land is built for it. */
  signal?: AbortSignal;
  now?: () => number;
}
export interface TogetherEvents {
  status: (status: Status, why: Refusal | null) => void;
  crew: (crew: readonly CrewMember[]) => void;
  notice: (notice: Notice) => void;
  emote: (note: { from: number; id: string }) => void;
  ping: (note: PingNote) => void;
}

/** Thrown by Together.open(). `why` picks the sentence to show; `worlds` lists your own worlds when you have too many. */
export class TogetherError extends Error { constructor(readonly why: Refusal, readonly worlds: readonly string[] = []) { super(why); this.name = "TogetherError"; } }

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
/** Reasons that pass by themselves, so somebody who was inside goes on knocking. */
export const PASSES: readonly Refusal[] = ["unreachable", "world_busy", "room_full", "storage_down"];
/** Knocks after the first before the way back counts as lost. With the pauses between them that is a little over a minute. */
const MOST_TRIES = 14;
/** Lines lost before the maker stood in the world that are made good without a word: a few while no door has answered, for then there may be no room at all, and more once one has. */
const EARLY = 3, EARLY_INSIDE = 5, LONG_GONE = 45_000;
/** Closes a line in such a way that Colyseus takes it for broken at once, also when no goodbye gets through any more. Its own code for that. */
const TRY_AGAIN = 4010;
/** Milliseconds without an answer to the newest steps after which no more are sent. */
const STALLED = 700;
/** While nothing is answered, one message in this many milliseconds asks whether anybody is there. */
const PROBE = 1500;
/** Messages that may go out at once when somebody leaves. With all that `CLIENT_RATE` allows in the same second they stay below what the host cuts off. */
const LAST_WORDS = 10;
const TICKET = "opencraft.together";
/**
 * The way back, for a page that is loaded again. `token` opens the held place and is good for as long as that is kept, counted from `held`.
 * The code leads back without it as well. `at` is the last moment this visit was alive, and `by` tells the visits of one tab apart.
 */
interface Ticket { code?: string; at?: number; by?: string; token?: string; held?: number; user?: string; build?: string }
export function sessionTokens(): TokenBox {
  // Storage may be blocked in a frame; then a reload simply joins again by code.
  const safe = <T>(f: () => T, otherwise: T): T => { try { return f(); } catch { return otherwise; } };
  return {
    read: () => safe(() => sessionStorage.getItem(TICKET), null),
    write: (v) => safe(() => sessionStorage.setItem(TICKET, v), undefined),
    clear: () => safe(() => sessionStorage.removeItem(TICKET), undefined),
  };
}

/** Packs a solo world for `bring`. */
export function soloBytes(world: { exportEdits(): Uint8Array }, snapshot: SimSnapshot): Uint8Array {
  const edits = world.exportEdits();
  return new ByteWriter(edits.length + 4096).uint(edits.length).raw(edits).text(JSON.stringify(snapshot)).done();
}

/** Milliseconds before the next knock. It grows, and it differs a little from friend to friend. */
const pauseAfter = (tries: number): number => Math.min(8000, 400 * 1.6 ** tries) * (0.7 + Math.random() * 0.6);

export class Together {
  status: Status = "joining";
  why: Refusal | null = null;
  code: string;
  world!: NetWorld;
  sim!: GuestSim;
  info: Pick<Welcome, "name" | "mode" | "saved" | "locked" | "ownerLock" | "saveTrouble" | "full"> = { name: "", mode: "journey", saved: true, locked: false };
  crew: readonly CrewMember[] = [];
  /** Your own id in the crew list, pings and emotes. */
  you = 0;
  /** So many of those who are here rest, and the night waits for the others. Null when it does not. */
  resting: Resting | null = null;
  /** Clock time at which this room hands over to the next. */
  endsAt = Infinity;
  readonly budget: SendBudget;

  private ledger: Ledger | null = null;
  private link: RoomLink | null = null;
  private epoch = ""; private rev = 0;
  private welcome: Welcome | null = null; private parts: Uint8Array[] = [];
  private token = ""; private tokenAt = 0; private droppedAt = 0;
  /** Clock time at which the held place was last known to be ours. */
  private heldAt = 0;
  private readonly mark = Math.random().toString(36).slice(2);
  /** The token an earlier visit left for this one. */
  private found: string | null = null;
  /** Knocks since the maker last stood in the world, and whether this connection has brought it there. */
  private tries = 0; private met = false;
  /** Lines lost before the maker stood in the world, and whether a room has let us in at all. */
  private early = 0; private linked = false;
  /** A room of another world has let us in instead of the one we knocked at. */
  private astray = false;
  /** Our code is that of a world. Whoever follows a party has none before they are inside. */
  private sure: boolean;
  /** Newest step sent, newest one answered, and when an answer last came. */
  private sentTo = 0; private answered = 0; private answeredAt = 0; private probedAt = 0; private easyUntil = 0;
  /** Ticks played since the room was last heard. Not milliseconds: a page that slept has not listened either. */
  private quiet = 0;
  /** The solo world somebody brings along, until the room answers that it is in. After a cut it starts again from its first byte, on both ends. */
  private bringing: Uint8Array | null; private brings = 0;
  private readonly listeners = new Map<string, Set<(...a: unknown[]) => void>>();
  private ready: { done: () => void; failed: (e: TogetherError) => void } | null = null;
  private readonly now: () => number;
  private readonly tokens: TokenBox;
  private recovering = false;
  private readonly who: Visitor | null;
  private stopWho: (() => void) | null = null;

  private constructor(private readonly o: TogetherOptions, code: string) {
    this.code = code; this.sure = !!o.create || (o.code !== undefined && !o.anew);
    this.who = o.connector.who?.() ?? null;
    this.now = o.now ?? (() => performance.now());
    this.tokens = o.tokens ?? sessionTokens();
    this.budget = new SendBudget(this.now);
    this.bringing = o.bring ?? null;
  }

  /** Resolves once the land is here and the maker stands in it. Rejects with a TogetherError. */
  static async open(o: TogetherOptions): Promise<Together> {
    // Rooms are found by their exact code, so it is brought into its one true form here, and a wrong one goes no further.
    const code = o.code === undefined ? newCode() : readCode(o.code);
    if (!code) throw new TogetherError("world_not_found");
    const t = new Together(o, code);
    t.stopWho = o.connector.onWho?.(() => t.checkWho()) ?? null;
    const stop = () => t.giveUp();
    o.signal?.addEventListener("abort", stop, { once: true });
    const ready = new Promise<void>((done, failed) => { t.ready = { done, failed }; });
    ready.catch(() => undefined);
    // Not waited for: when the player changes meanwhile, the answer is known at once, however long the door takes.
    void t.knock().then((link) => t.arrive(link)).catch((e: unknown) => t.refused(e));
    if (o.signal?.aborted) t.giveUp();
    try { await ready; } finally { o.signal?.removeEventListener("abort", stop); }
    return t;
  }
  /** Nobody waits any more. A connection that is on its way is let go as soon as it is here. */
  private giveUp(): void { this.close(null); }

  /** A held place first: with eight friends there is no other one free. */
  private async knock(): Promise<RoomLink> {
    const { back } = this.o;
    // The seat a party holds is only used by joining. Once we have been let in there is a place of our own.
    let ticket = this.o.anew && !this.linked ? null : this.readTicket();
    const create = this.o.create && { ...this.o.create, mark: this.mark, ...(this.bringing ? { bring: this.bringing.length } : {}) };
    const options: JoinOptions = create ? { key: this.code, create } : { key: this.code };
    for (let tries = 0; ;) {
      // From here on the door would let in whoever is signed in now, and that may be somebody else.
      if (this.over()) throw new TogetherError(this.why ?? "signed_out");
      if (back) this.keepWay();
      try { return ticket ? await this.o.connector.reconnect(ticket, this.wanted) : await this.o.connector.join(options, this.wanted); } catch (e) {
        if (this.over()) continue;                                             // the note is somebody else's now
        if (noTurn(e)) throw e;
        const why = refusalOf(e);
        // A line that is still down says nothing about the held place.
        if (ticket && !((back || this.linked) && why === "unreachable" && !seatIsGone(e) && Date.now() - this.heldAt < SEAT_HOLD * 1000)) { ticket = this.token = ""; if (!back) this.tokens.clear(); continue; }
        // A line that breaks just now says nothing about the room behind it.
        if (!back && why === "unreachable" && this.early < (this.linked ? EARLY_INSIDE : EARLY)) { await wait(pauseAfter(this.early++)); continue; }
        if (back ? tries >= MOST_TRIES || !PASSES.includes(why) || this.o.hurry?.() : tries >= 4 || why !== "world_busy") throw e;
        // "Busy" passes: the last room is writing its final save.
        await wait(back ? pauseAfter(tries) : 600 * (tries + 1));
        tries++;
      }
    }
  }
  private readTicket(): string | null {
    let token: string | null = null;
    try {
      const t = JSON.parse(this.tokens.read() ?? "null") as Ticket | null, w = this.who, held = t?.held ?? t?.at ?? 0;
      if (t && w && t.user === w.user && t.build === w.build && t.code === this.code && typeof t.token === "string" && Date.now() - held < SEAT_HOLD * 1000) { token = this.token = t.token; this.heldAt = held; }
    } catch { /* not one of ours */ }
    // One that is not good for this visit is not good for any later one either.
    if (!token) this.tokens.clear();
    return this.found = token;
  }
  /**
   * The line was lost before the maker stood in the world, and the room did not keep the place: it only does so for whoever has confirmed that they are in.
   * There is nothing here yet that could be lost, so we knock once more as if for the first time. The answer goes to the one who still waits in open().
   */
  private async afresh(): Promise<void> {
    if (this.early >= EARLY_INSIDE) return this.close("unreachable");
    this.bringing = this.o.bring ?? null;                                     // a room that has ended may have taken with it what had arrived
    await wait(pauseAfter(this.early++));
    if (this.over()) return;
    try { this.arrive(await this.knock()); } catch (e) { this.refused(e); }
  }
  /**
   * The room is of another world than the one we knocked at. That place is given up and the door is asked once more. Whoever plays already has their land
   * under their feet, which is no use in any other world, so there is no staying for them. After a second wrong answer the right one cannot be reached.
   */
  private async turnBack(link: RoomLink): Promise<void> {
    const again = this.astray;
    this.astray = true; this.link = null; this.token = ""; this.tokens.clear();
    this.letGo(link);
    if (again) return this.close("unreachable");
    if (this.sim) return void this.recover();
    this.bringing = this.o.bring ?? null;
    try { this.arrive(await this.knock()); } catch (e) { this.refused(e); }
  }
  private refused(e: unknown): void { const why = refusalOf(e); this.close(why, why === "too_many_worlds" ? codesIn(e) : []); }
  private over(): boolean { return this.status === "closed"; }
  /** Asked by a door that lets one knock in after the other. */
  private readonly wanted = (): boolean => !this.over();
  /** A connection that was asked for a while ago is here. If the visit has ended since, nobody may stand in the room for it. */
  private arrive(link: RoomLink): void {
    this.checkWho();
    if (!this.over()) this.attach(link); else if (this.o.accept && this.o.asks?.()) void this.askWorld(link, this.o.accept); else this.letGo(link);
  }
  /**
   * The player has gone back while the door was still opening. That was the seat in the party's room, and PlayDrop may not have another one for them. So we
   * ask which world this is before we leave: with its code they still find in when they change their mind.
   */
  private async askWorld(link: RoomLink, accept: NonNullable<TogetherOptions["accept"]>): Promise<void> {
    await new Promise<void>((done) => {
      link.onMessage("*", () => undefined);
      link.onMessage(DOWN.welcome, (w: Welcome) => { accept(link.roomId ?? "", w.code, 1); done(); });
      link.onLeave(() => done()); link.onError(() => undefined);
      link.send(UP.hello, this.hello()); setTimeout(done, GOODBYE);
    });
    this.letGo(link);
  }
  /** Leaves for good: the place is not held and the line is not mended. */
  private letGo(link: RoomLink): void {
    if (link.reconnection) link.reconnection.enabled = false;
    void link.leave(true).catch(() => undefined);
  }
  /** Somebody signed in or out. This maker belongs to the one who came in, so for anybody else the visit is over. */
  private checkWho(): void {
    const now = this.o.connector.who?.() ?? null;
    if (!this.over() && this.who && now?.user !== this.who.user) this.close("signed_out");
  }
  private keepTicket(): void {
    if (!this.link) return;
    this.token = this.link.reconnectionToken; this.tokenAt = this.now(); this.heldAt = Date.now();
    this.keepWay();
  }
  /** Notes the way back. A page that is loaded again while the line is down, or while the room moves, finds it as well. */
  private keepWay(): void {
    if (!this.who || !this.sure || this.over()) return;
    const t: Ticket = { code: this.code, at: Date.now(), by: this.mark, user: this.who.user, build: this.who.build, ...(this.token ? { token: this.token, held: this.heldAt } : {}) };
    this.tokens.write(JSON.stringify(t));
  }
  /** Throws the note away, but only its own. A visit that began meanwhile may have put a newer one there. */
  private dropTicket(): void {
    try { const t = JSON.parse(this.tokens.read() ?? "null") as Ticket | null; if (t && t.by !== this.mark && t.token !== this.found) return; } catch { /* not readable, so of no use to anybody */ }
    this.tokens.clear();
  }

  // ---- the connection ------------------------------------------------------------------------------------------------

  private attach(link: RoomLink): void {
    this.link = link; this.linked = true; this.met = false; this.resting = null;
    if (link.reconnection) Object.assign(link.reconnection, { minUptime: 1000, maxEnqueuedMessages: 0 });   // old inputs are worthless after a break
    const mine = <A extends unknown[]>(f: (...a: A) => void) => (...a: A) => { if (this.link === link) f(...a); };
    const hear = <T>(type: string, f: (m: T) => void) => link.onMessage(type, mine((m: T) => { this.quiet = 0; try { f(m); } catch (e) { this.broken(e); } }) as (m: never) => void);
    hear<Welcome>(DOWN.welcome, (m) => this.onWelcome(m));
    hear<Uint8Array>(DOWN.part, (b) => this.onPart(b));
    hear<Uint8Array>(DOWN.edits, (b) => { const e = decodeChanges(b); if (this.sim) this.sim.takeEdits(e); this.rev = e.rev; });
    hear<Uint8Array>(DOWN.picture, (b) => this.sim?.takePicture(decodePicture(b)));
    hear<PackState>(DOWN.pack, (m) => this.sim?.takePack(m));
    hear<BoxState>(DOWN.box, (m) => this.sim?.takeBox(m));
    hear<Profile>(DOWN.profile, (m) => this.sim?.takeProfile(m));
    hear<LampSite[]>(DOWN.lamps, (m) => this.sim?.takeLamps(m));
    hear<FarEvent[]>(DOWN.events, (m) => this.sim?.takeEvents(m));
    hear<Saying[]>(DOWN.lines, (m) => this.sim?.takeLines(m));
    hear<Uint8Array>(DOWN.signs, (b) => this.sim?.takeSigns(decodeSigns(b)));
    hear<CrewMember[]>(DOWN.crew, (m) => this.onCrew(m));
    hear<EmoteNote>(DOWN.emote, (m) => { const e = EMOTES[m.emote]; if (e) this.tell("emote", { from: m.from, id: e.id }); });
    hear<PingNote>(DOWN.ping, (m) => this.tell("ping", m));
    hear<Notice>(DOWN.notice, (m) => this.onNotice(m));
    hear<Resting>(DOWN.rest, (m) => { this.resting = m.n > 0 ? m : null; this.tell("crew", this.crew); });
    hear<Bye>(DOWN.bye, (m) => { if (m.why === "removed") this.close("world_removed"); else void this.follow(); });
    link.onError(mine(() => undefined));
    link.onDrop(mine(() => this.onDrop()));
    // The client library confirms that it is back only after this call, and until the room has read that, it holds no place for us. So that goes first,
    // before a whole world that a slow line takes seconds to carry. The new ticket is there only then as well.
    link.onReconnect(mine(() => queueMicrotask(mine(() => this.greet()))));
    // The server holds a seat only after a drop. A deliberate SDK exit has already released it.
    let released = false;
    link.onLeave(mine((code: number) => {
      if (released) this.token = "";
      this.onLeave(code);
    }));
    // PlayDrop's SDK leaves the room by itself when a party starts, and nobody asks us before. It does so by way of this very object, and so the last ticks
    // still go first. After that the room hears nothing more from here, so the maker stands still.
    const leave = link.leave.bind(link);
    link.leave = (consented = true) => {
      if (this.link === link) {
        this.sendRest();
        if (this.sim) this.sim.frozen = true;
        if (consented) released = true;
      }
      return leave(consented);
    };
    this.greet();
  }
  /** Something from the room could not be read. The land may be wrong now, so this connection starts over with all of it. */
  private broken(e: unknown): void {
    console.error("[together] a message could not be used:", e);
    if (!this.sim) return this.close("bad_request");
    this.epoch = "";
    void this.link?.leave(false).catch(() => undefined);
  }
  private isUp(): boolean { return !!this.link && this.link.connection.isOpen; }
  private hello(): Hello { return { v: NET_VERSION, mark: CONTENT_MARK, gen: GENERATOR_VERSION, epoch: this.epoch, rev: this.rev }; }
  private greet(): void {
    if (!this.isUp()) return;
    this.budget.take();
    this.link!.send(UP.hello, this.hello());
    this.parts = []; this.welcome = null;
    this.keepTicket();
    if (this.bringing) void this.bring(this.bringing);
  }
  /** A founder's solo world, in slices the host accepts and at a pace it allows. */
  private async bring(bytes: Uint8Array): Promise<void> {
    // A line that is mended is still the same link, so what was on its way before the cut knows by this number that it is over.
    const run = ++this.brings, slice = MAX_CLIENT_FRAME - 1024;
    for (let i = 0; i < bytes.length; i += slice) {
      while (!this.budget.take(4)) await wait(60);
      if (run !== this.brings || this.bringing !== bytes || !this.isUp()) return;
      this.link!.sendBytes(UP.bring, bytes.subarray(i, i + slice));
    }
  }

  // The line of the room we left on the way to the next one says nothing here any more, see `mine`. So whatever breaks while we move is the new one.
  private onDrop(): void {
    if (this.status === "closed") return;
    this.droppedAt = this.now();
    if (this.sim) this.sim.frozen = true;
    this.become("reconnecting");
  }
  private onLeave(code: number): void {
    this.link = null;
    if (this.status === "closed") return;
    if (code === CLOSE.replaced) return this.close("replaced");
    if (code === CLOSE.version) return this.close("version_mismatch");
    if (code === CLOSE.kicked) return this.close("kicked");
    if (code === CLOSE.nonsense) return this.close("bad_request");
    if (code === CLOSE.upload) return this.close("bad_upload");
    if (code === CLOSE.removed) return this.close("world_removed");
    // After most of a minute without a line the player hears of it. The client library has knocked all that time.
    if (!this.sim) { if (this.droppedAt && this.now() - this.droppedAt > LONG_GONE) this.close("unreachable"); else void this.afresh(); return; }
    if (code === CLOSE.moved || code === CLOSE.silent || this.status === "moving") this.token = "";
    void this.recover();
  }

  /**
   * A line can be dead without a word, and a browser may not notice for minutes. The room speaks ten times a second, so by now nobody hears what is built here.
   * From here on it is a line that broke: the maker stands still, the player is told, the room holds the place, and the client library looks for the way back.
   */
  private hangUp(link: RoomLink): void { this.sendRest(); this.onDrop(); link.connection.close(TRY_AGAIN); }

  /** The line is down for longer than the quick reconnection covers. Our place first, then the front door. */
  private async recover(): Promise<void> {
    if (this.recovering) return;
    this.recovering = true;
    if (this.status === "playing") this.onDrop();
    try {
      // A room that lets us in and at once out again is not knocked at without a pause.
      if (!this.met && this.tries++ > 0) await wait(pauseAfter(this.tries - 2));
      if (this.tries > MOST_TRIES) { this.close("unreachable"); return; }
      while (this.status === "reconnecting" || this.status === "moving") {
        this.keepWay();
        try {
          const held = this.token && this.now() - this.droppedAt < SEAT_HOLD * 1000;
          const link = held ? await this.o.connector.reconnect(this.token, this.wanted) : await this.o.connector.join({ key: this.code }, this.wanted);
          this.arrive(link);
          return;
        } catch (e) {
          if (this.over()) return;
          if (this.token && seatIsGone(e)) { this.token = ""; continue; }
          const why = refusalOf(e);
          if (!PASSES.includes(why) || this.tries >= MOST_TRIES) { this.close(why); return; }
          await wait(pauseAfter(this.tries++));
        }
      }
    } finally { this.recovering = false; }
  }

  /** The room is about to end. Everybody meets again in the next one, a moment apart so they do not all knock at once. */
  private async follow(): Promise<void> {
    if (this.status === "closed" || this.status === "moving") return;
    const old = this.link;
    this.link = null; this.token = ""; this.met = true;                        // the place ends with its room, the way back does not
    if (this.sim) this.sim.frozen = true;
    this.become("moving"); this.keepWay();
    void old?.leave(true).catch(() => undefined);
    await wait(300 + Math.random() * 1500);
    await this.recover();
  }

  // ---- getting level -------------------------------------------------------------------------------------------------

  private onWelcome(w: Welcome): void {
    const { link } = this, wrong = w.code === this.code ? 0 : this.astray ? 2 : 1;
    if (link && (wrong || !this.sim)) {
      const stay = this.o.accept ? this.o.accept(link.roomId ?? "", w.code, wrong) : !this.sure;
      if (wrong && (this.sim || !stay)) return void this.turnBack(link);
    }
    // Room notices can arrive between slices of the world. Never overwrite a newer notice at the last slice.
    this.info = { name: w.name, mode: w.mode, saved: w.saved, locked: w.locked, ownerLock: w.ownerLock, saveTrouble: !!w.saveTrouble, full: !!w.full };
    this.resting = w.resting?.n ? w.resting : null;
    this.welcome = w; this.parts = []; this.code = w.code; this.you = w.you; this.bringing = null;
    if (!this.sure) { this.sure = true; this.keepWay(); }
    if (w.sync !== "world") this.enter(w, null);
  }
  private onPart(bytes: Uint8Array): void {
    const w = this.welcome;
    if (!w || w.sync !== "world") return;
    this.parts.push(bytes.slice());                                           // the buffer belongs to the socket
    if (this.parts.length < w.parts) return;
    const all = new Uint8Array(this.parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of this.parts) { all.set(p, at); at += p.length; }
    this.parts = [];
    this.enter(w, all);
  }
  private enter(w: Welcome, edits: Uint8Array | null): void {
    if (!this.ledger) {
      if (!edits) return this.close("bad_request");
      this.world = this.o.makeWorld(w.seed, edits);
      this.ledger = new Ledger(this.world);
      this.sim = new GuestSim(this.ledger, w, this.now);
      this.sim.onTick = () => this.flush();
    } else {
      if (edits) this.ledger.replace(edits); else this.ledger.undo();
      this.sim.enter(w);
    }
    this.epoch = w.epoch; this.rev = w.rev; this.met = true; this.tries = 0; this.astray = false;
    this.sentTo = this.answered = this.sim.answered; this.easyUntil = this.quiet = 0;
    this.endsAt = this.now() + w.endsIn;
    this.keepTicket();
    this.onCrew(w.crew);
    this.become("playing");
    this.ready?.done(); this.ready = null;
  }
  private onCrew(crew: CrewMember[]): void { this.crew = crew; if (this.sim) this.sim.crew = crew; this.tell("crew", crew); }
  private onNotice(n: Notice): void {
    if (n.kind === "locked" || n.kind === "unlocked") this.info = { ...this.info, locked: n.kind === "locked", ownerLock: n.ownerLock };
    if (n.kind === "not_saving" || n.kind === "saving_again") this.info = { ...this.info, saveTrouble: n.kind === "not_saving" };
    if (n.kind === "world_full" || n.kind === "room_again") this.info = { ...this.info, full: n.kind === "world_full" };
    if (n.kind === "closing_soon" && n.ms !== undefined) this.endsAt = this.now() + n.ms;
    this.tell("notice", n);
  }

  // ---- sending -------------------------------------------------------------------------------------------------------

  /**
   * Called after every simulation tick. Sends about fifteen messages a second, never more than the budget allows. What is sent into a network that
   * stands still arrives all at once when it moves again, and too many messages in one second end the connection. So nothing more is sent while no answer
   * comes, and what has waited goes out in a few large messages. A tick that has changed the land does not wait for its message to fill up, as long as there
   * is room for one more: whatever ends this page or its line, the block that stands here is then on its way.
   */
  private flush(): void {
    const out = this.sim.outgoing, now = this.now(), { answered } = this.sim;
    if (this.status !== "playing" || !this.isUp()) { out.length = 0; return; }
    if (++this.quiet > LONGEST_HOLE) return this.hangUp(this.link!);
    if (answered !== this.answered || answered >= this.sentTo) { this.answered = answered; this.answeredAt = now; }
    const stalled = now - this.answeredAt > STALLED;
    if (stalled) this.easyUntil = now + 1500;
    const enough = now < this.easyUntil ? BATCH_TICKS * 3 : this.ledger!.changed === this.sim.seq ? 1 : BATCH_TICKS;
    if (out.length < enough || (stalled && now - this.probedAt < PROBE) || !this.budget.take(2)) return;
    this.probedAt = now;
    // The ticket's age tells a reloaded page whether the place can still be held.
    if (now - this.tokenAt > 5000) this.keepTicket();
    this.sendTicks();
  }
  /** One message with the oldest ticks that wait. */
  private sendTicks(): void {
    const out = this.sim.outgoing;
    // The room throws a message with too many orders away whole, so the ticks after the last one that fits wait for the next message.
    let n = 0, orders = 0;
    while (n < out.length && n < MAX_BATCH && (orders += out[n].commands.length) <= MAX_ORDERS) n++;
    const ticks = out.splice(0, Math.max(1, n));
    this.sentTo = ticks[ticks.length - 1].input.tick;
    const shown = ticks.findLast(t => t.strikeSeen !== undefined)?.strikeSeen ?? this.sim.playout.at;
    this.link!.sendBytes(UP.inputs, encodeInputs({ first: ticks[0].input.tick, seen: Math.max(0, Math.round(shown)), ticks }));
  }
  /**
   * Somebody goes, or the browser may take this page away without another word. What still waits here is sent as it is, or the last blocks would only have
   * stood on this page. That is one message, or a few after a hole in the line, and never so many that the host would take us for one who floods it.
   */
  sendRest(): void {
    for (let n = 0; n < LAST_WORDS && this.status === "playing" && this.isUp() && this.sim.outgoing.length; n++) { this.budget.take(); this.sendTicks(); }
  }
  private say(type: string, message: unknown): boolean {
    if (this.status !== "playing" || !this.isUp() || !this.budget.take()) return false;
    this.link!.send(type, message);
    return true;
  }
  /** False when it could not be sent right now. */
  emote(id: string): boolean { const i = EMOTES.findIndex((e) => e.id === id); return i >= 0 && this.say(UP.emote, i); }
  ping(kind: PingKind, x: number, y: number, z: number): boolean {
    const p = this.sim.player, at = { x: Math.floor(x), y: Math.max(0, Math.min(127, Math.floor(y))), z: Math.floor(z) };
    return Math.hypot(at.x - p.x, at.y - p.y, at.z - p.z) <= PING_RANGE && this.say(UP.ping, { kind, ...at });
  }
  /** The room this visit is in, or null while there is none. */
  get roomId(): string | null { return this.link?.roomId ?? null; }
  /** The keeper may close the door to newcomers and ask somebody to leave. */
  get keeper(): boolean { return this.crew.some((c) => c.id === this.you && c.keeper); }
  get canLock(): boolean { return this.keeper && (!this.info.ownerLock || this.crew.some((c) => c.id === this.you && c.owner)); }
  lock(on: boolean): boolean { return this.canLock && this.say(UP.door, { lock: on }); }
  /** Deletes this world for everybody. Only its owner can, and nothing brings it back, so ask twice. */
  removeWorld(): boolean { return this.crew.some((c) => c.id === this.you && c.owner) && this.say(UP.door, { remove: true }); }
  /** Asks somebody to leave. They cannot come back to this world until its owner forgives them. */
  sendAway(id: number): boolean { return this.keeper && this.say(UP.door, { kick: id }); }
  /** Lets everybody back in who was ever sent away. Only the owner can. */
  forgive(): boolean { return this.crew.some((c) => c.id === this.you && c.owner) && this.say(UP.door, { forgive: true }); }

  /** Goes home. The maker and everything it carries stay with the world. */
  async leave(): Promise<void> {
    this.sendRest();
    const link = this.link;
    this.link = null;
    this.close(null);
    if (!link) return;
    if (link.reconnection) link.reconnection.enabled = false;
    // On a dead line no answer ever comes, so do not wait for one long.
    await Promise.race([link.leave(true).catch(() => undefined), wait(GOODBYE)]);
  }

  // ---- telling the game ----------------------------------------------------------------------------------------------

  on<K extends keyof TogetherEvents>(type: K, f: TogetherEvents[K]): () => void {
    const set = this.listeners.get(type) ?? new Set(), call = f as unknown as (...a: unknown[]) => void;
    this.listeners.set(type, set.add(call));
    return () => { set.delete(call); };
  }
  private tell<K extends keyof TogetherEvents>(type: K, ...a: Parameters<TogetherEvents[K]>): void { for (const f of [...this.listeners.get(type) ?? []]) f(...a); }
  private become(status: Status): void { if (this.status === status) return; this.status = status; this.tell("status", status, this.why); }
  /** Whatever ends a visit, its room is left with it. Nobody stands in a room that no page looks at, and the next gate only opens after that. */
  private close(why: Refusal | null, worlds: readonly string[] = []): void {
    if (this.status === "closed") return;
    this.sendRest();
    const { link } = this;
    this.link = null; this.why = why; this.dropTicket(); this.stopWho?.(); this.stopWho = null;
    if (this.sim) this.sim.frozen = true;
    this.become("closed");
    this.ready?.failed(new TogetherError(why ?? "unreachable", worlds)); this.ready = null;
    if (link) this.letGo(link);
  }
}
