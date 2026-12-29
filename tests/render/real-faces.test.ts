/** The list of places that light is looked for in: one entry for each face between a block and open air, whatever happened to the blocks before, and a turn for all of them. */
import { describe, expect, it } from "vitest";
import { makeState, type WorldView } from "../../src/contract";
import { World } from "../../src/world";
import { BLOCK, BLOCKS } from "../../src/content/blocks";
import { V_DIMMED, V_OPEN, V_UPPER } from "../../src/world/variants";
import { FACES, FACE_JOBS, FORGET, Faces, GX, GY, GZ, LATE, LOOKS, ROOM_JOBS } from "../../src/render/styles/real/faces";
import { HIGH, LOW, MATTERS, Occupancy, PASSES, SHARED, WHOLE, bodyIn, matterOf } from "../../src/render/styles/real/occupancy";
import { LOOKS_KEPT, RAYS, evenRays } from "../../src/render/styles/real/relight";
import { Boxes } from "./light-rig";

const HALF = [FACE_JOBS / 2, ROOM_JOBS / 2] as const;
function setup(world: Boxes, x = 0.5, y = 42, z = 0.5) {
  const blocks = new Occupancy(), list = new Faces(blocks); for (let i = 0; i < 12; i++) blocks.follow(world.view, x, z, 9); list.follow(x, y, z); return { world, blocks, list, x, y, z };
}
type Setup = ReturnType<typeof setup>;
const change = (s: Setup, x: number, y: number, z: number, block: string | 0): void => { s.world.put(x, y, z, block); s.blocks.set(x, y, z, s.world.get(x, y, z)); };
/** The faces of one frame's work, by cell and side. */
const work = ({ list }: Setup): string[] => Array.from({ length: list.faceJobs }, (_, i) => { const a = list.jobs[i * 2], b = list.jobs[i * 2 + 1]; return `${list.base.x + (b & 255)},${list.base.y + ((b >> 8) & 255)},${list.base.z + (b >> 16)},${(a >> 16) & 7}`; });
/** All of them after enough frames, and how many each frame took. */
function round(s: Setup, frames: number, [faces, rooms]: readonly [number, number] = HALF): Set<string> {
  const seen = new Set<string>(); for (let n = 0; n < frames; n++) { s.list.plan(s.x, s.y, s.z, faces, rooms); expect(s.list.faceJobs).toBeLessThanOrEqual(faces); expect(s.list.roomJobs).toBeLessThanOrEqual(rooms); const w = work(s); expect(new Set(w).size, "no face twice in a frame").toBe(w.length); for (const k of w) seen.add(k); } return seen;
}
/** What the list ought to hold, asked of the world itself. */
function truth({ world, list }: Setup): Set<string> {
  const out = new Set<string>(), body = (x: number, y: number, z: number): number => bodyIn(world.get(x, y, z)), def = (x: number, y: number, z: number) => BLOCKS[world.get(x, y, z) & 0x3ff], b = list.base;
  // Ice and glass have a face as well where they meet open air, though not under water or against each other.
  const clear = (x: number, y: number, z: number): boolean => ["ice", "glass", "amber_glass"].includes(def(x, y, z).key), air = (x: number, y: number, z: number): boolean => !clear(x, y, z) && def(x, y, z).shape !== "liquid";
  for (let y = b.y; y < b.y + GY; y++) for (let z = b.z; z < b.z + GZ; z++) for (let x = b.x; x < b.x + GX; x++) if (body(x, y, z) === PASSES) LOOKS.forEach((n, f) => { const from = [x - n[0], y - n[1], z - n[2]] as const; if (body(...from) !== PASSES || (air(x, y, z) && clear(...from))) out.add(`${x},${y},${z},${f}`); });
  return out;
}

describe("the list of faces", () => {
  it("holds each face once, after any number of blocks came and went, and after a walk", () => {
    const s = setup(new Boxes(40).fill([3, 41, 3], [6, 44, 6], "stone")); expect(s.list.used).toBe(truth(s).size); expect(round(s, 12)).toEqual(truth(s));
    let dice = 7; const next = (n: number): number => (dice = (dice * 48271) % 2147483647) % n;
    for (let i = 0; i < 400; i++) change(s, next(20) - 10, 36 + next(12), next(20) - 10, next(3) ? 0 : "stone");
    expect(s.list.used).toBe(truth(s).size);
    const kinds = ["ice", "water", "glass", "stone", 0, 0] as const; for (let i = 0; i < 600; i++) change(s, next(12) - 6, 38 + next(8), next(12) - 6, kinds[next(6)]);
    expect(s.list.used, "with ice, glass and water among them").toBe(truth(s).size);
    for (let i = 0; i < 9; i++) { s.x += 2.6; s.z -= 1.7; s.y += i % 3 ? 1.5 : -1; for (let k = 0; k < 3; k++) s.blocks.follow(s.world.view, s.x, s.z, 9); s.list.follow(s.x, s.y, s.z); }
    const all = truth(s); expect(s.list.used).toBe(all.size); expect(s.list.missed).toBe(0); expect(round(s, 12)).toEqual(all);
  });
  it("gives new faces their first look at once and in full, and starts numbers that were used before from nothing", () => {
    const s = setup(new Boxes(40)); round(s, 40); change(s, 0, 41, 0, "stone"); change(s, 0, 41, 0, 0); change(s, 1, 41, 0, "stone"); s.list.plan(s.x, s.y, s.z, ...HALF);
    const mine = new Set(LOOKS.filter((n) => n[1] >= 0).map((n) => `${1 + n[0]},${41 + n[1]},${n[2]},${LOOKS.indexOf(n)}`)), jobs = work(s), first = jobs.map((k, i) => [k, (s.list.jobs[i * 2] >> 19) & 1] as const).filter(([, f]) => f);
    for (const k of mine) expect(first.map(([name]) => name)).toContain(k); expect(first.length).toBeLessThanOrEqual(mine.size + 1);
  });
  it("comes round to every face, though those close to the eye have their turn more often", () => {
    const s = setup(new Boxes(40)); round(s, 30); const small = [600, 100] as const, turns = new Map<string, number>(); for (let n = 0; n < 40; n++) { s.list.plan(s.x, s.y, s.z, ...small); for (const k of work(s)) turns.set(k, (turns.get(k) ?? 0) + 1); }
    expect(turns.size).toBe(s.list.used); expect(turns.get("0,41,0,2")).toBeGreaterThan(turns.get("28,41,28,2")! * 2);
  });
  it("keeps the light of a cell for a moment when a block is set there, and drops it then", () => {
    const s = setup(new Boxes(40)); round(s, 30); change(s, 2, 41, 2, "stone"); let gone = -1;
    for (let n = 0; n < 40 && gone < 0; n++) { s.list.plan(s.x, s.y, s.z, ...HALF); for (let i = 0; i < s.list.roomJobs; i++) if (((s.list.jobs[(FACE_JOBS + i) * 2] >> 6) & 3) === FORGET) gone = n; } expect(gone).toBeGreaterThan(6); expect(gone).toBeLessThan(30);
  });
  it("tells the graphics card of a face once it has light of its own, and at once when it is gone", () => {
    const s = setup(new Boxes(40)), at = (x: number, y: number, z: number, f: number): number => (((z & 63) * 32 + (y & 31)) * 64 + (x & 63)) * 6 + f; round(s, 30); s.list.takeNews(); expect(s.list.told[at(3, 41, 3, 2)]).toBeGreaterThan(0);
    change(s, 3, 41, 3, "stone"); expect(s.list.told[at(3, 41, 3, 2)]).toBe(0); expect(s.list.takeNews()).toEqual([[3 * 12288, 12288]]);
    s.list.plan(s.x, s.y, s.z, ...HALF); expect(s.list.told[at(3, 42, 3, 2)], "it is only looking for the first time").toBe(0); s.list.plan(s.x, s.y, s.z, ...HALF); expect(s.list.told[at(3, 42, 3, 2)]).toBeGreaterThan(0);
  });
  it("stays where it is while the player jumps or steps to and fro, and moves along in small steps on a walk", () => {
    // Eyes of somebody who stands on a block, and a jump of a block and a quarter. The first one may still move the grid, and then no other does.
    const s = setup(new Boxes(40)), at = (): string => JSON.stringify(s.list.base), go = (x: number, y: number): void => s.list.follow(x, y, 0.5); go(0.5, 43.6); go(0.5, 44.85); const home = at();
    for (const [x, y] of [[0.5, 43.6], [0.5, 44.85], [0.5, 43.6], [2.4, 43.6], [-1.4, 44.8], [0.5, 43.6]]) { go(x, y); expect(at()).toBe(home); }
    let before = s.list.base.x; for (let x = 0.5; x < 20; x += 0.3) { go(x, 43.6); expect(s.list.base.x - before).toBeLessThanOrEqual(2); before = s.list.base.x; expect(Math.abs(x - before - GX / 2)).toBeLessThanOrEqual(3); }
    expect(s.list.lost(before + GX / 2 + 15, 43.6, 0.5)).toBe(false); expect(s.list.lost(before + GX / 2 + 30, 43.6, 0.5)).toBe(true);
  });
  it("gives the numbers to the faces close to the eye where there are more faces than numbers", () => {
    // Every other cell is a block: more than a hundred thousand faces.
    const w = new Boxes(-1); for (let y = 30; y < 52; y++) for (let z = -40; z < 40; z++) for (let x = -40; x < 40; x++) if ((x + y + z) & 1) w.put(x, y, z, "stone");
    const s = setup(w), near = (): number => { const { x, y, z } = s, all = [...truth(s)].map((k) => k.split(",").map(Number)).filter(([a, b, c]) => Math.max(Math.abs(a + 0.5 - x), 2 * Math.abs(b + 0.5 - y), Math.abs(c + 0.5 - z)) < 8), held = all.filter(([a, b, c, f]) => { const n = s.list.told[(((c & 63) * 32 + (b & 31)) * 64 + (a & 63)) * 6 + f]; return n !== 0 && n !== LATE; }); return held.length / all.length; };
    expect(s.list.used).toBe(FACES); expect(s.list.missed).toBeGreaterThan(FACES); for (let i = 0; i < 400; i++) s.list.plan(s.x, s.y, s.z, ...HALF);
    expect(near(), "all of those close by have light of their own").toBe(1); expect(s.list.used).toBe(FACES);
  });
  it("drops the light of every cell that was built over, also where a whole house appears between two frames", () => {
    // As it does for somebody who comes back to this style: far more cells at once than one frame has room for.
    const s = setup(new Boxes(40)), few = [2000, 48] as const; round(s, 40); const shut = new Set<string>(), gone = new Set<string>();
    for (let x = -8; x <= 8; x++) for (let z = -8; z <= 8; z++) for (const y of [41, 45]) { change(s, x, y, z, "stone"); shut.add(`${x},${y},${z}`); }
    for (let n = 0; n < 60; n++) { s.list.plan(s.x, s.y, s.z, ...few); for (let i = 0; i < s.list.roomJobs; i++) { const a = s.list.jobs[(FACE_JOBS + i) * 2], b = s.list.jobs[(FACE_JOBS + i) * 2 + 1]; if (((a >> 6) & 3) === FORGET) gone.add(`${s.list.base.x + (b & 255)},${s.list.base.y + ((b >> 8) & 255)},${s.list.base.z + (b >> 16)}`); } }
    expect(gone).toEqual(shut);
  });
  it("shows light of its own on all that is near, also in the fullest place of the land, a wood over caves", () => {
    const w = new World(20260620), [x, y, z] = [-11, 44, 162]; w.load(x, z, 5); const blocks = new Occupancy(), list = new Faces(blocks); for (let i = 0; i < 12; i++) blocks.follow(w as unknown as WorldView, x, z, 9); list.follow(x, y, z);
    expect(list.used + list.missed).toBeGreaterThan(20000); for (let i = 0; i < 60; i++) list.plan(x, y, z, ...HALF);
    // What a pixel gets of the grid is nothing from 28 metres to the sides and 13.4 up and down: see `inside` in bounce.ts.
    let late = 0; for (let k = z - 26; k < z + 26; k++) for (let j = y - 12; j < y + 12; j++) for (let i = x - 26; i < x + 26; i++) for (let f = 0; f < 6; f++) if (list.told[(((k & 63) * 32 + (j & 31)) * 64 + (i & 63)) * 6 + f] === LATE) late++; expect(late).toBe(0);
  });
});

describe("blocks in the way of light", () => {
  const body = (key: string, variant = 0): number => bodyIn(makeState(BLOCK[key], variant));
  it("are whole, half or only partly there, and cloth is a wall", () => {
    for (const key of ["stone", "red_wool", "oak_leaves", "lava"]) expect(body(key)).toBe(WHOLE); expect(body("stone_slab")).toBe(LOW); expect(body("stone_slab", V_UPPER)).toBe(HIGH); expect(body("stone_stairs")).toBe(SHARED); for (const key of ["torch", "water"]) expect(body(key)).toBe(PASSES);
    const door = BLOCKS.find((b) => b.shape === "door")!.key; expect(body(door)).toBe(SHARED); expect(body(door, V_OPEN)).toBe(PASSES);
  });
  it("fit in a byte each, with a line of their own for those that went out", () => {
    expect(MATTERS.length).toBeLessThanOrEqual(256); const cold = MATTERS.findIndex((m) => m.cold), state = makeState(MATTERS[cold].block, V_DIMMED); expect(matterOf(state)).toBe(cold); expect(matterOf(makeState(MATTERS[cold].block))).toBe(MATTERS[cold].block);
  });
});

it("spreads rays evenly: those of a look, those of a face, and those of four faces that lie together", () => {
  const rays = [...evenRays()], fields = (from: number, count: number, bits: number): number => new Set(rays.slice(from, from + count).map((r) => ((r & 255) >> (8 - bits)) * 256 + (((r >>> 8) & 255) >> (8 - bits)))).size;
  expect(rays).toHaveLength(256); for (let k = 0; k < 256; k += RAYS) expect(fields(k, RAYS, 2), "one in each of sixteen fields").toBe(16);
  for (let k = 0; k < 256; k += RAYS * LOOKS_KEPT) expect(fields(k, RAYS * LOOKS_KEPT, 3)).toBe(64); expect(fields(0, 256, 4)).toBe(256);
});
