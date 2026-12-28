/** Wolf spider, grown large: a furry two-part body slung between eight bent legs, two big eyes ahead and six small ones. */
import { add, clouds, mix, mul, noise, shade, step, type RGB, type V3 } from '../playdrop/core/math';
import type { AnimalSpec, Hard, Leg, Mass } from '../playdrop/core/types';

/** Each left leg: root on the breast plate, then knee, heel and foot. First pair reaches ahead, last pair behind. */
const LEGS: { id: string; root: V3; knee: V3; heel: V3; foot: V3; beat: number }[] = [
  { id: 'A', root: [0.125, 0.3, 0.33], knee: [0.36, 0.55, 0.56], heel: [0.52, 0.2, 0.82], foot: [0.58, 0.02, 0.97], beat: 0 },
  { id: 'B', root: [0.15, 0.3, 0.25], knee: [0.47, 0.57, 0.36], heel: [0.74, 0.19, 0.46], foot: [0.86, 0.02, 0.52], beat: 0.5 },
  { id: 'C', root: [0.15, 0.3, 0.16], knee: [0.46, 0.55, 0.08], heel: [0.72, 0.18, -0.02], foot: [0.83, 0.02, -0.07], beat: 0.12 },
  { id: 'D', root: [0.125, 0.3, 0.08], knee: [0.37, 0.6, -0.22], heel: [0.56, 0.21, -0.62], foot: [0.62, 0.02, -0.82], beat: 0.62 }];
const mid = (a: V3, b: V3, t: number): V3 => add(mul(a, 1 - t), mul(b, t));
const flip = (p: V3): V3 => [-p[0], p[1], p[2]];
const name = (id: string, part: string, side: 'L' | 'R'): string => `${part}${id}${side}`;
const bones: AnimalSpec['bones'] = {
  body: [null, [0, 0.33, 0.2]], chest: ['body', [0, 0.33, 0.24]], rear: ['body', [0, 0.35, 0.02]], head: ['chest', [0, 0.35, 0.4]], jaw: ['head', [0, 0.3, 0.46]],
  fangL: ['head', [0.04, 0.32, 0.49]], fangR: ['head', [-0.04, 0.32, 0.49]], palpL: ['head', [0.085, 0.3, 0.43]], palpR: ['head', [-0.085, 0.3, 0.43]],
};
for (const side of ['L', 'R'] as const) for (const l of LEGS) {
  const at = (p: V3): V3 => side === 'L' ? p : flip(p);
  bones[name(l.id, 'hip', side)] = ['chest', at(l.root)]; bones[name(l.id, 'shin', side)] = [name(l.id, 'hip', side), at(l.knee)];
  bones[name(l.id, 'heel', side)] = [name(l.id, 'shin', side), at(l.heel)]; bones[name(l.id, 'foot', side)] = [name(l.id, 'heel', side), at(l.foot)];
}
const legs: Mass[] = LEGS.flatMap(({ id, root, knee, heel, foot }): Mass[] => ([
  // Coxa and femur, thick and a little arched; the patella is a bend of its own; tibia; then the thin metatarsus and tarsus.
  { bone: `hip${id}L`, limb: [root, mid(root, knee, 0.5)], ra: 0.043, rb: 0.052, k: 0.02 },
  { bone: `hip${id}L`, limb: [mid(root, knee, 0.5), knee], ra: 0.052, rb: 0.036, k: 0.02 },
  { bone: `shin${id}L`, ball: knee, r: [0.04, 0.036, 0.04], k: 0.015 },
  { bone: `shin${id}L`, limb: [mid(knee, heel, 0.12), mid(knee, heel, 0.5)], ra: 0.036, rb: 0.041, k: 0.015 },
  { bone: `shin${id}L`, limb: [mid(knee, heel, 0.5), heel], ra: 0.041, rb: 0.026, k: 0.015 },
  { bone: `heel${id}L`, limb: [heel, mid(heel, foot, 0.62)], ra: 0.027, rb: 0.019, k: 0.012 },
  { bone: `heel${id}L`, limb: [mid(heel, foot, 0.62), foot], ra: 0.021, rb: 0.012, k: 0.01 },
] as Mass[]).map(m => ({ ...m, mirror: true })));
const bristles: Hard[] = LEGS.flatMap(({ id, root, knee, heel, foot }, n): Hard[] => {
  const spine = (bone: string, a: V3, b: V3, t: number, side: number, long: number): Hard => {
    const p = mid(a, b, t), out: V3 = [side * (0.5 + 0.2 * n), 0.75, -0.2 * side], tip = add(add(p, mul(out, long)), mul([b[0] - a[0], b[1] - a[1], b[2] - a[2]], long * 1.5));
    return { bone, path: [p, mid(p, tip, 0.5), tip], r: [0.0048, 0.0034, 0.0006], color: '#1a130f', mirror: true, rough: 0.5, sides: 4, only: [5] };
  };
  return [0.3, 0.5, 0.7, 0.88].flatMap((t, i) => [spine(`shin${id}L`, knee, heel, t, i % 2 ? 1 : -0.6, 0.062), spine(`heel${id}L`, heel, foot, t * 0.7, i % 2 ? -0.6 : 1, 0.045)]).concat([spine(`hip${id}L`, root, knee, 0.55, 0.3, 0.055), spine(`hip${id}L`, root, knee, 0.8, -0.4, 0.05)]);
});
const legPlan = (l: typeof LEGS[number], side: 'L' | 'R'): Leg => ({
  id: l.id + side, bones: [name(l.id, 'hip', side), name(l.id, 'shin', side), name(l.id, 'heel', side), name(l.id, 'foot', side)], pole: [side === 'L' ? 0.25 : -0.25, 1, 0],
  // Two sets of four: the first and third of one side step with the second and fourth of the other.
  beat: [(l.beat + (side === 'R' ? 0.5 : 0)) % 1, (l.beat + (side === 'R' ? 0.5 : 0)) % 1] });
/** The pattern of a wolf spider: a pale band down the shield, and a dark leaf with paler chevrons on the abdomen. */
const pattern = (p: V3, crisp: (a: number, b: number, v: number) => number): number => {
  const [x, , z] = p, ax = Math.abs(x);
  if (z > 0.04) return Math.max(crisp(0.04, 0.026, ax - 0.012 * Math.sin(z * 34)), crisp(0.017, 0.007, Math.abs(ax - 0.125 - 0.01 * Math.sin(z * 40))) * 0.8);
  const f = -z + 0.03, tooth = Math.abs(((f * 9 + ax * 2.2) % 1 + 1) % 1 - 0.5);
  return Math.max(crisp(0.03, 0.016, ax - 0.012) * step(0.26, 0.18, f), crisp(0.15, 0.09, tooth) * crisp(0.12, 0.1, ax) * 0.8, crisp(0.13, 0.16, ax) * 0.7);
};
export const spec: AnimalSpec = {
  id: 'spider', label: 'Wolf spider', group: 'Wild animals', tags: ['spider'], places: ['cave'], roles: ['enemy'], about: 'A giant wolf spider.',
  bones,
  flesh: [
    // Shield of the head and breast: high at the eyes, a groove in the middle where the legs meet.
    { bone: 'chest', ball: [0, 0.335, 0.21], r: [0.158, 0.085, 0.19], k: 0.04 },
    { bone: 'head', limb: [[0, 0.355, 0.32], [0, 0.35, 0.42]], ra: 0.105, rb: 0.088, wide: 1.02, k: 0.04 },
    { bone: 'chest', ball: [0, 0.29, 0.2], r: [0.12, 0.045, 0.15], k: 0.03 },
    { bone: 'chest', limb: [[0, 0.445, 0.19], [0, 0.44, 0.14]], ra: 0.015, rb: 0.012, k: 0.03, cut: true },
    { bone: 'body', limb: [[0, 0.34, 0.07], [0, 0.35, 0.0]], ra: 0.036, rb: 0.036, k: 0.02 },
    // Abdomen: a soft egg, widest behind the middle.
    { bone: 'rear', ball: [0, 0.385, -0.2], r: [0.185, 0.165, 0.245], k: 0.03 },
    { bone: 'rear', ball: [0, 0.36, -0.07], r: [0.13, 0.12, 0.13], k: 0.06 },
    { bone: 'rear', limb: [[0.022, 0.335, -0.42], [0.03, 0.33, -0.475]], ra: 0.018, rb: 0.01, mirror: true, k: 0.01 },
    // The two jaws hang in front, thick as thumbs.
    { bone: 'fangL', limb: [[0.042, 0.33, 0.48], [0.046, 0.215, 0.505]], ra: 0.043, rb: 0.03, mirror: true, k: 0.008 },
    { bone: 'palpL', limb: [[0.085, 0.3, 0.43], [0.135, 0.335, 0.56]], ra: 0.022, rb: 0.022, mirror: true, k: 0.015 },
    { bone: 'palpL', limb: [[0.135, 0.335, 0.56], [0.125, 0.2, 0.64]], ra: 0.022, rb: 0.026, mirror: true, k: 0.012 },
    ...legs,
  ],
  hard: [
    { bone: 'fangL', path: [[0.046, 0.21, 0.51], [0.04, 0.165, 0.518], [0.024, 0.135, 0.505]], r: [0.013, 0.01, 0.0012], color: ['#3a1712', '#1c0c0a', '#0c0606'], mirror: true, rough: 0.15, sides: 8 },
    // Eight eyes: two large ones ahead, two on the brow, four in a row under them. Black glass.
    ...([[0.036, 0.4, 0.488, 0.0275], [0.062, 0.438, 0.405, 0.0225], [0.016, 0.352, 0.507, 0.0105], [0.046, 0.352, 0.5, 0.0095]] as const).map(([x, y, z, r]): Hard => ({ bone: 'head', path: [[x, y, z - r * 0.9], [x, y, z - r * 0.35], [x, y, z + r * 0.35], [x * 1.02, y, z + r]], r: [r * 0.7, r, r * 0.92, r * 0.1], color: '#0b0908', mirror: true, rough: 0.05, sides: 12, only: [4, 5] })),
    ...([[0.045, 0.4, 0.51], [0.08, 0.44, 0.42]] as const).map(([x, y, z]): Hard => ({ bone: 'head', path: [[x, y, z], [x, y, z + 0.01]], r: [0.03, 0.03], color: '#c23b20', mirror: true, only: [2] })),
    ...bristles,
  ],
  hair: [
    { where: (_p, n, b) => b === 'rear' ? 0.7 + 0.3 * step(0.2, -0.4, n[1]) : b === 'chest' || b === 'head' ? 0.35 : 0, only: [5], length: 0.05, width: 0.0022, lift: 0.4, thick: 5200, lie: [0, -0.2, -1], color: (p, t, r, c): RGB => shade(mix(c.dark, c.pale, pattern(p, step) * 0.8), 0.7 + 0.5 * t + (r - 0.5) * 0.4) },
    { where: (_p, _n, b) => /^(hip|shin)/.test(b) ? 0.7 : /^(heel|palp|fang)/.test(b) ? 0.5 : 0, only: [5], length: 0.032, width: 0.002, lift: 0.55, thick: 6000, lie: [0, -1, 0], color: (_p, t, r, c): RGB => shade(c.leg, 0.6 + 0.6 * t + (r - 0.5) * 0.4) },
  ],
  coats: { wolf: { dark: '#3d3027', pale: '#9a8468', leg: '#54432f', band: '#2e241c', under: '#75624c' } },
  coat: ({ p, n, bone, c, level, edge, mottle }) => {
    const [x, y, z] = p, real = level === 5, crisp = real ? (a: number, b: number, v: number): number => step(a, b, v) : edge;
    if (/^(body|chest|rear|head|jaw)$/.test(bone)) {
      let k = mix(c.dark, c.pale, pattern(p, crisp) * step(0.05, 0.4, n[1] + 0.15));
      k = mix(k, c.under, crisp(0.0, -0.35, n[1]) * 0.6);
      if (real) k = shade(k, 0.72 + 0.5 * clouds([x, y, z], 38));
      return shade(k, mottle(9, 0.1));
    }
    if (bone.startsWith('fang')) return mix('#4a2c20', c.dark, step(0.3, 0.33, y) * 0.6);
    // Legs ringed darker at every joint.
    const l = LEGS.find(q => bone.slice(-2, -1) === q.id);
    let k = mix(c.leg, c.pale, 0.12);
    if (l) { const q: V3 = [Math.abs(x), y, z], ring = Math.min(...[l.knee, l.heel, mid(l.root, l.knee, 0.45), mid(l.knee, l.heel, 0.55)].map(j => Math.hypot(q[0] - j[0], q[1] - j[1], q[2] - j[2]))); k = mix(k, c.band, crisp(0.075, 0.045, ring) * 0.85); }
    if (real) k = shade(k, 0.75 + 0.45 * noise(x * 40, y * 40, z * 40));
    return shade(k, mottle(9, 0.08));
  },
  net: 0.024, crisp: 1, fine: [{ at: [0, 0.35, 0.42], r: 0.13 }, { at: [0.045, 0.27, 0.49], r: 0.06, times: 2 }, { at: [-0.045, 0.27, 0.49], r: 0.06, times: 2 }, ...LEGS.flatMap(l => [l.foot, flip(l.foot), mid(l.heel, l.foot, 0.5), flip(mid(l.heel, l.foot, 0.5))].map(at => ({ at, r: 0.12, times: 2 as const })))],
  surface: 'fur', grain: 8, rough: 0.75, coatLength: 0, facets: [], blocks: [], pixel: 0.0625,
  voxel: 0.04, stiff: [['chest', 'head', 'jaw', 'body'], ...LEGS.map(l => [`heel${l.id}L`, `foot${l.id}L`])],
  motion: {
    kind: 'walker', chest: 'chest', head: 'head', neck: [], ears: [], tail: [], breath: 2.2,
    legs: LEGS.flatMap(l => [legPlan(l, 'L'), legPlan(l, 'R')]),
    walk: { speed: 1.4, duty: 0.6, stroke: 0.42, lift: 0.09, bob: 0.008, rock: 1.5, flex: 0, dip: 0.0, nod: 0, reach: 0, sway: 2, push: 0, curl: 14 },
    run: { speed: 4.4, duty: 0.46, stroke: 0.62, lift: 0.13, bob: 0.02, rock: 3, flex: 0, dip: 0.02, nod: 0, reach: 0, sway: 3, push: 0, curl: 14 },
    clips: {
      // Rears up with the first legs high, then comes down with both fangs.
      attack: { seconds: 0.75, strike: 0.5, keys: [{ t: 0 }, { t: 0.28, move: [0, 0.06, -0.14], bones: { body: [-24, 0, 0], fang: [-34, 8, 0], palp: [-20, 14, 0], rear: [14, 0, 0] }, feet: { AL: [0.08, 0.5, 0.02, 0], AR: [0.08, 0.5, 0.02, 0], BL: [0.02, 0.2, 0.05, 0], BR: [0.02, 0.2, 0.05, 0] } }, { t: 0.5, way: 'fall', move: [0, -0.05, 0.26], bones: { body: [14, 0, 0], fang: [18, 0, 0], rear: [-8, 0, 0] }, feet: { AL: [0, 0, 0.22, 0], AR: [0, 0, 0.22, 0], BL: [0, 0, 0.16, 0], BR: [0, 0, 0.16, 0] } }, { t: 0.66, move: [0, -0.03, 0.2], bones: { body: [10, 0, 0], fang: [10, 0, 0] }, feet: { AL: [0, 0, 0.2, 0], AR: [0, 0, 0.2, 0], BL: [0, 0, 0.12, 0], BR: [0, 0, 0.12, 0] } }, { t: 1 }] },
      hurt: { seconds: 0.4, keys: [{ t: 0 }, { t: 0.25, way: 'snap', move: [0, -0.1, -0.1], bones: { body: [-8, 6, 0], rear: [16, 0, 0], palp: [-20, 0, 0] } }, { t: 1 }] },
      eat: { seconds: 1.6, loop: 0.2, keys: [{ t: 0 }, { t: 0.2, move: [0, -0.06, 0], bones: { body: [10, 0, 0] } }, { t: 0.4, move: [0, -0.06, 0], bones: { body: [10, 0, 0], fang: [-12, 6, 0], palp: [16, 0, 0] } }, { t: 0.7, move: [0, -0.06, 0], bones: { body: [10, 0, 0], fang: [8, 0, 0], palp: [-8, 0, 0] } }, { t: 1, move: [0, -0.06, 0], bones: { body: [10, 0, 0] } }] },
      rest: { seconds: 1.2, hold: true, keys: [{ t: 0 }, { t: 1, move: [0, -0.18, 0], bones: { rear: [-4, 0, 0] } }] },
      // Over on its back, and all eight legs curl in.
      fall: { seconds: 1.1, hold: true, keys: [{ t: 0 }, { t: 0.3, way: 'snap', move: [0, 0.12, -0.05], loose: 0.6, bones: { body: [-20, 0, 60] } }, { t: 0.62, way: 'fall', move: [0, -0.12, 0], loose: 1, lie: 0.6, bones: { body: [0, 0, 172] }, feet: { A: [-0.2, 0.1, -0.2, 0], B: [-0.34, 0.12, -0.08, 0], C: [-0.32, 0.12, 0.08, 0], D: [-0.24, 0.1, 0.3, 0] } }, { t: 1, move: [0, -0.12, 0], loose: 1, lie: 0.6, bones: { body: [0, 0, 180] }, feet: { A: [-0.42, 0.06, -0.5, 0], B: [-0.66, 0.06, -0.2, 0], C: [-0.62, 0.06, 0.18, 0], D: [-0.44, 0.06, 0.6, 0] } }] },
    },
  },
  points: { mouth: { bone: 'head', at: [0, 0.2, 0.55] }, back: { bone: 'chest', at: [0, 0.42, 0.2] } },
  body: { radius: 0.35, height: 0.62, length: 1.8 },
};
