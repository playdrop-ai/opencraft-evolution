/** What the save and the achievements owe a player who shares: a device, an account that changes, a world with friends. */
import { describe, expect, it, vi } from "vitest";
import type { SimEvent } from "../src/contract";
import type { Progress } from "../src/platform/goals";
import { MockStorage } from "../src/platform/testing/mock-page";
import { MockCloud } from "../src/platform/testing/mock-playdrop";
import { pass } from "../src/platform/testing/clock";
import { GENERATOR_VERSION } from "../src/world";
import { Game, HOUR, alone, device, fakeTime, fresh, names } from "./platform-kit";

fakeTime();
const stats = (o: Partial<Progress["stats"]> = {}): Progress["stats"] => ({ placed: 0, rekindled: 0, dawns: 0, made: {}, found: {}, placedOf: {}, smelted: {}, ...o });
const sim = (o: Partial<Progress> = {}): Progress => ({ mode: "journey", stats: stats(), waylamps: [], cards: { size: 0 }, ...o });
const lamps = (n: number, deep = false) => [0, 1, 2, 3, 4].map((index) => ({ index, state: index < n || (deep && index === 4) ? "lit" : "dark" }));
const LIT = { type: "waylampLit", index: 0 } as unknown as SimEvent;

describe("a world that was loaded for somebody else", () => {
  it("is not played, and so never reaches the next player's save", async () => {
    const cloud = new MockCloud(), d = device({ cloud, userId: 1 });
    await pass(vi, 0);
    const made = d.saves.create({ name: "Ann's", seed: 5, gen: GENERATOR_VERSION, mode: "journey" }), loading = await d.saves.load(made.id);
    d.sdk.setPlayer(2); await pass(vi, 1);
    expect(() => new Game(loading, d.p)).toThrow("other_player");
    await pass(vi, 30_000);
    expect(names(d.p)).toEqual([]);
  });
  it("is played after a guest signed in, because it came along", async () => {
    const cloud = new MockCloud(), d = device({ cloud });
    await pass(vi, 0);
    const made = d.saves.create({ name: "Camp", seed: 5, gen: GENERATOR_VERSION, mode: "journey" }), loading = await d.saves.load(made.id);
    d.sdk.setPlayer(2); await pass(vi, 1);
    new Game(loading, d.p).build(0, 0, 1, 1); await pass(vi, 30_000);
    expect(names(d.p)).toEqual(["Camp"]);
  });
});

describe("worlds of an earlier guest", () => {
  const left = async (...worlds: string[]) => {
    const cloud = new MockCloud(), storage = new MockStorage(), d = device({ cloud }, storage);
    await pass(vi, 0);
    for (const w of worlds) fresh(d.p, w).build(0, 0, 1, 1);
    d.page.leave(); d.sdk.setPhase("preview");
    vi.setSystemTime(Date.now() + 48 * HOUR);
    return { cloud, storage };
  };
  it("are not offered again after \"Not mine\", on this device or any later day", async () => {
    const { cloud, storage } = await left("Somebody's");
    const e = device({ cloud, userId: 2 }, storage); await pass(vi, 0);
    expect(e.saves.strays().length).toBe(1);
    e.saves.refuseStrays(); expect(e.saves.strays()).toEqual([]);
    await pass(vi, 30_000); e.page.leave(); e.sdk.setPhase("preview");
    const again = device({ cloud, userId: 2 }, storage); await pass(vi, 0);
    expect(again.saves.strays()).toEqual([]);
    again.page.leave(); again.sdk.setPhase("preview");
    // They are still there for the one who made them, and somebody else is asked.
    const other = device({ cloud, userId: 3 }, storage); await pass(vi, 0);
    expect(other.saves.strays().map((w) => w.name)).toEqual(["Somebody's"]);
    other.page.leave(); other.sdk.setPhase("preview");
    const guest = alone(storage); await pass(vi, 0);
    expect(names(guest.p)).toEqual(["Somebody's"]);
  });
  it("made since then are asked about alone, and the refused ones stay behind", async () => {
    const { cloud, storage } = await left("Old");
    const e = device({ cloud, userId: 2 }, storage); await pass(vi, 0);
    e.saves.refuseStrays(); await pass(vi, 30_000); e.page.leave(); e.sdk.setPhase("preview");
    const g = alone(storage); await pass(vi, 0);
    fresh(g.p, "New").build(0, 0, 1, 1); await pass(vi, 30_000); g.page.leave();
    vi.setSystemTime(Date.now() + 48 * HOUR);
    const f = device({ cloud, userId: 2 }, storage); await pass(vi, 0);
    expect(f.saves.strays().map((w) => w.name)).toEqual(["New"]);
    f.saves.adoptStrays(); await pass(vi, 30_000);
    expect([names(f.p), f.saves.strays()]).toEqual([["New"], []]);
    f.page.leave(); f.sdk.setPhase("preview");
    const guest = alone(storage); await pass(vi, 0);
    expect(names(guest.p)).toContain("Old");
  });
});

describe("achievements", () => {
  it("count in a shared world like anywhere else, without saving a solo world for it", async () => {
    const d = device({ userId: 1 }); await pass(vi, 0);
    d.p.watchShared([], sim({ stats: stats({ made: { wood_pickaxe: 1 }, placed: 400 }) })); await pass(vi, 5_000);
    expect(d.sdk.count("unlock:first_pick")).toBe(1);
    expect([d.saves.goal("first_pick"), d.saves.goal("blocks_1000"), names(d.p)]).toEqual([1, 400, []]);
  });
  it("count the lamps of a shared world only for those who were there", async () => {
    const d = device({ userId: 1 }), late = sim({ waylamps: lamps(3) }); await pass(vi, 0);
    d.p.watchShared([], late); await pass(vi, 2_000); d.p.watchShared([], late);
    expect([d.saves.goal("first_waylamp"), d.saves.goal("all_waylamps")]).toEqual([0, 0]);
    d.p.watchShared([LIT], late);
    expect([d.saves.goal("first_waylamp"), d.saves.goal("all_waylamps")]).toEqual([1, 3]);
  });
  it("know the fifth lamp by its place, and only for those who were there", async () => {
    const d = device({ userId: 1 }), ring = sim({ waylamps: lamps(4) }), deep = sim({ waylamps: lamps(4, true) }); await pass(vi, 0);
    d.p.watch([LIT], ring); expect(d.saves.goal("deep_lamp"), "four lamps are not the fifth").toBe(0);
    d.p.watchShared([], deep); await pass(vi, 2_000); expect(d.saves.goal("deep_lamp")).toBe(0);
    d.p.watch([LIT], deep); await pass(vi, 5_000); expect(d.saves.goal("deep_lamp")).toBe(1); expect(d.sdk.count("unlock:deep_lamp")).toBe(1);
  });
  it("do not take the lamp far below for one of the four", async () => {
    const d = device({ userId: 1 }); await pass(vi, 0);
    d.p.watch([LIT], sim({ waylamps: lamps(3, true) }));
    expect(d.saves.goal("all_waylamps")).toBe(3);
  });
});
