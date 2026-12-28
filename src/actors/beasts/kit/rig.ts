/** Bones without the 3D engine: poses are plain numbers, legs reach for the ground. Angles in degrees. */
import { clamp, cross, dot, len, lerp, mul, norm, rad, step, sub, type V3 } from './math';
import type { AnimalSpec, FootKey, Key, Leg } from './types';

export type Quat = [number, number, number, number];
const qmul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qinv = (a: Quat): Quat => [-a[0], -a[1], -a[2], a[3]];
export const qrot = (q: Quat, v: V3): V3 => {
  const [x, y, z, w] = q, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
};
/** Yaw (y), then pitch (x), then roll (z). */
const euler = (x: number, y: number, z: number): Quat => {
  const h = rad / 2, cx = Math.cos(x * h), sx = Math.sin(x * h), cy = Math.cos(y * h), sy = Math.sin(y * h), cz = Math.cos(z * h), sz = Math.sin(z * h);
  return qmul([0, sy, 0, cy], qmul([sx, 0, 0, cx], [0, 0, sz, cz]));
};
/** The turn that takes one pair of directions to another. */
const between = (d0: V3, n0: V3, d1: V3, n1: V3): Quat => {
  const s0 = cross(n0, d0), s1 = cross(n1, d1);
  const m = (i: number, j: number): number => d1[i] * d0[j] + n1[i] * n0[j] + s1[i] * s0[j];
  const t = m(0, 0) + m(1, 1) + m(2, 2);
  let q: Quat;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(m(2, 1) - m(1, 2)) / s, (m(0, 2) - m(2, 0)) / s, (m(1, 0) - m(0, 1)) / s, s / 4]; }
  else if (m(0, 0) > m(1, 1) && m(0, 0) > m(2, 2)) { const s = Math.sqrt(1 + m(0, 0) - m(1, 1) - m(2, 2)) * 2; q = [s / 4, (m(0, 1) + m(1, 0)) / s, (m(0, 2) + m(2, 0)) / s, (m(2, 1) - m(1, 2)) / s]; }
  else if (m(1, 1) > m(2, 2)) { const s = Math.sqrt(1 + m(1, 1) - m(0, 0) - m(2, 2)) * 2; q = [(m(0, 1) + m(1, 0)) / s, s / 4, (m(1, 2) + m(2, 1)) / s, (m(0, 2) - m(2, 0)) / s]; }
  else { const s = Math.sqrt(1 + m(2, 2) - m(0, 0) - m(1, 1)) * 2; q = [(m(0, 2) + m(2, 0)) / s, (m(1, 2) + m(2, 1)) / s, s / 4, (m(1, 0) - m(0, 1)) / s]; }
  const l = Math.hypot(...q);
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
};

/** A pose as numbers, so two poses can be mixed. */
export interface Pose { move: V3; turn: V3[]; feet: [number, number, number, number][]; loose: number; lie: number; eyes: number; /** 0..1: runs, and lets a hoof go early rather than dip after it. */ run?: number }
interface Limb { leg: Leg; ids: [number, number, number, number]; pole: V3; hinge: V3; l1: number; l2: number }

export class Rig {
  readonly names: string[]; readonly parent: number[]; readonly rest: V3[]; readonly offset: V3[];
  /** Turns in the parent's frame, and places and turns in the animal's own frame. */
  readonly local: Quat[]; readonly at: V3[]; readonly quat: Quat[];
  readonly limbs: Limb[];
  private readonly core: boolean[];
  private readonly tail: number[]; private readonly limp: number[][]; private readonly neck: number[]; private readonly skull: boolean[];
  /** Points that touch the ground when the animal lies down: bone, place at rest. */
  support: [number, V3][] = [];
  /** Bones a body without legs moves with: the spine and tail behind the head. And the bones of neck and head. */
  readonly waves: number[]; readonly face: boolean[];
  private readonly top: number; private readonly carried: ([number, V3][] | undefined)[] = [];
  private readonly thick = new Map<number, number>(); private readonly ends: boolean[];

  constructor(readonly spec: AnimalSpec) {
    this.names = Object.keys(spec.bones);
    this.parent = this.names.map(n => { const p = spec.bones[n][0]; return p === null ? -1 : this.names.indexOf(p); });
    this.parent.forEach((p, i) => { if (p >= i || (p < 0 && i > 0)) throw new Error('Bone ' + this.names[i] + ' needs a parent listed before it'); });
    this.rest = this.names.map(n => spec.bones[n][1]);
    this.offset = this.rest.map((r, i) => i ? sub(r, this.rest[this.parent[i]]) : r);
    this.local = this.names.map(() => [0, 0, 0, 1]); this.at = this.rest.map(r => [...r]); this.quat = this.names.map(() => [0, 0, 0, 1]);
    this.limbs = spec.motion.legs.map(leg => {
      const ids = leg.bones.map(b => this.bone(b)) as Limb['ids'], [a, b, c] = ids.map(i => this.rest[i]);
      const line = norm(sub(c, a)), pole = norm(sub(leg.pole, mul(line, dot(leg.pole, line))));
      return { leg, ids, pole: leg.pole, hinge: norm(cross(line, pole)), l1: len(sub(b, a)), l2: len(sub(c, b)) };
    });
    const m = spec.motion, find = (list: (string | undefined)[]): number[] => list.filter(n => n !== undefined).map(n => this.bone(n!));
    const middle = new Set([0, ...find([m.chest, m.hips])]);
    this.core = this.names.map((_, i) => middle.has(i));
    this.tail = find(m.tail ?? []); this.neck = find(m.neck ?? []); this.limp = (m.limp ?? []).map(find);
    const head = this.top = m.head ? this.bone(m.head) : -1;
    this.ends = this.names.map((_, i) => { for (let j = i; j >= 0; j = this.parent[j]) if (j === head || this.tail.includes(j) || this.limbs.some(l => j === l.ids[3])) return true; return false; });
    this.face = this.names.map((_, i) => { for (let j = i; j >= 0; j = this.parent[j]) if (j === head || this.neck.includes(j)) return true; return false; });
    this.waves = [...new Set([0, ...find(m.spine ?? []), ...this.tail])].filter(i => !this.face[i]);
    // Ears and a trunk give way: they do not hold a head up.
    const soft = new Set([...find(m.ears ?? []), ...this.limp.flat()]);
    this.skull = this.names.map((_, i) => { for (let j = i; j >= 0; j = this.parent[j]) { if (soft.has(j)) return false; if (j === head) return true; } return false; });
  }
  bone(name: string): number {
    const i = this.names.indexOf(name);
    if (i < 0) throw new Error(this.spec.id + ' has no bone ' + name);
    return i;
  }
  neutral(): Pose {
    return { move: [0, 0, 0], turn: this.names.map(() => [0, 0, 0]), feet: this.limbs.map(() => [0, 0, 0, 0]), loose: 0, lie: 0, eyes: 0 };
  }
  /** Reads one moment of an action. `earL` turns one ear, `ear` turns both; the right side mirrors the left. */
  read(key: Key): Pose {
    const p = this.neutral();
    if (key.move) p.move = [...key.move];
    p.loose = key.loose ?? 0; p.lie = key.lie ?? 0; p.eyes = key.eyes ?? 0;
    for (const [name, v] of Object.entries(key.bones ?? {})) {
      const i = this.names.indexOf(name);
      if (i >= 0) { p.turn[i] = [...v]; continue; }
      // `neck` and `tail` may name a chain: its bones share the turn.
      const chain = name === 'neck' ? this.neck : name === 'tail' ? this.tail : [];
      if (chain.length) { for (const c of chain) p.turn[c] = [v[0] / chain.length, v[1] / chain.length, v[2] / chain.length]; continue; }
      const pair = [name + 'L', name + 'R'].map(n => this.names.indexOf(n));
      if (pair[0] < 0 || pair[1] < 0) throw new Error(this.spec.id + ' has no bone ' + name);
      p.turn[pair[0]] = [...v]; p.turn[pair[1]] = [v[0], -v[1], -v[2]];
    }
    for (const [name, v] of Object.entries(key.feet ?? {})) this.limbs.forEach((l, i) => {
      if (l.leg.id === name) p.feet[i] = foot(v, 1);
      else if (l.leg.id === name + 'L') p.feet[i] = foot(v, 1);
      else if (l.leg.id === name + 'R') p.feet[i] = foot(v, -1);
    });
    return p;
  }

  /** Works out where every bone goes. `floor` gives the ground height under a point in the animal's frame. */
  solve(pose: Pose, floor?: (x: number, z: number) => number): void {
    this.trunkOnly(pose, 0);
    if (pose.lie > 0) {
      // Sink or rise until the lowest part of the body rests on the ground. Held feet are not counted.
      let low = 1e3;
      for (const [i, p] of this.support) if (this.core[i]) {
        const q = qrot(this.quat[i], sub(p, this.rest[i])), y = this.at[i][1] + q[1];
        if (y < low) low = y;
      }
      this.trunkOnly(pose, -low * pose.lie);
    } else if (pose.loose < 0.99) {
      // Never ask a standing leg to reach further than it can: lower the body instead.
      // Changed here from PlayDrop's: a foot that lifts off lets go little by little, or the trunk would jump up at once.
      let drop = 0;
      this.limbs.forEach((l, i) => {
        const f = pose.feet[i], stands = 1 - step(0, this.spec.body.height * 0.16, f[1]);
        if (stands <= 0) return;
        const [hip, ankle] = this.reach(l, f, floor), max = (l.l1 + l.l2) * 0.997, flat = Math.hypot(ankle[0] - hip[0], ankle[2] - hip[2]);
        const over = (hip[1] - ankle[1] - Math.sqrt(Math.max(1e-6, max * max - flat * flat))) * stands;
        if (over > drop) drop = over;
      });
      const least = this.spec.body.height * 0.028; drop = lerp(drop, least * (1 - Math.exp(-drop / least)), pose.run ?? 0);
      if (drop > 0) this.trunkOnly(pose, -drop * (1 - pose.loose));
    }
    this.legs(pose, floor);
    if (pose.lie > 0) {
      // Thick limbs and a big ruff hold the body up as well.
      const under = this.lowest(i => !this.ends[i]) + this.spec.body.height * 0.02;
      if (under < 0) { this.trunkOnly({ ...pose, move: [pose.move[0], this.at[0][1] - this.offset[0][1], pose.move[2]] }, -under * pose.lie); this.legs(pose, floor); }
    }
    if (pose.lie > 0.4 && pose.loose > 0.4) this.headDown(pose.lie * pose.loose);
    if (this.spec.motion.kind !== 'swimmer') { if (pose.lie > 0 || pose.loose > 0) this.limbsUp(); if (pose.lie > 0.5 && pose.loose > 0.5) this.limbsDown(pose.lie * pose.loose); this.headUp(floor); }
    this.tailUp(this.spec.motion.kind === 'swimmer' ? 0 : pose.lie);
  }

  /** Height of the lowest part among the chosen bones. */
  private lowest(use: (i: number) => boolean): number {
    let low = 1e3;
    for (const [i, p] of this.support) if (use(i)) low = Math.min(low, this.at[i][1] + qrot(this.quat[i], sub(p, this.rest[i]))[1]);
    return low;
  }

  /** A fallen animal's head comes to rest on the ground. */
  private headDown(much: number): void {
    if (!this.neck.length) return;
    for (let round = 0; round < 5; round++) for (const n of [...this.neck, this.top]) {
      let low = 1e3, at: V3 = [0, 0, 0];
      for (const [i, p] of this.support) if (this.skull[i]) { const q = qrot(this.quat[i], sub(p, this.rest[i])), y = this.at[i][1] + q[1]; if (y < low) { low = y; at = [this.at[i][0] + q[0], y, this.at[i][2] + q[2]]; } }
      if (low > 1e2) return;
      this.swing(n, at, at[1] - low, much);
    }
  }
  /** Lying or in the air, no thigh, shin or foot goes through the ground. The foot gives way first, then what carries it. */
  private limbsUp(): void {
    for (const l of this.limbs) for (let round = 0; round < 4; round++) {
      if (!this.under(l.ids[0])) break;
      for (let k = 3; k >= 0; k--) { const best = this.under(l.ids[k]); if (best) this.swing(l.ids[k], best, 0, 1, 40); }
    }
  }
  /** A loose leg does not stay in the air: shin and foot of a fallen animal sink until they touch something. */
  private limbsDown(much: number): void {
    for (const l of this.limbs) for (const k of [1, 2, 3]) {
      const low = this.under(l.ids[k], 1e3);
      if (low && low[1] > 0.01) this.swing(l.ids[k], low, 0.005, much, 45);
    }
    this.limbsUp();
  }
  /** The head stops at the ground, however far a clip bends the neck. */
  private headUp(floor?: (x: number, z: number) => number): void {
    if (this.top < 0) return;
    const first = this.under(this.top);
    if (!first) return;
    const ground = floor ? Math.min(0, floor(first[0], first[2])) : 0;
    for (let round = 0; round < 3; round++) for (const n of this.neck) {
      const now = this.under(this.top, ground);
      if (!now) return;
      this.swing(n, now, ground + (now[1] - ground) * (1 - 1 / this.neck.length), 1);
    }
  }
  /** The lowest point of a bone and all it carries, when that lies below the ground. */
  private under(bone: number, ground = 0): V3 | undefined {
    let list = this.carried[bone];
    if (!list) this.carried[bone] = list = this.support.filter(s => bone === this.top ? this.skull[s[0]] : s[0] === bone || this.below(s[0], bone));
    let low = ground - 1e-3, best: [number, V3] | undefined;
    for (const e of list) {
      const i = e[0], q = this.quat[i], r = this.rest[i], x = e[1][0] - r[0], y = e[1][1] - r[1], z = e[1][2] - r[2], a = 2 * (q[1] * z - q[2] * y), b = 2 * (q[2] * x - q[0] * z), c = 2 * (q[0] * y - q[1] * x);
      const h = this.at[i][1] + y + q[3] * b + q[2] * a - q[0] * c;
      if (h < low) { low = h; best = e; }
    }
    if (!best) return undefined;
    const o = qrot(this.quat[best[0]], sub(best[1], this.rest[best[0]])), at = this.at[best[0]];
    return [at[0] + o[0], at[1] + o[1], at[2] + o[2]];
  }
  /** No part of the tail goes through the ground. Lying down it sinks until it rests there, and so does everything in `motion.limp`. */
  private tailUp(lie = 0): void {
    if (lie > 0.02) for (const chain of [this.tail, ...this.limp]) chain.forEach((t, k) => {
      const next = chain[k + 1] ?? -1, end = next >= 0 ? this.at[next] : this.tip(t), thick = this.girth(t, next);
      if (end[1] > thick) this.swing(t, end, thick, lie, 38);
    });
    for (const chain of [this.tail, ...this.limp]) chain.forEach((t, k) => {
      const next = chain[k + 1] ?? -1, end = next >= 0 ? this.at[next] : this.tip(t), thick = this.girth(t, next);
      if (end[1] < thick) this.swing(t, end, thick, 1);
    });
  }
  /** Half the thickness of a tail bone. */
  private girth(i: number, next: number): number {
    let r = this.thick.get(i);
    if (r === undefined) {
      const own = this.support.filter(s => s[0] === i).map(s => sub(s[1], this.rest[i])), way = norm(next >= 0 ? this.offset[next] : own.reduce((a, b) => len(b) > len(a) ? b : a, [0, 0, -1e-3] as V3));
      this.thick.set(i, r = Math.max(0.01 * this.spec.body.height, ...own.map(o => len(sub(o, mul(way, dot(o, way)))) * 0.8)));
    }
    return r;
  }
  private tip(i: number): V3 { let best: V3 = this.at[i], far = 0; for (const [b, p] of this.support) if (b === i) { const o = sub(p, this.rest[i]), l = len(o); if (l > far) { far = l; const q = qrot(this.quat[i], o); best = [this.at[i][0] + q[0], this.at[i][1] + q[1], this.at[i][2] + q[2]]; } } return best; }
  /** Turns one bone so that a point it carries comes to height `y`. */
  private swing(i: number, point: V3, y: number, much: number, most = 180): void {
    const o = this.at[i], v = sub(point, o), l = len(v), flat = Math.hypot(v[0], v[2]);
    if (l < 1e-4 || flat < 1e-4) return;
    const now = Math.asin(clamp(v[1] / l, -1, 1)), want = Math.asin(clamp((y - o[1]) / l, -1, 1)), a = clamp((want - now) * much, -most * rad, most * rad) / 2, axis: V3 = [-v[2] / flat, 0, v[0] / flat], s = Math.sin(a);
    this.quat[i] = qmul([axis[0] * s, 0, axis[2] * s, Math.cos(a)], this.quat[i]);
    this.local[i] = qmul(qinv(this.quat[this.parent[i]]), this.quat[i]);
    for (let j = i + 1; j < this.names.length; j++) if (this.below(j, i)) this.place(j);
  }

  private trunkOnly(pose: Pose, lift: number): void {
    for (let i = 0; i < this.names.length; i++) {
      const p = this.parent[i], t = pose.turn[i];
      this.local[i] = euler(t[0], t[1], t[2]);
      if (p < 0) { this.at[i] = [this.offset[i][0] + pose.move[0], this.offset[i][1] + pose.move[1] + lift, this.offset[i][2] + pose.move[2]]; this.quat[i] = this.local[i]; }
      else this.place(i);
    }
  }
  private place(i: number): void {
    const p = this.parent[i], o = qrot(this.quat[p], this.offset[i]);
    this.at[i] = [this.at[p][0] + o[0], this.at[p][1] + o[1], this.at[p][2] + o[2]];
    this.quat[i] = qmul(this.quat[p], this.local[i]);
  }
  private reach(l: Limb, f: [number, number, number, number], floor?: (x: number, z: number) => number): [V3, V3, V3] {
    const [a, , c, d] = l.ids, home = this.rest[d], tip = f[3] * rad;
    const toe: V3 = [home[0] + f[0], home[1] + f[1], home[2] + f[2]];
    if (floor) toe[1] += floor(toe[0], toe[2]);
    const s = sub(this.rest[c], home), ankle: V3 = [toe[0] + s[0], toe[1] + s[1] * Math.cos(tip) - s[2] * Math.sin(tip), toe[2] + s[1] * Math.sin(tip) + s[2] * Math.cos(tip)];
    return [this.at[a], ankle, toe];
  }
  private legs(pose: Pose, floor?: (x: number, z: number) => number): void {
    this.limbs.forEach((l, i) => {
      const [a, b, c, d] = l.ids, f = pose.feet[i], body = this.quat[0], p = this.parent[a], up = this.quat[p];
      let [hip, ankle] = this.reach(l, f, floor);
      const tip: Quat = euler(f[3], 0, 0);
      let toeTurn = tip;
      if (pose.loose > 0) {
        // The same foot place, but carried by the body.
        const home = this.rest[d], root = this.rest[0], s = sub(this.rest[c], home), r = qrot(tip, s);
        const own: V3 = [home[0] + f[0] + r[0] - root[0], home[1] + f[1] + r[1] - root[1], home[2] + f[2] + r[2] - root[2]];
        const w = qrot(body, own), k = pose.loose;
        // Lying on its side, the legs sink to the ground too.
        const low = this.rest[d][1] * 0.5, y = this.at[0][1] + w[1];
        w[1] += (low + Math.max(0, y - low) * 0.08 - y) * pose.lie * k;
        ankle = [lerp(ankle[0], this.at[0][0] + w[0], k), lerp(ankle[1], this.at[0][1] + w[1], k), lerp(ankle[2], this.at[0][2] + w[2], k)];
        toeTurn = slerp(tip, qmul(body, tip), k);
      }
      hip = this.at[a];
      let line = sub(ankle, hip), dist = len(line);
      const far = (l.l1 + l.l2) * 0.9995, close = Math.abs(l.l1 - l.l2) * 1.02 + 0.001;
      dist = clamp(dist, close, far); line = norm(line);
      let pole = qrot(pose.loose > 0 ? slerp([0, 0, 0, 1], up, Math.max(0.5, pose.loose)) : slerp([0, 0, 0, 1], up, 0.5), l.pole);
      pole = sub(pole, mul(line, dot(pole, line)));
      pole = len(pole) < 1e-4 ? [0, 0, 1] : norm(pole);
      const x = (l.l1 * l.l1 - l.l2 * l.l2 + dist * dist) / (2 * dist), h = Math.sqrt(Math.max(0, l.l1 * l.l1 - x * x));
      const knee: V3 = [hip[0] + line[0] * x + pole[0] * h, hip[1] + line[1] * x + pole[1] * h, hip[2] + line[2] * x + pole[2] * h];
      const foot: V3 = [hip[0] + line[0] * dist, hip[1] + line[1] * dist, hip[2] + line[2] * dist], hinge = norm(cross(line, pole));
      const set = (j: number, q: Quat): void => { this.quat[j] = q; this.local[j] = qmul(qinv(this.quat[this.parent[j]]), q); };
      const thigh = norm(sub(this.rest[b], this.rest[a])), shin = norm(sub(this.rest[c], this.rest[b]));
      const square = (n: V3, dir: V3): V3 => norm(sub(n, mul(dir, dot(n, dir))));
      const d1 = norm(sub(knee, hip)), d2 = norm(sub(foot, knee));
      set(a, between(thigh, square(l.hinge, thigh), d1, square(hinge, d1))); this.at[b] = knee;
      set(b, between(shin, square(l.hinge, shin), d2, square(hinge, d2))); this.at[c] = foot;
      set(c, toeTurn);
      const o = qrot(toeTurn, this.offset[d]);
      this.at[d] = [foot[0] + o[0], foot[1] + o[1], foot[2] + o[2]];
      // Toes flatten on the ground while the heel lifts.
      const t = pose.turn[d], flat = pose.loose > 0 ? 0 : clamp(f[1] < 0.004 ? 1 : 0);
      set(d, qmul(qmul(toeTurn, euler(-f[3] * flat, 0, 0)), euler(t[0], t[1], t[2])));
      for (let j = d + 1; j < this.names.length; j++) if (this.below(j, d)) this.place(j);
    });
  }
  private below(i: number, top: number): boolean { for (let j = this.parent[i]; j >= 0; j = this.parent[j]) if (j === top) return true; return false; }
}
const foot = (v: FootKey, side: number): [number, number, number, number] => [v[0] * side, v[1], v[2], v[3] ?? 0];
const slerp = (a: Quat, b: Quat, t: number): Quat => {
  const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
  const q: Quat = [lerp(a[0], b[0] * s, t), lerp(a[1], b[1] * s, t), lerp(a[2], b[2] * s, t), lerp(a[3], b[3] * s, t)], l = Math.hypot(...q) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
};

export function mixPose(a: Pose, b: Pose, t: number, feet = t): Pose {
  if (t <= 0 && feet <= 0) return a;
  const v = (p: V3, q: V3, u: number): V3 => [lerp(p[0], q[0], u), lerp(p[1], q[1], u), lerp(p[2], q[2], u)];
  return { move: v(a.move, b.move, feet), turn: a.turn.map((p, i) => v(p, b.turn[i], t)),
    feet: a.feet.map((p, i) => [lerp(p[0], b.feet[i][0], feet), lerp(p[1], b.feet[i][1], feet), lerp(p[2], b.feet[i][2], feet), lerp(p[3], b.feet[i][3], feet)]),
    loose: lerp(a.loose, b.loose, feet), lie: lerp(a.lie, b.lie, feet), run: lerp(a.run ?? 0, b.run ?? 0, feet), eyes: Math.max(lerp(a.eyes, b.eyes, t)) };
}
/** Adds small motion, such as breathing, on top of a pose. */
export function addTurn(p: Pose, i: number, x: number, y = 0, z = 0): void { if (i >= 0) { const t = p.turn[i]; t[0] += x; t[1] += y; t[2] += z; } }
