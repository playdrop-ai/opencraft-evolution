/**
 * The lamp that fine relief is shaded by (`key-lamp.ts`): which one is chosen, that masonry really lies in its shade, on the right side of every joint, and that the sun
 * and all other light stay as they were. The masonry is drawn by the pixel stage of the game itself; its picture is made here, so that every place is known.
 */
import { lights } from "three/tsl";
import * as THREE from "three/webgpu";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { BLOCK } from "../../src/content/blocks";
import { makeState, type FrameView, type Vec3, type WorldView } from "../../src/contract";
import { decodeTerrain } from "../../src/render/core/decode";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { profileFor } from "../../src/render/core/quality";
import { TerrainStore } from "../../src/render/core/terrain";
import { immutableLocals } from "../../src/render/core/wgsl-locals";
import { Air } from "../../src/render/styles/real/air";
import { BounceVolume } from "../../src/render/styles/real/bounce";
import { HandLight } from "../../src/render/styles/real/carried-lamps";
import { Made } from "../../src/render/styles/real/ground/made";
import { KeyLamps } from "../../src/render/styles/real/key-lamp";
import { RealLight, registerLight } from "../../src/render/styles/real/light";
import { buildLooks } from "../../src/render/styles/real/looks";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { Occupancy, lampAt, type Lamp } from "../../src/render/styles/real/occupancy";
import { SunShadows } from "../../src/render/styles/real/shadows";
import { Stuff, TILES, type TileName } from "../../src/render/styles/real/stuff";
import { float, int, select, uniform, vec4 } from "../../src/render/styles/real/tsl";
import { View } from "../../src/render/styles/real/view";
import type { RenderContext } from "../../src/render/types";
import { sunDirection } from "../../src/sim/clock";
import { World } from "../../src/world";
import { ask } from "./fire-rig";
import { Boxes, MIDNIGHT, NOON, Rig } from "./light-rig";
import { skyOn } from "./real-sky";
import { readUnset } from "./shader-unset";
import { Stages, type Numbers } from "./stage-run";

/* eslint-disable @typescript-eslint/no-explicit-any */
vi.stubGlobal("document", { baseURI: "http://localhost/" });
type V3 = [number, number, number];
const noise = buildNoiseTexture(), sky = skyOn(noise), nodes = new FrameUniforms().nodes, open = { march: () => null };
const hour = (phase: number): void => sky.update({ dayPhase: phase, sunDir: sunDirection(phase), dt: 1, hush: 0, camera: { x: 0, y: 0, z: 0 } } as unknown as FrameView);
const torch = ([x, y, z]: V3, power = 1): Lamp => { const l = lampAt(0, 0, 0, BLOCK.torch); return { ...l, x, y, z, r: l.r * power, g: l.g * power, b: l.b * power, foot: 0 }; };
const AHEAD: Vec3 = { x: 0, y: 0, z: -1 }, vec = ([x, y, z]: V3): Vec3 => ({ x, y, z }), mean = (a: readonly number[]): number => a.reduce((s, v) => s + v, 0) / a.length;
/** Number and strength of each lamp that is held. */
const held = (k: KeyLamps): { id: number; come: number; at: V3 }[] => ((k as any).keys as { place: any; light: any; lamp: Lamp | null }[]).filter((q) => q.lamp).map((q) => ({ id: q.light.value.z, come: q.light.value.w, at: q.place.value.toArray().slice(0, 3) }));

describe("the choice of a lamp", () => {
  const EYE = vec([0, 0, 0]);
  it("keeps the ones it has until others are clearly stronger, and lets those come in slowly", () => {
    const keys = new KeyLamps(sky, 1), a = torch([-2, 0, -2]), b = torch([2.1, 0, -2]), step = (n: number): void => { for (let i = 0; i < n; i++) keys.follow([a, b], open, EYE, AHEAD, 1 / 60); };
    keys.follow([a, b], open, EYE, AHEAD, 1 / 60, true); expect(held(keys)).toMatchObject([{ id: 0, come: 1 }]);
    // A little nearer than the first is no reason, wherever the hand sways.
    for (const x of [1.9, 2.1, 1.85, 2.2, 1.8]) { b.x = x; step(8); expect(held(keys)).toMatchObject([{ id: 0 }]); expect(held(keys)[0].come).toBeGreaterThan(0.99); }
    b.x = 0.6; const seen: number[] = [], who = new Set<number>(); for (let i = 0; i < 120; i++) { step(1); const [k] = held(keys); seen.push(k?.come ?? 0); if (k) who.add(k.id); }
    expect([...who]).toEqual([0, 1]); expect(held(keys)).toMatchObject([{ id: 1 }]); expect(seen.at(-1)).toBeGreaterThan(0.99); expect(Math.min(...seen)).toBeLessThan(0.02);
    for (let i = 1; i < seen.length; i++) expect(Math.abs(seen[i] - seen[i - 1])).toBeLessThan(0.12);
  });
  it("follows a carried flame in every frame, also when its number changes, and lets go of it in the frame it is put away", () => {
    const keys = new KeyLamps(sky), own = Object.assign(torch([0.3, -0.3, -0.5], 0.17), { holder: 1 }), other = torch([4, 0, -4]);
    keys.follow([own, other], open, EYE, AHEAD, 1 / 60, true);
    for (let i = 0; i < 30; i++) { own.x = Math.sin(i * 0.3); const list = i % 2 ? [own, other] : [other, own]; keys.follow(list, open, EYE, AHEAD, 1 / 60); const k = held(keys).find((q) => list[q.id] === own)!; expect(k.at[0]).toBeCloseTo(own.x, 6); expect(k.come).toBe(1); }
    keys.follow([null, other], open, EYE, AHEAD, 1 / 60); expect(held(keys)).toHaveLength(1); expect(held(keys)[0].id).toBe(1);
  });
  it("knows nothing of a lamp behind a wall, until the wall is gone", () => {
    const world = new Boxes(82).fill([0, 83, 10], [16, 90, 10], "limestone"), rig = new Rig(world, [8.5, 84.6, 14.5], MIDNIGHT); world.put(8, 84, 8, "torch"); world.put(12, 84, 16, "torch"); rig.run(24);
    const keys = new KeyLamps(rig.sky), lamps = rig.volume.sources, look = (): number[] => { keys.follow(rig.volume.sources, rig.volume.occupancy, rig.eye, AHEAD, 1 / 60, true); return held(keys).map((k) => k.at[2]); };
    expect(lamps.filter(Boolean)).toHaveLength(2); expect(look().map(Math.floor)).toEqual([16]);
    rig.edit((w) => { w.fill([0, 83, 10], [16, 90, 10], 0); }).run(12); expect(look().map(Math.floor).sort((a, b) => a - b)).toEqual([8, 16]);
    rig.dispose();
  });
  it("keeps a lamp whose light is still in the picture, wherever in it the eye looks, and lets go of one that lights nothing there", () => {
    // A torch in a niche on the left. From the passage only the floor before it can be seen, not the flame.
    const world = new Boxes(82).fill([0, 83, 0], [20, 88, 30], "limestone").fill([9, 83, 1], [11, 86, 29], 0).fill([5, 83, 14], [8, 86, 15], 0), rig = new Rig(world, [10.5, 84.6, 20.5], MIDNIGHT); world.put(5, 83, 14, "torch"); rig.run(24);
    const keys = new KeyLamps(rig.sky), [lamp] = rig.volume.sources.filter(Boolean) as Lamp[], way = (x: number, y: number, z: number): Vec3 => { const l = Math.hypot(x, y, z); return { x: x / l, y: y / l, z: z / l }; };
    const { occupancy: grid } = rig.volume, blocked = grid.march(rig.eye.x, rig.eye.y, rig.eye.z, lamp.x - rig.eye.x, lamp.y - rig.eye.y, lamp.z - rig.eye.z, 0.9); expect(blocked).not.toBeNull();
    const turn = (ahead: Vec3, frames: number): number => { let least = 1; for (let i = 0; i < frames; i++) { keys.follow(rig.volume.sources, grid, rig.eye, ahead, 1 / 60); least = Math.min(least, held(keys)[0]?.come ?? 0); } return least; };
    const floor = way(-0.6, -1.6, -5.8), beyond = way(0.4, 0.2, -5.8); turn(floor, 60); expect(held(keys)[0]?.come).toBeGreaterThan(0.99);
    // Up at the far wall and back, for a second and a half at a time.
    for (let i = 0; i < 4; i++) { expect(turn(beyond, 90)).toBeGreaterThan(0.99); expect(turn(floor, 30)).toBeGreaterThan(0.99); }
    turn(way(0, 0, 1), 240); expect(held(keys)).toEqual([]);
    rig.dispose();
  }, 60_000);
  it("counts a lamp for as much of its light as is drawn", () => {
    const keys = new KeyLamps(sky, 1), near = torch([-1, 0, -2]), other = torch([2, 0, -3]); let low = 0.02; const step = (n: number): void => { for (let i = 0; i < n; i++) keys.follow([near, other], open, EYE, AHEAD, 1 / 60, false, (l) => (l === near ? low : 1)); };
    step(30); expect(held(keys)).toMatchObject([{ id: 1 }]); low = 1; step(90); expect(held(keys)).toMatchObject([{ id: 0 }]); low = 0; step(90); expect(held(keys)).toMatchObject([{ id: 1 }]);
  });
  it("leaves the openings of ovens out, which shine to one side only", () => {
    const keys = new KeyLamps(sky); keys.follow([{ ...torch([1, 0, -1]), foot: -1 }], open, EYE, AHEAD, 1 / 60, true); expect(held(keys)).toEqual([]);
  });
});

describe("the light a place is shaded for", () => {
  /** Along a wall that looks to +z: the way to the light, then lamp or sun, number and how much counts. */
  function along(keys: KeyLamps, xs: readonly number[], day: number, face: V3 = [0, 0, 1], dist = 2): { dir: V3; lamp: boolean; id: number; sure: number }[] { return places(keys, xs.map((x) => ({ p: [x, 0, 0], level: 15, dist })), day, face); }
  /** The same for any places, each with its level of lamp light in the flood fill and how far from the eye it is. */
  function places(keys: KeyLamps, xs: readonly { p: V3; level: number; dist?: number }[], day: number, face: V3): { dir: V3; lamp: boolean; id: number; sure: number }[] {
    const at = new Float32Array(xs.length * 8), more = new Float32Array(xs.length * 8); xs.forEach(({ p, level, dist = 2 }, i) => { for (const [n, o] of [[0, i], [1, xs.length + i]]) { at.set([...p, n], o * 4); more.set([level / 15, dist, 0, 0], o * 4); } });
    const out = ask(xs.length * 2, [at, more], (p, q) => { const a = keys.aim(p.xyz, vec4(...face, 0).xyz, vec4(float(day), q.x, q.x, q.x), q.y, float(22)); return select(p.w.lessThan(0.5), vec4(a.dir, 1), vec4(select(a.lamp, float(1), float(0)), a.id, a.sure, 0)); });
    return xs.map((_, i) => ({ dir: [out[i * 4], out[i * 4 + 1], out[i * 4 + 2]], lamp: out[(xs.length + i) * 4] > 0.5, id: out[(xs.length + i) * 4 + 1], sure: out[(xs.length + i) * 4 + 2] }));
  }
  const xs = Array.from({ length: 161 }, (_, i) => -4 + i * 0.05), with_ = (...lamps: (Lamp | null)[]): KeyLamps => { const k = new KeyLamps(sky); k.follow(lamps, open, vec([0, 0, 2]), AHEAD, 1, true); return k; };
  const sun = (): V3 => ((sky.lightDir as any).value as THREE.Vector3).toArray();

  it("is the sun, whole, wherever no lamp burns, by day and by night", () => {
    for (const phase of [NOON, 0.03, MIDNIGHT]) for (const day of [0, 0.5, 1]) { hour(phase); for (const a of along(with_(), xs.slice(0, 5), day)) { expect(a.lamp).toBe(false); expect(a.sure).toBe(1); a.dir.forEach((v, k) => expect(v).toBeCloseTo(sun()[k], 6)); } }
  });
  it("is the sun at noon in the open even close to a torch, and the torch in a cave", () => {
    hour(NOON); const keys = with_(torch([0.5, 0, 0.8])), up = sun().map((v) => (Math.abs(v) === Math.max(...sun().map(Math.abs)) ? Math.sign(v) : 0)) as V3;
    const [day] = along(keys, [0.5 - up[0] * 0.8], 1, up); expect(day.lamp).toBe(false); expect(day.sure).toBeGreaterThan(0.99);
    const [night] = along(keys, [0], 0); expect(night.lamp).toBe(true); expect(night.id).toBe(0); expect(night.sure).toBeGreaterThan(0.9); const l = Math.hypot(0.5, 0.8); expect(night.dir[0]).toBeCloseTo(0.5 / l, 4); expect(night.dir[2]).toBeCloseTo(0.8 / l, 4);
  });
  it("changes from lamp to lamp, and from lamp to sun, only where the shade has faded out", () => {
    hour(MIDNIGHT); const pair = along(with_(torch([-2, 0, 0.7]), null, torch([2, 0, 0.7])), xs, 0), turn = pair.findIndex((a, i) => i > 0 && a.id !== pair[i - 1].id); expect(new Set(pair.map((a) => a.id))).toEqual(new Set([0, 2]));
    expect(turn).toBeGreaterThan(75); expect(turn).toBeLessThan(86); expect(Math.max(pair[turn].sure, pair[turn - 1].sure)).toBeLessThan(0.15); expect(pair[40].sure).toBeGreaterThan(0.95);
    for (let i = 1; i < pair.length; i++) if (pair[i].id === pair[i - 1].id) expect(Math.abs(pair[i].sure - pair[i - 1].sure)).toBeLessThan(0.35);
    // Moonlight takes over away from the torch.
    const far = Array.from({ length: 400 }, (_, i) => i * 0.05), face = sun().map((v) => (Math.abs(v) === Math.max(...sun().map(Math.abs)) ? Math.sign(v) : 0)) as V3, night = along(with_(torch(face.map((v) => v * 1.2) as V3, 0.17)), far, 1, face), dawn = night.findIndex((a) => !a.lamp);
    expect(night[0].lamp).toBe(true); expect(dawn).toBeGreaterThan(5); expect(night.slice(dawn).every((a) => !a.lamp)).toBe(true); expect(Math.max(night[dawn].sure, night[dawn - 1].sure)).toBeLessThan(0.3); expect(night.at(-1)!.sure).toBeGreaterThan(0.95);
  });
  it("is the lamp that gives most, not the nearest: one that grazes the wall gives way to one that shines at it squarely", () => {
    hour(MIDNIGHT); const [a] = along(with_(torch([2.5, 0, 0.3]), Object.assign(torch([0, 0, 1.5], 0.17), { holder: 1 })), [0], 0); expect(a).toMatchObject({ lamp: true, id: 1 }); expect(a.sure).toBeGreaterThan(0.6);
  });
  it("goes over to the moon before the end of its reach, without a step", () => {
    hour(MIDNIGHT); const up = sun().map((v) => (Math.abs(v) === Math.max(...sun().map(Math.abs)) ? Math.sign(v) : 0)) as V3, keys = with_(torch(up.map((v) => v * 1.5) as V3)), all = Array.from({ length: 241 }, (_, i) => 17 + i * 0.025).map((dist) => along(keys, [0], 1, up, dist)[0]), turn = all.findIndex((a) => !a.lamp);
    // What is left of the moon's own relief: none of it is asked for while the lamp counts, and all of it beyond.
    const moon = all.map((a) => (a.lamp ? 0 : a.sure)); expect(all[0].lamp).toBe(true); expect(turn).toBeGreaterThan(0); expect(17 + turn * 0.025).toBeLessThan(22); expect(all[turn - 1].sure).toBeLessThan(0.35); expect(moon.at(-1)).toBe(1); for (let i = 1; i < moon.length; i++) expect(moon[i] - moon[i - 1]).toBeLessThan(0.35);
  }, 60_000);
  it("is no lamp that shines behind a wall, though the eye sees it through the door: there the moon keeps its shade", () => {
    // A house on a plate in the air, its door in the front wall, and a torch inside. The levels are those of the game itself.
    const world = new World(7), Y = 108; world.load(112, 112, 1); for (let x = 98; x < 124; x++) for (let z = 98; z < 124; z++) world.setBlock(x, Y - 1, z, BLOCK.stone);
    for (let y = Y; y < Y + 4; y++) for (let x = 104; x <= 114; x++) for (let z = 104; z <= 112; z++) if (y === Y + 3 || x === 104 || x === 114 || z === 104 || z === 112) world.setBlock(x, y, z, BLOCK.stone); for (const y of [Y, Y + 1]) world.setBlock(112, y, 112, 0);
    world.setBlock(106, Y, 110, BLOCK.torch); const lamp = lampAt(106, Y, 110, BLOCK.torch), level = (x: number, z: number): number => { const l = world.light(x, Y, z); return Math.max((l >> 8) & 15, (l >> 4) & 15, l & 15); };
    const keys = new KeyLamps(sky); keys.follow([lamp], open, vec([112.5, Y + 1.6, 116]), AHEAD, 1, true); hour(MIDNIGHT); const on = (cells: [number, number][], day = 1, of = level): ReturnType<typeof places> => places(keys, cells.map(([x, z]) => ({ p: [x + 0.5, Y, z + 0.5], level: of(x, z) })), day, [0, 1, 0]);
    const path: [number, number][] = [104, 105, 106, 107, 108].map((x) => [x, 113]); expect(level(106, 113)).toBeLessThan(8); for (const a of on(path)) { expect(a.lamp).toBe(false); expect(a.sure).toBeGreaterThan(0.99); }
    // Wherever a ray does come through to it, past pillars and leaves too, it counts in full. (The mesh takes the mean with the cells beside, which can be half a level less.)
    for (const y of [Y, Y + 1, Y + 2]) { world.setBlock(108, y, 108, BLOCK.stone); world.setBlock(110, y, 110, BLOCK.stone); } world.setBlock(107, Y, 107, BLOCK.oak_leaves); const grid = new Occupancy(); for (let i = 0; i < 12; i++) grid.follow(world as unknown as WorldView, 112, 112, 9);
    const room = Array.from({ length: 63 }, (_, i): [number, number] => [105 + (i % 9), 105 + Math.floor(i / 9)]).filter(([x, z]) => { const to = [lamp.x - x - 0.5, lamp.y - Y - 0.05, lamp.z - z - 0.5], far = Math.hypot(...to); return !world.get(x, Y, z) && !grid.march(x + 0.5, Y + 0.05, z + 0.5, to[0], to[1], to[2], 1 - 0.5 / far); });
    expect(room.length).toBeGreaterThan(25); expect(room.length).toBeLessThan(59); expect(on(room, 0, (x, z) => level(x, z) - 0.5)).toEqual(on(room, 0, () => 15)); expect(on(room, 0).filter((a) => a.lamp).length).toBe(room.length);
    // Without the wall it is the light of the path as well.
    for (let y = Y; y < Y + 3; y++) for (let x = 105; x <= 113; x++) world.setBlock(x, y, 112, 0); for (const a of on(path)) expect(a.lamp).toBe(true);
  }, 60_000);
  it("throws no shade where a torch only grazes the wall, and none from behind it", () => {
    hour(MIDNIGHT); for (const a of along(with_(torch([0, 0, 0.05])), [-3, 3], 0)) expect(a.sure).toBeLessThan(0.05);
    for (const a of along(with_(torch([0, 0, -0.5])), [-1, 0, 1], 0)) expect(a.lamp && a.sure > 0).toBe(false);
  });
});

describe("masonry", () => {
  const PX = 64, NAMES = Object.keys(TILES) as TileName[], LAYERS = Math.max(...NAMES.map((n) => TILES[n].layer)) + 1, vertex = decodeTerrain(), camera = new THREE.PerspectiveCamera(), keys = new KeyLamps(sky), SHOWN = ["realRelief", "realKeyRelief", "realKeyLamp"];
  let lit: Stages, plain: Stages;
  beforeAll(async () => {
    const picture = (): THREE.DataArrayTexture => { const t = new THREE.DataArrayTexture(new Float32Array(PX * PX * LAYERS * 4), PX, PX, LAYERS); t.format = THREE.RGBAFormat; t.type = THREE.FloatType; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; return t; };
    const stuff = new Stuff({} as THREE.WebGPURenderer, { size: 512, blocks: "bc7" }), colour = picture(), surface = picture(); stuff.colour.value = colour; stuff.surface.value = surface; stuff.texels.value = PX * PX; for (const n of (stuff as any).numbers as THREE.Vector4[]) n.w = 1; vi.spyOn(stuff, "when").mockResolvedValue(true);
    // Upright joints, four to the picture. Their left half is red and their right half blue, so a place tells by its colour where it lies.
    for (let l = 0; l < LAYERS; l++) for (let y = 0; y < PX; y++) for (let x = 0; x < PX; x++) { const o = ((l * PX + y) * PX + x) * 4, p = x % 16, left = p >= 5 && p < 8, right = p >= 8 && p < 11; (colour.image.data as Float32Array).set([left ? 0.4 : 0.1, 0.1, right ? 0.4 : 0.1, left || right ? 0.1 : 0.95], o); (surface.image.data as Float32Array).set([0.5, 0.5, 0.7, 1], o); }
    colour.needsUpdate = surface.needsUpdate = true;
    const stage = (key?: KeyLamps): Stages => { const made = new Made({ vertex, nodes, noise, sky, stuff, reach: uniform(22), key, dig: () => undefined, lamps: () => undefined }, 9), m = new THREE.NodeMaterial(); m.lights = m.fog = false; m.positionNode = vertex.position; m.colorNode = made.terrain("opaque", vertex.position).colorNode; const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(new Uint32Array(4), 4)); return new Stages(m, g, camera, key ? SHOWN : SHOWN.slice(0, 1)); };
    lit = stage(keys); plain = stage(); await new Promise((done) => setTimeout(done));
  }, 120_000);

  const N = 240, AT: V3 = [100, 80, 101];
  /** A line across one side of a block, seen from straight ahead. `face` 4 is a wall that looks to +z, 2 a floor. */
  function line(of: Stages, day: number, face = 4): Record<string, Float32Array> {
    const world = new Float32Array(N * 3), uvw = new Float32Array(N * 3), light = new Float32Array(N * 4), flat = new Uint32Array(N * 2), state = (makeState(BLOCK.cobblestone, 0) & 0xffff) | (face << 16);
    for (let i = 0; i < N; i++) { const s = (i + 0.5) / N; world.set(face === 4 ? [AT[0] + s, AT[1] + 0.5, AT[2]] : [AT[0] + s, AT[1], AT[2] + 0.5], i * 3); uvw.set([AT[0] + s, (face === 4 ? AT[1] : AT[2]) + 0.5, 1], i * 3); light.set([day, 1, 1, 1], i * 4); flat.set([state, 0], i * 2); }
    camera.position.set(AT[0] + 0.5, AT[1] + (face === 4 ? 0.5 : 5), AT[2] + (face === 4 ? 5 : 0.5)); camera.updateMatrixWorld(true);
    const given: Record<string, Numbers> = { v_terrainWorld: world, v_terrainUv: uvw, v_terrainLight: light, v_terrainFlat: flat }, { pixel } = of;
    return Object.fromEntries(Object.entries(pixel.run(Object.fromEntries(pixel.inputs.map(({ name, size, whole }) => [name, given[name] ?? new (whole ? Uint32Array : Float32Array)(N * size)])), N)).map(([k, a]) => [k, a.slice(0, a.length)]));
  }
  const burn = (...lamps: Lamp[]): void => keys.follow(lamps, open, vec([AT[0] + 0.5, AT[1] + 0.5, AT[2] + 3]), AHEAD, 1, true);
  /** What is left of the light in the left and in the right half of the joints, and on the stones between them. */
  const halves = (got: Record<string, Float32Array>, name: string): { left: number; right: number; stone: number } => { const pick = (is: (r: number, b: number) => boolean): number => mean(Array.from({ length: N }, (_, i) => i).filter((i) => is(got.color[i * 4] / got.color[i * 4 + 1], got.color[i * 4 + 2] / got.color[i * 4 + 1])).map((i) => got[name][i])); return { left: pick((r, b) => r > b * 2), right: pick((r, b) => b > r * 2), stone: pick((r, b) => r < b * 1.3 && b < r * 1.6) }; };

  it("has the shade of a torch in its joints, on the side where the torch is, and it goes over when the torch does", () => {
    hour(MIDNIGHT); burn(torch([AT[0] + 2.5, AT[1] + 0.5, AT[2] + 0.8])); const right = halves(line(lit, 0), "realKeyRelief"); burn(torch([AT[0] - 1.5, AT[1] + 0.5, AT[2] + 0.8])); const got = line(lit, 0), left = halves(got, "realKeyRelief"), what = JSON.stringify({ right, left });
    expect(right.right, what).toBeLessThan(right.left - 0.25); expect(left.left, what).toBeLessThan(left.right - 0.25);
    // No halo: the stones beside the joints keep all of it.
    for (const s of [right.stone, left.stone]) expect(s, what).toBeGreaterThan(0.93);
    expect(got.realKeyLamp.subarray(0, N).every((v) => v === 0)).toBe(true); expect(got.realRelief.subarray(0, N).every((v) => v === 1)).toBe(true);
  }, 60_000);
  it("shows a torch from straight ahead next to no shade", () => { hour(MIDNIGHT); burn(torch([AT[0] + 0.5, AT[1] + 0.5, AT[2] + 3])); const { left, right } = halves(line(lit, 0), "realKeyRelief"); expect(Math.min(left, right)).toBeGreaterThan(0.85); }, 60_000);
  it("is to the last bit what it was in the light of the sun, with or without a torch in the hand", () => {
    for (const phase of [NOON, 0.06, 0.44]) for (const face of [2, 4]) {
      hour(phase); const was = line(plain, 1, face); burn(); const none = line(lit, 1, face); expect(none.realRelief.subarray(0, N)).toEqual(was.realRelief.subarray(0, N)); expect(none.color.subarray(0, N * 4)).toEqual(was.color.subarray(0, N * 4)); expect(none.realKeyLamp.subarray(0, N).every((v) => v === -1)).toBe(true); expect(none.realKeyRelief.subarray(0, N).every((v) => v === 1)).toBe(true);
      if (face === 2 && phase !== NOON) expect(Math.min(...was.realRelief.subarray(0, N))).toBeLessThan(0.8);
    }
    hour(NOON); const was = line(plain, 1, 2); burn(torch([AT[0] + 1.2, AT[1] + 1.2, AT[2] + 0.5], 0.17)); const hand = line(lit, 1, 2); for (let i = 0; i < N; i++) expect(hand.realRelief[i]).toBeCloseTo(was.realRelief[i], 5);
  }, 60_000);
  it("changes smoothly while the torch is carried past", () => {
    hour(MIDNIGHT); let was: Float32Array | null = null, most = 0; const all: number[] = [];
    for (let x = -1.5; x <= 2.5; x += 0.05) { burn(torch([AT[0] + x, AT[1] + 0.5, AT[2] + 0.8], 0.17)); const now = line(lit, 0).realKeyRelief.slice(0, N); expect(now.every((v) => v >= 0 && v <= 1)).toBe(true); if (was) most = Math.max(most, mean([...now].map((v, i) => Math.abs(v - was![i])))); all.push(mean([...now])); was = now; }
    // Five centimetres are what a hand goes in one or two frames.
    expect(most).toBeLessThan(0.04); expect(Math.min(...all)).toBeLessThan(0.95);
  }, 60_000);
});

describe("what the shaders need for it", () => {
  const canvas = { width: 1, height: 1, style: {}, addEventListener: () => undefined, removeEventListener: () => undefined, getContext: () => null }, SIZE: Record<string, number> = { bool: 4, f32: 4, i32: 4, u32: 4, vec2: 8, vec3: 16, vec4: 16, mat2x2: 16, mat3x3: 48, mat4x4: 64 };
  function built(webgl: boolean, key: boolean): string {
    const card = { coordinateSystem: webgl ? THREE.WebGLCoordinateSystem : THREE.WebGPUCoordinateSystem, info: { render: { drawCalls: 0, triangles: 0 } }, hasCompatibility: () => true }, camera = new THREE.PerspectiveCamera(), vertex = decodeTerrain(), stuff = new Stuff({} as THREE.WebGPURenderer, { size: 512, blocks: "bc7", streamDetail: true });
    const shadows = new SunShadows({ renderer: card, caps: { backend: webgl ? "webgl2" : "webgpu", mobile: false }, quality: profileFor("high", false), nodes, terrain: new TerrainStore(), world: null, camera } as unknown as RenderContext, { coverage: () => vec4(1).x }, !webgl), bounce = webgl ? null : new BounceVolume({ world: null, renderer: {} } as unknown as RenderContext, sky, buildLooks().mean, true);
    const light = new RealLight({ sky, handLight: new HandLight(), openness: new Air(sky, nodes).openness, shadows, bounce, frame: new View().frame, pulse: nodes.pulse, hush: nodes.hush, time: nodes.time }), made = new Made({ vertex, nodes, noise, sky, stuff, buffered: !webgl, reach: uniform(12), key: key ? new KeyLamps(sky, webgl ? 1 : undefined) : undefined, dig: () => undefined, lamps: () => undefined }, 9);
    const renderer = new THREE.WebGPURenderer({ canvas, forceWebGL: webgl } as any) as any; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.hasFeature = renderer.hasCompatibility = () => true; if (webgl) { renderer.backend.gl = {}; renderer.backend.extensions = { has: () => true, get: () => null }; } registerLight(renderer);
    const g = new THREE.BufferGeometry(), m = made.terrain("opaque", vertex.position); g.setAttribute("position", new THREE.BufferAttribute(new Uint32Array(16), 4)); const b = renderer.backend.createNodeBuilder(new THREE.Mesh(g, m), renderer); b.scene = new THREE.Scene(); b.material = b.context.material = m; b.camera = camera; b.lightsNode = lights([light]); b.build(); return b.fragmentShader as string;
  }
  const count = (text: string, r: RegExp): number => [...text.matchAll(r)].length;
  it("is no picture, no sampler and no buffer more, and little room", () => {
    const needs = (text: string): { bound: number[]; room: number } => { const all = immutableLocals(text), main = all.slice(all.indexOf("fn main(")); return { bound: [/var<storage/g, /var<uniform>/g, /:\s*texture_/g, /:\s*sampler/g].map((r) => count(text, r)), room: [...main.matchAll(/\bvar\s+\w+\s*:\s*(\w+)/g)].reduce((s, [, t]) => s + (SIZE[t] ?? 0), 0) }; };
    // (What a flat block leaves alone, how it bends and sinks, was 0 before as well.)
    const text = built(false, true), bare = built(false, false), a = needs(text), b = needs(bare), what = JSON.stringify({ with: a, without: b }); expect(readUnset(text)).toEqual(readUnset(bare));
    expect(a.bound, what).toEqual(b.bound); expect(a.room, what).toBeLessThan(8192); expect(a.room - b.room, what).toBeLessThan(256);
    // The walk through the joints is there once, whoever shines.
    expect(count(text, /textureSampleLevel|textureSampleGrad/g)).toBe(count(bare, /textureSampleLevel|textureSampleGrad/g));
  }, 60_000);
  it("is whole where nothing is followed through the world, and shades the one flame there", () => {
    const text = built(true, true), bare = built(true, false); expect(readUnset(text)).toEqual(readUnset(bare)); expect(text).not.toMatch(/undefined|NaN/); expect(text).toContain("keyLampAt"); expect(bare).not.toContain("realKeyRelief");
    expect(count(text, /uniform (?:highp |mediump |lowp )?\w*sampler\w*/g)).toBe(count(bare, /uniform (?:highp |mediump |lowp )?\w*sampler\w*/g)); expect(count(text, /uniform (?:highp |mediump |lowp )?\w*sampler\w*/g)).toBeLessThanOrEqual(16);
  }, 60_000);
  it("asks for no uniform inside of the function that all materials share", () => {
    // three keeps the text of such a function for the next shader, in which the same name stands for something else.
    const text = built(false, true), from = text.indexOf("fn keyLampAt"); expect(from).toBeGreaterThan(0); expect(text.slice(from, text.indexOf("\n}", from))).not.toMatch(/nodeUniform|object\.|render\./);
  }, 60_000);
  it("takes the flame of a hand as it is there", () => {
    const keys = new KeyLamps(sky, 1), hand = new HandLight(), at = new Float32Array([0, 0, 0, 0]); hour(MIDNIGHT); const lamp = (): number[] => [...ask(1, [at], (p) => { const a = keys.aim(p.xyz, vec4(0, 0, 1, 0).xyz, vec4(0), float(2), float(9)); return vec4(a.dir.x, a.id, a.sure, select(a.lamp, int(1), int(0))); })];
    keys.hold(hand); expect(lamp()[3]).toBe(0); hand.point.value.set(1, 0, 1, 60); hand.light.value.set(12, 9, 5); keys.hold(hand); const [x, id, sure, is] = lamp(); expect(is).toBe(1); expect(id).toBe(0); expect(x).toBeCloseTo(Math.SQRT1_2, 4); expect(sure).toBeGreaterThan(0.95);
  });
});
