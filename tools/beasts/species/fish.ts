/** A small silver pond fish with rusty fins, for shoals. */
import { mix, noise, shade, step, type V3 } from '../playdrop/core/math';
import type { AnimalSpec, Hard } from '../playdrop/core/types';

const fin = (bone: string, path: Hard['path'], r: number[], face: Hard['face'], mirror = false): Hard => ({ bone, path, r, flat: 0.07, face, color: ['$fin', '$fin', '$rim'], mirror, rough: 0.45, sides: 6 });
/** A fin of thin rays that are as wide as two gaps, so they close into one skin with a soft ripple, and their tips leave a ragged edge. `fork` shortens the middle ones. */
const rays = (level: 4 | 5, bone: string, root: [V3, V3], tips: [V3, V3], face: Hard['face'], fork = 0, mirror = false): Hard[] => {
  const count = level === 5 ? 9 : 5, on = (l: [V3, V3], u: number): V3 => [0, 1, 2].map(i => l[0][i] + (l[1][i] - l[0][i]) * u) as V3, gap = (l: [V3, V3]): number => Math.hypot(...[0, 1, 2].map(i => l[0][i] - l[1][i])) / (count - 1);
  return Array.from({ length: count }, (_, k): Hard => {
    const u = k / (count - 1), a = on(root, u), far = on(tips, u), long = (1 - fork + fork * Math.abs(2 * u - 1) ** 1.4) * (level === 5 ? 0.95 + 0.05 * Math.sin(k * 7.3) : 1), b = a.map((v, i) => v + (far[i] - v) * long) as V3;
    const r0 = gap(root), r1 = gap(tips);
    return { bone, path: [a, b], r: [r0 * 1.1, (r0 + r1) * 0.56, r1 * long], flat: 0.05, face, color: k % 2 ? ['$ray', '$fin', '$rim'] : ['$fin', '$fin', '$rim'], mirror, rough: 0.5, sides: 6, only: [level] };
  });
};
const fins = (level: 4 | 5): Hard[] => [
  ...rays(level, 'tail', [[0, 0.113, -0.136], [0, 0.088, -0.136]], [[0, 0.164, -0.222], [0, 0.036, -0.218]], [1, 0, 0], 0.42),
  ...rays(level, 'body', [[0, 0.143, 0.05], [0, 0.138, -0.008]], [[0, 0.192, 0.018], [0, 0.158, -0.04]], [1, 0, 0]),
  ...rays(level, 'mid', [[0, 0.066, -0.028], [0, 0.076, -0.07]], [[0, 0.03, -0.058], [0, 0.052, -0.094]], [1, 0, 0]),
  ...rays(level, 'finL', [[0.0225, 0.086, 0.078], [0.0225, 0.072, 0.074]], [[0.046, 0.07, 0.026], [0.038, 0.046, 0.04]], [0.75, 0.6, 0.3], 0, true),
  ...rays(level, 'body', [[0.011, 0.061, 0.046], [0.011, 0.062, 0.026]], [[0.022, 0.026, 0.02], [0.016, 0.034, -0.002]], [1, 0.3, 0], 0, true),
];
export const spec: AnimalSpec = {
  id: 'fish', label: 'Pond fish', group: 'Sea animals', tags: ['fish'], places: ['water'], roles: ['prey'], about: 'A small silver fish.',
  bones: {
    body: [null, [0, 0.1, 0.06]], head: ['body', [0, 0.1, 0.09]], jaw: ['head', [0, 0.092, 0.15]], mid: ['body', [0, 0.1, 0.0]], stem: ['mid', [0, 0.1, -0.075]], tail: ['stem', [0, 0.1, -0.14]],
    finL: ['body', [0.022, 0.078, 0.075]], finR: ['body', [-0.022, 0.078, 0.075]],
  },
  flesh: [
    { bone: 'body', ball: [0, 0.1, 0.045], r: [0.028, 0.05, 0.085], k: 0.02 },
    { bone: 'head', ball: [0, 0.1, 0.115], r: [0.024, 0.036, 0.055], k: 0.02 },
    { bone: 'mid', ball: [0, 0.101, -0.02], r: [0.024, 0.043, 0.08], k: 0.02 },
    { bone: 'stem', limb: [[0, 0.1, -0.07], [0, 0.1, -0.145]], ra: 0.025, rb: 0.0135, wide: 0.55, k: 0.02 },
    { bone: 'head', ball: [0.012, 0.098, 0.098], r: [0.016, 0.03, 0.028], mirror: true, k: 0.004 },
  ],
  mouth: { head: 'head', jaw: 'jaw', hinge: [0, 0.092, 0.145], tip: [0, 0.098, 0.172], half: 0.014, gap: 0.0016, inside: '#8a5a50' },
  hard: ([
    fin('tail', [[0, 0.103, -0.138], [0, 0.128, -0.172], [0, 0.153, -0.212]], [0.012, 0.021, 0.008], [1, 0, 0]), fin('tail', [[0, 0.097, -0.138], [0, 0.072, -0.172], [0, 0.047, -0.212]], [0.012, 0.021, 0.008], [1, 0, 0]),
    fin('body', [[0, 0.142, 0.045], [0, 0.17, 0.018], [0, 0.182, -0.018]], [0.026, 0.024, 0.008], [1, 0, 0]), fin('mid', [[0, 0.062, -0.03], [0, 0.044, -0.05], [0, 0.036, -0.072]], [0.02, 0.018, 0.006], [1, 0, 0]),
    fin('finL', [[0.022, 0.078, 0.075], [0.038, 0.066, 0.05], [0.046, 0.056, 0.024]], [0.008, 0.015, 0.006], [0.7, 0.7, 0], true), fin('body', [[0.012, 0.058, 0.04], [0.02, 0.04, 0.02], [0.022, 0.03, 0.0]], [0.008, 0.013, 0.005], [1, 0, 0], true),
  ] as Hard[]).map(h => ({ ...h, r: h.r.map(r => r * 1.25), flat: 0.5, only: [2] } as Hard)).concat(fins(4), fins(5)),
  eyes: [{ bone: 'head', at: [0.022, 0.108, 0.135], r: 0.0075, look: [1, 0.05, 0.2], out: 0.45, iris: '#c9b35a', white: '#a89a6a', lid: '$side', wide: 1.4, big: 0.85, cube: 1.4, mirror: true }],
  coats: { roach: { back: '#4c5a4a', side: '#b9c0b8', belly: '#e9ebe4', fin: '#ad5733', ray: '#9a4a2c', rim: '#cf8f68' } },
  coat: ({ p, n, c, level, edge, mottle }) => {
    const [x, y, z] = p, real = level === 5;
    let k = mix(c.side, c.back, real ? step(0.112, 0.138, y) : edge(0.122, 0.128, y));
    k = mix(k, c.belly, real ? step(0.088, 0.066, y) : edge(0.078, 0.074, y));
    // The edge of the gill cover, and scales in rows.
    k = shade(k, 1 - 0.35 * step(0.004, 0.001, Math.abs(z - 0.082 + (y - 0.1) ** 2 * 9)) * step(0.06, 0.075, y));
    if (real && z < 0.085) {
      // Scales lie like tiles from head to tail: a bright round edge, and its shadow on the next one.
      const row = y * 150, a = z * 118 + (Math.floor(row) % 2) * 0.5 + 0.42 * (1 - (2 * (row - Math.floor(row)) - 1) ** 2), t = a - Math.floor(a);
      k = shade(k, 1 + 0.2 * step(0.3, 0, t) - 0.34 * step(0.66, 1, t));
    }
    void x; void n;
    return shade(k, mottle(60, 0.05) * (real ? 0.9 + 0.2 * noise(x * 90, y * 90, z * 90) : 1));
  },
  net: 0.0085, crisp: 1, fine: [{ at: [0, 0.1, 0.14], r: 0.04 }], surface: 'scales', grain: 30, rough: 0.35, coatLength: 0, facets: [], blocks: [], pixel: 0.0625, voxel: 0.012, toon: { head: 1.12 },
  motion: {
    kind: 'swimmer', legs: [], spine: ['body', 'mid', 'stem', 'tail'], tail: ['tail'], head: 'head', jaw: 'jaw', wings: [{ inner: 'finL', outer: 'finL' }, { inner: 'finR', outer: 'finR' }],
    walk: { speed: 0.5, duty: 1, stroke: 0.3, lift: 0, bob: 0.004, sway: 16, reach: 0, flex: 5 }, run: { speed: 1.8, duty: 1, stroke: 0.42, lift: 0, bob: 0.006, sway: 24, reach: 0, flex: 8 },
    clips: { hurt: { seconds: 0.35, keys: [{ t: 0 }, { t: 0.3, way: 'snap', bones: { body: [0, 18, 0], tail: [0, -40, 0] } }, { t: 1 }] }, fall: { seconds: 1.2, hold: true, keys: [{ t: 0 }, { t: 1, bones: { body: [0, 0, 170] } }] } },
  },
  points: { mouth: { bone: 'head', at: [0, 0.095, 0.172] }, back: { bone: 'body', at: [0, 0.15, 0.04] } },
  body: { radius: 0.05, height: 0.2, length: 0.38 },
};
