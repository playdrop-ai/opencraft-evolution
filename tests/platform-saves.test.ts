/** Whole sessions against a pretend PlayDrop: saving, conflicts, signing in, running out of room, and losing the network. */
import { describe, expect, it, vi } from "vitest";
import { startPlatform } from "../src/platform";
import { browserPage } from "../src/platform/page";
import { pass } from "../src/platform/testing/clock";
import { MockStorage } from "../src/platform/testing/mock-page";
import { MockCloud, MockPlaydrop } from "../src/platform/testing/mock-playdrop";
import type { SaveDoc } from "../src/platform/cloud/doc";
import { NO_INPUT, Sim } from "../src/sim";
import { GENERATOR_VERSION, World } from "../src/world";
import { Game, HOUR, alone, blocksOf, device, fakeTime, fresh, names, spaced } from "./platform-kit";

fakeTime();

describe("reloading after a failed graphics download", () => {
  it.each([true, false])("waits for a slow cloud write only without a current device copy (storage available: %s)", async (space) => {
    const storage = new MockStorage(), cloud = new MockCloud();
    const d = device({ cloud, userId: 1, latency: 5000 }, storage);
    await pass(vi, 12_000);
    if (!space) storage.room = 0;
    const game = fresh(d.p);
    game.build(1, 2, 3, 5);
    let safe = false;
    void d.saves.beforeReload().then(() => { safe = true; });
    await pass(vi, 2000);
    expect(safe).toBe(space);
    if (space) {
      const again = device({ userId: 1, cloud }, storage);
      await pass(vi, 0);
      expect(await blocksOf(again.p, game.open.id)).toEqual(["1,2,3,5"]);
    }
    await pass(vi, 15_000);
    expect(safe).toBe(true);
    expect(cloud.peek<SaveDoc>("user1")?.worlds[game.open.id]).toBeDefined();
  });
});

describe("on this device only", () => {
  it("brings the world back after the page closes, even in the same second", async () => {
    const storage = new MockStorage(), a = alone(storage);
    await a.p.settled;
    const g = fresh(a.p);
    g.build(0, 0, 9, 3);
    a.page.leave();
    const b = alone(storage);
    await b.p.settled;
    expect(names(b.p)).toEqual(["Home"]);
    const open = await b.saves.load(g.open.id);
    expect(open).toMatchObject({ seed: 5, day: 1, damaged: [], state: { by: "maker", ticks: 10 } });
    expect(await blocksOf(b.p, g.open.id)).toEqual(["0,0,9,3"]);
  });
  it("asks the game for its state at most every 10 seconds", async () => {
    const a = alone(new MockStorage());
    await a.p.settled;
    const g = fresh(a.p);
    for (let i = 0; i < 240; i++) { g.build(0, 0, i, 1); await pass(vi, 250); }
    expect(g.reads).toBeLessThanOrEqual(7);
  });
  it("keeps the worlds of two open tabs", async () => {
    const storage = new MockStorage(), a = alone(storage), b = alone(storage);
    await a.p.settled; await b.p.settled;
    fresh(a.p, "Left").build(0, 0, 1, 1); fresh(b.p, "Right").build(0, 0, 1, 1);
    await pass(vi, 30_000); a.page.show(false); b.page.show(false); a.page.leave(); b.page.leave();
    const c = alone(storage);
    await c.p.settled;
    expect(names(c.p)).toEqual(["Left", "Right"]);
  });
  it("holds up to eight worlds and says when that is the end", async () => {
    const a = alone(new MockStorage());
    await a.p.settled;
    for (let i = 0; i < 8; i++) a.saves.create({ seed: i, gen: GENERATOR_VERSION, mode: "workshop" });
    expect(names(a.p)[7]).toBe("The Shelf 8");
    expect(a.saves.canCreate).toBe(false);
    expect(() => a.saves.create({ seed: 9, gen: GENERATOR_VERSION, mode: "journey" })).toThrow("too_many_worlds");
    a.saves.remove(a.saves.worlds()[0].id);
    expect(a.saves.canCreate).toBe(true);
  });
});

describe("in the cloud", () => {
  it("keeps all eight earlier worlds while a player fills eight current slots, even on a second device", async () => {
    const a = device({ userId: 37 });
    await pass(vi, 0);
    const old = Array.from({ length: 8 }, (_, i) => a.saves.create({
      name: `Archive ${i}`, seed: i, gen: GENERATOR_VERSION - 1, mode: "workshop",
    }));
    new Game(old[0], a.p).build(0, 0, 77, 3);
    const close = a.saves.close();
    await pass(vi, 20_000);
    await close;
    old[0] = await a.saves.load(old[0].id);
    expect(a.saves.canCreateFor(GENERATOR_VERSION - 1)).toBe(false);
    expect(a.saves.canCreate).toBe(true);
    for (let i = 0; i < 8; i++) a.saves.create({ name: `Current ${i}`, seed: i, gen: GENERATOR_VERSION, mode: "journey" });
    expect(a.saves.canCreate).toBe(false);
    const sync = a.saves.flush();
    await pass(vi, 20_000);
    await sync;
    const b = device({ cloud: a.sdk.cloud, userId: 37 });
    await pass(vi, 0);
    expect(b.saves.worlds()).toHaveLength(16);
    expect(await blocksOf(b.p, old[0].id)).toEqual(["0,0,77,3"]);
    for (const w of old) expect((await b.saves.load(w.id)).record).toEqual(w.record);
    expect(b.saves.canCreate).toBe(false);
    b.saves.remove(old[0].id);
    expect(b.saves.canCreate).toBe(false);
    b.saves.remove(b.saves.worlds().find((w) => w.gen === GENERATOR_VERSION)!.id);
    expect(b.saves.canCreate).toBe(true);
  });

  it("writes at most every 10 seconds and says saved only when it is", async () => {
    const d = device({ latency: 700 }), states: string[] = [];
    await pass(vi, 1000);
    const g = fresh(d.p);
    d.saves.onStatus.on((s) => { if (states.at(-1) !== s.state) states.push(s.state); });
    for (let i = 0; i < 200; i++) { g.build(0, 0, i, 1); await pass(vi, 250); }
    expect(d.sdk.cloud.writes.length).toBeGreaterThanOrEqual(4);
    expect(d.sdk.cloud.writes.length).toBeLessThanOrEqual(6);
    spaced(d.sdk.cloud);
    await pass(vi, 25_000);
    expect(d.saves.status).toMatchObject({ state: "saved", held: [] });
    expect(states).toContain("saving");
    const n = d.sdk.cloud.writes.length;
    await pass(vi, 120_000, 1000);
    expect(d.sdk.cloud.writes.length).toBe(n);                           // an idle game writes nothing
    const other = device({ cloud: d.sdk.cloud });
    await pass(vi, 0);
    expect(await blocksOf(other.p, g.open.id)).toHaveLength(200);
  });
  it("puts what the last seconds held into the cloud at the next visit", async () => {
    const storage = new MockStorage(), d = device({ userId: 4 }, storage);
    await pass(vi, 0);
    const g = fresh(d.p);
    g.build(0, 0, 1, 1);
    await pass(vi, 15_000);
    g.build(0, 0, 2, 2);
    d.page.leave();                                                      // closed long before the next write was due
    d.sdk.setPhase("preview");
    const e = device({ userId: 4, cloud: d.sdk.cloud }, storage);
    await pass(vi, 0);
    expect(await blocksOf(e.p, g.open.id)).toEqual(["0,0,1,1", "0,0,2,2"]);
    await pass(vi, 12_000);
    expect(e.saves.status.state).toBe("saved");
    expect([...storage.map.keys()].filter((k) => k === "oce.saves.a4")).toEqual([]);   // no private copy left behind
  });
  it.each(["a pause", "a hidden page", "a page that goes away"])("saves the last change on %s, without a hook of its own on the page", async (how) => {
    const storage = new MockStorage(), sdk = new MockPlaydrop({ userId: 4 }), doc = Object.assign(new EventTarget(), { hidden: false, documentElement: { style: { setProperty: () => undefined } } });
    const w = Object.assign(new EventTarget(), { document: doc, navigator: { language: "en" }, location: { search: "?playdrop_channel=test", hash: "", origin: "https://example.test", pathname: "/" }, localStorage: storage, playdrop: sdk });
    const p = startPlatform({ page: browserPage(w as unknown as Window & typeof globalThis) });
    await pass(vi, 1000);
    const g = fresh(p); g.build(0, 0, 1, 1);
    await pass(vi, 15_000);
    g.build(0, 0, 2, 2);
    if (how === "a pause") sdk.pause(); else if (how === "a hidden page") { doc.hidden = true; doc.dispatchEvent(new Event("visibilitychange")); } else w.dispatchEvent(new Event("pagehide"));
    const now = new MockStorage(); for (const [k, v] of storage.map) now.setItem(k, v);   // the device as it is in this very moment
    const next = device({ userId: 4, cloud: sdk.cloud }, now);
    await pass(vi, 0);
    expect(await blocksOf(next.p, g.open.id)).toEqual(["0,0,1,1", "0,0,2,2"]);
    await pass(vi, 11_000);
    const far = device({ userId: 4, cloud: sdk.cloud });                                 // and the cloud, if the page lives on
    await pass(vi, 0);
    expect(await blocksOf(far.p, g.open.id)).toEqual(["0,0,1,1", "0,0,2,2"]);
    expect(Object.keys(w).filter((k) => /playdrop/i.test(k))).toEqual(["playdrop"]);
  });
  it("saves on a pause, and never outside the play phase", async () => {
    const d = device({ phase: "preview" });
    await pass(vi, 0);
    fresh(d.p).build(0, 0, 1, 1);
    d.sdk.pause();
    await pass(vi, 60_000);
    expect(d.sdk.cloud.writes).toEqual([]);
    d.sdk.setPhase("play"); d.sdk.pause();
    await pass(vi, 11_000);
    expect(d.sdk.cloud.writes).toHaveLength(1);
  });
  it("keeps the last steps on this device when the host leaves the play phase, and writes nothing to the cloud after that", async () => {
    const cloud = new MockCloud(), a = device({ cloud, userId: 1 }); await pass(vi, 1000);
    const g = fresh(a.p); g.build(0, 0, 1, 5); await pass(vi, 30_000);
    g.build(0, 0, 2, 5); await pass(vi, 1500); g.build(0, 0, 3, 5);
    const n = cloud.writes.length; a.sdk.setPhase("preview"); a.page.leave(); await pass(vi, 20_000);
    expect(cloud.writes.length).toBe(n);
    const b = device({ cloud, userId: 1 }, a.storage!); await pass(vi, 1000);
    expect(await blocksOf(b.p, g.open.id)).toHaveLength(3);
  });
  it("deletes a world everywhere", async () => {
    const d = device({ userId: 1 });
    await pass(vi, 0);
    const g = fresh(d.p);
    g.build(0, 0, 1, 1);
    void d.saves.close(); await pass(vi, 11_000);
    const e = device({ userId: 1, cloud: d.sdk.cloud });
    await pass(vi, 0);
    expect(names(e.p)).toEqual(["Home"]);
    d.saves.remove(g.open.id);
    await pass(vi, 12_000);
    e.saves.setPref("volume", 3);                                        // makes the other device save, and so read again
    await pass(vi, 30_000);
    expect(names(e.p)).toEqual([]);
    expect(d.sdk.cloud.peek<SaveDoc>("user1")).toMatchObject({ worlds: {}, prefs: { volume: 3 } });
  });
});

describe("two devices at once", () => {
  it("joins what both built and asks the running game to load it", async () => {
    const cloud = new MockCloud(), a = device({ userId: 9, cloud });
    await pass(vi, 0);
    const ga = fresh(a.p);
    ga.build(0, 0, 1, 1);
    await pass(vi, 11_000);
    const b = device({ userId: 9, cloud });
    await pass(vi, 0);
    const gb = new Game(await b.saves.load(ga.open.id), b.p, "tablet");
    ga.build(0, 0, 2, 2);
    await pass(vi, 15_000);
    gb.build(8, 8, 3, 3); gb.build(0, 0, 4, 4); gb.ticks += 5000;
    await pass(vi, 30_000);
    const all = ["0,0,1,1", "0,0,2,2", "0,0,4,4", "8,8,3,3"];
    expect(await blocksOf(b.p, ga.open.id)).toEqual(all);
    expect(b.news.at(-1)).toMatchObject({ why: "conflict", joined: [ga.open.id], reload: ga.open.id });
    spaced({ writes: cloud.writes.filter((w) => w.ok) } as MockCloud);
    // The game answers by loading the world again, and goes on from there.
    const again = new Game(await b.saves.load(ga.open.id), b.p, "tablet");
    expect(again.blocks.size).toBe(4);
    again.build(0, 0, 5, 5);
    await pass(vi, 12_000);
    expect(b.saves.status.state).toBe("saved");
    // The first device learns of it with its own next save.
    ga.build(0, 0, 6, 6);
    await pass(vi, 30_000);
    expect(await blocksOf(a.p, ga.open.id)).toEqual([...all, "0,0,5,5", "0,0,6,6"].sort());
    const c = device({ userId: 9, cloud });
    await pass(vi, 0);
    expect(await blocksOf(c.p, ga.open.id)).toHaveLength(6);
    expect((await c.saves.load(ga.open.id)).state).toMatchObject({ by: "tablet" });   // the longer history leads
  });
  it("does not lose blocks when the game goes on without loading again", async () => {
    const cloud = new MockCloud(), a = device({ userId: 9, cloud });
    await pass(vi, 0);
    const ga = fresh(a.p); ga.build(0, 0, 1, 1);
    await pass(vi, 11_000);
    const b = device({ userId: 9, cloud });
    await pass(vi, 0);
    const gb = new Game(await b.saves.load(ga.open.id), b.p);
    for (let i = 0; i < 6; i++) { ga.build(0, 0, 100 + i, 1); gb.build(4, 4, 200 + i, 2); await pass(vi, 13_000); }
    await pass(vi, 60_000);
    a.saves.touch(); b.saves.touch(); ga.ticks++; gb.ticks++;
    await pass(vi, 60_000);
    const c = device({ userId: 9, cloud });
    await pass(vi, 0);
    expect(await blocksOf(c.p, ga.open.id)).toHaveLength(13);
  });
});

describe("news of a world while its land is still being built", () => {
  /** A phone with steps the cloud never got, and a computer that has gone on with the same world since. */
  async function behind() {
    const cloud = new MockCloud(), phone = device({ cloud, userId: 1 });
    await pass(vi, 1000);
    const g = fresh(phone.p); g.build(0, 0, 1, 5);
    await pass(vi, 30_000);
    cloud.offline = true; g.build(0, 0, 2, 5); phone.page.leave(); phone.saves.setPlaying(false); phone.sdk.retire();
    await pass(vi, 1000);
    cloud.offline = false;
    const pc = device({ cloud, userId: 1 });
    await pass(vi, 1000);
    const there = new Game(await pc.saves.load(g.open.id), pc.p, "pc");
    for (let i = 10; i < 60; i++) there.build(0, 0, i, 6);
    await pass(vi, 30_000);
    // Back on the phone, and the line is bad again.
    cloud.offline = true;
    const back = device({ cloud, userId: 1 }, phone.storage!);
    await pass(vi, 2500);
    return { id: g.open.id, cloud, back, there, line: async () => { cloud.offline = false; back.page.online(); await pass(vi, 500); } };
  }
  it("is told as soon as the world runs, when it came between loading and playing", async () => {
    const { id, back, line } = await behind(), opened = await back.saves.load(id);
    await line();
    expect(back.news.map((n) => n.reload), "nobody plays yet, so there is nobody to tell").toEqual(back.news.map(() => null));
    const g = new Game(opened, back.p, "phone");
    expect(back.news.at(-1)).toMatchObject({ why: "conflict", reload: id });
    // The game answers by loading it again, and goes on with what the computer had.
    const again = new Game(await back.saves.load(id), back.p, "phone");
    expect(again.pack).toMatchObject({ by: "pc" }); expect(again.blocks.size).toBe(52); expect(g.blocks.size).toBe(2);
    const n = back.news.length;
    again.build(0, 0, 100, 7); await pass(vi, 30_000);
    expect(back.news.slice(n).filter((x) => x.reload), "and that is the end of it").toEqual([]);
    expect((await back.saves.load(id)).state).toMatchObject({ by: "phone" });
  });
  it("is told as well when it comes while the world is being loaded for older news", async () => {
    const { id, back, there, line } = await behind();
    // The app hears the news only for the world that runs, and while one is being loaded none does.
    let running: string | null = null; const heard: string[] = [];
    back.saves.onWorlds.on(({ reload }) => { if (reload && reload === running) heard.push(reload); });
    const play = async (between?: () => Promise<void>) => { running = null; const w = await back.saves.load(id); await between?.(); running = id; return new Game(w, back.p, "phone"); };
    const first = await play(); await line();
    expect(heard, "the older news").toEqual([id]);
    for (let i = 60; i < 70; i++) there.build(0, 0, i, 6);
    await pass(vi, 15_000);
    first.build(3, 3, 1, 1);
    // What the first look at the world came to is on its way to the cloud, meets the computer's newer save there and joins it.
    const again = await play(async () => { await pass(vi, 15_000); });
    expect(again.blocks.size).toBe(53); expect(heard).toEqual([id, id]);
    const last = await play();
    expect(last.blocks.size).toBe(63); expect(heard).toHaveLength(2);
  });
  it("says nothing when nothing came", async () => {
    const d = device({}); await pass(vi, 0);
    const g = fresh(d.p); g.build(0, 0, 1, 1); await pass(vi, 12_000);
    const n = d.news.length; new Game(await d.saves.load(g.open.id), d.p);
    expect(d.news.slice(n)).toEqual([]);
  });
});

describe("signing in", () => {
  it("brings a guest's running world into an account that has its own, in the middle of play", async () => {
    const cloud = new MockCloud(), old = device({ userId: 2, cloud });
    await pass(vi, 0);
    fresh(old.p, "Home", 111).build(1, 1, 1, 1);
    await pass(vi, 11_000);
    const d = device({ cloud, latency: 400 });
    await pass(vi, 1000);
    const g = fresh(d.p, "Home", 222);
    g.build(0, 0, 1, 1);
    await pass(vi, 11_000);
    expect(await d.p.signIn("save")).toBe(true);
    expect(d.sdk.calls.find((c) => c.name === "prompt")!.detail).toBe("save");
    d.sdk.setPlayer(2);
    g.build(0, 0, 2, 2);                                                 // play does not stop while the save is read
    await pass(vi, 30_000);
    expect(d.p.host.who).toMatchObject({ signedIn: true, userId: 2 });
    expect(d.p.saves.worlds().map((w) => [w.name, w.seed]).sort()).toEqual([["Home 2", 222], ["Home", 111]]);
    expect(d.news.some((n) => n.why === "signed-in" && n.added.length === 1)).toBe(true);
    const saved = cloud.peek<SaveDoc>("user2")!;
    expect(Object.values(saved.worlds).map((w) => w.seed).sort()).toEqual([111, 222]);
    expect(await blocksOf(d.p, g.open.id)).toEqual(["0,0,1,1", "0,0,2,2"]);
    spaced({ writes: cloud.writes.filter((w) => w.owner === "user2") } as MockCloud);
  });
  it("does the same when signing in loads the page again", async () => {
    const cloud = new MockCloud(), storage = new MockStorage();
    cloud.put("user2", { saveVersion: 1, worlds: {}, prefs: { volume: 4 } });
    const d = device({ cloud }, storage);
    await pass(vi, 0);
    const g = fresh(d.p, "Guest camp");
    g.build(0, 0, 1, 1); d.saves.setPref("volume", 9);
    d.page.leave(); d.sdk.setPhase("preview");
    const e = device({ cloud, userId: 2 }, storage);
    await pass(vi, 12_000);
    expect(names(e.p)).toEqual(["Guest camp"]);
    expect(e.saves.pref("volume")).toBe(4);                              // the account's own settings win
    expect(e.news.some((n) => n.why === "signed-in" && n.added.includes(g.open.id))).toBe(true);
    expect(Object.keys(cloud.peek<SaveDoc>("user2")!.worlds)).toEqual([g.open.id]);
    expect(storage.getItem("oce.saves.guest")).toBeNull();               // and it is not handed out twice
  });
  it("asks before it takes the worlds an earlier guest left on this device", async () => {
    const cloud = new MockCloud(), storage = new MockStorage(), d = device({ cloud }, storage);
    await pass(vi, 0);
    fresh(d.p, "Somebody's").build(0, 0, 1, 1);
    d.page.leave();
    d.sdk.setPhase("preview");
    vi.setSystemTime(Date.now() + 48 * HOUR);
    const e = device({ cloud, userId: 2 }, storage);
    await pass(vi, 0);
    expect(names(e.p)).toEqual([]);
    expect(e.saves.strays().map((w) => w.name)).toEqual(["Somebody's"]);
    expect(storage.getItem("oce.saves.guest")).not.toBeNull();
    e.saves.adoptStrays();
    expect(names(e.p)).toEqual(["Somebody's"]);
    expect(e.saves.strays()).toEqual([]);
    expect(storage.getItem("oce.saves.guest")).toBeNull();
  });
  it("sets old guest worlds aside when a late host turns out to have an account", async () => {
    const cloud = new MockCloud(), storage = new MockStorage(), d = device({ cloud }, storage);
    await pass(vi, 0);
    fresh(d.p, "Old").build(0, 0, 1, 1);
    d.page.leave(); d.sdk.setPhase("preview");
    vi.setSystemTime(Date.now() + 48 * HOUR);
    const e = device({ cloud, userId: 2, initDelay: 14_000 }, storage);
    await pass(vi, 10_500);
    expect(names(e.p)).toEqual(["Old"]);
    fresh(e.p, "Tonight").build(0, 0, 1, 1);
    await pass(vi, 20_000);
    expect(names(e.p)).toEqual(["Tonight"]);
    expect(e.saves.strays().map((w) => w.name)).toEqual(["Old"]);
    expect(Object.values(cloud.peek<SaveDoc>("user2")!.worlds).map((w) => w.name)).toEqual(["Tonight"]);
  });
  it("keeps the worlds of two accounts apart", async () => {
    const cloud = new MockCloud(), d = device({ cloud, userId: 1 });
    await pass(vi, 0);
    const g = fresh(d.p, "First");
    g.build(0, 0, 1, 1);
    await pass(vi, 11_000);
    g.build(0, 0, 2, 2);
    d.sdk.setPlayer(2);
    await pass(vi, 0);
    expect(names(d.p)).toEqual([]);
    expect(d.news.some((n) => n.why === "switched")).toBe(true);
    g.build(0, 0, 3, 3);                                                 // a game that has not reacted yet writes nowhere
    await pass(vi, 30_000);
    expect(Object.keys(cloud.peek<SaveDoc>("user2")?.worlds ?? {})).toEqual([]);
    d.sdk.setPlayer(1);
    await pass(vi, 12_000);
    expect(await blocksOf(d.p, g.open.id)).toEqual(["0,0,1,1", "0,0,2,2"]);   // the unsaved block waited on the device
  });
});

describe("when saving goes wrong", () => {
  it("never writes over a save it could not read", async () => {
    const cloud = new MockCloud();
    cloud.put("user3", { saveVersion: 1, worlds: {}, goals: { first_dawn: 1 } });
    cloud.offline = true;
    const d = device({ cloud, userId: 3 });
    await pass(vi, 1000);
    expect(d.saves.status.state).toBe("offline");
    fresh(d.p).build(0, 0, 1, 1);
    await pass(vi, 20_000);
    cloud.offline = false; d.page.online();
    await pass(vi, 30_000);
    expect(d.saves.status.state).toBe("saved");
    expect(cloud.peek<SaveDoc>("user3")).toMatchObject({ goals: { first_dawn: 1 } });
    expect(Object.keys(cloud.peek<SaveDoc>("user3")!.worlds)).toHaveLength(1);
  });
  it("tries less and less often while the network is away, and at once when it returns", async () => {
    const d = device();
    await pass(vi, 0);
    fresh(d.p).build(0, 0, 1, 1);
    d.sdk.cloud.offline = true;
    await pass(vi, 300_000, 1000);
    expect(d.saves.status.state).toBe("offline");
    expect(d.sdk.cloud.writes.length).toBeLessThanOrEqual(6);
    spaced(d.sdk.cloud);
    d.sdk.cloud.offline = false; d.page.online();
    await pass(vi, 10_500);
    expect(d.saves.status.state).toBe("saved");
  });
  it("waits as long as the host asks", async () => {
    const d = device();
    await pass(vi, 0);
    const started = Date.now();
    d.sdk.failNext("custom_save_rate_limited", 429, { retryAfterMs: 40_000 });
    fresh(d.p).build(0, 0, 1, 1);
    await pass(vi, 60_000);
    expect(d.sdk.cloud.writes).toHaveLength(1);
    expect(d.sdk.cloud.writes[0].at - started).toBeGreaterThanOrEqual(40_000);
  });
  it("does not hammer a session that has ended", async () => {
    const d = device({ userId: 6 });
    await pass(vi, 0);
    for (let i = 0; i < 5; i++) d.sdk.failNext("E_RUNTIME_AUTH_REQUIRED", 401);
    const g = fresh(d.p);
    for (let i = 0; i < 10; i++) { g.build(0, 0, i, 1); await pass(vi, 12_000, 1000); }
    expect(d.saves.status.state).toBe("offline");
    expect(d.sdk.cloud.writes).toHaveLength(0);
    d.sdk.setPlayer(6);                                                  // the host renewed it
    for (let i = 0; i < 5; i++) d.sdk.failNext("x"), await pass(vi, 0);
    expect(names(d.p)).toEqual(["Home"]);
  });
  it("stops below 1 MiB, saves the other worlds and says which one is held", async () => {
    const d = device({ userId: 1 });
    await pass(vi, 0);
    const small = fresh(d.p, "Small", 1);
    small.build(0, 0, 1, 1);
    void d.saves.close(); await pass(vi, 11_000);
    const huge = fresh(d.p, "Huge", 2);
    huge.fill(420_000);
    huge.build(0, 0, 1, 1);
    await pass(vi, 25_000);
    const card = d.saves.worlds().find((w) => w.name === "Huge")!;
    expect(d.saves.status).toMatchObject({ state: "full", held: [huge.open.id] });
    expect(card.held).toBe(true); expect(card.bytes).toBeGreaterThan(1_000_000);
    expect(Math.max(...d.sdk.cloud.writes.map((w) => w.bytes))).toBeLessThan(1_000_000);
    const again = new Game(await d.saves.load(small.open.id), d.p);
    again.build(0, 0, 2, 2);
    await pass(vi, 25_000);
    const saved = d.sdk.cloud.peek<SaveDoc>("user1")!;
    expect(Object.values(saved.worlds).map((w) => [w.name, w.ticks])).toEqual([["Small", 20]]);
    expect(d.storage!.getItem("oce.saves.a1")).toContain("Huge");        // the large one is safe on this device
    d.saves.remove(huge.open.id);
    await pass(vi, 12_000);
    expect(d.saves.status.state).toBe("saved");
  }, 30_000);
  it("stops when the server says full, and goes on when the save has shrunk", async () => {
    const d = device({ userId: 1 });
    await pass(vi, 0);
    const a = fresh(d.p, "A"), n = () => d.sdk.cloud.writes.length;
    a.build(0, 0, 1, 1);
    d.sdk.cloud.limit = 100;
    await pass(vi, 12_000);
    expect(d.saves.status.state).toBe("full"); expect(n()).toBe(1);
    a.build(0, 0, 2, 2);
    await pass(vi, 60_000);
    expect(n()).toBe(1);
    d.sdk.cloud.limit = 1_000_000;
    d.saves.remove(a.open.id);
    await pass(vi, 12_000);
    expect(d.saves.status.state).toBe("saved");
  });
  it("leaves the save of a newer game alone", async () => {
    const cloud = new MockCloud();
    cloud.put("user1", { saveVersion: 9, worlds: { x: { future: true } } });
    const d = device({ userId: 1, cloud });
    await pass(vi, 0);
    fresh(d.p).build(0, 0, 1, 1);
    await pass(vi, 30_000);
    expect(d.saves.status.state).toBe("newer");
    expect(cloud.writes).toEqual([]);
  });
  it("sets the damaged part of a world aside instead of saving over it", async () => {
    const cloud = new MockCloud(), a = device({ userId: 1, cloud });
    await pass(vi, 0);
    const g = fresh(a.p);
    g.build(0, 0, 1, 1); g.build(9, 9, 1, 1);
    await pass(vi, 11_000);
    const doc = cloud.peek<SaveDoc>("user1")!, w = doc.worlds[g.open.id];
    w.regions["4,4"] = "damaged!"; w.stamp = "x";
    cloud.put("user1", doc);
    const b = device({ userId: 1, cloud });
    await pass(vi, 0);
    const open = await b.saves.load(g.open.id);
    expect(open.damaged).toEqual(["4,4"]);
    new Game(open, b.p).build(0, 0, 2, 2);
    await pass(vi, 12_000);
    const after = cloud.peek<SaveDoc>("user1")!;
    expect(after.worlds[g.open.id]).toMatchObject({ ticks: w.ticks + 10, broken: { "4,4": "damaged!" } });
    expect(after.unread).toEqual({});
    const c = device({ userId: 1, cloud });
    await pass(vi, 0);
    expect(names(c.p)).toEqual(["Home"]);
    expect((await c.saves.load(g.open.id)).damaged).toEqual([]);         // told once, not at every start
  });
  it("goes on without storage and with storage that is full", async () => {
    for (const storage of [null, Object.assign(new MockStorage(), { room: 10 })]) {
      const d = device({}, storage);
      await pass(vi, 0);
      fresh(d.p).build(0, 0, 1, 1);
      await pass(vi, 12_000);
      expect(d.saves.status.state).toBe("saved");
    }
  });
  it("never says saved while the running world cannot be read, looks again at the normal pace, and is well again afterwards", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined), d = device(); await pass(vi, 0);
    const g = fresh(d.p); g.build(0, 0, 1, 1); await pass(vi, 12_000); expect(d.saves.status.state).toBe("saved");
    const draft = g.draft.bind(g); let looks = 0; g.draft = () => { looks++; throw new Error("boom"); };
    g.build(0, 0, 2, 1); await pass(vi, 60_000);
    expect(d.saves.status.state).toBe("none"); expect(looks).toBeGreaterThan(3); expect(looks).toBeLessThan(9); expect(said).toHaveBeenCalledTimes(1);
    d.page.leave(); expect(d.saves.status.state).toBe("none");
    g.draft = draft; await pass(vi, 30_000);
    expect(d.saves.status.state).toBe("saved"); expect(await blocksOf(d.p, g.open.id)).toHaveLength(2);
  });
  it("says it is only on this device when the host keeps nothing", async () => {
    const storage = new MockStorage(), d = device({ storage: "memory" }, storage);
    await pass(vi, 0);
    fresh(d.p).build(0, 0, 1, 1);
    await pass(vi, 12_000);
    expect(d.saves.status.state).toBe("device"); expect(d.sdk.cloud.writes).toEqual([]);
    const e = device({ storage: "memory" }, storage);
    await pass(vi, 0);
    expect(names(e.p)).toEqual(["Home"]);
  });
});

describe("with the real world and simulation", () => {
  it("restores a played world exactly", async () => {
    const d = device({ userId: 1 });
    await pass(vi, 0);
    const start = (seed: number) => { const w = new World(seed); w.load(0, 0, 3); return { w, sim: new Sim({ world: w, spawn: w.spawn, waylamps: w.waylamps }) }; };
    const a = start(42), open = d.saves.create({ name: "Real", seed: a.w.seed, gen: GENERATOR_VERSION, mode: "journey" });
    d.saves.play(open, () => ({ edits: a.w.exportEdits(), mode: a.sim.mode, day: a.sim.days + 1, ticks: a.sim.tick, state: a.sim.snapshot() }));
    for (let i = 0; i < 900; i++) { a.sim.step({ ...NO_INPUT, pitch: -1, primary: i % 200 < 180, yaw: Math.floor(i / 200) }); d.p.watch(a.sim.drain(), a.sim); }
    d.saves.touch();
    void d.saves.close(); await pass(vi, 11_000);
    const e = device({ userId: 1, cloud: d.sdk.cloud });
    await pass(vi, 0);
    const saved = await e.saves.load(open.id), b = start(saved.seed);
    if (saved.edits) b.w.importEdits(saved.edits);
    // Both have the same chunks around them: what lives in a chunk that only one of them holds would draw them apart.
    for (const w of [a.w, b.w]) w.load(a.sim.player.x, a.sim.player.z, 3);
    b.sim.restore(saved.state);
    for (let i = 0; i < 300; i++) { a.sim.step({ ...NO_INPUT, moveZ: 1 }); b.sim.step({ ...NO_INPUT, moveZ: 1 }); }
    expect(b.sim.hash()).toBe(a.sim.hash()); expect(b.w.hash()).toBe(a.w.hash());
    expect(saved.bytes).toBeLessThan(20_000);
  }, 30_000);
});
