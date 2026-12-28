/** The few materials of the pack. Plain three.js classes, so WebGPU, its WebGL 2 fallback and older renderers all draw them. */
import { BackSide, DataTexture, MeshBasicMaterial, MeshStandardMaterial, MeshToonMaterial, NearestFilter, RedFormat, Vector2, type Material } from 'three';
import { detail } from './detail';
import { CUT, strands } from './strands';
import type { AnimalSpec, Level } from './types';

export interface Finish { body: Material; hard: Material; shine: Material; ink?: Material; fur?: Material }
let ramp: DataTexture | undefined;
const kept = new Map<string, Finish>();

/** Materials are shared by every animal with the same surface, so a herd costs one set. */
export function finish(spec: AnimalSpec, level: Level): Finish {
  const key = level < 4 ? 'flat' : level === 4 ? 'toon' : spec.surface + (spec.rough ?? '');
  const old = kept.get(key);
  if (old) return old;
  const shine = new MeshBasicMaterial({ vertexColors: true });
  let set: Finish;
  if (level === 5) {
    const { map, bump } = detail(spec.surface), rough = spec.rough ?? { fur: 0.82, 'long-fur': 0.88, hide: 0.8, scales: 0.52, skin: 0.42, feathers: 0.72 }[spec.surface];
    set = { body: new MeshStandardMaterial({ vertexColors: true, map, normalMap: bump, normalScale: new Vector2(0.75, 0.75), roughness: rough, metalness: 0 }),
      hard: new MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0 }), shine,
      fur: new MeshStandardMaterial({ vertexColors: true, map: strands(), alphaTest: CUT, roughness: Math.max(0.7, rough), metalness: 0 }) };
  } else if (level === 4) {
    if (!ramp) {
      ramp = new DataTexture(new Uint8Array([118, 118, 205, 255]), 4, 1, RedFormat);
      ramp.magFilter = ramp.minFilter = NearestFilter; ramp.needsUpdate = true;
    }
    const body = new MeshToonMaterial({ vertexColors: true, gradientMap: ramp });
    set = { body, hard: body, shine, ink: new MeshBasicMaterial({ vertexColors: true, side: BackSide }) };
  } else {
    const body = new MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 });
    set = { body, hard: body, shine: body };
  }
  kept.set(key, set);
  return set;
}
