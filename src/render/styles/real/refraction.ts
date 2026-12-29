/** The nearest window must show the pond, including its reflections. Below
 * the surface the order reverses. The scene depth rejects the farther layer
 * wherever that default order is wrong, so a pane never draws over a wall. */
import type * as THREE from "three/webgpu";
import type { Fluids } from "./fluids";
import type { Post } from "./post";

const LIQUID = 1, GLASS = 2, BOTH = LIQUID | GLASS;
type Surfaces = Pick<Fluids, "water" | "glass">;

function layers(o: THREE.Object3D, materials: Surfaces): number {
  if (!o.visible) return 0;
  const mesh = o as THREE.Mesh;
  if (mesh.isMesh) {
    if (mesh.material === materials.water && materials.water.visible) return LIQUID;
    if (mesh.material === materials.glass && materials.glass.visible) return GLASS;
    return 0;
  }
  let seen = 0;
  for (const child of o.children) {
    seen |= layers(child, materials);
    if (seen === BOTH) break;
  }
  return seen;
}

/** Leave the renderer ready for the remaining transparent objects. Only
 * mixed views need a second copy, with no extra full-size image allocated. */
export function drawRefraction(r: THREE.WebGPURenderer, post: Post, scene: THREE.Scene, camera: THREE.Camera,
  materials: Surfaces, underwater: boolean, fire?: THREE.Scene): void {
  const seen = layers(scene, materials);
  post.beforeFluids(seen !== 0, fire);
  r.autoClear = false;
  r.setRenderTarget(post.scene);
  if (!seen) return;
  if (seen !== BOTH) { r.render(scene, camera); return; }

  const back = underwater ? materials.glass : materials.water;
  const front = underwater ? materials.water : materials.glass;
  try {
    front.visible = false;
    r.render(scene, camera);
    post.snapshot();
    r.setRenderTarget(post.scene);
    front.visible = true;
    back.visible = false;
    r.render(scene, camera);
  } finally {
    front.visible = back.visible = true;
  }
}
