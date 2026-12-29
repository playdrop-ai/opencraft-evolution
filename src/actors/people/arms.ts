/**
 * One's own arms, a hand's breadth before the eye. The body that friends see has a sleeve of a few hundred corners; so close it
 * is a hose with a torn end. In the Real look the sleeve is therefore woven anew when the body arrives: a tube of its own as wide as
 * the old one, that has slid down the arm and lies in folds one over the other, set in pleats into a cuff with two rows of stitches.
 * The hand keeps its form, but gets round where it had corners, and what a hand has: bones under the knuckles, nails, tendons, blood
 * in the finger tips, and the dark between two fingers. A point of the picture is about a millimetre here, so nothing finer is made.
 */
import * as THREE from "three/webgpu";
import type { Bone, Mesh } from "./model";

type V3 = [number, number, number];
export interface OwnMesh { index: THREE.BufferAttribute; rightCount: number; attributes: Record<string, THREE.BufferAttribute> }
interface Points { at: number[]; out: number[]; uv: number[]; tone: number[]; bones: number[]; pull: number[]; index: number[]; /** How much of a corner is finger nail, where any is. */ nail?: number[] }
/** A nail is told to the shader in the fourth bone of a corner that hangs on three or fewer: nothing pulls there, so the number is free. This one says all nail; it stays below the count of bones. */
export const NAIL = 40;

const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x)), soft = (a: number, b: number, x: number): number => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); }, lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
const dot = (a: ArrayLike<number>, b: ArrayLike<number>): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], less = (a: ArrayLike<number>, b: ArrayLike<number>): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], unit = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const hill = (x: number, wide: number): number => Math.exp(-((x / wide) ** 2));
const dice = (x: number, y: number, z: number): number => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** Smooth noise, -1 to 1. */
function noise(x: number, y: number, z: number): number {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), e = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10), u = e(x - i), v = e(y - j), w = e(z - k), row = (b: number, c: number): number => lerp(dice(i, j + b, k + c), dice(i + 1, j + b, k + c), u);
  return lerp(lerp(row(0, 0), row(1, 0), v), lerp(row(0, 1), row(1, 1), v), w) * 2 - 1;
}

const read = (a: THREE.BufferAttribute, i: number, k: number): number => { const v = a.array[i * a.itemSize + k]; return !a.normalized ? v : a.array instanceof Int8Array ? v / 127 : a.array instanceof Uint16Array ? v / 65535 : v / 255; };

/** The arms out of the body: which corners belong to a hand, and the sleeve around the bones of each side. */
function parts(mesh: Mesh, bones: readonly Bone[]): { hand: number[]; sleeve: number[] } {
  const { position: p, bones: b, pull } = mesh.attributes, list = mesh.arm.array, seen = new Map<string, number>(), same = new Map<number, number>();
  const place = (i: number): number => { let k = same.get(i); if (k === undefined) { const key = [0, 1, 2].map((a) => Math.round(p.array[i * p.itemSize + a] * 5000)).join(); k = seen.get(key); if (k === undefined) seen.set(key, (k = seen.size)); same.set(i, k); } return k; };
  const up: number[] = [], find = (a: number): number => { up[a] ??= a; while (up[a] !== a) a = up[a] = up[up[a]]; return a; };
  for (let t = 0; t < list.length; t += 3) { const a = find(place(list[t])); up[find(place(list[t + 1]))] = a; up[find(place(list[t + 2]))] = find(place(list[t])); }
  // A hand is a piece with fingers that ends at the wrist.
  const low = new Map<number, number>(), fingers = new Set<number>();
  for (const [i] of same) { const g = find(place(i)); low.set(g, Math.min(low.get(g) ?? 9, Math.abs(p.array[i * p.itemSize]))); for (let k = 0; k < 4; k++) if (read(pull, i, k) > 0.5 && bones[b.array[i * 4 + k]]?.finger) fingers.add(g); }
  const wrist = Math.min(...bones.filter((o) => /^hand[LR]$/.test(o.name)).map((o) => Math.abs(o.at[0]))), hand: number[] = [], sleeve: number[] = [];
  for (let t = 0; t < list.length; t += 3) {
    const g = find(place(list[t])), isHand = fingers.has(g) && low.get(g)! > wrist - 0.12;
    // A sleeve can have thumb weights at the cuff. Trim only the skin hidden under it.
    // Trimming the cloth too leaves too few points to measure the forearm.
    if (isHand && [0, 1, 2].every((k) => Math.abs(p.array[list[t + k] * p.itemSize]) < wrist - 0.012)) continue;
    (isHand ? hand : sleeve).push(list[t], list[t + 1], list[t + 2]);
  }
  return { hand, sleeve };
}

/** How much of the turn of the hand the cloth takes over, by the way along the arm. */
/** Distance from the wrist pivot to the edge of the new sleeve. */
const CUFF_END = 0.022;
const cuffTurn = (x: number, wrist: number): number => soft(wrist - 0.05, wrist + 0.03, x) * 0.62;
const empty = (): Points => ({ at: [], out: [], uv: [], tone: [], bones: [], pull: [], index: [] });
/** Ways out of the surface, from the triangles; corners at one place share theirs. */
function* facing(o: Points): Generator<void> {
  // A place is one number, a twentieth of a millimetre a step.
  const count = o.at.length / 3, seen = new Map<number, number>(), id = new Uint32Array(count), sum = new Float64Array(count * 3), step = (v: number): number => Math.round(v * 20000) + 65536;
  for (let i = 0; i < count; i++) { if (!(i & 4095)) yield; const key = (step(o.at[i * 3]) * 131072 + step(o.at[i * 3 + 1])) * 131072 + step(o.at[i * 3 + 2]); let k = seen.get(key); if (k === undefined) seen.set(key, (k = seen.size)); id[i] = k; }
  for (let t = 0; t < o.index.length; t += 3) {
    if (t % 24576 === 0) yield; const a = o.index[t] * 3, b = o.index[t + 1] * 3, c = o.index[t + 2] * 3, ux = o.at[b] - o.at[a], uy = o.at[b + 1] - o.at[a + 1], uz = o.at[b + 2] - o.at[a + 2], vx = o.at[c] - o.at[a], vy = o.at[c + 1] - o.at[a + 1], vz = o.at[c + 2] - o.at[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (let k = 0; k < 3; k++) { const n = id[o.index[t + k]] * 3; sum[n] += x; sum[n + 1] += y; sum[n + 2] += z; }
  }
  for (let i = 0; i < count; i++) { const n = id[i] * 3, l = Math.sqrt(sum[n] ** 2 + sum[n + 1] ** 2 + sum[n + 2] ** 2) || 1; o.out[i * 3] = sum[n] / l; o.out[i * 3 + 1] = sum[n + 1] / l; o.out[i * 3 + 2] = sum[n + 2] / l; }
}

/** A link of a finger as a round bar: `along` it, `up` out of its back, and the middle of its flesh. The bones of a file run close under the back, so where the flesh lies says which side is the pad. */
interface Bar { at: V3; mid: V3; along: V3; up: V3; side: V3; long: number; thick: number; link: number; chain: number }
function barsOf(o: Points, bones: readonly Bone[], side: 1 | -1): Bar[] {
  const chains = [0, 1, 2, 3, 4].map((n) => bones.flatMap((c, i) => (c.finger && c.finger.side === side && (n === 4 ? c.finger.thumb : !c.finger.thumb && c.finger.nth === n) ? [i] : [])).sort((x, y) => bones[x].finger!.link - bones[y].finger!.link)), flesh = new Map<number, V3[]>();
  for (let i = 0; i < o.at.length / 3; i++) { let best = 0, bone = 0; for (let a = 0; a < 4; a++) if (o.pull[i * 4 + a] > best) { best = o.pull[i * 4 + a]; bone = o.bones[i * 4 + a]; } if (bones[bone]?.finger?.side !== side) continue; const p: V3 = [o.at[i * 3], o.at[i * 3 + 1], o.at[i * 3 + 2]], all = flesh.get(bone); if (all) all.push(p); else flesh.set(bone, [p]); }
  return chains.flatMap((c, chain) => c.length !== 3 ? [] : c.map((bone, link): Bar => {
    const at = bones[bone].at as V3, before = bones[c[Math.min(link, 1)]].at, after = bones[c[Math.min(link, 1) + 1]].at, along = unit(less(after, before)), all = flesh.get(bone) ?? [], long = link < 2 ? Math.hypot(...less(after, at)) : Math.max(0.015, ...all.map((p) => dot(less(p, at), along)));
    const round = all.map((p) => { const d = less(p, at), t = dot(d, along); return less(d, along.map((v) => v * t) as V3); }), mid = [0, 1, 2].map((a) => round.reduce((s, d) => s + d[a], 0) / (round.length || 1)) as V3, thick = round.reduce((s, d) => s + Math.hypot(...less(d, mid)), 0) / (round.length || 1) || 0.009;
    const up = unit(mid.map((v) => -v) as V3); return { at, mid, along, up, side: cross(along, up), long, thick, link, chain };
  }));
}

/** The hand: triangles are halved until none is coarser than what is to be seen there, and new corners go to where the round surface runs. Then the small things. */
function* hands(mesh: Mesh, bones: readonly Bone[], list: readonly number[], light: boolean): Generator<void, Points> {
  const { position, normal, uv, color, bones: b, pull } = mesh.attributes, o = empty(), known = new Map<number, number>();
  const from = (i: number): number => { let k = known.get(i); if (k === undefined) { known.set(i, (k = known.size)); for (let a = 0; a < 3; a++) { o.at.push(read(position, i, a)); o.out.push(read(normal, i, a)); } o.uv.push(read(uv, i, 0), read(uv, i, 1)); for (let a = 0; a < 4; a++) { o.tone.push(read(color, i, a)); o.bones.push(b.array[i * 4 + a]); o.pull.push(read(pull, i, a)); } } return k; };
  o.index = list.map(from);
  const bars = { L: barsOf(o, bones, 1), R: barsOf(o, bones, -1) }, wrists = Math.min(...bones.filter((c) => /^hand[LR]$/.test(c.name)).map((c) => Math.abs(c.at[0])));
  /** Longest side of a triangle here, squared: nails and joints need the finest, what the cuff hides nearly none. */
  const coarse = (x: number, y: number, z: number): number => {
    const k = light ? 1.8 : 1; if (Math.abs(x) < wrists + 0.016) return (0.011 * k) ** 2; let size = 0.0064;
    for (const l of x > 0 ? bars.L : bars.R) { const a = x - l.at[0], b = y - l.at[1], c = z - l.at[2], t = a * l.along[0] + b * l.along[1] + c * l.along[2]; if (t < -0.012 || t > l.long + 0.006 || a * a + b * b + c * c > (l.long + 0.02) ** 2) continue; const w: V3 = [a - l.along[0] * t - l.mid[0], b - l.along[1] * t - l.mid[1], c - l.along[2] * t - l.mid[2]]; if (dot(w, w) > (l.thick * 1.7) ** 2) continue; const top = dot(w, l.up) > -0.002; size = Math.min(size, top ? (l.link === 2 && t > l.long * 0.3 ? 0.0026 : t < 0.009 ? 0.0036 : 0.0046) : 0.0058); }
    return (size * k) ** 2;
  };
  for (let n = 0; n < 4; n++) {
    const mid = new Map<number, number>(), next: number[] = [];
    const half = (i: number, j: number): number => {
      const key = Math.min(i, j) * 1e6 + Math.max(i, j); let k = mid.get(key); if (k !== undefined) return k;
      k = o.at.length / 3; mid.set(key, k);
      const p = [0, 1, 2].map((a) => (o.at[i * 3 + a] + o.at[j * 3 + a]) / 2), away = [0, 0, 0];
      for (const c of [i, j]) { const w = [0, 1, 2].map((a) => o.out[c * 3 + a]), d = (p[0] - o.at[c * 3]) * w[0] + (p[1] - o.at[c * 3 + 1]) * w[1] + (p[2] - o.at[c * 3 + 2]) * w[2]; for (let a = 0; a < 3; a++) away[a] -= (d * w[a]) / 2; }
      const w = unit([0, 1, 2].map((a) => o.out[i * 3 + a] + o.out[j * 3 + a]) as V3);
      for (let a = 0; a < 3; a++) { o.at.push(p[a] + away[a] * 0.7); o.out.push(w[a]); }
      for (let a = 0; a < 2; a++) o.uv.push((o.uv[i * 2 + a] + o.uv[j * 2 + a]) / 2); for (let a = 0; a < 4; a++) o.tone.push((o.tone[i * 4 + a] + o.tone[j * 4 + a]) / 2);
      // The four strongest bones of both.
      const all = new Map<number, number>(); for (const c of [i, j]) for (let a = 0; a < 4; a++) { const v = o.pull[c * 4 + a]; if (v > 0) all.set(o.bones[c * 4 + a], (all.get(o.bones[c * 4 + a]) ?? 0) + v / 2); }
      const best = [...all].sort((x, y) => y[1] - x[1]).slice(0, 4), sum = best.reduce((s, x) => s + x[1], 0) || 1; for (let a = 0; a < 4; a++) { o.bones.push(best[a]?.[0] ?? 0); o.pull.push((best[a]?.[1] ?? 0) / sum); }
      return k;
    };
    // Both triangles at an edge ask the same question of it, so no gap opens between a halved one and its neighbour.
    const long = (i: number, j: number): boolean => { const [x, y, z] = [0, 1, 2].map((a) => (o.at[i * 3 + a] + o.at[j * 3 + a]) / 2); return (o.at[i * 3] - o.at[j * 3]) ** 2 + (o.at[i * 3 + 1] - o.at[j * 3 + 1]) ** 2 + (o.at[i * 3 + 2] - o.at[j * 3 + 2]) ** 2 > coarse(x, y, z); };
    for (let t = 0; t < o.index.length; t += 3) {
      if (t % 768 === 0) yield; let v = [o.index[t], o.index[t + 1], o.index[t + 2]], cut = [long(v[0], v[1]), long(v[1], v[2]), long(v[2], v[0])]; const count = +cut[0] + +cut[1] + +cut[2]; if (!count) { next.push(...v); continue; }
      if (count === 3) { const p = half(v[0], v[1]), q = half(v[1], v[2]), r = half(v[2], v[0]); next.push(v[0], p, r, p, v[1], q, r, q, v[2], p, q, r); continue; }
      // Turned so that the first edge is cut, and with two of them the second as well.
      while (!cut[0] || (count === 2 && !cut[1])) { v = [v[1], v[2], v[0]]; cut = [cut[1], cut[2], cut[0]]; }
      const p = half(v[0], v[1]); if (count === 1) next.push(v[0], p, v[2], p, v[1], v[2]); else { const q = half(v[1], v[2]); next.push(p, v[1], q, v[0], p, q, v[0], q, v[2]); }
    }
    if (next.length === o.index.length) break; o.index = next;
  }
  yield* facing(o); o.nail = new Array(o.at.length / 3).fill(0);
  // Skin that lies under the cuff bends as the cuff does, or a bent wrist would come out through the cloth.
  for (const S of ["L", "R"]) {
    const hand = bones.findIndex((c) => c.name === `hand${S}`), arm = bones.findIndex((c) => c.name === `forearm${S}`); if (hand < 0 || arm < 0) continue;
    const at = bones[hand].at[0], side = Math.sign(at), wrist = Math.abs(at);
    // Just past the first joint of the thumb. One body has it a centimetre further up the hand than the other.
    const root = bones.find((c) => c.finger?.thumb && c.finger.link === 0 && c.finger.side === side), held = clamp((root ? Math.abs(root.at[0]) - wrist : 0) + 0.002, 0.034, 0.045);
    for (let i = 0; i < o.at.length / 3; i++) {
      const x = o.at[i * 3] * side, free = soft(wrist + 0.018, wrist + 0.05, x); if (x <= 0 || free >= 1) continue;
      // The root of the thumb begins here, just before the rim. It keeps its two strongest fingers, or half of the ball of the thumb would stand still while the other half turns, and tear a dark step into it.
      // But the joint of the thumb lies some way up the hand, and what is behind a joint swings the other way: by the rim, a thumb that closed on a haft pulled its own ball out of the cuff and left a black slit. So it takes hold bit by bit, all the way to the joint.
      const keep = soft(wrist + 0.024, wrist + held, x), two: [number, number][] = [[0, 0], [0, 0]]; let own = 0;
      for (let a = 0; a < 4; a++) { const b = o.bones[i * 4 + a], v = o.pull[i * 4 + a]; if (b === hand || bones[b].finger) own += v; if (bones[b].finger && v * keep > two[1][1]) { two[1] = [b, v * keep]; if (two[1][1] > two[0][1]) two.reverse(); } }
      // And it draws in there: the cloth is tied close behind the cuff, and skin showed in the groove.
      const tuck = soft(wrist + 0.013, wrist - 0.004, x) * 0.0075; for (let a = 0; a < 3; a++) o.at[i * 3 + a] -= o.out[i * 3 + a] * tuck;
      const [[f0, v0], [f1, v1]] = two, rest = 1 - v0 - v1, turn = lerp(cuffTurn(x, wrist), rest > 1e-3 ? clamp((own - v0 - v1) / rest) : 1, free) * rest;
      [hand, arm, f0, f1].forEach((b, a) => { o.bones[i * 4 + a] = b; }); [turn, rest - turn, v0, v1].forEach((v, a) => { o.pull[i * 4 + a] = v; });
    }
  }
  for (const side of [1, -1] as const) {
    const wrist = bones.find((c) => c.name === (side > 0 ? "handL" : "handR"))!.at, links = side > 0 ? bars.L : bars.R, roots = links.filter((l) => l.link === 0 && l.chain < 4), knuckle = Math.abs(roots[1]?.at[0] ?? 9);
    // Between two knuckles the back of the hand sinks in.
    const dales = roots.slice(1).map((l, i) => [0, 1, 2].map((a) => (l.at[a] + roots[i].at[a]) / 2 + (a === 1 ? 0.005 : 0)) as V3);
    for (let i = 0; i < o.at.length / 3; i++) {
      if (!(i & 127)) yield; if (o.at[i * 3] * side <= 0) continue;
      const p: V3 = [o.at[i * 3], o.at[i * 3 + 1], o.at[i * 3 + 2]], n: V3 = [o.out[i * 3], o.out[i * 3 + 1], o.out[i * 3 + 2]], back = soft(-0.1, 0.55, n[1]);
      let best = 0, bone = 0; for (let a = 0; a < 4; a++) if (o.pull[i * 4 + a] > best) { best = o.pull[i * 4 + a]; bone = o.bones[i * 4 + a]; } const f = bones[bone]?.finger, mine = f ? (f.thumb ? 4 : f.nth) : -1;
      let lift = noise(p[0] * 210, p[1] * 210, p[2] * 210) * 0.00014 + noise(p[0] * 90, p[1] * 90, p[2] * 90) * 0.0003, red = 0, dark = 0, nail = 0, inner = 0; const shut = [0, 0, 0, 0, 0];
      for (const l of links) {
        const d: V3 = [p[0] - l.at[0], p[1] - l.at[1], p[2] - l.at[2]], t = dot(d, l.along); if (dot(d, d) > (l.long + 0.045) ** 2) continue;
        // What a finger takes of the sky of its neighbour. They bend side by side, so this holds for an open hand and for a fist. The back of the hand has fingers beside it and not before it. The thumb does not stay beside anything: where it is, the shadow of the hands themselves tells, and only half of it is laid down here.
        if (l.chain !== mine) { const k = clamp(t, 0, l.long), x = l.mid[0] + l.along[0] * k - d[0], y = l.mid[1] + l.along[1] * k - d[1], z = l.mid[2] + l.along[2] * k - d[2], far = Math.sqrt(x * x + y * y + z * z) || 1; shut[l.chain] = Math.max(shut[l.chain], Math.max(0, (n[0] * x + n[1] * y + n[2] * z) / far + (mine < 0 ? -0.1 : 0.12)) * Math.min(1, (l.thick / far) ** 2) * (mine < 0 && l.chain === 4 ? 0.55 : 1)); }
        const w: V3 = [d[0] - l.along[0] * t - l.mid[0], d[1] - l.along[1] * t - l.mid[1], d[2] - l.along[2] * t - l.mid[2]], off = Math.sqrt(dot(w, w)); if (off > l.thick * 1.9 || t < -0.02 || t > l.long + 0.01 || (mine >= 0 && l.chain !== mine)) continue;
        const near = soft(l.thick * 1.8, l.thick * 1.25, off), face = dot(n, l.up), top = soft(0.05, 0.6, face), under = soft(0.1, 0.6, -face), across = dot(w, l.side), uneven = noise(p[2] * 300, l.at[0] * 90, p[0] * 60) * 0.0008; if (t > 0 && (l.link || l.chain < 4)) inner = Math.max(inner, near * soft(-0.1, 0.9, -face));
        if (l.link > 0) {
          // Over a joint that is always a little bent the skin is tight on the bone: a broad knob, wider at both its sides, and only traces of the creases.
          const bent = t + uneven + across * across * 9, wave = 0.5 + 0.5 * Math.cos((bent * Math.PI * 2) / 0.0036), at = hill(t - 0.001, 0.0058) * near;
          lift += hill(t, 0.0072) * near * (top * 0.0011 + (1 - Math.abs(face)) * 0.0007) - wave * at * top * 0.00042; dark = Math.max(dark, wave * at * top * 0.34); red += at * top * 0.4;
          // Between two joints a finger is slimmer.
          lift -= hill(t - l.long * 0.5, l.long * 0.26) * near * (l.link === 1 ? 0.0006 : 0);
          const line = hill(t + uneven, 0.0013) * near * under; lift -= line * 0.0009; dark = Math.max(dark, line * 0.5);
        } else if (l.chain < 4) { const far = Math.hypot(...d); lift += hill(far, 0.0098) * back * 0.0032; red += hill(far, 0.0115) * back * 0.5; }
        // Between the knuckle and the next joint a finger draws in at its sides, and there one sees through between two of them.
        if (mine === l.chain && l.link < 2 && mine < 4) lift -= hill(t - l.long * 0.55, l.long * 0.3) * near * (1 - Math.abs(face)) * 0.0005;
        if (l.link === 2 && mine === l.chain) {
          red += soft(l.long * 0.35, l.long * 0.9, t) * near * 0.6;
          // The last link runs out to a soft point: round about it loses up to a millimetre, ahead it wins one and a half, and under it lies the pad.
          const ahead = Math.max(0, dot(n, l.along)) ** 2, out = soft(l.long * 0.4, l.long, t) * near; lift += out * (ahead * 0.0016 - (1 - ahead) * (0.0005 + (1 - Math.abs(face)) * 0.0005)) + hill(t - l.long * 0.46, l.long * 0.26) * near * under * 0.0005;
          // The nail: a plate a third of a millimetre thick that lies in a fold of skin on three sides and ends just before the tip.
          const big = l.chain === 4 ? 1.16 : l.chain === 3 ? 0.82 : 0.96, half = 0.0056 * big, end = l.long - 0.0012, begin = end - 0.0118 * big + (across * across * 0.45) / half, edge = Math.min(half - Math.abs(across), t - begin), on = soft(0.12, 0.42, face) * near;
          nail = soft(-0.0003, 0.0008, edge) * soft(end + 0.0009, end - 0.0004, t) * on; const groove = hill(edge + 0.0002, 0.0011) * soft(end + 0.001, end - 0.001, t) * on; lift += nail * 0.00045 - groove * 0.0007; dark = Math.max(dark, groove * 0.5, hill(t - end - 0.0007, 0.0007) * on * 0.45 * soft(half + 0.0004, half - 0.0008, Math.abs(across)));
        }
      }
      for (const m of dales) { const far = Math.hypot(...less(p, m)); lift -= hill(far, 0.0085) * back * 0.0019; shut[0] = Math.max(shut[0], hill(far, 0.008) * back * 0.28); }
      for (const l of roots) {
        // A tendon runs from every knuckle to the wrist and sinks in on the way.
        const way = less(wrist, l.at), long = Math.hypot(...way), u = unit(way), d = less(p, l.at), t = dot(d, u), off = Math.abs(d[2] - u[2] * t); if (t > 0 && t < long) lift += hill(off, 0.0031) * back * soft(0, 0.012, t) * soft(long * 0.85, long * 0.3, t) * 0.0009;
      }
      if (Math.abs(p[0]) < knuckle) { const v = noise(p[0] * 58 + 7, p[2] * 95 + noise(p[0] * 40, 3, p[2] * 40) * 1.4, side), vein = hill(v, 0.12) * back * soft(knuckle, knuckle - 0.02, Math.abs(p[0])); lift += vein * 0.0004; dark = Math.max(dark, vein * 0.08); }
      for (let a = 0; a < 3; a++) o.at[i * 3 + a] += n[a] * lift; o.nail![i] = nail;
      // How much sky it sees: past its neighbours, inside the curl of the hand, and under the hem of the cuff. The ball of the thumb is no inside, and the hem lays a line of shade on it and no more: the file knows already what the hand takes from itself.
      const open = (1 - Math.min(0.9, shut.reduce((s, v) => s + v, 0) * 0.95)) * (1 - inner * 0.42) * lerp(0.42, 1, soft(Math.abs(wrist[0]) + CUFF_END - 0.004, Math.abs(wrist[0]) + CUFF_END + 0.005, Math.abs(p[0]))) * (1 - dark * 0.35), lost = 1 - open;
      // The tone counts twice, so its root is laid on: red skin has lost green and blue, not won red. Light that has been between two fingers has too.
      const r = clamp(red), blotch = noise(p[0] * 70, p[1] * 70, p[2] * 70) * 0.045; o.tone[i * 4] *= Math.sqrt((1 - dark * 0.55) * (1 - Math.abs(blotch) * 0.5)); o.tone[i * 4 + 1] *= Math.sqrt((1 - dark * 0.72) * (1 - r * 0.2 - blotch - 0.045) * (1 - lost * 0.14)); o.tone[i * 4 + 2] *= Math.sqrt((1 - dark * 0.72) * (1 - r * 0.24 - blotch - 0.045) * (1 - lost * 0.2));
      // The old sleeve ended here too, and what it took from the hand is still in the file. The new cuff lays its own shade.
      // Remove the baked cuff shadow all around the rim. Fade back to the
      // sculpted hollows between the tendons further across the hand.
      const beyond = Math.abs(p[0]) - Math.abs(wrist[0]) - CUFF_END;
      const old = soft(0.028, 0.012, beyond) * (1 - 0.5 * back * soft(0.008, 0.023, beyond));
      o.tone[i * 4 + 3] = clamp(lerp(o.tone[i * 4 + 3], Math.max(o.tone[i * 4 + 3], 0.88), old) * Math.sqrt(open));
    }
  }
  yield* facing(o);
  return o;
}

/** What the old sleeve tells: its middle and how wide it is, hand's breadth by hand's breadth. */
function girth(mesh: Mesh, list: readonly number[], side: number, from: number, to: number, step: number): { x: number; y: number; z: number; up: number; deep: number }[] {
  const { position: p } = mesh.attributes, all = [...new Set(list)].filter((i) => p.array[i * p.itemSize] * side > 0), out = [];
  for (let x = from; x <= to; x += step) {
    const near = all.filter((i) => Math.abs(p.array[i * p.itemSize] * side - x) < step); if (near.length < 6) continue;
    const ys = near.map((i) => p.array[i * p.itemSize + 1]), zs = near.map((i) => p.array[i * p.itemSize + 2]), a = Math.min(...ys), b = Math.max(...ys), c = Math.min(...zs), d = Math.max(...zs); out.push({ x, y: (a + b) / 2, z: (c + d) / 2, up: (b - a) / 2, deep: (d - c) / 2 });
  }
  return out;
}

/** One fold of the cloth: a ridge that runs some way round the arm and dies out at both ends. `to` is how far it lies behind the cuff, `a` where its middle is, `lean` how far it climbs for each radian, `under` on which side it casts its hollow. */
interface Fold { to: number; a: number; long: number; lean: number; wide: number; high: number; under: 1 | -1 }
/**
 * A sleeve that is longer than its arm slides down until the cuff holds it. There it lies in close folds, further up in wide ones, and
 * each row meets the next like the scales of a fir cone. The folds of a row begin one behind the other: side by side their ends would
 * meet, and close to a hoop. `grain` is the size of a triangle, for a fold must be wider than that.
 */
function foldsOf(side: 1 | -1, length: number, elbow: number, grain: number): Fold[] {
  const out: Fold[] = []; let to = 0.0175, n = 0;
  while (to < length) {
    const at = (k: number): number => dice(n, k, side + 5), gap = 0.0165 + Math.min(1, to / 0.17) * 0.0165, count = at(1) > 0.62 ? 3 : 2, turn = at(2) * Math.PI * 2, tight = 1 + hill(to - elbow, 0.08) * 0.7;
    for (let k = 0; k < count; k++) { const r = (j: number): number => dice(n * 7 + k, j, side + 11), way = (n + k) % 2 ? 1 : -1; out.push({ to: to + (k / count + (r(1) - 0.5) * 0.55) * gap, a: turn + (k * Math.PI * 2) / count + (r(2) - 0.5) * 0.7, long: (Math.PI / count) * (0.85 + r(3) * 0.45), lean: way * (0.0045 + r(4) * 0.0095), wide: Math.max(gap * (0.3 + r(5) * 0.1), grain * 1.25), high: (0.0052 + r(6) * 0.0046) * tight, under: r(7) < 0.68 ? 1 : -1 }); }
    to += gap; n++;
  }
  return out;
}

function* sleeves(mesh: Mesh, bones: readonly Bone[], list: readonly number[], hand: readonly number[], around: number, rings: number): Generator<void, Points> {
  const o = empty(), { position: p, uv, color } = mesh.attributes, rough = around < 50;
  for (const side of [1, -1] as const) {
    const S = side > 0 ? "L" : "R", bone = (n: string): number => bones.findIndex((b) => b.name === n + S), arm = bones[bone("arm")], elbow = bones[bone("forearm")], wrist = bones[bone("hand")]; if (!arm || !elbow || !wrist) continue;
    const xA = Math.abs(arm.at[0]), xE = Math.abs(elbow.at[0]), xW = Math.abs(wrist.at[0]), cloth = girth(mesh, list, side, xA + 0.05, xW - 0.05, 0.03), skin = girth(mesh, hand, side, xW + 0.012, xW + 0.05, 0.012); if (cloth.length < 4 || !skin.length) continue;
    // Dye and dullness come from one place of the old sleeve, half way down the forearm.
    let best = list[0], far = 9; for (const i of list) { const d = Math.abs(p.array[i * p.itemSize] * side - (xE + xW) / 2) - p.array[i * p.itemSize + 1] * 0.2; if (d < far) { far = d; best = i; } }
    const dye = [read(uv, best, 0), read(uv, best, 1)], tone = [0, 1, 2].map((k) => read(color, best, k));
    // The hand begins at the joint; the cuff lies over it by a finger's breadth.
    const neck = skin[0], rim = xW + CUFF_END, cuff = rim - 0.036, first = xA + 0.05;
    const between = (x: number): { y: number; z: number; up: number; deep: number } => { let k = 0; while (k < cloth.length - 2 && cloth[k + 1].x < x) k++; const a = cloth[k], b = cloth[k + 1], t = clamp((x - a.x) / (b.x - a.x)); return { y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t), up: lerp(a.up, b.up, t), deep: lerp(a.deep, b.deep, t) }; };
    const shape = (x: number): { y: number; z: number; up: number; deep: number } => {
      // Mean of a few places, so that no bin of the old sleeve shows.
      const s = { y: 0, z: 0, up: 0, deep: 0 }; for (let k = -2; k <= 2; k++) { const g = between(x + k * 0.018); s.y += g.y / 5; s.z += g.z / 5; s.up += g.up / 5; s.deep += g.deep / 5; }
      // Toward its rim the cuff closes in on the hand: a wrist that stood free in a wide ring looked like a rod in a pipe.
      const t = soft(cuff - 0.05, cuff + 0.004, x), loose = lerp(0.0045, 0.0034, soft(cuff + 0.016, rim, x)); return { y: lerp(s.y, neck.y, t), z: lerp(s.z, neck.z, t), up: lerp(s.up * 0.93, neck.up + loose, t), deep: lerp(s.deep * 0.93, neck.deep + loose, t) };
    };
    // Rings lie close behind the cuff, where one looks, and far apart up at the shoulder, which nobody sees.
    const length = cuff - first, back = (k: number): number => length * (0.5 * k + 0.5 * k ** 2.4), folds = foldsOf(side, length, cuff - xE, Math.max(back(1 / rings), 0.24 / around));
    /** Two rows of stitches hold the cuff, this far from its ends, one the cuff laps over itself at `LAP`, and a seam runs up the arm at `SEAM`. Angles count from the back of the hand toward the thumb. */
    const HEM = 0.0046, LAP = -1.2, SEAM = 1.95, CREST = 0.0028, turned = (a: number, from: number): number => { const d = (a - from) / (Math.PI * 2); return (d - Math.round(d)) * Math.PI * 2; };
    /** How far the cloth lies out at a place, metres. */
    const lies = (x: number, a: number): number => {
      const c = Math.cos(a), s = Math.sin(a), to = cuff - x, lap = turned(a, LAP), over = lap >= -0.02 && lap < 0.7 ? 1 - lap / 0.7 : 0;
      if (to < 0) {
        const t = -to, edge = Math.min(t, rim - x), row = hill(edge - HEM, 0.0009);
        // Thread draws the cloth together: it puffs up between the rows, and puckers along them.
        return 0.0006 + 0.0019 * Math.sqrt(clamp(edge / 0.0028)) - row * 0.0008 + hill(edge - HEM, 0.004) * Math.sin(a * 23 + noise(c * 3, s * 3, 2) * 3) * 0.00035 + over * 0.0017 + noise(x * 60, c * 2.4 + 9, s * 2.4) * 0.0009;
      }
      let deep = 0;
      for (const f of folds) { const d = to - f.to; if (d > 0.055 || d < -0.055) continue; const w = turned(a, f.a) / f.long; if (w * w >= 1) continue; const u = (d - f.lean * w * f.long - 0.004 * w * w) / f.wide; deep += f.high * (1 - w * w) ** 1.5 * (Math.exp(-u * u) - 0.6 * Math.exp(-(((u - f.under * 1.28) / 0.5) ** 2))); }
      // Set into the cuff in pleats, which run out along the arm, each a little otherwise.
      const set = Math.exp(-to / 0.017), pleat = Math.sin(a * 13 + noise(c * 1.7, s * 1.7, 6) * 5) * (0.6 + 0.4 * noise(c * 4, s * 4, 1)), hangs = Math.exp(-(((to - 0.019) / 0.019) ** 2)), seam = to < length * 0.6 ? hill(turned(a, SEAM) * 0.04, 0.0014) : 0, slit = to < 0.045 ? hill(lap * 0.04, 0.0013) * soft(0.045, 0.036, to) : 0;
      const tied = soft(0.0005, 0.007, to), slack = noise(x * 6, c * 0.8, s * 0.8 + 4), small = noise(x * 75, c * 4.5, s * 4.5) * 0.5 + noise(x * 150 + 3, c * 9, s * 9) * 0.22;
      const out = deep * tied + pleat * set * tied * 0.0026 + hangs * 0.0036 - 0.0036 * tied - (1 - tied) * 0.003 + slack * 0.0024 + small * 0.0008 - seam * 0.0012 - slit * 0.0022;
      // A bracer goes over it. Two folds that meet press each other flat, and the depth is in the hollows.
      return out > CREST ? CREST + CREST * (1 - Math.exp(-(out - CREST) / CREST)) : out;
    };
    const line: { x: number; in: number }[] = []; for (let k = rings; k >= 0; k--) line.push({ x: cuff - back(k / rings), in: 0 });
    // A ring on each row of stitches and one close by on both its sides, so that a thread is a line and not a shade.
    const cuffs = rough ? [0.0016, HEM, 0.0095, 0.018, 0.0265, 0.036 - HEM, 0.0346, 0.036] : [0.0008, 0.0022, HEM - 0.0011, HEM, HEM + 0.0011, 0.0085, 0.0125, 0.018, 0.0235, 0.0275, 0.0349 - HEM, 0.036 - HEM, 0.0371 - HEM, 0.0338, 0.0351, 0.036]; for (const t of cuffs) line.push({ x: cuff + t, in: 0 });
    // Round the rim and back inside, where it gets narrow and dark.
    line.push({ x: rim + 0.0009, in: 0.0012 }, { x: rim, in: 0.0026 }, { x: rim - 0.008, in: 0.0032 }, { x: rim - 0.02, in: 0.0042 }, { x: rim - 0.034, in: 0.016 });
    const zero = o.at.length / 3, armN = bone("arm"), foreN = bone("forearm"), handN = bone("hand"), wide = around + 1, high: number[] = [];
    for (const { x, in: inner } of line) {
      yield; const g = shape(x), bend = soft(xE - 0.055, xE + 0.055, x), give = cuffTurn(x, xW);
      for (let j = 0; j <= around; j++) {
        const a = (j / around) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), out = lies(Math.min(x, rim - 0.0003), a), r = 1 / Math.hypot(c / g.up, s / g.deep) + out - inner;
        high.push(out); o.at.push(x * side, g.y + c * r, g.z + s * r); o.out.push(0, c, s); o.uv.push(dye[0], dye[1]); o.tone.push(...tone, 1);
        o.bones.push(armN, foreN, handN, 0); o.pull.push(1 - bend, bend * (1 - give), bend * give, 0);
      }
    }
    for (let k = 0; k < line.length - 1; k++) for (let j = 0; j < around; j++) { const a = zero + k * wide + j, b = a + 1, c = a + wide, d = c + 1; if (side > 0) o.index.push(a, b, c, b, d, c); else o.index.push(a, c, b, b, c, d); }
    yield* weather(o, zero, line.map(({ x, in: inner }) => ({ x, cuff: x > cuff, hem: Math.min(x - cuff, rim - x), inside: inner > 0.002 })), around, high, HEM, rough);
  }
  yield* facing(o);
  return o;
}
/** Light and wear of a finished sleeve. How much sky a place sees is measured on the cloth itself: eight ways out from it, how high the next folds stand. */
function* weather(o: Points, zero: number, rings: readonly { x: number; cuff: boolean; hem: number; inside: boolean }[], around: number, high: readonly number[], hem: number, rough: boolean): Generator<void> {
  const wide = around + 1, steps = rough ? 2 : 5, at = (k: number, j: number): number => (zero + k * wide + ((j + around) % around)) * 3; yield* facing(o);
  for (const [k, ring] of rings.entries()) {
    yield; for (let j = 0; j <= around; j++) {
      const i = at(k, j), nx = o.out[i], ny = o.out[i + 1], nz = o.out[i + 2], v = zero + k * wide + j; let shut = 0;
      if (!ring.inside) for (let dk = -1; dk < 2; dk++) for (let dj = -1; dj < 2; dj++) if (dk || dj) {
        let up = 0; for (let s = 1; s <= steps; s++) { const row = k + dk * s; if (row < 0 || row >= rings.length || rings[row].inside) break; const q = at(row, j + dj * s), x = o.at[q] - o.at[i], y = o.at[q + 1] - o.at[i + 1], z = o.at[q + 2] - o.at[i + 2], far = Math.sqrt(x * x + y * y + z * z) || 1; if (far > 0.034) break; up = Math.max(up, ((x * nx + y * ny + z * nz) / far) * soft(0.034, 0.012, far)); } shut += (up * up) / 8;
      }
      const open = ring.inside ? 0.16 : clamp(1 - Math.min(0.8, shut * 3.1)), [x, y, z] = [o.at[i], o.at[i + 1], o.at[i + 2]], out = high[k * wide + (j % around)];
      // Dye wears off where cloth rubs, on the backs of the folds and at the rim, and stays dark in their hollows. A thread is lighter than the cloth, with a dark hole at each of its ends.
      const back = clamp(soft(-0.002, 0.006, out) * 0.6 + (ring.cuff ? soft(0.004, 0.0006, ring.hem) * 0.5 : 0) + noise(x * 24, y * 24, z * 24) * 0.25), row = ring.cuff && Math.abs(ring.hem - hem) < 0.0003, thread = row && !rough ? (j % 2 ? 1.16 : 0.6) : row ? 0.84 : 1, worn = (0.86 + back * 0.12 - (1 - open) * 0.26) * thread, warm = 1 - (1 - open) * 0.12;
      const t = v * 4; o.tone[t] = clamp(o.tone[t] * Math.sqrt(clamp(worn, 0, 1.3))); o.tone[t + 1] = clamp(o.tone[t + 1] * Math.sqrt(clamp(worn * warm, 0, 1.3))); o.tone[t + 2] = clamp(o.tone[t + 2] * Math.sqrt(clamp(worn * warm * warm, 0, 1.3))); o.tone[t + 3] = Math.sqrt(open);
    }
  }
}

/** Longest that this may hold up the picture at a time, in milliseconds. */
const TURN = 4;
/** Hands and sleeves for one's own eyes, in the same formats as the body, so that no new pipeline is needed. `light`: a phone. Somebody may be playing meanwhile, so it goes on in small steps. */
export async function ownArms(mesh: Mesh, bones: readonly Bone[], light: boolean): Promise<OwnMesh | null> {
  const steps = making(mesh, bones, light); let from = performance.now(), at = steps.next();
  while (!at.done) { if (performance.now() - from > TURN) { await new Promise((go) => setTimeout(go, 0)); from = performance.now(); } at = steps.next(); }
  return at.value;
}
function* making(mesh: Mesh, bones: readonly Bone[], light: boolean): Generator<void, OwnMesh | null> {
  const { hand, sleeve } = parts(mesh, bones); if (hand.length < 300 || sleeve.length < 300) return null; yield;
  const all = [yield* hands(mesh, bones, hand, light), yield* sleeves(mesh, bones, sleeve, hand, light ? 28 : 84, light ? 40 : 126)], n = all.reduce((s, o) => s + o.at.length / 3, 0); if (!all[1].at.length) return null;
  const at = new Float32Array(n * 3), out = new Int8Array(n * 4), uv = new Uint16Array(n * 2), tone = new Uint8Array(n * 4), bone = new Uint8Array(n * 4), pull = new Uint8Array(n * 4);
  // At rest the right arm has negative X. Keep both hands in one buffer, with a draw range
  // for the hand holding the tool when the other hand is hidden.
  const Index = n > 65535 ? Uint32Array : Uint16Array;
  const index = new Index(all.reduce((count, o) => count + o.index.length, 0));
  let rightCount = 0;
  for (const o of all) for (let j = 0; j < o.index.length; j += 3) if (o.at[o.index[j] * 3] < 0) rightCount += 3;
  let i = 0, right = 0, left = rightCount;
  for (const o of all) {
    const base = i;
    for (let j = 0; j < o.index.length; j += 3) {
      const isRight = o.at[o.index[j] * 3] < 0, start = isRight ? right : left;
      for (let k = 0; k < 3; k++) index[start + k] = o.index[j + k] + base;
      if (isRight) right += 3; else left += 3;
    }
    for (let k = 0; k < o.at.length / 3; k++, i++) {
      if (!(k & 4095)) yield; for (let a = 0; a < 3; a++) { at[i * 3 + a] = o.at[k * 3 + a]; out[i * 4 + a] = Math.round(clamp(o.out[k * 3 + a], -1, 1) * 127); }
      for (let a = 0; a < 2; a++) uv[i * 2 + a] = Math.round(clamp(o.uv[k * 2 + a]) * 65535);
      let left = 255; for (let a = 0; a < 4; a++) { tone[i * 4 + a] = Math.round(clamp(o.tone[k * 4 + a]) * 255); bone[i * 4 + a] = o.bones[k * 4 + a]; const v = Math.min(left, Math.round(o.pull[k * 4 + a] * 255)); pull[i * 4 + a] = v; left -= v; }
      pull[i * 4] += left; if (!pull[i * 4 + 3]) bone[i * 4 + 3] = Math.round((o.nail?.[k] ?? 0) * Math.min(NAIL, bones.length - 1));
    }
  }
  const make = (a: THREE.TypedArray, size: number, normalized: boolean): THREE.BufferAttribute => new THREE.BufferAttribute(a, size, normalized);
  return { index: make(index, 1, false), rightCount, attributes: { position: make(at, 3, false), normal: make(out, 4, true), uv: make(uv, 2, true), color: make(tone, 4, true), bones: make(bone, 4, true), pull: make(pull, 4, true) } };
}
