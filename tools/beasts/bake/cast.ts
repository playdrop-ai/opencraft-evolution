/**
 * Casts one animal in all looks: `node cast.js <kind> <work folder>`. Writes <kind>.json with the skeleton and the way it moves,
 * <kind>.<look>.bin with its meshes, and raw pictures for the real look. bake.mjs runs one of these per animal and binds the results.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';
import type { BufferGeometry } from 'three';
import { buildModel, dress, prepare, type Insides, type Prepared } from '../playdrop/core/build';
import { add, clamp, cross, dot, len, mul, norm, sub, type V3 } from '../playdrop/core/math';
import { Sheet, type Hold } from '../playdrop/core/sheet';
import type { AnimalSpec, Level } from '../playdrop/core/types';
import { HERD, PELT, PICTURE, type Entry } from './herd';
import { paint } from './paint';
import { writeMeshes, type Baked } from './store';

const [kind, work, blender] = process.argv.slice(2), entry: Entry = HERD[kind];
const colors = entry.spec.coats[entry.coat];
const started = performance.now(), say = (...what: unknown[]): void => console.log(kind.padEnd(8), `${((performance.now() - started) / 1000).toFixed(1)}s`.padStart(7), ...what);

const model = (spec: AnimalSpec, level: Level, share: number, inside?: (i: Insides) => void) => {
  const ready: Prepared = prepare(spec, level);
  return { ready, made: buildModel(spec, ready, { level, colors, seed: 0, share }, inside) };
};
const srgb = (v: number): number => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const byte = (v: number): number => Math.max(0, Math.min(255, Math.round(v * 255)));
/** Flow of the hair, folded into the fourth number of a normal: an octahedron of 181 by 181 directions. */
const foldWay = ([x, y, z]: V3): number => {
  const s = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1; let u = x / s, v = z / s;
  if (y < 0) [u, v] = [(1 - Math.abs(v)) * (u < 0 ? -1 : 1), (1 - Math.abs(u)) * (v < 0 ? -1 : 1)];
  return Math.round((u * 0.5 + 0.5) * 180) * 181 + Math.round((v * 0.5 + 0.5) * 180);
};

/** Vertex by vertex what a baked mesh is made of; `extra` only for the real look. */
export class Cloth {
  readonly position: number[] = []; readonly normal: number[] = []; readonly paint: number[] = []; readonly bones: number[] = []; readonly weights: number[] = [];
  readonly finish: number[] = []; readonly uv: number[] = []; readonly index: number[] = [];
  get count(): number { return this.position.length / 3; }
  add(g: BufferGeometry, o: { substance: number; glow?: number; rough?: number; thin?: (p: V3, n: V3) => number; hair?: (p: V3, n: V3) => number; way?: (bones: Hold) => V3; white?: boolean; uv?: 'own' | 'none' }): number {
    const from = this.count, a = (n: string): ArrayLike<number> => g.getAttribute(n).array, pos = a('position'), nor = a('normal'), col = a('color'), uv = a('uv'), joint = a('skinIndex'), weight = a('skinWeight');
    for (let i = 0; i < pos.length / 3; i++) {
      const p: V3 = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], n: V3 = norm([nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]]), hold: Hold = [0, 1, 2, 3].map(k => [joint[i * 4 + k], weight[i * 4 + k]]);
      const flow = o.way ? foldWay(norm(sub(o.way(hold), mul(n, dot(o.way(hold), n))))) : 0;
      this.position.push(...p); this.normal.push(...n.map(v => Math.round(v * 32767)), flow);
      this.paint.push(...(o.white ? [255, 255, 255] : [0, 1, 2].map(k => byte(srgb(col[i * 3 + k])))), byte(o.glow ?? 0));
      const w = hold.map(h => Math.round(h[1] * 255)); w[0] += 255 - w[0] - w[1] - w[2] - w[3];
      this.bones.push(...hold.map(h => h[0])); this.weights.push(...w);
      this.finish.push(o.substance, byte((o.hair?.(p, n) ?? 0) / 0.05), byte(o.thin?.(p, n) ?? 0), byte(o.rough ?? 0.8));
      this.uv.push(-1, -1, o.uv === 'none' ? 0 : uv[i * 2], o.uv === 'none' ? 0 : uv[i * 2 + 1]);
    }
    for (const i of g.getIndex()!.array) this.index.push(i + from);
    return from;
  }
}
const triangles = (g?: BufferGeometry): number => (g ? g.getIndex()!.count / 3 : 0);

/** Where a tame one wears its collar: a ring round the neck, between two planes. In the real look that is a mark in the paint's fourth number. */
const collar = entry.collar && ((c: Cloth, i: number): boolean => { const { at, way, half } = entry.collar!, d = dot(sub([c.position[i * 3], c.position[i * 3 + 1], c.position[i * 3 + 2]], at), norm(way)); return Math.abs(d) < half && /^(neck|chest|head)/.test(bones0[c.bones[i * 4]]); });
const bones0 = Object.keys(entry.spec.bones);

// --- fine cubes and painted shapes: straight from the pack, two levels each ---
const FUR = 2, EYE = 9;
/** The triangles that look the other way than their corners say: a thin leg or fin that was folded flat. */
const folded = (index: Uint32Array, p: Float32Array, n: Float32Array): number[] => {
  const bad: number[] = [];
  for (let t = 0; t < index.length; t += 3) {
    const at = (a: Float32Array, i: number): V3 => [a[index[t + i] * 3], a[index[t + i] * 3 + 1], a[index[t + i] * 3 + 2]], g = cross(sub(at(p, 1), at(p, 0)), sub(at(p, 2), at(p, 0))), sum = add(add(at(n, 0), at(n, 1)), at(n, 2));
    if (len(g) > 1e-7 && dot(norm(g), norm(sum)) < -0.05) bad.push(t);
  }
  return bad;
};
/** Simplifies; where that folded a thin part flat, the points around are held and it tries again. */
const thrifty = (index: Uint32Array, p: Float32Array, n: Float32Array, more: Float32Array, weights: number[], wanted: number, flags: ('LockBorder' | 'Prune')[] = []): Uint32Array => {
  if (index.length <= wanted * 3) return index;
  const hold = new Uint8Array(p.length / 3), born = folded(index, p, n).length;
  let best = index, least = Infinity;
  // Points may move by this share of the body. More is only allowed when less does not get there.
  for (const far of [0.015, 0.03, 0.06, 0.12]) {
    hold.fill(0); least = Infinity;
    for (let round = 0; round < 6; round++) {
      const made = MeshoptSimplifier.simplifyWithAttributes(index, p, 3, more, weights.length, weights, hold as unknown as boolean[], wanted * 3, far, flags)[0], bad = folded(made, p, n);
      if (made.length <= wanted * 3.75 || round === 0) { if (bad.length < least) { least = bad.length; best = made; } } else break;
      if (bad.length <= made.length / 3 / 2000) break;
      for (const t of bad) {
        const c = [0, 1, 2].map(k => (p[made[t] * 3 + k] + p[made[t + 1] * 3 + k] + p[made[t + 2] * 3 + k]) / 3), reach = Math.max(...[0, 1, 2].map(k => Math.hypot(...[0, 1, 2].map(a => p[made[t + k] * 3 + a] - c[a]))), 0.004) * 1.15;
        for (let v = 0; v < hold.length; v++) if (!hold[v] && Math.hypot(p[v * 3] - c[0], p[v * 3 + 1] - c[1], p[v * 3 + 2] - c[2]) < reach) hold[v] = 1;
      }
    }
    if (best.length <= wanted * 3.75) break;
  }
  if (least > best.length / 3 / 500) say('still folded:', least, 'of', best.length / 3, 'before', born, 'of', index.length / 3);
  return best;
};
/** Fewer triangles for a whole mesh; colours keep their borders. Flat shapes only lose what nobody sees. */
const spare = (m: Baked, wanted: number): Baked => {
  const n = m.position.length / 3, more = new Float32Array(n * 6);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { more[i * 6 + k] = m.normal[i * 4 + k] / 32767; more[i * 6 + 3 + k] = m.paint[i * 4 + k] / 255; }
  if (m.index.length <= wanted * 3) return m;
  const lean = Float32Array.from({ length: n * 3 }, (_, i) => m.normal[Math.floor(i / 3) * 4 + (i % 3)] / 32767);
  const index = thrifty(m.index, m.position, lean, more, [0.15, 0.15, 0.15, 0.6, 0.6, 0.6], wanted);
  return tidy(m, index);
};
/** In rigid looks a corner follows two bones at most, as every other body of the game does. */
const two = (c: Cloth, seam: number): Baked => {
  const n = c.count, bind = new Uint8Array(n * 4), finish = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const w = [0, 1, 2, 3].map(k => [c.bones[i * 4 + k], c.weights[i * 4 + k]]).sort((a, b) => b[1] - a[1]);
    bind.set([w[0][0], w[1][1] ? w[1][0] : w[0][0], Math.round((w[1][1] / (w[0][1] + w[1][1] || 1)) * 255), 0], i * 4);
    finish.set([c.finish[i * 4], seam, 255, collar && collar(c, i) ? 255 : 0], i * 4);
  }
  return { position: Float32Array.from(c.position), normal: Int16Array.from(c.normal.map((v, i) => (i % 4 === 3 ? 0 : v))), paint: Uint8Array.from(c.paint), bind, finish, index: Uint32Array.from(c.index) };
};
const plain = (spec: AnimalSpec, level: Level, share: number): Baked => {
  const { made } = model(spec, level, share), c = new Cloth();
  c.add(made.body, { substance: FUR }); if (made.hard) c.add(made.hard, { substance: FUR }); if (made.shine) c.add(made.shine, { substance: EYE, glow: 0.55 });
  say(['', '', 'voxel', '', 'toon'][level], share, c.index.length / 3, 'triangles');
  return two(c, level === 2 ? 0 : 255);
};
writeMeshes(`${work}/${kind}.voxel.bin`, [plain(entry.spec, 2, 1), plain({ ...entry.spec, voxel: entry.spec.voxel * 2 }, 2, 1)]);
if (process.argv.includes('--voxel-only')) process.exit(0);
await MeshoptSimplifier.ready;
const painted0 = plain(entry.spec, 4, 2), enamel = entry.toon.map(t => spare(painted0, t));
say('toon', enamel.map(m => m.index.length / 3).join(' / '));
writeMeshes(`${work}/${kind}.toon.bin`, enamel);

// --- the real look ---
let kept!: Insides;
const locks = entry.spec.hair?.map(h => ({ ...h, where: (p: V3, n: V3, b: string, c: Record<string, string>) => (entry.locks?.test(b) ? h.where(p, n, b, c) : 0) }));
// A coarse net folds thin legs onto one of their sides, and what is too many is taken away afterwards. Colours come from the picture, so their borders need no points.
const real: AnimalSpec = { ...entry.spec, net: entry.spec.net * 0.55, crisp: 0, hair: locks, coatLength: 0 };
const { made, ready } = model(real, 5, 1, i => { kept = i; });
const { ground, skinEnd } = kept, bones = Object.keys(ready.bones);
say('net', ground.tris.length, 'body', triangles(made.body), 'hard', triangles(made.hard), 'locks', triangles(made.fur));

/** Fewer triangles where the skin is flat; points stay where they are, so nothing else has to be worked out again. */
const slim = (index: Uint32Array, position: Float32Array, normal: Float32Array, wanted: number, weight = 0.2, flags: ('LockBorder' | 'Prune')[] = []): Uint32Array =>
  thrifty(index, position, normal, normal, [weight, weight, weight], wanted, flags);
const points = Float32Array.from(ground.points.flat()), leans = Float32Array.from(ground.normals.flat());
const thin0 = slim(Uint32Array.from(ground.tris.flat()), points, leans, entry.real[0]);
const tris: [number, number, number][] = []; for (let i = 0; i < thin0.length; i += 3) tris.push([thin0[i], thin0[i + 1], thin0[i + 2]]);
const skin = new Sheet();
// One repeat of the close detail is ten centimetres on every animal.
dress(skin, { ...ground, tris }, () => [1, 1, 1], { ...kept.spec, grain: 10, bare: undefined });

// Everything of the body that is not coat: ears, lids, lips, the inside of the mouth, dull hooves.
const pick = (g: BufferGeometry, from: number): BufferGeometry => {
  const c = g.clone(), all = g.getIndex()!; c.setIndex([...(all.array as Uint16Array).subarray(from)]);
  return c;
};
const compact = (g: BufferGeometry): BufferGeometry => {
  const index = g.getIndex()!.array, seen = new Map<number, number>(), out = g.clone(), order: number[] = [], next: number[] = [];
  for (const i of index) { let k = seen.get(i); if (k === undefined) { seen.set(i, (k = order.length)); order.push(i); } next.push(k); }
  for (const name of Object.keys(g.attributes)) { const a = g.getAttribute(name), s = a.itemSize, data = new Float32Array(order.length * s); order.forEach((v, k) => { for (let j = 0; j < s; j++) data[k * s + j] = a.array[v * s + j]; }); const B = a.constructor as new (d: Float32Array, s: number) => typeof a; out.setAttribute(name, new B(data, s) as never); }
  out.setIndex(next);
  return out;
};
/** Ears, toes and hooves come with more triangles than they need. */
const lighter = (g: BufferGeometry, share: number): BufferGeometry => {
  const c = compact(g), a = (n: string): Float32Array => Float32Array.from(c.getAttribute(n).array), index = Uint32Array.from(c.getIndex()!.array);
  c.setIndex([...slim(index, a('position'), a('normal'), Math.round((index.length / 3) * share), 0.3)]);
  return compact(c);
};
const rest = lighter(pick(made.body, skinEnd), 0.34);
const leadOf = (h: Hold): string => bones[h.reduce((a, b) => (b[1] > a[1] ? b : a))[0]];
/** The way the hair lies: every bone has its own, and between two bones it turns from one into the other. */
const wayOf = (h: Hold): V3 => h.reduce<V3>((s, [b, w]) => (w > 0 ? add(s, mul(kept.way(bones[b]), w)) : s), [0, 1e-5, 0]);

const eyes = kept.spec.eyes ?? [];
/** Short round the eyes, none on lips and wet noses. */
const hairAt = (p: V3, bone: string): number => {
  if (entry.pelt !== 'skin' && kept.spec.surface !== 'feathers' && entry.pelt !== 'wool' && kept.spec.bare?.(p, bone)) return 0;
  const near = eyes.reduce((s, e) => Math.min(s, ...[e.at, [-e.at[0], e.at[1], e.at[2]] as V3].map(a => clamp((len(sub(p, a)) - e.r * 1.25) / (e.r * 1.6)))), 1);
  return entry.hair(p, bone) * near;
};
/** Bone by bone the length would jump; so it is asked of every bone that holds a point and mixed. */
const lengthAt = (p: V3, h: Hold): number => h.reduce((s, [b, w]) => s + (w > 0 ? w * hairAt(p, bones[b]) : 0), 0);

const cloth = new Cloth(), pelt = PELT[entry.pelt];
const skinGeo = skin.geometry();
{
  // The hair of a point needs its bones, which `add` knows: so length goes in afterwards.
  cloth.add(skinGeo, { substance: pelt, white: true, way: wayOf, rough: entry.spec.rough ?? 0.85 });
  for (let i = 0; i < skin.count; i++) {
    const p: V3 = [skin.pos[i * 3], skin.pos[i * 3 + 1], skin.pos[i * 3 + 2]], h: Hold = [0, 1, 2, 3].map(k => [skin.joint[i * 4 + k], skin.weight[i * 4 + k]]);
    cloth.finish[i * 4 + 1] = byte(lengthAt(p, h) / 0.05);
  }
}
const restFrom = cloth.add(rest, { substance: pelt, way: wayOf, rough: 0.8, uv: 'none' });
for (let i = restFrom; i < cloth.count; i++) {
  const bone = bones[cloth.bones[i * 4]], ear = /^ear/.test(bone);
  cloth.finish[i * 4 + 1] = ear ? byte(hairAt([cloth.position[i * 3], cloth.position[i * 3 + 1], cloth.position[i * 3 + 2]], bone) * 0.6 / 0.05) : 0;
  // Light shines through ears and combs.
  cloth.finish[i * 4 + 2] = ear || kind === 'chicken' && bone === 'head' || kind === 'fish' ? 200 : 0;
}
const painted = cloth.index.length;

// Blender lays the skin and all dull parts flat.
{
  const file = `${work}/${kind}.flat`, [, , w, h] = entry.tile, seen = new Map<string, number>(), at: number[] = [], index: number[] = [];
  for (let k = 0; k < painted; k++) {
    const i = cloth.index[k], key = [0, 1, 2].map(j => Math.round(cloth.position[i * 3 + j] * 1e5)).join();
    let id = seen.get(key); if (id === undefined) { seen.set(key, (id = at.length / 3)); at.push(cloth.position[i * 3], cloth.position[i * 3 + 1], cloth.position[i * 3 + 2]); }
    index.push(id);
  }
  // Slivers whose corners fell together would be dropped by Blender: give those a corner of their own.
  for (let k = 0; k < index.length; k += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) if (index[k + a] === index[k + b]) { const i = index[k + b]; index[k + b] = at.length / 3; at.push(at[i * 3] + 1e-6, at[i * 3 + 1], at[i * 3 + 2]); }
  writeFileSync(`${file}.json`, JSON.stringify({ position: at, index, aspect: w / h, margin: 2.5 / Math.min(w, h) }));
  execFileSync(blender, ['-b', '-noaudio', '--factory-startup', '-P', `${import.meta.dirname}/unwrap.py`, '--', `${file}.json`, `${file}.uv`], { stdio: ['ignore', 'ignore', 'inherit'] });
  const uv = new Float32Array(readFileSync(`${file}.uv`).buffer.slice(0));
  // A corner that lies in two islands becomes two corners.
  const known = new Map<string, number>();
  for (let k = 0; k < painted; k++) {
    const i = cloth.index[k], u = uv[k * 2], v = uv[k * 2 + 1], key = `${i},${Math.round(u * 8192)},${Math.round(v * 8192)}`;
    let id = known.get(key);
    if (id === undefined) {
      if (cloth.uv[i * 4] < 0) id = i; else {
        id = cloth.count;
        for (const [list, s] of [[cloth.position, 3], [cloth.normal, 4], [cloth.paint, 4], [cloth.bones, 4], [cloth.weights, 4], [cloth.finish, 4], [cloth.uv, 4]] as const) for (let j = 0; j < s; j++) list.push(list[i * s + j]);
      }
      cloth.uv[id * 4] = u; cloth.uv[id * 4 + 1] = v; known.set(key, id);
    }
    cloth.index[k] = id;
  }
  say('laid flat', painted / 3, 'triangles,', cloth.count, 'corners');
}
paint({ kind, work, entry, cloth, painted, skinTriangles: skin.index.length / 3, inside: kept, bones, wayOf, leadOf, eyes, say });

// Glossy parts wear their own paint: hooves, horn, beak, eyes. Under -1 in the picture stands for "no picture here".
if (made.hard) {
  cloth.add(lighter(made.hard, 0.45), { substance: PELT.plain, rough: 0.28, uv: 'none' });
}
if (made.shine) cloth.add(made.shine, { substance: PELT.plain, rough: 0.05, uv: 'none' });
for (let i = 0; i < cloth.count; i++) {
  const name = bones[cloth.bones[i * 4]];
  // Eyeballs are wet; the spider's are hard parts without a bone of their own.
  if (/^ball/.test(name)) cloth.finish[i * 4 + 3] = byte(0.06);
}
if (collar) for (let i = 0; i < cloth.count; i++) if (collar(cloth, i)) cloth.paint[i * 4 + 3] = 255;
const full: Baked = {
  position: Float32Array.from(cloth.position), normal: Int16Array.from(cloth.normal), paint: Uint8Array.from(cloth.paint), bind: Uint8Array.from(cloth.bones), weights: Uint8Array.from(cloth.weights),
  finish: Uint8Array.from(cloth.finish), uv: Float32Array.from(cloth.uv), index: Uint32Array.from(cloth.index),
};
/** The same corners with fewer triangles, and only the corners those still use. */
const lesser = (m: Baked, wanted: number): Baked => {
  const lean = new Float32Array((m.normal.length / 4) * 3); for (let i = 0; i < lean.length / 3; i++) for (let j = 0; j < 3; j++) lean[i * 3 + j] = m.normal[i * 4 + j] / 32767;
  const index = slim(m.index, m.position, lean, wanted, 0.2);
  return tidy(m, index);
};
export function tidy(m: Baked, index: Uint32Array): Baked {
  const seen = new Map<number, number>(), order: number[] = [], next = new Uint32Array(index.length);
  index.forEach((i, k) => { let id = seen.get(i); if (id === undefined) { seen.set(i, (id = order.length)); order.push(i); } next[k] = id; });
  const take = <T extends Float32Array | Int16Array | Uint8Array>(a: T, s: number): T => { const o = new (a.constructor as new (n: number) => T)(order.length * s); order.forEach((v, k) => { for (let j = 0; j < s; j++) o[k * s + j] = a[v * s + j]; }); return o; };
  return { position: take(m.position, 3), normal: take(m.normal, 4), paint: take(m.paint, 4), bind: take(m.bind, 4), finish: take(m.finish, 4), index: next, ...(m.weights ? { weights: take(m.weights, 4) } : {}), ...(m.uv ? { uv: take(m.uv, 4) } : {}) };
}
const levels = [tidy(full, full.index), lesser(full, entry.real[1] + 300), lesser(full, entry.real[2] + 120)];
// The shells grow on the hairy triangles of the first two levels. Locks belong to the body, so that no shell draws them again; far off they are fewer and wider.
const hairy = (m: Baked): Baked => { const keep: number[] = []; for (let k = 0; k < m.index.length; k += 3) if ([0, 1, 2].some(j => m.finish[m.index[k + j] * 4 + 1] > 2)) keep.push(m.index[k], m.index[k + 1], m.index[k + 2]); return tidy(m, Uint32Array.from(keep)); };
const shells = levels.map(hairy);
const locksAt = (share: number): Baked | null => {
  if (!made.fur) return null;
  const c = new Cloth(); c.add(made.fur, { substance: 9, rough: 0.7, way: wayOf });
  // Locks come as strips of six triangles seen from both sides: every one of them has eight points.
  const strips = c.count / 8, keep = Math.max(1, Math.round(1 / share)), index: number[] = [];
  for (let k = 0; k < c.index.length; k += 3) { const strip = Math.floor(c.index[k] / 8); if (strip % keep === 0) index.push(c.index[k], c.index[k + 1], c.index[k + 2]); }
  if (keep > 1) for (let s = 0; s < strips; s += keep) for (let r = 0; r < 4; r++) { const a = (s * 8 + r * 2) * 3, b = a + 3; for (let j = 0; j < 3; j++) { const m = (c.position[a + j] + c.position[b + j]) / 2, d = (c.position[b + j] - c.position[a + j]) / 2 * Math.min(2.2, keep ** 0.7); c.position[a + j] = m - d; c.position[b + j] = m + d; } }
  const m: Baked = { position: Float32Array.from(c.position), normal: Int16Array.from(c.normal), paint: Uint8Array.from(c.paint), bind: Uint8Array.from(c.bones), weights: Uint8Array.from(c.weights), finish: Uint8Array.from(c.finish), uv: Float32Array.from(c.uv), index: Uint32Array.from(index) };
  return tidy(m, m.index);
};
const join = (a: Baked, b: Baked | null): Baked => {
  if (!b) return a;
  const cat = <T extends Float32Array | Int16Array | Uint8Array | Uint32Array>(p: T, q: T): T => { const o = new (p.constructor as new (n: number) => T)(p.length + q.length); o.set(p as never); o.set(q as never, p.length); return o; };
  const shift = a.position.length / 3;
  return { position: cat(a.position, b.position), normal: cat(a.normal, b.normal), paint: cat(a.paint, b.paint), bind: cat(a.bind, b.bind), weights: cat(a.weights!, b.weights!), finish: cat(a.finish, b.finish), uv: cat(a.uv!, b.uv!), index: cat(a.index, b.index.map(i => i + shift)) };
};
const fur = [shells[0], shells[1], tidy(full, new Uint32Array(0))], whole = [join(levels[0], locksAt(entry.mane ?? 1)), join(levels[1], locksAt(0.34 * (entry.mane ?? 1))), join(levels[2], locksAt(0.12 * (entry.mane ?? 1)))];
say('real', whole.map(m => m.index.length / 3).join(' / '), 'hair', fur.map(m => m.index.length / 3).join(' / '));
writeMeshes(`${work}/${kind}.real.bin`, [whole[0], fur[0], whole[1], fur[1], whole[2], fur[2]]);

// The skeleton of the smooth looks. Eyes and lids are bones as well.
const { motion, points: spots, body } = ready, round = (v: number): number => Math.round(v * 1e4) / 1e4;
writeFileSync(`${work}/${kind}.json`, JSON.stringify({
  id: kind, tile: entry.tile.map(v => v / PICTURE), bones: Object.fromEntries(Object.entries(ready.bones).map(([n, [p, a]]) => [n, [p, a.map(round)]])), motion, points: spots, body, voxel: entry.spec.voxel,
  lids: ready.lids.map(l => ({ close: round(l.close), axis: l.axis.map(round) })),
  support: made.support.map(([b, p]) => [b, p.map(round)]),
}));
say('done');
