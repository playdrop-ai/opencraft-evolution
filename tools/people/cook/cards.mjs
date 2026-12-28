/** Hair out of thousands of narrow cards: fewer rows along each card, some cards less, the rest a little wider. */
const noise = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

/** The cards of a mesh, each as rows of two vertices. Anything that is no such strip is left out and counted. */
export function strips(index, count) {
  const up = new Int32Array(count).map((_, i) => i), find = (a) => { while (up[a] !== a) a = up[a] = up[up[a]]; return a; };
  for (let t = 0; t < index.length; t += 3) { up[find(index[t])] = find(index[t + 1]); up[find(index[t + 1])] = find(index[t + 2]); }
  const all = new Map();
  for (let i = 0; i < count; i++) { const k = find(i); if (!all.has(k)) all.set(k, []); all.get(k).push(i); }
  const cards = []; let odd = 0;
  for (const v of all.values()) { if (v.length < 4 || v.length % 2) { odd++; continue; } const rows = []; for (let i = 0; i < v.length; i += 2) rows.push([v[i], v[i + 1]]); cards.push(rows); }
  return { cards, odd };
}

/** Rows that matter most for the bend of a card: the ends, and then where leaving one out hurts most. */
function keepRows(rows, mid, want) {
  let kept = rows.map((_, i) => i);
  while (kept.length > want) {
    let worst = Infinity, at = -1;
    for (let i = 1; i < kept.length - 1; i++) {
      const [a, b, c] = [mid[kept[i - 1]], mid[kept[i]], mid[kept[i + 1]]];
      const ac = c.map((x, k) => x - a[k]), ab = b.map((x, k) => x - a[k]), l = ac.reduce((s, x) => s + x * x, 0) || 1e-9;
      const t = Math.max(0, Math.min(1, ab.reduce((s, x, k) => s + x * ac[k], 0) / l)), d = Math.hypot(...ab.map((x, k) => x - ac[k] * t)) + 0.02 * Math.sqrt(l);
      if (d < worst) { worst = d; at = i; }
    }
    kept.splice(at, 1);
  }
  return kept;
}

/** Returns the numbers of the kept vertices, how far each moves to widen its card, and the new triangles. */
export function thin(index, position, count, { rows: want, keep, wide }) {
  const { cards, odd } = strips(index, count), at = (i) => [position[i * 3], position[i * 3 + 1], position[i * 3 + 2]];
  const from = [], shift = [], tris = [];
  cards.forEach((rows, n) => {
    if (noise(n) > keep) return;
    const mid = rows.map(([a, b]) => at(a).map((x, k) => (x + at(b)[k]) / 2)), first = from.length;
    const kept = keepRows(rows, mid, want);
    for (const r of kept) for (const v of rows[r]) { from.push(v); shift.push(...at(v).map((x, k) => (x - mid[r][k]) * (wide - 1))); }
    for (let i = 0; i + 1 < kept.length; i++) { const a = first + i * 2; tris.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
  });
  return { from, shift, tris, cards: cards.length, odd };
}
