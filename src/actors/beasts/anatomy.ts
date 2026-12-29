/**
 * What the parts of an animal are, for the real look. A packed mesh knows its coat well, but there an eye is a ball with rings of paint, and horn, claw, comb and
 * a wet nose are all one hard thing. Once, right after a mesh is unpacked, their points are told here what they belong to and where on it they lie. No body vertex moves. Small eyes lost to simplification are restored from the closest model.
 */
import { coarseEyes } from "./coarse-eyes";
import type { MeshData } from "../mesh/sink";
import type { V3 } from "../sculpt/prims";
import skeletons from "./data/herd.json";

/** Beside the numbers of PELT in tools/beasts/bake/herd.ts, and 9 for locks. */
export const SKIN = 2, PLAIN = 5, EYE = 6, HOOF = 7, HORN = 8;
/** Widest opening of the lids and widest iris that fit into a byte. */
export const WIDE = 1.6, IRIS = 1.6;
/** Roughness by which the bakery marks what it cannot name: eyes, glossy parts, dull parts. */
const BALL = 15, GLOSSY = 71, DULL = 204;

interface Eyes { /** Where the left one looks. */ look: V3; iris: readonly [number, number, number]; /** A level bar, not a round pupil. */ bar?: boolean; /** Size of the iris against the usual one. */ big?: number }
/** From the sculptures: tools/beasts/playdrop and tools/beasts/species. */
const EYES: Readonly<Record<string, Eyes>> = {
  cow: { look: [1, 0, 0.36], iris: [46, 26, 16], bar: true }, horse: { look: [1, 0.04, 0.3], iris: [74, 40, 20], bar: true, big: 1.2 }, wolf: { look: [0.78, 0.08, 1], iris: [217, 156, 52] },
  pig: { look: [0.9, 0.12, 0.55], iris: [51, 37, 28] }, sheep: { look: [0.92, 0.1, 0.42], iris: [180, 139, 62], bar: true }, shorn: { look: [0.92, 0.1, 0.42], iris: [180, 139, 62], bar: true },
  chicken: { look: [0.95, 0.1, 0.3], iris: [200, 116, 42], big: 0.9 }, fish: { look: [1, 0.05, 0.2], iris: [201, 179, 90], big: 0.85 },
};
interface Bones { bones: Record<string, [string | null, V3]>; lids: { close: number; axis: V3 }[] }

const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const norm = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, st = (a: number, b: number, v: number): number => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const byte = (v: number): number => Math.max(0, Math.min(255, Math.round(v * 255)));
/** A direction in one number, as `foldWay` in the bakery writes it. */
export function foldWay([x, y, z]: V3): number {
  const s = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1; let u = x / s, v = z / s;
  if (y < 0) [u, v] = [(1 - Math.abs(v)) * (u < 0 ? -1 : 1), (1 - Math.abs(u)) * (v < 0 ? -1 : 1)];
  return Math.round((u * 0.5 + 0.5) * 180) * 181 + Math.round((v * 0.5 + 0.5) * 180);
}

/** Middle line of the cow's left horn from root to tip. */
const HORN_LINE: readonly V3[] = [[0.079, 1.471, 1.187], [0.155, 1.498, 1.195], [0.222, 1.52, 1.23], [0.25, 1.59, 1.275]];
/** How far along a line a place is, in metres, and how far beside it. */
function along(line: readonly V3[], p: V3): { at: number; whole: number; off: V3 } {
  let whole = 0, best = Infinity, at = 0, off: V3 = [0, 0, 0];
  for (let i = 0; i < line.length - 1; i++) {
    const d = sub(line[i + 1], line[i]), long = Math.hypot(...d), t = Math.min(1, Math.max(0, dot(sub(p, line[i]), d) / (long * long))), o = sub(p, [line[i][0] + d[0] * t, line[i][1] + d[1] * t, line[i][2] + d[2] * t]), far = Math.hypot(...o);
    if (far < best) { best = far; at = whole + long * t; off = o; }
    whole += long;
  }
  return { at, whole, off };
}
/** How bare and wet the skin is round a nose, 0 to 1, and how dull it is there. Only where the bakery has put the nose into the coat. */
const NOSES: Readonly<Record<string, { rough: number; pad: (p: V3) => number }>> = {
  cow: { rough: 0.32, pad: ([, y, z]) => { const a = y - 1.49, b = z - 1.2, up = (a * 0.66913 + b * 0.74314) / 1.13, s = (b * 0.66913 - a * 0.74314) / 1.13; return st(0.405, 0.455, s - 0.35 * up - 0.02); } },
  pig: { rough: 0.4, pad: ([, , z]) => st(0.944, 0.962, z) },
  sheep: { rough: 0.46, pad: ([, y, z]) => st(0.728, 0.744, z) * st(0.775, 0.785, y) }, shorn: { rough: 0.46, pad: ([, y, z]) => st(0.728, 0.744, z) * st(0.775, 0.785, y) },
  wolf: { rough: 0.4, pad: (p) => st(0.034, 0.024, Math.hypot(...sub(p, [0, 0.89, 0.785]))) },
};

/** Flat leaves, ears and feathers: which way they grow and which way is across. The same for every level of detail, or their grain would jump. */
interface Leaf { root: V3; long: V3; side: V3 }
function leafOf(m: MeshData, bone: number, root: V3): Leaf | null {
  let tip = null as V3 | null, far = 0; const each = (see: (d: V3) => void): void => { for (let i = 0; i < m.position.length / 3; i++) if (m.bind[i * 4] === bone && m.finish[i * 4 + 3] === DULL) see(sub([m.position[i * 3], m.position[i * 3 + 1], m.position[i * 3 + 2]], root)); };
  each((d) => { const l = Math.hypot(...d); if (l > far) { far = l; tip = d; } });
  if (!tip) return null;
  const long = norm(tip); let side: V3 = [0, 0, 0], wide = 0;
  each((d) => { const t = dot(d, long), o = sub(d, [long[0] * t, long[1] * t, long[2] * t]), l = Math.hypot(...o); if (l > wide) { wide = l; side = o; } });
  return { root, long, side: norm(side) };
}

/**
 * The close detail goes round each limb a whole number of times, so it closes. Read larger, for tufts, wool and dust, it only does so where that number can be divided by four; elsewhere a line
 * would run down the limb. So it is stretched a little to the nearest such number. No file says how often it goes round, but where it closes two points lie in one place and are that far apart in
 * it. `known`: what was found for each bone in finer levels, for those that have lost the place.
 */
function closed(m: MeshData, known: Map<number, number>): void {
  const uv = m.uv!, { position, finish, bind, index } = m, n = position.length / 3, up = Int32Array.from({ length: n }, (_, i) => i), root = (i: number): number => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const count = (all: Map<number, Map<number, number>>, of: number, what: number): void => { let one = all.get(of); if (!one) all.set(of, one = new Map()); one.set(what, (one.get(what) ?? 0) + 1); }, most = (one: Map<number, number>): number => [...one].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  for (let t = 0; t < index.length; t += 3) { up[root(index[t + 1])] = root(index[t]); up[root(index[t + 2])] = root(index[t]); }
  const coat = (i: number): boolean => uv[i * 4] >= 0 && finish[i * 4] !== 9, places = new Map<string, number[]>();
  for (let i = 0; i < n; i++) if (coat(i)) { const key = `${position[i * 3]},${position[i * 3 + 1]},${position[i * 3 + 2]}`, all = places.get(key); if (all) all.push(i); else places.set(key, [i]); }
  const pairs = (see: (i: number, j: number, jump: number) => void): void => { for (const all of places.values()) for (let a = 1; a < all.length; a++) for (let b = 0; b < a; b++) if (Math.abs(uv[all[a] * 4 + 3] - uv[all[b] * 4 + 3]) < 0.005) see(all[a], all[b], Math.abs(uv[all[a] * 4 + 2] - uv[all[b] * 4 + 2])); };
  // Pieces that only the picture has cut apart belong together.
  pairs((i, j, jump) => { if (jump < 0.005) up[root(i)] = root(j); });
  const jumps = new Map<number, Map<number, number>>(), owners = new Map<number, Map<number, number>>(), stretch = new Map<number, number>();
  pairs((i, j, jump) => { const whole = Math.round(jump); if (whole > 0 && Math.abs(jump - whole) < 0.005) for (const r of new Set([root(i), root(j)])) count(jumps, r, whole); });
  for (let i = 0; i < n; i++) if (coat(i)) count(owners, root(i), bind[i * 4]);
  for (const [r, bones] of owners) {
    const bone = most(bones), jump = jumps.get(r), round = jump ? most(jump) : known.get(bone); if (jump && round && !known.has(bone)) known.set(bone, round);
    stretch.set(r, round ? (Math.max(1, Math.round(round / 4)) * 4) / round : 1);
  }
  for (let i = 0; i < n; i++) if (coat(i)) uv[i * 4 + 2] *= stretch.get(root(i))!;
}

/**
 * Marks all levels of one animal, bodies and their fur in turns, and hands them back. Eyes get their own axes, the way from the middle of the iris, how far the lids open and the shape
 * of the pupil; hard parts a place along and across them; noses their wetness. Whatever is no animal of this file stays as it is.
 */
export function anatomy(kind: string, all: MeshData[]): MeshData[] {
  const skeleton = (skeletons as unknown as Record<string, Bones | undefined>)[kind];
  if (!skeleton || !all[0]?.uv) return all;
  const names = Object.keys(skeleton.bones), places = names.map((n) => skeleton.bones[n][1]), nose = NOSES[kind], eyes = EYES[kind];
  const balls = eyes ? skeleton.lids.map((lid, i) => {
    const bone = names.indexOf(`ball${i}`), at = places[bone], f = norm([eyes.look[0] * Math.sign(at[0]), eyes.look[1], eyes.look[2]]), s = norm(cross([0, 1, 0], f)), u = cross(f, s);
    // The bakery closed the lid by both openings and two degrees, less the eighteen that the lower one rises.
    return { bone, at, f, s, u, up: foldWay(u), wide: ((lid.close * 180) / Math.PI + 16) / 75, iris: 0.86 * (eyes.big ?? 1) };
  }) : [];
  const leaves = names.map((n, i) => (/^(ear|wing|tail$)/.test(n) ? leafOf(all[0], i, places[i]) : null));
  const known = new Map<number, number>();
  all.forEach((m, part) => {
    closed(m, known);
    const uv = m.uv!, { finish, paint, normal, bind, position } = m, lay = (i: number, a: number, b: number): void => { uv[i * 4 + 2] = a; uv[i * 4 + 3] = b; };
    for (let i = 0; i < position.length / 3; i++) {
      const p: V3 = [position[i * 3], position[i * 3 + 1], position[i * 3 + 2]], k = i * 4, bone = bind[k], name = names[bone] ?? "", painted = uv[k] < 0, rough = finish[k + 3], at = places[bone] ?? [0, 0, 0];
      if (finish[k] === 9) continue;
      if (rough === BALL) {
        const e = balls.find((b) => b.bone === bone);
        if (!painted) { finish[k + 3] = byte(0.5); continue; } // The lower lid hangs on the same bone and is no glass.
        if (!e) continue;
        const n = norm(sub(p, e.at)), a = dot(n, e.s), b = dot(n, e.u), turn = Math.acos(Math.max(-1, Math.min(1, dot(n, e.f)))), l = Math.hypot(a, b) || 1;
        for (let c = 0; c < 3; c++) { normal[k + c] = Math.round(n[c] * 32767); paint[k + c] = eyes!.iris[c]; }
        normal[k + 3] = e.up; paint[k + 3] = 0; finish[k] = EYE; finish[k + 1] = byte(e.wide / WIDE); finish[k + 2] = eyes!.bar ? 255 : 0; finish[k + 3] = byte(e.iris / IRIS);
        // The second number says which way along `s` the nose is.
        uv[k + 1] = e.s[2] > 0 ? -2 : -1; lay(i, (a / l) * turn, (b / l) * turn);
      } else if (rough === GLOSSY && painted) {
        const foot = /^(hoof|knee|hock)/.test(name), red = paint[k] > 2.5 * paint[k + 1], dark = paint[k] < 100;
        if (kind === "fish") finish[k + 2] = byte(0.7); // Fins let the light through.
        else if (kind === "spider") continue;
        else if (foot) { finish[k] = HOOF; finish[k + 1] = 0; finish[k + 3] = byte(0.5); lay(i, (p[2] - at[2] + (p[0] - at[0]) * 0.7) * 10, p[1] * 10); }
        else if (kind === "cow") { const left = along(HORN_LINE, [Math.abs(p[0]), p[1], p[2]]); finish[k] = HORN; finish[k + 1] = byte(left.at / left.whole); finish[k + 3] = byte(0.42); lay(i, (left.off[1] - left.off[2]) * 10, left.at * 10); }
        else if (kind === "chicken" && red) { finish[k] = SKIN; finish[k + 2] = byte(0.55); finish[k + 3] = byte(0.46); lay(i, p[2] * 16, p[1] * 16); }
        else if (kind === "chicken" && /^toes/.test(name)) { finish[k] = SKIN; finish[k + 3] = byte(0.52); lay(i, p[0] * 16, p[2] * 16); }
        else if (kind === "wolf" && name === "head" && dark) { finish[k] = SKIN; finish[k + 3] = byte(0.32); lay(i, p[0] * 12, p[1] * 12); }
        else if (kind === "chicken" || dark) { finish[k] = HORN; finish[k + 1] = 255; finish[k + 3] = byte(0.42); lay(i, p[0] * 10, (p[2] - p[1]) * 10); }
      } else if (rough === DULL) {
        const leaf = leaves[bone];
        if (/^hoof/.test(name)) { finish[k] = HOOF; finish[k + 1] = 0; finish[k + 3] = byte(0.52); lay(i, (p[2] - at[2] + (p[0] - at[0]) * 0.7) * 10, p[1] * 10); }
        else if (leaf) {
          // Hair of an ear runs to its tip; the barbs of a feather leave its shaft at an angle.
          const d = sub(p, leaf.root), a = dot(d, leaf.side) * 10, b = dot(d, leaf.long) * 10; if (name.startsWith("ear")) lay(i, a, b); else lay(i, (a - b * 0.6) * 1.5, (b + a * 0.6) * 1.5);
        } else if (/^(lid|head|jaw)/.test(name)) finish[k + 3] = byte(0.5); // Lids, lips and the inside of a mouth are moist.
      } else if (nose && /^(head|jaw)/.test(name)) {
        const pad = nose.pad(p); if (pad > 0) { finish[k + 1] = Math.round(finish[k + 1] * (1 - pad)); finish[k + 3] = Math.round(rough + (nose.rough * 255 - rough) * pad); }
      }
    }
    if (part > 0 && !(part % 2) && balls.length) coarseEyes(m, all[0], balls, EYE);
    // Where a nose has lost its hair there is no fur to draw any more.
    if (part % 2 && nose && m.index.length) { const keep: number[] = []; for (let t = 0; t < m.index.length; t += 3) if ([0, 1, 2].some((c) => finish[m.index[t + c] * 4 + 1] > 2)) keep.push(m.index[t], m.index[t + 1], m.index[t + 2]); m.index = Uint32Array.from(keep); }
  });
  return all;
}
