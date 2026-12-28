/** What the pages do in a real room: the pack stays right while the room is still answering, and a guest reads the same almanac. */
import { afterEach, expect, it, vi } from "vitest";
import "../server/testing/quiet";
import { Session, type PlayWorld } from "../src/app/session";
import { NO_INPUT } from "../src/sim";
import { waysTo } from "../src/content/recipes";
import { SLOT, type Command, type Stack } from "../src/contract";
import { countOf } from "../src/sim/inventory";
import { slotAt } from "../src/ui/model";
import { Guess } from "../src/ui/pack/guess";
import { Hand } from "../src/ui/pack/hand";
import { gridCells } from "../src/ui/pack/slots";
import { MemoryStore } from "../server/store/memory";
import { WorldRoom } from "../server/room";
import { Bot, until } from "../server/testing/bots";
import { memberOf } from "../server/testing/hall";
import { openHost, type Host } from "../server/testing/host";

let host: Host | null = null;
const bots: Bot[] = [];
afterEach(async () => { await Promise.all(bots.splice(0).map((b) => b.leave())); await host?.stop(); host = null; vi.restoreAllMocks(); });

it("a guest makes a table with quick presses, the page never shows a thing twice, and the guest's almanac counts", async () => {
  const code = Bot.code(), store = new MemoryStore();
  host = await openHost(0, async () => store);
  const join = async (name: string, more = {}) => { const b = await Bot.join(host!.url, name, code, more); bots.push(b); return b; };
  await join("Ann", { create: { seed: 42, mode: "journey", name: "Parts" } });
  const bo = await join("Bo"), room = WorldRoom.open.get(code)!, there = memberOf(room, "Bo"), { slots } = there.maker;
  room.sim.lively = false;
  slots.fill(null); slots[0] = { item: "oak_log", count: 3 };
  const planks = waysTo("oak_planks")[0].id, table = waysTo("crafting_table")[0].id; for (const r of [planks, table]) there.cards.add(r);
  await until("the logs on Bo's screen", () => countOf(bo.sim.player.slots, "oak_log") === 3 && bo.sim.cards.has(table));

  // Exactly the way of the game: the page's hand gives its orders to the session, and that sends them with its ticks.
  const session = new Session({ world: bo.world as unknown as PlayWorld, mode: "journey", sim: bo.sim });
  const view = () => ({ slots: bo.sim.player.slots.slice(0, SLOT.grid), grid: bo.sim.player.slots.slice(SLOT.grid, SLOT.result), open: null });
  const guess = new Guess((n) => slotAt(view() as Parameters<typeof slotAt>[0], n)), orders: string[] = [];
  const send = (c: Command) => { orders.push(c.type); guess.push(c, performance.now(), gridCells("hands")); session.command(c); };
  const hand = new Hand({ at: guess.at, place: "hands", send, cue: () => undefined, now: () => performance.now() });
  // Planks count for a quarter of a log, so nothing that is made or moved changes the sum.
  const worth = (s: Stack | null) => (!s ? 0 : s.item === "oak_log" ? s.count * 4 : s.item === "oak_planks" ? s.count : s.item === "crafting_table" ? s.count * 4 : 0);
  const sum = () => { let n = 0; for (let i = 0; i < SLOT.result; i++) n += worth(guess.at(i)); return n; };
  const seen = new Set<number>(), wait = (what: string, ok: () => boolean) => until(what, () => { session.advance(1 / 60, () => ({ ...NO_INPUT })); guess.settle(performance.now()); seen.add(sum()); return ok(); });
  send({ type: "layRecipe", recipe: planks, all: true }); await wait("the logs in the grid", () => guess.at(SLOT.result)?.item === "oak_planks");
  // Two presses on the result before the room has answered the first, and what came is carried on at once.
  hand.accept(SLOT.result); hand.accept(SLOT.result); await wait("the planks", () => countOf(slots, "oak_planks") === 8 && countOf(bo.sim.player.slots, "oak_planks") === 8);
  const lies = bo.sim.player.slots.findIndex((s, i) => i < SLOT.armor && s?.item === "oak_planks"); hand.accept(lies); hand.accept(20); expect(guess.at(20)).toEqual({ item: "oak_planks", count: 8 }); expect(guess.at(lies)).toBeNull();
  await wait("the planks at their new place", () => slots[20]?.count === 8 && bo.sim.player.slots[20]?.count === 8);
  send({ type: "layRecipe", recipe: table, all: false }); send({ type: "craft", all: false }); await wait("the table", () => countOf(slots, "crafting_table") === 1 && countOf(bo.sim.player.slots, "crafting_table") === 1);
  send({ type: "clearGrid" }); await wait("the grid to be empty", () => slots.slice(SLOT.grid, SLOT.result).every((s) => !s));
  await until("both packs to be the same", () => JSON.stringify(bo.sim.player.slots) === JSON.stringify(slots));
  expect([countOf(slots, "oak_log"), countOf(slots, "oak_planks"), countOf(slots, "crafting_table")]).toEqual([1, 4, 1]);
  // Never more than there is. Less only for a moment, while made things are on their way.
  expect(Math.max(...seen)).toBeLessThanOrEqual(12); expect(orders.filter((o) => o === "craft")).toHaveLength(3);

  // The room counts for a guest, and the guest's page reads it.
  Object.assign(there.stats, { framed: 2, wolves: 1, reaped: 30 });
  const line = (id: string) => bo.sim.almanac().find((e) => e.id === id)!;
  await until("the almanac of the guest", () => line("good_dog").done && line("farmer").done, 10_000);
  expect(line("door_windows")).toMatchObject({ have: 2, need: 3, done: false });
}, 300_000);
