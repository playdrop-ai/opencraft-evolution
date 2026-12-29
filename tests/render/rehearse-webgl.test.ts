/** On WebGL 2 a shader is finished when it is first drawn with, and the picture on screen waits for it. So a rehearsal goes in small steps. */
import * as THREE from "three/webgpu";
import { expect, it } from "vitest";
import type { StyleId } from "../../src/contract";
import { profileFor } from "../../src/render/core/quality";
import { StyleManager } from "../../src/render/core/style-manager";
import { workDone } from "../../src/render/core/work-clock";
import type { RenderContext, StyleRenderer } from "../../src/render/types";
import { SurfaceAtlas } from "../../src/render/styles/real/atlas";

const frame = { camera: { x: 0, y: 60, z: 0, yaw: 0, pitch: 0, fov: 70 }, actors: [], drops: [], target: null, dt: 1 / 60 } as never;
/** A graphics card that is done when the test says so. */
function slowCard() {
  const card = { busy: false, early: 0 };
  return { card, backend: { gl: { SIGNALED: 1, fenceSync: () => ({}), flush: () => undefined, isContextLost: () => false, getSyncParameter: () => (card.busy ? 0 : 1), deleteSync: () => undefined } } };
}
const pause = () => new Promise<void>((done) => setTimeout(done, 12));

function setup() {
  const pictures: string[][] = [], { card, backend: made } = slowCard();
  const ctx = { caps: { mobile: false, backend: "webgl2" }, nodes: { resolution: { value: new THREE.Vector2() } }, renderer: { backend: made }, live: true, finished: () => workDone({ backend: made } as never), breathe: async () => undefined, quality: profileFor("medium", false) } as unknown as RenderContext;
  const style = (id: StyleId) => (): StyleRenderer => {
    const scene = new THREE.Scene();
    for (const name of ["land", "plants", "water", "glass"]) { const m = new THREE.MeshBasicNodeMaterial(); m.name = name; scene.add(new THREE.Mesh(new THREE.BufferGeometry(), m), new THREE.Mesh(new THREE.BufferGeometry(), m)); }
    const unused = new THREE.MeshBasicNodeMaterial(); unused.name = "unused"; unused.visible = false; scene.add(new THREE.Mesh(new THREE.BufferGeometry(), unused));
    const fluids = new THREE.Scene();
    fluids.add(new THREE.Mesh(new THREE.BufferGeometry(), (scene.children[0] as THREE.Mesh).material));
    const wave = new THREE.MeshBasicNodeMaterial(); wave.name = "foam";
    fluids.add(new THREE.Mesh(new THREE.BufferGeometry(), wave));
    const glow = new THREE.MeshBasicNodeMaterial(); glow.name = "glow";
    const post = new THREE.QuadMesh(glow);
    return {
      warmScenes: () => [fluids, post],
      id, scene, output: { depth: false, samples: 1, hdr: false }, create: async () => undefined, warm: async () => undefined, resize: () => undefined, dispose: () => undefined, objectMaterial: () => new THREE.MeshBasicNodeMaterial(),
      render: () => {
        if (id !== "toon") return;
        if (card.busy) card.early++;
        const seen = new Set<string>();
        for (const root of [scene, fluids, post]) root.traverse((o) => {
          const m = (o as THREE.Mesh).material as THREE.Material | undefined;
          if (m?.visible) seen.add(m.name);
        });
        pictures.push([...seen]); card.busy = true;
      },
    } as unknown as StyleRenderer;
  };
  const manager = new StyleManager(ctx, { set() {}, present() {} } as never, { loaders: { pixel: async () => style("pixel"), toon: async () => style("toon") } });
  return { manager, pictures, card };
}

it("draws one new material at a time on WebGL 2, and is ready only when the graphics card is through", async () => {
  const { manager, pictures, card } = setup();
  manager.resize(800, 600, 1); await manager.start("pixel"); manager.render(frame);
  let ready = false; const work = manager.prepare("toon").then(() => { ready = true; });
  for (let i = 0; i < 60 && !ready; i++) { await pause(); expect(ready && card.busy, "ready while the card still works").toBe(false); card.busy = false; }
  await work;
  expect(card.early, "pictures handed over while the card was busy").toBe(0);
  const known = new Set<string>();
  for (const seen of pictures) { expect(seen.filter((m) => !known.has(m)).length, seen.join()).toBeLessThanOrEqual(1); for (const m of seen) known.add(m); }
  expect(pictures[0], "first what a style draws besides its scene").toEqual([]);
  const all = ["land", "plants", "water", "glass", "foam", "glow"];
  expect(pictures.slice(1, -2).flat(), "only one turn for a material shared by two scenes").toEqual(all);
  expect(pictures.slice(-2), "at the end the whole picture, and nothing that was hidden").toEqual([all, all]);
});
it("paints the surfaces of Real one by one on WebGL 2", async () => {
  const { card, backend } = slowCard(), known = new Set<string>();
  const render = (quad: THREE.QuadMesh): void => {
    const { name } = quad.material as THREE.Material;
    if (known.has(name)) return;
    known.add(name); if (card.busy) card.early++; card.busy = true;
  };
  const renderer = { backend, autoClear: true, getRenderTarget: () => null, setRenderTarget: () => undefined, render };
  const atlas = new SurfaceAtlas(256, 1);
  let done = false;
  const work = atlas.bake({ caps: { backend: "webgl2" }, renderer, live: true, finished: () => workDone(renderer as never), compile: async () => undefined, breathe: async () => undefined } as unknown as RenderContext, () => undefined).then(() => { done = true; });
  for (let i = 0; i < 400 && !done; i++) { await pause(); card.busy = false; }
  await work;
  expect(known.size).toBe(atlas.names.length + 1); expect(card.early).toBe(0);
});
