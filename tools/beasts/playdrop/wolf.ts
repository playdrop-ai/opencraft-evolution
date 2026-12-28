/** Wolf. Grey, white, black and brown wolves share one body: a broad head in a cheek ruff, a deep chest, long legs on big paws and a straight brush. */
import { hurtClip } from './core/clips';
import { Field } from './core/field';
import { add, clouds, hash, mix, mixV, mul, norm, shade, step, type RGB, type V3 } from './core/math';
import type { AnimalSpec, Block, Clip, Colors, Facet, Hard, Key, Level, Mass } from './core/types';
import { walker } from './core/walker';

const build = { leg: 0.62, fold: 'paws' } as const;

/** The head is modelled from its own joint, `big` times life size: x to the side, y up, z to the nose. In front of the brow it is
 * drawn a little longer than it is built, so every look shares one muzzle length. */
const joint: V3 = [0, 0.862, 0.5], big = 1.46, STOP = 0.1, SHORT = 0.84;
const h = (x: number, y: number, z: number): V3 => [x * big, joint[1] + y * big, joint[2] + (z > STOP ? STOP + (z - STOP) * SHORT : z) * big];
/** A place on the head in the numbers `h` takes, x without its sign. */
const onHead = ([x, y, z]: V3): V3 => { const q = (z - joint[2]) / big; return [Math.abs(x) / big, (y - joint[1]) / big, q > STOP ? STOP + (q - STOP) / SHORT : q]; };
const g = (...r: number[]): V3 => r.map(v => v * big) as V3;

const bones: AnimalSpec['bones'] = {
  body: [null, [0, 0.64, 0]], hips: ['body', [0, 0.655, -0.13]], chest: ['body', [0, 0.64, 0.1]],
  neck: ['chest', [0, 0.7, 0.31]], head: ['neck', joint], jaw: ['head', h(0, -0.014, 0.075)],
  earL: ['head', h(0.052, 0.078, 0.036)], earR: ['head', h(-0.052, 0.078, 0.036)],
  tail1: ['hips', [0, 0.705, -0.43]], tail2: ['tail1', [0, 0.59, -0.53]], tail3: ['tail2', [0, 0.465, -0.58]], tail4: ['tail3', [0, 0.35, -0.612]],
  armL: ['chest', [0.082, 0.555, 0.32]], foreL: ['armL', [0.096, 0.43, 0.212]], wristL: ['foreL', [0.09, 0.185, 0.255]], pawFL: ['wristL', [0.09, 0.036, 0.3]],
  armR: ['chest', [-0.082, 0.555, 0.32]], foreR: ['armR', [-0.096, 0.43, 0.212]], wristR: ['foreR', [-0.09, 0.185, 0.255]], pawFR: ['wristR', [-0.09, 0.036, 0.3]],
  thighL: ['hips', [0.078, 0.655, -0.33]], shinL: ['thighL', [0.095, 0.455, -0.22]], hockL: ['shinL', [0.09, 0.235, -0.46]], pawHL: ['hockL', [0.09, 0.036, -0.39]],
  thighR: ['hips', [-0.078, 0.655, -0.33]], shinR: ['thighR', [-0.095, 0.455, -0.22]], hockR: ['shinR', [-0.09, 0.235, -0.46]], pawHR: ['hockR', [-0.09, 0.036, -0.39]],
};

/** Four toes in a shallow arc: place across the paw, and how far each lies behind the longest. */
const TOES = [[-0.034, 0.017], [-0.0115, 0], [0.0115, 0], [0.034, 0.017]] as const;
const toes = (bone: string, x: number, z: number): Mass[] => TOES.map(([t, back]) => ({ bone, ball: [x + t, 0.028, z - back], r: [0.0165, 0.028, 0.033], mirror: true, k: 0.008 }));

/** The sculpture of levels 3 to 5. */
const sculpture: Mass[] = [
  // Trunk: a deep chest, a level back, the belly drawn up toward the hips.
  { bone: 'chest', ball: [0, 0.605, 0.2], r: [0.137, 0.19, 0.21], k: 0.05 },
  { bone: 'chest', ball: [0, 0.585, 0.33], r: [0.1, 0.13, 0.095], k: 0.06 },
  { bone: 'chest', limb: [[0, 0.752, 0.25], [0, 0.744, 0.05]], ra: 0.07, rb: 0.064, k: 0.07 },
  { bone: 'body', limb: [[0, 0.655, 0.1], [0, 0.686, -0.2]], ra: 0.156, rb: 0.123, wide: 0.88, k: 0.09 },
  { bone: 'body', ball: [0, 0.56, 0], r: [0.09, 0.085, 0.2], k: 0.06 },
  { bone: 'hips', ball: [0, 0.68, -0.3], r: [0.115, 0.115, 0.165], k: 0.08 },
  { bone: 'hips', ball: [0, 0.672, -0.385], r: [0.085, 0.09, 0.085], k: 0.06 },
  // Neck: short and thick with fur, as wide as the head.
  { bone: 'neck', limb: [[0, 0.7, 0.27], [0, 0.856, 0.5]], ra: 0.15, rb: 0.11, k: 0.08 },
  { bone: 'neck', limb: [[0, 0.61, 0.33], [0, 0.79, 0.5]], ra: 0.118, rb: 0.092, k: 0.06 },
  { bone: 'neck', ball: [0, 0.765, 0.4], r: [0.148, 0.15, 0.1], turn: [-30, 0, 0], k: 0.05 },
  // Tail: a full brush that hangs to the hocks, slim at the root, with one clean tip.
  { bone: 'tail1', limb: [[0, 0.7, -0.42], [0, 0.59, -0.53]], ra: 0.045, rb: 0.052, k: 0.05 },
  { bone: 'tail2', limb: [[0, 0.59, -0.53], [0, 0.465, -0.58]], ra: 0.052, rb: 0.07, k: 0.04 },
  { bone: 'tail3', limb: [[0, 0.465, -0.58], [0, 0.35, -0.612]], ra: 0.07, rb: 0.061, k: 0.03 },
  { bone: 'tail4', limb: [[0, 0.35, -0.612], [0, 0.225, -0.64]], ra: 0.06, rb: 0.014, k: 0.03 },
  { bone: 'tail3', limb: [[0, 0.5, -0.568], [0, 0.39, -0.602]], ra: 0.07, rb: 0.079, k: 0.03, only: [3, 4] },
];
/** Head and legs of look 3: the same animal in broader forms. */
const headPlain: Mass[] = [
  // Head: broad skull, a stop between the brows, a slim blunt muzzle, wide cheeks that flare into the ruff.
  { bone: 'head', ball: h(0, 0.044, 0.045), r: g(0.076, 0.061, 0.08), k: 0.03 },
  { bone: 'head', limb: [h(0, 0.034, 0.1), h(0, 0.027, 0.19)], ra: 0.055, rb: 0.038, k: 0.03 },
  { bone: 'head', limb: [h(0, 0.01, 0.1), h(0, 0.006, 0.184)], ra: 0.075, rb: 0.052, wide: 0.93, k: 0.02 },
  { bone: 'head', ball: h(0.019, 0.0, 0.174), r: g(0.021, 0.025, 0.036), mirror: true, k: 0.014 },
  { bone: 'head', ball: h(0, 0.008, 0.196), r: g(0.026, 0.027, 0.02), k: 0.012 },
  { bone: 'head', ball: h(0.056, 0.01, 0.062), r: g(0.042, 0.048, 0.046), mirror: true, k: 0.03 },
  { bone: 'head', ball: h(0.071, -0.004, 0.012), r: g(0.054, 0.072, 0.036), turn: [0, 20, 0], mirror: true, k: 0.035 },
  { bone: 'head', ball: h(0.035, 0.077, 0.09), r: g(0.028, 0.014, 0.03), turn: [18, 0, -22], mirror: true, k: 0.018 },
  { bone: 'jaw', limb: [h(0, -0.019, 0.08), h(0, -0.017, 0.17)], ra: 0.06, rb: 0.032, wide: 1.02, k: 0.02 },
  { bone: 'jaw', ball: h(0, -0.02, 0.176), r: g(0.028, 0.02, 0.024), k: 0.014 },
  // Level 3: lower lips as wide as the upper ones, so the closed mouth shows no lining from below.
  { bone: 'jaw', ball: h(0, 0.006, 0.14), r: g(0.042, 0.03, 0.066), k: 0.006, only: [3] },
  { bone: 'jaw', ball: h(0, 0.006, 0.1), r: g(0.064, 0.03, 0.036), k: 0.006, only: [3] },
];
/** The head of look 4: a high round brow over a clear stop, and a short blunt muzzle. */
const headToon: Mass[] = [
  { bone: 'head', ball: h(0, 0.049, 0.04), r: g(0.078, 0.064, 0.08), k: 0.03 },
  { bone: 'head', ball: h(0, 0.071, 0.077), r: g(0.054, 0.032, 0.036), k: 0.026 },
  { bone: 'head', ball: h(0.036, 0.075, 0.092), r: g(0.028, 0.015, 0.026), turn: [14, 0, -14], mirror: true, k: 0.018 },
  { bone: 'head', limb: [h(0, 0.028, 0.095), h(0, 0.024, 0.172)], ra: 0.052, rb: 0.037, k: 0.022 },
  { bone: 'head', limb: [h(0, 0.008, 0.09), h(0, 0.006, 0.166)], ra: 0.074, rb: 0.051, wide: 0.95, k: 0.02 },
  { bone: 'head', ball: h(0.018, 0, 0.158), r: g(0.021, 0.025, 0.034), mirror: true, k: 0.014 },
  { bone: 'head', ball: h(0, 0.008, 0.179), r: g(0.026, 0.027, 0.02), k: 0.012 },
  { bone: 'head', ball: h(0.056, 0.01, 0.06), r: g(0.042, 0.048, 0.046), mirror: true, k: 0.03 },
  { bone: 'head', ball: h(0.071, -0.004, 0.012), r: g(0.054, 0.072, 0.036), turn: [0, 20, 0], mirror: true, k: 0.035 },
  { bone: 'jaw', limb: [h(0, -0.019, 0.08), h(0, -0.017, 0.155)], ra: 0.06, rb: 0.033, wide: 1.02, k: 0.02 },
  { bone: 'jaw', ball: h(0, -0.02, 0.162), r: g(0.027, 0.02, 0.023), k: 0.014 },
];
/** The legs of look 3, and of look 4 with a thigh that runs into the flank, a clear wrist and hock and narrow paws. */
const legsPlain = (toon: boolean): Mass[] => [
  // Fore leg: flat shoulder, strong forearm that tapers to a knotted wrist, slim pastern, a broad paw.
  { bone: 'armL', limb: [[0.066, 0.74, 0.24], [0.088, 0.56, 0.315]], ra: 0.05, rb: 0.07, mirror: true, k: 0.05 },
  { bone: 'armL', limb: [[0.09, 0.555, 0.315], [0.097, 0.435, 0.222]], ra: 0.069, rb: 0.053, mirror: true, k: 0.035 },
  { bone: 'foreL', ball: [0.098, 0.448, 0.18], r: [0.024, 0.034, 0.026], mirror: true, k: 0.018 },
  { bone: 'foreL', limb: [[0.097, 0.425, 0.222], [0.093, 0.3, 0.243]], ra: 0.055, rb: 0.035, mirror: true, k: 0.02 },
  { bone: 'foreL', limb: [[0.093, 0.31, 0.241], [0.09, 0.2, 0.255]], ra: 0.036, rb: 0.03, mirror: true, k: 0.018 },
  { bone: 'wristL', ball: [0.09, 0.186, 0.258], r: toon ? [0.038, 0.042, 0.041] : [0.035, 0.037, 0.037], mirror: true, k: 0.012 },
  { bone: 'wristL', limb: [[0.09, 0.19, 0.255], [0.09, toon ? 0.155 : 0.125, 0.27]], ra: 0.03, rb: 0.0316, mirror: true, k: 0.016 },
  { bone: 'pawFL', limb: [[0.09, toon ? 0.15 : 0.125, 0.27], [0.09, 0.065, 0.284]], ra: 0.0316, rb: 0.033, mirror: true, k: 0.016 },
  { bone: 'pawFL', ball: [0.09, 0.043, 0.308], r: [toon ? 0.044 : 0.052, 0.042, 0.062], mirror: true, k: 0.018 },
  ...toes('pawFL', 0.09, 0.362),
  // Hind leg: long thigh, a shin that thins to the sharp hock, a slim upright foot.
  { bone: 'thighL', limb: [[toon ? 0.056 : 0.068, 0.685, -0.32], [toon ? 0.086 : 0.094, 0.485, -0.235]], ra: 0.11, rb: toon ? 0.078 : 0.072, wide: 0.74, mirror: true, k: toon ? 0.11 : 0.05 },
  { bone: 'thighL', ball: [toon ? 0.072 : 0.08, 0.575, -0.335], r: [0.046, 0.125, 0.085], mirror: true, k: toon ? 0.1 : 0.05 },
  { bone: 'shinL', limb: [[0.095, 0.475, -0.25], [0.091, 0.285, -0.42]], ra: 0.066, rb: 0.032, mirror: true, k: 0.03 },
  { bone: 'shinL', ball: [0.09, 0.256, -0.466], r: toon ? [0.031, 0.04, 0.033] : [0.026, 0.032, 0.026], mirror: true, k: 0.018 },
  { bone: 'hockL', limb: [[0.09, 0.245, -0.45], [0.09, toon ? 0.165 : 0.13, toon ? -0.43 : -0.419]], ra: 0.031, rb: 0.0304, mirror: true, k: 0.016 },
  { bone: 'pawHL', limb: [[0.09, toon ? 0.16 : 0.13, toon ? -0.428 : -0.419], [0.09, 0.07, -0.403]], ra: 0.0304, rb: 0.03, mirror: true, k: 0.016 },
  { bone: 'pawHL', ball: [0.09, 0.04, -0.378], r: [toon ? 0.041 : 0.048, 0.039, 0.058], mirror: true, k: 0.018 },
  ...toes('pawHL', 0.09, -0.332).map(m => ({ ...m, r: [0.0155, 0.026, 0.031] as V3 })),
];
/** The head of look 5: a domed skull, a clear stop, a muzzle that narrows from the cheeks to the nose, and cheeks full of fur. */
const headReal: Mass[] = [
  { bone: 'head', ball: h(0, 0.042, 0.034), r: g(0.075, 0.055, 0.078), k: 0.03 },
  { bone: 'head', ball: h(0, 0.057, 0.07), r: g(0.052, 0.027, 0.036), k: 0.024 },
  { bone: 'head', ball: h(0.036, 0.067, 0.086), r: g(0.026, 0.0125, 0.024), turn: [14, 0, -10], mirror: true, k: 0.016 },
  // The eye rests on its own rise, well forward and apart, between brow and cheekbone.
  { bone: 'head', ball: h(0.04, 0.049, 0.087), r: g(0.021, 0.019, 0.02), mirror: true, k: 0.018 },
  { bone: 'head', limb: [h(0, 0.024, 0.096), h(0, 0.019, 0.188)], ra: 0.043, rb: 0.026, k: 0.02 },
  { bone: 'head', limb: [h(0, 0.007, 0.09), h(0, 0.006, 0.182)], ra: 0.066, rb: 0.037, wide: 0.98, k: 0.022 },
  { bone: 'head', limb: [h(0.031, -0.001, 0.106), h(0.0155, 0.002, 0.182)], ra: 0.022, rb: 0.0195, mirror: true, k: 0.012 },
  { bone: 'head', ball: h(0, 0.014, 0.195), r: g(0.0185, 0.0205, 0.0145), k: 0.012 },
  { bone: 'head', ball: h(0.055, 0.014, 0.058), r: g(0.04, 0.042, 0.046), mirror: true, k: 0.026 },
  { bone: 'head', ball: h(0.073, -0.006, 0.012), r: g(0.058, 0.078, 0.038), turn: [0, 20, 0], mirror: true, k: 0.035 },
  { bone: 'jaw', limb: [h(0, -0.022, 0.065), h(0, -0.0165, 0.168)], ra: 0.059, rb: 0.026, wide: 0.94, k: 0.018 },
  { bone: 'jaw', ball: h(0, -0.0185, 0.18), r: g(0.018, 0.0145, 0.02), k: 0.012 },
];
/** The legs of look 5: lean, with elbow, wrist and hock standing out under a thin coat, and tight paws on four arched toes. */
const TOES5 = [[-0.0262, 0.017], [-0.0092, 0], [0.0092, 0], [0.0262, 0.017]] as const;
const paw = (bone: string, x: number, z: number, s: number): Mass[] => [
  { bone, ball: [x, 0.038, z - 0.046 * s], r: [0.0375 * s, 0.035 * s, 0.056 * s], mirror: true, k: 0.018 },
  ...TOES5.flatMap(([t, back]): Mass[] => [
    { bone, limb: [[x + t * 0.78 * s, 0.046 * s, z - back - 0.042], [x + t * s, 0.032 * s, z - back - 0.012]], ra: 0.0145 * s, rb: 0.0145 * s, mirror: true, k: 0.01 },
    { bone, ball: [x + t * 1.04 * s, 0.0245, z - back], r: [0.0122 * s, 0.025, 0.025 * s], mirror: true, k: 0.01 },
  ]),
];
const legsReal: Mass[] = [
  { bone: 'armL', limb: [[0.066, 0.74, 0.24], [0.088, 0.56, 0.315]], ra: 0.05, rb: 0.074, mirror: true, k: 0.06 },
  { bone: 'armL', limb: [[0.09, 0.555, 0.312], [0.097, 0.435, 0.222]], ra: 0.076, rb: 0.062, mirror: true, k: 0.045 },
  { bone: 'foreL', ball: [0.099, 0.45, 0.172], r: [0.027, 0.045, 0.032], mirror: true, k: 0.024 },
  // The forearm: full below the elbow, slim above the wrist.
  { bone: 'foreL', limb: [[0.098, 0.43, 0.222], [0.094, 0.3, 0.243]], ra: 0.064, rb: 0.042, wide: 0.9, mirror: true, k: 0.028 },
  { bone: 'foreL', limb: [[0.094, 0.31, 0.242], [0.09, 0.2, 0.254]], ra: 0.042, rb: 0.0315, mirror: true, k: 0.02 },
  { bone: 'wristL', ball: [0.09, 0.19, 0.26], r: [0.034, 0.044, 0.036], mirror: true, k: 0.014 },
  { bone: 'wristL', limb: [[0.09, 0.18, 0.258], [0.09, 0.135, 0.269]], ra: 0.032, rb: 0.031, mirror: true, k: 0.014 },
  // The pastern belongs to the foot: so claws and toes turn as one.
  { bone: 'pawFL', limb: [[0.09, 0.135, 0.269], [0.09, 0.066, 0.286]], ra: 0.031, rb: 0.031, mirror: true, k: 0.014 },
  ...paw('pawFL', 0.09, 0.362, 1.04),
  { bone: 'thighL', limb: [[0.066, 0.685, -0.32], [0.092, 0.485, -0.235]], ra: 0.115, rb: 0.082, wide: 0.74, mirror: true, k: 0.075 },
  { bone: 'thighL', ball: [0.078, 0.575, -0.335], r: [0.05, 0.13, 0.092], mirror: true, k: 0.06 },
  { bone: 'shinL', limb: [[0.094, 0.475, -0.25], [0.091, 0.29, -0.415]], ra: 0.074, rb: 0.036, wide: 0.88, mirror: true, k: 0.04 },
  // The sinew that runs down to the heel makes the hollow above the hock.
  { bone: 'shinL', limb: [[0.093, 0.4, -0.385], [0.09, 0.262, -0.472]], ra: 0.026, rb: 0.017, mirror: true, k: 0.018 },
  { bone: 'shinL', ball: [0.09, 0.25, -0.46], r: [0.031, 0.04, 0.034], mirror: true, k: 0.014 },
  { bone: 'hockL', limb: [[0.09, 0.238, -0.45], [0.09, 0.142, -0.424]], ra: 0.034, rb: 0.031, mirror: true, k: 0.016 },
  { bone: 'pawHL', limb: [[0.09, 0.142, -0.424], [0.09, 0.07, -0.405]], ra: 0.031, rb: 0.03, mirror: true, k: 0.014 },
  ...paw('pawHL', 0.09, -0.336, 0.97),
];


/** Level 2 has its own simple forms: calm boxes with rounded corners, sized in whole voxels. */
const V = 0.032, v = (...n: number[]): V3 => n.map(k => k * V) as V3;
const boxes: Mass[] = [
  { bone: 'chest', ball: v(0, 19, 5), r: v(5.4, 6.6, 6.8), k: 0.01 },
  { bone: 'body', limb: [v(0, 20.6, 4), v(0, 21, -10)], ra: 4.6 * V, rb: 4.2 * V, wide: 1.17, k: 0.01 },
  { bone: 'neck', ball: v(0, 21.4, 11), r: v(6.3, 7.6, 4.4), k: 0.03 },
  { bone: 'neck', ball: v(0, 25, 13.6), r: v(6.3, 5, 2.6), k: 0.03 },
  // Head: skull, narrower face and cheeks, each a pair of upright bars with flat sides.
  { bone: 'head', limb: [v(1.6, 27.6, 16.6), v(1.6, 29.3, 16.6)], ra: 2.8 * V, rb: 2.8 * V, mirror: true, k: 0.01 },
  { bone: 'head', limb: [v(1, 27.4, 19.2), v(1, 28.7, 19.2)], ra: 2.55 * V, rb: 2.55 * V, mirror: true, k: 0.01 },
  { bone: 'head', limb: [v(3.6, 24.6, 16.4), v(3.6, 26.4, 16.4)], ra: 1.9 * V, rb: 1.9 * V, mirror: true, k: 0.01 },
  { bone: 'head', ball: v(0, 27, 21.8), r: v(2.3, 2.1, 4), k: 0.01 },
  { bone: 'jaw', ball: v(0, 25.4, 21), r: v(2.3, 1.6, 4), k: 0.01 },
  { bone: 'armL', ball: v(2.9, 16, 8.4), r: v(1.9, 5, 2.8), mirror: true, k: 0.01 },
  { bone: 'foreL', limb: [v(3, 14, 7.4), v(3, 6, 7.8)], ra: 1.75 * V, rb: 1.6 * V, mirror: true, k: 0.01 },
  { bone: 'wristL', limb: [v(3, 7, 7.8), v(3, 2, 8.6)], ra: 1.55 * V, rb: 1.55 * V, mirror: true, k: 0.01 },
  { bone: 'pawFL', ball: v(3, 1, 9.8), r: v(2.2, 1.3, 2.8), mirror: true, k: 0.01 },
  { bone: 'thighL', ball: v(3, 18, -9.6), r: v(3.2, 5.2, 4), mirror: true, k: 0.01 },
  { bone: 'shinL', limb: [v(3, 14.4, -8.4), v(3, 8, -13.6)], ra: 2 * V, rb: 1.5 * V, mirror: true, k: 0.01 },
  { bone: 'hockL', limb: [v(3, 7.8, -14), v(3, 2, -12.8)], ra: 1.5 * V, rb: 1.5 * V, mirror: true, k: 0.01 },
  { bone: 'pawHL', ball: v(3, 1, -11.4), r: v(2.2, 1.3, 2.8), mirror: true, k: 0.01 },
  { bone: 'tail1', limb: [v(0, 21.6, -13.4), v(0, 18.6, -16)], ra: 1.6 * V, rb: 1.7 * V, k: 0.01 },
  { bone: 'tail2', limb: [v(0, 18.6, -16), v(0, 14.4, -17.6)], ra: 1.8 * V, rb: 2.2 * V, k: 0.01 },
  { bone: 'tail3', limb: [v(0, 14.4, -17.8), v(0, 11, -18.8)], ra: 2.2 * V, rb: 2.1 * V, k: 0.01 },
  { bone: 'tail4', limb: [v(0, 10.6, -19), v(0, 8.4, -19.4)], ra: 1.8 * V, rb: 1.2 * V, k: 0.01 },
];
const on = (list: Mass[], only: Level[]): Mass[] => list.map(m => ({ only, ...m }));
/** Real fur climbs the back of the ears: a mound of flesh behind each. */
const mounds: Mass[] = [{ bone: 'earL', ball: h(0.056, 0.08, 0.008), r: g(0.03, 0.034, 0.015), turn: [6, 26, -14], mirror: true, k: 0.022 }];

/** Rings along the trunk at level 3. The edge of the saddle rises and falls from ring to ring, so its teeth follow the facets. */
const SPINE: [z: number, y: number, saddle: number][] = [
  [-0.45, 0.685, 0.64], [-0.4, 0.69, 0.655], [-0.35, 0.69, 0.68], [-0.28, 0.68, 0.72], [-0.2, 0.67, 0.68], [-0.12, 0.66, 0.7], [-0.04, 0.65, 0.65], [0.04, 0.645, 0.7],
  [0.12, 0.645, 0.625], [0.2, 0.65, 0.68], [0.27, 0.68, 0.7], [0.34, 0.735, 0.77], [0.41, 0.785, 0.81], [0.48, 0.835, 0.865], [0.54, 0.855, 0.89],
];
/** Height of the saddle's lower edge at a place along the body. */
const edgeAt = (z: number): number => {
  const i = Math.max(1, SPINE.findIndex(r => r[0] >= z)), a = SPINE[i - 1], b = SPINE[i];
  return z >= 0.54 ? 0.89 : a[2] + (b[2] - a[2]) * Math.max(0, (z - a[0]) / (b[0] - a[0]));
};
/** Above 0 inside the dark saddle over back, neck and rump: a clean jagged edge at levels 3 and 4, a grizzled one in real fur. */
const saddle = ([x, y, z]: V3, level: Level, rough = 0): number => level === 3 || level === 4 ? y - edgeAt(z) : y - (z > 0.2 ? 0.69 + (z - 0.2) * 0.48 : 0.69) + rough - Math.abs(x) * 0.25 + (level === 5 ? 0.075 * step(0.13, 0, Math.abs(z - 0.24)) + 0.03 * step(0.12, 0, Math.abs(z + 0.36)) : 0);

const rings = (path: V3[], more: Omit<Facet, 'path' | 'rings'>): Facet => ({ ...more, path, rings: path.length });
const facets: Facet[] = [
  rings(SPINE.map(([z, y]) => [0, y, z]), { bones: ['body', 'chest', 'hips', 'neck'], sides: 10 }),
  rings([h(0, 0.02, -0.03), h(0, 0.026, 0.012), h(0, 0.032, 0.054), h(0, 0.034, 0.092), h(0, 0.024, 0.122), h(0, 0.018, 0.16), h(0, 0.014, 0.206)], { bones: ['head'], sides: 10, twist: 18 }),
  rings([h(0, -0.015, 0.07), h(0, -0.016, 0.1), h(0, -0.0165, 0.13), h(0, -0.016, 0.172), h(0, -0.0155, 0.199)], { bones: ['jaw'], sides: 8 }),
  // Leg and paw are one tube, so the ankle stays closed.
  rings([[0.055, 0.7, 0.26], [0.07, 0.63, 0.29], [0.085, 0.54, 0.3], [0.097, 0.44, 0.226], [0.094, 0.35, 0.234], [0.091, 0.26, 0.246], [0.09, 0.175, 0.257], [0.09, 0.095, 0.276], [0.09, 0.05, 0.306], [0.09, 0.032, 0.35]], { bones: ['armL', 'foreL', 'wristL', 'pawFL'], sides: 7, mirror: true, up: [0, 0, 1] }),
  rings([[0.05, 0.69, -0.33], [0.066, 0.61, -0.315], [0.083, 0.53, -0.29], [0.094, 0.45, -0.27], [0.092, 0.36, -0.35], [0.09, 0.275, -0.427], [0.09, 0.2, -0.438], [0.09, 0.1, -0.412], [0.09, 0.05, -0.384], [0.09, 0.031, -0.342]], { bones: ['thighL', 'shinL', 'hockL', 'pawHL'], sides: 7, mirror: true, up: [0, 0, 1] }),
  rings([[0, 0.715, -0.38], [0, 0.665, -0.465], [0, 0.585, -0.533], [0, 0.5, -0.567], [0, 0.415, -0.594], [0, 0.325, -0.618], [0, 0.255, -0.633]], { bones: ['tail1', 'tail2', 'tail3', 'tail4'], sides: 7 }),
];

/** One broad point of fur at levels 3 and 4. It grows out of the body, follows its curve and ends just clear of it, like a slate on a roof. */
const skin = new Field(on([...sculpture, ...headToon, ...legsPlain(true)], [4]), Object.keys(bones), 4);
const lay = (bone: string, root: V3, tip: V3, face: V3, wide: number, color: string, mirror = true, only: Level[] = [3, 4]): Hard[] => only.map(level => {
  const d = norm(face), path = ([[0, -0.3], [0.42, 0.26], [1, level === 3 ? 0 : 0.32]] as const).map(([t, up]): V3 => {
    const p = mixV(root, tip, t);
    let out = 0.16;
    while (out > -0.1 && skin.at(...add(p, mul(d, out))) > 0) out -= 0.004;
    return add(p, mul(d, out + up * wide));
  });
  return { bone, path, r: [wide * 0.8, wide, wide * 0.6, wide * 0.02], flat: level === 3 ? 0.3 : 0.24, face, sides: level === 3 ? 4 : 6, color, rough: 0.9, only: [level], mirror };
});
/** Two rows of broad tufts for the toon look: they run round the neck from the nape to the throat, the second over the gaps of the
 * first, in the colour of the coat where they grow. The hind row stays down when the neck bends. */
const rows: Hard[] = ([['neck', 0.42, 0.805, 4, 0, 0.17, 0.05], ['chest', 0.3, 0.735, 3, 0.5, 0.15, 0.043]] as const).flatMap(([bone, z, y, count, shift, long, wide]) =>
  Array.from({ length: count }, (_, i): Hard[] => {
    const a = (24 + (i + shift) * 32) * Math.PI / 180, out: V3 = [Math.sin(a), Math.cos(a) * 0.86, 0], root = add([0, y, z], mul(out, 0.09)), l = long * (0.92 + 0.2 * hash(i, 3, count));
    const tone = root[1] > edgeAt(z) - 0.012 ? '$back' : root[1] - 0.725 - (z - 0.35) * 0.85 + root[0] * 0.6 < 0.01 ? '$pale' : '$side';
    return lay(bone, root, add(root, mul(norm([0.1 * Math.sin(a), -0.3 - 0.25 * Math.sin(a), -0.9]), l)), out, wide, tone, true, [4]).map(q => ({ ...q, path: q.path.map((v, k) => k && bone === 'chest' ? add(v, mul(out, 0.011)) : v) }));
  }).flat());
const ruffs: Hard[] = [
  // Cheeks: three clean points that sweep back from the jaw into the neck.
  ...lay('head', h(0.09, 0.04, 0.03), h(0.112, 0.008, -0.078), [1, 0.2, 0], 0.042, '$side', true, [4]),
  ...lay('head', h(0.1, 0.004, 0.036), h(0.118, -0.032, -0.07), [1, 0, 0], 0.046, '$side', true, [4]),
  // At level 3 they lap over each other, so no dark gap opens between them.
  ...lay('head', h(0.09, 0.034, 0.03), h(0.112, -0.002, -0.078), [1, 0.2, 0], 0.052, '$side', true, [3]),
  ...lay('head', h(0.1, 0.002, 0.036), h(0.116, -0.036, -0.062), [1, 0, 0], 0.05, '$side', true, [3]),
  ...lay('head', h(0.09, -0.03, 0.048), h(0.1, -0.08, -0.04), [1, -0.3, 0.1], 0.044, '$pale'),
  ...rows,
  // Look 4 repeats the tufts where a wolf is shaggy: at the breast, behind the elbow and down the back of the thigh.
  ...lay('chest', [0.052, 0.63, 0.41], [0.05, 0.49, 0.395], [0.35, -0.1, 1], 0.042, '$pale', true, [4]),
  ...lay('chest', [0, 0.65, 0.42], [0, 0.475, 0.405], [0, -0.1, 1], 0.046, '$pale', false, [4]),
  { bone: 'armL', path: [[0.1, 0.5, 0.212], [0.102, 0.44, 0.182], [0.1, 0.372, 0.152]], r: [0.032, 0.036, 0.021, 0.001], flat: 0.42, face: [1, 0, -0.2], color: ['$side', '$leg'], rough: 0.9, mirror: true, only: [4] },
  ...lay('thighL', [0.105, 0.63, -0.4], [0.1, 0.475, -0.45], [0.6, 0, -1], 0.044, '$side', true, [4]),
  ...lay('thighL', [0.1, 0.59, -0.33], [0.1, 0.435, -0.385], [1, 0, -0.4], 0.042, '$side', true, [4]),
  // The brush: points along both edges and one clean dark tip.
  ...lay('tail2', [0.045, 0.55, -0.55], [0.07, 0.41, -0.6], [1, 0.1, -0.3], 0.036, '$back', true),
  ...lay('tail3', [0.045, 0.43, -0.59], [0.062, 0.29, -0.635], [1, 0.1, -0.3], 0.036, '$back', true),
  { bone: 'tail4', path: [[0, 0.335, -0.616], [0, 0.27, -0.631], [0, 0.195, -0.65]], r: [0.056, 0.054, 0.03, 0.002], color: '$dark', rough: 0.9, only: [4] },
];

/** Colour of trunk, neck and legs: grey sides, legs that fade over buff to pale paws, a pale breast and belly under a dark saddle. */
const pelt = (p: V3, bone: string, c: Colors, level: Level, sharp: (q: number) => number, rough = 0, soft = level === 5 ? 3 : 1): RGB => {
  const [x, y, z] = p, ax = Math.abs(x), lower = /^(fore|wrist|shin|hock|paw)/.test(bone), trunk = !lower && !/^(arm|thigh)/.test(bone);
  const belly = trunk ? step(0.016 * soft, -0.016 * soft, y - (level === 3 ? 0.515 : 0.53) + z * 0.3 + Math.max(0, -0.12 - z) * 0.8 + rough) : 0;
  const breast = step(0.02 * soft, -0.02 * soft, y - 0.725 - (z - 0.35) * 0.85 + ax * (level === 5 ? 1.2 : 0.6)) * step(0.27, 0.31, z), inner = step(0.05, 0.03, ax - (0.6 - y) * 0.2) * step(0.62, 0.56, y);
  // Real wolves are warm behind the shoulder and along the flank, paler toward the belly, and almost black on the ridge of the back.
  const side = level === 5 ? mix(mix(c.side, c.rust, 0.14 * step(0.62, 0.72, y)), mix(c.leg, c.pale, 0.2), Math.min(0.75, 0.68 * step(0.69, 0.55, y + rough) + 0.45 * step(1, 0.2, Math.hypot((z - 0.08) / 0.11, (y - 0.66) / 0.09)))) : c.side;
  if (level === 5 && !trunk) {
    // Legs of real fur: the grey of the flank runs out over buff into pale toes, a little at a time.
    const buff = shade(mix(mix(c.leg, c.tan, 0.35), c.rust, 0.1), 0.98), down = mix(mix(side, buff, step(0.56, 0.36, y + rough)), c.pale, Math.max(step(0.36, 0.03, y + rough) * 0.42, inner * 0.45));
    return mix(down, c.back, step(-0.01 * soft, 0.015 * soft, saddle(p, level, rough)));
  }
  const k = mix(mix(side, c.leg, sharp(step(0.52, 0.43, y + rough + (z < 0 ? (z + 0.3) * 0.5 : 0)))), c.pale, sharp(Math.max(step(0.25, 0.17, y + rough), inner, belly, breast)));
  if (level === 3 && breast > 0.5 && trunk) return shade(c.pale, 1.14);
  const top = level === 5 ? mix(c.back, c.dark, 0.45 * step(0.05, 0.12, saddle(p, level, rough))) : c.back;
  return lower ? k : mix(k, top, sharp(step(level === 5 ? -0.01 * soft : -0.03, level === 5 ? 0.015 * soft : 0.045, saddle(p, level, rough) + (level === 5 ? 0 : 0.0075))));
};

/** The face: a dark crown that runs down the forehead in a wedge, a warm bridge, pale lips and cheeks. */
const mask = (p: V3, c: Colors, sharp: (q: number) => number, rough = 0): RGB => {
  const [hx, hy, hz] = onHead(p);
  const k = mix(c.side, c.back, sharp(step(0.056, 0.074, hy + rough * 0.4 - Math.max(0, hz - 0.08) * 0.35 - hx * 0.12 + Math.max(0, 0.02 - hz) * 1.5) * step(0.16, 0.12, hz + hx * 0.4)));
  return mix(mix(k, c.tan, sharp(step(0.024, 0.036, hy) * step(0.125, 0.16, hz)) * 0.45), c.pale, sharp(step(0.024, 0.008, hy - (hz < 0.11 ? (hz - 0.11) * 0.25 : 0))));
};

/** The face of look 5: a grey crown that runs down to the stop, a buff bridge, pale cheeks, muzzle sides and brow spots, each fading into the next. */
const maskReal = (p: V3, c: Colors, rough = 0): RGB => {
  const [hx, hy, hz] = onHead(p), spot = (x: number, y: number, z: number, rx: number, ry: number, rz: number): number => step(1.15, 0.35, Math.hypot((hx - x) / rx, (hy - y) / ry, (hz - z) / rz));
  let k = mix(c.side, c.leg, 0.4);
  k = mix(k, c.back, 0.8 * step(0.05, 0.082, hy + rough * 0.3 - hx * 0.1 + Math.max(0, 0.03 - hz) * 0.6) * step(0.125, 0.095, hz + hx * 0.3));
  // Buff on top of the muzzle, dusky toward the nose.
  k = mix(k, mix(c.tan, c.back, 0.2), step(0.026, 0.04, hy + hx * 0.2) * step(0.092, 0.12, hz) * 0.85);
  k = mix(k, c.back, step(0.026, 0.04, hy + hx * 0.3) * step(0.15, 0.2, hz) * 0.35);
  // Pale from the lips over the cheeks to the ruff; a darker seam sets the cheek off from the neck.
  k = mix(k, c.pale, Math.max(step(0.03, 0.008, hy - Math.min(0, hz - 0.11) * 0.12), spot(0.062, 0.022, 0.075, 0.04, 0.026, 0.045) * 0.75));
  k = mix(k, c.side, spot(0.095, 0.02, 0.02, 0.03, 0.06, 0.028) * 0.5);
  return mix(k, c.pale, spot(0.031, 0.074, 0.098, 0.019, 0.012, 0.026) * 0.36);
};

/** Real fur at level 5: 1 in the ruff, from the cheeks over the neck to the shoulders and the breast. */
const ruff = ([, y, z]: V3, bone = 'neck'): number => bone.startsWith('ear') || bone === 'jaw' || bone === 'head' && y < joint[1] - 0.05 * big ? 0 : step(0.52, 0.7, z * 0.86 + y * 0.5) * step(0.46, 0.58, y) * step(joint[2] + 0.115, joint[2] + 0.035, z);
/** 1 on the dark saddle over the back. */
const above = (p: V3): number => step(-0.03, 0.045, saddle(p, 5));

/** 1 on the cheeks and the back of the skull behind `from`, 0 before `to`, places along the head. */
const cheek = ([, , z]: V3, from: number, to: number): number => step(from, to, (z - joint[2]) / big);
const skullish = (bone: string): boolean => bone === 'head' || bone === 'jaw';
const sweep = (p: V3): V3 => [p[0] * 4, -0.55 + Math.min(0.35, (p[1] - joint[1]) * 5), -1];
/** Hair lies back along the trunk, sinks toward the belly and falls down the breast. */
const flow = ([x, y, z]: V3): V3 => { const near = step(0.38, 0.52, z); return [x * (1 + 4 * near), (z > 0.12 ? -0.62 : -0.22) - step(0.7, 0.5, y) * 0.4 - near * 0.3, -1 + 0.3 * near]; };
/** One lock in the colour of the skin below. On the back grey, brown and black hairs mix, as in every wild wolf; below, the tips are pale.
 * Neighbours differ little: the coat is one surface, not a heap of leaves. */
const furred = (tips: number, bone = 'body') => (p: V3, t: number, r: number, c: Colors): RGB => {
  const s = above(p), skull = p[2] > joint[2] - 0.03 && p[1] > 0.7, base = skull ? maskReal(p, c) : pelt(p, bone === 'body' && p[1] < 0.57 && Math.abs(p[0]) > 0.07 && (p[2] < -0.12 || p[2] > 0.18) ? 'thigh' : bone, c, 5, q => q, (r - 0.5) * 0.02, 4);
  // Each hair of the back is ringed: a pale band behind a black tip.
  const own = mix(base, r < 0.5 ? c.dark : c.tan, s * 0.1), band = Math.max(0, 1 - Math.abs(t - 0.6) * 3) * (0.5 + 0.5 * r) * s, tip = mix(c.pale, c.dark, step(0.35, 0.7, s));
  return shade(mix(mix(own, c.leg, band * 0.2), tip, t * t * tips), 0.95 + 0.08 * t + (r * 7 % 1 - 0.5) * 0.03);
};

const coats: Record<string, Colors> = {
  grey: { back: '#4a4745', side: '#948d84', ash: '#857e76', pale: '#e4ddd0', pearl: '#d3cabb', leg: '#bfb4a4', dark: '#2a2727', tan: '#93836f', rust: '#a07a52', inner: '#cbb9a4', nose: '#1b1718', lid: '#655b52', eye: '#d99c34' },
  white: { back: '#cfcac1', side: '#e6e2da', ash: '#dad5cb', pale: '#faf8f3', pearl: '#ece8df', leg: '#f0ede6', dark: '#aaa498', tan: '#dcd2c0', rust: '#e2d3b6', inner: '#e3c4b8', nose: '#2a2425', lid: '#a59b8d', eye: '#d8a63c' },
  black: { back: '#1c1b1f', side: '#343237', ash: '#2c2a2f', pale: '#5a5557', pearl: '#4e494c', leg: '#2b292d', dark: '#111014', tan: '#3c3632', rust: '#40322a', inner: '#554b49', nose: '#0f0d0f', lid: '#232126', eye: '#f0bb36' },
  brown: { back: '#4a372b', side: '#857059', ash: '#77634e', pale: '#d8c8b0', pearl: '#c7b69c', leg: '#ab957a', dark: '#2b2019', tan: '#8d6c49', rust: '#96633a', inner: '#c8a98a', nose: '#1f1716', lid: '#5c4836', eye: '#e2a637' },
};

/** Breaks up flat areas of a drawing: here and there a pixel of the pale or grey fur takes the next darker tone. */
const grain = (b: Block, i: number): Block => {
  const out = { ...b };
  for (const side of ['front', 'back', 'left', 'right', 'top'] as const) out[side] = b[side]?.map((row, y) => [...row].map((c, x) => hash(x * 5 + i, y * 3 + side.length, i) > 0.3 ? c : c === 'P' ? 'Q' : c === 'S' ? 'Z' : c).join(''));
  return out;
};
const flip = (rows: string[]): string[] => rows.map(r => [...r].reverse().join(''));
const both = (left: string[]): Pick<Block, 'left' | 'right'> => ({ left, right: flip(left) });
/** Level 1: a trunk on four jointed legs, a wide ruff, a mask round amber eyes and a brush with a dark tip. */
const blocks: Block[] = [
  { bone: 'hips', at: [-3, 9, -9], size: [6, 7, 9], ...both(['BKBBBKBBB', 'BBSBBBSBB', 'SBSSSBSSB', 'SSSSSSSSS', 'SSSSSSSSS', 'PSSSSSSSS', 'PPPPSSSSS']), top: ['BBKKBB', 'BKKBKB', 'BBKKBB', 'BKKKBB', 'BBKBKB', 'BKKKBB', 'BBKKKB', 'BBKKBB', 'BBBKBB'], back: ['BKBBKB', 'BBKKBB', 'SBBBBS', 'SSSSSS', 'PSSSSP', 'PPSSPP', 'PPPPPP'] },
  { bone: 'chest', at: [-3, 8, -1], size: [6, 8, 9], ...both(['BBBKBBKBB', 'BBBBSBBSB', 'SSSBSSBSS', 'PSSSSSSSS', 'PPSSSSSSS', 'PPSSSSSSS', 'PPPPSSSPS', 'PPPPPPPPP']), top: ['BBKKBB', 'BKBBKB', 'BKKKBB', 'BBKKKB', 'BKBKBB', 'BBKKBB', 'BKKKKB', 'BBKKBB', 'BBKBKB'], front: ['PPPPPP'] },
  // The ruff: one wide collar whose dark top runs out in teeth.
  { bone: 'neck', at: [-4, 11, 5], size: [8, 7, 4], ...both(['BKBB', 'BBBK', 'SBBB', 'SSBS', 'PSSS', 'PPSS', 'PPPS']), top: ['BBKKKBBB', 'BKBKKKBB', 'BBKKBKKB', 'BBBKKBBB'], front: ['BBBKKBBB', 'BBBBBBBB', 'SBBBBBBS', 'SSBBBBSS', 'PPPPPPPP', 'PPPPPPPP', 'PPPPPPPP'], back: ['BBKKKKBB', 'BBBKKBBB', 'SBBBBBBS', 'SSBBBBSS', 'SSSSSSSS', 'PSSSSSSP', 'PPSSSSPP'] },
  { bone: 'head', at: [-3, 14, 9], size: [6, 6, 5], eyes: 'EU', front: ['BBKKBB', 'BPBBPB', 'EUBBUE', 'SSTTSS', 'PPPPPP', 'PPPPPP'], ...both(['BKBBB', 'BSBKB', 'UESBB', 'SSSSB', 'PPSSS', 'PPPPS']), top: ['BBKKBB', 'BKKKKB', 'BBKKBB', 'BKKKKB', 'BBKKBB'], back: ['BBKKBB'], bottom: ['PPPPPP'] },
  // Cheek fur stands out behind the jaw.
  { bone: 'head', at: [-4, 13, 9], size: [8, 4, 2], front: ['SSSSSSSS', 'PPPPPPPP', 'PPPPPPPP', '.PPPPPP.'], ...both(['SS', 'PS', 'PP', 'PP']), top: ['SBBBBBBS', 'SSBBBBSS'], bottom: ['PPPPPPPP'] },
  { bone: 'head', at: [-2, 14, 14], size: [4, 3, 3], front: ['SNNS', 'PNNP', 'MMMM'], top: ['SNNS', 'STTS', 'BTTB'], ...both(['SSS', 'PPP', 'MMP']), bottom: ['IIII'] },
  { bone: 'jaw', at: [-2, 13, 13], size: [4, 1, 3], fill: '$pale' },
  // Ears: triangles, two pixels wide and deep at the root, pale inside.
  { bone: 'earL', at: [1, 20, 10], size: [2, 1, 2], front: ['IB'], fill: '$back', mirror: true },
  { bone: 'earL', at: [1, 21, 10], size: [2, 1, 1], front: ['IB'], fill: '$back', mirror: true },
  { bone: 'earL', at: [1.5, 22, 10], size: [1, 1, 1], fill: '$dark', mirror: true },
  { bone: 'armL', at: [1, 7, 4], size: [2.5, 6, 4], left: ['SSSS', 'SSSS', 'SSSS', 'PSSS', 'GSSS', 'GGSG'], right: ['SSSS', 'GGGG', 'PPPP'], front: ['PPS', 'PPS', 'PPS', 'PGS', 'PGG', 'PGG'], mirror: true },
  { bone: 'foreL', at: [1, 3, 4], size: [2, 5, 3], left: ['GSS', 'GGS', 'GGG', 'PGG', 'PGP'], right: ['GGG', 'PPP'], front: ['GS', 'GS', 'PG', 'PG', 'PP'], back: ['GG', 'GG', 'GG', 'PP'], mirror: true },
  { bone: 'wristL', at: [1, 1, 4], size: [2, 3, 2], left: ['PG', 'PP', 'PP'], front: ['PG', 'PP', 'PP'], fill: '$pale', mirror: true },
  { bone: 'pawFL', at: [1, 0, 4], size: [3, 1, 4], front: ['DPD'], top: ['PPP', 'PPP', 'PPP', 'PGP'], fill: '$pale', mirror: true },
  { bone: 'thighL', at: [1, 8, -9], size: [3, 7, 5], left: ['BSBBK', 'SSBSB', 'SSSSB', 'SSSSS', 'GSSSS', 'GGSSS', 'GGGSS'], right: ['SSSSS', 'PPPPP'], back: ['BKB', 'BBS', 'SBS', 'SSS', 'PSS', 'PPS', 'PPG'], front: ['SSS', 'SSS', 'PSS', 'PGG'], mirror: true },
  { bone: 'shinL', at: [1, 5, -10], size: [2, 4, 4], left: ['GGGS', 'GGGG', 'PGGG', 'PPGG'], right: ['GGGG', 'PPPP'], back: ['GG', 'PG', 'PP', 'PP'], front: ['PG', 'PP'], mirror: true },
  { bone: 'hockL', at: [1, 1, -10], size: [2, 5, 2], left: ['PG', 'PG', 'PP', 'PP', 'PP'], fill: '$pale', mirror: true },
  { bone: 'pawHL', at: [1, 0, -10], size: [3, 1, 4], front: ['DPD'], top: ['PPP', 'PPP', 'PPP', 'PGP'], fill: '$pale', mirror: true },
  { bone: 'tail1', at: [-1, 11, -12], size: [2, 4, 3], ...both(['BBK', 'BBB', 'SBB', 'SSB']), back: ['BK', 'KB', 'BB', 'BB'], top: ['BB', 'KB', 'BK'], fill: '$side' },
  { bone: 'tail2', at: [-2, 8, -13], size: [4, 4, 3], ...both(['SBB', 'SSB', 'SBB', 'SSB']), back: ['BKKB', 'BBKB', 'SBKB', 'BBBB'], top: ['BBBB', 'BKKB', 'BKBB'], front: ['SSSS'], fill: '$side' },
  { bone: 'tail3', at: [-2, 5, -14], size: [4, 4, 3], ...both(['SSB', 'SBB', 'SKB', 'KKK']), back: ['BKBB', 'SBKB', 'KBKK', 'KKKK'], top: ['BBBB'], front: ['SSSS', 'SSSS', 'KSKS', 'KKKK'], fill: '$back' },
  { bone: 'tail4', at: [-1, 3, -14], size: [2, 2, 2], fill: '$dark' },
];

/** Lies down on its elbows, folds both hind legs under the hip, then stretches its neck out, lays its chin on the forepaws and sleeps with the tail round its feet. */
const lying = (t: number, down: number, eyes: number, neck: number, head: number, ear: number): Key => ({ t, move: [0, -0.41, 0], lie: 1, eyes, feet: { F: [-0.01, 0, 0.255, -64], H: [0.05, 0, 0.27, -66] },
  bones: { body: [1, 0, 0], hips: [-7, 0, 0], neck: [neck, 0, 0], head: [head, 0, 0], tail1: [46, -36 * down, 0], tail2: [16, -30 * down, 18 * down], tail3: [4, -26 * down, 20 * down], tail4: [0, -20 * down, 16 * down], ear: [ear, 0, 0] } });
const rest: Clip = { seconds: 2.8, hold: true, keys: [
  { t: 0 }, { t: 0.24, move: [0, -0.18, -0.02], feet: { F: [0, 0, 0.1, 6], H: [0, 0, 0.12, 0] }, bones: { neck: [12, 0, 0], hips: [6, 0, 0] } },
  { t: 0.42, move: [0, -0.36, -0.01], lie: 0.7, feet: { F: [0.01, 0, 0.26, -56], H: [0.04, 0, 0.2, -50] }, bones: { neck: [10, 0, 0], head: [-6, 0, 0], tail1: [10, 6, 0] } },
  lying(0.6, 0.6, 0, 14, -8, 0), lying(0.72, 1, 0.4, 18, -10, 10), lying(1, 1, 1, 60, -53, 30)] };

/** Falls: the fore legs buckle and the chest drops, the hips follow, then the body rolls over, bounces once and goes limp. */
const fall: Clip = { seconds: 1.5, hold: true, keys: [
  { t: 0 },
  { t: 0.13, move: [0, -0.03, -0.03], bones: { neck: [-16, 12, 0], head: [-6, 0, 6], jaw: [20, 0, 0], ear: [20, 0, 0] } },
  { t: 0.33, way: 'fall', move: [0, -0.2, 0.05], bones: { body: [17, 0, 6], neck: [6, 10, 0], jaw: [12, 0, 0], ear: [24, 0, 0], tail1: [16, 0, 0] }, feet: { F: [0.01, 0, 0.12, 50], H: [0, 0, 0.02, 0] } },
  { t: 0.5, move: [0.03, -0.34, 0.06], loose: 0.35, lie: 0.3, eyes: 0.4, bones: { body: [5, 0, 30], neck: [20, -6, 0], jaw: [8, 0, 0], ear: [16, 0, 0] }, feet: { F: [0, 0.02, 0.16, 40], H: [0, 0, 0.1, 24] } },
  { t: 0.68, way: 'fall', move: [0.09, -0.4, 0.05], loose: 1, lie: 1, eyes: 0.8, bones: { body: [0, 0, 88], neck: [4, -14, 0], head: [2, 0, 6] }, feet: { FL: [0, 0.1, 0.12, 24], FR: [0, 0.16, 0.16, 20], HL: [0, 0.08, -0.02, 18], HR: [0, 0.14, 0.04, 14] } },
  { t: 0.77, move: [0.1, -0.36, 0.05], loose: 1, lie: 0.92, eyes: 1, bones: { body: [0, 0, 95], neck: [2, 8, 0], head: [2, 0, -4], jaw: [6, 0, 0] }, feet: { FL: [0, 0.12, 0.2, 26], FR: [0, 0.2, 0.24, 22], HL: [0, 0.1, 0, 22], HR: [0, 0.16, 0.06, 18] } },
  { t: 1, move: [0.1, -0.4, 0.05], loose: 1, lie: 1, eyes: 1, bones: { body: [0, 0, 88], neck: [6, -4, 0], head: [6, 0, 0], jaw: [0, 0, 0] }, feet: { FL: [0, 0.18, 0.24, 24], FR: [0, 0.2, 0.03, 4], HL: [0, 0.13, 0.02, 34], HR: [0, 0.12, 0.15, 10] } }] };

/** Eats a head length in front of its paws, neck stretched forward and down: bites, tears upward with a twist, chews and goes down again. */
const feed = (t: number, down: number, jaw: number, twist = 0, pull = 0): Key => ({ t, move: [0, -0.1 - down * 0.09, 0.12 - pull], bones: { body: [13 - pull * 60, 0, 0], chest: [2, 0, 0], neck: [44 + down * 26, twist * 0.4, 0], head: [-18 - down * 12, twist, twist], jaw: [jaw, 0, 0], ear: [8, 0, 0] }, feet: { FL: [0.03, 0, 0.12, 0], FR: [-0.03, 0, 0.03, 0] } });
const eat: Clip = { seconds: 2.8, loop: 0.26, keys: [{ t: 0 }, feed(0.2, 0.8, 16), feed(0.26, 1, 4), feed(0.36, 1, 20), feed(0.42, 1, 2), feed(0.47, 0.9, 1, 4, 0.07), feed(0.54, 0.55, 1, 11, 0.09), feed(0.61, 0.45, 13, -4), feed(0.67, 0.45, 1), feed(0.74, 0.5, 12), feed(0.8, 0.6, 1), feed(0.92, 1, 18), feed(1, 1, 4)] };

export const spec: AnimalSpec = {
  id: 'wolf', label: 'Wolf', group: 'Wild animals', tags: ['wolf', 'dog', 'predator', 'pack', 'howl', 'arctic', 'winter'], places: ['forest', 'snow'],
  roles: ['hero', 'companion', 'enemy', 'mount'], about: 'A lean long-legged wolf that trots, lunges, shakes its prey and howls; grey, white, black or brown.',
  bones, flesh: [...on(sculpture, [3, 4, 5]), ...on([...headPlain, ...legsPlain(false)], [3]), ...on([...headToon, ...legsPlain(true)], [4]), ...on([...headReal, ...legsReal, ...mounds], [5]), ...on(boxes, [2])],
  mouth: { head: 'head', jaw: 'jaw', hinge: h(0, -0.009, 0.1), tip: h(0, -0.0118, 0.197), half: 0.05, gap: 0.0006, inside: '#7a3436' },
  hard: [
    { bone: 'head', path: [h(0, 0.0345, 0.196), h(0, 0.022, 0.2115), h(0, 0.004, 0.2095)], r: g(0.0115, 0.0142, 0.0055), flat: 0.62, face: [0, 0.3, 1], sit: [0, 0.2, 1], color: '#262122', rough: 0.5, only: [5] },
    { bone: 'head', path: [h(0.0078, 0.0212, 0.2102), h(0.0114, 0.019, 0.208), h(0.0145, 0.0212, 0.2015)], r: g(0.0034, 0.0036, 0.0012), color: '#070506', rough: 0.9, mirror: true, sides: 6, only: [5] },
    { bone: 'head', path: [h(0, 0.0385, 0.201), h(0, 0.024, 0.219), h(0, 0.004, 0.2155)], r: g(0.0165, 0.0195, 0.007), flat: 0.6, face: [0, 0.3, 1], color: '$nose', rough: 0.25, only: [3] },
    { bone: 'head', path: [h(0, 0.037, 0.18), h(0, 0.024, 0.197), h(0, 0.008, 0.195)], r: g(0.013, 0.0155, 0.006), flat: 0.6, face: [0, 0.3, 1], sit: [0, 0.2, 1], color: '$nose', rough: 0.25, only: [4] },
    // Ears: short thick triangles, wide at the root, set far apart and sunk into the fur.
    { bone: 'earL', path: [h(0.05, 0.062, 0.03), h(0.058, 0.09, 0.029), h(0.065, 0.118, 0.026), h(0.07, 0.143, 0.022)], r: g(0.041, 0.037, 0.024, 0.004), flat: 0.56, face: [0.5, 0.05, 0.86], scoop: 0.8, color: ['$back', '$back', '$back', '$dark'], inside: '$inner', mirror: true, rough: 0.9, only: [3, 4, 5] },
    // Pale hair that fills the hollow of the ear.
    ...([[0.04, 0.052, 0.11, 0.013], [0.051, 0.059, 0.123, 0.012], [0.062, 0.066, 0.112, 0.012]] as const).map(([from, to, top, w]): Hard => ({ bone: 'earL', path: [h(from, 0.068, 0.041 - (from - 0.04) * 0.5), h((from + to) / 2, 0.09, 0.0395 - (from - 0.04) * 0.5), h(to, top, 0.03 - (from - 0.04) * 0.4)], r: g(w, w * 0.9, w * 0.1), flat: 0.35, face: [0.5, 0.05, 0.86], color: ['$tan', '$inner', '$inner'], mirror: true, rough: 0.9, sides: 4, only: [5] })),
    // Level 2: ears in three steps, two voxels deep, and a square nose.
    ...([[1.6, 4.4, 32.5, 0.8, '$back'], [2.4, 4.4, 33.5, 0.75, '$back'], [3.4, 3.6, 34.5, 0.6, '$dark']] as const).map(([from, to, y, w, color]): Hard => ({ bone: 'earL', path: [v(from, y, 17), v(to, y, 17)], r: [w * V, w * V], face: [0, 0, 1], color, inside: y > 34 ? undefined : '$inner', mirror: true, only: [2] })),
    { bone: 'head', path: [v(-0.4, 28, 25.5), v(0.4, 28, 25.5)], r: [0.8 * V, 0.8 * V], color: '$nose', only: [2] },
    { bone: 'head', path: [h(0.0165, 0.004, 0.17), h(0.0168, -0.0095, 0.172), h(0.016, -0.023, 0.169)], r: g(0.0052, 0.0042, 0.0008), color: '#f3ead6', mirror: true, rough: 0.25, sides: 6, only: [3] },
    { bone: 'head', path: [h(0.0118, 0.004, 0.17), h(0.0118, -0.0085, 0.1715), h(0.011, -0.0185, 0.169)], r: g(0.0045, 0.0037, 0.0008), color: '#f3ead6', mirror: true, rough: 0.25, sides: 6, only: [5] },
    { bone: 'jaw', path: [h(0.0085, -0.026, 0.176), h(0.0085, -0.019, 0.1775), h(0.0085, -0.0125, 0.176)], r: g(0.0036, 0.003, 0.0008), color: '#f3ead6', mirror: true, rough: 0.25, sides: 5, only: [5] },
    // Toes with dark claws, as clean planes at level 3.
    ...TOES.flatMap(([t, back]): Hard[] => ([['pawFL', 0.366, 1], ['pawHL', -0.328, 0.94]] as const).flatMap(([bone, z, s]): Hard[] => [
      { bone, path: [[0.09 + t * 0.9, 0.036, z - back - 0.04], [0.09 + t * 1.12, 0.017, z - back + 0.014]], r: [0.017 * s, 0.0185 * s, 0.013 * s], color: '$pale', mirror: true, rough: 0.9, only: [3] },
      { bone, path: [[0.09 + t * 1.05, 0.022, z - back + 0.01], [0.09 + t * 1.07, 0.016, z - back + 0.022], [0.09 + t * 1.08, 0.005, z - back + 0.028]], r: [0.0055, 0.0045, 0.0013], color: '$dark', mirror: true, sides: 5, only: [3] },
      { bone, path: [[0.09 + t * 0.98, 0.026, z - back - 0.016], [0.09 + t * 1.07, 0.017, z - back + 0.02], [0.09 + t * 1.08, 0.005, z - back + 0.028]], r: [0.005, 0.0052, 0.0015], color: '$dark', mirror: true, sides: 5, only: [4] },
    ])),
    ...TOES5.flatMap(([t, back]): Hard[] => ([['pawFL', 0.362, 1.05], ['pawHL', -0.336, 0.96]] as const).map(([bone, z, s]): Hard => (
      { bone, path: [[0.09 + t * 0.95 * s, 0.024, z - back - 0.012], [0.09 + t * 1.04 * s, 0.018, z - back + 0.017], [0.09 + t * 1.05 * s, 0.006, z - back + 0.03]], r: [0.004, 0.0042, 0.0014], color: '$dark', mirror: true, sides: 4, only: [5] }))),
    ...ruffs,
  ],
  eyes: [{ bone: 'head', at: h(0.0425, 0.0515, 0.104), r: 0.0168, out: 0.55, look: [0.78, 0.08, 1], iris: '$eye', white: '#3b2f22', lid: '$lid', wide: 0.6, cube: 1.7, mirror: true }],
  hair: [
    // Look 5. The coat of the core, grown long (`coatLength`), covers the whole animal; `where` stays at a half, so it grows under these locks too.
    // They are narrow, in several lengths, and thin out from the ruff over flank and thigh to elbow and knee: one coat from head to tail.
    { where: (p, _n, b) => skullish(b) ? 0.5 * cheek(p, 0.075, 0.05) * (1 - cheek(p, 0.02, 0.0)) * step(-0.06, -0.04, onHead(p)[1]) : 0, length: 0.04, width: 0.0036, lift: 0.12, thick: 9500, only: [5], lie: sweep, color: furred(0.08) },
    { where: (p, _n, b) => skullish(b) ? 0.5 * cheek(p, 0.045, 0.02) * step(-0.075, -0.05, onHead(p)[1]) : 0, length: 0.062, width: 0.0033, lift: 0.15, thick: 11500, only: [5], lie: sweep, color: furred(0.04) },
    { where: (p, _n, b) => 0.5 * step(0.35, 0.8, ruff(p, b)) * (1 - 0.3 * above(p)), length: 0.088, width: 0.0036, lift: 0.15, thick: 5400, only: [5], lie: flow, color: furred(0.08) },
    { where: (p, _n, b) => 0.5 * step(0.05, 0.5, ruff(p, b)), length: 0.06, width: 0.0034, lift: 0.14, thick: 3000, only: [5], lie: flow, color: furred(0.06) },
    // Medium hair over back, flank and thigh, a little longer on the ridge.
    { where: (p, _n, b) => /^(body|chest|hips|thigh|arm)/.test(b) ? 0.5 * (0.55 + 0.45 * above(p)) * step(0.42, 0.5, p[1]) * step(0.6, 0.1, ruff(p)) : 0, length: 0.076, width: 0.0038, lift: 0.14, thick: 2700, only: [5], lie: flow, color: furred(0.14) },
    // The edge under chest and belly.
    { where: (p, n, b) => /^(body|chest)/.test(b) && p[1] < 0.6 && p[2] > -0.13 ? 0.5 * step(-0.25, -0.6, n[1]) : 0, length: 0.066, width: 0.004, lift: 0.22, thick: 4200, only: [5], lie: p => [p[0], -0.7, -1], color: furred(0.06) },
    // The coat ends little by little down the legs and along the muzzle: where this close hair is counted, no tufts grow, only the strokes of the skin.
    { where: (p, _n, b) => { const q = 0.18 * hash(Math.round(p[0] * 300), Math.round(p[1] * 300), Math.round(p[2] * 300)); return /^(fore|wrist|shin|hock|paw)/.test(b) ? p[1] < 0.05 + q ? 1 : 0 : skullish(b) && onHead(p)[2] > 0.11 + q * 0.12 ? 1 : 0; }, length: 0.012, width: 0.002, thick: 1, only: [5], lie: [0, -1, 0], color: furred(0, 'shin') },
    // Longer hair behind the elbow and down the back of the thigh.
    { where: (p, n, b) => 0.5 * (/^(arm|fore)/.test(b) ? step(-0.2, -0.7, n[2]) * step(0.24, 0.4, p[1]) * step(0.58, 0.5, p[1]) : /^(thigh|shin)/.test(b) ? step(-0.4, -0.85, n[2]) * step(0.36, 0.47, p[1]) * step(0.68, 0.58, p[1]) : 0), length: 0.056, width: 0.0038, lift: 0.18, thick: 6500, only: [5], lie: [0, -1, -0.4], color: furred(0.14, 'shin') },
    { where: (_p, _n, b) => /^tail[2-4]/.test(b) ? 0.5 : b === 'tail1' ? 0.4 : 0, length: 0.08, width: 0.0046, lift: 0.2, thick: 4400, only: [5], lie: [0, -1, -0.1],
      // Neighbours differ little, and the black tip begins softly: pale locks on a dark tail look like torn paper from a few steps away.
      // They stand in full light while the coat below shades itself, hence darker by a third.
      color: (p, t, r, c): RGB => shade(mix(mix(mix(c.side, c.back, 0.45 + 0.55 * step(-0.06, 0.04, -0.525 - (0.6 - p[1]) * 0.35 - p[2])), r < 0.5 ? c.dark : c.tan, 0.06 + t * 0.06), mix(c.dark, c.back, 0.2 + r * 0.2), step(0.44, 0.31, p[1])), 0.66 + 0.1 * t + (r * 7 % 1 - 0.5) * 0.05) },
    // Ears: close fur on the back.
    { where: (_p, _n, b) => b.startsWith('ear') ? 1 : 0, length: 0.022, width: 0.005, lift: 0.06, thick: 7000, only: [5], lie: p => [p[0] * 0.3, 0.9, 0],
      color: (_p, t, r, c): RGB => shade(mix(c.back, c.rust, 0.26 - t * 0.1), 0.88 + 0.12 * t + (r - 0.5) * 0.06) },
  ],
  coats,
  coat: ({ p, n, bone, c, level, seed, edge, mottle }) => {
    const [x, y, z] = p, ax = Math.abs(x), skull = bone === 'head' || bone === 'jaw', tail = /^tail/.test(bone), rough = level === 5 ? (clouds([x * 2.5 + seed, y * 1.3, z], 16) - 0.5) * 0.07 : level === 2 ? (hash(Math.round(z / V), x > 0 ? 1 : 2, 5) - 0.5) * 2.6 * V : 0;
    const sharp = (q: number): number => level === 5 ? q : edge(0.35, 0.65, q);
    let k: string | RGB = c.side;
    if (skull) {
      // Fine voxels have a muzzle of their own, built at full length.
      const face: V3 = level === 2 && z > joint[2] + STOP * big ? [x, y, joint[2] + STOP * big + (z - joint[2] - STOP * big) * SHORT] : p, [hx, hy, hz] = onHead(face);
      k = level === 5 ? maskReal(p, c, rough) : mask(face, c, sharp, rough);
      if (level === 2) k = bone === 'jaw' ? mix(c.pale, c.leg, 0.75) : mix(k, c.pale, step(0.036, 0.03, Math.hypot(hx - 0.045, hy - 0.024, hz - 0.114)));
      if (level === 4) k = mix(k, c.dark, sharp(step(0.0195, 0.0172, Math.hypot(hx - 0.042, (hy - 0.052 - (hx - 0.042) * 0.4) * 1.15, hz - 0.106))));
      // The line of the closed lips, thicker toward the front.
      if (level === 4) k = mix(k, c.dark, sharp(step(0.0019, 0.0016, Math.abs(hy + 0.009 + (hz - 0.1) * 0.029) - 0.0007 * step(0.12, 0.2, hz) - 0.002 * step(0.12, 0.112, hz)) * step(0.098, 0.102, hz)));
      // The nose sits in dark skin.
      if (level === 4) k = mix(k, c.nose, sharp(step(0.0185, 0.017, Math.hypot(hx, hy - 0.022, (hz - 0.198) * 0.9))));
      if (level === 5) {
        // A dark almond round the eye, drawn out level to the ear and a little down beside the nose; thin black lips that end below the eye.
        const u = hx - 0.0425, v = hy - 0.051, su = u * 0.97 + v * 0.24, sv = v * 0.97 - u * 0.24;
        k = mix(k, c.dark, step(1.25, 0.8, Math.hypot(su / (su < 0 ? 0.0185 : 0.0195), sv / 0.0096)) * step(0.07, 0.09, hz) * 0.84);
        k = mix(k, c.back, step(0.0055, 0.0015, Math.abs(sv + 0.002 + su * 0.12)) * step(0.0, 0.012, su) * step(0.055, 0.02, su) * step(0.04, 0.07, hz) * 0.5);
        const lip = -(hy + 0.0095 + (hz - 0.1) * 0.028), deep = 0.0014 + 0.0016 * step(0.17, 0.14, hz);
        k = mix(k, c.nose, step(-0.0022, -0.0006, lip) * step(deep + 0.0016, deep - 0.0006, lip) * step(0.122, 0.138, hz) * 0.85);
        k = mix(k, c.nose, step(0.0175, 0.0095, Math.hypot(hx, hy - 0.022, (hz - 0.222) * 0.8)) * 0.9);
        k = mix(k, c.nose, step(0.0022, 0.0008, hx) * step(0.19, 0.2, hz) * step(0.012, 0.006, hy) * 0.7);
      }
    } else if (level === 5 && bone.startsWith('ear')) k = mix(c.back, c.rust, 0.26);
    else if (tail) {
      // The upper side is dark from the root on.
      k = mix(k, c.back, sharp(step(0.02, -0.02, z + 0.53 - (y - 0.59) * (y > 0.59 ? 1.16 : 0.32) + rough)));
      k = mix(k, c.dark, edge(0.345, 0.325, y + rough));
    } else {
      // Under long hair the skin of look 5 fades wider than the hair itself: no fine edges where nobody sees them.
      k = pelt(p, bone, c, level, sharp, level === 5 ? 0 : rough, level === 5 ? 4 : 1);
      // Look 4 draws the toes with three short lines.
      if (level === 4 && /^paw/.test(bone)) k = mix(k, c.back, sharp(Math.max(...[-0.0228, 0, 0.0228].map(t => step(0.0036, 0.0026, Math.abs(ax - 0.09 - t)))) * step(0.046, 0.042, z > 0 ? 0.372 - z : -0.324 - z) * step(0.012, 0.016, y)));
      if (level === 5) {
        const foot = z > 0 ? 0.362 - z : -0.336 - z, toe = ax - 0.09;
        k = mix(k, c.back, step(0.02, 0.003, Math.abs(ax - 0.092)) * step(0.1, 0.7, n[2]) * step(0.1, 0.19, y) * step(0.5, 0.36, y) * (z > 0 ? 0.42 : 0.26));
        // Shade between the toes.
        if (/^paw/.test(bone)) k = mix(k, c.back, Math.max(...[-0.02, 0, 0.02].map(t => step(0.0052, 0.0012, Math.abs(toe - t)))) * step(0.045, 0.02, foot) * 0.46);
      }
    }
    // The core darkens undersides by a tenth, which would cut pale facets in two: evened out here.
    return level === 3 ? n[1] < -0.3 ? shade(k, 1 / 0.9) : k : level === 1 ? k : shade(k, mottle(14, level === 5 ? 0.05 : level === 2 ? 0.06 : 0.12));
  },
  coatLength: 0.052, net: 0.0275, fine: [{ at: h(0, 0.028, 0.115), r: 0.115 }, { at: h(0, 0.006, 0.176), r: 0.057, times: 2 }, { at: h(0.041, 0.052, 0.106), r: 0.03, times: 2 }, { at: h(-0.041, 0.052, 0.106), r: 0.03, times: 2 }, ...[1, -1].flatMap((s): { at: V3; r: number; times?: 1 | 2 }[] => [{ at: [s * 0.09, 0.025, 0.345], r: 0.062 }, { at: [s * 0.09, 0.025, -0.352], r: 0.06 }, { at: [s * 0.09, 0.045, 0.356], r: 0.034, times: 2 }, { at: [s * 0.09, 0.043, -0.341], r: 0.033, times: 2 }])],
  surface: 'long-fur', grain: 4.6,
  facets,
  voxel: V,
  stiff: [['body', 'hips', 'chest']],
  pixel: 0.05,
  ink: { B: '$back', S: '$side', Z: '$ash', P: '$pale', Q: '$pearl', G: '$leg', K: '$dark', D: '$dark', M: '$back', T: '$tan', I: '$inner', N: '$nose', E: '$eye', U: '$dark' },
  blocks: blocks.map(grain),
  toon: { head: 1.2, pawF: 1.04, pawH: 1.03 },
  motion: {
    kind: 'walker', chest: 'chest', hips: 'hips', neck: ['neck'], head: 'head', jaw: 'jaw', ears: ['earL', 'earR'],
    tail: ['tail1', 'tail2', 'tail3', 'tail4'], tailSwing: 13, breath: 3,
    legs: [
      { id: 'HL', bones: ['thighL', 'shinL', 'hockL', 'pawHL'], pole: [0, 0, 1], beat: [0, 0] },
      { id: 'FL', bones: ['armL', 'foreL', 'wristL', 'pawFL'], pole: [0, 0, -1], beat: [0.24, 0.44] },
      { id: 'HR', bones: ['thighR', 'shinR', 'hockR', 'pawHR'], pole: [0, 0, 1], beat: [0.5, 0.1] },
      { id: 'FR', bones: ['armR', 'foreR', 'wristR', 'pawFR'], pole: [0, 0, -1], beat: [0.74, 0.56] },
    ],
    walk: { speed: 1.35, duty: 0.62, stroke: 0.48, lift: 0.09, bob: 0.01, rock: 0.8, flex: 1.5, dip: 0.02, nod: 5, reach: 33, sway: 4 },
    run: { speed: 9, duty: 0.28, stroke: 0.58, lift: 0.17, bob: 0.055, rock: 5, flex: 9, dip: 0.01, nod: 4, reach: 14, sway: 1, tail: 51 },
    clips: {
      // Lunge: sinks onto its hind legs with the head low, springs in with open jaws, snaps them shut, shakes its prey and steps back.
      attack: { seconds: 1.15, strike: 0.38, keys: [
        { t: 0 },
        { t: 0.2, move: [0, -0.14, -0.17], bones: { body: [4, 0, 0], neck: [30, 0, 0], head: [-20, 0, 0], jaw: [6, 0, 0], ear: [26, 0, 0], tail1: [26, 0, 0] } },
        { t: 0.29, way: 'fall', move: [0, 0.07, 0.12], bones: { body: [-17, 0, 0], chest: [-6, 0, 0], neck: [24, 0, 0], head: [-14, 0, 0], jaw: [38, 0, 0], ear: [30, 0, 0], tail1: [40, 0, 0] }, feet: { FL: [0.03, 0.38, 0.36, 40], FR: [-0.03, 0.31, 0.26, 52], HL: [0, 0, 0.06, 14], HR: [0, 0, 0, 20] } },
        { t: 0.35, move: [0, 0.06, 0.3], bones: { body: [-11, 0, 0], chest: [-4, 0, 0], neck: [32, 0, 0], head: [-18, 0, 0], jaw: [44, 0, 0], ear: [30, 0, 0], tail1: [40, 0, 0] }, feet: { FL: [0.03, 0.34, 0.68, -40], FR: [-0.03, 0.26, 0.6, -30], HL: [0, 0, 0.06, 26], HR: [0, 0, 0, 34] } },
        { t: 0.38, way: 'snap', move: [0, 0, 0.35], bones: { body: [0, 0, 0], neck: [40, 0, 0], head: [-26, 0, 0], jaw: [1, 0, 0], ear: [30, 0, 0], tail1: [34, 0, 0] }, feet: { FL: [0.03, 0.06, 0.58, -16], FR: [-0.03, 0.02, 0.48, -8], HL: [0, 0, 0.16, 16], HR: [0, 0, 0.08, 22] } },
        ...([[0.47, 1], [0.55, -1], [0.63, 0.8]] as const).map(([t, way]): Key => ({ t, move: [way * 0.015, -0.11, 0.26], bones: { body: [4, way * 2, 0], neck: [40, way * 7, 0], head: [-26, way * 9, way * 7], jaw: [1, 0, 0], ear: [26, 0, 0], tail1: [26, way * -10, 0] }, feet: { FL: [0.03, 0, 0.5, 0], FR: [-0.03, 0, 0.4, 0], HL: [0, 0, 0.16, 6], HR: [0, 0, 0.08, 10] } })),
        { t: 0.8, move: [0, -0.01, 0.16], bones: { neck: [8, 0, 0], ear: [10, 0, 0] }, feet: { FL: [0, 0.05, 0.22, 14], FR: [0, 0, 0.2, 0], HL: [0, 0, 0.1, 0], HR: [0, 0.04, 0.05, 8] } }, { t: 1 }] },
      // Threat: legs braced, head below the shoulders, ears flat, lips drawn back, tail up.
      growl: { seconds: 2.6, loop: 0.22, keys: [{ t: 0 }, ...[0.22, 0.35, 0.48, 0.61, 0.74, 0.87, 1].map((t, i): Key => ({ t, move: [0, -0.07, i % 2 ? -0.01 : 0.015], bones: { neck: [38, i % 2 ? 3 : -3, 0], head: [-26, i % 2 ? -4 : 3, i % 2 ? 2 : -2], jaw: [i % 2 ? 15 : 9, 0, 0], ear: [28, 0, 0], tail1: [48, i % 2 ? 4 : -4, 0], tail2: [10, 0, 0] }, feet: { FL: [0.05, 0, 0.09, 0], FR: [-0.05, 0, 0.04, 0], HL: [0.03, 0, -0.05, 0], HR: [-0.03, 0, -0.1, 0] } }))] },
      // Howl: dips, throws its head up and holds one long wavering note.
      call: { seconds: 4.4, keys: [{ t: 0 }, { t: 0.1, move: [0, -0.02, 0], bones: { neck: [16, 0, 0], head: [6, 0, 0], ear: [10, 0, 0] } },
        ...([[0.24, 0], [0.36, 1], [0.48, 0], [0.6, 1], [0.72, 0], [0.82, 0.5]] as const).map(([t, up]): Key => ({ t, move: [0, -0.03, -0.03], bones: { body: [-3, 0, 0], neck: [-24 - up * 3, 0, 0], head: [-34 - up * 4, 0, 0], jaw: [15 + up * 5, 0, 0], ear: [24, 0, 0], tail1: [-4, 0, 0] }, eyes: 0.75 })),
        { t: 0.92, bones: { neck: [4, 0, 0], head: [-4, 0, 0], jaw: [4, 0, 0] } }, { t: 1 }] },
      rest, fall, eat, hurt: hurtClip(build),
    },
  },
  points: {
    saddle: { bone: 'body', at: [0, 0.79, 0.04] }, mouth: { bone: 'head', at: h(0, -0.012, 0.25) }, feed: { bone: 'head', at: h(0, -0.02, 0.315) }, back: { bone: 'chest', at: [0, 0.8, 0.18] }, collar: { bone: 'neck', at: [0, 0.74, 0.42] },
    footL: { bone: 'body', at: [0.17, 0.42, 0.08] }, footR: { bone: 'body', at: [-0.17, 0.42, 0.08] }, hands: { bone: 'neck', at: [0, 0.88, 0.38] },
  },
  body: { radius: 0.17, height: 1.05, length: 1.52 },
};
