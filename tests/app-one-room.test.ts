/**
 * From one shared world to another with the pretend PlayDrop in between, which keeps one room for each page as the real one does: whoever joins while in
 * a room gets that one, and whoever joins while a door is opening gets the answer of the first. The rooms are real.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../server/testing/quiet";
import { MemoryStore } from "../server/store/memory";
import { sleep, until } from "../server/testing/bots";
import { openHost, type Host } from "../server/testing/host";
import type { Command } from "../src/contract";
import { FIRST_BAR } from "../src/app/session";
import type { Refusal } from "../src/net";
import { MockParties } from "../src/platform/testing/mock-party";
import type { MockOptions } from "../src/platform/testing/mock-playdrop";
import { NO_INPUT } from "../src/sim";
import type { World } from "../src/world";
import { Page, closePages, everywhere, inside, met } from "./app-page";

let host: Host | null = null, parties = new MockParties();
/** Keeps what it is given, so that a world outlives its room. */
class Lasting extends MemoryStore { override readonly durable = true; }
const page = (userId: number, o: MockOptions = {}, link?: string) => new Page(userId, parties, { url: host!.url, ...o }).start(link);
/** Walks for so many steps, after it has done what `commands` say. */
const walk = async (p: Page, steps: number, ...commands: Command[]) => {
  const { sim, world } = p.friends.play!;
  for (let i = 0; i < steps; i++) { (world as World).load(sim.player.x, sim.player.z, 2); sim.step({ ...NO_INPUT, moveZ: 1, yaw: 0.8 }, i ? [] : commands); await sleep(16); }
};
/** What the player carries and where it stands. */
const maker = (p: Page) => { const { x, y, z, slots } = p.friends.play!.sim.player; return { at: [x, y, z].map((v) => Math.round(v * 2) / 2), bag: slots.map((s) => s && `${s.count} ${s.item}`).filter(Boolean) }; };
const at = (p: Page, code: string) => until(`page ${p.userId} in ${code}`, () => p.at === "shared" && p.here() === code && p.friends.play!.status === "playing", 15_000);

beforeEach(async () => { parties = new MockParties(); const store = new Lasting(); host = await openHost(0, async () => store, { farewellMs: 200, goneMs: 60_000 }); vi.spyOn(console, "warn").mockImplementation(() => undefined); vi.spyOn(console, "error").mockImplementation(() => undefined); });
afterEach(async () => { await closePages(host); host = null; vi.restoreAllMocks(); });

describe("a party that starts in a shared world", () => {
  it("keeps its leader there, and brings the friends from the title, from a world of their own and from the leader's side", async () => {
    const [ann, bo, cy, di] = await Promise.all([1, 2, 3, 4].map((id) => page(id))), home = await ann.world("Home"), his = await bo.world("His");
    di.course.enter({ code: home }); await at(di, home);
    parties.open(1); for (const id of [2, 3, 4]) parties.accept(id);
    await met(ann, bo, cy, di); await sleep(400);
    expect([ann, bo, cy, di].map((p) => p.here())).toEqual([home, home, home, home]);
    // Neither the leader nor the friend at their side has knocked once more, and nobody is left in the friend's own world.
    expect([ann.joins, di.joins, bo.joins, cy.joins]).toEqual([1, 1, 2, 1]); expect(inside(his) ?? []).toEqual([]); expect(inside(home)).toHaveLength(4);
    expect([ann, bo, cy, di].flatMap((p) => p.heard)).toEqual([]); expect(bo.friends.worlds.map((w) => w.name)).toEqual(["Home", "His"]);
  }, 300_000);
  it("leaves everybody where they are when it ends, and starts again in the same world", async () => {
    const ann = await page(1), bo = await page(2), home = await ann.world("Home"); await bo.world("His");
    parties.open(1); parties.accept(2); await met(ann, bo);
    // PlayDrop's SDK leaves the party's room by itself, for everybody. The game comes back into its world alone.
    const retries = () => [ann, bo].map((p) => p.mock.count("reconnect"));
    const before = retries();
    parties.end(); await sleep(300); await Promise.all([at(ann, home), at(bo, home)]); await met(ann, bo);
    expect(retries(), "an explicit exit releases the old seats").toEqual(before);
    parties.open(1); parties.accept(2); await sleep(300); await met(ann, bo); expect([ann.here(), bo.here()]).toEqual([home, home]);
    parties.start(); await sleep(300); await met(ann, bo); expect([ann.here(), bo.here(), inside(home)?.length]).toEqual([home, home, 2]);
    expect([ann.heard, bo.heard, bo.told]).toEqual([[], [], []]);
  }, 300_000);
  it("costs a friend nothing when it is called off before it has its room", async () => {
    const bo = await page(2), his = await bo.world("His"), { joins } = bo;
    parties.open(1); parties.accept(2); await until("Bo on the way", () => bo.at === "knocking"); await sleep(300);
    expect([bo.friends.play?.status, inside(his)]).toEqual(["playing", ["player2"]]);
    parties.cancel(); expect([bo.at, bo.here(), bo.told, bo.joins]).toEqual(["shared", his, ["partyOver"], joins]);
    // Nor when the friend goes back by themselves. That start is answered then, also once it has its room.
    parties.start(); await until("Bo on the way again", () => bo.at === "knocking"); await sleep(150); bo.course.giveUp(); expect([bo.at, bo.here()]).toEqual(["shared", his]);
    const ann = await page(1); await until("Ann in the party's world", () => ann.at === "shared"); await sleep(300);
    expect([bo.at, bo.here(), bo.friends.play?.status, bo.joins, inside(his)]).toEqual(["shared", his, "playing", joins, ["player2"]]);
  }, 300_000);
  it("whose room is full sends the friend back into their own world", async () => {
    const ann = await page(1), bo = await page(2), his = await bo.world("His"); await ann.world("Home");
    bo.rooms.no = { why: "room_full", times: 1 }; bo.says.refused = false;
    parties.open(1); parties.accept(2); await until("the no", () => bo.heard.length === 1); await at(bo, his);
    expect([bo.heard, bo.asked, inside(his)]).toEqual([["room_full"], ["refused"], ["player2"]]);
    await sleep(500); expect([bo.at, bo.here()]).toEqual(["shared", his]);
  }, 300_000);
});

describe("an invitation that is answered in a shared world", () => {
  it("leads into the other one, and the first keeps the maker, the bag and the place", async () => {
    const ann = await page(1), bo = await page(2), a = await ann.world("A"), b = await bo.world("B");
    const first = maker(ann); await walk(ann, 60, { type: "take", item: FIRST_BAR[0], count: 7 }); await sleep(300);
    const before = maker(ann); expect(before.bag.length).toBeGreaterThan(0); expect(before.at).not.toEqual(first.at);
    ann.says.invite = true; ann.course.link({ kind: "room", room: b });
    await at(ann, b); await met(ann, bo);
    expect([ann.asked, ann.heard, ann.rooms.most]).toEqual([["invite"], [], 1]); expect(inside(a) ?? []).toEqual([]);
    ann.course.leave(); ann.course.enter({ code: a }); await at(ann, a);
    expect(maker(ann)).toEqual(before); expect(ann.friends.crew!.owner).toBe(true);
  }, 300_000);
  it("has left the first room before the second is asked", async () => {
    const ann = await page(1), bo = await page(2), a = await ann.world("A"), b = await bo.world("B"), seen: (string[] | null)[] = [], { join } = ann.rooms;
    ann.rooms.join = (...x) => { seen.push(inside(a)); return join(...x); };
    ann.course.enter({ code: b }); await at(ann, b);
    expect(seen.map((s) => s ?? [])).toEqual([[]]);
  }, 300_000);
});

describe("a gate that stays shut for somebody from a shared world", () => {
  /** Ways a real room says no. Each gets the owner of the other world and gives the code to knock at. */
  const REAL: [Refusal, (bo: Page, b: string, ann: Page) => Promise<string>][] = [
    ["world_not_found", async () => "ABCDEFGH"],
    ["world_locked", async (bo, b) => { bo.friends.play!.lock(true); await until("the lock", () => bo.friends.crew!.locked); return b; }],
    ["world_removed", async (bo, b) => { bo.friends.play!.removeWorld(); await until("the end of it", () => bo.at === "title"); return b; }],
    ["kicked", async (bo, b, ann) => { const { friends } = bo; const cy = ann; cy.course.enter({ code: b }); await at(cy, b); await until("both", () => friends.crew!.members.length === 2); friends.play!.sendAway(friends.crew!.members.find((m) => !m.you)!.id); await until("outside", () => cy.at === "title"); cy.heard.length = 0; cy.hush(); return b; }],
  ];
  for (const [why, shut] of REAL) it(`says ${why}, and leads back by the code of the first`, async () => {
    const ann = await page(1), bo = await page(2), b = await bo.world("B"), code = await shut(bo, b, ann), a = await ann.world("A");
    ann.says.refused = why === "kicked" || why === "world_removed";
    ann.course.enter({ code }); await until("the no", () => ann.heard.length === 1); await at(ann, a);
    expect([ann.heard, inside(a), ann.rooms.most]).toEqual([[why], ["player1"], 1]);
  }, 300_000);
  /** What takes too long to bring about with real rooms, in the words they use. */
  const SAID: Refusal[] = ["room_full", "storage_down", "storage_full", "old_land", "version_mismatch", "bad_request", "world_busy"];
  for (const why of SAID) it(`says ${why}, and leads back by the code of the first`, async () => {
    const ann = await page(1), bo = await page(2), b = await bo.world("B"), a = await ann.world("A");
    ann.rooms.no = { why, times: why === "world_busy" ? 5 : 1 }; ann.says.refused = why === "old_land" || why === "storage_full";
    ann.course.enter({ code: b }); await until("the no", () => ann.heard.length === 1, 20_000); await at(ann, a);
    expect([ann.heard, inside(a), inside(b), ann.rooms.most, ann.reloads]).toEqual([[why], ["player1"], ["player2"], 1, 0]);
  }, 300_000);
  it("says that nothing can be reached, and finds back as soon as the line is there", async () => {
    const ann = await page(1), bo = await page(2), b = await bo.world("B"), a = await ann.world("A");
    ann.rooms.no = { why: "Failed to fetch", times: 7 }; ann.says.refused = false;
    ann.course.enter({ code: b }); await until("the no", () => ann.heard.length === 1, 20_000);
    expect(ann.heard).toEqual(["unreachable"]); await at(ann, a);
  }, 300_000);
  it("leaves the title and the list of worlds when the first is shut as well", async () => {
    const ann = await page(1), bo = await page(2), cy = await page(3), a = await ann.world("A"), b = await bo.world("B");
    cy.course.enter({ code: a }); await at(cy, a); await cy.world("C"); cy.course.leave(); cy.course.enter({ code: a }); await at(cy, a);
    bo.friends.play!.lock(true); await until("the lock", () => bo.friends.crew!.locked);
    cy.course.enter({ code: b }); await until("the card", () => cy.heard.length === 1);
    ann.friends.play!.removeWorld(); await until("the end of A", () => ann.at === "title");
    cy.answer(false); await until("the second no", () => cy.heard.length === 2); cy.answer(true); await sleep(300);
    expect([cy.at, cy.heard, cy.here(), cy.friends.worlds.map((w) => w.name)]).toEqual(["title", ["world_locked", "world_removed"], null, ["C"]]);
  }, 300_000);
});

describe("one knock after the other", () => {
  it("lets go of a gate that opens after the player has gone back, and only then asks for the next", async () => {
    const [ann, bo, cy] = await Promise.all([1, 2, 3].map((id) => page(id))), a = await ann.world("A"), b = await bo.world("B");
    cy.rooms.slow = 500;
    cy.course.enter({ code: a }); await sleep(150); cy.course.giveUp(); expect(cy.at).toBe("title");
    cy.course.enter({ code: b }); await at(cy, b); await sleep(300);
    expect([cy.stood, cy.heard, cy.rooms.most, inside(a), inside(b)]).toEqual([[b], [], 1, ["player1"], ["player2", "player3"]]);
  }, 300_000);
  it("keeps the no of the first gate from the second", async () => {
    const bo = await page(2), cy = await page(3), b = await bo.world("B"); cy.rooms.slow = 400;
    cy.course.enter({ code: "ABCDEFGH" }); await sleep(100); cy.course.giveUp(); cy.course.enter({ code: b }); await at(cy, b);
    expect([cy.heard, cy.asked]).toEqual([[], []]);
  }, 300_000);
  it("never asks a gate that was called off before its turn", async () => {
    const [ann, bo, cy, di] = await Promise.all([1, 2, 3, 4].map((id) => page(id))), a = await ann.world("A"), b = await bo.world("B"), c = await cy.world("C"); di.rooms.slow = 400;
    for (const code of [a, c, a, c]) { di.course.enter({ code }); await sleep(40); di.course.giveUp(); }
    di.course.enter({ code: b }); await at(di, b); await sleep(300);
    expect([di.joins, di.rooms.most, di.stood]).toEqual([2, 1, [b]]); expect(everywhere()).toEqual(["player1", "player2", "player3", "player4"]);
  }, 300_000);
  it("takes the player home from a gate that is still opening, and home once more is the title", async () => {
    const ann = await page(1), bo = await page(2), b = await bo.world("B"), a = await ann.world("A"); ann.rooms.slow = 400;
    ann.course.enter({ code: b }); await sleep(100); ann.course.giveUp(); await at(ann, a); await sleep(300);
    expect([inside(a), inside(b), ann.heard, ann.rooms.most]).toEqual([["player1"], ["player2"], [], 1]);
    ann.course.enter({ code: b }); await sleep(100); ann.course.giveUp(); await sleep(50); ann.course.giveUp(); await sleep(1500);
    expect([ann.at, ann.friends.play, everywhere()]).toEqual(["title", null, ["player2"]]);
  }, 300_000);
  it("frees a friend at once who no longer waits for a leader that never comes, and wastes no seat on it", async () => {
    const cy = await page(3), bo = await page(2), b = await bo.world("B"); bo.course.leave(); await sleep(300); parties.open(1); parties.accept(3);
    await until("Cy on the way", () => cy.at === "knocking"); await sleep(300); expect(cy.joins).toBe(0); cy.ahead = 21_000;      // so long nobody asks PlayDrop
    await until("the seat asked for", () => cy.joins === 1); cy.course.giveUp(); expect(cy.at).toBe("title");
    cy.course.enter({ code: b }); await sleep(500); expect(cy.at).toBe("knocking");      // PlayDrop still holds the first question
    parties.cancel(); await at(cy, b); expect(cy.heard).toEqual([]);
  }, 300_000);
});

describe("something breaks in the middle of the change", () => {
  it("the page is loaded again at the closed gate, under the card, or when the second world has just let us in", async () => {
    const bo = await page(2), b = await bo.world("B"); let ann = await page(1); const a = await ann.world("A");
    ann.rooms.slow = 3000; ann.course.enter({ code: b }); await until("A empty", () => !(inside(a) ?? []).length); await sleep(200);
    ann = await ann.again(); await at(ann, a); expect([ann.asked, inside(b)]).toEqual([[], ["player2"]]);
    ann.rooms.no = { why: "room_full", times: 1 }; ann.course.enter({ code: b }); await until("the card", () => ann.heard.length === 1);
    ann = await ann.again(); await at(ann, a);
    ann.course.enter({ code: b }); await until("the note of B", () => ann.ticket === b);
    ann = await ann.again(); await at(ann, b); await sleep(300); expect(everywhere()).toEqual(["player1", "player2"]);
  }, 300_000);
  it("the page is loaded again on the way to a party, before and after its gate has opened", async () => {
    const ann = await page(1); let bo = await page(2); const his = await bo.world("His"), home = await ann.world("Home"); bo.rooms.slow = 2000;
    parties.open(1); parties.accept(2); await until("Bo has left", () => !(inside(his) ?? []).length); await sleep(100);
    bo = await bo.again(); await met(ann, bo); expect(bo.here()).toBe(home);
    bo = await bo.again(); await met(ann, bo); await sleep(300); expect([bo.here(), inside(home)?.length, bo.heard]).toEqual([home, 2, []]);
  }, 300_000);
  it("the line goes down while we stand between the two", async () => {
    const ann = await page(1), bo = await page(2), b = await bo.world("B"), a = await ann.world("A");
    // The room never hears the goodbye, and nothing answers for a while.
    const { link } = ann.friends.play as unknown as { link: { connection: { close(): void } } }; link.connection.close();
    ann.rooms.no = { why: "Failed to fetch", times: 3 }; ann.says.refused = false;
    ann.course.enter({ code: b }); await at(ann, b); await sleep(300);
    expect(ann.heard).toEqual([]); expect(inside(b)).toEqual(["player1", "player2"]); expect((inside(a) ?? []).filter((n) => !n.includes("away"))).toEqual([]);
  }, 300_000);
  it("PlayDrop hands a page that was loaded again the place in another world than the one it asks for", async () => {
    const ann = await page(1), bo = await page(2), cy = await page(3), a = await ann.world("A"), b = await bo.world("B");
    cy.course.enter({ code: a }); await at(cy, a); const seat = cy.roomId()!, { join } = cy.rooms; cy.course.leave(); await sleep(200);
    let given = 0; cy.rooms.join = (who, room, options, roomId) => join(who, room, given++ ? options : { key: a }, given === 1 ? seat : roomId);
    cy.course.enter({ code: b }); await at(cy, b); await sleep(300);
    expect([given, cy.stood, inside(a), cy.heard]).toEqual([2, [a, b], ["player1"], []]);
  }, 300_000);
});
