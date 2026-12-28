/** Nobody loses a world without being told: odd copies on the device, damaged worlds, full storage, tabs, clocks, sessions. */
import { describe, expect, it, vi } from "vitest";
import { pass } from "../src/platform/testing/clock";
import { MockStorage } from "../src/platform/testing/mock-page";
import { MockCloud } from "../src/platform/testing/mock-playdrop";
import type { SaveDoc, SavedWorld } from "../src/platform/cloud/doc";
import { CHEST } from "../src/contract";
import { NO_INPUT, Sim, type SimSnapshot } from "../src/sim";
import { GENERATOR_VERSION, World } from "../src/world";
import { Game, alone, blocksOf, device, fakeTime, fresh, names, spaced } from "./platform-kit";

fakeTime();

const GUEST = "oce.saves.guest";
const world = (name: string, more: Partial<SavedWorld> = {}): SavedWorld => ({
  name, seed: 5, gen: GENERATOR_VERSION, mode: "journey", day: 3, ticks: 100, made: 1, at: 2, stamp: `old.${name}`, regions: {}, state: { t: 1 }, ...more,
});
const doc = (worlds: Record<string, unknown>, more: object = {}) => ({ saveVersion: 1, worlds, gone: {}, goals: {}, prefs: {}, asked: false, unread: {}, ...more });
const copy = (d: object) => JSON.stringify({ at: Date.now(), synced: {}, doc: d });
/** Everything on the device that belongs to the save, as one text. */
const onDevice = (s: MockStorage) => [...s.map].filter(([k]) => k.startsWith("oce.saves.")).map(([, v]) => v).join("\n");

describe("a copy on this device that this version cannot read", () => {
  it("is left alone, the player is told, and both sets of worlds meet again later", async () => {
    const storage = new MockStorage(), newer = copy(doc({ castle: world("My castle") }, { saveVersion: 2 }));
    storage.setItem(GUEST, newer);
    const a = alone(storage);
    await a.p.settled;
    expect(a.saves.status).toMatchObject({ state: "newer", unread: "newer" });
    fresh(a.p, "Tonight").build(0, 0, 1, 1);
    await pass(vi, 12_000);
    a.page.leave();
    expect(storage.getItem(GUEST)).toBe(newer);
    expect(a.saves.status.state).toBe("newer");
    const b = alone(storage);                                            // the same old version once more
    await b.p.settled;
    expect(names(b.p)).toEqual(["Tonight"]);
    b.page.leave();
    expect(storage.getItem(GUEST)).toBe(newer);
    storage.setItem(GUEST, newer.replace('"saveVersion":2', '"saveVersion":1'));   // the version that can read it is back
    const c = alone(storage);
    await c.p.settled;
    expect(names(c.p)).toEqual(["My castle", "Tonight"]);
    expect(c.saves.status).toMatchObject({ state: "device", unread: null });
    c.page.leave();
    expect([...storage.map.keys()].filter((k) => k.startsWith("oce.saves."))).toEqual([GUEST]);
    const d = alone(storage);
    await d.p.settled;
    expect(names(d.p)).toEqual(["My castle", "Tonight"]);
  });
  it("is also left alone when it is damaged", async () => {
    for (const text of ['{"at":1,"doc":{"worlds":{"w1":{"na', '{"doc":{"saveVersion":1,"worlds":{}}}', "7"]) {
      const storage = new MockStorage();
      storage.setItem(GUEST, text);
      const a = alone(storage);
      await a.p.settled;
      fresh(a.p, "Tonight").build(0, 0, 1, 1);
      a.page.leave();
      expect(storage.getItem(GUEST)).toBe(text);
      expect(a.saves.status).toMatchObject({ state: "newer", unread: "damaged" });
      const b = alone(storage);
      await b.p.settled;
      expect(names(b.p)).toEqual(["Tonight"]);
    }
  });
  it("survives a signed-in visit, whether the cloud is newer too or not", async () => {
    const newer = copy(doc({ castle: world("My castle") }, { saveVersion: 2 }));
    const both = new MockCloud(), one = new MockCloud(), s1 = new MockStorage(), s2 = new MockStorage();
    both.put("user7", doc({ castle: world("My castle") }, { saveVersion: 2 })); one.put("user7", doc({ camp: world("Camp") }));
    s1.setItem("oce.saves.a7", newer); s2.setItem("oce.saves.a7", newer);
    const a = device({ cloud: both, userId: 7 }, s1), b = device({ cloud: one, userId: 7 }, s2);
    await pass(vi, 0);
    fresh(a.p, "Tonight").build(0, 0, 1, 1); fresh(b.p, "Tonight").build(0, 0, 1, 1);
    await pass(vi, 30_000);
    a.page.leave(); b.page.leave();
    expect(both.writes).toEqual([]);
    expect(a.saves.status).toMatchObject({ state: "newer", unread: "newer" });
    expect(b.saves.status).toMatchObject({ state: "saved", unread: "newer" });   // the cloud is fine, the copy here still waits
    expect(Object.values(one.peek<SaveDoc>("user7")!.worlds).map((w) => w.name).sort()).toEqual(["Camp", "Tonight"]);
    for (const s of [s1, s2]) expect(s.getItem("oce.saves.a7")).toBe(newer);
    expect(onDevice(s1)).toContain("Tonight");                           // not in the cloud, so it has to be here
  });
  it("is not touched when a newer version of the game takes over in another tab", async () => {
    const storage = new MockStorage(), a = alone(storage);
    await a.p.settled;
    const g = fresh(a.p, "Old tab");
    g.build(0, 0, 1, 1);
    await pass(vi, 12_000);
    const theirs = copy(doc({ x: world("New tab") }, { saveVersion: 2 }));
    storage.setItem(GUEST, theirs);
    g.build(0, 0, 2, 2);
    a.page.leave();
    expect(storage.getItem(GUEST)).toBe(theirs);
    expect(onDevice(storage)).toContain("Old tab");
    expect(a.saves.status).toMatchObject({ state: "newer", unread: "newer" });
  });
});

describe("a damaged world", () => {
  /** Not world edits, whatever its length. */
  const junk = (kb: number) => "A".repeat(kb * 1024);
  it("keeps only the damaged part aside, so a large world still saves", async () => {
    const cloud = new MockCloud(), a = device({ cloud: new MockCloud(), userId: 7 });
    await pass(vi, 0);
    const made = fresh(a.p, "Big");
    made.fill(150_000); made.build(63, 0, 1, 1);
    await pass(vi, 12_000);
    const big = a.sdk.cloud.peek<SaveDoc>("user7")!.worlds[made.open.id], good = JSON.stringify(big).length;
    expect(good).toBeGreaterThan(600_000);
    cloud.put("user7", doc({ big: { ...big, stamp: "x", regions: { ...big.regions, "0,0": junk(4), "0,5": junk(5) } }, small: world("Small", { at: 1 }) }));
    const before = JSON.stringify(cloud.peek("user7")).length, d = device({ cloud, userId: 7 });
    await pass(vi, 0);
    const open = await d.saves.load("big");
    expect(open.damaged.sort()).toEqual(["0,0", "0,5"]);
    new Game(open, d.p).build(63, 0, 5, 1);
    await pass(vi, 12_000);
    expect(d.saves.status).toMatchObject({ state: "saved", held: [] });
    expect(cloud.peek<SaveDoc>("user7")!.worlds.big).toMatchObject({ ticks: 20, broken: { "0,0": junk(4), "0,5": junk(5) } });
    expect(JSON.stringify(cloud.peek("user7")).length).toBeLessThan(before + 2000);   // moved aside, not copied
    new Game(await d.saves.load("small"), d.p).build(0, 0, 1, 1);
    await pass(vi, 12_000);
    expect(cloud.peek<SaveDoc>("user7")!.worlds.small.ticks).toBe(110);
    d.saves.remove("big");
    await pass(vi, 12_000);
    expect(JSON.stringify(cloud.peek("user7")).length).toBeLessThan(3000);        // it goes with its world
    expect(onDevice(d.storage!)).not.toContain("AAAAAAAA");
  });
  it("keeps the damaged part on this device when the cloud has no room for it", async () => {
    const cloud = new MockCloud(), storage = new MockStorage();
    cloud.put("user7", doc({ big: world("Big", { regions: { "0,0": junk(300) } }), other: world("Other", { at: 1, regions: { "0,0": junk(560) } }) }));
    const d = device({ cloud, userId: 7 }, storage);
    await pass(vi, 0);
    const g = new Game(await d.saves.load("big"), d.p);
    g.fill(70_000); g.build(0, 0, 1, 1);
    await pass(vi, 12_000);
    expect(d.saves.status).toMatchObject({ state: "saved", held: [] });
    const saved = cloud.peek<SaveDoc>("user7")!;
    expect(saved.worlds.big.ticks).toBe(110);
    expect(JSON.stringify(saved.worlds.big)).not.toContain(junk(300));
    expect(onDevice(storage)).toContain(junk(300));
    d.page.leave(); d.sdk.setPhase("preview");
    const e = device({ cloud, userId: 7 }, storage);
    await pass(vi, 0);
    new Game(await e.saves.load("big"), e.p).build(0, 0, 2, 2);
    await pass(vi, 12_000);
    expect(e.saves.status.state).toBe("saved");
    expect(onDevice(storage)).toContain(junk(300));
    e.saves.remove("other");                                             // room again: now it goes along
    await pass(vi, 12_000);
    new Game(await e.saves.load("big"), e.p).build(0, 0, 3, 3);
    await pass(vi, 12_000);
    expect(JSON.stringify(cloud.peek<SaveDoc>("user7")!.worlds.big)).toContain(junk(300));
    expect(onDevice(storage)).not.toContain(junk(300));
  });
  it("keeps a state that cannot be read, and what the simulation refuses", async () => {
    const cloud = new MockCloud();
    cloud.put("user7", doc({ a: world("A", { state: "z1:broken" }), b: world("B", { state: { odd: "maker" } }) }));
    const d = device({ cloud, userId: 7 });
    await pass(vi, 0);
    const a = await d.saves.load("a");
    expect(a).toMatchObject({ state: null, damaged: ["state"] });
    new Game(a, d.p).build(0, 0, 1, 1);
    const b = await d.saves.load("b");
    b.damaged.push("state");                                             // the game tried it and it did not fit
    new Game(b, d.p).build(0, 0, 1, 1);
    await pass(vi, 30_000);
    const text = JSON.stringify(cloud.peek("user7"));
    expect(text).toContain("z1:broken"); expect(text).toContain('{"odd":"maker"}');
  });
  it("names worlds that cannot be read at all, and lets the player delete them", async () => {
    const cloud = new MockCloud(), storage = new MockStorage();
    cloud.put("user7", doc({ odd: { shape: junk(900) }, ok: world("Ok") }));
    const d = device({ cloud, userId: 7 }, storage);
    await pass(vi, 0);
    expect(d.saves.unreadable()).toEqual([{ id: "odd", bytes: expect.any(Number) }]);
    const g = fresh(d.p, "New");
    g.fill(60_000); g.build(0, 0, 1, 1);
    await pass(vi, 12_000);
    expect(d.saves.status).toMatchObject({ state: "full", held: [g.open.id] });
    expect(JSON.stringify(cloud.peek("user7"))).toContain(junk(900));    // never pushed out by something newer
    d.saves.remove("odd");
    await pass(vi, 12_000);
    expect(d.saves.status.state).toBe("saved"); expect(d.saves.unreadable()).toEqual([]);
    expect(JSON.stringify(cloud.peek("user7"))).not.toContain("AAAAAAAA");
  });
});

describe("storage that refuses", () => {
  it("says that nothing is kept, tries again and says so when it works", async () => {
    const storage = new MockStorage(), a = alone(storage);
    await a.p.settled;
    storage.room = 50;
    const g = fresh(a.p);
    g.build(0, 0, 1, 1);
    await pass(vi, 12_000);
    expect(a.saves.status.state).toBe("none");
    storage.room = Infinity;
    await pass(vi, 75_000);                                              // nothing else happens in the game
    expect(a.saves.status.state).toBe("device");
    storage.room = 50; g.build(0, 0, 2, 2);
    await pass(vi, 12_000);
    expect(a.saves.status.state).toBe("none");                           // an older copy is there, but not this minute
    storage.room = Infinity; g.build(0, 0, 3, 3);
    await pass(vi, 12_000);
    expect(a.saves.status.state).toBe("device");
    const b = alone(storage);
    await b.p.settled;
    expect(await blocksOf(b.p, g.open.id)).toHaveLength(3);
  });
  it("says the same when the cloud does not have it either", async () => {
    const storage = new MockStorage(), d = device({ userId: 7 }, storage);
    await pass(vi, 0);
    storage.room = 50; d.sdk.cloud.offline = true;
    fresh(d.p).build(0, 0, 1, 1);
    await pass(vi, 30_000);
    expect(d.saves.status.state).toBe("none");
    storage.room = Infinity;
    await pass(vi, 75_000);
    expect(d.saves.status.state).toBe("offline");
    storage.room = 50; d.sdk.cloud.offline = false; d.page.online();
    await pass(vi, 12_000);
    expect(d.saves.status.state).toBe("saved");
  });
});

describe("two tabs of one player", () => {
  for (const order of ["first", "second"]) it(`keeps the worlds of both when the ${order} one closes last`, async () => {
    const storage = new MockStorage(), a = alone(storage), b = alone(storage);
    await a.p.settled; await b.p.settled;
    const ga = fresh(a.p, "Left"), gb = fresh(b.p, "Right");
    ga.build(0, 0, 1, 1); gb.build(0, 0, 2, 2);
    for (const t of order === "first" ? [b, a] : [a, b]) t.page.leave();
    const c = alone(storage);
    await c.p.settled;
    expect(names(c.p)).toEqual(["Left", "Right"]);
    expect(await blocksOf(c.p, ga.open.id)).toEqual(["0,0,1,1"]); expect(await blocksOf(c.p, gb.open.id)).toEqual(["0,0,2,2"]);
  });
  it("joins what both built when the other tab never saw the version that is in the cloud", async () => {
    const cloud = new MockCloud(), storage = new MockStorage(), a = device({ cloud, userId: 7 }, storage);
    await pass(vi, 0);
    const first = fresh(a.p), id = first.open.id;
    first.build(0, 0, 1, 1); await pass(vi, 12_000);
    const b = device({ cloud, userId: 7 }, storage);
    await pass(vi, 0);
    const second = new Game(await b.saves.load(id), b.p);
    first.build(0, 0, 2, 2); await pass(vi, 12_000);                     // in the cloud, so the device holds no copy of it
    expect(storage.getItem("oce.saves.a7")).toBeNull();
    second.build(0, 0, 3, 3);
    b.page.leave(); b.saves.setPlaying(false);
    a.page.leave(); a.saves.setPlaying(false);
    const c = device({ cloud, userId: 7 }, storage);
    await pass(vi, 12_000);
    expect(await blocksOf(c.p, id)).toEqual(["0,0,1,1", "0,0,2,2", "0,0,3,3"]);
  });
  it("sees a world the other tab saved while this one was only a preview", async () => {
    const storage = new MockStorage(), a = alone(storage);
    await a.p.settled;
    const g = fresh(a.p, "Left");
    g.build(0, 0, 1, 1);
    await pass(vi, 12_000);
    const b = device({ storage: "memory", phase: "preview" }, storage);  // reads the copy now, may not write yet
    await pass(vi, 0);
    void a.saves.close();
    fresh(a.p, "Later").build(0, 0, 1, 1);
    a.page.leave();                                                      // its last word, and nobody is left to repeat it
    b.sdk.setPhase("play");
    fresh(b.p, "Right").build(0, 0, 1, 1);
    b.page.leave();
    const c = alone(storage);
    await c.p.settled;
    expect(names(c.p)).toEqual(["Later", "Left", "Right"]);
  });
  it("sees what the other tab saved while storage refused this one", async () => {
    const storage = new MockStorage(), a = alone(storage), b = alone(storage);
    await a.p.settled; await b.p.settled;
    fresh(a.p, "Left").build(0, 0, 1, 1);
    a.page.leave();
    storage.room = 50; fresh(b.p, "Right").build(0, 0, 1, 1); b.page.show(false);
    storage.room = Infinity;
    a.page.show(true); void a.saves.close(); fresh(a.p, "Later").build(0, 0, 1, 1); a.page.leave();
    b.page.leave();
    const c = alone(storage);
    await c.p.settled;
    expect(names(c.p)).toEqual(["Later", "Left", "Right"]);
  });
  it("does not clear away what a guest's tab saved after this one signed in", async () => {
    const cloud = new MockCloud(), storage = new MockStorage(), a = device({ cloud }, storage), b = device({ cloud }, storage);
    await pass(vi, 0);
    fresh(a.p, "Left").build(0, 0, 1, 1);
    await pass(vi, 12_000);
    a.sdk.setPhase("preview"); a.sdk.setPlayer(7);                       // signing in shows a preview for a moment
    await pass(vi, 0);
    cloud.offline = true; fresh(b.p, "Right").build(0, 0, 1, 1); b.page.leave(); b.sdk.setPhase("preview"); cloud.offline = false;
    a.sdk.setPhase("play"); a.page.online();
    await pass(vi, 30_000);
    const c = device({ cloud, userId: 7 }, storage);
    await pass(vi, 0);
    expect([...names(c.p), ...c.saves.strays().map((w) => w.name)].sort()).toEqual(["Left", "Right"]);
  });
});

describe("a save that could not be read", () => {
  it("is never written over, however long the host does not read it again", async () => {
    const cloud = new MockCloud(), storage = new MockStorage();
    cloud.put("guest", doc({ castle: world("Old castle") }));
    cloud.offline = true;
    const d = device({ cloud }, storage);
    await pass(vi, 1000);
    const g = fresh(d.p, "Tonight");
    g.build(0, 0, 1, 1);
    cloud.offline = false; d.page.online();
    await pass(vi, 600_000, 1000);
    expect(d.sdk.blindWrites).toBe(0); expect(cloud.writes).toEqual([]);
    expect(Object.keys(cloud.peek<SaveDoc>("guest")!.worlds)).toEqual(["castle"]);
    expect(d.saves.status.state).toBe("offline");
    d.page.leave(); d.sdk.setPhase("preview");
    const e = device({ cloud }, storage);                                // the next visit reads it and joins both
    await pass(vi, 12_000);
    expect(names(e.p)).toEqual(["Old castle", "Tonight"]);
    expect(Object.keys(cloud.peek<SaveDoc>("guest")!.worlds).sort()).toEqual(["castle", g.open.id].sort());
  });
  it("is joined as soon as the host has read it by itself", async () => {
    const cloud = new MockCloud();
    cloud.put("guest", doc({ castle: world("Old castle") }));
    cloud.offline = true;
    const d = device({ cloud });
    await pass(vi, 1000);
    fresh(d.p, "Tonight").build(0, 0, 1, 1);
    await pass(vi, 20_000);
    cloud.offline = false; d.sdk.reread(); d.page.online();
    await pass(vi, 12_000);
    expect(d.sdk.blindWrites).toBe(0);
    expect(d.saves.status.state).toBe("saved");
    expect(names(d.p)).toEqual(["Old castle", "Tonight"]);
    expect(Object.keys(cloud.peek<SaveDoc>("guest")!.worlds)).toHaveLength(2);
  });
  it("is read again and joined after a conflict whose answer never came", async () => {
    const cloud = new MockCloud(), a = device({ cloud, userId: 7 });
    await pass(vi, 0);
    const g = fresh(a.p, "Mine");
    g.build(0, 0, 1, 1);
    await pass(vi, 12_000);
    const b = device({ cloud, userId: 7 });
    await pass(vi, 0);
    fresh(b.p, "Theirs").build(0, 0, 1, 1);
    await pass(vi, 12_000);
    const write = cloud.write.bind(cloud);                               // the conflict is told, then the network drops
    cloud.write = (...x) => { try { return write(...x); } catch (e) { cloud.offline = true; throw e; } };
    g.build(0, 0, 2, 2);
    await pass(vi, 12_000);
    cloud.write = write; cloud.offline = false;
    await pass(vi, 60_000);
    expect(a.sdk.blindWrites).toBe(0);
    expect(cloud.peek<SaveDoc>("user7")!.worlds[g.open.id].ticks).toBe(10);
    a.sdk.reread(); a.page.online();
    await pass(vi, 24_000);
    expect(Object.values(cloud.peek<SaveDoc>("user7")!.worlds).map((w) => [w.name, w.ticks]).sort()).toEqual([["Mine", 20], ["Theirs", 10]]);
  });
});

describe("a session that ended", () => {
  const playing = async () => {
    const d = device({ userId: 7 });
    await pass(vi, 0);
    const g = fresh(d.p);
    g.build(0, 0, 1, 1);
    await pass(vi, 12_000);
    const count = d.sdk.cloud.writes.length;
    d.sdk.failNext("runtime_app_data_session_changed", 0); g.build(0, 0, 2, 2);
    await pass(vi, 12_000);
    expect(d.saves.status.state).toBe("offline");
    return { ...d, g, cloud: d.sdk.cloud, count };
  };
  it("goes on saving when the host renews it for the same player", async () => {
    const { sdk, g, p, saves, cloud, count } = await playing(), who = vi.fn();
    p.host.onWho.on(who);
    sdk.setPlayer(7);
    await pass(vi, 12_000);
    expect(saves.status.state).toBe("saved");
    expect(cloud.writes.length).toBeGreaterThan(count);
    expect(cloud.peek<SaveDoc>("user7")!.worlds[g.open.id].ticks).toBe(20);
    expect(who).not.toHaveBeenCalled();                                  // for the interface nothing changed
    g.build(0, 0, 3, 3);
    await pass(vi, 12_000);
    expect(cloud.peek<SaveDoc>("user7")!.worlds[g.open.id].ticks).toBe(30);
    spaced(cloud);
  });
  it("does not go round in circles with a host that reports the session at every sign-in", async () => {
    const d = device({ userId: 7, latency: 50 });
    d.sdk.loginNews = true;
    await pass(vi, 60_000);
    expect(d.sdk.count("login")).toBeLessThan(4);                        // nothing is saved yet, which is an answer
    const g = fresh(d.p);
    g.build(0, 0, 1, 1); g.build(0, 0, 2, 2);
    await pass(vi, 24_000);
    expect(d.saves.status.state).toBe("saved");
    // Every sign-in is asked about once, also the second one of the same player.
    d.sdk.setPlayer(null); await pass(vi, 1000);
    const asked = d.sdk.count("login");
    d.sdk.setPlayer(7); await pass(vi, 1000);
    expect(d.sdk.count("login")).toBeGreaterThan(asked);
    expect(names(d.p)).toEqual(["Home"]);
  });
  it("tells the platform about it, and the interface only when somebody else plays", async () => {
    const d = device({ userId: 7 }), session = vi.fn(), who = vi.fn();
    await pass(vi, 0);
    d.p.host.onSession.on(session); d.p.host.onWho.on(who);
    d.sdk.setPlayer(7);
    expect([session.mock.calls.length, who.mock.calls.length]).toEqual([1, 0]);
    d.sdk.setPlayer(8);
    expect([session.mock.calls.length, who.mock.calls.length]).toEqual([2, 1]);
  });
  it("tries again now and then when nobody says that it was renewed", async () => {
    const { sdk, g, saves, cloud, count } = await playing();
    sdk.renewSilently();
    for (let i = 3; i < 9; i++) { g.build(0, 0, i, 1); await pass(vi, 12_000, 1000); }
    expect(cloud.writes).toHaveLength(count);
    await pass(vi, 360_000, 1000);
    expect(saves.status.state).toBe("saved");
    expect(cloud.peek<SaveDoc>("user7")!.worlds[g.open.id].ticks).toBe(80);
  });
  it("does not make the title screen wait for that", async () => {
    const { saves } = await playing();
    let left = false;
    void saves.close().then(() => { left = true; });
    await pass(vi, 12_000);
    expect(left).toBe(true);
  });
  it("never puts these worlds into the save of whoever plays now", async () => {
    const { sdk, g, cloud } = await playing();
    cloud.put("user8", doc({ theirs: world("Theirs") }));
    sdk.swapSilently(8);
    for (let i = 3; i < 60; i++) { g.build(0, 0, i, 1); await pass(vi, 12_000, 1000); }
    expect(Object.keys(cloud.peek<SaveDoc>("user8")!.worlds)).toEqual(["theirs"]);
  });
});

describe("a page that closed before its last save reached the cloud", () => {
  it("is still joined against the version that both devices started from", async () => {
    const cloud = new MockCloud(), phone = device({ cloud, userId: 7 }), desk = new MockStorage();
    await pass(vi, 0);
    const g = fresh(phone.p), id = g.open.id;
    g.build(0, 0, 1, 1); g.build(0, 0, 2, 2); await pass(vi, 12_000);
    g.blocks.delete("0,0,1"); g.build(0, 0, 3, 3);                       // took one block down, put one up, and the page is gone
    phone.page.leave(); phone.saves.setPlaying(false);
    const d = device({ cloud, userId: 7 }, desk);
    await pass(vi, 0);
    new Game(await d.saves.load(id), d.p).build(0, 0, 4, 4);
    await pass(vi, 12_000);
    const back = device({ cloud, userId: 7 }, phone.storage);
    await pass(vi, 12_000);
    expect(await blocksOf(back.p, id)).toEqual(["0,0,2,2", "0,0,3,3", "0,0,4,4"]);
  });
  it("still keeps the new version when the device has no room for both", async () => {
    const cloud = new MockCloud(), { page, p, saves, storage } = device({ cloud, userId: 7 });
    await pass(vi, 0);
    const g = fresh(p);
    g.fill(2000); g.build(0, 0, 1, 1); await pass(vi, 12_000);
    storage!.room = JSON.stringify(cloud.peek("user7")).length * 1.5;
    g.build(0, 0, 3, 3);
    page.leave();
    expect(saves.status.state).not.toBe("none");
    expect(storage!.getItem("oce.saves.a7")).toContain(`"ticks":20`);
  });
});

describe("a world made before the host has said who plays", () => {
  it.each([["a player", { userId: 7, initDelay: 3000 }], ["a guest", { initDelay: 3000 }], ["nobody, so far", { initDelay: Infinity }]])("belongs to %s", async (_name, o) => {
    const storage = new MockStorage(), before = device({ ...o, initDelay: 0 }, storage);
    await pass(vi, 0);
    fresh(before.p, "Older").build(0, 0, 1, 1);
    before.page.leave(); before.saves.setPlaying(false);
    const d = device(o, storage), g = fresh(d.p, "Early");
    g.build(0, 0, 1, 1);
    await pass(vi, 15_000);
    g.build(0, 0, 2, 2);
    await pass(vi, 24_000);
    expect(names(d.p)).toEqual(["Early", "Older"]);
    expect(await blocksOf(d.p, g.open.id)).toEqual(["0,0,1,1", "0,0,2,2"]);
  });
});

describe("a guest who signs in and out", () => {
  const again = async (d: ReturnType<typeof device>, id: string) => new Game(await d.saves.load(id), d.p);
  it.each([["in the same page", false], ["with a page that loads again", true]])("never loses what either of them built, %s", async (_name, reload) => {
    const cloud = new MockCloud(), storage = new MockStorage();
    let d = device({ cloud }, storage);
    const sign = async (userId: number | null) => {
      if (reload) { d.page.leave(); d.saves.setPlaying(false); d = device({ cloud, userId }, storage); } else d.sdk.setPlayer(userId);
      await pass(vi, 12_000);
    };
    await pass(vi, 0);
    let g = fresh(d.p); const id = g.open.id;
    g.build(0, 0, 1, 1); g.build(0, 0, 9, 9); await pass(vi, 12_000);
    await sign(2);
    g = await again(d, id); g.build(0, 0, 2, 2); await pass(vi, 12_000);
    await sign(null);                                                    // the host still has the guest's save
    g = await again(d, id); g.build(0, 0, 3, 3); await pass(vi, 12_000);
    await sign(2);
    expect(await blocksOf(d.p, id)).toEqual(["0,0,1,1", "0,0,2,2", "0,0,3,3", "0,0,9,9"]);
    // The guest's save has nothing new now, so it does not bring back what was taken down since.
    g = await again(d, id); g.blocks.delete("0,0,9"); g.build(0, 0, 4, 4); await pass(vi, 12_000);
    await sign(null); await sign(2);
    expect(await blocksOf(d.p, id)).toEqual(["0,0,1,1", "0,0,2,2", "0,0,3,3", "0,0,4,4"]);
    expect(names(d.p)).toEqual(["Home"]);
  });
  it("does not hide what the guest brought from a game that still runs without it", async () => {
    const cloud = new MockCloud(), storage = new MockStorage(), guest = device({ cloud }, storage);
    await pass(vi, 0);
    const g = fresh(guest.p), id = g.open.id;
    g.build(0, 0, 1, 1); await pass(vi, 12_000);
    const first = device({ cloud, userId: 7 }, storage);                  // the same person, signed in, in a second tab
    await pass(vi, 12_000);
    const other = device({ cloud, userId: 7 });
    await pass(vi, 0);
    const there = await again(other, id);
    first.saves.setPlaying(false);
    g.build(0, 0, 2, 2); await pass(vi, 12_000);
    guest.sdk.setPlayer(7); await pass(vi, 24_000);                       // now the guest's tab signs in as well
    other.sdk.setPlayer(7); await pass(vi, 0);                            // and the other device reads the save again
    expect(other.news.at(-1)?.reload).toBe(id);
    there.build(0, 0, 3, 3); await pass(vi, 24_000);                      // but its game goes on as it was
    expect(await blocksOf(other.p, id)).toEqual(["0,0,1,1", "0,0,2,2", "0,0,3,3"]);
    const last = device({ cloud, userId: 7 });
    await pass(vi, 0);
    expect(await blocksOf(last.p, id)).toEqual(["0,0,1,1", "0,0,2,2", "0,0,3,3"]);
  });
});

describe("a world that is loaded again while it runs", () => {
  it("keeps what was built between loading it and playing on", async () => {
    const d = device({ userId: 7 });
    await pass(vi, 0);
    const g = fresh(d.p), id = g.open.id;
    g.build(0, 0, 1, 1); await pass(vi, 12_000);
    const open = await d.saves.load(id);
    g.build(0, 0, 2, 2);                                                 // the old scene runs until the new one is there
    const next = new Game(open, d.p);
    next.build(0, 0, 3, 3); await pass(vi, 24_000);
    expect(await blocksOf(d.p, id)).toEqual(["0,0,1,1", "0,0,2,2", "0,0,3,3"]);
  });
});

describe("clocks that disagree", () => {
  it("keeps a world that was played after it was deleted elsewhere", async () => {
    const cloud = new MockCloud(), a = device({ cloud, userId: 7 });
    await pass(vi, 0);
    const g = fresh(a.p, "Shared");
    g.build(0, 0, 1, 1);
    void a.saves.close(); await pass(vi, 12_000);
    const b = device({ cloud, userId: 7 });
    await pass(vi, 0);
    b.saves.remove(g.open.id);
    await pass(vi, 12_000);
    expect(Object.keys(cloud.peek<SaveDoc>("user7")!.worlds)).toEqual([]);
    vi.setSystemTime(Date.now() - 3_600_000);                            // the first device's clock is an hour behind
    const again = new Game(await a.saves.load(g.open.id), a.p);
    again.build(0, 0, 2, 2);
    a.page.online();
    await pass(vi, 24_000);                                            // and that does not make it wait for an hour
    expect(names(a.p)).toEqual(["Shared"]);
    expect(await blocksOf(a.p, g.open.id)).toEqual(["0,0,1,1", "0,0,2,2"]);
    expect(Object.keys(cloud.peek<SaveDoc>("user7")!.worlds)).toEqual([g.open.id]);
  });
});

describe("chests on two devices", () => {
  const start = (seed: number) => { const w = new World(seed); w.load(0, 0, 3); return { w, sim: new Sim({ world: w, spawn: w.spawn, waylamps: w.waylamps }) }; };
  type Run = ReturnType<typeof start>;
  const run = (d: ReturnType<typeof device>, r: Run, open: Awaited<ReturnType<typeof d.saves.load>>) => {
    d.saves.play(open, () => ({ edits: r.w.exportEdits(), mode: r.sim.mode, day: r.sim.days + 1, ticks: r.sim.tick, state: r.sim.snapshot() }));
    const step = (n: number) => { for (let i = 0; i < n; i++) r.sim.step(NO_INPUT); d.saves.touch(); };
    return { ...r, step };
  };
  const again = async (d: ReturnType<typeof device>, id: string) => {
    const open = await d.saves.load(id), r = start(open.seed);
    if (open.edits) r.w.importEdits(open.edits);
    r.sim.restore(open.state);
    return run(d, r, open);
  };
  const KEY = "1,60,1", inside = (s: Sim) => (s.containers.get(KEY) ?? []).filter((x) => x).map((x) => `${x!.item} ${x!.count}`);
  it("keeps what was put in on the device that played less", async () => {
    const cloud = new MockCloud(), desk = device({ cloud, userId: 7 });
    await pass(vi, 0);
    const a = start(42), made = desk.saves.create({ name: "Real", seed: a.w.seed, gen: GENERATOR_VERSION, mode: "journey" });
    a.sim.containers.set(KEY, new Array(CHEST).fill(null));
    const onDesk = run(desk, a, made);
    onDesk.step(10); await pass(vi, 12_000);
    const phone = device({ cloud, userId: 7 });
    await pass(vi, 0);
    const onPhone = await again(phone, made.id);
    onPhone.sim.containers.get(KEY)![0] = { item: "iron_ingot", count: 40 }; onPhone.step(20);
    onDesk.step(60);                                                     // only stood around, for longer
    await pass(vi, 40_000);
    // Neither game loads the world again for a while: what is in the save must not pile up or fade away.
    for (let i = 0; i < 4; i++) { onPhone.step(3); onDesk.step(3); await pass(vi, 13_000); }
    const third = device({ cloud, userId: 7 });
    await pass(vi, 0);
    const later = await again(third, made.id);
    expect(inside(later.sim)).toEqual(["iron_ingot 40"]);
    // Both load it, take something out, and meet again.
    const p2 = await again(phone, made.id), d2 = await again(desk, made.id);
    p2.step(5); d2.sim.containers.get(KEY)![0]!.count = 30; d2.step(100);
    await pass(vi, 60_000);
    expect(inside((await again(third, made.id)).sim)).toEqual(["iron_ingot 40"]);   // the third page has not looked yet
    const last = device({ cloud, userId: 7 });
    await pass(vi, 0);
    expect(inside((await again(last, made.id)).sim)).toEqual(["iron_ingot 30"]);
  }, 30_000);
  it("hands over what no longer fits, and what lay in a chest that is gone", async () => {
    const cloud = new MockCloud(), desk = device({ cloud, userId: 7 });
    await pass(vi, 0);
    const a = start(42), made = desk.saves.create({ name: "Real", seed: a.w.seed, gen: GENERATOR_VERSION, mode: "journey" });
    a.sim.containers.set(KEY, new Array(CHEST).fill(null)); a.sim.containers.set("9,60,9", [{ item: "apple", count: 7 }, ...new Array(CHEST - 1).fill(null)]);
    for (let i = 0; i < 40; i++) a.sim.step(NO_INPUT);                   // stands on the ground
    const onDesk = run(desk, a, made);
    onDesk.step(10); await pass(vi, 12_000);
    const phone = device({ cloud, userId: 7 });
    await pass(vi, 0);
    const onPhone = await again(phone, made.id);
    onPhone.sim.containers.get(KEY)![0] = { item: "iron_ingot", count: 40 }; onPhone.sim.containers.delete("9,60,9"); onPhone.step(20);
    onDesk.sim.containers.set(KEY, Array.from({ length: CHEST }, () => ({ item: "wood_pickaxe", count: 1 }))); onDesk.step(60);
    await pass(vi, 40_000);
    for (let i = 0; i < 3; i++) { onPhone.step(3); onDesk.step(3); await pass(vi, 13_000); }
    const third = device({ cloud, userId: 7 });
    await pass(vi, 0);
    const open = await third.saves.load(made.id), drops = (open.state as SimSnapshot).drops;
    expect(drops.map((d) => `${d.item} ${d.count}`).sort()).toEqual(["apple 7", "iron_ingot 40"]);
    const later = await again(third, made.id), has = (item: string) => later.sim.player.slots.reduce((n, s) => n + (s?.item === item ? s.count : 0), 0);
    later.step(60);
    expect([has("iron_ingot"), has("apple")]).toEqual([40, 7]);        // they lay at the maker's feet
    await pass(vi, 12_000);
    const fourth = device({ cloud, userId: 7 });
    await pass(vi, 0);
    expect(((await fourth.saves.load(made.id)).state as SimSnapshot).drops).toEqual([]);   // once, not at every start
  }, 30_000);
});
