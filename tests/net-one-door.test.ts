/** PlayDrop's SDK gives a page one room at a time, so the game's own door lets one knock in after the other. A pretend SDK, and a clock that is wound by hand. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GOODBYE, noTurn, playdropConnector, refusalOf, type PlayDropMultiplayer, type RoomLink } from "../src/net/connect";
import { Together } from "../src/net";

interface Asked { what: string; open(): FakeRoom; refuse(why: string): void }
class FakeRoom {
  readonly gone: ((code: number) => void)[] = []; leaving = 0; bye: () => void = () => undefined;
  constructor(readonly roomId: string) {}
  onLeave(f: (code: number) => void): void { this.gone.push(f); }
  leave(): Promise<void> { this.leaving++; return new Promise((done) => { this.bye = done; }); }
  /** The room or the line has ended it. */
  end(): void { for (const f of this.gone) f(4000); }
}
let asked: Asked[] = [];
const sdk = (): PlayDropMultiplayer => {
  const ask = (what: string) => new Promise<unknown>((done, failed) => { asked.push({ what, open: () => { const r = new FakeRoom(what); done(r); return r; }, refuse: (why) => failed(new Error(why)) }); });
  return { multiplayer: { join: (_room: string, o: Record<string, unknown>) => ask(String(o.key)), reconnect: (_room: string, token: string) => ask(`ticket ${token}`) } } as unknown as PlayDropMultiplayer;
};
const names = () => asked.map((a) => a.what), moment = () => vi.advanceTimersByTimeAsync(0);
const said = (p: Promise<RoomLink>) => p.then((r) => (r as unknown as FakeRoom).roomId, (e: unknown) => String((e as Error).message));

beforeEach(() => { asked = []; vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("one knock after the other", () => {
  it("waits until the room before has been left and has said goodbye, or has said nothing for a moment", async () => {
    const door = playdropConnector(sdk()), first = door.join({ key: "A" }); await moment(); const a = asked[0].open(), link = await first;
    const second = said(door.join({ key: "B" })); await vi.advanceTimersByTimeAsync(30_000); expect(names()).toEqual(["A"]);
    void link.leave(true); await moment(); expect([a.leaving, names()]).toEqual([1, ["A"]]);
    a.bye(); await moment(); expect(names()).toEqual(["A", "B"]);
    const b = asked[1].open(); expect(await second).toBe("B");
    // On a dead line no goodbye ever comes.
    void (b as unknown as RoomLink).leave(true); const third = said(door.reconnect("T")); await vi.advanceTimersByTimeAsync(GOODBYE - 1); expect(names()).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1); expect(names()).toEqual(["A", "B", "ticket T"]);
    // A room that ends by itself needs no goodbye.
    const c = asked[2].open(); await third; void said(door.join({ key: "D" })); await moment(); expect(names()).toHaveLength(3); c.end(); await moment(); expect(names()).toHaveLength(4);
  });
  it("gives up the place in a room that ended by itself before it asks for another one, but not before it asks for that very place", async () => {
    const door = playdropConnector(sdk()), one = said(door.join({ key: "A" })); await moment(); const a = asked[0].open(); await one; a.end();
    const back = said(door.reconnect("T")); await moment(); expect([a.leaving, names()]).toEqual([0, ["A", "ticket T"]]); asked[1].refuse("multiplayer_reconnect_expired"); await back;
    void said(door.join({ key: "A" })); await moment(); expect([a.leaving, names()]).toEqual([1, ["A", "ticket T", "A"]]);
  });
  it("goes on after a refusal, which only the one who knocked hears", async () => {
    const door = playdropConnector(sdk()), one = said(door.join({ key: "A" })), two = said(door.join({ key: "B" })); await moment(); expect(names()).toEqual(["A"]);
    asked[0].refuse("room_full"); await moment(); expect([await one, names()]).toEqual(["room_full", ["A", "B"]]); asked[1].open(); expect(await two).toBe("B");
  });
  it("does not knock for somebody who has gone back meanwhile", async () => {
    const door = playdropConnector(sdk()); let here = true;
    const one = said(door.join({ key: "A" })), two = said(door.join({ key: "B" }, () => here)), three = said(door.join({ key: "C" })); await moment(); here = false;
    asked[0].refuse("no"); await moment(); expect([await one, await two, names()]).toEqual(["no", "nobody_waits", ["A", "C"]]); asked[1].open(); expect(await three).toBe("C");
  });
  it("gives up after a while, and even then nobody pushes in", async () => {
    const door = playdropConnector(sdk()); void said(door.join({ key: "A" })); let heard: unknown;
    door.join({ key: "B" }).catch((e: unknown) => { heard = e; }); await vi.advanceTimersByTimeAsync(64_000); expect(heard).toBeUndefined();
    await vi.advanceTimersByTimeAsync(2_000); expect([noTurn(heard), refusalOf(heard)]).toEqual([true, "unreachable"]);
    const last = said(door.join({ key: "C" })); await moment(); expect(names()).toEqual(["A"]); asked[0].refuse("no"); await moment(); expect(names()).toEqual(["A", "C"]); asked[1].open(); expect(await last).toBe("C");
  });
  it("is not asked for a second turn by a visit whose first one never came", async () => {
    const door = playdropConnector(sdk()); void said(door.join({ key: "A" })); let heard: unknown;
    Together.open({ connector: door, code: "BCDFGHJK", makeWorld: () => { throw new Error("nobody is let in"); } }).catch((e: { why: string }) => { heard = e.why; });
    await vi.advanceTimersByTimeAsync(64_000); expect(heard).toBeUndefined(); await vi.advanceTimersByTimeAsync(3_000); expect([heard, names()]).toEqual(["unreachable", ["A"]]);
  });
  it("is the same door for the same page, however often the game asks for it, and another one elsewhere", async () => {
    const mine = sdk(), again = () => playdropConnector(mine);
    void said(again().join({ key: "A" })); void said(again().join({ key: "B" })); void said(playdropConnector(sdk()).join({ key: "C" })); await moment();
    expect(names()).toEqual(["A", "C"]);
  });
});
