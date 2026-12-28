/** Sheep: a dark-faced ewe in a full fleece. The shorn one is the same animal with the wool left out. */
import { eatClip, fallClip, hurtClip, restClip } from '../playdrop/core/clips';
import { clouds, mix, noise, rgb, shade, step, type RGB, type V3 } from '../playdrop/core/math';
import type { AnimalSpec, Hard, Mass } from '../playdrop/core/types';

const LEG = { leg: 0.5, sink: 0.34, fold: 'hooves' as const };
const both = (list: Mass[]): Mass[] => list.map(m => ({ ...m, mirror: true }));
const claw = (bone: string, x: number, z: number): Hard[] => [
  ...[-0.016, 0.016].map((o): Hard => ({ bone, path: [[x + o * 0.8, 0.045, z - 0.004], [x + o * 0.95, 0.022, z + 0.008], [x + o * 1.05, 0, z + 0.016]], r: [0.018, 0.0225, 0.025], flat: 0.6, face: [1, 0, 0], color: ['#3a312c', '#2c2521', '#1d1815'], mirror: true, rough: 0.5, sides: 8, only: [4, 5] })),
  { bone, path: [[x, 0.04, z], [x, 0, z]], r: [0.04, 0.04], color: '#2c2521', mirror: true, only: [2] }];
const woolly = (bone: string): boolean => /^(body|hips|chest|neck|thigh|arm|crown)/.test(bone);

/** The animal under the wool. */
const SKIN: Mass[] = [
  { bone: 'body', limb: [[0, 0.6, 0.2], [0, 0.6, -0.2]], ra: 0.165, rb: 0.17, wide: 0.86, k: 0.05 },
  { bone: 'body', ball: [0, 0.53, -0.04], r: [0.14, 0.14, 0.27], k: 0.08 },
  { bone: 'body', limb: [[0, 0.745, 0.2], [0, 0.745, -0.25]], ra: 0.035, rb: 0.04, wide: 1.5, k: 0.08 },
  { bone: 'chest', ball: [0, 0.59, 0.28], r: [0.12, 0.175, 0.13], k: 0.07 },
  { bone: 'hips', limb: [[0, 0.62, -0.22], [0, 0.62, -0.38]], ra: 0.155, rb: 0.115, wide: 0.9, k: 0.07 },
  { bone: 'neck', limb: [[0, 0.68, 0.32], [0, 0.82, 0.48]], ra: 0.1, rb: 0.072, wide: 0.75, k: 0.07 },
  ...both([
    { bone: 'thighL', limb: [[0.08, 0.6, -0.31], [0.105, 0.43, -0.29]], ra: 0.105, rb: 0.07, wide: 0.75, k: 0.06 },
    { bone: 'armL', limb: [[0.085, 0.58, 0.3], [0.1, 0.45, 0.245]], ra: 0.07, rb: 0.05, wide: 0.8, k: 0.05 },
  ])];
/** The fleece: one deep cushion with loose lumps, open at face and legs. */
const FLEECE: Mass[] = [
  { bone: 'body', limb: [[0, 0.635, 0.2], [0, 0.635, -0.22]], ra: 0.235, rb: 0.245, wide: 0.92, k: 0.07 },
  { bone: 'body', ball: [0, 0.545, -0.03], r: [0.205, 0.175, 0.33], k: 0.08 },
  { bone: 'body', limb: [[0, 0.8, 0.2], [0, 0.805, -0.28]], ra: 0.075, rb: 0.08, wide: 1.6, k: 0.09 },
  { bone: 'chest', ball: [0, 0.6, 0.31], r: [0.185, 0.23, 0.165], k: 0.08 },
  { bone: 'hips', limb: [[0, 0.65, -0.26], [0, 0.63, -0.42]], ra: 0.225, rb: 0.165, wide: 0.95, k: 0.08 },
  { bone: 'neck', limb: [[0, 0.68, 0.32], [0, 0.835, 0.475]], ra: 0.165, rb: 0.115, wide: 0.88, k: 0.08 },
  ...both([
    { bone: 'thighL', limb: [[0.095, 0.6, -0.33], [0.12, 0.42, -0.31]], ra: 0.15, rb: 0.1, wide: 0.8, k: 0.07 },
    { bone: 'armL', limb: [[0.1, 0.58, 0.3], [0.115, 0.435, 0.25]], ra: 0.11, rb: 0.08, wide: 0.85, k: 0.06 },
  ])];
const REST: Mass[] = [
  // A single dark cell flickers against the pasture. Thicker socks read at both voxel distances.
  ...both([
    { bone: 'foreL', limb: [[0.108, 0.42, 0.25], [0.1, 0.255, 0.285]], ra: 0.066, rb: 0.053, k: 0.038, only: [2] },
    { bone: 'kneeL', limb: [[0.1, 0.264, 0.285], [0.1, 0.065, 0.286]], ra: 0.052, rb: 0.046, k: 0.016, only: [2] },
    { bone: 'shinL', limb: [[0.11, 0.415, -0.3], [0.1, 0.30, -0.415]], ra: 0.08, rb: 0.053, k: 0.04, only: [2] },
    { bone: 'hockL', limb: [[0.1, 0.292, -0.413], [0.1, 0.065, -0.4]], ra: 0.052, rb: 0.046, k: 0.016, only: [2] },
    { bone: 'foreL', limb: [[0.108, 0.45, 0.25], [0.1, 0.275, 0.285]], ra: 0.044, rb: 0.026, k: 0.04 },
    { bone: 'kneeL', limb: [[0.1, 0.27, 0.287], [0.1, 0.235, 0.289]], ra: 0.028, rb: 0.026, k: 0.025 },
    { bone: 'kneeL', limb: [[0.1, 0.23, 0.286], [0.1, 0.085, 0.286]], ra: 0.0205, rb: 0.0195, k: 0.015 },
    { bone: 'hoofFL', limb: [[0.1, 0.082, 0.288], [0.1, 0.042, 0.302]], ra: 0.024, rb: 0.026, k: 0.015 },
    { bone: 'shinL', limb: [[0.112, 0.44, -0.29], [0.1, 0.31, -0.41]], ra: 0.066, rb: 0.028, wide: 0.85, k: 0.045 },
    { bone: 'hockL', limb: [[0.1, 0.295, -0.42], [0.1, 0.25, -0.415]], ra: 0.028, rb: 0.026, k: 0.02 },
    { bone: 'hockL', ball: [0.1, 0.305, -0.44], r: [0.015, 0.026, 0.017], k: 0.02 },
    { bone: 'hockL', limb: [[0.1, 0.24, -0.413], [0.1, 0.085, -0.4]], ra: 0.0215, rb: 0.02, k: 0.015 },
    { bone: 'hoofHL', limb: [[0.1, 0.082, -0.397], [0.1, 0.042, -0.384]], ra: 0.024, rb: 0.026, k: 0.015 },
  ]),
  // Head: a long straight-nosed wedge carried level, narrow at the lips.
  { bone: 'head', ball: [0, 0.895, 0.535], r: [0.066, 0.064, 0.075], k: 0.03 },
  { bone: 'head', limb: [[0, 0.873, 0.56], [0, 0.79, 0.705]], ra: 0.061, rb: 0.04, wide: 0.96, k: 0.03 },
  { bone: 'head', limb: [[0, 0.905, 0.575], [0, 0.825, 0.7]], ra: 0.03, rb: 0.024, wide: 1.1, k: 0.03 },
  { bone: 'head', ball: [0.034, 0.835, 0.572], r: [0.03, 0.044, 0.052], mirror: true, k: 0.03 },
  { bone: 'head', ball: [0.04, 0.9, 0.592], r: [0.022, 0.016, 0.026], mirror: true, k: 0.02 },
  { bone: 'head', ball: [0, 0.785, 0.718], r: [0.037, 0.03, 0.03], k: 0.018 },
  { bone: 'jaw', limb: [[0, 0.822, 0.565], [0, 0.758, 0.69]], ra: 0.038, rb: 0.022, wide: 1.05, k: 0.025 },
  { bone: 'head', limb: [[0.012, 0.797, 0.755], [0.021, 0.805, 0.735]], ra: 0.005, rb: 0.006, mirror: true, k: 0.005, cut: true, only: [4, 5] },
];

const make = (shorn: boolean): AnimalSpec => ({
  id: shorn ? 'shorn' : 'sheep', label: 'Sheep', group: 'Farm animals', tags: ['sheep', 'farm'], places: ['forest'], roles: ['prey'], about: 'A dark-faced ewe.',
  bones: {
    body: [null, [0, 0.6, 0]], hips: ['body', [0, 0.64, -0.18]], chest: ['body', [0, 0.6, 0.16]],
    neck: ['chest', [0, 0.69, 0.32]], head: ['neck', [0, 0.87, 0.5]], crown: ['head', [0, 0.95, 0.5]], jaw: ['head', [0, 0.82, 0.575]],
    earL: ['head', [0.058, 0.905, 0.515]], earR: ['head', [-0.058, 0.905, 0.515]], tail1: ['hips', [0, 0.72, -0.48]], tail2: ['tail1', [0, 0.62, -0.53]],
    armL: ['chest', [0.09, 0.56, 0.32]], foreL: ['armL', [0.11, 0.44, 0.235]], kneeL: ['foreL', [0.1, 0.26, 0.288]], hoofFL: ['kneeL', [0.1, 0.075, 0.288]],
    armR: ['chest', [-0.09, 0.56, 0.32]], foreR: ['armR', [-0.11, 0.44, 0.235]], kneeR: ['foreR', [-0.1, 0.26, 0.288]], hoofFR: ['kneeR', [-0.1, 0.075, 0.288]],
    thighL: ['hips', [0.09, 0.62, -0.3]], shinL: ['thighL', [0.112, 0.44, -0.235]], hockL: ['shinL', [0.1, 0.28, -0.42]], hoofHL: ['hockL', [0.1, 0.075, -0.398]],
    thighR: ['hips', [-0.09, 0.62, -0.3]], shinR: ['thighR', [-0.112, 0.44, -0.235]], hockR: ['shinR', [-0.1, 0.28, -0.42]], hoofHR: ['hockR', [-0.1, 0.075, -0.398]],
  },
  flesh: [...(shorn ? SKIN : FLEECE), ...REST,
    ...(shorn ? [{ bone: 'tail1', limb: [[0, 0.72, -0.45], [0, 0.6, -0.52]], ra: 0.026, rb: 0.018, k: 0.03 }] as Mass[]
      : [{ bone: 'tail1', limb: [[0, 0.72, -0.5], [0, 0.6, -0.555]], ra: 0.055, rb: 0.045, k: 0.04 }, { bone: 'crown', ball: [0, 0.955, 0.505], r: [0.075, 0.05, 0.066], k: 0.02 }] as Mass[])],
  mouth: { head: 'head', jaw: 'jaw', hinge: [0, 0.808, 0.63], tip: [0, 0.768, 0.745], half: 0.034, gap: 0.0025, inside: '#5e3336' },
  hard: [
    { bone: 'earL', path: [[0.05, 0.905, 0.51], [0.095, 0.907, 0.503], [0.142, 0.89, 0.497], [0.175, 0.862, 0.5]], r: [0.017, 0.031, 0.029, 0.004], flat: 0.32, face: [0.2, -0.3, 0.93], scoop: 0.8, color: '$face', inside: '$cup', mirror: true, rough: 0.95, only: [4, 5] },
    { bone: 'earL', path: [[0.07, 0.9, 0.52], [0.17, 0.88, 0.52]], r: [0.02, 0.02], color: '$face', mirror: true, only: [2] },
    ...claw('hoofFL', 0.1, 0.306), ...claw('hoofHL', 0.1, -0.38),
  ],
  // The pupil of a sheep is a level bar in a yellow eye.
  eyes: [{ bone: 'head', at: [0.058, 0.876, 0.612], r: 0.0145, look: [0.92, 0.1, 0.42], out: 0.55, iris: '#c9a04a', pupil: 'bar', white: '#2a2320', lid: '$face', wide: 0.95, cube: 1.34, mirror: true, real: { r: 0.0145, out: 0.45, wide: 0.72, iris: '#b48b3e', white: '#231c18', lid: '$face' } }],
  hair: [],
  coats: { suffolk: { wool: '#efe6d3', under: '#d9cbb2', face: '#2f2a28', leg: '#2a2523', cup: '#6b5048', skin: '#ecd9c6' } },
  coat: ({ p, n, bone, c, level, edge, mottle }) => {
    const [x, y, z] = p, real = level === 5;
    if (!woolly(bone) && !bone.startsWith('tail')) {
      let k = rgb(c.face);
      if (level === 2) {
        if (/^(fore|shin|hock|knee)/.test(bone)) return mix('#6e5345', c.under, step(0.15, 0.29, y));
        if (bone === 'head' || bone === 'jaw') {
          k = mix('#826e65', '#c39c85', step(0.665, 0.727, z));
          if (z > 0.729 && y < 0.858) k = rgb('#82554b');
        }
      }
      if (real) k = mix(shade(k, 0.85 + 0.5 * noise(x * 30, y * 20, z * 30)), '#57493f', 0.4 * step(0.62, 0.8, z) + 0.25 * step(0.25, 0.05, y));
      if (/^(head|jaw)$/.test(bone)) k = mix(k, '#141010', edge(0.008, 0.004, Math.hypot(Math.abs(x) - 0.019, y - 0.803)) * step(0.735, 0.742, z));
      // Wool runs a little way down the thigh and the upper arm.
      return shade(k, mottle(12, 0.06));
    }
    let k = mix(c.wool, c.under, real ? step(0.62, 0.35, y) * 0.7 : edge(0.52, 0.46, y) * 0.55);
    if (shorn) k = mix(c.skin, c.under, 0.25 + 0.3 * noise(x * 8, y * 14, z * 8));
    if (real && !shorn) {
      // Locks: tight clumps with darker partings, and the meadow in the wool of the belly.
      k = shade(k, 0.8 + 0.3 * clouds([x, y, z], 26));
      k = mix(k, '#9a8260', 0.6 * step(0.6, 0.3, y) * step(0.35, 0.7, noise(x * 13, y * 11, z * 13)));
    } else if (real) k = shade(k, 0.93 + 0.12 * Math.sin((z + 0.35 * y) * 150));
    // Toon: painted curls.
    if (level === 4 && !shorn) k = shade(k, 1 - 0.09 * edge(0.55, 0.62, noise(x * 13, y * 13, z * 13)));
    return shade(k, mottle(6, 0.05));
  },
  net: shorn ? 0.026 : 0.03, crisp: 1, fine: [{ at: [0, 0.84, 0.64], r: 0.15 }, { at: [0.055, 0.876, 0.61], r: 0.04, times: 2 }, { at: [-0.055, 0.876, 0.61], r: 0.04, times: 2 }, { at: [0, 0.785, 0.725], r: 0.05, times: 2 },
    ...[0.1, -0.1].flatMap(x => [{ at: [x, 0.16, 0.29] as V3, r: 0.17 }, { at: [x, 0.19, -0.41] as V3, r: 0.19 }])],
  bare: (_p, bone) => !woolly(bone), surface: 'fur', grain: 6, rough: 0.95, coatLength: 0, facets: [], blocks: [], pixel: 0.0625,
  voxel: 0.04, stiff: [['body', 'hips', 'chest'], ['kneeL', 'hoofFL'], ['hockL', 'hoofHL'], ['head', 'crown'], ['tail1', 'tail2']], toon: { head: 1.16 },
  motion: {
    kind: 'walker', chest: 'chest', hips: 'hips', neck: ['neck'], head: 'head', jaw: 'jaw', ears: ['earL', 'earR'], tail: ['tail1', 'tail2'], tailSwing: 5, breath: 2.6,
    legs: [
      { id: 'HL', bones: ['thighL', 'shinL', 'hockL', 'hoofHL'], pole: [0, 0, 1], beat: [0, 0.1] }, { id: 'FL', bones: ['armL', 'foreL', 'kneeL', 'hoofFL'], pole: [0, 0, -1], beat: [0.25, 0.55] },
      { id: 'HR', bones: ['thighR', 'shinR', 'hockR', 'hoofHR'], pole: [0, 0, 1], beat: [0.5, 0.24] }, { id: 'FR', bones: ['armR', 'foreR', 'kneeR', 'hoofFR'], pole: [0, 0, -1], beat: [0.75, 0.68] }],
    walk: { speed: 1, duty: 0.64, stroke: 0.36, lift: 0.05, bob: 0.008, rock: 1, flex: 1, dip: 0.015, nod: 5, reach: 6, sway: 2 },
    run: { speed: 4.6, duty: 0.34, stroke: 0.5, lift: 0.11, bob: 0.04, rock: 7, flex: 8, dip: 0.02, nod: -6, reach: 8, sway: 1 },
    clips: {
      attack: { seconds: 0.8, strike: 0.42, keys: [{ t: 0 }, { t: 0.24, move: [0, -0.02, -0.1], bones: { neck: [24, 0, 0], head: [28, 0, 0] } }, { t: 0.42, way: 'fall', move: [0, -0.02, 0.16], bones: { neck: [30, 0, 0], head: [30, 0, 0] } }, { t: 1 }] },
      rest: restClip(LEG), fall: fallClip(LEG), hurt: hurtClip(LEG), eat: eatClip(LEG, 88, 0.04),
      call: { seconds: 1.3, keys: [{ t: 0 }, { t: 0.25, bones: { neck: [-8, 0, 0], head: [-14, 0, 0], jaw: [18, 0, 0] } }, { t: 0.4, bones: { neck: [-8, 0, 0], head: [-12, 0, 0], jaw: [12, 0, 0] } }, { t: 0.55, bones: { neck: [-8, 0, 0], head: [-14, 0, 0], jaw: [18, 0, 0] } }, { t: 1 }] },
    },
  },
  points: { mouth: { bone: 'head', at: [0, 0.78, 0.76] }, back: { bone: 'chest', at: [0, 0.87, 0.1] } },
  body: { radius: 0.24, height: 1, length: 1.3 },
});
export const spec = make(false), shorn = make(true);
