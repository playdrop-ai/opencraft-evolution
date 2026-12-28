/**
 * The game's side of a shared world: which door leads there, who is inside, what they point at, and what the player
 * reads about it. `Together` in src/net does the talking; this file never touches the page.
 */
import { GENERATOR_VERSION } from "../world";
import { WORLDS_EACH } from "../net/limits";
import type { ActorView } from "../contract";
import { EMOTES, PINGS, Together, TogetherError, playdropConnector, readCode, sessionTokens, type Connector, type CrewMember, type NetWorld, type NewWorld, type Notice, type PingKind, type PingNote, type PlayDropMultiplayer, type Refusal, type Status, type TokenBox } from "../net";
import { KNOWN, readKnown, writeKnown, type KnownWorld, type PlaydropSdk, type SdkParty } from "../platform";
import { projectGoal, type GoalMarker, t, type BannerView, type CrewView, type MapMark, type SharedEntry, type TagView, type TextKey, type Words } from "../ui";

/** How long a ping stands, and how long a word hangs over somebody's head, in milliseconds. */
export const PING_STAYS = 25_000, WORD_STAYS = 3_600;
/** Somebody who follows a party may be faster than its leader, and knocks again this often. */
const KNOCK_AGAIN = 1_500;
const wait = (ms: number, stop: AbortSignal) => new Promise<void>((done) => { if (stop.aborted) return done(); const timer = setTimeout(done, ms); stop.addEventListener("abort", () => { clearTimeout(timer); done(); }, { once: true }); });
/** Looks a few times a second, so that a player who goes back is not kept waiting. */
const LOOK_AGAIN = 100;
/** A page that reloads within this time goes straight back into the shared world it was in. */
const RETURN_WITHIN = 45_000;

export interface FriendsNeeds {
  pref(key: string): unknown;
  setPref(key: string, value: unknown): void;
  makeWorld(seed: number, edits: Uint8Array): NetWorld;
  /** One line for the player. Asked for again when the language changes while it is still up. */
  say(text: Words): void;
  announce(text: Words): void;
  /** Crew, door or gate changed: show it again. */
  changed(): void;
  /** The visit goes on after its line was mended, and that may be in another room than before. */
  moved?(): void;
  /** The visit ended from outside. */
  ended(why: Refusal | null, code: string): void;
  now?(): number;
  /** Where the way back is noted, for tests with several pages. */
  tokens?: TokenBox;
}
/** One way in, as `Course` has decided it. */
export interface Way {
  code?: string; create?: NewWorld; bring?: Uint8Array; anew?: boolean;
  /** The page was in that world until it was loaded again, or until another gate stayed shut, and knocks more patiently for it. */
  back?: boolean;
  /** So many milliseconds a world that is not there yet may take to appear. Asked when we begin to knock. */
  patience?: () => number;
  /** We follow a party. Nobody knocks before this says that it is time. */
  meets?: () => boolean;
  /** Both as `Together` asks them: whether we stay in the room that has let us in, and whether something waits behind a way back. */
  accept?: (room: string, code: string, wrong: number) => boolean; asks?: () => boolean; hurry?: () => boolean;
  /** The code of that world, as soon as we know a better one. Asked before every further knock. */
  find?: () => string | undefined;
}
export interface LivePing { id: number; from: number; kind: PingKind; x: number; y: number; z: number; until: number }

/** A plain address for tests and for work on this copy: ?room=ws://127.0.0.1:2577&as=Name@id. Never in a release. */
export async function devDoor(search: string): Promise<Connector | null> {
  if (!import.meta.env.DEV) return null;
  const q = new URLSearchParams(search), room = q.get("room"), [name, id] = (q.get("as") ?? "").split("@");
  if (!room || !/^wss?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(room)) return null;
  const { localConnector } = await import("../net/local");
  return localConnector(room, name || "Maker", id || name || "maker");
}
export const hostDoor = (sdk: PlaydropSdk | null): Connector | null => (sdk?.multiplayer ? playdropConnector(sdk as unknown as PlayDropMultiplayer) : null);

/** Two who have just come together are shown to each other for so long, however near: a friend right behind you is as hard to find as one far off. */
const SEEK = 30_000;

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export class Friends {
  play: Together | null = null;
  door: Connector | null = null;
  readonly pings: LivePing[] = [];
  private readonly words = new Map<number, { id: string; until: number }>();
  private nextPing = 1;
  private offs: (() => void)[] = [];
  private known = new Map<number, CrewMember>();
  private wasKeeper = false;
  private trying: AbortController | null = null;
  /** Whose way is shown, or the nearest friend's. It counts from the moment there is somebody to show. */
  private seek: { id: number | null; until: number } | null = null;
  private readonly now: () => number;

  constructor(private readonly needs: FriendsNeeds) { this.now = needs.now ?? (() => performance.now()); }

  // ---- In and out ----------------------------------------------------------------------------------------------------

  /** A gate is being opened. Presses meanwhile are not repeated. */
  get busy(): boolean { return this.trying !== null; }
  /**
   * Rejects with a TogetherError. PlayDrop lets a page be in one shared world at a time, so a visit that is going on ends before anybody knocks at the
   * next gate, like any other visit: the maker stays with that world. If the gate stays shut, `Course` knows the way back.
   */
  async enter({ patience, meets, find, ...ask }: Way): Promise<Together> {
    const { door } = this;
    if (!door) throw new TogetherError("unreachable");
    if (this.busy) throw new TogetherError("world_busy");
    const stop = this.trying = new AbortController(), { signal } = stop, { tokens } = this.needs;
    let o = ask;
    try {
      if (meets) await this.stay(meets, signal);
      if (this.play && !signal.aborted) { await this.leave(); this.needs.changed(); }
      for (const end = this.now() + (patience?.() ?? 0); ;) {
        if (signal.aborted) throw new TogetherError("unreachable");
        try {
          const play = await Together.open({ connector: door, ...o, signal, makeWorld: this.needs.makeWorld, ...(tokens && { tokens }) });
          if (signal.aborted) { void play.leave(); throw new TogetherError("unreachable"); }
          this.begin(play);
          return play;
        } catch (error) {
          const why = error instanceof TogetherError ? error.why : null;
          if (why === "too_many_worlds") this.own((error as TogetherError).worlds);
          if (why === "world_removed" && o.code) this.forget(o.code);
          if (why === "old_land" && o.code) this.keep(this.list.map((w) => w.code === o.code ? { ...w, gen: undefined, at: Date.now() } : w));
          // The party's world is there already: somebody else led the party before, or was a moment faster.
          if (why === "code_taken" && o.anew && o.create && !signal.aborted) { o = { ...o, create: undefined, bring: undefined }; continue; }
          if (signal.aborted || why !== "world_not_found" || this.now() >= end) throw error;
        }
        await wait(KNOCK_AGAIN, signal);
        const code = find?.(); if (code) o = { ...o, code };
      }
    } finally { if (this.trying === stop) this.trying = null; }
  }
  /** Stops knocking. Whatever the door still answers is let go, and another gate may be opened at once. */
  cancel(): void { this.trying?.abort(); this.trying = null; }
  /**
   * The world we stand in is only left once the party has its room, so a start that is called off costs nothing. When its line breaks we leave at once:
   * mending it would use up the seat that PlayDrop holds for us in the party's room.
   */
  private async stay(meets: () => boolean, signal: AbortSignal): Promise<void> {
    const off = this.play?.on("status", (s) => { if (s !== "playing" && s !== "closed") void this.leave(); });
    try { while (!meets() && !signal.aborted) await wait(LOOK_AGAIN, signal); } finally { off?.(); }
  }
  private begin(play: Together): void {
    this.play = play; this.seek = { id: null, until: 0 }; this.wasKeeper = play.keeper;
    this.known = new Map(play.crew.map((c) => [c.id, c]));
    this.offs = [play.on("status", (s, why) => this.onStatus(s, why)), play.on("crew", (c) => this.onCrew(c)), play.on("notice", (n) => this.onNotice(n)),
      play.on("emote", ({ from, id }) => this.onWord(from, id)), play.on("ping", (p) => this.onPing(p))];
    this.remember({ code: play.code, name: play.info.name, mode: play.info.mode, mine: play.crew.some((c) => c.id === play.you && c.owner) }, play.info.saved);
  }
  /** The maker stays with the world. Resolves once the room knows. */
  async leave(): Promise<void> { const play = this.play; this.forgetVisit(); await play?.leave(); }
  private forgetVisit(): void { for (const off of this.offs.splice(0)) off(); this.play = null; this.seek = null; this.pings.length = 0; this.words.clear(); this.known.clear(); }

  /** The code of a shared world this page was in before it was reloaded a moment ago. */
  static returnCode(ticket: string | null = sessionTokens().read(), now = Date.now()): string | null {
    try { const v = JSON.parse(ticket ?? "null") as { code?: unknown; at?: unknown } | null; return v && now - Number(v.at) < RETURN_WITHIN ? readCode(v.code) : null; } catch { return null; }
  }

  // ---- Worlds to come back to ----------------------------------------------------------------------------------------

  get worlds(): SharedEntry[] { return this.list.filter((w) => !w.gone).map(({ code, name, mode, mine }) => ({ code, name, mode, mine })); }
  /** At capacity, name the most recently visited owned world before the leader makes their one party join. */
  get atLimit(): SharedEntry | null {
    const owned = this.list.filter((w) => !w.gone && w.mine && w.gen === GENERATOR_VERSION);
    return owned.length >= WORLDS_EACH ? owned[0] : null;
  }
  /** Wait for the room to acknowledge opening the gate before an invitation can race ahead of the keeper. */
  async openForInvite(play: Together): Promise<boolean> {
    if (play !== this.play) return false;
    if (!play.info.locked) return true;
    if (!play.canLock) return false;
    return new Promise((resolve) => {
      const done = (open: boolean) => {
        clearTimeout(stop); offNotice(); offStatus();
        resolve(open && play === this.play && !play.info.locked);
      };
      const offNotice = play.on("notice", (n) => { if (n.kind === "unlocked") done(true); });
      const offStatus = play.on("status", (s) => { if (s !== "playing") done(false); });
      const stop = setTimeout(() => done(false), 4500);
      if (!play.lock(false)) done(false);
    });
  }
  /** With the ones that were taken off. The save needs them to tell another device. */
  private get list(): KnownWorld[] { return readKnown(this.needs.pref(KNOWN)); }
  private keep(list: readonly KnownWorld[]): void { this.needs.setPref(KNOWN, writeKnown(list)); }
  /** The room has named the worlds this player owns. Those that had left the list come back, so that they can be entered and deleted. */
  private own(codes: readonly string[]): void {
    const here = this.list.filter((w) => !w.gone || !codes.includes(w.code)), at = Date.now();
    this.keep([...here.map((w) => (codes.includes(w.code) ? { ...w, mine: true, gen: GENERATOR_VERSION, at } : w.mine && w.gen ? { ...w, gen: undefined, at } : w)), ...codes.filter((c) => !here.some((w) => w.code === c)).map((code) => ({ code, name: "", mode: "journey" as const, mine: true, gen: GENERATOR_VERSION, at, gone: false }))]);
  }
  remember(w: SharedEntry, saved = false): void { this.keep([{ ...w, gen: saved ? GENERATOR_VERSION : undefined, mine: w.mine === true, at: Date.now(), gone: false }, ...this.list.filter((o) => o.code !== w.code)]); }
  forget(code: string): void {
    const { list } = this, rest = list.filter((w) => w.code !== code);
    if (list.some((w) => w.code === code && !w.gone)) this.keep([...rest.filter((w) => !w.gone), { code, name: "", mode: "journey", mine: false, at: Date.now(), gone: true }, ...rest.filter((w) => w.gone)]);
  }

  // ---- What the room says --------------------------------------------------------------------------------------------

  private onStatus(status: Status, why: Refusal | null): void {
    if (status === "closed") {
      const code = this.play!.code;
      // Only a world that is gone for this player for good. A room that cannot be found may be back after a while.
      if (why === "world_removed" || why === "kicked") this.forget(code);
      this.forgetVisit(); this.needs.ended(why, code);
      return;
    }
    if (status === "playing") { this.needs.moved?.(); this.needs.announce(() => t("net.back")); }
    this.needs.changed();
  }
  private onCrew(crew: readonly CrewMember[]): void {
    const play = this.play!, before = this.known;
    this.known = new Map(crew.map((c) => [c.id, c]));
    for (const c of crew) {
      if (c.id === play.you) continue;
      const was = before.get(c.id);
      if (!was) { this.seek = { id: c.id, until: 0 }; this.needs.say(() => t("friends.came", { name: c.name })); } else if (c.away && !was.away) this.needs.say(() => t("friends.lineLost", { name: c.name })); else if (!c.away && was.away) this.needs.say(() => t("friends.came", { name: c.name }));
    }
    for (const [id, c] of before) if (id !== play.you && !this.known.has(id)) this.needs.say(() => t("friends.went", { name: c.name }));
    if (play.keeper && !this.wasKeeper) this.needs.say(() => t("friends.newKeeper"));
    this.wasKeeper = play.keeper;
    this.needs.changed();
  }
  private onNotice(n: Notice): void {
    this.needs.announce(() => noticeText(n));
    this.needs.changed();
  }
  private onWord(from: number, id: string): void { this.words.set(from, { id, until: this.now() + WORD_STAYS }); if (from === this.play?.you) this.needs.say(() => `${capital(t("friends.you"))}: ${t(`emote.${id}` as TextKey)}`); }
  private onPing({ from, kind, x, y, z }: PingNote): void {
    if (!PINGS.some((p) => p.id === kind)) return;
    // Everyone has one ping at a time, so a wall of them is impossible.
    const old = this.pings.findIndex((p) => p.from === from);
    if (old >= 0) this.pings.splice(old, 1);
    this.pings.push({ id: this.nextPing++, from, kind, x, y, z, until: this.now() + PING_STAYS });
    const name = from === this.play?.you ? null : this.nameOf(from);
    this.needs.say(() => t("ping.by", { name: name ?? capital(t("friends.you")), what: t(`ping.${kind}`) }));
  }
  private nameOf(id: number): string { return this.known.get(id)?.name ?? "?"; }

  // ---- What the player sees ------------------------------------------------------------------------------------------

  get crew(): CrewView | null {
    const p = this.play;
    if (!p) return null;
    return {
      name: p.info.name, code: p.code, mode: p.info.mode, locked: p.info.locked, saved: p.info.saved && !p.info.saveTrouble, keeper: p.keeper, ownerLock: p.info.ownerLock, owner: p.crew.some((c) => c.id === p.you && c.owner),
      members: p.crew.map((c) => ({ id: c.id, name: c.name, you: c.id === p.you, keeper: c.keeper, owner: c.owner, away: c.away })),
    };
  }
  get banner(): BannerView | null {
    const p = this.play;
    if (!p) return null;
    if (p.status === "reconnecting") return { icon: "signal", text: t("net.reconnecting"), busy: true };
    if (p.status === "moving") return { icon: "gate", text: t("net.moving"), busy: true };
    // It lasts only as long as somebody rests, and afterwards the warnings below are there again.
    if (p.resting) return { icon: "rest", text: t("friends.resting", { ...p.resting }), short: t("friends.resting.short", { ...p.resting }) };
    if (!p.info.saved) return { icon: "warn", text: t("friends.unsaved"), short: t("save.none") };
    if (p.info.saveTrouble) return { icon: "warn", text: t("net.not_saving"), short: t("save.none") };
    if (p.info.full) return { icon: "pack", text: t("net.world_full"), short: t("net.world_full.short") };
    return null;
  }
  /** The room takes no more blocks until some are dug away. */
  get worldFull(): boolean { return !!this.play?.info.full; }
  /** Drops what has had its time. */
  tidy(): void {
    const now = this.now();
    for (let i = this.pings.length - 1; i >= 0; i--) if (now > this.pings[i].until) this.pings.splice(i, 1);
    for (const [id, w] of this.words) if (now > w.until) this.words.delete(id);
  }
  /** Names over friends and pings where they stand. `actors` is what the renderer draws, so a name never trails its maker. */
  tags(actors: readonly ActorView[], camera: Parameters<typeof projectGoal>[1], aspect: number): TagView[] {
    if (!this.play) return [];
    this.tidy();
    const out: TagView[] = [];
    for (const a of actors) {
      const c = a.kind === "maker" ? this.known.get(a.id) : undefined;
      if (!c || c.id === this.play.you) continue;
      const word = this.words.get(a.id), e = word && EMOTES.find((x) => x.id === word.id);
      out.push({ id: `f${a.id}`, kind: "friend", text: c.name, away: c.away, marker: projectGoal({ x: a.x, y: a.y + 2.15, z: a.z }, camera, aspect), emote: e ? { icon: e.icon, text: t(`emote.${e.id}` as TextKey) } : null });
    }
    for (const p of this.pings) out.push({ id: `p${p.id}`, kind: "ping", text: t(`ping.${p.kind}`), icon: PING_ICONS[p.kind], color: PINGS.find((x) => x.id === p.kind)!.color, marker: projectGoal({ x: p.x + 0.5, y: p.y + 1.1, z: p.z + 0.5 }, camera, aspect) });
    return out;
  }
  /** The way to the friend one has come to, or to the one who has just come, for the first half minute. After that the map knows. */
  way(me: { x: number; y: number; z: number }, camera: Parameters<typeof projectGoal>[1], aspect: number): { name: string; marker: GoalMarker } | null {
    const { seek } = this;
    if (!this.play || !seek) return null;
    const far = (a: ActorView) => Math.hypot(a.x - me.x, a.y - me.y, a.z - me.z);
    const there = this.play.sim.others().filter((a) => !this.known.get(a.id)?.away && this.known.has(a.id)).sort((a, b) => Number(b.id === seek.id) - Number(a.id === seek.id) || far(a) - far(b))[0];
    if (!there) return null;
    seek.until ||= this.now() + SEEK;
    if (this.now() > seek.until) { this.seek = null; return null; }
    return { name: this.nameOf(there.id), marker: projectGoal({ x: there.x, y: there.y + 1.4, z: there.z }, camera, aspect) };
  }
  marks(): MapMark[] {
    if (!this.play) return [];
    return [...this.play.sim.others().map((a): MapMark => ({ kind: "friend", x: a.x, z: a.z, name: this.nameOf(a.id) })),
      ...this.pings.map((p): MapMark => ({ kind: "ping", x: p.x + 0.5, z: p.z + 0.5, name: t(`ping.${p.kind}`), color: PINGS.find((x) => x.id === p.kind)!.color, icon: PING_ICONS[p.kind] }))];
  }
}

export const PING_ICONS: Record<PingKind, string> = { here: "arrow", look: "eye", gather: "leaf", danger: "warn" };
export const SAYS = EMOTES.map(({ id, icon }) => ({ id, icon }));
export const POINTS = PINGS.map(({ id, color }) => ({ id, color, icon: PING_ICONS[id] }));

export function noticeText(n: { kind: string; ms?: number }): string {
  return n.kind === "closing_soon" ? t("net.closing", { n: Math.max(1, Math.round((n.ms ?? 60_000) / 60_000)) }) : t(`net.${n.kind}` as TextKey);
}
/** A code inside a sentence. Its dash is one at which no line ends, because half a code is of no use to anybody. */
const wholeCode = (code: string): string => `${code.slice(0, 4)}\u2011${code.slice(4)}`;
/** Every refusal in plain words. */
export const gateText = (why: Refusal, worlds: readonly string[] = []): string => t(`gate.${why}`, { codes: worlds.map(wholeCode).join(", ") });
/** The same for a gate that closed behind somebody who was inside. Nobody typed a wrong code there. */
export const endText = (why: Refusal): string => (why === "world_not_found" ? t("gate.closed") : why === "unreachable" ? t("gate.lost") : why === "signed_out" ? t("gate.left") : gateText(why));
/** Who has been asked into the party and is not here yet, in one short line. Older hosts do not tell. */
export function partyLine(party: SdkParty | null, me: number | null): string | null {
  const names = (...states: string[]) => (party?.participants ?? []).filter((p) => p.userId !== me && states.includes(p.state)).map((p) => p.displayName || p.username || "?").join(", ");
  const invited = names("invited"), coming = names("inParty", "joining");
  return invited ? t("friends.inviting", { names: invited }) : coming ? t("friends.coming", { names: coming }) : null;
}
