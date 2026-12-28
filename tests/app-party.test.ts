/** Parties, seats and invites from end to end without a page: the pretend PlayDrop, the real room, and the game's own rules between them. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../server/testing/quiet";
import { FakeDatabase } from "../server/testing/fake-mongo";
import { MongoStore } from "../server/store/mongo";
import { MemoryStore } from "../server/store/memory";
import { memoryTokens, sleep, until } from "../server/testing/bots";
import { openHost, type Host } from "../server/testing/host";
import { PartyWatch } from "../src/app/party-watch";
import { partyLine } from "../src/app/friends";
import { TogetherError, newCode } from "../src/net";
import type { SdkParty } from "../src/platform";
import { MockParties } from "../src/platform/testing/mock-party";
import { MockPlaydrop, type MockOptions } from "../src/platform/testing/mock-playdrop";
import { localRooms } from "../src/platform/testing/mock-rooms";
import { Page, closePages, met } from "./app-page";

let host: Host | null = null;
const page = (userId: number | null, parties: MockParties, o: MockOptions = {}) => new Page(userId, parties, { url: host!.url, ...o });

beforeEach(async () => { memoryTokens(); const store = new MemoryStore(); host = await openHost(0, async () => store, { farewellMs: 200 }); vi.spyOn(console, "warn").mockImplementation(() => undefined); });
afterEach(async () => { await closePages(host); host = null; vi.restoreAllMocks(); });

describe("a party", () => {
  it("follows one coordinated start after sign-out, sign-in and a session replacement", async () => {
    const parties = new MockParties(), ann = await page(1, parties).start(), bo = await page(2, parties).start();
    ann.mock.setPlayer(null); ann.mock.setPlayer(1);
    bo.mock.pause(); bo.mock.resetPartySession(); bo.mock.resume();
    parties.open(1); parties.invite(2); parties.accept(2);
    await met(ann, bo);
    expect([ann.mock.count("join"), bo.mock.count("join")]).toEqual([1, 1]);
  }, 300_000);

  it("renews a missing subscription without duplicating it or reporting an open picker as a failed join", async () => {
    const receive = new Set<unknown>(), watch = new PartyWatch(() => {});
    const social = {
      onPartyChange(fn: unknown) { receive.add(fn); return () => { receive.delete(fn); }; },
      async openParty() { throw new Error("social_host_request_timeout"); },
    };
    watch.bind({ onPartyChange() { throw new Error("party_unavailable"); } });
    expect(watch.available).toBe(false);
    watch.bind(social); watch.bind(social);
    await watch.open(social);
    expect([watch.available, receive.size]).toEqual([true, 1]);
    await expect(watch.open({ ...social, async openParty() { throw new Error("unavailable"); } })).rejects.toThrow("unavailable");
    watch.clear(); expect(receive.size).toBe(0);
  });

  it("that starts from the title meets in one new world, whoever comes first and however often the news is told", async () => {
    const parties = new MockParties(), ann = await page(1, parties).start(), bo = await page(2, parties).start(), cy = await page(3, parties).start();
    parties.open(1); parties.invite(2); parties.invite(3);
    expect(partyLine(ann.course.snapshot, 1)).toContain("Player 2");
    parties.accept(2);
    await met(ann, bo);
    parties.accept(3);
    await met(ann, bo, cy);
    await sleep(400);                                                     // the last repeats
    expect(new Set([ann, bo, cy].map((p) => p.here())).size).toBe(1);
    expect([ann, bo, cy].map((p) => p.asked)).toEqual([[], [], []]);
    expect([ann, bo, cy].map((p) => p.mock.calls.filter((c) => c.name === "join" && !(c.detail as { key: string }).key).length)).toEqual([0, 0, 0]);
    expect(ann.friends.crew!.owner).toBe(true);
  }, 300_000);
  it("reuses a named world with consent before a full account makes its one leader join", async () => {
    await host!.stop();
    const store = new MongoStore(new FakeDatabase());
    host = await openHost(0, async () => store, { farewellMs: 200 });
    const parties = new MockParties(), ann = await page(1, parties).start(), bo = await page(2, parties).start();
    let last: string | null = null;
    for (let i = 1; i <= 5; i++) {
      ann.course.enter({ fresh: { name: "Cove " + i, seed: null, mode: "journey" } });
      await until("a shared world", () => ann.at === "shared");
      last = ann.here();
      ann.course.leave(); await until("back at the title", () => ann.at === "title" && !ann.friends.play);
      await sleep(120);
    }
    expect(ann.friends.atLimit?.code).toBe(last);
    const joins = ann.mock.count("join");
    parties.open(1); parties.accept(2);
    await until("the leader to be asked", () => ann.asked.includes("reuse"));
    expect(ann.mock.count("join")).toBe(joins);
    ann.answer(true); await met(ann, bo);
    expect([ann.here(), bo.here(), ann.mock.count("join")]).toEqual([last, last, joins + 1]);
    expect(bo.friends.crew?.name).toBe("Cove 5");
  }, 300_000);

  it("comes into the shared world its leader is building in", async () => {
    const parties = new MockParties(), ann = await page(1, parties).start(), bo = await page(2, parties).start();
    ann.course.enter({ fresh: { name: "Home", seed: null, mode: "journey" } });
    await until("Ann's world", () => ann.at === "shared");
    const home = ann.here()!;
    parties.open(1); parties.invite(2); parties.accept(2);
    await met(ann, bo);
    expect([ann.here(), ann.friends.crew!.name, ann.friends.worlds.length]).toEqual([home, "Home", 1]);
    // The leader has not moved: PlayDrop makes the room they stand in the party's own.
    expect([ann.joins, ann.stood]).toEqual([1, [home]]);
  }, 300_000);
  it("finds friends who are just loading a world of their own, or have not signed in yet", async () => {
    const parties = new MockParties(), ann = await page(1, parties).start(), bo = await page(2, parties).start(), cy = await page(null, parties).start();
    bo.loads = 500; bo.course.open("w1");
    parties.open(1); parties.accept(2); parties.accept(3);
    expect(bo.at).toBe("opening");
    await met(ann, bo);
    cy.mock.setPlayer(3);
    await met(ann, bo, cy);
  }, 300_000);
  it("takes the leader's solo world along when the leader says so, and starts again later in another world", async () => {
    const parties = new MockParties(), ann = await page(1, parties).start(), bo = await page(2, parties).start();
    ann.says.bring = true; ann.course.open("w1"); await until("the solo world", () => ann.at === "solo");
    parties.open(1); parties.accept(2);
    await met(ann, bo);
    expect(ann.friends.crew!.name).toBe("Brought");
    const first = ann.here(); ann.course.leave(); bo.course.leave();
    expect([ann.at, bo.at]).toEqual(["title", "title"]);
    await sleep(300); expect([ann.at, bo.at]).toEqual(["title", "title"]);  // the old launch does not pull anybody back
    parties.start();
    await met(ann, bo);
    expect(ann.here()).not.toBe(first);
  }, 300_000);
  it("that is called off leaves everybody where they were", async () => {
    const parties = new MockParties(), bo = await page(2, parties).start();
    bo.course.open("w1"); await until("the solo world", () => bo.at === "solo");
    parties.open(1); parties.accept(2);
    await until("Bo at the gate", () => bo.at === "knocking");
    await sleep(300); parties.cancel();
    expect([bo.at, bo.solo, bo.told]).toEqual(["solo", "w1", ["partyOver"]]);
    await sleep(400); expect(bo.at).toBe("solo");
  }, 300_000);
});

describe("a gate that needs an account", () => {
  it("is offered by PlayDrop alone, and opens by itself once somebody has signed in", async () => {
    const parties = new MockParties(), ann = await page(1, parties).start(), bo = await page(null, parties, { promptPauses: true }).start();
    ann.course.enter({ fresh: { name: "", seed: null, mode: "journey" } }); await until("Ann's world", () => ann.at === "shared");
    bo.course.enter({ code: ann.here()! });
    await until("the offer", () => bo.mock.count("prompt") === 1);
    await until("the title", () => bo.at === "title");
    expect([bo.told, bo.asked, bo.sdk.host.isPaused]).toEqual([["signIn"], [], true]);
    bo.mock.setPlayer(2);
    await met(ann, bo);
    expect(bo.sdk.host.isPaused).toBe(false);
  }, 300_000);
});

describe("the pretend host", () => {
  const init = (o: MockOptions) => new MockPlaydrop(o).init();
  it("tells of the party as soon as it knows, and guests of none", async () => {
    const parties = new MockParties(), heard: (SdkParty | null)[] = [];
    parties.open(1); parties.invite(2);
    (await init({ userId: 1, parties })).social!.onPartyChange!((p) => heard.push(p));
    expect(heard).toEqual([]); await sleep(0);                                    // the SDK has to ask first
    expect(heard).toHaveLength(1); expect(heard[0]).toMatchObject({ leaderUserId: 1, members: [{ userId: 1 }], participants: [{ userId: 1, state: "inParty" }, { userId: 2, state: "invited" }] });
    expect(heard[0]!.launch).toBeUndefined();
    parties.accept(2); expect(heard.at(-1)).toMatchObject({ launch: { status: "joining", revision: 1 } });
    expect(heard.map((p) => p!.revision)).toEqual([...heard.keys()].map((i) => heard[0]!.revision! + i));
    const guest: (SdkParty | null)[] = []; (await init({ parties })).social!.onPartyChange!((p) => guest.push(p)); await sleep(0);
    expect(guest).toEqual([null]);
    const bare = await init({ userId: 1 });
    expect(() => bare.social!.onPartyChange!(() => undefined)).toThrow("party_unavailable"); expect(bare.multiplayer).toBeUndefined();
  });
  it("keeps the party window open until it is closed, and pauses the game for so long", async () => {
    const parties = new MockParties(), mock = new MockPlaydrop({ userId: 1, parties }), sdk = await mock.init();
    let open = true; const closed = sdk.social!.openParty!({ mode: "online" }).then(() => { open = false; });
    await sleep(0); expect([open, sdk.host.isPaused]).toEqual([true, true]);
    mock.closeParty(); await closed;
    expect([open, sdk.host.isPaused]).toEqual([false, false]);
  });
  it("refuses a way back into another room than the party's, and one that is too late", async () => {
    const parties = new MockParties(), sdk = await init({ userId: 2, parties, rooms: localRooms(host!.url) });
    parties.open(1); parties.accept(2); parties.entered(1, "elsewhere");
    await expect(sdk.multiplayer!.reconnect("world", "old:ticket")).rejects.toMatchObject({ code: "party_reconnect_mismatch" });
    await expect(sdk.multiplayer!.reconnect("world", "elsewhere:ticket")).rejects.toMatchObject({ code: "multiplayer_reconnect_expired" });
    expect(new TogetherError("unreachable").why).toBe("unreachable");
  });
  /** What PlayDrop's own SDK does with a page's rooms, in packages/sdk/src/party-join.ts of its published source. */
  const world = (code: string, name?: string) => ({ key: code, ...(name ? { create: { seed: 1, mode: "workshop", name, mark: name } } : {}) });
  type Room = { roomId: string; reconnectionToken: string; leave(consented?: boolean): Promise<unknown>; onLeave(f: (code: number) => void): void; onMessage(type: string, f: () => void): void };
  const quiet = (r: unknown): Room => { const room = r as Room; for (const type of ["*"]) room.onMessage(type, () => undefined); return room; };
  it("gives a page the room it is in, whatever it asks for, until that room has been left", async () => {
    const sdk = await init({ userId: 1, rooms: localRooms(host!.url) }), { join, reconnect } = sdk.multiplayer!, a = newCode(), b = newCode();
    const first = quiet(await join("world", world(a, "A")));
    expect(await join("world", world(b, "B"))).toBe(first);
    expect(await reconnect("world", first.reconnectionToken)).toBe(first);
    await expect(reconnect("world", "other:ticket")).rejects.toMatchObject({ code: "multiplayer_room_already_joined" });
    let left = false; const leaving = first.leave().then(() => { left = true; });
    const second = join("world", world(b, "B")); expect(left).toBe(false);          // over at once for the page, and a moment later for the server
    expect((await second as Room).roomId).not.toBe(first.roomId);
    await leaving; await quiet(await second).leave();
  });
  it("gives everybody who asks while a door is opening the answer of the first", async () => {
    const sdk = await init({ userId: 1, rooms: localRooms(host!.url), latency: 60 }), { join, reconnect } = sdk.multiplayer!, a = newCode();
    const one = join("world", world(a, "A")), two = join("world", world(newCode()));
    await expect(reconnect("world", "some:ticket")).rejects.toMatchObject({ code: "multiplayer_join_in_progress" });
    expect(await two).toBe(await one); await quiet(await one).leave();
    const no = join("world", world(newCode())), also = join("world", world(a));
    await expect(no).rejects.toThrow("world_not_found"); await expect(also).rejects.toThrow("world_not_found");
  });
  it("holds the seats of the friends where the leader stands, keeps everybody else waiting until there is such a room, and ends it with the party", async () => {
    const parties = new MockParties(), rooms = () => localRooms(host!.url), ann = await init({ userId: 1, parties, rooms: rooms() }), bo = await init({ userId: 2, parties, rooms: rooms() }), cy = await init({ userId: 3, parties, rooms: rooms() });
    const a = newCode(), home = quiet(await ann.multiplayer!.join("world", world(a, "A"))), here = quiet(await cy.multiplayer!.join("world", world(a)));
    const heard: (SdkParty["launch"] | null)[] = []; bo.social!.onPartyChange!((p) => heard.push(p?.launch ?? null));
    parties.open(1); parties.accept(2); parties.accept(3);
    // The start is news before the room is.
    expect(heard.filter((l) => l).slice(0, 2)).toMatchObject([{ status: "joining" }, { status: "ready", roomId: home.roomId }]); expect(heard.find((l) => l)?.roomId).toBeUndefined();
    expect([parties.seat(2), parties.seat(3), parties.seat(1)]).toEqual([{ roomId: home.roomId }, null, null]);  // whoever is there needs no seat
    const his = quiet(await bo.multiplayer!.join("world", world(newCode(), "His own")));
    expect([his.roomId, parties.seat(2)]).toEqual([home.roomId, null]);
    let ended = 0; for (const r of [home, his, here]) r.onLeave(() => { ended++; });
    parties.end(); await until("the room of the party empty", () => ended === 3);

    parties.open(1); parties.accept(2);
    let let_in = false; const wait = bo.multiplayer!.join("world", world(a)).then((r) => { let_in = true; return r as Room; });
    await sleep(200); expect(let_in).toBe(false);
    const next = await ann.multiplayer!.join("world", world(newCode(), "Next")) as Room; expect((await wait).roomId).toBe(next.roomId);
    parties.end(); await sleep(50);
    parties.open(1); parties.accept(2); const never = bo.multiplayer!.join("world", world(a)); never.catch(() => undefined); await sleep(50); parties.end();
    await expect(never).rejects.toThrow("party_join_cancelled");
  });
});
