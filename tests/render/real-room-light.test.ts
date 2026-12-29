/**
 * Daylight under roofs in Real where no light is followed on the graphics card (`room-light.ts`: WebGL 2, phones). The room is the one of tools/light-room.mjs, in the same place of the same world
 * and lit by the flood fill of the game, and the word that counts is that of the volume which WebGPU follows light through, run on the processor (`light-rig.ts`).
 */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { makeState, type FrameView, type WorldView } from "../../src/contract";
import { BLOCK } from "../../src/content/blocks";
import { V_UPPER } from "../../src/world/variants";
import { Around, openSkyAt } from "../../src/render/styles/real/around";
import { openSky, skyShare } from "../../src/render/styles/real/light";
import { RoomLight, SIZES } from "../../src/render/styles/real/room-light";
import { SkyAccess } from "../../src/render/styles/real/shelter";
import type { Sky } from "../../src/render/styles/real/sky";
import { mix, vec4 } from "../../src/render/styles/real/tsl";
import { sunDirection } from "../../src/sim/clock";
import { World } from "../../src/world";
import { ask, luma, type V3 } from "./fire-rig";
import { Boxes, NOON, Rig, colours } from "./light-rig";
import { skyOn } from "./real-sky";

/* eslint-disable @typescript-eslint/no-explicit-any */
const HOME: V3 = [328, 83, 108], EYE: V3 = [328.5, 84.62, 108.5], KINDS = [["", false], [" (phone)", true]] as const;
const xyz = ([x, y, z]: V3): { x: number; y: number; z: number } => ({ x, y, z }), at = (x: number, y: number, z: number): V3 => [HOME[0] + x, HOME[1] + y, HOME[2] + z];
const noise = new THREE.DataTexture(new Uint8Array(32 * 32 * 4).fill(128), 32, 32);
function skyAt(phase: number): Sky { const sky = skyOn(noise); sky.update({ dayPhase: phase, sunDir: sunDirection(phase), dt: 1, hush: 0, camera: { x: 0, y: 0, z: 0 } } as unknown as FrameView); return sky; }

class Site {
  readonly world = new World(7); readonly view = this.world as unknown as WorldView;
  constructor() {
    this.world.load(EYE[0], EYE[2], 5); this.sides("red_wool", "blue_wool");
    for (let x = -4; x <= 4; x++) for (let y = 0; y <= 6; y++) for (let z = -9; z <= 2; z++) {
      if (!y || y === 6 || z === -9 || z === 2 || (Math.abs(x) === 4 && z > 0)) this.put(x, y, z, "limestone"); else if ((x === -2 && z === -5 && y <= 2) || (x === 1 && z === -6 && y <= 3)) this.put(x, y, z, "white_wool"); else if (Math.abs(x) < 4) this.put(x, y, z, 0);
    }
  }
  put(x: number, y: number, z: number, block: string | 0, variant = 0): void { this.world.setBlock(HOME[0] + x, HOME[1] + y, HOME[2] + z, block === 0 ? 0 : makeState(BLOCK[block], variant)); }
  sides(left: string, right: string): void { for (let y = 1; y <= 5; y++) for (let z = -8; z <= 0; z++) { this.put(-4, y, z, left); this.put(4, y, z, right); } }
  hole(block: string | 0, variant = 0): void { for (let z = -6; z <= -4; z++) for (let x = -1; x <= 1; x++) this.put(x, 6, z, block, variant); }
  level(p: V3): number { return (this.world.light(...p) >> 12) / 15; }
}
interface Place { readonly p: V3; readonly n: V3 }
/** The patches that were measured there, both pillars and the floor before them, and the roof and the far wall. */
const patch = (a: readonly number[], b: readonly number[], place: (a: number, b: number) => V3, n: V3): Place[] => a.flatMap((u) => b.map((v) => ({ p: place(u, v), n })));
const PATCHES = {
  left: patch([0.2, 0.5, 0.8], [1.3, 1.9, 2.6], (u, y) => at(-2 + u, y, -4), [0, 0, 1]), right: patch([0.2, 0.5, 0.8], [1.3, 2.4, 3.6], (u, y) => at(1 + u, y, -5), [0, 0, 1]), floor: patch([-0.6, 0.5, 1.4], [-1.5, -0.8, -0.2], (x, z) => at(x, 1, z), [0, 1, 0]),
  roof: patch([-2.5, 0.5, 2.5], [-2.5, -1, 0.5], (x, z) => at(x, 6, z), [0, -1, 0]), back: patch([-2.5, 0.5, 2.5], [1.5, 3.5, 5.5], (x, y) => at(x, y, -8), [0, 0, 1]),
} as const;
const NAMES = Object.keys(PATCHES) as (keyof typeof PATCHES)[], ALL = NAMES.flatMap((k) => PATCHES[k]);
const list = (all: readonly V3[]): Float32Array => Float32Array.from(all.flatMap((v) => [...v, 0])), mean = (all: readonly (readonly number[])[]): number[] => [0, 1, 2].map((c) => all.reduce((s, v) => s + v[c], 0) / all.length);
/** Soft daylight on places, as pixels put it together from the flood fill and from what the room knows better. The read of its picture is that of the shader. */
function soft(room: RoomLight | null, sky: Sky, site: { level(p: V3): number }, places: readonly Place[]): number[][] {
  const levels = places.map(({ p, n }): V3 => [site.level([p[0] + n[0] * 0.5, p[1] + n[1] * 0.5, p[2] + n[2] * 0.5]), 0, 0]);
  const r = ask(places.length, [list(places.map(({ p }) => p)), list(places.map(({ n }) => n)), list(levels)], (p, n, l) => { const flood = openSky(sky, n.xyz).mul(skyShare(l.x)); if (!room) return vec4(flood, 0); const got = room.at(p.xyz.add(n.xyz.mul(0.5)).toVar(), n.xyz.toVar()); return vec4(mix(flood, got.light, got.share), got.share); });
  return places.map((_, i) => [...r.subarray(i * 4, i * 4 + 3)]);
}
const run = (room: RoomLight, view: WorldView, frames: number, eye: V3 = EYE): void => { for (let i = 0; i < frames; i++) room.update(view, xyz(eye), 1 / 60, false); };
const stops = (a: readonly number[], b: readonly number[]): number => Math.log2(luma(a) / luma(b));

describe("the room that was measured", () => {
  const site = new Site(), rig = new Rig(site, EYE, NOON), { sky } = rig, rooms = KINDS.map(([, few]) => new RoomLight(sky, colours(), few)), both = (frames: number): void => rooms.forEach((r) => run(r, site.view, frames));
  const told = (room: RoomLight | null) => Object.fromEntries(NAMES.map((k) => [k, mean(soft(room, sky, site, PATCHES[k]))])) as Record<keyof typeof PATCHES, number[]>, followed = () => Object.fromEntries(NAMES.map((k) => [k, mean(rig.light(...PATCHES[k]))])) as Record<keyof typeof PATCHES, number[]>;
  // Four seconds after each change, as the browser waited.
  both(240); const sealed = rooms.map(told); site.hole(0); both(240); rig.volume.rebuilt(320, 96, 32); rig.run(80); const sun = rooms.map(told), flood = told(null), truth = followed();
  const march = Array.from({ length: 512 }, (_, i): V3 => { const y = (i + 0.5) / 512, r = Math.sqrt(1 - y * y), a = i * 2.399963; return [r * Math.cos(a), y, r * Math.sin(a)]; }).map((d) => [rooms[0], rig.volume.occupancy].map((g) => g.march(...EYE, ...d, 14) === null)), sight = new SkyAccess().at(rooms[0], xyz(EYE), site.level(EYE), true);
  site.sides("blue_wool", "red_wool"); both(240); rig.volume.rebuilt(320, 96, 32); rig.run(60); const swapped = rooms.map(told), turned = followed(); site.hole("stone_brick_slab"); both(240); const slabs = rooms.map(told), under = site.level([EYE[0], EYE[1], EYE[2]]), lid = new SkyAccess().at(rooms[0], xyz(EYE), under, true);

  it.each(KINDS)("has no daylight while it is sealed%s", (_, few) => { for (const k of NAMES) expect(luma(sealed[few ? 1 : 0][k]), k).toBe(0); });
  it.each(KINDS)("gets through a small skylight about what is followed there, where the flood fill has five times as much and more%s", (_, few) => {
    const here = sun[few ? 1 : 0]; for (const k of NAMES) { expect(stops(flood[k], truth[k]), `${k}, flood fill`).toBeGreaterThan(2.3); expect(Math.abs(stops(here[k], truth[k])), `${k} ${stops(here[k], truth[k]).toFixed(2)} stops off`).toBeLessThan(few ? 1.4 : 1.1); }
    const seen = (v: typeof truth): number[] => mean([v.left, v.right, v.floor]); expect(Math.abs(stops(seen(here), seen(truth)))).toBeLessThan(0.8); expect(stops(seen(flood), seen(truth))).toBeGreaterThan(4);
  });
  it.each(KINDS)("takes on the colour of its walls: each white pillar turns with the wall beside it%s", (_, few) => {
    const redder = (v: number[]): number => (v[0] - v[2]) / luma(v), a = sun[few ? 1 : 0], b = swapped[few ? 1 : 0];
    for (const [k, way] of [["left", 1], ["right", -1]] as const) { const now = (redder(a[k]) - redder(b[k])) * way, real = (redder(truth[k]) - redder(turned[k])) * way; expect(real, k).toBeGreaterThan(0.02); expect(now, `${k} ${now.toFixed(3)} of ${real.toFixed(3)}`).toBeGreaterThan(0.35 * real); expect(now).toBeLessThan(2.5 * real); }
  });
  it.each(KINDS)("goes dark under a roof of slabs, though the flood fill has the full day in there%s", (_, few) => { expect(under).toBeGreaterThan(0.7); for (const k of NAMES) expect(luma(slabs[few ? 1 : 0][k]), k).toBeLessThan(0.02 * luma(sun[few ? 1 : 0][k])); });
  it("tells the camera how much sky it sees, as the grid of WebGPU does", () => {
    expect(march.filter(([a, b]) => a !== b).length).toBeLessThan(8); expect(march.filter(([a]) => a).length).toBeGreaterThan(4); expect(sight).toBeGreaterThan(0.005); expect(sight).toBeLessThan(0.15); expect(lid).toBe(0);
  });
}, 120_000);

/** A room of these walls on open stone, with this over it, lit by a flood fill that passes slabs and stairs. */
const Y = 61, IN: V3 = [0.5, Y + 1.62, 0.5];
const house = (walls: string, roof: string | 0, variant = 0): Boxes => new Boxes(60).fill([-5, Y, -5], [5, Y + 5, 5], walls).fill([-4, Y, -4], [4, Y + 4, 4], 0).fill([-4, Y + 5, -4], [4, Y + 5, 4], roof, variant);
const view = (w: Boxes, light: WorldView["light"] = (x, y, z) => (w.get(x, y, z) && !(y === Y + 5 && Math.max(Math.abs(x), Math.abs(z)) < 5) ? 0 : 0xf000)): WorldView => ({ seed: 0, get: w.get, isLoaded: () => true, light, top: () => Y + 5 });
/** Light on the floor and on the walls of it, as kept. */
const inside = (room: RoomLight): number[] => { const { shown } = room as any, find = (x: number, y: number, z: number): number => (room as any).find(x, y, z), out: number[] = []; for (const [x, y, z, side] of [[0, Y, 0, 2], [3, Y, -3, 2], [-4, Y + 2, 1, 0], [2, Y + 3, 4, 5], [1, Y + 4, 1, 3], [-4, Y, -4, 2]]) out.push(luma(shown, find(x, y, z) * 18 + side * 3)); return out; };

describe("a roof", () => {
  it.each([["slabs", "stone_brick_slab", 0], ["slabs in the upper half", "stone_brick_slab", V_UPPER], ["stairs", "oak_stairs", 0], ["whole blocks", "limestone", 0]] as const)("is one when it is made of %s, for what is inside as well as for what lies on it", (_, block, variant) => {
    const sky = skyAt(NOON), room = new RoomLight(sky, colours(), false), v = view(house("limestone", block, variant)); run(room, v, 240, IN); expect(Math.max(...inside(room))).toBeLessThan(1e-3);
    // Right under it and right in the corner the filter mixes in what is next to the roof, and must not find the day there.
    const high: Place[] = [[-4, Y + 4.99, 0.5, 1, 0, 0], [3.99, Y + 4.7, 4.99, 0, 0, -1], [0.5, Y + 5, 0.5, 0, -1, 0]].map(([x, y, z, a, b, c]) => ({ p: [x, y, z], n: [a, b, c] })); for (const light of soft(room, sky, { level: () => 1 }, high)) expect(luma(light)).toBeLessThan(0.12);
    // On its upper side it is day.
    const top = [0, 0, 0]; openSkyAt(sky, 0, 1, 0, top); const is = [...top]; room.over(0, Y + 6, 0, 0, 1, 0, is); expect(luma(is)).toBeGreaterThan(0.95 * luma(top));
  });
  it("lets no more light in than falls on it, however white the walls, and what is in there settles", () => {
    const sky = skyAt(NOON), room = new RoomLight(sky, colours(), false), w = house("snow_block", "snow_block").fill([-1, Y + 5, -1], [1, Y + 5, 1], 0), ground = luma((sky.ground.value as THREE.Vector3).toArray()); run(room, view(w), 900, IN);
    const { live, soft: kept } = room as any; let all = 0; for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) for (let y = Y; y < Y + 5; y++) for (let s = 0; s < 6; s++) { const c = (room as any).find(x, y, z); expect(live[c]).toBeGreaterThan(0); all = Math.max(all, luma(kept, c * 18 + s * 3)); }
    expect(all).toBeLessThan(ground); expect((room as any).asleep).toBe(true);
  });
  it("that is taken down with all its walls leaves nothing behind but the open sky", () => {
    const sky = skyAt(NOON), room = new RoomLight(sky, colours(), false), w = house("limestone", "stone_brick_slab"), v = view(w); run(room, v, 240, IN); expect(Math.max(...inside(room))).toBeLessThan(1e-3); w.fill([-5, Y, -5], [5, Y + 5, 5], 0); run(room, v, 400, IN);
    const { told, find } = room as any; for (let y = Y; y < Y + 6; y++) for (let x = -4; x <= 4; x++) expect(told[find.call(room, x, y, 1)], `${x} ${y}`).toBe(0); expect((room as any).asleep).toBe(true);
  });
  it.each([["level as a table", 60], ["with one block on it", 61]] as const)("is nowhere on bare ground, %s", (_, high) => {
    const w = new Boxes(60); if (high > 60) w.put(3, 61, 3, "limestone"); const sky = skyAt(NOON), room = new RoomLight(sky, colours(), false), top = [0, 0, 0]; run(room, view(w), 300, IN); openSkyAt(sky, 0, 1, 0, top);
    for (const [x, z] of [[0, 0], [2, 2], [3, 4], [-8, 5]]) { const is = [...top]; room.over(x, Y, z, 0, 1, 0, is); expect(luma(is), `${x} ${z}`).toBeGreaterThan(0.97 * luma(top)); } expect(new SkyAccess().at(room, xyz(IN), 1, true)).toBeGreaterThan(0.95);
  });
  it("that comes in with new land above all that is there leaves no light behind for whatever is built up to it", () => {
    const room = new RoomLight(skyAt(NOON), colours(), false), w = house("limestone", "limestone"), v = view(w), { sum } = room as any; for (let i = 0; i <= 120; i++) run(room, v, 1, [IN[0] + i / 10, IN[1], IN[2]]); for (let i = 0; i < 400 && !(room as any).asleep; i++) run(room, v, 1, [IN[0] + 12, IN[1], IN[2]]);
    const { find, origin: o, ny } = room as any; let all = 0; for (let y = 1; y < ny - 1; y++) all += sum[find.call(room, o.x + 40, o.y + y, 0) * 18 + 6]; expect(all).toBe(0);
  });
  it.each(KINDS)("that is broken lets in light where it was broken, and no flash of day before that%s", (_, few) => {
    const w = house("limestone", "stone_brick_slab"), v = view(w), room = new RoomLight(skyAt(NOON), colours(), few); w.put(-6, Y + 1, 0, "limestone"); run(room, v, 240, IN); w.put(-5, Y + 1, 0, 0);
    for (let i = 0; i < 90; i++) { run(room, v, 1, IN); const now = [40, 40, 40]; room.over(-5, Y + 1, 0, 1, 0, 0, now); if (i > 0) expect(luma(now), `frame ${i}`).toBeLessThan(2); }
    w.fill([0, Y + 5, 0], [1, Y + 5, 1], 0); run(room, v, 150, IN); expect(inside(room)[0]).toBeGreaterThan(1);
  });
  // The game writes a block at once, and its light comes from the thread of the world some frames later.
  it.each(KINDS)("that is broken shows no flash of day either when the light of the hollow comes late%s", (_, few) => {
    const w = house("limestone", "stone_brick_slab"), known = view(w); let late = false; const v = view(w, (x, y, z) => (late && x === -5 && y === Y + 1 && z === 0 ? 0 : known.light(x, y, z))), room = new RoomLight(skyAt(NOON), colours(), few);
    w.put(-6, Y + 1, 0, "limestone"); run(room, v, 240, IN); w.put(-5, Y + 1, 0, 0); late = true; run(room, v, 5, IN); late = false; for (let i = 0; i < 90; i++) { run(room, v, 1, IN); const now = [40, 40, 40]; room.over(-5, Y + 1, 0, 1, 0, 0, now); if (i > 0) expect(luma(now), `frame ${i}`).toBeLessThan(2); }
  });
  it.each(KINDS)("that was shut and is opened lets the day in from the dark, and not all of it at first%s", (_, few) => {
    const w = house("limestone", "limestone"), known = view(w); let shut = true; const v = view(w, (x, y, z) => (shut && Math.max(Math.abs(x), Math.abs(z)) < 5 && y < Y + 5 ? 0 : known.light(x, y, z))), room = new RoomLight(skyAt(NOON), colours(), few), at: V3[] = [[3, Y, -3], [-3, Y + 1, 2], [2, Y + 3, 4], [-4, Y, -4], [0, Y, 0], [1, Y + 1, -1]];
    const told = (): number[] => at.map(([x, y, z]) => { const now = [30, 30, 30]; room.over(x, y, z, 0, 1, 0, now); return luma(now); }); run(room, v, 240, IN); w.fill([-1, Y + 5, -1], [1, Y + 5, 1], 0); run(room, v, 4, IN); shut = false; run(room, v, 2, IN);
    const seen: number[][] = []; for (let i = 0; i < 300; i++) { seen.push(told()); run(room, v, 1, IN); } const last = told(); last.forEach((n, k) => { expect(n).toBeGreaterThan(0.1); expect(n).toBeLessThan(15); expect(Math.max(...seen.map((s) => s[k])), `${at[k]}`).toBeLessThan(1.25 * n + 0.1); });
  });
  it("is mirrored by water under it, and not the sky that is over it", () => {
    const sky = skyAt(NOON), room = new RoomLight(sky, colours(), false), v = view(house("limestone", "stone_brick_slab")); run(room, v, 240, IN);
    const [bare, told] = [null, room].map((r) => { const around = new Around(sky, colours(), true, false, r) as any; around.surface(v, makeState(BLOCK.water, 0), 1, 0xf000, 0.96, -0.28, 0, 2.5, Y, 0.5, 2, Y, 0); return [luma(around.out), luma(around.send)]; }); expect(Math.min(...bare)).toBeGreaterThan(0.5); expect(Math.max(...told)).toBeLessThan(0.02 * Math.min(...bare));
  });
});

describe("open land", () => {
  it.each([["a plain", 328, 108, 0.99], ["a wood", 0, 0, 0.99], ["the shore of a lake", -200, 160, 0.99], ["snow among rocks", 120, 40, 0.93]] as const)("keeps the light it had, with no ring about the eye: %s", (_, x, z, most) => {
    const world = new World(7), sky = skyAt(NOON), room = new RoomLight(sky, colours(), false), eye: V3 = [x + 0.5, world.top(x, z) + 2.6, z + 0.5]; world.load(x, z, 4); const top = world.top(x, z); run(room, world as unknown as WorldView, 300, [eye[0], top + 2.6, eye[2]]); let was = 0, now = 0, count = 0;
    for (let i = -9; i <= 9; i++) for (let k = -9; k <= 9; k++) { let y = top + 10; while (y > 0 && !world.get(x + i, y, z + k)) y--; const level = (world.light(x + i, y + 1, z + k) >> 12) / 15, a = [0, 0, 0]; openSkyAt(sky, 0, 1, 0, a); const b = a.map((v) => v * level ** 1.6), c = [...b]; room.over(x + i, y + 1, z + k, 0, 1, 0, c); was += luma(b); now += luma(c); count++; }
    expect(count).toBe(361); expect(now / was).toBeGreaterThan(most); expect(now / was).toBeLessThan(1.01);
  }, 30_000);
  it.each(KINDS)("does not go black where it is dug up, whenever the light of the hollow comes%s", (_, few) => {
    const w = new Boxes(60).fill([6, 61, 6], [6, 61, 6], "limestone"), late = new Set<number>(), v = { ...view(w, (x, y, z) => (w.get(x, y, z) || (y === 60 && z === 0 && late.has(x)) ? 0 : 0xf000)), top: () => 61 }, sky = skyAt(NOON), room = new RoomLight(sky, colours(), few), top = [0, 0, 0]; openSkyAt(sky, 0, 1, 0, top); run(room, v, 300, IN);
    for (let n = 0; n < 5; n++) { const x = n * 2 - 4, seen: number[] = []; w.put(x, 60, 0, 0); late.add(x); run(room, v, 3 + n, IN); late.delete(x); run(room, v, 2, IN); for (let i = 0; i < 120; i++) { const is = [...top]; room.over(x, 60, 0, 0, 1, 0, is); seen.push(luma(is)); run(room, v, 1, IN); } expect(Math.min(...seen), `${x}`).toBeGreaterThan(0.75 * seen[119]); expect(seen[119]).toBeGreaterThan(0.2 * luma(top)); }
  });
  it.each(KINDS)("stays bright on top of a hill, whenever one climbs it%s", (_, few) => {
    const w = new Boxes(60).fill([-7, 61, -7], [7, 61, 7], "limestone").fill([-4, 62, -4], [4, 62, 4], "limestone"), v = { ...view(w), top: () => 62 }, sky = skyAt(NOON), room = new RoomLight(sky, colours(), few), top = [0, 0, 0]; openSkyAt(sky, 0, 1, 0, top); run(room, v, 300, [0.5, 62.6, 0.5]); let least = 1;
    const look = (frames: number, eye: V3): void => { for (let i = 0; i < frames; i++) { run(room, v, 1, eye); for (const [x, y, z] of [[0, 63, 0], [3, 63, -3], [-6, 62, 6], [2, 64, 1]] as const) { const is = [...top]; room.over(x, y, z, 0, 1, 0, is); least = Math.min(least, luma(is) / luma(top)); } } };
    // Up and down again at ever other moments of a round. A step to the side wakes it.
    for (let n = 0; n < 12; n++) { const x = n & 1 ? 0.5 : 4.6; look(2 + n * 8, [x, 62.4, 0.5]); look(100, [x, 63.9, 0.5]); look(2 + ((n * 56) % 96), [5.1 - x, 63.9, 0.5]); look(100, [5.1 - x, 62.4, 0.5]); }
    expect(least).toBeGreaterThan(0.95);
  }, 30_000);
});

describe("what it costs", () => {
  it.each(KINDS)("is nothing but a look around once light has settled, and the picture stands still%s", (_, few) => {
    const size = few ? SIZES.few : SIZES.full, room = new RoomLight(skyAt(NOON), colours(), few), v = view(house("limestone", "limestone").fill([-1, Y + 5, -1], [1, Y + 5, 1], 0)); let most = 0; for (let i = 0; i < 700; i++) { run(room, v, 1, IN); if (i) most = Math.max(most, room.looks); expect(room.sweeps).toBeLessThanOrEqual(size.haste); }
    const half = (room as any).half as Uint16Array, was = half.slice(); for (let i = 0; i < 200; i++) { run(room, v, 1, [IN[0] + Math.sin(i) * 0.3, IN[1], IN[2]]); expect(room.sweeps + Number(room.sent)).toBe(0); } expect(half.every((n, i) => n === was[i])).toBe(true); expect(most).toBeLessThanOrEqual(size.x * size.y + 11 * 11 * 6);
  });
  it.each(KINDS)("is next to nothing in a cave, where it changes nothing%s", (_, few) => {
    const w = new Boxes(100).fill([-9, 30, -9], [9, 36, 9], 0), v = { ...view(w, () => 0x0852), top: () => 100 }, room = new RoomLight(skyAt(NOON), colours(), few); let all = 0; for (let i = 0; i < 200; i++) { run(room, v, 1, [0.5, 31.6, 0.5]); all += room.sweeps; } expect(all).toBe(0);
    const out = [0, 0, 0]; room.over(2, 30, 2, 0, 1, 0, out); expect(out).toEqual([0, 0, 0]); expect(room.seen(2, 30, 2, 0)).toBe(0); expect(Math.max(...soft(room, skyAt(NOON), { level: () => 0 }, [{ p: [2.5, 30, 2.5], n: [0, 1, 0] }])[0])).toBe(0);
  });
  it.each(KINDS)("buys light that does not jump while one walks, and that is there again on the way back%s", (_, few) => {
    const sky = skyAt(NOON), room = new RoomLight(sky, colours(), few), w = house("limestone", "limestone").fill([-1, Y + 5, -1], [1, Y + 5, 1], 0).fill([-1, Y, 5], [1, Y + 2, 5], 0), v = view(w), reach = few ? 6 : 11; run(room, v, 400, IN); const was = inside(room), most = Math.max(...was); let before = was, jump = 0;
    for (let i = 0; i <= 480; i++) { run(room, v, 1, [IN[0], IN[1], IN[2] + (1 - Math.cos((i / 480) * 2 * Math.PI)) * 0.5 * reach]); const now = inside(room); now.forEach((n, k) => { jump = Math.max(jump, Math.abs(n - before[k])); }); before = now; }
    run(room, v, 240, IN); expect(jump / most, `${((jump / most) * 100).toFixed(1)} of 100 in a frame`).toBeLessThan(0.02); inside(room).forEach((n, k) => expect(Math.abs(n - was[k])).toBeLessThan(0.04 * was[k] + 0.01));
  });
  it("lets go of everything where there is no world, and begins anew after a leap", () => {
    const room = new RoomLight(skyAt(NOON), colours(), false), v = view(house("limestone", "stone_brick_slab")); run(room, v, 200, IN); expect(room.share.value).toBe(1); room.update(null, xyz(IN), 1 / 60, false); expect(room.share.value).toBe(0); expect(room.march(...IN, 0, 1, 0, 24)).toBeNull();
    run(room, v, 200, IN); expect(room.share.value).toBe(1); room.update(v, xyz(IN), 1 / 60, true); expect(room.share.value).toBe(0); expect(room.march(...IN, 0, 1, 0, 24)?.axis).toBe(1);
  });
});
