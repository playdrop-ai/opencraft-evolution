/** A phone that is turned, or whose resolution steps, while one style wipes over another. */
import * as THREE from "three/webgpu";
import { describe, expect, it, vi } from "vitest";
import type { StyleId } from "../../src/contract";
import { profileFor } from "../../src/render/core/quality";
import { StyleManager } from "../../src/render/core/style-manager";
import type { RenderContext, StyleRenderer } from "../../src/render/types";

const frame = { camera: { x: 0, y: 60, z: 0, yaw: 0, pitch: 0, fov: 70 }, actors: [], drops: [], target: null, dt: 1 / 60 } as never;

/** Keeps book of which target has a picture: a new size empties it, a drawing fills it. */
async function setup(mobile: boolean) {
  const filled = new Set<THREE.Texture>(), empty: string[] = [], done: StyleId[] = [], ctx = { caps: { mobile }, nodes: { resolution: { value: new THREE.Vector2() } }, renderer: {}, breathe: async () => undefined, quality: profileFor("medium", mobile) } as unknown as RenderContext;
  const style = (id: StyleId) => (): StyleRenderer => ({ id, output: { depth: false, samples: 1, hdr: false }, scene: new THREE.Scene(), create: async () => undefined, warm: async () => undefined, resize: () => undefined, render: (_f: unknown, out: { target: THREE.RenderTarget }) => {
    if (!filled.has(out.target.texture)) { filled.add(out.target.texture); const drop = () => { filled.delete(out.target.texture); out.target.removeEventListener("dispose", drop); }; out.target.addEventListener("dispose", drop); }
  }, objectMaterial: () => new THREE.MeshBasicNodeMaterial(), dispose: () => undefined }) as unknown as StyleRenderer;
  const seen: { to: string; from: string | null; size: number[] | null }[] = [];
  const manager = new StyleManager(ctx, { set: (to: THREE.Texture, from: THREE.Texture | null) => {
    for (const t of [to, from]) if (t && !filled.has(t)) empty.push(t.name);
    seen.push({ to: to.name, from: from?.name ?? null, size: from ? [(from.image as { width: number }).width, (from.image as { height: number }).height] : null });
  }, present() {} } as never, { loaders: { pixel: async () => style("pixel"), real: async () => style("real") }, onSwitched: (id) => done.push(id) });
  manager.resize(844, 390, 1); await manager.start("pixel"); manager.render(frame);
  await manager.prepare("real"); manager.render(frame); seen.length = 0;
  return { manager, empty, done, seen };
}

describe("a wipe on a phone", () => {
  it("ends at once when the phone is turned, and never shows a picture that is gone", async () => {
    const { manager, empty, done, seen } = await setup(true);
    expect(manager.request("real")).toBe(true);
    manager.render(frame); manager.render(frame); expect(seen.at(-1)).toMatchObject({ to: "out-real", from: "out-pixel" });
    manager.resize(390, 844, 1);
    expect([manager.switching, manager.active, done]).toEqual([false, "real", ["real"]]);
    for (let i = 0; i < 30; i++) manager.render(frame);
    expect(empty).toEqual([]); expect(seen.at(-1)).toMatchObject({ to: "out-real", from: null }); expect(done).toEqual(["real"]);
  });
  it("goes on when only the resolution steps, with the old picture as sharp as it was", async () => {
    const { manager, empty, done, seen } = await setup(true);
    manager.request("real"); manager.render(frame); manager.resize(844, 390, 0.7);
    for (let i = 0; i < 30; i++) manager.render(frame);
    expect(empty).toEqual([]); expect(done).toEqual(["real"]);
    expect(seen.filter((s) => s.from).length).toBeGreaterThan(5); expect(new Set(seen.filter((s) => s.from).map((s) => `${s.size}`))).toEqual(new Set(["844,390"]));
  });
  it("comes back in the new size afterwards", async () => {
    const { manager, seen, empty } = await setup(true);
    manager.request("real"); manager.render(frame); manager.resize(390, 844, 0.5); manager.render(frame);
    manager.request("pixel"); expect([manager.picture()!.width, manager.picture()!.height]).toEqual([195, 422]);
    manager.render(frame); expect(seen.at(-1)).toMatchObject({ to: "out-pixel", from: "out-real" }); expect(empty).toEqual([]);
  });
});

describe("a wipe with two live pictures", () => {
  it("goes on through any change of size, at any moment of it", async () => {
    for (let at = 0; at < 24; at++) {
      const { manager, empty, done } = await setup(false); vi.spyOn(performance, "now");
      manager.request("real");
      for (let i = 0; i < 30; i++) { if (i === at) manager.resize(1000, 600, 0.8); manager.render(frame); }
      expect(empty, `after ${at} pictures`).toEqual([]); expect(done).toEqual(["real"]);
    }
  });
});
