/** Small helpers shared by the actor sculpts. */
import type { BoneDef, Sculpt, Sheet } from "../sculpt/model";
import { turnBy, type FlatBox, type V3 } from "../sculpt/prims";
import type { Animator } from "../rig/pose";

export interface ActorModel {
  sculpt: Sculpt;
  bones: BoneDef[];
  animate: Animator;
  /** Body box in metres (width, height), the same in every look. Rest pose stands on y = 0. */
  size: { width: number; height: number; length: number };
  /** Bone that carries a held item, with the grip point in rest pose. */
  grip?: { bone: number; at: V3; /** Size of small things and of tools in this hand. */ palm?: number; tool?: number };
  /** Brings the sculpt to the size of the body the simulation uses. */
  fit?: { zoom: number; lift: number };
  /** Light given off at the bone, for styles that want a point light. */
  lamp?: { bone: number; color: string; strength: number };
  /** Share of the light of lamps that its cloth swallows, for pale bodies that would glare right over a flame. */
  drinks?: number;
  /** When it leaves the world it is seen to fall and fold up, for this many seconds. */
  folds?: number;
  /** Step cycles a second at a speed. With it the steps are added up from frame to frame: see beasts/pace.ts. */
  paces?(speed: number): number;
  /** Lives in water, so nothing there counts as falling. */
  swims?: boolean;
  /** Where a rider sits, in rest pose. */
  seat?: { bone: number; at: V3 };
  /** Dyes picked by the seeded tint. */
  dyes?: readonly string[];
}

/** Both sides of a body at once: s is +1 for the left side (+X) and -1 for the right. */
export const sides = <T>(f: (s: 1 | -1) => T[]): T[] => [...f(1), ...f(-1)];
/** Colour that changes where a value crosses a limit. */
export const split = (a: string, b: string, side: (x: number, y: number, z: number) => boolean) =>
  (x: number, y: number, z: number): string => (side(x, y, z) ? b : a);

/** A hand-placed box for the pixel look. */
export const bx = (bone: number, c: V3, h: V3, color?: string, rot?: V3): FlatBox => ({ bone, c, h, m: turnBy(rot), color });

/** Tears a cloth sheet into flat strips for the pixel look: `cols` across, `rows` down, thinner toward the hem. */
export function sheetBoxes(s: Sheet, cols: number, rows: number, tones: readonly string[], keep: (c: number, r: number) => boolean = () => true, back?: string): FlatBox[] {
  const out: FlatBox[] = [], len = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (!keep(c, r)) continue;
    const u = (c + 0.5) / cols, v = (r + 0.5) / rows, du = 0.5 / cols, dv = 0.5 / rows;
    const m = s.at(u, v), l = s.at(u - du, v), q = s.at(u + du, v), a = s.at(u, v - dv), z = s.at(u, v + dv);
    const w = len(l, q) / 2, h = len(a, z) / 2;
    const y: V3 = [(a[0] - z[0]) / (2 * h || 1), (a[1] - z[1]) / (2 * h || 1), (a[2] - z[2]) / (2 * h || 1)];
    let x: [number, number, number] = [q[0] - l[0], q[1] - l[1], q[2] - l[2]];
    const k = x[0] * y[0] + x[1] * y[1] + x[2] * y[2]; x = [x[0] - y[0] * k, x[1] - y[1] * k, x[2] - y[2] * k];
    const xl = Math.hypot(...x) || 1; x = [x[0] / xl, x[1] / xl, x[2] / xl];
    const n: V3 = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
    const [b0, b1, share] = s.bones(u, v), taper = (s.opacity?.(u, v) ?? 1) * 0.5 + 0.5;
    out.push({ bone: share > 0.5 ? b1 : b0, c: m, h: [w * 1.04 * taper, h * 1.05, Math.max(s.thick, 0.02)], m: [x[0], y[0], n[0], x[1], y[1], n[1], x[2], y[2], n[2]], color: tones[(c + r) % tones.length], back });
  }
  return out;
}

/** Smooth path through points, t from 0 to 1. */
export function curve(pts: readonly V3[], t: number): V3 {
  const n = pts.length - 1, f = Math.max(0, Math.min(n - 1e-6, t * n)), i = Math.floor(f), k = f - i;
  const p = (j: number) => pts[Math.max(0, Math.min(n, j))];
  const [a, b, c, d] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
  return [0, 1, 2].map((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * k + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * k * k + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * k * k * k)) as unknown as V3;
}
/** Value along evenly spaced keys. */
export function ramp(keys: readonly number[], t: number): number {
  const f = Math.max(0, Math.min(1, t)) * (keys.length - 1), i = Math.min(keys.length - 2, Math.floor(f)), k = f - i;
  return keys[i] + (keys[i + 1] - keys[i]) * k * k * (3 - 2 * k);
}
/** Spreads a chain of bones along a sheet from top to hem. */
export function chainBones(bones: readonly number[], v: number): readonly [number, number, number] {
  const f = Math.max(0, Math.min(0.9999, v)) * bones.length - 0.5;
  if (f <= 0) return [bones[0], bones[0], 0];
  const i = Math.min(bones.length - 1, Math.floor(f)), j = Math.min(bones.length - 1, i + 1);
  return i === j ? [bones[i], bones[i], 0] : [bones[i], bones[j], f - i];
}
