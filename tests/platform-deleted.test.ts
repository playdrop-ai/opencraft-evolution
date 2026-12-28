/**
 * A deleted world stays deleted while other pages are merely open, however long ago they last looked. And whatever the
 * person who deleted it never saw brings it back.
 */
import { describe, expect, it, vi } from "vitest";
import type { SaveDoc } from "../src/platform/cloud/doc";
import { pass } from "../src/platform/testing/clock";
import { MockStorage } from "../src/platform/testing/mock-page";
import { MockCloud } from "../src/platform/testing/mock-playdrop";
import { Game, alone, blocksOf, device, fakeTime, fresh, names } from "./platform-kit";

fakeTime();
type Device = ReturnType<typeof device>;
const worldsIn = (cloud: MockCloud) => Object.keys(cloud.peek<SaveDoc>("user7")!.worlds);
const signedIn = async (cloud: MockCloud, storage = new MockStorage(), latency = 0) => { const d = device({ cloud, userId: 7, latency }, storage); await pass(vi, latency + 100); return d; };
/** One save after the other, each with one more block. */
const saves = async (g: Game, n: number, from = 100) => { for (let i = 0; i < n; i++) { g.build(0, 0, from + i, 1); await pass(vi, 11_500, 1000); } };
const again = async (d: Device, id: string) => new Game(await d.saves.load(id), d.p);
const close = (d: { page: Device["page"]; saves: Device["saves"] }) => { d.page.leave(); d.saves.setPlaying(false); };

describe("a deleted world stays deleted", () => {
  const wakes: [string, (d: Device) => void][] = [
    ["changes a setting", (d) => d.saves.setPref("sound", 0.5)],
    ["has its session renewed", (d) => d.sdk.setPlayer(7)],
    ["is looked at again", (d) => { d.page.show(false); d.page.show(true); d.saves.setPref("sound", 0.5); }],
  ];
  for (const [what, wake] of wakes) it.each([3, 26, 60])(`after %i saves, when an idle page ${what}`, async (n) => {
    const cloud = new MockCloud(), a = await signedIn(cloud), g = fresh(a.p, "Old one");
    g.build(0, 0, 1, 1); await pass(vi, 24_000);
    const idle = await signedIn(cloud);
    expect(names(idle.p)).toEqual(["Old one"]);
    await saves(g, n);
    a.saves.remove(g.open.id); await pass(vi, 24_000);
    expect(worldsIn(cloud)).toEqual([]);
    wake(idle); await pass(vi, 60_000);
    expect(worldsIn(cloud)).toEqual([]); expect(names(idle.p)).toEqual([]);
    expect(names((await signedIn(cloud)).p)).toEqual([]);
  });

  it("for a guest with two tabs and no cloud", async () => {
    const storage = new MockStorage(), a = alone(storage);
    await a.p.settled;
    const g = fresh(a.p, "Old one");
    g.build(0, 0, 1, 1); await pass(vi, 24_000);
    const idle = alone(storage);
    await idle.p.settled;
    expect(names(idle.p)).toEqual(["Old one"]);
    await saves(g, 40);
    a.saves.remove(g.open.id); await pass(vi, 24_000);
    idle.saves.setPref("sound", 1); await pass(vi, 60_000);
    expect(names(idle.p)).toEqual([]);
    close(a); close(idle);
    const c = alone(storage);
    await c.p.settled;
    expect(names(c.p)).toEqual([]);
  });

  it("after more visits than a version can name, when the page stayed open all the time", async () => {
    const cloud = new MockCloud(), a = await signedIn(cloud), g = fresh(a.p, "Old one"), id = g.open.id;
    g.build(0, 0, 1, 1); await pass(vi, 24_000); close(a);
    const idle = await signedIn(cloud);
    for (let i = 0; i < 70; i++) { const d = await signedIn(cloud); (await again(d, id)).build(0, 0, 100 + i, 1); await pass(vi, 12_000, 1000); close(d); }
    const b = await signedIn(cloud);
    expect(await blocksOf(b.p, id)).toHaveLength(71);
    expect(JSON.stringify(cloud.peek<SaveDoc>("user7")!.worlds[id].past).length).toBeLessThan(700);   // and the save has not grown with them
    b.saves.remove(id); await pass(vi, 24_000);
    idle.sdk.setPlayer(7); await pass(vi, 60_000);
    expect(worldsIn(cloud)).toEqual([]); expect(names(idle.p)).toEqual([]);
  }, 30_000);

  it("when a page closed before it heard that its last save had arrived", async () => {
    const cloud = new MockCloud(), storage = new MockStorage(), a = await signedIn(cloud), id = fresh(a.p, "Old one").open.id;
    a.saves.touch(); await pass(vi, 24_000);
    const b = await signedIn(cloud, storage, 4000);
    (await again(b, id)).build(0, 0, 1, 1);
    for (let i = 0; i < 200 && b.saves.status.state !== "saving"; i++) await pass(vi, 100, 100);
    expect(b.saves.status.state).toBe("saving");
    b.saves.setPlaying(false); await pass(vi, 6000);                      // the page is gone, the request is not
    expect([...storage.map.keys()]).toEqual(["oce.saves.a7"]);            // so this device still thinks the cloud lacks it
    a.sdk.setPlayer(7); await pass(vi, 12_000);
    const g = await again(a, id);
    expect([...g.blocks.keys()]).toEqual(["0,0,1"]);
    await saves(g, 40);
    a.saves.remove(id); await pass(vi, 24_000);
    const back = await signedIn(cloud, storage); await pass(vi, 60_000);
    expect(worldsIn(cloud)).toEqual([]); expect(names(back.p)).toEqual([]);
  });

  it("when it was deleted without a network, after many saves without one", async () => {
    const cloud = new MockCloud(), a = await signedIn(cloud), g = fresh(a.p, "Old one");
    g.build(0, 0, 1, 1); await pass(vi, 24_000);
    cloud.offline = true;
    await saves(g, 60);
    a.saves.remove(g.open.id); await pass(vi, 24_000);
    cloud.offline = false; a.sdk.reread(); a.page.online(); await pass(vi, 60_000);
    expect(worldsIn(cloud)).toEqual([]); expect(names(a.p)).toEqual([]);
  });

  it("when somebody only looked into it, and it had never been played", async () => {
    const cloud = new MockCloud(), a = await signedIn(cloud), g = fresh(a.p, "Old one"), id = g.open.id;
    a.saves.setPref("sound", 1); await pass(vi, 24_000);
    const idle = await signedIn(cloud);
    await again(idle, id);                                               // its game stands at the pause menu
    g.build(0, 0, 1, 1); await pass(vi, 24_000);
    a.saves.remove(id); await pass(vi, 24_000);
    idle.page.show(false); idle.page.show(true); idle.sdk.setPlayer(7); await pass(vi, 60_000);
    expect(worldsIn(cloud)).toEqual([]); expect(names(idle.p)).toEqual([]);
  });

  it("when two tabs joined the same two versions at the same moment, and one of them slept since", async () => {
    const cloud = new MockCloud(), storage = new MockStorage(), a = await signedIn(cloud), g = fresh(a.p, "Old one"), id = g.open.id;
    g.build(0, 0, 1, 1); await pass(vi, 24_000);
    const one = await signedIn(cloud, storage), two = await signedIn(cloud, storage), here = await again(one, id);
    g.build(0, 0, 2, 2); await pass(vi, 24_000);
    here.build(0, 0, 3, 3); one.saves.park(); two.saves.park();          // now both tabs hold it, and the cloud does not
    one.sdk.setPlayer(7); two.sdk.setPlayer(7); await pass(vi, 0);        // both read the cloud, and join
    two.saves.setPlaying(false);
    for (const d of [one, two]) expect(await blocksOf(d.p, id)).toEqual(["0,0,1,1", "0,0,2,2", "0,0,3,3"]);
    await pass(vi, 24_000); a.sdk.setPlayer(7); await pass(vi, 24_000);
    expect(await blocksOf(a.p, id)).toEqual(["0,0,1,1", "0,0,2,2", "0,0,3,3"]);
    a.saves.remove(id); await pass(vi, 24_000);
    expect(worldsIn(cloud)).toEqual([]);
    two.saves.setPlaying(true); two.sdk.setPlayer(7); await pass(vi, 60_000);
    expect(worldsIn(cloud)).toEqual([]); expect(names(two.p)).toEqual([]);
  });

  it("when it only got a number, because another new world had the same name", async () => {
    const cloud = new MockCloud(), storage = new MockStorage(), a = await signedIn(cloud), g = fresh(a.p, "The Shelf"), id = g.open.id;
    g.build(0, 0, 1, 1); await pass(vi, 24_000);
    const idle = await signedIn(cloud, storage);
    a.saves.remove(id); cloud.offline = true;                            // the cloud hears of it later
    const other = await signedIn(cloud, storage), next = fresh(other.p, "The Shelf");   // knows nothing of the first one
    next.build(0, 0, 5, 5); await pass(vi, 12_000);
    idle.saves.setPref("sound", 1); await pass(vi, 12_000);
    expect(names(idle.p)).toEqual(["The Shelf", "The Shelf 2"]);
    cloud.offline = false; a.sdk.reread(); a.page.online(); await pass(vi, 24_000);
    idle.sdk.setPlayer(7); other.sdk.setPlayer(7); await pass(vi, 60_000);
    expect(worldsIn(cloud)).toEqual([next.open.id]); expect(idle.saves.worlds().map((w) => w.id)).toEqual([next.open.id]);
  });
});

describe("what the person who deleted a world never saw", () => {
  it("brings it back, from a page that was idle for 40 saves", async () => {
    const cloud = new MockCloud(), a = await signedIn(cloud), g = fresh(a.p, "Old one"), id = g.open.id;
    g.build(0, 0, 1, 1); await pass(vi, 24_000);
    const b = await signedIn(cloud), there = await again(b, id);
    cloud.offline = true; there.build(1, 0, 7, 7); await pass(vi, 24_000); cloud.offline = false;   // b has not reached the cloud since
    b.saves.setPlaying(false);
    await saves(g, 40);
    a.saves.remove(id); await pass(vi, 24_000);
    expect(worldsIn(cloud)).toEqual([]);
    b.saves.setPlaying(true); b.sdk.setPlayer(7); await pass(vi, 60_000);
    expect(worldsIn(cloud)).toEqual([id]);
    expect(await blocksOf((await signedIn(cloud)).p, id)).toContain("1,0,7,7");
  });

  // The second tab holds exactly what the cloud holds. The first tab does not know that version when it deletes the world,
  // and the copy on the device tells the second tab about the deletion before the cloud has judged it.
  it.each([["both tabs stay open", false], ["both tabs close at once", true]])("brings it back, when a tab that was behind deleted it and %s", async (_name, closes) => {
    const cloud = new MockCloud(), storage = new MockStorage(), one = await signedIn(cloud, storage), g = fresh(one.p, "Old one"), id = g.open.id;
    g.build(0, 0, 1, 1); void one.saves.close(); await pass(vi, 24_000);
    const two = await signedIn(cloud, storage);
    (await again(two, id)).build(0, 0, 2, 2); await pass(vi, 24_000);
    expect(two.saves.status.state).toBe("saved");
    one.saves.remove(id);
    two.saves.setPref("sound", 1); two.saves.park();
    if (closes) { close(two); close(one); }
    await pass(vi, 60_000);
    for (const d of [await signedIn(cloud, storage), await signedIn(cloud)]) { await pass(vi, 30_000); expect(await blocksOf(d.p, id)).toEqual(["0,0,1,1", "0,0,2,2"]); }
  });

  it("brings it back, when a guest went on from the version before the sign-in", async () => {
    const cloud = new MockCloud(), d = device({ cloud });
    await pass(vi, 100);
    const g = fresh(d.p, "Old one"), id = g.open.id;
    g.build(0, 0, 1, 1); await pass(vi, 24_000);
    d.sdk.setPlayer(7); await pass(vi, 24_000);
    await saves(await again(d, id), 5);                                  // the account goes on, in the same page
    d.sdk.setPlayer(null); await pass(vi, 24_000);
    (await again(d, id)).build(0, 0, 9, 9); await pass(vi, 24_000);       // and so does the guest, from the older one
    const b = await signedIn(cloud);
    b.saves.remove(id); await pass(vi, 24_000);
    expect(worldsIn(cloud)).toEqual([]);
    d.sdk.setPlayer(7); await pass(vi, 60_000);
    expect(await blocksOf((await signedIn(cloud)).p, id)).toEqual(["0,0,1,1", "0,0,9,9"]);
  });

  it("brings it back, when that was only a name somebody chose", async () => {
    const cloud = new MockCloud(), a = await signedIn(cloud), g = fresh(a.p, "Old one"), id = g.open.id;
    g.build(0, 0, 1, 1); await pass(vi, 24_000);
    const b = await signedIn(cloud);
    a.saves.remove(id); b.saves.rename(id, "Keep this"); await pass(vi, 60_000);
    expect(names((await signedIn(cloud)).p)).toEqual(["Keep this"]);
  });
});
