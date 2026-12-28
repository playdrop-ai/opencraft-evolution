/** Additional render data tests. They check the inputs to rendering, not framebuffer colors. */
import { it, expect, vi } from "vitest";
import type { WorldView, ActorView } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import { WorldScan } from "../src/render/styles/toon/scan";
import { brightPlaces } from "../src/render/core/camps";
import { Forge } from "../src/actors/mesh/forge";
import { longWaits, serve, someone } from "./actors/people-kit";
import { stage, view } from "./actors/stage-kit";
import { World } from "../src/world";

for (const high of [false, true])
  it("locates a torch on a " + (high ? "tall" : "short") + " narrow pillar", () => {
    const w = new World(7);
    w.load(0, 0, 2);
    const x = 8,
      z = 8,
      max = Math.max(...[3, 12].flatMap((x) => [3, 12].map((z) => w.top(x, z))));
    const y = Math.max(max, w.top(x, z)) + (high ? 18 : 2);
    expect(y).toBeLessThan(126);
    for (let i = w.top(x, z) + 1; i < y; i++) w.setBlock(x, i, z, BLOCK.stone);
    w.setBlock(x, y, z, BLOCK.torch);
    expect(w.get(x, y, z)).toBe(BLOCK.torch);
    expect(w.light(x, y, z) & 0xfff).toBeGreaterThan(0);
    let found = false;
    brightPlaces(w, 0, 0, (a, b, c) => {
      if (a === x && b === y && c === z) found = true;
    });
    expect(found).toBe(true);
  });

for (const roof of [false, true])
  it("keeps nearby Toon grass tufts " + (roof ? "under a stone roof" : "in the open"), () => {
    const land = {
      isLoaded: (x: number, z: number) => x >= 0 && x < 16 && z >= 0 && z < 16,
      top: (x: number, z: number) => (x === 8 && z === 8 ? (roof ? 45 : 41) : 40),
      light: () => 0xf000,
      get: (x: number, y: number, z: number) => {
        if (x === 8 && z === 8) {
          if (roof && y === 45) return BLOCK.stone;
          if (y === 41) return BLOCK.short_grass;
        }
        return y === 40 ? BLOCK.grass_block : y < 40 ? BLOCK.dirt : 0;
      },
    } as unknown as WorldView;
    const scan = new WorldScan(16, 8, 56, 0.6);
    try {
      for (let n = 0; n < 8; n++) scan.update(land, 8, 8, 50);
      expect(land.get(8, 41, 8)).toBe(BLOCK.short_grass);
      const tufts = scan.tufts.filter((t) => t.tall === 1).length;
      expect(tufts).toBeGreaterThan(0);
    } finally {
      scan.dispose();
    }
  });

it("brings back a friend after an extended motion-file outage without switching the look", async () => {
  const files = serve(),
    pass = longWaits();
  vi.spyOn(Forge.prototype, "build").mockImplementation(() => new Promise(() => {}));
  vi.spyOn(console, "error").mockImplementation(() => {});
  const s = stage(),
    actors = [
      someone("idle", { id: 1 }),
      someone("walk", { id: 2, z: -4, avatar: { body: "second" } } as Partial<ActorView>),
    ];
  const count = () => files.asked.filter((k) => k === "motions.bin").length;
  const step = async (n: number) => {
    pass(n);
    await new Promise((r) => setTimeout(r, 60));
    s.layer.update("pixel", view(1 + n, actors));
  };
  try {
    files.broken = Array(100).fill("motions.bin");
    s.add("pixel");
    s.layer.update("pixel", view(1, actors));
    await s.layer.people.ready("pixel");
    await step(2.1);
    await step(5.1);
    await step(15.1);
    await step(8);
    const before = count();
    expect(before).toBeGreaterThan(1);
    files.broken = [];
    for (let i = 0; i < 4; i++) await step(60);
    const recovery = { before, after: count(), visible: s.seen("pixel").some((m) => m.part === "second-near") };
    // A fresh choice of look is a positive control for the file becoming available.
    s.layer.people.chosen("pixel");
    await vi.waitFor(
      () => {
        s.layer.update("pixel", view(400, actors));
        expect(s.seen("pixel").some((m) => m.part === "second-near")).toBe(true);
      },
      { timeout: 5000, interval: 30 },
    );
    expect(recovery.visible).toBe(true);
  } finally {
    s.layer.dispose();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
}, 15_000);
