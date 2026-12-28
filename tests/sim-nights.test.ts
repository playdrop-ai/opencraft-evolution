/**
 * The first night, lived by people who play like people: see tools/nights. Dangerous for whoever takes no care, to be lived through by whoever
 * does, and harmless behind a fence of earth. The numbers leave room, so that a small change elsewhere does not break them.
 */
import { describe, expect, it } from "vitest";
import { night, type Dress, type Place, type Skill } from "../tools/nights/people";

const nights = (skill: Skill, dress: Dress, place: Place, seeds: number[]) => seeds.map((seed) => night({ seed, skill, dress, place }));
const lived = (n: { lived: boolean }[]): number => n.filter((x) => x.lived).length;

describe("the first night", () => {
  it("in the open kills some who take no care, few who do, and is felt less in iron", () => {
    const loose = nights("careless", "bare", "open", [1, 2, 3, 4]), good = nights("average", "leather", "open", [1, 2, 3, 4]), iron = nights("average", "iron", "open", [1, 2, 3, 4]);
    expect(lived(loose)).toBeLessThanOrEqual(3); expect(lived(good)).toBeGreaterThanOrEqual(3); expect(lived(iron)).toBeGreaterThanOrEqual(3);
    const rate = (n: { harm: number; minute: number }[]) => n.reduce((a, x) => a + x.harm, 0) / n.reduce((a, x) => a + x.minute, 0);
    expect(rate(iron)).toBeLessThan(rate(loose) / 2);
    for (const n of [...loose, ...good, ...iron]) { expect(n.mean).toBeLessThan(9); }
    expect(rate(iron)).toBeGreaterThan(0);
  }, 600_000);
  it("is the mildest: the second leaves fewer of the careless alive, or hurts them more", () => {
    const harm = (day: number) => [1, 2, 3, 4].map((seed) => night({ seed, skill: "careless", dress: "bare", place: "open", day })).reduce((a, x) => ({ lived: a.lived + +x.lived, rate: a.rate + x.harm / x.minute }), { lived: 0, rate: 0 }), first = harm(0), second = harm(1);
    expect(second.lived).toBeLessThanOrEqual(first.lived); expect(second.rate).toBeGreaterThan(first.rate);
  }, 600_000);
  it("is safe behind a fence of earth and in a small house", () => {
    for (const place of ["fence", "house"] as const) for (const n of nights("careless", "bare", place, [1, 2])) { expect([place, n.lived]).toEqual([place, true]); expect(n.low, place).toBeGreaterThan(8); }
  }, 300_000);
});
