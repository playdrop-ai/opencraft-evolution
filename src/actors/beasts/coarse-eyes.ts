/** Tiny eyes used to collapse into the eyelids when the baker reduced a body
 * to a few thousand triangles. Keep both eyes at those distances. Two rings
 * follow the close eye, on its own bone, for 24 triangles per eye. */
import type { MeshData } from "../mesh/sink";
import type { V3 } from "../sculpt/prims";

type Basis = { bone: number; at: V3; f: V3; s: V3; u: V3 };
const STEPS = 8;
const POINTS = 1 + 2 * STEPS;

export function coarseEyes(m: MeshData, near: MeshData, axes: Basis[], eye: number): void {
  const eyes = axes.map((basis) => {
    const { at, bone } = basis;
    let count = 0, radius = 0, ref = 0;
    for (let i = 0; i < near.position.length / 3; i++) {
      if (near.finish[i * 4] !== eye || near.bind[i * 4] !== bone) continue;
      radius += Math.hypot(near.position[3 * i] - at[0], near.position[3 * i + 1] - at[1], near.position[3 * i + 2] - at[2]);
      count++; ref = 4 * i;
    }
    return { ...basis, radius: count ? radius / count : 0, ref };
  });
  if (eyes.some(({ radius }) => !radius)) return;

  const first = m.position.length / 3, extra = eyes.length * POINTS;
  const grow = <T extends Float32Array | Uint8Array | Int16Array>(a: T, stride = 4): T => {
    const out = new (a.constructor as new(n: number) => T)(a.length + extra * stride);
    out.set(a); return out;
  };
  m.position = grow(m.position, 3); m.bind = grow(m.bind); m.share = grow(m.share!);
  m.paint = grow(m.paint); m.finish = grow(m.finish); m.normal = grow(m.normal); m.uv = grow(m.uv!);
  // Retire the simplified eye triangles only. The baked lids stay in place.
  const index = new Uint32Array(m.index.length + 9 * STEPS * eyes.length);
  let k = 0;
  for (let i = 0; i < m.index.length; i += 3) {
    if (m.finish[m.index[i] * 4] === eye) continue;
    index[k++] = m.index[i]; index[k++] = m.index[i + 1]; index[k++] = m.index[i + 2];
  }
  for (let b = 0; b < eyes.length; b++) {
    const { at, bone, f, s, u, radius, ref } = eyes[b], centre = first + b * POINTS;
    const put = (i: number, turn: number, azimuth: number): void => {
      const a = Math.cos(azimuth), h = Math.sin(azimuth), v = 4 * i;
      for (let j = 0; j < 3; j++) {
        const n = Math.cos(turn) * f[j] + Math.sin(turn) * (a * s[j] + h * u[j]);
        m.position[i * 3 + j] = at[j] + n * radius;
        m.normal[v + j] = Math.round(32767 * n);
      }
      m.normal[v + 3] = near.normal[ref + 3];
      m.paint.set(near.paint.subarray(ref, ref + 4), v);
      m.finish.set(near.finish.subarray(ref, ref + 4), v);
      m.bind[v] = bone; m.share![v] = 255;
      m.uv!.set([-1, -1, turn * a, turn * h], v);
    };
    put(centre, 0, 0);
    for (let j = 0; j < STEPS; j++) {
      const p = centre + 1 + j, q = centre + 1 + (j + 1) % STEPS, azimuth = j * Math.PI * 2 / STEPS;
      put(p, 0.62, azimuth); put(p + STEPS, 1.38, azimuth);
      index.set([centre, p, q, p, p + STEPS, q + STEPS, p, q + STEPS, q], k); k += 9;
    }
  }
  m.index = index.subarray(0, k);
}
