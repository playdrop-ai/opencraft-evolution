/** Cow. A Holstein by default; the same build as a brown Jersey and as a shaggy Highland. */
import { hurtClip } from './core/clips';
import { add, cross, lerp, mix, mixV, mul, noise, norm, rgb, sub, shade, step, type RGB, type V3 } from './core/math';
import type { AnimalSpec, Colors, Hard, Level, Mass } from './core/types';
import { walker } from './core/walker';

// The head hangs at an angle, so it is written in its own frame: x to the left, `up` out of the face, `s` from the poll to the lips.
const POLL: V3 = [0, 1.49, 1.2], TILT = 48, SIN = Math.sin(TILT * Math.PI / 180), COS = Math.cos(TILT * Math.PI / 180), BIG = 1.13;
const H = (x: number, up: number, s: number): V3 => [x * BIG, POLL[1] + (up * COS - s * SIN) * BIG, POLL[2] + (up * SIN + s * COS) * BIG];
const face = ([, y, z]: V3): [number, number] => { const a = y - POLL[1], b = z - POLL[2]; return [(a * COS + b * SIN) / BIG, (b * COS - a * SIN) / BIG]; };
/** A place beside the poll, upright: for horns and ears. */
const W = (x: number, y: number, z: number): V3 => [x, POLL[1] + y, POLL[2] + z];
/** The middle line of the ear, and the way its hollow looks. */
const EAR = [W(0.08, -0.07, -0.025), W(0.16, -0.068, -0.05), W(0.24, -0.082, -0.08), W(0.31, -0.115, -0.105), W(0.36, -0.16, -0.12)], FACE: V3 = [0.3, -0.35, 1];
/** Lifelike ears are larger, stand out sideways and a little back and down, and turn the hollow so far outwards that it shows from the side as well. */
const EAR5 = [W(0.082, -0.06, -0.02), W(0.17, -0.054, -0.062), W(0.255, -0.074, -0.114), W(0.328, -0.114, -0.16), W(0.378, -0.164, -0.19)], WIDE5 = [0.03, 0.064, 0.076, 0.058, 0.009], FACE5: V3 = [0.72, -0.3, 0.68];
/** Long hairs of the ear lie from both rims into the hollow, where the skin shows only deep between them. */
const earHair = (): Hard[] => [[0.35, 0.86, 0.34], [0.8, 0.94, 0.46], [1.2, 0.88, 0.26], [1.65, 0.95, 0.5], [2.1, 0.9, 0.3], [2.5, 0.92, 0.42]].flatMap(([f, from, to]) => [-1, 1].map((e): Hard => {
  const spot = (k: number): V3 => { const n = Math.min(3, Math.floor(k)); return mixV(EAR5[n], EAR5[n + 1], k - n); }, out = norm(FACE5), k0 = f + (e > 0 ? 0.2 : 0);
  const place = (k: number, x: number, up: number): V3 => { const q = Math.min(3.8, k), n = Math.floor(q), over = norm(cross(sub(spot(Math.min(3.9, q + 0.3)), spot(q - 0.1)), FACE5)); return add(spot(q), add(mul(over, x * lerp(WIDE5[n], WIDE5[n + 1], q - n) * e), mul(out, up))); };
  return { bone: 'earL', path: [place(k0, from, 0.004), place(k0 + 0.55, lerp(from, to, 0.5), 0.012), place(k0 + 1.2, to, 0.003)], r: [0.012, 0.0105, 0.001], flat: 0.3, face: FACE5, sides: 4, color: ['$ear', '$hairs', '$hollow'], mirror: true, rough: 0.95, only: [5] };
}));
const skull = (x: number, up: number, s: number, r: V3, k: number, more: Partial<Mass> = {}): Mass => ({ bone: 'head', ball: H(x, up, s), r: [r[0] * BIG, r[1] * BIG, r[2] * BIG], turn: [TILT, 0, 0], k, ...more });

/** Holstein: large black maps on white, placed by hand and different on each flank. y, z, height, length and side (0 = both). */
const MAPS: [number, number, number, number, number][] = [
  [1.27, 0.98, 0.25, 0.32, 0],
  // Near side: a tall one that runs down over the shoulder, a broad saddle with a lobe on the flank, one from the rump down the thigh.
  [1.12, 0.45, 0.33, 0.13, 1], [1.27, -0.06, 0.25, 0.27, 1], [1.05, -0.2, 0.19, 0.15, 1], [0.98, 0.32, 0.14, 0.11, 1], [1.24, -0.68, 0.2, 0.18, 1], [0.95, -0.6, 0.2, 0.12, 1],
  // Far side.
  [1.3, 0.33, 0.2, 0.22, -1], [1.04, 0.02, 0.22, 0.17, -1], [1.24, -0.28, 0.24, 0.2, -1], [1.14, -0.68, 0.34, 0.14, -1]];
const black = ([x, y, z]: V3, fine: number): number => {
  let most = 0;
  const wave = (noise(x * 4 + 3, y * 5, z * 5) - 0.5) * 0.65 + (noise(x * 10, y * 11, z * 11) - 0.5) * 0.16 * fine;
  // A map of one flank ends in a curve just over the spine.
  for (const [cy, cz, h, l, side] of MAPS) most = Math.max(most, 1.5 - Math.hypot((y - cy) / h, (z - cz) / l) + wave - Math.max(0, -side * x) * 7);
  return most;
};
/** Lifelike maps: the same places as one calm, gently wavy line. Metres from the border, over 0 inside the black; maps that meet melt together. */
const maps = ([x, y, z]: V3): number => {
  const bay = (o: number, size: number): number => noise(x * size + o, y * size, z * size + o) - 0.5, wave = (noise(x * 4 + 3, y * 5, z * 5) - 0.5) * 0.65;
  const v = y + bay(9, 5) * 0.06, w = z + bay(31, 5) * 0.06;
  let most = -1;
  for (const [cy, cz, h, l, side] of MAPS) {
    const f = Math.max(0.05, Math.hypot((v - cy) / h, (w - cz) / l)), d = (1 - f + wave - Math.max(0, -side * x) * 7) * Math.max(l * 0.5, Math.hypot(v - cy, w - cz) / f);
    most = Math.max(most, d) + Math.max(0, 0.07 - Math.abs(most - d)) ** 2 / 0.28;
  }
  return most;
};
/** How black the lifelike coat is, 0 to 1: short hair of both colours mixes over three centimetres. */
const blackness = (p: V3): number => step(-0.016, 0.016, maps(p) - cleft(p) * 0.3);
/** White cleft of the rump beside the tail, 0 to 1. */
const cleft = ([x, y, z]: V3): number => step(-0.58, -0.7, z) * step(0.05, -0.03, Math.abs(x) - lerp(0.13, 0.055, step(0.95, 1.15, y)));
/** Under 1 on the bare skin of the udder. */
const onUdder = ([x, y, z]: V3): number => Math.hypot(x / 0.165, (y - 0.62) / 0.16, (z + 0.46) / 0.215);
/** The same levels for a group of masses. */
const at = (only: Level[], list: Mass[]): Mass[] => list.map(m => ({ ...m, only }));
const SMOOTH: Level[] = [3, 4, 5];
const shaggy = (c: Colors): boolean => !!c.shag;
/** Lifelike legs: bone and cord under tight skin. Flat knee with the pea bone behind it, slim cannon with the tendon as a second bar, sharp point of the hock. */
const REAL_LEGS: Mass[] = ([
  { bone: 'foreL', limb: [[0.186, 0.84, 0.44], [0.177, 0.47, 0.512]], ra: 0.094, rb: 0.043, k: 0.05 },
  // Forearm: the muscle in front and outside bulges below the elbow and runs out above the knee.
  { bone: 'foreL', limb: [[0.204, 0.8, 0.49], [0.186, 0.56, 0.528]], ra: 0.078, rb: 0.036, k: 0.05 },
  { bone: 'foreL', limb: [[0.19, 0.8, 0.38], [0.178, 0.56, 0.47]], ra: 0.062, rb: 0.026, k: 0.05 },
  { bone: 'kneeL', limb: [[0.176, 0.47, 0.522], [0.174, 0.375, 0.524]], ra: 0.05, rb: 0.047, wide: 1.06, k: 0.04 },
  { bone: 'kneeL', ball: [0.172, 0.43, 0.47], r: [0.028, 0.045, 0.026], k: 0.03 },
  { bone: 'kneeL', limb: [[0.174, 0.37, 0.516], [0.17, 0.18, 0.52]], ra: 0.043, rb: 0.039, k: 0.03 },
  { bone: 'kneeL', limb: [[0.172, 0.4, 0.47], [0.17, 0.18, 0.472]], ra: 0.023, rb: 0.024, k: 0.015 },
  { bone: 'hoofFL', ball: [0.17, 0.162, 0.506], r: [0.047, 0.04, 0.054], k: 0.02 },
  { bone: 'hoofFL', limb: [[0.17, 0.15, 0.525], [0.17, 0.085, 0.556]], ra: 0.039, rb: 0.05, k: 0.02 },
  { bone: 'thighL', ball: [0.205, 0.83, -0.36], r: [0.075, 0.1, 0.075], k: 0.07 },
  { bone: 'shinL', limb: [[0.185, 0.8, -0.49], [0.172, 0.56, -0.732]], ra: 0.106, rb: 0.042, wide: 0.86, k: 0.05 },
  { bone: 'shinL', limb: [[0.17, 0.78, -0.665], [0.17, 0.62, -0.792]], ra: 0.056, rb: 0.026, wide: 0.8, k: 0.035 },
  { bone: 'hockL', limb: [[0.17, 0.54, -0.768], [0.17, 0.45, -0.772]], ra: 0.048, rb: 0.046, k: 0.02 },
  { bone: 'hockL', ball: [0.17, 0.558, -0.812], r: [0.028, 0.055, 0.034], k: 0.035 },
  { bone: 'hockL', limb: [[0.17, 0.44, -0.772], [0.17, 0.18, -0.754]], ra: 0.038, rb: 0.034, k: 0.02 },
  { bone: 'hockL', limb: [[0.17, 0.5, -0.818], [0.17, 0.18, -0.803]], ra: 0.02, rb: 0.02, k: 0.012 },
  { bone: 'hoofHL', ball: [0.17, 0.162, -0.77], r: [0.047, 0.04, 0.054], k: 0.02 },
  { bone: 'hoofHL', limb: [[0.17, 0.15, -0.752], [0.17, 0.085, -0.719]], ra: 0.039, rb: 0.05, k: 0.02 },
] as Mass[]).map(m => ({ ...m, mirror: true }));
/** Two claws side by side; in fine voxels one hoof, two cubes wide and three long. */
const claw = (bone: string, x: number, z: number, cube: number): Hard[] => [...[-0.036, 0.036].map((o): Hard => ({
  bone, path: [[x + o * 0.8, 0.088, z], [x + o * 0.95, 0.045, z + 0.014], [x + o, 0, z + 0.02]], r: [0.045, 0.055, 0.062], flat: 0.56, face: [1, 0, 0], color: ['#40362f', '#4d4138', '#2a231f'], mirror: true, rough: 0.5, sides: 8, only: [3, 4] })),
  // Lifelike: longer claws with a pale edge under the hair, and the two dewclaws behind the fetlock.
  ...[-0.038, 0.038].map((o): Hard => ({ bone, path: [[x + o * 0.82, 0.104, z - 0.004], [x + o * 0.95, 0.052, z + 0.014], [x + o, 0, z + 0.026]], r: [0.045, 0.06, 0.07], flat: 0.54, face: [1, 0, 0], color: ['#6d5c4a', '#4a3e34', '#3a302a', '#2a231f'], mirror: true, rough: 0.5, sides: 10, only: [5] })),
  ...[-0.026, 0.026].map((o): Hard => ({ bone: z > 0 ? 'kneeL' : 'hockL', path: [[x + o * 0.85, 0.15, z - 0.058], [x + o, 0.131, z - 0.074], [x + o * 1.04, 0.113, z - 0.077]], r: [0.016, 0.0155, 0.006], color: ['#4a3e34', '#3a302a'], mirror: true, rough: 0.5, sides: 6, only: [5] })),
  { bone, path: [[0.15, 0.06, cube], [0.15, 0, cube]], r: [0.074, 0.074], color: '#4d4138', mirror: true, only: [2] }];
/** Horns out to the side and up; the Highland carries a wide pair. */
const HORN = ['#a8967a', '#d9caa6', '#cbb88f', '#3d332b'];
const horn = (path: V3[], r: number[], only: Level[], wide: boolean): Hard => ({ bone: 'head', path, r, color: only[0] === 2 ? HORN.slice(0, 3) : HORN, mirror: true, rough: 0.35, sides: 8, only, when: c => shaggy(c) === wide });

export const spec: AnimalSpec = {
  id: 'cow', label: 'Cow', group: 'Farm animals', tags: ['cow', 'cattle', 'farm', 'milk', 'herd', 'moo', 'highland'], places: ['forest'],
  roles: ['companion', 'prey', 'hero', 'mount'], about: 'A broad dairy cow that grazes, chews, lies down, moos and butts with its horns, as Holstein, Jersey or shaggy Highland.',
  bones: {
    body: [null, [0, 1.0, 0]], hips: ['body', [0, 1.1, -0.26]], chest: ['body', [0, 1.02, 0.26]],
    neck: ['chest', [0, 1.17, 0.64]], neckfold: ['neck', [0, 1.0, 0.84]], nape: ['neck', [0, 1.29, 0.94]], head: ['nape', [0, 1.4, 1.15]], jaw: ['head', H(0, -0.13, 0.16)],
    earL: ['head', W(0.09, -0.06, -0.02)], earR: ['head', W(-0.09, -0.06, -0.02)],
    udder: ['hips', [0, 0.84, -0.46]],
    tail1: ['hips', [0, 1.3, -0.77]], tail2: ['tail1', [0, 1.22, -0.88]], tail3: ['tail2', [0, 1.0, -0.92]], tail4: ['tail3', [0, 0.78, -0.93]], tail5: ['tail4', [0, 0.57, -0.92]],
    armL: ['chest', [0.18, 0.96, 0.6]], foreL: ['armL', [0.195, 0.76, 0.42]], kneeL: ['foreL', [0.175, 0.4, 0.52]], hoofFL: ['kneeL', [0.17, 0.155, 0.52]],
    armR: ['chest', [-0.18, 0.96, 0.6]], foreR: ['armR', [-0.195, 0.76, 0.42]], kneeR: ['foreR', [-0.175, 0.4, 0.52]], hoofFR: ['kneeR', [-0.17, 0.155, 0.52]],
    thighL: ['hips', [0.16, 1.06, -0.52]], shinL: ['thighL', [0.2, 0.78, -0.4]], hockL: ['shinL', [0.17, 0.48, -0.79]], hoofHL: ['hockL', [0.17, 0.155, -0.76]],
    thighR: ['hips', [-0.16, 1.06, -0.52]], shinR: ['thighR', [-0.2, 0.78, -0.4]], hockR: ['shinR', [-0.17, 0.48, -0.79]], hoofHR: ['hockR', [-0.17, 0.155, -0.76]],
  },
  flesh: [
    ...at(SMOOTH, [
      // Trunk: a deep box with a level back.
      { bone: 'body', limb: [[0, 0.97, 0.3], [0, 0.96, -0.2]], ra: 0.33, rb: 0.355, wide: 0.92, k: 0.05 },
      { bone: 'body', ball: [0, 0.85, -0.08], r: [0.3, 0.27, 0.42], k: 0.1 },
    ]),
    ...at([3, 4], [{ bone: 'body', limb: [[0.09, 1.27, 0.3], [0.1, 1.265, -0.3]], ra: 0.1, rb: 0.1, mirror: true, k: 0.08 }]),
    // Lifelike: the muscles beside the spine dip behind the withers and rise again to the loin.
    ...at([5], [
      { bone: 'body', limb: [[0.09, 1.265, 0.34], [0.092, 1.235, 0.04]], ra: 0.095, rb: 0.095, mirror: true, k: 0.08 },
      { bone: 'body', limb: [[0.092, 1.235, 0.04], [0.105, 1.255, -0.3]], ra: 0.095, rb: 0.085, mirror: true, k: 0.08 },
      { bone: 'body', ball: [0, 0.83, -0.16], r: [0.31, 0.28, 0.4], k: 0.1 }]),
    ...at(SMOOTH, [
      { bone: 'chest', ball: [0, 0.99, 0.48], r: [0.215, 0.34, 0.25], k: 0.08 },
      { bone: 'chest', limb: [[0, 1.32, 0.48], [0, 1.31, 0.2]], ra: 0.075, rb: 0.07, k: 0.08 },
      // The brisket hangs between the fore legs and runs out into the dewlap.
      { bone: 'chest', limb: [[0, 0.82, 0.66], [0, 0.74, 0.5]], ra: 0.1, rb: 0.11, wide: 0.8, k: 0.09 },
      { bone: 'hips', limb: [[0, 1.13, -0.3], [0, 1.14, -0.62]], ra: 0.23, rb: 0.2, wide: 1, k: 0.1 },
      // Hook bones and pin bones: corners under the skin, joined by the flat of the rump.
      { bone: 'hips', limb: [[0.08, 1.305, -0.34], [0.225, 1.28, -0.42]], ra: 0.05, rb: 0.058, mirror: true, k: 0.06 },
      { bone: 'hips', limb: [[0.2, 1.24, -0.46], [0.095, 1.215, -0.79]], ra: 0.05, rb: 0.048, mirror: true, k: 0.09 },
      { bone: 'udder', ball: [0, 0.655, -0.46], r: [0.15, 0.155, 0.2], k: 0.05 },
      // Neck: flat, slim behind the jaw, with the thin loose fold of the dewlap.
      { bone: 'neck', limb: [[0, 1.15, 0.58], [0, 1.27, 0.94]], ra: 0.2, rb: 0.13, wide: 0.6, k: 0.09 },
      { bone: 'neck', limb: [[0, 1.33, 0.46], [0, 1.38, 0.86]], ra: 0.06, rb: 0.055, k: 0.09 },
      { bone: 'nape', limb: [[0, 1.27, 0.94], [0, 1.37, 1.15]], ra: 0.128, rb: 0.1, wide: 0.72, k: 0.07 },
      { bone: 'nape', limb: [[0, 1.38, 0.86], [0, 1.44, 1.11]], ra: 0.055, rb: 0.058, k: 0.06 },
    ]),
    // The dewlap has a bone of its own in smooth skin, so that its hair runs down the fold.
    ...([[[3, 4], 'neck'], [[5], 'neckfold']] as [Level[], string][]).flatMap(([only, bone]) => at(only, [
      { bone, limb: [[0, 1.17, 1.02], [0, 0.96, 0.87]], ra: 0.045, rb: 0.065, wide: 0.55, k: 0.09 },
      { bone, limb: [[0, 0.96, 0.87], [0, 0.78, 0.71]], ra: 0.065, rb: 0.08, wide: 0.6, k: 0.09 }])),
    ...at(SMOOTH, [
      // Head: broad flat brow, heavy cheeks, wide wet muzzle.
      skull(0, -0.065, 0.09, [0.108, 0.088, 0.12], 0.05),
      skull(0, -0.02, 0.005, [0.085, 0.045, 0.05], 0.04),
      { bone: 'head', limb: [H(0, -0.07, 0.12), H(0, -0.078, 0.42)], ra: 0.106, rb: 0.076, wide: 1.04, k: 0.04 },
      skull(0.05, -0.135, 0.17, [0.052, 0.09, 0.115], 0.04, { mirror: true }),
    ]),
    ...at([3, 4], [
      skull(0, -0.076, 0.455, [0.094, 0.068, 0.07], 0.03),
      skull(0.052, -0.044, 0.48, [0.036, 0.031, 0.035], 0.02, { mirror: true }),
      { bone: 'jaw', limb: [H(0, -0.165, 0.2), H(0, -0.145, 0.42)], ra: 0.06, rb: 0.044, wide: 1.2, k: 0.04 },
      { bone: 'jaw', ball: H(0, -0.146, 0.462), r: [0.074, 0.038, 0.055], turn: [TILT, 0, 0], k: 0.03 },
    ]),
    // Lifelike: a broad square muzzle whose upper lip hangs over a narrow chin, so that no line of a smile shows.
    ...at([5], [
      skull(0, -0.07, 0.45, [0.098, 0.066, 0.068], 0.03),
      skull(0.055, -0.046, 0.476, [0.041, 0.034, 0.036], 0.02, { mirror: true }),
      skull(0.052, -0.092, 0.462, [0.054, 0.036, 0.056], 0.02, { mirror: true }),
      { bone: 'jaw', limb: [H(0, -0.165, 0.2), H(0, -0.145, 0.4)], ra: 0.06, rb: 0.044, wide: 1.2, k: 0.04 },
      { bone: 'jaw', ball: H(0, -0.144, 0.436), r: [0.068, 0.036, 0.056], turn: [TILT, 0, 0], k: 0.03 },
    ]),
    ...at(SMOOTH, [
      // Fore leg: wide shoulder, short forearm, big flat knee, cloven foot.
      { bone: 'chest', limb: [[0.13, 1.24, 0.4], [0.175, 0.98, 0.55]], ra: 0.085, rb: 0.095, mirror: true, k: 0.08 },
    ]),
    ...at([3, 4], [
      { bone: 'foreL', limb: [[0.186, 0.82, 0.44], [0.176, 0.45, 0.515]], ra: 0.09, rb: 0.05, mirror: true, k: 0.05 },
      { bone: 'kneeL', ball: [0.175, 0.41, 0.522], r: [0.05, 0.072, 0.056], mirror: true, k: 0.04 },
      { bone: 'kneeL', limb: [[0.174, 0.37, 0.512], [0.17, 0.17, 0.514]], ra: 0.044, rb: 0.042, wide: 0.85, mirror: true, k: 0.025 },
      { bone: 'hoofFL', ball: [0.17, 0.155, 0.512], r: [0.047, 0.045, 0.053], mirror: true, k: 0.025 },
      { bone: 'hoofFL', limb: [[0.17, 0.15, 0.525], [0.17, 0.085, 0.553]], ra: 0.044, rb: 0.052, mirror: true, k: 0.025 },
      // Hind leg: stifle, strong flat hock with its cord, straight cannon.
      { bone: 'shinL', limb: [[0.185, 0.8, -0.49], [0.17, 0.54, -0.745]], ra: 0.104, rb: 0.049, wide: 0.86, mirror: true, k: 0.06 },
      { bone: 'shinL', limb: [[0.17, 0.78, -0.64], [0.17, 0.57, -0.8]], ra: 0.07, rb: 0.03, wide: 0.9, mirror: true, k: 0.06 },
      { bone: 'hockL', limb: [[0.17, 0.53, -0.78], [0.17, 0.44, -0.775]], ra: 0.052, rb: 0.052, mirror: true, k: 0.02 },
      { bone: 'hockL', ball: [0.17, 0.55, -0.822], r: [0.028, 0.044, 0.034], mirror: true, k: 0.025 },
      { bone: 'hockL', limb: [[0.17, 0.44, -0.78], [0.17, 0.17, -0.765]], ra: 0.049, rb: 0.043, wide: 0.8, mirror: true, k: 0.025 },
      { bone: 'hoofHL', ball: [0.17, 0.155, -0.764], r: [0.047, 0.045, 0.053], mirror: true, k: 0.025 },
      { bone: 'hoofHL', limb: [[0.17, 0.15, -0.752], [0.17, 0.085, -0.722]], ra: 0.044, rb: 0.052, mirror: true, k: 0.025 },
    ]),
    ...at([5], REAL_LEGS),
    ...at(SMOOTH, [
      // Tail: one thin rope out of the line of the spine, with a full tuft.
      { bone: 'tail1', limb: [[0, 1.29, -0.64], [0, 1.25, -0.82]], ra: 0.062, rb: 0.044, k: 0.07 },
      { bone: 'tail2', limb: [[0, 1.25, -0.82], [0, 1.15, -0.9]], ra: 0.044, rb: 0.036, k: 0.03 },
      { bone: 'tail2', limb: [[0, 1.15, -0.9], [0, 1.0, -0.925]], ra: 0.036, rb: 0.031, k: 0.02 },
      { bone: 'tail3', limb: [[0, 1.0, -0.92], [0, 0.78, -0.93]], ra: 0.032, rb: 0.029, k: 0.02 },
      { bone: 'tail4', limb: [[0, 0.78, -0.93], [0, 0.57, -0.92]], ra: 0.029, rb: 0.03, k: 0.02 },
      { bone: 'tail5', ball: [0, 0.49, -0.92], r: [0.05, 0.13, 0.05], k: 0.03 },
    ]),
    // Toon and facets need a rope that their coarser skin can hold.
    ...at([3, 4], [
      { bone: 'tail2', limb: [[0, 1.15, -0.9], [0, 1.0, -0.925]], ra: 0.041, rb: 0.037, k: 0.02 },
      { bone: 'tail3', limb: [[0, 1.0, -0.925], [0, 0.78, -0.93]], ra: 0.037, rb: 0.034, k: 0.02 },
      { bone: 'tail4', limb: [[0, 0.78, -0.93], [0, 0.57, -0.92]], ra: 0.034, rb: 0.033, k: 0.02 }]),
    ...at([3], [skull(0.086, -0.012, 0.15, [0.028, 0.018, 0.046], 0.04, { mirror: true })]),
    ...at([5], [{ bone: 'head', limb: [H(0.078, -0.026, 0.486), H(0.062, -0.052, 0.508)], ra: 0.013, rb: 0.016, mirror: true, k: 0.008, cut: true }]),
    // The great muscles of shoulder and thigh move with the leg in smooth skin; on the facets they belong to the trunk.
    ...at([4, 5], [
      { bone: 'armL', limb: [[0.175, 0.97, 0.56], [0.186, 0.82, 0.45]], ra: 0.09, rb: 0.095, mirror: true, k: 0.07 },
      { bone: 'thighL', limb: [[0.15, 1.1, -0.51], [0.182, 0.83, -0.49]], ra: 0.17, rb: 0.12, wide: 0.74, mirror: true, k: 0.1 },
      { bone: 'thighL', limb: [[0.12, 1.12, -0.69], [0.16, 0.82, -0.64]], ra: 0.1, rb: 0.085, wide: 0.9, mirror: true, k: 0.07 }]),
    // Lifelike: the corners of the hips stand out over a hollow flank, a crease parts the shoulder from the ribs, and a thin dewlap hangs from throat to brisket.
    ...at([5], [
      { bone: 'hips', ball: [0.232, 1.285, -0.425], r: [0.06, 0.05, 0.08], turn: [0, 0, -18], mirror: true, k: 0.05 },
      { bone: 'hips', ball: [0.1, 1.222, -0.8], r: [0.042, 0.048, 0.045], mirror: true, k: 0.04 },
      { bone: 'hips', limb: [[0, 1.355, -0.34], [0, 1.325, -0.62]], ra: 0.03, rb: 0.035, k: 0.08 },
      { bone: 'hips', ball: [0, 1.335, -0.7], r: [0.05, 0.036, 0.09], k: 0.06 },
      { bone: 'body', limb: [[0, 1.33, 0.14], [0, 1.325, -0.06]], ra: 0.024, rb: 0.024, k: 0.05 },
      { bone: 'body', limb: [[0, 1.325, -0.06], [0, 1.352, -0.32]], ra: 0.024, rb: 0.026, k: 0.05 },
      { bone: 'chest', limb: [[0, 1.4, 0.45], [0, 1.375, 0.3]], ra: 0.042, rb: 0.035, k: 0.07 },
      // The hollow of the flank between last rib and hip, and the fold in front of the thigh.
      { bone: 'body', ball: [0.35, 1.2, -0.25], r: [0.115, 0.1, 0.1], mirror: true, k: 0.07, cut: true },
      { bone: 'body', ball: [0.41, 0.98, -0.31], r: [0.12, 0.17, 0.06], turn: [-14, 0, 0], mirror: true, k: 0.07, cut: true },
      // Hidden inside: the longest bar of a bone says how its hair runs. Upright, so the coat of the brisket runs down.
      { bone: 'chest', limb: [[0, 1.2, 0.4], [0, 0.8, 0.42]], ra: 0.02, rb: 0.02, k: 0.01 },
      { bone: 'chest', ball: [0.36, 1.0, 0.27], r: [0.075, 0.2, 0.05], mirror: true, k: 0.09, cut: true },
      // Shoulder: the ridge of the blade, its point in front, and the thick muscle behind it down to the elbow.
      { bone: 'chest', limb: [[0.15, 1.27, 0.37], [0.215, 1.0, 0.57]], ra: 0.05, rb: 0.054, mirror: true, k: 0.06 },
      { bone: 'armL', ball: [0.194, 0.95, 0.575], r: [0.046, 0.095, 0.05], mirror: true, k: 0.07 },
      { bone: 'armL', limb: [[0.215, 1.02, 0.4], [0.212, 0.84, 0.385]], ra: 0.086, rb: 0.066, mirror: true, k: 0.05 },
      { bone: 'neckfold', limb: [[0, 1.13, 1.02], [0, 0.78, 0.85]], ra: 0.026, rb: 0.04, wide: 0.5, k: 0.07 },
      { bone: 'neckfold', limb: [[0, 0.78, 0.85], [0, 0.68, 0.66]], ra: 0.04, rb: 0.06, wide: 0.6, k: 0.07 }]),
    ...at([3], [
      { bone: 'armL', ball: [0.16, 0.96, 0.46], r: [0.098, 0.23, 0.115], turn: [14, 0, 0], mirror: true, k: 0.05 },
      { bone: 'hips', limb: [[0.13, 1.08, -0.53], [0.14, 0.96, -0.5]], ra: 0.18, rb: 0.12, wide: 0.7, mirror: true, k: 0.07 },
      { bone: 'hips', limb: [[0.11, 1.12, -0.69], [0.13, 0.98, -0.64]], ra: 0.085, rb: 0.07, mirror: true, k: 0.06 },
      { bone: 'thighL', ball: [0.158, 0.95, -0.53], r: [0.118, 0.26, 0.175], turn: [-10, 0, 0], mirror: true, k: 0.05 },
      { bone: 'jaw', limb: [H(0, -0.14, 0.22), H(0, -0.128, 0.46)], ra: 0.08, rb: 0.064, wide: 1.2, k: 0.03 },
      // The cheek reaches down over the jaw as far as the corner of the mouth.
      { bone: 'head', limb: [H(0, -0.12, 0.16), H(0, -0.11, 0.39)], ra: 0.105, rb: 0.075, wide: 0.92, k: 0.03 }]),
    // Fine voxels: few square masses on the grid of the cubes.
    ...at([2], [
      { bone: 'body', limb: [[0, 1.025, 0.38], [0, 1.025, -0.49]], ra: 0.345, rb: 0.345, wide: 0.93, k: 0.01 },
      { bone: 'body', ball: [0, 0.84, -0.08], r: [0.26, 0.24, 0.42], k: 0.01 },
      { bone: 'hips', ball: [0.24, 1.27, -0.42], r: [0.085, 0.07, 0.085], mirror: true, k: 0.01 },
      { bone: 'udder', ball: [0, 0.67, -0.47], r: [0.16, 0.15, 0.18], k: 0.01 },
      { bone: 'neck', limb: [[0, 1.16, 0.58], [0, 1.25, 0.92]], ra: 0.2, rb: 0.17, wide: 0.72, k: 0.01 },
      { bone: 'nape', limb: [[0, 1.26, 0.9], [0, 1.35, 1.14]], ra: 0.165, rb: 0.15, wide: 0.72, k: 0.01 },
      { bone: 'neckfold', limb: [[0, 1.0, 0.9], [0, 0.82, 0.74]], ra: 0.08, rb: 0.09, wide: 0.6, k: 0.01 },
      { bone: 'head', ball: [0, 1.37, 1.24], r: [0.14, 0.14, 0.15], k: 0.01 },
      { bone: 'head', limb: [[0, 1.33, 1.28], [0, 1.2, 1.41]], ra: 0.14, rb: 0.125, wide: 0.92, k: 0.01 },
      { bone: 'head', ball: [0, 1.11, 1.47], r: [0.145, 0.13, 0.12], k: 0.01 },
      { bone: 'jaw', limb: [[0, 1.16, 1.26], [0, 1.03, 1.38]], ra: 0.115, rb: 0.105, k: 0.01 },
      { bone: 'armL', limb: [[0.15, 0.95, 0.5], [0.15, 0.8, 0.5]], ra: 0.1, rb: 0.1, mirror: true, k: 0.01 },
      { bone: 'foreL', limb: [[0.15, 0.68, 0.5], [0.15, 0.46, 0.5]], ra: 0.1, rb: 0.08, mirror: true, k: 0.01 },
      { bone: 'kneeL', ball: [0.15, 0.4, 0.525], r: [0.065, 0.075, 0.08], mirror: true, k: 0.01 },
      { bone: 'kneeL', limb: [[0.15, 0.37, 0.5], [0.15, 0.14, 0.5]], ra: 0.06, rb: 0.06, mirror: true, k: 0.01 },
      { bone: 'thighL', limb: [[0.15, 0.98, -0.5], [0.15, 0.8, -0.46]], ra: 0.15, rb: 0.12, wide: 0.7, mirror: true, k: 0.01 },
      { bone: 'shinL', limb: [[0.15, 0.76, -0.5], [0.15, 0.54, -0.72]], ra: 0.12, rb: 0.08, wide: 0.85, mirror: true, k: 0.01 },
      { bone: 'hockL', ball: [0.15, 0.49, -0.775], r: [0.065, 0.085, 0.08], mirror: true, k: 0.01 },
      { bone: 'hockL', limb: [[0.15, 0.45, -0.75], [0.15, 0.14, -0.75]], ra: 0.06, rb: 0.06, mirror: true, k: 0.01 },
      { bone: 'tail1', limb: [[0, 1.28, -0.78], [0, 1.23, -0.88]], ra: 0.06, rb: 0.055, k: 0.01 },
      { bone: 'tail2', limb: [[0, 1.25, -0.9], [0, 1.0, -0.9]], ra: 0.052, rb: 0.052, k: 0.01 },
      { bone: 'tail3', limb: [[0, 1.0, -0.9], [0, 0.78, -0.9]], ra: 0.052, rb: 0.052, k: 0.01 },
      { bone: 'tail4', limb: [[0, 0.78, -0.9], [0, 0.58, -0.9]], ra: 0.052, rb: 0.052, k: 0.01 },
      { bone: 'tail5', limb: [[0, 0.56, -0.9], [0, 0.42, -0.9]], ra: 0.09, rb: 0.07, k: 0.01 }]),
  ],
  mouth: { head: 'head', jaw: 'jaw', hinge: H(0, -0.12, 0.37), tip: H(0, -0.118, 0.53), half: 0.09, gap: 0.006, inside: '#8a4a4c' },
  hard: [
    horn([H(0.07, -0.02, 0.005), W(0.155, 0.008, -0.005), W(0.222, 0.03, 0.03), W(0.25, 0.1, 0.075)], [0.034, 0.03, 0.021, 0.003], SMOOTH, false),
    horn([H(0.07, -0.02, 0.005), W(0.2, 0.0, 0.01), W(0.34, 0.03, 0.06), W(0.43, 0.13, 0.1), W(0.46, 0.27, 0.08)], [0.038, 0.036, 0.031, 0.02, 0.003], SMOOTH, true),
    horn([[0.15, 1.5, 1.175], [0.275, 1.5, 1.175], [0.275, 1.59, 1.175]], [0.052, 0.05, 0.034], [2], false),
    horn([[0.15, 1.5, 1.175], [0.35, 1.525, 1.175], [0.375, 1.72, 1.175]], [0.052, 0.05, 0.03], [2], true),
    // Ears: broad cupped leaves held out sideways below the horns, dark outside and at the rim, pink only in the hollow.
    { bone: 'earL', path: EAR, r: [0.028, 0.058, 0.066, 0.05, 0.008], flat: 0.5, face: FACE, scoop: 0.8, color: '$ear', inside: '$cup', mirror: true, rough: 0.95, only: [4] },
    { bone: 'earL', path: EAR, r: [0.028, 0.058, 0.066, 0.05, 0.008], flat: 0.5, face: FACE, scoop: 0.8, color: '$ear', mirror: true, rough: 0.95, only: [3] },
    { bone: 'earL', path: EAR5, r: WIDE5, flat: 0.5, face: FACE5, scoop: 0.8, color: '$ear', mirror: true, rough: 0.95, only: [5] },
    { bone: 'earL', path: EAR.map((p, i): V3 => add(mixV(p, EAR[2], 0.24), mul(norm(FACE), i === 0 ? 0.002 : -0.003))), r: [0.014, 0.034, 0.041, 0.028, 0.004], flat: 0.3, face: FACE, scoop: 0.42, color: '$cup', mirror: true, rough: 0.95, only: [3] },
    // The pale fringe: a thin leaf between the two sides that looks out all round the rim.
    { bone: 'earL', path: EAR5.map((p, i): V3 => add(i > 3 ? add(p, [0.012, -0.012, -0.007]) : p, mul(norm(FACE5), 0.002))), r: WIDE5.map(w => w * 1.05 + 0.006), flat: 0.16, face: FACE5, scoop: 0.5, color: ['$ear', '$fringe', '$fringe', '$fringe'], mirror: true, rough: 0.95, only: [5] },
    { bone: 'earL', path: EAR5.map((p, i): V3 => add(mixV(p, EAR5[2], 0.2), mul(norm(FACE5), i === 0 ? 0.002 : -0.003))), r: [0.016, 0.041, 0.05, 0.035, 0.005], flat: 0.3, face: FACE5, scoop: 0.42, color: ['$deep', '$hollow', '$hollow', '$deep'], mirror: true, rough: 0.95, only: [5] },
    ...earHair(),
    { bone: 'earL', path: [[0.15, 1.4, 1.15], [0.33, 1.375, 1.15]], r: [0.05, 0.055], flat: 0.6, face: [0, 0, 1], color: '$ear', mirror: true, only: [2] },
    { bone: 'earL', path: [[0.21, 1.38, 1.175], [0.3, 1.375, 1.175]], r: [0.02, 0.02], color: '$cup', mirror: true, only: [2] },
    { bone: 'head', path: [[0.075, 1.125, 1.575], [0.075, 1.125, 1.576]], r: [0.02, 0.02], color: '$nostril', mirror: true, only: [2] },
    ...claw('hoofFL', 0.17, 0.556, 0.525), ...claw('hoofHL', 0.17, -0.72, -0.725),
    ...[[0.06, -0.38], [0.055, -0.52]].map(([x, z]): Hard => ({ bone: 'udder', path: [[x, 0.53, z], [x * 1.08, 0.49, z], [x * 1.1, 0.455, z]], r: [0.017, 0.0165, 0.012], color: ['#dd9c92', '#cf867e'], mirror: true, rough: 0.6 })),
  ],
  eyes: [{ bone: 'head', at: H(0.1, -0.04, 0.165), r: 0.031, look: [1, 0.06, 0.3], out: 0.56, cube: 1.45, iris: '#42281a', white: '#2a1b14', lid: '$lid', pupil: 'bar', wide: 1.08, mirror: true,
    real: { r: 0.038, out: 0.46, wide: 0.68, look: [1, 0, 0.36], iris: '#2e1a10', white: '#1d120d', lid: '$ear' } }],
  hair: [
    { where: (_p, _n, b) => b === 'tail5' ? 1 : 0, length: 0.13, width: 0.014, lift: 0.08, thick: 5000, lie: [0, -3, -0.2], color: (_p, t, r, c): RGB => shade(c.tuft, 0.84 + 0.3 * t + (r - 0.5) * 0.2) },
    // The Highland's long coat and the fringe over its eyes. The other coats stay sleek.
    { only: [3], when: shaggy, where: (p, _n, b) => /^(body|chest|hips|neck|arm|thigh)/.test(b) ? step(1.02, 0.96, p[1] - Math.max(0, p[2] - 0.5) * 0.7) : 0, length: 0.2, width: 0.021, lift: 0.02, thick: 1450, lie: [0, -3, -0.4], color: (_p, t, r, c): RGB => shade(c.side, 0.94 + 0.16 * t + (r - 0.5) * 0.12) },
    { only: [4], when: shaggy, where: (p, _n, b) => /^(body|chest|hips|neck|arm|thigh)/.test(b) ? step(1.0, 0.92, p[1] - Math.max(0, p[2] - 0.5) * 0.7) : 0, length: 0.17, width: 0.02, lift: 0.06, thick: 1100, lie: [0, -3, -0.8], color: (_p, t, r, c): RGB => shade(c.side, 0.92 + 0.2 * t + (r - 0.5) * 0.16) },
    { only: [5], when: shaggy, where: (p, n, b) => /^(body|chest|hips|neck|nape|arm|thigh)/.test(b) ? 0.55 + 0.45 * step(0.4, -0.5, n[1]) + 0.3 * step(0.5, 0.8, p[2]) : 0, length: 0.19, width: 0.021, lift: 0.1, thick: 820,
      lie: ([, , z]) => [0, -2.4, -1.2 - Math.max(0, z - 0.4)], color: (p, t, r, c): RGB => shade(mix(c.side, c.belly, step(1.1, 0.7, p[1]) * 0.5), 0.8 + 0.24 * t + (r - 0.5) * 0.18) },
    { when: shaggy, where: (p, _n, b) => { const [up, s] = face(p); return b === 'head' && up > -0.07 && s < 0.14 ? 1 : 0; }, length: 0.2, width: 0.02, lift: 0.08, thick: 5200,
      lie: p => [p[0] * 8, -SIN * 3, COS * 3], color: (_p, t, r, c): RGB => shade(c.belly, 0.75 + 0.4 * t + (r - 0.5) * 0.3) },
  ],
  coats: {
    holstein: { back: '#e9e4da', side: '#f0ece3', belly: '#f3ede4', head: '#3a3231', leg: '#efebe2', nose: '#d99a90', ring: '#eadfd6', udder: '#e3a79b', tuft: '#574a45', patch: '#383030', ear: '#40373a', cup: '#c98f86', deep: '#6b4440', hollow: '#a67d74', hairs: '#5c4e49', fringe: '#d3c8bb', lid: '#6d5a50', rim: '#a8937f', horn: '#cdbb93', nostril: '#4a2a28' },
    brown: { back: '#8a5427', side: '#ab7139', belly: '#d8b081', head: '#7d4c26', leg: '#94602f', nose: '#3a2e2b', ring: '#e2cba8', udder: '#d9a48c', tuft: '#3a2a21', ear: '#7d4c26', cup: '#cf9f82', deep: '#7c5138', hollow: '#c1927a', hairs: '#a9794a', fringe: '#dcb988', lid: '#b08355', rim: '#cfa671', horn: '#cdbb93', nostril: '#171010' },
    highland: { back: '#7c3913', side: '#9a4c1c', belly: '#b9682d', head: '#8f4418', leg: '#8a4419', nose: '#b98074', ring: '#b4713c', udder: '#d9a08e', tuft: '#a4561f', shag: '#b9682d', ear: '#9a4c1c', cup: '#cf9073', deep: '#8a4d2c', hollow: '#c08468', hairs: '#c98045', fringe: '#dd9a5c', lid: '#b9682d', rim: '#cf8445', horn: '#d9caa6', nostril: '#4a2620' },
  },
  coat: ({ p, n, bone, c, level, edge, mottle }) => {
    const [x, y, z] = p, isHead = bone === 'head' || bone === 'jaw', night = level === 5 && c.patch ? blackness(p) : 0;
    // Darker along the topline: by the way a facet or cube looks up, but by height in real fur, where it must run softly.
    let k = level === 4 ? rgb(c.side) : mix(c.side, c.back, level === 5 ? step(1.0, 1.4, y) : step(0.2, 0.95, n[1]));
    if (level === 5 && !c.patch && /^(neck|nape)/.test(bone)) k = mix(k, c.head, step(0.7, 1.12, z));
    if (/^(body|chest|hips|neck)/.test(bone)) k = mix(k, c.belly, edge(0.86, 0.66, y + Math.abs(z) * 0.1) * 0.8);
    if (/^(knee|hock|hoof)/.test(bone)) k = mix(k, c.leg, level === 5 ? step(0.62, 0.34, y) : edge(0.52, 0.42, y));
    // White tail and white cleft on a black rump, parted by place and not by bone. In pixels the whole rump is black, so the tail shows.
    const onTail = (level === 1 || level === 3 ? /^tail/ : /^tail[2-5]/).test(bone), gap = level === 1 ? (z < -0.84 && y > 1.08 ? -1 : 0) : cleft(p);
    if (c.patch && !isHead && !onTail && !/^(knee|hock|hoof)/.test(bone)) k = mix(k, level === 5 ? mix(shade(c.patch, 0.78), '#4d372b', 0.5 * step(0.4, 0.75, noise(x * 5 + 2, y * 6, z * 5)) * step(1.36, 1.0, y)) : c.patch, level === 5 ? night : edge(0.46, 0.54, black(p, 0) - gap));
    // Bare pink skin of the udder.
    if (/^(hips|body|udder)/.test(bone)) k = mix(k, c.udder, edge(1.12, 0.94, onUdder(p)));
    if (isHead) {
      const [up, s] = level === 1 ? [0, z > 1.47 && (n[2] < 0.5 || z > 1.52) ? 0.46 : 0.15] : face(p);
      k = shade(c.head, level === 5 && c.patch ? 0.78 : 1);
      if (c.shag && level < 3 && y > 1.38 + 0.09 * noise(x * 26, 0, 0)) k = shade(c.belly, 0.86 + 0.3 * noise(x * 26, 4, 0));
      if (c.patch) k = mix(k, c.side, edge(0.004, -0.004, Math.abs(x) - 0.026 - Math.max(0, s - 0.16) * 0.22 - (level === 1 ? 0.03 : 0)) * step(-0.12, -0.09, up));
      // A paler rim, so that the dark eye shows in a dark face.
      if (level > 1) k = mix(k, c.lid, edge(level === 2 ? 0.078 : 0.052, level === 2 ? 0.07 : 0.04, Math.hypot((up + 0.04) * 1.25, s - 0.165)) * step(0.06, 0.08, Math.abs(x)) * (level === 5 ? 0.22 : level === 2 ? 0.7 : 0.45));
      k = mix(k, c.ring, edge(0.35, 0.4, s) * 0.9);
      if (level < 5) k = mix(k, c.nose, edge(0.425, 0.455, s - up * 0.35 - 0.02));
      else {
        // Greyish wet skin, darker in blotches; the chin below is short pale hair again, so the lips part softly.
        const pad = step(0.405, 0.455, s - up * 0.35 - 0.02), skin = mix(mix(c.nose, '#8b7c79', c.patch ? 0.55 : 0.2), '#4a3c3b', 0.08 + 0.3 * step(0.4, 0.75, noise(x * 22, y * 22, z * 22)) + (c.patch ? 0.26 * step(0.58, 0.76, noise(x * 60 + 4, y * 60, z * 60)) : 0));
        k = mix(k, bone === 'jaw' ? mix(skin, c.ring, 0.35) : shade(skin, 1 + 0.22 * step(0.2, 0.9, n[1])), pad * (bone === 'jaw' ? 0.7 : 0.95));
      }
      const nostril = Math.hypot(up + 0.041, (s - 0.497) * 0.8);
      if (level > 2) k = mix(k, '#1d1312', (level === 5 ? step(0.03, 0.012, nostril) : edge(0.019, 0.012, nostril)) * step(0.045, 0.056, Math.abs(x)));
    }
    if (bone.startsWith('ear')) k = rgb(c.ear);
    // Ribs: faint bands of shade that run down and back over the barrel.
    if (level === 5 && !c.shag && /^(body|chest)/.test(bone)) k = shade(k, 1 - lerp(0.1, 0.24, night) * (0.5 + 0.5 * Math.sin((z - (1.15 - y) * 0.24) * 50)) * step(-0.24, -0.12, z) * step(0.3, 0.2, z) * step(1.24, 1.12, y) * step(0.74, 0.86, y));
    // Loose skin of the neck: faint upright folds, and the groove in front of the shoulder.
    if (level === 5 && !c.shag && /^neck/.test(bone)) k = shade(k, 1 - lerp(0.15, 0.24, night) * (0.5 + 0.5 * Math.sin((z + (1.2 - y) * 0.35) * 58 + 4 * noise(x * 5, y * 5, z * 5))) * step(0.68, 0.8, z) * step(1.34, 1.2, y) - 0.12 * step(0.07, 0.01, Math.abs(z - 0.7 - (1.05 - y) * 0.12)) * step(0.78, 0.92, y) * step(1.3, 1.15, y));
    // Bones under a dark coat need a painted light: spine of the shoulder blade, hook and pin bones, and the hollow in front of the hip.
    if (level === 5 && !c.shag && /^(body|chest|hips|arm|thigh)/.test(bone)) {
      const ax = Math.abs(x), near = (a: V3, b: V3, r: number): number => { const d = sub(b, a), q = sub([ax, y, z], a), t = Math.max(0, Math.min(1, (q[0] * d[0] + q[1] * d[1] + q[2] * d[2]) / (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]))); return step(r, r * 0.2, Math.hypot(q[0] - d[0] * t, q[1] - d[1] * t, q[2] - d[2] * t)); };
      const light = near([0.13, 1.36, 0.42], [0.21, 1.02, 0.54], 0.075) * 0.7 + near([0.2, 1.33, -0.4], [0.3, 1.3, -0.43], 0.075) * 1.1 + near([0.27, 1.27, -0.5], [0.12, 1.24, -0.78], 0.055) * 0.5 + near([0.26, 0.9, -0.37], [0.26, 0.84, -0.42], 0.1) * 0.5;
      const dark = near([0.3, 1.22, -0.25], [0.3, 1.14, -0.27], 0.13) + near([0.31, 1.1, -0.29], [0.27, 0.8, -0.28], 0.075) * 0.9 + near([0.24, 1.26, 0.3], [0.29, 0.86, 0.33], 0.075) * 0.9 + near([0.22, 1.14, -0.67], [0.23, 0.86, -0.64], 0.05) * 0.7 + near([0.26, 1.18, -0.44], [0.27, 1.0, -0.5], 0.08) * 0.35 + near([0.24, 1.12, 0.5], [0.26, 0.9, 0.44], 0.045) * 0.6;
      const deep = lerp(0.1, 1, night);
      k = shade(k, 1 + 0.6 * light * deep - 0.27 * Math.min(1.2, dark) * (c.patch ? 0.85 + 0.15 * deep : 0.55));
      // Black hair shines where it faces the sky; white hair is thin over the belly, and the skin shows.
      k = mix(mix(shade(k, 0.95 - 0.13 * step(0, -0.8, n[1])), '#d9ab98', 0.3 * step(0.4, 0.15, Math.hypot(y - 0.72, z + 0.42))), shade(k, 1 + 0.45 * step(0.35, 0.95, n[1])), night);
    }
    if (level === 5 && !c.shag && /^(fore|knee|shin|hock|hoof)/.test(bone)) {
      // The hollow before the cord of the hock and behind the knee, shade along the tendon, and the soil of the meadow over the hooves.
      const front = z > 0, hollow = front ? step(0.06, 0.01, Math.hypot((y - 0.5) * 0.6, z - 0.475)) * 0.6 : step(0.06, 0.01, Math.hypot((y - 0.62) * 0.55 - (z + 0.77) * 0.4, z + 0.768 - (y - 0.62) * 0.6));
      k = shade(k, 1 - 0.2 * hollow - 0.1 * step(0, -1, n[2]));
      k = mix(k, '#7d6448', step(0.24, 0.08, y) * (0.3 + 0.2 * noise(x * 12, y * 12, z * 12)));
    }
    // A little dust of the meadow on legs, belly and thighs.
    if (level === 5 && !isHead && bone !== 'udder') k = mix(k, '#a88f68', step(1.15, 0.4, y) * (k[0] < 0.3 ? 0.25 : 1) * (0.1 + 0.38 * step(0.35, 0.8, noise(x * 7 + 5, y * 5, z * 7))));
    if (bone === 'tail5') k = shade(c.tuft, level === 4 ? 1 : 0.92 + 0.14 * noise(x * 50, y * 9, z * 50));
    return shade(k, mottle(6, 0.07));
  },
  net: 0.046, crisp: 2, fine: [{ at: H(0, -0.06, 0.24), r: 0.32 }, { at: H(0, -0.09, 0.46), r: 0.13, times: 2 }, { at: H(0.09, -0.035, 0.165), r: 0.07, times: 2 }, { at: H(-0.09, -0.035, 0.165), r: 0.07, times: 2 }, { at: [0, 0.6, -0.46], r: 0.2 },
    ...[0.17, -0.17].flatMap(x => [{ at: [x, 0.25, 0.52] as V3, r: 0.24 }, { at: [x, 0.33, -0.77] as V3, r: 0.29 }])],
  // Wet muzzle and udder are skin, not coat.
  bare: (p, bone) => { const [up, s] = face(p); return /^(head|jaw)$/.test(bone) ? s - up * 0.35 > 0.455 : bone === 'udder' || /^(hips|body)$/.test(bone) && onUdder(p) < 1; },
  surface: 'fur', grain: 4, rough: 0.84, coatLength: 0,
  facets: [
    { bones: ['body', 'chest', 'hips', 'udder', 'neck', 'neckfold', 'nape'], path: [[0, 1.14, -0.78], [0, 1.1, -0.66], [0, 1.06, -0.42], [0, 0.98, -0.1], [0, 0.98, 0.22], [0, 1.02, 0.46], [0, 1.14, 0.66], [0, 1.26, 0.92], [0, 1.37, 1.15]], rings: 12, sides: 10 },
    { bones: ['head'], path: [H(0, -0.05, 0), H(0, -0.08, 0.15), H(0, -0.08, 0.34), H(0, -0.075, 0.5)], rings: 7, sides: 8 },
    { bones: ['jaw'], path: [H(0, -0.15, 0.18), H(0, -0.146, 0.485)], rings: 4, sides: 8 },
    { bones: ['armL', 'foreL', 'kneeL', 'hoofFL'], path: [[0.04, 0.99, 0.445], [0.1, 0.925, 0.46], [0.175, 0.8, 0.47], [0.18, 0.6, 0.485], [0.175, 0.4, 0.52], [0.17, 0.27, 0.514], [0.17, 0.16, 0.518], [0.17, 0.065, 0.555]], rings: 12, sides: 6, mirror: true, up: [0, 0, 1] },
    { bones: ['thighL', 'shinL', 'hockL', 'hoofHL'], path: [[0.12, 1.15, -0.52], [0.15, 0.99, -0.54], [0.175, 0.83, -0.55], [0.175, 0.66, -0.63], [0.17, 0.5, -0.785], [0.17, 0.33, -0.775], [0.17, 0.16, -0.76], [0.17, 0.065, -0.718]], rings: 13, sides: 6, mirror: true, up: [0, 0, 1] },
    { bones: ['tail1', 'tail2', 'tail3', 'tail4'], path: [[0, 1.285, -0.64], [0, 1.25, -0.82], [0, 1.15, -0.9], [0, 1.0, -0.925], [0, 0.78, -0.93], [0, 0.55, -0.92]], rings: 11, sides: 5, up: [0, 0, 1] },
    { bones: ['tail5'], path: [[0, 0.6, -0.92], [0, 0.39, -0.92]], rings: 4, sides: 5, up: [0, 0, 1] },
  ],
  voxel: 0.05,
  stiff: [['body', 'hips', 'chest', 'udder'], ['neck', 'neckfold'], ['kneeL', 'hoofFL'], ['hockL', 'hoofHL']],
  pixel: 0.0775,
  ink: { K: '#1b0e0a', W: '#f6edd8', R: '$rim', N: '$nostril', H: '#574a40', T: '$cup', L: '$nostril' },
  blocks: [
    // A long square trunk with brisket and udder; upper arm and thigh swing just inside its skin.
    { bone: 'body', at: [-4.5, 8, -5], size: [9, 10, 10] }, { bone: 'hips', at: [-4.5, 8, -11], size: [9, 10, 6] }, { bone: 'chest', at: [-4.5, 8, 5], size: [9, 10, 4] }, { bone: 'chest', at: [-2, 7, 6.4], size: [4, 7, 4] },
    { bone: 'udder', at: [-2, 6, -8.5], size: [4, 3, 5], fill: '#dfa195' }, { bone: 'udder', at: [0.7, 5, -7.8], size: [1, 1.4, 1], fill: '#c98478', mirror: true }, { bone: 'udder', at: [0.7, 5, -5.6], size: [1, 1.4, 1], fill: '#c98478', mirror: true },
    { bone: 'neck', at: [-2.5, 11, 8], size: [5, 7, 4] }, { bone: 'nape', at: [-2, 13, 11.5], size: [4, 6, 3] },
    // Broad head with eyes on its corners, square pale muzzle, ears level below the horns.
    { bone: 'head', at: [-3, 14, 14], size: [6, 6, 5], eyes: 'KW', left: ['.....', 'RRR..', 'KWR..', 'KKR..', '.....', '.....'], right: ['.....', '..RRR', '..RWK', '..RKK', '.....', '.....'], front: ['......', 'R....R', 'K....K', 'K....K', '......', '......'] },
    { bone: 'head', at: [-2.5, 13, 18.8], size: [5, 4, 3], front: ['.....', 'N...N', '.....', 'LLLLL'] },
    { bone: 'jaw', at: [-2.5, 12, 15], size: [5, 2, 6.4], left: ['LL....', '......'], right: ['....LL', '......'] },
    { bone: 'head', at: [2.4, 18.8, 15.2], size: [2.8, 1.5, 1.5], fill: '$horn', mirror: true }, { bone: 'head', at: [4.4, 20.3, 15.4], size: [1.1, 1.4, 1.1], fill: '$horn', mirror: true },
    { bone: 'earL', at: [2.9, 16.8, 13.8], size: [2.4, 2, 1], front: ['..', 'TT'], mirror: true }, { bone: 'earL', at: [5.2, 16.5, 13.8], size: [0.9, 1.6, 1], mirror: true },
    // Fore legs: forearm, cannon, cloven hoof. Hind legs: thigh, gaskin, hock, hoof.
    { bone: 'armL', at: [1.3, 7, 4.8], size: [3, 5, 4], mirror: true }, { bone: 'foreL', at: [1.3, 4.4, 5], size: [3, 4, 3], mirror: true }, { bone: 'kneeL', at: [1.7, 1.5, 5.4], size: [2.2, 3.6, 2.4], mirror: true }, { bone: 'hoofFL', at: [1.3, 0, 5.2], size: [3, 2, 3.2], fill: '#574a40', front: ['HKH', 'HKH'], mirror: true },
    { bone: 'thighL', at: [1.3, 6.8, -10.6], size: [3, 6, 6], mirror: true }, { bone: 'shinL', at: [1.3, 4.8, -10.9], size: [3, 4, 4], mirror: true }, { bone: 'hockL', at: [1.7, 1.5, -11.2], size: [2.2, 4.6, 2.4], mirror: true }, { bone: 'hoofHL', at: [1.3, 0, -11.3], size: [3, 2, 3.2], fill: '#574a40', front: ['HKH', 'HKH'], mirror: true },
    // A thin rope of a tail with a full brush.
    { bone: 'tail1', at: [-0.6, 16, -12.6], size: [1.2, 1.4, 3] }, { bone: 'tail2', at: [-0.6, 12.6, -12.7], size: [1.2, 4, 1.2] }, { bone: 'tail3', at: [-0.6, 9.8, -12.7], size: [1.2, 3.4, 1.2] }, { bone: 'tail4', at: [-0.6, 7, -12.7], size: [1.2, 3.2, 1.2] }, { bone: 'tail5', at: [-1.2, 3.6, -13.3], size: [2.4, 3.8, 2.4] },
  ],
  toon: { head: 1.18 },
  motion: {
    kind: 'walker', chest: 'chest', hips: 'hips', neck: ['neck', 'nape'], head: 'head', jaw: 'jaw', ears: ['earL', 'earR'],
    tail: ['tail1', 'tail2', 'tail3', 'tail4', 'tail5'], tailSwing: 9, breath: 4,
    legs: [
      { id: 'HL', bones: ['thighL', 'shinL', 'hockL', 'hoofHL'], pole: [0, 0, 1], beat: [0, 0.12] },
      { id: 'FL', bones: ['armL', 'foreL', 'kneeL', 'hoofFL'], pole: [0, 0, -1], beat: [0.25, 0.57] },
      { id: 'HR', bones: ['thighR', 'shinR', 'hockR', 'hoofHR'], pole: [0, 0, 1], beat: [0.5, 0.26] },
      { id: 'FR', bones: ['armR', 'foreR', 'kneeR', 'hoofFR'], pole: [0, 0, -1], beat: [0.75, 0.7] },
    ],
    walk: { speed: 1.2, duty: 0.66, stroke: 0.66, lift: 0.08, bob: 0.012, rock: 1, flex: 1, dip: 0.03, nod: 7, reach: 8, sway: 2.5 },
    // A heavy rocking gallop: the shoulders rise while the hind legs drive, the neck stretches out, then the weight comes down on the forelegs and the croup rises.
    run: { speed: 6.5, duty: 0.3, stroke: 0.8, lift: 0.17, bob: 0.06, rock: 6, flex: 9, dip: 0.03, nod: -9, reach: 12, sway: 1, tail: 84, push: 22, curl: 44 },
    clips: {
      // Sits back on the haunches with the brow lowered, drives in off both hind legs with the horns level at the height of a chest, then throws the head up and sideways in one hook.
      attack: { seconds: 1.3, strike: 0.43, keys: [
        { t: 0 },
        { t: 0.19, move: [0, -0.15, -0.32], bones: { body: [-2, 0, 0], neck: [36, 0, 0], nape: [10, 0, 0], head: [16, 0, 0], ear: [-14, 0, 0], tail1: [10, 0, 0], tail2: [14, 0, 0] }, feet: { FL: [0, 0, 0.02, 0], H: [0, 0, 0.04, 0] } },
        { t: 0.31, move: [0, -0.12, 0.12], bones: { body: [-2, 0, 0], neck: [32, 0, 0], nape: [8, 0, 0], head: [20, 0, 0], ear: [-18, 0, 0], tail1: [24, 0, 0], tail2: [28, 0, 0] }, feet: { FL: [0, 0.12, 0.36, 24], FR: [0, 0.04, 0.2, 26], HL: [0, 0, 0.04, 14], HR: [0, 0, -0.02, 20] } },
        { t: 0.43, way: 'fall', move: [0, -0.08, 0.54], bones: { body: [3, 0, 0], neck: [29, 0, 0], nape: [7, 0, 0], head: [20, 0, 0], ear: [-18, 0, 0], tail1: [32, 0, 0], tail2: [36, 0, 0] }, feet: { FL: [0, 0, 0.78, 0], FR: [0, 0, 0.54, 0], HL: [0, 0, 0.08, 36], HR: [0, 0, 0, 44] } },
        { t: 0.54, way: 'snap', move: [0, 0.03, 0.48], bones: { body: [-10, 0, 0], neck: [-14, 8, 0], nape: [-8, 8, 0], head: [12, 8, 22], ear: [-18, 0, 0], tail1: [36, 0, 0], tail2: [34, 0, 0] }, feet: { FL: [0, 0, 0.78, 0], FR: [0, 0, 0.54, 0], HL: [0, 0.03, 0.26, 24], HR: [0, 0, 0.04, 36] } },
        { t: 0.62, move: [0, 0.02, 0.47], bones: { body: [-9, 0, 0], neck: [-12, 9, 0], nape: [-8, 9, 0], head: [12, 9, 24], ear: [-14, 0, 0], tail1: [26, 0, 0], tail2: [24, 0, 0] }, feet: { FL: [0, 0, 0.78, 0], FR: [0, 0, 0.54, 0], HL: [0, 0, 0.32, 0], HR: [0, 0, 0.06, 28] } },
        { t: 0.76, move: [0, -0.04, 0.38], bones: { neck: [8, 0, 0], tail1: [8, 0, 0] }, feet: { FL: [0, 0.07, 0.5, 24], FR: [0, 0, 0.5, 0], HL: [0, 0, 0.32, 0], HR: [0, 0.05, 0.14, 20] } },
        { t: 0.88, move: [0, -0.01, 0.16], bones: { neck: [4, 0, 0] }, feet: { FL: [0, 0, 0.16, 0], FR: [0, 0.06, 0.24, 24], HL: [0, 0.04, 0.14, 14], HR: [0, 0, 0.06, 0] } }, { t: 1 } ] },
      // Lashes out behind with both hind feet.
      kick: { seconds: 1.05, keys: [
        { t: 0 }, { t: 0.25, move: [0, -0.06, 0.06], bones: { body: [5, 0, 0], neck: [10, 0, 0] } },
        { t: 0.48, way: 'snap', move: [0, 0.03, 0.1], bones: { body: [17, 0, 0], neck: [-6, 0, 0], head: [-10, 0, 0], tail1: [30, 0, 0], tail2: [30, 0, 0], hoofH: [40, 0, 0] }, feet: { HL: [0, 0.52, -0.62, 74], HR: [0, 0.44, -0.54, 70] } },
        { t: 0.62, move: [0, 0.02, 0.06], bones: { body: [12, 0, 0], neck: [0, 0, 0], tail1: [16, 0, 0], hoofH: [20, 0, 0] }, feet: { HL: [0, 0.34, -0.2, 50], HR: [0, 0.3, -0.16, 50] } }, { t: 0.82, move: [0, -0.04, 0] }, { t: 1 } ] },
      // Down on the breast like every cow: the knees first, then the haunches sink over onto one hip, all feet out to the same side. She chews with her head up, then lets the neck sink in a soft bend and sleeps with the chin on the ground beside her knees.
      rest: { seconds: 5, hold: true, keys: [
        { t: 0 }, { t: 0.12, move: [0, -0.26, 0.05], bones: { body: [10, 0, 0], neck: [4, 0, 0] }, feet: { F: [0, 0, -0.05, 40], H: [0, 0, 0.1, 0] } },
        { t: 0.22, move: [0, -0.42, 0.02], lie: 0.4, bones: { body: [7, 0, 3], hips: [-8, 0, 2], neck: [2, 0, 0], hoofF: [80, 0, 0], hoofH: [-22, 0, 0] }, feet: { F: [0.03, -0.06, -0.08, 84], H: [0.06, -0.03, 0.3, -34] } },
        // Moment, how far the head is down, how far the eyes are shut, jaw down, jaw sideways.
        ...([[0.33, 0, 0, 0, 0], [0.37, 0, 0, 9, 5], [0.41, 0, 0, 1, -4], [0.45, 0, 0.1, 9, 5], [0.49, 0, 0.1, 1, -4], [0.53, 0, 0.1, 8, 4], [0.57, 0, 0.1, 0, 0], [0.66, 0, 0.3, 0, 0], [0.88, 1, 0.9, 0, 0], [1, 1, 1, 0, 0]] as number[][]).map(([t, down, eyes, jaw, chew]) => ({ t, move: [0, -0.6, 0] as V3, lie: 1, eyes, bones: {
          body: [-1, 0, 16], hips: [-14, -10, 8], neck: [-6 + 54 * down, 5 * down, 0], nape: [-4 + 22 * down, 6 * down, 0], head: [10 - 72 * down, 6 * down, -6 * down], jaw: [jaw, chew, 0], ear: [0, 0, -14 * eyes],
          hoofF: [36, 0, 0], hoofH: [-64, 0, 0], tail2: [20, 16, 0], tail3: [20, 26, 0], tail4: [16, 24, 0], tail5: [12, 16, 0], udder: [-82, 0, 0] } as Record<string, V3>,
          feet: { FL: [0.06, -0.09, -0.1, 97], FR: [0.06, -0.09, 0, 92], HL: [0.24, -0.09, 0.62, -88], HR: [-0.1, -0.09, 0.56, -88] } as Record<string, [number, number, number, number]> })) ] },
      // The knees hit the ground first, the haunches follow, then she rolls onto her side and the head comes down last.
      fall: { seconds: 1.6, hold: true, keys: [
        { t: 0 }, { t: 0.12, way: 'snap', move: [0, -0.05, -0.04], bones: { neck: [-14, 8, 0], head: [-10, 0, 0], jaw: [12, 0, 0], ear: [0, 20, 0] } },
        { t: 0.34, way: 'fall', move: [0, -0.32, 0.1], bones: { body: [14, 0, 5], neck: [-6, 6, 0], head: [4, 0, 0], jaw: [8, 0, 0], hoofF: [60, 0, 0] }, feet: { F: [0, 0, -0.16, 70], H: [0, 0, 0.06, 0] } },
        { t: 0.52, move: [0, -0.52, 0.06], lie: 0.6, loose: 0.1, bones: { body: [5, 0, 24], neck: [10, 8, 8], head: [4, 0, 0], hoofF: [100, 0, 0], hoofH: [-40, 0, 0] }, feet: { F: [0.03, -0.08, -0.08, 92], H: [0.1, -0.06, 0.34, -60] } },
        { t: 0.76, way: 'fall', move: [0.08, -0.5, 0.02], lie: 1, loose: 0.8, eyes: 0.4, bones: { body: [0, 0, 72], neck: [2, 0, -14], head: [2, 0, 0] }, feet: { FL: [0, 0.1, 0.06, 60], FR: [0, 0.1, -0.04, 70], HL: [0, 0.06, 0.14, 0], HR: [0, 0.06, 0.22, -10] } },
        { t: 0.88, way: 'fall', move: [0.12, -0.5, 0], lie: 1, loose: 1, eyes: 0.8, bones: { body: [0, 0, 95], neck: [4, -4, 6], head: [6, 0, 0], jaw: [3, 0, 0], earL: [0, 0, 20], earR: [0, 0, 10] }, feet: { FL: [0, 0.08, 0.14, 28], FR: [0, 0.06, -0.02, 38], HL: [0, 0.08, -0.06, 20], HR: [0, 0.06, 0.12, 12] } },
        { t: 1, move: [0.12, -0.5, 0], lie: 1, loose: 1, eyes: 1, bones: { body: [0, 0, 92], neck: [4, -4, 0], head: [6, 0, 0], jaw: [2, 0, 0], earL: [0, 0, -70], earR: [0, 0, 20] }, feet: { FL: [0, 0, 0.1, 34], FR: [0, 0, -0.06, 40], HL: [0, 0, 0, 24], HR: [0, 0, 0.16, 14] } } ] }, hurt: hurtClip({ leg: 0.95, fold: 'hooves' }),
      // Grazing: the muzzle reaches out into the grass, closes, tears it off with a pull to the side and moves on to the next bite.
      eat: { seconds: 3.6, loop: 0.25, keys: [{ t: 0 }, ...([[0.25, 0, 0, 10, 0], [0.34, 0, 0, 1, 0], [0.42, 9, 7, 1, 8], [0.5, 4, 9, 9, 3], [0.59, 0, 6, 1, 0], [0.67, 9, -2, 1, -8], [0.75, 4, -7, 9, -4], [0.84, 0, -8, 1, 0], [0.92, 9, -4, 1, 7], [1, 0, 0, 10, 0]] as number[][]).map(([t, up, side, jaw, twist]) => ({ t, move: [0, -0.13, 0.05] as V3, bones: { body: [10, 0, 0], neck: [58 - up, side, 0], nape: [30, side, 0], head: [-50 + up * 0.8, side, twist], jaw: [jaw, jaw > 5 ? 3 : 0, 0] } as Record<string, V3>, feet: { FL: [0, 0, 0.24, 0], FR: [0, 0, -0.1, 4] } as Record<string, [number, number, number, number]> }))] },
      call: { seconds: 2.4, keys: [{ t: 0 }, { t: 0.2, bones: { neck: [8, 0, 0], head: [4, 0, 0] } }, { t: 0.38, bones: { neck: [-4, 0, 0], nape: [-6, 0, 0], head: [-26, 0, 0], jaw: [14, 0, 0], ear: [0, 14, 0] } }, { t: 0.7, bones: { neck: [-5, 0, 0], nape: [-7, 0, 0], head: [-28, 0, 0], jaw: [12, 0, 0], ear: [0, 14, 0] } }, { t: 1 }] },
    },
  },
  points: { mouth: { bone: 'head', at: H(0, -0.1, 0.53) }, feed: { bone: 'head', at: H(0, -0.12, 0.64) }, back: { bone: 'chest', at: [0, 1.38, 0.3] }, saddle: { bone: 'body', at: [0, 1.37, 0.06] },
    footL: { bone: 'body', at: [0.4, 0.78, 0.2] }, footR: { bone: 'body', at: [-0.4, 0.78, 0.2] }, hands: { bone: 'neck', at: [0, 1.42, 0.62] } },
  body: { radius: 0.38, height: 1.6, length: 2.6 },
};
