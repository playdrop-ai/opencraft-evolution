/**
 * Where the player is and what comes next. Everything outside is pretended here, so every event can come at the worst
 * moment: while a world loads, twice, late, in the wrong order, or before anybody has answered.
 */
import { describe, expect, it, vi } from "vitest";
import { Course, GATE_WAITS, PARTY_PATIENCE, WorldBroken, partyCode, type Ask, type Gate, type Hands, type Tell } from "../src/app/course";
import { TogetherError, readCode, type Refusal } from "../src/net";
import type { SdkParty } from "../src/platform";

const A = "ABCDEFGH", B = "JKMNPQRS", settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
/** The game around the course: loads when it is told to, and remembers all it was asked for. */
class House implements Hands {
  me: number | null = 1; clock = 1000; kept: string | null = null; atEase = true; guests = false; standing = true; lasting = true;
  solo: string | null = null; room: string | null = null;
  /** The room of that world, as PlayDrop calls it. */
  id: string | null = null;
  readonly log: string[] = []; readonly told: Tell[] = []; readonly gates: Gate[] = []; readonly seeds: number[] = [];
  asking: { q: Ask; done: (yes: boolean | null) => void } | null = null;
  readonly waits: (() => void)[] = [];
  readonly longWaits: (() => void)[] = [];
  private load: { id: string; done: (inside: boolean) => void; failed: (e: unknown) => void } | null = null;
  private gate: { gate: Gate; still: () => boolean; done: () => void; failed: (e: unknown) => void } | null = null;
  readonly course: Course;
  constructor(o: { me?: number | null; door?: boolean | null } = {}) {
    if (o.me !== undefined) this.me = o.me;
    this.course = new Course(this, () => this.clock, (ms) => new Promise((done) => { (ms >= 12000 ? this.longWaits : this.waits).push(done); }));
    if (o.door !== null) this.course.hostKnown(o.door ?? true);
  }
  showTitle(): void { this.log.push("title"); }
  openSolo(id: string): Promise<boolean> { this.log.push(`load ${id}`); this.solo = null; return new Promise((done, failed) => { this.load = { id, done: (inside) => { if (inside) this.solo = id; done(inside); }, failed }; }); }
  /** Like the real door: a shared world is left before anybody knocks elsewhere, and only somebody who follows a party waits in it until that has its room. */
  knock(gate: Gate, still: () => boolean): Promise<void> { this.log.push("knock"); this.gates.push(gate); if (!gate.follow || this.course.roomStands()) this.room = this.id = null; return new Promise((done, failed) => { this.gate = { gate, still, done, failed }; }); }
  stopKnock(): void { this.log.push("stop"); }
  stands(): boolean { return this.standing && (this.solo !== null || this.room !== null); }
  goOn(): void { this.log.push("go on"); }
  putAway(): void { this.solo = null; this.room = null; }
  ask(q: Ask): Promise<boolean | null> { return new Promise((done) => { this.asking = { q, done }; }); }
  hush(): void { const a = this.asking; this.asking = null; a?.done(null); }
  tell(what: Tell): void { this.told.push(what); }
  changed(): void { /* nothing to draw */ }
  reload(): void { this.log.push("reload"); }
  keep(text: string | null): void { this.kept = text; }
  who() { return { signedIn: this.me !== null, userId: this.me }; }
  free(): boolean { return this.atEase; }
  running(): string | null { return this.solo; }
  here(): string | null { return this.room; }
  roomId(): string | null { return this.id; }
  lasts(): boolean { return this.lasting; }
  offerSeed(seed: number): void { this.seeds.push(seed); }
  strays(): boolean { return this.guests; }
  letLie(): void { this.log.push("let lie"); }
  takeStrays(mine: boolean): void { this.guests = false; this.log.push(mine ? "mine" : "not mine"); }

  async loaded(): Promise<void> { const l = this.load!; this.load = null; l.done(true); await settle(); }
  async unreadable(): Promise<void> { const l = this.load!; this.load = null; l.failed(new Error("broken")); await settle(); }
  /** The pauses the course asked for are over. */
  async time(): Promise<void> { for (const done of this.waits.splice(0)) done(); await settle(); }
  /** The gate opened and the room closed it again before the land behind it stood. */
  async letInAndOut(why: Refusal, code = A): Promise<void> { const g = this.gate!; this.gate = null; this.solo = null; this.course.ended(why, code); this.room = null; g.done(); await settle(); }
  /** The gate opens. The world we came from makes room at that moment. */
  async letIn(code?: string, id = "somewhere"): Promise<void> { const g = this.gate!; this.gate = null; if (g.still()) { this.solo = null; this.id = id; this.room = code ?? g.gate.code ?? (g.gate.party ? partyCode(g.gate.party) : A); } g.done(); await settle(); }
  async refuse(why: Refusal | Error, worlds: string[] = []): Promise<void> { const g = this.gate!; this.gate = null; g.failed(why instanceof Error ? why : new TogetherError(why, worlds)); await settle(); }
  async answer(yes: boolean): Promise<void> { const a = this.asking!; this.asking = null; a.done(yes); await settle(); }
  async signIn(id: number | null): Promise<void> { this.me = id; this.course.who(); await settle(); }
  async party(p: SdkParty | null): Promise<void> { this.course.party(p); await settle(); }
  async inSolo(id = "w1"): Promise<this> { this.course.open(id); await this.loaded(); expect(this.course.place).toBe("solo"); return this; }
  async inRoom(code = A): Promise<this> { this.course.enter({ code }); await settle(); await this.letIn(); expect(this.course.place).toBe("shared"); return this; }
  get at(): string { return this.course.place; }
  get last(): Gate | undefined { return this.gates.at(-1); }
}
const members = (...ids: number[]) => ids.map((userId) => ({ userId, displayName: `P${userId}` }));
const party = (leader: number, launch: number | null, revision = 1, ...ids: number[]): SdkParty => ({ partyId: "p", leaderUserId: leader, revision, members: members(...(ids.length ? ids : [1, 2])), ...(launch === null ? {} : { launch: { status: "joining", revision: launch } }) });
const quiet = () => { vi.spyOn(console, "warn").mockImplementation(() => undefined); vi.spyOn(console, "error").mockImplementation(() => undefined); };

describe("the start", () => {
  it("opens a solo world before anybody has answered, and a gate as soon as the door is known", async () => {
    const h = new House({ door: null, me: null });
    expect(h.at).toBe("starting");
    h.course.open("w1"); expect(h.at).toBe("opening");
    h.course.hostKnown(true); await h.loaded();
    expect(h.at).toBe("solo");

    const g = new House({ door: null });
    g.course.enter({ code: A }); await settle();
    expect([g.at, g.gates.length, g.told]).toEqual(["starting", 0, ["looking"]]);
    g.course.hostKnown(true); await settle();
    expect([g.at, g.last]).toEqual(["knocking", { code: A }]);
  });
  it("keeps an invite and a party that come while a world loads, or before the host has answered", async () => {
    const h = new House({ door: null });
    h.course.open("w1");
    h.course.link({ kind: "room", room: A }); h.course.hostKnown(true); h.course.link({ kind: "room", room: A });
    expect(h.gates).toEqual([]);
    await h.loaded();
    expect([h.at, h.asking?.q.kind]).toEqual(["solo", "invite"]);
    await h.answer(true);
    expect([h.at, h.last]).toEqual(["knocking", { code: A }]);

    const g = new House();
    g.course.open("w1"); await g.party(party(2, 1));
    expect([g.at, g.gates.length]).toEqual(["opening", 0]);
    await g.loaded();
    expect([g.at, g.last]).toEqual(["knocking", { party: "p:1", follow: true }]);
  });
  it("tells a friend who comes too late for the party's room what helps, and nobody else", async () => {
    quiet();
    const room = (o: object) => { const p = party(2, 1); return { ...p, launch: { ...p.launch!, ...o } }; };
    const h = new House(); await h.party(room({ status: "ready", roomId: "r1" }));
    await h.refuse("unreachable");
    expect(h.asking?.q).toMatchObject({ kind: "refused", why: "unreachable", late: true, offer: "again" });
    // PlayDrop still puts us into the party's room when we type the code instead.
    await h.answer(false); h.course.enter({ code: A }); await settle(); await h.refuse("unreachable");
    expect(h.asking?.q).toMatchObject({ late: true });
    // The room is not there yet, there is another reason, or we have been inside: then it is not that.
    const early = new House(); await early.party(room({ status: "joining" })); await early.refuse("unreachable");
    expect(early.asking?.q).toMatchObject({ why: "unreachable" }); expect((early.asking?.q as { late?: boolean }).late).toBeUndefined();
    const full = new House(); await full.party(room({ status: "ready" })); await full.refuse("room_full");
    expect((full.asking?.q as { late?: boolean }).late).toBeUndefined();
    const was = new House(); await was.party(room({ status: "ready" })); await was.letIn(); was.course.leave(); was.course.enter({ code: B }); await settle(); await was.refuse("unreachable");
    expect((was.asking?.q as { late?: boolean }).late).toBeUndefined();
  });
  it("does not tell the leader that the party's room has ended when only the line broke while opening it", async () => {
    quiet();
    const mine = (o: object) => { const p = party(1, 1); return { ...p, launch: { ...p.launch!, ...o } }; };
    const h = new House(); await h.party(mine({ status: "joining" }));
    expect(h.last).toMatchObject({ party: "p:1" }); expect(h.last?.follow).toBeUndefined();
    await h.party(mine({ status: "ready", roomId: "r1" }));                    // our own knock has opened it
    await h.refuse("unreachable");
    expect(h.asking?.q).toMatchObject({ kind: "refused", why: "unreachable", offer: "again" }); expect((h.asking?.q as { late?: boolean }).late).toBeUndefined();
    // A page loaded again long after the start finds a room that was there before it.
    const old = new House(); await old.party(mine({ status: "ready", roomId: "r1" })); await old.refuse("unreachable");
    expect(old.asking?.q).toMatchObject({ late: true });
  });
  it("asks for an invite that arrives late, and lets it wait on the title after a no", async () => {
    const h = await new House({ door: false }).inSolo();
    h.course.link({ kind: "room", room: A }); await settle();
    expect([h.told, h.asking]).toEqual([["closed"], null]);
    h.course.hostKnown(true); await settle();
    expect(h.asking?.q.kind).toBe("invite");
    await h.answer(false);
    expect([h.at, h.course.waiting, h.gates.length]).toEqual(["solo", A, 0]);
    h.course.leave(); await settle();
    expect([h.at, h.asking, h.course.waiting]).toEqual(["title", null, A]);
    h.course.enter({ code: A }); await h.letIn();
    expect([h.at, h.course.waiting]).toEqual(["shared", null]);
  });
  it("offers a friend's seed on the title and only mentions it during play", async () => {
    const h = new House();
    h.course.link({ kind: "world", seed: 7, mode: "journey" }); h.course.link({ kind: "world", seed: 7, mode: "journey" });
    expect(h.seeds).toEqual([7]);
    const g = await new House().inSolo();
    g.course.link({ kind: "world", seed: 8, mode: "journey" }); g.course.look(); g.course.look();
    expect([g.seeds, g.told]).toEqual([[], ["seedWaits"]]);
    g.course.leave();
    expect(g.seeds).toEqual([8]);
  });
  it("comes back to the title when a save cannot be read, and never leaves the page that says nothing can be drawn", async () => {
    quiet();
    const h = new House(); h.course.open("w1"); await h.unreadable();
    expect([h.at, h.told]).toEqual(["title", ["broken"]]);
    h.course.open("w1"); h.course.failed(); await h.loaded();
    h.course.open("w2"); h.course.enter({ code: A }); h.course.leave(); await h.party(party(1, 1));
    expect([h.at, h.gates.length]).toEqual(["failed", 0]);
    vi.restoreAllMocks();
  });
});

describe("a gate that stays shut", () => {
  it("leads back to the world we came from, and to the title from there", async () => {
    const h = await new House().inSolo();
    h.course.enter({ code: B }); await h.refuse("room_full");
    expect([h.at, h.solo, h.log.at(-1)]).toEqual(["solo", "w1", "go on"]);
    expect(h.asking?.q).toMatchObject({ kind: "refused", why: "room_full", inside: false, offer: "again" });
    await h.answer(true); expect(h.at).toBe("knocking");
    await h.letIn(); expect([h.at, h.room]).toEqual(["shared", B]);

    // A shared world has been left for the next gate. Whoever does not want to try that again is taken back there by its code.
    h.course.enter({ code: A }); await h.refuse("world_not_found");
    expect([h.at, h.room, h.asking?.q]).toMatchObject(["title", null, { why: "world_not_found", inside: false, offer: "again" }]);
    await h.answer(false);
    expect([h.at, h.last]).toEqual(["knocking", { code: B, back: true }]);
    await h.letIn(); expect([h.at, h.room, h.asking]).toEqual(["shared", B, null]);

    const g = new House(); g.course.enter({ code: B }); await g.refuse("kicked");
    expect([g.at, g.asking?.q]).toMatchObject(["title", { offer: "ok" }]);
  });
  it("ends on the title when the world we came from closed meanwhile", async () => {
    const h = await new House().inRoom();
    h.course.enter({ code: B }); h.course.ended("unreachable", A); await h.refuse("world_not_found");
    expect(h.at).toBe("title");
  });
  it("can be given up on, and an answer that comes later finds nobody", async () => {
    const h = await new House().inSolo();
    h.course.enter({ code: B }); h.course.giveUp();
    expect([h.at, h.log.slice(-2)]).toEqual(["solo", ["stop", "go on"]]);
    await h.letIn();
    expect([h.at, h.room, h.solo]).toEqual(["solo", null, "w1"]);
  });
  it("waits for an account, also over a reload of the page, but not for ever", async () => {
    const h = new House({ me: null });
    h.course.enter({ code: A }); await h.refuse("signed_out");
    expect([h.at, h.told, h.asking]).toEqual(["title", ["signIn"], null]);     // PlayDrop itself shows how to get an account
    const page = (at: number, me: number | null) => { const g = new House({ door: null, me }); g.clock = at; g.course.restore(h.kept, null); g.course.hostKnown(true); return g; };
    expect(page(h.clock + 1000, 5).last).toEqual({ code: A });
    expect(page(h.clock + GATE_WAITS, 5).gates).toEqual([]);
    const late = page(h.clock + 1000, null);
    expect(late.gates).toEqual([]); await late.signIn(5);
    expect(late.last).toEqual({ code: A }); expect(late.kept).toBeNull();
    await h.signIn(5);
    expect([h.at, h.gates.length]).toEqual(["knocking", 2]);
  });
  it("is forgotten when the player does something else", async () => {
    const h = new House({ me: null });
    h.course.enter({ code: A }); await h.refuse("signed_out");
    await h.inSolo(); await h.signIn(5);
    expect([h.at, h.gates.length, h.kept]).toEqual(["solo", 1, null]);
  });
  it("tries again by itself when somebody signed in while the no was on its way", async () => {
    const h = new House({ me: null });
    h.course.enter({ code: A }); await h.signIn(5); await h.refuse("signed_out");
    expect([h.at, h.gates.length]).toEqual(["knocking", 2]);
  });
  it("loads the page again for another version, and says so when the copied world cannot be read", async () => {
    const h = new House();
    h.course.enter({ code: A }); await h.refuse("version_mismatch"); await h.answer(true);
    expect(h.log.at(-1)).toBe("reload");
    quiet();
    const g = await new House().inSolo();
    g.course.enter({ bring: "w1" }); await g.refuse(new WorldBroken());
    expect([g.at, g.told]).toEqual(["solo", ["broken"]]);
    vi.restoreAllMocks();
  });
});

describe("a visit", () => {
  it("that the room ends leads to the title, with words for somebody who was inside", async () => {
    const h = await new House().inRoom();
    h.course.ended("world_not_found", A); await settle();
    expect([h.at, h.asking?.q]).toMatchObject(["title", { why: "world_not_found", inside: true, offer: "again" }]);
    await h.answer(true);
    expect(h.last).toEqual({ code: A });
    const g = await new House().inRoom(); g.course.ended(null, A);
    expect([g.at, g.asking]).toEqual(["title", null]);
  });
  it("goes on after the page was loaded again, and the old link of that page does not pull it elsewhere", async () => {
    const h = new House();
    h.course.link({ kind: "room", room: A }); await h.letIn();
    h.course.enter({ code: B }); await h.letIn();
    const again = new House({ door: null });
    again.course.restore(h.kept, B); again.course.link({ kind: "room", room: A }); again.course.hostKnown(true);
    expect([again.at, again.last]).toEqual(["knocking", { code: B, back: true }]);
    // Somebody may have opened that link once more, though, so the friend in it is not kept from the player.
    await again.letIn();
    expect([again.at, again.asking, again.course.waiting]).toEqual(["shared", null, A]);
    const same = new House({ door: null }); same.course.restore(h.kept, A); same.course.link({ kind: "room", room: A }); expect(same.course.waiting).toBeNull();
  });
  it("that ends while its land is still being built counts as refused, and not as begun", async () => {
    const h = new House(); h.course.enter({ code: A }); await settle();
    await h.letInAndOut("kicked");
    expect([h.at, h.asking?.q]).toMatchObject(["title", { why: "kicked", inside: true, offer: "ok" }]);
    // The same from a shared world: the one before has made room already, so the title is all there is.
    const g = await new House().inRoom(B); g.course.enter({ code: A }); await settle();
    await g.letInAndOut("world_removed");
    expect([g.at, g.asking?.q]).toMatchObject(["title", { why: "world_removed", offer: "ok" }]);
    // Land of another shape is the same tomorrow, so nobody is sent to try again.
    const o = new House(); o.course.enter({ code: A }); await settle(); await o.refuse("old_land");
    expect([o.at, o.asking?.q]).toMatchObject(["title", { why: "old_land", inside: false, offer: "ok" }]);
    // The end of the world before, while the next one opens as it should, is nothing to talk about.
    const k = await new House().inRoom(B); k.course.enter({ code: A }); await settle();
    k.course.ended("unreachable", B); await k.letIn();
    expect([k.at, k.room, k.asking]).toEqual(["shared", A, null]);
  });
  it("that a reloaded page cannot find any more is said in the words for somebody who was inside", async () => {
    const h = new House({ door: null }); h.course.restore(null, A); h.course.hostKnown(true);
    await h.refuse("unreachable");
    expect([h.at, h.asking?.q]).toMatchObject(["title", { why: "unreachable", inside: true, offer: "again" }]);
    await h.answer(true);
    expect(h.last).toEqual({ code: A, back: true });
  });
  it("in the pocket gives way to a new link", async () => {
    const h = new House({ door: null });
    h.course.restore(null, B); h.course.link({ kind: "room", room: A }); h.course.hostKnown(true);
    expect(h.last).toEqual({ code: A });
  });
});

describe("somebody else signs in", () => {
  it("while a world loads, while one runs and while a gate opens", async () => {
    const h = new House(); h.course.open("w1"); h.course.switched();
    expect([h.at, h.told]).toEqual(["title", ["switched"]]);
    await h.loaded();
    expect(h.at).toBe("title");
    const g = await new House().inSolo(); g.course.switched();
    expect([g.at, g.solo]).toEqual(["title", null]);
    const k = await new House().inSolo(); k.course.enter({ bring: "w1" }); k.course.switched(); await k.letIn();
    expect([k.at, k.room, k.log.includes("stop")]).toEqual(["title", null, true]);
  });
  it("during a visit, and is not asked to answer for the one before", async () => {
    const h = await new House().inRoom();
    h.me = 2; h.course.ended("signed_out", A); h.course.who(); await settle();
    expect([h.at, h.told, h.asking]).toEqual(["title", ["visitOver"], null]);
  });
});

describe("worlds of a guest and a newer save", () => {
  it("are asked about once on the title, also after a question that was taken away", async () => {
    const h = new House(); h.guests = true; h.course.look();
    expect(h.asking?.q.kind).toBe("strays");
    await h.party(party(2, 1)); await h.letIn();
    expect([h.at, h.guests]).toEqual(["shared", true]);
    h.course.leave(); expect(h.asking?.q.kind).toBe("strays");
    await h.answer(false); h.course.look();
    expect([h.log.at(-1), h.asking]).toEqual(["not mine", null]);
  });
  it("load the running world again, after a gate that was just being tried", async () => {
    const h = await new House().inSolo();
    h.course.enter({ code: B }); h.course.outdated("w1"); await h.refuse("kicked"); await h.answer(true);
    expect([h.at, h.told, h.log.at(-1)]).toEqual(["opening", ["reload"], "load w1"]);
  });
});

describe("one world open in two places", () => {
  it("is loaded again once, and then only after the player has said so", async () => {
    const h = await new House().inSolo();
    h.course.outdated("w1"); expect([h.at, h.told]).toEqual(["opening", ["reload"]]);
    await h.loaded(); h.clock += 20_000;
    h.course.outdated("w1"); await settle();
    expect([h.at, h.asking?.q.kind, h.log.at(-1), h.told]).toEqual(["solo", "elsewhere", "let lie", ["reload"]]);
    // Whatever the other place saves meanwhile, nothing moves here.
    const loads = () => h.log.filter((l) => l.startsWith("load")).length, before = loads();
    for (let i = 0; i < 5; i++) { h.clock += 10_000; h.course.outdated("w1"); await settle(); }
    expect([loads(), h.asking?.q.kind]).toEqual([before, "elsewhere"]);
    await h.answer(true);
    expect([h.at, loads()]).toEqual(["opening", before + 1]);
    await h.loaded(); expect([h.at, h.asking]).toEqual(["solo", null]);
    h.clock += 10_000; h.course.outdated("w1"); await settle();
    await h.answer(false);
    expect([h.at, h.solo, h.asking]).toEqual(["title", null, null]);
  });
  it("is loaded without a question when that happens now and then", async () => {
    const h = await new House().inSolo();
    for (let i = 0; i < 4; i++) { h.clock += 5 * 60_000; h.course.outdated("w1"); expect(h.at).toBe("opening"); await h.loaded(); }
    expect(h.asking).toBeNull();
  });
  it("asks again when something else took the question away", async () => {
    const h = await new House().inSolo();
    h.course.outdated("w1"); await h.loaded(); h.course.outdated("w1"); await settle();
    h.course.enter({ code: B }); await settle(); await h.refuse("kicked"); await h.answer(true); await settle();
    expect([h.at, h.asking?.q.kind]).toEqual(["solo", "elsewhere"]);
  });
});

describe("a party", () => {
  it("meets in a world whose code everybody works out alone", () => {
    expect(readCode(partyCode("p:1"))).toBe(partyCode("p:1"));
    const codes = new Set(Array.from({ length: 5000 }, (_, i) => partyCode(`party-${i >> 3}:${i & 7}`)));
    expect(codes.size).toBe(5000);
  });
  it("starts from the title for its leader and its friends, and only once for each launch", async () => {
    const lead = new House(); await lead.party(party(1, 1));
    expect(lead.last).toMatchObject({ party: "p:1", fresh: { mode: "journey" } });
    await lead.party({ ...party(1, 1), launch: { status: "ready", revision: 1, roomId: "r" } }); await lead.letIn();
    await lead.party(party(1, 1, 2, 1, 2, 3)); await lead.party(party(1, 1, 2, 1, 2, 3));
    expect([lead.at, lead.gates.length]).toEqual(["shared", 1]);
    const friend = new House({ me: 2 }); await friend.party(party(1, 1));
    expect(friend.last).toEqual({ party: "p:1", follow: true });
  });
  it("comes into the shared world its leader stands in, who does not move for it", async () => {
    const h = await new House().inRoom(B); await h.party(party(1, 1));
    expect([h.at, h.room, h.asking, h.gates.length]).toEqual(["shared", B, null, 1]);
    // It is answered with that, also when it is told again or the room is named, and so is the next start.
    await h.party({ ...party(1, 1, 2), launch: { status: "ready", revision: 1, roomId: "r" } }); await h.party(party(1, 2, 3));
    expect([h.at, h.room, h.gates.length]).toEqual(["shared", B, 1]);
    h.course.leave(); await h.party(party(1, 2, 4)); expect(h.at).toBe("title");
  });
  it("does not move a friend either who is with the leader already", async () => {
    const at = (roomId: string) => ({ ...party(2, 1, 2), launch: { status: "ready", revision: 1, roomId } });
    const h = await new House().inRoom(B); h.id = "r1"; await h.party(at("r1"));
    expect([h.at, h.gates.length]).toEqual(["shared", 1]);
    // PlayDrop tells of the start before it knows the room. Until then nobody has left anything.
    const g = await new House().inRoom(B); g.id = "r1"; await g.party(party(2, 1, 1));
    expect([g.at, g.room]).toEqual(["knocking", B]);
    await g.party(at("r1")); expect([g.at, g.room, g.log.slice(-2)]).toEqual(["shared", B, ["stop", "go on"]]);
    await g.party({ ...at("r1"), revision: 3 }); expect([g.at, g.gates.length]).toEqual(["shared", 2]);
    // The party is somewhere else.
    const f = await new House().inRoom(B); f.id = "r1"; await f.party(party(2, 1, 1)); await f.party(at("r2"));
    expect(f.at).toBe("knocking"); await f.letIn(); expect([f.at, f.room]).toEqual(["shared", partyCode("p:1")]);
  });
  it("asks its leader whether the running world comes along, and waits for that answer", async () => {
    const h = await new House().inSolo(); await h.party(party(1, 1));
    expect([h.at, h.asking?.q.kind]).toEqual(["solo", "bring"]);
    await h.party(party(1, 1, 2)); expect(h.gates).toEqual([]);
    await h.answer(true);
    expect(h.last).toEqual({ party: "p:1", bring: "w1" });
    const g = await new House().inSolo(); await g.party(party(1, 1)); await g.answer(false);
    expect(g.last).toMatchObject({ party: "p:1", fresh: {} });
  });
  it("takes an older question away, which is asked again later", async () => {
    const h = await new House().inSolo();
    h.course.link({ kind: "room", room: B }); await settle();
    expect(h.asking?.q.kind).toBe("invite");
    await h.party(party(2, 1)); await h.letIn();
    expect([h.at, h.asking?.q.kind]).toEqual(["shared", "invite"]);
  });
  it("is not followed twice when old snapshots arrive late, and not at all when it is over", async () => {
    const h = new House(); await h.party(party(2, 2, 5)); await h.letIn();
    await h.party(party(2, 1, 3)); await h.party(party(2, null, 4));
    expect([h.at, h.gates.length, h.course.snapshot?.revision]).toEqual(["shared", 1, 5]);
    await h.party(party(2, 3, 6));
    expect([h.at, h.last]).toEqual(["knocking", { party: "p:3", follow: true }]);
    await h.party(null); expect(h.at).toBe("knocking");
    await h.time();
    expect([h.at, h.told]).toEqual(["shared", ["partyOver"]]);
    await h.party(party(2, 3, 6)); expect(h.at).toBe("shared");
    await h.party(party(2, 3, 7)); expect(h.at).toBe("knocking");         // it goes on after all
  });
  it("is not given up for an old word that there is none", async () => {
    const h = new House(); await h.party(null); await h.party(party(2, 1, 5));
    await h.party(null); await h.party(party(2, 1, 5)); await h.time();
    expect([h.at, h.gates.length, h.told]).toEqual(["knocking", 1, []]);
    const g = await new House().inSolo(); await g.party(party(1, 1, 5)); await g.party(null); await g.party(party(1, 1, 5)); await g.time();
    expect(g.asking?.q.kind).toBe("bring");
  });
  it("that starts again while we are on the way is the same way, for whoever opens the world and whoever waits for it", async () => {
    // PlayDrop makes the room that is just opening the newest start's, so a knock that was called off for it would split the party.
    for (const [leader, gate] of [[2, { follow: true }], [1, { fresh: {} }]] as const) {
      const h = new House(); await h.party(party(leader, 1, 1)); await h.party(party(leader, 2, 2)); await h.party(party(leader, 3, 3));
      expect([h.at, h.gates.length, h.last, h.told]).toMatchObject(["knocking", 1, { party: "p:1", ...gate }, []]);
      await h.letIn(); expect([h.at, h.gates.length]).toEqual(["shared", 1]);
      await h.party(party(leader, 3, 4)); expect(h.gates.length).toBe(1); h.course.leave(); await h.party(party(leader, 3, 5)); expect(h.at).toBe("title");
    }
    // A question that is open goes on as well, and its answer counts for the newest start.
    const b = await new House().inSolo(); await b.party(party(1, 1, 1)); const asked = b.asking; await b.party(party(1, 2, 2)); expect(b.asking).toBe(asked);
    await b.answer(true); expect([b.gates.length, b.last]).toEqual([1, { party: "p:2", bring: "w1" }]);
    // A no that was meant for the start before is not the last word.
    const n = new House(); await n.party(party(2, 1, 1)); await n.party(party(2, 2, 2)); await n.refuse("room_full");
    expect([n.at, n.asking, n.last]).toEqual(["knocking", null, { party: "p:2", follow: true }]); await n.refuse("room_full"); expect(n.asking?.q.kind).toBe("refused");
    // The lead has changed hands with it, so this is another way.
    const l = new House(); await l.party(party(2, 1, 1)); await l.party(party(1, 2, 2)); expect(l.last).toMatchObject({ party: "p:2", fresh: {} });
    const g = await new House().inSolo(); await g.party(party(1, 1, 1)); await g.party(party(1, null, 2));
    expect([g.at, g.asking, g.told]).toEqual(["solo", null, ["partyOver"]]);
    await g.party(party(1, 2, 3)); expect(g.asking?.q.kind).toBe("bring");
  });
  it("waits for a guest to sign in, and leaves alone who is not in it", async () => {
    const h = new House({ me: null }); await h.party(party(2, 1)); expect(h.gates).toEqual([]);
    await h.signIn(1); expect(h.last).toEqual({ party: "p:1", follow: true });
    const g = new House({ me: 9 }); await g.party(party(2, 1)); expect(g.gates).toEqual([]);
    await g.party(party(2, 1, 2, 1, 2, 9)); expect(g.last).toEqual({ party: "p:1", follow: true });
  });
  it("comes back unchanged with the account it belongs to", async () => {
    const h = new House(); await h.party(party(2, null, 5));
    await h.signIn(null); await h.party(null);
    await h.party(party(2, 1, 5)); expect(h.gates).toEqual([]);          // before the account is known
    await h.signIn(1);
    expect(h.last).toEqual({ party: "p:1", follow: true });
  });
  it("is understood from hosts that send neither numbers nor members", async () => {
    const h = new House(), old = (launch: number | null): SdkParty => ({ leaderUserId: 1, ...(launch === null ? {} : { launch: { status: "ready", revision: launch } }) });
    await h.party(old(null)); await h.party(old(1)); await h.party(old(1)); await h.letIn();
    h.course.leave(); await h.party(old(null)); await h.party(old(2));
    expect(h.gates.map((g) => g.party)).toEqual([":1", ":2"]);
  });
  it("cancels a host's invitation on account change, including the pending fresh-world timer", async () => {
    const h = await new House().inSolo(); await h.party(party(1, 1));
    const later = h.asking!.done;
    await h.signIn(2);
    expect(h.asking).toBeNull();
    later(true); h.longWaits[0](); await settle();
    expect(h.gates).toEqual([]);
    expect(h.at).toBe("solo");
  });
  it("leaves an unanswered solo world private and gets the party going in a fresh one", async () => {
    const h = await new House().inSolo(); await h.party(party(1, 1));
    expect(h.asking?.q.kind).toBe("bring"); expect(h.longWaits).toHaveLength(1);
    const later = h.asking!.done;
    h.longWaits[0](); await settle();
    expect(h.asking).toBeNull();
    expect(h.last).toEqual({ party: "p:1", fresh: { name: "", seed: null, mode: "journey" } });
    later(true); await settle();
    expect(h.gates).toHaveLength(1); expect(h.last?.bring).toBeUndefined();
  });
  it("does not open a picker for a world we never reached", async () => {
    const h = new House();
    const picker = h.course.beforeParty(A);
    await h.refuse("world_locked"); expect(await picker).toBe(false);
    await h.answer(false);
    const other = h.course.beforeParty(B);
    await h.letIn(B); expect(await other).toBe(true);
  });
  it("offers its leader one of the own worlds when there is no room for another", async () => {
    const h = new House(); await h.party(party(1, 1)); await h.refuse("too_many_worlds", [B, A]);
    expect(h.asking?.q).toMatchObject({ offer: "own", worlds: [B, A] });
    await h.answer(true);
    expect(h.last).toEqual({ party: "p:1", code: B });
  });
  it("whose leader has gone goes on with whoever leads it now", async () => {
    // It is this player: nobody else will open the world, so there is nothing to wait for.
    const h = new House({ me: 2 }); await h.party(party(1, 1, 1));
    expect(h.last).toEqual({ party: "p:1", follow: true });
    await h.party(party(2, 1, 2, 2));
    expect([h.at, h.last]).toMatchObject(["knocking", { party: "p:1", fresh: { mode: "journey" } }]);
    await h.party(party(2, 1, 3, 2, 3)); expect(h.gates.length).toBe(2);
    await h.letIn(); expect(h.at).toBe("shared");
    // In a solo world the new leader is asked like any other.
    const s = await new House({ me: 2 }).inSolo(); await s.party(party(1, 1, 1)); await s.party(party(2, 1, 2, 2));
    expect([s.at, s.asking?.q.kind]).toEqual(["solo", "bring"]);
    // It is somebody else: they open it, and this player still waits at that gate.
    const g = new House({ me: 3 }); await g.party(party(1, 1, 1, 1, 2, 3)); await g.party(party(2, 1, 2, 2, 3));
    expect([g.at, g.gates.length]).toEqual(["knocking", 1]);
    // The leader is not in the party any more and nobody took over.
    const n = new House({ me: 3 }); await n.party(party(1, 1, 1, 1, 2, 3)); await n.party(party(1, 1, 2, 2, 3));
    expect([n.at, n.told]).toEqual(["title", ["leaderGone"]]);
    await n.party(party(1, 1, 3, 2, 3)); expect(n.at).toBe("title");
    await n.party(party(3, 1, 4, 2, 3)); expect([n.at, n.last]).toMatchObject(["knocking", { party: "p:1", fresh: {} }]);
    // Somebody who stands in the world already stays where they are.
    const i = new House({ me: 2 }); await i.party(party(1, 1, 1)); await i.letIn(); await i.party(party(2, 1, 2, 2));
    expect([i.at, i.gates.length]).toEqual(["shared", 1]);
  });
  it("does not wait behind a way back that finds its door shut", async () => {
    const back = async (leader: number, why: Refusal) => {
      const h = new House({ door: null }); h.course.restore((await new House().inRoom(A)).kept, A); h.course.hostKnown(true); await settle();
      const way = h.course.way(h.last!); expect([h.last, way.hurry!()]).toEqual([{ code: A, back: true }, false]);
      await h.party(party(leader, 1)); expect([h.gates.length, way.hurry!()]).toEqual([1, leader === 2]); await h.refuse(why); return h;
    };
    const h = await back(2, "unreachable"); expect(h.last).toEqual({ party: "p:1", follow: true });
    await h.refuse("unreachable"); await h.answer(false); expect([h.at, h.last]).toEqual(["knocking", { code: A, back: true }]);
    // What the old world says about itself still counts.
    const l = await back(2, "world_removed"); await l.refuse("unreachable"); await l.answer(false); expect([l.at, l.gates.length]).toEqual(["title", 2]);
  });
  it("says so when it has its room and nobody finds in", async () => {
    const h = new House(); await h.party(party(2, 1)); expect(h.course.way(h.last!).patience!()).toBe(PARTY_PATIENCE); await h.refuse("world_not_found"); expect(h.asking!.q).toMatchObject({ why: "world_not_found", follow: true, late: undefined });
    const o = new House(); await o.party({ ...party(2, 1), launch: { status: "ready", revision: 1, roomId: "there" } }); expect(o.course.way(o.last!).patience!()).toBeLessThan(PARTY_PATIENCE); await o.refuse("world_not_found"); expect(o.asking!.q).toMatchObject({ late: true, offer: "again" });
  });
  it("can be joined later from the title after giving up, for as long as that start stands", async () => {
    const h = new House(); await h.party(party(2, 1)); h.course.giveUp(); await settle();
    expect([h.at, h.course.waiting, h.gates.length]).toEqual(["title", partyCode("p:1"), 1]);
    // It is the party that is joined, and not a world somebody has named.
    h.course.enter({ code: h.course.waiting! }); await settle(); expect([h.at, h.last, h.course.waiting]).toEqual(["knocking", { party: "p:1", follow: true }, null]);
    // A no that may pass leaves the invitation standing.
    await h.refuse("room_full"); await h.answer(false); expect([h.at, h.course.waiting]).toEqual(["title", partyCode("p:1")]);
    await h.party(party(2, null, 2)); expect(h.course.waiting).toBeNull();
    const o = new House(); await o.party(party(2, 1)); await o.refuse("kicked"); await o.answer(true); expect(o.course.waiting).toBeNull();
    // Nobody opens that world any more when the party has ended under the card.
    const e = await new House().inRoom(A); await e.party({ ...party(2, 1), launch: { status: "ready", revision: 1 } }); await e.refuse("room_full"); await e.party(party(2, null, 2)); await e.answer(true);
    expect([e.last, e.told]).toEqual([{ code: A, back: true }, ["partyOver"]]);
  });
  it("finds the leader's world by its code when PlayDrop has led us into that room before", async () => {
    const at = (launch: number, revision: number, roomId?: string): SdkParty => ({ ...party(2, launch, revision), launch: { status: roomId ? "ready" : "joining", revision: launch, ...(roomId && { roomId }) } });
    const h = await new House().inRoom(B); h.course.leave(); expect(h.id).toBe("somewhere");
    await h.party(at(1, 1, "somewhere")); expect(h.last).toEqual({ party: "p:1", follow: true, code: B });
    const g = await new House().inRoom(B); g.course.leave(); await g.party(at(1, 1, "elsewhere")); expect(g.last).toEqual({ party: "p:1", follow: true });
    // Also after we have been elsewhere, and after the page was loaded again.
    const o = new House(), visit = async (code: string, id: string) => { o.course.enter({ code }); await settle(); await o.letIn(code, id); o.course.leave(); };
    await visit(A, "r1"); await visit(B, "r2"); const p = new House({ door: null }); p.course.restore(o.kept, null); p.course.hostKnown(true);
    for (const x of [o, p]) { await x.party(at(1, 1, "r1")); expect(x.last).toEqual({ party: "p:1", follow: true, code: A }); }
    // But not for ever, and what is kept may be anything.
    for (let i = 0; i < 20; i++) await visit(B, `more${i}`); expect((JSON.parse(o.kept!) as { known: unknown[] }).known.length).toBeLessThan(10);
    const q = new House({ door: null }); q.course.restore(JSON.stringify({ known: [null, 5, ["r1"], ["r1", 5]] }), null); q.course.hostKnown(true); await q.party(at(1, 1, "r1")); expect(q.last).toEqual({ party: "p:1", follow: true });
  });
  it("stays in the party's world when PlayDrop still names a room of it that has ended", async () => {
    const at = (revision: number, roomId?: string): SdkParty => ({ ...party(2, 1, revision), launch: { status: roomId ? "ready" : "joining", revision: 1, ...(roomId && { roomId }) } });
    // The world has had another room since that one has let us in. Nobody is asked whether to leave it.
    const h = await new House().inRoom(A); h.id = "later"; h.lasting = false; await h.party(at(1, "somewhere")); expect([h.at, h.room, h.asking, h.gates.length]).toEqual(["shared", A, null, 1]);
    // Which room it is comes as news of its own, when we already wait for it.
    const g = await new House().inRoom(A); g.id = "later"; await g.party(at(1)); expect(g.at).toBe("knocking"); await g.party(at(2, "somewhere")); expect([g.at, g.room, g.gates.length]).toEqual(["shared", A, 2]);
  });
  it("asks a friend first who would leave a world that nobody keeps", async () => {
    const h = await new House().inRoom(A); h.lasting = false; await h.party(party(2, 1));
    expect([h.at, h.asking?.q, h.gates.length]).toEqual(["shared", { kind: "invite" }, 1]);
    // Another start is the same question, and none is no question any more.
    const { asking } = h; await h.party(party(2, 2, 2)); expect(h.asking).toBe(asking); await h.party(party(2, null, 3)); expect([h.asking, h.told]).toEqual([null, ["partyOver"]]);
    await h.party(party(2, 3, 4)); await h.answer(false); expect([h.at, h.room, h.course.waiting, h.gates.length]).toEqual(["shared", A, partyCode("p:3"), 1]);
    await h.party(party(2, 4, 5)); await h.answer(true); expect([h.at, h.last]).toEqual(["knocking", { party: "p:4", follow: true }]);
    // Whoever leads stays, and nobody is asked for the party that meets here.
    const l = await new House().inRoom(A); l.lasting = false; await l.party(party(1, 1)); expect([l.at, l.asking]).toEqual(["shared", null]);
    const m = await new House().inRoom(A); m.lasting = false; await m.party({ ...party(2, 1), launch: { status: "ready", revision: 1, roomId: "somewhere" } }); expect([m.at, m.asking]).toEqual(["shared", null]);
  });
  it("does not count as new when the page is loaded again inside its world, unless that has gone", async () => {
    const h = await new House().inRoom(B); await h.party(party(1, 1));
    const again = () => { const g = new House({ door: null }); g.course.restore(h.kept, B); g.course.party(party(1, 1)); g.course.hostKnown(true); return g; };
    const g = again(); expect(g.last).toEqual({ code: B, back: true });
    await g.letIn(); expect([g.at, g.gates.length]).toEqual(["shared", 1]);
    const lost = again(); await lost.refuse("world_not_found");
    expect(lost.last).toMatchObject({ party: "p:1", fresh: {} });
    // An older visit says nothing about a party that has just begun.
    const other = new House({ door: null }); other.course.restore(null, A); other.course.party(party(2, 1)); other.course.hostKnown(true);
    expect(other.last).toEqual({ party: "p:1", follow: true });
  });
});

/** PlayDrop lets a page be in one shared world at a time, so the one we come from is left before the next gate has answered. */
describe("from one shared world to another", () => {
  const WHYS: readonly Refusal[] = ["world_not_found", "world_locked", "kicked", "room_full", "storage_full", "storage_down", "bad_request", "version_mismatch", "unreachable", "world_removed", "old_land", "world_busy", "too_many_worlds"];
  const ready = (leader: number, launch: number, revision: number, roomId = "r1"): SdkParty => ({ ...party(leader, launch, revision), launch: { status: "ready", revision: launch, roomId } });
  it("leads back into the first whatever keeps the second shut, or to another try", async () => {
    for (const why of WHYS) {
      const h = await new House().inRoom(A); h.course.link({ kind: "room", room: B }); await settle();
      await h.answer(true); expect([h.at, h.room, h.last], why).toEqual(["knocking", null, { code: B }]);
      await h.refuse(why); expect([h.at, h.asking?.q], why).toMatchObject(["title", { kind: "refused", why, inside: false }]);
      const { offer } = h.asking!.q as { offer: string };
      if (offer === "again") { await h.answer(true); expect(h.last, why).toEqual({ code: B }); await h.refuse(why); }
      await h.answer(offer === "ok");
      expect([h.at, h.last], why).toEqual(["knocking", { code: A, back: true }]);
      await h.letIn(); expect([h.at, h.room, h.asking, h.log.includes("reload")], why).toEqual(["shared", A, null, false]);
    }
  });
  it("ends on the title when the first is shut as well, with words for somebody who was inside", async () => {
    const h = await new House().inRoom(A); h.course.enter({ code: B }); await h.refuse("kicked"); await h.answer(true);
    await h.refuse("world_not_found");
    expect([h.at, h.asking?.q]).toMatchObject(["title", { why: "world_not_found", inside: true, offer: "again" }]);
    await h.answer(false); await settle();
    expect([h.at, h.asking, h.gates.length]).toEqual(["title", null, 3]);
    // Trying again from there goes on trying the first.
    const g = await new House().inRoom(A); g.course.enter({ code: B }); await g.refuse("kicked"); await g.answer(true); await g.refuse("unreachable"); await g.answer(true);
    expect(g.last).toEqual({ code: A, back: true }); await g.letIn(); expect([g.at, g.room]).toEqual(["shared", A]);
  });
  it("can be called off at every step", async () => {
    const h = await new House().inRoom(A); h.course.enter({ code: B }); await settle(); h.course.giveUp(); await settle();
    expect([h.at, h.last]).toEqual(["knocking", { code: A, back: true }]);
    h.course.giveUp(); await settle(); expect([h.at, h.asking, h.gates.length]).toEqual(["title", null, 3]);
    // What is pressed on the title counts for more than the way back.
    h.course.look(); expect(h.at).toBe("title");
    const g = await new House().inRoom(A); g.course.enter({ code: B }); await settle(); g.course.giveUp(); await g.letIn();
    expect([g.at, g.room]).toEqual(["shared", A]); g.course.leave(); expect(g.at).toBe("title"); await g.inSolo();
  });
  it("does not go back into a world that has ended for this player", async () => {
    const h = await new House().inRoom(A); await h.party(party(2, 1, 1)); expect([h.at, h.room]).toEqual(["knocking", A]);
    h.room = null; h.course.ended("kicked", A); await h.party(ready(2, 1, 2)); await h.refuse("room_full"); await h.answer(false); await settle();
    expect([h.at, h.asking, h.gates.length]).toEqual(["title", null, 2]);
    // Let in and out again by the second one: that visit had begun, so its end leads to the title like any other.
    const g = await new House().inRoom(A); g.course.enter({ code: B }); await settle(); await g.letInAndOut("world_removed", B); await g.answer(true); await settle();
    expect([g.at, g.asking, g.gates.length]).toEqual(["title", null, 2]);
  });
  it("brings a friend back when the party is called off or its leader goes, at whatever moment", async () => {
    // Nothing has been left before the party has its room.
    const early = await new House().inRoom(A); await early.party(party(2, 1, 1)); await early.party(party(2, null, 2));
    expect([early.at, early.room, early.gates.length, early.told]).toEqual(["shared", A, 2, ["partyOver"]]);
    const late = await new House().inRoom(A); await late.party(ready(2, 1, 1)); expect(late.room).toBeNull(); await late.party(party(2, null, 2)); await settle();
    expect([late.at, late.last, late.told]).toEqual(["knocking", { code: A, back: true }, ["partyOver"]]);
    await late.letIn(); expect([late.at, late.room]).toEqual(["shared", A]);
    const gone = await new House().inRoom(A); await gone.party({ ...party(2, 1, 1, 1, 2, 3), launch: { status: "ready", revision: 1 } }); await gone.party(party(2, 1, 2, 1, 3)); await settle();
    expect([gone.at, gone.last, gone.told]).toEqual(["knocking", { code: A, back: true }, ["leaderGone"]]);
  });
  it("can gather where we stand after taking the lead, without sharing a world we left", async () => {
    const here = await new House().inRoom(A); await here.party(party(2, 1, 1)); await here.party(party(1, 1, 2)); await settle();
    expect([here.at, here.room, here.gates.length]).toEqual(["shared", A, 2]);
    const h = await new House().inRoom(A); await h.party({ ...party(2, 1, 1), launch: { status: "ready", revision: 1 } }); await h.party(party(1, 1, 2)); await settle();
    expect(h.last?.code).toBeUndefined();
    expect([h.at, h.last]).toMatchObject(["knocking", { party: "p:1", fresh: { mode: "journey" } }]);
    await h.letIn(); expect([h.at, h.asking]).toEqual(["shared", null]);
  });
  it("goes to a party that starts while the way back is open, and knows the way after that as well", async () => {
    const h = await new House().inRoom(A); h.course.enter({ code: B }); await h.refuse("room_full"); await h.party(ready(2, 1, 1));
    expect([h.at, h.last]).toEqual(["knocking", { party: "p:1", follow: true }]);
    await h.refuse("room_full"); await h.answer(false); expect(h.last).toEqual({ code: A, back: true });
    // That start has been answered. The way back does not lead to it once more.
    await h.refuse("world_not_found"); await h.answer(false); await settle(); expect([h.at, h.gates.length]).toEqual(["title", 4]);
  });
  it("forgets a refused party’s gate once entry to another world has succeeded", async () => {
    const h = new House();
    await h.party(ready(2, 1, 1)); await h.refuse("kicked"); await h.answer(false);
    h.course.enter({ code: A }); await settle(); await h.letIn(A); h.course.enter({ code: B }); await settle();
    await h.refuse("kicked");
    expect(h.asking?.q).toMatchObject({ kind: "refused", why: "kicked" });
  });
  it("does not hear about the world we came from what the party's world says about itself", async () => {
    quiet();
    // PlayDrop leads us to the party again, whatever we ask for, and a line that broke in between changes nothing about that.
    const h = await new House().inRoom(A); await h.party(ready(2, 1, 1)); await h.refuse("world_locked"); await h.answer(true); await h.refuse("unreachable"); await h.answer(false);
    expect(h.last).toEqual({ code: A, back: true }); await h.refuse("world_locked"); expect([h.at, h.asking, h.told]).toEqual(["title", null, ["withParty"]]);
    await h.party(party(2, null, 2)); expect(h.last).toEqual({ code: A, back: true }); await h.letIn(); expect([h.at, h.room]).toEqual(["shared", A]);
    // Once we have been let in there, another locked world is just that.
    const g = new House(); await g.party(ready(2, 1, 1)); await g.refuse("world_locked"); await g.answer(true); await g.letIn(); g.course.leave(); g.course.enter({ code: B }); await settle(); await g.refuse("world_locked");
    expect([g.asking?.q, g.told]).toMatchObject([{ kind: "refused", why: "world_locked" }, []]);
    vi.restoreAllMocks();
  });
  it("is not undone by somebody else who signs in", async () => {
    quiet();
    const h = await new House().inRoom(A); h.course.enter({ code: B }); await settle(); await h.signIn(2); h.course.switched(); await settle();
    expect([h.at, h.gates.length, h.asking]).toEqual(["title", 2, null]);
    // The card about the shut gate is still open: the way back behind it belongs to the player before.
    const c = await new House().inRoom(A); c.course.enter({ code: B }); await c.refuse("room_full"); await c.signIn(2); await c.answer(false); expect([c.at, c.gates.length]).toEqual(["title", 2]);
    const g = await new House().inRoom(A); g.course.enter({ code: B }); await settle(); g.me = null; await g.refuse("signed_out"); g.course.who(); await settle();
    expect([g.at, g.told]).toEqual(["title", ["signIn"]]); await g.signIn(1); expect(g.last).toEqual({ code: B });
    vi.restoreAllMocks();
  });
  it("ends in a sensible place when the page is loaded again on the way", async () => {
    const reload = async (from: House, ticket: string | null, news: SdkParty | null = null, later = 0) => { const p = new House({ door: null }); p.clock = from.clock + later; p.course.restore(from.kept, ticket); if (news) p.course.party(news); p.course.hostKnown(true); await settle(); return p; };
    // At the closed gate: A has been left and B has not answered.
    const h = await new House().inRoom(A); h.course.enter({ code: B }); await settle();
    expect((await reload(h, null)).last).toEqual({ code: A, back: true });
    expect((await reload(h, null, null, GATE_WAITS)).at).toBe("title");
    // B had let us in already, and its ticket is newer than what we remember of A.
    expect((await reload(h, B)).last).toEqual({ code: B, back: true });
    // Under the card, and on the way back.
    await h.refuse("room_full"); expect((await reload(h, null)).last).toEqual({ code: A, back: true });
    await h.answer(false); expect((await reload(h, null)).last).toEqual({ code: A, back: true });
    await h.letIn(); expect(Object.keys(JSON.parse(h.kept!) as object)).toEqual(["known"]); expect((await reload(h, null)).at).toBe("title");
    // On the way to a party: before its gate has opened the start still counts as new, afterwards it does not.
    const f = await new House().inRoom(A); await f.party(ready(2, 1, 1));
    expect((await reload(f, null, ready(2, 1, 1))).last).toEqual({ party: "p:1", follow: true });
    const inside = await reload(f, partyCode("p:1"), ready(2, 1, 1)); expect(inside.last).toEqual({ code: partyCode("p:1"), back: true });
    await inside.letIn(); expect([inside.at, inside.gates.length]).toEqual(["shared", 1]);
    // While A was still held, its own ticket is the one that counts.
    const held = await new House().inRoom(A); await held.party(party(2, 1, 1)); expect((await reload(held, A, party(2, 1, 1))).last).toEqual({ party: "p:1", follow: true });
    // A leader who stayed is still in the party's world.
    const lead = await new House().inRoom(A); await lead.party(party(1, 1, 1)); const back = await reload(lead, A, ready(1, 1, 2));
    expect(back.last).toEqual({ code: A, back: true }); await back.letIn(); expect([back.at, back.gates.length]).toEqual(["shared", 1]);
  });
});

describe("whatever happens in whatever order", () => {
  it("nobody is ever stuck, and nothing is left in the pocket", async () => {
    quiet();
    let seed = 1; const roll = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
    for (let game = 0; game < 400; game++) {
      const h = new House({ door: null, me: roll(2) ? 1 : null }); let revision = 1, launch = 0, links = 0;
      const events: (() => unknown)[] = [
        () => h.course.open(`w${roll(3)}`), () => h.course.enter({ code: roll(2) ? A : B }), () => h.course.leave(), () => h.course.giveUp(), () => h.course.hostKnown(true),
        () => h.party(party(1 + roll(2), roll(2) ? ++launch : launch || null, ++revision)), () => h.party(party(1, launch || null, Math.max(1, revision - roll(3)))), () => h.party(null),
        () => h.party({ ...party(1 + roll(2), launch || null, ++revision), ...(launch ? { launch: { status: "ready", revision: launch, roomId: roll(2) ? "somewhere" : "elsewhere" } } : {}) }),
        () => h.course.link(roll(2) ? { kind: "room", room: roll(2) ? A : B } : { kind: "world", seed: ++links, mode: "journey" }), () => h.signIn(roll(3) ? 1 + roll(2) : null), () => h.course.switched(), () => h.course.outdated("w1"),
        () => { if (h.room) { const code = h.room; h.room = null; h.course.ended("unreachable", code); } },
      ];
      const on = async () => {
        const now = h as unknown as { load: unknown; gate: unknown };
        await h.time(); if (h.asking) await h.answer(!!roll(2)); else if (now.load) await (roll(4) ? h.loaded() : h.unreadable()); else if (now.gate) await (roll(3) ? h.letIn() : h.refuse((["room_full", "signed_out", "world_not_found"] as const)[roll(3)]));
      };
      for (let i = 0; i < 40; i++) { if (roll(3)) await events[roll(events.length)](); else await on(); await settle(); }
      h.course.hostKnown(true);
      for (let i = 0; i < 60 && (h.asking || !h.course.resting); i++) await on();
      await settle();
      expect(h.course.resting, `game ${game} rests at ${h.at}`).toBe(true);
      expect(h.asking, `game ${game}`).toBeNull();
      const p = h.course as unknown as { invite: string | null; back: string | null; wanted: { signIn: boolean } | null; launch(): unknown };
      expect([p.invite, p.back, p.launch(), p.wanted?.signIn ?? true], `game ${game}`).toEqual([null, null, null, true]);
      if (h.at === "solo") expect(h.solo).not.toBeNull();
      if (h.at === "shared") expect(h.room).not.toBeNull();
    }
    vi.restoreAllMocks();
  });
});
