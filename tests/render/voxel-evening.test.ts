/** What the painter of the Voxel style promised: gold evenings with shadows that fit, and a sun map that holds every caster in sight. */
import { readFileSync } from "node:fs";
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import type { FrameView } from "../../src/contract";
import { profileFor } from "../../src/render/core/quality";
import { LOW_SUN, SunShadow, shadowUnseen } from "../../src/render/styles/voxel/shadow";

const source = (file: string) => readFileSync(new URL(`../../src/render/styles/voxel/${file}`, import.meta.url), "utf8");
describe("an evening in Voxel", () => {
  it("throws shadows from where the light on the land comes from, and never flatter than they can be read", () => {
    const shadow = new SunShadow(profileFor("high", false), true), sun = { x: -0.93, y: 0.12, z: 0.34 };
    const view = { cull: () => undefined } as never, renderer = { autoClear: true, setRenderTarget: () => undefined, render: () => undefined, clear: () => undefined } as never;
    const frame = { time: 0, dt: 1 / 60, camera: { x: 0, y: 50, z: 0, yaw: 0, pitch: 0, fov: 70 }, sunDir: sun, actors: [], drops: [], firstPerson: true, hush: 0 } as unknown as FrameView;
    shadow.render(renderer, frame, view, new THREE.PerspectiveCamera(), new THREE.Scene(), new THREE.Material());
    const from = shadow.camera.getWorldDirection(new THREE.Vector3()).negate(), want = new THREE.Vector3(sun.x, LOW_SUN, sun.z).normalize();
    expect(from.distanceTo(want)).toBeLessThan(0.01);
    // Several blocks long over a step, and still short enough that light falls between two trees.
    const length = Math.hypot(from.x, from.z) / from.y;
    expect(length).toBeGreaterThan(1.5); expect(length).toBeLessThan(3);
    shadow.dispose();
  });
  it("shades the land by the same light as its shadows", () => {
    expect(source("shade.ts")).toMatch(/keyDir = .*max\(n\.sunDir\.y, LOW_SUN\)/);
    expect(source("shadow.ts")).toMatch(/Math\.max\(LOW_SUN,/);
  });
});

describe("Voxel's sun map", () => {
  const eye = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 208), light = new THREE.Vector3(-0.93, LOW_SUN, 0.34).normalize(), view = new THREE.Frustum();
  /** Looks toward the evening sun (yaw 90 degrees) or away from it. */
  const look = (yaw: number) => { eye.position.set(0, 50, 0); eye.rotation.set(0, yaw, 0, "YXZ"); eye.updateMatrixWorld(); view.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse)); };
  const unseen = (x: number, z: number) => shadowUnseen(view, eye.position, new THREE.Vector3(x, 48, z), 14, light);
  it("leaves out land whose shadow falls behind the player, and nothing else", () => {
    look(Math.PI / 2);                                   // toward the sun: shadows run toward the player and past him
    expect(unseen(60, 0)).toBe(true);
    expect(unseen(-40, 0)).toBe(false); expect(unseen(0, 0)).toBe(false);
    look(-Math.PI / 2);                                  // away from it: what stands behind the player darkens what he sees
    expect(unseen(-60, 10)).toBe(false); expect(unseen(40, 0)).toBe(false);
  });
  it("keeps every caster whose shadow meets something in the picture, also a turn of the head later", () => {
    const spot = new THREE.Vector3(), from = new THREE.Vector3();
    for (let i = 0; i < 4000; i++) {
      const r = (k: number) => { const s = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s); };
      // The eye turned as far as it may since the map was drawn. The lit spot is near the edge it turned toward (every
      // second time anywhere in the picture), and the caster stands up the light from it, its ball reaching outward.
      const hand = r(1) < 0.5 ? -1 : 1, yaw = r(2) * Math.PI * 2, turned = yaw + hand * 0.17, away = 3 + r(3) * 55, side = i % 2 ? hand * (0.75 + r(4) * 0.13) : (r(4) - 0.5) * 1.74;
      spot.set(-Math.sin(turned + side) * away, 50 + (r(5) - 0.5) * away * 0.6, -Math.cos(turned + side) * away);
      const out = turned + side + hand * Math.PI / 2;
      from.copy(spot).addScaledVector(light, r(6) * 90).add(new THREE.Vector3(-Math.sin(out), 0, -Math.cos(out)).multiplyScalar(r(7) * 12));
      look(yaw);
      expect(shadowUnseen(view, eye.position, from, 12, light)).toBe(false);
    }
  });
  it("is drawn again at once when the eye turns or sees wider, for it has no casters there", () => {
    const shadow = new SunShadow(profileFor("high", false), true), cam = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 208);
    let drawn = 0;
    const terrain = { cull: () => { drawn++; } } as never, renderer = { autoClear: true, setRenderTarget: () => undefined, render: () => undefined, clear: () => undefined } as never;
    const frame = { time: 0, dt: 1 / 1000, camera: { x: 0, y: 50, z: 0, yaw: 0, pitch: 0, fov: 70 }, sunDir: { x: -0.93, y: 0.12, z: 0.34 }, actors: [], drops: [], firstPerson: true, hush: 0 } as unknown as FrameView;
    const draw = () => { const before = drawn; shadow.render(renderer, frame, terrain, cam, new THREE.Scene(), new THREE.Material()); return drawn - before; };
    expect(draw()).toBe(1); expect(draw()).toBe(0);
    cam.fov = 80; cam.updateProjectionMatrix();
    expect(draw()).toBe(1); expect(draw()).toBe(0);
    cam.fov = 70; cam.updateProjectionMatrix();          // narrower: the map holds more than is seen
    expect(draw()).toBe(0);
    frame.camera.yaw = 0.2;
    expect(draw()).toBe(1); expect(draw()).toBe(0);
    shadow.dispose();
  });
});
