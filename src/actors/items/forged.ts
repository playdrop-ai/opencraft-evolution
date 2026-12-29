/**
 * Tool heads, blades, handles and grips for the Real look, where they fill a good part of the picture a hand's breadth before the eye.
 * A plate with a rim is a cookie there and a round bar is a pipe. So a pick is drawn out to a point and a chisel, guards and pommels are
 * hammered out of one bar, edges are knocked round and rubbed bright, a blade is ground hollow, a handle is an oval that swells where
 * the fist lies, and leather is really wound about it.
 *
 * Everything here lies along +Y with its edges to +Z and -Z, like all tools. Runs in the mesh worker, so nothing may import three.js.
 */
import type { PolySink } from "../mesh/poly";
import { hash3, noise3, type Paint } from "../sculpt/model";
import { strand, type Prim, type V3 } from "../sculpt/prims";

type P = [number, number, number];
const clamp = (x: number): number => Math.min(1, Math.max(0, x)), soft = (a: number, b: number, x: number): number => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); }, lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const less = (a: V3, b: V3): P => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a: V3, b: V3): P => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** Triangles this long and longer are for a tool some steps away: there the small things are left out. */
const FAR = 0.02;
/** A smooth line through a few places, `[where, how much]` in order, level before the first and after the last. */
const through = (on: readonly (readonly [number, number])[]) => (x: number): number => {
  let k = 0; while (k < on.length - 2 && on[k + 1][0] <= x) k++; const at = (i: number): readonly [number, number] => on[Math.min(on.length - 1, Math.max(0, i))], [a, b, c, d] = [at(k - 1), at(k), at(k + 1), at(k + 2)], wide = c[0] - b[0], u = clamp((x - b[0]) / wide);
  // Slopes by the width of the steps, held in so that no bulge appears that nobody asked for.
  const slope = (p: readonly [number, number], q: readonly [number, number], r: readonly [number, number]): number => { const l = q[0] - p[0] ? (q[1] - p[1]) / (q[0] - p[0]) : 0, m = r[0] - q[0] ? (r[1] - q[1]) / (r[0] - q[0]) : 0; return l * m <= 0 ? 0 : (2 * l * m) / (l + m); }, m0 = slope(a, b, c) * wide, m1 = slope(b, c, d) * wide;
  return b[1] + u * (m0 + u * (3 * (c[1] - b[1]) - 2 * m0 - m1 + u * (2 * (b[1] - c[1]) + m0 + m1)));
};

/** A square of a net, turned so that its front lies on the side of `n`. */
function square(out: PolySink, at: readonly [V3, V3, V3], ids: readonly [number, number, number, number], n: V3): void {
  const [a, b, c, d] = ids; if (dot(cross(less(at[1], at[0]), less(at[2], at[0])), n) > 0) { out.tri(a, b, c); out.tri(b, d, c); } else { out.tri(a, c, b); out.tri(b, c, d); }
}
/**
 * How round a face is that a hammer or a stone has left flat: so much its normals lean out at its two sides, in radians or nearly. A flat that is truly flat is all in the sun or
 * all out of it. One with a little belly has light that rolls over it. A knocked edge is rounder than the flats beside it, and what a stone has ground is flatter than both.
 */
const BELLY = { hewn: 0.13, knocked: 0.3, ground: 0.055, rim: 0.2 } as const;
/** Draws a net of points, row after row, in strips. Light runs on along a strip and breaks at its sides, as on ground steel. `away` points out of the thing. */
function strips(out: PolySink, bone: number, net: readonly (readonly P[])[], columns: readonly number[], away: (p: P, row: number) => V3, belly = 0): void {
  for (const j of columns) {
    const k = (j + 1) % net[0].length, mid = (r: readonly P[]): P => [(r[j][0] + r[k][0]) / 2, (r[j][1] + r[k][1]) / 2, (r[j][2] + r[k][2]) / 2]; let last: P = [1, 0, 0];
    const ids = net.map((row, i) => {
      let n = cross(less(mid(net[Math.min(i + 1, net.length - 1)]), mid(net[Math.max(i - 1, 0)])), less(row[k], row[j])); const l = Math.hypot(...n), s = dot(n, away(mid(row), i)) < 0 ? -l : l;
      // Where a strip runs out into a point it has no slope of its own.
      n = last = l > 1e-10 ? [n[0] / s, n[1] / s, n[2] / s] : last; const side = less(row[k], row[j]), wide = Math.hypot(...side), lean = wide > 1e-7 ? belly / wide : 0, long = Math.hypot(1, lean * wide);
      const put = (p: P, to: number): number => out.vertex(...p, (n[0] + side[0] * lean * to) / long, (n[1] + side[1] * lean * to) / long, (n[2] + side[2] * lean * to) / long, bone, false); return { n, a: put(row[j], -1), b: put(row[k], 1) };
    });
    for (let i = 0; i < net.length - 1; i++) square(out, [net[i][j], net[i][k], net[i + 1][j]], [ids[i].a, ids[i].b, ids[i + 1].a, ids[i + 1].b], ids[i].n);
  }
}
/** Draws a net as one soft surface. `round`: its last column meets the first one. */
function skin(out: PolySink, net: readonly (readonly P[])[], away: (p: P, row: number) => V3, round = false): void {
  const rows = net.length - 1, cols = net[0].length, step = (j: number): number => (round ? (j + cols) % cols : Math.min(cols - 1, Math.max(0, j)));
  const ids = net.map((row, i) => row.map((p, j) => {
    const to = away(p, i); let n = cross(less(net[Math.min(i + 1, rows)][j], net[Math.max(i - 1, 0)][j]), less(row[step(j + 1)], row[step(j - 1)])), l = Math.hypot(...n);
    // All of a row in one point: it looks where the thing ends.
    if (l < 1e-12) { n = [...to] as P; l = Math.hypot(...n) || 1; } const s = dot(n, to) < 0 ? -l : l; return out.vertex(...p, n[0] / s, n[1] / s, n[2] / s, 0, false);
  }));
  for (let i = 0; i < rows; i++) for (let j = 0; j < (round ? cols : cols - 1); j++) {
    const k = step(j + 1), one = away(net[i][j], i), two = away(net[i + 1][k], i + 1), to: V3 = [one[0] + two[0], one[1] + two[1], one[2] + two[2]];
    // Where a row is one point, its half of the square is nothing and cannot say which way is out. The other half can.
    const point = less(net[i][k], net[i][j]).every((d) => d === 0), [p, q] = point ? [i + 1, i] : [i, i + 1];
    square(out, [net[p][j], net[p][k], net[q][j]], [ids[p][j], ids[p][k], ids[q][j], ids[q][k]], to);
  }
}
/** Several things that answer as one. */
const joined = (all: readonly Prim[], exact: Prim["exact"]): Prim => ({ ...all[0], min: [0, 1, 2].map((k) => Math.min(...all.map((p) => p.min[k]))) as unknown as V3, max: [0, 1, 2].map((k) => Math.max(...all.map((p) => p.max[k]))) as unknown as V3, half: Math.min(...all.map((p) => p.half)), boxes: all.flatMap((p) => p.boxes), d: (x, y, z) => { let d = Infinity; for (const p of all) d = Math.min(d, p.d(x, y, z)); return d; }, exact });
/** The same for things that are one piece in this look and several in the others. Who takes it brings the form that is drawn. */
export const joinedTo = (...all: Prim[]): Prim => joined(all, () => undefined);

const rgb = (hex: string): P => { const v = parseInt(hex.slice(1), 16); return [v >> 16, (v >> 8) & 255, v & 255]; };
/** In steps of four, so that a tool brings some hundred colours along and not thousands. */
const hexOf = (c: V3): string => `#${c.map((v) => Math.min(252, Math.max(0, Math.round(v / 4) * 4)).toString(16).padStart(2, "0")).join("")}`;
/** The body of a head, which turns into bright metal toward its ends: there it has been in the stone. */
export const rubbed = (body: string, edge: string, from: number, to: number): Paint => { const a = rgb(body), b = rgb(edge); return (_x, _y, z) => { const t = soft(from, to, Math.abs(z)); return hexOf([lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]); }; };
/** What a fire has had above it: brown, then black, in tongues. */
export const charred = (color: string, from: number, to: number): Paint => { const c = rgb(color); return (x, y, z) => { const k = lerp(1, 0.2, soft(from, to, y + (noise3(x * 130 + 7, y * 26 + 3, z * 130 + 7) - 0.5) * (to - from) * 0.8)); return hexOf([c[0] * k, c[1] * k * lerp(0.9, 1, k), c[2] * k * lerp(0.82, 1, k)]); }; };
/** Metal that a stone has been over, so much nearer to white. The look puts forge scale on paint that is darker, and a ground blade has none. Gold stays gold: a strong colour takes less of it. */
export const honed = (color: string, by: number): string => { const c = rgb(color), most = Math.max(...c), pure = 1 - Math.min(...c) / (most || 1); return hexOf(c.map((v) => lerp(v, 255, by * (1 - 0.8 * soft(0.15, 0.5, pure)))) as P); };

/** One cut through a bar: its middle, which way is `up` there, half of its height and width, and how much of the corners is knocked off. */
interface Cut { c: V3; up: V3; h: number; w: number; cut: number }
/** A bar under the hammer: four flats and four knocked edges between them. `worn` draws the edges alone, the other call the flats and the ends. */
function hewn(out: PolySink, rows: readonly Cut[], worn: boolean, ends: readonly [boolean, boolean]): void {
  const net = rows.map(({ c, up, h, w, cut }) => { const put = (x: number, v: number): P => [c[0] + x, c[1] + up[1] * v, c[2] + up[2] * v]; return [put(w, cut - h), put(w, h - cut), put(w - cut, h), put(cut - w, h), put(-w, h - cut), put(-w, cut - h), put(cut - w, -h), put(w - cut, -h)]; }), last = rows.length - 1;
  strips(out, 0, net, worn ? [1, 3, 5, 7] : [0, 2, 4, 6], (p, i) => less(p, rows[i].c), worn ? BELLY.knocked : BELLY.hewn); if (worn) return;
  for (const [on, i, j] of [[ends[0], 0, 1], [ends[1], last, last - 1]] as const) {
    if (!on) continue; const end = net[i], n = less(rows[i].c, rows[j].c), l = Math.hypot(...n), ids = end.map((p) => out.vertex(...p, n[0] / l, n[1] / l, n[2] / l, 0, false));
    for (let k = 1; k < 7; k++) if (dot(cross(less(end[k], end[0]), less(end[k + 1], end[0])), n) > 0) out.tri(ids[0], ids[k], ids[k + 1]); else out.tri(ids[0], ids[k + 1], ids[k]);
  }
}

/** Middle line of one arm of a pick, with how high and how wide it is there, half of each: from the eye out to the end. */
const ARM: readonly (readonly [z: number, y: number, high: number, wide: number])[] = [[0, 0.4845, 0.0335, 0.0205], [0.095, 0.476, 0.034, 0.0185], [0.178, 0.448, 0.0225, 0.0135], [0.246, 0.3985, 0.0125, 0.0085], [0.29, 0.3565, 0.0014, 0.0016]];
/** The other end is a chisel: as wide as before, and flat. */
const CHISEL = [0.0205, 0.019, 0.0172, 0.016, 0.0148];
/** One arm of a pick. `worn` draws the knocked edges alone, the other call all that lies between them. */
export function pickArm(way: 1 | -1, thick: number, worn: boolean): Prim {
  const wide = (k: number): number => (way > 0 ? ARM[k][3] : CHISEL[k]) * thick, on = ARM.map(([z, y]): V3 => [0, y, z * way]);
  /** A smooth line through four numbers, between the middle two. */
  const run = (f: (k: number) => number, t: number): number => { const k = Math.min(ARM.length - 2, Math.floor(t)), u = t - k, a = f(Math.max(0, k - 1)), b = f(k), c = f(k + 1), d = f(Math.min(ARM.length - 1, k + 2)); return b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a))); };
  return joined(strand(0, on, ARM.map((_, k) => Math.min(ARM[k][2], wide(k)))), (out, detail) => {
    const rows = detail > FAR ? 8 : 22;
    hewn(out, Array.from({ length: rows + 1 }, (_, i): Cut => {
      const t = (i / rows) * (ARM.length - 1), at = (s: number): V3 => [0, run((k) => ARM[k][1], s), run((k) => ARM[k][0], s) * way], d = less(at(Math.min(ARM.length - 1, t + 0.05)), at(Math.max(0, t - 0.05))), l = Math.hypot(...d) || 1;
      // A hand has drawn it out, so it is not quite even, but it wanders slowly, over six centimetres and more. With a new height and width in every row each side of it was a chain of
      // facets, and the light broke on all of them.
      const drift = (n: number): number => noise3(t * 1.2 + n * 7.3, n * 3.1 + 0.5, way + 3.5) - 0.5, free = i && i < rows ? 1 : 0, h = Math.max(0.0012, run((k) => ARM[k][2], t) + drift(1) * 0.0014 * free), w = Math.max(0.0012, run(wide, t) + drift(2) * 0.0006 * free);
      return { c: at(t), up: [0, (d[2] / l) * way, (-d[1] / l) * way], h, w, cut: Math.min(0.0054 + drift(3) * 0.0018, Math.min(h, w) * 0.45) };
    }), worn, [false, true]);
  });
}

/**
 * What stands between fist and blade, and what ends the grip: a guard whose arms taper from the middle and open again into a blunt end,
 * the block in its middle that runs out into a point over the blade, and a pommel of eight sides with the end of the tang riveted over it.
 * Each is a line of `[where, up from it, half height, half width]`: along Z for the guard, along Y for the others.
 */
const GUARD = { rise: through([[0, 0.0915], [0.05, 0.0925], [0.1, 0.1015], [0.131, 0.112]]), high: through([[0, 0.0108], [0.03, 0.0088], [0.092, 0.0058], [0.106, 0.0066], [0.12, 0.0102], [0.131, 0.0064]]), wide: through([[0, 0.0118], [0.03, 0.0092], [0.092, 0.0056], [0.106, 0.0062], [0.12, 0.0094], [0.131, 0.0058]]) } as const;
const BLOCK = { deep: through([[0.0745, 0.0152], [0.082, 0.0205], [0.089, 0.0232], [0.099, 0.0232], [0.108, 0.0172], [0.119, 0.0094], [0.1275, 0.0022]]), wide: through([[0.0745, 0.0134], [0.082, 0.0156], [0.089, 0.0166], [0.099, 0.0166], [0.108, 0.0138], [0.119, 0.0112], [0.1275, 0.0088]]) } as const;
const POMMEL = { deep: through([[-0.1368, 0.0058], [-0.1335, 0.0078], [-0.1315, 0.0098], [-0.1235, 0.0186], [-0.1145, 0.0246], [-0.1045, 0.0246], [-0.0955, 0.0184], [-0.0905, 0.0138], [-0.084, 0.0132]]), wide: through([[-0.1368, 0.0052], [-0.1335, 0.0072], [-0.1315, 0.0088], [-0.1235, 0.0146], [-0.1145, 0.0184], [-0.1045, 0.0184], [-0.0955, 0.0142], [-0.0905, 0.0118], [-0.084, 0.0112]]) } as const;
/** The eye of a pick or an axe, along Z about the height it is asked for. */
const EYE = { high: through([[0, 0.0352], [0.02, 0.0345], [0.042, 0.0318], [0.054, 0.0292]]), wide: through([[0, 0.0272], [0.016, 0.0262], [0.036, 0.0212], [0.054, 0.0176]]) } as const;
export function fitting(part: "guard" | "block" | "pommel" | "eye", thick: number, worn: boolean, about = 0): Prim {
  const luck = (i: number, n: number): number => hash3(i, n, part.length * 7 + 2) - 0.5, corner = (i: number, h: number, w: number): number => Math.min(h, w) * (0.3 + luck(i, 3) * 0.14);
  if (part === "guard") {
    const { rise, high, wide } = GUARD, ends = [0.131, 0.12, 0.106, 0.092, 0.06, 0.03], at = (z: number): V3 => [0, rise(Math.abs(z)), z], on = [...ends.map((z) => -z), 0, ...[...ends].reverse()];
    return joined(strand(0, on.map(at), on.map((z) => Math.min(high(Math.abs(z)), wide(Math.abs(z)) * thick))), (out, detail) => {
      const half = detail > FAR ? [0.03, 0.092, 0.106, 0.12, 0.131] : [0.008, 0.018, 0.03, 0.044, 0.058, 0.072, 0.084, 0.093, 0.1, 0.106, 0.1115, 0.1165, 0.121, 0.1255, 0.129, 0.131], zs = [...[...half].reverse().map((z) => -z), 0, ...half];
      hewn(out, zs.map((z, i): Cut => { const a = Math.abs(z), l = (rise(a + 0.002) - rise(a - 0.002)) / 0.004, k = Math.hypot(1, l), h = high(a) + luck(i, 1) * 0.0005, w = wide(a) * thick + luck(i, 2) * 0.0005; return { c: at(z), up: [0, 1 / k, (-Math.sign(z) * l) / k], h, w, cut: corner(i, h, w) }; }), worn, [true, true]);
    });
  }
  if (part === "eye") {
    const on = [-0.042, -0.02, 0, 0.02, 0.042], end = (p: V3, s: number): V3 => [p[0], p[1], Math.min(0.054, Math.abs(p[2])) * s];
    return joined([-0.45, 0.45].flatMap((k) => strand(0, on.map((z): V3 => [0, about + EYE.high(Math.abs(z)) * k, z]), on.map((z) => EYE.wide(Math.abs(z)) * thick * 0.92))).map((p) => ({ ...p, min: end(p.min, -1), max: end(p.max, 1) })), (out, detail) => {
      const half = detail > FAR ? [0.03, 0.054] : [0.007, 0.014, 0.022, 0.03, 0.037, 0.044, 0.05, 0.054];
      // It wanders as slowly as the arms that grow out of it.
      const drift = (z: number, n: number): number => noise3(z * 18 + n * 7.3, n * 3.1 + 0.5, 9.5) - 0.5;
      hewn(out, [...[...half].reverse().map((z) => -z), 0, ...half].map((z): Cut => { const a = Math.abs(z), h = EYE.high(a) + drift(z, 1) * 0.0007, w = EYE.wide(a) * thick + drift(z, 2) * 0.0007; return { c: [0, about, z], up: [0, 1, 0], h, w, cut: Math.min(h, w) * (0.3 + drift(z, 3) * 0.14) }; }), worn, [true, true]);
    });
  }
  const { deep, wide } = part === "block" ? BLOCK : POMMEL, [low, top] = part === "block" ? [0.0745, 0.1275] : [-0.1368, -0.084], ys = (n: number): number[] => Array.from({ length: n + 1 }, (_, i) => lerp(low, top, i / n)), on = ys(6);
  // Deeper than it is wide: three round bars side by side come close enough for shade and for fingers.
  return joined([-0.55, 0, 0.55].flatMap((k) => strand(0, on.map((y): V3 => [0, y, deep(y) * k]), on.map((y) => Math.min(wide(y) * thick, deep(y) * 0.7)))).map((p) => ({ ...p, min: [p.min[0], Math.max(p.min[1], low), p.min[2]] as V3, max: [p.max[0], Math.min(p.max[1], top), p.max[2]] as V3 })), (out, detail) => {
    hewn(out, ys(detail > FAR ? 7 : 18).map((y, i): Cut => { const h = deep(y), w = wide(y) * thick; return { c: [0, y, 0], up: [0, 0, 1], h, w, cut: corner(i, h, w) }; }), worn, [true, true]);
  });
}

/** The cheek of an axe from its eye to where the grinding begins: its upper and lower line, and half of how thick it is, by the way out along Z. */
const CHEEK = { top: through([[0.024, 0.4815], [0.085, 0.505], [0.15, 0.5355], [0.172, 0.5465]]), foot: through([[0.024, 0.4165], [0.06, 0.4075], [0.09, 0.3945], [0.125, 0.3675], [0.15, 0.3435], [0.172, 0.3255]]), thick: through([[0.024, 0.0235], [0.045, 0.0168], [0.085, 0.0112], [0.125, 0.0086], [0.152, 0.0072]]) } as const;
/** An axe head, drawn out thin and wide from the eye: its `cheek`, the knocked edges above and below (`worn`), or the two grounds that meet in a bowed `edge`. */
export function axeHead(base: Prim, part: "cheek" | "worn" | "edge", thick: number): Prim {
  return { ...base, exact: (out, detail) => {
    const fine = detail <= FAR, IN = 0.024, OUT = 0.172, SET = 0.152, KNOCK = 0.0028, zs = fine ? [IN, 0.036, 0.05, 0.066, 0.084, 0.102, 0.12, 0.136, SET] : [IN, 0.06, 0.11, SET], us = fine ? [-1, -0.8, -0.55, -0.28, 0, 0.28, 0.55, 0.8, 1] : [-1, 0, 1];
    // `in`: how far the corner is knocked back there.
    const put = (s: number, z: number, u: number, x: number, inset = 0): P => { const a = CHEEK.top(z) - inset, b = CHEEK.foot(z) + inset; return [s * x, (a + b) / 2 + ((a - b) / 2) * u, z + 0.018 * (1 - u * u) * ((z - IN) / (OUT - IN)) ** 3]; };
    // Hollow by a hair between eye and edge, and dented where the hammer fell.
    const half = (z: number, u: number, i: number): number => CHEEK.thick(z) * thick * (1 - 0.1 * (1 - u * u) * Math.sin(clamp((z - IN) / (SET - IN)) * Math.PI)) + (hash3(i, Math.round(u * 20) + 20, 6) - 0.5) * (i ? 0.0005 : 0);
    if (part === "edge") {
      for (const s of [1, -1]) {
        const nick = (u: number): number => (fine && (u === -0.55 || u === 0.28) ? 0.0013 : 0); skin(out, [us.map((u) => put(s, SET, u, half(SET, u, 0), KNOCK * (Math.abs(u) === 1 ? 1 : 0))), us.map((u): P => { const [x, y, z] = put(s, OUT, u, 0.0003); return [x, y, z - nick(u)]; })], () => [s, 0, 0.2]);
      }
      return;
    }
    for (const s of [1, -1]) {
      if (part === "cheek") { skin(out, zs.map((z, i) => us.map((u) => put(s, z, u, half(z, u, i), KNOCK))), () => [s, 0, 0]); continue; }
      for (const u of [1, -1]) strips(out, 0, zs.map((z, i) => [put(s, z, u, half(z, u, i), KNOCK), put(s, z, u, half(z, u, i) - Math.min(KNOCK, half(z, u, i) * 0.45))]), [0], () => [s, u, 0], BELLY.knocked);
    }
    if (part === "cheek") for (const u of [1, -1]) strips(out, 0, [...zs.map((z, i): P[] => { const x = half(z, u, i) - Math.min(KNOCK, half(z, u, i) * 0.45); return [put(1, z, u, x), put(-1, z, u, x)]; }), [put(1, OUT, u, 0.0003), put(-1, OUT, u, 0.0003)]], [0], () => [0, u, 0], BELLY.rim);
  } };
}
/**
 * A blade beaten out of a sheet: a spade or a hoe. `wide` is half of its width by the way along it, `bow` how far its sides come forward,
 * and a ridge runs down its middle from the socket. `put` lays it where it belongs: across, along it, and out of its front.
 */
export interface Sheet { wide: readonly (readonly [along: number, half: number])[]; bow: number; ridge: number; thick: number; put: (x: number, along: number, out: number) => V3 }
export const SPADE: Sheet = { wide: [[0.4, 0.0705], [0.412, 0.0745], [0.52, 0.0785], [0.6, 0.0725], [0.648, 0.0575], [0.688, 0.0345], [0.71, 0.0155], [0.7205, 0.0016]], bow: 0.0125, ridge: 0.0085, thick: 0.0028, put: (x, y, z) => [x, y, z + 0.001] };
const TIP = (14 * Math.PI) / 180;
export const MATTOCK: Sheet = { wide: [[-0.0205, 0.039], [-0.008, 0.0605], [0.005, 0.0695], [0.06, 0.0665], [0.1, 0.0625], [0.1215, 0.0605]], bow: 0.007, ridge: 0.006, thick: 0.0034, put: (x, a, z) => [x, 0.475 - a * Math.cos(TIP) - z * Math.sin(TIP), 0.115 - a * Math.sin(TIP) + z * Math.cos(TIP)] };
export function beaten(base: Prim, { wide, bow, ridge, thick, put }: Sheet): Prim {
  return { ...base, exact: (out, detail) => {
    const fine = detail <= FAR, w = through(wide), from = wide[0][0], to = wide[wide.length - 1][0], rows = fine ? 15 : 6, us = fine ? [-1, -0.86, -0.62, -0.36, -0.16, 0, 0.16, 0.36, 0.62, 0.86, 1] : [-1, -0.4, 0, 0.4, 1], as = Array.from({ length: rows + 1 }, (_, i) => lerp(from, to, 1 - (1 - i / rows) ** 1.35));
    const net = (s: number): P[][] => as.map((a, i) => us.map((u, j): P => {
      const t = (a - from) / (to - from), thin = thick * (1 - 0.62 * soft(0.72, 1, Math.max(t, Math.abs(u) * 0.95))), dent = fine && i && i < rows && Math.abs(u) < 0.9 ? (hash3(i, j, 9) - 0.5) * 0.0007 : 0;
      return [...put(u * w(a), a, bow * u * u * (1 - t * 0.5) + ridge * Math.exp(-((u / 0.17) ** 2)) * soft(0.78, 0.1, t) + s * thin + dent)] as P;
    })), front = net(1), back = net(-1), o = put(0, 0, 0), n = less(put(0, 0, 1), o), down = less(put(0, 1, 0), o);
    skin(out, front, () => n); skin(out, back, () => [-n[0], -n[1], -n[2]]);
    // The rim all round: both sides, the step at the top where a foot goes, and the point.
    for (const j of [0, us.length - 1]) strips(out, 0, as.map((_, i) => [front[i][j], back[i][j]]), [0], () => [j ? 1 : -1, 0, 0], BELLY.rim);
    for (const i of [0, rows]) strips(out, 0, us.map((_, j) => [front[i][j], back[i][j]]), [0], () => (i ? down : [-down[0], -down[1], -down[2]]), BELLY.rim);
  } };
}
/** Bright where earth has polished it, along the rim and at the working end, and dull with old soil up at the socket. */
export const scoured = (body: string, edge: string, { wide, put }: Sheet): Paint => {
  const a = rgb(body), b = rgb(edge), w = through(wide), from = wide[0][0], to = wide[wide.length - 1][0], o = put(0, 0, 0), d = less(put(0, 1, 0), o);
  return (x, y, z) => { const at = dot(less([x, y, z], o), d), t = clamp((at - from) / (to - from)), k = clamp(soft(0.45, 0.95, t + (noise3(x * 60 + 9, y * 60, z * 60 + 5) - 0.5) * 0.3) + soft(0.012, 0.002, w(at) - Math.abs(x)) * 0.8) * (0.9 + noise3(x * 150 + 3, y * 30, 7) * 0.1); return hexOf([lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)]); };
};

/** Where a blade has met another: how far up, on which edge, how deep. A pixel or two for whoever looks for them. */
const NICKS: readonly (readonly [y: number, side: 1 | -1, deep: number])[] = [[0.247, 1, 0.0015], [0.318, -1, 0.0011], [0.392, -1, 0.0019], [0.468, 1, 0.0012], [0.588, 1, 0.0017]];
/** Half of how wide a blade is: it narrows all the way, a little faster toward the point, and there it is round. */
const bladeWide = (y: number): number => (y < 0.69 ? lerp(0.0412, 0.0306, clamp((y - 0.1) / 0.59) ** 1.2) : 0.0306 * (1 - clamp((y - 0.69) / 0.1455) ** 1.95));
/** The four grounds of a blade from its edges in: the honed `edge`, the long `bevel` behind it, the `flat`, and the `hollow` that runs up the middle and dies out before the point, where a ridge takes over. */
export type Ground = "edge" | "bevel" | "flat" | "hollow";
/** One of them, on both sides. `base` says where the blade is, `thick` is half of what it measures at the hilt. */
export function bladeGround(base: Prim, part: Ground, thick: number): Prim {
  return { ...base, exact: (out, detail) => {
    const fine = detail <= FAR, ys = (fine ? [0.1, 0.16, 0.22, 0.28, 0.34, 0.4, 0.46, 0.51, 0.545, 0.575, 0.6, 0.625, 0.65, 0.675, 0.7, 0.725, 0.75, 0.772, 0.792, 0.808, 0.82, 0.829, 0.835] : [0.1, 0.5, 0.62, 0.7, 0.76, 0.805, 0.835]).concat(fine && part === "edge" ? NICKS.flatMap(([y]) => [y - 0.0045, y, y + 0.003]) : []).sort((a, b) => a - b);
    const across = fine ? [-1, -0.72, -0.4, 0, 0.4, 0.72, 1] : [-1, 0, 1];
    for (const s of [1, -1] as const) {
      const net = ys.map((y): P[] => {
        const w = bladeWide(y), t = Math.max(0.0005, thick * lerp(1, 0.62, soft(0.1, 0.72, y)) * soft(0.85, 0.7, y)), hone = Math.min(0.0024, w * 0.22), b = w * lerp(0.6, 0.5, soft(0.55, 0.75, y)), g = Math.min(lerp(0.0152, 0.0108, clamp((y - 0.1) / 0.5)), b * 0.86);
        const nick = (side: 1 | -1): number => { const n = NICKS.find((k) => k[1] === side && Math.abs(k[0] - y) < 1e-6); return n ? n[2] : 0; }, dip = 0.56 * soft(0.635, 0.53, y), ridge = 0.2 * soft(0.56, 0.68, y) * soft(0.84, 0.74, y);
        const lip = Math.min(0.0011, t * 0.4), row = (z: number, x: number): P => [s * x, y, z];
        if (part === "edge") return [row(nick(-1) - w, 0.00025), row(hone - w, lip), row(w - hone, lip), row(w - nick(1), 0.00025)];
        if (part === "bevel") return [row(hone - w, lip), row(-b, t), row(b, t), row(w - hone, lip)];
        if (part === "flat") return [row(-b, t), row(-g, t * (1 + ridge * 0.15)), row(g, t * (1 + ridge * 0.15)), row(b, t)];
        // A hollow is round at its floor and has a lip on both sides.
        return across.map((u) => row(u * g, t * (1 + ridge * 0.15 + ridge * (1 - Math.abs(u)) - dip * (1 - u * u))));
      });
      if (part === "hollow") skin(out, net, () => [s, 0, 0]); else strips(out, 0, net, [0, 2], () => [s, 0, 0], BELLY.ground);
    }
  } };
}
/**
 * Ground steel is not one grey: it was oiled and handled at the hilt, and the stone went over the rest again and again. All of it stays as light as ground steel is, though. The look
 * takes darker paint for iron that no stone has touched (`draw/wear.ts`), and a hollow painted dark had the skin of the forge on it in patches.
 */
export const steel = (color: string, dull: number): Paint => { const c = rgb(color); return (_x, y, z) => { const k = 1 - Math.max(soft(0.17, 0.1, y) * 0.07, dull * (0.6 + 0.4 * noise3(y * 34 + 9, z * 60 + 40, 4))); return hexOf([c[0] * k, c[1] * k, c[2] * k * (1 - (1 - k) * 0.12)]); }; };
/** A colour on the way from one to another. */
export const between = (from: string, to: string, t: number): string => { const a = rgb(from), b = rgb(to); return hexOf([lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]); };

/** Half of how thick (X) and how deep (Z) a handle is at a height: an oval, so that a fist feels where the edge looks. */
export type Girth = (y: number) => readonly [number, number];
/** One that is this much deeper than it is thick all along. */
function through2(on: readonly (readonly [number, number])[], deeper: number): Girth { const at = through(on); return (y) => { const r = at(y); return [r, r * deeper]; }; }
/** The handle of a sword is slim and swells in the middle; its leather is on it already. */
export const HILT: Girth = (y) => { const k = 1 + 0.09 * Math.exp(-(((y - 0.004) / 0.034) ** 2)) - 0.05 * soft(0.05, 0.08, Math.abs(y)); return [0.0085 * k, 0.0113 * k]; };
/** The haft of a tool: slimmest under the fist, thicker toward the head that sits on it, and a knob at the foot that keeps it from flying out of the hand. */
export const haftGirth = (low: number, high: number): Girth => { const x = through([[low, 0.0196], [low + 0.03, 0.0178], [Math.min(low + 0.095, -0.075), 0.0108], [0, 0.0102], [0.12, 0.0122], [high - 0.09, 0.0164], [high, 0.0178]]), z = through([[low, 0.0252], [low + 0.03, 0.0222], [Math.min(low + 0.095, -0.075), 0.0138], [0, 0.0131], [0.12, 0.0152], [high - 0.09, 0.0202], [high, 0.0216]]); return (y) => [x(y), z(y)]; };
/** A torch: a billet split from a branch, thin where the fist lies, and the head of rags wound about its thick end. */
export const BILLET: Girth = through2([[-0.128, 0.0122], [-0.06, 0.0112], [0, 0.0106], [0.1, 0.0126], [0.2, 0.0152], [0.31, 0.0158]], 1.12);
export const RAGS: Girth = through2([[0.214, 0.0166], [0.232, 0.0198], [0.262, 0.0228], [0.29, 0.0226], [0.312, 0.0188]], 1.04);
/** How far a point is off an oval. Right on its skin and good near it. */
const offOval = (x: number, z: number, a: number, b: number): number => { const k = Math.hypot(x / (a * a), z / (b * b)), n = Math.hypot(x / a, z / b); return k < 1e-6 ? -Math.min(a, b) : (n * (n - 1)) / k; };
/** A handle of any girth from `low` to `high`, `more` metres thicker all round. */
function barrel(low: number, high: number, girth: Girth, more: number, exact: Prim["exact"]): Prim {
  const all = [0, 0.25, 0.5, 0.75, 1].map((t) => girth(lerp(low, high, t))), a = Math.max(...all.map((g) => g[0])) + more, b = Math.max(...all.map((g) => g[1])) + more, mid = (low + high) / 2;
  return { bone: 0, min: [-a, low, -b], max: [a, high, b], half: a, boxes: [{ c: [0, mid, 0], h: [a * 0.86, (high - low) / 2, b * 0.86], m: [1, 0, 0, 0, 1, 0, 0, 0, 1], bone: 0 }], exact, d: (x, y, z) => { const t = Math.min(high, Math.max(low, y)), g = girth(t), e = offOval(x, z, g[0] + more, g[1] + more), v = Math.max(low - y, y - high); return Math.min(Math.max(e, v), 0) + Math.hypot(Math.max(e, 0), Math.max(v, 0)); } };
}
/** The wood of a handle, round at both ends. */
export function shaft(low: number, high: number, girth: Girth): Prim {
  return barrel(low, high, girth, 0, (out, detail) => {
    const fine = detail <= FAR, seg = fine ? 14 : 7, rows = fine ? 14 : 5, on: [number, number][] = [[low, 0], [low + 0.0012, 0.55], [low + 0.0045, 0.86], [low + 0.011, 1], ...Array.from({ length: rows - 1 }, (_, i): [number, number] => [lerp(low + 0.011, high, (i + 1) / rows), 1]), [high, 1], [high, 0]];
    skin(out, on.map(([y, k]) => { const [a, b] = girth(y); return Array.from({ length: seg }, (_, j): P => { const t = (j / seg) * Math.PI * 2; return [Math.sin(t) * a * k, y, Math.cos(t) * b * k]; }); }), (p, i) => (i === 0 ? [0, -1, 0] : i === on.length - 1 ? [0, 1, 0] : [p[0], 0, p[2]]), true);
  });
}
/** A band about a handle: a ferrule, a cord. `half` is half of how high it is, `more` how far it stands out, `round` for a cord. */
export function band(y: number, half: number, girth: Girth, more: number, round: boolean, lean = 0): Prim {
  return barrel(y - half - Math.abs(lean), y + half + Math.abs(lean), girth, more, (out, detail) => {
    const fine = detail <= FAR, seg = fine ? 18 : 7, side: readonly (readonly [number, number])[] = round ? (fine ? [[-1, 0], [-0.8, 0.62], [-0.3, 0.96], [0.3, 0.96], [0.8, 0.62], [1, 0]] : [[-1, 0], [0, 1], [1, 0]]) : [[-1, -0.6], [-1, 0.62], [-0.72, 1], [0.72, 1], [1, 0.62], [1, -0.6]];
    const net = side.map(([v, o]) => Array.from({ length: seg }, (_, j): P => { const t = (j / seg) * Math.PI * 2, up = y + v * half + Math.sin(t) * lean, [a, b] = girth(up); return [Math.sin(t) * (a + more * o), up, Math.cos(t) * (b + more * o)]; }));
    if (round) { skin(out, net, (p) => [p[0], (p[1] - y) * 0.5, p[2]], true); return; }
    // Turned metal: every ring of it is flat and breaks the light.
    for (let i = 0; i < net.length - 1; i++) skin(out, [net[i], net[i + 1]], (p) => (i === 0 ? [0, -1, 0] : i === net.length - 2 ? [0, 1, 0] : [p[0], 0, p[2]]), true);
  });
}

/** How far the lower edge of a strip of leather stands out over the turn below it, and where the strip itself begins, in metres off the handle. */
const LAPS = 0.0015, LIES = 0.0003;
/** Leather wound about a handle from `low` to `high`, each turn lying on the edge of the one before, `pitch` metres further up. */
export function wound(low: number, high: number, girth: Girth, pitch: number): Prim {
  return barrel(low, high, girth, LAPS * 0.7, (out, detail) => {
    const fine = detail <= FAR, SEG = fine ? 14 : 7, turns = (high - low) / pitch - 1;
    if (!fine) { skin(out, [low, high].map((y) => { const [a, b] = girth(y); return Array.from({ length: SEG }, (_, j): P => { const t = (j / SEG) * Math.PI * 2; return [Math.sin(t) * (a + LAPS * 0.7), y, Math.cos(t) * (b + LAPS * 0.7)]; }); }), (p) => [p[0], 0, p[2]], true); return; }
    const rows = Math.round(turns * SEG), net: P[][] = [];
    for (let i = 0; i <= rows; i++) {
      const t = (i / SEG) * Math.PI * 2, y = low + (i / SEG) * pitch, put = (off: number, up: number): P => { const at = y + up * pitch, [a, b] = girth(at); return [Math.sin(t) * (a + off), at, Math.cos(t) * (b + off)]; };
      net.push([put(LIES, 0), put(LIES + LAPS * 0.86, 0), put(LIES + LAPS, 0.16), put(LIES + LAPS * 0.6, 0.62), put(LIES, 1)]);
    }
    strips(out, 0, net, [0], () => [0, -1, 0]);
    // The outside of the strip is one soft surface.
    skin(out, net.map((row) => row.slice(1)), (p) => [p[0], 0, p[2]]);
  });
}
/**
 * Its colour: deeper where one turn goes under the next, scuffed where it stands out, dark and smooth where the fist has been for years. The overlap has a real shade in it already, by how
 * little of the sky it sees. Painted near black as well, every turn stood by itself, and a grip was a worm.
 */
export function hide(color: string, low: number, girth: Girth, pitch: number): Paint {
  const base = rgb(color);
  return (x, y, z) => {
    const [a, b] = girth(y), raised = clamp((offOval(x, z, a, b) - LIES) / LAPS), turn = Math.floor((y - low) / pitch - Math.atan2(x / a, z / b) / (Math.PI * 2) + 0.03), held = Math.exp(-((y / 0.075) ** 2)), spot = noise3(x * 90 + 5, y * 60 + 40, z * 90 + 5);
    const k = lerp(0.52, 1.04, raised) * (1 + (hash3(turn + 50, 3, 5) - 0.5) * 0.24) * (1 - held * 0.15) * (0.86 + spot * 0.28), pale = raised * raised * (1 - held) * spot * 0.18; return hexOf([lerp(base[0] * k, 176, pale), lerp(base[1] * k, 142, pale), lerp(base[2] * k, 112, pale)]);
  };
}
