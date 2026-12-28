/**
 * The seat PlayDrop holds in the party's room is stronger than any code: the next knock of the page leads there, whatever world it names. And a page that is
 * loaded again may get its old place back in the same way. So these tests go to and from a party at bad moments, and look where everybody really stands.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../server/testing/quiet";
import { WorldRoom } from "../server/room";
import { MemoryStore } from "../server/store/memory";
import { sleep, until } from "../server/testing/bots";
import { openHost, type Host } from "../server/testing/host";
import type { Gate } from "../src/app/course";
import { MockParties } from "../src/platform/testing/mock-party";
import type { MockOptions } from "../src/platform/testing/mock-playdrop";
import type { World } from "../src/world";
import { Page, closePages, everywhere, inside, met } from "./app-page";

let host: Host | null = null, parties = new MockParties();
/** Keeps what it is given, so that a world outlives its room. */
class Lasting extends MemoryStore { override readonly durable = true; }
const page = (userId: number, o: MockOptions = {}) => new Page(userId, parties, { url: host!.url, ...o }).start();
const at = (p: Page, code: string) => until(`page ${p.userId} in ${code}`, () => p.at === "shared" && p.here() === code && p.friends.play!.status === "playing", 15_000);
/** The page and its room agree about the land. Every new world has another seed. */
const sameLand = (p: Page) => (p.friends.play!.world as World).seed === (WorldRoom.open.get(p.here()!) as unknown as { sim: { land: { seed: number } } }).sim.land.seed;
const fresh = (name: string): Gate => ({ fresh: { name, seed: null, mode: "workshop" } });

beforeEach(async () => { parties = new MockParties(); const store = new Lasting(); host = await openHost(0, async () => store, { farewellMs: 200, goneMs: 60_000 }); vi.spyOn(console, "warn").mockImplementation(() => undefined); vi.spyOn(console, "error").mockImplementation(() => undefined); });
afterEach(async () => { await closePages(host); host = null; vi.restoreAllMocks(); });

describe("a friend who has gone back from the party", () => {
  it.each(["title", "shared"] as const)("is still invited, and comes to where its leader stands (from the %s)", async (from) => {
    const ann = await page(1), home = await ann.world("Home"), bo = await page(2); if (from === "shared") await bo.world("His");
    // Before the knock has gone out.
    parties.open(1); parties.accept(2); await until("Bo on the way", () => bo.at === "knocking"); bo.course.giveUp();
    expect(bo.at).toBe(from); await sleep(300); if (from === "shared") bo.course.leave();
    bo.course.enter({ code: bo.course.waiting! }); await met(ann, bo);
    expect([bo.here(), bo.heard, bo.told, bo.course.waiting]).toEqual([home, [], [], null]);
  }, 60_000);
  it("while the door was opening has used up the only seat, and finds in all the same", async () => {
    const ann = await page(1), home = await ann.world("Home"), bo = await page(2); bo.rooms.slow = 400;
    parties.open(1); parties.accept(2); await until("the knock", () => bo.rooms.now === 1); bo.course.giveUp(); expect(bo.at).toBe("title");
    await until("nobody but Ann", () => parties.seat(2) === null && bo.rooms.now === 0); await until("Bo to have left", () => inside(home)!.length === 1);
    bo.course.enter({ code: bo.course.waiting! }); await met(ann, bo); expect([bo.here(), bo.heard]).toEqual([home, []]);
  }, 60_000);
  it.each([["title", ""], ["shared", ""], ["title", " and a reload of the page"], ["shared", " and a reload of the page"]])("once they were let in has used it up too, and finds in from wherever they went (from the %s%s)", async (from, reload) => {
    const ann = await page(1), home = await ann.world("Home"); let bo = await page(2); const his = from === "shared" ? await bo.world("His") : null; bo.draws = 700;
    parties.open(1); parties.accept(2); await until("the door open", () => bo.at === "knocking" && bo.here() === home); bo.course.giveUp();
    if (his) await at(bo, his); await until("nobody but Ann", () => inside(home)!.length === 1); expect(parties.seat(2)).toBeNull();
    // A page that is loaded again follows the start that still stands by itself.
    if (reload) bo = await bo.again(); else { if (his) bo.course.leave(); bo.course.enter({ code: bo.course.waiting! }); }
    await met(ann, bo); expect([bo.here(), bo.heard, bo.told]).toEqual([home, [], []]);
  }, 60_000);
  it("is still invited after the party's world was full", async () => {
    const ann = await page(1), home = await ann.world("Home"), bo = await page(2); bo.rooms.no = { why: "room_full", times: 1 }; bo.says.refused = false;
    parties.open(1); parties.accept(2); await until("the no", () => bo.heard.length === 1); await until("the title", () => bo.course.waiting !== null);
    bo.course.enter({ code: bo.course.waiting! }); await met(ann, bo); expect(bo.here()).toBe(home);
  }, 60_000);
  it.each(["the room hands over to the next", "the line is lost for long"])("keeps their own world and its land when %s", async (how) => {
    const ann = await page(1), bo = await page(2), his = await bo.world("His"); await ann.world("Home");
    parties.open(1); parties.accept(2); await until("Bo on the way", () => bo.at === "knocking"); bo.course.giveUp(); expect([bo.at, bo.here()]).toEqual(["shared", his]);
    expect(parties.seat(2)).not.toBeNull(); const { play } = bo.friends;
    if (how.startsWith("the room")) void WorldRoom.open.get(his)!.handOver(); else void (play as unknown as { link: { leave(consented: boolean): Promise<unknown> } }).link.leave(false);
    await until("Bo's line gone", () => play!.status !== "playing"); await at(bo, his); await sleep(300);
    expect([bo.friends.play === play, bo.friends.crew!.name, sameLand(bo), inside(his), bo.heard]).toEqual([true, "His", true, ["player2"], []]);
  }, 60_000);
  it("is told so when PlayDrop leads them to the party every time, and never stands on the wrong land", async () => {
    parties.seatsAgain = true;
    const ann = await page(1), bo = await page(2), his = await bo.world("His"), home = await ann.world("Home"); bo.says.refused = true;
    parties.open(1); parties.accept(2); await until("Bo on the way", () => bo.at === "knocking"); bo.course.giveUp(); expect(bo.here()).toBe(his);
    void WorldRoom.open.get(his)!.handOver();
    // The visit ends with words for somebody who was inside. Trying again leads to the party, and that is said as well.
    await until("the end of the visit", () => bo.heard.length === 1); await met(ann, bo);
    expect([bo.heard, bo.told, bo.here(), sameLand(bo)]).toEqual([["unreachable"], ["withParty"], home, true]);
  }, 60_000);
});

describe("whoever wants to leave the party's world", () => {
  const ways: [string, (his: string) => Gate, string][] = [["their own", (his) => ({ code: his }), "His"], ["a new", () => fresh("New"), "New"], ["a brought", () => ({ bring: "w1" }), "Brought"]];
  it.each(ways)("comes to %s one", async (_what, gate, name) => {
    const ann = await page(1), bo = await page(2), his = await bo.world("His"); await ann.world("Home");
    parties.open(1); parties.accept(2); await met(ann, bo); bo.course.leave(); bo.course.enter(gate(his));
    await until("the other world", () => bo.at === "shared"); expect([bo.friends.crew!.name, bo.told, bo.heard]).toEqual([name, [], []]);
  }, 60_000);
  it.each(ways)("is told when PlayDrop leads back to the party instead of to %s one", async (_what, gate) => {
    parties.seatsAgain = true;
    const ann = await page(1), bo = await page(2), his = await bo.world("His"), home = await ann.world("Home");
    parties.open(1); parties.accept(2); await met(ann, bo); expect(bo.told).toEqual([]); bo.course.leave(); bo.course.enter(gate(his));
    await met(ann, bo); expect([bo.here(), bo.told, bo.heard]).toEqual([home, ["withParty"], []]);
    // The page knows now which start it is in, so nothing pulls it back again.
    bo.course.leave(); await sleep(400); expect(bo.at).toBe("title");
  }, 60_000);
});

describe("the party's world is the one we came from", () => {
  it("and PlayDrop leads back there although we asked for our own: we are told, also when there is news of the party just then", async () => {
    parties.seatsAgain = true;
    const ann = await page(1), bo = await page(2), his = await bo.world("His"), home = await ann.world("Home");
    parties.open(1); parties.accept(2); await met(ann, bo); const before = bo.joins; bo.draws = 500; bo.course.enter({ code: his });
    await until("the second time", () => bo.joins === before + 2 && bo.here() === home); expect(bo.at).toBe("knocking"); parties.invite(3);
    await until("the word", () => bo.told.length === 1); await met(ann, bo); expect([bo.here(), bo.told, bo.heard]).toEqual([home, ["withParty"], []]);
  }, 60_000);
});

describe("a friend who follows the party", () => {
  it("does not stay in a stranger's world that PlayDrop leads them into, and still finds in", async () => {
    const ann = await page(1), home = await ann.world("Home"), bo = await page(2), cy = await page(3), hers = await cy.world("Hers"), { join } = bo.rooms; let wrong = 1;
    bo.rooms.join = (who, name, options, room) => (wrong-- > 0 ? join(who, name, { key: hers }, null) : join(who, name, options, room));
    parties.open(1); parties.accept(2); await met(ann, bo); expect([wrong < 0, bo.stood, bo.heard, bo.told, inside(hers)]).toEqual([true, [home], [], [], ["player3"]]);
  }, 60_000);
});

describe("a door that stays shut on the way to a party", () => {
  it("is not waited for behind the own one: the party's start comes first, and then there is a word and a way on", async () => {
    const ann = await page(1), bo = await page(2), his = await bo.world("His"); await ann.world("Home"); bo.says.refused = false;
    bo.rooms.no = { why: "gone", times: Infinity }; bo.course.enter({ code: "BCDFGHJK" }); await until("the way back", () => bo.heard.length === 1 && bo.at === "knocking"); await sleep(300);
    parties.open(1); parties.accept(2); await until("the word about the party", () => bo.heard.length === 2, 15_000); expect(bo.heard[1]).toBe("late");
    // Their own world is still noted, and opens as soon as there is a line again.
    await until("the way back once more", () => bo.at === "knocking"); bo.rooms.no = null; parties.end(); await until("Bo home", () => bo.at === "shared", 15_000); expect(bo.here()).toBe(his);
  }, 60_000);
  it("is given up soon when the party has its room, and its next start leads in", async () => {
    const ann = await page(1), bo = await page(2); await ann.world("Home"); parties.open(1); parties.accept(2);
    // The page was loaded again at the moment it took its seat: nobody has told it the code of that world.
    const room = ann.roomId()!; parties.entered(2, room); parties.left(2, room); expect(parties.seat(2)).toBeNull();
    await until("a knock", () => bo.joins > 0); await sleep(500); expect(bo.heard).toEqual([]); bo.ahead = 21_000; await until("the word", () => bo.heard.length === 1); expect(bo.heard).toEqual(["late"]);
    parties.start(); await met(ann, bo);
  }, 60_000);
});

describe("a page that was loaded again", () => {
  it.each([["a code", ""], ["a new world", "New"], ["a brought world", "Brought"]])("is not put into its old world when it asks for %s", async (_what, name) => {
    parties.returns = true;
    const bo = await page(2), b = await bo.world("B"), first = await page(1), a = await first.world("A"), ann = await first.again(undefined, true);
    ann.course.enter(name === "New" ? fresh("New") : name ? { bring: "w1" } : { code: b });
    await until("a world", () => ann.at === "shared"); await sleep(200);
    expect([ann.friends.crew!.name, ann.joins, ann.stood.includes(a), ann.told, ann.heard]).toEqual([name || "B", 2, false, [], []]);
  }, 60_000);
  it("hears that nothing can be reached when PlayDrop gives it the old place every time", async () => {
    const ann = await page(1), a = await ann.world("A"), bo = await page(2), b = await bo.world("B"), cy = await page(3), { join } = cy.rooms;
    cy.rooms.join = (who, room) => join(who, room, { key: a }, null); cy.says.refused = false; cy.course.enter({ code: b });
    await until("the no", () => cy.heard.length === 1); await sleep(500);
    expect([cy.heard, cy.at, cy.joins, cy.stood, inside(a)]).toEqual([["unreachable"], "title", 2, [], ["player1"]]);
  }, 60_000);
  it("leaves the party's room like everybody else when the party ends, and comes back alone", async () => {
    const ann = await page(1), home = await ann.world("Home"); let bo = await page(2);
    parties.open(1); parties.accept(2); await met(ann, bo); bo = await bo.again(); await met(ann, bo);
    const seen: string[] = []; bo.friends.play!.on("status", (s) => seen.push(s)); parties.end();
    await until("Bo back", () => seen.includes("playing")); await met(ann, bo); expect([bo.here(), seen[0], bo.heard]).toEqual([home, "reconnecting", []]);
  }, 60_000);
  it("on the way to a party finds in although its old world was asked for first", async () => {
    const ann = await page(1), home = await ann.world("Home"); let bo = await page(2); await bo.world("His"); bo.rooms.slow = 2000;
    parties.open(1); parties.accept(2); await until("the knock", () => bo.rooms.now === 1); expect(parties.seat(2)).not.toBeNull();
    // PlayDrop tells of the party while the way back is being knocked at, which has already used the seat.
    bo = await bo.again(); await met(ann, bo); expect([bo.here(), bo.heard, bo.told]).toEqual([home, [], []]);
  }, 60_000);
});

describe("a leader who takes a while", () => {
  it("costs a friend nothing, however long it is", async () => {
    const bo = await page(2), his = await bo.world("His"), { joins } = bo;
    parties.open(1); parties.accept(2); await until("Bo on the way", () => bo.at === "knocking"); bo.ahead = 10 * 60_000; await sleep(400);
    expect([bo.at, bo.friends.play?.status, inside(his), bo.joins]).toEqual(["knocking", "playing", ["player2"], joins]);
    bo.course.giveUp(); expect([bo.at, bo.here(), bo.course.waiting !== null]).toEqual(["shared", his, true]);
  }, 60_000);
  it("is waited for while there is still a question to answer, and then everybody meets", async () => {
    const ann = await page(1), bo = await page(2); await bo.world("His"); ann.course.open("w1"); await until("the solo world", () => ann.at === "solo");
    parties.open(1); parties.accept(2); await until("the question", () => ann.asked.includes("bring")); bo.ahead = 10 * 60_000; await sleep(400);
    ann.answer(true); await met(ann, bo); expect([ann.friends.crew!.name, bo.heard]).toEqual(["Brought", []]);
  }, 60_000);
  it("is not known to be there on hosts that never say so, and there a friend goes after a while", async () => {
    parties.tells = parties.names = false;
    const ann = await page(1), home = await ann.world("Home"), bo = await page(2), his = await bo.world("His"), cy = await page(3);
    parties.open(1); parties.accept(2); parties.accept(3); await met(ann, cy);           // whoever has nothing to lose goes soon
    expect([bo.at, bo.here(), inside(his)]).toEqual(["knocking", his, ["player2"]]);
    bo.ahead = 21_000; await met(ann, bo, cy); expect(bo.here()).toBe(home);
  }, 60_000);
});

describe("a party that is started once more", () => {
  it.each(["title", "solo"] as const)("while its leader's gate is still opening brings everybody together (from the %s)", async (from) => {
    const ann = await page(1), bo = await page(2), cy = await page(3); await cy.world("Hers"); ann.says.bring = true;
    if (from === "solo") { ann.course.open("w1"); await until("the solo world", () => ann.at === "solo"); }
    ann.rooms.slow = 900; parties.open(1); parties.accept(2); parties.accept(3);
    await until("the knock", () => ann.rooms.now === 1); await sleep(200); parties.start(); await sleep(100); parties.start();
    await met(ann, bo, cy); await sleep(300); await met(ann, bo, cy);
    expect([ann.joins, everywhere(), [ann, bo, cy].flatMap((p) => p.heard), ann.told]).toEqual([1, ["player1", "player2", "player3"], [], []]);
    if (from === "solo") expect(ann.friends.crew!.name).toBe("Brought");
  }, 60_000);
  it.each(["leader", "friend"])("with pages that are loaded anew meets in the world it was in, although PlayDrop names the room of before (the %s is back first)", async (first) => {
    const ann = await page(1), home = await ann.world("Home"), bo = await page(2); parties.open(1); parties.accept(2); await met(ann, bo);
    // PlayDrop asks the rooms at once. Then it loads the pages, which takes longer than a room lives without anybody.
    const room = ann.roomId()!, load: (() => void)[] = [], [a, b] = [ann, bo].map((p) => p.again(undefined, false, new Promise<void>((done) => { load.push(done); })));
    parties.start(); for (const id of [1, 2]) { parties.entered(id, room); parties.left(id, room); } void WorldRoom.open.get(home)!.handOver(); await until("the old room gone", () => inside(home) === null);
    if (first === "friend") load.reverse(); load[0](); await sleep(400); load[1]();
    const pages = [await a, await b]; await met(...pages); await sleep(600); await met(...pages); expect(parties.of(2)!.launch!.roomId).toBe(room); expect(ann.roomId()).not.toBe(room);
    expect([pages.map((p) => p.stood), pages.flatMap((p) => [...p.heard, ...p.told]), inside(home)]).toEqual([[[home], [home]], [], ["player1", "player2"]]);
  }, 60_000);
  it("while the friend's line is being mended has its seat used up by that, and the friend finds in all the same", async () => {
    const ann = await page(1), bo = await page(2), home = await ann.world("Home"); parties.open(1); parties.accept(2); await met(ann, bo);
    // PlayDrop leaves the room of the start before, so both lines are mended. The friend's knock for that waits until the leader is back, and while they still
    // think about a question. It is let in just when they set out to follow the new start.
    bo.lasts = () => false; ann.rooms.slow = bo.rooms.slow = 700; parties.start(); await until("the question", () => bo.asked.includes("invite")); await sleep(1000);
    expect([bo.at, bo.friends.play!.status]).toEqual(["shared", "reconnecting"]); bo.answer(true); await met(ann, bo);
    expect([bo.here(), bo.heard, inside(home)]).toEqual([home, [], ["player1", "player2"]]);
  }, 60_000);
  it("while a friend is let in leads that friend to where its leader is then", async () => {
    const ann = await page(1), home = await ann.world("Home"), bo = await page(2); await bo.world("His"); bo.draws = 700;
    parties.open(1); parties.accept(2); await until("the door open", () => bo.here() === home); parties.start();
    await met(ann, bo); expect([bo.here(), everywhere(), bo.heard]).toEqual([home, ["player1", "player2"], []]);
  }, 60_000);
});

describe("going back while the land behind the gate is still being drawn", () => {
  it.each(["title", "solo", "shared"] as const)("leaves that world at once and leads to where we came from (from the %s)", async (from) => {
    const ann = await page(1), bo = await page(2), b = await bo.world("B"); let own: string | null = null;
    if (from === "shared") own = await ann.world("A"); else if (from === "solo") { ann.course.open("w1"); await until("the solo world", () => ann.at === "solo"); }
    ann.draws = 800; ann.course.enter({ code: b }); await until("the door open", () => ann.here() === b); ann.course.giveUp();
    expect([ann.here(), ann.at]).toEqual([null, from === "title" ? "title" : from === "solo" ? "opening" : "knocking"]);
    if (own) await at(ann, own); else await until("home", () => ann.at === from);
    await sleep(900); expect([ann.at, ann.here(), ann.solo, inside(b), ann.heard]).toEqual([from, own, from === "solo" ? "w1" : null, ["player2"], []]);
    // What happens there afterwards does not concern us, and a party asks about a world that is really running.
    if (from !== "solo") return;
    parties.open(1); parties.accept(2); await until("the question", () => ann.asked.includes("bring")); expect(ann.running()).toBe("w1");
  }, 60_000);
  it("is the same when the party is called off just then", async () => {
    const ann = await page(1), home = await ann.world("Home"), bo = await page(2), his = await bo.world("His"); bo.draws = 800;
    parties.open(1); parties.accept(2); await until("the door open", () => bo.here() === home); parties.cancel();
    await at(bo, his); await sleep(900); expect([bo.at, bo.here(), bo.told, inside(home)]).toEqual(["shared", his, ["partyOver"], ["player1"]]);
  }, 60_000);
});

describe("a party's world that lets nobody in", () => {
  it("does not speak for the world a friend comes from, and that opens again when the party is over", async () => {
    const ann = await page(1), home = await ann.world("Home"), bo = await page(2), his = await bo.world("His"); bo.says.refused = false;
    ann.friends.play!.lock(true); await until("the lock", () => ann.friends.crew!.locked);
    parties.open(1); parties.accept(2); await until("the no", () => bo.told.length === 1); await sleep(300);
    expect([bo.heard, bo.told, bo.at, bo.here()]).toEqual([["world_locked"], ["withParty"], "title", null]);
    parties.end(); await at(bo, his); expect([bo.heard, inside(home)]).toEqual([["world_locked"], ["player1"]]);
  }, 60_000);
});
describe("a world that is not being kept", () => {
  beforeEach(async () => { await host!.stop(); host = await openHost(0, async () => { throw new Error("no database"); }, { farewellMs: 200, goneMs: 60_000 }); });
  it("is not left for a party without a word, and goes on after a no", async () => {
    const ann = await page(1), bo = await page(2), a = await ann.world("A"), b = await bo.world("B"); expect(ann.friends.crew!.saved).toBe(false);
    ann.says.invite = false; parties.open(2); parties.accept(1); await until("the question", () => ann.asked.includes("invite")); await sleep(300);
    expect([ann.at, ann.here(), inside(a), ann.asked]).toEqual(["shared", a, ["player1"], ["invite"]]);
    // The leader stays in the own world, and the party still waits when this one is left later.
    expect([bo.at, bo.here(), bo.asked]).toEqual(["shared", b, []]);
    ann.course.leave(); ann.course.enter({ code: ann.course.waiting! }); await met(ann, bo);
  }, 60_000);
  it("is left after a yes, and nobody asks any more when the party is over", async () => {
    const ann = await page(1), bo = await page(2), cy = await page(3), c = await cy.world("C"); await ann.world("A"); await bo.world("B");
    parties.open(2); parties.accept(1); parties.accept(3); await until("the questions", () => ann.asked.length + cy.asked.length === 2); ann.answer(true); await met(ann, bo);
    parties.end(); await until("the word", () => cy.told.length === 1); cy.answer(true); await sleep(300);
    expect([cy.told, cy.at, cy.here(), inside(c)]).toEqual([["partyOver"], "shared", c, ["player3"]]);
  }, 60_000);
});
