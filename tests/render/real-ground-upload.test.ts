/** Distant caves stay on the CPU until needed by the eye or the light. */
import * as THREE from "three/webgpu";
import { expect, it } from "vitest";
import type { FrameView, MeshBucket } from "../../src/contract";
import { TerrainStore } from "../../src/render/core/terrain";
import { GroundSheets, groundUniforms } from "../../src/render/styles/real/ground/sheets";
import type { QualityProfile } from "../../src/render/types";
import { GROUND_WORDS } from "../../src/world/skin";

it("uploads the open prefix, then the complete cave, even when a shadow needs it first", () => {
  const terrain = new TerrainStore(), material = new THREE.MeshBasicNodeMaterial();
  const sheets = new GroundSheets(terrain, { tier: "high" } as QualityProfile, { near: material, far: material }, groundUniforms(), material);
  const empty: MeshBucket = { data: new Uint32Array(), index: new Uint32Array(), quads: 0 };
  const eye = new THREE.PerspectiveCamera(80, 1, 0.1, 400);
  const fill = (version: number, open: number, total: number) => {
    const ground = new Uint32Array(total * GROUND_WORDS);
    for (let i = 0; i < total; i++) {
      ground[i * GROUND_WORDS] = (i % 32) | (16 << 5) | ((i < open ? 34 : 22) << 10);
      ground[i * GROUND_WORDS + 1] = i + version;
    }
    terrain.setRegion({ rx: 0, rz: 0, minY: 20, maxY: 40, version, opaque: empty, cutout: empty, glass: empty, liquid: empty,
      skin: { ground, open, leaves: new Uint32Array(), plants: new Uint32Array(), built: 0, cut: 0 } });
  };
  const draw = (z: number, inside = false) => {
    eye.position.set(16, 36, z); eye.lookAt(16, 31, 16); eye.updateMatrixWorld();
    sheets.update({ camera: { x: 16, y: 36, z, pitch: 0, yaw: 0 } } as FrameView, eye, 160, inside);
    const mesh = sheets.group.children.find((m) => m.visible && m.name === "ground-region") as THREE.Mesh;
    return mesh.geometry as THREE.InstancedBufferGeometry;
  };
  const rebuilt: number[][] = [];
  sheets.rebuilt = (x, z, size) => rebuilt.push([x, z, size]);
  fill(1, 120, 8000);
  const small = draw(132);
  expect(small.instanceCount).toBe(120);
  expect(small.getAttribute("skinA").count).toBeLessThan(8000);
  expect(sheets.castInto(new THREE.Vector3(16, 32, 16), 50, new THREE.Vector3(0, 1, 0))).toBe(1);
  const shadow = (sheets.shadows.children[0] as THREE.Mesh).geometry as THREE.InstancedBufferGeometry;
  expect(shadow.instanceCount).toBe(8000);
  expect(shadow.getAttribute("skinA").getY(7999)).toBe(8000);
  const main = (sheets.group.children.find((m) => m.name === "ground-region") as THREE.Mesh).geometry as THREE.InstancedBufferGeometry;
  expect(main.instanceCount).toBe(120);
  expect(main.getAttribute("skinA")).toBe(shadow.getAttribute("skinA"));
  expect(draw(65).instanceCount).toBe(8000);
  fill(2, 84, 3540);
  const edited = draw(132);
  expect(edited.instanceCount).toBe(84);
  expect(edited.getAttribute("skinA").count).toBeLessThan(3540);
  expect(draw(132, true).instanceCount).toBe(3540);
  const light = new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 160);
  light.position.set(16, 80, 16); light.up.set(0, 0, -1); light.lookAt(16, 32, 16); light.updateMatrixWorld();
  const cropped = () => {
    expect(sheets.castInto(new THREE.Vector3(16, 32, 16), 5, new THREE.Vector3(0, 1, 0), false, false, light)).toBe(1);
    return (sheets.shadows.children[0] as THREE.Mesh).geometry as THREE.InstancedBufferGeometry;
  };
  for (let i = 0; i < 2; i++) {
    const before = draw(65), cast = cropped();
    expect(cast.instanceCount).toBeGreaterThan(0);
    expect(cast.instanceCount).toBeLessThan(3540);
    expect(cropped()).toBe(cast);
    const last = cast.getAttribute("skinA").getY(cast.instanceCount - 1);
    sheets.sleep();
    const after = draw(65);
    const fresh = cropped();
    expect(fresh).not.toBe(cast);
    expect(fresh.instanceCount).toBe(cast.instanceCount);
    expect(fresh.getAttribute("skinA").getY(fresh.instanceCount - 1)).toBe(last);
    expect(after.id).not.toBe(before.id);
    expect(after.instanceCount).toBe(3540);
    expect(after.getAttribute("skinA").getY(3539)).toBe(3541);
  }
  // The same near cascade can swing across the whole region and back several times a second.
  light.zoom = 0.25; light.updateProjectionMatrix();
  const expanded = cropped();
  expect(expanded.instanceCount).toBe(3540);
  const buffer = expanded.getAttribute("skinA");
  for (const zoom of [1, 0.25, 1, 0.25]) {
    light.zoom = zoom; light.updateProjectionMatrix();
    const current = cropped();
    expect(current.getAttribute("skinA")).toBe(buffer);
    expect(current.instanceCount < 3540).toBe(zoom === 1);
  }
  for (let i = 0; i < 130; i++) draw(132);
  expect(draw(132).getAttribute("skinA").count).toBeLessThan(3540);
  expect(draw(132, true).getAttribute("skinA").getY(3539)).toBe(3541);
  // Both meshes were natural rock. A second player digging in it must still refresh the local light.
  expect(rebuilt).toEqual([[0, 0, 32], [0, 0, 32]]);
  sheets.dispose(); terrain.dispose(); material.dispose();
});
