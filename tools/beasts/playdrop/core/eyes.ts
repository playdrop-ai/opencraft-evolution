/** Eyes with a real iris, pupil and lid. The lid turns on its own bone, so an animal can blink and sleep. */
import { add, cross, flipX, mix, mul, norm, rgb, shade, sub, type RGB, type V3 } from './math';
import { bothSides } from './field';
import type { Hold, Sheet } from './sheet';
import type { Eye, Level } from './types';

export const eyePairs = (list: Eye[]): Eye[] => bothSides(list, e => ({ ...e, at: flipX(e.at), look: flipX(e.look) }));
export const lidName = (index: number): string => 'lid' + index;
/** The eyeball with its lower lid. When the eye shuts it sinks a little and the lower lid comes up to meet the upper one. */
export const ballName = (index: number): string => 'ball' + index;
export const SINK = 0.28, RISE = 18 * Math.PI / 180;

/** Axes of an eye: ahead, to its side, and up. */
export function eyeFrame(e: Eye): [V3, V3, V3] {
  const f = norm(e.look), s = norm(cross([0, 1, 0], f));
  return [f, s, cross(f, s)];
}

export function buildEye(sheet: Sheet, shine: Sheet, lids: Sheet, e: Eye, level: Level, hold: Hold, lidHold: Hold): void {
  const [f, s, u] = eyeFrame(e), smooth = level > 3, around = smooth ? 20 : 8;
  const iris = rgb(e.iris), white = rgb(e.white ?? '#e9e2d4'), dark: RGB = [0.02, 0.018, 0.02];
  // Angles from the centre of the iris out to the back of the eyeball, and the colour that starts at each.
  const p = e.pupil === 'slit' ? 0.3 : level === 4 ? 0.4 : 0.34, rim = (level === 4 ? 0.92 : 0.86) * (e.big ?? 1);
  // A drawn eye shines all round. A real one is darkest at its rim, lights up only below, and lies in the shadow of the lid.
  const rings: [number, RGB][] = level === 5
    ? [[0.001, dark], [p, dark], [p + 0.05, shade(iris, 0.62)], [(p + rim) * 0.55, iris], [rim - 0.12, shade(iris, 0.74)], [rim, shade(iris, 0.2)], [rim + 0.08, shade(white, 0.8)], [1.3, shade(white, 0.6)], [1.7, shade(white, 0.3)]]
    : smooth ? [[0.001, dark], [p, dark], [p + 0.03, shade(iris, 0.72)], [(p + rim) * 0.55, mix(iris, '#ffffff', 0.12)], [rim - 0.12, iris], [rim, shade(iris, 0.28)], [rim + 0.08, white], [1.3, shade(white, 0.85)], [1.7, shade(white, 0.4)]]
    : [[0.001, dark], [0.5, dark], [0.52, iris], [rim + 0.1, iris], [rim + 0.12, white], [1.6, white]];
  // The back is closed too: on a narrow head the far eye shows from behind.
  rings.push([2.4, shade(rgb(e.lid ?? '#2a211c'), 0.55)], [3.1, shade(rgb(e.lid ?? '#2a211c'), 0.55)]);
  const ids: number[][] = [];
  const place = (angle: number, a: number, r = e.r): V3 => {
    let w = 1, h = 1;
    if (angle < p + 0.05 && e.pupil === 'slit') w = 0.34;
    if (angle < p + 0.05 && e.pupil === 'bar') h = 0.45;
    const sn = Math.sin(angle);
    return add(e.at, mul(add(mul(f, Math.cos(angle)), add(mul(s, Math.cos(a) * sn * w), mul(u, Math.sin(a) * sn * h))), r));
  };
  for (const [angle, color] of rings) {
    ids.push(Array.from({ length: around }, (_, j) => {
      const q = place(angle, j / around * Math.PI * 2);
      // Light the top of the iris less: the brow shades it.
      const up = Math.sin(j / around * Math.PI * 2), c = level === 5 ? shade(color, up > 0 ? 1 - 0.62 * up : 1 - 0.12 * up) : smooth && angle < rim ? shade(color, 1 - 0.22 * up) : color;
      return sheet.point(q, norm(sub(q, e.at)), c, hold, 0.5, 0.5);
    }));
  }
  for (let i = 0; i < ids.length - 1; i++) for (let j = 0; j < around; j++) {
    const k = (j + 1) % around;
    sheet.tri(ids[i][j], ids[i + 1][j], ids[i + 1][k]); sheet.tri(ids[i][j], ids[i + 1][k], ids[i][k]);
  }
  // The spark that makes an eye look alive.
  const spot = (dx: number, dy: number, size: number): void => {
    const c = norm(add(f, add(mul(s, dx), mul(u, dy)))), centre = add(e.at, mul(c, e.r * 1.02)), hub = shine.point(centre, c, [1, 1, 1], hold);
    // The rim lies on the eyeball too: a flat disc would stick out through a closed lid.
    const ring = Array.from({ length: 8 }, (_, j) => shine.point(add(e.at, mul(norm(add(c, add(mul(s, Math.cos(j * Math.PI / 4) * size), mul(u, Math.sin(j * Math.PI / 4) * size)))), e.r * 1.02)), c, [1, 1, 1], hold));
    ring.forEach((a, j) => shine.tri(hub, a, ring[(j + 1) % 8]));
  };
  if (level === 5) spot(0.24, 0.42, 0.1); else if (level === 4) { spot(0.3, 0.42, 0.24); spot(-0.3, -0.3, 0.12); } else spot(0.35, 0.45, 0.24);
  // Two shells make the almond opening: the upper lid turns down to blink, the lower one stays.
  const lid = rgb(e.lid ?? '#2a211c'), R = e.r * (level === 3 ? 1.12 : 1.08), rows = smooth ? 11 : 8, cols = smooth ? 12 : 8, [top, low] = opening(level, e.wide ?? 1);
  const shell = (from: number, to: number, move: Hold): void => {
    const grid: number[][] = [];
    for (let i = 0; i <= rows; i++) {
      const a = (from + (i < 3 ? [0, 7, 15][i] * Math.sign(to - from) : 15 * Math.sign(to - from) + (to - from - 15 * Math.sign(to - from)) * (i - 2) / (rows - 2))) * Math.PI / 180; // a dark edge of lashes, then the lid
      grid.push(Array.from({ length: cols + 1 }, (_, j) => {
        const b = (j / cols - 0.5) * Math.PI, dir = add(mul(s, Math.sin(b)), mul(add(mul(f, Math.cos(a)), mul(u, Math.sin(a))), Math.cos(b)));
        return lids.point(add(e.at, mul(dir, R * (i === 0 ? 1.06 : 1))), dir, shade(lid, i === 0 ? 0.16 : i === 1 ? 0.24 : 1), move, 0.2 + j * 0.02, 0.2 + i * 0.02);
      }));
    }
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
      const [a, b, c, d] = [grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]];
      if (to > from) { lids.tri(a, c, b); lids.tri(a, d, c); } else { lids.tri(a, b, c); lids.tri(a, c, d); }
    }
  };
  // The upper lid reaches round the back, so that turned shut it still covers the eye up to the brow.
  shell(top, 105 + top + low, lidHold); shell(-low, -105, hold);
}
/** Degrees the eye stands open above and below its centre. */
const opening = (level: Level, wide: number): [number, number] => (level === 4 ? [50, 46] : level === 3 ? [44, 42] : [37, 38]).map(v => v * wide) as [number, number];
/** Radians that close the upper lid. */
export const lidClose = (level: Level, wide = 1): number => { const [a, b] = opening(level, wide); return (a + b + 2) * Math.PI / 180 - RISE; };
