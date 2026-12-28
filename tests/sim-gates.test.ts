/** Gates and trapdoors: how they are set down, who gets through, and what joins them. The blocks of nine and the lantern pumpkin too. */
import { describe, expect, it } from "vitest";
import { makeState, stateId, stateVariant } from "../src/contract";
import { BLOCK, BLOCKS, WOODS, blockDef } from "../src/content/blocks";
import { fuelOf, matchGrid } from "../src/content/recipes";
import { homeAt } from "../src/sim/home";
import { open, stands } from "../src/sim/creatures/ground";
import { collisionBoxes, linksAt, modelOf, pickBoxes } from "../src/world/shapes";
import { V_DOOR_TOP, V_HIGH, V_OPEN, facingOf, isOpen } from "../src/world/variants";
import { FLOOR, FakeWorld, dig, give, have, lying, quietSim, run, use } from "./sim-fake-world";

const G = FLOOR + 1, gate = (v: number) => makeState(BLOCK.oak_fence_gate, v), hatch = (v: number) => makeState(BLOCK.oak_trapdoor, v);

describe("a gate", () => {
  it("spans the way of whoever sets it down, swings away from whoever opens it, and lets them through", () => {
    const w = new FakeWorld(), sim = quietSim(w); give(sim, 0, "oak_fence_gate", 2);
    // Fences to both sides, or somebody would walk around it.
    for (const x of [-3, -2, -1, 1, 2, 3]) w.put(x, G, -2, "oak_fence");
    use(sim, 0.5, G, -1.5);
    expect(w.key(0, G, -2)).toBe("oak_fence_gate"); expect(facingOf(w.get(0, G, -2)) >> 1, "it lies across the view").toBe(1);
    expect(have(sim, "oak_fence_gate")).toBe(1);
    // Shut, nobody passes, and nobody jumps over.
    run(sim, 90, { yaw: 0, pitch: 0, moveZ: 1, jump: true }); expect(sim.player.z).toBeGreaterThan(-1.5);
    run(sim, 30, { yaw: 0 });
    use(sim, 0.5, G + 0.5, -1.5); expect(isOpen(w.get(0, G, -2))).toBe(true); expect(facingOf(w.get(0, G, -2))).toBe(3);
    run(sim, 90, { yaw: 0, pitch: 0, moveZ: 1 }); expect(sim.player.z).toBeLessThan(-2.5);
    // From the other side it is shut again, and the next time it swings the other way.
    sim.player.z = -4; run(sim, 5);
    use(sim, 0.5, G + 0.5, -1.5); expect(isOpen(w.get(0, G, -2))).toBe(false);
    use(sim, 0.5, G + 0.5, -1.5); expect(isOpen(w.get(0, G, -2))).toBe(true); expect(facingOf(w.get(0, G, -2))).toBe(2);
  });
  it("is a fence to a creature while it is shut, and a way through once it is open", () => {
    const w = new FakeWorld(); w.setBlock(4, G, 4, gate(0));
    expect(open(w, 4, G, 4)).toBe(false); expect(stands(w, 4, G + 1, 4, 1, false)).toBe(false);
    w.setBlock(4, G, 4, gate(V_OPEN));
    expect(open(w, 4, G, 4)).toBe(true); expect(stands(w, 4, G, 4, 2, false)).toBe(true); expect(stands(w, 4, G + 1, 4, 1, false)).toBe(false);
  });
  it("is joined by the fence and the wall it stands in, and by nothing at its leaves", () => {
    for (const [key, joins] of [["oak_fence", true], ["cobblestone_wall", true], ["glass_pane", false]] as const) for (let facing = 0; facing < 4; facing++) for (const swung of [0, V_OPEN]) {
      const w = new FakeWorld(); w.setBlock(4, G, 4, gate(facing | swung));
      const along = facing < 2 ? [[4, 3, 4], [4, 5, 8]] : [[3, 4, 1], [5, 4, 2]], across = facing < 2 ? [[3, 4], [5, 4]] : [[4, 3], [4, 5]];
      for (const [x, z, bit] of along) { w.put(x, G, z, key); expect(linksAt(w.get, x, G, z, w.get(x, G, z)), `${key} beside it`).toBe(joins ? bit : 0); }
      for (const [x, z] of across) { w.put(x, G, z, key); expect(linksAt(w.get, x, G, z, w.get(x, G, z)), `${key} before it`).toBe(0); }
    }
  });
  it("is as high as a fence while it is shut, and taken hold of in the middle while it is open", () => {
    for (let f = 0; f < 4; f++) {
      expect(collisionBoxes(gate(f)).map((b) => b.y1)).toEqual([1.5]); expect(collisionBoxes(gate(f | V_OPEN))).toEqual([]);
      expect(pickBoxes(gate(f | V_OPEN))).toEqual(pickBoxes(gate(f)));
      // Its rails lie at the height of those of a fence, so that the line goes on.
      const heights = (parts: readonly (readonly number[])[]) => parts.filter((p) => p[4] - p[1] === 3 && Math.max(p[3] - p[0], p[5] - p[2]) > 3).map((p) => `${p[1]}-${p[4]}`);
      expect(new Set(heights(modelOf(gate(f)).parts))).toEqual(new Set(["12-15", "6-9"])); expect(new Set(heights(modelOf(makeState(BLOCK.oak_fence), 1).parts))).toEqual(new Set(["12-15", "6-9"]));
    }
  });
});

describe("a trapdoor", () => {
  it("hinges on the side it was set against, low or high as it was aimed at, and toward whoever sets it on the floor", () => {
    const w = new FakeWorld(), sim = quietSim(w); give(sim, 0, "oak_trapdoor", 9); w.put(0, G + 1, -2, "stone");
    use(sim, 0.5, G + 1.2, -1.001); expect(stateVariant(w.get(0, G + 1, -1))).toBe(2);
    dig(sim, 0.5, G + 1.05, -0.5); expect(w.get(0, G + 1, -1)).toBe(0);
    use(sim, 0.5, G + 1.8, -1.001); expect(stateVariant(w.get(0, G + 1, -1))).toBe(2 | V_HIGH);
    use(sim, 2.5, G, -2.5); expect(w.key(2, G, -3)).toBe("oak_trapdoor"); expect(stateVariant(w.get(2, G, -3)) & (V_HIGH | V_OPEN)).toBe(0);
  });
  it("opens at a touch, lets a body fall through, and carries one while it is shut", () => {
    const w = new FakeWorld(), sim = quietSim(w);
    // A shaft of three blocks with the trapdoor at its mouth, under the feet.
    for (let y = FLOOR; y > FLOOR - 3; y--) w.setBlock(0, y, 0, 0);
    w.setBlock(0, FLOOR, 0, hatch(2 | V_HIGH)); run(sim, 20); expect(sim.player.y).toBeCloseTo(FLOOR + 1, 2);
    use(sim, 0.5, FLOOR + 1, 0.4); expect(isOpen(w.get(0, FLOOR, 0))).toBe(true);
    run(sim, 60); expect(sim.player.y).toBeLessThan(FLOOR - 1);
  });
  it("carries on the ladder below it, so that a shaft can be shut over one's head", () => {
    for (const [facing, climbs] of [[2, true], [3, false]] as const) {
      const w = new FakeWorld(), sim = quietSim(w);
      for (let y = FLOOR; y > FLOOR - 5; y--) { w.setBlock(0, y, 0, 0); if (y < FLOOR) w.put(0, y, 0, "ladder", 2); }
      w.setBlock(0, FLOOR, 0, hatch(facing | V_HIGH | V_OPEN)); run(sim, 1); sim.player.y = FLOOR - 4; sim.player.vy = 0;
      run(sim, 260, { yaw: 0, pitch: 0, moveZ: 1 });
      expect(sim.player.y >= FLOOR + 1, `hinge ${facing}`).toBe(climbs); if (climbs) expect(sim.player.z).toBeLessThan(0);
    }
  });
  it("keeps the rain out while it is shut, and closes a room like a door", () => {
    const w = new FakeWorld(); w.fill(-2, G, -2, 2, G + 3, 2, "oak_planks"); for (let x = -1; x < 2; x++) for (let y = G; y < G + 3; y++) for (let z = -1; z < 2; z++) w.setBlock(x, y, z, 0);
    w.put(0, G, 0, "torch"); w.put(0, G, 2, "oak_door", 2); w.put(0, G + 1, 2, "oak_door", 2 | V_DOOR_TOP);
    w.setBlock(0, G + 3, 0, hatch(V_HIGH)); expect(homeAt(w, 0, G, 0)).toMatchObject({ roof: true, closed: true });
    w.setBlock(0, G + 3, 0, hatch(V_HIGH | V_OPEN)); expect(homeAt(w, 0, G, 0).roof).toBe(false);
  });
  it("is no floor for a creature while it stands open", () => {
    const w = new FakeWorld(); w.setBlock(4, G, 4, hatch(0)); expect(stands(w, 4, G + 1, 4, 2, false)).toBe(true);
    w.setBlock(4, G, 4, hatch(V_OPEN)); expect(stands(w, 4, G + 1, 4, 2, false)).toBe(false);
  });
  it("lies as thin as a door and stands where its hinge is", () => {
    const at = (v: number) => { const [b] = collisionBoxes(hatch(v)); return [b.x0, b.y0, b.z0, b.x1, b.y1, b.z1].map((k) => k * 16); };
    expect(at(0)).toEqual([0, 0, 0, 16, 3, 16]); expect(at(V_HIGH)).toEqual([0, 13, 0, 16, 16, 16]);
    expect([0, 1, 2, 3].map((f) => at(f | V_OPEN))).toEqual([[0, 0, 0, 3, 16, 16], [13, 0, 0, 16, 16, 16], [0, 0, 0, 16, 16, 3], [0, 0, 13, 16, 16, 16]]);
  });
});

describe("nine to a block", () => {
  it("goes in and comes out whole, and coal burns longer as a block", () => {
    for (const [key, piece] of [["coal_block", "coal"], ["copper_block", "copper_ingot"], ["iron_block", "iron_ingot"], ["gold_block", "gold_ingot"], ["diamond_block", "diamond"]]) {
      expect(matchGrid(new Array(9).fill(piece), 3)?.gives).toEqual({ item: key, count: 1 }); expect(matchGrid([key, null, null, null], 2)?.gives).toEqual({ item: piece, count: 9 });
      expect(blockDef(BLOCK[key]).drop).toBe(key);
    }
    expect(fuelOf("coal_block")).toBe(fuelOf("coal") * 10);
  });
  it("leaves nothing to a pick that is too soft", () => {
    for (const [key, pick, n] of [["iron_block", "wood_pickaxe", 0], ["iron_block", "stone_pickaxe", 1], ["diamond_block", "stone_pickaxe", 0], ["diamond_block", "iron_pickaxe", 1], ["coal_block", "wood_pickaxe", 1]] as const) {
      const w = new FakeWorld(), sim = quietSim(w); w.put(0, G + 1, -2, key); give(sim, 0, pick); dig(sim, 0.5, G + 1.5, -1.001);
      expect(have(sim, key) + lying(sim, key), `${key} with ${pick}`).toBe(n);
    }
  });
});

describe("a lantern cut from a pumpkin", () => {
  it("takes a pumpkin over a torch, looks at whoever sets it down, and lights the way", () => {
    expect(matchGrid(["pumpkin", null, "torch", null], 2)?.id).toBe("jack_o_lantern"); expect(matchGrid(["torch", null, "pumpkin", null], 2)).toBeNull();
    const w = new FakeWorld(), sim = quietSim(w); give(sim, 0, "jack_o_lantern"); use(sim, 0.5, G, -1.5);
    expect(w.key(0, G, -2)).toBe("jack_o_lantern"); expect(facingOf(w.get(0, G, -2))).toBe(2); expect(Math.max(...blockDef(BLOCK.jack_o_lantern).glow)).toBe(15);
  });
});

it("every wood has its gate and its trapdoor, and new blocks lie at the end of the table", () => {
  for (const w of WOODS) expect([BLOCK[`${w}_fence_gate`], BLOCK[`${w}_trapdoor`]].every((id) => id > BLOCK.glowspring)).toBe(true);
  // The numbers of the first saved worlds of 2.0. They never change.
  expect([BLOCK.glowspring, stateId(gate(0)), BLOCK.jack_o_lantern, BLOCKS[0].key]).toEqual([BLOCK.lava + 1, BLOCK.glowspring + 1, BLOCK.glowspring + 14, "air"]);
});
