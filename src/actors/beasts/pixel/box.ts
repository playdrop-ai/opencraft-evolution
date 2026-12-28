/**
 * Animals of the pixel look: a few boxes at exactly 16 texels a metre, each face with a painted picture. The pictures are
 * drawn here as data and laid down as flat squares, so they need neither a texture nor a material of their own.
 */
import { SUBSTANCES } from "../../sculpt/model";
import type { V3 } from "../../sculpt/prims";
import type { MeshData } from "../../mesh/sink";
import type { Beat } from "../../rig/pose";
import type { BoxPose } from "../beast";

export type Side = "front" | "back" | "left" | "right" | "top" | "bottom";
/** One texel: which side, column and row as seen by who looks at that side, and its place in the body in texels. */
export interface Spot { side: Side; u: number; v: number; w: number; h: number; x: number; y: number; z: number }
/** A colour, or nothing for a hole. */
export type Paint = (s: Spot) => string;
export interface Box { bone: number; /** Low corner and size in texels. +Z is ahead, +X its left. */ at: V3; size: V3; paint: Paint; /** Share of a texel's colour that a collar's dye takes. */ dye?: (s: Spot) => boolean; /** Light of its own, 0..1, of the whole box or texel by texel. */ glow?: number | ((s: Spot) => number); /** Left out from far away. */ near?: boolean }
export interface BoxModel {
  bones: readonly { name: string; parent: number; at: V3 }[];
  boxes: readonly Box[];
  /** Stiff and simple: turns of a few whole boxes. */
  move(pose: BoxPose, beat: Beat): void;
}

/** The same number for the same texel, always, 0..1. */
export const speck = (x: number, y: number, z: number, seed = 0): number => { let h = (Math.imul(Math.floor(x * 2) + 57, 374761393) ^ Math.imul(Math.floor(y * 2) + 131, 668265263) ^ Math.imul(Math.floor(z * 2) + 211, 2147483647) ^ Math.imul(seed + 7, 1274126177)) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** Coat of a few close tones, mostly the first ones, in small clumps of two texels and single ones. */
export const coat = (tones: readonly string[], seed = 0, clump = 0.45): Paint => ({ x, y, z }) => {
  const k = speck(x, y, z, seed) * (1 - clump) + speck(Math.floor(x / 2), Math.floor(y / 2) + 40, Math.floor(z / 2), seed + 3) * clump;
  return tones[Math.min(tones.length - 1, Math.floor(Math.max(0, (k - 0.18) / 0.64) * tones.length * 0.999))] ?? tones[0];
};
/** Lays a drawing over a coat: one string a row from the top, letters by `ink`, a dot keeps what is below. */
export const draw = (below: Paint, rows: Partial<Record<Side, readonly string[]>>, ink: Record<string, string>): Paint => (s) => { const c = rows[s.side]?.[s.v]?.[s.u]; return c && c !== "." ? ink[c] : below(s); };
/** The first paint where the test holds, the second elsewhere. */
export const where = (test: (s: Spot) => boolean, yes: Paint, no: Paint): Paint => (s) => (test(s) ? yes : no)(s);

const SIDES: readonly { side: Side; n: V3; /** Axis and direction of the columns and of the rows. */ u: [0 | 1 | 2, 1 | -1]; v: [0 | 1 | 2, 1 | -1]; a: 0 | 1 | 2 }[] = [
  { side: "front", n: [0, 0, 1], u: [0, 1], v: [1, -1], a: 2 }, { side: "back", n: [0, 0, -1], u: [0, -1], v: [1, -1], a: 2 },
  { side: "left", n: [1, 0, 0], u: [2, -1], v: [1, -1], a: 0 }, { side: "right", n: [-1, 0, 0], u: [2, 1], v: [1, -1], a: 0 },
  { side: "top", n: [0, 1, 0], u: [0, 1], v: [2, 1], a: 1 }, { side: "bottom", n: [0, -1, 0], u: [0, 1], v: [2, -1], a: 1 },
];
const rgb = (hex: string): [number, number, number] => { const v = parseInt(hex.slice(1), 16); return [v >> 16, (v >> 8) & 255, v & 255]; };
const FUR = SUBSTANCES.findIndex((s) => s.id === "fur");

/** `coarse` texels are taken together and mixed: far animals would flicker otherwise. */
export function boxMesh(model: BoxModel, zoom: number, firstBone: number, coarse = 1): MeshData {
  const position: number[] = [], normal: number[] = [], paint: number[] = [], bind: number[] = [], finish: number[] = [], index: number[] = [], m = 1 / 16 / zoom;
  for (const box of model.boxes) {
    if (coarse > 2 && box.near) continue;
    for (const f of SIDES) {
      const W = box.size[f.u[0]], H = box.size[f.v[0]], nu = Math.max(1, Math.ceil(W / coarse)), nv = Math.max(1, Math.ceil(H / coarse)), cells = new Int32Array(nu * nv), shine = new Uint8Array(nu * nv);
      const spot = (i: number, j: number): Spot => {
        const p: [number, number, number] = [0, 0, 0]; p[f.a] = box.at[f.a] + (f.n[f.a] > 0 ? box.size[f.a] - 0.5 : 0.5);
        p[f.u[0]] = box.at[f.u[0]] + (f.u[1] > 0 ? i + 0.5 : W - i - 0.5); p[f.v[0]] = box.at[f.v[0]] + (f.v[1] > 0 ? j + 0.5 : H - j - 0.5);
        return { side: f.side, u: Math.floor(i), v: Math.floor(j), w: Math.ceil(W), h: Math.ceil(H), x: p[0], y: p[1], z: p[2] };
      };
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
        const sum = [0, 0, 0]; let n = 0, dyed = 0, bright = 0;
        for (let b = 0; b < coarse; b++) for (let a = 0; a < coarse; a++) { const s = spot(Math.min(W - 0.5, i * coarse + a), Math.min(H - 0.5, j * coarse + b)), ink = box.paint(s); if (!ink) continue; const c = rgb(ink); for (let k = 0; k < 3; k++) sum[k] += c[k]; if (typeof box.glow === "function") bright += box.glow(s); if (box.dye?.(s)) dyed++; n++; }
        if (n * 2 < coarse * coarse) continue;
        shine[j * nu + i] = Math.round((typeof box.glow === "function" ? bright / n : box.glow ?? 0) * 255);
        cells[j * nu + i] = 1 + ((Math.round(sum[0] / n) << 16) | (Math.round(sum[1] / n) << 8) | Math.round(sum[2] / n)) * 2 + (dyed * 2 > n ? 1 : 0);
      }
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
        const c = cells[j * nu + i]; if (!c) continue;
        let w = 1, h = 1; while (i + w < nu && cells[j * nu + i + w] === c) w++;
        grow: while (j + h < nv) { for (let k = 0; k < w; k++) if (cells[(j + h) * nu + i + k] !== c) break grow; h++; }
        for (let b = 0; b < h; b++) for (let a = 0; a < w; a++) cells[(j + b) * nu + i + a] = 0;
        const from = position.length / 3, v = c - 1, at = (a: number, b: number): void => {
          const p: [number, number, number] = [0, 0, 0], q = Math.min(W, a * coarse), r = Math.min(H, b * coarse);
          p[f.a] = box.at[f.a] + (f.n[f.a] > 0 ? box.size[f.a] : 0); p[f.u[0]] = box.at[f.u[0]] + (f.u[1] > 0 ? q : W - q); p[f.v[0]] = box.at[f.v[0]] + (f.v[1] > 0 ? r : H - r);
          position.push(p[0] * m, p[1] * m, p[2] * m); normal.push(f.n[0] * 32767, f.n[1] * 32767, f.n[2] * 32767, 0);
          paint.push((v >> 17) & 255, (v >> 9) & 255, (v >> 1) & 255, shine[j * nu + i]); bind.push(firstBone + box.bone, firstBone + box.bone, 0, 0); finish.push(FUR, 255, 255, v & 1 ? 255 : 0);
        };
        at(i, j); at(i, j + h); at(i + w, j + h); at(i + w, j); index.push(from, from + 1, from + 2, from, from + 2, from + 3);
      }
    }
  }
  return { position: Float32Array.from(position), normal: Int16Array.from(normal), paint: Uint8Array.from(paint), bind: Uint8Array.from(bind), finish: Uint8Array.from(finish), index: Uint32Array.from(index) };
}
