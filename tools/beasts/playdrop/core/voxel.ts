/** Level 2: the sculpture cut into fine cubes, one stiff piece per limb, with soft shade in the corners. */
import { add, clamp, dot, hash, len, mix, mul, norm, shade, sub, type RGB, type V3 } from './math';
import type { Field } from './field';
import type { Quad } from './lids';
import type { Hold, Sheet } from './sheet';

export interface Bar { bone: number; path: V3[]; r: number[]; flat: number; face: V3; color: (t: number, front: boolean) => RGB }
/** A small mark in the skin. `eye` is the number of the eye it belongs to. */
export interface Dot { bone: number; at: V3; r: number; color: RGB; eye?: number }

const near = (p: V3, a: V3, b: V3): [number, V3] => {
  const ab = sub(b, a), t = clamp(dot(sub(p, a), ab) / (dot(ab, ab) || 1e-9));
  return [t, sub(p, add(a, mul(ab, t)))];
};

export function buildVoxels(sheet: Sheet, all: Field, pieces: { bone: number; bones: string[] }[], bars: Bar[], dots: Dot[], size: number,
  color: (p: V3, n: V3, bone: number) => RGB, seed: number, keep: (p: V3, bone: number) => boolean = () => true,
  lining: (p: V3, n: V3, bone: number) => RGB | undefined = () => undefined): Quad[][] {
  const eyes: Quad[][] = [];
  pieces.forEach((piece, index) => {
    // Pieces overlap at the joints; a hair's breadth keeps their faces from flickering.
    const puff = size * 0.012 * (index % 7);
    const flesh = all.only(piece.bones), own = new Set(piece.bones.map(b => all.bones.indexOf(b)));
    const cells = new Map<string, { at: V3; g: V3; c?: RGB; eye?: number }>();
    const key = (x: number, y: number, z: number): string => x + ',' + y + ',' + z;
    const put = (g: V3, c?: RGB, eye?: number): void => { cells.set(key(...g), { at: [(g[0] + 0.5) * size, (g[1] + 0.5) * size, (g[2] + 0.5) * size], g, c, eye }); };
    if (flesh.blobs.length) {
      const [lo, hi] = flesh.bounds(size);
      for (let z = Math.floor(lo[2] / size); z <= hi[2] / size; z++) for (let y = Math.max(0, Math.floor(lo[1] / size)); y <= hi[1] / size; y++)
        for (let x = Math.floor(lo[0] / size); x <= hi[0] / size; x++) {
          const p: V3 = [(x + 0.5) * size, (y + 0.5) * size, (z + 0.5) * size];
          const d = flesh.at(...p);
          if (d > 0 || !keep(p, piece.bone)) continue;
          // Cubes deep inside get their colour later, and only if a side of them shows.
          if (d < -size * 2.2) { put([x, y, z]); continue; }
          put([x, y, z], color(p, flesh.normal(p[0], p[1], p[2], size * 0.6), piece.bone));
        }
    }
    for (const bar of bars) if (own.has(bar.bone)) {
      const reach = Math.max(...bar.r), steps = bar.path.length - 1, lo = [0, 1, 2].map(i => Math.min(...bar.path.map(p => p[i])) - reach), hi = [0, 1, 2].map(i => Math.max(...bar.path.map(p => p[i])) + reach);
      for (let z = Math.floor(lo[2] / size); z <= hi[2] / size; z++) for (let y = Math.max(0, Math.floor(lo[1] / size)); y <= hi[1] / size; y++) for (let x = Math.floor(lo[0] / size); x <= hi[0] / size; x++) {
        const p: V3 = [(x + 0.5) * size, (y + 0.5) * size, (z + 0.5) * size];
        for (let i = 0; i < steps; i++) {
          const [t, off] = near(p, bar.path[i], bar.path[i + 1]), f = (i + t) / steps, q = f * (bar.r.length - 1), k = Math.min(bar.r.length - 2, Math.floor(q));
          const r = Math.max(size * 0.5, bar.r.length > 1 ? bar.r[k] + (bar.r[k + 1] - bar.r[k]) * (q - k) : bar.r[0]), deep = dot(off, bar.face), wide = len(sub(off, mul(bar.face, deep)));
          if (Math.hypot(wide / r, deep / Math.max(size * 0.5, r * bar.flat)) <= 1) { put([x, y, z], bar.color(f, deep > 0)); break; }
        }
      }
    }
    // Eyes and other small marks recolour the cubes at the surface, or add one if none is there.
    for (const d of dots) if (own.has(d.bone)) {
      const reach = Math.max(d.r, size * 0.5);
      let hit = false;
      for (const cell of cells.values()) if (len(sub(cell.at, d.at)) < reach) { cell.c = d.color; cell.eye = d.eye; hit = true; }
      if (!hit) put([Math.floor(d.at[0] / size), Math.floor(d.at[1] / size), Math.floor(d.at[2] / size)], d.color, d.eye);
    }
    const hold: Hold = [[piece.bone, 1]], solid = (x: number, y: number, z: number): boolean => cells.has(key(x, y, z));
    // Which way each corner moves by the hair's breadth: away from the cubes around it, the same for all faces that meet there.
    const moved = new Map<string, V3>(), away = (x: number, y: number, z: number): V3 => {
      const k = key(x, y, z); let m = moved.get(k);
      if (!m) {
        m = [0, 0, 0];
        for (let i = 0; i < 8; i++) if (solid(x - (i & 1), y - (i >> 1 & 1), z - (i >> 2 & 1))) { m[0] += i & 1 ? 1 : -1; m[1] += i >> 1 & 1 ? 1 : -1; m[2] += i >> 2 & 1 ? 1 : -1; }
        moved.set(k, m = m.map(v => Math.sign(v) * puff) as V3);
      }
      return m;
    };
    for (const { at, g, c, eye } of cells.values()) {
      const own = 0.965 + 0.07 * hash(g[0] + seed, g[1], g[2]);
      for (let axis = 0; axis < 3; axis++) for (const s of [-1, 1]) {
        const n: V3 = [0, 0, 0]; n[axis] = s;
        if (solid(g[0] + n[0], g[1] + n[1], g[2] + n[2])) continue;
        const tone = shade(lining(at, n, piece.bone) ?? c ?? color(at, n, piece.bone), own);
        const u: V3 = [0, 0, 0], v: V3 = [0, 0, 0];
        u[(axis + 1) % 3] = 1; v[(axis + 2) % 3] = 1;
        const quad = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
          const at = add(add(g, [0.5, 0.5, 0.5]), mul(add(add(mul(u, a), mul(v, b)), n), 0.5));
          const out = add(g, n), e1 = solid(...add(out, mul(u, a))), e2 = solid(...add(out, mul(v, b))), e3 = solid(...add(out, add(mul(u, a), mul(v, b))));
          return { p: puff ? add(mul(at, size), away(Math.round(at[0]), Math.round(at[1]), Math.round(at[2]))) : mul(at, size), dim: e1 && e2 ? 0.62 : 1 - 0.13 * (+e1 + +e2 + +e3) };
        });
        if (s < 0) quad.reverse();
        // Turn the split so the soft shade runs smoothly across the face.
        if (quad[0].dim + quad[2].dim < quad[1].dim + quad[3].dim) quad.push(quad.shift()!);
        if (eye !== undefined) (eyes[eye] ??= []).push({ n, corners: quad.map(q => q.p) });
        const lit = n[1] > 0 ? 1.03 : n[1] < 0 ? 0.86 : 1;
        sheet.face(quad.map(q => q.p), quad.map(q => shade(mix(tone, '#1c1626', (1 - q.dim) * 0.35), q.dim * lit)), hold, norm(n));
      }
    }
  });
  return eyes;
}
