/**
 * Toon: a painted thing cut out as a solid. Every part of the painting (src/art/styles/toon-things.ts) becomes a plate with
 * a bevelled rim, thicker the higher it lies, or a lump whose rim falls away in steps, and what is painted on it lies on
 * its face, front and back. The dark line around it is a hull turned inside out: one sees its far side only, so the line is there from every side and always as wide.
 */
import { INK, SEAM, type Part } from "../../art/styles/toon-things";
import { all, both, within, type Shape } from "../../art/styles/toon-shapes";
import { ink, SIDE } from "../../art/tiles/tile";
import { substanceId, type IconCut } from "../sculpt/model";
import type { Detail } from "./build";
import { TURNS } from "./icon";
import type { MeshSink } from "./sink";

export type P2 = [number, number];
type P3 = readonly [number, number, number];

/** What a thing is worth at each level, in texels: how closely its outlines are followed, how far a line may leave them, and the bevel. */
const FINE = [{ step: 0.25, loose: 0.03, bevel: 0.26 }, { step: 0.4, loose: 0.08, bevel: 0 }, { step: 0.62, loose: 0.17, bevel: 0 }] as const;
/** Half a part lies this much higher than the one it covers, and paint this much higher than what it is painted on, more on a flame, whose face moves. */
const RISE = 0.17, COAT = [0.012, 0.03, 0.06] as const;
/**
 * How wide the line around a thing is that one holds before one's eyes, in texels of `NORMAL` metres, a little less than on its
 * picture, and how far its hull stands out to the front and the back. A bow has larger texels, but no wider a line.
 */
const WIDE = 0.34, HULL = 0.12, NORMAL = 0.031;
/** Paint reaches this far over the rim of its face, or the ground would show between the two as a row of dots. */
const LAP = 0.05;
/** The most a flame is moved. Farther, and its line would fold over it. */
const FLICKER = 0.4;
/** Where the light on a bevel comes from, in the drawing: from the upper left. */
const LIT = -Math.SQRT1_2;

/** The outlines of a shape, all with the shape on the same hand: a hole runs the other way round than a rim. */
export function outlines(s: Shape, step: number, loose: number): P2[][] {
  const x0 = s.box[0] - step, y0 = s.box[1] - step, w = Math.ceil((s.box[2] - x0) / step) + 2, h = Math.ceil((s.box[3] - y0) / step) + 2;
  if (!(w > 2 && h > 2 && s.box[2] > s.box[0] && s.box[3] > s.box[1])) return [];
  const f = new Float64Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const d = i && j && i < w - 1 && j < h - 1 ? s.deep(x0 + i * step, y0 + j * step) : -step; f[j * w + i] = Math.abs(d) < 1e-6 ? 1e-6 : d; }
  // Each place where the outline crosses a line of the grid has a number: two for every corner, one to its right and one below it.
  const next = new Map<number, number>(), at = (key: number): P2 => {
    const c = key >> 1, i = c % w, j = (c - i) / w, down = key & 1, a = f[c], b = f[down ? c + w : c + 1], t = a / (a - b);
    return [x0 + (i + (down ? 0 : t)) * step, y0 + (j + (down ? t : 0)) * step];
  };
  for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) {
    const c = j * w + i, a = f[c] > 0, b = f[c + 1] > 0, d = f[c + w + 1] > 0, e = f[c + w] > 0, code = (a ? 1 : 0) | (b ? 2 : 0) | (d ? 4 : 0) | (e ? 8 : 0);
    if (!code || code === 15) continue;
    const top = c << 1, left = (c << 1) | 1, right = ((c + 1) << 1) | 1, foot = (c + w) << 1, joined = (code === 5 || code === 10) && f[c] + f[c + 1] + f[c + w] + f[c + w + 1] > 0;
    const go = (to: number, from: number): void => { next.set(from, to); };
    switch (code) {
      case 1: go(left, top); break; case 2: go(top, right); break; case 4: go(right, foot); break; case 8: go(foot, left); break;
      case 3: go(left, right); break; case 6: go(top, foot); break; case 12: go(right, left); break; case 9: go(foot, top); break;
      case 14: go(top, left); break; case 13: go(right, top); break; case 11: go(foot, right); break; case 7: go(left, foot); break;
      case 5: if (joined) { go(left, foot); go(right, top); } else { go(left, top); go(right, foot); } break;
      default: if (joined) { go(top, left); go(foot, right); } else { go(top, right); go(foot, left); }
    }
  }
  const out: P2[][] = [];
  while (next.size) {
    const first = next.keys().next().value!, ring: P2[] = [];
    for (let k: number | undefined = first; k !== undefined && next.has(k);) { ring.push(at(k)); const n: number = next.get(k)!; next.delete(k); k = n; }
    const thin = straighten(ring, loose);
    if (thin.length > 2 && Math.abs(area(thin)) > 0.02) out.push(thin);
  }
  return out;
}
export const area = (p: readonly P2[]): number => { let a = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += p[j][0] * p[i][1] - p[i][0] * p[j][1]; return a / 2; };
/** Leaves out every place of a ring that lies closer than `loose` to the line without it. */
function straighten(p: P2[], loose: number): P2[] {
  if (p.length < 5 || !loose) return p;
  let far = 0, best = -1;
  for (let i = 1; i < p.length; i++) { const d = (p[i][0] - p[0][0]) ** 2 + (p[i][1] - p[0][1]) ** 2; if (d > best) { best = d; far = i; } }
  const half = (a: number, b: number): P2[] => {
    const [ax, ay] = p[a % p.length], [bx, by] = p[b % p.length], dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1e-9; let k = -1, most = loose;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((p[i][0] - ax) * dy - (p[i][1] - ay) * dx) / l; if (d > most) { most = d; k = i; } }
    return k < 0 ? [p[a]] : [...half(a, k), ...half(k, b)];
  };
  return [...half(0, far), ...half(far, p.length)];
}

const turn2 = (a: P2, b: P2, c: P2): number => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
/** Fills rings with triangles by cutting off ears. A hole is tied to the rim around it by a slit. */
export function fill(rings: readonly P2[][]): [P2, P2, P2][] {
  const rims = rings.filter((r) => area(r) > 0).map((r) => [...r]), out: [P2, P2, P2][] = [];
  const holds = (r: readonly P2[], [x, y]: P2): boolean => { let is = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) is = !is; return is; };
  const holes = rings.filter((r) => area(r) < 0).map((r) => { let k = 0; r.forEach((p, i) => { if (p[0] > r[k][0]) k = i; }); return { r, k }; }).sort((a, b) => b.r[b.k][0] - a.r[a.k][0]);
  for (const [n, { r, k }] of holes.entries()) {
    const later = holes.slice(n + 1).map((o) => o.r), from = r[k], rim = rims.filter((o) => holds(o, from)).sort((a, b) => area(a) - area(b))[0]; if (!rim) continue;
    const crosses = (a: P2, b: P2, c: P2, d: P2): boolean => turn2(a, b, c) * turn2(a, b, d) < 0 && turn2(c, d, a) * turn2(c, d, b) < 0;
    // A slit may not brush past another corner either.
    const touches = (a: P2, b: P2, p: P2): boolean => { const l = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2, t = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l; return t > 1e-6 && t < 1 - 1e-6 && Math.abs(turn2(a, b, p)) < 1e-6; };
    // Where slits meet, one corner is there twice, and only one of the two looks this way.
    const opens = (a: P2, b: P2, c: P2): boolean => { const u = turn2(a, b, from) > 0, v = turn2(b, c, from) > 0; return turn2(a, b, c) > 0 ? u && v : u || v; };
    const near = rim.map((p, i) => ({ i, d: Math.hypot(p[0] - from[0], p[1] - from[1]) })).sort((a, b) => a.d - b.d).find(({ i }) => opens(rim[(i + rim.length - 1) % rim.length], rim[i], rim[(i + 1) % rim.length]) && ![rim, r, ...later].some((o) => o.some((p, j) => crosses(from, rim[i], p, o[(j + 1) % o.length]) || touches(from, rim[i], p))));
    if (near) rim.splice(near.i + 1, 0, ...r.slice(k), ...r.slice(0, k + 1), rim[near.i]);
  }
  for (const p of rims) {
    const left = p.map((_, i) => i), same = (a: P2, b: P2): boolean => a[0] === b[0] && a[1] === b[1];
    while (left.length > 3) {
      const n = left.length; let at = -1, best = Infinity;
      for (let i = 0; i < n; i++) {
        const a = p[left[(i + n - 1) % n]], b = p[left[i]], c = p[left[(i + 1) % n]], wide = turn2(a, b, c);
        if (wide <= 1e-9) { if (wide > -1e-9) { at = i; best = -1; break; } continue; }
        const long = (c[0] - a[0]) ** 2 + (c[1] - a[1]) ** 2;
        if (long >= best || left.some((k) => { const q = p[k]; return !same(q, a) && !same(q, b) && !same(q, c) && turn2(a, b, q) >= 0 && turn2(b, c, q) >= 0 && turn2(c, a, q) >= 0; })) continue;
        best = long; at = i;
      }
      if (at < 0) at = 0;
      const a = p[left[(at + n - 1) % n]], b = p[left[at]], c = p[left[(at + 1) % n]];
      if (turn2(a, b, c) > 1e-9) out.push([a, b, c]);
      left.splice(at, 1);
    }
    out.push([p[left[0]], p[left[1]], p[left[2]]]);
  }
  return out;
}

/** How far each part reaches from the middle to the front, in texels: at least a step over every part that it covers. */
export function heights(parts: readonly Part[]): number[] {
  const out: number[] = [];
  parts.forEach((p, i) => {
    let h = p.thick / 2;
    // What hangs on another bone moves away from the parts below it.
    for (let k = 0; k < i; k++) if (parts[k].bone === p.bone && meet(p.shape, parts[k].shape)) h = Math.max(h, out[k] + RISE);
    out.push(h);
  });
  return out;
}
const meet = (a: Shape, b: Shape): boolean => {
  const s = both(a, b);
  for (let y = s.box[1] + 0.2; y < s.box[3]; y += 0.4) for (let x = s.box[0] + 0.2; x < s.box[2]; x += 0.4) if (s.deep(x, y) > 0.12) return true;
  return false;
};

export function paintedMesh(out: MeshSink, cut: IconCut, painted: readonly Part[], detail: Detail): void {
  const parts = painted.map((p) => p.held ?? p), line = WIDE * Math.min(1, NORMAL / cut.painted!.texel);
  const coat = COAT[detail], axes = TURNS[cut.turn], high = heights(parts), { texel: t, deep, at: grip, yaw, lies } = cut.painted!, sin = Math.sin(yaw), cos = Math.cos(yaw), wood = substanceId("wood");
  // An arrow lies along the way it looks (`arrowGroups` in actors/items/tools.ts); whoever holds it raises it. Everything else stands.
  const turn = (r: number, u: number, o: number): P3 => { const [x, y, z] = axes(r, u, o); return lies ? [x, -z, y] : [x * cos + z * sin, y, z * cos - x * sin]; };
  let bone: Part["bone"], sways: Part["sways"], middle = 0, reach = 1, tip = 0, foot = 1;
  const color = (c: string): void => { const k = ink(c), rgb = (k.r << 16) | (k.g << 8) | k.b; out.coat = { color: () => rgb, trim: null, glow: k.glow / 255, sub: wood, trimSub: 0, last: 0 }; };
  /** A place of the drawing, `z` texels before its middle. Rows of a drawing run down, the thing stands up. */
  const put = (x: number, y: number, z: number, n: P3): number => {
    const p = turn((x - grip[0]) * t, (SIDE - y - grip[1]) * t, z * t * deep), id = out.vertex(p[0], p[1], p[2], n[0], n[1], n[2], 0, false);
    if (bone === 1) out.weights(id, 0, 1, Math.max(0, 1 - Math.abs(y - middle) / reach)); else if (bone) out.weights(id, bone, bone, 0);
    // Evenly more from the foot to the tip: a bend on the way would lift the paint off its face, or sink it.
    if (sways) out.flutter(id, Math.min(1, Math.max(0, (foot - y) / (foot - tip))) * Math.min(FLICKER, (sways - tip) * t * 5));
    return id;
  };
  const facing = (x: number, y: number, z: number): P3 => { const l = Math.hypot(x, y, z) || 1; return turn(x / l, -y / l, z / l); };
  /** Mirrored axes turn a face inside out, so its corners are put in order by the way it looks. */
  const face = (ids: readonly number[], n: P3): void => {
    // Of all of it, because two of its corners may be one.
    const at = (i: number, c: number): number => out.position[ids[i] * 3 + c]; let s = 0;
    for (let i = 2; i < ids.length; i++) for (let c = 0; c < 3; c++) { const d = (c + 1) % 3, e = (c + 2) % 3; s += n[c] * ((at(i - 1, d) - at(0, d)) * (at(i, e) - at(0, e)) - (at(i - 1, e) - at(0, e)) * (at(i, d) - at(0, d))); }
    for (let i = 2; i < ids.length; i++) s > 0 ? out.tri(ids[0], ids[i - 1], ids[i]) : out.tri(ids[0], ids[i], ids[i - 1]);
  };
  /** The same flat picture in front and behind. `inside`: seen from the middle of the thing. */
  const sheet = (rings: readonly P2[][], z: number, inside = false): void => {
    const tris = bone === 1 ? strip(rings[0]) : fill(rings); if (!tris.length) return;
    for (const s of [1, -1]) {
      const n = facing(0, 0, inside ? -s : s), ids = new Map<P2, number>(), id = (p: P2): number => { let k = ids.get(p); if (k === undefined) ids.set(p, (k = put(p[0], p[1], z * s, n))); return k; };
      for (const [a, b, c] of tris) face([id(a), id(b), id(c)], n);
    }
  };
  /** Runs along a ring: the two ends of each piece and the way out of the thing there. */
  const along = (ring: readonly P2[], each: (i: number, j: number, nx: number, ny: number) => void): void => ring.forEach((p, i) => { const j = (i + 1) % ring.length, q = ring[j], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; each(i, j, (q[1] - p[1]) / l, (p[0] - q[0]) / l); });

  parts.forEach((part, i) => {
    // A leaf or a berry is worth less than a blade: small parts, and those of a thing that has many, go without a bevel.
    const [x0, y0, x1, y1] = part.shape.box, small = parts.length > 10 || (Math.min(x1 - x0, y1 - y0) < 2.9 && Math.max(x1 - x0, y1 - y0) < 4.6), { step, loose, bevel } = FINE[(small && detail < 2 ? detail + 1 : detail) as Detail];
    const h = high[i], [dark, body, light, bright] = part.tones; bone = part.bone; sways = part.sways; tip = y0; foot = y1;
    const string = bone === 1; if (string) { middle = (y0 + y1) / 2; reach = (y1 - y0) / 2; }
    const rings = string ? [rope(part.shape)] : outlines(part.shape, step, loose), b = Math.min(bevel, h * 0.5);
    // The line around it.
    color(INK);
    const wide = within(part.shape, string ? -line / 2 : -line), hull = string ? [rope(wide)] : outlines(wide, Math.max(0.4, step), loose * 2);
    // From its rim to its face in steps: how far in, and how high there. A plate has none, a lump two.
    const round = part.round ?? 0, steps: P2[] = !round ? (b ? [[0, h - b], [b, h]] : [[0, h]]) : detail < 2 ? [[0, h * 0.42], [round * 0.4, h * 0.8], [round, h]] : [[0, h * 0.5], [round * 0.7, h]];
    const drawn = (r: readonly P2[], s: Shape): (readonly P2[])[] => { let at = r; return steps.map(([inward]) => (inward ? (at = round ? uphill(at, s, inward) : drawnIn(r, s, inward)) : r)); }, slopes = round ? steps.map(([d, z]): P2 => [d, z + HULL]) : [[0, h + HULL] as P2];
    const hulls = hull.map((r) => (round ? drawn(r, wide) : [r]));
    sheet(round ? outlines(within(wide, steps[steps.length - 1][0] - 0.1), Math.max(0.4, step), loose * 2) : hull, slopes[slopes.length - 1][1], true);
    hull.forEach((r, k) => along(r, (p, q, nx, ny) => {
      const n = facing(-nx, -ny, 0), z = slopes[0][1]; face([put(...r[p], -z, n), put(...r[q], -z, n), put(...r[q], z, n), put(...r[p], z, n)], n);
      for (let j = 1; j < slopes.length; j++) for (const s of [1, -1]) { const lean = facing(-nx, -ny, -s), [a, c] = [hulls[k][j - 1], hulls[k][j]], [low, up] = [slopes[j - 1][1] * s, slopes[j][1] * s]; face([put(...a[p], low, lean), put(...a[q], low, lean), put(...c[q], up, lean), put(...c[p], up, lean)], lean); }
    }));
    // The thin one where it lies on other parts.
    const under = parts.slice(0, i).filter((o, k) => high[k] < h && o.bone === bone);
    if (under.length) { const z = under.reduce((m, o) => { const k = high[parts.indexOf(o)]; return k + coat < h && meet(part.shape, o.shape) ? Math.max(m, k) : m; }, -1); if (z > 0) sheet(outlines(both(within(part.shape, -SEAM), all(under.map((o) => o.shape))), step, loose), z + RISE * 0.55); }
    // Its sides, the bevel around its face and the face.
    const slope = rings.map((r) => drawn(r, part.shape)), inner = slope.map((r) => r[r.length - 1] as P2[]), low = steps[0][1];
    rings.forEach((r, k) => along(r, (p, q, nx, ny) => {
      const toLight = (nx + ny) * LIT, n = facing(nx, ny, 0);
      color(toLight > 0.25 || !part.shade ? body : dark);
      face([put(...r[p], -low, n), put(...r[q], -low, n), put(...r[q], low, n), put(...r[p], low, n)], n);
      for (let j = 1; j < steps.length; j++) {
        if (round) color(toLight > 0.4 ? (j === 1 && part.edge ? bright : light) : part.shade && toLight < (j === 1 ? -0.1 : -0.6) ? dark : body);
        // Not the brightest: a rim seen from its edge is a row of dots, and the light edge is painted on the face beside it.
        else color(part.edge && toLight * part.edge > b * 0.7 ? light : part.shade && -toLight * part.shade > b * 0.7 ? dark : body);
        const [a, m] = [slope[k][j - 1], slope[k][j]], [from, to] = [steps[j - 1][1], steps[j][1]];
        for (const s of [1, -1]) { const lean = facing(nx, ny, s); face([put(...a[p], s * from, lean), put(...a[q], s * from, lean), put(...m[q], s * to, lean), put(...m[p], s * to, lean)], lean); }
      }
    }));
    // Where paths have met, the ring has places twice, which a face cannot have: it is the outline that far in, a hair wider.
    color(body); sheet(round ? outlines(within(part.shape, steps[steps.length - 1][0] - 0.1), step, loose) : inner, h);
    const flat = steps[steps.length - 1][0], top = flat ? within(part.shape, flat - LAP) : part.shape;
    part.marks.forEach((m, k) => { const rings = outlines(both(top, m.shape), step, loose); if (rings.length) { color(m.color); sheet(rings, h + coat * (k + 1) * (sways ? 8 : 1)); } });
  });
}
/** An upright cord with a place in its middle, where it bends when it is drawn. */
function rope(s: Shape): P2[] {
  const [x0, y0, x1, y1] = s.box, m = (y0 + y1) / 2;
  return [[x1, y0], [x1, m], [x1, y1], [x0, y1], [x0, m], [x0, y0]];
}
/** Its face, from step to step: filled like any other, it would leave out the middle, which lies on a line with the ends. */
const strip = (r: readonly P2[]): [P2, P2, P2][] => Array.from({ length: r.length / 2 - 1 }, (_, i) => [i, r.length - 1 - i]).flatMap(([a, b]): [P2, P2, P2][] => [[r[a], r[a + 1], r[b - 1]], [r[a], r[b - 1], r[b]]]);
/** A ring that has climbed to `by` texels inside, every place on the steepest way there. Such ways meet, but never cross, so nothing folds however far in it is. */
function uphill(r: readonly P2[], s: Shape, by: number): P2[] {
  return r.map((p): P2 => {
    let [x, y] = p, d = s.deep(x, y);
    for (let i = 0; i < 24 && d < by - 0.02; i++) {
      const gx = s.deep(x + 0.06, y) - s.deep(x - 0.06, y), gy = s.deep(x, y + 0.06) - s.deep(x, y - 0.06), l = Math.hypot(gx, gy); if (l < 0.012) break;
      const go = Math.min(0.24, by - d) / l, u = x + gx * go, v = y + gy * go, now = s.deep(u, v); if (now < d + 0.004) break;
      x = u; y = v; d = now;
    }
    return [x, y];
  });
}
/** A ring moved in by `by`. In a tip that is narrower than that a place stays where the shape is deepest. */
function drawnIn(r: readonly P2[], s: Shape, by: number): P2[] {
  return r.map((p, i): P2 => {
    const a = r[(i + r.length - 1) % r.length], c = r[(i + 1) % r.length], la = Math.hypot(p[0] - a[0], p[1] - a[1]) || 1, lc = Math.hypot(c[0] - p[0], c[1] - p[1]) || 1;
    const nx = -(p[1] - a[1]) / la - (c[1] - p[1]) / lc, ny = (p[0] - a[0]) / la + (c[0] - p[0]) / lc, l = Math.hypot(nx, ny) || 1, k = Math.min(2.2, 2 / l);
    let best: P2 = p, most = -1;
    for (const f of [1, 0.7, 0.45, 0.2]) { const q: P2 = [p[0] + (nx / l) * by * k * f, p[1] + (ny / l) * by * k * f], d = Math.min(by, s.deep(q[0], q[1])); if (d > most + 0.01) { most = d; best = q; } }
    return best;
  });
}
