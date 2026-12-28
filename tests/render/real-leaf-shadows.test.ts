import * as THREE from "three/webgpu";
import { expect, it } from "vitest";
import { LeafShadows, leafFaces } from "../../src/render/styles/real/ground/leaf-shadows";
import { SHADOW_LAYER } from "../../src/render/types";

it("packs each open direction once without copying light, snow or species flags", () => {
  const a = 31 | (4 << 5) | (118 << 10), b = 6 | (31 << 5) | (73 << 10);
  const leaves = new Uint32Array([
    a | (2 << 18) | (21 << 20) | (1 << 26), 22, 14, 20,
    b | (1 << 18) | (42 << 20), 5, 6, 7,
  ]);
  const faces = leafFaces(leaves);
  expect([...faces]).toEqual([a, a | (2 << 18), a | (4 << 18), b | (1 << 18), b | (3 << 18), b | (5 << 18)]);
  const material = new THREE.MeshBasicNodeMaterial(), mesh = new LeafShadows(material);
  try {
    expect(mesh.layers.isEnabled(SHADOW_LAYER)).toBe(true);
    mesh.setLeaves(leaves);
    expect(mesh.geometry.instanceCount).toBe(6);
    expect(mesh.bytes).toBe(24);
    const first = mesh.geometry;
    leaves[1] = 99;
    mesh.setLeaves(leaves);
    expect(mesh.geometry).toBe(first);
    mesh.rest();
    expect(mesh.geometry).not.toBe(first);
    expect(mesh.geometry.getAttribute("leafFace").array).toEqual(faces);
    mesh.setLeaves(new Uint32Array());
    expect(mesh.geometry.instanceCount).toBe(0);
  } finally { mesh.geometry.dispose(); material.dispose(); }
});
