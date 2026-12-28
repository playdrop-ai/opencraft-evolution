/** The sculpture: masses of flesh that melt into each other, as a distance field. Negative is inside. */
import { clamp, flipX, lerp, rad, type V3 } from './math';
import type { Level, Mass } from './types';

interface Blob {
  bone: number; cut: boolean; k: number;
  // limb
  a?: V3; ba?: V3; bb: number; ra: number; rb: number; wide: number;
  // ball
  c?: V3; ir?: V3; ir2?: V3; m?: number[];
  // bounding ball, for skipping
  o: V3; R: number;
}

const other = (bone: string): string => bone.replace(/L(\d*)$/, 'R$1');

/** Writes the other side of everything marked `mirror`. Bones ending in L (or L1, L2...) become R. */
export function bothSides<T extends { mirror?: boolean; bone: string }>(list: T[], flip: (item: T) => T): T[] {
  return list.flatMap(item => item.mirror ? [item, { ...flip(item), bone: other(item.bone) }] : [item]);
}

export class Field {
  readonly blobs: Blob[];
  readonly bones: string[];
  /** Fine voxels are cut from boxier flesh: flat sides with rounded corners, instead of terraces like a map of hills. */
  readonly boxy: boolean;
  constructor(masses: Mass[], bones: string[], level: Level) {
    this.bones = bones; this.boxy = level === 2;
    const both = bothSides(masses.filter(m => m.only ? m.only.includes(level) : true), (m): Mass => ({
      ...m, ball: m.ball && flipX(m.ball), limb: m.limb && [flipX(m.limb[0]), flipX(m.limb[1])],
      turn: m.turn && [m.turn[0], -m.turn[1], -m.turn[2]],
    }));
    this.blobs = both.map(m => {
      const bone = bones.indexOf(m.bone);
      if (bone < 0) throw new Error('Unknown bone ' + m.bone);
      const base = { bone, cut: !!m.cut, k: m.k ?? 0.04, bb: 0, ra: 0, rb: 0, wide: m.wide ?? 1 };
      if (m.limb) {
        const [a, b] = m.limb, ba: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ra = m.ra ?? 0.05, rb = m.rb ?? ra;
        const o: V3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
        return { ...base, a, ba, bb: ba[0] ** 2 + ba[1] ** 2 + ba[2] ** 2 || 1e-9, ra, rb, o,
          R: Math.sqrt(ba[0] ** 2 + ba[1] ** 2 + ba[2] ** 2) / 2 + Math.max(ra, rb) * Math.max(1, base.wide) };
      }
      const c = m.ball!, r = m.r!;
      let mat: number[] | undefined;
      if (m.turn) {
        const x = m.turn[0] * rad, y = m.turn[1] * rad, z = m.turn[2] * rad;
        const cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y), cz = Math.cos(z), sz = Math.sin(z);
        // Rz Ry Rx, stored by rows; its transpose turns a point back into the ball's own axes.
        mat = [cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx, sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx, -sy, cy * sx, cy * cx];
      }
      return { ...base, c, ir: [1 / r[0], 1 / r[1], 1 / r[2]], ir2: [1 / r[0] ** 2, 1 / r[1] ** 2, 1 / r[2] ** 2], m: mat, o: c, R: Math.max(...r) };
    });
  }

  /** Distance to one blob. */
  one(b: Blob, x: number, y: number, z: number): number {
    if (b.a) {
      const ba = b.ba!;
      let px = x - b.a[0];
      const py = y - b.a[1], pz = z - b.a[2];
      const t = clamp((px * ba[0] + py * ba[1] + pz * ba[2]) / b.bb);
      px = (px - ba[0] * t) / b.wide;
      const qy = py - ba[1] * t, qz = pz - ba[2] * t;
      const d = (this.boxy ? Math.sqrt(Math.sqrt(px ** 4 + qy ** 4 + qz ** 4)) : Math.sqrt(px * px + qy * qy + qz * qz)) - lerp(b.ra, b.rb, t);
      return b.wide < 1 ? d * lerp(b.wide, 1, 0.5) : d;
    }
    let px = x - b.c![0], py = y - b.c![1], pz = z - b.c![2];
    if (b.m) { const m = b.m; [px, py, pz] = [m[0] * px + m[3] * py + m[6] * pz, m[1] * px + m[4] * py + m[7] * pz, m[2] * px + m[5] * py + m[8] * pz]; }
    const ir = b.ir!, i2 = b.ir2!;
    if (this.boxy) { const k = Math.sqrt(Math.sqrt((px * ir[0]) ** 4 + (py * ir[1]) ** 4 + (pz * ir[2]) ** 4)); return k < 1e-6 ? -Math.min(1 / ir[0], 1 / ir[1], 1 / ir[2]) : Math.sqrt(px * px + py * py + pz * pz) * (1 - 1 / k); }
    const k0 = Math.sqrt((px * ir[0]) ** 2 + (py * ir[1]) ** 2 + (pz * ir[2]) ** 2);
    const k1 = Math.sqrt((px * i2[0]) ** 2 + (py * i2[1]) ** 2 + (pz * i2[2]) ** 2);
    return k1 < 1e-9 ? -Math.min(1 / ir[0], 1 / ir[1], 1 / ir[2]) : k0 * (k0 - 1) / k1;
  }

  /** Blobs that can matter inside a ball around a point. */
  near(x: number, y: number, z: number, reach: number, from: Blob[] = this.blobs): Blob[] {
    return from.filter(b => Math.hypot(x - b.o[0], y - b.o[1], z - b.o[2]) < b.R + reach + b.k * 1.5);
  }

  at(x: number, y: number, z: number, blobs: Blob[] = this.blobs): number {
    let d = 1e3;
    for (let i = 0; i < blobs.length; i++) {
      const b = blobs[i], e = this.one(b, x, y, z), k = b.k;
      if (b.cut) {
        const h = Math.max(k - Math.abs(d + e), 0) / k;
        d = Math.max(d, -e) + h * h * k * 0.25;
      } else {
        const h = Math.max(k - Math.abs(d - e), 0) / k;
        d = Math.min(d, e) - h * h * k * 0.25;
      }
    }
    return d;
  }

  normal(x: number, y: number, z: number, e: number, blobs: Blob[] = this.blobs): V3 {
    const nx = this.at(x + e, y, z, blobs) - this.at(x - e, y, z, blobs);
    const ny = this.at(x, y + e, z, blobs) - this.at(x, y - e, z, blobs);
    const nz = this.at(x, y, z + e, blobs) - this.at(x, y, z - e, blobs);
    const l = Math.hypot(nx, ny, nz) || 1;
    return [nx / l, ny / l, nz / l];
  }

  /** How open the surroundings are, 0 (deep fold) to 1. */
  open(p: V3, n: V3, reach: number): number {
    let sum = 0, weight = 0;
    for (let i = 1; i <= 4; i++) {
      const h = reach * i / 4, w = 1 / i;
      sum += w * clamp(this.at(p[0] + n[0] * h, p[1] + n[1] * h, p[2] + n[2] * h) / h);
      weight += w;
    }
    return sum / weight;
  }

  /** Up to four bones that move this point, with weights that add up to 1. */
  hold(x: number, y: number, z: number, soft: number): [number, number][] {
    const best = new Map<number, number>();
    let low = 1e3;
    for (const b of this.blobs) {
      if (b.cut) continue;
      const d = this.one(b, x, y, z);
      if (d < (best.get(b.bone) ?? 1e3)) best.set(b.bone, d);
      if (d < low) low = d;
    }
    const list = [...best].map(([bone, d]): [number, number] => [bone, Math.exp(-((d - low) / soft) * 1.6)])
      .filter(e => e[1] > 0.03).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = list.reduce((s, e) => s + e[1], 0);
    return list.map(([bone, w]) => [bone, w / sum]);
  }

  bounds(pad: number): [V3, V3] {
    const lo: V3 = [1e3, 1e3, 1e3], hi: V3 = [-1e3, -1e3, -1e3];
    for (const b of this.blobs) if (!b.cut) {
      // Tight for limbs and turned balls alike would be longer code; the net skips empty space anyway.
      const ends = b.a ? [b.a, [b.a[0] + b.ba![0], b.a[1] + b.ba![1], b.a[2] + b.ba![2]] as V3] : [b.c!];
      const r = b.a ? Math.max(b.ra, b.rb) * Math.max(1, b.wide) : b.R;
      for (const e of ends) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], e[i] - r - pad); hi[i] = Math.max(hi[i], e[i] + r + pad); }
    }
    return [lo, hi];
  }

  /** The same flesh, only on some bones. */
  only(bones: string[]): Field {
    const keep = new Set(bones.map(b => this.bones.indexOf(b)));
    const part: Field = Object.create(Field.prototype);
    Object.assign(part, { bones: this.bones, boxy: this.boxy, blobs: this.blobs.filter(b => keep.has(b.bone)) });
    return part;
  }
}
