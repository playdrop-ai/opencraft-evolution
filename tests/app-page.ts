/**
 * A page of the game without its pictures, on the pretend PlayDrop and the real room: solo worlds take a moment to load, gates are the real ones.
 * What `App` does around `Course` and `Friends` is done here in a few lines. They have to stay as they are there, also where that is not tidy: who
 * lets go of what, and when, is just what these tests are about.
 */
import { memoryTokens, sleep, until } from "../server/testing/bots";
import type { Host } from "../server/testing/host";
import { WorldRoom } from "../server/room";
import { Course, type Ask, type Gate, type Hands, type Tell } from "../src/app/course";
import { Friends, hostDoor } from "../src/app/friends";
import type { Refusal, TokenBox } from "../src/net";
import type { PlaydropSdk } from "../src/platform";
import { PartyWatch } from "../src/app/party-watch";
import type { MockParties, MockRooms } from "../src/platform/testing/mock-party";
import { MockPlaydrop, type MockOptions } from "../src/platform/testing/mock-playdrop";
import { localRooms } from "../src/platform/testing/mock-rooms";
import { World } from "../src/world";

const pages: Page[] = [];
/** What a page leaves behind when it is loaded again. */
interface Left { kept: string | null; tokens: TokenBox; prefs: Map<string, unknown> }
export class Page implements Hands {
  readonly mock: MockPlaydrop; sdk!: PlaydropSdk; readonly course: Course; readonly friends: Friends; readonly rooms: Doors;
  readonly told: Tell[] = []; readonly asked: Ask["kind"][] = []; readonly heard: (Refusal | "late")[] = [];
  /** Milliseconds a solo world takes to load, and the land behind a gate to be drawn. */
  loads = 60; draws = 30;
  /** So far this page's clock goes ahead, for what no test can wait for. */
  ahead = 0;
  /** The solo world that runs. */
  solo: string | null = null;
  /** What the maker stands in, and whether its land came from a room. */
  private session: { sim: unknown } | null = null; private borrowed = false;
  /** What the player says to each kind of question. */
  says: Partial<Record<Ask["kind"], boolean>> = {};
  /** Every world this page has been let into, in order. */
  readonly stood: string[] = [];
  private gone = false;
  private withdraw: (() => void) | null = null;
  constructor(readonly userId: number | null, readonly parties: MockParties, readonly o: MockOptions & { url: string }, private readonly left: Left = { kept: null, tokens: memoryTokens(), prefs: new Map() }) {
    const { prefs, tokens } = left;
    this.rooms = new Doors(localRooms(o.url));
    this.mock = new MockPlaydrop({ userId, parties, rooms: this.rooms, partyNews: "messy", ...o });
    this.friends = new Friends({
      pref: (k) => prefs.get(k), setPref: (k, v) => { prefs.set(k, v); }, say: () => undefined, announce: () => undefined, changed: () => undefined, moved: () => this.course.note(), tokens, now: () => performance.now() + this.ahead,
      makeWorld: (seed, edits) => { this.solo = this.session = null; this.borrowed = true; const w = new World(seed); if (edits.length) w.importEdits(edits); return w; }, ended: (why, code) => this.course.ended(why, code),
    });
    this.course = new Course(this, () => Date.now() + this.ahead);
    pages.push(this);
  }
  async start(link?: string): Promise<this> {
    this.course.restore(this.left.kept, Friends.returnCode(this.left.tokens.read()));
    this.sdk = await this.mock.init();
    const watch = new PartyWatch((p) => { if (!this.gone) this.course.party(p); });
    const bind = () => watch.bind(this.sdk.social);
    this.sdk.me.onAuthChange(() => { this.course.who(); bind(); });
    this.sdk.host.onResume(bind);
    this.friends.door = hostDoor(this.sdk);
    bind();
    if (link) this.course.link({ kind: "room", room: link });
    this.course.hostKnown(true);
    return this;
  }
  /** The page is loaded again: its lines are cut without a word, and only what a browser tab keeps is there for the next one. `bare`: nothing is, as in a tab of its own. `loaded`: the next one takes until then. */
  async again(link?: string, bare = false, loaded?: Promise<unknown>): Promise<Page> {
    // Nothing the old page still does can reach the notes of the new one, as nothing of it runs any more.
    const left = { kept: bare ? null : this.left.kept, prefs: this.left.prefs, tokens: memoryTokens() }, note = this.left.tokens.read(); if (note && !bare) left.tokens.write(note);
    this.gone = true; this.rooms.no = { why: "gone", times: Infinity }; this.mock.retire(); this.course.failed(); this.friends.cancel(); await loaded;
    return await new Page(this.userId, this.parties, this.o, left).start(link);
  }

  showTitle(): void { /* nothing to draw */ }
  async openSolo(id: string, still: () => boolean): Promise<boolean> {
    this.session = null; this.solo = null; await sleep(this.loads);
    if (still()) { this.session = { sim: id }; this.solo = id; this.borrowed = false; }
    return still();
  }
  async knock(gate: Gate, still: () => boolean): Promise<void> {
    const create = gate.fresh || gate.bring ? { seed: 5, mode: gate.fresh?.mode ?? "journey" as const, name: gate.bring ? "Brought" : gate.fresh?.name || "Fresh" } : undefined, { course } = this;
    const play = await this.friends.enter({ ...course.way(gate), create });
    if (!still()) return;
    this.session = { sim: play.sim }; this.stood.push(play.code);
    await sleep(this.draws);
  }
  stopKnock(): void { this.friends.cancel(); }
  atLimit() { return this.friends.atLimit; }
  stands(): boolean { const { session, friends } = this; return !!session && !friends.busy && (friends.play ? session.sim === friends.play.sim : !this.borrowed && this.solo !== null); }
  goOn(): void { /* nothing to draw */ }
  putAway(): void { if (this.friends.play) void this.friends.leave().catch(() => undefined); this.solo = this.session = null; }
  ask(q: Ask): Promise<boolean | null> {
    this.asked.push(q.kind); if (q.kind === "refused") this.heard.push(q.late ? "late" : q.why);
    return new Promise((done) => { this.withdraw = () => done(null); const says = this.says[q.kind]; if (says !== undefined) setTimeout(() => done(says), 20); else this.answer = done; });
  }
  /** For a question that `says` has no answer to. */
  answer: (yes: boolean) => void = () => undefined;
  hush(): void { this.withdraw?.(); this.withdraw = null; }
  tell(what: Tell): void { this.told.push(what); }
  changed(): void { /* nothing to draw */ }
  /** How often the game wanted the page loaded again. */
  reloads = 0;
  reload(): void { this.reloads++; }
  keep(text: string | null): void { if (!this.gone) this.left.kept = text; }
  get kept(): string | null { return this.left.kept; }
  /** The world whose place this browser tab has noted. */
  get ticket(): string | null { return Friends.returnCode(this.left.tokens.read()); }
  who() { return { signedIn: this.sdk?.me.isLoggedIn ?? false, userId: this.sdk?.me.userId ?? null }; }
  free(): boolean { return true; }
  running(): string | null { return this.solo; }
  here(): string | null { return this.friends.play?.code ?? null; }
  roomId(): string | null { return this.friends.play?.roomId ?? null; }
  lasts(): boolean { return this.friends.crew?.saved !== false; }
  offerSeed(): void { /* not in these tests */ }
  strays(): boolean { return false; }
  letLie(): void { /* not in these tests */ }
  takeStrays(): void { /* not in these tests */ }
  get at(): string { return this.course.place; }
  get crew(): number { return this.friends.crew?.members.length ?? 0; }
  get joins(): number { return this.mock.count("join"); }
  /** Opens a world of its own and stands in it. */
  async world(name: string, mode: "journey" | "workshop" = "workshop"): Promise<string> {
    this.course.enter({ fresh: { name, seed: null, mode } });
    await until(`${name} to open`, () => this.at === "shared" && this.friends.crew?.name === name, 15_000);
    return this.here()!;
  }
}

/** The rooms behind one page, with a network that can be slow or gone, and answers no test can wait for a real room to give. */
export class Doors implements MockRooms {
  /** Milliseconds every knock takes. */
  slow = 0;
  /** The next knocks hear this instead of being let in. "offline" for a line that is down. */
  no: { why: string; times: number } | null = null;
  /** Knocks that have not been answered, and the most there ever were at a time. */
  now = 0; most = 0;
  constructor(private readonly rooms: MockRooms) {}
  private async through<T>(work: () => Promise<T>): Promise<T> {
    this.most = Math.max(this.most, ++this.now);
    try {
      if (this.slow) await sleep(this.slow);
      if (this.no && this.no.times-- > 0) throw Object.assign(new Error(this.no.why), { code: 500 });
      return await work();
    } finally { this.now--; }
  }
  join: MockRooms["join"] = (...a) => this.through(() => this.rooms.join(...a));
  reconnect: MockRooms["reconnect"] = (...a) => this.through(() => this.rooms.reconnect(...a));
}

/** Who stands in the room of this world, by name. Null when it has no room. */
export const inside = (code: string): string[] | null => { const r = WorldRoom.open.get(code); return r ? [...r.seats].map((s) => `${s.member.name}${s.connected ? "" : " (away)"}`).sort() : null; };
/** Everybody who stands anywhere. */
export const everywhere = (): string[] => [...WorldRoom.open.values()].flatMap((r) => [...r.seats].map((s) => s.member.name)).sort();
export const met = (...all: Page[]) => until("everybody in one world", () => all.every((p) => p.at === "shared" && p.crew === all.length && p.here() === all[0].here()), 15_000);
export async function closePages(host: Host | null): Promise<void> {
  for (const p of pages.splice(0)) { p.course.failed(); p.friends.cancel(); await p.friends.leave().catch(() => undefined); p.mock.retire(); }
  await host?.stop();
}
