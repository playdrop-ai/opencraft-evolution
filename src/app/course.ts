/**
 * Where the player is, and what comes next. Presses, invites, a party that starts, somebody signing in, a room that
 * closes: all of them may come early, late, twice or in the wrong order, so all of them come through here. This file
 * knows the rules and nothing of the page; `Hands` does the work and tests replace it.
 *
 *                 press on a world
 *     STARTING ----------------------------+
 *        | the host has answered,          |         +----------- the save moved on, load it again
 *        | or its time is over             v         v                          |
 *        +-------> TITLE ---- press ---> OPENING ---------> SOLO ---------------+
 *                   ^  ^ |                  |              ^    |
 *                   |  | |                  | cannot be    |    | code, invite, party
 *                   |  | +-- code, invite,  | opened       |    |
 *                   |  |     party, new     v              |    v
 *                   |  +-------------------(*)       refused:  KNOCKING ------- let in ------> SHARED
 *                   |                                TITLE, or the SOLO world      ^              |
 *                   |                                we came from; the shared one  | other code,  |
 *                   |                                is entered again by its code  | party        |
 *                   |                                                              +--------------+
 *                   +--- left, closed by the room, or somebody else signed in ---- SOLO, SHARED, OPENING, KNOCKING
 *
 *     FAILED can follow from anywhere: no picture can be drawn. Only loading the page again leads out of it.
 *
 * The player rests in STARTING, TITLE, SOLO and SHARED. OPENING and KNOCKING are ways between two places, and nothing may
 * push in there. What arrives meanwhile goes into the pocket, one slot for each kind, and the pocket is looked through
 * every time a resting place is reached, something new goes in, the door or the player changes, or a question is
 * answered. So nothing is lost in a gap and nothing happens twice. The order in the pocket:
 *
 *   1. a party that starts     takes open questions away, because friends are waiting in it
 *   2. a gate pressed before   the door was known, or before somebody signed in (kept over a reload of the page)
 *   3. the shared world we came from, when the next gate stayed shut or the page was loaded again
 *   4. an invite               walks in from the title, asks everywhere else, and waits on the title after "Not now"
 *   5. a friend's seed         is offered on the title and only mentioned elsewhere
 *   6. worlds of a guest       are asked about on the title
 *
 * KNOCKING leaves a solo world standing until the shared one is really there, and a refused gate leads back to it. A shared
 * world cannot wait like that: PlayDrop lets a page be in one of them at a time, so its room is left before anybody knocks at
 * the next gate. The maker stays there with all it carries, the code goes into the pocket, and whoever is refused or goes back
 * knocks there once more. For the same reason a leader whose party starts stays in the shared world they stand in, because the
 * friends come there, and a friend only leaves one for the party's once that is there.
 *
 * KNOCKING has three parts, and what "back" means depends on them:
 *
 *   before      nobody has let us in. The world we came from (`from`, `was`) may still stand, and then we simply stay in it.
 *   within      a room has let us in, but its land is not drawn yet. We are its guest already, so going back leaves it first.
 *   arrived     the land is there, and with it SHARED.
 *
 * Only this file moves the player. `Hands` tells what is there and does one thing at a time: `stop` ends all that a knock has
 * reached, so what comes next begins with nothing half open. `visit` grows with every step, so an answer that comes late finds
 * nobody waiting for it. A party that is started once more is no new step while we are on the way to it: the knock goes on.
 *
 * A seat that PlayDrop holds for us in the party's room is stronger than any code: the next knock leads there, whatever world
 * it names. So the room that lets us in is held against the one the party meets in (`accept`). If nobody has answered that
 * start, we are where we were going to go anyway. If the player wants to be elsewhere, that room is left and we knock once more.
 */
import { PASSES, TogetherError, codeFrom, type Refusal } from "../net";
import type { Launch, SdkParty } from "../platform";
import type { NewWorldChoice } from "../ui/model";
import type { Way } from "./friends";

export type Place = "starting" | "title" | "opening" | "solo" | "knocking" | "shared" | "failed";
/** One way into a shared world: a code, a new world, a copy of a solo one, or the party's own. */
export interface Gate {
  code?: string; fresh?: NewWorldChoice; bring?: string;
  /** The party launch this answers: "party:revision". Everybody in it derives the same code from that. */
  party?: string;
  /** Somebody else opens the world, so it may not be there yet. */
  follow?: boolean;
  /** The way back into the shared world we came from: another gate stayed shut, or the page was loaded again. */
  back?: boolean;
}
/** The code of the world a party meets in, the same for everybody who sees the same launch. */
export const partyCode = (launch: string): string => codeFrom(`party ${launch}`);
export type Ask =
  | { kind: "bring" } | { kind: "reuse"; code: string; name: string } | { kind: "invite" } | { kind: "strays" }
  /** The running solo world is played in another place at the same time. "Yes" goes on here. */
  | { kind: "elsewhere" }
  /**
   * `inside`: the gate closed behind us during a visit. `follow`: the leader of the party was to open that world. `offer` is what "yes" does.
   * `late`: the party has had its room for a while and we never got in. PlayDrop does not say what becomes of a seat whose room has ended; a new start of the party helps.
   */
  | { kind: "refused"; why: Refusal; worlds: readonly string[]; inside: boolean; follow: boolean; late?: boolean; offer: "again" | "own" | "reload" | "ok" };
/** Lines the player reads without having to answer. `withParty`: PlayDrop has led us to the party's world and not where we wanted to go. */
export type Tell = "closed" | "looking" | "signIn" | "switched" | "visitOver" | "reload" | "broken" | "seedWaits" | "partyOver" | "leaderGone" | "withParty";
/** Thrown by `Hands` when a solo world cannot be read. */
export class WorldBroken extends Error {}

export interface Hands {
  /** The title page, with nothing running behind it. */
  showTitle(): void;
  /** Loads a solo world and lets its maker in. False when the player stayed out. `still` turns false once nobody waits for it any more. */
  openSolo(id: string, still: () => boolean): Promise<boolean>;
  /** Opens a gate. A solo world may only go once the new one is there, and a shared one has to be left before. Rejects with a TogetherError. */
  knock(gate: Gate, still: () => boolean): Promise<void>;
  /** Nobody waits at that gate any more. */
  stopKnock(): void;
  /** The world that runs is whole, with its maker in it. */
  stands(): boolean;
  goOn(): void;
  /** Saves and puts away whatever runs. `foreign`: its owner has gone, so nothing of it may stay in sight. */
  putAway(foreign: boolean): void;
  /** Null when the question was taken away instead of answered. */
  ask(q: Ask): Promise<boolean | null>;
  /** Takes away every open question. */
  hush(): void;
  tell(what: Tell): void;
  /** Something that pages show has changed. */
  changed(): void;
  reload(): void;
  /** Keeps a few words over a reload of the page. */
  keep(text: string | null): void;
  who(): { signedIn: boolean; userId: number | null };
  /** Nobody is in the middle of something on the title. */
  free(): boolean;
  /** The running solo world has been overtaken from somewhere else. It is neither played nor saved until it has been loaded again. */
  letLie(): void;
  /** The solo world that runs, and the code of the shared one. Null also when the room has ended the visit that was about to begin. */
  running(): string | null;
  here(): string | null;
  /** PlayDrop's name for the room of that shared world, to be held against the one the party meets in. */
  roomId(): string | null;
  /** The last owned world, when there is no space for a new one. Never share it without asking. */
  atLimit?(): { code: string; name: string } | null;
  chooseShared?(): void;
  /** That shared world is kept when nobody is in it any more. */
  lasts(): boolean;
  offerSeed(seed: number, mode: "journey" | "workshop"): void;
  /** Worlds a guest left on this device that nobody has been asked about yet. */
  strays(): boolean;
  takeStrays(mine: boolean): void;
}

/** So long a gate waits for somebody to sign in. */
export const GATE_WAITS = 5 * 60_000;
/** News that there is no party carries no number, so it may be an old one that was late. It has to stand for this long before anybody believes it. */
export const NO_PARTY_STANDS = 1_500;
/** The same world loaded again twice within this time: somebody plays it in two places at once, and has to say which. */
export const TWO_PLACES = 2 * 60_000;
/** A leader may take a while: a phone loads slowly, or there is a question to answer first. A friend who has knocked waits so long for a world that is not there yet. */
export const PARTY_PATIENCE = 75_000;
/**
 * Until the party has its room nobody can let a friend in. From hosts that never tell of it the friend guesses: soon with nothing to lose, and late out of
 * another shared world. Once it has its room, a friend who finds nothing there for `LATE` will not find it later either.
 */
const SOON = 1_500, LATE = 20_000;
/** So many rooms and their worlds are remembered. A party meets in one of the last. */
const ROOMS_KNOWN = 8;
/** What a room says about itself, and not about the line or the player. */
const OF_ITSELF: readonly Refusal[] = ["world_locked", "kicked", "room_full", "world_removed"];
/** Trying the same thing again may work. */
export const mayRetry = (why: Refusal): boolean => ["code_taken", "world_busy", "world_locked", "room_full", "storage_down", "unreachable", "world_not_found", "signed_out"].includes(why);

interface Wanted { gate: Gate; at: number; signIn: boolean }
/** What outlives a reload of the page. */
interface Kept {
  wanted?: Wanted;
  /** The link that has already led somewhere or was put off. */
  link?: string;
  /** The launch that led into the shared world the page is in. */
  party?: string;
  /** The shared world the page has left for another gate, and since when. */
  back?: { code: string; at: number };
  /** The launch behind that gate. */
  going?: string;
  /** The rooms that have let the page in, each with the code of its world. */
  known?: [room: string, code: string][];
}

export class Course {
  place: Place = "starting";
  /** Grows with every way in or out. */
  visit = 0;
  /** The party as PlayDrop last described it. */
  snapshot: SdkParty | null = null;

  /** Null until it is known whether this copy of the game has shared worlds at all. */
  private door: boolean | null = null;
  /** Whether the party had its room when we last knocked. */
  private stood = false;
  // On the way.
  private from: "title" | "solo" | "shared" = "title"; private gate: Gate | null = null; private gone = false;
  /** The world we came from: the name of a solo one, or the code of a shared one. And since when we are on the way. */
  private was: string | null = null; private since = 0;
  /** A room has let us in since then. It may be of the very world we came from. */
  private entered = false;
  /** PlayDrop has led us to the party although we had asked for another world, twice. */
  private led = false;
  /** What the room said when it ended a visit while a gate was being opened. */
  private over: { why: Refusal | null; code: string } | null = null;
  // The pocket. A party that starts is read from the snapshot and is not kept twice.
  private wanted: Wanted | null = null; private back: string | null = null; private invite: string | null = null;
  /** Since when we want to go back there, and the launch that has to be over first. */
  private leftAt = 0; private held = "";
  /** What the player has put off: a link, and a launch of the party. */
  private later: string | null = null; private put = "";
  /**
   * The rooms that have let us in, the newest last, and their worlds. Whoever has used up the seat in the party's room finds in by that code, also after a
   * visit to another world and after the page was loaded again.
   */
  private known = new Map<string, string>();
  /** The world of this launch has refused us, and why. PlayDrop may go on leading us there. */
  private shut: { key: string; why: Refusal } | null = null;
  /** The page was loaded again out of a shared world. */
  private returned = false;
  private seed: { seed: number; mode: "journey" | "workshop" } | null = null;
  /** The running solo world has to be loaded again. */
  private stale: string | null = null; private reloaded = { id: "", at: -Infinity };
  /** The launch that has been answered. */
  private taken = "";
  /** The launch that led into the shared world we are in. */
  private inside = "";
  /** The last start of a party that has brought us into its room, also after we have left. */
  private been = "";
  /** How often there was news of a party, and the newest numbers of each. */
  private news = 0;
  private readonly seen = new Map<string, { party: number; launch: number }>();
  /** A launch that was called off. Late news about it does not count, only news from after that. */
  private off: { key: string; party: number } | null = null;
  private linked = ""; private linkRoom: string | null = null; private usedLink = ""; private seedTold = false; private closedTold = false;
  /** The question that is open, and the launch it belongs to. */
  private asking: Ask["kind"] | null = null; private askedFor = ""; private asked = 0;
  private me: number | null;

  constructor(private readonly hands: Hands, private readonly now: () => number = Date.now, private readonly pause = (ms: number) => new Promise<void>((done) => { setTimeout(done, ms); })) { this.me = hands.who().userId; }

  get resting(): boolean { return this.place === "starting" || this.place === "title" || this.place === "solo" || this.place === "shared"; }
  /** Nobody has said yet whether there are gates here. */
  get looking(): boolean { return this.door === null; }
  get home(): boolean { return this.place === "starting" || this.place === "title"; }
  /** An invite the player has put off. The title and the friends page show it. One of the party stands for as long as that start does. */
  get waiting(): string | null { return this.put && this.started()?.key === this.put ? partyCode(this.put) : this.later; }

  // ---- What the player presses ---------------------------------------------------------------------------------------

  /** A solo world. */
  open(id: string): void { if (this.home) { this.press(); void this.opening(id); } }
  /** A shared one. */
  enter(gate: Gate): void {
    if (!this.resting) return;
    // The party's world has no code before its leader is in it, and a seat waits there. So this is no gate like the others.
    const party = !!this.put && gate.code === this.waiting && this.started()?.key === this.put;
    this.press();
    if (party) { this.taken = ""; this.look(); return; }
    if (this.door === null) { this.wanted = { gate, at: this.now(), signIn: false }; this.hands.tell("looking"); } else void this.knock(gate);
  }
  /** Enter a chosen world before bringing up the party picker, while no seat is waiting on this join. */
  async beforeParty(code: string): Promise<boolean> {
    if (!this.resting || !this.door || this.launch()) return false;
    const { userId } = this.hands.who();
    this.press();
    await this.knock({ code });
    return this.place === "shared" && this.hands.here() === code && this.hands.who().userId === userId;
  }

  /** Back from the page that says a gate is being opened. */
  giveUp(): void {
    if (this.place !== "knocking") return;
    const { gate } = this;
    if (gate?.code && gate.code === this.back) this.wayBack(null);             // it was that very world
    if (gate?.party) this.put = gate.party; else if (gate?.code && gate.code === this.linkRoom) this.putOff(gate.code);
    this.stop(); this.look();
  }
  leave(): void {
    if (this.place !== "solo" && this.place !== "shared") return;
    this.press(); this.goHome(); this.look();
  }
  /** Whoever presses something new does not want the old thing any more. */
  private press(): void { this.want(null); this.wayBack(null); }

  // ---- What comes from outside ---------------------------------------------------------------------------------------

  /** Whether there are shared worlds here. Comes again when the host turns up late. */
  hostKnown(door: boolean): void {
    this.door = door;
    if (this.place === "starting") this.place = "title";
    this.hands.changed(); this.look();
  }
  /**
   * What the page kept from before it was loaded again: a wanted gate, and the shared world it was in. `ticket` is the code its last visit has noted. A
   * page that had just left one world for another has no such note, but it knows the way back.
   */
  restore(kept: string | null, ticket: string | null): void {
    let k: Kept | null = null;
    try { k = JSON.parse(kept ?? "null") as Kept | null; } catch { /* not ours */ }
    const w = k?.wanted, left = k?.back && typeof k.back.code === "string" && this.now() - Number(k.back.at) < GATE_WAITS ? k.back.code : null;
    this.back = ticket ?? left; this.leftAt = this.now(); this.returned = this.back !== null;
    if (w && typeof w.gate === "object" && w.gate && this.now() - Number(w.at) < GATE_WAITS) this.wanted = { gate: w.gate, at: Number(w.at), signIn: true };
    if (typeof k?.link === "string") this.usedLink = k.link;
    if (Array.isArray(k?.known)) this.known = new Map(k.known.filter((e) => typeof e?.[0] === "string" && typeof e[1] === "string"));
    // The launch that still stands in the first snapshot is the one this page has already followed. A ticket that is not from the world we left is from the one after it.
    const led = ticket !== null && ticket !== left && k?.going ? k.going : k?.party;
    if (this.back && typeof led === "string") this.taken = this.inside = led;
    this.look();
  }
  /** The link the game was opened with. The same one may be handed over more than once. */
  link(launch: Launch): void {
    const text = JSON.stringify(launch);
    if (text === this.linked) return;
    this.linked = text;
    // A page that was loaded again still carries the link of its first visit. A new link counts for more than the way back.
    const used = text === this.usedLink;
    if (launch.kind === "world") { if (!used) this.seed = { seed: launch.seed, mode: launch.mode }; }
    else {
      this.linkRoom = launch.room;
      if (!used) { this.invite = launch.room; this.wayBack(null); } else if (!this.returned || this.back !== launch.room) this.later = launch.room;
    }
    this.hands.changed(); this.look();
  }
  /** Every snapshot of the party: the first one, repeats, and some that were overtaken on their way. */
  party(p: SdkParty | null): void {
    if (p && this.overtaken(p)) return;
    const news = ++this.news;
    if (p || !this.snapshot) this.heed(p); else void this.pause(NO_PARTY_STANDS).then(() => { if (news === this.news) this.heed(null); });
  }
  private heed(p: SdkParty | null): void {
    this.snapshot = p;
    if (p && this.off && (p.revision === undefined || p.revision > this.off.party)) this.off = null;
    this.callOff();
    if (p) { this.takeLead(p); this.meetHere(); }
    this.hands.changed(); this.look();
  }
  /** On the way to the party's world, or asked about it first. */
  private get answering(): boolean { return !!this.taken && (this.place === "knocking" ? this.gate?.party : this.askedFor) === this.taken; }
  /** The start we are answering is over, or there is a newer one. */
  private callOff(): void {
    const launch = this.launchKey(), key = this.taken, next = this.started();
    if (!this.answering || launch === key) return;
    if (next && this.goesOn(next, key)) {
      this.taken = next.key;
      if (this.place === "knocking") this.gate = { ...this.gate!, party: next.key }; else this.askedFor = next.key;
      this.keep();
      return;
    }
    // Nobody waits any longer behind that gate.
    this.taken = ""; this.off = { key, party: this.seen.get(key.slice(0, key.lastIndexOf(":")))?.party ?? 0 };
    if (this.place === "knocking") this.stop(); else this.hush();
    if (!launch) this.hands.tell("partyOver");
    this.look();
  }
  /**
   * The same party has been started once more while we were answering its last start. What we do goes on for the new one: PlayDrop makes the room that its
   * leader is just opening the newest start's, and a friend who still waits has a seat for that. Only a friend who is in the old room already has to knock anew.
   */
  private goesOn(next: { key: string; leader: boolean }, key: string): boolean {
    if (!next.key.startsWith(key.slice(0, key.lastIndexOf(":") + 1))) return false;
    if (this.place !== "knocking") return next.leader === (this.asking === "bring" || this.asking === "reuse");
    return next.leader ? !this.gate!.follow : !!this.gate!.follow && (!this.within || this.withParty());
  }
  /**
   * We wait for the leader to open the world, and that leader has left the party. If the lead is ours now, nobody else will open it.
   * If nobody leads, it stays shut until somebody does.
   */
  private takeLead(p: SdkParty): void {
    if (this.place !== "knocking" || !this.gate?.follow || this.gate.party !== this.launchKey() || p.launch?.roomId) return;
    const led = this.isLed(p);
    if (led && p.leaderUserId !== this.hands.who().userId) return;
    this.taken = "";
    this.stop();
    if (!led) this.hands.tell("leaderGone");
  }
  /** We were about to leave for the party, and now it turns out that it meets in the very world we are still in. PlayDrop holds no seat for somebody who is there already. */
  private meetHere(): void {
    const key = this.launchKey();
    if (this.place !== "knocking" || !this.gate?.follow || this.gate.party !== key || !this.back || this.hands.here() !== this.back || this.within || !this.withParty()) return;
    if (this.stop()) this.settle(key);
  }
  /**
   * The party meets in the world we stand in. The room that PlayDrop names may have ended: when it loads the pages anew at a start, the world has another
   * one as soon as somebody is back in it.
   */
  private withParty(): boolean { const room = this.snapshot?.launch?.roomId; return !!room && (this.hands.roomId() === room || this.meeting() === this.hands.here()); }
  /** The party is where we stand. */
  private settle(key: string): void { this.taken = this.inside = this.been = key; this.keep(); this.hands.changed(); this.look(); }
  /** Whoever leads the party is in it. Older hosts do not say who is. */
  private isLed(p: SdkParty): boolean { return !p.members || p.leaderUserId == null || p.members.some((m) => m.userId === p.leaderUserId); }
  private overtaken(p: SdkParty): boolean {
    const id = String(p.partyId ?? ""), old = this.seen.get(id), party = p.revision ?? old?.party ?? 0, launch = p.launch?.revision ?? (p.revision === undefined ? old?.launch ?? 0 : 0);
    if (old && (party < old.party || (party === old.party && launch < old.launch))) return true;
    this.seen.set(id, { party, launch: Math.max(launch, old && party === old.party ? old.launch : 0) });
    return false;
  }
  /** Somebody signed in or out. */
  who(): void {
    const { userId } = this.hands.who();
    if (userId !== this.me) {
      if (this.me !== null) {
        // The old maker's invitations and pending snapshots belong to that account.
        if (this.askedFor) this.hush();
        this.taken = this.put = ""; this.shut = null; this.wayBack(null);
        this.news++; this.snapshot = null; this.off = null; this.seen.clear();
      }
      this.me = userId;
    }
    this.look();
  }
  /** The worlds in memory belong to somebody else from now on. */
  switched(): void {
    this.want(null); this.wayBack(null); this.stale = null;
    if (this.place === "opening" || this.place === "solo" || this.place === "knocking") {
      if (this.place === "knocking") this.hands.stopKnock();
      this.goHome(true); this.hands.tell("switched");
    }
    this.look();
  }
  /** The save of the running world holds something newer than the game does. */
  outdated(id: string): void { this.stale = id; this.look(); }
  /** The visit to a shared world is over, and the room or the line ended it. */
  ended(why: Refusal | null, code: string): void {
    // While a gate is being opened, this may be the world we have not left yet, and then only the way back is lost. Or it is the new one, and then
    // nobody stands anywhere once its land is here. `knock` looks.
    if (this.place === "knocking") { this.over = { why, code }; if (this.from === "shared") this.gone = true; if (code === this.back) this.wayBack(null); return; }
    if (this.place !== "shared") return;
    this.goHome();
    if (why === null) { this.look(); return; }
    if (why === "signed_out" && this.hands.who().signedIn) { this.hands.tell("visitOver"); this.look(); return; }
    void this.explain(why, { code }, [], true);
  }
  /** Nothing can be drawn. */
  failed(): void { this.visit++; this.hush(); this.place = "failed"; }

  // ---- The pocket ----------------------------------------------------------------------------------------------------

  /** Looks through the pocket. Does nothing on the way between two places. */
  look(): void {
    if (!this.resting) return;
    const party = this.door === null ? null : this.launch();
    if (party) {
      this.taken = party.key;
      if (this.door) { this.hush(); void this.join(party); return; }
      this.hands.tell("closed");
    }
    if (this.asking) return;
    if (this.stale) {
      const id = this.stale, here = this.place === "solo" && this.hands.running() === id;
      // Two pages that load each other's news for ever would let nobody play.
      if (here && this.reloaded.id === id && this.now() - this.reloaded.at < TWO_PLACES) { void this.elsewhere(id); return; }
      this.stale = null;
      if (here) { this.hands.tell("reload"); this.loadAgain(id); return; }
    }
    if (this.wanted && this.now() - this.wanted.at >= GATE_WAITS) this.want(null);
    if (this.wanted && this.door !== null && (!this.wanted.signIn || (this.door && this.hands.who().signedIn))) { const { gate } = this.wanted; this.want(null); void this.knock(gate); return; }
    if (this.held && this.held !== this.launchKey()) { this.held = ""; if (this.now() - this.leftAt >= GATE_WAITS) this.wayBack(null); }
    if (this.back && this.door && !this.held) { void this.knock({ code: this.back, back: true }); return; }
    if (this.invite && this.door) { void this.invited(this.invite); return; }
    // No shared worlds here. Should the host turn up late after all, the invite is still in the pocket.
    if (this.invite && this.door === false && !this.closedTold) { this.closedTold = true; this.hands.tell("closed"); }
    if (this.seed && this.home) { const s = this.seed; this.seed = null; this.hands.offerSeed(s.seed, s.mode); return; }
    if (this.seed && !this.seedTold) { this.seedTold = true; this.hands.tell("seedWaits"); }
    if (this.home && this.hands.strays()) void this.question({ kind: "strays" }).then((mine) => { if (mine !== null) { this.hands.takeStrays(mine); this.look(); } });
  }
  private loadAgain(id: string): void { this.reloaded = { id, at: this.now() }; void this.opening(id); }
  private async elsewhere(id: string): Promise<void> {
    const answer = this.question({ kind: "elsewhere" });
    this.hands.letLie();                                     // after asking: saving what there is may bring the same news once more
    const here = await answer;
    if (here === null) return;                               // it is asked again as soon as there is room for it
    this.stale = null;
    if (here) this.loadAgain(id); else { this.goHome(); this.look(); }
  }
  /** The start of our party that stands. A guest first needs an account, and somebody who is not in the party has nothing to do with it. */
  private started(): { key: string; leader: boolean } | null {
    const key = this.launchKey(), p = this.snapshot, { signedIn, userId } = this.hands.who();
    if (!key || !signedIn || !this.isLed(p!) || (p!.members && !p!.members.some((m) => m.userId === userId))) return null;
    return { key, leader: p!.leaderUserId === userId };
  }
  /** The same while it is waiting for an answer. */
  private launch(): { key: string; leader: boolean } | null { const s = this.started(); return s && s.key !== this.taken && s.key !== this.off?.key ? s : null; }
  /** The party has a room by now, as far as PlayDrop says. */
  roomStands(): boolean {
    const p = this.snapshot, l = p?.launch;
    return !!l && (l.status === "ready" || !!l.roomId || !!p.participants?.some((m) => m.userId === p.leaderUserId && m.state === "inGame"));
  }
  /**
   * A friend who follows the party may knock now. Before it has its room the knock would only wait at the one door PlayDrop has for this page, and the
   * world the friend stands in would be left for nothing. Hosts that do not say who is where do not tell of the room either.
   */
  private comes(): boolean {
    const p = this.snapshot, standing = this.hands.here() !== null, patience = p?.participants ? (standing ? Infinity : LATE) : standing ? LATE : SOON;
    return this.roomStands() || (!!p && this.now() - this.since >= patience);
  }
  private launchKey(): string {
    const p = this.snapshot, l = p?.launch;
    return l && (l.status === "joining" || l.status === "ready") ? `${p.partyId ?? ""}:${l.revision ?? 0}` : "";
  }
  private async join({ key, leader }: { key: string; leader: boolean }): Promise<void> {
    // Friends follow the leader, so the world the leader stands in is where everybody meets. PlayDrop makes its room the party's and holds their seats there.
    if (this.place === "shared" && (leader || this.withParty())) return this.settle(key);
    // A previous world may belong to somebody else. Never invite a party into a world we've left.
    // A refused leader join can end a launch. A full account must pick a real destination before that first attempt.
    const own = leader && this.hands.atLimit?.();
    const q: Ask | null = own ? { kind: "reuse", code: own.code, name: own.name }
      : leader ? (this.place === "solo" ? { kind: "bring" } : null)
      : this.place === "shared" && !this.hands.lasts() ? { kind: "invite" } : null;
    const yes = q && await this.question(q, key), party = this.taken;             // it may have been started once more meanwhile
    if (q && yes === null) { if (party === key) { this.taken = ""; this.look(); } return; }
    if (q?.kind === "reuse") {
      if (yes) return this.knock({ party, code: q.code });
      this.hands.chooseShared?.(); this.look(); return;
    }
    if (leader) return this.knock(yes ? { party, bring: this.hands.running()! } : { party, fresh: { name: "", seed: null, mode: "journey" } });
    if (yes === false) { this.put = party; this.hands.changed(); this.look(); return; }
    const code = this.meeting();
    return this.knock({ party, follow: true, ...(code ? { code } : {}) });
  }
  private async invited(code: string): Promise<void> {
    if (this.place === "shared" && this.hands.here() === code) { this.invite = null; this.look(); return; }
    if (!(this.home && this.hands.free())) {
      const go = await this.question({ kind: "invite" });
      if (go === null) return;                             // it stays in the pocket
      if (!go) { this.putOff(code); this.look(); return; }
    }
    this.invite = null;
    return this.knock({ code });
  }
  private putOff(code: string): void { this.invite = null; this.later = code; this.use(); this.hands.changed(); }
  private want(w: Wanted | null): void { const old = this.wanted; this.wanted = w; if (w || old) this.keep(); }
  /** The link has done what it can, so a reload does not start it once more. */
  private use(): void { this.usedLink = this.linked; this.keep(); }
  /** Notes the shared world we came from, or that there is none to go back to. */
  private wayBack(code: string | null): void {
    if (code === this.back) return;
    this.back = code; this.leftAt = this.now(); this.held = "";
    if (!code && this.place !== "shared") this.inside = "";                    // it was the launch that had led there
    this.keep();
  }
  private keep(): void {
    const { gate } = this, going = this.place === "knocking" ? gate?.party : "";
    const k: Kept = { ...(this.wanted?.signIn ? { wanted: this.wanted } : {}), ...(this.usedLink ? { link: this.usedLink } : {}), ...(this.inside ? { party: this.inside } : {}),
      ...(this.back ? { back: { code: this.back, at: this.leftAt } } : {}), ...(going ? { going } : {}), ...(this.known.size ? { known: [...this.known] } : {}) };
    this.hands.keep(Object.keys(k).length ? JSON.stringify(k) : null);
  }

  // ---- From place to place -------------------------------------------------------------------------------------------

  private depart(to: "opening" | "knocking"): () => boolean {
    this.hush();
    this.from = this.place === "solo" || this.place === "shared" ? this.place : "title"; this.gone = this.entered = this.led = false; this.over = null;
    this.was = this.from === "solo" ? this.hands.running() : this.from === "shared" ? this.hands.here() : null; this.since = this.now();
    this.place = to;
    const visit = ++this.visit;
    return () => visit === this.visit;
  }
  private arrive(at: "solo" | "shared"): void {
    const party = this.gate?.party ?? (this.gate?.back ? this.inside : "");
    this.place = at; this.gate = null; this.inside = party;
    if (party) this.been = party;
    // Ordinary entry also proves the host no longer diverts us into the previously refused party.
    if (at === "shared") { this.shut = null; this.note(); }
    if (this.led) this.hands.tell("withParty");
    this.wayBack(null); this.keep();
    if (at === "shared" && this.linkRoom !== null && this.linkRoom === this.hands.here()) this.use();
    this.hands.changed(); this.look();
  }
  private goHome(foreign = false): void { this.visit++; this.hush(); this.gate = null; this.hands.putAway(foreign); this.place = "title"; if (!this.back) this.inside = ""; this.keep(); this.hands.showTitle(); }

  private async opening(id: string): Promise<void> {
    const still = this.depart("opening");
    try {
      const inside = await this.hands.openSolo(id, still);
      if (!still()) return;
      if (inside) this.arrive("solo"); else { this.goHome(); this.look(); }
    } catch (error) {
      if (!still()) return;
      console.warn("The saved world could not be opened", error);
      this.goHome(); this.hands.tell("broken"); this.look();
    }
  }
  private async knock(gate: Gate): Promise<void> {
    if (!this.resting) return;
    if (!this.door) { this.hands.tell("closed"); this.look(); return; }
    const still = this.depart("knocking"), guest = !this.hands.who().signedIn;
    this.gate = gate; this.stood = this.roomStands();
    if (gate.party) this.put = "";
    if (gate.back) this.wayBack(gate.code!); else if (this.from === "shared" && gate.code !== this.hands.here()) this.wayBack(this.hands.here());
    this.keep();
    if (gate.code && gate.code === this.later) this.later = null;
    if (gate.code && gate.code === this.invite) this.invite = null;
    try { await this.hands.knock(gate, still); } catch (error) {
      if (!still()) return;
      // That was the answer to a start which is not the newest any more.
      if (gate.party && this.gate?.party !== gate.party) this.taken = "";
      void this.refused(error, this.gate ?? gate, guest);
      return;
    }
    if (!still()) return;
    if (this.hands.here() !== null) { this.arrive("shared"); return; }
    // The room ended the visit while the land behind the gate was still being built.
    const { why, code } = this.over ?? { why: null, code: gate.code };
    void this.refused(new TogetherError(why ?? "unreachable"), code ? { code, back: gate.back } : gate, guest, true);
  }
  /** The code of the world the party meets in, if a room of it has let us in before. */
  private meeting(): string | undefined { const room = this.snapshot?.launch?.roomId; return room ? this.known.get(room) : undefined; }
  private learn(room: string, code: string): void {
    this.known.delete(room); this.known.set(room, code);
    if (this.known.size > ROOMS_KNOWN) this.known.delete(this.known.keys().next().value!);
    this.keep();
  }
  /** What the door has to know about this gate. The page adds the world that is made or brought along. */
  way(gate: Gate): Way {
    const { visit } = this;
    return {
      code: gate.code ?? (gate.party ? partyCode(gate.party) : undefined), anew: !!gate.party, back: gate.back,
      accept: (room, code, wrong) => { this.learn(room, code); return visit === this.visit && this.place === "knocking" && (this.entered = !wrong || this.accept(room, code, wrong > 1)); },
      asks: () => this.started() !== null,
      ...(gate.follow ? { patience: () => (this.roomStands() ? LATE : PARTY_PATIENCE), meets: () => this.comes(), find: () => this.meeting() } : {}),
      ...(gate.back ? { hurry: () => this.called() } : {}),
    };
  }
  /** A party has been started, and we are to follow its leader. Whoever leads it goes home first, because the party meets there. */
  private called(): boolean { const start = this.launch(); return !!start && !start.leader; }
  /** The room that has let us in is of another world than the one we named. True when we stay. `again`: it is the second one in a row, after the first had been left. */
  private accept(room: string, code: string, again: boolean): boolean {
    const party = this.started(), meets = this.snapshot?.launch?.roomId;
    if (this.gate!.follow) return !meets || meets === room;
    if (!party || meets !== room || (!again && party.key === this.taken)) return false;
    this.gate = { party: party.key, code, follow: !party.leader }; this.taken = party.key; this.put = ""; this.led = again; this.keep();
    return true;
  }
  /** A room has let us in, and we stand in it. */
  private get within(): boolean { const here = this.hands.here(); return here !== null && (this.entered || this.from !== "shared" || here !== this.was); }
  /** Asked again when the world goes on in another room: PlayDrop may name that one at the next start, and it may have ended by then as well. */
  note(): void { const room = this.hands.roomId(), code = this.hands.here(); if (room && code) this.learn(room, code); }
  /** Back to where we came from, if that is still there. A shared world that has been left already waits in the pocket. */
  private stepBack(): boolean {
    const here = this.hands.here(), same = this.from === "shared" ? here === this.was && !this.entered : here === null && this.hands.running() === this.was;
    const whole = this.from !== "title" && !this.gone && same && this.hands.stands();
    this.gate = null; this.visit++;
    if (whole) { this.place = this.from; this.wayBack(null); this.keep(); this.hands.goOn(); this.hands.changed(); } else this.goHome();
    return whole;
  }
  /** Ends the knock with all it has reached. A room that has let us in is left, and a solo world that had made room for it is opened again. */
  private stop(): boolean {
    const { from, was, within } = this;
    if (within) this.note();
    this.visit++; this.hands.stopKnock();
    const whole = this.stepBack();
    if (!whole && from === "solo" && was) void this.opening(was);
    return whole;
  }

  /** `inside`: the player had been let in, or was there until the page was loaded again. */
  private async refused(error: unknown, gate: Gate, guest: boolean, inside = !!gate.back): Promise<void> {
    const known = error instanceof TogetherError, why: Refusal = known ? error.why : "unreachable";
    if (!known) console.error("[friends]", error);
    // The room of the party has told us the same a moment ago, so that is where PlayDrop has led us again. This says nothing about the world we wanted to go to.
    if (!gate.party && this.shut?.why === why && this.shut.key === this.launchKey()) {
      if (gate.back) this.held = this.shut.key;
      this.stepBack(); this.hands.tell("withParty"); this.look();
      return;
    }
    // That gate was only given up because a party calls. Its world may still open afterwards.
    const later = !!gate.back && PASSES.includes(why) && this.called();
    if (gate.party && OF_ITSELF.includes(why)) this.shut = { key: gate.party, why };
    // A failed return makes the original party launch available again.
    if (gate.back && this.taken === this.inside) this.taken = "";
    if (!later && (inside || gate.code === this.back)) this.wayBack(null);
    this.stepBack();
    if (error instanceof WorldBroken) { this.hands.tell("broken"); this.look(); return; }
    if (why === "signed_out" && !this.hands.who().signedIn) {
      this.wayBack(null);                                                      // no other gate opens either
      // PlayDrop itself shows how to get an account. The gate opens by itself afterwards, also when the page is loaded again for it.
      this.want({ gate, at: this.now(), signIn: true });
      this.hands.tell("signIn"); this.look();
      return;
    }
    // Somebody signed in while the refusal was on its way.
    if (why === "signed_out" && guest) return this.knock(gate);
    if (this.launch()) { this.look(); return; }
    return this.explain(why, gate, known ? error.worlds : [], inside);
  }
  /** Why a gate did not open, or closed behind us, and what can be done about it. */
  private async explain(why: Refusal, gate: Gate, worlds: readonly string[], inside: boolean): Promise<void> {
    const offer = why === "too_many_worlds" && gate.party && worlds.length ? "own" : why === "version_mismatch" || why === "bad_request" ? "reload" : mayRetry(why) ? "again" : "ok";
    // Whoever leads opens that room with this very knock. Had it not been there before, it cannot have ended: only the line broke.
    const opens = !!gate.party && !gate.follow, silent = why === "unreachable" && !inside && (!opens || this.stood) && this.been !== this.launchKey();
    const late = (this.roomStands() && (silent || (why === "world_not_found" && !!gate.follow))) || undefined;
    const yes = await this.question({ kind: "refused", why, worlds, inside, follow: !!gate.follow, late, offer });
    if (yes === null) return;
    if (yes && offer === "again") {
      if (!gate.follow || gate.party === this.launchKey()) return this.knock(gate);
      this.hands.tell("partyOver");                                            // it ended while the card was up, and we would wait for nobody
    }
    if (yes && offer === "own") return this.knock({ party: gate.party, code: worlds[0] });
    if (yes && offer === "reload") { this.hands.reload(); return; }
    if (!yes && gate.party && mayRetry(why)) { this.put = gate.party; this.hands.changed(); }
    this.look();
  }

  // ---- Questions -----------------------------------------------------------------------------------------------------

  /** `party`: the launch it is about. */
  private async question(q: Ask, party = ""): Promise<boolean | null> {
    const mine = ++this.asked;
    this.asking = q.kind; this.askedFor = party;
    const answer = this.hands.ask(q);
    // Leave time for startup on a slow device. Silence means a fresh world, never permission to share a solo save.
    const yes = party && q.kind === "bring" ? await Promise.race([answer, this.pause(12_000).then(() => "timeout" as const)]) : await answer;
    if (mine !== this.asked) return null;
    this.asking = null; this.askedFor = "";
    if (yes === "timeout") { this.hands.hush(); return false; }
    return yes;
  }
  private hush(): void { this.asked++; this.asking = null; this.askedFor = ""; this.hands.hush(); }
}
