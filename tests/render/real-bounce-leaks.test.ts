/** Light stays on its side of a wall: behind walls that touch by an edge alone, under a roof of slabs, beside a door that is shut, and around a crystal in the wall next door. */
import { describe, expect, it } from "vitest";
import { V_DIMMED, V_HIGH, V_OPEN, V_UPPER } from "../../src/world/variants";
import { Boxes, NOON, Rig, luma, type Asked } from "./light-rig";

const Y = 70, up = [0, 1, 0] as const, DAY = 10;
/** Level land with a closed room of five by five blocks and three high on it, cells 0 to 4. */
const hut = (): Boxes => new Boxes(Y - 1).fill([-1, Y, -1], [5, Y + 3, 5], "stone").fill([0, Y, 0], [4, Y + 2, 4], 0);
const inside = (world: Boxes): Rig => new Rig(world, [2.5, Y + 1.7, 2.5]).run(30);
/** Places all over the inside of the hut, close to every seam: floor, ceiling and walls, but for the doorway in the wall at z = 0. */
const skin = (): Asked[] => {
  const out: Asked[] = [], steps = (blocks: number): number[] => Array.from({ length: blocks }, (_, b) => [0.02, 0.2, 0.5, 0.8, 0.98].map((s) => b + s)).flat();
  for (const a of steps(5)) { for (const b of steps(5)) out.push({ p: [a, Y, b], n: up }, { p: [a, Y + 3, b], n: [0, -1, 0] }); for (const h of steps(3)) { out.push({ p: [0, Y + h, a], n: [1, 0, 0] }, { p: [5, Y + h, a], n: [-1, 0, 0] }, { p: [a, Y + h, 5], n: [0, 0, -1] }); if (h > 2 || a < 2 || a > 3) out.push({ p: [a, Y + h, 0], n: [0, 0, 1] }); } }
  return out;
};
const brightest = (r: Rig): number => Math.max(...r.light(...skin()).map(luma));
/** The four sides of the hole that a half leaves free in the cell where it stands, so many metres above the floor of that cell. */
const hole = (x: number, y: number, z: number, heights: readonly number[]): Asked[] => heights.flatMap((h) => [0.1, 0.5, 0.9].flatMap((s): Asked[] => [{ p: [x, y + h, z + s], n: [1, 0, 0] }, { p: [x + 1, y + h, z + s], n: [-1, 0, 0] }, { p: [x + s, y + h, z], n: [0, 0, 1] }, { p: [x + s, y + h, z + 1], n: [0, 0, -1] }]));
/** The brightest side of somebody who stands there, from the feet to the hair. */
const body = (r: Rig): ((x: number, y: number, z: number) => number) => {
  const ask = r.ask((p, n) => r.volume.gather(r.volume.amid(p.xyz), n.xyz, n.xyz));
  return (x, y, z) => Math.max(...ask(...Array.from({ length: 84 }, (_, i): Asked => { const a = (i % 12) * (Math.PI / 6); return { p: [x + 0.28 * Math.cos(a), y + 0.02 + Math.floor(i / 12) * 0.29, z + 0.28 * Math.sin(a)], n: [Math.cos(a), 0, Math.sin(a)] }; })).map(luma));
};
/** The brightest speck of dust in the hut. */
const dust = (r: Rig): number => Math.max(...r.ask((p) => r.volume.mote(p.xyz))(...Array.from({ length: 1000 }, (_, i): Asked => ({ p: [(i * 0.7549) % 1 * 5, Y + (i % 2 ? (i * 0.5698) % 1 : 1 - ((i * 0.5698) % 1) * 0.15) * 2.99, (i * 0.4302) % 1 * 5], n: up }))).map((l) => luma(l) * l[3]));

describe("a closed room at noon stays dark", () => {
  it("in the corners of a hut without corner posts", () => {
    const w = hut(); for (const x of [-1, 5]) for (const z of [-1, 5]) w.fill([x, Y, z], [x, Y + 2, z], 0);
    const r = inside(w); expect(luma(r.light({ p: [-3.5, Y, 2.5], n: up })[0]), "and it is day").toBeGreaterThan(DAY); expect(brightest(r)).toBeLessThan(0.01);
    // A wall that leans a little, as rock does.
    for (const d of [0.3, 0.1, 0.03]) expect(luma(r.light({ p: [d, Y, d], n: [0.03, 0.9991, 0.03] })[0])).toBeLessThan(0.01);
  });
  it("under a roof of slabs", () => {
    const r = inside(hut().fill([0, Y + 3, 0], [4, Y + 3, 4], "stone_slab")); expect(brightest(r)).toBeLessThan(0.01);
    expect(luma(r.light({ p: [2.5, Y + 3.5, 2.5], n: up })[0]), "the top of the slabs lies in the day").toBeGreaterThan(DAY); expect(dust(r)).toBeLessThan(0.01);
  });
  it.each([["a slab", "stone_slab", 0, []], ["a slab in the upper half", "stone_slab", V_UPPER, [0.05, 0.25, 0.45]], ["a hatch that is shut", "oak_trapdoor", 0, []], ["a hatch in the upper half", "oak_trapdoor", V_HIGH, [0.05, 0.25, 0.45, 0.6, 0.78]]])("under a roof with %s in it, beside the wall", (_, block, variant, below) => {
    const w = hut(); w.put(2, Y + 3, 0, block, variant); const r = inside(w); expect(brightest(r)).toBeLessThan(0.01);
    if (below.length) for (const l of r.light(...hole(2, Y + 3, 0, below))) expect(luma(l), "in the hole under it").toBeLessThan(0.01);
  });
  it.each([["a slab", "stone_slab", [0.55, 0.75, 0.95]], ["a hatch", "oak_trapdoor", [0.22, 0.4, 0.55, 0.75, 0.95]]])("over a floor with %s in it, and the day below", (_, block, above) => {
    const w = new Boxes(Y - 6).fill([-1, Y - 1, -1], [5, Y + 3, 5], "stone").fill([0, Y, 0], [4, Y + 2, 4], 0); w.put(2, Y - 1, 0, block); const r = inside(w);
    expect(luma(r.light({ p: [2.5, Y - 1, 2.5], n: [0, -1, 0] })[0]), "under the floor it is day").toBeGreaterThan(1); for (const l of [...r.light(...hole(2, Y - 1, 0, above)), ...r.light(...skin())]) expect(luma(l)).toBeLessThan(0.01);
  });
  it("for somebody in it, wherever roof and floor touch the walls by an edge alone", () => {
    /** Two high, with the roof between the walls and not on them. */
    const low = (lid: string): Boxes => new Boxes(Y - 1).fill([-1, Y, -1], [5, Y + 1, 5], "stone").fill([0, Y, 0], [4, Y + 1, 4], 0).fill([0, Y + 2, 0], [4, Y + 2, 4], lid);
    const flat = body(inside(low("stone"))), slabs = body(inside(low("stone_slab"))), stilts = body(inside(new Boxes(Y - 6).fill([-1, Y, -1], [5, Y + 3, 5], "stone").fill([0, Y, 0], [4, Y + 2, 4], 0).fill([0, Y - 1, 0], [4, Y - 1, 4], "stone")));
    // Beside a wall, in a corner, in the middle, and in the air under the roof.
    for (const [x, z] of [[0.3, 2.5], [2.5, 4.7], [0.3, 0.3], [2.5, 2.5]]) for (const at of [flat, slabs, stilts]) for (const h of [0, 0.21]) expect(at(x, Y + h, z), `${[flat, slabs, stilts].indexOf(at)} at ${x}, ${h}, ${z}`).toBeLessThan(0.01);
    const w = low("stone").fill([-1, Y + 2, -1], [5, Y + 2, 5], "stone"); w.put(2, Y + 2, 2, "stone_slab"); const beside = body(inside(w)); for (const [x, z] of [[1.7, 2.5], [1.7, 1.7], [3.3, 2.5]]) expect(beside(x, Y, z), "a slab over the next cell").toBeLessThan(0.01);
  });
  it.each([["on the inner side", 2], ["on the outer side", 3]])("behind and beside a door that is shut, with its leaf %s", (_, facing) => {
    // The door is in the wall at z = -1. Side 2 of its cell is the one toward the room, 3 the one toward the day.
    const w = hut(), door = (open: number): void => { for (const k of [0, 1]) w.put(2, Y + k, -1, "oak_door", facing | open); }; door(0);
    const r = inside(w), floor = (z: number): number => luma(r.light({ p: [2.5, Y, z], n: up })[0]); expect(brightest(r)).toBeLessThan(0.01);
    // Whoever stands there is dark on all sides as well.
    const somebody = body(r); for (const [x, z] of [[2.5, 0.35], [1.7, 0.3], [3.3, 0.3], [2.5, 2.5]]) for (const h of [0, 0.4, 1.1]) expect(somebody(x, Y + h, z), `somebody at ${x}, ${z}, ${h} above the floor`).toBeLessThan(0.01);
    expect(dust(r)).toBeLessThan(0.01);
    // What lies on the far side of the leaf, in the same cell, belongs to the other side.
    for (const z of [-0.8, -0.5, -0.3]) if (facing === 3) expect(floor(z), `in the doorway at ${z}`).toBeLessThan(0.01); else expect(floor(z), `in the doorway at ${z}`).toBeGreaterThan(1);
    r.edit(() => door(V_OPEN)).run(30); expect(floor(0.5), "open").toBeGreaterThan(1);
  });
  /** A door in the wall at z = -1 with its leaf on the side of the room, right behind which something stands. */
  const shut = (w: Boxes, y = Y): Boxes => { for (const k of [0, 1]) w.put(2, y + k, -1, "oak_door", 2); return w; }, north = [0, 0, -1] as const, down = [0, -1, 0] as const;
  it.each<[string, () => Boxes, Asked[]]>([
    ["the upright side of stairs behind a door", () => { const w = shut(hut()); w.put(2, Y, 0, "stone_stairs", 2); return w; }, [0.55, 0.75, 0.95].map((h) => ({ p: [2.5, Y + h, 0.5], n: north }))],
    ["a floor of slabs half a step under the sill of a door", () => shut(hut().fill([0, Y, 0], [4, Y, 4], "stone_slab"), Y + 1), [0.02, 0.1, 0.3].map((z) => ({ p: [2.5, Y + 0.5, z], n: up }))],
    ["a ceiling of slabs half a step over a door", () => shut(hut().fill([-1, Y + 2, -1], [5, Y + 2, 5], "stone").fill([0, Y + 2, 0], [4, Y + 2, 4], "stone_slab", V_UPPER)), [0.02, 0.1, 0.3].map((z) => ({ p: [2.5, Y + 2.5, z], n: down }))],
    ["a lantern that is out, on the floor behind a door", () => { const w = shut(hut()); w.put(2, Y, 0, "lantern", V_DIMMED); return w; }, [0.1, 0.25, 0.4].map((h) => ({ p: [2.5, Y + h, 5 / 16], n: north }))],
    ["a post behind a door", () => { const w = shut(hut()); w.put(2, Y, 0, "oak_fence"); return w; }, [0.1, 0.25, 0.4].map((h) => ({ p: [2.5, Y + h, 6 / 16], n: north }))],
    ["a lantern that is out and hangs from a roof of slabs", () => { const w = hut().fill([0, Y + 3, 0], [4, Y + 3, 4], "stone_slab"); w.put(2, Y + 2, 2, "lantern", V_UPPER | V_DIMMED); return w; }, [[2.35, 9 / 16], [2.39, 11 / 16]].map(([x, h]) => ({ p: [x, Y + 2 + h, x], n: up }))],
  ])("on %s", (_, world, at) => {
    const r = inside(world()); expect(luma(r.light({ p: [2.5, Y, -4.5], n: up })[0]), "it is day before the door").toBeGreaterThan(DAY); for (const [i, l] of r.light(...at).entries()) expect(luma(l), `place ${i}`).toBeLessThan(0.01);
  });
  it("on the stairs of a cellar under a hatch, and in the hair of somebody under a low roof of slabs", () => {
    const w = new Boxes(Y - 1).fill([0, Y - 4, 0], [4, Y - 2, 4], 0); w.put(2, Y - 1, 0, "oak_trapdoor"); w.put(2, Y - 2, 0, "stone_stairs", 3); w.put(2, Y - 3, 0, "stone"); w.put(2, Y - 3, 1, "stone_stairs", 3);
    const cellar = new Rig(w, [2.5, Y - 2.4, 3.5]).run(40); for (const [x, z] of [[2.2, 0.6], [2.5, 0.75], [2.8, 0.9]]) expect(luma(cellar.light({ p: [x, Y - 1.5, z], n: up })[0]), `tread at ${x}, ${z}`).toBeLessThan(0.01);
    // Two high. People are a little lower than that, and on a carpet or a hatch the last of them is right under the slabs.
    const r = inside(new Boxes(Y - 1).fill([-1, Y, -1], [5, Y + 1, 5], "stone").fill([0, Y, 0], [4, Y + 1, 4], 0).fill([0, Y + 2, 0], [4, Y + 2, 4], "stone_slab")), hair = r.ask((p, n) => r.volume.gather(r.volume.amid(p.xyz), n.xyz, n.xyz));
    for (const h of [1.95, 1.9799, 1.981, 1.9875, 1.999]) expect(luma(hair({ p: [2.7, Y + h, 2.5], n: [1, 0, 0] })[0]), `${h} up`).toBeLessThan(0.01);
  });
});

it("a body beside a window has no hard edge in its light, nor has a wall beside a hole in a roof of slabs", () => {
  // Two high, with the roof between the walls and not on them: over the walls it is day, and no way leads there.
  const low = (lid: string): Boxes => new Boxes(Y - 1).fill([-1, Y, -1], [5, Y + 1, 5], "stone").fill([0, Y, 0], [4, Y + 1, 4], 0).fill([0, Y + 2, 0], [4, Y + 2, 4], lid), n = 180;
  const w = low("stone"); w.put(-1, Y + 1, 2, 0); const r = inside(w), ask = r.ask((p, d) => r.volume.gather(r.volume.amid(p.xyz), d.xyz, d.xyz));
  for (const [x, z] of [[0.35, 1.95], [0.6, 1.9], [0.35, 2.5]]) for (const h of [1.3, 1.5, 1.7]) {
    const ring = ask(...Array.from({ length: n }, (_, i): Asked => { const a = (i / n) * Math.PI * 2; return { p: [x + 0.25 * Math.cos(a), Y + h, z + 0.25 * Math.sin(a)], n: [Math.cos(a), 0, Math.sin(a)] }; })).map(luma), top = Math.max(...ring);
    expect(top).toBeGreaterThan(0.5); ring.forEach((v, i) => { expect(Math.abs(v - ring[(i + 1) % n]) / top, `at ${x}, ${z}, ${h} up`).toBeLessThan(0.12); });
  }
  const pit = inside(low("stone_slab").fill([2, Y + 2, 0], [2, Y + 2, 1], 0));
  for (const h of [1.8, 1.95]) { const line = pit.light(...Array.from({ length: 300 }, (_, i): Asked => ({ p: [0.5 + (i + 0.5) / 100, Y + h, 0], n: [0, 0, 1] }))).map(luma); expect(Math.max(...line)).toBeGreaterThan(1); for (let i = 1; i < line.length; i++) expect(Math.abs(line[i] - line[i - 1]) / Math.max(line[i], line[i - 1]), `wall ${h} up, at ${i}`).toBeLessThan(0.06); }
});

it("a body has no hard edge between light and dark, wherever it stands", () => {
  // A passage of one block that leads into a hill, and a point that goes around somebody in it by a hair at a time.
  const w = new Boxes(Y - 1).fill([-12, Y, 0], [12, Y + 6, 20], "stone").fill([0, Y, 0], [0, Y + 2, 12], 0), r = new Rig(w, [0.5, Y + 1.7, 5.5], NOON).run(60), n = 180;
  const ask = r.ask((p, d) => r.volume.gather(r.volume.amid(p.xyz), d.xyz, d.xyz));
  for (const z of [2.5, 4.4, 5.0]) for (const h of [0.4, 1.2]) {
    const ring = ask(...Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return { p: [0.5 + 0.25 * Math.cos(a), Y + h, z + 0.25 * Math.sin(a)] as const, n: [Math.cos(a), 0, Math.sin(a)] as const }; })).map(luma), top = Math.max(...ring);
    expect(top).toBeGreaterThan(0.02); ring.forEach((v, i) => { expect(Math.abs(v - ring[(i + 1) % n]) / top, `${z} deep, ${h} high, at ${i}`).toBeLessThan(0.12); });
  }
});

it("a crystal lights the wall it stands in, and not that of the dark room behind the next wall", () => {
  for (const high of [1, 2]) {
    const w = new Boxes(110).fill([0, Y, 0], [8, Y + 3, 4], 0).fill([4, Y, 0], [4, Y + 3, 4], "stone"); w.put(3, Y + high, -1, "glow_crystal");
    const r = new Rig(w, [6.5, Y + 1.7, 3.5]).run(20), wall = (x: number): number => luma(r.light({ p: [x, Y + 1.5, 0], n: [0, 0, 1] })[0]);
    for (const x of [5.05, 5.5, 5.9]) expect(wall(x), `crystal ${high} up, at ${x}`).toBeLessThan(1e-3); for (const x of [1.5, 2.5]) expect(wall(x)).toBeGreaterThan(0.05);
  }
  // Nor through the corner of a hut without posts, where the two walls touch by an edge.
  for (const [x, z] of [[-1, -1], [-2, -1], [-1, -2]]) {
    const w = new Boxes(110).fill([-6, Y, -6], [10, Y + 6, 10], 0).fill([-1, Y, -1], [5, Y + 3, 5], "stone").fill([0, Y, 0], [4, Y + 2, 4], 0).fill([-1, Y, -1], [-1, Y + 2, -1], 0); w.put(x, Y - 1, z, "glow_crystal");
    const r = inside(w), floor = (a: number, b: number): number => luma(r.light({ p: [a + 0.5, Y, b + 0.5], n: up })[0]);
    for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) expect(floor(a, b), `crystal at ${x}, ${z}, floor at ${a}, ${b}`).toBeLessThan(1e-3); expect(floor(-3, -1)).toBeGreaterThan(0.05);
  }
});
