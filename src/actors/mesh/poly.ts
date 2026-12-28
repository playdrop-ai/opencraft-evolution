/**
 * Crisp parametric meshes for single primitives. `detail` is the target edge length in metres; smaller means finer.
 * `trim` marks bevels and rims, which the toon look paints as brass.
 */
import type { M3, V2, V3 } from "../sculpt/prims";

export interface PolySink {
  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, bone: number, trim: boolean): number;
  tri(a: number, b: number, c: number): void;
}
const clampInt = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));
const TAU = Math.PI * 2;

/** Emits points given in a local frame. */
function frame(out: PolySink, bone: number, c: V3, m: M3) {
  return (x: number, y: number, z: number, nx: number, ny: number, nz: number, trim = false) => {
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    return out.vertex(
      c[0] + m[0] * x + m[1] * y + m[2] * z, c[1] + m[3] * x + m[4] * y + m[5] * z, c[2] + m[6] * x + m[7] * y + m[8] * z,
      m[0] * nx + m[1] * ny + m[2] * nz, m[3] * nx + m[4] * ny + m[5] * nz, m[6] * nx + m[7] * ny + m[8] * nz, bone, trim,
    );
  };
}
/** Stitches a grid of rows x cols vertices that starts at `first`. Faces look along the row x column normal. */
function stitch(out: PolySink, first: number, rows: number, cols: number): void {
  for (let i = 0; i < rows - 1; i++) for (let j = 0; j < cols - 1; j++) {
    const a = first + i * cols + j, b = a + 1, c = a + cols, d = c + 1;
    out.tri(a, b, d); out.tri(a, d, c);
  }
}

export function ellipsoid(out: PolySink, bone: number, c: V3, r: V3, m: M3, detail: number): void {
  const put = frame(out, bone, c, m), big = Math.max(...r);
  const seg = clampInt((TAU * big) / detail, 6, 28), rows = clampInt(seg / 2, 4, 14) + 1;
  let first = -1;
  for (let i = 0; i < rows; i++) {
    const t = (i / (rows - 1)) * Math.PI, y = -Math.cos(t), s = Math.sin(t);
    for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * TAU, x = Math.sin(a) * s, z = Math.cos(a) * s;
      const v = put(x * r[0], y * r[1], z * r[2], x / r[0], y / r[1], z / r[2]);
      if (first < 0) first = v;
    }
  }
  stitch(out, first, rows, seg + 1);
}

export function capsule(out: PolySink, bone: number, a: V3, _b: V3, ra: number, rb: number, m: M3, len: number, detail: number): void {
  const put = frame(out, bone, a, m);
  const seg = clampInt((TAU * Math.max(ra, rb)) / detail, 5, 20), cap = clampInt(seg / 5, 1, 4);
  // The side of a round cone leaves each ball where the shared tangent touches it.
  const lean = Math.asin(Math.max(-0.99, Math.min(0.99, (ra - rb) / len)));
  const rows: { r: number; y: number; nr: number; ny: number }[] = [];
  for (let i = 0; i <= cap; i++) { const t = -Math.PI / 2 + ((lean + Math.PI / 2) * i) / cap; rows.push({ r: Math.cos(t) * ra, y: Math.sin(t) * ra, nr: Math.cos(t), ny: Math.sin(t) }); }
  for (let i = 0; i <= cap; i++) { const t = lean + ((Math.PI / 2 - lean) * i) / cap; rows.push({ r: Math.cos(t) * rb, y: len + Math.sin(t) * rb, nr: Math.cos(t), ny: Math.sin(t) }); }
  let first = -1;
  for (const p of rows) for (let j = 0; j <= seg; j++) {
    const t = (j / seg) * TAU, x = Math.sin(t), z = Math.cos(t);
    const v = put(x * p.r, p.y, z * p.r, x * p.nr, p.ny, z * p.nr);
    if (first < 0) first = v;
  }
  stitch(out, first, rows.length, seg + 1);
}

export function roundedBox(out: PolySink, bone: number, c: V3, h: V3, r: number, m: M3, detail: number): void {
  const put = frame(out, bone, c, m);
  const steps = r < 0.004 ? 1 : clampInt((r * 1.57) / detail, 1, 4);
  const line = (e: number): number[] => {
    const l: number[] = [];
    for (let i = 0; i < steps; i++) l.push(-e + (r * i) / steps);
    l.push(-(e - r), e - r);
    for (let i = steps - 1; i >= 0; i--) l.push(e - (r * i) / steps);
    return l;
  };
  // [u axis, v axis, w axis, sign]; u x v points along sign * w.
  const faces: [number, number, number, number][] = [[1, 2, 0, 1], [2, 1, 0, -1], [2, 0, 1, 1], [0, 2, 1, -1], [0, 1, 2, 1], [1, 0, 2, -1]];
  for (const [u, v, w, s] of faces) {
    const lu = line(h[u]), lv = line(h[v]);
    let first = -1;
    for (const a of lu) for (const b of lv) {
      const q = [0, 0, 0]; q[u] = a; q[v] = b; q[w] = s * h[w];
      const inner = q.map((k, i) => Math.max(-(h[i] - r), Math.min(h[i] - r, k)));
      const n = [q[0] - inner[0], q[1] - inner[1], q[2] - inner[2]];
      if (r < 1e-5) n[w] = s;
      const l = Math.hypot(n[0], n[1], n[2]) || 1;
      const i = put(inner[0] + (n[0] / l) * r, inner[1] + (n[1] / l) * r, inner[2] + (n[2] / l) * r, n[0], n[1], n[2]);
      if (first < 0) first = i;
    }
    // Rows run along u and columns along v, so the grid normal is v x u: flip it.
    const rows = lu.length, cols = lv.length;
    for (let i = 0; i < rows - 1; i++) for (let j = 0; j < cols - 1; j++) {
      const p = first + i * cols + j, p1 = p + 1, p2 = p + cols, p3 = p2 + 1;
      out.tri(p, p2, p3); out.tri(p, p3, p1);
    }
  }
}

export function torus(out: PolySink, bone: number, c: V3, R: number, r: number, arc: number, m: M3, detail: number): void {
  const put = frame(out, bone, c, m), full = arc >= Math.PI - 1e-4;
  const seg = clampInt((2 * arc * R) / Math.max(detail, r * 0.9), full ? 10 : 3, 40), side = clampInt((TAU * r) / detail, 4, 10);
  let first = -1;
  for (let i = 0; i <= side; i++) {
    const t = (i / side) * TAU, cr = -Math.cos(t), sr = Math.sin(t);
    for (let j = 0; j <= seg; j++) {
      const a = -arc + (2 * arc * j) / seg, x = Math.sin(a), z = Math.cos(a);
      // `sr` runs downward first so that the stitched faces look outward.
      const v = put(x * (R + cr * r), -sr * r, z * (R + cr * r), x * cr, -sr, z * cr);
      if (first < 0) first = v;
    }
  }
  stitch(out, first, side + 1, seg + 1);
  if (!full) for (const end of [-arc, arc]) {               // round caps on an open ring
    const x = Math.sin(end) * R, z = Math.cos(end) * R;
    ellipsoid(out, bone, [c[0] + m[0] * x + m[2] * z, c[1] + m[3] * x + m[5] * z, c[2] + m[6] * x + m[8] * z], [r, r, r], m, detail);
  }
}

export function lathe(out: PolySink, bone: number, c: V3, profile: readonly V2[], m: M3, sides: number, detail: number): void {
  const put = frame(out, bone, c, m);
  let rMax = 0;
  for (const [r] of profile) rMax = Math.max(rMax, r);
  const seg = sides > 0 ? sides : clampInt((TAU * rMax) / detail, 7, 28);
  // Open ends are closed with flat discs by adding axis points.
  const pts: V2[] = [...profile];
  if (pts[0][0] > 1e-4) pts.unshift([0, pts[0][1]]);
  if (pts[pts.length - 1][0] > 1e-4) pts.push([0, pts[pts.length - 1][1]]);
  const dir = pts.slice(1).map((p, i) => { const q = pts[i], l = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1; return [(p[1] - q[1]) / l, -(p[0] - q[0]) / l]; });
  for (let i = 0; i < dir.length; i++) {
    const [p, q] = [pts[i], pts[i + 1]];
    // Smooth across gentle bends, crease at sharp ones.
    const near = (k: number) => (k >= 0 && k < dir.length && dir[k][0] * dir[i][0] + dir[k][1] * dir[i][1] > 0.72 ? dir[k] : dir[i]);
    const n0 = [dir[i][0] + near(i - 1)[0], dir[i][1] + near(i - 1)[1]], n1 = [dir[i][0] + near(i + 1)[0], dir[i][1] + near(i + 1)[1]];
    if (sides > 0) {
      for (let j = 0; j < seg; j++) {
        const a0 = ((j - 0.5) / seg) * TAU, a1 = ((j + 0.5) / seg) * TAU, am = (j / seg) * TAU, k = Math.cos(Math.PI / seg);
        const nx = Math.sin(am) * dir[i][0], ny = dir[i][1] * k, nz = Math.cos(am) * dir[i][0];
        const v = [[p, a0], [p, a1], [q, a1], [q, a0]].map(([s, a]) => {
          const [r, y] = s as V2;
          return put(Math.sin(a as number) * r, y, Math.cos(a as number) * r, nx, ny, nz);
        });
        out.tri(v[0], v[1], v[2]); out.tri(v[0], v[2], v[3]);
      }
      continue;
    }
    let first = -1;
    for (const [[r, y], n] of [[p, n0], [q, n1]] as const) for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * TAU, x = Math.sin(a), z = Math.cos(a);
      const v = put(x * r, y, z * r, x * n[0], n[1], z * n[0]);
      if (first < 0) first = v;
    }
    stitch(out, first, 2, seg + 1);
  }
}

const cross2 = (a: V2, b: V2, c: V2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
/** Ear clipping for a small counter-clockwise outline. */
export function triangulate(p: readonly V2[]): number[] {
  const idx = p.map((_, i) => i), out: number[] = [];
  let guard = 400;
  while (idx.length > 3 && guard-- > 0) {
    let cut = false;
    for (let i = 0; i < idx.length; i++) {
      const a = idx[(i + idx.length - 1) % idx.length], b = idx[i], c = idx[(i + 1) % idx.length];
      if (cross2(p[a], p[b], p[c]) <= 1e-10) continue;
      if (idx.some((k) => k !== a && k !== b && k !== c && cross2(p[a], p[b], p[k]) >= 0 && cross2(p[b], p[c], p[k]) >= 0 && cross2(p[c], p[a], p[k]) >= 0)) continue;
      out.push(a, b, c); idx.splice(i, 1); cut = true; break;
    }
    if (!cut) idx.splice(0, 1);            // degenerate corner
  }
  if (idx.length === 3) out.push(idx[0], idx[1], idx[2]);
  return out;
}

export function plate(out: PolySink, bone: number, c: V3, outline: readonly V2[], h: number, bevel: number, sharp: boolean, m: M3): void {
  let area = 0;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) area += outline[j][0] * outline[i][1] - outline[i][0] * outline[j][1];
  const p = area > 0 ? outline : [...outline].reverse(), n = p.length;
  const put = frame(out, bone, c, m);
  const normals = p.map((q, i) => { const r = p[(i + 1) % n], l = Math.hypot(r[0] - q[0], r[1] - q[1]) || 1; return [(r[1] - q[1]) / l, -(r[0] - q[0]) / l]; });
  // Pull each corner inward along its mitre, but never past what a narrow tip can take.
  const inset = p.map((q, i): V2 => {
    const a = normals[(i + n - 1) % n], b = normals[i], k = Math.max(0.35, 1 + a[0] * b[0] + a[1] * b[1]);
    return [q[0] - ((a[0] + b[0]) / k) * bevel, q[1] - ((a[1] + b[1]) / k) * bevel];
  });
  const side = sharp ? 0.0008 : Math.max(0.0008, h - Math.min(bevel, h * 0.8));
  const tris = triangulate(p);
  for (const s of [1, -1]) {
    const face = inset.map(([x, y]) => put(x, y, s * h, 0, 0, s));
    for (let i = 0; i < tris.length; i += 3) s > 0 ? out.tri(face[tris[i]], face[tris[i + 1]], face[tris[i + 2]]) : out.tri(face[tris[i]], face[tris[i + 2]], face[tris[i + 1]]);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, [nx, ny] = normals[i], rise = h - side;
      const nz = s * bevel, k = rise;
      const a = put(inset[i][0], inset[i][1], s * h, nx * k, ny * k, nz, true), b = put(inset[j][0], inset[j][1], s * h, nx * k, ny * k, nz, true);
      const e = put(p[i][0], p[i][1], s * side, nx * k, ny * k, nz, true), f = put(p[j][0], p[j][1], s * side, nx * k, ny * k, nz, true);
      if (s > 0) { out.tri(e, f, b); out.tri(e, b, a); } else { out.tri(e, b, f); out.tri(e, a, b); }
    }
  }
  if (!sharp) for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, [nx, ny] = normals[i];
    const a = put(p[i][0], p[i][1], -side, nx, ny, 0, true), b = put(p[j][0], p[j][1], -side, nx, ny, 0, true);
    const e = put(p[j][0], p[j][1], side, nx, ny, 0, true), f = put(p[i][0], p[i][1], side, nx, ny, 0, true);
    out.tri(a, b, e); out.tri(a, e, f);
  }
}

export function facet(out: PolySink, bone: number, pts: readonly V3[], r: number): void {
  const [a, b, c] = pts;
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  let nx = u[1] * v[2] - u[2] * v[1], ny = u[2] * v[0] - u[0] * v[2], nz = u[0] * v[1] - u[1] * v[0];
  const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
  for (const s of [1, -1]) {
    const id = pts.map((p) => out.vertex(p[0] + nx * r * s, p[1] + ny * r * s, p[2] + nz * r * s, nx * s, ny * s, nz * s, bone, false));
    for (let i = 2; i < pts.length; i++) s > 0 ? out.tri(id[0], id[i - 1], id[i]) : out.tri(id[0], id[i], id[i - 1]);
  }
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    const ex = q[0] - p[0], ey = q[1] - p[1], ez = q[2] - p[2];
    let sx = ey * nz - ez * ny, sy = ez * nx - ex * nz, sz = ex * ny - ey * nx;
    const k = Math.hypot(sx, sy, sz) || 1; sx /= k; sy /= k; sz /= k;
    const at = (w: V3, s: number) => out.vertex(w[0] + nx * r * s, w[1] + ny * r * s, w[2] + nz * r * s, sx, sy, sz, bone, true);
    const a0 = at(p, -1), b0 = at(q, -1), b1 = at(q, 1), a1 = at(p, 1);
    out.tri(a0, b0, b1); out.tri(a0, b1, a1);
  }
}
