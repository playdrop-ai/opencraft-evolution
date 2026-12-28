/** The whole layer of the actors on a stage without a graphics card, for tests of who shows in which look. */
import * as THREE from "three/webgpu";
import { uniform } from "three/tsl";
import type { ActorView, FrameView, StyleId } from "../../src/contract";
import { ActorLayer } from "../../src/actors/draw/layer";

export const stage = (mobile = false) => {
  const layer = new ActorLayer({ localId: 1, worker: false }), roots = new Map<StyleId, THREE.Group>(), context = { nodes: { time: uniform(0) } as never, lightAt: (_x: number, _y: number, _z: number, out?: THREE.Vector4) => out ?? new THREE.Vector4(1, 0, 0, 0), quality: { tier: "high" as const, mobile, viewDistance: 96, shadowDistance: 36 } };
  const add = (id: StyleId) => { const root = new THREE.Group(); roots.set(id, root); layer.attach({ id, objectMaterial: () => new THREE.MeshBasicNodeMaterial() }, root, context); };
  /** Names of the people's meshes that show, and how many corners each has. */
  const seen = (id: StyleId) => roots.get(id)!.children.filter((m) => m.visible && m.name.startsWith("people-")).map((m) => ({ part: m.name.replace(`people-${id}-`, ""), copies: ((m as THREE.Mesh).geometry as THREE.InstancedBufferGeometry).instanceCount, corners: (m as THREE.Mesh).geometry.getAttribute("position").count }));
  /** Corners of all animals that show. */
  const herd = (id: StyleId) => roots.get(id)!.children.filter((m) => m.visible && m.name === `actors-${id}`).reduce((n, m) => n + (m as THREE.Mesh).geometry.getAttribute("position").count, 0);
  return { layer, add, seen, herd, roots };
};
export const view = (time: number, actors: ActorView[], more: Partial<FrameView> = {}): FrameView => ({ time, dt: 1 / 60, dayPhase: 0.25, daylight: 1, hush: 0, camera: { x: 0, y: 1.62, z: 0, yaw: 0, pitch: 0, fov: 70 }, actors, drops: [], held: null, firstPerson: true, ...more } as unknown as FrameView);
