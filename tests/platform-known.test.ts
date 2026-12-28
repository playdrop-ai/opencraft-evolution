/** The shared worlds a player knows, on two devices of one account. A code that is lost is a world that is lost, so neither device may take one from the other. */
import { describe, expect, it, vi } from "vitest";
import { Friends } from "../src/app/friends";
import { joinKnown, readKnown } from "../src/platform/cloud/known";
import type { SaveDoc } from "../src/platform/cloud/doc";
import { MockCloud } from "../src/platform/testing/mock-playdrop";
import { pass } from "../src/platform/testing/clock";
import { device, fakeTime } from "./platform-kit";

fakeTime();
/** One device of the player, with the part of the game that remembers shared worlds. */
const place = async (cloud: MockCloud, userId = 7) => {
  const d = device({ cloud, userId });
  await pass(vi, 0);
  const none = () => undefined;
  const friends = new Friends({ pref: (k) => d.saves.pref(k), setPref: (k, v) => d.saves.setPref(k, v), makeWorld: () => { throw new Error("not here"); }, say: none, announce: none, changed: none, ended: none });
  return { ...d, friends, codes: () => friends.worlds.map((w) => w.code).sort(), own: () => friends.worlds.filter((w) => w.mine).map((w) => w.code).sort() };
};
const inCloud = (cloud: MockCloud) => readKnown(cloud.peek<SaveDoc>("user7")!.prefs.shared).filter((w) => !w.gone).map((w) => w.code).sort();
const world = (code: string, mine = false) => ({ code, name: `World ${code[0]}`, mode: "journey" as const, mine });
const A = "AAAA2222", B = "BBBB3333", C = "CCCC4444", D = "DDDD5555";

describe("the shared worlds of one player", () => {
  it("meet from two devices, whoever writes first and last", async () => {
    const cloud = new MockCloud(), phone = await place(cloud), desk = await place(cloud);
    phone.friends.remember(world(A, true)); desk.friends.remember(world(B, true));
    await pass(vi, 40_000);
    phone.friends.remember(world(C));
    await pass(vi, 40_000);
    expect(inCloud(cloud)).toEqual([A, B, C]);
    expect([phone.codes(), phone.own()]).toEqual([[A, B, C], [A, B]]);
    desk.friends.remember(world(D)); await pass(vi, 40_000);
    expect(inCloud(cloud)).toEqual([A, B, C, D]); expect(desk.own()).toEqual([A, B]);
    // A third device later finds all of them.
    expect((await place(cloud)).codes()).toEqual([A, B, C, D]);
  });
  it("meet as well when a page was hidden before it had written", async () => {
    const cloud = new MockCloud(), phone = await place(cloud), desk = await place(cloud);
    phone.friends.remember(world(A, true)); desk.friends.remember(world(B, true));
    desk.page.show(false); await pass(vi, 20_000); desk.page.show(true);
    phone.friends.remember(world(C)); await pass(vi, 60_000);
    expect(inCloud(cloud)).toEqual([A, B, C]);
  });
  it("go for good when they were forgotten on one device, and come back when somebody enters them again", async () => {
    const cloud = new MockCloud(), phone = await place(cloud);
    phone.friends.remember(world(A, true)); phone.friends.remember(world(B)); await pass(vi, 20_000);
    const desk = await place(cloud);
    expect(desk.codes()).toEqual([A, B]);
    phone.friends.forget(B); await pass(vi, 20_000);
    desk.friends.remember(world(C)); await pass(vi, 40_000);
    expect(inCloud(cloud)).toEqual([A, C]); expect(desk.codes()).toEqual([A, C]);
    desk.friends.remember(world(B)); await pass(vi, 20_000);
    phone.friends.remember(world(D)); await pass(vi, 40_000);
    expect(inCloud(cloud)).toEqual([A, B, C, D]);
  });
  it("are joined the same way from both sides, and one of one's own is never dropped for want of room", () => {
    const own = Array.from({ length: 9 }, (_, i) => [`AAAA222${"23456789A"[i]}`, `Own ${i}`, "journey", 1, 100 + i]), far = Array.from({ length: 9 }, (_, i) => [`BBBB222${"23456789A"[i]}`, `Far ${i}`, "journey", 0, 500 + i]);
    const mine = [...own.slice(0, 5), ...far.slice(0, 5)], theirs = [...far.slice(4), ...own.slice(4)], both = joinKnown(mine, theirs);
    expect(joinKnown(theirs, mine)).toEqual(both);
    expect(joinKnown(both, mine)).toEqual(both);
    expect(readKnown(both).filter((w) => w.mine).length).toBe(9);
    expect(readKnown(both).filter((w) => !w.mine).map((w) => w.name)).toEqual(["Far 8", "Far 7", "Far 6", "Far 5", "Far 4", "Far 3"]);
  });
  it("are read from saves that know no times yet, and from anything else that may stand there", () => {
    expect(readKnown([[A, "Old", "workshop", 1], [B, "Older", "journey"]])).toMatchObject([{ code: A, mode: "workshop", mine: true, at: 0 }, { code: B, mine: false }]);
    for (const v of [undefined, null, 5, "x", {}, [1, null, ["nope", "x"], [A]]]) expect(readKnown(v).filter((w) => !w.gone)).toEqual([]);
    expect(readKnown(joinKnown([[A, "Old", "journey", 1]], [[A, 0, "", 0, 50]]))[0]).toMatchObject({ code: A, gone: true });
    expect(readKnown(joinKnown([[A, "Old", "journey", 1]], [[A, "", "journey", 1, 50]]))[0]).toMatchObject({ code: A, name: "Old", mine: true });
  });
});
