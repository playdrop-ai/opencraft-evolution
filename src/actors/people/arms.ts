/**
 * One's own arms, a hand's breadth before the eye. The body that friends see has a sleeve of a few hundred corners; so close it
 * is a hose with a torn end. In the Real look the sleeve is therefore woven anew when the body arrives: a tube of its own as wide as
 * the old one, with folds that are really there, gathered over a cuff that lies round the wrist and turns in. The hand keeps its
 * form, but gets round where it had corners, and what a hand has: knuckles, creases, tendons, blood in the finger tips.
 */
import * as THREE from "three/webgpu";
import type { Bone, Mesh } from "./model";

type V3 = [number, number, number];
export interface OwnMesh { index: THREE.BufferAttribute; rightCount: number; attributes: Record<string, THREE.BufferAttribute> }
interface Points { at: number[]; out: number[]; uv: number[]; tone: number[]; bones: number[]; pull: number[]; index: number[] }

const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x)), soft = (a: number, b: number, x: number): number => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); }, lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
const dot = (a: ArrayLike<number>, b: ArrayLike<number>): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], less = (a: ArrayLike<number>, b: ArrayLike<number>): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], unit = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const hill = (x: number, wide: number): number => Math.exp(-((x / wide) ** 2));
const dice = (x: number, y: number, z: number): number => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** Smooth noise, -1 to 1. */
function noise(x: number, y: number, z: number): number {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), e = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10), u = e(x - i), v = e(y - j), w = e(z - k), row = (b: number, c: number): number => lerp(dice(i, j + b, k + c), dice(i + 1, j + b, k + c), u);
  return lerp(lerp(row(0, 0), row(1, 0), v), lerp(row(0, 1), row(1, 1), v), w) * 2 - 1;
}
/** A fold: round on its back, narrow in its bottom. 0 to 1. */
const fold = (n: number): number => 1 - Math.sqrt(n * n + 0.012);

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
    const g = find(place(list[t]));
    // What is left of the forearm lies in the sleeve. A bent wrist would push its end out through the cloth.
    if (fingers.has(g) && [0, 1, 2].every((k) => Math.abs(p.array[list[t + k] * p.itemSize]) < wrist - 0.012)) continue;
    (fingers.has(g) && low.get(g)! > wrist - 0.12 ? hand : sleeve).push(list[t], list[t + 1], list[t + 2]);
  }
  return { hand, sleeve };
}

/** How much of the turn of the hand the cloth takes over, by the way along the arm. */
const cuffTurn = (x: number, wrist: number): number => soft(wrist - 0.05, wrist + 0.03, x) * 0.62;
const empty = (): Points => ({ at: [], out: [], uv: [], tone: [], bones: [], pull: [], index: [] });
/** Ways out of the surface, from the triangles; corners at one place share theirs. */
function facing(o: Points): void {
  const seen = new Map<string, number>(), id: number[] = [], sum: number[] = [];
  for (let i = 0; i < o.at.length / 3; i++) { const key = [0, 1, 2].map((a) => Math.round(o.at[i * 3 + a] * 20000)).join(); let k = seen.get(key); if (k === undefined) { seen.set(key, (k = seen.size)); sum.push(0, 0, 0); } id.push(k); }
  const at = (i: number): V3 => [o.at[i * 3], o.at[i * 3 + 1], o.at[i * 3 + 2]];
  for (let t = 0; t < o.index.length; t += 3) { const [a, b, c] = [o.index[t], o.index[t + 1], o.index[t + 2]], p = at(a), n = cross(less(at(b), p), less(at(c), p)); for (const v of [a, b, c]) for (let k = 0; k < 3; k++) sum[id[v] * 3 + k] += n[k]; }
  for (let i = 0; i < id.length; i++) { const n = unit([sum[id[i] * 3], sum[id[i] * 3 + 1], sum[id[i] * 3 + 2]]); o.out[i * 3] = n[0]; o.out[i * 3 + 1] = n[1]; o.out[i * 3 + 2] = n[2]; }
}

/** The hand: every triangle becomes four, `times` times over, and new corners go to where the round surface runs. Then the small things. */
function hands(mesh: Mesh, bones: readonly Bone[], list: readonly number[], times: number): Points {
  const { position, normal, uv, color, bones: b, pull } = mesh.attributes, o = empty(), known = new Map<number, number>();
  const from = (i: number): number => { let k = known.get(i); if (k === undefined) { known.set(i, (k = known.size)); for (let a = 0; a < 3; a++) { o.at.push(read(position, i, a)); o.out.push(read(normal, i, a)); } o.uv.push(read(uv, i, 0), read(uv, i, 1)); for (let a = 0; a < 4; a++) { o.tone.push(read(color, i, a)); o.bones.push(b.array[i * 4 + a]); o.pull.push(read(pull, i, a)); } } return k; };
  o.index = list.map(from);
  for (let n = 0; n < times; n++) {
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
    for (let t = 0; t < o.index.length; t += 3) { const [a, c, d] = [o.index[t], o.index[t + 1], o.index[t + 2]], p = half(a, c), q = half(c, d), r = half(d, a); next.push(a, p, r, p, c, q, r, q, d, p, q, r); }
    o.index = next;
  }
  facing(o);
  // Skin that lies under the cuff bends as the cuff does, or a bent wrist would come out through the cloth.
  for (const S of ["L", "R"]) {
    const hand = bones.findIndex((c) => c.name === `hand${S}`), arm = bones.findIndex((c) => c.name === `forearm${S}`); if (hand < 0 || arm < 0) continue;
    const at = bones[hand].at[0], side = Math.sign(at), wrist = Math.abs(at);
    for (let i = 0; i < o.at.length / 3; i++) {
      const x = o.at[i * 3] * side, free = soft(wrist + 0.018, wrist + 0.05, x); if (x <= 0 || free >= 1) continue;
      let own = 0; for (let a = 0; a < 4; a++) if (o.bones[i * 4 + a] === hand || bones[o.bones[i * 4 + a]].finger) own += o.pull[i * 4 + a];
      const turn = lerp(cuffTurn(x, wrist), own, free); [hand, arm, 0, 0].forEach((b, a) => { o.bones[i * 4 + a] = b; }); [turn, 1 - turn, 0, 0].forEach((v, a) => { o.pull[i * 4 + a] = v; });
    }
  }
  // Fingers as chains of joints. On the back of a hand skin lies in creases over every joint; on the inside it folds in one line.
  for (const side of [1, -1] as const) {
    const wrist = bones.find((c) => c.name === (side > 0 ? "handL" : "handR"))!.at, chains = [0, 1, 2, 3, 4].map((n) => bones.filter((c) => c.finger && c.finger.side === side && (n === 4 ? c.finger.thumb : !c.finger.thumb && c.finger.nth === n)).sort((x, y) => x.finger!.link - y.finger!.link)).filter((c) => c.length === 3);
    const links = chains.flatMap((c) => c.map((j, k) => { const tip = k < 2 ? c[k + 1].at : ([0, 1, 2].map((a) => j.at[a] * 1.85 - c[1].at[a] * 0.85) as V3), along = unit(less(tip, j.at)), hinge = unit([...j.finger!.axis]), up = unit(cross(along, hinge)); return { at: j.at, along, up: (up[1] < 0 && !j.finger!.thumb ? up.map((v) => -v) : up) as V3, long: Math.hypot(...less(tip, j.at)), link: k, thumb: j.finger!.thumb }; }));
    for (let i = 0; i < o.at.length / 3; i++) {
      if (o.at[i * 3] * side <= 0) continue;
      const p: V3 = [o.at[i * 3], o.at[i * 3 + 1], o.at[i * 3 + 2]], n: V3 = [o.out[i * 3], o.out[i * 3 + 1], o.out[i * 3 + 2]], back = soft(-0.1, 0.55, n[1]), grain = noise(p[0] * 420, p[1] * 420, p[2] * 420);
      let lift = grain * 0.00012 + noise(p[0] * 130, p[1] * 130, p[2] * 130) * 0.00025, red = 0, dark = 0;
      for (const l of links) {
        const d = less(p, l.at), t = dot(d, l.along), off = Math.hypot(...less(d, l.along.map((v) => v * t) as V3)); if (off > 0.021 || t < -0.03 || t > l.long + 0.02) continue;
        const near = soft(0.02, 0.012, off), top = soft(0.05, 0.6, dot(n, l.up)), under = soft(0.1, 0.6, -dot(n, l.up)), uneven = noise(p[2] * 300, l.at[0] * 90, p[0] * 60) * 0.0009;
        if (l.link > 0) {
          const wave = Math.cos(((t + uneven) * Math.PI * 2) / 0.0031), at = hill(t, 0.0062) * near;
          lift -= (0.5 + 0.5 * wave) * at * top * 0.0007; lift += at * top * 0.0005; dark = Math.max(dark, (0.5 + 0.5 * wave) * at * top * 0.5); red += at * top * 0.35;
          const line = hill(t + uneven, 0.0011) * near * under; lift -= line * 0.0008; dark = Math.max(dark, line * 0.55);
        } else if (!l.thumb) { lift += hill(Math.hypot(...d), 0.0105) * back * 0.0021; red += hill(Math.hypot(...d), 0.012) * back * 0.5; }
        if (l.link === 2) red += soft(l.long * 0.35, l.long * 0.9, t) * near * 0.7;
      }
      for (const c of chains) if (!c[0].finger!.thumb) {
        // A tendon runs from every knuckle to the wrist and sinks in on the way.
        const a = c[0].at, way = less(wrist, a), long = Math.hypot(...way), u = unit(way), d = less(p, a), t = dot(d, u), off = Math.abs(d[2] - u[2] * t); if (t > 0 && t < long) lift += hill(off, 0.0026) * back * soft(0, 0.014, t) * soft(long * 0.9, long * 0.35, t) * 0.0011;
      }
      if (Math.abs(p[0]) < Math.abs(chains[1]?.[0].at[0] ?? 9)) { const v = noise(p[0] * 58 + 7, p[2] * 95 + noise(p[0] * 40, 3, p[2] * 40) * 1.4, side), vein = hill(v, 0.11) * back; lift += vein * 0.0006; dark = Math.max(dark, vein * 0.14); }
      for (let a = 0; a < 3; a++) o.at[i * 3 + a] += n[a] * lift;
      // The tone counts twice, so its root is laid on: red skin has lost green and blue, not won red.
      const r = clamp(red), blotch = noise(p[0] * 70, p[1] * 70, p[2] * 70) * 0.03; o.tone[i * 4] *= Math.sqrt(1 - dark * 0.55); o.tone[i * 4 + 1] *= Math.sqrt((1 - dark * 0.72) * (1 - r * 0.2 - blotch - 0.03)); o.tone[i * 4 + 2] *= Math.sqrt((1 - dark * 0.72) * (1 - r * 0.24 - blotch - 0.03)); o.tone[i * 4 + 3] = clamp(o.tone[i * 4 + 3] * (1 - dark * 0.35));
    }
  }
  facing(o);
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

function sleeves(mesh: Mesh, bones: readonly Bone[], list: readonly number[], hand: readonly number[], around: number, rings: number): Points {
  const o = empty(), { position: p, uv, color } = mesh.attributes;
  for (const side of [1, -1] as const) {
    const S = side > 0 ? "L" : "R", bone = (n: string): number => bones.findIndex((b) => b.name === n + S), arm = bones[bone("arm")], elbow = bones[bone("forearm")], wrist = bones[bone("hand")]; if (!arm || !elbow || !wrist) continue;
    const xA = Math.abs(arm.at[0]), xE = Math.abs(elbow.at[0]), xW = Math.abs(wrist.at[0]), cloth = girth(mesh, list, side, xA + 0.05, xW - 0.05, 0.03), skin = girth(mesh, hand, side, xW + 0.012, xW + 0.05, 0.012); if (cloth.length < 4 || !skin.length) continue;
    // Dye and dullness come from one place of the old sleeve, half way down the forearm.
    let best = list[0], far = 9; for (const i of list) { const d = Math.abs(p.array[i * p.itemSize] * side - (xE + xW) / 2) - p.array[i * p.itemSize + 1] * 0.2; if (d < far) { far = d; best = i; } }
    const dye = [read(uv, best, 0), read(uv, best, 1)], tone = [0, 1, 2].map((k) => read(color, best, k));
    // The hand begins at the joint; the cuff lies over it by a finger's breadth.
    const neck = skin[0], rim = xW + 0.022, cuff = rim - 0.036, first = xA + 0.05;
    const between = (x: number): { y: number; z: number; up: number; deep: number } => { let k = 0; while (k < cloth.length - 2 && cloth[k + 1].x < x) k++; const a = cloth[k], b = cloth[k + 1], t = clamp((x - a.x) / (b.x - a.x)); return { y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t), up: lerp(a.up, b.up, t), deep: lerp(a.deep, b.deep, t) }; };
    const shape = (x: number): { y: number; z: number; up: number; deep: number } => {
      // Mean of a few places, so that no bin of the old sleeve shows.
      const s = { y: 0, z: 0, up: 0, deep: 0 }; for (let k = -2; k <= 2; k++) { const g = between(x + k * 0.018); s.y += g.y / 5; s.z += g.z / 5; s.up += g.up / 5; s.deep += g.deep / 5; }
      const t = soft(cuff - 0.05, cuff + 0.004, x); return { y: lerp(s.y, neck.y, t), z: lerp(s.z, neck.z, t), up: lerp(s.up * 0.93, neck.up + 0.0045, t), deep: lerp(s.deep * 0.93, neck.deep + 0.0045, t) };
    };
    /** How far the cloth lies out at a place, metres, and how much sky it sees. */
    const lies = (x: number, a: number): { out: number; open: number } => {
      const c = Math.cos(a), s = Math.sin(a), to = cuff - x;
      if (to < 0) { const t = x - cuff, edge = Math.min(t, rim - x), seam = hill(edge - 0.0045, 0.0011); return { out: 0.0012 + 0.0016 * Math.sqrt(clamp(edge / 0.003)) - seam * 0.0007 + noise(x * 90, c * 3 + 9, s * 3) * 0.0005, open: (1 - seam * 0.45) * lerp(0.62, 1, soft(0, 0.004, t)) }; }
      // Gathered over the cuff, pressed together in the bend of the elbow, twisted between the two.
      const gather = Math.exp(-to / 0.034), pleat = fold(noise(c * 2.6 + 3, s * 2.6, x * 9)) * gather, bulge = Math.exp(-(((to - 0.017) / 0.02) ** 2));
      const bent = hill(x - xE, 0.07), press = fold(noise(x * 34 + c * 0.9, c * 1.1 + 5, s * 1.1)) * bent, twist = fold(noise(x * 13 + a * 0.55 * side, c * 0.9, s * 0.9 + 11)), slack = noise(x * 6, c * 0.8, s * 0.8 + 4), small = noise(x * 70, c * 4.5, s * 4.5) * 0.5 + noise(x * 150 + 3, c * 9, s * 9) * 0.25;
      const deep = pleat * 0.0062 + press * 0.0085 + twist * 0.0052 * (1 - gather * 0.7); return { out: deep - 0.006 + bulge * 0.0045 + slack * 0.0028 + small * 0.0006 * (1 + bent), open: clamp(0.42 + (pleat * 0.6 + press * 0.62 + twist * 0.55 + (1 - Math.max(gather, bent)) * 0.12), 0, 1) * soft(0, 0.005, to + 0.0015) };
    };
    const line: { x: number; in: number }[] = []; for (let k = 0; k <= rings; k++) line.push({ x: lerp(first, cuff, 1 - (1 - k / rings) ** 1.25), in: 0 });
    for (let k = 1; k <= 14; k++) line.push({ x: lerp(cuff, rim, k / 14), in: 0 });
    // Round the rim and back inside, where it gets narrow and dark.
    line.push({ x: rim + 0.0009, in: 0.0012 }, { x: rim, in: 0.0026 }, { x: rim - 0.008, in: 0.0032 }, { x: rim - 0.02, in: 0.0042 }, { x: rim - 0.034, in: 0.016 });
    const zero = o.at.length / 3, armN = bone("arm"), foreN = bone("forearm"), handN = bone("hand");
    for (const { x, in: inner } of line) {
      const g = shape(x), bend = soft(xE - 0.055, xE + 0.055, x), give = cuffTurn(x, xW);
      for (let j = 0; j <= around; j++) {
        const a = (j / around) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), l = lies(Math.min(x, rim - 0.0003), a), flat = Math.hypot(c / g.up, s / g.deep), r = 1 / flat + l.out - inner;
        o.at.push(x * side, g.y + c * r, g.z + s * r); o.out.push(0, c, s); o.uv.push(dye[0], dye[1]); const sky = inner > 0.002 ? 0.16 : l.open, worn = 1 - 0.05 * noise(x * 11, c * 2, s * 2 + 8);
        o.tone.push(tone[0] * worn, tone[1] * worn, tone[2] * worn, Math.sqrt(clamp(sky)));
        o.bones.push(armN, foreN, handN, 0); o.pull.push(1 - bend, bend * (1 - give), bend * give, 0);
      }
    }
    for (let k = 0; k < line.length - 1; k++) for (let j = 0; j < around; j++) { const a = zero + k * (around + 1) + j, b = a + 1, c = a + around + 1, d = c + 1; if (side > 0) o.index.push(a, b, c, b, d, c); else o.index.push(a, c, b, b, c, d); }
  }
  facing(o);
  return o;
}

/** Hands and sleeves for one's own eyes, in the same formats as the body, so that no new pipeline is needed. `light`: a phone. */
export function ownArms(mesh: Mesh, bones: readonly Bone[], light: boolean): OwnMesh | null {
  const { hand, sleeve } = parts(mesh, bones); if (hand.length < 300 || sleeve.length < 300) return null;
  const all = [hands(mesh, bones, hand, light ? 1 : 2), sleeves(mesh, bones, sleeve, hand, light ? 28 : 72, light ? 40 : 150)], n = all.reduce((s, o) => s + o.at.length / 3, 0); if (!all[1].at.length) return null;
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
      for (let a = 0; a < 3; a++) { at[i * 3 + a] = o.at[k * 3 + a]; out[i * 4 + a] = Math.round(clamp(o.out[k * 3 + a], -1, 1) * 127); }
      for (let a = 0; a < 2; a++) uv[i * 2 + a] = Math.round(clamp(o.uv[k * 2 + a]) * 65535);
      let left = 255; for (let a = 0; a < 4; a++) { tone[i * 4 + a] = Math.round(clamp(o.tone[k * 4 + a]) * 255); bone[i * 4 + a] = o.bones[k * 4 + a]; const v = Math.min(left, Math.round(o.pull[k * 4 + a] * 255)); pull[i * 4 + a] = v; left -= v; }
      pull[i * 4] += left;
    }
  }
  const make = (a: THREE.TypedArray, size: number, normalized: boolean): THREE.BufferAttribute => new THREE.BufferAttribute(a, size, normalized);
  return { index: make(index, 1, false), rightCount, attributes: { position: make(at, 3, false), normal: make(out, 4, true), uv: make(uv, 2, true), color: make(tone, 4, true), bones: make(bone, 4, true), pull: make(pull, 4, true) } };
}
