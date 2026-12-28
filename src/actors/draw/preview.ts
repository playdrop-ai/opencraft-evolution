/**
 * Stand-in materials for the model sheet, one per look, so actors can be judged without a world around them.
 * In the game every style supplies its own through `objectMaterial`.
 */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import type { StyleId } from "../../contract";
import type { N, ObjectLook } from "../../render/types";
import type { ActorLook, MaterialFactory } from "./materials";

const { clamp, cameraViewMatrix, Discard, dot, Fn, output, float, floor, max, mix, normalize, positionView, pow, smoothstep, transformDirection, uniform, vec3, vec4 } = TSL as unknown as Record<string, N>;
export const SUN = new THREE.Vector3(0.55, 0.72, 0.62).normalize();

/** The sheet draws straight to the canvas, many small views a frame, so colours are encoded here. */
const encode = (c: N): N => pow(max(c, vec3(0)), vec3(1 / 2.2)).min(1);
/** Filmic shoulder for the Real look. */
const film = (c: N): N => { const x = c.mul(0.82) as N; return clamp(x.mul(x.mul(2.51).add(0.03)).div(x.mul(x.mul(2.43).add(0.59)).add(0.14)), 0, 1); };

export function previewFactory(style: StyleId, outline: { value: number }): MaterialFactory {
  const flat = uniform(0).onRenderUpdate((_: unknown, self: { value: number }) => { self.value = outline.value; }) as N;
  return {
    objectMaterial(look: ObjectLook): THREE.Material {
      const a = (look as ActorLook).actor, n = a.normal, sun = transformDirection(cameraViewMatrix, uniform(SUN)).normalize() as N, up = transformDirection(cameraViewMatrix, vec3(0, 1, 0)) as N;
      const lit = dot(n, sun) as N, sky = dot(n, up).mul(0.5).add(0.5) as N, toEye = normalize(positionView.negate()) as N, spec = max(dot(n, normalize(sun.add(toEye))), 0) as N;
      const cut = (c: N): N => Fn(() => { Discard(a.clear.lessThan(0.3)); return c; })() as N;
      let m: THREE.NodeMaterial, rgb: N;
      if (style === "real") {
        const s = new THREE.MeshPhysicalNodeMaterial();
        s.colorNode = cut(vec4(a.color, a.opacity)); s.normalNode = n; s.roughnessNode = a.rough; s.metalnessNode = a.metal; s.aoNode = a.open; s.sheenNode = a.color.mul(a.sheen); s.sheenRoughnessNode = float(0.6);
        s.emissiveNode = a.glow.mul(2.4);
        (s as unknown as Record<string, N>).outputNode = mix(vec4(encode(film(output.rgb)), output.a), vec4(0, 0, 0, 1), flat);
        m = s;
      } else {
        m = new THREE.NodeMaterial();
        if (style === "pixel") rgb = a.color.mul(floor(max(lit, 0).mul(3).add(0.5)).div(3).mul(vec3(0.72, 0.68, 0.58)).add(mix(vec3(0.3, 0.29, 0.34), vec3(0.46, 0.52, 0.6), sky)));
        else if (style === "voxel") rgb = a.color.mul(max(lit, 0).mul(vec3(1.05, 0.96, 0.8)).add(mix(vec3(0.24, 0.2, 0.22), vec3(0.42, 0.52, 0.66), sky).mul(mix(float(0.35), float(1), a.open)))).add(pow(max(dot(n, toEye).oneMinus(), 0), 3).mul(0.08));
        else {
          const level = smoothstep(0.02, 0.05, lit).mul(0.42).add(smoothstep(0.55, 0.58, lit).mul(0.2)).add(0.5) as N;
          rgb = a.color.mul(level).mul(mix(vec3(0.8, 0.95, 1.1), vec3(1.12, 1.05, 0.95), level)).add(smoothstep(0.95, 0.965, spec).mul(mix(a.rough.oneMinus().mul(0.4), float(0.6), a.metal)));
        }
        m.fragmentNode = cut(vec4(mix(encode(rgb!.add(a.glow.mul(0.9))), vec3(0), flat), a.opacity));
      }
      m.positionNode = look.positionNode;
      return m;
    },
  };
}
