/** Smoke and flames over campfires: where they stand, how a column leans, and that it ends with its fire. */
import { describe, expect, it } from "vitest";
import { makeState, type FrameView, type WorldView } from "../../src/contract";
import { DRAWINGS } from "../../src/art/tiles";
import { BLOCK } from "../../src/content/blocks";
import { LampWatch, lampAt } from "../../src/render/core/camps";
import { flameStrip, Hearths, hearths } from "../../src/render/moments/flames";
import { COLUMNS, FOOT, HEAD, LEAN, TALL, Smoke, leanAt, puffGeometry, smokeRoom, widthAt } from "../../src/render/moments/smoke";
import { smokeOf } from "../../src/world/gen/places";
import { V_DIMMED } from "../../src/world/variants";
import { World } from "../../src/world";

const SEED = 7, { layout } = new World(SEED).generator, FIRES = layout.landmarksIn(-600, -600, 1200).map(smokeOf).filter((f) => f !== null), [FX, FY, FZ] = FIRES[0];
/** The camps of seed 7 on bare air, with fires that can be put out or taken away, and a count of how often the land is asked for them. */
const land = (): { view: WorldView; now: Map<string, number>; asked: () => number } => {
  const now = new Map<string, number>(); let asked = 0;
  const view = { seed: SEED, get: (x: number, y: number, z: number) => now.get(`${x},${y},${z}`) ?? makeState(BLOCK.campfire), landmarksIn: (x: number, z: number, n: number) => { asked++; return layout.landmarksIn(x, z, n); } };
  return { view: view as unknown as WorldView, now, asked: () => asked };
};
const at = (x: number, z: number): FrameView => ({ camera: { x, y: 80, z, yaw: 0, pitch: 0, fov: 70 }, time: 1, daylight: 1, dayPhase: 0.2, sunDir: { x: 0.4, y: 0.8, z: 0.2 } }) as unknown as FrameView;

describe("a column of smoke", () => {
  it("respects indoor light and newly built ceilings in Real", () => {
    let roof = 44, day = 3;
    const world = {
      get: (_x: number, y: number) => makeState(y === roof ? BLOCK.glass : BLOCK.air),
      light: () => (day << 12) | 0xfd2,
    } as unknown as WorldView;
    expect(smokeRoom(world, 4, 40, 2)).toBe(4 * 16 + 3);
    roof = 41; day = 0;
    expect(smokeRoom(world, 4, 40, 2)).toBe(16);
    roof = 80; day = 15;
    expect(smokeRoom(world, 4, 40, 2)).toBe(16 * 16 + 15);
    expect(smokeRoom(world, 4, 127, 2)).toBe(16 * 16 + 15);
  });
  it("stands upright over its fire and bends with the wind, wider and wider", () => {
    expect(leanAt(0)).toBe(0); expect(leanAt(1)).toBeCloseTo(LEAN, 6); expect(leanAt(0.25)).toBeLessThan(LEAN * 0.15);
    expect(widthAt(0)).toBe(FOOT); expect(widthAt(1)).toBeCloseTo(HEAD, 6); expect(TALL).toBeGreaterThan(8);
    for (let k = 0.1; k <= 1; k += 0.1) { expect(leanAt(k)).toBeGreaterThan(leanAt(k - 0.1)); expect(widthAt(k)).toBeGreaterThan(widthAt(k - 0.1)); }
  });
  it("is cut from what each style is made of, and never from many triangles", () => {
    for (const style of ["pixel", "voxel", "toon", "real"] as const) { const g = puffGeometry(style), n = (g.index?.count ?? g.getAttribute("position").count) / 3; expect(n, style).toBeGreaterThanOrEqual(2); expect(n, style).toBeLessThanOrEqual(80); }
  });
  it("rises over the camps of the land, burns at once on arrival, and dies down when its fire is put out or taken away", () => {
    for (const end of [0, makeState(BLOCK.campfire, V_DIMMED)]) {
      const { view, now } = land(), smoke = new Smoke();
      smoke.setWorld(view); smoke.step(at(FX + 12, FZ), 1 / 60);
      const fire = smoke.fires.find((f) => f.x === FX && f.y === FY && f.z === FZ);
      expect(fire, "a camp of seed 7").toBeDefined(); expect(fire!.alive).toBe(1); expect(smoke.burning).toBeLessThanOrEqual(COLUMNS);
      now.set(`${FX},${FY},${FZ}`, end);
      for (let i = 0; i < 40; i++) smoke.step(at(FX + 12, FZ), 1 / 60);
      expect(fire!.alive).toBeLessThan(1); expect(fire!.alive, "it dies down, it is not switched off").toBeGreaterThan(0);
      for (let i = 0; i < 200; i++) smoke.step(at(FX + 12, FZ), 1 / 60);
      expect(fire!.alive).toBe(0);
      smoke.dispose();
    }
  });
  it("asks the land for camps again only after a walk", () => {
    const { view, asked } = land(), smoke = new Smoke();
    smoke.setWorld(view); for (let i = 0; i < 90; i++) smoke.step(at(FX + i * 0.1, FZ), 1 / 60);
    expect(asked()).toBe(1);
    smoke.step(at(FX + 24, FZ), 1 / 60); expect(asked()).toBe(2);
    expect(FIRES.length).toBeGreaterThan(1);
    smoke.dispose();
  });
  it("rises over a campfire somebody built, found by its light, also in a world that knows no camps", () => {
    const fire = [8, 41, 8], state = makeState(BLOCK.campfire), light = (x: number, y: number, z: number): number => { const l = Math.max(0, 15 - Math.abs(x - fire[0]) - Math.abs(y - fire[1]) - Math.abs(z - fire[2])); return y < 41 ? 0 : (l << 8) | (l << 4) | l; };
    const world = { seed: 1, isLoaded: () => true, top: () => 40, light, get: (x: number, y: number, z: number) => (x === fire[0] && y === fire[1] && z === fire[2] ? state : y < 41 ? makeState(BLOCK.dirt) : 0) } as unknown as WorldView;
    const smoke = new Smoke(); smoke.setWorld(world); for (let i = 0; i < 400; i++) smoke.step(at(10, 10), 1 / 60);
    expect(smoke.fires.map((f) => [f.x, f.y, f.z])).toEqual([fire]); expect(smoke.fires[0].alive).toBe(1); smoke.dispose();
    const none = new Smoke(); none.setWorld({ seed: 1, get: () => 0 } as unknown as WorldView); none.step(at(0, 0), 1 / 60); expect(none.burning).toBe(0); none.dispose();
  });
});

describe("flames of nearby blocks", () => {
  it("lights open flames without duplicating the camp or burning through lanterns", () => {
    const lamps = [BLOCK.lantern, BLOCK.brazier, BLOCK.campfire, BLOCK.torch].map((id, x) => lampAt(x, 40, 4, makeState(id))!);
    expect(lampAt(0, 40, 4, makeState(BLOCK.brazier, V_DIMMED))).toBeNull();
    const camps = [{ x: 2, y: 40, z: 4, alive: 1 }], places = hearths(camps, lamps, 0, 40, 4);
    expect(places.map((p) => p.x)).toEqual([2.5, 1.5, 3.5]);
    expect(places[1].y).toBeCloseTo(40.65); expect(places[2].y).toBeCloseTo(40.57);
    const fires = new Hearths(COLUMNS);
    fires.lay(places);
    const meshes = (["pixel", "voxel", "toon"] as const).map((s) => fires.mesh(s));
    for (const mesh of meshes) expect(mesh.visible).toBe(true);
    fires.lay([]);
    for (const mesh of meshes) expect(mesh.visible).toBe(false);
    fires.dispose();
  });

  it("brings the closest flame into view while walking through a crowded torch room", () => {
    const smoke = new Smoke();
    smoke.setWorld({ seed: SEED, get: () => 0 } as unknown as WorldView);
    const torches = smoke["watch"];
    torches.lamps = Array.from({ length: 32 }, (_, i) => lampAt(i % 8, 80, i >> 3, makeState(BLOCK.torch))!);
    torches.lamps.push(lampAt(15, 80, 0, makeState(BLOCK.torch))!);
    torches.version++;
    const mesh = smoke["flames"].mesh("pixel"), nearest = (): number => mesh.geometry.attributes.foot.getX(0);
    smoke.step(at(0, 0), 1 / 60);
    expect(nearest()).toBe(0.5);
    smoke.step(at(15, 0), 1 / 60);
    expect(nearest()).toBe(15.5);
    smoke.dispose();
  });

  it("clears stale lights immediately when changing worlds, even before the first chunk arrives", () => {
    const watch = new LampWatch(40);
    const view = { top: () => 12, light: () => 0xfff, get: (x: number, y: number, z: number) => x === 4 && y === 13 && z === 5 ? makeState(BLOCK.brazier) : 0, isLoaded: () => true } as unknown as WorldView;
    watch.setWorld(view); watch.step(view, 4, 5);
    expect(watch.lamps).toHaveLength(1);
    const version = watch.version;
    const next = { ...view, isLoaded: () => false };
    watch.setWorld(next); watch.step(next, 4, 5);
    expect(watch.lamps).toHaveLength(0); expect(watch.version).toBeGreaterThan(version);
  });
});

describe("the drawn flames of Pixel", () => {
  it("lie in one strip, every picture sixteen by sixteen, feet first", () => {
    const strip = flameStrip(); expect(strip.length).toBe(16 * 16 * 4 * DRAWINGS.flames.frames);
    for (let f = 0; f < DRAWINGS.flames.frames; f++) { const solid = (y: number): number => { let n = 0; for (let x = 0; x < 16; x++) if (strip[((f * 16 + y) * 16 + x) * 4 + 3] > 127) n++; return n; }; expect(solid(0), `picture ${f}`).toBeGreaterThan(solid(15)); }
  });
});
