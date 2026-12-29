/** What a tool knocks out of a block in Real (`mining.ts`), moved by the real pool: from the bite, in the matter of the block, onto the floor, and gone in time. */
import * as THREE from "three/webgpu";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { STYLES, type ActorView, type Face, type FrameView, type StyleId, type WorldView } from "../../src/contract";
import { BLOCK, BLOCKS, blockDef } from "../../src/content/blocks";
import { POOL, Particles, type Paints } from "../../src/render/core/particles";
import { FRESH, LONGEST, LYING, PIECE_SHARE, recipeOf, riseUnder, shownTones, sideSeen } from "../../src/render/moments/mining";
import { Moments } from "../../src/render/moments/moments";
import { blockPaints } from "../../src/render/moments/paints";
import { CUT, SHAPE } from "../../src/render/moments/shapes";
import { shownColour } from "../../src/render/styles/real/far-tones";
import type { RenderContext, StyleRenderer } from "../../src/render/types";
import { matterOf } from "../../src/world/matter";

type V3 = readonly [number, number, number];
interface Piece { kind: string; at: V3; v: V3; paints: Paints; light: number; scale: number; last: number }
const DT = 1 / 60, WALL = -3, luma = (c: readonly number[]): number => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722, mean = (a: readonly number[]): number => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
const maker = (more: Partial<ActorView> = {}): ActorView => ({ id: 1, kind: "maker", x: 0.5, y: 10, z: 0.5, yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0, action: "dig", actionTime: 0.2, stride: 0, held: "iron_pickaxe", hurt: 0, ...more });

/** A floor at y 10 and a wall whose side is at z -2, with the player before it. `extra` puts single blocks into it. */
function stage({ look = "real" as StyleId | null, block = "stone", limit = POOL, calm = false, extra = {} as Record<string, number>, others = [] as ActorView[], over = {} as Partial<FrameView>, face = 4 as Face, cell = [0, 11, WALL] as V3, point = { x: 0.62, y: 11.55, z: -2 } as { x: number; y: number; z: number } | undefined } = {}) {
  const cells = new Map<string, number>(Object.entries(extra)); cells.set(cell.join(), BLOCK[block]);
  const get = (x: number, y: number, z: number): number => cells.get(`${x},${y},${z}`) ?? (y < 10 || z <= WALL ? BLOCK.stone : 0), world = { get, light: () => 0xf000, isLoaded: () => true, top: () => 9 } as unknown as WorldView;
  const loose = new Particles(), sent: Piece[] = [], m = new Moments(loose, (_x, y, _z, out = new THREE.Vector4()) => out.set(0.5, y / 20, 0, 0)); loose.setLimit(limit); m.asks = false; m.calm = calm; m.setWorld(world);
  const frame = { time: 1, dt: DT, dayPhase: 0.25, daylight: 1, sunDir: { x: 0.4, y: 0.8, z: 0.2 }, hush: 0, region: "caves", underwater: false, held: "iron_pickaxe", drops: [], cords: [], firstPerson: true, actors: [maker(), ...others], camera: { x: 0.5, y: 11.6, z: 0.5, yaw: 0, pitch: 0, fov: 75 }, target: { x: cell[0], y: cell[1], z: cell[2], face, dig: 0.5, point }, ...over } as unknown as FrameView;
  const step = (n = 1, each?: () => void): void => { for (let i = 0; i < n; i++) { m.step(frame, DT, 0); if (look) loose.update(look, frame); each?.(); } }; step();
  const real = loose.emit.bind(loose), emit = vi.spyOn(loose, "emit").mockImplementation((kind, x, y, z, vx, vy, vz, paints, light, scale = 1, last = 1) => { sent.push({ kind, at: [x, y, z], v: [vx, vy, vz], paints, light: light.y, scale, last }); return real(kind, x, y, z, vx, vy, vz, paints, light, scale, last); });
  const rows = loose as unknown as Record<"place" | "fly" | "turn" | "tint", { data: Float32Array }>;
  const dig = (amount = 0.5, at: V3 = cell): Piece[] => { const n = sent.length; m.handle({ type: "digProgress", x: at[0], y: at[1], z: at[2], amount }); return sent.slice(n); };
  const smash = (by = 1): Piece[] => { const n = sent.length, before = get(...cell); cells.set(cell.join(), 0); m.handle({ type: "blockChanged", by, edit: { x: cell[0], y: cell[1], z: cell[2], before, state: 0 } }); return sent.slice(n); };
  /** All that is in the pool now. */
  const all = (): { at: V3; size: number; v: V3; shape: number; glow: number }[] => Array.from({ length: loose.alive }, (_, i) => { const p = rows.place.data, v = rows.fly.data, j = i * 4; return { at: [p[j], p[j + 1], p[j + 2]], size: p[j + 3], v: [v[j], v[j + 1], v[j + 2]], shape: rows.turn.data[j + 3], glow: rows.tint.data[j + 3] }; });
  const solid = (x: number, y: number, z: number): boolean => { const b = get(Math.floor(x), Math.floor(y), Math.floor(z)); return b !== 0 && blockDef(b).solid; };
  return { m, loose, sent, emit, frame, step, dig, smash, all, solid, cells };
}
const kinds = (p: readonly Piece[]): Set<string> => new Set(p.map((x) => x.kind)), staying = (p: readonly Piece[]): Piece[] => p.filter((x) => x.last > 3), hard = (p: readonly Piece[]): Piece[] => p.filter((x) => x.kind !== "dust" && x.kind !== "spark");
/** Whether a place lies in solid matter. What lands right beside a wall slides on for a moment, and the pool lets it: up to a finger's breadth into the wall does not count, into floor or ceiling it does. */
const sunk = (solid: (x: number, y: number, z: number) => boolean, [x, y, z]: V3): boolean => [[0, 0], [0.05, 0], [-0.05, 0], [0, 0.05], [0, -0.05]].every(([dx, dz]) => solid(x + dx, y + 0.001, z + dz));
const mined = BLOCKS.filter((b) => b.id && b.family !== "liquid" && Number.isFinite(b.toughness));
// Splinters and clods are learned when Real is put together.
beforeAll(() => { new Particles().attach({ id: "real", objectMaterial: () => new THREE.MeshBasicNodeMaterial() } as unknown as StyleRenderer, new THREE.Group(), {} as RenderContext); });

describe("the other looks", () => {
  it.each([...STYLES.filter((s) => s !== "real")])("keep their chips and never ask for these (%s)", (look) => {
    const s = stage({ look }), plain = stage({ look: null }), strike = vi.spyOn(s.m.mining, "strike"), crumble = vi.spyOn(s.m.mining, "crumble");
    expect(s.dig()).toEqual(plain.dig()); s.step(30); plain.step(30); expect(s.smash()).toEqual(plain.smash()); expect(strike).not.toHaveBeenCalled(); expect(crumble).not.toHaveBeenCalled();
  });
});

describe("a blow", () => {
  it("throws nothing when nothing was hit", () => {
    const s = stage(); expect(s.dig(0)).toEqual([]); expect(s.dig(NaN)).toEqual([]); expect(s.dig(0.5, [0, 12, 0])).toEqual([]); s.cells.set("4,10,0", BLOCK.water); expect(s.dig(0.5, [4, 10, 0])).toEqual([]); expect(s.dig(0.5, [0, 11, -90])).toEqual([]); s.step(60); expect(s.loose.alive).toBe(0);
    s.m.setWorld(null); expect(s.dig()).toEqual([]);
  });
  it("answers for every block one can dig, from every side, and leaves nothing that is no number", () => {
    for (const b of mined) for (const face of [0, 1, 2, 3, 4, 5] as Face[]) {
      const s = stage({ block: b.key, face, cell: [0, 14, 5], point: undefined }), p = s.dig(0.1); expect(p.length, `${b.key} ${face}`).toBeGreaterThanOrEqual(4);
      for (const x of p) { expect([...x.at, ...x.v, x.scale, x.last].every(Number.isFinite), b.key).toBe(true); for (const c of x.paints) for (const v of c) expect(v >= 0 && v < 1.8, b.key).toBe(true); }
      if (face === 0) { s.step(30); expect(s.smash().length, b.key).toBeGreaterThanOrEqual(5); }
    }
  });
  it("starts in the bite, before the side that was struck, and comes away from it", () => {
    for (let k = 0; k < 6; k++) {
      const s = stage(); s.step(k); const p = s.dig(1); expect(p.length).toBeGreaterThan(14); for (const x of p) { expect(Math.hypot(x.at[0] - 0.62, x.at[1] - 11.55)).toBeLessThan(0.16); expect(x.at[2]).toBeGreaterThan(-2); expect(x.at[2]).toBeLessThan(-1.9); expect(x.v[2]).toBeGreaterThanOrEqual(0); }
      expect(mean(hard(p).map((x) => x.v[2]))).toBeGreaterThan(0.3);
    }
    // The bite keeps clear of the rim, as the hollow in the picture does.
    for (const x of hard(stage({ point: { x: 0.98, y: 11.98, z: -2 } }).dig())) { expect(x.at[0]).toBeLessThan(0.95); expect(x.at[1]).toBeLessThan(11.95); }
  });
  it("is ragged: uneven round the circle, few fast and most slow, and another way at the next blow", () => {
    const s = stage(), one = hard(s.dig(1)), turns = one.map((x) => Math.atan2(x.v[1], x.v[0])).sort((a, b) => a - b), gaps = turns.map((t, i) => (i ? t - turns[i - 1] : t - turns[turns.length - 1] + Math.PI * 2)), m = mean(gaps); expect(Math.sqrt(mean(gaps.map((g) => (g - m) ** 2))) / m).toBeGreaterThan(0.6);
    const pace = one.map((x) => Math.hypot(...x.v)).sort((a, b) => a - b); expect(pace[pace.length >> 1]).toBeLessThan((pace[0] + pace[pace.length - 1]) / 2 + 0.15); expect(pace[pace.length - 1]).toBeLessThan(4);
    s.step(25); expect(s.dig(1).map((x) => x.v[0])).not.toEqual(one.map((x) => x.v[0]));
  });
  it("has more in it the further the block has come apart, and answers each blow once", () => {
    const s = stage(), first = s.dig(0.1).length; expect(s.dig(0.1)).toEqual([]); s.step(25); expect(s.dig(1).length).toBeGreaterThan(first);
  });
  it("takes the light of the place before the side, and a piece that stays that of the floor", () => {
    const p = stage().dig(1), rest = staying(p); expect(rest.length).toBeGreaterThan(0); for (const x of p) expect(x.light).toBeCloseTo((rest.includes(x) ? 10.3 : 11.55) / 20, 2);
  });
});

describe("matter", () => {
  const of = (block: string): Set<string> => { const s = stage({ block }), out = new Set<string>(); for (let i = 0; i < 6; i++) { for (const k of kinds(s.dig(0.6))) out.add(k); s.step(26); } return out; };
  it("comes apart as it is: rock in powder and shards, sand in grains, wool in fibres, wet clay without dust", () => {
    expect(of("stone")).toEqual(new Set(["chip", "grain", "dust", "spark"])); expect(of("sand")).toEqual(new Set(["grain", "dust"])); expect(of("red_wool")).toEqual(new Set(["hair", "dust"])); expect(of("oak_leaves")).toEqual(new Set(["leaf"])); expect(of("glass")).toEqual(new Set(["chip"]));
    for (const wet of ["clay", "mud", "obsidian"]) expect(of(wet).has("dust"), wet).toBe(false); for (const soft of ["sandstone", "dirt", "oak_log", "ice"]) expect(of(soft).has("spark"), soft).toBe(false); expect(of("iron_block").has("spark")).toBe(true);
  });
  it("draws a spark from hard rock with a hard tool only", () => { for (const held of [null, "wood_pickaxe", "stone_bricks", "iron_ingot"]) { const s = stage({ over: { held, actors: [maker({ held })] } }); for (let i = 0; i < 12; i++) { expect(kinds(s.dig()).has("spark")).toBe(false); s.step(26); } } });
  it("breaks into splinters, clods and shards", () => {
    const cuts = (block: string): number[] => { const s = stage({ block }); s.dig(1); return s.all().filter((p) => p.shape < 0.5).map((p) => p.shape); };
    for (const c of cuts("oak_log")) expect(c).toBeCloseTo(CUT.splinter, 5); for (const c of cuts("grass_block")) expect(c).toBeCloseTo(CUT.clod, 5); for (const c of cuts("stone")) expect(c).toBe(SHAPE.chip);
    // Under the bark is wood and under the turf is earth.
    expect(recipeOf(blockDef(BLOCK.birch_log)).throws[0].paints).toBe(recipeOf(blockDef(BLOCK.birch_planks)).throws[0].paints); expect(recipeOf(blockDef(BLOCK.birch_log)).throws[1].paints).not.toBe(recipeOf(blockDef(BLOCK.birch_log)).throws[0].paints); expect(recipeOf(blockDef(BLOCK.grass_block)).throws[0].paints).toBe(recipeOf(blockDef(BLOCK.dirt)).throws[0].paints);
  });
  it("has the colour of the wall it came from, as Real shows that wall", () => {
    for (const b of mined.filter((x) => matterOf(x.key) !== "none" && x.family !== "wood" && x.key !== "ice" && x.key !== "glow_crystal")) {
      const wall = shownColour(b.key === "grass_block" || b.key === "forest_floor" || b.key === "snowy_grass" ? "dirt" : b.key, "side"), tones = shownTones(b), chip = [0, 1, 2].map((i) => mean(tones.map((t) => t[i]))), k = luma(chip) / luma(wall);
      expect(k, b.key).toBeGreaterThan(0.75); expect(k, b.key).toBeLessThan(1.5); for (let i = 0; i < 3; i++) expect(Math.abs(chip[i] / luma(chip) - wall[i] / luma(wall)), b.key).toBeLessThan(0.3);
    }
    // Splinters and clods wear a painted list, for the pool knows them by those. What Real leaves of it on a fresh break has to lie near the matter under the skin.
    for (const b of mined.filter((x) => (x.family === "wood" || x.family === "earth") && matterOf(x.key) !== "none" || /_planks$/.test(x.key))) {
      const inner = b.key.endsWith("_log") ? b.key.replace("_log", "_planks") : /^(grass_block|forest_floor|snowy_grass)$/.test(b.key) ? "dirt" : b.key, { throws } = recipeOf(b), chips = throws.find((t) => t.kind === "chip")!, wood = b.family === "wood";
      const k = mean(chips.paints.map(luma)) * PIECE_SHARE * (wood ? FRESH.wood : FRESH.earth) / luma(shownColour(inner, "side")); expect(k, b.key).toBeGreaterThan(b.key.startsWith("snow") ? 0.35 : 0.6); expect(k, b.key).toBeLessThan(1.6);
    }
    // Grey stone gives grey chips. The painted colours of the other looks are blue beside it.
    const stone = stage().dig(1).filter((x) => x.kind === "chip"); for (const x of stone) for (const c of x.paints) expect(c[2]).toBeLessThanOrEqual(c[0]);
    expect(mean(stone[0].paints.map(luma)) * PIECE_SHARE).toBeCloseTo(luma(shownColour("stone", "side")), 1);
  });
  it("shows a little of a seam and more of its rock", () => { const b = blockDef(BLOCK.gold_ore), [rock, , , vein] = recipeOf(b).throws; expect(vein.n).toBeLessThan(rock.n + 1); const c = vein.paints[0]; expect(c[0]).toBeGreaterThan(c[2] * 1.5); expect(luma(c) * PIECE_SHARE).toBeLessThan(0.5); });
});

describe("weight", () => {
  it("falls to the foot of the wall, hops low and lies still on the floor", () => {
    const s = stage(), pieces = staying(s.dig(1)).length; let high = 0; s.step(30); s.step(60, () => { for (const p of s.all()) if (p.shape < 0.5) high = Math.max(high, p.at[1] - 10); }); expect(high).toBeLessThan(0.3);
    s.step(30); const lie = s.all().filter((p) => p.shape < 0.5); expect(lie.length).toBe(pieces); for (const p of lie) { expect(Math.abs(p.at[1] - 10)).toBeLessThan(0.02); expect(Math.hypot(...p.v)).toBeLessThan(0.01); expect(p.at[2]).toBeGreaterThan(-2); expect(p.at[2]).toBeLessThan(-0.6); }
    const was = lie.map((p) => p.at); s.step(20); s.all().forEach((p, i) => p.at.forEach((v, k) => expect(v).toBeCloseTo(was[i][k], 2)));
  });
  it("never leaves a piece in a wall, a corner or a ceiling, at a slow pace too", () => {
    // A tunnel one block wide and two high, and a niche of a single cell.
    const box = (tall: number): Record<string, number> => { const o: Record<string, number> = {}; for (let z = -2; z < 3; z++) { for (let y = 10; y < 14; y++) { o[`-1,${y},${z}`] = o[`1,${y},${z}`] = BLOCK.stone; if (y >= 10 + tall) o[`0,${y},${z}`] = BLOCK.stone; } } return o; };
    for (const [tall, cell, face, point] of [[2, [0, 11, -3], 4, { x: 0.95, y: 11.95, z: -2 }], [2, [0, 10, -3], 4, { x: 0.04, y: 10.03, z: -2 }], [1, [0, 10, -3], 4, { x: 0.5, y: 10.9, z: -2 }], [2, [0, 12, -1], 3, { x: 0.1, y: 12, z: -0.9 }], [2, [0, 9, -1], 2, { x: 0.9, y: 10, z: -0.5 }], [2, [1, 11, 0], 1, { x: 1, y: 11.9, z: 0.5 }]] as const) for (const block of ["stone", "oak_planks", "dirt", "red_wool", "oak_leaves", "sand"]) for (const dt of [1 / 60, 1 / 20]) {
      const s = stage({ block, extra: box(tall), cell, face: face as Face, point });
      for (let i = 0; i < 6; i++) { for (const x of i < 5 ? s.dig(1) : s.smash()) expect(s.solid(...x.at), `${block} ${face}`).toBe(false); for (let k = 0; k < 0.42 / dt; k++) { s.loose.step(dt); s.m.mining.step(dt); for (const p of s.all()) expect(sunk(s.solid, p.at), `${block} ${face} ${p.at.map((v) => v.toFixed(2))}`).toBe(false); } }
    }
    // No start is so fast that a piece would reach the ceiling, whatever stops it.
    for (const kind of ["chip", "chunk", "grain", "dust", "leaf", "hair", "spark"] as const) for (const gap of [0.05, 0.12, 0.3, 0.6]) { const p = new Particles(), v = riseUnder(kind, gap); let top = 0; p.emit(kind, 0, 0, 0, 0, v, 0, [[1, 1, 1]], new THREE.Vector4()); for (let i = 0; i < 40; i++) { p.step(DT); if (p.alive) top = Math.max(top, (p as unknown as { place: { data: Float32Array } }).place.data[1]); } expect(top, `${kind} ${gap}`).toBeLessThan(gap); }
  });
  it("hangs nothing in the air beside a fence, a door or a slab", () => {
    // Struck in the middle of its cell, as a post is. The pieces fall from where that cell ends.
    const post = stage({ block: "oak_fence", cell: [0, 11, -1], point: { x: 0.5, y: 11.6, z: -0.38 } }), p = hard(post.dig(1)); expect(p.length).toBeGreaterThan(8); for (const x of p) { expect(post.solid(...x.at)).toBe(false); expect(x.at[2]).toBeLessThan(0.1); } post.step(36); for (const q of post.all()) expect(q.at[1]).toBeLessThan(10.3);
    // On top of a slab they lie where they broke off.
    const slab = stage({ block: "oak_slab", cell: [0, 10, -1], face: 2, point: { x: 0.5, y: 10.5, z: -0.5 } }); slab.dig(1); slab.step(12, () => { for (const q of slab.all()) if (q.shape < 0.5) expect(Math.abs(q.at[1] - 10.53)).toBeLessThan(0.03); });
    // A wall behind a slab: hardly there and gone, and nothing stays.
    const behind = stage({ extra: { "0,11,-2": BLOCK.oak_slab } }), b = behind.dig(1); expect(staying(b)).toEqual([]); expect(b.length).toBeGreaterThan(8); behind.step(20); expect(behind.all().filter((q) => q.shape < 0.5)).toEqual([]);
  });
  it("leaves nothing to lie where it would float: over half a block, over water, over a drop", () => {
    const under = (id: number): Record<string, number> => { const o: Record<string, number> = {}; for (let x = -3; x < 5; x++) for (let z = -2; z < 3; z++) o[`${x},10,${z}`] = o[`${x},9,${z}`] = id; return o; };
    for (const key of ["oak_slab", "water", "air"]) { const extra = under(BLOCK[key]); if (key === "air") for (let y = 0; y < 9; y++) for (let x = -3; x < 5; x++) for (let z = -2; z < 3; z++) extra[`${x},${y},${z}`] = 0; const p = stage({ extra }).dig(1); expect(p.length, key).toBeGreaterThan(8); expect(staying(p), key).toEqual([]); }
  });
});

describe("a clear view", () => {
  it("frees the middle of the bite of dust before the next blow, and all of it soon after", () => {
    const s = stage(); let most = 0; const puffs = () => s.all().filter((p) => p.shape === SHAPE.puff && p.size > 0.02);
    for (let i = 0; i < 24; i++) { s.dig(0.9); s.step(12, () => { most = Math.max(most, puffs().length); }); s.step(10); expect(puffs().filter((p) => Math.hypot(p.at[0] - 0.62, p.at[1] - 11.55) < 0.06), `blow ${i}`).toEqual([]); s.step(3); }
    expect(most).toBeGreaterThan(2); expect(most).toBeLessThan(11); s.step(20); expect(puffs()).toEqual([]);
  });
  it("shows no piece that could be taken for a drop: small, matt, and still where it lies", () => {
    for (const b of mined) { const s = stage({ block: b.key }); s.dig(1); s.smash(); s.step(90); for (const p of s.all()) { expect(p.size, b.key).toBeLessThan(p.shape === SHAPE.leaf ? 0.12 : 0.075); expect(p.glow, b.key).toBe(0); } }
    for (const b of mined) for (const x of stage({ block: b.key }).dig(1)) { expect(["fetch", "mote", "speck", "smoke"]).not.toContain(x.kind); if (staying([x]).length) expect(x.scale * 0.12).toBeLessThan(0.06); }
  });
  it("flies less far from a wall right before the eye", () => { const reach = (z: number): number => mean(hard(stage({ over: { camera: { x: 0.6, y: 11.6, z, yaw: 0, pitch: 0, fov: 75 } } as Partial<FrameView> }).dig(1)).map((x) => x.v[2])); expect(reach(-1.4)).toBeLessThan(reach(0.5) * 0.7); });
  it("is less and slower for players who asked for less motion, and still there", () => {
    const full = stage().dig(1), calm = stage({ calm: true }).dig(1); expect(calm.length).toBeLessThan(full.length * 0.75); expect(hard(calm).length).toBeGreaterThan(5); expect(kinds(calm).has("dust")).toBe(true); expect(mean(calm.map((x) => Math.hypot(...x.v)))).toBeLessThan(mean(full.map((x) => Math.hypot(...x.v))) * 0.8);
  });
  it("gives bubbles under water instead of dust and sparks", () => { const extra: Record<string, number> = {}; for (let y = 10; y < 14; y++) for (let z = -2; z < 3; z++) for (let x = -2; x < 4; x++) extra[`${x},${y},${z}`] = BLOCK.water; const s = stage({ extra }), seen = new Set<string>(); for (let i = 0; i < 8; i++) { for (const k of kinds(s.dig(1))) seen.add(k); s.step(26); } expect(seen).toEqual(new Set(["chip", "grain", "bubble"])); expect(kinds(s.smash()).has("dust")).toBe(false); });
  it("keeps only the dust from afar, and makes it wider", () => { const at = (z: number): Piece[] => stage({ over: { camera: { x: 0.5, y: 11.6, z, yaw: 0, pitch: 0, fov: 75 } } as Partial<FrameView> }).dig(1), far = at(20); expect(kinds(far)).toEqual(new Set(["dust"])); expect(mean(far.map((x) => x.scale))).toBeGreaterThan(mean(at(0.5).filter((x) => x.kind === "dust").map((x) => x.scale)) * 1.5); });
});

describe("the end of it", () => {
  it("keeps a bounded number of pieces through a long dig, and none eight seconds after it", () => {
    for (const [limit, most] of [[POOL, 90], [256, 60], [96, 45]] as const) {
      const s = stage({ limit }); let top = 0, lay = 0; for (let i = 0; i < 48; i++) { expect(hard(s.dig(0.7)).length).toBeGreaterThan(3); s.step(25, () => { top = Math.max(top, s.loose.alive); lay = Math.max(lay, s.m.mining.resting); }); }
      expect(top, String(limit)).toBeLessThan(most); expect(lay).toBeGreaterThan(3); expect(lay).toBeLessThanOrEqual(Math.round(LYING * s.loose.share));
      s.smash(); s.step(60 * 8); expect(s.loose.alive).toBe(0); expect(s.m.mining.resting).toBe(0);
    }
    expect(LONGEST).toBeLessThan(7);
  });
  it("draws nothing and sends nothing once a room is idle", () => {
    const s = stage(), root = new THREE.Group(); s.loose.attach({ id: "real", objectMaterial: () => new THREE.MeshBasicNodeMaterial() } as unknown as StyleRenderer, root, {} as RenderContext); expect(root.children).toHaveLength(2); s.dig(1); s.step(2); expect(root.children.map((c) => c.visible)).toEqual([true, true]);
    // The dust goes first. What lies about costs one draw of a few pieces.
    s.step(60); expect(root.children.map((c) => c.visible)).toEqual([true, false]); expect(s.loose.alive).toBeLessThan(6); s.step(60 * 7); expect(root.children.map((c) => c.visible)).toEqual([false, false]);
    const { place } = s.loose as unknown as { place: THREE.InstancedBufferAttribute }, sent = place.version; s.step(60); expect(place.version).toBe(sent);
  });
  it("forgets what lay in another world", () => { const s = stage(); s.dig(1); expect(s.m.mining.resting).toBeGreaterThan(0); s.m.setWorld(null); expect(s.m.mining.resting).toBe(0); });
  it("gives way in lumps that come toward the player, and quietly where many blocks go at once", () => {
    const s = stage(); s.dig(0.9); s.step(5); const p = s.smash(); expect(kinds(p)).toEqual(new Set(["chunk", "chip", "grain", "dust"])); expect(p.length).toBeGreaterThan(25); expect(p.length).toBeLessThan(60); expect(mean(p.map((x) => x.v[2]))).toBeGreaterThan(0.3); const face = p.filter(x => x.at[2] > -2);
    expect(face.length).toBeGreaterThan(2);
    expect(face.length).toBeLessThan(p.length * 0.5);
    for (const x of p) {
      if (x.at[2] > -2) {
        expect(x.at[2]).toBeCloseTo(-1.96);
        expect(x.v[2]).toBeGreaterThan(0);
        expect(Math.abs(x.at[0] - 0.62)).toBeLessThan(0.111);
        expect(Math.abs(x.at[1] - 11.55)).toBeLessThan(0.111);
      } else for (let i = 0; i < 3; i++) expect(Math.abs(x.at[i] - [0.5, 11.5, -2.5][i])).toBeLessThan(0.37);
    }
    const quiet = stage().smash(0); expect(quiet.length).toBeGreaterThan(3); expect(quiet.length).toBeLessThan(p.length * 0.4); expect(staying(quiet)).toEqual([]);
  });
});

describe("friends", () => {
  it("strike the side they look at, and that side answers", () => {
    // The friend stands to the right of a pillar and looks at it along -X. The player sees its front.
    const extra = { "0,10,-1": BLOCK.stone, "0,11,-1": BLOCK.stone }, friend = maker({ id: 5, x: 3, y: 10, z: -0.5, yaw: Math.PI / 2 }), s = stage({ extra, others: [friend], over: { target: null } }), p = s.dig(0.5, [0, 11, -1]); expect(p.length).toBeGreaterThan(8); for (const x of p) { expect(x.at[0]).toBeGreaterThan(1); expect(x.at[0]).toBeLessThan(1.15); expect(x.at[1]).toBeCloseTo(11.55, 0); }
  });
  it("are answered on an open side when nobody is seen, and not at all inside solid rock", () => {
    const s = stage({ over: { target: null } }); for (const x of s.dig(0.5, [2, 11, WALL])) expect(x.at[2]).toBeGreaterThan(-2); expect(s.dig(0.5, [2, 11, WALL - 3])).toEqual([]);
  });
  it("never swallow one's own blow, and share the pool", () => {
    const s = stage(), n: number[] = []; for (let x = 2; x < 14; x++) n.push(s.dig(0.5, [x, 11, WALL]).length); const mine = s.dig(0.5); expect(mine.length).toBeGreaterThan(14); expect(Math.min(...n)).toBeGreaterThan(3); expect(n[11]).toBeLessThan(n[0] * 0.6); expect(n.reduce((a, b) => a + b, 0)).toBeLessThan(POOL * 0.3);
  });
  it("aim along a line that meets the block, goes past it or starts in it", () => {
    expect(sideSeen([0, 0, 0], [0.5, 0.5, 3], [0, 0, -1])).toEqual({ at: [0.5, 0.5, 1], side: 4 }); expect(sideSeen([0, 0, 0], [0.5, 5, 0.5], [0, -1, 0])!.side).toBe(2); expect(sideSeen([0, 0, 0], [-2, 0.5, 0.5], [1, 0, 0])!.side).toBe(1);
    expect(sideSeen([0, 0, 0], [2, 0.5, 3], [0, 0, -1])).toBeNull(); expect(sideSeen([0, 0, 0], [0.5, 0.5, 0.5], [0, 0, -1])).toBeNull(); expect(sideSeen([0, 0, 0], [0.5, 0.5, 3], [0, 0, 1])).toBeNull();
  });
});
