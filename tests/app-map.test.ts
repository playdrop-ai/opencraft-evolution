/** What stands on the map: where one wakes, and where lost things lie. */
import { describe, expect, it } from "vitest";
import { Quilt } from "../src/app/quilt";
import { harm } from "../src/sim/vitals";
import { BLOCK } from "../src/content/blocks";
import { survey } from "../src/app/survey";
import { give, quietSim, FakeWorld, FLOOR } from "./sim-fake-world";

describe("the explored surface", () => {
  it("never surveys unknown places or fills in unloaded chunks", () => {
    const land = new FakeWorld(), quilt = new Quilt(), sim = quietSim(land);
    quilt.load({ patches: "0.0.0" });
    land.loaded = (x, z) => x < 16 || z < 16;
    const chart = quilt.view(sim, 0);
    expect(chart.surface!(0, 0)).toBeNull();
    land.loaded = () => true;
    expect(chart.surface!(1, 0)).toBeNull();
    expect(chart.surface!(0, 0)).toHaveLength(32 * 32 * 4);
    expect(quilt.save()).toEqual({ patches: "0.0.0", flags: [] });
  });

  it("recognizes a build at negative coordinates and replaces only its patch", () => {
    const land = new FakeWorld(), quilt = new Quilt(), sim = quietSim(land);
    quilt.load({ patches: "-1.-1.0 0.0.0" });
    const first = quilt.view(sim, 0).surface!, home = first(-1, -1)!, far = first(0, 0)!;
    land.put(-1, FLOOR + 1, -1, "red_wool");
    quilt.blockChanged(-1, FLOOR + 1, -1, BLOCK.red_wool);
    const next = quilt.view(sim, 0).surface!, built = next(-1, -1)!;
    expect(home.slice(-4)).not.toEqual(built.slice(-4));
    expect(built.at(-4)!).toBeGreaterThan(built.at(-3)!);
    expect(next(0, 0)).toBe(far);
  });

  it("draws sandy shallows lighter than deep water and looks past short grass", () => {
    const land = new FakeWorld();
    land.put(1, FLOOR + 1, 0, "short_grass");
    land.put(2, FLOOR, 0, "water");
    land.fill(3, FLOOR - 4, 0, 3, FLOOR, 0, "water");
    const pixels = survey(land, 0, 0, 4)!;
    expect(pixels.slice(0, 4)).toEqual(pixels.slice(4, 8));
    expect(pixels[8]).toBeGreaterThan(pixels[12]);
    expect(pixels[14]).toBeGreaterThan(pixels[12]);
  });

  it("spreads new terrain across frames, without charging cached patches", () => {
    const land = new FakeWorld(), quilt = new Quilt(), sim = quietSim(land);
    quilt.load({ patches: "0.0.0 1.0.0 2.0.0 3.0.0 4.0.0" });
    const first = quilt.view(sim, 0).surface!;
    for (let i = 0; i < 4; i++) expect(first(i, 0)).toBe(first(i, 0));
    expect(first(4, 0)).toBeUndefined();
    expect(quilt.view(sim, 0).surface!(4, 0)).toHaveLength(4096);
  });
});

describe("the marks on the map", () => {
  it("call the first place the start, until a bed has been touched", () => {
    const sim = quietSim(), quilt = new Quilt(), kinds = () => quilt.view(sim, 0).marks.map((m) => m.kind);
    expect(kinds()).toEqual(["start"]);
    sim.player.home = { x: 9, y: 41, z: 4 }; expect(kinds()).toEqual(["camp"]);
  });
  it("show where the things of a death lie, and nothing after a death with an empty pack", () => {
    const sim = quietSim(), p = sim.player, quilt = new Quilt(), lost = () => quilt.view(sim, 0).marks.filter((m) => m.kind === "lost");
    p.x = 40.5; p.health = 1; harm(sim, p, 5); expect(lost()).toEqual([]);
    give(sim, 0, "coal", 3); p.x = 40.5; p.health = 1; p.shield = 0; harm(sim, p, 5); expect(lost()).toMatchObject([{ x: 40.5 }]);
  });
});
