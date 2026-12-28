/** Toon at night and in the leaves: every lamp has its own small halo; lamps that stand together share a road on the water; crowns grow leaves on what is open. */
import { describe, expect, it } from "vitest";
import * as THREE from "three/webgpu";
import { makeState, type WorldView } from "../../src/contract";
import { BLOCK } from "../../src/content/blocks";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { profileFor } from "../../src/render/core/quality";
import { LightsOnWater, campsOf, clearBetween } from "../../src/render/core/camps";
import { LEAFY, crownReach, gather } from "../../src/render/styles/toon/foliage";
import { Halos, SMALL } from "../../src/render/styles/toon/halo";
import { ToonLight } from "../../src/render/styles/toon/light";
import type { Lamp } from "../../src/render/styles/toon/scan";

const lamp = (x: number, y: number, z: number, size = 1.5, warm = true): Lamp => ({ x, y, z, r: warm ? 1 : 0.2, g: 0.8, b: warm ? 0.5 : 1, size, id: BLOCK.torch });
const camp = [lamp(0, 42, 0), lamp(3, 42, 1), lamp(1, 42, 4), lamp(4, 42, 3)], rock = makeState(BLOCK.stone);

describe("Toon's camps", () => {
  it("are lamps that stand together; flowers and cold light are none", () => {
    expect(campsOf([...camp, lamp(40, 42, 0)]).map((c) => c.n)).toEqual([4, 1]);
    expect(campsOf([lamp(0, 42, 0, 0.7), lamp(1, 42, 0, 1.5, false)])).toEqual([]);
  });
  it("wear a small halo each, round their own flames, and only a Waylamp a large one", () => {
    const light = new ToonLight(new FrameUniforms().nodes, 0); light.setQuality(profileFor("high", false));
    const h = new Halos(new FrameUniforms().nodes, light, 24); h.sync([...camp, lamp(20, 42, 0, 3.2)], 1, new THREE.Vector3(30, 42, 0), { top: () => 41 });
    const g = h.mesh.geometry as THREE.InstancedBufferGeometry, at = g.getAttribute("haloAt"), sizes = Array.from({ length: g.instanceCount }, (_, i) => at.getW(i));
    expect(sizes.map((s) => +s.toFixed(3))).toEqual([...camp.map(() => +(1.5 * SMALL).toFixed(3)), 3.2]);
  });
});

describe("Toon's roads of light on the water", () => {
  const open = { get: () => 0, top: () => 41 } as unknown as WorldView, wall = { get: (x: number) => (x === 20 ? rock : 0), top: () => 41 } as unknown as WorldView;
  const shown = (l: LightsOnWater): number => l.spots.filter((s) => s.w > 0.1).length, eye = { x: 40, y: 42, z: 2 };
  const look = (world: WorldView, yaw: number): LightsOnWater => { const l = new LightsOnWater(); for (let i = 0; i < 30; i++) l.update(camp, 1, eye, yaw, world, 0.1); return l; };
  it("lead to a camp the player looks at", () => {
    const l = look(open, Math.PI / 2); expect(shown(l)).toBe(1);
    const s = l.spots.find((p) => p.w > 0.1)!; expect(s.x).toBeCloseTo(2); expect(s.z).toBeCloseTo(2);
  });
  it("are not there for a camp behind his back, nor for one behind a hill", () => {
    expect(shown(look(open, -Math.PI / 2))).toBe(0); expect(shown(look(wall, Math.PI / 2))).toBe(0);
    expect(clearBetween(open, eye, { x: 2, y: 42, z: 2 })).toBe(true); expect(clearBetween(wall, eye, { x: 2, y: 42, z: 2 })).toBe(false);
  });
});

describe("Toon's crowns", () => {
  // One leaf side at 5, 60, 0, once for each of the six faces, and one far off.
  const word = (x: number, face: number): number => x | (60 << 10) | (face << 17) | (1 << 20), leaves = Uint32Array.from([0, 1, 2, 3, 4, 5].flatMap((f) => [word(5, f), 0xf000]).concat([word(31, 1), 0xf000]));
  const plots = [{ x: 0, z: 0, id: 1, leaves }], all = (): boolean => true, faces = (w: number[]): number[] => w.filter((_, i) => i % 4 === 1).map((v) => v & 7);
  it("carry several leaves a side close by and one far off", () => {
    const count = (x: number): number => faces(gather([{ ...plots[0], leaves: Uint32Array.from([word(5, 1), 0xf000]) }], { x, y: 60.5, z: 0.5 }, crownReach(profileFor("high", false)), all).words).length;
    expect(count(2)).toBeGreaterThanOrEqual(4); expect(count(-60)).toBe(1); expect(count(-200)).toBe(0);
  });
  it("grow none on sides that look away, and draw the near ones first", () => {
    const { words, ox } = gather(plots, { x: -10, y: 60.5, z: 0.5 }, [84], all), xs = words.filter((_, i) => i % 4 === 0).map((w) => (w & 1023) - 512 + ox);
    expect(faces(words)).not.toContain(0); expect(faces(words)).toContain(1); expect(xs[0]).toBe(5); expect(xs[xs.length - 1]).toBe(31);
  });
  it("cost a phone less than half of what a desktop draws, and grow on every kind of tree", () => {
    const sum = (r: readonly number[]): number => r.reduce((n, d) => n + d * d, 0);
    expect(sum(crownReach(profileFor("medium", true)))).toBeLessThan(sum(crownReach(profileFor("high", false))) / 2);
    expect([...LEAFY]).toEqual([1, 2, 3]);
  });
});
