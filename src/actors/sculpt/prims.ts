/**
 * Sculpting primitives. Every actor and item is described once with these, in rest pose, in metres.
 * A primitive can answer three questions, so one description feeds all four looks:
 *   d()      signed distance, for smooth meshes, voxels, occlusion and seams
 *   boxes    a few flat boxes, for the pixel look
 *   exact()  a crisp parametric mesh, for hard objects such as blades and lamp parts
 * Nothing here may import three.js: this code also runs in the mesh worker.
 */
import type { PolySink } from "../mesh/poly";
import * as poly from "../mesh/poly";

export type V3 = readonly [number, number, number];
export type V2 = readonly [number, number];
/** Row-major 3x3, local to model. */
export type M3 = readonly number[];

export interface FlatBox { c: V3; h: V3; m: M3; bone: number; color?: string; /** Colour of the side that looks along local -Z, for cloth with a lining. */ back?: string }

export interface Prim {
  bone: number;
  d(x: number, y: number, z: number): number;
  min: V3; max: V3;
  /** Thinnest half size. Voxelising uses it so that thin parts keep at least one layer. */
  half: number;
  boxes: FlatBox[];
  exact(out: PolySink, detail: number): void;
}

const RAD = Math.PI / 180;
export const IDENTITY: M3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** Euler degrees, applied X first, then Y, then Z. */
export function turnBy(rot?: V3): M3 {
  if (!rot) return IDENTITY;
  const [a, b, c] = [rot[0] * RAD, rot[1] * RAD, rot[2] * RAD];
  const sx = Math.sin(a), cx = Math.cos(a), sy = Math.sin(b), cy = Math.cos(b), sz = Math.sin(c), cz = Math.cos(c);
  return [
    cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx,
    sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx,
    -sy, cy * sx, cy * cx,
  ];
}
export const mulM = (m: M3, x: number, y: number, z: number): [number, number, number] =>
  [m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z];

/** Matrix whose Y axis runs from a to b. */
export function alongY(a: V3, b: V3): { m: M3; len: number } {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz) || 1e-6;
  const y: V3 = [dx / len, dy / len, dz / len];
  // Keep the box roll stable: the local Z axis stays as close to model +Z as the direction allows.
  const ref: V3 = Math.abs(y[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1];
  let xx = y[1] * ref[2] - y[2] * ref[1], xy = y[2] * ref[0] - y[0] * ref[2], xz = y[0] * ref[1] - y[1] * ref[0];
  const xl = Math.hypot(xx, xy, xz) || 1; xx /= xl; xy /= xl; xz /= xl;
  const zx = xy * y[2] - xz * y[1], zy = xz * y[0] - xx * y[2], zz = xx * y[1] - xy * y[0];
  return { m: [xx, y[0], zx, xy, y[1], zy, xz, y[2], zz], len };
}

/** Bounds of a local box after placement. */
function bounds(c: V3, h: V3, m: M3): { min: V3; max: V3 } {
  const e = [0, 1, 2].map((r) => Math.abs(m[r * 3]) * h[0] + Math.abs(m[r * 3 + 1]) * h[1] + Math.abs(m[r * 3 + 2]) * h[2]);
  return { min: [c[0] - e[0], c[1] - e[1], c[2] - e[2]], max: [c[0] + e[0], c[1] + e[1], c[2] + e[2]] };
}

/** Wrap a distance function written in local space. */
function placed(
  bone: number, c: V3, m: M3, h: V3, local: (x: number, y: number, z: number) => number,
  boxes: FlatBox[], exact: Prim["exact"], half = Math.min(h[0], h[1], h[2]),
): Prim {
  const [a0, a1, a2, b0, b1, b2, c0, c1, c2] = m;
  const [cx, cy, cz] = c;
  return {
    bone, ...bounds(c, h, m), half, boxes, exact,
    d(x, y, z) {
      const px = x - cx, py = y - cy, pz = z - cz;
      return local(a0 * px + b0 * py + c0 * pz, a1 * px + b1 * py + c1 * pz, a2 * px + b2 * py + c2 * pz);
    },
  };
}

/** Sphere or ellipsoid. */
export function ball(bone: number, c: V3, r: number | V3, rot?: V3): Prim {
  const m = turnBy(rot);
  const h: V3 = typeof r === "number" ? [r, r, r] : r;
  const [rx, ry, rz] = h;
  const least = Math.min(rx, ry, rz);
  const local = typeof r === "number"
    ? (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z) - r
    : (x: number, y: number, z: number) => {
        const k0 = Math.hypot(x / rx, y / ry, z / rz), k1 = Math.hypot(x / (rx * rx), y / (ry * ry), z / (rz * rz));
        return k1 < 1e-6 ? -least : (k0 * (k0 - 1)) / k1;
      };
  // A box that keeps the ellipsoid's visual weight sits a little inside its bounds.
  const box: FlatBox = { c, h: [rx * 0.86, ry * 0.88, rz * 0.86], m, bone };
  return placed(bone, c, m, h, local, [box], (out, detail) => poly.ellipsoid(out, bone, c, h, m, detail));
}

/** Rounded cone between two points. */
export function pill(bone: number, a: V3, b: V3, ra: number, rb = ra): Prim {
  const bax = b[0] - a[0], bay = b[1] - a[1], baz = b[2] - a[2];
  const l2 = bax * bax + bay * bay + baz * baz || 1e-9, rr = ra - rb, a2 = l2 - rr * rr, il2 = 1 / l2;
  const { m, len } = alongY(a, b);
  const mid: V3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  const r = Math.max(ra, rb), w = (ra + rb) * 0.45;
  return {
    bone, half: Math.min(ra, rb),
    min: [Math.min(a[0] - ra, b[0] - rb), Math.min(a[1] - ra, b[1] - rb), Math.min(a[2] - ra, b[2] - rb)],
    max: [Math.max(a[0] + ra, b[0] + rb), Math.max(a[1] + ra, b[1] + rb), Math.max(a[2] + ra, b[2] + rb)],
    boxes: [{ c: mid, h: [w, len / 2 + r * 0.55, w], m, bone }],
    exact: (out, detail) => poly.capsule(out, bone, a, b, ra, rb, m, len, detail),
    d(x, y, z) {
      const px = x - a[0], py = y - a[1], pz = z - a[2];
      const yy = px * bax + py * bay + pz * baz, zz = yy - l2;
      const qx = px * l2 - bax * yy, qy = py * l2 - bay * yy, qz = pz * l2 - baz * yy;
      const x2 = qx * qx + qy * qy + qz * qz, y2 = yy * yy * l2, z2 = zz * zz * l2;
      const k = Math.sign(rr) * rr * rr * x2;
      if (Math.sign(zz) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - rb;
      if (Math.sign(yy) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - ra;
      return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - ra;
    },
  };
}

/** Rounded box. `h` is the half size including the rounding. */
export function slab(bone: number, c: V3, h: V3, round = 0.02, rot?: V3): Prim {
  const m = turnBy(rot), rd = Math.min(round, h[0], h[1], h[2]);
  const hx = h[0] - rd, hy = h[1] - rd, hz = h[2] - rd;
  const local = (x: number, y: number, z: number) => {
    const qx = Math.abs(x) - hx, qy = Math.abs(y) - hy, qz = Math.abs(z) - hz;
    const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0);
    return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, qy, qz), 0) - rd;
  };
  return placed(bone, c, m, h, local, [{ c, h, m, bone }], (out, detail) => poly.roundedBox(out, bone, c, h, rd, m, detail));
}

/** Ring in the local XZ plane. `arc` is the half opening in degrees kept around +Z; 180 is a full ring. */
export function ring(bone: number, c: V3, radius: number, thick: number, rot?: V3, arc = 180): Prim {
  const m = turnBy(rot), full = arc >= 180, sa = Math.sin(arc * RAD), ca = Math.cos(arc * RAD);
  const local = (x: number, y: number, z: number) => {
    const ax = Math.abs(x);
    const k = full || ca * ax <= sa * z ? Math.sqrt(ax * ax + z * z) : ax * sa + z * ca;
    return Math.sqrt(Math.max(0, x * x + y * y + z * z + radius * radius - 2 * radius * k)) - thick;
  };
  const boxes: FlatBox[] = [];
  const parts = full ? 8 : Math.max(2, Math.round(arc / 28));
  const step = (2 * arc * RAD) / parts;
  for (let i = 0; i < parts; i++) {
    const t = -arc * RAD + step * (i + 0.5);
    const p = mulM(m, Math.sin(t) * radius, 0, Math.cos(t) * radius);
    const yaw = turnBy([0, t / RAD, 0]);
    boxes.push({
      c: [c[0] + p[0], c[1] + p[1], c[2] + p[2]], bone, m: mulMM(m, yaw),
      h: [Math.tan(Math.min(step / 2, 0.7)) * radius * 1.06, thick, thick],
    });
  }
  const e = radius + thick;
  return placed(bone, c, m, [e, thick, e], local, boxes,
    (out, detail) => poly.torus(out, bone, c, radius, thick, arc * RAD, m, detail));
}

export function mulMM(a: M3, b: M3): M3 {
  const o: number[] = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o.push(a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]);
  return o;
}

/** Signed distance to a closed polygon; `openEdge` marks an edge that closes the shape but is not a surface. */
function polygonDistance(pts: readonly V2[], x: number, y: number, openEdge = -1): number {
  let d = Infinity, s = 1;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const ex = pts[j][0] - pts[i][0], ey = pts[j][1] - pts[i][1], wx = x - pts[i][0], wy = y - pts[i][1];
    if (i !== openEdge) {
      const t = Math.min(1, Math.max(0, (wx * ex + wy * ey) / (ex * ex + ey * ey || 1e-12)));
      const bx = wx - ex * t, by = wy - ey * t;
      d = Math.min(d, bx * bx + by * by);
    }
    const c1 = y >= pts[i][1], c2 = y < pts[j][1], c3 = ex * wy > ey * wx;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
  }
  return s * Math.sqrt(d);
}

/**
 * Lathe: a profile of [radius, y] points from bottom to top, spun around local Y.
 * `sides` above 0 gives a faceted solid, for crystals and coal.
 */
export function lathe(bone: number, c: V3, profile: readonly V2[], rot?: V3, sides = 0): Prim {
  const m = turnBy(rot);
  const loop: V2[] = [[0, profile[0][1]], ...profile, [0, profile[profile.length - 1][1]]];
  let rMax = 0, lo = Infinity, hi = -Infinity;
  for (const [r, y] of profile) { rMax = Math.max(rMax, r); lo = Math.min(lo, y); hi = Math.max(hi, y); }
  const step = sides > 0 ? (2 * Math.PI) / sides : 0;
  const local = (x: number, y: number, z: number) => {
    let r = Math.sqrt(x * x + z * z);
    if (sides > 0) {
      const a = Math.atan2(x, z), k = a - step * Math.round(a / step);
      r = (r * Math.cos(k)) / Math.cos(step / 2);           // facet corners reach the profile radius
    }
    return polygonDistance(loop, r, y, 0);
  };
  // Boxes: merge neighbouring profile rows into at most three stacked slabs.
  const boxes: FlatBox[] = [];
  const slabs = Math.min(3, Math.max(1, profile.length - 1));
  for (let i = 0; i < slabs; i++) {
    const y0 = lo + ((hi - lo) * i) / slabs, y1 = lo + ((hi - lo) * (i + 1)) / slabs;
    let r = 0;
    for (let k = 0; k <= 4; k++) r = Math.max(r, radiusAt(profile, y0 + ((y1 - y0) * (k + 0.5)) / 5));
    if (r < 0.004) continue;
    const p = mulM(m, 0, (y0 + y1) / 2, 0);
    boxes.push({ c: [c[0] + p[0], c[1] + p[1], c[2] + p[2]], h: [r * 0.86, (y1 - y0) / 2, r * 0.86], m, bone });
  }
  const mid = mulM(m, 0, (lo + hi) / 2, 0);
  const p = placed(bone, c, m, [rMax, (hi - lo) / 2, rMax], local, boxes,
    (out, detail) => poly.lathe(out, bone, c, profile, m, sides, detail));
  const b = bounds([c[0] + mid[0], c[1] + mid[1], c[2] + mid[2]], [rMax, (hi - lo) / 2, rMax], m);
  return { ...p, ...b };
}
function radiusAt(profile: readonly V2[], y: number): number {
  let best = 0;
  for (let i = 1; i < profile.length; i++) {
    const [r0, y0] = profile[i - 1], [r1, y1] = profile[i];
    if ((y - y0) * (y - y1) <= 0) best = Math.max(best, Math.abs(y1 - y0) < 1e-6 ? Math.max(r0, r1) : r0 + ((r1 - r0) * (y - y0)) / (y1 - y0));
  }
  return best;
}

export interface PlateOptions {
  /** Width of the bevel from the outline inward. */
  bevel?: number;
  /** True for a blade: the outline is a sharp edge with no side wall. */
  sharp?: boolean;
  rot?: V3;
  /** Flat boxes to use in the pixel look instead of one box around the outline, in local [x, y, halfX, halfY]. */
  px?: readonly (readonly [number, number, number, number])[];
}
/** Flat shape cut from a sheet: an outline in local XY, `thick` deep along Z. */
export function plate(bone: number, c: V3, outline: readonly V2[], thick: number, o: PlateOptions = {}): Prim {
  const m = turnBy(o.rot), h = thick / 2, bevel = o.bevel ?? Math.min(thick * 0.35, 0.01);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of outline) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const local = (x: number, y: number, z: number) => {
    const d2 = polygonDistance(outline, x, y);
    const hh = o.sharp ? h * Math.min(1, Math.max(0.15, -d2 / bevel)) : h;
    const dz = Math.abs(z) - hh, a = Math.max(d2, 0), b = Math.max(dz, 0);
    return Math.min(Math.max(d2, dz), 0) + Math.sqrt(a * a + b * b);
  };
  const rects = o.px ?? [[(x0 + x1) / 2, (y0 + y1) / 2, ((x1 - x0) / 2) * 0.88, ((y1 - y0) / 2) * 0.94] as const];
  const boxes = rects.map(([x, y, hx, hy]): FlatBox => {
    const p = mulM(m, x, y, 0);
    return { c: [c[0] + p[0], c[1] + p[1], c[2] + p[2]], h: [hx, hy, Math.max(h, 0.012)], m, bone };
  });
  const mid = mulM(m, (x0 + x1) / 2, (y0 + y1) / 2, 0);
  const p = placed(bone, c, m, [1, 1, 1], local, boxes,
    (out) => poly.plate(out, bone, c, outline, h, bevel, !!o.sharp, m), h);
  return { ...p, ...bounds([c[0] + mid[0], c[1] + mid[1], c[2] + mid[2]], [(x1 - x0) / 2, (y1 - y0) / 2, h], m) };
}

/** One folded facet: a flat convex polygon with a little thickness. Corners are in model space. */
export function facet(bone: number, pts: readonly V3[], thick: number): Prim {
  const r = thick / 2;
  const min: [number, number, number] = [Infinity, Infinity, Infinity], max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const p of pts) for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], p[i] - r); max[i] = Math.max(max[i], p[i] + r); }
  const tris: [V3, V3, V3][] = [];
  for (let i = 2; i < pts.length; i++) tris.push([pts[0], pts[i - 1], pts[i]]);
  // Box: the longest edge gives the direction, the farthest corner gives the width.
  let a = pts[0], b = pts[1];
  for (const p of pts) for (const q of pts) if (dist(p, q) > dist(a, b)) { a = p; b = q; }
  const { m, len } = alongY(a, b);
  let lo = 0, hi = 0, lz = 0, hz = 0;
  for (const p of pts) {
    const q = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
    const lx = m[0] * q[0] + m[3] * q[1] + m[6] * q[2], z = m[2] * q[0] + m[5] * q[1] + m[8] * q[2];
    lo = Math.min(lo, lx); hi = Math.max(hi, lx); lz = Math.min(lz, z); hz = Math.max(hz, z);
  }
  const off = mulM(m, (lo + hi) / 2, len / 2, (lz + hz) / 2);
  const box: FlatBox = {
    c: [a[0] + off[0], a[1] + off[1], a[2] + off[2]], m, bone,
    h: [Math.max(((hi - lo) / 2) * 0.7, 0.014), len / 2, Math.max(((hz - lz) / 2) * 0.7, 0.014)],
  };
  return {
    bone, min, max, half: r, boxes: [box],
    exact: (out) => poly.facet(out, bone, pts, r),
    d(x, y, z) {
      let best = Infinity;
      for (const [p, q, s] of tris) best = Math.min(best, triangleDistance2(x, y, z, p, q, s));
      return Math.sqrt(best) - r;
    },
  };
}
const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function triangleDistance2(x: number, y: number, z: number, a: V3, b: V3, c: V3): number {
  // Closest point on a triangle, by region.
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2], acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
  const apx = x - a[0], apy = y - a[1], apz = z - a[2];
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  const sq = (px: number, py: number, pz: number) => (x - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2;
  if (d1 <= 0 && d2 <= 0) return sq(a[0], a[1], a[2]);
  const bpx = x - b[0], bpy = y - b[1], bpz = z - b[2];
  const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) return sq(b[0], b[1], b[2]);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return sq(a[0] + abx * v, a[1] + aby * v, a[2] + abz * v); }
  const cpx = x - c[0], cpy = y - c[1], cpz = z - c[2];
  const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) return sq(c[0], c[1], c[2]);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return sq(a[0] + acx * w, a[1] + acy * w, a[2] + acz * w); }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return sq(b[0] + (c[0] - b[0]) * w, b[1] + (c[1] - b[1]) * w, b[2] + (c[2] - b[2]) * w);
  }
  const k = 1 / (va + vb + vc), v = vb * k, w = vc * k;
  return sq(a[0] + abx * v + acx * w, a[1] + aby * v + acy * w, a[2] + abz * v + acz * w);
}

/** A chain of rounded cones through points. One bone for all, or one per segment. */
export function strand(bones: number | readonly number[], pts: readonly V3[], radii: number | readonly number[]): Prim[] {
  const out: Prim[] = [];
  for (let i = 1; i < pts.length; i++) {
    const r = (k: number) => (typeof radii === "number" ? radii : radii[Math.min(k, radii.length - 1)]);
    out.push(pill(typeof bones === "number" ? bones : bones[Math.min(i - 1, bones.length - 1)], pts[i - 1], pts[i], r(i - 1), r(i)));
  }
  return out;
}

/** Leaf outline from the base at the origin up +Y. `belly` is where it is widest, 0..1. */
export function leafShape(length: number, width: number, belly = 0.45, points = 7): V2[] {
  const side: V2[] = [];
  for (let i = 0; i <= points; i++) {
    const t = i / points;
    const w = t < belly ? Math.sin((t / belly) * Math.PI * 0.5) : Math.cos(((t - belly) / (1 - belly)) * Math.PI * 0.5);
    side.push([(width / 2) * Math.max(0, w), t * length]);
  }
  const left = side.slice(1, -1).reverse().map(([x, y]): V2 => [-x, y]);
  return [...side, ...left];
}
