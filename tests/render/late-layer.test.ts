/** A layer that joins a style which is warm already, as the bodies do with the first one: built ahead, unseen until then. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import type { StyleId } from "../../src/contract";
import { profileFor } from "../../src/render/core/quality";
import { StyleManager } from "../../src/render/core/style-manager";
import { compileObjects } from "../../src/render/core/warmup";
import { createPixelStyle } from "../../src/render/styles/pixel";
import { createRealStyle } from "../../src/render/styles/real";
import { createToonStyle } from "../../src/render/styles/toon";
import { createVoxelStyle } from "../../src/render/styles/voxel";
import type { RenderContext, SceneLayer, StyleRenderer } from "../../src/render/types";

const camera = { x: 0, y: 61, z: 0, yaw: 0, pitch: 0, fov: 70 }, frame = { camera, actors: [], drops: [], target: null, dt: 1 / 60 } as never;
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

function setup(join?: (layer: THREE.Object3D) => Promise<void>) {
  const ctx = { caps: { mobile: false }, nodes: { resolution: { value: new THREE.Vector2() } }, renderer: {}, breathe: async () => undefined, quality: profileFor("high", false) } as unknown as RenderContext;
  let root!: THREE.Object3D; const seen: boolean[] = [];
  const style = (id: StyleId) => (): StyleRenderer => ({ id, output: { depth: false, samples: 1, hdr: false }, scene: new THREE.Scene(), create: async () => undefined, warm: async () => undefined, resize: () => undefined, dispose: () => undefined, objectMaterial: () => new THREE.MeshBasicNodeMaterial(), render: () => { seen.push(root?.visible); }, join }) as unknown as StyleRenderer;
  const manager = new StyleManager(ctx, { set() {}, present() {} } as never, { loaders: { pixel: async () => style("pixel") } });
  manager.resize(640, 360, 1);
  const layer = { attach: (_: unknown, r: THREE.Object3D) => { root = r; r.add(new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicNodeMaterial())); }, update: () => undefined } as unknown as SceneLayer;
  return { manager, layer, seen, root: () => root };
}

describe("a layer that joins a warm style", () => {
  it("is not drawn before all it needs exists, and the first body waits for that too", async () => {
    let go!: () => void; const asked: THREE.Object3D[] = [], { manager, layer, seen, root } = setup((l) => { asked.push(l); return new Promise((done) => { go = done; }); });
    await manager.start("pixel"); manager.addLayer(layer);
    expect(asked).toEqual([root()]); expect(manager.waiting).toBe(true);
    const rest = manager.warmRest(); await settle();
    manager.render(frame); expect(seen).toEqual([false]);
    go(); await rest; expect(manager.waiting).toBe(false);
    manager.render(frame); expect(seen).toEqual([false, true, true]);      // the unseen first body, then the picture
  });
  it("is shown all the same when that fails, and at once by a style that builds nothing ahead", async () => {
    const bad = setup(() => Promise.reject(new Error("no pipeline"))); await bad.manager.start("pixel"); bad.manager.addLayer(bad.layer); await settle();
    expect([bad.root().visible, bad.manager.waiting]).toEqual([true, false]);
    const none = setup(); await none.manager.start("pixel"); none.manager.addLayer(none.layer); expect([none.root().visible, none.manager.waiting]).toEqual([true, false]);
  });
  it("is part of the warm-up when it was there before, and never hidden", async () => {
    const { manager, layer, root } = setup(() => new Promise(() => undefined)); manager.addLayer(layer); await manager.start("pixel"); expect([root().visible, manager.waiting]).toEqual([true, false]);
  });
  it("is something every style can do", () => {
    for (const make of [createPixelStyle, createVoxelStyle, createToonStyle, createRealStyle]) expect(typeof (make as () => StyleRenderer)().join).toBe("function");
  });
});

it("dresses the scene in the shadow material for the call alone, so that it can be on screen meanwhile", async () => {
  const scene = new THREE.Scene(), worn = new THREE.NodeMaterial(), mesh = new THREE.Mesh(), other = new THREE.Mesh(), seen: unknown[] = []; scene.add(mesh, other);
  let go!: () => void;
  const renderer = { depth: true, getRenderTarget: () => null, setRenderTarget: () => undefined, compileAsync: (s: THREE.Scene) => { seen.push([s.overrideMaterial, [...s.children]]); return new Promise<void>((done) => { go = done; }); } };
  const all = compileObjects(renderer as never, [mesh], scene, new THREE.PerspectiveCamera(), null, () => Promise.resolve(), 1, worn);
  await settle(); expect(seen).toEqual([[worn, [mesh]]]);
  expect(scene.overrideMaterial).toBeNull(); expect(scene.children).toEqual([mesh, other]);
  go(); await all;
});
