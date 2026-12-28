/** What the cook changes in the shape of a raw body before it is sized: by the names of the jobs, since functions cannot travel into the page. */
const soft = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const bell = (mid, wide, x) => Math.exp(-(((x - mid) / wide) ** 2));

/** `at(p, name)` moves a point of a mesh in place; heights are shares of the whole body, widths in metres of the raw one. Arms already point straight out. */
export const MOULDS = {
  /** The toon body of the builder has a narrow waist and wide hips. A man's trunk is one block, and his neck is strong. */
  man4(p, h, name) {
    if (/Head|Eyes|Hair/.test(name)) return;
    const y = p[1] / h, trunk = Math.abs(p[0]) < 0.19 * h ? 1 : 0;
    if (!trunk) return;
    p[0] *= 1 + 0.2 * bell(0.585, 0.05, y) - 0.03 * bell(0.5, 0.05, y);
    p[2] *= 1 + 0.14 * bell(0.575, 0.05, y); if (p[2] > 0) p[2] *= 1 - 0.1 * bell(0.665, 0.035, y);
  },
  /** Starved: thin arms and legs, a hollow belly, a head that has sunk between the shoulders. */
  dead4(p, h, name) {
    const y = p[1] / h, x = Math.abs(p[0]) / h;
    if (/Head|Eyes|Hair/.test(name) && y > 0.79) { p[1] -= 0.012 * h; p[2] += 0.018 * h; return; }
    if (/Head|Eyes|Hair/.test(name)) { p[2] += 0.018 * h * soft(0.76, 0.79, y); p[1] -= 0.012 * h * soft(0.76, 0.79, y); return; }
    if (x < 0.1 && y > 0.5) { p[2] *= 1 - 0.2 * bell(0.6, 0.05, y); p[0] *= 1 - 0.06 * bell(0.6, 0.05, y); }
  },
};

/** Loose pieces of a mesh that are left out: told by the box around them, in shares of the height. */
export const DROPS = {
  /** The bun on top of the only short hair that the toon builder has. */
  bun: ({ lo, hi }) => (lo[1] + hi[1]) / 2 > 0.955,
};
/** Triangles without the pieces that `drop` names. */
export function without(index, spot, h, drop) {
  const n = spot.length / 3, up = new Int32Array(n).map((_, i) => i), find = (a) => { while (up[a] !== a) a = up[a] = up[up[a]]; return a; }, at = new Map();
  for (let i = 0; i < n; i++) { const k = `${Math.round(spot[i * 3] * 4e3)},${Math.round(spot[i * 3 + 1] * 4e3)},${Math.round(spot[i * 3 + 2] * 4e3)}`; if (at.has(k)) up[find(i)] = find(at.get(k)); else at.set(k, i); }
  for (let t = 0; t < index.length; t += 3) { up[find(index[t])] = find(index[t + 1]); up[find(index[t + 1])] = find(index[t + 2]); }
  const box = new Map();
  for (const i of index) { const k = find(i), b = box.get(k) ?? box.set(k, { lo: [9, 9, 9], hi: [-9, -9, -9], n: 0 }).get(k); b.n++; for (let c = 0; c < 3; c++) { const x = spot[i * 3 + c] / h; b.lo[c] = Math.min(b.lo[c], x); b.hi[c] = Math.max(b.hi[c], x); } }
  const out = []; for (let t = 0; t < index.length; t += 3) if (!drop(box.get(find(index[t])))) out.push(index[t], index[t + 1], index[t + 2]);
  return { index: Uint32Array.from(out), boxes: [...box.values()] };
}

/** A place on the sheet for meshes that never had a picture: every triangle is seen from the side it looks to most. In metres. */
export function boxed(m) {
  const { index, spot } = m, tris = index.length / 3, side = new Uint8Array(tris), next = new Map(), key = (a, b) => { const p = (i) => `${Math.round(spot[i * 3] * 2e4)},${Math.round(spot[i * 3 + 1] * 2e4)},${Math.round(spot[i * 3 + 2] * 2e4)}`, A = p(a), B = p(b); return A < B ? A + "|" + B : B + "|" + A; };
  const faces = [];
  for (let t = 0; t < tris; t++) {
    const [a, b, c] = [0, 1, 2].map((k) => index[t * 3 + k] * 3), u = [0, 1, 2].map((k) => spot[b + k] - spot[a + k]), v = [0, 1, 2].map((k) => spot[c + k] - spot[a + k]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1; faces.push(n.map((x) => x / l));
    let best = 0; for (let k = 1; k < 3; k++) if (Math.abs(n[k]) > Math.abs(n[best])) best = k; side[t] = best * 2 + (n[best] < 0 ? 1 : 0);
    for (let k = 0; k < 3; k++) { const e = key(index[t * 3 + k], index[t * 3 + (k + 1) % 3]); (next.get(e) ?? next.set(e, []).get(e)).push(t); }
  }
  const beside = Array.from({ length: tris }, () => []); for (const l of next.values()) for (const a of l) for (const b of l) if (a !== b) beside[a].push(b);
  // Lone triangles join their neighbours, as long as they do not lie on edge there.
  for (let round = 0; round < 12; round++) for (let t = 0; t < tris; t++) {
    const votes = new Array(6).fill(0); votes[side[t]] = 0.6; for (const b of beside[t]) votes[side[b]]++;
    const best = votes.indexOf(Math.max(...votes)), look = faces[t][best >> 1] * (best & 1 ? -1 : 1); if (look > 0.32) side[t] = best;
  }
  const from = [], uv = [], map = new Map(), out = new Uint32Array(index.length);
  for (let t = 0; t < tris; t++) for (let k = 0; k < 3; k++) {
    const i = index[t * 3 + k], id = i * 6 + side[t]; let j = map.get(id);
    if (j === undefined) { map.set(id, (j = from.length)); from.push(i); const [x, y, z] = [spot[i * 3], spot[i * 3 + 1], spot[i * 3 + 2]], a = side[t] >> 1, s = side[t] & 1 ? -1 : 1; uv.push(...(a === 0 ? [-z * s, -y] : a === 1 ? [x, z * s] : [x * s, -y])); }
    out[t * 3 + k] = j;
  }
  const pick = (a, size) => { const o = new a.constructor(from.length * size); from.forEach((i, j) => { for (let k = 0; k < size; k++) o[j * size + k] = a[i * size + k]; }); return o; };
  return { ...m, n: from.length, index: out, spot: pick(spot, 3), look: pick(m.look, 3), tone: m.tone && pick(m.tone, 3), skin: from.map((i) => m.skin[i]), uvA: Float32Array.from(uv, (x) => x + 8), uvN: null, inMetres: true };
}
