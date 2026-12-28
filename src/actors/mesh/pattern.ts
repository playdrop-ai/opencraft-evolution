/**
 * Blocks in a hand and on the ground, with the very drawings of the placed block. The two blocky looks build one square of the
 * drawing after the other. The two smooth ones get rounded boxes: their styles paint the picture on them in the shader
 * (`blockPaint`), and the corners only carry the mean colours, for places without a style such as the sheets.
 */
import type { StyleId } from "../../contract";
import { formOf, type Box } from "../../art/icons/forms";
import { toneOf } from "../../art/icons/skins";
import { placeOnTile, shownOn, unturned } from "../../art/shown";
import { tileOf } from "../../art/tiles";
import { SIDE } from "../../art/tiles/tile";
import { BLOCK, BLOCKS } from "../../content/blocks";
import type { Sculpt } from "../sculpt/model";
import type { Detail } from "./build";
import type { MeshSink } from "./sink";

/** Half the size of a held block, in metres. It stands on y = 0. */
export const BLOCK_HALF = 0.115;
const SPAN = BLOCK_HALF * 2;
/** Squares along a block in the voxel look at each level of detail. A square of level 0 is one texel of the placed block. */
export const SQUARES: readonly [number, number, number] = [16, 8, 4];
/** Which way u and v of a side run, for sides along x, y and z. */
const ALONG: readonly (readonly [number, number])[] = [[2, 1], [0, 2], [0, 1]];
/** Side of the contract: +X, -X, +Y, -Y, +Z, -Z. */
const faceOf = (axis: number, sign: number) => axis * 2 + (sign > 0 ? 0 : 1);

/** The boxes of a block, or null when it is drawn flat. A bed is shown with its foot end alone: whole, it would be two blocks long. */
export function boxesOf(key: string): readonly Box[] | null { const f = formOf(BLOCKS[BLOCK[key] ?? BLOCK.stone]); return "boxes" in f ? f.boxes.filter((b) => b.along === 0) : null; }
const place = (b: readonly number[]): [number, number, number] => [(b[0] - 0.5) * SPAN, b[1] * SPAN, (b[2] - 0.5) * SPAN];

/** `sculpt.block` names the block; its first group says what it is made of. */
export function patternBlock(out: MeshSink, sculpt: Sculpt, look: StyleId, detail: Detail, sub: number): void {
  const key = sculpt.block!, parts = boxesOf(key)!;
  if (look === "pixel" || look === "voxel") squares(out, key, parts, look === "pixel" ? 16 : SQUARES[detail], sub); else rounded(out, key, parts, sub);
}

interface Tone { rgb: number; glow: number }
function squares(out: MeshSink, key: string, parts: readonly Box[], n: number, sub: number): void {
  const block = BLOCKS[BLOCK[key]], unit = parts.map((p) => p.at.map((v) => v / 16)), inside = (b: number[]) => unit.some((p) => b.every((v, i) => v > p[i] && v < p[i + 3]));
  parts.forEach(({ variant }, k) => {
    const p = unit[k];
    for (let axis = 0; axis < 3; axis++) for (const sign of [1, -1]) {
      const [au, av] = ALONG[axis], face = faceOf(axis, sign), shown = shownOn(block, variant, face), tile = tileOf(shown.tile), at = p[axis + (sign > 0 ? 3 : 0)];
      const u0 = Math.floor(p[au] * n + 1e-6), v0 = Math.floor(p[av] * n + 1e-6), w = Math.ceil(p[au + 3] * n - 1e-6) - u0, h = Math.ceil(p[av + 3] * n - 1e-6) - v0;
      const tones: Tone[] = [], ids = new Int32Array(w * h), seen = new Map<number, number>();
      for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) {
        const mid = [0, 0, 0]; mid[axis] = at + sign * 0.01; mid[au] = (u0 + u + 0.5) / n; mid[av] = (v0 + v + 0.5) / n;
        if (inside(mid)) continue;
        const [x, y] = unturned(shown, ...placeOnTile(face, mid[au], mid[av])), i = Math.min(SIDE - 1, Math.floor(y * SIDE)) * SIDE + Math.min(SIDE - 1, Math.floor(x * SIDE));
        if (tile.alpha[i] < 90) continue;
        const rgb = (tile.rgb[i * 3] << 16) | (tile.rgb[i * 3 + 1] << 8) | tile.rgb[i * 3 + 2], id = rgb + (tile.glow[i] >> 4) * 0x1000000;
        let t = seen.get(id); if (t === undefined) { tones.push({ rgb, glow: tile.glow[i] / 255 }); seen.set(id, (t = tones.length)); }
        ids[v * w + u] = t;
      }
      const normal = [0, 0, 0]; normal[axis] = sign;
      const turn = (sign > 0) === (axis === 2);
      for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) {
        const id = ids[v * w + u];
        if (!id) continue;
        let du = 1, dv = 1;
        while (u + du < w && ids[v * w + u + du] === id) du++;
        grow: while (v + dv < h) { for (let i = 0; i < du; i++) if (ids[(v + dv) * w + u + i] !== id) break grow; dv++; }
        for (let j = 0; j < dv; j++) for (let i = 0; i < du; i++) ids[(v + j) * w + u + i] = 0;
        const t = tones[id - 1];
        out.coat = { color: () => t.rgb, trim: null, glow: t.glow, sub, trimSub: 0, last: 0 };
        const corner = (i: number, j: number) => {
          const b = [0, 0, 0]; b[axis] = at; b[au] = Math.min(p[au + 3], Math.max(p[au], (u0 + u + i * du) / n)); b[av] = Math.min(p[av + 3], Math.max(p[av], (v0 + v + j * dv) / n));
          return out.vertex(...place(b), normal[0], normal[1], normal[2], 0, false);
        };
        const c = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)];
        if (turn) { out.tri(c[0], c[1], c[2]); out.tri(c[0], c[2], c[3]); } else { out.tri(c[0], c[2], c[1]); out.tri(c[0], c[3], c[2]); }
      }
    }
  });
}

/** A box with rounded edges for each part. */
function rounded(out: MeshSink, key: string, parts: readonly Box[], sub: number): void {
  const block = BLOCKS[BLOCK[key]];
  for (const { at, variant } of parts) {
    const p = at.map((v) => v / 16), least = Math.min(p[3] - p[0], p[4] - p[1], p[5] - p[2]), r = Math.min(0.045, least * 0.2);
    const lines = (a: number): number[] => { const lo = p[a], hi = p[a + 3]; return [lo, lo + r * 0.35, lo + r, hi - r, hi - r * 0.35, hi]; };
    for (let axis = 0; axis < 3; axis++) for (const sign of [1, -1]) {
      const [au, av] = ALONG[axis], us = lines(au), vs = lines(av), turn = (sign > 0) === (axis === 2), from = out.count, tone = toneOf(tileOf(shownOn(block, variant, faceOf(axis, sign)).tile)).map(Math.round), rgb = (tone[0] << 16) | (tone[1] << 8) | tone[2];
      out.coat = { color: () => rgb, trim: null, glow: 0, sub, trimSub: 0, last: 0 };
      for (const v of vs) for (const u of us) {
        const b = [0, 0, 0]; b[axis] = p[axis + (sign > 0 ? 3 : 0)]; b[au] = u; b[av] = v;
        const inner = b.map((c, i) => Math.min(p[i + 3] - r, Math.max(p[i] + r, c))), d = b.map((c, i) => c - inner[i]), l = Math.hypot(...d) || 1;
        out.vertex(...place(inner.map((c, i) => c + (d[i] / l) * r)), d[0] / l, d[1] / l, d[2] / l, 0, false);
      }
      const w = us.length;
      for (let j = 0; j + 1 < vs.length; j++) for (let i = 0; i + 1 < w; i++) {
        const a = from + j * w + i, c = [a, a + 1, a + w + 1, a + w];
        if (turn) { out.tri(c[0], c[1], c[2]); out.tri(c[0], c[2], c[3]); } else { out.tri(c[0], c[2], c[1]); out.tri(c[0], c[3], c[2]); }
      }
    }
  }
}
