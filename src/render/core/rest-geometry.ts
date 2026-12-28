import * as THREE from "three/webgpu";

/**
 * Return device buffers while keeping their CPU arrays and update ranges. The next draw needs a
 * fresh geometry identity because three r183 detaches the original disposal handler permanently.
 * Use only for plain meshes whose attributes all go to sleep together.
 */
export function restGeometry(old: THREE.InstancedBufferGeometry): THREE.InstancedBufferGeometry;
export function restGeometry(old: THREE.BufferGeometry): THREE.BufferGeometry;
export function restGeometry(old: THREE.BufferGeometry): THREE.BufferGeometry {
  const next = old instanceof THREE.InstancedBufferGeometry ? new THREE.InstancedBufferGeometry() : new THREE.BufferGeometry();
  if (old instanceof THREE.InstancedBufferGeometry && next instanceof THREE.InstancedBufferGeometry) next.instanceCount = old.instanceCount;
  for (const [name, attribute] of Object.entries(old.attributes)) next.setAttribute(name, attribute);
  next.setIndex(old.index);
  next.setDrawRange(old.drawRange.start, old.drawRange.count);
  next.boundingSphere = old.boundingSphere;
  next.boundingBox = old.boundingBox;
  old.dispose();
  return next;
}
