/**
 * The first moments in a shared world on a slow line. Before a page can play its first tick it has to build the land, and on a phone that takes longer than
 * the room is ready to wait in play. The room, the line and the players run on a clock of their own, so every run is the same run.
 */
import { Cable } from "../server/testing/cable";
import { FastClock, cableConnector } from "../server/testing/fast";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MemoryStore } from "../server/store/memory";
import { Bot } from "../server/testing/bots";
import { memberOf } from "../server/testing/hall";
import { openHost, type Host } from "../server/testing/host";
import { WorldRoom } from "../server/room";
import type { SharedSim } from "../server/shared-sim";

// The room sets newcomers down on firm ground, and then there is no fall to disagree about. But whoever comes back to a mended line, or to a place
// that was dug away meanwhile, can begin in the air. So here everybody begins two blocks above the square at the camp.
vi.mock("../server/arrival", async (real) => { const own = await real<typeof import("../server/arrival")>(); return { ...own, arrivalPlace: (sim: SharedSim, seat: number) => { const { y, ...at } = own.wishOf(sim.land.spawn, seat); return { ...at, y: y + 2 }; } }; });

const clock = new FastClock(), bots: Bot[] = [], cables: Cable[] = [];
let host: Host;
const until = async (what: string, test: () => boolean, ms = 8000) => { if (!await clock.run(ms, test)) throw new Error(`waited too long: ${what}`); };
/** Lets time go by until a promise is done. */
async function wait<T>(p: Promise<T>): Promise<T> { let done = false; void p.catch(() => undefined).finally(() => { done = true; }); await until("a promise", () => done, 60_000); return p; }
async function join(name: string, code: string, delay: number, more: Parameters<typeof Bot.join>[3] = {}): Promise<{ b: Bot; line: Cable }> {
  const line = new Cable((raw, request) => host.accept(raw, request), delay); cables.push(line);
  const b = await wait(Bot.join("", name, code, { connector: cableConnector(line, name, name.toLowerCase()), ...more })); bots.push(b);
  return { b, line };
}
beforeAll(async () => { host = await openHost(0, async () => new MemoryStore()); clock.install(); }, 300_000);
afterEach(async () => { for (const b of bots.splice(0)) await wait(b.leave()); await clock.run(1000); for (const c of cables.splice(0)) c.close(); });
afterAll(async () => { clock.remove(); await host.stop(); expect(host.log.filter((l) => /\[world\] (warn|error)|exception|rejection/i.test(l))).toEqual([]); });

/** A page that is busy for so long: it plays nothing, and what the room sends waits for it. */
function busy(b: Bot, line: Cable, ms: number): void {
  const page = b as unknown as { turn(): void }, turn = page.turn;
  line.stall(ms); page.turn = () => undefined;
  setTimeout(() => { page.turn = turn; }, ms);
}
/** Digs, builds and walks at once, the same in every run. */
const work = (b: Bot): (() => void) => { let n = 0; return () => { n++; b.hold({ yaw: n * 0.02, pitch: -1.1, moveZ: 1, sprint: n % 200 < 60, jump: n % 90 < 5, primary: n % 120 < 50, secondary: n % 120 > 60 }); }; };

describe("the first moments on a slow line", () => {
  // Bo's place lies two blocks above the ground, so his body begins with a fall.
  // The headless land is there as soon as somebody asks for it. The browser's comes in piece by piece while the page is already playing.
  for (const [land, makeWorld] of [["headless", undefined], ["browser", Bot.browserWorld]] as const) for (const ms of [0, 700, 4000]) it(`${land} land: the room begins where the page begins, when the page is busy for ${ms} ms before its first tick`, async () => {
    const code = Bot.code(), { b: ann } = await join("Ann", code, 1, { create: { seed: 42, mode: "workshop", name: "Test" } }), { b: bo, line } = await join("Bo", code, 70, makeWorld && { makeWorld });
    const from = bo.sim.player.y, body = memberOf(WorldRoom.open.get(code)!, "Bo");
    if (ms) busy(bo, line, ms);
    bo.commands.push({ type: "take", item: "dirt", count: 50 });
    bo.plan = work(bo);
    expect(bo.world.boxesAt(Math.floor(bo.sim.player.x), Math.floor(from) - 1, Math.floor(bo.sim.player.z)), "there is air below Bo").toEqual([]);
    await clock.run(ms + 60);
    const waited = ms ? body.maker.y : from;
    await clock.run(6000);
    bo.plan = null; bo.hold({ moveZ: 0, primary: false, secondary: false, jump: false, sprint: false });
    await until("all worlds to agree", () => ann.world.hash() === bo.world.hash() && bo.sim.ledger.guessing === 0);
    console.log(`${land} land, busy for ${ms} ms: ${bo.world.edits.size} edits, ${bo.sim.corrections.count} corrections up to ${bo.sim.corrections.largest.toFixed(3)} blocks, ${bo.sim.corrections.refused} refused`);
    expect(bo.world.edits.size).toBeGreaterThan(8);
    expect(waited, "nobody has moved this body yet").toBe(from);
    expect(bo.sim.corrections).toEqual({ count: 0, largest: 0, refused: 0 });
  }, 300_000);

  it("whoever leaves without a word still comes down, and comes back to where they lie", async () => {
    const code = Bot.code(); await join("Ann", code, 1, { create: { seed: 42, mode: "workshop", name: "Test" } });
    const { b: bo, line } = await join("Bo", code, 70), body = memberOf(WorldRoom.open.get(code)!, "Bo"), from = bo.sim.player.y;
    busy(bo, line, 1500); await clock.run(1000);
    expect(body.maker.y).toBe(from);
    line.cut(3000); await clock.run(2500);
    expect(body.maker.y).toBeLessThan(from - 1);
    await until("Bo to be back", () => bo.play.status === "playing" && bo.sim.answered > 0, 20000);
    expect(Math.abs(bo.sim.player.y - body.maker.y)).toBeLessThan(0.01);
    expect(bo.sim.corrections.largest).toBe(0);
  }, 300_000);

  it("whoever falls when the line breaks goes on falling, and both ends agree when it is mended", async () => {
    for (const [away, ms] of [[60, 0], [60, 700], [250, 1500], [900, 700]]) {
      const code = Bot.code(); await join("Ann", code, 1, { create: { seed: 42, mode: "workshop", name: "Test" } });
      const { b: bo, line } = await join("Bo", code, 70), body = memberOf(WorldRoom.open.get(code)!, "Bo");
      await clock.run(1500);
      const from = body.maker.y;
      bo.hold({ flyToggle: true }); await clock.run(100); bo.hold({ flyToggle: false, jump: true });
      await until("Bo to be high up", () => body.maker.y > from + 25);
      bo.hold({ jump: false, flyToggle: true }); await clock.run(100); bo.hold({ flyToggle: false });
      await until("Bo to fall", () => body.maker.vy < -6);
      line.cut(away); await until("the cut to be seen", () => bo.play.status !== "playing");
      await until("the way back", () => bo.play.status === "playing", 20000);
      if (ms) busy(bo, line, ms);
      const again = bo.sim.corrections.count, high = body.maker.y;
      bo.plan = work(bo); await clock.run(5000);
      console.log(`cut for ${away} ms, busy for ${ms} ms, back ${(high - from).toFixed(1)} blocks up: ${bo.sim.corrections.count - again} corrections up to ${bo.sim.corrections.largest.toFixed(3)} blocks, ${bo.sim.corrections.refused} refused`);
      expect.soft(bo.sim.corrections, `cut for ${away} ms, busy for ${ms} ms`).toEqual({ count: 0, largest: 0, refused: 0 });
      bo.plan = null;
    }
  }, 300_000);
});
