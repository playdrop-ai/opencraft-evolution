/** Hen: a russet layer with a red comb, upright tail and yellow legs. Walks with a nodding head; the wings beat when it drops. */
import { clouds, mix, noise, rgb, shade, step, type RGB, type V3 } from '../playdrop/core/math';
import type { AnimalSpec, Hard, Mass } from '../playdrop/core/types';

const both = (list: Mass[]): Mass[] => list.map(m => ({ ...m, mirror: true }));
const G = 0.062, FOOT = 0.012;
/** Three toes ahead and one behind, each a thin jointed bar with a claw. */
const toes: Hard[] = ([[0, 0.085, 0.0], [0.034, 0.07, 0], [-0.03, 0.068, 0], [-0.004, -0.045, 0]] as const).flatMap(([x, z]): Hard[] => {
  const a: V3 = [G, 0.016, 0.02], b: V3 = [G + x * 0.55, 0.0135, 0.02 + z * 0.55], c: V3 = [G + x, 0.0075, 0.02 + z];
  return [{ bone: 'toesL', path: [a, b, c], r: [0.0085, 0.0075, 0.0055], color: '$leg', mirror: true, rough: 0.55, sides: 6, only: [4, 5] },
    { bone: 'toesL', path: [c, [G + x * 1.12, 0.007, 0.02 + z * 1.13], [G + x * 1.2, 0.001, 0.02 + z * 1.24]], r: [0.0045, 0.003, 0.0006], color: '#4d3b26', mirror: true, rough: 0.4, sides: 5, only: [5] }];
});
/** Tail: two fans of blades that stand up over the back. */
const tail: Hard[] = [0, 1, 2, 3, 4, 5].flatMap((i): Hard[] => {
  const f = i / 5, x = 0.008 + f * 0.036, up = 0.19 - f * 0.1, back = 0.075 + f * 0.075;
  return [{ bone: 'tail', path: [[x * 0.5, 0.375, -0.13], [x, 0.375 + up * 0.55, -0.15 - back * 0.5], [x * 1.25, 0.375 + up * 0.95, -0.155 - back], [x * 1.3, 0.37 + up * 0.98, -0.165 - back * 1.25]], r: [0.016, 0.028, 0.03, 0.006], flat: 0.12, face: [1, 0.12, 0.15], color: ['$tail', '$dark', '$dark'], mirror: true, rough: 0.6, sides: 6, only: [4, 5] }];
});
/** Flight feathers of the folded wing: long blades that lie over each other and end in a row. */
const quills: Hard[] = [0, 1, 2, 3, 4, 5].map((i): Hard => {
  const f = i / 5;
  return { bone: 'wingL', path: [[0.11 - f * 0.003, 0.345 - f * 0.036, 0.03 - f * 0.01], [0.123 - f * 0.002, 0.34 - f * 0.04, -0.06], [0.096 - f * 0.002, 0.338 - f * 0.036, -0.155 + f * 0.035]], r: [0.02, 0.023, 0.006], flat: 0.13, face: [1, 0.12, -0.1], color: ['$wing', '$wing', '$dark'], mirror: true, rough: 0.7, sides: 6, only: [4, 5] };
});

export const spec: AnimalSpec = {
  id: 'chicken', label: 'Hen', group: 'Farm animals', tags: ['hen', 'farm'], places: ['forest'], roles: ['prey'], about: 'A russet hen.',
  bones: {
    body: [null, [0, 0.29, 0]], tail: ['body', [0, 0.35, -0.12]], neck: ['body', [0, 0.36, 0.09]], nape: ['neck', [0, 0.44, 0.13]], head: ['nape', [0, 0.52, 0.135]], jaw: ['head', [0, 0.522, 0.165]],
    wingL: ['body', [0.085, 0.36, 0.06]], wingR: ['body', [-0.085, 0.36, 0.06]],
    thighL: ['body', [0.055, 0.25, 0.0]], shinL: ['thighL', [0.066, 0.185, 0.045]], shankL: ['shinL', [0.063, 0.115, -0.01]], toesL: ['shankL', [G, FOOT, 0.018]],
    thighR: ['body', [-0.055, 0.25, 0.0]], shinR: ['thighR', [-0.066, 0.185, 0.045]], shankR: ['shinR', [-0.063, 0.115, -0.01]], toesR: ['shankR', [-G, FOOT, 0.018]],
  },
  flesh: [
    // A boat: deep breast ahead, back that sags to the saddle and climbs into the tail.
    { bone: 'body', limb: [[0, 0.285, 0.06], [0, 0.31, -0.08]], ra: 0.112, rb: 0.095, wide: 0.92, k: 0.04 },
    { bone: 'body', ball: [0, 0.285, 0.085], r: [0.092, 0.1, 0.082], k: 0.04 },
    { bone: 'body', ball: [0, 0.235, 0.0], r: [0.08, 0.07, 0.1], k: 0.04 },
    { bone: 'body', limb: [[0, 0.33, -0.08], [0, 0.375, -0.155]], ra: 0.075, rb: 0.04, wide: 0.85, k: 0.04 },
    { bone: 'body', ball: [0, 0.27, -0.12], r: [0.062, 0.055, 0.06], k: 0.04 },
    { bone: 'neck', limb: [[0, 0.345, 0.09], [0, 0.43, 0.13]], ra: 0.075, rb: 0.047, k: 0.04 },
    { bone: 'nape', limb: [[0, 0.43, 0.13], [0, 0.51, 0.138]], ra: 0.045, rb: 0.032, k: 0.03 },
    { bone: 'head', ball: [0, 0.535, 0.146], r: [0.029, 0.03, 0.036], k: 0.014 },
    { bone: 'head', ball: [0.0155, 0.527, 0.157], r: [0.015, 0.018, 0.018], mirror: true, k: 0.01 },
    ...both([
      { bone: 'wingL', limb: [[0.093, 0.35, 0.055], [0.1, 0.31, -0.06]], ra: 0.05, rb: 0.038, wide: 0.42, k: 0.012 },
      { bone: 'wingL', limb: [[0.099, 0.31, 0.03], [0.1, 0.29, -0.07]], ra: 0.038, rb: 0.024, wide: 0.45, k: 0.012 },
      { bone: 'thighL', limb: [[0.056, 0.25, 0.0], [0.066, 0.19, 0.03]], ra: 0.054, rb: 0.032, k: 0.03 },
      { bone: 'shinL', limb: [[0.066, 0.19, 0.03], [0.0635, 0.125, -0.005]], ra: 0.03, rb: 0.0125, k: 0.015 },
    ]),
    { bone: 'shankL', limb: [[0.063, 0.118, -0.009], [0.062, 0.02, 0.016]], ra: 0.0098, rb: 0.0088, mirror: true, k: 0.006, only: [5] },
    // Drawn looks need a leg that a cube or a line can hold.
    { bone: 'shankL', limb: [[0.063, 0.14, -0.012], [0.062, 0.012, 0.014]], ra: 0.0155, rb: 0.0145, mirror: true, k: 0.006, only: [2, 4] },
    { bone: 'toesL', ball: [G, 0.015, 0.02], r: [0.012, 0.01, 0.014], mirror: true, k: 0.004 },
    { bone: 'tail', limb: [[0, 0.37, -0.14], [0, 0.43, -0.19]], ra: 0.036, rb: 0.022, wide: 0.7, k: 0.03 },
    { bone: 'tail', limb: [[0, 0.38, -0.15], [0, 0.5, -0.21]], ra: 0.05, rb: 0.03, wide: 0.6, k: 0.005, only: [2] },
    { bone: 'toesL', limb: [[G, 0.014, -0.01], [G, 0.014, 0.09]], ra: 0.024, rb: 0.024, mirror: true, k: 0.001, only: [2] },
  ],
  hard: [
    // Beak in two halves; comb with five points; wattles and ear lobe.
    { bone: 'head', path: [[0, 0.533, 0.172], [0, 0.531, 0.192], [0, 0.519, 0.209]], r: [0.0125, 0.0092, 0.0012], color: ['$beak', '$beak', '#b98a4a'], rough: 0.4, sides: 8 },
    { bone: 'jaw', path: [[0, 0.521, 0.17], [0, 0.519, 0.188], [0, 0.518, 0.199]], r: [0.009, 0.0062, 0.0012], color: '$beak', rough: 0.4, sides: 8 },
    ...[[-0.006, 0.013], [0.008, 0.018], [0.022, 0.0195], [0.035, 0.016], [0.046, 0.011]].map(([d, h]): Hard => ({ bone: 'head', path: [[0, 0.553, 0.166 - d], [0, 0.565, 0.165 - d * 1.04], [0, 0.566 + h, 0.162 - d * 1.12]], r: [0.0095, 0.0085, 0.0012], flat: 0.5, face: [1, 0, 0], color: '$comb', rough: 0.5, sides: 7, only: [4, 5] })),
    { bone: 'head', path: [[0, 0.575, 0.165], [0, 0.585, 0.12]], r: [0.016, 0.016], color: '$comb', only: [2] },
    { bone: 'head', path: [[0.0105, 0.512, 0.172], [0.0125, 0.499, 0.174], [0.013, 0.484, 0.172]], r: [0.0055, 0.0095, 0.004], flat: 0.45, face: [1, 0, 0.3], color: '$comb', mirror: true, rough: 0.5, sides: 7 },
    ...toes, ...tail, ...quills,
  ],
  eyes: [{ bone: 'head', at: [0.026, 0.54, 0.158], r: 0.0062, look: [0.95, 0.1, 0.3], out: 0.6, iris: '#d9812a', white: '#8a4a1c', lid: '$skin', wide: 1.1, big: 0.9, cube: 1.6, mirror: true, real: { r: 0.0055, out: 0.5, wide: 1, iris: '#c8742a', white: '#6b3a1a', lid: '$skin' } }],
  hair: [],
  coats: { russet: { side: '#a8562a', back: '#8c431f', breast: '#b86a38', belly: '#cf9a6a', neck: '#bb6a33', wing: '#8f4822', dark: '#3a2118', tail: '#6b3319', leg: '#d8a446', beak: '#c99a55', comb: '#c22a22', skin: '#c23a2c' } },
  coat: ({ p, n, bone, c, level, edge, mottle }) => {
    const [x, y, z] = p, real = level === 5;
    if (/^(shank|toes)/.test(bone)) return shade(c.leg, real ? 0.8 + 0.25 * (0.5 + 0.5 * Math.sin(y * 620)) : 1);
    let k = mix(c.side, c.back, real ? step(0.3, 0.4, y) : step(0.3, 0.95, n[1]));
    k = mix(k, c.breast, (real ? step(0.02, 0.12, z) : edge(0.06, 0.09, z)) * 0.7);
    k = mix(k, c.belly, (real ? step(0.24, 0.17, y) : edge(0.225, 0.2, y)) * 0.8);
    if (/^(neck|nape|head)$/.test(bone)) k = mix(k, c.neck, 0.7);
    if (bone.startsWith('wing')) k = mix(c.wing, c.side, real ? step(-0.02, 0.06, z) : edge(0.0, 0.02, z));
    if (bone === 'tail') k = mix(c.tail, c.dark, 0.4);
    // The bare red face round the eye.
    if (bone === 'head' || bone === 'jaw') k = mix(k, c.skin, (real ? step(0.024, 0.016, Math.hypot(y - 0.531, z - 0.17)) : edge(0.022, 0.018, Math.hypot(y - 0.533, z - 0.17))));
    if (real) {
      // Feathers: rows of rounded tips, each paler at its rim.
      if (!/^(head|jaw)$/.test(bone)) {
        const along = bone === 'neck' || bone === 'nape' ? y * -60 : z * -44 + y * -16, round = Math.atan2(x, y - 0.3) * (bone === 'neck' || bone === 'nape' ? 5 : 7) / Math.PI * 2, row = Math.floor(along), u = round + (row % 2) * 0.5, d = Math.hypot((u - Math.floor(u) - 0.5) * 1.5, along - row - 0.1);
        k = shade(k, 0.86 + 0.3 * step(0.45, 0.86, d) * step(1.15, 0.9, d));
      }
      k = shade(k, 0.86 + 0.28 * clouds([x, y, z], 40));
      k = mix(k, '#d59a5e', 0.25 * step(0.6, 0.85, noise(x * 60, y * 60, z * 60)));
    }
    return shade(k, mottle(16, 0.06));
  },
  net: 0.0155, crisp: 1, fine: [{ at: [0, 0.535, 0.16], r: 0.05, times: 2 }, ...[G, -G].map(x => ({ at: [x, 0.07, 0.01] as V3, r: 0.075, times: 2 as const }))],
  bare: (_p, bone) => /^(shank|toes|head|jaw)/.test(bone), surface: 'feathers', grain: 7, rough: 0.75, coatLength: 0, facets: [], blocks: [], pixel: 0.0625,
  voxel: 0.022, stiff: [['nape', 'head'], ['shankL', 'toesL']], toon: { head: 1.3 },
  motion: {
    kind: 'walker', chest: 'body', neck: ['neck', 'nape'], head: 'head', jaw: 'jaw', tail: ['tail'], tailSwing: 4, breath: 1.6,
    legs: [{ id: 'L', bones: ['thighL', 'shinL', 'shankL', 'toesL'], pole: [0.1, 0, 1], beat: [0, 0] }, { id: 'R', bones: ['thighR', 'shinR', 'shankR', 'toesR'], pole: [-0.1, 0, 1], beat: [0.5, 0.5] }],
    walk: { speed: 0.7, duty: 0.62, stroke: 0.17, lift: 0.055, bob: 0.006, rock: 2, flex: 0, dip: 0.004, nod: 9, reach: 0, sway: 5, push: 24, curl: 50 },
    run: { speed: 2.8, duty: 0.42, stroke: 0.26, lift: 0.08, bob: 0.014, rock: 3, flex: 0, dip: 0.008, nod: 5, reach: 16, sway: 5, tail: -8, push: 30, curl: 60 },
    clips: {
      attack: { seconds: 0.45, strike: 0.4, keys: [{ t: 0 }, { t: 0.4, way: 'snap', bones: { body: [22, 0, 0], neck: [40, 0, 0], head: [10, 0, 0] } }, { t: 1 }] },
      // Peck, look up, peck again.
      eat: { seconds: 2.2, loop: 0.2, keys: [{ t: 0 }, { t: 0.2, bones: { body: [34, 0, 0], neck: [58, 0, 0], head: [6, 0, 0] } }, { t: 0.28, way: 'snap', bones: { body: [40, 0, 0], neck: [84, 0, 0], head: [-6, 0, 0], jaw: [10, 0, 0] } }, { t: 0.36, bones: { body: [34, 0, 0], neck: [56, 0, 0], head: [6, 0, 0] } }, { t: 0.44, way: 'snap', bones: { body: [40, 0, 0], neck: [84, 8, 0], head: [-6, 0, 0], jaw: [10, 0, 0] } }, { t: 0.56, bones: { body: [30, 0, 0], neck: [46, 0, 0] } }, { t: 0.66, bones: { body: [6, 0, 0], neck: [-6, 24, 0], head: [4, 14, 0] } }, { t: 0.86, bones: { body: [6, 0, 0], neck: [-6, -22, 0], head: [4, -12, 0] } }, { t: 1, bones: { body: [34, 0, 0], neck: [58, 0, 0], head: [6, 0, 0] } }] },
      rest: { seconds: 1.4, hold: true, keys: [{ t: 0 }, { t: 1, move: [0, -0.115, 0], bones: { neck: [-10, 0, 0], head: [4, 0, 0], tail: [-14, 0, 0] } }] },
      hurt: { seconds: 0.45, keys: [{ t: 0 }, { t: 0.25, way: 'snap', move: [0, 0.03, -0.03], bones: { neck: [-20, 14, 0], jaw: [18, 0, 0], wing: [0, 0, 62], body: [-8, 0, 0] }, eyes: 0.6 }, { t: 0.5, bones: { wing: [0, 0, 20] } }, { t: 1 }] },
      // Falling: the wings beat and brake, the feet hang.
      flutter: { seconds: 0.26, loop: 0, keys: [{ t: 0, loose: 0.8, bones: { wing: [0, -10, 100], body: [-12, 0, 0] } }, { t: 0.5, loose: 0.8, bones: { wing: [0, 14, 22], body: [-12, 0, 0] } }, { t: 1, loose: 0.8, bones: { wing: [0, -10, 100], body: [-12, 0, 0] } }] },
      fall: { seconds: 0.8, hold: true, keys: [{ t: 0 }, { t: 0.35, way: 'fall', move: [0, -0.06, 0], loose: 0.5, bones: { body: [0, 0, 50], wing: [0, 0, 60], neck: [20, 0, 0] } }, { t: 0.75, way: 'fall', move: [0.03, -0.15, 0], loose: 1, lie: 1, eyes: 1, bones: { body: [0, 0, 92], wing: [0, 0, 24], neck: [30, -10, 0], jaw: [8, 0, 0] } }, { t: 1, move: [0.03, -0.15, 0], loose: 1, lie: 1, eyes: 1, bones: { body: [0, 0, 88], wing: [0, 0, 12], neck: [34, -14, 0], jaw: [8, 0, 0] } }] },
    },
  },
  points: { mouth: { bone: 'head', at: [0, 0.52, 0.21] }, back: { bone: 'body', at: [0, 0.4, 0] } },
  body: { radius: 0.12, height: 0.6, length: 0.55 },
};
