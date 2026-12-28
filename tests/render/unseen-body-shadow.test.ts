/** The stand-in body that is drawn unseen to build what bodies need must not leave its shadow in a picture that is seen. */
import * as THREE from "three/webgpu";
import { beforeEach, describe, expect, it } from "vitest";
import type { ActorView, FrameView } from "../../src/contract";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { profileFor } from "../../src/render/core/quality";
import { StyleManager } from "../../src/render/core/style-manager";
import { cameraOpen } from "../../src/render/core/surroundings";
import { TerrainStore } from "../../src/render/core/terrain";
import { vec4 } from "../../src/render/core/tsl";
import { SunShadows } from "../../src/render/styles/real/shadows";
import type { SurfaceShader } from "../../src/render/styles/real/surface";
import { ToonLight } from "../../src/render/styles/toon/light";
import { SunShadow } from "../../src/render/styles/voxel/shadow";
import type { RenderContext, SceneLayer, StyleRenderer } from "../../src/render/types";

const SUN = { x: 0.1, y: 0.93, z: 0.36 }, quality = profileFor("high", false);
/** Notes into which target something is drawn. */
class Card {
  coordinateSystem = THREE.WebGPUCoordinateSystem; autoClear = true; info = { render: { drawCalls: 0 } }; target: THREE.RenderTarget | null = null; drawn: (THREE.RenderTarget | null)[] = [];
  hasCompatibility(): boolean { return true; }
  setRenderTarget(t: THREE.RenderTarget | null): void { this.target = t; }
  getRenderTarget(): THREE.RenderTarget | null { return this.target; }
  render(): void { this.info.render.drawCalls++; this.drawn.push(this.target); }
  clear(): void { /* nothing to see */ }
}
const standIn = { id: -1, kind: "maker", x: 0, y: 40, z: -3, yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0, action: "idle", actionTime: 0, stride: 0, held: null, hurt: 0 } as unknown as ActorView;
const frame = (...actors: ActorView[]): FrameView => ({ time: 0, dt: actors.length ? 0 : 1 / 60, camera: { x: 0, y: 42, z: 0, yaw: 0, pitch: 0, fov: 70 }, sunDir: SUN, firstPerson: true, actors, drops: [], target: null, hush: 0 }) as unknown as FrameView;

let card: Card, ctx: RenderContext, store: TerrainStore, camera: THREE.PerspectiveCamera;
beforeEach(() => {
  card = new Card(); store = new TerrainStore(); cameraOpen.value = 1;
  camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 230); camera.position.set(0, 42, 0); camera.updateMatrixWorld();
  ctx = { renderer: card, caps: { backend: "webgpu", mobile: false }, quality, nodes: new FrameUniforms().nodes, terrain: store, world: null, camera } as unknown as RenderContext;
});

describe("the picture after one with a stand-in", () => {
  /** Draws until the map rests, then one picture with the stand-in and two without: which of them drew the map? */
  const after = (draw: (f: FrameView) => boolean): boolean[] => { for (let i = 0; i < 6; i++) draw(frame()); return [draw(frame(standIn)), draw(frame()), draw(frame())]; };
  /** Whether this map was drawn into. */
  const into = (map: () => THREE.RenderTarget, run: (f: FrameView) => void) => (f: FrameView): boolean => { card.drawn = []; run(f); return card.drawn.includes(map()); };

  it("has a map of its own in Voxel", () => {
    const s = new SunShadow(quality, true), plain = new THREE.MeshBasicNodeMaterial(), objects = new THREE.Scene(); s.adopt(THREE.WebGPUCoordinateSystem);
    const view = store.createView({ scene: s.scene, materials: { opaque: plain, cutout: plain }, castShadow: { opaque: true, cutout: true } });
    expect(after(into(() => s.target, (f) => { s.render(card as unknown as THREE.WebGPURenderer, f, view, camera, objects, plain); })).slice(0, 2)).toEqual([true, true]);
  });
  it("has a map of its own in Toon, and the one after that rests", () => {
    const light = new ToonLight(ctx.nodes, 0); light.setQuality(quality);
    expect(after((f) => { const due = light.follow(f, 1) !== null; if (due) light.sun.shadow.needsUpdate = false; return due; })).toEqual([true, true, false]);
  });
  it("has a map of its own in Real", () => {
    const s = new SunShadows(ctx, { coverage: () => vec4(1).x } as unknown as SurfaceShader, true), objects = new THREE.Scene(), noon = new THREE.Vector3(SUN.x, SUN.y, SUN.z).normalize();
    const near = (s as unknown as { cascades: { target: THREE.RenderTarget }[] }).cascades[0].target;
    expect(after(into(() => near, (f) => { s.update(noon, 1, objects, f, 60); })).slice(0, 2)).toEqual([true, true]);
  });
});

it("three takes the picture on screen for a new frame, or it would refuse to draw the map again", async () => {
  let id = 1; const seen: { id: number; unseen: boolean }[] = [];
  const mock = { caps: { mobile: false }, nodes: { resolution: { value: new THREE.Vector2() } }, renderer: { _nodes: { nodeFrame: { update: () => { id++; } } } }, breathe: async () => undefined, quality } as unknown as RenderContext;
  const style = (): StyleRenderer => ({ id: "toon", output: { depth: false, samples: 1, hdr: false }, scene: new THREE.Scene(), create: async () => undefined, warm: async () => undefined, resize: () => undefined, dispose: () => undefined, objectMaterial: () => new THREE.MeshBasicNodeMaterial(), render: (f: FrameView) => { seen.push({ id, unseen: f.actors[0]?.id === -1 }); } }) as unknown as StyleRenderer;
  const manager = new StyleManager(mock, { set() {}, present() {} } as never, { loaders: { toon: async () => style } });
  manager.resize(64, 64, 1); await manager.start("toon");
  manager.addLayer({ attach: (_: unknown, root: THREE.Object3D) => { root.add(new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicNodeMaterial())); }, update: () => undefined } as unknown as SceneLayer);
  await manager.warmRest(); manager.render(frame());
  expect(seen.map((s) => s.unseen)).toEqual([true, false]);
  expect(seen[1].id).toBeGreaterThan(seen[0].id);
});
