/**
 * Turns the sculptures of our three dangers into meshes for the looks: node .out/cast.mjs <kind> <work folder>
 * Real: cloth that knows how far each point is from a torn edge, skin and bone, and boxes of air that the shader fills
 * with fire or smoke. Toon: the same bodies, simpler and in few colours. Voxel: cubes wherever the body is.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';
import { DIM, EMBER, HUSH } from '../../../src/actors/dangers/rigs';
import { substanceId, type Substance } from '../../../src/actors/sculpt/model';
import { writeMeshes, type Baked } from '../bake/store';

type V3 = [number, number, number];
interface Part { name: string; position: number[]; index: number[]; cloth: number[] | null }
interface Point { p: V3; n: V3; open: number; cloth: [number, number, number, number] | null }
interface Dress {
  sub: Substance;
  /** Colour at a point, sRGB 0..1, by look. */
  paint(q: Point, soft: boolean): V3;
  glow?(q: Point, look: string): number;
  /** Bones it may hang on. */
  bones: string[];
  real?: false; toon?: boolean;
  /** Triangles at each level of detail, real and toon. */
  tris: { real: [number, number, number]; toon: [number, number, number] };
  /** How ragged a torn edge is, metres, and whether it smoulders. */
  rag?: number; ember?: number;
  /** Solid parts that cubes should be filled with even where thin. */
  thin?: boolean;
}
interface Air { bone: string; at: V3; /** Half width and half height. */ size: [number, number]; kind: 'fire' | 'smoke'; /** Colour of smoke, and how dense. */ tone: V3; dense: number }

const [kind, work] = process.argv.slice(2), parts = JSON.parse(readFileSync(`${work}/${kind}.sculpt.json`, 'utf8')) as Part[];
const hex = (s: string): V3 => { const v = parseInt(s.slice(1), 16); return [(v >> 16) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255]; };
const mix = (a: V3, b: V3, k: number): V3 => { const t = Math.max(0, Math.min(1, k)); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; };
const smooth = (a: number, b: number, x: number): number => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hash = (x: number, y: number, z: number): number => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1440662683); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const noise = (x: number, y: number, z: number): number => {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), s = (t: number) => t * t * (3 - 2 * t), a = s(x - i), b = s(y - j), c = s(z - k), l = (p: number, q: number, t: number) => p + (q - p) * t;
  const row = (dj: number, dk: number) => l(hash(i, j + dj, k + dk), hash(i + 1, j + dj, k + dk), a);
  return l(l(row(0, 0), row(1, 0), b), l(row(0, 1), row(1, 1), b), c);
};
/** In few steps, for the painted look. */
const steps = (k: number, n: number): number => Math.round(k * n) / n;

// --- what each part is ---------------------------------------------------------------------------------------------
const sym = (...names: string[]): string[] => names.flatMap(n => (n.endsWith('*') ? [n.replace('*', 'L'), n.replace('*', 'R')] : [n]));
const cloth = (tones: { top: string; mid: string; low: string; hem: string; lining: string }, from: number, to: number, scale: number): Dress['paint'] => (q, soft) => {
  const c = Object.fromEntries(Object.entries(tones).map(([k, v]) => [k, hex(v)])) as Record<keyof typeof tones, V3>, y = (q.p[1] - to) / (from - to);
  const blot = noise(q.p[0] * 5 / scale, q.p[1] * 2.4 / scale, q.p[2] * 5 / scale), k = y + (blot - 0.5) * 0.24, at = soft ? steps(k, 4) : k;
  let v = mix(mix(c.hem, c.low, smooth(-0.02, 0.2, at)), mix(c.mid, c.top, smooth(0.62, 0.95, at)), smooth(0.2, 0.62, at));
  // Dirt gathers along whatever is torn, and dust on what looks up.
  if (q.cloth) v = mix(v, c.hem, (1 - smooth(0, 0.16 * scale, q.cloth[2])) * 0.75);
  if (!soft) v = mix(v, c.top, Math.max(0, q.n[1]) * 0.3);
  return q.cloth?.[3] ? mix(c.lining, v, 0.2) : v;
};
const flame = (deep: boolean): Dress['paint'] => (q, soft) => {
  const k = (q.p[1] - 0.12) / 0.7 + (noise(q.p[0] * 14, q.p[1] * 9, q.p[2] * 14) - 0.5) * 0.14, h = soft ? k : steps(k, 6);
  return deep ? mix(mix(hex('#ffd75e'), hex('#ff9a1f'), smooth(0.02, 0.32, h)), hex('#e8480f'), smooth(0.34, 0.86, h)) : mix(mix(hex('#fff3b8'), hex('#ffe070'), smooth(0, 0.3, h)), hex('#ffb42e'), smooth(0.3, 0.66, h));
};
const kinds: Record<string, { rig: typeof HUSH; dress: Record<string, Dress>; air: Air[]; cube: number }> = {
  emberwisp: {
    rig: EMBER, cube: 0.0375,
    dress: {
      coal: { sub: 'ember', bones: ['coal'], tris: { real: [6000, 1800, 500], toon: [2600, 900, 300] },
        paint: (q, soft) => { const eye = eyeAt(q.p), k = 1 - q.open; return eye > 0.4 ? mix(hex('#ff9c2a'), hex('#fff0b0'), eye) : soft ? mix(hex('#3a2826'), hex('#ff6a1c'), smooth(0.52, 0.7, k)) : mix(hex('#2a211f'), hex('#170f0e'), k); },
        glow: (q, look) => { const eye = eyeAt(q.p); return eye > 0.4 ? 1 : look === 'real' ? 0 : smooth(0.5, 0.68, 1 - q.open); } },
      ...Object.fromEntries([0, 1, 2, 3].flatMap(i => [
        [`tongue${i}`, { sub: 'ember', bones: [`tongue${i}`], real: false, tris: { real: [0, 0, 0], toon: [900, 360, 120] }, paint: flame(true), glow: () => 0.85 } as Dress],
        [`heart${i}`, { sub: 'ember', bones: [`tongue${i}`], real: false, tris: { real: [0, 0, 0], toon: [500, 220, 80] }, paint: flame(false), glow: () => 1 } as Dress]])),
    },
    air: [{ bone: 'fire', at: [0, 0.5, 0], size: [0.3, 0.46], kind: 'fire', tone: [1, 0.5, 0.1], dense: 1 }],
  },
  hushling: {
    rig: HUSH, cube: 1 / 24,
    dress: {
      shroud: { sub: 'cloth', bones: sym('head', 'body', 'mid', 'low', 'hem', 'arm*', 'fore*'), rag: 0.15, thin: true, tris: { real: [15000, 4200, 1300], toon: [6000, 2200, 800] },
        paint: (q, soft) => (soft ? cloth({ top: '#6f6786', mid: '#584f70', low: '#443c59', hem: '#2b2639', lining: '#1a1724' }, 1.55, 0.2, 1) : cloth({ top: '#76716f', mid: '#555257', low: '#3e3c42', hem: '#201e21', lining: '#141316' }, 1.55, 0.2, 1))(q, soft) },
      inner: { sub: 'cloth', bones: sym('head', 'body', 'mid', 'low', 'arm*', 'fore*'), tris: { real: [700, 300, 120], toon: [500, 220, 100] }, paint: () => hex('#070609') },
      hands: { sub: 'hide', bones: sym('hand*', 'fore*'), tris: { real: [5200, 1300, 260], toon: [2200, 800, 200] },
        paint: (q, soft) => { const k = smooth(0.42, 0.62, q.p[2]); return soft ? mix(hex('#b7aecb'), hex('#4a4260'), steps(k, 3)) : mix(mix(hex('#8c8780'), hex('#6c655f'), noise(q.p[0] * 40, q.p[1] * 40, q.p[2] * 40)), hex('#231f1d'), k); } },
    },
    air: [{ bone: 'smoke', at: [0, 0.3, -0.16], size: [0.6, 0.5], kind: 'smoke', tone: [0.15, 0.147, 0.16], dense: 0.62 }],
  },
  dimming: {
    rig: DIM, cube: 0.075,
    dress: {
      shroud: { sub: 'cloth', bones: sym('neck', 'body', 'mid', 'low', 'hem', 'arm*'), rag: 0.2, ember: 1, thin: true, tris: { real: [18000, 5200, 1700], toon: [7500, 2800, 1000] },
        paint: (q, soft) => (soft ? cloth({ top: '#b3aba2', mid: '#8d8585', low: '#5f5a66', hem: '#242236', lining: '#1b1b30' }, 3.9, 0.35, 2.3) : cloth({ top: '#a39a8c', mid: '#7f776d', low: '#57504a', hem: '#1c1815', lining: '#141212' }, 3.9, 0.35, 2.3))(q, soft) },
      inner: { sub: 'cloth', bones: sym('neck', 'body', 'mid', 'low', 'arm*'), tris: { real: [900, 400, 160], toon: [700, 300, 140] }, paint: () => hex('#060506') },
      arms: { sub: 'hide', bones: sym('arm*', 'elbow*', 'hand*', 'claw*'), tris: { real: [9000, 2600, 700], toon: [4200, 1500, 420] },
        paint: (q, soft) => { const k = smooth(1.05, 0.78, q.p[1]); return soft ? mix(hex('#a39786'), hex('#2c2833'), steps(k, 3)) : mix(mix(hex('#7c7063'), hex('#574c43'), noise(q.p[0] * 13, q.p[1] * 7, q.p[2] * 13)), hex('#14100f'), k); } },
      mask: { sub: 'paper', bones: ['head'], tris: { real: [7000, 2200, 600], toon: [3600, 1300, 380] },
        glow: (q, look) => (look !== 'voxel' && slitAt(q.p, 0.021) > 0.02 ? 0.75 : 0),
        paint: (q, soft) => { const soot = smooth(0.72, 0.3, q.open), low = smooth(3.35, 2.98, q.p[1]), slit = slitAt(q.p, 0.021); if (slit > 0.02 && !cubed) return hex('#d3f0ea'); return soft ? mix(hex('#efe6d3'), hex('#6d6170'), Math.max(steps(soot, 2), low * 0.5)) : mix(mix(hex('#cfc4ae'), hex('#a89a83'), noise(q.p[0] * 9, q.p[1] * 5, q.p[2] * 9)), hex('#1e1815'), Math.max(soot, low * 0.55)); } },
      ...Object.fromEntries(['L', 'R'].map(s => [`feeler${s}`, { sub: 'hide', bones: [`feel${s}`, `tip${s}`], tris: { real: [912, 912, 400], toon: [912, 700, 300] }, paint: (_q, soft) => hex(soft ? '#8b7b6d' : '#4a3d33') } as Dress])),
    },
    air: [
      { bone: 'smoke', at: [0, 0.55, -0.15], size: [1.75, 0.95], kind: 'smoke', tone: [0.13, 0.125, 0.12], dense: 0.62 },
      { bone: 'plume', at: [0, 3.35, -0.75], size: [1.0, 1.25], kind: 'smoke', tone: [0.14, 0.135, 0.13], dense: 0.34 },
    ],
  },
};
/** How deep a point lies in one of the four slits of the mask, 0..1: the same rays as in sculpt.py. `wide` is their half width. */
function slitAt([px, py, pz]: V3, wide: number): number {
  const a = 14 * Math.PI / 180, dy = py - 3.46, dz = pz - 0.65, x = px / 0.92, y = (dy * Math.cos(a) + dz * Math.sin(a)) / 0.92; let best = 0;
  for (const [deg, from, to] of [[-18.5, 0.36, 0.86], [-6, 0.26, 0.98], [6, 0.26, 0.98], [18.5, 0.36, 0.86]]) {
    const r = deg * Math.PI / 180, qy = y + 0.62, along = x * Math.sin(r) + qy * Math.cos(r), off = Math.abs(x * Math.cos(r) - qy * Math.sin(r)), k = (along - from - 0.22) / (to - from - 0.2);
    if (k > 0.04 && k < 0.96) best = Math.max(best, 1 - off / (wide * Math.sin(Math.PI * k) ** 0.6));
  }
  return Math.max(0, best);
}
/** The two hollows of the coal that look out, 0..1. */
function eyeAt([x, y, z]: V3): number { let best = 0; if (z > 0) for (const s of [1, -1]) best = Math.max(best, 1 - Math.hypot((x - (cubed ? 0.056 : 0.036) * s) / (cubed ? 0.022 : 0.026), (y - (cubed ? 0.318 : 0.305) - (cubed ? 0 : 0.25) * (x - 0.036 * s) * s) / (cubed ? 0.022 : 0.0175))); return Math.min(1, best * 2.2); }

/** Cubes are wider than the slits of a mask and the eyes of a coal, so both are drawn larger there. */
let cubed = false;
const plan = kinds[kind], names = plan.rig.bones.map(b => b.name);
await MeshoptSimplifier.ready;

// --- light that reaches each point ----------------------------------------------------------------------------------
/** Cells that something stands in. Rays of a few directions tell how open a place is. */
const all = parts.filter(p => plan.dress[p.name]), span = kind === 'dimming' ? 0.05 : kind === 'hushling' ? 0.022 : 0.0075, filled = new Set<number>(), cell = (x: number, y: number, z: number): number => (Math.floor(x / span) + 512) * 1048576 + (Math.floor(y / span) + 512) * 1024 + Math.floor(z / span) + 512;
const walk = (p: Part, size: number, put: (x: number, y: number, z: number, t: number, a: number, b: number) => void): void => {
  for (let t = 0; t < p.index.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map(k => [0, 1, 2].map(j => p.position[p.index[t + k] * 3 + j])), side = Math.max(Math.hypot(...a.map((v, j) => v - b[j])), Math.hypot(...a.map((v, j) => v - c[j])), Math.hypot(...b.map((v, j) => v - c[j]))), n = Math.max(1, Math.ceil(side / size * 2));
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) { const u = i / n, v = j / n, w = 1 - u - v; put(a[0] * w + b[0] * u + c[0] * v, a[1] * w + b[1] * u + c[1] * v, a[2] * w + b[2] * u + c[2] * v, t, u, v); }
  }
};
for (const p of all) if (!/tongue|heart/.test(p.name)) walk(p, span, (x, y, z) => filled.add(cell(x, y, z)));
const RAYS = Array.from({ length: 40 }, (_, i): V3 => { const y = 1 - (i + 0.5) / 20, r = Math.sqrt(1 - y * y), a = i * 2.39996; return [Math.cos(a) * r, y, Math.sin(a) * r]; });
const openAt = (p: V3, n: V3): number => {
  let free = 0, sum = 0;
  for (const d of RAYS) {
    const k = d[0] * n[0] + d[1] * n[1] + d[2] * n[2]; if (k < 0.08) continue;
    sum += k; let hit = false;
    for (let s = 1.9; s < 22 && !hit; s += 1) hit = filled.has(cell(p[0] + n[0] * span * 0.9 + d[0] * s * span, p[1] + n[1] * span * 0.9 + d[1] * s * span, p[2] + n[2] * span * 0.9 + d[2] * s * span));
    if (!hit) free += k;
  }
  return sum ? free / sum : 1;
};

// --- bones -----------------------------------------------------------------------------------------------------------
/** The bones nearest to a point, with their shares. A bone reaches from its joint to those of its children. */
const segments = names.map((_, i) => { const kids = plan.rig.bones.filter(b => b.parent === i).map(b => b.at); return kids.length ? kids.map(k => [plan.rig.bones[i].at, k] as const) : [[plan.rig.bones[i].at, plan.rig.bones[i].at] as const]; });
const away = (p: V3, a: readonly number[], b: readonly number[]): number => { const d = b.map((v, i) => v - a[i]), l = d[0] ** 2 + d[1] ** 2 + d[2] ** 2, t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / l)) : 0; return Math.hypot(...p.map((v, i) => v - a[i] - d[i] * t)); };
const hold = (p: V3, allowed: string[]): { bone: number[]; share: number[] } => {
  const ids = allowed.map(n => names.indexOf(n)); if (ids.includes(-1)) throw new Error(`${kind}: no bone among ${allowed}`);
  const near = ids.map(i => ({ i, w: 1 / (Math.min(...segments[i].map(([a, b]) => away(p, a, b))) + 0.02 * (kind === 'dimming' ? 2.5 : 1)) ** 5 })).sort((a, b) => b.w - a.w).slice(0, 4), sum = near.reduce((s, q) => s + q.w, 0);
  while (near.length < 4) near.push({ i: near[0].i, w: 0 });
  return { bone: near.map(q => q.i), share: near.map(q => q.w / sum) };
};

// --- meshes ----------------------------------------------------------------------------------------------------------
const normals = (p: ArrayLike<number>, index: ArrayLike<number>): Float32Array => {
  const n = new Float32Array(p.length);
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t] * 3, index[t + 1] * 3, index[t + 2] * 3], u = [0, 1, 2].map(k => p[b + k] - p[a + k]), v = [0, 1, 2].map(k => p[c + k] - p[a + k]), g = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const i of [a, b, c]) for (let k = 0; k < 3; k++) n[i + k] += g[k];
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; for (let k = 0; k < 3; k++) n[i + k] /= l; }
  return n;
};
interface Ready { part: Part; dress: Dress; points: Point[] }
const ready: Ready[] = all.map(part => {
  const n = normals(part.position, part.index), points: Point[] = [];
  for (let i = 0; i < part.position.length / 3; i++) {
    const p = part.position.slice(i * 3, i * 3 + 3) as V3, m = Array.from(n.slice(i * 3, i * 3 + 3)) as V3;
    points.push({ p, n: m, open: /tongue|heart/.test(part.name) ? 1 : openAt(p, m), cloth: part.cloth ? part.cloth.slice(i * 4, i * 4 + 4) as [number, number, number, number] : null });
  }
  return { part, dress: plan.dress[part.name], points };
});

class Sink {
  position: number[] = []; normal: number[] = []; paint: number[] = []; bind: number[] = []; finish: number[] = []; index: number[] = []; weights: number[] = []; uv: number[] = [];
  constructor(readonly look: 'real' | 'toon' | 'voxel') {}
  point(p: V3, n: V3, color: V3, glow: number, open: number, sub: number, on: { bone: number[]; share: number[] }, uv: number[], own = 0): number {
    this.position.push(...p); this.normal.push(...n.map(v => Math.round(v * 32767)), 0); this.paint.push(...color.map(v => Math.round(v * 255)), Math.round(glow * 255));
    if (this.look === 'real') {
      const w = on.share.map(v => Math.round(v * 255)); w[0] += 255 - w.reduce((a, b) => a + b, 0);
      this.bind.push(...on.bone); this.weights.push(...w); this.uv.push(...uv); this.finish.push(sub, Math.round(own * 255), Math.round(open * 255), 0);
    } else {
      const [a, b] = on.share, k = b / Math.max(1e-6, a + b);
      this.bind.push(on.bone[0], on.bone[1], Math.round(k * 255), 0);
      // Full means "no edge near" to the toon look, and to the voxel look "on the leaning grid of a hand".
      this.finish.push(sub, this.look === 'toon' ? 255 : 0, Math.round(open * 255), 0);
    }
    return this.position.length / 3 - 1;
  }
  done(): Baked {
    const b: Baked = { position: Float32Array.from(this.position), normal: Int16Array.from(this.normal), paint: Uint8Array.from(this.paint), bind: Uint8Array.from(this.bind), finish: Uint8Array.from(this.finish), index: Uint32Array.from(this.index) };
    if (this.look === 'real') { b.weights = Uint8Array.from(this.weights); b.uv = Float32Array.from(this.uv); }
    return b;
  }
}
const body = (look: 'real' | 'toon', level: 0 | 1 | 2): Baked => {
  const out = new Sink(look);
  for (const { part, dress, points } of ready) {
    if (look === 'real' && dress.real === false) continue;
    const n = points.length, p = Float32Array.from(part.position), more = new Float32Array(n * 5), sub = substanceId(look === 'toon' && dress.sub !== 'paper' ? 'fur' : dress.sub), wanted = dress.tris[look][level];
    points.forEach((q, i) => { more.set(q.n, i * 5); more[i * 5 + 3] = q.open; more[i * 5 + 4] = q.cloth ? Math.min(1, q.cloth[2] / (dress.rag ?? 0.1)) : 0; });
    let index = Uint32Array.from(part.index);
    for (const far of [0.004, 0.01, 0.02, 0.05, 0.1]) { if (index.length <= wanted * 3.3) break; index = MeshoptSimplifier.simplifyWithAttributes(Uint32Array.from(part.index), p, 3, more, 5, [0.12, 0.12, 0.12, 0.15, 0.15], null as unknown as boolean[], wanted * 3, far, [])[0]; }
    // Normals of the finer mesh keep the folds that the coarser one has lost.
    const seen = new Map<number, number>();
    for (const i of index) {
      let at = seen.get(i);
      if (at === undefined) {
        const q = points[i], on = hold(q.p, dress.bones), own = (dress.rag ?? 0) / 0.25 * (dress.ember ? 1 : 0.5);
        const uv = q.cloth ? [Math.min(1, q.cloth[0] / 16), Math.min(1, q.cloth[1] / 8), Math.min(4, q.cloth[2]), q.cloth[3]] : [-1, -1, 0, 0];
        at = out.point(q.p, q.n, dress.paint(q, look === 'toon'), dress.glow?.(q, look) ?? 0, 0.12 + 0.88 * q.open, sub, on, uv, own); seen.set(i, at);
      }
      out.index.push(at);
    }
  }
  if (kind === 'hushling') drop(out, look === 'real' ? 0.28 : 0.8);
  return out.done();
};
/** The one light a Hushling keeps: a cold drop deep in its hood. */
function drop(out: Sink, glow: number): void {
  const sub = substanceId('crystal'), on = { bone: [names.indexOf('drop'), names.indexOf('drop'), 0, 0], share: [1, 0, 0, 0] }, rows = [[0, 0.058], [0.006, 0.04], [0.0125, 0.02], [0.0175, 0.002], [0.0135, -0.013], [0, -0.019]], n = 9, from = out.position.length / 3;
  rows.forEach(([r, y]) => { for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; out.point([Math.sin(a) * r, 1.49 + y, 0.14 + Math.cos(a) * r], [Math.sin(a) * 0.9, 0.3, Math.cos(a) * 0.9], hex(y > 0.03 ? '#5fa9b4' : '#9fdcdc'), glow, 1, sub, on, [-1, -1, 0, 0]); } });
  for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < n; i++) { const a = from + j * n + i, b = from + j * n + (i + 1) % n; out.index.push(a, a + n, b + n, a, b + n, b); }
}
/** Boxes of air: four corners at one place, spread toward the eye by the shader. */
const air = (): Baked => {
  const out = new Sink('real');
  for (const a of plan.air) {
    const bone = names.indexOf(a.bone), on = { bone: [bone, bone, 0, 0], share: [1, 0, 0, 0] };
    const ids = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => out.point(a.at, [0, 1, 0], a.tone, a.dense, 1, a.kind === 'fire' ? 0 : 1, on, [u, v, a.size[0], a.size[1]]));
    out.index.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
  }
  return out.done();
};
/** A cube wherever the body is, in colours a little apart. Neighbours of one colour on one bone share a face. */
const cubes = (size: number): Baked => {
  const cells = new Map<string, { c: V3; w: number; glow: number; open: number; on: { bone: number[]; share: number[] }; sub: number; x: number; y: number; z: number }>();
  const put = (q: Point, d: Dress, x: number, y: number, z: number): void => {
    const i = Math.floor(x / size), j = Math.floor(y / size), k = Math.floor(z / size), id = `${i},${j},${k}`, old = cells.get(id), black = d === plan.dress.inner;
    if (old && (black || old.w > 60)) return;
    // Four slits of one cube each, or they would run into one bright spot.
    const slit = d === plan.dress.mask && size < 0.09 ? ((i === 1 || i === -2) && y > 3.34 && y < 3.8 ? 1 : (i === 3 || i === -4) && y > 3.46 && y < 3.7 ? 1 : 0) : -1;
    const c = slit === 1 ? hex('#cdeee8') : d.paint(q, true), glow = slit === 1 ? 0.8 : slit === 0 ? 0 : d.glow?.(q, 'voxel') ?? 0;
    if (old && !(old as { black?: boolean }).black && old.glow < 0.5 === glow < 0.5) { old.c = [old.c[0] + c[0], old.c[1] + c[1], old.c[2] + c[2]]; old.w++; old.open += q.open; } else if (!old || glow >= old.glow) cells.set(id, Object.assign({ c, w: 1, glow, open: q.open, on: hold([(i + 0.5) * size, (j + 0.5) * size, (k + 0.5) * size], d.bones), sub: substanceId(d.sub), x: i, y: j, z: k }, { black }));
  };
  // The flames leave the face of the coal free.
  const face = (x: number, y: number, z: number): boolean => kind === 'emberwisp' && z > -0.03 && Math.abs(x) < 0.13 && y > 0.18;
  for (const { part, dress, points } of ready) walk(part, size * 0.8, (x, y, z, t, u, v) => /tongue|heart/.test(part.name) && face(x, y, z) ? undefined : put(points[part.index[t + (u > 0.5 ? 1 : v > 0.5 ? 2 : 0)]], dress, x, y, z));
  if (kind === 'hushling') for (const [y, c] of [[1.47, '#c8f2ea'], [1.47 + size, '#8fcfd0']] as const) { const k = Math.floor(0.16 / size), j = Math.floor(y / size); cells.set(`0,${j},${k}`, { c: hex(c), w: 1, glow: 0.9, open: 1, on: { bone: [names.indexOf('drop'), names.indexOf('drop'), 0, 0], share: [1, 0, 0, 0] }, sub: substanceId('crystal'), x: 0, y: j, z: k }); }
  const out = new Sink('voxel'), FACES: [V3, V3, V3][] = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]]];
  for (const q of cells.values()) {
    const tone = q.c.map(v => Math.round(v / q.w * 18) / 18) as V3, open = 0.3 + 0.7 * Math.min(1, q.open / q.w);
    for (const [n, u, v] of FACES) {
      if (cells.has(`${q.x + n[0]},${q.y + n[1]},${q.z + n[2]}`)) continue;
      const o = [q.x, q.y, q.z].map((c, i) => (c + (n[i] > 0 ? 1 : 0)) * size), ids = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, b]) => out.point([0, 1, 2].map(i => o[i] + (u[i] * a + v[i] * b) * size) as V3, n, tone, q.glow, open, q.sub, q.on, []));
      out.index.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
    }
  }
  return out.done();
};

const real = ([0, 1, 2] as const).map(l => body('real', l)), toon = ([0, 1, 2] as const).map(l => body('toon', l)), gas = air();
cubed = true;
const voxel = [cubes(plan.cube), cubes(plan.cube * 2)];
writeMeshes(`${work}/${kind}.real.bin`, [real[0], gas, real[1], gas, real[2], gas]);
writeMeshes(`${work}/${kind}.toon.bin`, toon);
writeMeshes(`${work}/${kind}.voxel.bin`, voxel);
writeFileSync(`${work}/${kind}.done`, '');
const count = (m: Baked[]): string => m.map(b => b.index.length / 3).join(' ');
console.log(kind, 'real', count(real), 'toon', count(toon), 'voxel', count(voxel));
