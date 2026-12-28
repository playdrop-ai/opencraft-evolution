/** Bodies join the first style after it is warm. What they need must be built before one of them comes near in play. */
import * as THREE from "three/webgpu";
import { expect, it } from "vitest";
import type { ActorView, FrameView, StyleId } from "../../src/contract";
import { profileFor } from "../../src/render/core/quality";
import { bodiesCast } from "../../src/render/core/shadow-beat";
import { StyleManager } from "../../src/render/core/style-manager";
import type { RenderContext, SceneLayer, StyleRenderer } from "../../src/render/types";

const far = { id: 7, kind: "cow", x: 60, y: 60, z: 0, yaw: 0 } as unknown as ActorView, camera = { x: 0, y: 61, z: 0, yaw: 0.4, pitch: 0, fov: 70 };
const named = (name: string): THREE.Mesh => { const m = new THREE.MeshBasicNodeMaterial(); m.name = name; return new THREE.Mesh(new THREE.BufferGeometry(), m); };
const frame = (actors: ActorView[]) => ({ camera, actors, drops: [], target: null, dt: 1 / 60, firstPerson: true }) as unknown as FrameView;

/** What a scene shows by its materials. */
const shown = (scene: THREE.Scene): string[] => { const list: string[] = []; scene.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m?.visible) list.push(m.name); }); return list; };

async function drawn(actors: ActorView[]) {
  const ctx = { caps: { mobile: false }, nodes: { resolution: { value: new THREE.Vector2() } }, renderer: {}, breathe: async () => undefined, quality: profileFor("high", false) } as unknown as RenderContext;
  const seen: Record<string, FrameView[]> = { pixel: [], toon: [] }, wore: string[][] = [];
  const style = (id: StyleId) => (): StyleRenderer => { const scene = new THREE.Scene(); return { id, output: { depth: false, samples: 1, hdr: false }, scene, create: async () => { scene.add(named("land")); }, warm: async () => undefined, resize: () => undefined, dispose: () => undefined, objectMaterial: () => new THREE.MeshBasicNodeMaterial(), render: (f: FrameView) => { seen[id].push(f); if (id === "pixel") wore.push(shown(scene)); } } as unknown as StyleRenderer; };
  const manager = new StyleManager(ctx, { set() {}, present() {} } as never, { loaders: { pixel: async () => style("pixel"), toon: async () => style("toon") } });
  manager.resize(1920, 1080, 1); await manager.start("pixel");
  manager.addLayer({ attach: (_: unknown, root: THREE.Object3D) => { root.add(named("skin"), named("cloth")); }, update: () => undefined } as unknown as SceneLayer);
  manager.render(frame(actors)); seen.pixel.length = wore.length = 0;
  await manager.warmRest();
  // Not in the frame that is over: three draws a shadow map once a frame, and that one has had its own.
  expect(seen.pixel).toEqual([]);
  // One material a frame, for a card that has never seen its shader takes long over it, and the true picture on top each time.
  const unseen: FrameView[] = [];
  for (const one of ["skin", "cloth"]) {
    manager.render(frame(actors)); expect(wore.splice(0)).toEqual([["land", one], ["land", "skin", "cloth"]]);
    expect(seen.pixel.pop()!.actors).toEqual(actors); unseen.push(...seen.pixel.splice(0));
  }
  manager.render(frame(actors)); expect(wore).toEqual([["land", "skin", "cloth"]]);
  return { pixel: unseen, toon: seen.toon };
}

for (const [name, actors] of [["with creatures far off", [far]], ["on an empty title", []]] as const) it(`draws a body whose shadow falls into the picture, ${name}`, async () => {
  const seen = await drawn([...actors]), sun = { x: 0.4, y: 0.8, z: 0.2 };
  for (const [id, frames] of Object.entries(seen)) {
    expect(frames.length, id).toBeGreaterThan(0);
    for (const f of frames) {
      // The styles know a frame like this by the first body in it, and draw their shadow maps for it whatever is due.
      expect(f.actors[0].id, id).toBe(-1); expect(f.actors.slice(1)).toEqual(actors);
      expect(bodiesCast(f, { x: camera.x, y: camera.y, z: camera.z }, 12, sun, 38), id).toBe(true);
    }
  }
});
