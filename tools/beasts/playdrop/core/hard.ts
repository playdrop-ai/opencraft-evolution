/** Crisp parts: horns, tusks, claws, teeth, ears, hooves, fins, plates, feathers and noses. */
import { add, along, at, cross, dot, flipX, len, mix, mul, norm, rgb, shade, sub, type RGB, type V3 } from './math';
import { bothSides } from './field';
import type { Hold, Sheet } from './sheet';
import type { Hard, Level } from './types';

export const hardParts = (list: Hard[], level: Level): Hard[] =>
  bothSides(list.filter(h => !h.only || h.only.includes(level)), h => ({ ...h, path: h.path.map(flipX), face: h.face && flipX(h.face) }));

/** Cross-section frames along the path. `side` spans the width, `out` the thickness. Each frame carries on from the one
 * before it, so a curved horn or tusk never twists halfway. */
function frames(h: Hard, rings: number): { c: V3; side: V3; out: V3; r: number }[] {
  let last: V3 | undefined;
  return Array.from({ length: rings }, (_, i) => {
    const t = i / (rings - 1), c = along(h.path, t);
    const d = norm(sub(along(h.path, Math.min(1, t + 0.05)), along(h.path, Math.max(0, t - 0.05))));
    let side = h.face || !last ? cross(d, h.face ?? (Math.abs(d[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0])) : sub(last, mul(d, dot(last, d)));
    if (len(side) < 1e-4) side = last ? sub(last, mul(d, dot(last, d))) : cross(d, [1, 0, 0.01]);
    if (last && dot(side, last) < 0) side = mul(side, -1);
    side = last = norm(side);
    return { c, side, out: norm(cross(side, d)), r: at(h.r, t) };
  });
}

/**
 * `smooth` gives rounded shading (levels 4 and 5), otherwise every side is one flat face.
 * `hold` says which bones move a point: the part's own bone, or the body under it for a fin.
 */
export function buildHard(sheet: Sheet, h: Hard, level: Level, hold: (p: V3, bone: string) => Hold, grow = 0): void {
  const smooth = level > 3, flat = h.flat ?? 1, thin = flat < 0.45;
  const sides = h.sides ?? (smooth ? (thin ? 10 : 12) : thin ? 6 : 6);
  const longest = Math.max(...h.r), rings = Math.max(2, h.path.length === 2 && !smooth ? h.r.length : smooth ? Math.max(6, h.path.length * 3, h.r.length * 2) : Math.max(h.path.length + 1, h.r.length));
  const list = frames(h, rings), colors = (Array.isArray(h.color) && typeof h.color !== 'string' && (typeof h.color[0] === 'string' || Array.isArray(h.color[0])) ? h.color as (string | RGB)[] : [h.color as string]).map(rgb);
  const colorAt = (t: number): RGB => { const f = t * (colors.length - 1), i = Math.min(colors.length - 2, Math.floor(f)); return colors.length < 2 ? colors[0] : mix(colors[i], colors[i + 1], f - i); };
  const inside = h.inside && rgb(h.inside);
  const loop = list.map(f => Array.from({ length: sides }, (_, j): V3 => {
    // Start on the facing side so a flat part has a clean front and back.
    const a = (j + (smooth ? 0 : 0.5)) / sides * Math.PI * 2, x = Math.cos(a), y = Math.sin(a), r = Math.max(f.r, longest * 0.012) + grow;
    let out = y * r * flat + (flat < 1 ? grow * Math.sign(y) * (1 - flat) : 0);
    if (h.scoop && y > 0) out -= h.scoop * r * (1 - x * x) * 0.9;
    return add(f.c, add(mul(f.side, x * r), mul(f.out, out)));
  }));
  const root = list[0].c, tip = list[rings - 1].c;
  if (!smooth) {
    for (let i = 0; i < rings - 1; i++) for (let j = 0; j < sides; j++) {
      const k = (j + 1) % sides, q = [loop[i][j], loop[i + 1][j], loop[i + 1][k], loop[i][k]];
      // The loop turns against the path, so this order runs anticlockwise seen from outside.
      const n = norm(cross(sub(q[2], q[0]), sub(q[3], q[1])));
      const front = dot(n, list[i].out) > 0.35, base = front && inside ? inside : colorAt((i + 0.5) / (rings - 1));
      sheet.face(q, shade(base, 0.95 + 0.07 * n[1]), q.map(p => hold(p, h.bone)), n);
    }
    const end = [...loop[rings - 1]].reverse();
    if (list[rings - 1].r > longest * 0.08) sheet.face(end, colorAt(1), end.map(p => hold(p, h.bone)), norm(sub(tip, list[rings - 2].c)));
    return;
  }
  // Smooth: share points between faces and take normals from the grid.
  const ids: number[][] = [];
  for (let i = 0; i < rings; i++) {
    ids.push(loop[i].map((p, j) => {
      const u = sub(loop[i][(j + 1) % sides], loop[i][(j + sides - 1) % sides]);
      const v = sub(loop[Math.min(rings - 1, i + 1)][j], loop[Math.max(0, i - 1)][j]);
      let n = cross(u, v);
      const away = sub(p, list[i].c);
      if (len(n) < 1e-12) n = away;
      n = norm(n);
      const cup = h.scoop && Math.sin(j / sides * Math.PI * 2) > 0.01;
      if (cup ? dot(n, list[i].out) < 0 : dot(n, away) < 0) n = mul(n, -1);
      const front = inside && dot(n, list[i].out) > 0.3;
      return sheet.point(p, n, front ? inside : colorAt(i / (rings - 1)), hold(p, h.bone), j / sides * 2, i / rings * 2);
    }));
  }
  for (let i = 0; i < rings - 1; i++) for (let j = 0; j < sides; j++) {
    const k = (j + 1) % sides;
    sheet.tri(ids[i][j], ids[i + 1][k], ids[i][k]); sheet.tri(ids[i][j], ids[i + 1][j], ids[i + 1][k]);
  }
  for (const [ring, dir, c] of [[0, sub(root, list[1].c), root], [rings - 1, sub(tip, list[rings - 2].c), tip]] as [number, V3, V3][]) {
    const n = norm(dir), mid = sheet.point(add(c, mul(n, list[ring].r * 0.25)), n, colorAt(ring ? 1 : 0), hold(c, h.bone));
    for (let j = 0; j < sides; j++) { const a = ids[ring][j], b = ids[ring][(j + 1) % sides]; ring ? sheet.tri(mid, b, a) : sheet.tri(mid, a, b); }
  }
}
