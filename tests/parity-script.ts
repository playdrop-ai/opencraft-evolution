/** One minute of play written down tick by tick. The parity test runs it in Node, tools/parity.mjs in the real game. */
import type { PlayerInput } from "../src/contract";
import type { Session } from "../src/app/session";

export const PARITY_SEED = 7, PARITY_TICKS = 2400;

/** What the maker starts with, so that placing, crafting and eating all happen. */
export function pack(session: Session): void {
  const { slots } = session.sim.player;
  [["oak_log", 12], ["iron_pickaxe", 1], ["lantern", 9], ["bread", 4], ["stone_bricks", 30]].forEach(([item, count], i) => { slots[i] = { item: item as string, count: count as number }; });
  session.sim.player.food = 12;                                          // nobody eats bread on a full stomach
}

/** Walks in a wide bend, digs, places from two slots, jumps, crafts, eats, drops and rests. Depends on the tick alone. */
export function play(session: Session, tick: number): PlayerInput {
  if (tick === 100) session.command({ type: "moveStack", from: 0, to: 10, count: 6 });
  if (tick === 200) { session.command({ type: "layRecipe", recipe: "oak_planks", all: false }); session.command({ type: "craft", all: true }); session.command({ type: "closeContainer" }); }
  if (tick === 1390) session.command({ type: "eat", slot: 3 });          // between two rounds of work, which would break it off
  if (tick === 1100) session.command({ type: "dropStack", slot: 4, count: 3 });
  if (tick === 1500) session.command({ type: "moveStack", from: 2, to: 11, count: 4 });
  const beat = tick % 480, building = beat > 300 && beat < 420;
  return {
    tick, moveX: beat > 240 && beat < 280 ? 1 : 0, moveZ: beat < 240 ? 1 : 0,
    yaw: -1.84 + Math.floor(tick / 480) * 1.1 + (building ? Math.floor(beat / 30) * 0.4 : 0), pitch: beat < 240 ? -0.2 : -0.75,
    jump: beat % 60 < 4 && beat < 240, sprint: beat < 120, crouch: beat > 440,
    primary: beat >= 120 && beat < 300, secondary: building && beat % 30 < 6,
    slot: building ? (beat < 360 ? 4 : 2) : 1, flyToggle: false,
  };
}
