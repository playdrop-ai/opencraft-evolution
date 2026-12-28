/**
 * Rows drawn in a shared world: the browser guesses them at once, and the room comes to the same blocks. The room, the line and the players run on
 * a clock of their own, so a crowded machine neither draws fewer blocks nor makes holes in the line that nobody asked for.
 */
import { Cable } from "../server/testing/cable";
import { FastClock, cableConnector } from "../server/testing/fast";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { stateId } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import { MemoryStore } from "../server/store/memory";
import { Bot } from "../server/testing/bots";
import { openHost, type Host } from "../server/testing/host";

const clock = new FastClock(), bots: Bot[] = [], cables: Cable[] = [];
let host: Host;
const sleep = (ms: number) => clock.run(ms);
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

const bricks = (b: Bot): string[] => {
  const out: string[] = [], p = b.sim.player;
  for (let x = -24; x <= 24; x++) for (let z = -24; z <= 24; z++) for (let y = -12; y <= 12; y++) {
    const at = [Math.floor(p.home.x) + x, Math.floor(p.home.y) + y, Math.floor(p.home.z) + z] as const;
    if (stateId(b.world.get(...at)) === BLOCK.bricks) out.push(at.join());
  }
  return out;
};
/** Flies low over the camp and draws one row after another, some while it moves, for `ticks` ticks. */
async function draw(delay: number, ticks: number, during?: (line: Cable, bo: Bot) => void): Promise<{ ann: Bot; bo: Bot }> {
  const code = Bot.code(), { b: ann } = await join("Ann", code, 1, { create: { seed: 42, mode: "workshop", name: "Test" } }), { b: bo, line } = await join("Bo", code, delay);
  await until("both", () => ann.sim.others().length === 1);
  bo.commands.push({ type: "take", item: "bricks", count: 60 });
  await sleep(500);
  bo.hold({ flyToggle: true, slot: 0 }); await sleep(100); bo.hold({ flyToggle: false, jump: true }); await sleep(130); bo.hold({ jump: false, pitch: -0.9 }); await sleep(300);
  const slot = bo.sim.player.slots.findIndex((s) => s?.item === "bricks"); expect(slot).toBeGreaterThanOrEqual(0); bo.hold({ slot });
  let n = 0;
  bo.plan = () => {
    // Two seconds for each row: aim, press, sweep half a turn, rest, let go, and move on a little.
    const t = n++ % 120, k = Math.floor(n / 120), sweep = Math.min(1, Math.max(0, (t - 14) / 50));
    const p = bo.sim.player, high = p.y - bo.world.top(Math.floor(p.x), Math.floor(p.z)) - 1, free = t < 12 || t >= 100;
    if (n > ticks) { bo.hold({ secondary: false, moveX: 0, moveZ: 0, jump: false, crouch: false }); return; }
    bo.hold({ yaw: k * 0.7 - 0.6 + sweep * 1.2, pitch: -0.85, secondary: t >= 12 && t < 100, moveX: t < 100 && k % 3 === 2 ? 1 : 0, moveZ: t >= 104 ? 1 : 0, jump: free && high < 0.8, crouch: free && high > 1.6 });
  };
  during?.(line, bo);
  await until("the rows to be drawn", () => n > ticks + 10, ticks * 40);
  bo.plan = null;
  await until("all worlds to agree", () => ann.world.hash() === bo.world.hash() && bo.sim.ledger.guessing === 0 && ann.sim.ledger.guessing === 0, 9000);
  return { ann, bo };
}

describe("rows in a shared world", () => {
  it("come out the same in the browser and the room on a slow line, and no guess is taken back", async () => {
    const { ann, bo } = await draw(70, 960), made = bricks(bo);
    console.log(`140 ms round trip: ${made.length} bricks in 8 rows, ${bo.sim.corrections.refused} refused, ${bo.sim.corrections.count} corrections`);
    expect(made.length).toBeGreaterThan(15); expect(bricks(ann)).toEqual(made); expect(bo.sim.corrections.refused).toBe(0);
  }, 300_000);
  it("survive a hole in the line in the middle of a row", async () => {
    const end = await draw(40, 600, (line, bo) => { const timer = setInterval(() => { if (bo.sim.player.row && bo.sim.player.row.n === 1) line.stall(700); }, 120); setTimeout(() => clearInterval(timer), 9000); });
    const made = bricks(end.bo);
    console.log(`with holes of 0.7 s: ${made.length} bricks, ${end.bo.sim.corrections.refused} refused, ${end.bo.sim.corrections.count} corrections`);
    expect(bricks(end.ann)).toEqual(made); expect(made.length).toBeGreaterThan(8);
    // Seven are taken back when every silent moment ends the row for the room, and none when it does not.
    expect(end.bo.sim.corrections.refused).toBeLessThan(3);
  }, 300_000);
});
