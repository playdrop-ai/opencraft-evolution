import * as THREE from "three/webgpu";
import { buildField } from "./soft-data";

export function softField(size = 256, data = buildField(size)): THREE.DataTexture {
  const t = new THREE.DataTexture(data, size, size);
  t.name = "voxel-field"; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}
