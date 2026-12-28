/** The game's own browser harness uses installed Chrome, or skips if it is absent. */
import { expect, it } from "vitest";
import { FURNACE, type Stack } from "../src/contract";
import { moveStack } from "../src/sim/inventory";
import { put } from "../src/ui/pack/slots";
import { settled, sheets } from "./sheet";

it("lets a pointer swap a fresh and a worn pick in the same way as the simulation", () => {
  const slots: Stack[] = [0, 60].map((wear) => ({ item: "iron_pickaxe", count: 1, wear }));
  const action = put({ from: 0, item: "iron_pickaxe", count: 1 }, 1, 1, "hands", (slot) => slots[slot]);
  expect(moveStack(slots, 0, slots, 1, 1)).toBe(true);
  expect(slots[0].wear).toBe(60);
  expect(action?.commands).toEqual([{ type: "moveStack", from: 0, to: 1, count: 1 }]);
});

const { there, open } = await sheets();
for (const [ore, already] of [[7, 0], [32, 0], [7, 7]]) {
  it.skipIf(!there)(
    "loads enough coal for " + ore + " raw iron with " + already + " already in the furnace",
    async () => {
      const page = await open("screen=furnace&fresh");
      try {
        await page.evaluate(({ count, input, existing }) => {
          const { bag, state } = (window as any).sheet;
          for (let i = 0; i < 91; i++) if (i !== 50) bag.lay(i, null);
          bag.meet(bag.station);
          if (existing) bag.put(input, "raw_iron", existing);
          bag.put(0, "raw_iron", count);
          bag.put(1, "coal", 10);
          bag.show(state);
        }, { count: ore, input: FURNACE.input, existing: already });
        await settled(page);
        await page.locator('.oc-entry[data-item="iron_ingot"]').click();
        await settled(page);
        const state = await page.evaluate(({ input, fuel }) => {
          const { bag } = (window as any).sheet;
          return { ore: bag.at(input)?.count, spent: 10 - bag.at(1)?.count, fuel: bag.at(fuel)?.count };
        }, FURNACE);
        expect(state.ore).toEqual(ore + already);
        expect(state.spent).toEqual(Math.ceil((ore + already) / 8));
      } finally {
        await page.close();
      }
    },
    90_000,
  );
}
