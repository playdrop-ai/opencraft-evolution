/** Two full sets of shadow maps are more than a graphics card is granted, so a style that warms behind another one gets small ones. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import type { StyleId } from "../../src/contract";
import { profileFor } from "../../src/render/core/quality";
import { StyleManager } from "../../src/render/core/style-manager";
import type { QualityProfile, RenderContext, StyleRenderer } from "../../src/render/types";

const frame = { camera: { x: 0, y: 60, z: 0, yaw: 0, pitch: 0, fov: 70 }, actors: [], drops: [], target: null, dt: 1 / 60 } as never;

async function setup(tier: "low" | "high", mobile = false, during?: (ctx: RenderContext, m: StyleManager) => void) {
  const ctx = { caps: { mobile }, nodes: { resolution: { value: new THREE.Vector2() } }, renderer: {}, breathe: async () => undefined, quality: profileFor(tier, mobile) } as unknown as RenderContext;
  /** Size of the map in each picture and in the warm-up, per style. */
  const seen: Record<string, number[]> = { pixel: [], toon: [] };
  let manager!: StyleManager;
  const style = (id: StyleId) => (): StyleRenderer => {
    let q: QualityProfile = ctx.quality;
    return { id, output: { depth: false, samples: 1, hdr: false }, scene: new THREE.Scene(), create: async () => undefined, resize: () => undefined, sleep: () => undefined, dispose: () => undefined, objectMaterial: () => new THREE.MeshBasicNodeMaterial(),
      warm: async () => { seen[id].push(q.shadowMapSize); if (id === "toon" && during) { during(ctx, manager); seen[id].push(q.shadowMapSize); } }, setQuality: (next: QualityProfile) => { q = next; }, render: () => { seen[id].push(q.shadowMapSize); } } as unknown as StyleRenderer;
  };
  manager = new StyleManager(ctx, { set() {}, present() {} } as never, { loaders: { pixel: async () => style("pixel"), toon: async () => style("toon") } });
  manager.resize(1920, 1080, 1); await manager.start("pixel"); manager.render(frame);
  await manager.prepare("toon");
  return { manager, seen, ctx };
}

describe("shadow maps of a style that warms behind another", () => {
  it("are small in the warm-up and in every unseen picture, and full once the style is shown", async () => {
    const { manager, seen } = await setup("high"), full = profileFor("high", false).shadowMapSize;
    expect(seen.pixel).toEqual([full, full]);
    expect(seen.toon.length).toBeGreaterThan(2); expect(new Set(seen.toon)).toEqual(new Set([full / 8]));
    seen.toon.length = 0; manager.request("toon"); manager.render(frame); expect(seen.toon).toEqual([full]);
  });
  it("stay small when the tier steps meanwhile", async () => {
    const { manager, seen } = await setup("high", false, (ctx, m) => { (ctx as { quality: QualityProfile }).quality = profileFor("low", false); m.qualityChanged(); }), low = profileFor("low", false).shadowMapSize;
    expect(Math.max(...seen.toon.slice(1))).toBe(low / 8);
    seen.toon.length = 0; manager.request("toon"); manager.render(frame); expect(seen.toon).toEqual([low]);
  });
  it("stay switched off on a tier without any", async () => { expect(new Set((await setup("low", true)).seen.toon)).toEqual(new Set([0])); });
});
