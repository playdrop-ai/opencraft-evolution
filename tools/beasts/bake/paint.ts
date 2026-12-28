/**
 * Paints the picture of one animal texel by texel. Every texel looks up its place on the sculpture itself, not on the triangles,
 * so markings are as sharp as the picture and the small forms that the triangles had to leave out come back as a normal map.
 */
import { writeFileSync } from 'node:fs';
import type { Insides } from '../playdrop/core/build';
import { add, clamp, clouds, cross, dot, len, lerp, mix, mul, noise, norm, sub, type RGB, type V3 } from '../playdrop/core/math';
import type { Hold } from '../playdrop/core/sheet';
import type { Eye } from '../playdrop/core/types';
import type { Cloth } from './cast';
import type { Entry } from './herd';

interface Job { kind: string; work: string; entry: Entry; cloth: Cloth; painted: number; skinTriangles: number; inside: Insides; bones: string[]; wayOf: (h: Hold) => V3; leadOf: (h: Hold) => string; eyes: Eye[]; say: (...what: unknown[]) => void }

/** Noise drawn out along the hair: about 0, mostly within -1 and 1. */
const strand = (p: V3, way: V3, cell: number, long: number, taps: number): number => {
  let s = 0;
  for (let k = 0; k < taps; k++) { const t = (k / (taps - 1) - 0.5) * long; s += noise((p[0] + way[0] * t) / cell, (p[1] + way[1] * t) / cell, (p[2] + way[2] * t) / cell); }
  return (s / taps - 0.5) * Math.sqrt(taps) * 1.7;
};
/** How strongly each coat shows its strands: in the tone, and in the relief. `cell` in texels. */
const GRAIN = {
  fur: { tone: 0.15, relief: 0.55, cell: 1.25, long: 13, clump: 0.09 }, wool: { tone: 0.12, relief: 1.1, cell: 2.2, long: 5, clump: 0.2 }, skin: { tone: 0.05, relief: 0.5, cell: 1.6, long: 3, clump: 0.04 },
  feather: { tone: 0.12, relief: 0.6, cell: 1.2, long: 9, clump: 0.07 }, bristle: { tone: 0.2, relief: 0.6, cell: 1.2, long: 9, clump: 0.12 }, plain: { tone: 0.03, relief: 0.15, cell: 1.5, long: 3, clump: 0.03 } } as const;

export function paint({ kind, work, entry, cloth, painted, skinTriangles, inside, bones, wayOf, leadOf, eyes, say }: Job): void {
  const [, , W, H] = entry.tile, { field, color } = inside, tall = inside.spec.body.height, grain = GRAIN[entry.pelt];
  const paintOf = new Uint8Array(W * H * 4), leanOf = new Uint8Array(W * H * 4), n = cloth.count;
  const P = (i: number): V3 => [cloth.position[i * 3], cloth.position[i * 3 + 1], cloth.position[i * 3 + 2]], N = (i: number): V3 => norm([cloth.normal[i * 4], cloth.normal[i * 4 + 1], cloth.normal[i * 4 + 2]]);
  const holdAt = (i: number): Hold => [0, 1, 2, 3].map(k => [cloth.bones[i * 4 + k], cloth.weights[i * 4 + k] / 255]);
  const open = new Float32Array(n), ways: V3[] = [];
  for (let i = 0; i < n; i++) { const p = P(i), m = N(i); open[i] = field.open(add(p, mul(m, 0.003 * tall)), m, tall * 0.16); ways.push(wayOf(holdAt(i))); }
  let texels = 0, area = 0, flat = 0;
  for (let t = 0; t < painted; t += 3) {
    const [a, b, c] = [cloth.index[t], cloth.index[t + 1], cloth.index[t + 2]];
    area += len(cross(sub(P(b), P(a)), sub(P(c), P(a)))) / 2;
    flat += Math.abs((cloth.uv[b * 4] - cloth.uv[a * 4]) * (cloth.uv[c * 4 + 1] - cloth.uv[a * 4 + 1]) - (cloth.uv[c * 4] - cloth.uv[a * 4]) * (cloth.uv[b * 4 + 1] - cloth.uv[a * 4 + 1])) / 2 * W * H;
  }
  /** Metres of one texel. */
  const size = Math.sqrt(area / Math.max(1, flat));
  for (let t = 0; t < painted; t += 3) {
    const ids = [cloth.index[t], cloth.index[t + 1], cloth.index[t + 2]], [pa, pb, pc] = ids.map(P), [na, nb, nc] = ids.map(N), skin = t < skinTriangles * 3;
    const [xa, ya, xb, yb, xc, yc] = ids.flatMap(i => [cloth.uv[i * 4] * W, cloth.uv[i * 4 + 1] * H]), det = (xb - xa) * (yc - ya) - (xc - xa) * (yb - ya);
    if (Math.abs(det) < 1e-9) continue;
    const e1 = sub(pb, pa), e2 = sub(pc, pa), du = mul(sub(mul(e1, yc - ya), mul(e2, yb - ya)), 1 / det), dv = mul(sub(mul(e2, xb - xa), mul(e1, xc - xa)), 1 / det);
    const mid = mul(add(add(pa, pb), pc), 1 / 3), reach = Math.max(len(sub(pa, mid)), len(sub(pb, mid)), len(sub(pc, mid))) + 0.05 * tall, blobs = skin ? field.near(...mid, reach) : [];
    const sums = new Map<number, [number, number, number]>();
    ids.forEach((i, k) => holdAt(i).forEach(([bone, w]) => { if (w > 0) { const s = sums.get(bone) ?? [0, 0, 0]; s[k] += w; sums.set(bone, s); } }));
    const tint = ids.map(i => [0, 1, 2].map(k => cloth.paint[i * 4 + k] / 255) as RGB);
    // Half a texel over the edge, so that no border stays empty.
    const pad = 0.75 * (Math.hypot(xb - xa, yb - ya) + Math.hypot(xc - xb, yc - yb) + Math.hypot(xa - xc, ya - yc)) / 3 / Math.abs(det) * 1.5;
    for (let y = Math.max(0, Math.floor(Math.min(ya, yb, yc) - 1)); y <= Math.min(H - 1, Math.ceil(Math.max(ya, yb, yc) + 1)); y++) for (let x = Math.max(0, Math.floor(Math.min(xa, xb, xc) - 1)); x <= Math.min(W - 1, Math.ceil(Math.max(xa, xb, xc) + 1)); x++) {
      const px = x + 0.5, py = y + 0.5;
      let v = ((px - xa) * (yc - ya) - (xc - xa) * (py - ya)) / det, w = ((xb - xa) * (py - ya) - (px - xa) * (yb - ya)) / det, u = 1 - v - w;
      if (Math.min(u, v, w) < -pad) continue;
      const o = (y * W + x) * 4, inner = Math.min(u, v, w) >= 0;
      if (paintOf[o + 3] === 255 || !inner && paintOf[o + 3]) continue;
      const at = (l: V3, m: V3, r: V3): V3 => add(add(mul(l, u), mul(m, v)), mul(r, w)), plainNormal = norm(at(na, nb, nc));
      let p = at(pa, pb, pc), m = plainNormal, bone = '', most = -1; const held: [string, number][] = [];
      for (const [k, s] of sums) { const q = s[0] * u + s[1] * v + s[2] * w; if (q > 0.08) held.push([bones[k], q * q]); if (q > most) { most = q; bone = bones[k]; } }
      if (skin) {
        const e = size * 1.2, d = field.at(...p, blobs), first = field.normal(...p, e * 2, blobs);
        if (Math.abs(d) < 0.03 * tall) { p = sub(p, mul(first, d)); m = field.normal(...p, e, blobs); }
        // Where the net was cut for the mouth the sculpture knows nothing of the cut.
        if (dot(m, plainNormal) < 0.3) m = plainNormal;
      }
      const ao = open[ids[0]] * u + open[ids[1]] * v + open[ids[2]] * w, raw = at(ways[ids[0]], ways[ids[1]], ways[ids[2]]), way = norm(sub(raw, mul(m, dot(raw, m)))), side = cross(m, way);
      const bare = skin && !!inside.spec.bare?.(p, bone) && entry.pelt !== 'skin' && entry.pelt !== 'wool' && entry.pelt !== 'feather', much = bare ? 0.35 : 1, cell = grain.cell * size;
      const height = (q: V3): number => strand(q, way, cell, cell * grain.long, 9) * 0.65 + strand(q, way, cell * 4, cell * grain.long * 2.2, 6) * 0.45;
      const h = height(p), step = size * 0.8, ha = height(add(p, mul(way, step))), hs = height(add(p, mul(side, step)));
      const lump = clouds(p, 1 / (size * 26)) - 0.5;
      let c: RGB;
      if (skin) {
        // Single hairs of one colour lie over the edge of the other.
        const loose = bare ? 0 : strand(p, way, cell * 1.6, cell * 14, 7) * size * 3.4, q = add(p, mul(way, loose));
        // Colours were given bone by bone. Where two bones hold a place, their colours run into each other, or a head would look like a mask.
        let all = 0; c = [0, 0, 0]; for (const [b, k] of held) { const one = color(q, m, b, ao); for (let j = 0; j < 3; j++) c[j] += one[j] * k; all += k; }
        c = all > 0 ? mul(c, 1 / all) as RGB : color(q, m, bone, ao);
        for (const eye of eyes) for (const s of [1, -1]) { const k = len(sub(p, [eye.at[0] * s, eye.at[1], eye.at[2]])) / eye.r; if (k < 2) c = mix(c, mul(c, 0.55), 1 - clamp((k - 1.1) / 0.8)); }
      } else c = at(tint[0], tint[1], tint[2]) as RGB;
      const tone = 1 + much * (h * grain.tone + lump * grain.clump * 2);
      const dark = lerp(0.5, 1, clamp(ao * 1.25));
      const slope = grain.relief * much * 0.5, bent = norm(sub(m, add(mul(way, (ha - h) * slope), mul(side, (hs - h) * slope))));
      const T = norm(sub(du, mul(plainNormal, dot(du, plainNormal)))), B = norm(sub(dv, mul(plainNormal, dot(dv, plainNormal))));
      for (let k = 0; k < 3; k++) paintOf[o + k] = Math.round(clamp(c[k] * tone) * 255);
      paintOf[o + 3] = inner ? 255 : 1;
      leanOf[o] = Math.round(clamp(dot(bent, T) * 0.5 + 0.5) * 255); leanOf[o + 1] = Math.round(clamp(dot(bent, B) * 0.5 + 0.5) * 255); leanOf[o + 2] = Math.round(clamp(dark * (1 + h * 0.08)) * 255); leanOf[o + 3] = 255;
      texels++;
    }
  }
  // Spread the borders into the gaps, or the small versions of the picture would show seams.
  for (let round = 0; round < 10; round++) {
    const add4: [number, number][] = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!paintOf[(y * W + x) * 4 + 3]) for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = (y + j) * W + x + i; if (x + i >= 0 && x + i < W && y + j >= 0 && y + j < H && paintOf[k * 4 + 3]) { add4.push([y * W + x, k]); break; } }
    for (const [to, from] of add4) for (let k = 0; k < 4; k++) { paintOf[to * 4 + k] = paintOf[from * 4 + k]; leanOf[to * 4 + k] = leanOf[from * 4 + k]; }
  }
  for (let i = 0; i < W * H; i++) if (!paintOf[i * 4 + 3]) { leanOf[i * 4] = leanOf[i * 4 + 1] = 128; leanOf[i * 4 + 2] = 255; paintOf[i * 4] = paintOf[i * 4 + 1] = paintOf[i * 4 + 2] = 128; }
  for (let i = 0; i < W * H; i++) paintOf[i * 4 + 3] = leanOf[i * 4 + 3] = 255;
  writeFileSync(`${work}/${kind}.paint.raw`, paintOf); writeFileSync(`${work}/${kind}.lean.raw`, leanOf);
  void leadOf;
  say('painted', texels, `texels of ${(size * 1000).toFixed(2)} mm`);
}
