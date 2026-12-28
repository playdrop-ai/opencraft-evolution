/** Per-object inputs shared by the object materials of my styles: `userData.light` and `userData.hurt`. */
import * as THREE from "three/webgpu";
import type { N } from "../types";
import { uniform } from "./tsl";

const openSky = new THREE.Vector4(1, 0, 0, 0);
type Scope = { object: THREE.Object3D };

/** vec4 (sky, r, g, b) from `userData.light`, or open sky. */
export const objectLight = (): N => uniform(new THREE.Vector4(1, 0, 0, 0)).onObjectUpdate(({ object }: Scope, self: { value: THREE.Vector4 }) => {
  self.value.copy((object.userData.light as THREE.Vector4 | undefined) ?? openSky);
});
/** 0..1 flash after a hit, from `userData.hurt`. */
export const objectHurt = (): N => uniform(0).onObjectUpdate(({ object }: Scope) => (object.userData.hurt as number | undefined) ?? 0);
