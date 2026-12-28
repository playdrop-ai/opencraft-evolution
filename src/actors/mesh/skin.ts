/** Smooth meshes from distance fields (surface nets with a final snap onto the true surface). */
import type { V3 } from "../sculpt/prims";
import { boneWeights, type Field } from "./field";
import type { MeshSink } from "./sink";

const BLOCK = 4;

export function skinField(out: MeshSink, field: Field, cell: number, soft: number): [number, number] {
  const start = out.count;
  const pad = cell * 1.5;
  const min: V3 = [field.min[0] - pad, field.min[1] - pad, field.min[2] - pad];
  const n = [0, 1, 2].map((i) => Math.max(2, Math.ceil((field.max[i] + pad - min[i]) / cell) + 1));
  const [nx, ny, nz] = n, d = field.d;
  if (nx * ny * nz > 6e6) throw new Error(`${field.group.name}: mesh cell is too small`);
  const val = new Float32Array(nx * ny * nz);
  const at = (i: number, j: number, k: number) => (k * ny + j) * nx + i;
  // Sample block by block and skip blocks whose centre is far from the surface.
  const reach = cell * 4.4;
  for (let bk = 0; bk < nz; bk += BLOCK) for (let bj = 0; bj < ny; bj += BLOCK) for (let bi = 0; bi < nx; bi += BLOCK) {
    const m = (BLOCK - 1) / 2;
    const mid = d(min[0] + (bi + m) * cell, min[1] + (bj + m) * cell, min[2] + (bk + m) * cell);
    const far = Math.abs(mid) > reach;
    for (let k = bk; k < Math.min(nz, bk + BLOCK); k++) for (let j = bj; j < Math.min(ny, bj + BLOCK); j++) for (let i = bi; i < Math.min(nx, bi + BLOCK); i++)
      val[at(i, j, k)] = far ? mid : d(min[0] + i * cell, min[1] + j * cell, min[2] + k * cell);
  }
  const ids = new Int32Array(nx * ny * nz).fill(-1);
  const e = cell * 0.3;
  const grad = (x: number, y: number, z: number): [number, number, number] => {
    const gx = d(x + e, y, z) - d(x - e, y, z), gy = d(x, y + e, z) - d(x, y - e, z), gz = d(x, y, z + e) - d(x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1;
    return [gx / l, gy / l, gz / l];
  };
  const { group, prims } = field;
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) if (val[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))] < 0) mask |= 1 << c;
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, hits = 0;
    for (let a = 0; a < 8; a++) for (let ax = 0; ax < 3; ax++) {
      const b = a | (1 << ax);
      if (b === a || ((mask >> a) & 1) === ((mask >> b) & 1)) continue;
      const va = val[at(i + (a & 1), j + ((a >> 1) & 1), k + (a >> 2))], vb = val[at(i + (b & 1), j + ((b >> 1) & 1), k + (b >> 2))];
      const t = va / (va - vb);
      sx += (a & 1) + (ax === 0 ? t : 0); sy += ((a >> 1) & 1) + (ax === 1 ? t : 0); sz += (a >> 2) + (ax === 2 ? t : 0);
      hits++;
    }
    let x = min[0] + (i + sx / hits) * cell, y = min[1] + (j + sy / hits) * cell, z = min[2] + (k + sz / hits) * cell;
    let g = grad(x, y, z);
    for (let s = 0; s < 2; s++) {
      const v = Math.max(-cell * 0.6, Math.min(cell * 0.6, d(x, y, z)));
      x -= g[0] * v; y -= g[1] * v; z -= g[2] * v;
      g = grad(x, y, z);
    }
    const [b0, b1, w] = boneWeights(prims, soft, x, y, z);
    const id = out.vertex(x, y, z, g[0], g[1], g[2], b0, false);
    if (w > 0) out.weights(id, b0, b1, w);
    if (group.flutter) out.flutter(id, group.flutter(x, y, z));
    ids[at(i, j, k)] = id;
  }
  // One quad for every grid edge that crosses the surface.
  const quad = (a: number, b: number, c: number, dd: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || dd < 0) return;
    if (flip) { out.tri(a, c, b); out.tri(a, dd, c); } else { out.tri(a, b, c); out.tri(a, c, dd); }
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = val[at(i, j, k)] < 0;
    if (s !== val[at(i + 1, j, k)] < 0) quad(ids[at(i, j - 1, k - 1)], ids[at(i, j, k - 1)], ids[at(i, j, k)], ids[at(i, j - 1, k)], !s);
    if (s !== val[at(i, j + 1, k)] < 0) quad(ids[at(i - 1, j, k - 1)], ids[at(i - 1, j, k)], ids[at(i, j, k)], ids[at(i, j, k - 1)], !s);
    if (s !== val[at(i, j, k + 1)] < 0) quad(ids[at(i - 1, j - 1, k)], ids[at(i, j - 1, k)], ids[at(i, j, k)], ids[at(i - 1, j, k)], !s);
  }
  return [start, out.count];
}
