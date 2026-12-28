/**
 * A world goes on in another room, and a party starts just then. PlayDrop's SDK takes everybody out of the room they are in at every new start, so a
 * room may end between two friends who come back a moment apart. The page and the rooms are the real ones, PlayDrop is the pretend one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../server/testing/quiet";
import { WorldRoom } from "../server/room";
import { MemoryStore } from "../server/store/memory";
import { sleep, until } from "../server/testing/bots";
import { openHost, type Host } from "../server/testing/host";
import { MockParties } from "../src/platform/testing/mock-party";
import { Page, closePages, inside, met } from "./app-page";

let host: Host | null = null, parties = new MockParties();
/** Keeps what it is given, so that a world outlives its room. */
class Lasting extends MemoryStore { override readonly durable = true; }
const page = (userId: number) => new Page(userId, parties, { url: host!.url }).start();
beforeEach(async () => { parties = new MockParties(); const store = new Lasting(); host = await openHost(0, async () => store, { farewellMs: 200, goneMs: 60_000 }); vi.spyOn(console, "warn").mockImplementation(() => undefined); vi.spyOn(console, "error").mockImplementation(() => undefined); });
afterEach(async () => { await closePages(host); host = null; vi.restoreAllMocks(); });

describe("a party that is started once more in a world with a closed gate", () => {
  it.each([["friend", 2], ["leader", 1]] as const)("brings both in again when the %s hears of it a moment later", async (_who, late) => {
    const { watch } = parties; let slow = 0;
    const open = async (id: number) => { parties.watch = function (fn) { return watch.call(this, () => { if (slow && id === late) setTimeout(fn, slow); else fn(); }); }; const p = await page(id); parties.watch = watch; return p; };
    const ann = await open(1), home = await ann.world("Home"), bo = await open(2); parties.open(1); parties.accept(2); await met(ann, bo);
    expect(ann.friends.play!.lock(true)).toBe(true); await until("the lock", () => bo.friends.crew!.locked); await sleep(300);
    const first = ann.roomId(); slow = 150; ann.rooms.slow = bo.rooms.slow = 400; parties.start();
    await sleep(1500); await met(ann, bo);
    // A friend who is still inside when the leader leaves is the last one there, and the leader is back in the next room before the friend.
    if (late === 2) expect(ann.roomId()).not.toBe(first);
    expect([ann.here(), bo.here(), inside(home), ann.friends.crew!.locked, ann.heard, bo.heard]).toEqual([home, home, ["player1", "player2"], true, [], []]);
  }, 60_000);
});

describe("a friend whose world has moved to another room", () => {
  it("knows that one by its name when PlayDrop names it at a start and it has ended meanwhile", async () => {
    const ann = await page(1), home = await ann.world("Home"), bo = await page(2); parties.open(1); parties.accept(2); await met(ann, bo);
    const first = ann.roomId(); parties.cancel();
    void WorldRoom.open.get(home)!.handOver(); await until("both in the next room", () => [ann, bo].every((p) => p.friends.play?.status === "playing" && p.roomId() !== null && p.roomId() !== first && p.crew === 2), 15_000);
    // PlayDrop asks that room at once. Then it loads the pages anew, which takes longer than the room lives without anybody.
    const room = ann.roomId()!, load: (() => void)[] = [], [a, b] = [ann, bo].map((p) => p.again(undefined, false, new Promise<void>((done) => { load.push(done); })));
    parties.start(); for (const id of [1, 2]) { parties.entered(id, room); parties.left(id, room); }
    void WorldRoom.open.get(home)!.handOver(); await until("the old room gone", () => inside(home) === null);
    load[0](); await sleep(400); load[1](); const pages = [await a, await b];
    // Half as long as a friend goes on knocking at a room that does not answer.
    await met(...pages); expect([parties.of(2)!.launch!.roomId, pages.map((p) => p.here()), pages.flatMap((p) => p.heard)]).toEqual([room, [home, home], []]);
  }, 60_000);
});
