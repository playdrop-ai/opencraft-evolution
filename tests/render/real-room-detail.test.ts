/** The style itself in a shut room while Detail is changed in play: see real-room-standby.test.ts. What it tells its shaders and its camera is all that counts here, so the card draws nothing. */
import * as THREE from "three/webgpu";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { FrameView } from "../../src/contract";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { profileFor } from "../../src/render/core/quality";
import { TerrainStore } from "../../src/render/core/terrain";
import { createRealStyle } from "../../src/render/styles/real";
import type { BounceVolume } from "../../src/render/styles/real/bounce";
import type { RealLight } from "../../src/render/styles/real/light";
import type { QualityProfile, RenderContext, StyleOutput } from "../../src/render/types";
import { sunDirection } from "../../src/sim/clock";
import { cameraFor } from "./fire-rig";
import { NOON } from "./light-rig";
import { AHEAD, EYE, Eyes, ROOM, Site, eye, most } from "./room-rig";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Tier = QualityProfile["tier"];
vi.stubGlobal("document", { baseURI: "http://localhost/" });
afterAll(() => { vi.unstubAllGlobals(); });

describe("the style in the room under slabs, when Detail is changed in play", () => {
  const site = new Site("stone_brick_slab"), noon = { dayPhase: NOON, sunDir: sunDirection(NOON), dt: 1 / 60, time: 1, hush: 0, daylight: 1, region: "meadow", camera: { ...eye, yaw: 0, pitch: 0, fov: 70 }, underwater: false, actors: [], drops: [], target: null, held: null, firstPerson: true } as unknown as FrameView;
  async function started(tier: Tier) {
    const info = { render: { drawCalls: 0, triangles: 0 } }, known: Record<PropertyKey, unknown> = { info, coordinateSystem: THREE.WebGPUCoordinateSystem, library: { getLightNodeClass: () => true }, autoClear: true, opaque: true, transparent: true, getRenderTarget: () => null, getClearColor: (c: THREE.Color) => c, getClearAlpha: () => 1, hasFeature: () => true, hasCompatibility: () => true, shadowMap: { enabled: true, type: THREE.PCFShadowMap } };
    const renderer = new Proxy(known, { get: (t, k) => (k in t ? t[k] : () => undefined) }), camera = cameraFor({ eye: EYE, at: AHEAD }), level = site.level(EYE);
    const ctx = { renderer, caps: { backend: "webgpu", compute: true, mobile: false, hdr: false }, quality: profileFor(tier, false), nodes: new FrameUniforms().nodes, terrain: new TerrainStore(), world: site.view, camera, lightAt: (_x: number, _y: number, _z: number, out = new THREE.Vector4()) => out.set(level, 0, 0, 0), breathe: async () => undefined, compile: async () => undefined } as unknown as RenderContext & { quality: unknown };
    const style = createRealStyle(); await style.create(ctx); style.resize(64, 36); const target = { target: new THREE.RenderTarget(64, 36), clip: null } as StyleOutput, deps = (style.scene.children.find((o) => (o as any).isRealLight) as RealLight).deps;
    return { style, deps, tune: (next: Tier) => { ctx.quality = profileFor(next, false) as never; style.setQuality!(ctx.quality as never); }, frame: (n = 1) => { for (let i = 0; i < n; i++) style.render(noon, target); }, sweeps: () => style.stats!().roomSweeps as number, open: () => (deps.openness as unknown as { value: number }).value };
  }
  it.each(["high", "medium"] as const)("it stays dark on low settings from the very next frame on, as often as they are changed, and the camera does not open for the day: %s", async (tier) => {
    expect(site.level(EYE)).toBeGreaterThan(0.7); const one = await started(tier), volume = one.deps.bounce as BounceVolume; one.frame(90); expect(volume.share.value).toBe(1); expect(one.sweeps()).toBe(0); expect(one.open()).toBeLessThan(0.05); const eyes = new Eyes(site, one.deps);
    // Reflect placed lights in metal unless they're already counted by the
    // individual lamp pass. High keeps its pipeline even after switching to Low.
    const reflection = vi.spyOn(one.deps.around!, "update");
    for (let round = 0; round < 2; round++) {
      one.tune("low"); one.frame(); expect(volume.share.value).toBe(0); expect(one.sweeps()).toBeGreaterThan(0); expect(most(eyes.see())).toBeLessThan(0.05); expect(most(eyes.see(ROOM, 1))).toBeLessThan(0.05); one.frame(60); expect(one.open()).toBeLessThan(0.05); expect(most(eyes.see())).toBeLessThan(0.05);
      expect(reflection.mock.lastCall?.[5]).toBeDefined();
      one.tune(tier); one.frame(120); expect(volume.share.value).toBe(1); expect(volume.room.share.value).toBe(0); expect(one.sweeps()).toBe(0); expect(one.open()).toBeLessThan(0.05);
      expect(reflection.mock.lastCall?.[5] === undefined).toBe(volume.lampsApart);
    }
    reflection.mockRestore();
    one.style.dispose();
  }, 60_000);
});
