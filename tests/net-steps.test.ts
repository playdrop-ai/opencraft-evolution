/**
 * What a friend beside you hears of your work. A page that stands still for a moment leaves out steps, and that is as it should be; so the room, the line
 * and the players run on a clock of their own, and here nobody stands still.
 */
import { Cable } from "../server/testing/cable";
import { FastClock, cableConnector } from "../server/testing/fast";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { makeState } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import { MemoryStore } from "../server/store/memory";
import { Bot } from "../server/testing/bots";
import { Ear, memberOf, put } from "../server/testing/hall";
import { openHost, type Host } from "../server/testing/host";
import { WorldRoom } from "../server/room";

const clock = new FastClock(), bots: Bot[] = [], cables: Cable[] = [], ears: Ear[] = [];
let host: Host;
const until = async (what: string, test: () => boolean, ms = 8000) => { if (!await clock.run(ms, test)) throw new Error(`waited too long: ${what}`); };
/** Lets time go by until a promise is done. */
async function wait<T>(p: Promise<T>): Promise<T> { let done = false; void p.catch(() => undefined).finally(() => { done = true; }); await until("a promise", () => done, 60_000); return p; }
async function join(name: string, code: string, more: Parameters<typeof Bot.join>[3] = {}): Promise<{ b: Bot; e: Ear }> {
  const line = new Cable((raw, request) => host.accept(raw, request), 1); cables.push(line);
  const b = await wait(Bot.join("", name, code, { connector: cableConnector(line, name, name.toLowerCase()), ...more })), e = new Ear(b); bots.push(b); ears.push(e);
  return { b, e };
}
beforeAll(async () => { host = await openHost(0, async () => new MemoryStore()); clock.install(); }, 300_000);
afterEach(async () => { ears.splice(0).forEach((e) => e.stop()); for (const b of bots.splice(0)) await wait(b.leave()); await clock.run(1000); for (const c of cables.splice(0)) c.close(); });
afterAll(async () => { clock.remove(); await host.stop(); expect(host.log.filter((l) => /\[world\] (warn|error)|exception|rejection/i.test(l))).toEqual([]); });

it("tells of a friend's strokes and steps, and whose they are", async () => {
  const code = Bot.code(), ann = await join("Ann", code, { create: { seed: 42, mode: "journey", name: "Steps" } }), bo = await join("Bo", code), room = WorldRoom.open.get(code)!, { sim } = room;
  for (const { b } of [ann, bo]) await until(`${b.name} to have land`, () => b.world.isLoaded(b.sim.player.x, b.sim.player.z));
  sim.lively = false; sim.dayTick = 3000;
  const s = sim.land.spawn, y = Math.floor(s.y) + 30;
  for (let x = -3; x < 14; x++) for (let z = -2; z <= 2; z++) sim.setBlock(Math.floor(s.x) + x, y - 1, Math.floor(s.z) + z, makeState(BLOCK.stone_bricks), 0);
  put(room, memberOf(room, "Ann"), Math.floor(s.x) + 0.5, y, Math.floor(s.z) + 0.5); put(room, memberOf(room, "Bo"), Math.floor(s.x) + 0.5, y, Math.floor(s.z) - 1.5);
  await until("both up there", () => [ann, bo].every(({ b }) => Math.abs(b.sim.player.y - y) < 0.1));
  ann.b.hold({ pitch: -1.5, primary: true });
  await until("strokes", () => bo.e.signs("digStroke").length >= 3);
  expect(bo.e.signs("digStroke")[0]).toMatchObject({ block: "stone_bricks", by: ann.b.play.you }); expect(ann.e.signs("digStroke").every((c) => c.by === undefined)).toBe(true);
  ann.b.hold({ primary: false, pitch: 0 }); bo.e.cues.length = 0; ann.e.cues.length = 0;
  ann.b.hold({ yaw: -Math.PI / 2, moveZ: 1 }); await until("the walk", () => ann.b.sim.player.x > s.x + 9, 4000);
  ann.b.hold({ yaw: Math.PI / 2 }); await until("the way back", () => ann.b.sim.player.x < s.x + 1, 5000);
  ann.b.hold({ moveZ: 0 }); await clock.run(400);
  const steps = bo.e.signs("footfall"), mine = ann.e.signs("footfall").length;
  expect(mine).toBeGreaterThan(5); expect(Math.abs(steps.length - mine)).toBeLessThanOrEqual(2);
  expect(new Set(steps.map((c) => c.by))).toEqual(new Set([ann.b.play.you])); expect(ann.e.signs("footfall").every((c) => c.by === undefined)).toBe(true);
}, 300_000);
