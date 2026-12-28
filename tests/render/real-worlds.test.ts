/** The light tracer of Real keeps its own copy of the blocks. It must hold what stands in the world on screen, and nothing else. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { HEIGHT, makeState, type WorldView } from "../../src/contract";
import { BLOCK } from "../../src/content/blocks";
import { BounceVolume } from "../../src/render/styles/real/bounce";
import { buildLooks } from "../../src/render/styles/real/looks";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { Occupancy } from "../../src/render/styles/real/occupancy";
import { skyOn } from "./real-sky";
import { uniform } from "../../src/render/core/tsl";
import type { RenderContext } from "../../src/render/types";

const STONE = makeState(BLOCK.stone);
/** Flat ground with whatever is put on it, and a true answer to how high a column is. */
function land(ground: number) {
  const cells = new Map<string, number>(), gone = new Set<number>();
  const get = (x: number, y: number, z: number): number => (gone.has(x >> 4) ? 0 : cells.get(`${x},${y},${z}`) ?? (y >= 0 && y <= ground ? STONE : 0));
  const top = (x: number, z: number): number => { if (gone.has(x >> 4)) return 0; for (let y = HEIGHT - 1; y > 0; y--) if (get(x, y, z)) return y; return 0; };
  const view = { get, top, light: () => 0xf000, isLoaded: (x: number) => !gone.has(x >> 4) } as unknown as WorldView;
  return { view, gone, put: (x: number, y: number, z: number, s: number) => void cells.set(`${x},${y},${z}`, s) };
}
const load = (o: Occupancy, view: WorldView): Occupancy => { for (let i = 0; i < 40; i++) o.follow(view, 0, 0, 8); return o; };
/** Cells that stop light in the tracer and are air in the world, close to the middle. */
const ghosts = (o: Occupancy, view: WorldView): number => { let n = 0; for (let z = -40; z < 40; z++) for (let x = -40; x < 40; x++) for (let y = 0; y < HEIGHT; y++) if (o.idAt(x, y, z) && !view.get(x, y, z)) n++; return n; };

describe("the blocks that the light tracer holds", () => {
  it("are those of the new world after a change of world", () => {
    const old = land(60), now = land(40); old.put(3, 61, 3, makeState(BLOCK.lantern)); now.put(5, 41, 5, STONE);
    const o = load(new Occupancy(), old.view); o.takeRanges(); expect(o.nearestLamps(0, 61, 0, 16)).toHaveLength(1);
    const lamps = o.lampVersion;
    load(o, now.view);
    expect(ghosts(o, now.view)).toBe(0); expect(o.idAt(5, 41, 5)).toBe(BLOCK.stone);
    expect(o.march(0.5, 50.5, 0.5, 1, 0, 0, 40), "no wall of the old world").toBeNull();
    expect(o.nearestLamps(0, 61, 0, 16)).toHaveLength(0); expect(o.lampVersion).toBeGreaterThan(lamps);
    expect(o.takeRanges().reduce((n, r) => n + r.count, 0), "and the graphics card hears of it").toBeGreaterThan(0);
  });
  it.each([["after its mesh was rebuilt", true], ["without being told", false]])("go with a tower that is taken down in one go, far from the player, %s", (_, told) => {
    const w = land(40), tower = (s: number): void => { for (let y = 41; y < 55; y++) for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) w.put(24 + i, y, 20 + k, s); };
    tower(STONE); const o = load(new Occupancy(), w.view); expect(o.idAt(25, 54, 21)).toBe(BLOCK.stone);
    tower(0); if (told) o.rebuilt(0, 0, 32);
    // A strip of land a frame: 512 frames for all of it. Ground that was just rebuilt goes first.
    for (let f = 0; f < (told ? 20 : 512); f++) o.findEdits(w.view, 0, 42, 0, f, () => undefined);
    expect(ghosts(o, w.view)).toBe(0);
  });
  it("stay while a piece of land is away for a moment", () => {
    const w = land(40), o = load(new Occupancy(), w.view); w.gone.add(1); o.rebuilt(16, 0, 16);
    for (let f = 0; f < 512; f++) o.findEdits(w.view, 0, 42, 0, f, () => undefined);
    expect(o.idAt(20, 30, 5)).toBe(BLOCK.stone);
  });
});

it("starts the bounced light over in another world", () => {
  const eye = new THREE.Vector3(0.5, 62, 0.5), a = land(60), b = land(40); a.put(3, 61, 3, makeState(BLOCK.lantern));
  const ctx = { world: a.view, renderer: { compute: () => undefined } } as unknown as { world: WorldView };
  const volume = new BounceVolume(ctx as unknown as RenderContext, skyOn(buildNoiseTexture()), buildLooks().mean, uniform(1), true);
  for (let i = 0; i < 80; i++) volume.update(eye, 1 / 60);
  expect(volume.share.value).toBe(1);
  ctx.world = b.view; volume.update(eye, 1 / 60);
  expect(volume.share.value, "light of the old world").toBe(0); expect(ghosts(volume.occupancy, b.view)).toBe(0);
  for (let i = 0; i < 120; i++) volume.update(eye, 1 / 60);
  expect(volume.share.value).toBe(1); expect(volume.occupancy.idAt(30, 40, 30)).toBe(BLOCK.stone);
  volume.dispose();
});
