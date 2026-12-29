/**
 * Wet ground at a shore (`wet.ts`), through the very pixel stage that draws it and under the light of the style, with the blocks of the volume that knows where water is,
 * and once more without them, as WebGL 2 has it. A beach falls into a lake in steps. Behind it stands a bank, and a dry pit reaches below the level of the lake.
 */
import { lights } from "three/tsl";
import * as THREE from "three/webgpu";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { BLOCK } from "../../src/content/blocks";
import { HEIGHT, SEA, makeState, type FrameView, type WorldView } from "../../src/contract";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { MatterTable } from "../../src/render/styles/real/ground/maps";
import { shadeGround } from "../../src/render/styles/real/ground/shade";
import { groundUniforms, sheetVertex } from "../../src/render/styles/real/ground/sheets";
import { RealLight, registerLight } from "../../src/render/styles/real/light";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { Stuff, TILES, type TileName } from "../../src/render/styles/real/stuff";
import { useCell } from "../../src/render/styles/real/surface";
import { float, uniform, vec4, type N } from "../../src/render/styles/real/tsl";
import { agreed, drinks } from "../../src/render/styles/real/wet";
import { sunDirection } from "../../src/sim/clock";
import { World } from "../../src/world";
import { CELLS, Chunk, topsOf } from "../../src/world/chunks";
import { GROUND_WORDS } from "../../src/world/skin";
import { Rig } from "./light-rig";
import { skyOn } from "./real-sky";
import { shaderText } from "./shader-text";
import { readUnset } from "./shader-unset";
import { Stages, type Numbers } from "./stage-run";

/* eslint-disable @typescript-eslint/no-explicit-any */
vi.stubGlobal("document", { baseURI: "http://localhost/" });
// Once a material has been written for WebGL 2, three asks its pictures whether they are one of these.
vi.stubGlobal("ImageBitmap", class {});
type V3 = [number, number, number];
interface Side { x: number; y: number; z: number; face: number; words: Uint32Array }
interface Spot { side: Side; s: number; r: number }
/** What becomes of a place: its colour as the ground has it and as the light has it, and how dull it is for lamps and for what it mirrors. */
interface Seen { dry: number[]; wet: number[]; rough: number; gloss: number }

const PX = 16, NAMES = Object.keys(TILES) as TileName[], LAYERS = Math.max(...NAMES.map((n) => TILES[n].layer)) + 1;
const mean = (a: readonly number[]): number => a.reduce((s, v) => s + v, 0) / a.length;

/** Blocks up to and with this height. The lake lies over all that ends below its surface, but for the pit. */
const WATER = 107, STEEP = 104, BANK = 118, PIT: V3 = [114, 0, 118];
const inPit = (x: number, z: number): boolean => x >= PIT[0] && x < PIT[0] + 3 && z >= PIT[2] && z < PIT[2] + 3;
const top = (x: number, z: number): number => (x === 105 && z === 112 ? 43 : inPit(x, z) ? 36 : x >= BANK ? 41 : x > WATER ? 39 : x >= STEEP ? 38 : 33);
const blockAt = (block: number) => (x: number, y: number, z: number): number => (y < 0 || y >= HEIGHT ? 0 : y <= top(x, z) ? makeState(block) : y < SEA && x <= WATER ? makeState(BLOCK.water) : 0);

function sheet(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(); for (const [name, size] of [["position", 3], ["even", 2], ["slide", 4]] as const) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(size), size));
  for (const name of ["skinA", "skinB", "skinC"]) g.setAttribute(name, new THREE.BufferAttribute(new Uint32Array(4), 4)); return g;
}
/** Every open side of the ground when all of the land is made of one block. */
function sidesOf(block: number): Side[] {
  const world = new World(7), at = blockAt(block), out: Side[] = [];
  for (let cz = 5; cz <= 8; cz++) for (let cx = 5; cx <= 8; cx++) { const blocks = new Uint16Array(CELLS); for (let y = 0; y < 60; y++) for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) blocks[(y << 8) | (z << 4) | x] = at(cx * 16 + x, y, cz * 16 + z); world.store.add(new Chunk(cx, cz, blocks, new Uint16Array(CELLS).fill(0xf000), topsOf(blocks))); }
  const g = world.meshRegion(3, 3).skin.ground as Uint32Array; for (let i = 0; i < g.length; i += GROUND_WORDS) out.push({ x: 96 + (g[i] & 31), y: (g[i] >>> 10) & 255, z: 96 + ((g[i] >>> 5) & 31), face: (g[i] >>> 18) & 7, words: g.slice(i, i + GROUND_WORDS) });
  return out;
}
const placeOf = ({ side: { x, y, z, face }, s, r }: Spot): V3 => { const p: V3 = [x, y, z], axis = face >> 1; p[axis === 0 ? 2 : 0] += s; p[axis === 1 ? 2 : 1] += r; if (!(face & 1)) p[axis] += 1; return p; };

const noise = buildNoiseTexture(), nodes = new FrameUniforms().nodes, camera = new THREE.PerspectiveCamera(), hush = uniform(0) as any;
let rig: Rig, ground: Stages, plain: Stages;

/** The material of the ground close by, lit by the light of the style. `bounce`: what knows the water, or null where nothing is followed through the world. */
function lit(stuff: Stuff, table: THREE.Texture, bounce: unknown, extra: readonly string[] = []): Stages {
  const sky = Object.assign(skyOn(noise), { cloudShade: () => float(1) }), m = new THREE.MeshStandardNodeMaterial(), u = groundUniforms(), v = sheetVertex("near", u); u.form.value = 0; m.fog = false; m.positionNode = v.local; m.vertexNode = v.clip;
  sky.update({ dayPhase: 0.25, sunDir: sunDirection(0.25), dt: 1, hush: 0, camera: { x: 0, y: 0, z: 0 } } as unknown as FrameView);
  m.colorNode = shadeGround({ maps: stuff, table, noise, sky, nodes, ground: u, reach: uniform(22), blades: uniform(new THREE.Vector2(10, 20)) }, v.pixel, true, 0); useCell(m, nodes, true, undefined, true);
  const light = new RealLight({ sky, openness: float(1), shadows: { visible: () => float(1) } as never, bounce: bounce as never, frame: float(1), pulse: nodes.pulse, hush, time: nodes.time });
  let node!: new (light: THREE.Light) => unknown; registerLight({ library: { getLightNodeClass: () => null, addLight: (n: typeof node) => { node = n; } } } as never); (m as any).lightsNode = lights([new node(light)] as never);
  const st = new Stages(m, sheet(), camera, ["DiffuseContribution", "Roughness", "realRough", ...extra]); (st.pixel as any).cpu.stores = (rig.cpu as any).stores; return st;
}
/** What the ground looks like at these places. `sky`: how much of it they see. */
function look(spots: readonly Spot[], of: Stages, sky = 1, eye: V3 = [112.5, 42.6, 112.5], at: (p: V3) => V3 = (p) => p): Seen[] {
  camera.position.set(...eye); camera.updateMatrixWorld(true); const n = spots.length, given: Record<string, Numbers> = Object.fromEntries(["Place", "Out", "Flat", "Cell", "Light"].map((k) => [`v_groundnear${k}`, new Float32Array(n * 4)])); given.v_groundnearWords = new Uint32Array(n * 4);
  given.v_positionWorld = new Float32Array(n * 3); given.v_positionViewDirection = new Float32Array(n * 3); given.v_normalViewGeometry = new Float32Array(n * 3);
  spots.forEach((spot, i) => {
    const { side: o, s, r } = spot, p = at(placeOf(spot)), way = [0, 0, 0]; way[o.face >> 1] = o.face & 1 ? -1 : 1; const w = o.words, set = (name: string, a: readonly number[]): void => given[name].set(a, i * a.length);
    set("v_groundnearPlace", [...p, 0]); set("v_groundnearOut", [...way, 0]); set("v_groundnearFlat", [...p, s]); set("v_groundnearCell", [o.x, o.y, o.z, r]); set("v_groundnearLight", [sky, 0, 0, 0]); set("v_groundnearWords", [w[1], w[6], w[7], (w[0] & 0x7fffff) | (((w[4] >>> [11, 9, 19, 19, 19, 1][o.face]) & 1) << 23)]);
    set("v_positionWorld", p); set("v_positionViewDirection", [eye[0] - p[0], eye[1] - p[1], eye[2] - p[2]]); set("v_normalViewGeometry", way);
  });
  const { pixel } = of, r = pixel.run(Object.fromEntries(pixel.inputs.map(({ name, size, whole }) => [name, given[name] ?? new (whole ? Uint32Array : Float32Array)(n * size)])), n);
  return spots.map((_, i) => ({ dry: [...r.color.subarray(i * 4, i * 4 + 3)], wet: [...r.DiffuseContribution.subarray(i * 3, i * 3 + 3)], rough: r.Roughness[i], gloss: r.realRough[i] }));
}
const average = (all: readonly Seen[]): Seen => ({ dry: [0, 1, 2].map((c) => mean(all.map((s) => s.dry[c]))), wet: [0, 1, 2].map((c) => mean(all.map((s) => s.wet[c]))), rough: mean(all.map((s) => s.rough)), gloss: mean(all.map((s) => s.gloss)) });

describe("wet ground at a shore", () => {
  const sides: Record<string, Side[]> = {}, of = (block: string): Side[] => (sides[block] ??= sidesOf(BLOCK[block]));
  const side = (block: string, x: number, y: number, z: number, face: number): Side => { const s = of(block).find((o) => o.x === x && o.y === y && o.z === z && o.face === face); if (!s) throw new Error(`No side ${face} at ${x},${y},${z} of ${of(block).length}: ${of(block).filter((o) => o.x === x && o.z === z).map((o) => `${o.y}/${o.face}`).join(" ")}`); return s; };
  /** A row of places along a shore that runs up and down the z axis. */
  const along = (block: string, x: number, y: number, face: number, s: number, r: number | null, z0 = 100, n = 10): Spot[] => Array.from({ length: n * 6 }, (_, i) => { const z = z0 + Math.floor(i / 6), t = ((i % 6) + 0.5) / 6; return { side: side(block, x, y, z, face), s: face >> 1 === 0 ? t : s, r: r ?? t }; });

  beforeAll(async () => {
    const at = blockAt(BLOCK.stone); rig = new Rig({ view: { get: at, light: () => 0xf000, isLoaded: () => true, top: () => 100 } as unknown as WorldView }, [112.5, 42.6, 112.5]).run(24); expect(rig.volume.occupancy.settled).toBe(true); rig.volume.share.value = 1;
    const picture = (put: (name: TileName) => readonly number[]): THREE.DataArrayTexture => { const a = new Float32Array(PX * PX * LAYERS * 4); for (const name of NAMES) for (let i = 0; i < PX * PX; i++) a.set(put(name), (TILES[name].layer * PX * PX + i) * 4); const t = new THREE.DataArrayTexture(a, PX, PX, LAYERS); t.format = THREE.RGBAFormat; t.type = THREE.FloatType; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; };
    // As if every photo had arrived, each of one tone.
    const stuff = new Stuff({} as THREE.WebGPURenderer, { size: 512, blocks: "bc7" }); stuff.colour.value = picture((n) => [...TILES[n].mean, TILES[n].zero]); stuff.surface.value = picture((n) => [0.5, 0.5, TILES[n].rough, 1]); stuff.texels.value = PX * PX; for (const n of (stuff as any).numbers as THREE.Vector4[]) n.w = 1;
    vi.spyOn(stuff, "when").mockResolvedValue(true); const table = new MatterTable(stuff); await new Promise((done) => setTimeout(done));
    const { volume } = rig, bounce = { lampsApart: false, share: volume.share, rooted: () => float(1), shore: (w: N, u: N) => volume.shore(w, u), amid: (w: N) => w, spot: (w: N) => w, gather: () => vec4(12, 13, 15, 1), shine: () => vec4(4, 4.3, 5, 1), unlit: () => float(0) };
    ground = lit(stuff, table.texture, bounce); plain = lit(stuff, table.texture, null);
  }, 120_000);

  /** What is left of each channel of the dry colour. */
  const left = (s: Seen): number[] => s.wet.map((v, c) => v / s.dry[c]), red = (spots: readonly Spot[], of: Stages): number[] => look(spots, of).map((s) => left(s)[0]);
  /** The side of the beach that stands in the lake, at the surface; and a wall from the deep up into the air, a place every two centimetres. */
  const line = (block: string): Spot[] => along(block, 108, 39, 1, 0, 0.87);
  const rise = (block: string): Spot[] => [...Array.from({ length: 250 }, (_, i) => ({ side: side(block, 104, 34 + Math.floor(i / 50), 110, 1), s: 0.4, r: ((i % 50) + 0.5) / 50 })), ...Array.from({ length: 100 }, (_, i) => ({ side: side(block, 105, 39 + Math.floor(i / 50), 112, 1), s: 0.4, r: ((i % 50) + 0.5) / 50 }))];

  it("lays the dark of water on once: pale matter stays bright and deepens in colour, dark matter turns dark, and what has no pores stays as it is", () => {
    // When the ground and the light each laid it on, 0.47 times 0.5 of the red was left of all of them alike.
    for (const [block, low, high] of [["sand", 0.62, 0.7], ["limestone", 0.62, 0.7], ["stone", 0.55, 0.63], ["dirt", 0.53, 0.61], ["dark_stone", 0.53, 0.58], ["snow_block", 0.8, 0.92], ["mud", 0.75, 0.9], ["obsidian", 0.999, 1.001]] as const) for (const of of [ground, plain]) {
      const all = look(line(block), of), [r, g, b] = [0, 1, 2].map((c) => mean(all.map((s) => left(s)[c]))), what = `${block}: ${[r, g, b].map((v) => v.toFixed(3)).join(" ")}`; expect(r, what).toBeGreaterThan(low); expect(r, what).toBeLessThan(high);
      if (block === "sand") { expect(g, what).toBeLessThan(r); expect(b, what).toBeLessThan(g); }
      // Nowhere is anything darker than matter can get whose pores are full.
      for (const s of all) left(s).forEach((v, c) => expect(v, what).toBeGreaterThan(0.53 / (1 - 0.47 * s.dry[c]) - 0.002));
    }
  }, 60_000);

  it("lets water run off turf, and changes nothing by a leap where turf thins out", () => {
    const spots = along("grass_block", 108, 39, 2, 0.05, null), a = red(spots, ground), b = red(spots, plain); expect(mean(a)).toBeGreaterThan(0.9); a.forEach((v, i) => { expect(v).toBeLessThan(1 + 1e-5); expect(Math.abs(v - b[i])).toBeLessThan(0.03); });
    const metres = Array.from({ length: 45 }, (_, i) => i * 0.005), said = rig.ask((p) => vec4(drinks(p.x, p.y), 0, 0, 0)), thin = said(...metres.map((t) => ({ p: [0, t, 0] as const, n: [0, 1, 0] as const }))).map((v) => v[0]), metal = said(...metres.map((t) => ({ p: [t * 3, 0, 0] as const, n: [0, 1, 0] as const }))).map((v) => v[0]);
    for (const all of [thin, metal]) { expect(all[0]).toBe(1); expect(all[44]).toBe(0); for (let i = 1; i < 45; i++) expect(Math.abs(all[i] - all[i - 1])).toBeLessThan(0.04); }
  }, 60_000);

  it("leaves dry what no water touches, however low it lies", () => {
    for (const block of ["sand", "dirt"]) for (const of of [ground, plain]) for (const v of red([...along(block, 114, 36, 2, 0.5, null, 118, 3), ...along(block, 113, 37, 0, 0, null, 118, 3), ...along(block, 113, 38, 0, 0, null, 118, 3), ...along(block, 112, 39, 2, 0.5, null), ...along(block, 118, 40, 1, 0, 0.1)], of)) expect(v).toBeCloseTo(1, 5);
    for (const v of red(along("sand", 113, 39, 0, 0, null, 118, 3), ground)) expect(v).toBeCloseTo(1, 5);
  }, 60_000);

  it("gives a bed one tone at every depth, without a film, and leaves it to the water above where nobody knows of a lake", () => {
    for (const block of ["sand", "dark_stone"]) {
      const [shallow, deep] = [along(block, 106, 38, 2, 0.5, null), along(block, 100, 33, 2, 0.5, null)].map((s) => average(look(s, ground))), dry = average(look(along(block, 112, 39, 2, 0.5, null), ground)), what = `${block}: ${left(shallow)[0].toFixed(3)} ${left(deep)[0].toFixed(3)}`;
      expect(Math.abs(left(shallow)[0] - left(deep)[0]), what).toBeLessThan(0.02); expect(left(deep)[0], what).toBeGreaterThan(0.74); expect(left(deep)[0], what).toBeLessThan(0.86); expect(shallow.rough, what).toBeCloseTo(dry.rough, 1);
      for (const v of red(along(block, 106, 38, 2, 0.5, null), plain)) expect(v, what).toBeCloseTo(1, 5);
    }
  }, 60_000);

  it("changes with height without a jump, from the deep to the dry", () => {
    for (const block of ["sand", "dark_stone"]) for (const of of [ground, plain]) { const all = red(rise(block), of), what = `${block}: ${all.slice(-70).map((v) => v.toFixed(2)).join(" ")}`; for (let i = 1; i < all.length; i++) if (i !== 250) expect(Math.abs(all[i] - all[i - 1]), what).toBeLessThan(0.07); expect(Math.min(...all), what).toBeLessThan(0.7); expect(all[all.length - 1], what).toBeCloseTo(1, 5); }
  }, 60_000);

  it("tells the shore of the sea by the side alone as the blocks around the eye have it", () => {
    const beach = [0.02, 0.1, 0.18, 0.26, 0.34, 0.5, 0.8].flatMap((s) => along("sand", 108, 39, 2, s, null)), wall = [0.02, 0.1, 0.2, 0.3, 0.5].flatMap((r) => Array.from({ length: 6 }, (_, i) => ({ side: side("sand", 105, 40, 112, 1), s: (i + 0.5) / 6, r })));
    const spots = [...beach, ...wall], a = red(spots, ground), b = red(spots, plain); spots.forEach((s, i) => expect(Math.abs(a[i] - b[i]), placeOf(s).map((v) => v.toFixed(2)).join(" ")).toBeLessThan(0.03)); expect(Math.min(...a)).toBeLessThan(0.75);
  }, 60_000);

  it("makes nothing duller, and lays one film where the damp of the Hush and a lake meet", () => {
    const flat = (r: number): number => r * 0.42 + 0.05;
    try {
      for (const damp of [0, 1]) { hush.value = damp; for (const block of ["sand", "dark_stone", "mud", "obsidian"]) for (const of of [ground, plain]) {
        const dry = TILES[block as TileName].rough, all = look([...line(block), ...along(block, 108, 39, 2, 0.03, null), ...along(block, 106, 38, 2, 0.5, null)], of), told = `${block}, Hush ${damp}`; hush.value = 0; const bare = look([...line(block), ...along(block, 112, 39, 2, 0.5, null)], of, 0.15); hush.value = damp;
        const most = Math.max(...bare.map((s) => s.rough)); for (const s of all) { expect(s.rough, told).toBeLessThan(Math.max(most, dry) + 1e-3); expect(s.gloss, told).toBeLessThan(Math.max(most, dry) + 1e-3); /* The streaks that rain has left on a wall are a fifth smoother than the rock beside them, dry or wet. */ expect(s.rough, told).toBeGreaterThan(Math.min(dry, flat(dry * 0.8)) - 0.01); }
      } }
      // Away from the lake the Hush is what it was: level sand under the open sky.
      hush.value = 1; const r = TILES.sand.rough, t = Math.min(1, Math.max(0, (0.96 - r) / 0.18)), w = t * t * (3 - 2 * t) * 0.75 + 0.25; for (const s of look(along("sand", 112, 39, 2, 0.5, null), ground)) { expect(s.gloss).toBeCloseTo(r + (flat(r) - r) * w, 2); expect(left(s)[0]).toBeCloseTo(1, 5); }
    } finally { hush.value = 0; }
  }, 60_000);

  it("is told and heard in both kinds of graphics, with nothing left unset", () => {
    for (const [m, webgl] of [[ground.mesh.material, false], [plain.mesh.material, true]] as const) { const { fragment } = shaderText(m as THREE.Material, webgl, sheet()), what = webgl ? "WebGL 2" : "WebGPU"; expect(fragment.match(/realShored\.[xyzw]/g)?.length ?? 0, what).toBeGreaterThan(2); expect(readUnset(fragment), what).not.toContain("realShored"); expect(fragment, what).not.toMatch(/undefined|NaN/); }
  }, 60_000);

  it("goes over from the blocks around the eye to the side alone without a line, and never adds the two up", () => {
    const cases = [0, 0.3, 0.7, 1].flatMap((alone) => [0, 0.5, 1].flatMap((asked) => [10, 41, 47, 53, 60].flatMap((far) => [0, 0.5, 1].map((share) => ({ alone, asked, far, share }))))), said = rig.ask((p) => vec4(agreed(p.x, p.y, p.z, p.w), 0, 0, 0))(...cases.map(({ alone, asked, far, share }) => ({ p: [alone, asked, far] as const, n: [0, 1, 0] as const, w: share })));
    cases.forEach((c, i) => { const v = said[i][0], what = JSON.stringify(c); expect(v, what).toBeLessThan(Math.max(c.alone, c.asked) + 1e-5); expect(v, what).toBeGreaterThan(c.asked - 1e-5); if (c.far < 40 && c.share === 1) expect(v, what).toBeCloseTo(c.asked, 5); if (c.asked === 0 && (c.far > 54 || !c.share)) expect(v, what).toBeCloseTo(c.alone, 5); });
    // The same in the picture: a shore that runs away from the eye, from 32 metres to 59.
    const eye: V3 = [112.5, 42.6, 159.5]; rig.eye.set(...eye); rig.run(24); const spots = Array.from({ length: 112 }, (_, i): Spot => ({ side: side("sand", 108, 39, 100 + Math.floor(i / 4), 2), s: 0.04, r: ((i % 4) + 0.5) / 4 })), of = (st: Stages): number[] => look(spots, st, 1, eye).map((s) => left(s)[0]), a = of(ground), b = of(plain);
    a.forEach((v, i) => expect(Math.abs(v - b[i]), `${placeOf(spots[i])[2]}`).toBeLessThan(0.04)); expect(Math.min(...a)).toBeLessThan(0.75);
  }, 60_000);
});
