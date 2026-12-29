/**
 * Natural blocks put into the air and asked about through the very pixel stage that draws them close by, worn edges and all. Every picture is level and of one even colour, so whatever
 * light and dark comes out was put there by the shader and not by a photo.
 */
import * as THREE from "three/webgpu";
import { vi } from "vitest";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { MatterTable } from "../../src/render/styles/real/ground/maps";
import { shadeGround } from "../../src/render/styles/real/ground/shade";
import { shapeAt } from "../../src/render/styles/real/ground/shape";
import { groundUniforms, sheetVertex } from "../../src/render/styles/real/ground/sheets";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { Stuff, TILES, type TileName } from "../../src/render/styles/real/stuff";
import { uniform } from "../../src/render/styles/real/tsl";
import { World } from "../../src/world";
import { GROUND_WORDS } from "../../src/world/skin";
import { skyOn } from "./real-sky";
import { Stages, type Numbers } from "./stage-run";

/* eslint-disable @typescript-eslint/no-explicit-any */
export type V3 = [number, number, number];
/** An open side of a block, as the world hands it out. */
export interface Side { x: number; y: number; z: number; face: number; from: number; skin: Uint32Array }
export interface Spot { side: Side; s: number; r: number }
export interface Seen { spot: Spot; place: V3; color: V3; normal: V3; face: V3; open: number; relief: number }

const PX = 4, NAMES = Object.keys(TILES) as TileName[], LAYERS = Math.max(...NAMES.map((n) => TILES[n].layer)) + 1;
export const BASE = 108, noise = buildNoiseTexture();
export const mean = (a: readonly number[]): number => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
export const dot = (a: readonly number[], b: readonly number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** How alike two rows of numbers rise and fall, -1 to 1. */
export const alike = (a: readonly number[], b: readonly number[]): number => { const p = mean(a), q = mean(b); return mean(a.map((v, i) => (v - p) * (b[i] - q))) / Math.max(1e-9, Math.sqrt(mean(a.map((v) => (v - p) ** 2)) * mean(b.map((v) => (v - q) ** 2)))); };

export async function blockRig() {
  const world = new World(7), camera = new THREE.PerspectiveCamera(), sky = skyOn(noise), placed: V3[] = []; world.load(112, 112, 1);
  const picture = (of: (name: TileName) => readonly number[]): THREE.DataArrayTexture => {
    const data = new Float32Array(PX * PX * LAYERS * 4); for (const name of NAMES) for (let i = 0; i < PX * PX; i++) data.set(of(name), (TILES[name].layer * PX * PX + i) * 4);
    const t = new THREE.DataArrayTexture(data, PX, PX, LAYERS); t.format = THREE.RGBAFormat; t.type = THREE.FloatType; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
  };
  // As if every photo had arrived.
  const stuff = new Stuff({} as THREE.WebGPURenderer, { size: 512, blocks: "bc7" }); stuff.colour.value = picture((n) => [...TILES[n].mean, TILES[n].zero]); stuff.surface.value = picture((n) => [0.5, 0.5, TILES[n].rough, 1]); stuff.texels.value = PX * PX; for (const n of (stuff as any).numbers as THREE.Vector4[]) n.w = 1;
  vi.spyOn(stuff, "when").mockResolvedValue(true); const table = new MatterTable(stuff), nodes = new FrameUniforms().nodes; await new Promise((done) => setTimeout(done));

  const sheet = (): THREE.BufferGeometry => {
    const g = new THREE.BufferGeometry(); for (const [name, size] of [["position", 3], ["even", 2], ["slide", 4]] as const) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(size), size));
    for (const name of ["skinA", "skinB", "skinC"]) g.setAttribute(name, new THREE.BufferAttribute(new Uint32Array(4), 4)); return g;
  };
  /** The material as `ground/index.ts` makes it, without the walk through its relief: that would find nothing in level pictures. */
  const stages = (): Stages => {
    const m = new THREE.NodeMaterial(), u = groundUniforms(), v = sheetVertex("near", u); u.form.value = 0; m.fog = false; m.positionNode = v.local; m.vertexNode = v.clip;
    m.colorNode = shadeGround({ maps: stuff, table: table.texture, noise, sky, nodes, ground: u, reach: uniform(22), blades: uniform(new THREE.Vector2(10, 20)) }, v.pixel, true, 0);
    return new Stages(m, sheet(), camera, ["realNormal", "realFace", "realOpen", "realRelief"]);
  };
  /** Takes away what stood there, puts these blocks into the air and gives their open sides. */
  const build = (blocks: readonly (readonly [x: number, y: number, z: number, state: number])[]): Side[] => {
    for (const [x, y, z] of placed.splice(0)) world.setBlock(x, y, z, 0);
    // A name that no block has gives undefined, and then a test would look at nothing at all.
    for (const [x, y, z, state] of blocks) { if (!(state > 0)) throw new Error(`No such block at ${x},${y},${z}`); world.setBlock(x, y, z, state); placed.push([x, y, z]); }
    const skin = world.meshRegion(3, 3).skin.ground as Uint32Array, out: Side[] = [];
    for (let i = 0; i < skin.length; i += GROUND_WORDS) { const w = skin[i], y = (w >>> 10) & 255; if (y >= BASE) out.push({ x: 96 + (w & 31), y, z: 96 + ((w >>> 5) & 31), face: (w >>> 18) & 7, from: i, skin }); }
    return out;
  };
  const side = (all: readonly Side[], x: number, y: number, z: number, face: number): Side => { const s = all.find((o) => o.x === x && o.y === y && o.z === z && o.face === face); if (!s) throw new Error(`No side ${face} at ${x},${y},${z}`); return s; };
  const lerp4 = (c: readonly number[], s: number, r: number): number => (c[0] * (1 - s) + c[1] * s) * (1 - r) + (c[3] * (1 - s) + c[2] * s) * r;
  /** What the shader makes of these places under a bright sky, with the light from `sun`. */
  const ask = (of: Stages, spots: readonly Spot[], sun: V3 = [0, 1, 0]): Seen[] => {
    const n = spots.length, given: Record<string, Numbers> = Object.fromEntries(["Place", "Out", "Flat", "Cell", "Light"].map((k) => [`v_groundnear${k}`, new Float32Array(n * 4)])), places: V3[] = []; given.v_groundnearWords = new Uint32Array(n * 4);
    spots.forEach(({ side: { skin, from, x, y, z, face }, s, r }, i) => {
      const { place, out, bend } = shapeAt(skin, from, 96, 96, s, r, 0), axis = face >> 1, odd = face & 1, flat: V3 = [x, y, z]; flat[axis === 0 ? 2 : 0] += s; flat[axis === 1 ? 2 : 1] += r; if (!odd) flat[axis] += 1; places.push(place);
      const shade = lerp4([0, 1, 2, 3].map((k) => ((skin[from + 1] >>> (10 + k * 2)) & 3) / 3), s, r), before = face < 2 ? 11 - odd * 2 : 19 - odd * 18, bank = (skin[from + 4] >>> before) & 1;
      given.v_groundnearPlace.set([...place, bend], i * 4); given.v_groundnearOut.set([...out, shade], i * 4); given.v_groundnearFlat.set([...flat, s], i * 4); given.v_groundnearCell.set([x, y, z, r], i * 4); given.v_groundnearLight.set([1, 0, 0, 0], i * 4);
      given.v_groundnearWords.set([skin[from + 1], skin[from + 6], skin[from + 7], ((skin[from] & 0x7fffff) | (bank << 23)) >>> 0], i * 4);
    });
    const c = [0, 1, 2].map((k) => mean(places.map((p) => p[k]))); camera.position.set(c[0] + 1, c[1] + 3, c[2] + 4); camera.updateMatrixWorld(true); const long = Math.hypot(...sun); (sky.lightDir.value as THREE.Vector3).set(sun[0] / long, sun[1] / long, sun[2] / long);
    const { pixel } = of, got = pixel.run(Object.fromEntries(pixel.inputs.map(({ name, size, whole }) => [name, given[name] ?? new (whole ? Uint32Array : Float32Array)(n * size)])), n), three = (name: string, i: number, size = 3): V3 => [got[name][i * size], got[name][i * size + 1], got[name][i * size + 2]];
    return spots.map((spot, i) => ({ spot, place: places[i], color: three("color", i, 4), normal: three("realNormal", i), face: three("realFace", i), open: got.realOpen[i], relief: got.realRelief[i] }));
  };
  return { build, side, stages, ask };
}
/** Points all over a side, `n` along it and `m` up it. */
export const grid = (side: Side, n: number, m: number): Spot[] => Array.from({ length: n * m }, (_, i) => ({ side, s: ((i % n) + 0.5) / n, r: (Math.floor(i / n) + 0.5) / m }));
