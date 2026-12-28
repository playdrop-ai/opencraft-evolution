/** One solo world open in two places at once: what each page writes, and what it leaves alone. */
import { describe, expect, it, vi } from "vitest";
import { MockCloud } from "../src/platform/testing/mock-playdrop";
import { pass } from "../src/platform/testing/clock";
import { Game, blocksOf, device, fakeTime, fresh } from "./platform-kit";

fakeTime();
/** A world with one block in it, played on one device and loaded on another. */
const both = async () => {
  const cloud = new MockCloud(), a = device({ cloud, userId: 7 }); await pass(vi, 0);
  const g = fresh(a.p); g.build(1, 1, 5, 7); await pass(vi, 20_000);
  const b = device({ cloud, userId: 7 }); await pass(vi, 0);
  const h = new Game(await b.saves.load(g.open.id), b.p);
  a.news.length = b.news.length = 0;
  return { cloud, a, b, g, h, id: g.open.id };
};

describe("the same world in two places", () => {
  it("is not written by a page where nobody has done anything, however long its clock runs", async () => {
    const { cloud, a, b, g, h } = await both(), before = cloud.writes.length;
    for (let s = 0; s < 120; s++) { h.ticks += 60; if (s % 30 === 0) b.saves.park(); await pass(vi, 1000); }
    expect(cloud.writes.length).toBe(before);
    g.build(1, 1, 6, 7); await pass(vi, 30_000);
    expect(cloud.writes.length).toBe(before + 1); expect(cloud.writes.every((w) => w.ok)).toBe(true);
    expect(a.news.some((n) => n.reload)).toBe(false);
  });
  it("keeps what was built until the question, and saves nothing more after it until the world is loaded anew", async () => {
    const { a, b, g, h, id } = await both();
    h.build(2, 2, 9, 9);
    b.saves.letLie();
    h.build(2, 2, 10, 9); h.build(1, 1, 5, 3);                                  // a game that was not stopped at once
    await pass(vi, 30_000); b.saves.park(); await pass(vi, 30_000);
    g.build(1, 1, 6, 7); await pass(vi, 60_000);
    // Block 10 and the new state of block 5 came too late, block 9 did not.
    const blocks = ["1,1,5,7", "1,1,6,7", "2,2,9,9"];
    expect(await blocksOf(a.p, id)).toEqual(blocks);
    const again = new Game(await b.saves.load(id), b.p); await pass(vi, 1000);
    again.build(3, 3, 1, 1); await pass(vi, 60_000);
    expect(await blocksOf(b.p, id)).toEqual([...blocks, "3,3,1,1"]);
  });
});
