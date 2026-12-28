/**
 * The player's worlds. One writer owns the whole document, because every cloud write replaces all of it.
 *
 * The rules it keeps:
 *  - nothing is written to the cloud before the stored save was really read, and never outside the play phase;
 *  - at most one cloud write every 10 seconds, with no exception. What the last seconds held is in the copy on this
 *    device, which is written at once on every pause and when the page closes, and joined in at the next start;
 *  - on a conflict it reads, merges by region and writes again. It never decides by "last one wins";
 *  - the document stops below 1 MiB. A world that does not fit is held here and reported, the others still save;
 *  - what this version cannot read is never written over, in the cloud or on this device. It is kept and reported.
 */
import { GENERATOR_VERSION } from "../../world";
import { Signal, codeOf } from "../signal";
import { troubleOf, waitOf, type SaveBackend } from "./backend";
import {
  MAX_WORLDS, SAVE_LIMIT, blankDoc, cleanName, contains, covers, docSize, freeName, guestsOf, joinLines, keepBoth, lacks, lineOf, metaText, pastOf, readDoc, sameDoc, utf8Size, worldSize,
  checkpoint, type Mode, type Packed, type SaveDoc, type SavedWorld,
} from "./doc";
import { fit } from "./fit";
import { mergeDocs, mergeWorld, type Stamper } from "./merge";
import { Mirror, ownerKey, type MirrorCopy, type Unread } from "./mirror";
import { packState, unpackState } from "./pack";
import { Splitter, joinEdits, splitEdits } from "./regions";
import { settle } from "./sim-state";

export const WRITE_GAP = 10_000;
/** Small progress, such as a few steps walked, waits this long. */
const LATER = 60_000;
/** Lets a burst of blocks become one write. */
const SETTLE = 1_500;
/** The host should say when a session is renewed. In case it does not, we ask again this often. */
const SESSION_WAIT = 5 * 60_000;
/** A guest copy this recent belongs to whoever just signed in on this page. An older one is offered, not taken. */
const FRESH_GUEST = 15 * 60_000;
/** So many refused guest worlds are remembered. A device rarely has more than one guest at a time. */
const MOST_REFUSED = 24;

/** What the running game hands over when asked. Plain data; it may keep changing its own objects afterwards. */
export interface WorldDraft { edits: Uint8Array | string; mode: Mode; day: number; ticks: number; state: object }
export interface WorldCard {
  id: string; name: string; mode: Mode; day: number; seed: number; gen: number;
  made: number; at: number; bytes: number;
  /** The version whose two histories may be exchanged in Worlds. */
  swap?: string; copies?: number; recovery?: string;
  /** Its newest version is only on this device, because the cloud save is full. */
  held: boolean;
}
export interface OpenWorld extends WorldCard {
  /** For `sim.restore()`. Null for a world that was never played. */
  state: unknown;
  /** For `importEdits()`. Null when nothing was built. */
  edits: Uint8Array | null;
  /**
   * Regions, or "state", that could not be read. Tell the player. The originals stay in the save. Add "state" before
   * `play()` when the simulation refuses the state, and that is kept as well.
   */
  damaged: string[];
  readonly record: SavedWorld;
}
export type SaveState =
  /** Reading the stored save. Playing is fine; nothing is written yet. */
  | "loading"
  /** Everything is in the cloud. The only state that may be shown as "Saved". */
  | "saved" | "waiting" | "saving"
  /** The cloud cannot be reached. The copy on this device is current. */
  | "offline"
  /** No room. `held` names the worlds that are only on this device. */
  | "full"
  /** No cloud in this session: the save lives on this device. */
  | "device"
  /** The newest progress is kept nowhere: neither the cloud nor this device takes it. Closing the page loses it. */
  | "none"
  /** The stored save cannot be read by this version, mostly because a newer one wrote it. It is left alone. */
  | "newer";
export interface SaveStatus {
  state: SaveState; bytes: number; limit: number; held: string[]; savedAt: number | null;
  /**
   * This device also holds worlds that this version cannot read, whatever `state` says about the rest. They are left
   * untouched for the version that can. Tell the player, or their worlds seem to be gone.
   */
  unread: Unread | null;
}
export interface WorldsNews {
  why: "loaded" | "signed-in" | "switched" | "conflict" | "changed";
  added: string[];
  joined: string[];
  /** The running world, when its save now holds something the running game does not. Load it again to show it. */
  reload: string | null;
}
export interface StoreOptions { mirror: Mirror; limit?: number; gap?: number; now?: () => number }

interface Running {
  id: string; source: () => WorldDraft; last: SavedWorld; dirty: boolean; broken: SavedWorld["broken"];
  /** Somebody has done something in it since it was loaded. Until then only its clock has moved, and that is no news. */
  used: boolean;
  /** Knows the text of every region from the last look, so that only those that changed are packed again. */
  split: Splitter;
  /** Another place has gone on with this world, and this page waits to hear which of the two counts. */
  lies: boolean;
  /** The last look at it failed, so what was done since the one before is kept nowhere. */
  stuck: boolean;
}

export class CloudSaves {
  readonly onStatus = new Signal<SaveStatus>();
  readonly onWorlds = new Signal<WorldsNews>();
  /** The first read has finished, or took too long to wait for. The list may still grow afterwards. */
  readonly ready: Promise<void>;
  status: SaveStatus;

  private doc = blankDoc();
  /** The document as the cloud last had it, or null before the first successful read. */
  private base: SaveDoc | null = null;
  /** What the copy on this device said about it, until then. */
  private synced: Record<string, string> = {}; private roots: Record<string, SavedWorld> = {};
  private owner: string | null = null;
  private backend: SaveBackend | null = null;
  private loaded = false; private newer = false; private playing = true;
  private running: Running | null = null;
  private stray: MirrorCopy | null = null;
  /** The guest's copy has moved into this account, so it may go once the account's own copy is written. */
  private emptyGuest = false;
  /** Until the account's save is known: what the guest who signed in had here, and in the guest's cloud save. */
  private guest: SaveDoc[] = [];
  /** When the copy a guest started from was written. */
  private guestAt = 0;
  /** The document as this page and the copy on this device last agreed on it. */
  private here: SaveDoc | null = null;
  /** The copy on this device could be written the last time, so it holds everything the cloud does not. */
  private kept: boolean;
  /** Grows with every change of player, so an answer meant for the previous one is dropped. */
  private visit = 0;
  /** Grows when one player's worlds make room for another's, and with whom each loaded world belongs to. */
  private reign = 0; private readonly loadedIn = new WeakMap<SavedWorld, number>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** When to look at the running game, and when to write to the cloud. */
  private lookAt = Infinity; private wantAt = Infinity;
  private lastLook = -Infinity; private lastWrite = -Infinity; private retryAt = 0; private backoff = 0;
  /** `reading` holds the visit whose save is being read, or 0. */
  private busy = false; private reading = 0; private lostSession = false; private refused = 0;
  private waiters: (() => void)[] = [];
  private readonly session = Math.random().toString(36).slice(2, 10);
  /** For each world, the last number this page gave out in each of its lanes. */
  private readonly lanes = new Map<string, number[]>();
  private markReady!: () => void;
  private readonly mirror: Mirror; private readonly limit: number; private readonly gap: number; private readonly now: () => number;

  constructor(o: StoreOptions) {
    this.mirror = o.mirror; this.limit = o.limit ?? SAVE_LIMIT; this.gap = o.gap ?? WRITE_GAP; this.now = o.now ?? Date.now;
    this.kept = this.mirror.available;
    this.status = { state: "loading", bytes: 0, limit: this.limit, held: [], savedAt: null, unread: null };
    this.ready = new Promise((resolve) => { this.markReady = resolve; });
  }

  // ---- Worlds ------------------------------------------------------------------------------------------------------

  /** Most recently played first. */
  worlds(): WorldCard[] {
    return Object.entries(this.doc.worlds).map(([id, w]) => this.card(id, w)).sort((a, b) => b.at - a.at);
  }
  /** Incompatible terrain is kept intact. An archived world still uses
   * cloud bytes, but never takes a place from a world we can play. */
  canCreateFor(gen: number): boolean {
    return Object.values(this.doc.worlds).filter((w) => w.gen === gen).length < MAX_WORLDS;
  }
  get canCreate(): boolean { return this.canCreateFor(GENERATOR_VERSION); }
  /** Throws `too_many_worlds`. A guest's worlds that join an account may still go over the number. */
  create(o: { name?: string; seed: number; gen: number; mode: Mode }): OpenWorld {
    if (!this.canCreateFor(o.gen)) throw new Error("too_many_worlds");
    const id = `w${Math.random().toString(36).slice(2, 10)}`, t = this.now();
    const name = freeName(cleanName(o.name ?? "", "The Shelf"), Object.values(this.doc.worlds).map((w) => w.name));
    const record: SavedWorld = { name, seed: o.seed, gen: o.gen, mode: o.mode, day: 1, ticks: 0, made: t, at: t, stamp: this.stamp(id, []), regions: {}, state: null };
    this.put(id, record); this.loadedIn.set(record, this.reign);
    return { ...this.card(id, record), state: null, edits: null, damaged: [], record };
  }
  /** A local import may span reads and a cloud write. Only the same active
   * player may finish it, even when the previous account's write resolves. */
  get importSession(): number | null {
    return this.playing && this.owner !== null && !this.newer ? this.visit : null;
  }

  /** Older local worlds carry no account identifier. Ask before moving them to an account. */
  get importingToAccount(): boolean { return this.owner !== null && this.owner !== "guest"; }
  /** Distinguish an explicit deletion from a cloud receipt that preceded the actual world. */
  removedWorld(id: string): boolean { return Object.hasOwn(this.doc.gone, id); }

  /** Validate the entire old draft before allocating a slot. Unlike an
   * autosave, an import must never turn a failed capture into a blank world. */
  importWorld(o: WorldDraft & { name?: string; seed: number; gen: number; at: number }): string {
    if (this.importSession === null) throw new Error("import_inactive");
    const parts = o.edits.length ? splitEdits(o.edits) : { seed: o.seed, regions: {} };
    if (parts.seed !== o.seed || !Number.isFinite(o.day)) throw new Error("import_mismatch");
    const { id, record } = this.create(o);
    const at = Number.isFinite(o.at) && o.at > 0 ? o.at : record.at;
    this.put(id, { ...record, at, made: at, day: o.day, ticks: o.ticks, state: o.state, regions: parts.regions });
    return id;
  }

  rename(id: string, name: string): void {
    const w = this.doc.worlds[id];
    if (!w) return;
    const others = Object.entries(this.doc.worlds).filter(([k]) => k !== id).map(([, o]) => o.name);
    const { of: _joined, ...rest } = w;                  // a name somebody chose is news, whatever the version was made of
    const next: SavedWorld = { ...rest, name: freeName(cleanName(name, w.name), others), stamp: this.stamp(id, [w]), past: pastOf([w], this.cloudStamp(id)) };
    this.put(id, next);
    if (this.running?.id === id && this.running.last.stamp === w.stamp) this.running.last = next;
    this.news("changed"); this.want(SETTLE);
  }
  /** Switch two complete histories without overwriting either. Refuse a stale
   * choice if another tab saved while the confirmation was on screen. */
  swap(id: string, expected: string): boolean {
    const w = this.doc.worlds[id];
    if (!w?.alternates?.length || w.stamp !== expected || this.running?.id === id || w.state === null) return false;
    const { of: _joined, ...rest } = w;
    const [now, ...later] = w.alternates;
    const next: SavedWorld = { ...rest, ...now, alternates: [...later, checkpoint(w)],
      stamp: this.stamp(id, [w]), past: pastOf([w], this.cloudStamp(id)), at: this.now() };
    this.put(id, next);
    this.keepHere(); this.news("changed"); this.want(0);
    return this.doc.worlds[id]?.stamp === next.stamp;
  }

  /** Worlds in the save that this version cannot read at all. They take up room until the player deletes them. */
  unreadable(): { id: string; bytes: number }[] { return Object.entries(this.doc.unread).map(([id, v]) => ({ id, bytes: utf8Size(JSON.stringify(v)) })); }
  /** For good, also one of `unreadable()`. The interface must have asked first. */
  remove(id: string): void {
    if (!this.doc.worlds[id] && !(id in this.doc.unread)) return;
    if (this.running?.id === id) this.running = null;
    const { [id]: removed, ...worlds } = this.doc.worlds, { [id]: _lost, ...unread } = this.doc.unread, stored = this.base?.worlds[id];
    // What this page has read from the cloud or written there is in its own version, also when the list has forgotten it.
    const was = removed ? joinLines(lineOf(removed), stored ? [stored.stamp] : []) : [];
    this.doc = { ...this.doc, worlds, unread, gone: { ...this.doc.gone, [id]: { at: this.now(), was } } };
    this.refused = 0;
    this.keepHere(); this.news("changed"); this.want(0);
  }
  async load(id: string): Promise<OpenWorld> {
    if (this.running?.id === id) this.capture(true);
    const record = this.doc.worlds[id];
    if (!record) throw new Error("world_not_found");
    const { edits, damaged } = joinEdits(record.regions, record.seed, record.gen);
    let state: unknown = null;
    try { state = settle(unpackState(record.state)); } catch { damaged.push("state"); }
    this.loadedIn.set(record, this.reign);
    return { ...this.card(id, record), state, edits, damaged, record };
  }

  /**
   * The game now runs this world. `source` is asked for its state only when a save is due. Throws `other_player` for a
   * world that was loaded before somebody else signed in: it would be written into the wrong save.
   */
  play(world: OpenWorld, source: () => WorldDraft): void {
    if ((this.loadedIn.get(world.record) ?? this.reign) !== this.reign) throw new Error("other_player");
    // The same world loaded anew was captured by `load`, but the old game may have gone on for a moment since.
    if (this.running) this.capture(this.running.id !== world.id);
    // The next save replaces what could not be read, so every save from here on carries the original along.
    const { regions, state, broken: known } = world.record, parts: Record<string, Packed> = {};
    for (const name of world.damaged) { const part = name === "state" ? state : regions[name]; if (part) parts[name] = part; }
    const broken = keepBoth(known ?? {}, parts);
    this.running = { id: world.id, source, last: world.record, dirty: false, broken: Object.keys(broken).length ? broken : undefined, used: false, lies: false, stuck: false, split: new Splitter() };
    // Building the land takes seconds, and news of this world may have come meanwhile. Nobody ran it then, so it is told now.
    const saved = this.doc.worlds[world.id];
    if (saved && saved.stamp !== world.record.stamp) this.news("conflict");
  }
  /** Keeps what the running world has come to, and then leaves it alone until it is played anew: nothing the game still does to it is saved. */
  letLie(): void { if (this.running && !this.running.lies) { this.capture(true); this.running.lies = true; this.keepHere(); } }
  /** Something happened. "later" is for changes nobody would miss for a minute, such as walking. */
  touch(how: "soon" | "later" = "soon"): void {
    if (this.running?.lies) return;
    if (this.running) this.running.dirty = this.running.used = true;
    this.want(how === "soon" ? SETTLE : LATER);
  }
  /**
   * Leaves the running world. The copy on this device is written before this returns, so the title screen can come at
   * once: the promise may take 10 seconds. It resolves when the cloud has it, or when it is clear that it cannot now.
   */
  async close(): Promise<void> { this.capture(true); this.running = null; await this.flush(); }
  /** A retry must work even when the network that stalled graphics also stalled the cloud. Only leave early
   * when the entire current save is recoverable on this device. Normal saves still wait for the cloud. */
  async beforeReload(): Promise<void> {
    const cloud = this.flush();
    if (!this.kept || this.here !== this.doc || this.running?.stuck) return cloud;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try { await Promise.race([cloud, new Promise<void>((done) => { timer = setTimeout(done, 1_500); })]); }
    finally { clearTimeout(timer); }
  }
  /** Asks for a cloud write as soon as the 10 seconds allow. The copy on this device is written at once. */
  flush(): Promise<void> {
    this.capture(true); this.keepHere();
    if (!this.canWrite || this.clean) { this.report(); return Promise.resolve(); }
    this.want(0);
    if (this.nextWrite - this.clock() > this.gap) return Promise.resolve();   // the cloud is out of reach for longer than that
    return new Promise<void>((resolve) => this.waiters.push(resolve));
  }
  /** Call on every pause and when the page hides or closes. Synchronous up to the copy on this device. */
  park(): void { this.capture(true); this.keepHere(); if (!this.clean) this.want(0); }

  // ---- Small progress ----------------------------------------------------------------------------------------------

  pref<T>(key: string): T | undefined { return this.doc.prefs[key] as T | undefined; }
  setPref(key: string, value: unknown): void {
    if (JSON.stringify(this.doc.prefs[key]) === JSON.stringify(value)) return;
    this.doc = { ...this.doc, prefs: { ...this.doc.prefs, [key]: value } }; this.want(SETTLE);
  }
  goal(key: string): number { return this.doc.goals[key] ?? 0; }
  raiseGoal(key: string, total: number): boolean {
    if (!(total > this.goal(key))) return false;
    this.doc = { ...this.doc, goals: { ...this.doc.goals, [key]: total } }; this.want(LATER);
    return true;
  }
  /** The player's stored save is known, so what it says about earlier sessions can be trusted. */
  get cloudRead(): boolean { return this.loaded; }
  get asked(): boolean { return this.doc.asked; }
  markAsked(): void { if (!this.doc.asked) { this.doc = { ...this.doc, asked: true }; this.want(SETTLE); } }

  // ---- Guest worlds left on this device by an earlier visit --------------------------------------------------------

  /** Worlds a guest made here some time ago. They may belong to someone else, so the player decides. */
  strays(): WorldCard[] {
    const refused = this.notMine;
    return Object.entries(this.stray?.doc.worlds ?? {}).filter(([id]) => !refused.includes(id)).map(([id, w]) => this.card(id, w));
  }
  private get notMine(): readonly string[] { const list = this.pref("notMine"); return Array.isArray(list) ? list.filter((id): id is string => typeof id === "string") : []; }
  /** "Not mine": this player is not asked about these again. They stay on the device for whoever made them. */
  refuseStrays(): void {
    const ids = this.strays().map((w) => w.id);
    if (ids.length) this.setPref("notMine", [...this.notMine, ...ids].slice(-MOST_REFUSED));
  }
  adoptStrays(): void {
    const g = this.stray;
    if (!g) return;
    const mine = this.strays().map((w) => w.id), all = mine.length === Object.keys(g.doc.worlds).length;
    this.stray = null;                                   // first, or it would be written back to the guest's copy
    // Worlds this player has refused are somebody else's. Then the guest's copy stays where it is, with all it holds.
    this.takeGuest(all ? g : { ...g, doc: { ...g.doc, worlds: Object.fromEntries(Object.entries(g.doc.worlds).filter(([id]) => mine.includes(id))) } }, all); this.want(0);
  }

  // ---- Players and phases ------------------------------------------------------------------------------------------

  setPlaying(on: boolean): void {
    // From here on nothing is written, so the last steps go into the copy on this device while that is still allowed.
    if (!on && this.playing) { this.capture(true); this.keepHere(); }
    this.playing = on;
    if (on && !this.clean) this.want(SETTLE);
  }
  /** The network is back, or the player returned: no reason to sit out a long pause between attempts. */
  online(): void { this.retryAt = 0; this.lostSession = false; if (!this.clean || !this.loaded) this.want(0); }

  /** Who plays, and where their save lives. Call at the start and after every change. Never throws. */
  async connect(userId: number | null, backend: SaveBackend | null): Promise<void> {
    const owner = ownerKey(userId), before = this.owner, visit = ++this.visit;
    let why: WorldsNews["why"] = "loaded";
    const hadCloud = !!this.backend;
    if (before !== null) this.park();
    this.stop();
    this.backend = backend; this.loaded = false; this.newer = false; this.lostSession = false;
    this.retryAt = 0; this.backoff = 0; this.refused = 0; this.stray = null;
    this.status = { ...this.status, held: [], bytes: 0, savedAt: null };
    this.release();                                      // whoever waited for the previous player's save has waited enough
    if (before === "guest" && owner !== "guest") {
      // Signing in while playing: everything in memory comes along, and the running world keeps running.
      why = "signed-in"; this.emptyGuest = true;
      if (!hadCloud) this.setAside();
      const mine = this.readHere(owner);
      this.guest = this.base ? [this.doc, this.base] : [this.doc];
      this.doc = signedIn(this.doc, stamps(this.base));
      this.here = null; this.base = null; this.synced = {}; this.roots = {};
      if (mine) {
        this.doc = mergeDocs(this.progress(mine.doc), this.doc, mine.doc, this.stamp, (id) => this.known(id, mine)).doc;
        this.synced = mine.synced; this.roots = mine.roots ?? {};
      }
    } else if (owner !== before) {
      // Another player. Their worlds must not mix, so the running one stays with its owner.
      if (before !== null) { why = "switched"; this.reign++; }
      const mine = this.readHere(owner);
      // What was made before anybody said who plays belongs to whoever it turns out to be.
      const early = before === null ? this.doc : blankDoc();
      if (before !== null) this.running = null;
      this.base = null; this.emptyGuest = false; this.guest = [];
      this.doc = mine ? mergeDocs(null, early, mine.doc, this.stamp).doc : early; this.synced = mine?.synced ?? {}; this.roots = mine?.roots ?? {};
      this.here = mine?.doc ?? null;
      if (owner === "guest") this.guestAt = mine?.at ?? 0;
    }
    this.owner = owner;
    this.keepHere();
    if (why === "switched") this.news(why);
    this.report();
    if (!backend) { this.markReady(); if (why !== "switched") this.news(why); return; }
    const patience = setTimeout(this.markReady, 5_000);
    await this.pull(visit, why);
    clearTimeout(patience); this.markReady();
  }
  /**
   * The host was late and turns out to have an account, while this page showed the guest worlds of the device. Those
   * played just now belong to the person here. Older ones may be somebody else's, so they wait for an answer.
   */
  private setAside(): void {
    if (this.now() - this.guestAt < FRESH_GUEST) return;
    const old = Object.entries(this.doc.worlds).filter(([id, w]) => id !== this.running?.id && !w.stamp.startsWith(`${this.session}.`));
    if (!old.length) return;
    const worlds = Object.fromEntries(old);
    this.stray = { at: this.guestAt, synced: this.synced, roots: this.roots, doc: { ...blankDoc(), worlds } };
    this.doc = { ...this.doc, worlds: Object.fromEntries(Object.entries(this.doc.worlds).filter(([id]) => !worlds[id])) };
  }

  /**
   * The copy of this player on this device. Several are joined; that happens after a version of the game found something
   * it could not read and wrote beside it.
   */
  private readHere(owner: string): MirrorCopy | null {
    const { copies, unread } = this.mirror.read(owner);
    this.status = { ...this.status, unread };
    if (!copies.length) return null;
    return copies.reduce((a, b) => ({
      at: Math.max(a.at, b.at), synced: { ...b.synced, ...a.synced }, roots: { ...b.roots, ...a.roots },
      doc: mergeDocs(null, a.doc, b.doc, this.stamp, (id) => this.known(id, a, b)).doc,
    }));
  }

  /** Reads the stored save and joins it with what is here. True when it worked. */
  private async pull(visit: number, why: WorldsNews["why"]): Promise<boolean> {
    this.reading = visit;
    try {
      const data = await this.backend!.read();
      if (visit !== this.visit) return false;
      const theirs = readDoc(data), merged = mergeDocs(this.progress(theirs), this.doc, theirs, this.stamp, (id) => this.known(id), (id) => this.cloudStamp(id));
      this.doc = merged.doc; this.base = theirs; this.synced = {}; this.roots = {}; this.guest = []; this.loaded = true; this.backoff = 0; this.lostSession = false;
      if (this.owner !== "guest" && !this.emptyGuest && !this.stray) this.meetGuest();
      this.keepHere();
      this.news(why, merged.added, merged.joined);
      this.report();
      if (!this.clean) this.want(0);
      return true;
    } catch (error) {
      if (visit !== this.visit) return false;
      if (codeOf(error) === "save_from_newer_game") { this.newer = true; this.report(); return false; }
      // Only a successful read may say "empty". Until then nothing is written, and playing goes on.
      this.later(error); this.want(0); this.report();
      return false;
    } finally {
      if (this.reading === visit) { this.reading = 0; this.arm(); }
    }
  }
  /** What both sides last agreed on, for settings and the like. Without a cloud version, a copy on this device counts as newer. */
  private progress(theirs: SaveDoc): SaveDoc | null {
    if (this.base) return this.base;
    const prefs = this.guest[0]?.prefs ?? (Object.keys(this.synced).length ? theirs.prefs : null);
    return prefs && { ...blankDoc(), prefs };
  }
  /** A fresh page of a signed-in player, with a guest's copy on the device. */
  private meetGuest(): void {
    const mine = this.status.unread, g = this.readHere("guest");
    this.status = { ...this.status, unread: mine ?? this.status.unread };
    if (!g) return;
    const news = Object.entries(g.doc.worlds).filter(([id, w]) => { const own = this.doc.worlds[id]; return !own || (lacks(own, w) && !contains(own, w)); });
    if (!news.length && !Object.keys(g.doc.unread).length) { this.mirror.clear("guest"); return; }
    // Signing in reloads the page when the account already has a save. The guest was here a moment ago: same person.
    if (this.now() - g.at < FRESH_GUEST) this.takeGuest(g);
    else this.stray = { ...g, doc: { ...g.doc, worlds: Object.fromEntries(news) } };
  }
  private takeGuest(g: MirrorCopy, all = true): void {
    const merged = mergeDocs({ ...blankDoc(), prefs: g.doc.prefs }, signedIn(g.doc, g.synced), this.doc, this.stamp, (id) => this.known(id, g));
    this.doc = merged.doc; this.emptyGuest = all;
    this.keepHere();
    this.news("signed-in", Object.keys(g.doc.worlds).filter((id) => merged.doc.worlds[id]), merged.joined);
  }

  // ---- Writing -----------------------------------------------------------------------------------------------------

  private get canWrite(): boolean { return !!this.backend && this.playing && !this.newer; }
  private get clean(): boolean { return !!this.base && this.loaded && !this.running?.dirty && sameDoc(this.doc, this.base); }

  private want(wait: number): void {
    this.wantAt = Math.min(this.wantAt, this.clock() + wait);
    this.lookAt = Math.min(this.lookAt, this.clock() + wait);
    this.arm();
    this.report();
  }
  /** The copy on this device keeps its rhythm even while the cloud makes us wait for minutes. */
  private get nextLook(): number { return this.lookAt === Infinity ? Infinity : Math.max(this.lookAt, this.lastLook + this.gap); }
  private get nextWrite(): number { return this.wantAt === Infinity || !this.canWrite ? Infinity : Math.max(this.wantAt, this.lastWrite + this.gap, this.retryAt); }
  private arm(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const due = Math.min(this.nextLook, this.nextWrite);
    if (this.busy || this.reading || due === Infinity) return;
    this.timer = setTimeout(() => { void this.tick(); }, Math.max(0, due - this.clock()));
  }
  private stop(): void { if (this.timer) clearTimeout(this.timer); this.timer = null; this.wantAt = Infinity; this.lookAt = Infinity; }

  private async tick(): Promise<void> {
    if (this.busy || this.reading) return;
    this.timer = null; this.busy = true;
    try {
      const write = this.nextWrite <= this.clock();
      this.lookAt = Infinity;
      if (this.capture(false)) this.lastLook = this.clock();
      this.keepHere();
      if (!write) return;
      this.wantAt = Infinity;
      const visit = this.visit;
      if (!this.loaded) await this.pull(visit, "loaded");
      else await this.send(visit);
    } finally {
      this.busy = false;
      this.arm(); this.report();
      if (this.wantAt === Infinity || !this.canWrite || ["offline", "full", "none"].includes(this.status.state)) this.release();
    }
  }
  private async send(visit: number): Promise<void> {
    await this.pack();
    if (visit !== this.visit) return;
    const next = fit(this.doc, this.base, this.limit, this.running?.id ?? null);
    this.status = { ...this.status, bytes: next.bytes, held: next.held };
    if (this.base && sameDoc(next.doc, this.base)) return;
    // The hard stop. Also do not repeat a size the host has already refused.
    if (next.bytes > this.limit || (this.refused && next.bytes >= this.refused)) { this.status.held = this.unsaved(); return; }
    this.lastWrite = this.clock();
    this.report("saving");
    try {
      await this.backend!.write(next.doc as unknown as Record<string, unknown>);
      if (visit !== this.visit) return;
      // Counted from the answer, so a slow request cannot bring two of them close together at the other end.
      this.lastWrite = this.clock();
      this.base = next.doc; this.backoff = 0; this.retryAt = 0; this.refused = 0; this.lostSession = false;
      this.status = { ...this.status, savedAt: this.now() };
      this.keepHere();
    } catch (error) {
      if (visit !== this.visit) return;
      this.lastWrite = this.clock();
      switch (troubleOf(error)) {
        // Not loaded any more: should reading fail now, nothing may be written until it works.
        case "conflict": this.loaded = false; if (await this.pull(visit, "conflict")) this.retryAt = Math.max(this.retryAt, this.clock() + waitOf(error)); break;
        case "full": this.refused = next.bytes; this.status.held = this.unsaved(); break;
        case "session": this.lostSession = true; this.retryAt = this.clock() + SESSION_WAIT; this.want(0); break;   // `connect` or `online` come sooner
        default: this.later(error); this.want(0);
      }
    }
  }
  private later(error: unknown): void {
    const limited = troubleOf(error) === "limited";
    this.backoff = limited ? this.backoff : Math.min(120_000, Math.max(15_000, this.backoff * 2));
    this.retryAt = this.clock() + Math.max(waitOf(error), this.backend?.wait() ?? 0, limited ? this.gap : this.backoff);
  }
  private unsaved(): string[] { return Object.keys(this.doc.worlds).filter((id) => this.base?.worlds[id]?.stamp !== this.doc.worlds[id].stamp); }

  /** Takes the running game's state into the document. True when there was something new. */
  private capture(always: boolean): boolean {
    const run = this.running;
    if (!run || run.lies || !this.playing || !(run.dirty || always)) return false;
    if (!run.used && run.last.state !== null) return false;
    const touched = run.dirty;
    run.dirty = false;
    const saved = this.doc.worlds[run.id], same = !saved || saved.stamp === run.last.stamp, past = pastOf([run.last], this.cloudStamp(run.id));
    const guest = (same ? saved : null)?.guest ?? run.last.guest;   // only what the running game itself contains
    let next: SavedWorld;
    try {
      const d = run.source();
      // The clock stood still, so nothing changed. Somebody only looked into a world, and that must not count as news.
      if (d.ticks === run.last.ticks && (run.last.state !== null || !touched)) { run.stuck = false; return false; }
      const { seed, gen, regions } = run.split.split(d.edits);
      next = { name: run.last.name, seed, gen, mode: d.mode, day: d.day, ticks: d.ticks, made: run.last.made, at: this.now(), stamp: this.stamp(run.id, [run.last]), regions, state: d.state, past };
      if (run.last.branch) next.branch = run.last.branch;
      if (run.last.alternates) next.alternates = run.last.alternates;
      if (run.broken) next.broken = run.broken;
      if (guest) next.guest = guest;
    } catch (error) {
      if (!run.stuck) console.error("[platform] the running world could not be saved", error);
      // It is not saved, so nobody may say so, and it is worth another look.
      run.dirty = run.stuck = true;
      this.lookAt = Math.min(this.lookAt, this.clock() + this.gap); this.arm();
      return false;
    }
    run.stuck = false;
    // The save may have moved on since the game loaded it, on another device. The game does not know, so join them here.
    this.put(run.id, same ? next : mergeWorld(this.known(run.id), next, saved, (from) => this.stamp(run.id, from)));
    run.last = next;
    return true;
  }
  private async pack(): Promise<void> {
    for (const [id, w] of Object.entries(this.doc.worlds)) {
      if ((w.state === null || typeof w.state === "string") && !w.alternates?.some(c => typeof c.state !== "string")) continue;
      const small = { ...w, state: w.state === null ? null : await packState(w.state) };
      if (w.alternates) {
        small.alternates = [];
        for (const c of w.alternates) small.alternates.push({ ...c, state: await packState(c.state) });
      }
      if (this.doc.worlds[id] !== w) continue;           // it changed while we were packing; the next save packs it
      this.put(id, small);
      if (this.running?.last === w) this.running.last = small;
    }
  }
  /** The copy on this device. Guests keep all of it here, accounts only what the cloud lacks. */
  private keepHere(): void {
    if (!this.playing || this.owner === null) return;
    this.meetOtherTabs(this.owner);
    const all = this.owner === "guest" || !this.loaded, cloud = this.loaded ? this.base?.worlds ?? {} : {};
    const part = (): SaveDoc => ({ ...this.doc, worlds: Object.fromEntries(Object.entries(this.doc.worlds).filter(([id, w]) => lacks(cloud[id], w))) });
    const owner = this.owner, rest = part(), at = this.now(), synced = this.loaded ? stamps(this.base) : { ...this.synced, ...stamps(this.base) };
    const needless = !all && this.base && !Object.keys(rest.worlds).length && metaText(this.doc) === metaText(this.base);
    if (needless) this.mirror.clear(owner);
    const roots = Object.fromEntries(Object.keys(rest.worlds).flatMap((id) => {
      const w = this.base?.worlds[id] ?? this.roots[id];
      return w && w.stamp === synced[id] && w.stamp !== rest.worlds[id].stamp ? [[id, w] as const] : [];
    }));
    // The newest worlds matter most. What helps to join them later goes first when there is little room.
    const ways: MirrorCopy[] = [{ at, synced, roots, doc: all ? this.doc : rest }, { at, synced, doc: all ? this.doc : rest }, { at, synced, doc: rest }];
    this.kept = needless || ways.some((copy) => this.mirror.write(owner, copy));
    if (!this.kept) {
      // Room may come back without anything happening in the game.
      if (this.mirror.available) { this.lookAt = Math.min(this.lookAt, this.clock() + LATER); this.arm(); }
      return;
    }
    this.here = this.doc;
    if (this.emptyGuest && this.owner !== "guest") {
      if (this.stray) this.mirror.write("guest", this.stray); else this.mirror.clear("guest");
      this.emptyGuest = false;
    }
  }
  /** Other tabs of the same player may have written since we last looked. Take in what they hold before writing ours. */
  private meetOtherTabs(owner: string): void {
    const { copies, unread } = this.mirror.news(owner);
    if (unread) this.status = { ...this.status, unread };
    for (const theirs of copies) {
      const before = this.doc, merged = mergeDocs(this.here, before, theirs.doc, this.stamp, (id) => this.known(id, theirs));
      this.doc = merged.doc;
      if (!sameDoc(before, merged.doc)) this.news("conflict", merged.added, merged.joined);
    }
  }

  // ---- Small helpers -----------------------------------------------------------------------------------------------

  private cloudStamp(id: string): string | undefined { return this.base?.worlds[id]?.stamp ?? this.synced[id]; }
  /** Every version of a world still at hand. Which of them two others grew from is up to their stamps. */
  private known(id: string, ...copies: MirrorCopy[]): (SavedWorld | undefined)[] {
    return [
      this.running?.id === id ? this.running.last : undefined, this.here?.worlds[id], this.base?.worlds[id], ...this.guest.map((d) => d.worlds[id]), this.roots[id],
      ...copies.flatMap((c) => [c.doc.worlds[id], c.roots?.[id]]),
    ];
  }
  /** Time for our own rhythm. It never runs backwards, or a device whose clock is set back an hour would not save for an hour. */
  private clock(): number {
    const t = this.now();
    this.setBack += Math.max(0, this.latest - t); this.latest = t;
    return t + this.setBack;
  }
  private latest = -Infinity; private setBack = 0;
  private release(): void { for (const done of this.waiters.splice(0)) done(); }
  /** The next number of a lane whose last version is contained in one of `from`, or the first of a new lane. See doc.ts. */
  private readonly stamp: Stamper = (id, from) => {
    const lanes = this.lanes.get(id) ?? [], text = (lane: number) => `${this.session}.${lane.toString(36)}:${lanes[lane].toString(36)}`;
    let lane = lanes.findIndex((_, i) => from.some((w) => covers(lineOf(w), text(i))));
    if (lane < 0) lane = lanes.push(0) - 1;
    lanes[lane]++;
    this.lanes.set(id, lanes);
    return text(lane);
  };
  private put(id: string, w: SavedWorld): void {
    const { [id]: _back, ...gone } = this.doc.gone;
    this.doc = { ...this.doc, worlds: { ...this.doc.worlds, [id]: w }, gone };
  }
  private card(id: string, w: SavedWorld): WorldCard {
    return { id, ...(w.alternates?.length ? { swap: w.stamp, copies: w.alternates.length + 1, recovery: w.alternates[0].stamp } : {}), name: w.name, mode: w.mode, day: w.day, seed: w.seed, gen: w.gen, made: w.made, at: w.at, bytes: worldSize(id, w), held: this.status.held.includes(id) };
  }
  private news(why: WorldsNews["why"], added: string[] = [], joined: string[] = []): void {
    const run = this.running, saved = run && this.doc.worlds[run.id];
    this.onWorlds.emit({ why, added, joined, reload: run && saved && saved.stamp !== run.last.stamp ? run.id : null });
  }
  private report(force?: SaveState): void {
    const s = this.status, blocked = s.held.length > 0 && !this.clean;
    let state: SaveState = force ?? (
      this.newer || (!this.backend && s.unread) ? "newer"
      : !this.backend ? "device"
      : this.lostSession || this.backoff > 0 ? "offline"
      : !this.loaded ? "loading"
      : blocked ? "full"
      : this.clean ? "saved" : "waiting");
    // All of these count on the copy on this device.
    if (!this.kept && !this.clean && (state === "newer" || state === "device" || state === "offline" || state === "full")) state = "none";
    if (this.running?.stuck) state = "none";
    const bytes = this.backend && this.loaded ? s.bytes || docSize(this.doc) : docSize(this.doc);
    if (state === s.state && bytes === s.bytes && force === undefined && this.shown === `${s.held}|${s.unread}`) return;
    this.shown = `${s.held}|${s.unread}`;
    this.status = { ...s, state, bytes };
    this.onStatus.emit(this.status);
  }
  private shown = "";
}

/** Notes in each world which versions came from the guest, and which of them the guest's cloud save holds: the guest may be back with it. */
const signedIn = (d: SaveDoc, cloud: Record<string, string>): SaveDoc => ({ ...d, worlds: Object.fromEntries(Object.entries(d.worlds).map(([id, w]) =>
  [id, { ...w, guest: guestsOf([...(w.guest ?? []), ...(cloud[id] && covers(lineOf(w), cloud[id]) ? [cloud[id]] : []), w.stamp]) }])) });
const stamps = (d: SaveDoc | null): Record<string, string> => Object.fromEntries(Object.entries(d?.worlds ?? {}).map(([id, w]) => [id, w.stamp]));
