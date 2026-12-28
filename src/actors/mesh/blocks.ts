/** The two blocky looks: a few flat boxes (pixel), and small voxels cut from the same sculpt (voxel). */
import { hash3, substanceId, type Group, type Sculpt, type Sheet } from "../sculpt/model";
import type { FlatBox, V3 } from "../sculpt/prims";
import { boneWeights, boundsOf, makeField, outside } from "./field";
import { hexToInt, type MeshSink } from "./sink";

const FACES: { n: V3; u: V3; v: V3 }[] = [
  { n: [1, 0, 0], u: [0, 1, 0], v: [0, 0, 1] }, { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
  { n: [0, 1, 0], u: [0, 0, 1], v: [1, 0, 0] }, { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
  { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] }, { n: [0, 0, -1], u: [0, 1, 0], v: [1, 0, 0] },
];
export const colorAt = (g: Group, x: number, y: number, z: number): string => (typeof g.color === "string" ? g.color : g.color(x, y, z));

/** Texels are counted in 32nds of a byte range, so a face can be up to 32 texels wide. */
export const TEXEL_SPAN = 32;
function emitBox(out: MeshSink, b: FlatBox, texel: number, seed: number): void {
  const front = out.coat, back = b.back === undefined ? front : { ...front, color: ((c) => () => c)(hexToInt(b.back)) };
  const at = (v: V3): [number, number, number] => [
    b.c[0] + b.m[0] * v[0] + b.m[1] * v[1] + b.m[2] * v[2], b.c[1] + b.m[3] * v[0] + b.m[4] * v[1] + b.m[5] * v[2], b.c[2] + b.m[6] * v[0] + b.m[7] * v[1] + b.m[8] * v[2]];
  for (const f of FACES) {
    out.coat = f.n[2] < 0 ? back : front;
    const n: V3 = [b.m[0] * f.n[0] + b.m[1] * f.n[1] + b.m[2] * f.n[2], b.m[3] * f.n[0] + b.m[4] * f.n[1] + b.m[5] * f.n[2], b.m[6] * f.n[0] + b.m[7] * f.n[1] + b.m[8] * f.n[2]];
    const id = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, t]) => {
      const p = at([0, 1, 2].map((i) => (f.n[i] + f.u[i] * s + f.v[i] * t) * b.h[i]) as unknown as V3);
      const v = out.vertex(p[0], p[1], p[2], n[0], n[1], n[2], b.bone, false);
      // Flat boxes need no seam, openness or wind, so those channels carry the texel grid of the face.
      const w = Math.abs(f.u[0] * b.h[0] + f.u[1] * b.h[1] + f.u[2] * b.h[2]) * 2, h = Math.abs(f.v[0] * b.h[0] + f.v[1] * b.h[1] + f.v[2] * b.h[2]) * 2;
      out.seam(v, s > 0 ? w / texel / TEXEL_SPAN : 0); out.open(v, t > 0 ? h / texel / TEXEL_SPAN : 0); out.flutter(v, seed);
      return v;
    });
    out.tri(id[0], id[1], id[2]); out.tri(id[0], id[2], id[3]);
  }
}

export function flatBoxes(out: MeshSink, sculpt: Sculpt, g: Group): void {
  if (g.px === false || (g.on && !g.px)) return;
  const boxes = g.px ?? g.add.flatMap((p) => p.boxes);
  for (const b of boxes) {
    // One colour per box keeps the faces flat, as the style asks.
    const c = hexToInt(b.color ?? colorAt(g, b.c[0], b.c[1], b.c[2]));
    out.coat = { color: () => c, trim: null, glow: g.glow ?? 0, sub: substanceId(g.sub), trimSub: 0, last: g.dye ?? 0, plain: g.undyed?.map(hexToInt) };
    emitBox(out, b, sculpt.texel ?? 1 / 8, hash3(b.c[0] * 512, b.c[1] * 512, b.c[2] * 512));
  }
}

interface Cube { /** For the wall of a lined cloth: which way its back looks, and the cubes whose paint its two sides wear. */ wall: { inward: V3; front: number; back: number } | null; rgb: number; glow: number; sub: number; last: number; veil: boolean; flutter: number }

/** Cuts groups into voxels. `coarser` enlarges them for bodies so far away that one voxel is smaller than a pixel. */
export function voxelise(solid: MeshSink, veil: MeshSink, sculpt: Sculpt, groups: readonly Group[], coarser = 1): void {
  if (!groups.length) return;
  const s = sculpt.voxel * coarser, mid = sculpt.slim ? 0 : 0.5;
  const every = groups.flatMap((g) => (g.on ? [] : g.add));
  const box = boundsOf(every.length ? every : groups[0].add, s * 2);
  const lo = box.min.map((v) => Math.floor(v / s)), hi = box.max.map((v) => Math.ceil(v / s));
  for (const g of groups) for (const sh of g.sheets ?? []) for (let i = 0; i <= 12; i++) for (let j = 0; j <= 12; j++) {
    const p = sh.at(i / 12, j / 12);
    for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], Math.floor(p[a] / s) - 2); hi[a] = Math.max(hi[a], Math.ceil(p[a] / s) + 2); }
  }
  const [nx, ny, nz] = [hi[0] - lo[0] + 1, hi[1] - lo[1] + 1, hi[2] - lo[2] + 1];
  const at = (i: number, j: number, k: number) => (k * ny + j) * nx + i;
  const cubes: Cube[] = [{ wall: null, rgb: 0, glow: 0, sub: 0, last: 0, veil: false, flutter: 0 }], seen = new Map<string, number>();
  const kind = (g: Group, hex: string, veiled: boolean, flutter = 0, inward: V3 | null = null): number => {
    const f = Math.round(flutter * 4) / 4, key = `${g.name}|${hex}|${veiled}|${f}|${inward ?? ""}`;
    let id = seen.get(key);
    if (id === undefined) { const wall = inward && { inward, front: kind(g, hex, veiled, flutter), back: kind(g, g.lining!, veiled, flutter) }; id = cubes.length; cubes.push({ wall, rgb: hexToInt(hex), glow: g.glow ?? 0, sub: substanceId(g.sub), last: veiled ? 1 : g.undyed?.includes(hex) ? 0 : g.dye ?? 0, veil: veiled, flutter: f }); seen.set(key, id); }
    return id;
  };
  // One grid per bone, so that parts stay whole when they swing. Later groups paint over earlier ones.
  const grids = new Map<number, Uint16Array>(), taken = new Uint8Array(nx * ny * nz);
  const gridOf = (bone: number) => { let g = grids.get(bone); if (!g) { g = new Uint16Array(nx * ny * nz); grids.set(bone, g); } return g; };
  const skins = groups.filter((g) => g.on);
  for (const g of groups) {
    if (g.on || !g.add.length) continue;
    const field = makeField(sculpt, g, false);
    const onTop = skins.filter((k) => k.on === g.name);
    const bones = [...new Set(g.add.map((p) => p.bone))];
    const range = [0, 1, 2].map((a) => [Math.floor(field.min[a] / s) - 1, Math.ceil(field.max[a] / s) + 1]);
    for (let k = range[2][0]; k <= range[2][1]; k++) for (let j = range[1][0]; j <= range[1][1]; j++) for (let i = range[0][0]; i <= range[0][1]; i++) {
      const x = (i + mid) * s, y = (j + 0.5) * s, z = (k + mid) * s;
      let hit: number[] | null = null;
      const whole = field.d(x, y, z);
      if (whole > s) continue;
      if (whole < 0) hit = [boneWeights(field.prims, 1, x, y, z)[0]];
      if (whole < 0 || !g.cut) for (const p of g.add) {
        if (hit?.includes(p.bone) || outside(p, x, y, z) > s) continue;
        // Parts thinner than a voxel are fattened just enough to catch one layer.
        if (p.d(x, y, z) < Math.max(0, 0.52 * s - p.half)) (hit ??= []).push(p.bone);
      }
      if (!hit) continue;
      const cx = i - lo[0], cy = j - lo[1], cz = k - lo[2];
      if (cx < 0 || cy < 0 || cz < 0 || cx >= nx || cy >= ny || cz >= nz) continue;
      let hex = colorAt(g, x, y, z), owner = g;
      for (const t of onTop) if (t.add.some((p) => outside(p, x, y, z) < s && p.d(x, y, z) < 0)) { hex = colorAt(t, x, y, z); owner = t; }
      const id = kind(owner, hex, !!g.veil, g.flutter?.(x, y, z) ?? 0), c = at(cx, cy, cz);
      for (const b of bones.length > 1 ? hit : [bones[0]]) gridOf(b)[c] = id;
      if (!g.veil) taken[c] = 1;
    }
  }
  for (const g of groups) for (const sh of g.sheets ?? []) {
    const [a, b, c] = [sh.at(0, 0.7), sh.at(1, 0.7), sh.at(0.5, 0)], e = sh.at(0.5, 1);
    const nu = Math.max(sh.nu * 3, Math.ceil((dist(a, sh.at(0.5, 0.7)) + dist(sh.at(0.5, 0.7), b)) * 1.6 / s)), nv = Math.max(sh.nv * 2, Math.ceil((dist(c, e) * 2) / s));
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv, p = sh.at(u, v);
      const cx = Math.floor(p[0] / s) - lo[0], cy = Math.floor(p[1] / s) - lo[1], cz = Math.floor(p[2] / s) - lo[2];
      if (cx < 0 || cy < 0 || cz < 0 || cx >= nx || cy >= ny || cz >= nz) continue;
      if (hash3(cx, cy * 3, cz) > (sh.opacity?.(u, v) ?? 1) * 1.15) continue;
      const id = at(cx, cy, cz);
      const [b0, b1, w] = sh.bones(u, v), bone = w > 0.5 ? b1 : b0;
      const cube = kind(g, colorAt(g, p[0], p[1], p[2]), false, sh.flutter?.(u, v) ?? 0, g.lining && !g.veil ? inwardOf(sh, u, v) : null);
      gridOf(bone)[id] = cube;
      // Where solid cloth bends, both bones carry the wall, so no gap opens in it.
      if (!g.veil && w > 0.3 && w < 0.7) gridOf(w > 0.5 ? b0 : b1)[id] = cube;
      taken[id] = 1;
    }
  }
  const size = [nx, ny, nz];
  for (const [bone, cells] of grids) for (const f of FACES) {
    const ax = f.n[0] ? 0 : f.n[1] ? 1 : 2, sign = f.n[ax];
    const au = f.u[0] ? 0 : f.u[1] ? 1 : 2, av = f.v[0] ? 0 : f.v[1] ? 1 : 2;
    const mask = new Int32Array(size[au] * size[av]);
    const q = [0, 0, 0];
    for (let w = 0; w < size[ax]; w++) {
      let any = false;
      for (let b = 0; b < size[av]; b++) for (let a = 0; a < size[au]; a++) {
        q[ax] = w; q[au] = a; q[av] = b;
        const id = cells[at(q[0], q[1], q[2])];
        let m = 0;
        if (id) {
          q[ax] = w + sign;
          const open = q[ax] < 0 || q[ax] >= size[ax] || cells[at(q[0], q[1], q[2])] === 0;
          if (open) {
            // Corner darkness from the eight cells around the open one, counted over the whole body.
            let near = 0;
            for (let db = -1; db <= 1; db++) for (let da = -1; da <= 1; da++) {
              const r = [0, 0, 0]; r[ax] = w + sign; r[au] = a + da; r[av] = b + db;
              if (r[0] < 0 || r[1] < 0 || r[2] < 0 || r[0] >= nx || r[1] >= ny || r[2] >= nz) continue;
              if (taken[at(r[0], r[1], r[2])]) near++;
            }
            const wall = cubes[id].wall, inside = wall !== null && (wall.inward[ax] * sign > 0 || (ax === 1 && sign < 0));
            // Whoever stands below looks up into the lining. It lies in even shade, which also keeps its faces large.
            m = (inside ? wall.back : wall ? wall.front : id) * 4 + (inside ? 1 : Math.min(3, Math.ceil(near / 2.4)));
            any = true;
          }
        }
        mask[b * size[au] + a] = m;
      }
      if (!any) continue;
      for (let b = 0; b < size[av]; b++) for (let a = 0; a < size[au]; a++) {
        const m = mask[b * size[au] + a];
        if (!m) continue;
        let da = 1, db = 1;
        while (a + da < size[au] && mask[b * size[au] + a + da] === m) da++;
        grow: while (b + db < size[av]) { for (let t = 0; t < da; t++) if (mask[(b + db) * size[au] + a + t] !== m) break grow; db++; }
        for (let y = 0; y < db; y++) for (let x = 0; x < da; x++) mask[(b + y) * size[au] + a + x] = 0;
        const c = cubes[m >> 2], out = c.veil ? veil : solid;
        out.coat = { color: () => c.rgb, trim: null, glow: c.glow, sub: c.sub, trimSub: 0, last: c.last };
        const plane = (w + lo[ax] + (sign > 0 ? 1 : 0)) * s;
        const corner = (ua: number, vb: number) => {
          const p = [0, 0, 0]; p[ax] = plane; p[au] = (a + ua * da + lo[au]) * s; p[av] = (b + vb * db + lo[av]) * s;
          const id = out.vertex(p[0], p[1], p[2], f.n[0], f.n[1], f.n[2], bone, false);
          out.open(id, 1 - (m & 3) * 0.2); out.flutter(id, c.flutter);
          return id;
        };
        const v = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)];
        out.tri(v[0], v[1], v[2]); out.tri(v[0], v[2], v[3]);
      }
    }
  }
}
const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** Which way the back of a cloth looks at a point: -1, 0 or 1 along each axis. A cube of its wall wears the lining on those sides. */
function inwardOf(s: Sheet, u: number, v: number): V3 {
  const e = 0.02, a = s.at(Math.max(0, u - e), v), b = s.at(Math.min(1, u + e), v), c = s.at(u, Math.max(0, v - e)), d = s.at(u, Math.min(1, v + e));
  const p = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], q = [d[0] - c[0], d[1] - c[1], d[2] - c[2]];
  const n = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]], l = Math.hypot(n[0], n[1], n[2]) || 1;
  return n.map((k) => (Math.abs(k / l) < 0.3 ? 0 : Math.sign(k))) as unknown as V3;
}
