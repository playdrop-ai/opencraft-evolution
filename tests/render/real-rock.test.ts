/**
 * Solid ground from close by (`ground/shade.ts`, `ground/minerals.ts`), through the very pixel stage that draws it. The sides are those the world hands out, without the
 * cuts along their rims. The pictures are plain sums made here, so that every test knows what lies where in them: no photo is read.
 */
import { lights } from "three/tsl";
import * as THREE from "three/webgpu";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { BLOCK } from "../../src/content/blocks";
import { makeState, type FrameView } from "../../src/contract";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { profileFor } from "../../src/render/core/quality";
import { TerrainStore } from "../../src/render/core/terrain";
import { immutableLocals } from "../../src/render/core/wgsl-locals";
import { Air } from "../../src/render/styles/real/air";
import { BounceVolume } from "../../src/render/styles/real/bounce";
import { drawCracks } from "../../src/render/styles/real/cracks";
import { MatterTable } from "../../src/render/styles/real/ground/maps";
import { shadeGround } from "../../src/render/styles/real/ground/shade";
import { groundUniforms, sheetVertex } from "../../src/render/styles/real/ground/sheets";
import { KeyLamps } from "../../src/render/styles/real/key-lamp";
import { RealLight, registerLight } from "../../src/render/styles/real/light";
import { buildLooks } from "../../src/render/styles/real/looks";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { lampAt } from "../../src/render/styles/real/occupancy";
import { SunShadows } from "../../src/render/styles/real/shadows";
import { strikeAt } from "../../src/render/styles/real/strike";
import { Stuff, TILES, type TileName } from "../../src/render/styles/real/stuff";
import { useCell } from "../../src/render/styles/real/surface";
import { uniform, vec4 } from "../../src/render/styles/real/tsl";
import { View } from "../../src/render/styles/real/view";
import type { RenderContext } from "../../src/render/types";
import { sunDirection } from "../../src/sim/clock";
import { World } from "../../src/world";
import { GROUND_WORDS } from "../../src/world/skin";
import { skyOn } from "./real-sky";
import { shaderText } from "./shader-text";
import { readUnset } from "./shader-unset";
import { Stages, type Numbers } from "./stage-run";

/* eslint-disable @typescript-eslint/no-explicit-any */
vi.stubGlobal("document", { baseURI: "http://localhost/" });
type V3 = [number, number, number];
type Four = readonly [number, number, number, number];
/** One texel. First its colour, linear, and its height. Then how it leans to the right and up (0.5: not at all), its roughness and how open it lies. */
type Paint = (name: TileName, u: number, v: number) => readonly [colour: Four, surface: Four];
interface Side { x: number; y: number; z: number; face: number; words: Uint32Array }
interface Spot { side: Side; s: number; r: number }

const PX = 64, NAMES = Object.keys(TILES) as TileName[], LAYERS = Math.max(...NAMES.map((n) => TILES[n].layer)) + 1, BASE = 108, NEAR = 12;
const noise = buildNoiseTexture(), sky = skyOn(noise), nodes = new FrameUniforms().nodes;
const mean = (a: readonly number[]): number => a.reduce((s, v) => s + v, 0) / a.length;

function sheet(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(); for (const [name, size] of [["position", 3], ["even", 2], ["slide", 4]] as const) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(size), size));
  for (const name of ["skinA", "skinB", "skinC"]) g.setAttribute(name, new THREE.BufferAttribute(new Uint32Array(4), 4)); return g;
}
/** The material of the ground as `ground/index.ts` puts it together, with or without what the lamps and the sun of the style need. */
function ground(kind: "near" | "far", steps: number, stuff: Stuff, table: THREE.Texture, lit = false, cracks = true, key?: KeyLamps): THREE.NodeMaterial {
  const m = lit ? new THREE.MeshStandardNodeMaterial() : new THREE.NodeMaterial(), u = groundUniforms(), v = sheetVertex(kind, u), near = kind === "near"; u.form.value = 0; m.fog = false; m.positionNode = v.local; m.vertexNode = v.clip;
  m.colorNode = shadeGround({ maps: stuff, table, noise, sky, nodes, ground: u, reach: uniform(22), blades: uniform(new THREE.Vector2(10, 20)), key, dig: near && cracks ? (color, open, normal, rough, face, wp, patch, fine, own, share, depth) => drawCracks({ nodes, noise }, own, color, open, normal, rough, face, wp, patch, fine, share, depth) : undefined }, v.pixel, near, near ? steps : 0);
  m.userData.keyLamp = near && !!key; if (lit) useCell(m as THREE.MeshStandardNodeMaterial, nodes, true, undefined, true); return m;
}

describe("the shader of solid ground", () => {
  const stuffOf = (streamDetail: boolean): Stuff => new Stuff({} as THREE.WebGPURenderer, { size: 512, blocks: "bc7", streamDetail });
  it.each([["near", NEAR, true], ["near", 9, true], ["near", 6, false], ["near", 0, false], ["far", 0, true]] as const)("is whole on both kinds of graphics: %s, %i steps, larger pictures close by: %s", (kind, steps, detail) => {
    const stuff = stuffOf(detail), table = new MatterTable(stuff).texture;
    for (const webgl of [false, true]) {
      const { fragment } = shaderText(ground(kind, steps, stuff, table, false, true, steps > 0 ? new KeyLamps(sky, webgl ? 1 : undefined) : undefined), webgl, sheet()), what = webgl ? "WebGL 2" : "WebGPU"; expect(fragment.includes("realKeyRelief"), what).toBe(steps > 0);
      expect(fragment, what).toContain("realRelief"); expect(readUnset(fragment), what).toEqual([]); expect(fragment, what).not.toMatch(/undefined|NaN/);
    }
  }, 60_000);

  it.each([["near", NEAR], ["far", 0]] as const)("stays within what every card has, in the light of the style: %s", (kind, steps) => {
    const camera = new THREE.PerspectiveCamera(), card = { coordinateSystem: THREE.WebGPUCoordinateSystem, info: { render: { drawCalls: 0, triangles: 0 } }, hasCompatibility: () => true }, view = new View(), air = new Air(sky, nodes), looks = buildLooks();
    const shadows = new SunShadows({ renderer: card, caps: { backend: "webgpu", mobile: false }, quality: profileFor("high", false), nodes, terrain: new TerrainStore(), world: null, camera } as unknown as RenderContext, { coverage: () => vec4(1).x }, true), bounce = new BounceVolume({ world: null, renderer: {} } as unknown as RenderContext, sky, looks.mean, true);
    const light = new RealLight({ sky, openness: air.openness, shadows, bounce, frame: view.frame, pulse: nodes.pulse, hush: nodes.hush, time: nodes.time }), stuff = stuffOf(true), material = ground(kind, steps, stuff, new MatterTable(stuff).texture, true, true, new KeyLamps(sky));
    const canvas = { width: 1, height: 1, style: {}, addEventListener: () => undefined, removeEventListener: () => undefined, getContext: () => null }, renderer = new THREE.WebGPURenderer({ canvas } as any) as any; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.hasFeature = renderer.hasCompatibility = () => true; registerLight(renderer);
    const b = renderer.backend.createNodeBuilder(new THREE.Mesh(sheet(), material), renderer); b.scene = new THREE.Scene(); b.material = b.context.material = material; b.camera = camera; b.lightsNode = lights([light]); b.build();
    // Counted as in real-limits.test.ts.
    const SIZE: Record<string, number> = { bool: 4, f32: 4, i32: 4, u32: 4, vec2: 8, vec3: 16, vec4: 16, mat2x2: 16, mat3x3: 48, mat4x4: 64 }, text = b.fragmentShader as string, count = (r: RegExp): number => [...text.matchAll(r)].length, main = immutableLocals(text);
    let room = 0; for (const [, type] of main.slice(main.indexOf("fn main(")).matchAll(/\bvar\s+\w+\s*:\s*(\w+)/g)) room += SIZE[type] ?? 0;
    // Only what is close to the eye asks the light for the sparkle of snow, and the light has to have heard of it by then.
    expect(material.userData.sparkle ?? false).toBe(kind === "near"); expect(count(/\brealSpark\b(?!\s*=[^=])(?!\s*:)/g) > 0, "the light reads the sparkle").toBe(kind === "near");
    const n = { storage: count(/var<storage/g), uniforms: count(/var<uniform>/g), pictures: count(/:\s*texture_/g), samplers: count(/:\s*sampler/g), room }, what = `${kind} ${JSON.stringify(n)}`;
    expect(n.storage, what).toBeGreaterThanOrEqual(3); expect(n.storage, what).toBeLessThanOrEqual(8); expect(n.uniforms, what).toBeLessThanOrEqual(12); expect(n.pictures, what).toBeLessThanOrEqual(16); expect(n.samplers, what).toBeLessThanOrEqual(16); expect(n.room, what).toBeLessThan(8192);
  }, 60_000);
});

describe("solid ground from close by", () => {
  const world = new World(7), placed: V3[] = [], camera = new THREE.PerspectiveCamera();
  const keys = new KeyLamps(sky);
  let stages: Stages, dug: Stages, colour: THREE.DataArrayTexture, surface: THREE.DataArrayTexture;
  beforeAll(async () => {
    world.load(112, 112, 1);
    const picture = (): THREE.DataArrayTexture => { const t = new THREE.DataArrayTexture(new Float32Array(PX * PX * LAYERS * 4), PX, PX, LAYERS); t.format = THREE.RGBAFormat; t.type = THREE.FloatType; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; return t; };
    // As if every photo had arrived.
    const stuff = new Stuff({} as THREE.WebGPURenderer, { size: 512, blocks: "bc7" }); colour = picture(); surface = picture(); stuff.colour.value = colour; stuff.surface.value = surface; stuff.texels.value = PX * PX; for (const n of (stuff as any).numbers as THREE.Vector4[]) n.w = 1;
    vi.spyOn(stuff, "when").mockResolvedValue(true); const table = new MatterTable(stuff); await new Promise((done) => setTimeout(done));
    stages = new Stages(ground("near", NEAR, stuff, table.texture, false, false), sheet(), camera, ["realNormal", "realOpen", "realRough", "realGlow", "realMetal", "realRelief", "realSpark"]);
    // The same with lamps that its relief is shaded for, and with a block that can be dug.
    dug = new Stages(ground("near", NEAR, stuff, table.texture, false, true, keys), sheet(), camera, ["realOpen", "realRelief", "realKeyRelief", "realKeyLamp"]);
  }, 120_000);

  function paint(of: Paint): void {
    const c = colour.image.data as Float32Array, s = surface.image.data as Float32Array;
    for (const name of NAMES) for (let y = 0; y < PX; y++) for (let x = 0; x < PX; x++) { const o = ((TILES[name].layer * PX + y) * PX + x) * 4, [a, b] = of(name, (x + 0.5) / PX, (y + 0.5) / PX); c.set(a, o); s.set(b, o); }
    colour.needsUpdate = surface.needsUpdate = true;
  }
  /** Takes away what stood there, puts these blocks into the air and gives their open sides. */
  function build(blocks: readonly (readonly [x: number, y: number, z: number, state: number])[]): Side[] {
    for (const [x, y, z] of placed.splice(0)) world.setBlock(x, y, z, 0);
    for (const [x, y, z, state] of blocks) { world.setBlock(x, y, z, state); placed.push([x, y, z]); }
    const g = world.meshRegion(3, 3).skin.ground as Uint32Array, out: Side[] = [];
    for (let i = 0; i < g.length; i += GROUND_WORDS) { const y = (g[i] >>> 10) & 255; if (y >= BASE) out.push({ x: 96 + (g[i] & 31), y, z: 96 + ((g[i] >>> 5) & 31), face: (g[i] >>> 18) & 7, words: g.slice(i, i + GROUND_WORDS) }); }
    return out;
  }
  const side = (all: readonly Side[], x: number, y: number, z: number, face: number): Side => { const s = all.find((o) => o.x === x && o.y === y && o.z === z && o.face === face); if (!s) throw new Error(`No side ${face} at ${x},${y},${z}`); return s; };
  const at = ({ side: { x, y, z, face }, s, r }: Spot): V3 => { const p: V3 = [x, y, z], axis = face >> 1; p[axis === 0 ? 2 : 0] += s; p[axis === 1 ? 2 : 1] += r; if (!(face & 1)) p[axis] += 1; return p; };
  const grid = (o: Side, n: number): Spot[] => Array.from({ length: n * n }, (_, i) => ({ side: o, s: ((i % n) + 0.5) / n, r: (Math.floor(i / n) + 0.5) / n }));
  /** What the shader makes of these places, seen from `eye`. `open`: how much of the sky reaches them. */
  function look(spots: readonly Spot[], eye: V3, open = 0, of = stages): Record<string, Float32Array> {
    camera.position.set(...eye); camera.updateMatrixWorld(true);
    // Where torches burn here, nothing stands between them and the wall: the flood fill is bright.
    const lamps = of === stages ? 0.5 : 1, n = spots.length, given: Record<string, Numbers> = { Place: new Float32Array(n * 4), Out: new Float32Array(n * 4), Flat: new Float32Array(n * 4), Cell: new Float32Array(n * 4), Light: new Float32Array(n * 4), Words: new Uint32Array(n * 4) };
    spots.forEach((spot, i) => {
      const { side: o, s, r } = spot, p = at(spot), way = [0, 0, 0]; way[o.face >> 1] = o.face & 1 ? -1 : 1;
      given.Place.set([...p, 0], i * 4); given.Out.set([...way, 0], i * 4); given.Flat.set([...p, s], i * 4); given.Cell.set([o.x, o.y, o.z, r], i * 4); given.Light.set([open, lamps, lamps, lamps], i * 4); given.Words.set([o.words[1], o.words[6], o.words[7], o.words[0] & 0x7fffff], i * 4);
    });
    const { pixel } = of, out = pixel.run(Object.fromEntries(pixel.inputs.map(({ name, size, whole }) => [name, name.startsWith("v_groundnear") ? given[name.slice(12)] : new (whole ? Uint32Array : Float32Array)(n * size)])), n);
    return Object.fromEntries(Object.entries(out).map(([name, a]) => [name, a.slice()]));
  }
  const wall = (block: number, wide = 3, high = 3): (readonly [number, number, number, number])[] => Array.from({ length: wide * high }, (_, i) => [108 + (i % wide), BASE + Math.floor(i / wide), 110, block] as const);
  const plain = (name: TileName, height: number): readonly [Four, Four] => { const { mean: c, rough } = TILES[name]; return [[c[0], c[1], c[2], height], [0.5, 0.5, rough, 1]]; };
  /** A square of level ground and places all over it, `n` times `n` to a block. */
  const floor = (block: number, wide: number, n: number): Spot[] => build(Array.from({ length: wide * wide }, (_, i) => [112 - (wide >> 1) + (i % wide), BASE, 112 - (wide >> 1) + Math.floor(i / wide), block] as const)).filter((o) => o.face === 2).flatMap((o) => grid(o, n));
  const hour = (phase: number): void => sky.update({ dayPhase: phase, sunDir: sunDirection(phase), dt: 1, hush: 0, camera: { x: 0, y: 0, z: 0 } } as unknown as FrameView);
  const sort = (a: readonly number[]): number[] => [...a].sort((p, q) => p - q), spread = (a: readonly number[]): number => { const m = mean(a); return Math.sqrt(mean(a.map((v) => (v - m) ** 2))) / m; };

  it("looks into the block and never out of it", () => {
    // Everything lies at four tenths of the height. Red tells how far to the right in the picture a place is.
    const HIGH = 0.4; paint((name, u) => [[0.2 * (1 + 0.6 * Math.sin(u * Math.PI * 16)), 0.2, 0.2, HIGH], plain(name, HIGH)[1]]);
    const o = side(build(wall(BLOCK.stone)), 109, BASE + 1, 110, 4), row = Array.from({ length: 60 }, (_, i): Spot => ({ side: o, s: 0.2 + i * 0.01, r: 0.5 })), eye: V3 = [109.5 + 4.5, BASE + 1.5, 111 + 3], aside = row.map((p) => ((eye[0] - at(p)[0]) / 3) * TILES.stone.depth * (1 - HIGH));
    const red = (spots: Spot[], from: V3): number[] => { const { color } = look(spots, from); return spots.map((_, i) => color[i * 4] / color[i * 4 + 1]); }, front: V3 = [109.5, BASE + 1.5, 111 + 8], shifted = (k: number): number[] => red(row.map((p, i) => ({ ...p, s: p.s + aside[i] * k })), front), seen = red(row, eye), off = (a: number[]): number => mean(a.map((v, i) => Math.abs(v - seen[i])));
    // The eye stands on the right. The deeper something lies, the further to the left it is found.
    const [into, still, out] = [-1, 0, 1].map((k) => off(shifted(k))); expect(still).toBeGreaterThan(0.05); expect(out).toBeGreaterThan(still * 1.5); expect(into).toBeLessThan(still * 0.12);
  }, 60_000);

  it("leaves a level picture as it is: no clouds, no lean, nothing hidden", () => {
    paint((name) => plain(name, TILES[name].zero)); const o = side(build(wall(BLOCK.andesite)), 109, BASE + 1, 110, 4), spots = grid(o, 16), got = look(spots, [109.5, BASE + 1.5, 113]), green = spots.map((_, i) => got.color[i * 4 + 1] / TILES.andesite.mean[1]);
    expect(mean(green)).toBeGreaterThan(0.85); expect(mean(green)).toBeLessThan(1.15); expect(Math.max(...green) - Math.min(...green)).toBeLessThan(0.08);
    spots.forEach((_, i) => { expect(got.realNormal[i * 3 + 2]).toBeGreaterThan(0.9999); expect(got.realOpen[i]).toBeCloseTo(1, 3); });
  }, 60_000);

  it("keeps recesses dark, dusty and hidden, wears ridges pale and smooth, and is no darker for it as a whole", () => {
    // Blue tells how high a place stands.
    const high = (u: number, v: number): number => 0.473 + 0.45 * Math.cos(u * Math.PI * 8) * Math.cos(v * Math.PI * 8), base = TILES.granite.mean;
    paint((name, u, v) => [[base[0], base[1], base[1] * (0.7 + 0.6 * high(u, v)), high(u, v)], plain("granite", 0)[1]]);
    const o = side(build(wall(BLOCK.granite)), 109, BASE + 1, 110, 4), spots = grid(o, 24), got = look(spots, [109.5, BASE + 1.5, 114]), order = spots.map((_, i) => i).sort((a, b) => got.color[a * 4 + 2] / got.color[a * 4 + 1] - got.color[b * 4 + 2] / got.color[b * 4 + 1]), part = Math.floor(order.length / 4), low = order.slice(0, part), top = order.slice(-part);
    const green = (list: number[]): number => mean(list.map((i) => got.color[i * 4 + 1])), of = (name: string, list: number[]): number => mean(list.map((i) => got[name][i]));
    expect(green(low) / green(top)).toBeLessThan(0.9); expect(of("realOpen", low) / of("realOpen", top)).toBeLessThan(0.96); expect(of("realRough", top)).toBeLessThan(of("realRough", low) - 0.02);
    expect(green(order) / base[1]).toBeGreaterThan(0.85); expect(green(order) / base[1]).toBeLessThan(1.15);
  }, 60_000);

  /** Places on both sides of every upright border between blocks of a wall, a hair apart. */
  const borders = (all: readonly Side[], wide: number, high: number): [left: Spot[], right: Spot[]] => { const left: Spot[] = [], right: Spot[] = []; for (let x = 108; x < 107 + wide; x++) for (let y = BASE; y < BASE + high; y++) for (let i = 0; i < 20; i++) { const r = (i + 0.5) / 20; left.push({ side: side(all, x, y, 110, 4), s: 0.9999, r }); right.push({ side: side(all, x + 1, y, 110, 4), s: 0.0001, r }); } return [left, right]; };
  const apart = (a: Float32Array, b: Float32Array, n: number, off = 0): number => mean(Array.from({ length: n - off }, (_, i) => Math.abs(a[(i + off) * 4] - b[i * 4]) / (a[(i + off) * 4] + b[i * 4])));

  it("runs the beds of sandstone on from block to block at their height", () => {
    paint((name, _, v) => { const c = 0.3 * (1 + 0.5 * Math.sin(v * Math.PI * 6)); return [[c, c, c, 1], plain(name, 1)[1]]; });
    const [left, right] = borders(build(wall(BLOCK.sandstone, 5, 3)), 5, 3), eye: V3 = [110.5, BASE + 1.5, 114]; expect(apart(look(left, eye).color, look(right, eye).color, left.length)).toBeLessThan(0.01);
  }, 60_000);

  describe("the stones of a rock", () => {
    const EDGE = TILES.stone.metres, level: Paint = (name) => [[0.2, 0.2, 0.2, 1], plain(name, 1)[1]];
    /** Red and blue tell together how far along the picture a place is. */
    const waves = (down: boolean): Paint => (name, u, v) => { const a = (down ? v : u) * Math.PI * 2; return [[0.2 * (1 + 0.5 * Math.sin(a)), 0.2, 0.2 * (1 + 0.5 * Math.cos(a)), 1], plain(name, 1)[1]]; };
    /** The two of them, from -1 to 1. Whatever tones the rock from place to place is taken off first. */
    function read(spots: readonly Spot[], eye: V3, down = false): [number, number][] { paint(level); const base = look(spots, eye).color; paint(waves(down)); const got = look(spots, eye).color; return spots.map((_, i) => [(got[i * 4] / base[i * 4] - 1) * 2, (got[i * 4 + 2] / base[i * 4 + 2] - 1) * 2]); }
    const turns = ([a, b]: [number, number]): number => Math.atan2(a, b) / (Math.PI * 2), off = (a: number, b: number): number => { const d = Math.abs(a - b) % 1; return Math.min(d, 1 - d); };

    it("are of one to eight blocks, and never longer than two", () => {
      const wide = 12, high = 6, all = build(wall(BLOCK.stone, wide, high)), spots = Array.from({ length: wide * high }, (_, i): Spot => ({ side: side(all, 108 + (i % wide), BASE + Math.floor(i / wide), 110, 4), s: 0.5, r: 0.5 })), eye: V3 = [114, BASE + 3, 120];
      const u = read(spots, eye).map((p, i) => turns(p) - at(spots[i])[0] / EDGE), v = read(spots, eye, true).map((p, i) => turns(p) + at(spots[i])[1] / EDGE);
      /** How many of all blocks so far from each other show one and the same piece. */
      const share = (dx: number, dy: number): number => { let same = 0, n = 0; for (let y = 0; y + dy < high; y++) for (let x = 0; x + dx < wide; x++) { const i = y * wide + x, j = (y + dy) * wide + x + dx; n++; if (off(u[i], u[j]) < 0.01 && off(v[i], v[j]) < 0.01) same++; } return same / n; };
      expect(share(1, 0)).toBeGreaterThan(0.15); expect(share(1, 0)).toBeLessThan(0.6); expect(share(0, 1)).toBeGreaterThan(0.02); expect(share(0, 1)).toBeLessThan(0.5);
      // Two stones may look alike by chance, but hardly ever do.
      expect(share(2, 0)).toBeLessThan(0.03); expect(share(0, 2)).toBeLessThan(0.03);
    }, 60_000);

    const WIDE = 12, HIGH = 3, FRONT: V3 = [114, BASE + 1.5, 118], ASKEW: V3 = [119, BASE + 3, 114.5], ROWS = [0.25, 0.4, 0.55, 0.7];
    const deep: Paint = (name, u, v) => { const h = 0.473 + 0.45 * Math.cos(u * Math.PI * 8) * Math.cos(v * Math.PI * 8), c = 0.2 * (1 + 0.5 * Math.sin(u * Math.PI * 6)); return [[c, c, c, h], plain(name, 1)[1]]; };
    /** A place on the upright border to the right of a block, and where the pictures on its left and on its right begin. */
    interface Border { x: number; y: number; r: number; a: number; b: number }
    /** All upright borders of a wall of stone where two stones meet that do not look alike, each at four heights. */
    function meetings(all: readonly Side[]): Border[] {
      const middles = Array.from({ length: WIDE * HIGH }, (_, i): Spot => ({ side: side(all, 108 + (i % WIDE), BASE + Math.floor(i / WIDE), 110, 4), s: 0.5, r: 0.5 })), piece = read(middles, FRONT).map((p, i) => turns(p) - at(middles[i])[0] / EDGE), out: Border[] = [];
      for (let y = 0; y < HIGH; y++) for (let x = 0; x < WIDE - 1; x++) { const a = piece[y * WIDE + x], b = piece[y * WIDE + x + 1]; if (off(a, b) > 0.15) for (const r of ROWS) out.push({ x: 108 + x, y: BASE + y, r, a, b }); }
      return out;
    }
    /** The place `t` metres to the right of a border. */
    const beside = (all: readonly Side[], { x, y, r }: Border, t: number): Spot => ({ side: side(all, t < 0 ? x : x + 1, y, 110, 4), s: t < 0 ? 1 + t : t, r });
    /** Whether the stone on the right is what one sees there. */
    const beyond = (spots: readonly Spot[], of: readonly Border[]): boolean[] => read(spots, FRONT).map((p, i) => { const far = (own: number): number => { const w = (own + at(spots[i])[0] / EDGE) * Math.PI * 2; return Math.hypot(p[0] - Math.sin(w), p[1] - Math.cos(w)); }; return far(of[i].b) < far(of[i].a); });

    it("meet along single lines that stray from the borders of the blocks by less than a hand, and hide those in relief from wherever one looks", () => {
      const all = build(wall(BLOCK.stone, WIDE, HIGH)), list = meetings(all), WAYS = Array.from({ length: 25 }, (_, i) => (i - 12) * 0.01 + 0.005); expect(list.length).toBeGreaterThan(24);
      // Going to the right there is one place where the stone on the left ends, and no other.
      const right = beyond(list.flatMap((j) => WAYS.map((t) => beside(all, j, t))), list.flatMap((j) => WAYS.map(() => j)));
      list.forEach((j, k) => { const row = right.slice(k * WAYS.length, (k + 1) * WAYS.length), first = row.indexOf(true), what = `${j.x} ${j.y} ${j.r}: ${row.map(Number).join("")}`; expect(row[0], what).toBe(false); expect(first, what).toBeGreaterThan(0); expect(row.slice(first).every(Boolean), what).toBe(true); });
      // Closer and closer to that place, from both sides.
      const from = list.map(() => -0.08), to = list.map(() => 0.08);
      for (let n = 0; n < 10; n++) { const mid = from.map((v, i) => (v + to[i]) / 2); beyond(mid.map((t, i) => beside(all, list[i], t)), list).forEach((yes, i) => { if (yes) to[i] = mid[i]; else from[i] = mid[i]; }); }
      const what = to.map((v) => v.toFixed(3)).join(" "); expect(Math.max(...to.map(Math.abs)), what).toBeLessThan(0.0705);
      expect(mean(Array.from({ length: list.length / ROWS.length }, (_, k) => { const line = to.slice(k * ROWS.length, (k + 1) * ROWS.length); return Math.max(...line) - Math.min(...line); })), what).toBeGreaterThan(0.005);
      // There one stone lies next to the other, a fifth of a millimetre apart. A hand to each side they are two different pictures.
      paint(deep); for (const eye of [FRONT, ASKEW]) {
        const seen = (off: number): Float32Array[] => [from.map((t) => t - off), to.map((t) => t + off)].map((ts) => look(ts.map((t, i) => beside(all, list[i], t)), eye).color), [a, b] = seen(0), [c, d] = seen(0.1);
        expect(apart(a, b, list.length), `seen from ${eye.join(" ")}`).toBeLessThan(0.03); expect(apart(c, d, list.length)).toBeGreaterThan(0.05);
      }
    }, 120_000);

    it("do not show where a block ends, level or in relief, from the front or from the side, and go on round its edge", () => {
      const all = build(wall(BLOCK.stone, WIDE, HIGH)), [left, right] = borders(all, WIDE, HIGH);
      for (const [name, of] of [["level", waves(false)], ["in relief", deep]] as const) for (const eye of [FRONT, ASKEW]) {
        paint(of); const a = look(left, eye).color, b = look(right, eye).color, what = `${name}, seen from ${eye.join(" ")}`; expect(apart(a, b, left.length), what).toBeLessThan(0.015); expect(apart(a, b, left.length, 60), what).toBeGreaterThan(0.05);
      }
      const round = [4, 2].map((face) => read(Array.from({ length: 12 * 40 }, (_, i): Spot => ({ side: side(all, 108 + Math.floor(i / 40), BASE + 2, 110, face), s: ((i % 40) + 0.5) / 40, r: 0.9999 })), [114, BASE + 6, 117])); expect(Math.max(...round[0].map((p, i) => Math.hypot(p[0] - round[1][i][0], p[1] - round[1][i][1])))).toBeLessThan(0.05);
    }, 120_000);
  });

  describe("loose ground", () => {
    it("melts bowls into old snow, bluer and darker than the ridges between them, and leaves other ground level", () => {
      paint((name) => plain(name, TILES[name].zero)); const eye: V3 = [112, BASE + 7, 112], snow = floor(BLOCK.snow_block, 24, 4), got = look(snow, eye, 1), bare = look(floor(BLOCK.sand, 24, 4), eye, 1);
      // Both are toned alike from place to place. What is left is the snow's own.
      const own = [0, 1, 2].map((c) => { const [a, b] = [got, bare].map((g) => snow.map((_, i) => g.color[i * 4 + c])), k = mean(a) / mean(b); return a.map((v, i) => v / b[i] / k); }), green = sort(own[1]), tops = (g: typeof got): number => snow.reduce((m, _, i) => Math.min(m, g.realNormal[i * 3 + 1]), 1);
      const whole = mean(snow.map((_, i) => got.color[i * 4 + 1])); expect(whole).toBeGreaterThan(0.55); expect(whole).toBeLessThan(0.9);
      expect(green[0] / green[green.length >> 1]).toBeLessThan(0.9); expect(green[Math.floor(green.length * 0.01)] / green[green.length >> 1]).toBeLessThan(0.96); expect(mean(snow.map((_, i) => +(own[2][i] / own[0][i] > 1.04)))).toBeGreaterThan(0.01);
      expect(tops(got)).toBeLessThan(0.995); expect(tops(bare)).toBeGreaterThan(0.9999);
    }, 60_000);

    it("keeps open snow clean and bright in its hollows, and dirty where earth lies beside it", () => {
      // Half of the sky is hidden everywhere: snow throws most of that back, sand does not.
      paint((name) => { const [c, [a, b, rough]] = plain(name, TILES[name].zero); return [c, [a, b, rough, 0.5]]; }); const eye: V3 = [112, BASE + 7, 112], snow = floor(BLOCK.snow_block, 24, 4), got = look(snow, eye, 1), sand = look(floor(BLOCK.sand, 24, 4), eye, 1);
      const own = snow.map((_, i) => [0, 1, 2].map((c) => got.color[i * 4 + c] / sand.color[i * 4 + c])), green = own.map((p) => p[1]), middle = sort(green)[green.length >> 1], dark = [...own].sort((a, b) => a[1] - b[1]).slice(0, Math.ceil(own.length * 0.01)), blue = mean(dark.map((p) => p[2] / p[0])) / mean(own.map((p) => p[2] / p[0]));
      const open = (g: typeof got): number[] => snow.map((_, i) => g.realOpen[i]), what = `darkest ${(Math.min(...green) / middle).toFixed(3)}, blue ${blue.toFixed(3)}, open ${mean(open(got)).toFixed(3)} and ${mean(open(sand)).toFixed(3)}`;
      expect(Math.min(...green) / middle, what).toBeGreaterThan(0.8); expect(blue, what).toBeGreaterThan(1.09); expect(mean(open(got)), what).toBeGreaterThan(mean(open(sand)) + 0.15); expect(Math.max(...open(got)), what).toBeLessThanOrEqual(1);
      // The same snow with earth from one line on: what lies a hand or two before it, still snow and no earth, against itself without the earth.
      const strip = (earth: number): number => { const all = build(Array.from({ length: 24 * 4 }, (_, i) => [108 + (i % 4), BASE, 100 + (i >> 2), i % 4 > 1 ? earth : BLOCK.snow_block] as const)), spots = Array.from({ length: 24 * 24 }, (_, i): Spot => ({ side: side(all, 109, BASE, 100 + (i % 24), 2), s: 0.7 + (i % 4) * 0.05, r: ((i >> 3) % 8) / 8 + 0.06 })), { color } = look(spots, eye, 1); return mean(spots.map((_, i) => color[i * 4 + 1])); };
      const beside = strip(BLOCK.dirt) / strip(BLOCK.snow_block); expect(beside, `${what}, beside earth ${beside.toFixed(3)}`).toBeLessThan(0.95); expect(beside, what).toBeGreaterThan(0.7);
    }, 60_000);

    it("lets single crystals of snow throw the sun, others for every eye, and none in the shade or on sand", () => {
      hour(0.25); paint((name) => plain(name, TILES[name].zero)); const eye: V3 = [112, BASE + 5, 112], snow = floor(BLOCK.snow_block, 24, 5), lit = (from: V3, open: number): number[] => { const { realSpark } = look(snow, from, open); return snow.map((_, i) => realSpark[i]); };
      const here = lit(eye, 1), there = lit([117, BASE + 5, 107], 1), on = here.map((v) => v > 0.01), share = mean(on.map(Number)), both = on.filter((v, i) => v && there[i] > 0.01).length; expect(share).toBeGreaterThan(0.0005); expect(share).toBeLessThan(0.06); expect(Math.max(...here)).toBeLessThan(0.81); expect(both).toBeLessThan(on.filter(Boolean).length / 2);
      expect(Math.max(...lit(eye, 0))).toBe(0); const sand = floor(BLOCK.sand, 24, 5), { realSpark } = look(sand, eye, 1); expect(sand.every((_, i) => realSpark[i] === 0)).toBe(true);
    }, 60_000);

    it("ripples red sand where it lies and not where it stands, and other sand nowhere", () => {
      paint((name, _, v) => { const [c, s] = plain(name, TILES[name].zero), k = name === "red_sand" ? 1 + 0.6 * Math.sin(v * Math.PI * 8) : 1; return [[c[0] * k, c[1] * k, c[2] * k, c[3]], s]; });
      const seen = (block: number, face: number): { spread: number; red: number } => { const spots = build(wall(block, 8, 3)).filter((o) => o.face === face).flatMap((o) => grid(o, 12)), { color } = look(spots, [112, BASE + 6, 117]), of = (c: number): number[] => spots.map((_, i) => color[i * 4 + c]); return { spread: spread(of(1)), red: mean(of(0)) / mean(of(2)) }; };
      const lies = seen(BLOCK.red_sand, 2), stands = seen(BLOCK.red_sand, 4), other = seen(BLOCK.sand, 2), what = JSON.stringify({ lies, stands, other });
      expect(lies.spread, what).toBeGreaterThan(0.15); expect(stands.spread, what).toBeLessThan(0.12); expect(other.spread, what).toBeLessThan(0.12); expect(stands.red, what).toBeGreaterThan(3); expect(other.red, what).toBeLessThan(2.4);
    }, 60_000);

    it("lets the stones of coarse dirt look out of the dust between them", () => {
      // Two pictures of one relief, one twice as dark as the other: the less of that is left, the more dust lies there.
      const of = (c: number): Paint => (name, u, v) => [[c, c, c, 0.5 + 0.45 * Math.cos(u * Math.PI * 16) * Math.cos(v * Math.PI * 16)], plain(name, 0)[1]], spots = floor(BLOCK.coarse_dirt, 6, 10), eye: V3 = [112, BASE + 7, 112], green = (c: number): number[] => { paint(of(c)); const { color } = look(spots, eye); return spots.map((_, i) => color[i * 4 + 1]); };
      const dark = green(0.06), pale = green(0.12), bare = spots.map((_, i) => (pale[i] - dark[i]) / 0.06), order = spots.map((_, i) => i).sort((a, b) => bare[a] - bare[b]), part = order.length >> 2, low = order.slice(0, part), top = order.slice(-part);
      expect(mean(low.map((i) => bare[i]))).toBeLessThan(0.5); expect(mean(top.map((i) => bare[i]))).toBeGreaterThan(0.7); expect(mean(low.map((i) => dark[i])) / mean(top.map((i) => dark[i]))).toBeGreaterThan(1.2);
    }, 60_000);

    it("spreads the dust of coarse dirt without pale spots that look like light between trees", () => {
      // Both are toned alike from place to place, and neither has any relief here. What is left is the dust alone.
      paint((name) => plain(name, TILES[name].zero)); const eye: V3 = [112, BASE + 7, 112], green = (block: number): number[] => { const spots = floor(block, 24, 4), { color } = look(spots, eye, 1); return spots.map((_, i) => color[i * 4 + 1]); }, earth = green(BLOCK.coarse_dirt), sand = green(BLOCK.sand), own = sort(earth.map((v, i) => v / sand[i])), wide = own[Math.floor(own.length * 0.95)] / own[Math.floor(own.length * 0.05)];
      expect(wide, `${wide.toFixed(3)}`).toBeLessThan(1.25); expect(wide, `${wide.toFixed(3)}`).toBeGreaterThan(1.02);
    }, 60_000);
  });

  it("shows the sawn end of a trunk that lies the right way up", () => {
    paint((name, _, v) => { const c = 0.5 * (1 - v) + 0.02; return [[c, c, c, 1], plain(name, 1)[1]]; });
    for (const [lies, faces] of [[1, [0, 1]], [2, [4, 5]]] as const) for (const face of faces) {
      const o = side(build([[110, BASE + 1, 110, makeState(BLOCK.oak_log, lies)]]), 110, BASE + 1, 110, face), eye: V3 = [110.5, BASE + 1.5, 110.5]; eye[face >> 1] += face & 1 ? -3 : 3;
      const { color } = look([{ side: o, s: 0.5, r: 0.9 }, { side: o, s: 0.5, r: 0.1 }], eye); expect(color[1], `side ${face} of a trunk along ${lies === 1 ? "x" : "z"}`).toBeGreaterThan(color[5] * 2);
    }
  }, 60_000);

  describe("by the light of a torch", () => {
    const EYE: V3 = [109.5, BASE + 1.5, 114];
    const burn = (...at: V3[]): void => keys.follow(at.map(([x, y, z]) => ({ ...lampAt(0, 0, 0, BLOCK.torch), x, y, z, foot: 0 })), { march: () => null }, { x: EYE[0], y: EYE[1], z: EYE[2] }, { x: 0, y: 0, z: -1 }, 1, true);
    const RIGHT: V3 = [112, BASE + 1.5, 111.9], LEFT: V3 = [107, BASE + 1.5, 111.9];
    /** Upright clefts, red in their left half and blue in the right one. */
    const clefts = (): void => paint((_, u) => { const p = Math.floor(u * PX) % 16, left = p >= 5 && p < 8, right = p >= 8 && p < 11; return [[left ? 0.4 : 0.1, 0.1, right ? 0.4 : 0.1, left || right ? 0.1 : 0.95], [0.5, 0.5, 0.7, 1]]; });
    const halves = (got: Record<string, Float32Array>, n: number): { left: number; right: number } => { const of = (is: (r: number, b: number) => boolean): number => mean(Array.from({ length: n }, (_, i) => i).filter((i) => is(got.color[i * 4], got.color[i * 4 + 2])).map((i) => got.realKeyRelief[i])); return { left: of((r, b) => r > b * 2), right: of((r, b) => b > r * 2) }; };

    it("lies in its own shade on the side of the torch, and the shade goes over with it", () => {
      hour(0.75); clefts(); const spots = grid(side(build(wall(BLOCK.stone)), 109, BASE + 1, 110, 4), 48); burn(RIGHT); const right = halves(look(spots, EYE, 0, dug), spots.length); burn(LEFT); const got = look(spots, EYE, 0, dug), left = halves(got, spots.length), what = JSON.stringify({ right, left });
      expect(right.right, what).toBeLessThan(right.left - 0.2); expect(left.left, what).toBeLessThan(left.right - 0.2); for (let i = 0; i < spots.length; i++) { expect(got.realKeyLamp[i]).toBe(0); expect(got.realRelief[i]).toBe(1); }
    }, 60_000);
    it("is in the light of the sun what it was, to the last bit, and near a torch at noon as well", () => {
      clefts(); const spots = grid(side(build(wall(BLOCK.stone)), 109, BASE + 2, 110, 2), 32), above: V3 = [109.5, BASE + 6, 110.6];
      for (const phase of [0.25, 0.08]) { hour(phase); const was = look(spots, above, 1).realRelief; burn(); const now = look(spots, above, 1, dug); expect(now.realRelief.subarray(0, spots.length)).toEqual(was.subarray(0, spots.length)); expect(now.realKeyLamp.subarray(0, spots.length).every((v) => v === -1)).toBe(true); if (phase < 0.2) expect(Math.min(...was.subarray(0, spots.length))).toBeLessThan(0.8); }
      hour(0.25); const was = look(spots, above, 1).realRelief; burn([111, BASE + 4.5, 110.5]); const now = look(spots, above, 1, dug); spots.forEach((_, i) => { expect(now.realRelief[i]).toBeCloseTo(was[i], 5); expect(now.realKeyLamp[i]).toBe(-1); });
    }, 60_000);
    it("shades the hollow under the pick from the rim that is toward the torch, and nothing around it", () => {
      hour(0.75); paint((name) => plain(name, 1)); const o = side(build(wall(BLOCK.stone)), 109, BASE + 1, 110, 4), spots = grid(o, 64), strike = strikeAt(nodes), at: V3 = [o.x, o.y, o.z]; nodes.dig.value.set(...at, 1);
      strike.tell({ dt: 0, firstPerson: true, actors: [], target: { x: o.x, y: o.y, z: o.z, face: 4, dig: 1, point: { x: o.x + 0.5, y: o.y + 0.5, z: o.z + 1 } } } as unknown as FrameView, camera, null);
      try {
        const half = (got: Record<string, Float32Array>, of: number): number => mean(spots.map((p, i) => ({ p, v: got.realKeyRelief[i] })).filter(({ p }) => { const x = (p.s - 0.5) * of, y = p.r - 0.5; return x > 0.03 && Math.hypot(x, y) < 0.2; }).map(({ v }) => v));
        burn(RIGHT); const right = look(spots, EYE, 0, dug); burn(LEFT); const left = look(spots, EYE, 0, dug), what = [half(right, 1), half(right, -1), half(left, 1), half(left, -1)].map((v) => v.toFixed(2)).join(" ");
        expect(half(right, 1), what).toBeLessThan(half(right, -1) - 0.15); expect(half(left, -1), what).toBeLessThan(half(left, 1) - 0.15);
        spots.forEach((p, i) => { if (Math.hypot(p.s - 0.5, p.r - 0.5) > 0.3) { expect(right.realKeyRelief[i]).toBe(1); expect(left.realKeyRelief[i]).toBe(1); } expect(right.realRelief[i]).toBe(1); });
        // Early on the hollow is shallow and lies in the light nearly to its rim, also at the foot of every step and beside every crack in it, dark as they are.
        strike.tell({ dt: 0, firstPerson: true, actors: [], target: { x: o.x, y: o.y, z: o.z, face: 4, dig: 0.05, point: { x: o.x + 0.5, y: o.y + 0.5, z: o.z + 1 } } } as unknown as FrameView, camera, null); nodes.dig.value.set(...at, 0.05);
        burn([o.x + 0.5 + 1.5, o.y + 0.5, o.z + 1 + 1.5]); const early = look(spots, EYE, 0, dug), floor = spots.map((p, i) => ({ r: Math.hypot(p.s - 0.5, p.r - 0.5), v: early.realKeyRelief[i], open: early.realOpen[i] })).filter(({ r }) => r < 0.03);
        expect(floor.length).toBeGreaterThan(8); expect(Math.min(...floor.map((f) => f.open))).toBeLessThan(0.85); expect(Math.min(...floor.map((f) => f.v)), floor.map((f) => f.v.toFixed(2)).join(" ")).toBeGreaterThan(0.8);
        // The sun is asked nothing new there.
        hour(0.25); burn(); const day = look(spots, EYE, 1, dug); spots.forEach((_, i) => { expect(day.realRelief[i]).toBe(1); });
      } finally { nodes.dig.value.set(0, 0, 0, 0); strike.tell({ dt: 0, firstPerson: true, actors: [], target: null } as unknown as FrameView, camera, null); }
    }, 60_000);
  });

  describe("ore", () => {
    const ORES = ["coal_ore", "copper_ore", "iron_ore", "umbrite_ore", "gold_ore", "diamond_ore"] as const, EYE: V3 = [108, BASE + 2, 116];
    /** On black rock that is level, all that can be seen is the ore itself. */
    const black = (): void => paint((name) => [[0, 0, 0, name.startsWith("ore_") ? 0 : 1], [0.5, 0.5, 0.8, 1]]);
    const shows = (color: Float32Array, i: number): boolean => color[i * 4] * 0.2126 + color[i * 4 + 1] * 0.7152 + color[i * 4 + 2] * 0.0722 > 0.006;

    it.each(ORES)("covers a fair part of every side it is in, on walls and on floors: %s", (key) => {
      black(); const blocks: (readonly [number, number, number, number])[] = [], ore: V3[] = [];
      for (let x = 100; x < 116; x++) for (let k = 0; k < 4; k++) for (const p of [[x, BASE + k, 110], [x, BASE, 111 + k]] as V3[]) { const own = k === (x % 2 ? 1 : 3); blocks.push([...p, own ? BLOCK[key] : BLOCK.stone]); if (own) ore.push(p); }
      const all = build(blocks);
      for (const [face, name] of [[4, "wall"], [2, "floor"]] as const) {
        const parts = ore.filter((p) => (face === 4) === (p[2] === 110)).map((p) => { const spots = grid(side(all, ...p, face), 20), { color } = look(spots, EYE); return mean(spots.map((_, i) => +shows(color, i))); }), what = `${name}: ${parts.map((v) => v.toFixed(2)).join(" ")}`;
        expect(parts.length, what).toBe(16); expect(mean(parts), what).toBeGreaterThan(0.1); expect(mean(parts), what).toBeLessThan(0.4); expect(Math.min(...parts), what).toBeGreaterThan(0.02);
      }
    }, 60_000);

    it.each(ORES)("goes on round the edge of its block: %s", (key) => {
      black(); const spots: [Spot[], Spot[]] = [[], []], all = build(Array.from({ length: 6 }, (_, i) => [100 + i * 3, BASE + 1 + (i % 2), 110, BLOCK[key]] as const));
      for (let i = 0; i < 6; i++) for (let k = 0; k < 80; k++) [0, 4].forEach((face, n) => spots[n].push({ side: side(all, 100 + i * 3, BASE + 1 + (i % 2), 110, face), s: 0.9995, r: (k + 0.5) / 80 }));
      const eye: V3 = [112, BASE + 2, 116], [a, b] = spots.map((list) => look(list, eye).color), on = spots[0].map((_, i) => +shows(a, i)), same = mean(on.map((v, i) => +(v === +shows(b, i))));
      expect(mean(on)).toBeGreaterThan(0.05); expect(mean(on)).toBeLessThan(0.7); expect(same).toBeGreaterThan(0.96);
    }, 60_000);

    it("shines only where the art bible says so, and as much by day as in the dark", () => {
      black(); const most: Record<string, number> = {}, metal: Record<string, number> = {};
      for (const key of ORES) {
        const all = build(wall(BLOCK[key])), spots = all.filter((o) => o.face === 4).flatMap((o) => grid(o, 16)), eye: V3 = [109.5, BASE + 1.5, 114], dark = look(spots, eye), day = look(spots, eye, 1);
        expect(spots.length).toBe(9 * 256); expect(day.realGlow.subarray(0, spots.length * 3)).toEqual(dark.realGlow.subarray(0, spots.length * 3)); most[key] = dark.realGlow.subarray(0, spots.length * 3).reduce((m, v) => Math.max(m, v), 0); metal[key] = dark.realMetal.subarray(0, spots.length).reduce((m, v) => Math.max(m, v), 0);
      }
      for (const key of ["coal_ore", "copper_ore", "iron_ore", "gold_ore"]) expect(most[key], key).toBe(0);
      expect(most.umbrite_ore).toBeGreaterThan(0.1); expect(most.umbrite_ore).toBeLessThan(1); expect(most.diamond_ore).toBeGreaterThan(0); expect(most.diamond_ore).toBeLessThan(0.05);
      for (const key of ORES) if (key === "gold_ore" || key === "copper_ore") expect(metal[key], key).toBeGreaterThan(0.6); else expect(metal[key], key).toBe(0);
    }, 60_000);
  });
});
