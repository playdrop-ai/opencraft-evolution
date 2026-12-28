/**
 * One subject, four looks. Runs inside the page (tools/badges/build.mjs loads it).
 *
 * A subject is a list of flat parts in a 1024 x 1024 space, y down. Each part has a material and a simple relief, and the
 * engine turns that one description into Pixel, Voxel, Toon and Real, the way the game draws one world in four styles.
 *   { d | stroke + w, mat, h, bevel, lift, tilt, t, within, back, bare, seamless, weight }
 *   d       filled outline; `stroke` with `w` is a line with round ends; weight: its say in a pixel or voxel cell
 *   within  outline that cuts the part, back: part of the background, seamless: no brass seam around it in Toon,
 *           bare: no dark outline around it in Pixel
 *   h       base height, lift + bevel: how high and how wide the rounded edge is, tilt: [x, y] slope of a flat facet
 *   t       (x, y) => tone added to the middle of the ramp; tones run from 0 (dark) to 4 (light)
 * The subject also says where the looks meet (`split`) and how the line between them is drawn: half width `gap`, color
 * `divider`, strength `dividerAlpha`. A hairline shows where one look ends at large size and is gone in a small icon.
 */
(() => {
  const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v), mix = (a, b, k) => a + (b - a) * k;
  const smooth = (a, b, v) => { const k = clamp((v - a) / (b - a)); return k * k * (3 - 2 * k); };
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = (c) => c.map((v) => v ** 2.2);
  const hash = (x, y, s) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const noise = (x, y, s) => { const i = Math.floor(x), j = Math.floor(y), u = smooth(0, 1, x - i), v = smooth(0, 1, y - j); return mix(mix(hash(i, j, s), hash(i + 1, j, s), u), mix(hash(i, j + 1, s), hash(i + 1, j + 1, s), u), v); };
  const fbm = (x, y, s, n = 4) => { let a = 0.5, t = 0, w = 0; for (let k = 0; k < n; k++) { t += a * noise(x, y, s + k); w += a; x *= 2.03; y *= 2.03; a *= 0.5; } return t / w; };
  const LIGHT = [-0.52, -0.62, 0.59];

  /** Exact distance to the nearest pixel outside the mask (Felzenszwalb and Huttenlocher), in pixels. */
  function distance(mask, W, H) {
    const INF = 1e12, f = new Float64Array(Math.max(W, H)), v = new Int32Array(Math.max(W, H)), z = new Float64Array(Math.max(W, H) + 1), g = new Float32Array(W * H);
    const pass = (n, get, set) => {
      for (let i = 0; i < n; i++) f[i] = get(i);
      let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
      for (let q = 1; q < n; q++) { let s; do { const p = v[k]; s = (f[q] + q * q - f[p] - p * p) / (2 * q - 2 * p); } while (s <= z[k] && --k > -1); k++; v[k] = q; z[k] = s; z[k + 1] = INF; }
      k = 0; for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; const p = v[k]; set(q, (q - p) * (q - p) + f[p]); }
    };
    for (let x = 0; x < W; x++) pass(H, (y) => (mask[y * W + x] ? 1e9 : 0), (y, d) => { g[y * W + x] = d; });
    for (let y = 0; y < H; y++) pass(W, (x) => g[y * W + x], (x, d) => { g[y * W + x] = d; });
    for (let i = 0; i < g.length; i++) g[i] = Math.sqrt(g[i]);
    return g;
  }
  function blur(a, W, H, r) {
    let s = a, t = new Float32Array(a.length); r = Math.max(1, Math.round(r));
    for (let pass = 0; pass < 3; pass++) for (const across of [true, false]) {
      const n = across ? W : H, m = across ? H : W, step = across ? 1 : W, jump = across ? W : 1;
      for (let j = 0; j < m; j++) { let sum = 0; const o = j * jump, at = (i) => s[o + clamp(i, 0, n - 1) * step]; for (let i = -r; i <= r; i++) sum += at(i); for (let i = 0; i < n; i++) { t[o + i * step] = sum / (2 * r + 1); sum += at(i + r + 1) - at(i - r); } }
      if (s === a) { s = t; t = new Float32Array(a.length); } else [s, t] = [t, s];
    }
    return s;
  }

  window.renderEvolution = function (subject, SS = 2) {
    const N = 1024 * SS, P = subject.parts, M = subject.materials, size = N * N;
    const id = new Int16Array(size).fill(-1), hgt = new Float32Array(size), edge = new Float32Array(size);
    const c = new OffscreenCanvas(N, N), g = c.getContext("2d", { willReadFrequently: true });
    P.forEach((p, k) => {
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, N, N); g.setTransform(SS, 0, 0, SS, 0, 0); g.fillStyle = g.strokeStyle = "#fff"; g.lineCap = "round"; g.lineJoin = "round";
      g.save(); if (p.within) g.clip(new Path2D(p.within));
      if (p.stroke) { g.lineWidth = p.w; g.stroke(new Path2D(p.stroke)); } else g.fill(new Path2D(p.d));
      g.restore();
      const px = g.getImageData(0, 0, N, N).data; let x0 = N, x1 = -1, y0 = N, y1 = -1;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (px[(y * N + x) * 4 + 3] > 127) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x1 < 0) return;
      const full = x0 === 0 && y0 === 0 && x1 === N - 1 && y1 === N - 1, W = x1 - x0 + 3, H = y1 - y0 + 3, m = new Uint8Array(W * H);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (px[(y * N + x) * 4 + 3] > 127) m[(y - y0 + 1) * W + x - x0 + 1] = 1;
      const d = full ? null : distance(m, W, H), bevel = (p.bevel ?? 20) * SS, lift = p.lift ?? 10;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const o = (y - y0 + 1) * W + x - x0 + 1; if (!m[o]) continue;
        const i = y * N + x, e = d ? d[o] : 1e6, q = clamp(e / bevel), up = p.flat ? q : Math.sqrt(1 - (1 - q) * (1 - q));
        id[i] = k; edge[i] = e / SS; hgt[i] = (p.h ?? 0) + lift * up + (p.tilt ? (p.tilt[0] * (x / SS - 512) + p.tilt[1] * (y / SS - 512)) / 100 : 0);
      }
    });
    // Slope toward the light, on relief that is smoothed a little so that every look sees the same large shapes.
    const soft = blur(hgt, N, N, 1.6 * SS), slope = (x, y, a, r) => { const X = clamp(x, r, N - 1 - r), Y = clamp(y, r, N - 1 - r), i = Y * N + X; return [(a[i + r] - a[i - r]) / (2 * r / SS), (a[i + r * N] - a[i - r * N]) / (2 * r / SS)]; };
    const ramps = Object.fromEntries(Object.entries(M).map(([k, m]) => [k, { ...m, s: m.ramp.map(rgb), l: m.ramp.map((h) => lin(rgb(h))) }]));
    const pick = (r, t) => { t = clamp(t, 0, 4); const i = Math.min(3, Math.floor(t)), f = t - i; return [0, 1, 2].map((j) => mix(r[i][j], r[i + 1][j], f)); };
    const matOf = (i) => ramps[P[id[i]].mat], own = (i, x, y) => (P[id[i]].t ? P[id[i]].t(x / SS, y / SS) : 0);
    const tone = (x, y, r = 3 * SS, from = soft) => { const i = y * N + x, p = P[id[i]], m = ramps[p.mat], [sx, sy] = slope(x, y, from, r), s = clamp((-(sx * LIGHT[0] + sy * LIGHT[1])) * 1.15, -1, 1); return 2 + (p.sky ? 0 : m.glow ? 0.35 : 1.5) * s + own(i, x, y); };

    /** What fills one cell of a coarse grid: the part that covers most of it, with thin parts favoured. */
    const cells = (px, [ox, oy] = [0, 0]) => {
      const n = Math.ceil(1024 / px) + 1, out = [];
      for (let cy = 0; cy < n; cy++) for (let cx = 0; cx < n; cx++) {
        const votes = new Map();
        for (let a = 0; a < 7; a++) for (let b = 0; b < 7; b++) { const x = clamp(Math.floor(((cx - 1 + (a + 0.5) / 7) * px + ox) * SS), 0, N - 1), y = clamp(Math.floor(((cy - 1 + (b + 0.5) / 7) * px + oy) * SS), 0, N - 1), k = id[y * N + x], v = votes.get(k) ?? { n: 0, t: 0, h: 0 }; v.n++; v.t += tone(x, y, 4 * SS); v.h += hgt[y * N + x]; votes.set(k, v); }
        let best = -1, score = -1; for (const [k, v] of votes) { const s = v.n * (P[k].weight ?? 1); if (s > score) { score = s; best = k; } }
        const v = votes.get(best); out.push({ part: best, t: v.t / v.n, h: v.h / v.n, cx, cy });
      }
      return { n, col: (x) => Math.floor((x - ox) / px) + 1, row: (y) => Math.floor((y - oy) / px) + 1, u: (x) => { const k = (x - ox) / px; return k - Math.floor(k); }, v: (y) => { const k = (y - oy) / px; return k - Math.floor(k); }, at: (x, y) => out[clamp(y, 0, n - 1) * n + clamp(x, 0, n - 1)] };
    };
    const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

    function pixelLook() {
      const px = subject.pixel ?? 64, grid = cells(px, subject.origin?.pixel), outline = rgb(subject.outline ?? "#1b1d2c"), cache = [];
      for (let y = 0; y < grid.n; y++) for (let x = 0; x < grid.n; x++) {
        const q = grid.at(x, y), p = P[q.part], m = ramps[p.mat];
        const near = p.back && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => { const o = P[grid.at(x + a, y + b).part]; return !o.back && !o.bare; });
        const f = q.t - Math.floor(q.t), d = (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16, k = Math.floor(q.t) + (Math.abs(f - 0.5) < 0.13 && p.back ? (d < f ? 1 : 0) : f >= 0.5 ? 1 : 0);
        cache.push(near ? outline : m.s[clamp(k, 0, 4)]);
      }
      return (x, y) => cache[clamp(grid.row(y / SS), 0, grid.n - 1) * grid.n + clamp(grid.col(x / SS), 0, grid.n - 1)];
    }
    function voxelLook() {
      const px = subject.voxel ?? 40, grid = cells(px, subject.origin?.voxel), unit = subject.step ?? 5, high = Math.max(...P.map((p) => (p.h ?? 0) + (p.lift ?? 10) + 6)), levels = 10;
      const level = (q) => Math.max(0, Math.round((q.h / high) * levels)) * unit, top = levels * unit + unit, dx = 0.55, dy = 0.8;
      return (X, Y) => {
        const x = X / SS, y = Y / SS;
        for (let s = top; s >= 0; s--) {
          const ax = x + dx * s, ay = y + dy * s, cx = grid.col(ax), cy = grid.row(ay), q = grid.at(cx, cy), L = level(q);
          if (L < s) continue;
          const m = ramps[P[q.part].mat], u = grid.u(ax), v = grid.v(ay), jit = (hash(cx, cy, 7) - 0.5) * 0.36, glow = m.glow ?? 0;
          if (L > s) {   // a side: the ray left the cell's own prism through its right or its lower wall
            const bx = grid.col(x + dx * (s + 1)) !== cx, col = pick(m.s, q.t + jit - (glow ? 0.7 : bx ? 1.1 : 1.6));
            return col.map((k) => k * (glow ? 0.96 : bx ? 0.8 : 0.66));
          }
          let col = pick(m.s, q.t + jit);
          const e = 0.1, lightEdge = Math.min(u, v) < e, darkEdge = Math.max(u, v) > 1 - e;
          let k = lightEdge ? 1.13 : darkEdge ? 0.84 : 1; if (glow || P[q.part].sky) k = 1 + (k - 1) * 0.45;
          // Taller neighbours on the lit side throw a soft shadow over this cell.
          const l = level(grid.at(cx - 1, cy)) - L, t = level(grid.at(cx, cy - 1)) - L;
          if (!glow) k *= 1 - clamp(Math.max(l > 0 ? (1 - u) * Math.min(1, l / 16) : 0, t > 0 ? (1 - v) * Math.min(1, t / 16) : 0)) * 0.42;
          return col.map((z) => clamp(z * k + (lightEdge && !P[q.part].sky ? 0.03 : 0)));
        }
        return [0, 0, 0];
      };
    }
    function toonLook() {
      const seam = subject.seam ?? 11, brass = ["#7a5722", "#c79a4b", "#f0d38f"].map(rgb), calm = blur(hgt, N, N, 3 * SS), broad = blur(hgt, N, N, 9 * SS);
      return (x, y) => {
        const i = y * N + x, p = P[id[i]], m = ramps[p.mat], e = edge[i];
        if (!p.back && e < seam && !p.seamless) { const [sx, sy] = slope(x, y, broad, 6 * SS), s = -(sx * LIGHT[0] + sy * LIGHT[1]) / (Math.hypot(sx, sy) + 0.03); return s > 0.3 ? brass[2] : s < -0.3 ? brass[0] : brass[1]; }
        if (p.back && p.rim && e < seam * 0.55) return brass[1];
        return m.s[clamp(Math.round(tone(x, y, 6 * SS, calm) - 0.02), 0, 4)];
      };
    }
    function realLook() {
      const glowMask = new Float32Array(size); for (let i = 0; i < size; i++) { const m = matOf(i); if (m.glow) glowMask[i] = m.glow; }
      const near = blur(glowMask, N, N, 16 * SS), wide = blur(glowMask, N, N, 60 * SS), shade = blur(hgt, N, N, 9 * SS), tint = lin(rgb(subject.bloom ?? "#ffb95a"));
      const bump = (x, y, m) => (m.bump ? fbm((x / SS) * m.bump[0], (y / SS) * m.bump[1], 31, 4) * m.bump[2] : 0);
      return (x, y) => {
        const i = y * N + x, p = P[id[i]], m = ramps[p.mat], e = SS; let [sx, sy] = slope(x, y, blurHeight, SS);
        if (m.bump) { const b = bump(x, y, m); sx += (bump(x + e, y, m) - b); sy += (bump(x, y + e, m) - b); }
        const L = Math.hypot(sx, sy, 1), nx = -sx / L, ny = -sy / L, nz = 1 / L;
        const grain = m.grain ? (fbm((x / SS) * m.grain[0], (y / SS) * m.grain[1], 47, 5) - 0.5) * m.grain[2] : 0, t = 2 + own(i, x, y) + grain;
        const halo = near[i] * 0.55 + wide[i] * 0.75, glowIn = tint.map((k) => k * halo * (p.back ? 1 : 0.55));
        if (p.sky) return out(pick(m.l, t).map((k, j) => k * 1.02 + glowIn[j] * 0.8));
        if (m.glow) {   // lit from inside: hot in the middle, bright along the cut edges, with a reflection of the sky on top
          const inner = pick(m.l, (p.real ? p.real(x / SS, y / SS) : t) + grain), face = 0.8 + 0.34 * clamp(nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]), cut = p.d ? smooth(9, 1, edge[i]) * 0.3 : 0;
          return out(inner.map((k, j) => k * face * 1.5 + cut * [1, 0.85, 0.6][j] + glowIn[j] * 0.35));
        }
        const ndl = clamp(nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]), ox = clamp(Math.round(x + LIGHT[0] * 14 * SS), 0, N - 1), oy = clamp(Math.round(y + LIGHT[1] * 14 * SS), 0, N - 1);
        const shadow = 1 - 0.62 * smooth(1, 16, shade[oy * N + ox] - hgt[i]), ao = 1 - 0.45 * smooth(0, 14, shade[i] - hgt[i]);
        const albedo = pick(m.l, m.metal ? 2 + grain + own(i, x, y) * 0.6 : t), hx = LIGHT[0], hy = LIGHT[1], hz = LIGHT[2] + 1, hl = Math.hypot(hx, hy, hz), ndh = clamp((nx * hx + ny * hy + nz * hz) / hl);
        const up = 0.5 - 0.5 * ny, sky = [0.5, 0.62, 0.82], warm = [1.5, 1.28, 1];
        if (m.metal) {   // polished metal: a bright sky, a dark horizon and a warm ground, seen in the surface
          const ry = 2 * nz * ny, rx = 2 * nz * nx, env = 0.16 + 1.5 * smooth(0.1, -0.75, ry + rx * 0.35) + 0.42 * smooth(0.25, 0.9, ry) + 0.32 * smooth(0.5, 0, Math.abs(ry + 0.05)) * 0.8, sp = Math.pow(ndh, m.rough ?? 40) * 1.6;
          return out(albedo.map((a, j) => (a * (env * (0.6 + 0.4 * warm[j]) * ao + 0.28) * mix(0.55, 1, shadow) + sp * shadow * mix(a, 1, 0.5)) * 1.05 + glowIn[j] * a * 1.6 + glowIn[j] * 0.12));
        }
        const sp = Math.pow(ndh, m.rough ?? 18) * (m.shine ?? 0.12), rim = Math.pow(1 - nz, 3) * 0.35;
        return out(albedo.map((a, j) => a * (warm[j] * ndl * shadow * 1.12 + sky[j] * (0.22 + 0.34 * up) * ao) + sp * shadow + rim * sky[j] * a + glowIn[j] * (a * 1.5 + 0.1)));
      };
    }
    const out = (c) => c.map((v) => { const k = v * 1.02, t = (k * (2.51 * k + 0.03)) / (k * (2.43 * k + 0.59) + 0.14); return clamp(mix(k, t, 0.55)) ** (1 / 2.2); });
    const blurHeight = blur(hgt, N, N, 1.1 * SS);

    const looks = [pixelLook, voxelLook, toonLook, realLook].map((f) => f());
    const px = new Uint8ClampedArray(size * 4), edgeColor = rgb(subject.divider ?? "#fff3cf");
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const [style, gap] = subject.split(x / SS, y / SS), i = (y * N + x) * 4, w = subject.gap ?? 5;
      let col = !subject.dividerAlpha && gap < w ? edgeColor : looks[style](x, y);
      if (subject.dividerAlpha && gap < w + 1) { const k = clamp(w + 1 - gap) * subject.dividerAlpha; col = col.map((v, j) => mix(v, edgeColor[j], k)); }
      px[i] = col[0] * 255; px[i + 1] = col[1] * 255; px[i + 2] = col[2] * 255; px[i + 3] = 255;
    }
    g.setTransform(1, 0, 0, 1, 0, 0); g.putImageData(new ImageData(px, N, N), 0, 0);
    const small = document.createElement("canvas"); small.width = small.height = 1024; const s = small.getContext("2d"); s.imageSmoothingEnabled = true; s.imageSmoothingQuality = "high"; s.drawImage(c, 0, 0, 1024, 1024);
    return small.toDataURL("image/png");
  };
})();
