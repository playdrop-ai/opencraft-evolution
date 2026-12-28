/** A guest sets a chest down and looks into it at once, but a friend was there first and the room refuses it. The page has to let go of a chest that never was. */
import { afterAll, expect, it } from "vitest";
import "../server/testing/quiet";
import { makeState, stateId } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import { NO_INPUT } from "../src/sim";
import { addItem, countOf } from "../src/sim/inventory";
import { atan2, len2, yawTo } from "../src/sim/num";
import { BODY } from "../src/sim/tuning";
import { WorldRoom } from "../server/room";
import { MemoryStore } from "../server/store/memory";
import { Bot, Line, sleep, until } from "../server/testing/bots";
import { memberOf, put } from "../server/testing/hall";
import { openHost, type Host } from "../server/testing/host";

let host: Host; const bots: Bot[] = [], lines: Line[] = [];
afterAll(async () => { for (const b of bots) await b.leave().catch(() => undefined); for (const l of lines) l.close(); await host.stop(); });

it("closes a chest that was only a guess, and the pack goes on working", async () => {
  host = await openHost(0, async () => new MemoryStore());
  const slow = await Line.open(host.url, 400); lines.push(slow);
  const code = Bot.code(), ann = await Bot.join(slow.url, "Ann", code, { create: { seed: 42, mode: "journey", name: "Chest" } }); bots.push(ann);
  await until("Ann", () => ann.play.status === "playing");
  const room = WorldRoom.open.get(code)!, { land } = room.sim, G = 101, X = 100, Z = 100, cell = [X, G, Z - 2] as const; room.sim.lively = false;
  land.ground(X, Z);
  for (let a = -6; a <= 6; a++) for (let c = -6; c <= 6; c++) land.setBlock(X + a, G - 1, Z + c, makeState(BLOCK.stone_bricks));
  const m = memberOf(room, "Ann"); addItem(m.maker.slots, "chest", 4); addItem(m.maker.slots, "diamond", 7); m.maker.home = { x: X + 0.5, y: G, z: Z + 0.5 };
  put(room, m, X + 0.5, G, Z + 0.5);
  await until("the floor", () => Math.abs(ann.sim.player.x - X - 0.5) < 0.1 && ann.world.isLoaded(X, Z) && ann.sim.player.slots[1]?.item === "diamond" && stateId(ann.world.get(X, G - 1, Z)) === BLOCK.stone_bricks);
  await sleep(600);
  const look = (y: number) => { const p = ann.sim.player, dx = X + 0.5 - p.x, dy = y - p.y - BODY.eye, dz = Z - 1.5 - p.z; return { yaw: yawTo(dx, dz), pitch: atan2(dy, len2(dx, dz)) }; };
  // The friend's stone goes down in the very same place, and the word of it is still under way.
  land.setBlock(...cell, makeState(BLOCK.stone));
  ann.hold({ ...NO_INPUT, slot: 0, ...look(G - 0.02), secondary: true });
  await until("the chest on her page", () => stateId(ann.world.get(...cell)) === BLOCK.chest, 5000);
  ann.hold({ secondary: false }); await sleep(35);
  ann.hold({ ...look(G + 0.4), secondary: true });
  await until("the chest open", () => ann.sim.open?.station === "chest", 5000);
  ann.hold({ secondary: false });
  await until("the stone on her page", () => stateId(ann.world.get(...cell)) !== BLOCK.chest, 10_000);
  // At once: the next word about any block would close it too, but that may be a long time in coming.
  expect(ann.sim.open).toBeNull();
  ann.sim.step({ ...NO_INPUT, slot: 0 }, [{ type: "sendStack", from: 1 }]);
  expect([ann.sim.hud().open, countOf(ann.sim.player.slots, "diamond")]).toEqual([null, 7]);
}, 120_000);
