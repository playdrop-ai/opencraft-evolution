/**
 * Which faces of the shared mesh are drawn as shaped sheets instead. Set by the rims, read by the ground, which leaves
 * out exactly those: one byte per block around the camera, one bit per face.
 */
import * as THREE from "three/webgpu";
import { Fn, If, float, floor, fract, min, smoothstep, texture3D, uniform, vec3, type N } from "./tsl";

/** Blocks along each side. A multiple of four, as old graphics interfaces want their rows. */
export const RIM_SPAN = 64;
export const rimTable = new THREE.Data3DTexture(new Uint8Array(RIM_SPAN ** 3), RIM_SPAN, RIM_SPAN, RIM_SPAN);
rimTable.name = "real-rims"; rimTable.format = THREE.RedFormat; rimTable.type = THREE.UnsignedByteType; rimTable.magFilter = rimTable.minFilter = THREE.NearestFilter; rimTable.needsUpdate = true;
/** World cell of the first byte. */
export const rimOrigin: N = uniform(new THREE.Vector3(0, -9999, 0));

/** Metres up to which ground is shaped. 0 while plain corners stay. */
export const rimEnd: N = uniform(0);

/** Metres up to which a shape is whole. From here it goes back to the plain block so slowly that no step of a walk shows it. */
export const RIM_WHOLE = 7;
/** How much of its shape a block keeps at a distance, when shaping ends at `end`. Everything that follows the shape must ask here. */
export const rimShare = (away: N, end: N): N => smoothstep(end.sub(1.2), min(end.mul(0.45), RIM_WHOLE), away);

/** 1 where a shaped sheet stands in for this face of the block at `cell`. */
export const replaced: N = Fn(([cell, face]: [N, N]) => {
  const p = cell.sub(rimOrigin).add(0.5).div(RIM_SPAN).toVar(), out = float(0).toVar();
  If(p.x.min(p.y).min(p.z).greaterThan(0).and(p.x.max(p.y).max(p.z).lessThan(1)), () => {
    const bits = texture3D(rimTable, vec3(p)).level(0).r.mul(255).add(0.5);
    out.assign(floor(fract(floor(bits.div(float(face).exp2())).mul(0.5)).mul(2).add(0.5)));
  });
  return out;
});
