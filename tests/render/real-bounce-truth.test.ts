/** The bounced light of the game against light that is followed path by path: where they agree, its colour and strength are what the room itself asks for. */
import { describe, expect, it } from "vitest";
import { Boxes, EYE, ROOM, Rig, luma, room } from "./light-rig";
import { SPOTS, truth } from "./light-truth";

const lava = (): Boxes => room("red_wool", "blue_wool", false).fill([6, ROOM.y - 1, 13], [10, ROOM.y - 1, 16], "lava");

describe("bounced light and light followed path by path", () => {
  // Paths find a small pool less often than the sky and a wall in the sun, so its light takes more of them to be sure of.
  it.each([["sun and sky through the roof, red wool on the left", () => room("red_wool", "blue_wool"), 24000], ["the same with blue wool on the left", () => room("blue_wool", "red_wool"), 24000], ["a pool of lava in the closed room", lava, 40000]] as const)("agree in strength and colour: %s", (_, world, paths) => {
    const r = new Rig(world(), EYE).run(60), off: number[] = [];
    for (const [name, spot] of Object.entries(SPOTS)) {
      const t = truth(r, spot, paths), found = r.patch(...spot), share = luma(found) / luma(t); off.push(Math.abs(share - 1)); expect(share, name).toBeGreaterThan(0.85); expect(share, name).toBeLessThan(1.15);
      // Its colour: what red and blue have of the whole. Where next to nothing is left of one of them, chance rules both.
      for (const c of [0, 2]) expect(Math.abs(found[c] / luma(found) - t[c] / luma(t)) / Math.max(1, t[c] / luma(t)), `${name}, colour`).toBeLessThan(0.12);
    }
    expect(off.reduce((s, v) => s + v, 0) / off.length, "on the whole").toBeLessThan(0.06);
  }, 60000);
  it("agree on open land: before and behind walls, and under a roof that juts out", () => {
    const G = 70, up = [0, 1, 0] as const, land = new Boxes(G - 2).fill([-60, G - 1, -60], [60, G - 1, 60], "grass").fill([-6, G, -2], [6, G + 6, -2], "red_wool").fill([-6, G + 7, -2], [6, G + 7, 5], "limestone").fill([20, G, -8], [20, G + 5, 8], "limestone"), r = new Rig(land, [0.5, G + 1.7, 9.5]).run(70);
    for (const [name, spot] of Object.entries({ "ground under the roof": [[-3, G, 0], [4, G, 3], up], "underside of the roof": [[-3, G + 7, 0], [4, G + 7, 4], [0, -1, 0]], "red wall": [[-4, G + 1, -1], [5, G + 5, -1], [0, 0, 1]], "open ground": [[-3, G, 10], [4, G, 14], up], "grey wall in the shade": [[20, G + 1, -4], [20, G + 5, 4], [-1, 0, 0]], "ground behind it": [[21, G, -4], [23, G, 4], up] } as const)) {
      const t = truth(r, spot, 8000), found = r.patch(spot[0], spot[1], spot[2]); expect(Math.abs(luma(found) / luma(t) - 1), name).toBeLessThan(0.1);
      for (const c of [0, 2]) expect(Math.abs((found[c] * luma(t)) / (luma(found) * t[c]) - 1), `${name}, colour`).toBeLessThan(0.06);
    }
  }, 60000);
});
