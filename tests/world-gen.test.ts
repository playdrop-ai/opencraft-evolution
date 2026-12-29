/** The land is the same everywhere, holds together, and gives a player what the first days need. */
import { describe, expect, it } from "vitest";
import { buildSync } from "esbuild";
import { BLOCK, BLOCKS, blockDef } from "../src/content/blocks";
import { CHUNK, HEIGHT, SEA } from "../src/contract";
import { GENERATOR_VERSION, Generator, LAVA_LEVEL, World } from "../src/world";
import { newColumn } from "../src/world/gen/layout";

const keyOf = (state: number): string => blockDef(state).key;
const isLiquid = (state: number): boolean => blockDef(state).shape === "liquid" && state !== 0;

/** Finished chunks of a square of the land in one array, x fastest, then z, then y. */
function slab(seed: number, cx0: number, cz0: number, n: number): { b: Uint16Array; w: number; at: (x: number, y: number, z: number) => number } {
  const g = new Generator(seed), w = n * CHUNK, b = new Uint16Array(w * w * HEIGHT);
  for (let cz = 0; cz < n; cz++) for (let cx = 0; cx < n; cx++) {
    const c = g.chunk(cx0 + cx, cz0 + cz);
    for (let y = 0; y < HEIGHT; y++) for (let z = 0; z < CHUNK; z++) b.set(c.subarray((y << 8) | (z << 4), ((y << 8) | (z << 4)) + CHUNK), (y * w + cz * CHUNK + z) * w + cx * CHUNK);
  }
  return { b, w, at: (x, y, z) => (y * w + z) * w + x };
}

describe("the same land everywhere", () => {
  it("gives the same blocks and light for the same seed, in any loading order", () => {
    const a = new World(41), b = new World(41);
    for (let i = 24; i >= 0; i--) b.loadChunk((i % 5) - 2, Math.floor(i / 5) - 2);
    expect(b.contentHash(8, 8, 1)).toBe(a.contentHash(8, 8, 1));
    expect(new World(42).contentHash(8, 8, 1)).not.toBe(a.contentHash(8, 8, 1));
    expect(new World("a name").seed).toBe(new World("a name").seed);
  });
  it("does not depend on what was asked before, however far away", () => {
    const fresh = new Generator(9).chunk(3, -5), g = new Generator(9);
    // More chunks than are kept, so that every neighbour of the one compared has been thrown away once.
    for (let i = 0; i < 260; i++) g.chunk(i % 20, Math.floor(i / 20));
    g.regionAt(900, 60, 900); g.layout.landmarksIn(-2000, -2000, 900);
    expect(g.chunk(3, -5)).toEqual(fresh);
  });
  it("is the same in the page and in the room: two builds of the code, one land", () => {
    const run = (platform: "browser" | "node", minify: boolean): string => {
      const code = buildSync({ stdin: { contents: `import { World } from "./src/world/world"; export default new World(77).contentHash(40, -30, 1);`, resolveDir: ".", loader: "ts" }, bundle: true, format: "iife", globalName: "land", write: false, platform, minify, target: platform === "node" ? "node20" : "es2020" }).outputFiles[0].text;
      return new Function(`${code};return land.default`)() as string;
    };
    const here = new World(77).contentHash(40, -30, 1);
    expect(run("browser", true)).toBe(here); expect(run("node", false)).toBe(here);
  });
  // Version 4 is the land of 2.0: hills from smooth 3D noise, regions of the classic kind, new blocks.
  it("has not drifted: raise GENERATOR_VERSION when this value changes on purpose", () => {
    // The camp, the red canyon, the shore of a frozen lake, a swamp with a hut in it, the way down the first cave, a hill with
    // spruces and a shaft. The land of version 4 was drawn anew before 2.0 went out: shelves, trees one walks under, shafts.
    const w = new World(1234), at = (x: number, z: number): string => w.contentHash(x, z, 1), way = w.generator.layout.cave[32];
    expect([GENERATOR_VERSION, at(8, 8), at(-124, -244), at(416, 368), at(-271, 40), at(way.x, way.z), at(440, 240), at(182, -23)]).toEqual([4, "dbe10fac0ca9813c", "7c312f90adb6c0dc", "9a4a8753b64c08a3", "542dbf27f7d08449", "e27aa75cf9ce7a8f", "d4bd606003db1678", "27d9ecb1da41f045"]);
  });
  it("tells the far hills the height that the blocks then have", () => {
    const g = new Generator(7), col = newColumn();
    let off = 0, n = 0;
    for (const [cx, cz] of [[0, 0], [9, 5], [-20, 14], [31, -40], [-44, 3]]) {
      const t = g.terrain(cx, cz);
      for (let c = 0; c < 256; c += 5) { const h = g.layout.column(cx * 16 + (c & 15) + 0.5, cz * 16 + (c >> 4) + 0.5, col); n++; if (Math.abs(t.tops[c] + 0.5 - h.height) > h.wild + 2.5) off++; }
    }
    // A cave that comes up to the light may take the top away here and there.
    expect(off / n).toBeLessThan(0.03);
  });
  it("names the region of a place, and the caves far below it", () => {
    const g = new Generator(5);
    expect(g.regionAt(0, 15, 0)).toBe("caves"); expect(g.regionAt(0, 70, 0)).toBe("plains");
  });
});

describe("land that holds together", () => {
  const spots: [string, number, number, number][] = [["round the camp", 7, -7, -7], ["round another camp", 42, -7, -7], ["in the mountains", 7, 30, -64], ["far away", 90210, 400, -300]];
  it.each(spots)("leaves nothing in the air %s: no crumb of ground, no log, no leaf", (_, seed, cx, cz) => {
    const n = 14, { b, w } = slab(seed, cx, cz, n), firm = (i: number): boolean => b[i] !== 0 && !isLiquid(b[i]);
    const held = new Uint8Array(b.length), queue: number[] = [];
    // Everything firm that hangs together with the bottom of the world, face to face.
    for (let i = 0; i < w * w; i++) { held[i] = 1; queue.push(i); }
    while (queue.length) {
      const i = queue.pop()!, x = i % w, z = Math.floor(i / w) % w;
      for (const [d, ok] of [[1, x < w - 1], [-1, x > 0], [w, z < w - 1], [-w, z > 0], [w * w, i + w * w < b.length], [-w * w, i >= w * w]] as const) if (ok && !held[i + d] && firm(i + d)) { held[i + d] = 1; queue.push(i + d); }
    }
    const loose: string[] = [];
    for (let i = 0; i < b.length; i++) {
      const x = i % w, z = Math.floor(i / w) % w;
      // At the rim of the square a tree may stand outside it.
      if (held[i] || !firm(i) || x < 14 || z < 14 || x > w - 15 || z > w - 15 || keyOf(b[i]) === "lily_pad") continue;
      loose.push(`${keyOf(b[i])} at ${cx * 16 + x},${Math.floor(i / w / w)},${cz * 16 + z}`);
    }
    expect(loose).toEqual([]);
  }, 300_000);

  it.each(spots)("leaves every liquid at rest %s", (_, seed, cx, cz) => {
    const { b, w, at } = slab(seed, cx, cz, 12), wrong: string[] = [];
    let water = 0, lava = 0;
    for (let y = 1; y < HEIGHT; y++) for (let z = 1; z < w - 1; z++) for (let x = 1; x < w - 1; x++) {
      const s = b[at(x, y, z)];
      if (!isLiquid(s)) continue;
      const key = keyOf(s);
      if (key === "water") { water++; if (y >= SEA) wrong.push(`water over the sea at ${x},${y},${z}`); }
      if (key === "lava") { lava++; if (y > LAVA_LEVEL) wrong.push(`lava at ${x},${y},${z}`); }
      for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0]]) {
        const o = b[at(x + dx, y + dy, z + dz)];
        if (keyOf(o) !== key && (o === 0 || isLiquid(o) || !blockDef(o).solid)) wrong.push(`${key} beside ${keyOf(o)} at ${x},${y},${z}`);
      }
    }
    expect(wrong.slice(0, 20)).toEqual([]);
    expect(lava).toBeGreaterThan(200); if (cx === -7) expect(water).toBeGreaterThan(2000);
  }, 300_000);

  it("closes the world with bedrock below, and never a hole in it", () => {
    const { b } = slab(3, 5, 5, 6);
    for (let i = 0; i < (6 * 16) ** 2; i++) expect(b[i]).toBe(BLOCK.bedrock);
  });
});

describe("what lies in the rock", () => {
  // Sixty-four chunks apart from each other, so that one odd valley does not decide.
  const counts = (seed: number): { byKey: Record<string, number>; byHeight: Record<string, number[]> } => {
    const g = new Generator(seed), byKey: Record<string, number> = {}, byHeight: Record<string, number[]> = {};
    for (let i = 0; i < 64; i++) g.chunk((i % 8) * 9 - 32, Math.floor(i / 8) * 9 - 32).forEach((s, c) => {
      const key = keyOf(s);
      if (!key.endsWith("_ore")) return;
      byKey[key] = (byKey[key] ?? 0) + 1 / 64; (byHeight[key] ??= new Array(16).fill(0))[c >> 11]++;
    });
    return { byKey, byHeight };
  };
  it("is much coal and iron, some copper, little gold, few diamonds and hardly any umbrite", () => {
    for (const seed of [7, 42, 1234]) {
      const { byKey: k } = counts(seed), what = `seed ${seed} ${JSON.stringify(k)}`;
      expect(k.coal_ore, what).toBeGreaterThan(110); expect(k.coal_ore, what).toBeLessThan(260);
      expect(k.iron_ore, what).toBeGreaterThan(50); expect(k.iron_ore, what).toBeLessThan(150);
      expect(k.copper_ore, what).toBeGreaterThan(20); expect(k.gold_ore, what).toBeGreaterThan(5); expect(k.gold_ore, what).toBeLessThan(30);
      expect(k.diamond_ore, what).toBeGreaterThan(2.5); expect(k.diamond_ore, what).toBeLessThan(10);
      expect(k.umbrite_ore, what).toBeGreaterThan(0.1); expect(k.umbrite_ore, what).toBeLessThan(3);
    }
  });
  it("lies where one looks for it: coal and iron from the grass down, diamond only near the lava", () => {
    const { byHeight: h } = counts(11), above = (key: string, y: number): number => h[key].slice(y / 8).reduce((a, b) => a + b, 0) / h[key].reduce((a, b) => a + b, 0);
    expect(above("coal_ore", 32)).toBeGreaterThan(0.3); expect(above("iron_ore", 32)).toBeGreaterThan(0.2);
    expect(above("diamond_ore", 24)).toBe(0); expect(above("gold_ore", 40)).toBe(0); expect(above("umbrite_ore", 16)).toBe(0);
  });
  it("can be reached: every kind shows in the wall of a cave near the camp, and none is shut in bedrock", () => {
    for (const seed of [7, 42, 1234]) {
      const { b, w, at } = slab(seed, -8, -8, 16), shown: Record<string, number> = {}, shut: string[] = [];
      for (let y = 1; y < 100; y++) for (let z = 1; z < w - 1; z++) for (let x = 1; x < w - 1; x++) {
        const key = keyOf(b[at(x, y, z)]);
        if (!key.endsWith("_ore")) continue;
        const sides = [at(x + 1, y, z), at(x - 1, y, z), at(x, y, z + 1), at(x, y, z - 1), at(x, y + 1, z), at(x, y - 1, z)].map((i) => b[i]);
        if (sides.some((s) => s === 0 || isLiquid(s))) shown[key] = (shown[key] ?? 0) + 1;
        // The lid of the Well is of umbrite too: it opens from above.
        if (sides.every((s) => s === BLOCK.bedrock)) shut.push(`${key} at ${x},${y},${z}`);
      }
      expect(shut).toEqual([]);
      for (const key of ["coal_ore", "iron_ore", "copper_ore", "gold_ore", "diamond_ore", "umbrite_ore"]) expect(shown[key] ?? 0, `${key}, seed ${seed}`).toBeGreaterThan(key === "umbrite_ore" ? 0 : 5);
    }
  }, 300_000);
  it("turns dark below, and glows here and there", () => {
    const { b, w } = slab(7, -8, -8, 16), n: Record<string, number> = {};
    for (let i = 0; i < b.length; i++) { const key = keyOf(b[i]); if (Math.floor(i / w / w) < 12) n[key] = (n[key] ?? 0) + 1; else if (key === "glow_crystal") n.crystal = (n.crystal ?? 0) + 1; }
    expect(n.dark_stone).toBeGreaterThan(100 * (n.stone ?? 0)); expect(n.crystal).toBeGreaterThan(30);
  });
});

describe("caves", () => {
  it("hang together: most of the hollow rock under a square of land is one system", () => {
    for (const seed of [7, 42]) {
      const { b, w } = slab(seed, 20, 20, 12), open = (i: number): boolean => b[i] === 0 || keyOf(b[i]) === "lava" || keyOf(b[i]) === "glow_crystal", top = w * w * 38;
      const seen = new Uint8Array(top), sizes: number[] = [];
      for (let from = 0; from < top; from++) {
        if (seen[from] || !open(from)) continue;
        const queue = [from]; seen[from] = 1; let size = 0;
        while (queue.length) {
          const i = queue.pop()!, x = i % w, z = Math.floor(i / w) % w; size++;
          for (const [d, ok] of [[1, x < w - 1], [-1, x > 0], [w, z < w - 1], [-w, z > 0], [w * w, i + w * w < top], [-w * w, i >= w * w]] as const) if (ok && !seen[i + d] && open(i + d)) { seen[i + d] = 1; queue.push(i + d); }
        }
        sizes.push(size);
      }
      // A part with wide halls in it, like this one of seed 42, is a sixth hollow. The land as a whole is an eighth.
      const all = sizes.reduce((a, s) => a + s, 0), share = all / top;
      expect(share, `share of air, seed ${seed}`).toBeGreaterThan(0.03); expect(share).toBeLessThan(0.17);
      expect(Math.max(...sizes) / all, `seed ${seed}`).toBeGreaterThan(0.5);
    }
  }, 300_000);
});

describe("regions", () => {
  it("are all there within a kilometre of the camp, none of them everywhere", () => {
    for (const seed of [7, 42, 1234]) {
      const g = new Generator(seed), n: Record<string, number> = {};
      let all = 0;
      for (let z = -1000; z <= 1000; z += 25) for (let x = -1000; x <= 1000; x += 25) { const r = g.regionAt(x, 127, z); n[r] = (n[r] ?? 0) + 1; all++; }
      const what = `seed ${seed} ${JSON.stringify(n)}`;
      for (const r of ["plains", "forest", "birch_forest", "taiga", "snowy_peaks", "desert", "red_canyon", "swamp", "river", "lake", "beach"]) expect(n[r] ?? 0, `${r}, ${what}`).toBeGreaterThan(0);
      expect(Math.max(...Object.values(n)) / all, what).toBeLessThan(0.42);
      expect(((n.river ?? 0) + (n.lake ?? 0)) / all, what).toBeLessThan(0.34);
    }
  });
});

describe("the price of it", () => {
  it("keeps to its share of time and memory", () => {
    const w = new World(7);
    w.load(0, 0, 3);
    const from = process.cpuUsage(), before = w.cost.chunks;
    w.load(0, 0, 11);
    const spent = process.cpuUsage(from), each = (spent.user + spent.system) / 1000 / (w.cost.chunks - before);
    // Two to three milliseconds with light on the machine this was made on. Time of the processor and not of the clock, for the
    // machine may be busy with other things, and a wide limit, for then this one runs on its slow cores.
    expect(each).toBeLessThan(15);
    const g = w.generator as unknown as { bare: Map<number, { blocks: Uint16Array }>; kept: Map<number, { blocks: Uint16Array }> };
    const buffers = new Set([...g.bare.values(), ...g.kept.values()].map((t) => t.blocks.buffer));
    expect([...buffers].reduce((sum, x) => sum + x.byteLength, 0)).toBeLessThan(32 * 1024 * 1024);
  });
  it("knows every block it uses", () => {
    const g = new Generator(7);
    for (const [x, z] of [[0, 0], [5, -13], [12, 40]]) for (const s of g.chunk(x, z)) if (!(BLOCKS[s & 1023]?.id === (s & 1023))) throw new Error(`state ${s}`);
  });
});
