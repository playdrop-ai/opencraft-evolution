/** Level 1: classic boxes. Every pixel is painted: coat first, then the hand-drawn face and markings. */
import { add, hash, mul, rgb, shade, type Ink, type RGB, type V3 } from './math';
import { bothSides } from './field';
import type { Hold, Sheet } from './sheet';
import { lidAxis, type Lid, type Quad } from './lids';
import type { Block } from './types';

const SIDES = ['right', 'left', 'bottom', 'top', 'back', 'front'] as const;
const backwards = (rows?: string[]): string[] | undefined => rows?.map(r => [...r].reverse().join(''));

interface Side { n: V3; axis: number; s: number; W: number; H: number; letter(x: number, y: number): string | undefined; corner(px: number, py: number): V3 }

/** Both sides of every box, with its six faces. Columns and rows of a face run as seen from outside, first row on top. */
function boxes(blocks: Block[], pixel: number): { b: Block; faces: Side[] }[] {
  const all = bothSides(blocks, b => ({ ...b, at: [-b.at[0] - b.size[0], b.at[1], b.at[2]] as V3,
    front: backwards(b.front), back: backwards(b.back), top: backwards(b.top), bottom: backwards(b.bottom), left: backwards(b.right), right: backwards(b.left) }));
  return all.map((b, index) => {
    // A hair's breadth of difference keeps touching boxes from flickering.
    const puff = 0.0012 * (index % 9) * (pixel / 0.0625), lo = mul(b.at, pixel), hi: V3 = [lo[0] + b.size[0] * pixel, lo[1] + b.size[1] * pixel, lo[2] + b.size[2] * pixel];
    for (let i = 0; i < 3; i++) { if (i !== 1 || b.at[1] > 0) lo[i] -= puff; hi[i] += puff; }
    const faces = [0, 1, 2].flatMap(axis => [0, 1].map((s): Side => {
      const n: V3 = [0, 0, 0]; n[axis] = s ? 1 : -1;
      const drawn = b[SIDES[axis * 2 + s]];
      const [cu, cv, du, dv] = axis === 0 ? [2, 1, s ? -1 : 1, -1] : axis === 1 ? [0, 2, 1, s ? 1 : -1] : [0, 1, s ? 1 : -1, -1];
      const W = Math.max(1, Math.round(b.size[cu])), H = Math.max(1, Math.round(b.size[cv]));
      return { n, axis, s, W, H,
        letter: (x, y) => { const mark = drawn?.[Math.floor(y * drawn.length / H)], letter = mark?.[Math.floor(x * mark.length / W)]; return letter === '.' || letter === ' ' ? undefined : letter; },
        corner: (px, py) => {
          const p: V3 = [0, 0, 0], u = (du > 0 ? px : W - px) / W, v = (dv > 0 ? py : H - py) / H;
          p[axis] = s ? hi[axis] : lo[axis]; p[cu] = lo[cu] + (hi[cu] - lo[cu]) * u; p[cv] = lo[cv] + (hi[cv] - lo[cv]) * v;
          return p;
        } };
    }));
    return { b, faces };
  });
}

/** The painted eyes of the boxes, each with its place, its pixels and the lid that covers it. */
export function blockEyes(blocks: Block[], pixel: number): { lid: Lid; quads: Quad[] }[] {
  return boxes(blocks, pixel).flatMap(({ b, faces }) => !b.eyes ? [] : faces.flatMap(f => {
    const free = new Set<string>(), found: { lid: Lid; quads: Quad[] }[] = [];
    for (let y = 0; y < f.H; y++) for (let x = 0; x < f.W; x++) if (b.eyes!.includes(f.letter(x, y) ?? '-')) free.add(x + ',' + y);
    for (const first of free) {
      // Pixels that touch are one eye.
      const eye = [first]; free.delete(first);
      for (const p of eye) { const [x, y] = p.split(',').map(Number); for (const q of [`${x + 1},${y}`, `${x - 1},${y}`, `${x},${y + 1}`, `${x},${y - 1}`]) if (free.delete(q)) eye.push(q); }
      const at = eye.map(p => p.split(',').map(Number)), quads = at.map(([x, y]) => ({ n: f.n, corners: [f.corner(x, y), f.corner(x, y + 1), f.corner(x + 1, y + 1), f.corner(x + 1, y)] }));
      const all = quads.flatMap(q => q.corners), middle = mul(all.reduce((s, c) => add(s, c), [0, 0, 0] as V3), 1 / all.length);
      found.push({ lid: { bone: b.bone, at: add(middle, mul(f.n, -pixel * 1.1)), axis: lidAxis(f.n) }, quads });
    }
    return found;
  }));
}

/** Steps of brightness, so equal pixels join to one face. The hue stays: a grey animal gets no coloured specks. */
const even = (c: RGB): RGB => { const top = Math.max(...c, 1e-3), f = Math.round(top * 40) / 40 / top; return c.map(v => Math.round(v * f * 512) / 512) as RGB; };

export function buildBlocks(sheet: Sheet, blocks: Block[], pixel: number, ink: Record<string, Ink>, boneOf: (name: string) => number,
  color: (p: V3, n: V3, bone: string) => RGB, seed: number): void {
  for (const { b, faces } of boxes(blocks, pixel)) {
    const hold: Hold = [[boneOf(b.bone), 1]], fill = b.fill && rgb(b.fill);
    for (const { n, axis, s, W, H, letter: at, corner } of faces) {
      const cell = (x: number, y: number): RGB => {
        const p = corner(x + 0.5, y + 0.5), letter = at(x, y);
        if (letter) {
          if (!(letter in ink)) throw new Error('No ink for "' + letter + '"');
          return rgb(ink[letter]);
        }
        const base = fill ?? color(p, n, b.bone), h = hash(Math.round(p[0] / pixel * 2) + seed * 7, Math.round(p[1] / pixel * 2), Math.round(p[2] / pixel * 2) + axis * 13);
        // Four steps of tone, darker toward the lower edge: the hand of a pixel painter.
        const tone = [0.91, 0.965, 1, 1.045][Math.floor(h * 4)] * (axis !== 1 && y === H - 1 && H > 3 ? 0.93 : 1) * (axis === 1 && !s ? 0.82 : 1);
        return shade(base, tone);
      };
      const grid = Array.from({ length: H }, (_, y) => Array.from({ length: W }, (_, x) => even(cell(x, y))));
      const done = grid.map(r => r.map(() => false)), same = (a: RGB, c: RGB): boolean => a[0] === c[0] && a[1] === c[1] && a[2] === c[2];
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!done[y][x]) {
        const c = grid[y][x];
        let w = 1, h = 1;
        while (x + w < W && !done[y][x + w] && same(grid[y][x + w], c)) w++;
        while (y + h < H && grid[y + h].slice(x, x + w).every((q, i) => !done[y + h][x + i] && same(q, c))) h++;
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) done[y + j][x + i] = true;
        sheet.face([corner(x, y), corner(x, y + h), corner(x + w, y + h), corner(x + w, y)], c, hold, n);
      }
    }
  }
}
