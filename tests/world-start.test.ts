/** The first minute: where everybody wakes, what they see, and what they reach on foot. */
import { describe, expect, it } from "vitest";
import { BLOCK, blockDef } from "../src/content/blocks";
import { SEA, stateId } from "../src/contract";
import { World } from "../src/world";
import { walk } from "./world-walk";

const keyOf = (w: World, x: number, y: number, z: number): string => blockDef(w.get(x, y, z)).key;
/** How far from where one wakes the nearest block is that a hand can reach from the ground there. */
function nearest(w: World, wanted: (key: string) => boolean, far: number): number {
  const { x: sx, z: sz } = w.spawn; let best = Infinity;
  for (let z = Math.floor(sz - far); z <= sz + far; z++) for (let x = Math.floor(sx - far); x <= sx + far; x++) {
    const d = Math.hypot(x + 0.5 - sx, z + 0.5 - sz);
    if (d >= best || d > far) continue;
    for (let y = SEA - 2; y < SEA + 14; y++) if (wanted(keyOf(w, x, y, z)) && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => !blockDef(w.get(x + a, y, z + b)).solid && [1, 2].some((h) => blockDef(w.get(x + a, y - h, z + b)).solid && !keyOf(w, x + a, y - h, z + b).endsWith("leaves")))) { best = d; break; }
  }
  return best;
}
/**
 * What a picture 70 degrees high shows. Water lies flat before the eye, so it counts by the share of the width where some
 * of it is seen. The others are shares of the area; the mountain is land over the horizon more than eighty blocks away.
 */
function look(w: World): { water: number; mountain: number; wall: number; trees: number } {
  const { x, y, z } = w.spawn, l = w.generator.layout.look, n = { water: 0, mountain: 0, wall: 0, trees: 0 }, W = 48, H = 72, tan = Math.tan((35 * Math.PI) / 180);
  const wet = new Set<number>();
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const u = (((i + 0.5) / W) * 2 - 1) * tan * (16 / 9), v = (1 - ((j + 0.5) / H) * 2) * tan, len = Math.hypot(1, u, v), dx = (l.x - l.z * u) / len, dy = v / len, dz = (l.z + l.x * u) / len;
    for (let t = 0.5; t < 210; t += 0.35) {
      const px = x + dx * t, py = y + 1.62 + dy * t, pz = z + dz * t;
      if (py > 126) break;
      const s = w.get(Math.floor(px), Math.floor(py), Math.floor(pz)), d = blockDef(s);
      if (s === 0 || d.shape === "plant") continue;
      if (d.key === "water") wet.add(i); else if (t > 80 && dy > 0.05) n.mountain++; else if (t < 7 && dy > -0.15) n.wall++;
      if (d.key.endsWith("leaves") || d.key.endsWith("log")) n.trees++;
      break;
    }
  }
  for (const k of ["mountain", "wall", "trees"] as const) n[k] /= W * H;
  n.water = wet.size / W;
  return n;
}

describe("waking up", () => {
  it("happens on solid ground with room to stand, in a meadow, in every world", () => {
    for (let seed = 1; seed <= 60; seed++) {
      const w = new World(seed), { x, y, z } = w.spawn, X = Math.floor(x), Z = Math.floor(z);
      w.loadChunk(X >> 4, Z >> 4); w.loadChunk(X >> 4, (Z >> 4) + 1);
      const l = w.generator.layout.look; expect(Math.hypot(l.x, l.z)).toBeCloseTo(1, 9);
      expect(blockDef(w.get(X, y - 1, Z)).solid, `seed ${seed}`).toBe(true);
      for (const h of [0, 1, 2]) expect(w.boxesAt(X, y + h, Z).length, `seed ${seed}`).toBe(0);
      expect(w.regionAt(x, z)).toBe("plains");
    }
  });
  it("shows water, a mountain behind it and trees, and no wall in the way", () => {
    const poor: string[] = [];
    for (const seed of [7, 1, 2, 3, 42, 1234, 90210, 555]) {
      const w = new World(seed), l = w.generator.layout.look;
      for (let a = -32; a <= 216; a += 16) for (let b = -a - 40; b <= a + 40; b += 16) w.loadChunk(Math.floor(a * l.x - b * l.z) >> 4, Math.floor(a * l.z + b * l.x) >> 4);
      const v = look(w);
      if (v.water < 0.25 || v.mountain < 0.012 || v.trees < 0.03 || v.wall > 0.06) poor.push(`${seed}: ${JSON.stringify(v)}`);
    }
    expect(poor).toEqual([]);
  }, 300_000);
  it("has wood within ten steps, and stone within thirty", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const w = new World(seed); w.load(0, 0, 3);
      expect(nearest(w, (k) => k.endsWith("_log"), 40), `wood, seed ${seed}`).toBeLessThan(10.5);
      expect(nearest(w, (k) => ["stone", "granite", "diorite", "andesite", "limestone"].includes(k), 40), `stone, seed ${seed}`).toBeLessThan(30);
    }
  });
  it("has coal and iron within a short walk of the camp, open to the pick", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const w = new World(seed); w.load(0, 0, 6); let coal = 0, iron = 0;
      for (let z = -90; z <= 90; z++) for (let x = -90; x <= 90; x++) for (let y = 18; y < 100; y++) {
        const k = keyOf(w, x, y, z); if (k !== "coal_ore" && k !== "iron_ore") continue;
        if ([[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]].some(([a, b, c]) => w.get(x + a, y + b, z + c) === 0)) k === "coal_ore" ? coal++ : iron++;
      }
      expect(coal, `coal, seed ${seed}`).toBeGreaterThan(20); expect(iron, `iron, seed ${seed}`).toBeGreaterThan(8);
    }
  }, 300_000);
});

describe("getting about", () => {
  it.each([[1], [2], [3], [7], [42], [555], [1234], [90210]])("leads on foot to every tower, down the first cave and up again, world %i", (seed) => {
    const w = new World(seed), cave = w.landmarks.find((l) => l.kind === "cave")!, end = w.generator.layout.cave.at(-1)!;
    const goals = [...w.waylamps.map((l) => ({ name: `tower ${l.index}`, x: l.arrive.x, y: l.arrive.y, z: l.arrive.z, near: 2 })), { name: "cave", x: cave.x, y: cave.y, z: cave.z, near: 3 }, { name: "hall of the cave", x: Math.round(end.x), y: Math.round(end.y - end.r + 2), z: Math.round(end.z), near: 5 }];
    expect([...walk(w, w.spawn, goals, 340)].sort()).toEqual(goals.map((g) => g.name).sort());
    // Nobody shall be caught down there: the same way leads up again, without a block to climb on.
    const x = Math.round(end.x), z = Math.round(end.z); let y = Math.round(end.y);
    while (w.boxesAt(x, y - 1, z).length === 0) y--;
    expect(walk(w, { x, y, z }, [{ name: "camp", x: 0, y: w.spawn.y, z: 0, near: 4 }], 110).size, "back to the camp").toBe(1);
  }, 300_000);
  it("lets whoever swims in the first lake climb out again nearby", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const w = new World(seed), l = w.generator.layout.look, cx = Math.round(43 * l.x), cz = Math.round(43 * l.z), R = 40;
      w.load(cx, cz, 4);
      const solid = (x: number, y: number, z: number): boolean => blockDef(w.get(x, y, z)).solid, wet = (x: number, z: number): boolean => stateId(w.get(x, SEA - 1, z)) === BLOCK.water;
      const bank = (x: number, z: number): boolean => { const y = solid(x, SEA, z) ? SEA + 1 : SEA; return solid(x, y - 1, z) && !solid(x, y, z) && !solid(x, y + 1, z); };
      const far = new Map<string, number>(), queue: [number, number][] = [], sides = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (let z = cz - R; z <= cz + R; z++) for (let x = cx - R; x <= cx + R; x++) if (wet(x, z) && sides.some(([a, b]) => !wet(x + a, z + b) && bank(x + a, z + b))) { far.set(`${x},${z}`, 1); queue.push([x, z]); }
      for (let i = 0; i < queue.length; i++) for (const [a, b] of sides) {
        const [x, z] = queue[i], k = `${x + a},${z + b}`;
        if (Math.max(Math.abs(x + a - cx), Math.abs(z + b - cz)) <= R && wet(x + a, z + b) && !far.has(k)) { far.set(k, far.get(`${x},${z}`)! + 1); queue.push([x + a, z + b]); }
      }
      let lake = 0, worst = 0;
      for (let z = cz - 16; z <= cz + 16; z++) for (let x = cx - 16; x <= cx + 16; x++) if (wet(x, z)) { lake++; worst = Math.max(worst, far.get(`${x},${z}`) ?? Infinity); }
      expect(lake, `seed ${seed}`).toBeGreaterThan(400); expect(worst, `seed ${seed}`).toBeLessThan(32);
    }
  });
});
