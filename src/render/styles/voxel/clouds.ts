/**
 * Clouds of the Voxel style: heaps of big soft cubes, built like everything else here. They stand on a dome around the
 * camera, tipped a little toward the viewer like the back wall of a diorama, so that one sees the lit top, the front and
 * the shaded base. Only faces that can be seen from the middle are built. The whole ring stands where the shared sky rule
 * wants its great bank, and leans to and fro with it.
 */
import * as THREE from "three/webgpu";
import { restGeometry } from "../../core/rest-geometry";
import type { FrameNodes, N } from "../../types";
import { Fn, attribute, cameraProjectionMatrix, cameraViewMatrix, clamp, dot, float, max, min, mix, rgb, smoothstep, varying, vec2, vec3, vec4 } from "../../core/tsl";
import { keyLight, moonlit, sunlit } from "../../core/evening";
import { clearSky } from "../../core/hush";
import { bankPlace } from "../../core/sky-rule";
import { hourOf, skyGradient, waterMurk } from "./sky";

import { buildClouds, type CloudData, type Heap } from "./cloud-data";
export { AWAY, CUBE, HEAPS, heapCubes, type Heap } from "./cloud-data";

/** Clouds have no place in the depth of the land. They get the last sliver behind it, in their own right order. */
const SLIVER = 0.014, BEHIND = 900;

export const cloudGeometry = (heaps?: readonly Heap[]): THREE.BufferGeometry => cloudMesh(buildClouds(heaps));

function cloudMesh(data: CloudData): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(data.position, 3));
  for (const key of ["facet", "soft", "mark"] as const) g.setAttribute(key, new THREE.BufferAttribute(data[key], 4));
  g.setIndex(new THREE.BufferAttribute(data.index, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  return g;
}

/** Two meshes over one geometry: one for the picture and one for the small picture of the bare sky. */
export function voxelClouds(n: FrameNodes, webgpu: boolean, data?: CloudData): { meshes: [THREE.Mesh, THREE.Mesh]; trim(): void; dispose(): void } {
  const m = new THREE.NodeMaterial();
  m.name = "voxel-clouds"; m.side = THREE.DoubleSide;
  // The ring is built with the great bank at compass angle 0 and turned to where the rule has it now.
  const s = bankPlace[0].x, c = bankPlace[0].y, spin = (v: N) => vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
  const place = spin(attribute("position", "vec3")).toVar(), soft = attribute("soft", "vec4"), facet = attribute("facet", "vec4");
  const clip = cameraProjectionMatrix.mul(vec4(cameraViewMatrix.mul(vec4(place, 0)).xyz, 1)).toVar();
  m.vertexNode = vec4(clip.xy, clip.w.sub(clip.w.div(BEHIND).oneMinus().mul(webgpu ? SLIVER : SLIVER * 2)), clip.w);
  const ray = varying(place, "v_cloudRay"), face = varying(vec4(spin(facet.xyz), facet.w), "v_cloudFace"), curve = varying(vec4(spin(soft.xyz), soft.w), "v_cloudCurve"), mark = varying(attribute("mark", "vec4"), "v_cloudMark");

  m.fragmentNode = Fn(() => {
    const { day, dusk } = hourOf(n), dir = ray.normalize().toVar(), sun = n.sunDir, back = skyGradient(n, dir).toVar();
    const toward = clamp(dot(vec2(dir.x, dir.z).normalize(), vec2(n.sunAt.x, n.sunAt.z).normalize()), 0, 1).toVar(), tone = face.w.sub(0.5);
    const normal = mix(curve.xyz, face.xyz, mix(float(0.5), float(0.36), dusk)).normalize();
    // At a low sun the light comes along the ground and reaches under the heaps as well.
    const from = vec3(sun.x, mix(sun.y, sun.y.mul(0.4), dusk), sun.z).normalize();
    const shine = clamp(dot(normal, from).mul(keyLight(n)).mul(0.62).add(0.42).add(curve.w.sub(0.35).mul(mix(float(0.42), float(0.3), dusk))), 0, 1).toVar();
    // Gold and rose are the gift of the sun, also from below the horizon. They have left the crests before the moon is strong enough to light them.
    const gone = clamp(moonlit(n).mul(4), 0, 1).toVar(), late = dusk.mul(gone.oneMinus()).toVar();
    // What follows on the crests is mauve, for as long as the sky is rose, and then the blue of the night.
    const lit = mix(mix(mix(rgb("#7f9bd8").mul(0.26), rgb("#fffdf8").mul(1.9), day), rgb("#b487bd").mul(0.86), gone.mul(dusk).mul(0.9)), mix(rgb("#ffab7e").mul(1.42), rgb("#ffcf74").mul(2.2), toward), late.mul(0.92));
    const shade = mix(mix(rgb("#1b2750").mul(0.55), rgb("#86a4cf").mul(1.12), day), mix(rgb("#5f5aa8").mul(0.8), rgb("#8a4f7c").mul(0.9), toward), dusk.mul(0.92));
    // By day two tones. In the evening rose lies between the violet foot and the golden crest.
    // A bank across from the low sun takes its light full in the face and would be one pale sheet: there the foot stays rose
    // and violet, and the cubes tell themselves apart by twice the tone.
    const facing = dusk.mul(toward.oneMinus()).toVar();
    const step2 = shine.add(tone.mul(facing.mul(0.17).add(0.07))).sub(curve.w.oneMinus().mul(facing).mul(0.42)).toVar(), rosy = mix(rgb("#e88f98").mul(1.05), rgb("#ff8f5a").mul(1.4), toward);
    const color = mix(mix(shade, lit, smoothstep(0.22, 0.86, step2)), mix(mix(shade, rosy, smoothstep(0.2, 0.5, step2)), lit, smoothstep(0.5, 0.82, step2)), late).toVar();
    // Cubes: a soft corner where they lean on each other, and a hair of shade around each one.
    const gap = min(min(mark.x, mark.x.oneMinus()), min(mark.y, mark.y.oneMinus())), hair = smoothstep(0.07, 0, gap);
    color.mulAssign(mix(vec3(0.72, 0.77, 0.9), vec3(1), mark.z)); color.mulAssign(hair.mul(-0.06).add(1));
    // Against the sun the thin edges light up from behind.
    const against = max(dot(dir, sun), 0).mul(sunlit(n)).toVar(), glow = against.pow(mix(float(6), float(2.6), dusk)).mul(mark.w.mul(0.85).add(curve.w.mul(0.15)));
    color.addAssign(mix(rgb("#fff3d8").mul(0.35), rgb("#ffae4f").mul(2.2), dusk).mul(glow));
    // Low clouds sink into the haze of the horizon, and the Hush takes them all.
    const keep = smoothstep(-0.01, 0.13, dir.y).mul(0.94).mul(clearSky(n));
    return vec4(mix(mix(back, color, keep), waterMurk(n).mul(smoothstep(-0.6, 1, dir.y).add(0.35)), n.underwater), 1);
  })();

  const g = data ? cloudMesh(data) : cloudGeometry();
  const mesh = () => { const o = new THREE.Mesh(g, m); o.name = "clouds"; o.frustumCulled = false; o.renderOrder = 9; return o; };
  const meshes: [THREE.Mesh, THREE.Mesh] = [mesh(), mesh()];
  return {
    meshes,
    trim() { meshes[0].geometry = meshes[1].geometry = restGeometry(meshes[0].geometry); },
    dispose() { meshes[0].geometry.dispose(); m.dispose(); },
  };
}
