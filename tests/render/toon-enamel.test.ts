/** Toon: hours of the day without grey, a sky that opens with a low sun, the lake under a roof. */
import { describe, expect, it } from "vitest";
import * as THREE from "three/webgpu";
import { makeState, type FrameView, type WorldView } from "../../src/contract";
import { BLOCK } from "../../src/content/blocks";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { cameraOpen } from "../../src/render/core/surroundings";
import { profileFor } from "../../src/render/core/quality";
import { ToonLight } from "../../src/render/styles/toon/light";
import { WorldScan } from "../../src/render/styles/toon/scan";

const frame = (dayPhase: number, high: number, daylight: number, hush = 0): FrameView => ({
  time: 0, dt: 0.016, dayPhase, sunDir: new THREE.Vector3(Math.sqrt(1 - high * high), high, 0), daylight, hush, underwater: false, region: "", camera: { x: 0, y: 50, z: 0, yaw: 0, pitch: 0, fov: 70 },
  actors: [], drops: [], target: null, held: null, firstPerson: true,
});
const light = new ToonLight(new FrameUniforms().nodes, 0);
light.setQuality(profileFor("high", false));
/** Red, green, blue as they stand on screen, 0..255. */
const swatch = (name: keyof ToonLight["tint"]): [number, number, number] => { const c = new THREE.Color().copy(light.tint[name].value as THREE.Color).convertLinearToSRGB(); return [c.r * 255, c.g * 255, c.b * 255]; };
const chroma = (c: readonly number[]): number => Math.max(...c) - Math.min(...c), luma = (c: readonly number[]): number => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;

describe("Toon's hours", () => {
  it("meet where one day ends and the next begins", () => {
    for (const name of Object.keys(light.tint) as Array<keyof ToonLight["tint"]>) {
      light.update(frame(0.99999, 0.02, 0.4), 128); const late = swatch(name);
      light.update(frame(0, 0.02, 0.4), 128); const early = swatch(name);
      late.forEach((v, i) => expect(Math.abs(v - early[i]), `${name} ${i}`).toBeLessThan(1));
    }
  });
  it("have no grey in the sky while the sun is low: three clear bands", () => {
    for (const at of [0, 0.03, 0.452, 0.47, 0.485, 0.5]) {
      light.update(frame(at, 0.1, 0.8), 128);
      for (const name of ["horizon", "haze", "zenith"] as const) expect(chroma(swatch(name)), `${name} at ${at}`).toBeGreaterThan(55);
    }
  });
  it("keep the noon sky below the white of its clouds", () => {
    light.update(frame(0.25, 0.95, 1), 128);
    expect(luma(swatch("horizon"))).toBeLessThan(218);
    // Far hills take the colour of the middle sky and stand against the pale band behind them.
    expect(luma(swatch("horizon")) - luma(swatch("haze"))).toBeGreaterThan(20);
  });
  it("open the window of the sky with a low sun only", () => {
    const low = (f: FrameView): number => { light.update(f, 128); return light.low.value as number; };
    expect(low(frame(0.25, 0.95, 1))).toBe(0);
    expect(low(frame(0.48, 0.1, 0.8))).toBe(1);
    expect(low(frame(0.75, 0.9, 0.05))).toBe(0);
  });
});

describe("a cave in Toon", () => {
  const lamp = (f: FrameView, open: number): number => { cameraOpen.value = open; light.update(f, 128); cameraOpen.value = 1; return light.lamp.value as number; };
  it("is lit by its lamps alike at noon and at midnight, while outside they show at night", () => {
    const noon = frame(0.25, 0.95, 1), night = frame(0.75, 0.9, 0.05);
    expect(lamp(noon, 0)).toBeCloseTo(lamp(night, 0), 9);
    expect(lamp(night, 1)).toBeGreaterThan(lamp(noon, 1) * 3);
  });
});

describe("Toon's glowing lake", () => {
  // Ground at 60. Under its roof a hall from 11 to 30 with a lake three blocks deep, a crystal before the player and one behind.
  const rock = makeState(BLOCK.stone), spring = makeState(BLOCK.glowspring), warm = makeState(BLOCK.glow_crystal), cold = makeState(BLOCK.diamond_ore);
  const pillar = (x: number, z: number, px: number, pz: number, y: number): boolean => x === px && z === pz && y >= 15 && y < 21;
  const get = (x: number, y: number, z: number): number => (y > 60 ? 0 : y > 30 || y < 11 ? rock : y <= 13 ? spring : pillar(x, z, 8, -4, y) ? warm : pillar(x, z, 8, 20, y) ? cold : 0);
  const world = { isLoaded: () => true, top: () => 60, get, light: (_x: number, y: number) => (y >= 11 && y <= 13 ? 0x0bd : y > 13 && y < 31 ? Math.max(0, 13 - (y - 13)) * 0x011 : y > 60 ? 0xf000 : 0) } as unknown as WorldView;
  const scan = new WorldScan(16, 16, 24, 0.6);
  const walk = (yaw: number): void => { for (let i = 0; i < 11; i++) scan.update(world, 8, 8, 25, yaw); };
  const look = (yaw: number): number => { walk(yaw); return scan.mirrored.kind[0].x; };
  it("has its depth in the map of the water, although a roof stands over it", () => {
    walk(0);
    const bytes = scan.water.texture.image.data as Uint8Array, size = scan.water.size, o = (8 * size + 8) * 4;
    expect(bytes[o] / 16).toBeCloseTo(3, 1); expect(bytes[o + 1]).toBe(14);
  });
  it("mirrors the crystals the player looks at first", () => {
    expect(look(0)).toBe(BLOCK.glow_crystal);
    expect(look(Math.PI)).toBe(BLOCK.diamond_ore);
    expect([scan.mirrored.place[0].z, scan.mirrored.place[0].w]).toEqual([15, 21]);
  });
});

