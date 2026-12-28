/**
 * A closed gate is for newcomers. Rooms end when the last one goes home, and that also happens between two friends who only change the room together: so
 * whoever was inside a moment ago is let in by the next room as well, for a few minutes from when they left. On a clock of its own, because of the minutes.
 */
import { FastRooms } from "../server/testing/fast-room";
import "../server/testing/quiet";
import { Cable } from "../server/testing/cable";
import { cableConnector } from "../server/testing/fast";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { takeDoor } from "../server/keeping";
import { WorldRoom } from "../server/room";
import { MemoryStore } from "../server/store/memory";
import { Bot } from "../server/testing/bots";
import { TUNING } from "../server/tuning";

let rooms: FastRooms;
const store = new MemoryStore(100), MINUTE = 60_000, AFTER = TUNING.followMs;
beforeAll(async () => { rooms = await FastRooms.open(async () => store); }, 300_000);
afterEach(async () => { await rooms.clear(); await rooms.sleep(70_000); });
afterAll(async () => { expect(await rooms.close()).toEqual([]); });

/** One world, and its people by name. Each is the same person whenever they come. */
function world() {
  const code = Bot.code(), here = () => WorldRoom.open.get(code);
  const come = async (name: string, create = false): Promise<Bot> => {
    const line = new Cable((raw, request) => rooms.host.accept(raw, request), 1); rooms.cables.push(line);
    return rooms.join(name, code, 1, { connector: cableConnector(line, name, `${name}-${code}`), ...(create && { create: { seed: 42, mode: "workshop", name: "Gate" } }) });
  };
  /** Why somebody stays outside, or "in". They go again at once. */
  const knock = async (name: string): Promise<string> => { let b: Bot; try { b = await come(name); } catch (e) { return (e as { why?: string }).why ?? String(e); } await rooms.wait(b.leave()); return "in"; };
  const lock = async (b: Bot, on = true) => { expect(b.play.lock(on)).toBe(true); await rooms.until("the gate", () => b.play.info.locked === on); await rooms.sleep(400); };
  const over = () => rooms.until("the end of the room", () => !here());
  const home = async (...all: Bot[]) => { for (const b of all) await rooms.wait(b.leave()); };
  return { code, come, knock, lock, over, home };
}

describe("the gate of a world whose room has ended", () => {
  it.each(["owner", "friend"])("lets everybody back in who was inside a moment ago, when the %s went first", async (first) => {
    const w = world(), ann = await w.come("Ann", true), bo = await w.come("Bo"); await w.lock(ann);
    await w.home(...(first === "owner" ? [ann, bo] : [bo, ann])); await w.over();
    const again = await w.come("Ann"); expect(again.play.info.locked).toBe(true);
    expect([await w.knock("Bo"), await w.knock("Di")]).toEqual(["in", "world_locked"]);
  }, 300_000);
  it("counts from when each of them left, and not from when the next room opened", async () => {
    const w = world(), ann = await w.come("Ann", true), bo = await w.come("Bo"), cy = await w.come("Cy"); await w.lock(ann);
    await w.home(bo); await rooms.sleep(AFTER - MINUTE); await w.home(cy, ann); await w.over();
    await rooms.sleep(MINUTE / 2); const again = await w.come("Ann"); await rooms.sleep(MINUTE / 2 + 1000);
    // Bo has been gone for longer than that now. Cy left with Ann.
    expect([await w.knock("Bo"), await w.knock("Cy")]).toEqual(["world_locked", "in"]);
    await w.home(again); await w.over(); await rooms.sleep(AFTER + 1000); expect(await w.knock("Cy")).toBe("world_locked");
  }, 300_000);
  it("stays closed for whoever was sent out, by the owner or by a friend who stood in for them", async () => {
    const w = world(), ann = await w.come("Ann", true), bo = await w.come("Bo"), cy = await w.come("Cy"), di = await w.come("Di"); await w.lock(ann);
    expect(ann.play.sendAway(cy.play.you)).toBe(true); await rooms.until("Cy out", () => cy.play.status === "closed"); await w.home(ann);
    await rooms.until("Bo to stand in", () => bo.play.keeper); expect(bo.play.sendAway(di.play.you)).toBe(true); await rooms.until("Di out", () => di.play.status === "closed");
    await w.home(bo); await w.over(); await w.come("Ann");
    expect([await w.knock("Cy"), await w.knock("Di"), await w.knock("Bo")]).toEqual(["kicked", "world_locked", "in"]);
  }, 300_000);
  it("stays closed for whoever had gone before it was closed", async () => {
    const w = world(), ann = await w.come("Ann", true), bo = await w.come("Bo"); await w.home(bo); await w.lock(ann);
    expect(await w.knock("Bo")).toBe("in");                                    // as before: in the same evening, while Ann is here
    await w.lock(ann, false); await w.lock(ann); await w.home(ann); await w.over(); const again = await w.come("Ann");
    expect(await w.knock("Bo")).toBe("world_locked"); expect(again.play.info.locked).toBe(true);
  }, 300_000);
  it("reads what older rooms wrote, and nothing that is no person or no time", () => {
    expect(takeDoor({ shut: "1", out: ["7"], inside: ["1", "2"] })).toEqual({ shut: "1", out: ["7"], inside: ["1", "2"], left: [] });
    expect(takeDoor({ shut: "", out: [], inside: [], left: [["2", 5], ["x", 5], ["3", "5"], ["4", NaN], "5", null, ["6"]] }).left).toEqual([["2", 5]]);
    expect(takeDoor({ left: "2" }).left).toEqual([]);
  });
});
