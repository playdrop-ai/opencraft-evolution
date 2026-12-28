/** The player on the pack page: painted only when something changed, in the look and the armor that are on, never in the body of another look. */
import * as THREE from "three/webgpu";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StyleId, Worn } from "../../src/contract";
import { LEVEL, Wardrobe } from "../../src/actors/people/cast";
import { Mirror, type Sitter } from "../../src/actors/people/mirror";
import { serve } from "./people-kit";

vi.setConfig({ testTimeout: 60_000 });
const NONE: Worn = [null, null, null, null], sitter = (o: Partial<Sitter> = {}): Sitter => ({ worn: NONE, held: null, offhand: null, lookX: 0, lookY: 0, ...o });
/** A canvas that only counts what is put on it. */
const paper = () => { const put = vi.fn(); return { put, canvas: { width: 18, height: 34, dataset: {}, style: {}, isConnected: true, getContext: () => ({ putImageData: put }) } as unknown as HTMLCanvasElement }; };
const settled = () => new Promise((r) => setTimeout(r, 30));

beforeEach(() => { serve(); vi.stubGlobal("ImageData", class { data: Uint8ClampedArray; constructor(readonly width: number, readonly height: number) { this.data = new Uint8ClampedArray(width * height * 4); } }); });
afterEach(() => { vi.unstubAllGlobals(); });

/** What stood in the scene each time a picture was taken. */
const stand = async (...looks: StyleId[]) => {
  const wardrobe = new Wardrobe(() => false); for (const l of looks) await wardrobe.want("player", LEVEL[l]);
  const taken: string[][] = [], mirror = new Mirror(wardrobe, (scene: THREE.Scene, _camera: THREE.Camera, target: THREE.RenderTarget) => { const parts: string[] = []; scene.traverse((o) => { if (o.name.startsWith("people-") && o.visible) parts.push(o.name); }); taken.push(parts); return Promise.resolve(new Uint8Array(target.width * target.height * 4)); });
  return { mirror, taken };
};

describe("the figure in the pack", () => {
  it("is there once it is painted, and is not painted again as long as nothing changes", async () => {
    const { mirror, taken } = await stand("voxel"), { canvas, put } = paper();
    expect(mirror.show(canvas, "voxel", sitter())).toBe(false); await settled();
    expect(taken).toEqual([["people-voxel-player-near"]]); expect(put).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 20; i++) expect(mirror.show(canvas, "voxel", sitter({ lookX: 0.01 }))).toBe(true);
    await settled(); expect(taken.length).toBe(1); expect(put).toHaveBeenCalledTimes(1); mirror.dispose();
  });
  it("puts on what is worn, and ends with what was asked for last", async () => {
    const { mirror, taken } = await stand("pixel"), { canvas } = paper();
    mirror.show(canvas, "pixel", sitter({ lookX: -9 })); mirror.show(canvas, "pixel", sitter({ worn: ["iron_helmet", null, null, null] })); await settled();
    expect(taken.length).toBe(2); expect(taken[1]).toContain("people-pixel-player-mail"); mirror.dispose();
  });
  it("waits for the body of its own look and does not borrow that of another", async () => {
    const { mirror, taken } = await stand("pixel"), { canvas } = paper();
    expect(mirror.show(canvas, "toon", sitter())).toBe(false); await settled(); expect(taken).toEqual([]);
    expect(mirror.show(canvas, "pixel", sitter())).toBe(false); await new Promise((r) => setTimeout(r, 400));
    expect(mirror.show(canvas, "pixel", sitter())).toBe(true); expect(mirror.show(canvas, "toon", sitter())).toBe(false); mirror.dispose();
  });
});
