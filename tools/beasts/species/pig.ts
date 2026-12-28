/** Pig: a long low barrel on short legs, big leaf ears, a flat wet snout. Pink skin under thin pale bristles. */
import { eatClip, fallClip, hurtClip, restClip } from '../playdrop/core/clips';
import { add, lerp, mix, noise, rgb, shade, step, type RGB, type V3 } from '../playdrop/core/math';
import type { AnimalSpec, Hard, Level, Mass } from '../playdrop/core/types';

const LEG = { leg: 0.44, sink: 0.27, fold: 'hooves' as const };
const only = (levels: Level[], list: Mass[]): Mass[] => list.map(m => ({ ...m, only: levels }));
const both = (list: Mass[]): Mass[] => list.map(m => ({ ...m, mirror: true }));
/** The snout: a disc that looks ahead and a little down. */
const DISC: V3 = [0, 0.522, 1.045], AHEAD: V3 = [0, -0.2, 0.98];
const claw = (bone: string, x: number, z: number): Hard[] => [
  ...[-0.02, 0.02].map((o): Hard => ({ bone, path: [[x + o * 0.8, 0.055, z - 0.004], [x + o * 0.95, 0.028, z + 0.01], [x + o * 1.05, 0, z + 0.02]], r: [0.022, 0.028, 0.031], flat: 0.6, face: [1, 0, 0], color: ['#a88470', '#6d5447', '#4c3a31'], mirror: true, rough: 0.5, sides: 8, only: [4, 5] })),
  ...[-0.018, 0.018].map((o): Hard => ({ bone, path: [[x + o, 0.092, z - 0.034], [x + o * 1.1, 0.078, z - 0.046], [x + o * 1.1, 0.066, z - 0.047]], r: [0.009, 0.0095, 0.004], color: ['#8b6c5c', '#5c473c'], mirror: true, rough: 0.5, sides: 6, only: [5] })),
  { bone, path: [[x, 0.05, z], [x, 0, z]], r: [0.045, 0.045], color: '#6d5447', mirror: true, only: [2] }];

const long: AnimalSpec = {
  id: 'pig', label: 'Pig', group: 'Farm animals', tags: ['pig', 'farm'], places: ['forest'], roles: ['prey'], about: 'A pink pig.',
  bones: {
    body: [null, [0, 0.58, 0]], hips: ['body', [0, 0.62, -0.2]], chest: ['body', [0, 0.58, 0.2]],
    neck: ['chest', [0, 0.63, 0.42]], head: ['neck', [0, 0.66, 0.66]], jaw: ['head', [0, 0.545, 0.76]],
    earL: ['head', [0.085, 0.765, 0.74]], earR: ['head', [-0.085, 0.765, 0.74]],
    tail1: ['hips', [0, 0.7, -0.62]], tail2: ['tail1', [0.0, 0.665, -0.685]], tail3: ['tail2', [0.02, 0.61, -0.69]],
    armL: ['chest', [0.12, 0.52, 0.4]], foreL: ['armL', [0.145, 0.4, 0.31]], kneeL: ['foreL', [0.14, 0.225, 0.36]], hoofFL: ['kneeL', [0.138, 0.085, 0.36]],
    armR: ['chest', [-0.12, 0.52, 0.4]], foreR: ['armR', [-0.145, 0.4, 0.31]], kneeR: ['foreR', [-0.14, 0.225, 0.36]], hoofFR: ['kneeR', [-0.138, 0.085, 0.36]],
    thighL: ['hips', [0.11, 0.6, -0.38]], shinL: ['thighL', [0.145, 0.42, -0.3]], hockL: ['shinL', [0.135, 0.25, -0.5]], hoofHL: ['hockL', [0.132, 0.085, -0.475]],
    thighR: ['hips', [-0.11, 0.6, -0.38]], shinR: ['thighR', [-0.145, 0.42, -0.3]], hockR: ['shinR', [-0.135, 0.25, -0.5]], hoofHR: ['hockR', [-0.132, 0.085, -0.475]],
  },
  flesh: [
    // Trunk: a long barrel, the back arched, the belly low and full.
    { bone: 'body', limb: [[0, 0.585, 0.28], [0, 0.6, -0.24]], ra: 0.218, rb: 0.232, wide: 0.93, k: 0.06 },
    { bone: 'body', ball: [0, 0.45, -0.02], r: [0.215, 0.175, 0.44], k: 0.1 },
    { bone: 'body', limb: [[0, 0.755, 0.2], [0, 0.79, -0.12]], ra: 0.07, rb: 0.075, wide: 1.5, k: 0.1 },
    { bone: 'hips', limb: [[0, 0.785, -0.12], [0, 0.72, -0.5]], ra: 0.075, rb: 0.07, wide: 1.5, k: 0.1 },
    { bone: 'chest', ball: [0, 0.57, 0.38], r: [0.185, 0.225, 0.19], k: 0.08 },
    { bone: 'hips', limb: [[0, 0.62, -0.26], [0, 0.6, -0.5]], ra: 0.218, rb: 0.15, wide: 0.95, k: 0.09 },
    ...both([
      { bone: 'hips', ball: [0.1, 0.62, -0.5], r: [0.1, 0.15, 0.12], k: 0.08 },
      { bone: 'chest', limb: [[0.09, 0.72, 0.34], [0.135, 0.52, 0.42]], ra: 0.07, rb: 0.075, k: 0.08 },
      { bone: 'thighL', limb: [[0.105, 0.62, -0.4], [0.15, 0.42, -0.36]], ra: 0.155, rb: 0.1, wide: 0.78, k: 0.08 },
      { bone: 'armL', limb: [[0.12, 0.55, 0.39], [0.147, 0.41, 0.335]], ra: 0.098, rb: 0.075, wide: 0.86, k: 0.07 },
      { bone: 'foreL', limb: [[0.145, 0.4, 0.33], [0.14, 0.245, 0.358]], ra: 0.066, rb: 0.041, k: 0.05 },
      { bone: 'kneeL', limb: [[0.14, 0.235, 0.36], [0.139, 0.2, 0.362]], ra: 0.041, rb: 0.038, k: 0.03 },
      { bone: 'kneeL', limb: [[0.139, 0.2, 0.36], [0.138, 0.095, 0.358]], ra: 0.033, rb: 0.031, k: 0.02 },
      { bone: 'hoofFL', limb: [[0.138, 0.09, 0.362], [0.138, 0.05, 0.374]], ra: 0.035, rb: 0.036, k: 0.02 },
      { bone: 'shinL', limb: [[0.148, 0.43, -0.34], [0.137, 0.275, -0.48]], ra: 0.09, rb: 0.042, wide: 0.88, k: 0.06 },
      { bone: 'hockL', limb: [[0.135, 0.265, -0.5], [0.134, 0.22, -0.495]], ra: 0.038, rb: 0.037, k: 0.03 },
      { bone: 'hockL', ball: [0.135, 0.275, -0.524], r: [0.02, 0.03, 0.022], k: 0.025 },
      { bone: 'hockL', limb: [[0.134, 0.215, -0.492], [0.132, 0.095, -0.478]], ra: 0.033, rb: 0.031, k: 0.02 },
      { bone: 'hoofHL', limb: [[0.132, 0.09, -0.474], [0.132, 0.05, -0.46]], ra: 0.035, rb: 0.036, k: 0.02 },
    ]),
    // Neck runs into the head without a waist; the jowl hangs under it.
    { bone: 'neck', limb: [[0, 0.62, 0.42], [0, 0.645, 0.68]], ra: 0.195, rb: 0.145, wide: 0.88, k: 0.08 },
    { bone: 'neck', ball: [0, 0.49, 0.66], r: [0.135, 0.1, 0.14], k: 0.08 },
    { bone: 'neck', limb: [[0, 0.755, 0.42], [0, 0.755, 0.66]], ra: 0.06, rb: 0.055, k: 0.09 },
    // Head: a wedge with a dished face, cheeks like cushions, and the snout on its end.
    { bone: 'head', ball: [0, 0.69, 0.745], r: [0.115, 0.105, 0.105], k: 0.05 },
    { bone: 'head', limb: [[0, 0.615, 0.79], [0, 0.545, 0.95]], ra: 0.105, rb: 0.074, wide: 1.08, k: 0.05 },
    { bone: 'head', ball: [0.078, 0.575, 0.765], r: [0.07, 0.088, 0.1], mirror: true, k: 0.05 },
    { bone: 'head', ball: [0.052, 0.698, 0.815], r: [0.036, 0.026, 0.04], mirror: true, k: 0.035 },
    ...only([4, 5], [
      { bone: 'head', limb: [[0, 0.542, 0.955], [0, 0.53, 0.988]], ra: 0.068, rb: 0.071, wide: 1.06, k: 0.016 },
      // Folds behind the snout.
      { bone: 'head', limb: [[-0.055, 0.618, 0.93], [0.055, 0.618, 0.93]], ra: 0.006, rb: 0.006, k: 0.012, cut: true },
      { bone: 'head', limb: [[-0.055, 0.64, 0.89], [0.055, 0.64, 0.89]], ra: 0.005, rb: 0.005, k: 0.012, cut: true }]),
    // The snout is a plate: flat in front, wider than the muzzle behind it, with two deep holes.
    ...only([4, 5], [
      { bone: 'head', ball: [0, 0.53, 1.079], r: [0.074, 0.064, 0.021], k: 0.005 },
      { bone: 'head', limb: [[0.0285, 0.533, 1.125], [0.027, 0.535, 1.088]], ra: 0.0135, rb: 0.0105, mirror: true, k: 0.004, cut: true }]),
    ...only([2], [{ bone: 'head', limb: [[0, 0.54, 0.93], [0, 0.53, 1.0]], ra: 0.08, rb: 0.08, k: 0.005 }]),
    { bone: 'jaw', limb: [[0, 0.505, 0.77], [0, 0.466, 0.93]], ra: 0.066, rb: 0.04, wide: 1.15, k: 0.035 },
    { bone: 'tail1', limb: [[0, 0.715, -0.6], [0, 0.668, -0.685]], ra: 0.03, rb: 0.017, k: 0.03 },
    { bone: 'tail2', limb: [[0, 0.668, -0.685], [0.024, 0.615, -0.692]], ra: 0.016, rb: 0.012, k: 0.012 },
    { bone: 'tail3', limb: [[0.024, 0.615, -0.692], [0.05, 0.6, -0.72]], ra: 0.012, rb: 0.01, k: 0.01 },
    { bone: 'tail3', limb: [[0.05, 0.6, -0.72], [0.04, 0.64, -0.745]], ra: 0.01, rb: 0.009, k: 0.008 },
    { bone: 'tail3', limb: [[0.04, 0.64, -0.745], [0.0, 0.625, -0.74]], ra: 0.009, rb: 0.008, k: 0.008 },
  ],
  mouth: { head: 'head', jaw: 'jaw', hinge: [0, 0.515, 0.845], tip: [0, 0.482, 1.01], half: 0.062, gap: 0.004, inside: '#a1525a' },
  hard: [
    ...[4, 5].map((l): Hard => ({ bone: 'earL', path: [[0.075, 0.74, 0.735], [0.105, 0.8, 0.742], [0.14, 0.86, 0.758], [0.17, 0.908, 0.785], [0.19, 0.935, 0.82]], r: [0.05, 0.078, 0.078, 0.052, 0.008], flat: 0.2, face: [0.45, -0.2, 0.87], scoop: 0.7, color: '$ear', inside: '$cup', mirror: true, rough: 0.9, only: [l as Level] })),
    { bone: 'earL', path: [[0.09, 0.79, 0.76], [0.13, 0.9, 0.79]], r: [0.06, 0.05], flat: 0.5, face: [0.3, 0, 1], color: '$ear', inside: '$cup', mirror: true, only: [2] },
    { bone: 'head', path: [[0.046, 0.535, 1.062], [0.046, 0.535, 1.083]], r: [0.020, 0.020], color: '#622f38', mirror: true, only: [2] },
    ...claw('hoofFL', 0.138, 0.376), ...claw('hoofHL', 0.132, -0.458),
  ],
  eyes: [{ bone: 'head', at: [0.094, 0.672, 0.835], r: 0.016, look: [0.9, 0.12, 0.55], out: 0.5, iris: '#3a2418', white: '#e8d8d0', lid: '$lid', wide: 0.8, cube: 1.52, mirror: true,
    real: { r: 0.0155, out: 0.42, wide: 0.62, iris: '#33251c', white: '#5d4a42' } }],
  hair: [
    { only: [5], where: (p, n, b) => /^(neck|chest|body|hips)$/.test(b) && Math.abs(p[0]) < 0.05 && n[1] > 0.5 ? step(0.05, 0.0, Math.abs(p[0])) * 0.8 : 0, length: 0.045, width: 0.003, lift: 0.3, thick: 2600, lie: [0, 0, -1], color: (_p, t, r): RGB => shade('#d9bfa8', 0.8 + 0.3 * t + (r - 0.5) * 0.2) },
    { where: (_p, _n, b) => b === 'tail3' ? 0.7 : 0, only: [5], length: 0.05, width: 0.003, lift: 0.2, thick: 9000, lie: [0, -1, -0.4], color: (_p, t): RGB => shade('#cdb29c', 0.8 + 0.3 * t) },
  ],
  coats: { pink: { side: '#e7a79a', back: '#dd9a8c', belly: '#edb8aa', snout: '#d98a86', ear: '#dd968b', cup: '#c9736f', lid: '#c98577', leg: '#dd9f90' } },
  coat: ({ p, n, bone, c, level, edge, mottle }) => {
    const [x, y, z] = p, real = level === 5;
    let k = mix(c.side, c.back, real ? step(0.62, 0.8, y) : step(0.3, 0.95, n[1]));
    k = mix(k, c.belly, (real ? step(0.5, 0.36, y) : edge(0.46, 0.4, y)) * 0.8);
    if (/^(head|jaw)$/.test(bone)) {
      k = mix(k, c.snout, (real ? step(0.99, 1.03, z - (y - 0.53) * 0.2) : level === 4 ? edge(1.03, 1.045, z) : edge(1.0, 1.015, z)) * 0.9);
      if (level === 4) k = mix(k, '#5a2a2b', edge(0.0165, 0.0135, Math.hypot((Math.abs(x) - 0.028) * 1.1, y - 0.5335)) * step(0.98, 1.0, z));
    }
    if (level === 2) {
      if (bone === 'head' && z > 0.985) k = mix(k, '#d66473', 0.72);
      if (bone === 'head') k = mix(k, '#ec777b', 0.46 * step(0.085, 0.035, Math.hypot(z - 0.813, y - 0.603)));
      if (bone === 'body') k = mix(k, '#bc6a61', 0.38 * step(0.77, 0.93, noise(x * 10, y * 11, z * 7)));
    }
    if (bone.startsWith('ear')) k = rgb(c.ear);
    if (real) {
      // Skin, not plush: blood shows at ears, snout and legs, and the farmyard on everything below.
      k = shade(k, 0.97 + 0.1 * (noise(x * 9, y * 9, z * 9) - 0.5));
      k = mix(k, '#c9746a', 0.3 * step(0.45, 0.8, noise(x * 5 + 7, y * 6, z * 5)));
      k = mix(k, '#efd9c9', 0.35 * step(0.3, 0.9, n[1]));
      k = mix(k, '#7a5a43', step(0.42, 0.04, y) * (0.25 + 0.6 * step(0.35, 0.7, noise(x * 11, y * 9, z * 11 + 3))));
      k = mix(k, '#86654c', 0.55 * step(0.56, 0.74, noise(x * 4 + 1, y * 7, z * 4 + 9)) * step(0.72, 0.5, y));
      if (bone === 'head' || bone === 'jaw') {
        // The snout comes last, for it is licked clean: raw and damp, darker toward its rim, the holes painted down to their floor.
        k = mix(k, mix('#dc8a82', '#bd6a64', step(0.045, 0.072, Math.hypot(x, (y - 0.53) * 1.15))), step(1.03, 1.055, z));
        k = mix(k, '#2c1012', step(0.0165, 0.0115, Math.hypot((Math.abs(x) - 0.028) * 1.1, y - 0.5335)) * step(0.98, 1.0, z));
      }
    }
    return shade(k, mottle(7, 0.05));
  },
  net: 0.03, crisp: 1, fine: [{ at: [0, 0.6, 0.9], r: 0.22 }, { at: [0, 0.53, 1.02], r: 0.11, times: 2 }, { at: [0, 0.53, 1.09], r: 0.085, times: 3 }, { at: [0.085, 0.67, 0.84], r: 0.045, times: 2 }, { at: [-0.085, 0.67, 0.84], r: 0.045, times: 2 }, { at: [0, 0.65, -0.68], r: 0.12, times: 2 },
    ...[0.138, -0.138].flatMap(x => [{ at: [x, 0.13, 0.36] as V3, r: 0.13 }, { at: [x, 0.17, -0.48] as V3, r: 0.17 }])],
  bare: () => true, surface: 'skin', grain: 5, rough: 0.6, coatLength: 0, facets: [], blocks: [], pixel: 0.0625,
  voxel: 0.04, stiff: [['body', 'hips', 'chest'], ['kneeL', 'hoofFL'], ['hockL', 'hoofHL']], toon: { head: 1.14 },
  motion: {
    kind: 'walker', chest: 'chest', hips: 'hips', neck: ['neck'], head: 'head', jaw: 'jaw', ears: ['earL', 'earR'], tail: ['tail1', 'tail2', 'tail3'], tailSwing: 14, breath: 2.8,
    legs: [
      { id: 'HL', bones: ['thighL', 'shinL', 'hockL', 'hoofHL'], pole: [0, 0, 1], beat: [0, 0.1] }, { id: 'FL', bones: ['armL', 'foreL', 'kneeL', 'hoofFL'], pole: [0, 0, -1], beat: [0.25, 0.55] },
      { id: 'HR', bones: ['thighR', 'shinR', 'hockR', 'hoofHR'], pole: [0, 0, 1], beat: [0.5, 0.24] }, { id: 'FR', bones: ['armR', 'foreR', 'kneeR', 'hoofFR'], pole: [0, 0, -1], beat: [0.75, 0.68] }],
    walk: { speed: 0.9, duty: 0.64, stroke: 0.32, lift: 0.045, bob: 0.008, rock: 1, flex: 1, dip: 0.012, nod: 4, reach: 6, sway: 3 },
    run: { speed: 4.2, duty: 0.36, stroke: 0.46, lift: 0.09, bob: 0.03, rock: 6, flex: 7, dip: 0.02, nod: -6, reach: 6, sway: 1.5, tail: 20 },
    clips: {
      attack: { seconds: 0.8, strike: 0.4, keys: [{ t: 0 }, { t: 0.22, move: [0, -0.03, -0.08], bones: { neck: [16, 0, 0], head: [8, 0, 0] } }, { t: 0.42, way: 'snap', move: [0, 0.01, 0.14], bones: { neck: [-16, 0, 0], head: [-10, 0, 8], jaw: [18, 0, 0] } }, { t: 1 }] },
      rest: restClip(LEG), fall: fallClip(LEG), hurt: hurtClip(LEG),
      // Rooting: the snout goes along the ground and shoves.
      eat: eatClip(LEG, 44, 0.12),
      call: { seconds: 1.1, keys: [{ t: 0 }, { t: 0.3, bones: { neck: [-12, 0, 0], head: [-12, 0, 0], jaw: [22, 0, 0], ear: [-12, 0, 0] } }, { t: 0.6, bones: { neck: [-14, 0, 0], head: [-14, 0, 0], jaw: [14, 0, 0] } }, { t: 1 }] },
    },
  },
  points: { mouth: { bone: 'head', at: add(DISC, AHEAD) }, back: { bone: 'chest', at: [0, 0.83, lerp(0, 0.1, 0.5)] } },
  body: { radius: 0.24, height: 0.92, length: 1.75 },
};

/** The face was drawn with a snout as long as a boar's. Everything ahead of the eyes comes back by a third. */
const FROM = 0.79, SHARE = 0.64;
const back = ([x, y, z]: V3): V3 => [x, y, z > FROM ? FROM + (z - FROM) * SHARE : z], ahead = ([x, y, z]: V3): V3 => [x, y, z > FROM ? FROM + (z - FROM) / SHARE : z];
const face = (bone: string): boolean => bone === 'head' || bone === 'jaw' || bone.startsWith('ear');
export const spec: AnimalSpec = {
  ...long,
  flesh: long.flesh.map(m => (face(m.bone) ? { ...m, ...(m.ball && { ball: back(m.ball) }), ...(m.limb && { limb: [back(m.limb[0]), back(m.limb[1])] as [V3, V3] }) } : m)),
  hard: long.hard!.map(h => (h.bone === 'head' || h.bone === 'jaw' ? { ...h, path: h.path.map(back) } : h)),
  eyes: long.eyes!.map(e => ({ ...e, at: back(e.at), ...(e.real?.at && { real: { ...e.real, at: back(e.real.at) } }) })),
  mouth: { ...long.mouth!, hinge: back(long.mouth!.hinge), tip: back(long.mouth!.tip) },
  coat: s => long.coat({ ...s, p: face(s.bone) ? ahead(s.p) : s.p }),
  fine: long.fine!.map(f => ({ ...f, at: back(f.at) })),
  points: { ...long.points, mouth: { bone: 'head', at: back(long.points.mouth.at) } },
};
