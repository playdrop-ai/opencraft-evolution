/** Things in hands and on the ground: sound in every look, told from each other, never edge-on, and built in the right order. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { STYLES, type StyleId } from "../../src/contract";
import { ITEMS } from "../../src/content/items";
import { itemModel } from "../../src/actors/items";
import { makeMesh } from "../../src/actors/mesh/make";
import type { LookMesh } from "../../src/actors/mesh/build";
import type { MeshData } from "../../src/actors/mesh/sink";
import { copiesOf, HandFeel, newDrop, placeDrop } from "../../src/actors/draw/stage";
import { rotQ } from "../../src/actors/rig/pose";
import { Forge } from "../../src/actors/mesh/forge";
import { PosePalette } from "../../src/actors/draw/palette";

vi.setConfig({ testTimeout: 120_000 });
// Building blocks the thread, so the runner gets a turn after every test. Without it a busy machine loses its worker.
afterEach(() => new Promise<void>((done) => setTimeout(done, 0)));
const parts = (m: LookMesh): MeshData[] => (m.veil ? [m.solid, m.veil] : [m.solid]);
const tris = (m: LookMesh) => parts(m).reduce((n, d) => n + d.index.length / 3, 0);
const keys = [...ITEMS.map((i) => i.key), "ember_spark", "wing", "nothing_known"];

describe("items", () => {
  it.each(STYLES)("keeps the in-flight shaft parallel to its path in %s", (style) => {
    for (const item of ["arrow", "glow_arrow"]) {
      const mesh = makeMesh("item:" + item, style, 0).solid.position;
      const span = (axis: number) => {
        const a = mesh.filter((_, i) => i % 3 === axis);
        return Math.max(...a) - Math.min(...a);
      };
      expect(span(2)).toBeGreaterThan(Math.max(span(0), span(1)) * 2);
      for (const flight of [[12, -3, -17], [-4, 8, 13], [0, -14, 0]] as [number, number, number][]) {
        const d = { id: 1, item, x: 2, y: 3, z: 4, age: .3, flight }, m = newDrop(d);
        const p = placeDrop(d, m, .8, itemModel(item));
        expect(p.place).toEqual([d.x, d.y, d.z]);
        const axis = rotQ(p.spin, [0, 0, 1]);
        flight.forEach((v, i) => expect(axis[i]).toBeCloseTo(v / Math.hypot(...flight), 6));
      }
    }
  });

  it.each(STYLES.map((s) => [s]))("every item has its own sound model in the %s look", (look: StyleId) => {
    for (const key of keys) {
      const m = makeMesh(`item:${key}`, look, 0), bones = itemModel(key).sculpt.bones.length, n = tris(m);
      for (const d of parts(m)) {
        const count = d.position.length / 3;
        if (!d.position.every(Number.isFinite)) throw new Error(`${key}: a position is not a number`);
        if (d.index.some((i) => i >= count)) throw new Error(`${key}: a triangle without a corner`);
        for (let i = 0; i < count; i++) if (d.bind[i * 4] >= bones || d.bind[i * 4 + 1] >= bones) throw new Error(`${key}: a corner on a bone that is not there`);
      }
      expect(n, key).toBeGreaterThan(11); expect(n, key).toBeLessThan(look === "real" ? 7000 : 5200);
    }
  });
  it("are told from each other in the hand", () => {
    const prints = new Map<string, string>(), twins: string[] = [];
    for (const key of keys.slice(0, -1)) {
      const d = makeMesh(`item:${key}`, "voxel", 0).solid, id = `${d.index.length}:${d.paint.reduce((a, b, i) => (a * 31 + b * (i % 7 + 1)) % 1000003, 7)}`, twin = prints.get(id);
      if (twin) twins.push(`${key} looks like ${twin}`); else prints.set(id, key);
    }
    expect(twins).toEqual([]);
  });
  it("of the Pixel look are drawings one texel thick, closed all around", () => {
    for (const key of ["iron_pickaxe", "iron_sword", "bread", "diamond", "bow", "apple", "leather_boots"]) {
      const d = makeMesh(`item:${key}`, "pixel", 0).solid, cut = itemModel(key).sculpt.icon!, at = (i: number) => [0, 1, 2].map((k) => Math.round(d.position[i * 3 + k] * 1e4)).join(), edges = new Map<string, number>();
      // Every edge of a closed skin is walked once each way.
      for (let t = 0; t < d.index.length; t += 3) for (let k = 0; k < 3; k++) { const a = at(d.index[t + k]), b = at(d.index[t + (k + 1) % 3]), way = a < b ? 1 : -1, id = way > 0 ? `${a}|${b}` : `${b}|${a}`; edges.set(id, (edges.get(id) ?? 0) + way); }
      expect([...edges.values()].every((n) => n === 0), `${key} has a hole`).toBe(true);
      const axis = cut.turn === "front" ? 2 : 0; let lo = 9, hi = -9; for (let i = axis; i < d.position.length; i += 3) { lo = Math.min(lo, d.position[i]); hi = Math.max(hi, d.position[i]); }
      expect(hi - lo, key).toBeCloseTo(cut.texel * cut.thick, 4);
    }
  });
});

describe("things on the ground", () => {
  it("keeps the feather visible as it floats over the drop", () => {
    for (let id = 1; id <= 12; id++) {
      const d = { id, item: "feather", x: 0, y: 0, z: 0, age: 0 };
      const m = newDrop(d, { x: Math.sin(id), z: Math.cos(id) });
      for (let n = 0; n < 150; n++) {
        d.age = n / 30;
        const normal = rotQ(placeDrop(d, m, d.age, itemModel(d.item)).spin, [0, 0, 1]);
        expect(normal[0] * Math.sin(id) + normal[2] * Math.cos(id)).toBeGreaterThan(0.5);
      }
    }
  });
  it("stand with the head up and never edge-on to whoever comes upon them", () => {
    for (const item of ["stone_pickaxe", "wood_axe", "iron_shovel", "gold_hoe", "diamond_sword", "bow", "stick", "arrow"]) for (let id = 1; id < 12; id++) {
      const drop = { id, item, count: 1, x: 3, y: 2, z: -4, age: 0 }, eye = { x: 3 + Math.sin(id) * 5, z: -4 + Math.cos(id) * 5 }, at = placeDrop(drop as never, newDrop(drop as never, eye), id, itemModel(item));
      const up = rotQ(at.spin, [0, 1, 0]), flat = rotQ(at.spin, [1, 0, 0]), way = Math.hypot(eye.x - 3, eye.z + 4);
      if (item !== "arrow") expect(up[1], `${item} stands up`).toBeGreaterThan(0.6); expect(at.place[1] - 2, `${item} stands near the ground`).toBeLessThan(0.6);
      expect(Math.abs((flat[0] * (eye.x - 3) + flat[2] * (eye.z + 4)) / way), `${item} shows its broad side`).toBeGreaterThan(0.6);
    }
  });
  it("turn slowly, bob a little over the ground, and a stack shows more than one", () => {
    const drop = { id: 4, item: "dirt", count: 64, x: 0, y: 5, z: 0 }, m = newDrop(), item = itemModel("dirt"), mid = (age: number) => { const p = placeDrop({ ...drop, age } as never, m, age + 1, item), c = rotQ(p.spin, [item.drop.mid[0] * p.zoom, item.drop.mid[1] * p.zoom, item.drop.mid[2] * p.zoom]); return p.place[1] + c[1] - 5; };
    for (let t = 0; t < 7; t += 0.3) { expect(mid(t)).toBeGreaterThan(0.2); expect(mid(t)).toBeLessThan(0.34); }
    expect([1, 2, 16, 17, 33, 64].map(copiesOf)).toEqual([1, 2, 2, 3, 4, 4]); expect(copiesOf()).toBe(1);
  });
});

it("first person arms trail the view, give way on landing and come to rest", () => {
  const run = (yaw: (t: number) => number, rise: (t: number) => number, calm = false) => {
    const feel = new HandFeel(), seen: { x: number; dip: number }[] = [];
    for (let i = 0; i <= 180; i++) { const time = i / 60, n = feel.update(time, { x: 0, y: 0, z: 0, yaw: yaw(time), pitch: 0, fov: 70 }, rise(time), "stone_pickaxe", calm).now; seen.push({ x: n.x, dip: n.dip }); }
    return { x: seen.map((s) => s.x), dip: seen.map((s) => s.dip) };
  };
  const turn = run((t) => Math.min(t, 1) * 3, () => 0), land = run(() => 0, (t) => (t < 1 ? -9 * t : 0));
  expect(Math.min(...turn.x)).toBeLessThan(-0.02); expect(Math.min(...turn.x)).toBeGreaterThan(-0.08); expect(Math.abs(turn.x.at(-1)!)).toBeLessThan(0.002);
  expect(Math.max(...land.dip.slice(0, 59))).toBeLessThan(0.01); expect(Math.max(...land.dip)).toBeGreaterThan(0.3); expect(Math.max(...land.dip)).toBeLessThan(1.4); expect(Math.abs(land.dip.at(-1)!)).toBeLessThan(0.01);
  expect(Math.max(...run((t) => t * 3, (t) => (t < 1 ? -9 : 0), true).x.map(Math.abs))).toBe(0);
});
it("what is in hand is built before what nobody has met yet", async () => {
  const forge = new Forge(false), done: string[] = [], order = (key: string, rank: number) => forge.build(key, "pixel", 0, rank).then(() => done.push(key));
  const jobs = [order("item:bread", 6), order("item:apple", 6), order("item:stone_pickaxe", 0), order("item:bow", 6)];
  forge.hurry("item:bow", "pixel", 0, 2);
  await Promise.all(jobs);
  expect(done.slice(1)).toEqual(["item:stone_pickaxe", "item:bow", "item:apple"]);
});
it("the palette refuses bodies past its end instead of overwriting others", () => {
  const palette = new PosePalette(4);
  palette.begin();
  const slots = Array.from({ length: 400 }, () => palette.take(40)), taken = slots.filter((s) => s >= 0);
  expect(taken.length).toBeGreaterThan(0); expect(slots.at(-1)).toBeLessThan(0); expect(new Set(taken).size).toBe(taken.length);
  palette.dispose();
});
