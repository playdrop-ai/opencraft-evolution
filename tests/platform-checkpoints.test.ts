import { it, expect } from "vitest";
import { MAX_CHECKPOINTS, checkpoint, pastOf, type SavedWorld } from "../src/platform/cloud/doc";
import { mergeWorld } from "../src/platform/cloud/merge";
import { packChoice } from "../src/platform/cloud/sim-state";
import { createFurnace } from "../src/sim/furnace";
import type { SimSnapshot } from "../src/sim";
import { quietSim } from "./sim-fake-world";

const snap = (n: number) => {
  const state = quietSim().snapshot();
  if (n) state.player.slots[0] = { item: "diamond", count: n };
  return state;
};

const world = (stamp: string, ticks: number, diamonds: number, parent?: SavedWorld): SavedWorld => ({
  name: "Test", seed: 1, gen: 1, mode: "journey", day: 1, made: 0, regions: {},
  ...parent, of: undefined, at: ticks, ticks, stamp, state: snap(diamonds), past: parent ? pastOf([parent]) : []
});

const root = world("root:1", 4, 0);
const start = () => mergeWorld([root], world("a:1", 10, 1, root), world("b:1", 8, 2, root), () => "joined:1");
const stocks = (w: SavedWorld) => [w, ...w.alternates ?? []].map(c => (c.state as SimSnapshot).player.slots[0]?.count);

it("retains a third independent inventory on repeated conflicts and caps older checkpoints", () => {
  const base = start();
  expect(stocks(base)).toEqual([1, 2]);
  let next = mergeWorld([base], world("d:1", 20, 3, base), world("e:1", 18, 4, base), () => "joined:2");
  expect(stocks(next)).toEqual([3, 4, 2]);
  for (let i = 3; i < 20; i++) {
    next = mergeWorld([next], world("a" + i + ":1", 30 + i, i * 2, next), world("b" + i + ":1", 27 + i, i * 2 + 1, next), () => "joined:" + i.toString(36));
    expect(next.alternates!.length).toBeLessThanOrEqual(MAX_CHECKPOINTS);
    expect(new Set(stocks(next)).size).toBe(stocks(next).length);
  }
});

it("keeps the updated checkpoint when the other player kept the old one, in either order", () => {
  const base = start(), other = base.alternates![0];
  const playing = world("d:1", 75, 3, base);
  // Switch to the second save, mine more diamonds there, then switch back.
  const switched = world("e:1", 10, 1, base);
  switched.alternates = [{ ...other, state: snap(9), stamp: "new:1" }];
  for (const [a,b] of [[playing, switched], [switched, playing]]) {
    const next = mergeWorld([base], a, b, () => "joined:2");
    expect(stocks(next)).toEqual([3, 9]);
  }
});

it("does not combine two different worlds after one player switches saves", () => {
  const base = start(), played = world("d:1", 85, 3, base);
  const switched = world("e:1", 91, 9, base);
  switched.branch = base.alternates![0].branch;
  switched.alternates = [checkpoint(base)];
  expect(stocks(mergeWorld([base], played, switched, () => "joined:2"))).toEqual([9, 3]);
});

it("keeps the pack played immediately before a switch on another device", () => {
  const base = start(), desk = world("d:1", 90, 3, base);
  const phone = world("p:2", 80, 9, base);
  phone.branch = base.alternates![0].branch;
  phone.alternates = [{ ...checkpoint(base), stamp: "p:1", state: snap(7) }];
  for (const [a, b] of [[desk, phone], [phone, desk]]) {
    const joined = mergeWorld([base], a, b, () => "joined:2");
    expect(stocks(joined)).toEqual([3, 9, 7]);
  }
});

it("prunes only the checkpoints whose continuing version survived the merge", () => {
  const b = world("b:1", 8, 2, root);
  const latest = world("b:2", 12, 5, b);
  expect(stocks(mergeWorld([b], latest, start(), () => "joined:2"))).toEqual([5, 1]);
  const idle = world("b:2", 18, 2, b);
  expect(stocks(mergeWorld([b], idle, start(), () => "joined:3"))).toEqual([1, 2]);
});

it("keeps an idle checkpoint when two devices have merged different revisions of it", () => {
  const b = world("b:1", 8, 2, root), idle = world("b:2", 18, 2, b);
  const x = mergeWorld([root], world("c:1", 20, 4, root), idle, () => "x:1");
  const y = mergeWorld([b], idle, start(), () => "y:1");
  for (const [first, second] of [[x, y], [y, x]]) {
    expect(stocks(mergeWorld([root], first, second, () => "final:1"))).toEqual([4, 1, 2]);
  }
});

it("keeps both Survival packs without a common version", () => {
  const a = world("a:1", 25, 7), b = world("b:1", 30, 3);
  expect(stocks(mergeWorld([], a, b, () => "joined:1"))).toEqual([3, 7]);
});

it("does not overrule a pickup for automatic smelting on an idle device", () => {
  const state = snap(0), oven = createFurnace(0);
  oven.slots = [{ item: "raw_iron", count: 5 }, { item: "coal", count: 2 }, null];
  state.furnaces.push(["1,41,3", oven]);
  const longer = structuredClone(state), active = structuredClone(state);
  longer.furnaces[0][1].slots = [null, { item: "coal", count: 1 }, { item: "iron_ingot", count: 5 }];
  active.player.slots[0] = { item: "raw_gold", count: 4 };
  expect(packChoice(longer, active, state)).toBe("other");
  longer.furnaces[0][1].slots[2]!.count = 2;
  expect(packChoice(longer, active, state)).toBe("split");
});

it("tracks coal moved out of an idle furnace", () => {
  const state = snap(0), oven = createFurnace(0);
  oven.slots[1] = { item: "coal", count: 8 };
  state.furnaces.push(["0,41,3", oven]);
  const moved = structuredClone(state);
  moved.furnaces[0][1].slots[1] = null;
  expect(packChoice(structuredClone(state), moved, state)).toBe("other");
});

it("does not recreate chest contents used for building even when both packs ended empty", () => {
  const state = snap(0);
  state.containers.push(["0,41,3", [{ item: "oak_planks", count: 12 }]]);
  const spent = structuredClone(state);
  spent.containers[0][1][0] = null;
  expect(packChoice(structuredClone(state), spent, state)).toBe("other");
  spent.containers = [];
  expect(packChoice(structuredClone(state), spent, state, new Set(["0,41,3"]))).toBe("other");
  expect(packChoice(structuredClone(state), spent, state)).toBe("lead"); // no block edit, recover the spill
});
