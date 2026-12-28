/** Cuts the unfolded cloth, skin and leather of a raw body into its pieces and lays all of them on one sheet. */

/** Pieces of a mesh that hang together in the unfolding: `[{ tris: [triangle numbers], lo, hi, solid, flat }]`. */
export function pieces(index, position, uv) {
  const n = uv.length / 2, up = new Int32Array(n).map((_, i) => i);
  const find = (a) => { while (up[a] !== a) a = up[a] = up[up[a]]; return a; };
  for (let t = 0; t < index.length; t += 3) { up[find(index[t])] = find(index[t + 1]); up[find(index[t + 1])] = find(index[t + 2]); }
  const all = new Map();
  for (let t = 0; t < index.length; t += 3) {
    const key = find(index[t]);
    let p = all.get(key);
    if (!p) all.set(key, p = { tris: [], lo: [Infinity, Infinity], hi: [-Infinity, -Infinity], solid: 0, flat: 0 });
    p.tris.push(t / 3);
    const [a, b, c] = [index[t], index[t + 1], index[t + 2]];
    for (const v of [a, b, c]) for (const k of [0, 1]) { const x = uv[v * 2 + k]; p.lo[k] = Math.min(p.lo[k], x); p.hi[k] = Math.max(p.hi[k], x); }
    p.flat += Math.abs((uv[b * 2] - uv[a * 2]) * (uv[c * 2 + 1] - uv[a * 2 + 1]) - (uv[c * 2] - uv[a * 2]) * (uv[b * 2 + 1] - uv[a * 2 + 1])) / 2;
    const e = [0, 1, 2].map((k) => position[b * 3 + k] - position[a * 3 + k]), f = [0, 1, 2].map((k) => position[c * 3 + k] - position[a * 3 + k]);
    p.solid += Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]) / 2;
  }
  return [...all.values()];
}

/** Two pieces on the same place of the same picture (the two eyes, the two halves of mirrored trousers) keep sharing it. */
export function shared(list) {
  const out = [];
  for (const p of list) {
    const like = out.find((q) => q.mesh === p.mesh && [0, 1].every((k) => Math.max(p.lo[k], q.lo[k]) < Math.min(p.hi[k], q.hi[k])
      && (Math.min(p.hi[k], q.hi[k]) - Math.max(p.lo[k], q.lo[k])) > 0.6 * Math.min(p.hi[k] - p.lo[k], q.hi[k] - q.lo[k])) && p.overlaps);
    if (like) { for (const k of [0, 1]) { like.lo[k] = Math.min(like.lo[k], p.lo[k]); like.hi[k] = Math.max(like.hi[k], p.hi[k]); } like.also.push(p); like.solid = Math.max(like.solid, p.solid); }
    else out.push({ ...p, also: [p] });
  }
  return out;
}

/** Skyline packing, the lowest free place first. Returns false when the sheet is too small. */
function lay(rects, size) {
  let line = [{ x: 0, y: 0, w: size }];
  for (const r of rects) {
    let best = null;
    for (let i = 0; i < line.length; i++) {
      const x = line[i].x;
      if (x + r.w > size) break;
      let y = 0;
      for (let k = i; k < line.length && line[k].x < x + r.w; k++) y = Math.max(y, line[k].y);
      if (y + r.h <= size && (!best || y < best.y)) best = { x, y };
    }
    if (!best) return false;
    r.x = best.x; r.y = best.y;
    const next = [];
    for (const s of line) {
      const end = s.x + s.w;
      if (end <= best.x || s.x >= best.x + r.w) { next.push(s); continue; }
      if (s.x < best.x) next.push({ x: s.x, y: s.y, w: best.x - s.x });
      if (end > best.x + r.w) next.push({ x: best.x + r.w, y: s.y, w: end - best.x - r.w });
    }
    next.push({ x: best.x, y: best.y + r.h, w: r.w });
    line = next.sort((a, b) => a.x - b.x);
  }
  return true;
}

/**
 * Gives every piece a rectangle. `fine(piece)` is how many texels a metre of it deserves; one factor over all makes it fit.
 * A white patch of 16 texels stays free at the corner for what has a colour and no picture.
 */
export function sheet(list, size, fine, gap = 6) {
  let lo = 0.02, hi = 8, good = null;
  for (let turn = 0; turn < 24; turn++) {
    const f = Math.sqrt(lo * hi);
    const rects = list.map((p) => {
      const scale = Math.min(f * fine(p) * Math.sqrt(p.solid / Math.max(1e-9, p.flat)), p.most ?? 2048);   // no finer than the picture it comes from
      return { piece: p, scale, w: Math.ceil((p.hi[0] - p.lo[0]) * scale) + gap * 2, h: Math.ceil((p.hi[1] - p.lo[1]) * scale) + gap * 2 };
    }).sort((a, b) => b.h - a.h || b.w - a.w);
    if (rects.every((r) => r.w <= size && r.h <= size) && lay([{ w: 24, h: 24 }, ...rects], size)) { good = rects; lo = f; } else hi = f;
  }
  if (!good) throw new Error("the pieces do not fit");
  for (const r of good) for (const p of r.piece.also) p.rect = r;
  // from the old place in the picture to the new one, in texels of the sheet
  const put = (r, u, v) => [(r.x + gap + (u - r.piece.lo[0]) * r.scale) / size, (r.y + gap + (v - r.piece.lo[1]) * r.scale) / size];
  return { rects: good, put, white: [8 / size, 8 / size], factor: lo };
}
