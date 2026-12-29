/**
 * Damp and dust in caves (`ground/seep.ts`), through the very pixel stage that draws the ground. Every place is asked twice, with that part of the shader and without it, so what it does
 * can be told from the rock itself, and where it has nothing to say both have to be alike to the last bit. The rock is that of a real world: its first caves and the meadow over them.
 */
import * as THREE from "three/webgpu";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { BLOCK } from "../../src/content/blocks";
import { SEA } from "../../src/contract";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { MatterTable } from "../../src/render/styles/real/ground/maps";
import { HABITS } from "../../src/render/styles/real/ground/minerals";
import { DAY, DRY, HOT, settled } from "../../src/render/styles/real/ground/seep";
import { shadeGround } from "../../src/render/styles/real/ground/shade";
import { shapeAt } from "../../src/render/styles/real/ground/shape";
import { groundUniforms, sheetVertex } from "../../src/render/styles/real/ground/sheets";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { Stuff, TILES, type TileName } from "../../src/render/styles/real/stuff";
import { float, uniform, vec2, vec4 } from "../../src/render/styles/real/tsl";
import { World } from "../../src/world";
import { LAVA_LEVEL, POOL_LEVEL } from "../../src/world/gen/terrain";
import { MATTERS } from "../../src/world/matter";
import { GROUND_WORDS } from "../../src/world/skin";
import { Boxes, MIDNIGHT, Rig } from "./light-rig";
import { skyOn } from "./real-sky";
import { Stages, type Numbers } from "./stage-run";

/* eslint-disable @typescript-eslint/no-explicit-any */
vi.stubGlobal("document", { baseURI: "http://localhost/" });
const without = vi.hoisted(() => ({ on: false }));
vi.mock("../../src/render/styles/real/ground/seep", async (real) => { const own = await real<typeof import("../../src/render/styles/real/ground/seep")>(); return { ...own, underground: (...a: Parameters<typeof own.underground>) => (without.on ? float(0) : own.underground(...a)) }; });

type V3 = [number, number, number];
/** An open side of a block: its record, and the low corner of its region. */
interface Side { skin: Uint32Array; from: number; x: number; z: number; at: V3; face: number; matter: string; ore: number }
interface Spot { side: Side; s: number; r: number }
/** What the shader says of a place. `soaked`: how much of its pores is full, `dust`: how much of the rock dust hides, both told by the difference to the bare rock. */
interface Said { spot: Spot; place: V3; color: number[]; bare: number[]; rough: number; dull: number; pores: number; soaked: number; dust: number; normal: number[] }

const PX = 64, NAMES = Object.keys(TILES) as TileName[], LAYERS = Math.max(...NAMES.map((n) => TILES[n].layer)) + 1, NAMED = ["realNormal", "realRough", "realOpen", "realGlow", "realMetal", "realShored"];
const mean = (a: readonly number[]): number => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length), share = (a: readonly Said[], is: (s: Said) => boolean): number => mean(a.map((s) => +is(s)));
const camera = new THREE.PerspectiveCamera(), noise = buildNoiseTexture();
let wet: Stages, dry: Stages, colour: THREE.DataArrayTexture, surface: THREE.DataArrayTexture;

function sheet(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(); for (const [name, size] of [["position", 3], ["even", 2], ["slide", 4]] as const) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(size), size));
  for (const name of ["skinA", "skinB", "skinC"]) g.setAttribute(name, new THREE.BufferAttribute(new Uint32Array(4), 4)); return g;
}
/** `told`: blue tells how high a place stands. */
function paint(height: (name: TileName, u: number, v: number) => number, told = false): void {
  const c = colour.image.data as Float32Array, s = surface.image.data as Float32Array;
  for (const name of NAMES) for (let y = 0; y < PX; y++) for (let x = 0; x < PX; x++) { const o = ((TILES[name].layer * PX + y) * PX + x) * 4, [r, g, b] = TILES[name].mean, h = height(name, (x + 0.5) / PX, (y + 0.5) / PX); c.set([r, g, told ? g * (0.5 + h) : b, h], o); s.set([0.5, 0.5, TILES[name].rough, 1], o); }
  colour.needsUpdate = surface.needsUpdate = true;
}
const level = (): void => paint((name) => TILES[name].zero), HIGH = 0.3, bumps = (): void => paint((name, u, v) => TILES[name].zero + HIGH * Math.sin(u * Math.PI * 12) * Math.sin(v * Math.PI * 12));

function sidesOf(world: World, rx: number, rz: number): Side[] {
  const skin = world.meshRegion(rx, rz).skin.ground as Uint32Array, out: Side[] = [];
  for (let i = 0; i < skin.length; i += GROUND_WORDS) { const w = skin[i], x = rx * 32, z = rz * 32; out.push({ skin, from: i, x, z, at: [x + (w & 31), (w >>> 10) & 255, z + ((w >>> 5) & 31)], face: (w >>> 18) & 7, matter: MATTERS[(skin[i + 1] >>> 18) & 31], ore: (skin[i + 1] >>> 23) & 7 }); }
  return out;
}
const lerp4 = (c: readonly number[], s: number, r: number): number => (c[0] * (1 - s) + c[1] * s) * (1 - r) + (c[3] * (1 - s) + c[2] * s) * r;
/** Runs one of the two shaders over these places as the sheets hand them over: worn edges, corner shade and light come from the records. `sky` and `move` put them somewhere else. */
function run(of: Stages, spots: readonly Spot[], sky?: number, move: V3 = [0, 0, 0], off = 4): { places: V3[]; got: Record<string, Float32Array> } {
  const n = spots.length, given: Record<string, Numbers> = Object.fromEntries(["Place", "Out", "Flat", "Cell", "Light"].map((k) => [`v_groundnear${k}`, new Float32Array(n * 4)])), places: V3[] = []; given.v_groundnearWords = new Uint32Array(n * 4);
  spots.forEach(({ side: { skin, from, x, z, at, face }, s, r }, i) => {
    const shaped = shapeAt(skin, from, x, z, s, r, 0), place = shaped.place.map((c, k) => c + move[k]) as V3, flat = [...at] as V3, axis = face >> 1; flat[axis === 0 ? 2 : 0] += s; flat[axis === 1 ? 2 : 1] += r; if (!(face & 1)) flat[axis] += 1; places.push(place);
    const shades = [0, 1, 2, 3].map((k) => ((skin[from + 1] >>> (10 + k * 2)) & 3) / 3), light = [12, 8, 4, 0].map((b) => lerp4([skin[from + 2], skin[from + 2] >>> 16, skin[from + 3], skin[from + 3] >>> 16].map((w) => ((w >>> b) & 15) / 15), s, r));
    given.v_groundnearPlace.set([...place, shaped.bend], i * 4); given.v_groundnearOut.set([...shaped.out, lerp4(shades, s, r)], i * 4); given.v_groundnearFlat.set([...flat.map((c, k) => c + move[k]), s], i * 4); given.v_groundnearCell.set([...at.map((c, k) => c + move[k]), r], i * 4);
    given.v_groundnearLight.set([sky ?? light[0], ...light.slice(1)], i * 4); given.v_groundnearWords.set([skin[from + 1], skin[from + 6], skin[from + 7], skin[from] & 0x7fffff], i * 4);
  });
  const c = [0, 1, 2].map((k) => mean(places.map((p) => p[k]))); camera.position.set(c[0] + off * 0.3, c[1] + off, c[2] + off * 0.4); camera.updateMatrixWorld(true);
  const { pixel } = of, out = pixel.run(Object.fromEntries(pixel.inputs.map(({ name, size, whole }) => [name, given[name] ?? new (whole ? Uint32Array : Float32Array)(n * size)])), n);
  return { places, got: Object.fromEntries(Object.entries(out).map(([name, a]) => [name, a.slice()])) };
}
function ask(spots: readonly Spot[], sky?: number, move?: V3): Said[] {
  const a = run(wet, spots, sky, move), b = run(dry, spots, sky, move);
  return spots.map((spot, i) => {
    const part = (g: typeof a, name: string, size: number): number[] => [...g.got[name].subarray(i * size, i * size + size)], color = part(a, "color", 4).slice(0, 3), bare = part(b, "color", 4).slice(0, 3), pores = part(a, "realShored", 4)[3], dull = b.got.realRough[i], rough = a.got.realRough[i];
    // Water only takes light away and dust only makes dull: the two never lie in one place, so either can be read off.
    return { spot, place: a.places[i], color, bare, rough, dull, pores, soaked: 1 - pores / Math.max(1e-6, Math.min(1, smooth((rough - 0.15) / 0.45))), dust: rough > dull + 1e-4 ? (rough - dull) / (0.96 - dull) : 0, normal: part(a, "realNormal", 3) };
  });
}
const smooth = (k: number): number => { const t = Math.min(1, Math.max(0, k)); return t * t * (3 - 2 * t); };
/** Places all over some sides, the same for every run. */
const strew = (sides: readonly Side[], count: number): Spot[] => { let h = 7; const r = (): number => { h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) + 0x9e3779b9; return ((h ^ (h >>> 13)) >>> 0) / 4294967296; }; return sides.length ? Array.from({ length: count }, () => ({ side: sides[Math.floor(r() * sides.length)], s: r() * 0.98 + 0.01, r: r() * 0.98 + 0.01 })) : []; };

const world = new World(7), built = new World(7), ROCKS = /stone|granite|diorite|andesite|basalt/; let all: Side[], caves: Side[], meadow: Side[];
const isWall = (s: Side): boolean => s.face < 2 || s.face > 3, isRock = (s: Side): boolean => ROCKS.test(s.matter) && !s.ore;
/** Sides of a wall of blocks that is put into the air and told to be so many blocks lower. */
const SUNK = -84, BASE = 108;
function build(blocks: readonly (readonly [x: number, y: number, z: number, state: number])[]): Side[] {
  for (let x = 98; x < 126; x++) for (let y = BASE; y < BASE + 12; y++) for (let z = 98; z < 118; z++) built.setBlock(x, y, z, 0);
  for (const b of blocks) built.setBlock(...b); return sidesOf(built, 3, 3).filter((s) => s.at[1] >= BASE);
}
const slab = (state: number, wide: number, high: number): (readonly [number, number, number, number])[] => Array.from({ length: wide * high }, (_, i) => [100 + (i % wide), BASE + Math.floor(i / wide), 110, state] as const);
const LOW: V3 = [0, SUNK, 0];

beforeAll(async () => {
  world.load(112, -80, 2); built.load(112, 112, 1); all = sidesOf(world, 3, -3);
  caves = all.filter((s) => s.at[1] >= HOT[1] && s.at[1] < DRY[0] - 1 && !((s.skin[s.from] >>> 22) & 1)); meadow = all.filter((s) => (s.skin[s.from] >>> 22) & 1);
  const picture = (): THREE.DataArrayTexture => { const t = new THREE.DataArrayTexture(new Float32Array(PX * PX * LAYERS * 4), PX, PX, LAYERS); t.format = THREE.RGBAFormat; t.type = THREE.FloatType; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; return t; };
  // As if every photo had arrived.
  const stuff = new Stuff({} as THREE.WebGPURenderer, { size: 512, blocks: "bc7" }); colour = picture(); surface = picture(); stuff.colour.value = colour; stuff.surface.value = surface; stuff.texels.value = PX * PX; for (const n of (stuff as any).numbers as THREE.Vector4[]) n.w = 1;
  vi.spyOn(stuff, "when").mockResolvedValue(true); const table = new MatterTable(stuff), sky = skyOn(noise), nodes = new FrameUniforms().nodes; await new Promise((done) => setTimeout(done));
  const stages = (off: boolean): Stages => {
    without.on = off; const m = new THREE.NodeMaterial(), u = groundUniforms(), v = sheetVertex("near", u); u.form.value = 0; m.fog = false; m.positionNode = v.local; m.vertexNode = v.clip;
    m.colorNode = shadeGround({ maps: stuff, table: table.texture, noise, sky, nodes, ground: u, reach: uniform(22), blades: uniform(new THREE.Vector2(10, 20)) }, v.pixel, true, 0);
    try { return new Stages(m, sheet(), camera, NAMED); } finally { without.on = false; }
  };
  wet = stages(false); dry = stages(true);
}, 120_000);

describe("damp and dust in caves", () => {
  const part = (sides: readonly Side[], is: (s: Side) => boolean): Side[] => sides.filter((s) => isRock(s) && is(s)), walls = (): Side[] => part(caves, isWall), floors = (): Side[] => part(caves, (s) => s.face === 2), roofs = (): Side[] => part(caves, (s) => s.face === 3);
  const wetting = (c: number, full: number): number => c * (1 - full + (full * 0.53) / (1 - 0.47 * c));

  it("change nothing by day, above the sea or on what is no rock, to the last bit", () => {
    bumps(); const same = (what: string, spots: readonly Spot[], sky?: number, move?: V3): void => { expect(spots.length, what).toBeGreaterThan(0); const [a, b] = [wet, dry].map((s) => run(s, spots, sky, move).got); for (const name of ["color", ...NAMED]) expect(a[name], `${what}: ${name}`).toEqual(b[name]); };
    same("full day, high and low", strew(all, 2000), 1); same("the last of the day", strew(caves, 1000), DAY[1]); same("the land as it is lit", strew(meadow.filter((s) => s.at[1] >= SEA), 1500));
    const house = strew(build(slab(BLOCK.stone, 6, 4)), 600); same("a dark house on a meadow", house, 0, [0, SEA - BASE, 0]);
    // Some of the same places are wet on stone and some have dust, so they would tell.
    const HERE: V3 = [310, SUNK, 40], places = (b: number): Spot[] => strew(build([...slab(b, 12, 6), ...Array.from({ length: 48 }, (_, i) => [100 + (i % 12), BASE, 111 + Math.floor(i / 12), b] as const)]), 1000); for (const key of ["dirt", "sand", "gravel", "clay"]) same(`${key} in the dark`, places(BLOCK[key]), 0, HERE);
    const stone = ask(places(BLOCK.stone), 0, HERE); expect(stone.filter((s) => s.soaked > 0.1).length).toBeGreaterThan(20); expect(stone.filter((s) => s.dust > 0.1).length).toBeGreaterThan(20);
  }, 60_000);

  it("leave most of a cave dry: slivers of water on its walls, dust on what is level, and never both", () => {
    for (const put of [level, bumps]) {
      put(); const [w, f, r] = [walls(), floors(), roofs()].map((s) => ask(strew(s, 2500))), damp = (a: Said[]): number => share(a, (s) => s.soaked > 0.1), what = [w, f, r].map((a) => `${damp(a).toFixed(3)} ${share(a, (s) => s.soaked > 0.55).toFixed(3)} ${mean(a.map((s) => s.dust)).toFixed(3)}`).join(" | ");
      expect(damp(w), what).toBeGreaterThan(0.12); expect(damp(w), what).toBeLessThan(0.35); expect(share(w, (s) => s.soaked > 0.55), what).toBeLessThan(0.18); expect(damp(r), what).toBeLessThan(damp(w)); expect(damp(f), what).toBeLessThan(0.1);
      expect(mean(f.map((s) => s.dust)), what).toBeGreaterThan(0.12); expect(mean(f.map((s) => s.dust)), what).toBeLessThan(0.4); expect(Math.max(...[...w, ...r].filter((s) => Math.abs(s.normal[1]) < 0.7 || s.normal[1] < 0).map((s) => s.dust)), what).toBeLessThan(0.02);
      for (const s of [...w, ...f, ...r]) if (s.dust > 0.1) expect(s.soaked).toBeLessThan(0.4);
    }
  }, 60_000);

  it("keep away from the lakes of the deep, which have shores of their own", () => {
    expect(HOT[0]).toBeGreaterThanOrEqual(POOL_LEVEL + 1); expect(HOT[0]).toBeGreaterThan(LAVA_LEVEL + 4); level();
    const deep = ask(strew(part(all, (o) => o.at[1] < HOT[0]), 2000), 0).filter((s) => s.place[1] <= HOT[0]); expect(deep.length).toBeGreaterThan(200);
    // A shore ends level with the top of its block, right at that height.
    const shore = ask(strew(build(slab(BLOCK.dark_stone, 12, 1)).filter((s) => s.face === 2), 300), 0, [310, HOT[0] - BASE - 1, 40]); for (const s of [...deep, ...shore]) { expect(s.rough).toBe(s.dull); expect(s.color).toEqual(s.bare); }
  }, 60_000);

  it("make dark rock paler and pale rock duller where dust lies", () => {
    // Halls two blocks wide between walls: dust lies thickest at the foot of a wall.
    level(); const halls = (b: number): Side[] => build(Array.from({ length: 338 }, (_, i) => [100 + (i % 13), BASE + Math.floor(i / 169), 103 + (Math.floor(i / 13) % 13), b] as const).filter(([x, y]) => y === BASE || (x - 100) % 3 === 0)).filter((s) => s.face === 2 && s.at[1] === BASE);
    const change = (b: number): number => { const at = ask(strew(halls(b), 1500), 0, [310, SUNK, 40]).filter((s) => s.dust > 0.35); expect(at.length).toBeGreaterThan(40); return mean(at.map((s) => s.color[1] / s.bare[1])); };
    const [dark, grey, pale] = [BLOCK.dark_stone, BLOCK.stone, BLOCK.limestone].map(change), what = [dark, grey, pale].map((v) => v.toFixed(2)).join(" "); expect(dark, what).toBeGreaterThan(1.25); expect(dark, what).toBeLessThan(2.2); expect(Math.abs(grey - 1), what).toBeLessThan(0.15); expect(pale, what).toBeLessThan(0.95);
  }, 60_000);

  it("darken rock as water does and never twice, and shine where it stands", () => {
    level(); const said = ask(strew(walls(), 4000)), soaked = said.filter((s) => s.soaked > 0.1), film = said.filter((s) => s.soaked > 0.97); expect(film.length).toBeGreaterThan(60);
    for (const { color, bare, pores, rough, dull } of soaked) { bare.forEach((c, k) => { const least = wetting(c, 1) - 2e-3; expect(color[k]).toBeGreaterThan(least); expect(color[k]).toBeLessThan(c + 1e-6); expect(wetting(color[k], pores), "with a lake over it").toBeGreaterThan(least); }); expect(rough).toBeLessThan(dull + 1e-6); expect(rough).toBeGreaterThan(0.12); }
    for (const s of film) { expect(s.rough / s.dull).toBeLessThan(0.55); expect(s.color[1] / s.bare[1]).toBeLessThan(0.68); }
  }, 60_000);

  /** A wall of stone, `n` places to a metre, seen as columns of what is soaked. */
  const sheets = (n: number, move: V3): number[][] => { const big = build(slab(BLOCK.stone, 24, 12)).filter((s) => s.face === 4), at = new Map(big.map((s) => [`${s.at[0]} ${s.at[1]}`, s])), high = 12 * n, got = ask(Array.from({ length: 24 * n * high }, (_, i): Spot => { const x = (Math.floor(i / high) + 0.5) / n, y = ((i % high) + 0.5) / n; return { side: at.get(`${100 + Math.floor(x)} ${BASE + Math.floor(y)}`)!, s: x % 1, r: y % 1 }; }), 0, move); return Array.from({ length: 24 * n }, (_, i) => got.slice(i * high, (i + 1) * high).map((s) => s.soaked)); };
  const alike = (a: readonly number[], b: readonly number[]): number => { const p = mean(a), q = mean(b), over = mean(a.map((v, i) => (v - p) * (b[i] - q))); return over / Math.max(1e-9, Math.sqrt(mean(a.map((v) => (v - p) ** 2)) * mean(b.map((v) => (v - q) ** 2)))); };

  it("run downhill in bends: no net of blocks shows in them, no plumb line and no repeat", () => {
    level(); const N = 4, walls4 = ([[0, SUNK, 0], [310, SUNK, 40], [-520, SUNK, 900], [77, SUNK, -340], [-205, SUNK, 133]] as V3[]).map((m) => sheets(N, m)), all4 = walls4.flat(2), whole = mean(all4), what: string[] = [`mean ${whole.toFixed(3)}`];
    const lag = (dx: number, dy: number): number => { const a: number[] = [], b: number[] = []; for (const w of walls4) for (let x = 0; x + dx < w.length; x++) for (let y = 0; y + dy < w[0].length; y++) { a.push(w[x][y]); b.push(w[x + dx][y + dy]); } return alike(a, b); };
    const inX = Array.from({ length: N }, (_, k) => mean(walls4.flatMap((w) => w.filter((_c, x) => x % N === k)).flat())), inY = Array.from({ length: N }, (_, k) => mean(walls4.flat().flatMap((c) => c.filter((_v, y) => y % N === k)))), up = lag(0, N), over = lag(N, 0), plumb = lag(0, 4 * N), far = Array.from({ length: 16 }, (_, k) => lag((k + 4) * N, 0));
    what.push(`in a block ${[...inX, ...inY].map((v) => (v / whole).toFixed(2)).join(" ")}`, `a metre up ${up.toFixed(2)}, aside ${over.toFixed(2)}, four metres up ${plumb.toFixed(2)}`, `far aside ${far.map((v) => v.toFixed(2)).join(" ")}`); const told = what.join("\n");
    for (const v of [...inX, ...inY]) expect(Math.abs(v / whole - 1), told).toBeLessThan(0.15); expect(up, told).toBeGreaterThan(over + 0.1); expect(plumb, told).toBeLessThan(0.45); expect(Math.max(...far), told).toBeLessThan(0.3);
  }, 60_000);

  it("draw no stripes along a roof, and not the same line on every step of a wall that runs askew", () => {
    level(); const N = 4, HIGH2 = 12, STEPS = 16, moves = [[0, SUNK, 0], [310, SUNK, 40], [-520, SUNK, 900], [77, SUNK, -340], [-205, SUNK, 133]] as V3[], told: string[] = [];
    // A stair goes on to the right and away. Every step shows one side to the front, and all of those are held against each other.
    const stair = build(Array.from({ length: STEPS * HIGH2 }, (_, i) => [100 + (i % STEPS), BASE + Math.floor(i / STEPS), 116 - (i % STEPS), BLOCK.stone] as const)), front = new Map(stair.filter((s) => s.face === 4).map((s) => [`${s.at[0]} ${s.at[1]}`, s]));
    const per = N * N * HIGH2, steps = moves.map((m) => { const got = ask(Array.from({ length: STEPS * per }, (_, i): Spot => { const k = i % per, y = Math.floor(k / N); return { side: front.get(`${100 + Math.floor(i / per)} ${BASE + Math.floor(y / N)}`)!, s: ((k % N) + 0.5) / N, r: ((y % N) + 0.5) / N }; }), 0, m); return Array.from({ length: STEPS }, (_, k) => got.slice(k * per, (k + 1) * per).map((s) => s.soaked)); });
    const next = [1, 2, 3, 4].map((d) => alike(steps.flatMap((w) => w.slice(0, STEPS - d)).flat(), steps.flatMap((w) => w.slice(d)).flat())); told.push(`steps ${next.map((v) => v.toFixed(2)).join(" ")}`);
    const WIDE2 = 18, side = WIDE2 * N, slabs = build(Array.from({ length: WIDE2 * WIDE2 }, (_, i) => [100 + (i % WIDE2), BASE + 1, 99 + Math.floor(i / WIDE2), BLOCK.stone] as const)), under = new Map(slabs.filter((s) => s.face === 3).map((s) => [`${s.at[0]} ${s.at[2]}`, s]));
    const roofs2 = moves.map((m) => ask(Array.from({ length: side * side }, (_, i): Spot => { const x = i % side, z = Math.floor(i / side); return { side: under.get(`${100 + Math.floor(x / N)} ${99 + Math.floor(z / N)}`)!, s: ((x % N) + 0.5) / N, r: ((z % N) + 0.5) / N }; }), 0, m).map((s) => s.soaked));
    const lag = (dx: number, dz: number): number => { const a: number[] = [], b: number[] = []; for (const w of roofs2) for (let z = 0; z + Math.abs(dz) < side; z++) for (let x = Math.max(0, -dx); x + Math.max(0, dx) < side; x++) { a.push(w[z * side + x]); b.push(w[(z + dz) * side + x + dx]); } return alike(a, b); };
    // Three metres off, every way there is.
    const ways = Array.from({ length: 12 }, (_, k) => { const a = (k / 12) * Math.PI; return lag(Math.round(Math.cos(a) * 3 * N), Math.round(Math.sin(a) * 3 * N)); }); told.push(`roof ${ways.map((v) => v.toFixed(2)).join(" ")}, damp ${mean(roofs2.flat()).toFixed(3)}`);
    // Were the lines made of one level direction alone, these would be 0.35, 0.19 and 0.25.
    expect(next[0], told.join("\n")).toBeLessThan(0.23); expect(Math.max(...next.slice(1)), told.join("\n")).toBeLessThan(0.12); expect(Math.max(...ways), told.join("\n")).toBeLessThan(0.17);
  }, 60_000);

  it("go on from block to block and round the edge of a wall", () => {
    level(); const wide = 20, high = 12, sides = build(slab(BLOCK.stone, wide, high)), at = new Map(sides.map((s) => [`${s.at[0]} ${s.at[1]} ${s.face}`, s])), side = (x: number, y: number, face: number): Side => at.get(`${x} ${y} ${face}`)!, a: Spot[] = [], b: Spot[] = [], E = 0.0004;
    for (let x = 0; x < wide; x++) for (let y = 0; y < high; y++) for (let k = 0; k < 6; k++) { const t = (k + 0.5) / 6; if (x + 1 < wide) { a.push({ side: side(100 + x, BASE + y, 4), s: 1 - E, r: t }); b.push({ side: side(101 + x, BASE + y, 4), s: E, r: t }); } if (y + 1 < high) { a.push({ side: side(100 + x, BASE + y, 4), s: t, r: 1 - E }); b.push({ side: side(100 + x, BASE + y + 1, 4), s: t, r: E }); } }
    const edges = a.length; for (let y = 0; y < high; y++) for (let k = 0; k < 20; k++) { const r = (k + 0.5) / 20; a.push({ side: side(99 + wide, BASE + y, 4), s: 1 - E, r }); b.push({ side: side(99 + wide, BASE + y, 0), s: 1 - E, r }); }
    for (const move of [[310, SUNK, 40], [-520, SUNK, 900], [77, SUNK, -340]] as V3[]) { const [p, q] = [a, b].map((s) => ask(s, 0, move)), off = p.map((v, i) => Math.abs(v.soaked - q[i].soaked)); expect(share(p, (s) => s.soaked > 0.2)).toBeGreaterThan(0.04); expect(Math.max(...off.slice(0, edges)), "from block to block").toBeLessThan(0.06); expect(Math.max(...off.slice(edges)), "round the edge").toBeLessThan(0.12); }
  }, 60_000);

  it("follow the relief: water fills its hollows first and dust lies in them, and what stands out is bare", () => {
    paint((name, u, v) => TILES[name].zero + HIGH * Math.sin(u * Math.PI * 12) * Math.sin(v * Math.PI * 12), true); const quarter = (a: Said[], of: (s: Said) => number): [low: number, high: number] => { const by = [...a].sort((p, q) => p.bare[2] / p.bare[1] - q.bare[2] / q.bare[1]), n = a.length >> 2; return [mean(by.slice(0, n).map(of)), mean(by.slice(-n).map(of))]; };
    const water = quarter(ask(strew(walls(), 4000)), (s) => s.soaked), dust = quarter(ask(strew(floors(), 3000)), (s) => s.dust), what = JSON.stringify({ water, dust }); expect(water[0], what).toBeGreaterThan(water[1] * 1.5); expect(dust[0], what).toBeGreaterThan(dust[1] * 3); expect(dust[1], what).toBeLessThan(0.15);
  }, 60_000);

  it("leave ore and crystal as they are, and what shines shining", () => {
    bumps(); for (const key of ["coal_ore", "copper_ore", "iron_ore", "gold_ore", "diamond_ore", "umbrite_ore", "glow_crystal"] as const) for (const move of [[310, SUNK, 40], [-520, SUNK, 900]] as V3[]) {
      const spots = strew(build(slab(BLOCK[key], 8, 6)), 1500), a = run(wet, spots, 0, move).got, b = run(dry, spots, 0, move).got; expect(a.realGlow, key).toEqual(b.realGlow); expect(a.realMetal, key).toEqual(b.realMetal); let lumps = 0, changed = 0;
      // A lump is told by how dull its ore is: no rock around it is as smooth. Crystal is told by its light.
      const own = HABITS[key]?.rough; spots.forEach((_, i) => { changed += +(Math.abs(a.color[i * 4 + 1] - b.color[i * 4 + 1]) > 0.01); if (own === undefined ? b.realGlow[i * 3] < 0.6 : Math.abs(b.realRough[i] - own) > 0.004) return; lumps++; for (let k = 0; k < 3; k++) expect(Math.abs(a.color[i * 4 + k] - b.color[i * 4 + k]), key).toBeLessThan(0.004); expect(Math.abs(a.realRough[i] - b.realRough[i]), key).toBeLessThan(0.006); });
      expect(lumps, key).toBeGreaterThan(20); if (own !== undefined) expect(changed, `rock around ${key}`).toBeGreaterThan(20); // A block of crystal has hardly any rock.
    }
  }, 60_000);

  it("keep their share from afar, where the relief is smaller than a pixel", () => {
    const rig = new Rig(new Boxes(20), [0.5, 22, 0.5], MIDNIGHT), said = rig.ask((p, n) => vec4(settled(vec4(p.x, 0.5, 0.5, p.y), vec4(p.y, p.y, n.y, n.y), vec4(p.z, n.x, n.z, 0), vec2(p.w, 1)), 0, 0)), heights = Array.from({ length: 41 }, (_, i) => (i - 20) / 20 * 0.36), weight = heights.map((h) => Math.exp(-((h / 0.13) ** 2) / 2)), sum = weight.reduce((s, v) => s + v, 0), rows: string[] = [], offs: number[] = [];
    for (const [up, near] of [[0, 0], [0, 0.6], [1, 0], [1, 0.6]]) for (const line of [0.5, 0.46, 0.42, 0.36]) for (const slow of [0.3, 0.5, 0.7]) {
      const ask1 = (lead: number, w: number) => ({ p: [line, slow, lead] as const, n: [up, slow, near] as const, w }), close = said(...heights.map((h) => ask1(h, 0))), [far] = said(ask1(0, 1)), k = up ? 1 : 0, all = close.reduce((s, v, i) => s + v[k] * weight[i], 0) / sum; rows.push(`${up} ${near} ${line} ${slow}: ${all.toFixed(2)} ${far[k].toFixed(2)}`); offs.push(Math.abs(all - far[k]));
    }
    rig.dispose(); expect(mean(offs), rows.join("\n")).toBeLessThan(0.03); expect(Math.max(...offs), rows.join("\n")).toBeLessThan(0.2);
  }, 60_000);

  it("cost one read of a small picture, and that only in the dark", () => {
    const reads = (s: Stages): number => s.pixel.text.match(/textureSample\w*\s*\(/g)?.length ?? 0, text = wet.pixel.text; expect(reads(wet) - reads(dry)).toBe(1); expect(text).toContain("fn groundSettled"); expect(dry.pixel.text).not.toContain("fn groundSettled");
    // The read stands in one branch with the sum that asks for it, and nothing before that branch reads the picture for it.
    const call = text.lastIndexOf("groundSettled("), branch = text.slice(0, call).lastIndexOf("if ("); expect(call).toBeGreaterThan(0); expect(text.slice(branch, call).match(/textureSample\w*\s*\(/g)?.length).toBe(1); expect(text.slice(branch, call)).not.toContain("}");
    // What opens that branch is the measure of the dark, and by day it is 0: the light and the height of the place are in it, and its least value is not.
    const gate = /^if \(\s*\(\s*(\w+) > 0\.004/.exec(text.slice(branch, call))?.[1]; expect(gate).toBeDefined(); const set = [...text.slice(0, branch).matchAll(new RegExp(`\\b${gate} = ([^;]+);`, "g"))].pop()![1]; expect(set).toContain("smoothstep( 0.1, 0.34, v_groundnearLight.x )"); expect(set.match(/smoothstep\(/g)?.length).toBe(3);
  });
});
