import { describe, expect, it } from "vitest";
import { HEIGHT, makeState } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import { V_DIMMED, World } from "../src/world";
import { FADE, glowOf } from "../src/world/blockinfo";
import { Rng } from "../src/world/hash";

const sky = (l: number): number => l >> 12, red = (l: number): number => (l >> 8) & 15;

/** Slow, obviously correct light: keep relaxing the rules over every cell until nothing changes. */
function reference(w: World, cx0: number, cz0: number, size: number): Uint16Array {
  const W = size * 16, L = W * W, blocks = new Uint16Array(L * HEIGHT), out = new Uint16Array(L * HEIGHT);
  for (let y = 0; y < HEIGHT; y++) for (let z = 0; z < W; z++) for (let x = 0; x < W; x++) blocks[y * L + z * W + x] = w.get(cx0 * 16 + x, y, cz0 * 16 + z);
  for (const ch of [12, 8, 4, 0]) {
    const lv = new Uint8Array(L * HEIGHT);
    for (let changed = true, pass = 0; changed; pass++) {
      changed = false;
      for (let k = 0; k < lv.length; k++) {
        const i = pass % 2 ? k : lv.length - 1 - k, fade = FADE[blocks[i] & 1023], y = Math.floor(i / L), r = i % L, x = r % W, z = (r - x) / W;
        let best = ch === 12 ? 0 : (glowOf(blocks[i]) >> ch) & 15;
        if (fade < 15) {
          const above = y === HEIGHT - 1 ? (ch === 12 ? 15 : 0) : lv[i + L], loss = Math.max(1, fade);
          best = Math.max(best, ch === 12 && above === 15 ? 15 - fade : above - loss);
          if (y > 0) best = Math.max(best, lv[i - L] - loss);
          if (x > 0) best = Math.max(best, lv[i - 1] - loss);
          if (x < W - 1) best = Math.max(best, lv[i + 1] - loss);
          if (z > 0) best = Math.max(best, lv[i - W] - loss);
          if (z < W - 1) best = Math.max(best, lv[i + W] - loss);
        }
        if (best > lv[i]) { lv[i] = best; changed = true; }
      }
    }
    for (let i = 0; i < lv.length; i++) out[i] |= lv[i] << ch;
  }
  return out;
}
function compare(w: World, cx0: number, cz0: number, size: number): number {
  const ref = reference(w, cx0, cz0, size), W = size * 16;
  let wrong = 0;
  for (let i = 0; i < ref.length; i++) {
    const y = Math.floor(i / (W * W)), r = i % (W * W);
    if (w.light(cx0 * 16 + (r % W), y, cz0 * 16 + Math.floor(r / W)) !== ref[i]) wrong++;
  }
  return wrong;
}

describe("light", () => {
  it("matches a brute-force solver on generated land", () => {
    const w = new World(7), s = w.landmarks.find((l) => l.kind === "cave")!;
    const cx = s.x >> 4, cz = s.z >> 4;
    for (const [dx, dz] of [[1, 1], [-1, 0], [0, 0], [0, -1], [1, 0], [-1, -1], [0, 1], [1, -1], [-1, 1]]) w.loadChunk(cx + dx, cz + dz);
    expect(compare(w, cx - 1, cz - 1, 3)).toBe(0);
  }, 300_000);

  it("still matches after hundreds of random edits, with lamps and leaves among them", () => {
    const w = new World(11), rng = new Rng(5);
    for (let z = 0; z < 2; z++) for (let x = 0; x < 2; x++) w.loadChunk(x, z);
    const kinds = [0, 0, BLOCK.stone, BLOCK.lantern, BLOCK.torch, BLOCK.oak_leaves, BLOCK.granite, BLOCK.water, makeState(BLOCK.lantern, V_DIMMED), BLOCK.poppy, BLOCK.glass];
    for (let i = 0; i < 600; i++) {
      const x = rng.int(0, 31), z = rng.int(0, 31), y = Math.min(127, Math.max(1, w.top(x, z) + rng.int(-9, 5)));
      w.setBlock(x, y, z, kinds[rng.int(0, kinds.length - 1)]);
    }
    w.setBlock(4, 127, 4, BLOCK.stone); w.setBlock(4, 127, 4, 0);
    expect(compare(w, 0, 0, 2)).toBe(0);
  }, 300_000);

  it("keeps a sealed room dark until a lamp or a hole changes that", () => {
    const w = new World(3), X = 40, Y = 100, Z = 40;
    w.load(X, Z, 2);
    for (let y = 0; y < 5; y++) for (let z = 0; z < 5; z++) for (let x = 0; x < 5; x++) {
      const wall = x % 4 === 0 || y % 4 === 0 || z % 4 === 0;
      w.setBlock(X + x, Y + y, Z + z, wall ? BLOCK.stone_bricks : 0);
    }
    expect(w.light(X + 2, Y + 2, Z + 2)).toBe(0);
    w.setBlock(X + 2, Y + 1, Z + 2, BLOCK.lantern);
    expect(w.light(X + 2, Y + 1, Z + 2)).toBe(0x0fc7);
    expect(red(w.light(X + 1, Y + 1, Z + 1))).toBe(13);
    // Nothing leaks through the walls.
    expect(w.light(X + 5, Y + 2, Z + 2)).toBe(0xf000);
    w.setBlock(X + 2, Y + 1, Z + 2, makeState(BLOCK.lantern, V_DIMMED));
    expect(w.light(X + 2, Y + 2, Z + 2)).toBe(0);
    w.setBlock(X + 2, Y + 4, Z + 2, 0);
    expect(sky(w.light(X + 2, Y + 2, Z + 2))).toBe(15);
    expect(sky(w.light(X + 1, Y + 1, Z + 1))).toBe(13);
    w.setBlock(X + 2, Y + 4, Z + 2, BLOCK.glass);        // glass lets the sky in
    expect(sky(w.light(X + 2, Y + 2, Z + 2))).toBe(15);
    w.setBlock(X + 2, Y + 4, Z + 2, BLOCK.stone_bricks);
    expect(w.light(X + 2, Y + 2, Z + 2)).toBe(0);
  });

  it("carries lamp light across chunk borders and takes it back", () => {
    const w = new World(3);
    w.load(16, 16, 2);
    const y = 110, before = w.light(20, y, 16);
    w.setBlock(15, y, 16, BLOCK.waylamp_lit);
    expect(red(w.light(20, y, 16))).toBe(10);
    w.setBlock(15, y, 16, 0);
    expect(w.light(20, y, 16)).toBe(before);
  });

  it("ends the same whether edits are made live or loaded from a save", () => {
    const a = new World(9), rng = new Rng(2);
    a.load(0, 0, 3);
    for (let i = 0; i < 200; i++) { const x = rng.int(-20, 30), z = rng.int(-20, 30); a.setBlock(x, a.top(x, z) + rng.int(0, 1), z, [0, BLOCK.lantern, BLOCK.sandstone][rng.int(0, 2)]); }
    const b = new World(9);
    b.importEdits(a.exportEdits());
    expect(b.contentHash(0, 0, 1)).toBe(a.contentHash(0, 0, 1));
    expect(b.hash()).toBe(a.hash());
  });
});
