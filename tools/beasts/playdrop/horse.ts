/** Horse. The mount of the pack: one build, six coats from bay to zebra. */
import { hurtClip } from './core/clips';
import { Field } from './core/field';
import { cells, clamp, clouds, hash, mix, noise, rgb, shade, step, type RGB, type V3 } from './core/math';
import type { AnimalSpec, Colors, Hair, Hard, Level, Mass } from './core/types';
import { walker } from './core/walker';

// The head hangs at an angle, so it is written in its own frame: x to the left, `up` out of the face, `s` from the poll to the lips.
const POLL: V3 = [0, 2.07, 0.97], TILT = 50, SIN = Math.sin(TILT * Math.PI / 180), COS = Math.cos(TILT * Math.PI / 180);
const BIG = 1.07;
const H = (x: number, up: number, s: number): V3 => [x * BIG, POLL[1] + (up * COS - s * SIN) * BIG, POLL[2] + (up * SIN + s * COS) * BIG];
const face = ([, y, z]: V3): [number, number] => { const a = y - POLL[1], b = z - POLL[2]; return [(a * COS + b * SIN) / BIG, (b * COS - a * SIN) / BIG]; };
const skull = (x: number, up: number, s: number, r: V3, k: number, more: Partial<Mass> = {}): Mass => ({ bone: 'head', ball: H(x, up, s), r: [r[0] * BIG, r[1] * BIG, r[2] * BIG], turn: [TILT, 0, 0], k, ...more });

/** The crest of the neck from withers to poll: how far along (0 to 1) and how far off a point is. */
const CREST: [number, number][] = [[1.56, 0.38], [1.72, 0.54], [1.88, 0.68], [2.02, 0.82], [2.1, 0.95]];
const crest = ([x, y, z]: V3): [number, number] => {
  let near = 9, where = 0;
  for (let i = 0; i < CREST.length - 1; i++) {
    const [ay, az] = CREST[i], [by, bz] = CREST[i + 1], dy = by - ay, dz = bz - az, t = clamp(((y - ay) * dy + (z - az) * dz) / (dy * dy + dz * dz)), d = Math.hypot(x, y - ay - dy * t, z - az - dz * t);
    if (d < near) { near = d; where = (i + t) / (CREST.length - 1); }
  }
  return [where, near];
};

/** Zebra: which stripe a point is on. Upright on the ribs, fanned from the withers into the neck and from the flank over the rump, rings round the legs. */
const stripe = (p: V3, bone: string, level: number): number => {
  const [x, y, z] = p, wide = level === 1 ? 0.149 : level === 2 ? 0.15 : level === 3 ? 0.27 : 0.155, leg = wide * (level === 1 ? 1 : level === 3 ? 0.85 : level === 2 ? 0.68 : 0.58), front = 0.4, back = -0.14, flank = level === 3 ? 0.78 : 0.96;
  // Pixels only know straight bars: upright on the trunk, level everywhere else.
  if (level === 1) return bone === 'body' || bone === 'chest' || bone === 'hips' ? z / wide + 0.25 : bone === 'head' ? z / 0.202 + 0.724 : y / wide + 0.1;
  if (bone === 'head' || bone === 'jaw') { const [up, s] = face(p); return (s * 1.15 + up * 0.25 - Math.abs(x) * 0.8) / (wide * (level === 3 ? 0.68 : level === 2 ? 0.95 : 0.45)); }
  if (y < 1 && z > 0.2 && /^(arm|fore|knee|hoofF)/.test(bone)) return y / leg;
  if (z >= back && z < front) return (z - back) / wide;
  if (z >= front) {
    const dy = (level === 5 ? 1.75 : 1.66) - y, dz = z - front, turn = Math.atan2(dz, dy), most = 0.85, base = (front - back) / wide;
    return turn >= 0 && turn < most ? base + turn * 0.46 / wide : base + (most * 0.46 + Math.max(0, (dz * 0.66 - dy * 0.75) * 1.1)) / wide;
  }
  if (y >= flank) return -Math.atan2(back - z, y - flank + 0.02) * 0.52 / (wide * 1.2);
  return -Math.PI / 2 * 0.52 / (wide * 1.2) - (flank - y) / leg;
};
/** 0 on the light stripe, 1 in the middle of the dark one. */
const dark = (phase: number): number => 1 - Math.abs((phase - Math.floor(phase)) * 2 - 1);

/** Look 5: soft shade in the furrows between the muscles and a little light on their backs. y, z of both ends, width, how much. */
const FURROWS: [number, number, number, number, number, number][] = [
  [1.5, 0.43, 1.2, 0.63, 0.04, -0.16], [1.36, 0.24, 0.95, 0.27, 0.045, -0.2], [1.26, -0.2, 1.04, -0.31, 0.05, -0.12], [1.32, -0.6, 1.0, -0.53, 0.05, -0.13], [0.86, -0.63, 0.74, -0.712, 0.016, -0.08], [0.86, 0.455, 0.6, 0.48, 0.02, -0.1],
  [1.42, 0.35, 1.14, 0.54, 0.05, 0.12], [1.22, 0.37, 1.05, 0.42, 0.055, 0.1], [1.42, -0.42, 1.2, -0.44, 0.08, 0.1], [1.2, -0.68, 1.0, -0.63, 0.035, 0.08], [1.4, 0.1, 1.38, -0.12, 0.08, 0.08], [0.92, -0.5, 0.78, -0.6, 0.035, 0.08]];
const relief = ([, y, z]: V3): number => FURROWS.reduce((k, [ay, az, by, bz, r, much]) => {
  const dy = by - ay, dz = bz - az, t = clamp(((y - ay) * dy + (z - az) * dz) / (dy * dy + dz * dz)), d = Math.hypot(y - ay - dy * t, z - az - dz * t) / r;
  return k + much * Math.exp(-d * d);
}, 1);

/** Look 5, light and dark within the coat: dapples on barrel, shoulder and rump, and short hair in many fine tones. */
const dapple = (p: V3): number => {
  const [, y, z] = p, much = step(0.62, 0.35, z) * step(0.92, 1.08, y) * step(1.52, 1.4, y) * (0.55 + 0.45 * step(-0.1, -0.35, z)), c = cells([p[0] * 0.8, y, z], 6.6, 0.6);
  return 1 + much * (0.4 * step(0.6, 0.2, c.near) - 0.16) + (clouds(p, 5) - 0.5) * 0.16;
};
/** Look 5, the dry lower leg: light on bone, knee and fetlock, a dark line between the cannon bone and its tendon. */
const sinew = ([, y, z]: V3, side: number): number => {
  const front = z < 0 ? z + 0.735 : z - 0.507, low = z < 0 ? 0.54 : 0.45, on = step(0.2, 0.25, y) * step(low + 0.02, low - 0.03, y), bell = (v: number, w: number): number => Math.exp(-((v / w) ** 2));
  return 1 + on * side * (0.45 * bell(front - 0.004, 0.014) - 0.5 * bell(front + 0.022, 0.009) + 0.25 * bell(front + 0.038, 0.01)) + 0.3 * bell(y - (z < 0 ? 0.62 : 0.495), 0.035) + 0.3 * bell(y - 0.21, 0.025) - 0.25 * bell(y - (z < 0 ? 0.54 : 0.44), 0.02) - 0.25 * bell(y - 0.165, 0.018);
};

/** Pinto: large brown shields on white, placed by hand. y, z, height, length and side (0 = both). */
const SHIELDS: [number, number, number, number, number][] = [[1.16, 0.62, 0.36, 0.26, 0], [1.32, 0.38, 0.12, 0.13, 1], [1.24, -0.1, 0.27, 0.2, 1], [1.4, -0.24, 0.13, 0.17, 1], [1.33, 0.02, 0.2, 0.27, -1], [1.3, -0.66, 0.34, 0.23, 0], [1.02, -0.52, 0.17, 0.14, -1], [1.86, 0.92, 0.2, 0.2, 0]];
const brown = ([x, y, z]: V3): number => {
  let most = 0;
  const wave = (noise(x * 5 + 9, y * 6, z * 6) - 0.5) * 0.7 + (noise(x * 13, y * 13, z * 13) - 0.5) * 0.2;
  // A shield of one flank ends in a curve just over the spine.
  for (const [cy, cz, h, l, side] of SHIELDS) most = Math.max(most, 1.5 - Math.hypot((y - cy) / h, (z - cz) / l) + wave - Math.max(0, -side * x) * 7);
  return most;
};
const lockTone = (p: V3, t: number, r: number, c: Colors): RGB => {
  const zebra = c.stripe && dark(stripe(p, 'neck', 5)) > 0.5, base = zebra ? c.stripe : c.patch && brown(p) < 0.5 ? c.patch : c.mane;
  return shade(base, 0.75 + 0.36 * t + (r - 0.5) * 0.28);
};
/** Facets: three clear values, so that single locks read. */
const lockStep = (p: V3, t: number, r: number, c: Colors): RGB => shade(lockTone(p, 0.35 + t * 0.4, 0.5, c), [0.9, 1.2, 1.55][Math.floor(r * 2.999)]);
/** Real hair: darker at the root, some locks bleached to brown, all of them towards the tip. */
const lockFur = (p: V3, t: number, r: number, c: Colors): RGB => { const k = lockTone(p, t, 0.32 + 0.36 * (r * 7 % 1), c); return c.stripe ? k : mix(shade(k, 0.86), shade(c.side, 0.8), (0.05 + 0.2 * r * r) * (0.2 + t * 0.8)); };
const tailFur = (p: V3, t: number, r: number, c: Colors): RGB => { const k = shade(c.stripe && p[1] < 1.15 ? c.stripe : c.mane, 0.78 + 0.36 * t + (r * 7 % 1 - 0.5) * 0.14); return c.stripe ? k : mix(k, shade(c.side, 0.8), (0.1 + 0.2 * r) * (0.3 + t * 0.7)); };

const striped = (c: Colors): boolean => !!c.stripe, falling = (c: Colors): boolean => !c.stripe;
/** The brush of the zebra without strands: a plate along the crest, banded like the neck. */
const brush = (bone: string, path: V3[], r: number[], bands: number): Hard => ({ bone, path, r: Array.from({ length: bands + 1 }, (_, i) => r[0] + (r[1] - r[0]) * i / bands), flat: 0.3, face: [1, 0, 0],
  color: Array.from({ length: bands * 2 }, (_, i) => i >> 1 & 1 ? '$stripe' : '$mane'), rough: 0.9, only: [3, 4], when: striped });

/** The same levels for a group of masses. */
const at = (only: Level[], list: Mass[]): Mass[] => list.map(m => ({ only, ...m }));
const SMOOTH: Level[] = [3, 4, 5];
/** A hoof that widens to the ground; in fine voxels two cubes wide and three long. */
const hoof = (bone: string, x: number, z: number, cube: number): Hard[] => [
  ...([[3, 0.049, 0.058]] as [Level, number, number][]).map(([level, top, mid]): Hard => ({ bone, path: [[x, 0.118, z - 0.004], [x, 0.055, z + 0.012], [x, 0, z + 0.019]], r: [top, mid, 0.067], color: ['$hoof', '$hoof', '$sole'], mirror: true, rough: 0.5, only: [level] })),
  // The toon hoof leans forward: a slanted front wall, a low heel.
  { bone, path: [[x, 0.13, z - 0.024], [x, 0.09, z - 0.006], [x, 0.03, z + 0.022], [x, 0, z + 0.026]], r: [0.05, 0.058, 0.071, 0.074], color: ['$hoof', '$hoof', '$hoof', '$sole'], mirror: true, rough: 0.5, only: [4] },
  { bone, path: [[x, 0.12, z - 0.02], [x, 0.074, z], [x, 0.03, z + 0.0155], [x, 0.012, z + 0.0165]], r: [0.0405, 0.048, 0.056, 0.063, 0.066], color: ['$crown', '$crown', '$wall', '$wall', '$wall', '$sole'], mirror: true, rough: 0.7, only: [5] },
  { bone, path: [[0.15, 0.06, cube], [0.15, 0, cube]], r: [0.074, 0.074], color: '$hoof', mirror: true, only: [2] }];

/** The toon body: few large forms that run into each other, so light and shade meet in one clean line. */
const toonBody: Mass[] = at([4], [
  // Trunk: deep girth, high withers that run out into a level back, a rounded croup, a belly that rises to the flank.
  { bone: 'chest', ball: [0, 1.18, 0.38], r: [0.215, 0.345, 0.3], k: 0.05 },
  { bone: 'body', limb: [[0, 1.2, 0.22], [0, 1.225, -0.18]], ra: 0.295, rb: 0.265, wide: 0.95, k: 0.1 },
  { bone: 'body', limb: [[0, 1.06, 0.2], [0, 1.1, -0.06]], ra: 0.225, rb: 0.215, k: 0.1 },
  { bone: 'body', limb: [[0, 1.1, -0.06], [0, 1.2, -0.36]], ra: 0.215, rb: 0.185, k: 0.1 },
  { bone: 'body', limb: [[0, 1.435, 0.16], [0, 1.415, -0.24]], ra: 0.09, rb: 0.095, wide: 1.1, k: 0.08 },
  { bone: 'chest', limb: [[0, 1.575, 0.33], [0, 1.465, -0.03]], ra: 0.066, rb: 0.066, wide: 0.8, k: 0.1 },
  { bone: 'hips', limb: [[0, 1.385, -0.12], [0, 1.35, -0.36]], ra: 0.115, rb: 0.135, wide: 1.25, k: 0.1 },
  { bone: 'hips', limb: [[0, 1.335, -0.42], [0, 1.285, -0.62]], ra: 0.138, rb: 0.115, wide: 1.25, k: 0.1 },
  // Breast and shoulder: one slope from the withers down into the forearm.
  { bone: 'chest', limb: [[0, 1.38, 0.5], [0, 1.08, 0.46]], ra: 0.17, rb: 0.13, k: 0.1 },
  { bone: 'chest', limb: [[0, 1.24, 0.5], [0, 1.03, 0.49]], ra: 0.115, rb: 0.11, wide: 1.35, k: 0.1 },
  { bone: 'chest', limb: [[0.085, 1.44, 0.36], [0.145, 1.16, 0.47]], ra: 0.085, rb: 0.11, mirror: true, k: 0.16 },
  { bone: 'armL', limb: [[0.15, 1.16, 0.47], [0.15, 0.92, 0.46]], ra: 0.108, rb: 0.085, mirror: true, k: 0.1 },
  // Haunch: widest at the hip, narrowing without a bump to the hock.
  { bone: 'hips', ball: [0.1, 1.25, -0.46], r: [0.16, 0.235, 0.25], turn: [18, 0, 0], mirror: true, k: 0.1 },
  { bone: 'thighL', limb: [[0.12, 1.26, -0.47], [0.128, 0.93, -0.49]], ra: 0.2, rb: 0.115, wide: 0.7, mirror: true, k: 0.1 },
  { bone: 'thighL', limb: [[0.11, 1.22, -0.655], [0.112, 0.9, -0.61]], ra: 0.11, rb: 0.076, wide: 0.9, mirror: true, k: 0.05 },
  { bone: 'shinL', limb: [[0.128, 0.95, -0.495], [0.148, 0.65, -0.715]], ra: 0.115, rb: 0.05, wide: 0.72, mirror: true, k: 0.05 },
  { bone: 'shinL', limb: [[0.128, 0.92, -0.6], [0.15, 0.69, -0.76]], ra: 0.08, rb: 0.03, wide: 0.9, mirror: true, k: 0.05 },
  // Neck: deep at the shoulder, slim at the throat, arched along the crest.
  { bone: 'neck', limb: [[0, 1.32, 0.5], [0, 1.6, 0.755]], ra: 0.225, rb: 0.15, wide: 0.6, k: 0.1 },
  { bone: 'neck', limb: [[0, 1.52, 0.42], [0, 1.78, 0.66]], ra: 0.075, rb: 0.078, wide: 0.7, k: 0.1 },
  { bone: 'nape', limb: [[0, 1.6, 0.755], [0, 1.91, 0.94]], ra: 0.146, rb: 0.1, wide: 0.6, k: 0.07 },
  { bone: 'nape', limb: [[0, 1.78, 0.66], [0, 2.01, 0.87]], ra: 0.076, rb: 0.066, wide: 0.72, k: 0.08 },
  // Fore leg: forearm that narrows to a flat knee, straight cannon, small fetlock, sloping pastern.
  { bone: 'foreL', limb: [[0.15, 0.95, 0.458], [0.157, 0.52, 0.5]], ra: 0.088, rb: 0.042, mirror: true, k: 0.06 },
  { bone: 'kneeL', ball: [0.157, 0.49, 0.503], r: [0.038, 0.04, 0.038], mirror: true, k: 0.02 },
  // Hind leg: angular hock with its point, upright cannon.
  { bone: 'hockL', limb: [[0.15, 0.665, -0.735], [0.15, 0.61, -0.738]], ra: 0.045, rb: 0.036, mirror: true, k: 0.03 },
  { bone: 'hockL', ball: [0.15, 0.675, -0.778], r: [0.026, 0.05, 0.028], mirror: true, k: 0.04 },
  // Tail: a dock out of the croup and a slim core; the hair itself is made of long locks.
  { bone: 'tail1', limb: [[0, 1.36, -0.62], [0, 1.335, -0.82]], ra: 0.06, rb: 0.056, k: 0.06 },
  { bone: 'tail2', limb: [[0, 1.335, -0.82], [0, 1.12, -0.96]], ra: 0.056, rb: 0.062, k: 0.05 },
  { bone: 'tail3', limb: [[0, 1.12, -0.96], [0, 0.88, -1]], ra: 0.062, rb: 0.062, k: 0.04 },
  { bone: 'tail4', limb: [[0, 0.88, -1], [0, 0.64, -1.01]], ra: 0.062, rb: 0.04, k: 0.04 },
  { bone: 'tail5', limb: [[0, 0.64, -1.01], [0, 0.5, -1.02]], ra: 0.04, rb: 0.01, k: 0.04 },
]);

/** Clean lower legs for the toon: one turned form for knee, cannon and fetlock, one for the pastern. Height, how far forward, half width. */
const SHINS: [string, number, [number, number, number][]][] = [
  ['kneeL', 0.156, [[0.555, 0.5, 0.034], [0.53, 0.502, 0.05], [0.49, 0.506, 0.0545], [0.45, 0.503, 0.048], [0.41, 0.497, 0.0405], [0.34, 0.494, 0.038], [0.27, 0.493, 0.0385], [0.235, 0.491, 0.044], [0.2, 0.489, 0.048], [0.17, 0.492, 0.042], [0.15, 0.497, 0.03]]], ['hoofFL', 0.155, [[0.215, 0.49, 0.036], [0.17, 0.505, 0.0385], [0.13, 0.524, 0.043], [0.1, 0.538, 0.048]]],
  ['hockL', 0.15, [[0.665, -0.735, 0.034], [0.635, -0.737, 0.05], [0.595, -0.739, 0.053], [0.55, -0.741, 0.047], [0.5, -0.742, 0.0415], [0.4, -0.743, 0.039], [0.28, -0.744, 0.039], [0.24, -0.746, 0.044], [0.2, -0.748, 0.048], [0.17, -0.745, 0.042], [0.15, -0.74, 0.03]]], ['hoofHL', 0.15, [[0.215, -0.747, 0.036], [0.17, -0.732, 0.0385], [0.13, -0.713, 0.043], [0.1, -0.699, 0.048]]]];
const toonShins: Hard[] = SHINS.flatMap(([bone, x, line]): Hard[] => {
  const base: Hard = { bone, path: line.map(([y, z]): V3 => [x, y, z]), r: line.map(l => l[2]), sides: 10, mirror: true, rough: 0.9, only: [4], color: '$sock', when: falling };
  return [base, { ...base, when: striped, r: Array.from({ length: 15 }, (_, i) => { const f = i / 14 * (line.length - 1), k = Math.min(line.length - 2, Math.floor(f)); return line[k][2] + (line[k + 1][2] - line[k][2]) * (f - k); }),
    color: Array.from({ length: 30 }, (_, i) => dark(stripe([x, line[0][0] + (line[line.length - 1][0] - line[0][0]) * i / 29, line[0][1]], bone, 4)) > 0.5 ? '$stripe' : '$side') }];
});

/** The toon mane: a few long locks that rise over the crest and flow down the left side of the neck in one soft S, each with its own length. */
const toonNeck = new Field(toonBody.filter(m => /^(neck|nape|chest|body)/.test(m.bone)), ['neck', 'nape', 'chest', 'chestR', 'body'], 4);
const toonLocks: Hard[] = (() => {
  const onCrest = (t: number): [number, number] => { const f = clamp(t) * (CREST.length - 1), i = Math.min(CREST.length - 2, Math.floor(f)), u = f - i; return [CREST[i][0] + (CREST[i + 1][0] - CREST[i][0]) * u, CREST[i][1] + (CREST[i + 1][1] - CREST[i][1]) * u]; };
  // Place on the crest, length, half width, how far the tip trails back, how strong the wave is, lift.
  const rows: number[][] = [[0.17, 0.24, 0.044, 0.14, 0.02, 0], [0.31, 0.4, 0.056, 0.16, 0.035, 0.014], [0.45, 0.5, 0.062, 0.14, 0.045, 0], [0.59, 0.56, 0.064, 0.13, 0.05, 0.018], [0.73, 0.52, 0.062, 0.1, 0.05, 0.002], [0.87, 0.42, 0.056, 0.06, 0.04, 0.018], [0.97, 0.3, 0.046, 0.02, 0.03, 0.004]];
  const locks = rows.flatMap(([t, long, half, back, wave, lift], i): Hard[] => {
    const [y0, z0] = onCrest(t); let x = 0;
    const path = Array.from({ length: 8 }, (_, k): V3 => {
      const s = k / 7, y = y0 + 0.02 - (long + 0.02) * s, z = z0 + 0.03 - (back + 0.03) * s + wave * Math.sin(s * 5.4 - 0.4);
      let out = 0.3; while (out > 0 && toonNeck.at(out, y, z) > 0) out -= 0.004;
      x = k === 0 ? 0.01 : Math.max(out + half * 0.22 + lift, k === 1 ? 0.045 : x * 0.96);
      return [x, y, z];
    });
    const base: Hard = { bone: t < 0.5 ? 'mane1' : 'mane2', path, r: [0.5, 0.85, 1, 1, 0.92, 0.74, 0.46, 0.04].map(r => r * half), flat: 0.4, face: [1, 0.2, 0], sides: 8, rough: 0.9, only: [4], color: '$mane' };
    const tone = (k: string, l: string, m: string): string[] => [k, k, l, m, l, k, k, k];
    const patched = brown([0.1, y0, z0]) < 0.5, dye = i % 2 ? tone('$lock', '$lock', '$shine') : tone('$mane', '$lock', '$shine');
    return [{ ...base, color: dye, when: c => falling(c) && !(c.patch && patched) }, ...(patched ? [{ ...base, color: ['$patch', '$patch', '$star', '$patch'], when: (c: Colors) => !!c.patch }] : [])];
  });
  // Forelock: three locks between the ears that part over the forehead.
  const fringe = ([[0, 0.03, 0.27, 0.026], [0.02, 0.055, 0.2, 0.02], [-0.02, -0.04, 0.21, 0.021]] as number[][]).map(([from, to, s, half], i): Hard => ({ bone: 'forelock', path: [[from * 0.6, 0.03, -0.01], [from, 0.056 + i * 0.004, 0.05], [from + (to - from) * 0.4, 0.05, 0.11], [from + (to - from) * 0.8, 0.036, s * 0.78], [to, 0.03, s]].map(([x, up, q]) => H(x, up, q)),
    r: [half * 0.7, half, half, half * 0.7, 0.001], flat: 0.45, face: [0, COS, SIN], sides: 8, rough: 0.9, only: [4], color: ['$mane', '$lock', '$shine', '$lock', '$mane'], when: falling }));
  // Tail: long locks that hang from the dock one over the other, the band of light at one height across all of them.
  const fall = (y: number): number => { const line = [[1.335, -0.82], [1.12, -0.96], [0.88, -1], [0.64, -1.01], [0.3, -1.02]], i = Math.max(0, line.findIndex((_, j) => j === 3 || y >= line[j + 1][0])); return line[i][1] + (line[i + 1][1] - line[i][1]) * clamp((line[i][0] - y) / (line[i][0] - line[i + 1][0])); };
  // Bone, height of the root, length, side it hangs on (0 behind, 90 left), half width, how far the tip swings back.
  const hang: number[][] = [[2, 1.35, 0.44, -70, 0.05, 0.03], [2, 1.36, 0.4, 5, 0.05, 0.09], [2, 1.34, 0.46, 75, 0.054, 0.04], [3, 1.15, 0.64, -110, 0.05, 0.02], [3, 1.17, 0.62, -30, 0.05, 0.13], [3, 1.12, 0.66, 40, 0.052, 0.12], [3, 1.1, 0.6, 130, 0.048, -0.03], [4, 0.94, 0.52, -60, 0.044, 0.04], [4, 0.93, 0.56, 70, 0.046, 0.05]];
  const tail = hang.flatMap(([n, y0, long, angle, half, back], i): Hard[] => {
    const a = angle * Math.PI / 180, out: V3 = [Math.sin(a), 0, -Math.cos(a)], ys = Array.from({ length: 8 }, (_, k) => y0 - long * k / 7);
    const path = ys.map((y, k): V3 => { const s = k / 7, r = k ? 0.05 + half * 0.3 : 0.03; return [out[0] * r + 0.018 * Math.sin(s * 5 + i), y, fall(y) + out[2] * r - back * s * s + 0.016 * Math.sin(s * 6 + i * 2)]; });
    const base: Hard = { bone: 'tail' + n, path, r: [0.6, 0.9, 1, 1, 0.94, 0.78, 0.46, 0.04].map(r => r * half), flat: 0.45, face: [out[0], 0.15, out[2]], sides: 8, rough: 0.9, only: [4], color: '$stripe', when: striped };
    return [...(n > 2 ? [base] : []), { ...base, when: falling, color: ys.map(y => { const d = Math.abs(y - 1.0 - 0.03 * Math.sin(i * 2.4)); return d < 0.05 ? '$shine' : d < 0.12 || i % 2 ? '$lock' : '$mane'; }) }];
  });
  return [...locks, ...fringe, ...tail];
})();

export const spec: AnimalSpec = {
  id: 'horse', label: 'Horse', group: 'Farm animals', tags: ['horse', 'mount', 'ride', 'pony', 'farm', 'zebra', 'gallop', 'mane'], places: ['forest', 'savanna'],
  roles: ['mount', 'hero', 'companion'], about: 'A saddle horse with a flowing mane that walks, gallops, rears and grazes, in six coats from bay to zebra.',
  bones: {
    body: [null, [0, 1.2, 0.02]], hips: ['body', [0, 1.26, -0.22]], chest: ['body', [0, 1.22, 0.22]],
    neck: ['chest', [0, 1.3, 0.52]], nape: ['neck', [0, 1.64, 0.77]], head: ['nape', [0, 1.98, 0.96]], jaw: ['head', H(0, -0.12, 0.2)],
    mane1: ['neck', [0, 1.62, 0.48]], mane2: ['nape', [0, 1.88, 0.72]], forelock: ['head', H(0, 0.03, 0.05)],
    earL: ['head', H(0.05, 0.03, 0.02)], earR: ['head', H(-0.05, 0.03, 0.02)],
    tail1: ['hips', [0, 1.4, -0.7]], tail2: ['tail1', [0, 1.35, -0.84]], tail3: ['tail2', [0, 1.12, -0.96]], tail4: ['tail3', [0, 0.88, -1]], tail5: ['tail4', [0, 0.64, -1.01]],
    armL: ['chest', [0.17, 1.12, 0.62]], foreL: ['armL', [0.18, 0.92, 0.4]], kneeL: ['foreL', [0.16, 0.475, 0.5]], hoofFL: ['kneeL', [0.155, 0.205, 0.5]],
    armR: ['chest', [-0.17, 1.12, 0.62]], foreR: ['armR', [-0.18, 0.92, 0.4]], kneeR: ['foreR', [-0.16, 0.475, 0.5]], hoofFR: ['kneeR', [-0.155, 0.205, 0.5]],
    thighL: ['hips', [0.14, 1.2, -0.5]], shinL: ['thighL', [0.18, 0.92, -0.36]], hockL: ['shinL', [0.15, 0.59, -0.74]], hoofHL: ['hockL', [0.15, 0.205, -0.735]],
    thighR: ['hips', [-0.14, 1.2, -0.5]], shinR: ['thighR', [-0.18, 0.92, -0.36]], hockR: ['shinR', [-0.15, 0.59, -0.74]], hoofHR: ['hockR', [-0.15, 0.205, -0.735]],
  },
  flesh: [
    ...toonBody,
    ...at([3], [
      // Trunk: deep girth, sprung ribs, raised withers, a level back and a rounded croup.
      { bone: 'chest', ball: [0, 1.17, 0.4], r: [0.21, 0.335, 0.32], k: 0.05 },
      { bone: 'chest', limb: [[0, 1.5, 0.38], [0, 1.41, 0.04]], ra: 0.08, rb: 0.075, wide: 0.7, k: 0.1 },
      { bone: 'body', limb: [[0, 1.17, 0.26], [0, 1.21, -0.16]], ra: 0.295, rb: 0.25, wide: 0.94, k: 0.1 },
      { bone: 'body', ball: [0, 1.08, -0.04], r: [0.24, 0.205, 0.36], k: 0.1 },
      { bone: 'hips', limb: [[0, 1.315, -0.08], [0, 1.33, -0.38]], ra: 0.145, rb: 0.16, wide: 1.15, k: 0.1 },
      { bone: 'hips', limb: [[0, 1.33, -0.38], [0, 1.255, -0.62]], ra: 0.16, rb: 0.135, wide: 1.15, k: 0.1 },
      { bone: 'hips', ball: [0.095, 1.24, -0.49], r: [0.15, 0.215, 0.25], turn: [22, 0, 0], mirror: true, k: 0.1 },
      // Two breast muscles with a groove between, and the shoulder that slopes from the withers to its point.
      { bone: 'chest', limb: [[0, 1.4, 0.49], [0, 1.1, 0.45]], ra: 0.165, rb: 0.125, k: 0.1 },
      { bone: 'chest', limb: [[0.078, 1.2, 0.545], [0.09, 1.0, 0.535]], ra: 0.075, rb: 0.08, mirror: true, k: 0.035 },
      { bone: 'chest', limb: [[0.075, 1.45, 0.36], [0.148, 1.12, 0.52]], ra: 0.075, rb: 0.088, mirror: true, k: 0.07 },
      { bone: 'chest', ball: [0.156, 1.12, 0.4], r: [0.08, 0.17, 0.125], turn: [-18, 0, 0], mirror: true, k: 0.05 },
      // Neck: set high into the shoulder, slim at the throat, arched along the crest.
      { bone: 'neck', limb: [[0, 1.29, 0.52], [0, 1.6, 0.76]], ra: 0.222, rb: 0.148, wide: 0.58, k: 0.09 },
      { bone: 'neck', limb: [[0, 1.5, 0.42], [0, 1.78, 0.65]], ra: 0.075, rb: 0.075, wide: 0.7, k: 0.1 },
      { bone: 'nape', limb: [[0, 1.6, 0.76], [0, 1.91, 0.94]], ra: 0.146, rb: 0.1, wide: 0.6, k: 0.07 },
      { bone: 'nape', limb: [[0, 1.78, 0.65], [0, 2.01, 0.87]], ra: 0.072, rb: 0.066, wide: 0.72, k: 0.08 },
      // Fore leg: muscled forearm, flat knee, dry cannon with its tendon, fetlock, sloping pastern.
      { bone: 'foreL', limb: [[0.17, 0.96, 0.45], [0.163, 0.53, 0.495]], ra: 0.094, rb: 0.045, mirror: true, k: 0.06 },
      { bone: 'foreL', ball: [0.18, 0.82, 0.475], r: [0.058, 0.15, 0.076], mirror: true, k: 0.05 },
      { bone: 'kneeL', ball: [0.16, 0.48, 0.505], r: [0.052, 0.062, 0.056], mirror: true, k: 0.022 },
      { bone: 'kneeL', limb: [[0.158, 0.45, 0.492], [0.155, 0.22, 0.494]], ra: 0.041, rb: 0.038, wide: 0.78, mirror: true, k: 0.03 },
      { bone: 'hoofFL', ball: [0.155, 0.2, 0.495], r: [0.044, 0.045, 0.052], mirror: true, k: 0.025 },
      { bone: 'hoofFL', limb: [[0.155, 0.19, 0.505], [0.155, 0.095, 0.554]], ra: 0.036, rb: 0.046, mirror: true, k: 0.025 },
      // Hind leg: stifle, strong gaskin with its tendon, sharp hock.
      { bone: 'shinL', limb: [[0.168, 0.96, -0.485], [0.152, 0.64, -0.7]], ra: 0.112, rb: 0.047, wide: 0.84, mirror: true, k: 0.07 },
      { bone: 'shinL', limb: [[0.155, 0.92, -0.6], [0.15, 0.68, -0.75]], ra: 0.082, rb: 0.033, wide: 0.9, mirror: true, k: 0.06 },
      { bone: 'hockL', limb: [[0.15, 0.645, -0.73], [0.15, 0.55, -0.724]], ra: 0.048, rb: 0.048, mirror: true, k: 0.025 },
      { bone: 'hockL', ball: [0.15, 0.655, -0.77], r: [0.027, 0.055, 0.03], mirror: true, k: 0.045 },
      { bone: 'hockL', limb: [[0.15, 0.55, -0.732], [0.15, 0.22, -0.736]], ra: 0.047, rb: 0.039, wide: 0.76, mirror: true, k: 0.03 },
      { bone: 'hoofHL', ball: [0.15, 0.2, -0.737], r: [0.044, 0.045, 0.052], mirror: true, k: 0.025 },
      { bone: 'hoofHL', limb: [[0.15, 0.19, -0.727], [0.15, 0.1, -0.68]], ra: 0.035, rb: 0.045, mirror: true, k: 0.025 },
    ]),
    ...at([5], [
      // Lifelike trunk: deep girth, belly that rises to the flank, high withers that run out into a level back, rounded croup.
      { bone: 'chest', ball: [0, 1.18, 0.36], r: [0.2, 0.345, 0.3], k: 0.05 },
      { bone: 'body', limb: [[0, 1.2, 0.2], [0, 1.225, -0.18]], ra: 0.295, rb: 0.262, wide: 0.95, k: 0.08 },
      { bone: 'body', limb: [[0, 1.07, 0.2], [0, 1.09, -0.02]], ra: 0.225, rb: 0.215, k: 0.08 },
      { bone: 'body', limb: [[0, 1.09, -0.02], [0, 1.19, -0.34]], ra: 0.215, rb: 0.185, k: 0.08 },
      { bone: 'body', limb: [[0, 1.43, 0.16], [0, 1.42, -0.24]], ra: 0.085, rb: 0.095, wide: 1.1, k: 0.07 },
      { bone: 'chest', limb: [[0, 1.54, 0.35], [0, 1.45, 0.02]], ra: 0.058, rb: 0.065, wide: 0.66, k: 0.09 },
      { bone: 'hips', limb: [[0, 1.395, -0.12], [0, 1.385, -0.36]], ra: 0.115, rb: 0.14, wide: 1.25, k: 0.09 },
      { bone: 'hips', limb: [[0, 1.375, -0.42], [0, 1.325, -0.61]], ra: 0.142, rb: 0.124, wide: 1.25, k: 0.09 },
      // A hollow behind the elbow, and one between the last rib and the haunch.
      { bone: 'body', limb: [[0.33, 1.34, 0.17], [0.27, 0.92, 0.23]], ra: 0.035, rb: 0.04, mirror: true, cut: true, k: 0.12 },
      { bone: 'body', limb: [[0.33, 1.33, -0.2], [0.3, 1.08, -0.27]], ra: 0.05, rb: 0.065, mirror: true, cut: true, k: 0.16 },
      // Haunch: point of the hip, great muscle of the croup, front and back edge of the thigh with a groove between.
      { bone: 'hips', ball: [0.16, 1.4, -0.28], r: [0.06, 0.06, 0.09], mirror: true, k: 0.12 },
      { bone: 'hips', ball: [0.105, 1.3, -0.45], r: [0.155, 0.185, 0.22], turn: [18, 0, 0], mirror: true, k: 0.07 },
      { bone: 'thighL', limb: [[0.15, 1.24, -0.38], [0.178, 1.0, -0.4]], ra: 0.115, rb: 0.092, wide: 0.86, mirror: true, k: 0.07 },
      { bone: 'thighL', limb: [[0.115, 1.27, -0.66], [0.158, 0.94, -0.6]], ra: 0.108, rb: 0.094, wide: 0.95, mirror: true, k: 0.05 },
      { bone: 'thighL', limb: [[0.16, 1.2, -0.52], [0.18, 0.96, -0.5]], ra: 0.1, rb: 0.09, wide: 0.85, mirror: true, k: 0.05 },
      { bone: 'shinL', ball: [0.178, 0.955, -0.385], r: [0.054, 0.066, 0.064], mirror: true, k: 0.045 },
      // Shoulder: the blade slopes from the withers to the point of the shoulder, the triceps fills the corner down to the elbow.
      { bone: 'chest', limb: [[0.085, 1.46, 0.33], [0.152, 1.17, 0.525]], ra: 0.075, rb: 0.085, mirror: true, k: 0.07 },
      { bone: 'chest', ball: [0.156, 1.13, 0.4], r: [0.082, 0.19, 0.12], turn: [-24, 0, 0], mirror: true, k: 0.06 },
      { bone: 'armL', limb: [[0.158, 1.13, 0.56], [0.172, 0.97, 0.45]], ra: 0.078, rb: 0.09, mirror: true, k: 0.05 },
      { bone: 'chest', limb: [[0.07, 1.24, 0.54], [0.085, 1.0, 0.53]], ra: 0.085, rb: 0.078, mirror: true, k: 0.08 },
      // Neck: deep where it leaves the shoulder, slim at the throat, arched along the crest, one long muscle down each side.
      { bone: 'neck', limb: [[0, 1.33, 0.5], [0, 1.6, 0.755]], ra: 0.225, rb: 0.15, wide: 0.55, k: 0.07 },
      { bone: 'neck', limb: [[0, 1.52, 0.42], [0, 1.78, 0.66]], ra: 0.075, rb: 0.078, wide: 0.66, k: 0.09 },
      { bone: 'nape', limb: [[0, 1.6, 0.755], [0, 1.91, 0.94]], ra: 0.146, rb: 0.1, wide: 0.6, k: 0.07 },
      { bone: 'nape', limb: [[0, 1.78, 0.66], [0, 2.01, 0.87]], ra: 0.076, rb: 0.066, wide: 0.7, k: 0.08 },
      { bone: 'neck', limb: [[0.07, 1.68, 0.84], [0.112, 1.24, 0.6]], ra: 0.04, rb: 0.07, mirror: true, k: 0.07 },
      // Fore leg: forearm with a full muscle in front and behind, flat knee, cannon with its tendon, fetlock, sloping pastern.
      { bone: 'foreL', limb: [[0.17, 0.97, 0.455], [0.16, 0.53, 0.5]], ra: 0.094, rb: 0.042, mirror: true, k: 0.05 },
      { bone: 'foreL', ball: [0.182, 0.83, 0.5], r: [0.05, 0.15, 0.056], turn: [-6, 0, 0], mirror: true, k: 0.035 },
      { bone: 'foreL', ball: [0.165, 0.88, 0.415], r: [0.055, 0.12, 0.05], turn: [-10, 0, 0], mirror: true, k: 0.04 },
      { bone: 'kneeL', limb: [[0.158, 0.53, 0.502], [0.157, 0.455, 0.506]], ra: 0.045, rb: 0.043, wide: 1.14, mirror: true, k: 0.03 },
      { bone: 'kneeL', ball: [0.159, 0.51, 0.462], r: [0.02, 0.036, 0.018], mirror: true, k: 0.02 },
      { bone: 'kneeL', limb: [[0.157, 0.45, 0.508], [0.155, 0.22, 0.506]], ra: 0.031, rb: 0.03, wide: 0.95, mirror: true, k: 0.03 },
      { bone: 'kneeL', limb: [[0.157, 0.5, 0.47], [0.155, 0.2, 0.476]], ra: 0.022, rb: 0.021, mirror: true, k: 0.018 },
      { bone: 'hoofFL', ball: [0.155, 0.21, 0.495], r: [0.04, 0.05, 0.041], mirror: true, k: 0.034 },
      { bone: 'hoofFL', limb: [[0.155, 0.18, 0.505], [0.155, 0.11, 0.537]], ra: 0.033, rb: 0.04, mirror: true, k: 0.025 },
      // Hind leg: wide gaskin, the cord of the heel with a hollow before it, a flat angular hock, and the cannon bone upright below.
      { bone: 'shinL', limb: [[0.17, 0.95, -0.475], [0.152, 0.64, -0.71]], ra: 0.112, rb: 0.041, wide: 0.82, mirror: true, k: 0.05 },
      { bone: 'shinL', limb: [[0.155, 0.96, -0.61], [0.149, 0.7, -0.768]], ra: 0.086, rb: 0.027, wide: 0.88, mirror: true, k: 0.05 },
      { bone: 'hockL', limb: [[0.15, 0.665, -0.708], [0.15, 0.54, -0.731]], ra: 0.044, rb: 0.041, mirror: true, k: 0.04 },
      { bone: 'hockL', limb: [[0.149, 0.705, -0.78], [0.15, 0.56, -0.772]], ra: 0.025, rb: 0.022, mirror: true, k: 0.022 },
      { bone: 'hockL', limb: [[0.15, 0.56, -0.771], [0.15, 0.2, -0.765]], ra: 0.022, rb: 0.021, mirror: true, k: 0.018 },
      { bone: 'hockL', limb: [[0.15, 0.55, -0.732], [0.15, 0.22, -0.735]], ra: 0.034, rb: 0.031, wide: 0.92, mirror: true, k: 0.03 },
      { bone: 'hoofHL', ball: [0.15, 0.21, -0.745], r: [0.04, 0.05, 0.041], mirror: true, k: 0.034 },
      { bone: 'hoofHL', limb: [[0.15, 0.18, -0.735], [0.15, 0.11, -0.697]], ra: 0.033, rb: 0.04, mirror: true, k: 0.025 },
    ]),
    ...at(SMOOTH, [
      // Head: long dry wedge, big round cheek, fine muzzle with open nostrils.
      skull(0, -0.045, 0.1, [0.084, 0.082, 0.12], 0.05),
      { bone: 'head', limb: [H(0, -0.055, 0.16), H(0, -0.07, 0.5)], ra: 0.082, rb: 0.054, wide: 0.98, k: 0.04 },
      { bone: 'head', limb: [H(0, -0.012, 0.16), H(0, -0.034, 0.48)], ra: 0.043, rb: 0.028, wide: 1.1, k: 0.03 },
      skull(0.05, -0.13, 0.17, [0.046, 0.108, 0.118], 0.03, { mirror: true }),
      skull(0.072, -0.004, 0.17, [0.024, 0.016, 0.046], 0.04, { mirror: true, only: [3, 4] }), skull(0.066, -0.009, 0.185, [0.022, 0.014, 0.085], 0.07, { mirror: true, only: [5] }), skull(0.075, 0.009, 0.192, [0.02, 0.011, 0.044], 0.022, { mirror: true, only: [5] }), skull(0.072, -0.062, 0.21, [0.02, 0.01, 0.045], 0.03, { mirror: true, only: [5] }),
      skull(0, -0.072, 0.545, [0.054, 0.049, 0.064], 0.035),
      skull(0, -0.088, 0.588, [0.044, 0.034, 0.03], 0.025),
      skull(0.032, -0.044, 0.555, [0.028, 0.029, 0.046], 0.02, { mirror: true }),
      { bone: 'jaw', limb: [H(0, -0.165, 0.24), H(0, -0.133, 0.5)], ra: 0.056, rb: 0.032, wide: 1.1, k: 0.04 },
      { bone: 'jaw', ball: H(0, -0.133, 0.553), r: [0.04, 0.029, 0.045], turn: [TILT, 0, 0], k: 0.025 },
    ]),
    ...at([3], [
      // Tail: a dock that grows out of the croup, then one long fall of hair.
      { bone: 'tail1', limb: [[0, 1.355, -0.66], [0, 1.33, -0.84]], ra: 0.056, rb: 0.056, k: 0.06 },
      { bone: 'tail2', limb: [[0, 1.33, -0.84], [0, 1.12, -0.96]], ra: 0.056, rb: 0.076, k: 0.04 },
      { bone: 'tail3', limb: [[0, 1.12, -0.96], [0, 0.88, -1]], ra: 0.076, rb: 0.083, k: 0.04 },
      { bone: 'tail4', limb: [[0, 0.88, -1], [0, 0.64, -1.01]], ra: 0.083, rb: 0.068, k: 0.04 },
      { bone: 'tail5', limb: [[0, 0.64, -1.01], [0, 0.4, -0.99]], ra: 0.068, rb: 0.012, k: 0.04 },
    ]),
    ...at([5], [
      { bone: 'tail1', limb: [[0, 1.35, -0.62], [0, 1.27, -0.78]], ra: 0.062, rb: 0.048, k: 0.07 },
      { bone: 'tail2', limb: [[0, 1.27, -0.78], [0, 1.1, -0.825]], ra: 0.046, rb: 0.052, k: 0.05 },
      { bone: 'tail3', limb: [[0, 1.1, -0.825], [0, 0.88, -0.87]], ra: 0.052, rb: 0.056, k: 0.04 },
      { bone: 'tail4', limb: [[0, 0.88, -0.87], [0, 0.64, -0.905]], ra: 0.056, rb: 0.042, k: 0.04 },
      { bone: 'tail5', limb: [[0, 0.64, -0.905], [0, 0.4, -0.93]], ra: 0.042, rb: 0.01, k: 0.04 },
    ]),
    // Fills the pit in front of the eye and the fold between cheek and mouth.
    ...at([5], [skull(0.05, -0.03, 0.28, [0.024, 0.017, 0.05], 0.045, { mirror: true }), { bone: 'head', limb: [H(0.046, -0.11, 0.28), H(0.036, -0.112, 0.4)], ra: 0.021, rb: 0.015, mirror: true, k: 0.03 }]),
    // Hidden in the skull: the longest bar of a bone is the axis its hair pattern winds round. This one runs through the middle of the cheeks, so the pattern lies even on them.
    ...at([5], [{ bone: 'head', limb: [H(0, -0.03, 0.06), H(0, -0.14, 0.44)], ra: 0.004, rb: 0.004, k: 0.001 }]),
    ...at([5], [{ bone: 'head', limb: [H(0.058, -0.03, 0.548), H(0.052, -0.052, 0.57)], ra: 0.012, rb: 0.007, mirror: true, cut: true, k: 0.014 }]),
    ...at([3, 5], [{ bone: 'head', limb: [H(0.072, -0.066, 0.25), H(0.052, -0.076, 0.42)], ra: 0.016, rb: 0.01, mirror: true, k: 0.035 }]),
    // The great muscles of the thigh move with the leg in smooth skin; on the facets they belong to the trunk, so the buttock is one curve.
    ...at([3], [
      { bone: 'armL', ball: [0.148, 1.12, 0.45], r: [0.098, 0.25, 0.115], turn: [16, 0, 0], mirror: true, k: 0.05 },
      { bone: 'hips', limb: [[0.12, 1.24, -0.52], [0.13, 1.1, -0.48]], ra: 0.19, rb: 0.13, wide: 0.6, mirror: true, k: 0.06 },
      { bone: 'hips', limb: [[0.1, 1.24, -0.68], [0.12, 1.1, -0.64]], ra: 0.09, rb: 0.07, wide: 1, mirror: true, k: 0.05 },
      { bone: 'thighL', ball: [0.143, 1.09, -0.51], r: [0.12, 0.29, 0.185], turn: [-10, 0, 0], mirror: true, k: 0.05 },
      { bone: 'thighL', limb: [[0.14, 1.12, -0.64], [0.155, 0.92, -0.6]], ra: 0.11, rb: 0.088, wide: 0.95, mirror: true, k: 0.05 },
      { bone: 'hips', ball: [0.14, 1.37, -0.33], r: [0.06, 0.065, 0.1], mirror: true, k: 0.1 },
      { bone: 'jaw', limb: [H(0, -0.14, 0.26), H(0, -0.124, 0.52)], ra: 0.068, rb: 0.05, wide: 1.1, k: 0.03 },
      // The cheek reaches down over the jaw as far as the corner of the mouth.
      { bone: 'head', limb: [H(0, -0.115, 0.2), H(0, -0.1, 0.48)], ra: 0.09, rb: 0.052, wide: 0.86, k: 0.03 }]),
    // The ink line needs a little more bone; the mane stands up along the crest where hair is not made of strands.
    ...at([3], [{ bone: 'mane2', limb: [[0, 1.93, 0.76], [0, 1.99, 0.93]], ra: 0.09, rb: 0.085, wide: 0.6, k: 0.03 }]),
    ...at([4], [
      // A straight wedge down to the lips, so the nose is no knob.
      { bone: 'head', limb: [H(0, -0.058, 0.36), H(0, -0.071, 0.545)], ra: 0.066, rb: 0.056, wide: 0.98, k: 0.04 },
    ]),
    ...at([4], [
      { bone: 'mane1', limb: [[0, 1.6, 0.36], [0, 1.79, 0.56]], ra: 0.042, rb: 0.078, wide: 0.7, k: 0.03 },
      { bone: 'mane2', limb: [[0, 1.79, 0.56], [0, 1.94, 0.71]], ra: 0.078, rb: 0.084, wide: 0.7, k: 0.03 },
      { bone: 'mane2', limb: [[0, 1.94, 0.71], [0, 2.08, 0.88]], ra: 0.084, rb: 0.07, wide: 0.7, k: 0.03 },
      { bone: 'mane2', limb: [[0, 2.08, 0.88], [0, 2.095, 0.985]], ra: 0.07, rb: 0.05, wide: 0.8, k: 0.03 }]),
    ...at([3], [
      { bone: 'mane1', limb: [[0, 1.63, 0.38], [0, 1.83, 0.58]], ra: 0.035, rb: 0.06, wide: 0.6, k: 0.02 },
      { bone: 'mane2', limb: [[0, 1.83, 0.58], [0, 2.07, 0.85]], ra: 0.06, rb: 0.055, wide: 0.6, k: 0.02 },
      { bone: 'mane2', limb: [[0, 2.07, 0.85], [0, 2.075, 0.985]], ra: 0.055, rb: 0.045, wide: 0.8, k: 0.02 }]),
    // Fine voxels: few square masses on the grid of the cubes, two cubes to a cannon bone, three to a knee and a hoof.
    ...at([2], [
      // A round barrel between a deep chest and a round haunch: the muscles swell out of it in steps of one cube.
      { bone: 'body', ball: [0, 1.2, 0], r: [0.255, 0.25, 0.56], k: 0.001 }, { bone: 'body', ball: [0, 1.2, 0], r: [0.2, 0.315, 0.58], k: 0.001 },
      { bone: 'chest', limb: [[0, 1.34, 0.4], [0, 1.03, 0.4]], ra: 0.2, rb: 0.2, wide: 1.3, k: 0.001 }, { bone: 'chest', ball: [0, 1.17, 0.35], r: [0.292, 0.35, 0.2], turn: [-22, 0, 0], k: 0.001 },
      { bone: 'chest', limb: [[0, 1.51, 0.38], [0, 1.46, 0.14]], ra: 0.075, rb: 0.06, k: 0.001 },
      { bone: 'hips', ball: [0, 1.25, -0.43], r: [0.255, 0.27, 0.31], k: 0.001 }, { bone: 'hips', ball: [0, 1.25, -0.43], r: [0.21, 0.31, 0.32], k: 0.001 },
      { bone: 'hips', ball: [0, 1.17, -0.5], r: [0.292, 0.36, 0.25], turn: [-14, 0, 0], k: 0.001 },
      { bone: 'neck', limb: [[0, 1.33, 0.5], [0, 1.66, 0.75]], ra: 0.215, rb: 0.16, wide: 0.66, k: 0.001 },
      { bone: 'nape', limb: [[0, 1.62, 0.76], [0, 1.95, 0.94]], ra: 0.155, rb: 0.12, wide: 0.68, k: 0.02 },
      { bone: 'mane1', limb: [[0, 1.55, 0.36], [0, 1.8, 0.6]], ra: 0.09, rb: 0.09, wide: 0.6, k: 0.01 },
      { bone: 'mane2', limb: [[0, 1.8, 0.6], [0, 2.1, 0.88]], ra: 0.09, rb: 0.075, wide: 0.6, k: 0.01 },
      { bone: 'mane1', limb: [[0.125, 1.6, 0.52], [0.125, 1.75, 0.66]], ra: 0.09, rb: 0.09, wide: 0.45, k: 0.01 },
      { bone: 'mane2', limb: [[0.11, 1.74, 0.68], [0.1, 1.97, 0.86]], ra: 0.1, rb: 0.07, wide: 0.45, k: 0.01 },
      { bone: 'head', ball: [0, 1.96, 1.05], r: [0.135, 0.145, 0.16], k: 0.001 },
      { bone: 'head', limb: [[0, 1.9, 1.08], [0, 1.625, 1.36]], ra: 0.145, rb: 0.1, wide: 0.95, k: 0.001 },
      { bone: 'head', ball: [0, 1.82, 1.08], r: [0.145, 0.12, 0.11], k: 0.001 },
      { bone: 'jaw', limb: [[0, 1.74, 1.13], [0, 1.6, 1.29]], ra: 0.1, rb: 0.08, wide: 0.95, k: 0.001 },
      { bone: 'armL', limb: [[0.15, 1.1, 0.45], [0.15, 0.95, 0.48]], ra: 0.135, rb: 0.115, mirror: true, k: 0.001 },
      { bone: 'foreL', limb: [[0.15, 0.95, 0.49], [0.15, 0.56, 0.5]], ra: 0.105, rb: 0.065, mirror: true, k: 0.02 },
      { bone: 'kneeL', ball: [0.15, 0.475, 0.515], r: [0.065, 0.075, 0.075], mirror: true, k: 0.01 },
      { bone: 'kneeL', limb: [[0.15, 0.44, 0.5], [0.15, 0.14, 0.5]], ra: 0.06, rb: 0.06, mirror: true, k: 0.01 },
      { bone: 'thighL', limb: [[0.15, 1.16, -0.49], [0.15, 0.97, -0.47]], ra: 0.2, rb: 0.155, wide: 0.7, mirror: true, k: 0.001 },
      { bone: 'shinL', limb: [[0.15, 0.95, -0.49], [0.15, 0.66, -0.7]], ra: 0.145, rb: 0.075, wide: 0.86, mirror: true, k: 0.001 },
      { bone: 'hockL', ball: [0.15, 0.625, -0.72], r: [0.065, 0.085, 0.08], mirror: true, k: 0.02 },
      { bone: 'hockL', limb: [[0.15, 0.56, -0.7], [0.15, 0.14, -0.7]], ra: 0.06, rb: 0.06, mirror: true, k: 0.01 },
      { bone: 'tail1', limb: [[0, 1.42, -0.66], [0, 1.36, -0.82]], ra: 0.07, rb: 0.07, k: 0.01 },
      { bone: 'tail2', limb: [[0, 1.36, -0.82], [0, 1.12, -0.95]], ra: 0.07, rb: 0.09, k: 0.01 },
      { bone: 'tail3', limb: [[0, 1.12, -0.95], [0, 0.88, -1]], ra: 0.09, rb: 0.105, k: 0.01 },
      { bone: 'tail4', limb: [[0, 0.88, -1], [0, 0.64, -1]], ra: 0.105, rb: 0.09, k: 0.01 },
      { bone: 'tail5', limb: [[0, 0.64, -1], [0, 0.42, -1]], ra: 0.09, rb: 0.045, k: 0.01 }]),
  ],
  mouth: { head: 'head', jaw: 'jaw', hinge: H(0, -0.112, 0.47), tip: H(0, -0.115, 0.6), half: 0.056, gap: 0.0056, inside: '#33191a' },
  hard: [
    // Ears: upright leaves with a hollow, set apart on the corners of the skull and turned a little out.
    { bone: 'earL', path: [H(0.05, -0.012, 0.05), H(0.068, 0.028, 0.012), H(0.069, 0.064, -0.02), H(0.051, 0.098, -0.044)], r: [0.026, 0.044, 0.037, 0.003], flat: 0.55, face: [0.5, -0.1, 1], scoop: 0.85, color: ['$ear', '$ear', '$ear', '$tip'], inside: '$cup', mirror: true, rough: 0.9, only: [3, 4, 5] },
    { bone: 'earL', path: [[0.1, 2.08, 1.02], [0.1, 2.2, 1.0], [0.1, 2.3, 0.99]], r: [0.055, 0.05, 0.022], face: [0, 0, 1], color: ['$ear', '$ear', '$tip'], inside: '$cup', mirror: true, rough: 0.9, only: [2] },
    brush('neck', [[0, 1.6, 0.36], [0, 1.72, 0.47], [0, 1.85, 0.6]], [0.05, 0.125], 6), brush('nape', [[0, 1.83, 0.58], [0, 1.96, 0.72], [0, 2.07, 0.85], [0, 2.1, 0.98]], [0.125, 0.09], 8),
    // Open nostrils for the facets and one dark cube for the voxels.
    { bone: 'head', path: [H(0.042, -0.026, 0.535), H(0.049, -0.038, 0.556), H(0.043, -0.054, 0.57)], r: [0.004, 0.014, 0.005], flat: 0.35, face: [1, 0.05, 0.35], color: '$nostril', mirror: true, rough: 0.8, only: [3] },
    { bone: 'head', path: [[0.075, 1.625, 1.425], [0.075, 1.625, 1.426]], r: [0.02, 0.02], color: '$nostril', mirror: true, only: [2] },
    ...toonLocks, ...toonShins,
    ...hoof('hoofFL', 0.155, 0.553, 0.525), ...hoof('hoofHL', 0.15, -0.68, -0.675),
  ],
  eyes: [{ bone: 'head', at: H(0.088, -0.024, 0.2), r: 0.031, look: [1, 0.04, 0.3], out: 0.42, cube: 1.88, iris: '#42220f', white: '#20130d', lid: '$lid', pupil: 'bar', wide: 1.08, mirror: true, real: { r: 0.035, out: 0.42, wide: 0.86, big: 1.2, iris: '#4a2814', lid: '$fold' } }],
  hair: [
    // The brush of the zebra stands straight up along the crest.
    { only: [5], when: striped, where: (p, n, b) => { const [t, d] = crest(p); return b === 'head' || Math.abs(p[0]) > 0.04 || n[1] - n[2] < 0.3 ? 0 : step(0.14, 0.1, d) * step(0.06, 0.12, t) * step(1, 0.96, t); }, length: 0.12, width: 0.018, lift: 0.95, thick: 9800,
      lie: [0, 1, -0.8], color: (p, t, r, c): RGB => shade(lockTone(p, t, r, c), 1.05) },
    // Level 3: few broad locks laid like tiles, all on the near side, longest at the middle of the neck.
    ...([[0.34, 0.3, 0.76], [0.68, 0.2, 0.82], [0.05, 0.19, 0.38]] as V3[]).map(([from, length, to]): Hair => ({ only: [3], when: falling, where: (p, n, b) => { const [t, d] = crest(p); return b === 'head' || p[0] < 0 || n[0] < 0.6 || Math.abs(n[1]) > (b.startsWith('mane') ? 0.3 : 0.45) ? 0 : step(0.2, 0.12, d) * step(from, from + 0.06, t) * step(to, to - 0.04, t) ; }, length, width: 0.022, lift: 0.03, thick: 2500,
      lie: [0, -3, -0.1], color: lockStep })),
    { only: [3], where: (p, _n, b) => { const [up, s] = face(p); return b === 'head' && up > -0.04 && Math.abs(p[0]) < 0.045 && s > 0.05 && s < 0.17 ? 1 : 0; }, length: 0.16, width: 0.0115, lift: 0.1, thick: 9000,
      lie: p => [p[0] * 6, -SIN * 3, COS * 3], color: lockTone },
    // Real hair: fine locks of many lengths, rooted along the crest. They gather in strands: denser here, thinner there, each leaning its own way.
    ...([[0.16, 0.2, 0.95, 9000, 0.0042], [0.3, 0.3, 0.8, 8000, 0.0038], [0.36, 0.42, 0.72, 6500, 0.0034], [0.58, 0.25, 0.97, 7000, 0.0036], [0.06, 0.2, 0.36, 6000, 0.0036]] as number[][]).map(([from, length, to, thick, width], i): Hair => ({ only: [5], when: falling, where: (p, n, b) => { const [t, d] = crest(p); return (b === 'head' && face(p)[1] > 0 ? 0 : 1) * step(0.105, 0.08, d) * step(0.7, 0.86, n[0]) * step(from - 0.04, from + 0.06, t) * step(to + 0.04, to - 0.06, t) * (0.35 + 0.9 * step(0.3, 0.6, noise(t * 17 + i * 7, i * 3, 1))); }, length, width, lift: length < 0.28 ? -0.06 : 0.01,
      thick, lie: p => { const t = crest(p)[0]; return [0.1, -3, -0.35 - 1.1 * step(0.55, 0.8, t) + (1.5 - step(0.5, 0.75, t)) * (noise(t * 13, i * 2.3, 5) - 0.5)]; }, color: lockFur })),
    // Over the ridge: hair that falls to the near side, and a thin fringe that falls to the far one.
    ...([[1, 0.17, 9000], [1, 0.27, 6000], [-1, 0.2, 6000], [-1, 0.3, 3500]] as number[][]).map(([side, length, thick]): Hair => ({ only: [5], when: falling, where: (p, n, b) => { const [t, d] = crest(p), out = n[0] * side; return (b === 'head' && face(p)[1] > 0.015 ? 0 : 1) * step(0.13, 0.1, d) * (side > 0 ? step(0.12, 0.3, out) * step(0.88, 0.78, out) : step(0.45, 0.65, out) * step(0.055, 0.045, d)) * step(0.1, 0.2, t) * step(1, 0.96, t); }, length, width: 0.0038, lift: -0.14, thick,
      lie: [side * 1.4, -3, -0.3], color: lockFur })),
    { only: [5], when: falling, where: (p, n, b) => { const [t, d] = crest(p); return (b === 'head' && face(p)[1] > 0.01 ? 0 : 1) * step(0.13, 0.1, d) * step(0.4, 0.25, Math.abs(n[0])) * step(0.12, 0.22, t); }, length: 0.15, width: 0.0042, lift: -0.12, thick: 8500, lie: [0.5, -1, -1], color: lockFur },
    // The forelock parts the ears and lies flat down the middle of the forehead.
    ...([[0.2, 11000], [0.13, 11000]] as number[][]).map(([length, thick]): Hair => ({ only: [5], where: (p, _n, b) => { const [up, s] = face(p); return b === 'head' && up > -0.03 ? step(0.04, 0.026, Math.abs(p[0])) * step(-0.03, 0, s) * step(0.11, 0.08, s) : 0; }, length, width: 0.004, lift: -0.05, thick,
      lie: p => [p[0] * 6 + 0.2, -SIN * 3, COS * 3], color: lockFur })),
    // The tail: short hair flat over the dock, below it long fine hair that falls close to the middle and closes to a point.
    { only: [5], where: (p, n, b) => b === 'tail1' || b === 'tail2' ? step(-0.66, -0.7, p[2]) * step(-0.75, -0.55, n[1]) : 0, length: 0.13, width: 0.0055, lift: -0.13, thick: 11000, lie: p => [-p[0] * 5, -3, -1.4 * step(1.24, 1.32, p[1])], color: tailFur },
    ...([[0.4, 0.0056, 6800, 0], [0.5, 0.0044, 3000, 0], [0.4, 0.0095, 3600, 1]] as number[][]).map(([length, width, thick, kind]): Hair => ({ only: [5], when: kind ? striped : falling, where: (p, n, b) => b === 'tail5' ? step(0.45, 0.6, p[1]) * 0.7 : b.startsWith('tail') && b !== 'tail1' ? step(0.85, 0.75, n[1]) * step(1.24, 1.14, p[1]) * step(-0.755, -0.785, p[2]) : 0, length, width, lift: -0.2, thick,
      lie: p => [-p[0] * (kind ? 7 : 20), -3, kind ? 0 : -0.42 - (p[2] + 0.835 + 0.21 * (1.1 - p[1])) * 16], color: tailFur })),
    { only: [3], where: (p, n, b) => Math.abs(n[1]) > 0.55 ? 0 : b === 'tail1' ? step(-0.73, -0.79, p[2]) : b === 'tail5' ? step(0.42, 0.55, p[1]) * 0.6 : b.startsWith('tail') ? 1 : 0, length: 0.36, width: 0.019, lift: 0.04, thick: 1400,
      lie: p => [0, -3, p[1] > 1.12 ? -1.6 : -0.2], color: (p, t, r, c): RGB => shade(c.stripe && p[1] < 1.15 ? c.stripe : c.mane, 0.72 + 0.4 * t + (r - 0.5) * 0.28) },
  ],
  coats: {
    bay: { back: '#5a2c12', side: '#824522', belly: '#9c683f', points: '#2a201c', sock: '#3d2e28', mane: '#2d211c', lock: '#3f2a1f', shine: '#74482e', muzzle: '#3b2a23', star: '#efe6d8', ear: '#6f391b', tip: '#2b1d17', cup: '#a57d66', lid: '#47250f', ring: '#8f5830', spark: '#b39c86', hoof: '#5f4e3f', sole: '#3a3029', wall: '#35302d', crown: '#544740', fold: '#54301d', nostril: '#120b0a', lips: '#1c1210' },
    white: { back: '#dcd8d0', side: '#ece8e0', belly: '#f3f0ea', points: '#d6d0c6', sock: '#ded8ce', mane: '#f7f4ec', lock: '#e6e1d6', shine: '#ffffff', muzzle: '#8f8580', ear: '#e2ddd4', tip: '#cfc8bd', cup: '#c79f92', lid: '#8f857d', ring: '#cfc6bc', spark: '#8d6b54', hoof: '#8b7c6a', sole: '#6b5e50', wall: '#5f5850', crown: '#a79788', fold: '#a59a90', nostril: '#3a302d', lips: '#6a605b' },
    black: { back: '#211d1f', side: '#2c272a', belly: '#343033', points: '#1c181a', sock: '#2b2529', mane: '#171416', lock: '#262126', shine: '#4e4650', muzzle: '#3b3536', ear: '#282326', tip: '#1c181a', cup: '#6e5d58', lid: '#151214', ring: '#5b4d49', spark: '#b39c86', hoof: '#3a332f', sole: '#231f1d', wall: '#35312f', crown: '#4d443f', fold: '#2a2325', nostril: '#0d0b0b', lips: '#1a1617' },
    palomino: { back: '#b97f35', side: '#d29a4b', belly: '#e6bf80', points: '#c58d44', sock: '#cd9750', mane: '#f3e8cf', lock: '#e6d3aa', shine: '#fffaec', muzzle: '#7d5b45', star: '#f6efe0', ear: '#c68d40', tip: '#a8742f', cup: '#dcb48c', lid: '#8a5f2f', ring: '#e0b56c', spark: '#b39c86', hoof: '#7d6a55', sole: '#584a3b', wall: '#574c42', crown: '#97795a', fold: '#8d6235', nostril: '#2c1c15', lips: '#573d2e' },
    pinto: { back: '#6b3a1e', side: '#874b26', belly: '#96592f', points: '#efe8dc', sock: '#f4eee4', mane: '#3a2115', lock: '#4e2d1b', shine: '#80502f', muzzle: '#8d6a5c', patch: '#f0eadf', star: '#f4eee4', ear: '#7a4323', tip: '#4a2a18', cup: '#b98d78', lid: '#4d2a17', ring: '#925830', spark: '#b39c86', hoof: '#94826c', sole: '#6d5f4e', wall: '#6e6152', crown: '#b3a08b', fold: '#5e3520', nostril: '#33211b', lips: '#694c40' },
    zebra: { back: '#e9e3d6', side: '#efeadf', belly: '#f6f3ec', points: '#efeadf', sock: '#efeadf', mane: '#efeadf', muzzle: '#332b29', stripe: '#1f1b1a', ear: '#e6e0d3', tip: '#1f1b1a', cup: '#8d7f78', lid: '#1f1b1a', ring: '#f6f3ec', spark: '#8d6b54', hoof: '#3a3330', sole: '#241f1d', wall: '#3a3532', crown: '#554c46', fold: '#1f1b1a', nostril: '#0f0c0c', lips: '#1a1615' },
  },
  coat: ({ p, n, bone, c, level, edge, mottle }) => {
    const [x, y, z] = p, [t, d] = crest(p), isHead = bone === 'head' || bone === 'jaw', hair = /^(tail[2-5]|mane|forelock)/.test(bone) || bone === 'tail1' && z < (level === 5 ? -0.69 - 0.07 * noise(x * 70, y * 9, z * 9) : -0.745);
    const [up, s] = level === 1 ? [0, 0.2] : face(p);
    // Darker along the topline: by the way a facet or cube looks up, but by height in real fur, where it must run softly.
    let k = level === 4 ? rgb(c.side) : mix(c.side, c.back, level === 5 ? step(1.12, 1.52, y - Math.max(0, z - 0.35)) : step(0.2, 0.95, n[1]));
    // Pixels: dark along the back, light under the belly and the throat, on trunk and upper legs alike, so no box stands out. The border is stippled.
    const stipple = level === 1 ? (hash(Math.round(x * 26.8), Math.round(y * 26.8), Math.round(z * 26.8)) - 0.5) * 0.17 : 0, limb = /^(arm|fore[LR]|thigh|shin|knee|hock)/.test(bone);
    if (level === 1 && !isHead) {
      const neck = bone === 'neck' || bone === 'nape', high = (neck ? 1.5 - d * 1.5 : y) + stipple;
      k = mix(mix(c.side, shade(c.back, 0.9), step(1.2, 1.46, high)), c.belly, step(1.13, 0.95, high) * (neck ? 0.45 : limb ? 0.5 * step(0.7, 0.9, y) : 0.9));
    } else if (level !== 4 && /^(body|chest|hips)/.test(bone)) k = mix(k, c.belly, edge(1.06, 0.88, y + Math.abs(z + 0.05) * 0.12) * (level === 2 ? 0.3 : 0.8));
    // Real coats are darkest along the back and turn golden where the hair is thin: flank, elbow, groin.
    if (level === 5 && !c.stripe && !isHead) { k = mix(k, shade(c.back, 0.72), 0.7 * step(1.3, 1.53, y - Math.max(0, z - 0.3) * 1.15)); k = mix(k, mix(c.belly, c.side, 0.3), 0.6 * Math.max(Math.exp(-(((y - 1.04) / 0.13) ** 2) - ((z + 0.3) / 0.1) ** 2), Math.exp(-(((y - 0.93) / 0.07) ** 2) - ((z - 0.24) / 0.09) ** 2))); k = shade(k, dapple(p)); }
    if (c.patch && !isHead && !bone.startsWith('ear')) k = mix(k, c.patch, edge(0.52, 0.46, brown(p) + (level === 1 && (bone === 'chest' || bone === 'neck' && y < 1.3) ? 0.2 : 0)));
    // Dark legs of a bay, white ones of a pinto: from just above the knee and the hock.
    const climb = level < 3 ? 0 : clamp(z < 0 ? z + 0.73 : z - 0.5, -0.1, 0.1) * 0.7, low = (z < 0 ? 0.64 : 0.56) + climb;
    if (level === 5) k = shade(k, relief(p));
    if (/^(knee|hoof|hock|fore[LR]|shin)/.test(bone)) {
      // The toon stocking starts on a slant, high in front of the forearm and high behind the hock, with a half tone above it.
      const sock = z < 0 ? 0.735 - clamp(z + 0.71, -0.09, 0.09) * 0.9 : 0.65 + clamp(z - 0.495, -0.07, 0.07) * 1.1;
      if (level === 1) k = mix(k, c.points, step(z < 0 ? 0.82 : 0.76, z < 0 ? 0.5 : 0.44, y + stipple));
      else if (level === 4) k = mix(k, c.sock, edge(sock + 0.005, sock - 0.005, y) * (z < 0 && y < 0.66 ? 1 : 0.62));
      else if (level !== 5 || c.patch || c.stripe) k = mix(k, c.points, edge(low, low - (level === 2 ? 0.01 : 0.12), y));
      else k = mix(k, mix(c.points, c.sock, 0.45), step(z < 0 ? 0.95 : 0.84, z < 0 ? 0.6 : 0.5, y + (noise(x * 26, y * 9, z * 26) - 0.5) * 0.12 - climb) ** 1.3);
      if (level === 5 && !c.stripe) k = shade(k, 1 + (sinew(p, step(0.3, 0.75, Math.abs(n[0]))) - 1) * (rgb(c.points)[0] > 0.5 ? 0.2 : 1));
    }
    if (c.stripe && !hair) {
      // White belly, and at the pixel level no bars beside the eye.
      const under = /^(body|chest|hips)/.test(bone) || level === 1 && y > 0.93 && /^(arm|thigh)/.test(bone) ? edge(level === 1 ? 0.98 : 0.885, level === 1 ? 1.03 : 0.93, y) : level === 1 && isHead && z > 0.98 && y > 1.86 ? 0 : 1;
      if (!bone.startsWith('ear')) k = mix(k, c.stripe, edge(0.46, 0.56, dark(stripe(p, level === 1 && Math.abs(n[2]) > 0.5 && !isHead ? 'neck' : level === 1 && y > 0.93 && /^(arm|thigh)/.test(bone) ? 'body' : bone, level)) + (level === 5 ? (noise(x * 7, y * 7, z * 7) - 0.5) * 0.2 : 0)) * under);
      else k = mix(k, c.stripe, edge(2.17, 2.19, y));
    }
    if (isHead) {
      // The dark nose: a soft run in fur, one curved border in the toon.
      k = level === 1 ? mix(k, c.muzzle, step(1.22, 1.46, z + stipple * 0.5) * 0.75) : level === 4 ? mix(k, c.muzzle, edge(0.455, 0.465, s + up * 0.9)) : mix(k, c.muzzle, edge(0.38, 0.52, s + up * 0.2));
      // A light ring makes the eye readable between the stripes of a zebra.
      if (c.stripe) k = mix(k, c.ring, edge(level === 2 ? 0.1 : 0.056, level === 2 ? 0.095 : 0.046, Math.hypot(up + 0.024, s - 0.2)) * step(0.17, 0.16, Math.abs(x)) * step(0.05, 0.07, Math.abs(x)) * (level === 1 && z > 1.2 ? 0 : 1));
      if (c.star && level > 1) { const mid = level === 3 ? 0.31 : 0.25; k = mix(k, c.star, edge(0.034, 0.024, Math.hypot(x, (s - mid) * (s > mid ? 0.4 : 0.55))) * step(-0.05, -0.02, up)); }
      if (level === 5) { const q = clamp(((s - 0.548) * 0.022 - (up + 0.03) * 0.022) / 0.000968); k = mix(k, '#0c0808', step(0.0165, 0.009, Math.hypot(up + 0.03 + 0.022 * q, s - 0.548 - 0.022 * q) + q * 0.003) * step(0.032, 0.042, Math.abs(x)));
      } else if (level > 2) k = mix(k, '#120c0b', edge(0.02, 0.013, Math.hypot(up + 0.04, (s - 0.563) * 0.8)) * step(0.035, 0.048, Math.abs(x)));
    }
    if (bone.startsWith('ear') && !c.stripe) k = mix(k, c.points, c.patch ? 0 : 0.4);
    // The skin under the mane takes the tone of the hair.
    if (hair || (level > 1 && !bone.startsWith('ear') && t > (level === 5 ? 0.1 : 0.02) && d < (level < 3 ? 0.1 : x < -0.012 ? 0.045 : level === 3 ? 0.17 * step(0, 0.35, t) : 0.1 * step(-0.06, 0.2, t)))) {
      const tail = bone.startsWith('tail'), tone = c.stripe && (tail ? y < 1.15 : dark(stripe(p, 'neck', level)) > 0.5) ? c.stripe : c.patch && !tail && bone !== 'forelock' && brown(p) < 0.5 ? c.patch : c.mane;
      const strand = shade(tone, level === 5 || level === 1 ? 0.84 + 0.32 * noise(x * 60, y * 5, z * 45) : 1);
      k = strand;
    }
    if (level === 5) {
      // Real hair is duller than paint; a paler rim sets off the lids of the eye.
      if (isHead && !c.stripe) {
        // Light on the bone above the eye, a hollow over that. The socket the core draws is dark enough: a little light softens its edge.
        const out = step(0.04, 0.06, Math.abs(x)), spot = (u: number, v: number, w: number, h: number): number => out * Math.exp(-(((up - u) / h) ** 2) - ((s - v) / w) ** 2);
        k = shade(k, 1 + 0.32 * out * step(0.068, 0.034, Math.hypot(up + 0.024, s - 0.2)) + 0.08 * spot(0.026, 0.2, 0.05, 0.016) - 0.26 * spot(0.03, 0.13, 0.045, 0.024) - 0.06 * spot(-0.1, 0.36, 0.09, 0.025) + 0.12 * spot(-0.13, 0.17, 0.07, 0.06));
      }
      const grey = k[0] * 0.3 + k[1] * 0.59 + k[2] * 0.11; k = mix(k, [grey, grey, grey], 0.2);
    }
    return level === 1 ? k : shade(k, mottle(7, 0.08));
  },
  net: 0.042, fine: [{ at: H(0, -0.05, 0.3), r: 0.34 }, { at: H(0, -0.08, 0.53), r: 0.12, times: 2 }, { at: H(0.08, -0.03, 0.2), r: 0.075, times: 2 }, { at: H(-0.08, -0.03, 0.2), r: 0.075, times: 2 },
    ...[0.155, -0.155].flatMap(x => [{ at: [x, 0.3, 0.5] as V3, r: 0.3 }, { at: [x, 0.43, -0.71] as V3, r: 0.34 }])],
  surface: 'fur', grain: 8.4, rough: 0.7, coatLength: 0,
  facets: [
    { bones: ['body', 'chest', 'hips', 'neck', 'nape'], path: [[0, 1.27, -0.75], [0, 1.24, -0.64], [0, 1.22, -0.44], [0, 1.2, -0.15], [0, 1.19, 0.2], [0, 1.21, 0.38], [0, 1.29, 0.5], [0, 1.43, 0.61], [0, 1.63, 0.755], [0, 1.91, 0.92]], rings: 17, sides: 10 },
    { bones: ['head'], path: [H(0, -0.045, 0.01), H(0, -0.075, 0.17), H(0, -0.072, 0.38), H(0, -0.068, 0.585)], rings: 8, sides: 8 },
    { bones: ['jaw'], path: [H(0, -0.15, 0.26), H(0, -0.137, 0.565)], rings: 4, sides: 8 },
    { bones: ['armL', 'foreL', 'kneeL', 'hoofFL'], path: [[0.05, 1.27, 0.42], [0.145, 1.13, 0.45], [0.165, 0.97, 0.47], [0.165, 0.72, 0.475], [0.16, 0.475, 0.5], [0.155, 0.32, 0.492], [0.155, 0.2, 0.5], [0.155, 0.075, 0.553]], rings: 13, sides: 6, mirror: true, up: [0, 0, 1] },
    { bones: ['thighL', 'shinL', 'hockL', 'hoofHL'], path: [[0.12, 1.32, -0.5], [0.15, 1.14, -0.53], [0.16, 0.96, -0.53], [0.16, 0.8, -0.575], [0.15, 0.6, -0.735], [0.15, 0.38, -0.737], [0.15, 0.2, -0.735], [0.15, 0.075, -0.678]], rings: 14, sides: 6, mirror: true, up: [0, 0, 1] },
    { bones: ['mane1', 'mane2'], path: [[0, 1.62, 0.36], [0, 1.83, 0.58], [0, 2.07, 0.85], [0, 2.075, 1.01]], rings: 7, sides: 5 },
    { bones: ['tail1', 'tail2', 'tail3', 'tail4', 'tail5'], path: [[0, 1.355, -0.64], [0, 1.33, -0.84], [0, 1.12, -0.96], [0, 0.88, -1], [0, 0.64, -1.01], [0, 0.42, -0.99]], rings: 9, sides: 6, up: [0, 0, 1] },
  ],
  voxel: 0.05,
  stiff: [['body', 'hips', 'chest'], ['neck', 'mane1'], ['nape', 'mane2'], ['kneeL', 'hoofFL'], ['hockL', 'hoofHL']],
  pixel: 0.0745,
  ink: { K: '#17100e', W: '$spark', N: '$nostril', L: '$lips', C: '$cup' },
  blocks: [
    // One trunk: chest, barrel and croup share the same back line and the same flat side; only the flank tucks up by one pixel.
    { bone: 'chest', at: [-3.5, 12.5, 3], size: [7, 6, 6] }, { bone: 'body', at: [-3.5, 12.5, -2], size: [7, 6, 5.4] }, { bone: 'body', at: [-3.5, 13.5, -5.4], size: [7, 5, 4] }, { bone: 'hips', at: [-3.5, 13.5, -10], size: [7, 5, 5] },
    { bone: 'chest', at: [-2.5, 13.5, 8.6], size: [5, 5, 1.6] }, { bone: 'hips', at: [-2.5, 14.5, -11], size: [5, 4, 1.4] },
    // The rounded back: one narrower row from the withers to the croup, which falls off toward the tail.
    { bone: 'chest', at: [-2.5, 18, 3], size: [5, 1.5, 5] }, { bone: 'body', at: [-2.5, 18, -5.4], size: [5, 1.5, 9] }, { bone: 'hips', at: [-2.5, 18, -9.2], size: [5, 1.5, 4.4] },
    // The long neck climbs in low steps, each further forward and slimmer.
    { bone: 'neck', at: [-2.2, 15.5, 4.8], size: [4.4, 5.2, 5.4] }, { bone: 'neck', at: [-2, 19.6, 5.8], size: [4, 2.8, 5] }, { bone: 'nape', at: [-1.8, 21.6, 7], size: [3.6, 2.8, 4.6] }, { bone: 'nape', at: [-1.8, 23.6, 8.2], size: [3.6, 2.8, 4.4] }, { bone: 'nape', at: [-1.8, 25.6, 9.4], size: [3.6, 3.4, 4] },
    // The head tapers in three steps from the forehead to a slim nose; the nostrils are one soft pixel on each side.
    { bone: 'head', at: [-2.3, 25.2, 11.8], size: [4.6, 5, 4.2], eyes: 'KW', left: ['....', 'KW..', 'KK..', '....', '....'], right: ['....', '..WK', '..KK', '....', '....'], front: ['.....', 'K...K', '.....', '.....', '.....'] },
    { bone: 'head', at: [-1.7, 24, 15.2], size: [3.4, 3.8, 2.8] }, { bone: 'head', at: [-1.4, 22.8, 17], size: [2.8, 2.9, 3], left: ['...', 'L..', '...'], right: ['...', '..L', '...'] },
    { bone: 'jaw', at: [-1.9, 23.4, 12.4], size: [3.8, 2.6, 3.4] }, { bone: 'jaw', at: [-1.2, 22, 14.8], size: [2.4, 2.4, 4.6] },
    // Short ears in two steps, with the pale cup in front.
    { bone: 'earL', at: [0.7, 29.8, 12.2], size: [1.6, 1.6, 1], front: ['.C', '.C'], mirror: true }, { bone: 'earL', at: [1, 31.2, 12.2], size: [1, 0.9, 1], mirror: true },
    // The mane is a narrow crest along the neck; a few locks fall to the left and leave the neck bare in front.
    { bone: 'mane1', at: [-1, 19.2, 3.6], size: [2, 2.4, 2.4] }, { bone: 'mane1', at: [-1, 21.2, 4.8], size: [2, 2.6, 2.4] }, { bone: 'mane2', at: [-1, 23.2, 6], size: [2, 2.6, 2.4] }, { bone: 'mane2', at: [-1, 25.2, 7.2], size: [2, 2.6, 2.4] }, { bone: 'mane2', at: [-1, 27.2, 8.4], size: [2, 3, 3.8] },
    { bone: 'mane1', at: [0.5, 18.4, 4.2], size: [1.9, 3.4, 2.2] }, { bone: 'mane2', at: [0.5, 20.8, 5.6], size: [1.9, 3.8, 2.4] }, { bone: 'mane2', at: [0.5, 23.6, 7.4], size: [1.9, 5, 2.8] },
    { bone: 'forelock', at: [-1, 28.9, 12], size: [2, 1.9, 4.5] },
    // Fore legs: a short forearm out of the flat shoulder, then one slim bar down to the hoof. No knee wider than the leg.
    { bone: 'armL', at: [1.2, 9.8, 5.1], size: [2.5, 5, 3.3], mirror: true }, { bone: 'foreL', at: [1.3, 5.6, 5.5], size: [2.1, 5, 2.4], mirror: true }, { bone: 'kneeL', at: [1.4, 1.4, 5.6], size: [1.9, 5.2, 2.1], mirror: true }, { bone: 'hoofFL', at: [1.15, 0, 5.4], size: [2.4, 1.6, 3], fill: '$hoof', mirror: true },
    // Hind legs: a thigh flat with the croup, gaskin, the point of the hock behind, a slim cannon, hoof.
    { bone: 'thighL', at: [1.2, 10.6, -9.9], size: [2.5, 6, 5], mirror: true }, { bone: 'shinL', at: [1.3, 7.4, -10.4], size: [2.1, 4.2, 3.4], mirror: true }, { bone: 'hockL', at: [1.35, 6.6, -11.4], size: [2, 2, 2.8], mirror: true }, { bone: 'hockL', at: [1.4, 1.4, -10.9], size: [1.9, 5.8, 2.1], mirror: true }, { bone: 'hoofHL', at: [1.15, 0, -11], size: [2.4, 1.6, 3], fill: '$hoof', mirror: true },
    { bone: 'tail1', at: [-1, 17, -12.4], size: [2, 2, 2.8] }, { bone: 'tail2', at: [-1.5, 14, -13.4], size: [3, 4.6, 2.6] }, { bone: 'tail3', at: [-1.5, 10.6, -14.4], size: [3, 4.4, 3] }, { bone: 'tail4', at: [-1.5, 7, -14.8], size: [3, 4.4, 3] }, { bone: 'tail5', at: [-1, 4, -14.4], size: [2, 4, 2] },
  ],
  toon: { head: 1.18 }, real: { head: 1.06 },
  motion: {
    kind: 'walker', chest: 'chest', hips: 'hips', neck: ['neck', 'nape'], head: 'head', jaw: 'jaw', ears: ['earL', 'earR'],
    tail: ['tail1', 'tail2', 'tail3', 'tail4', 'tail5'], tailSwing: 7, breath: 4,
    legs: [
      { id: 'HL', bones: ['thighL', 'shinL', 'hockL', 'hoofHL'], pole: [0, 0, 1], beat: [0, 0] },
      { id: 'FL', bones: ['armL', 'foreL', 'kneeL', 'hoofFL'], pole: [0, 0, -1], beat: [0.25, 0.42] },
      { id: 'HR', bones: ['thighR', 'shinR', 'hockR', 'hoofHR'], pole: [0, 0, 1], beat: [0.5, 0.12] },
      { id: 'FR', bones: ['armR', 'foreR', 'kneeR', 'hoofFR'], pole: [0, 0, -1], beat: [0.75, 0.56] },
    ],
    walk: { speed: 1.7, duty: 0.64, stroke: 0.84, lift: 0.1, bob: 0.014, rock: 1, flex: 1, dip: 0.035, nod: 6, reach: 8, sway: 2 },
    run: { speed: 10, duty: 0.24, stroke: 1.0, lift: 0.26, bob: 0.08, rock: -5.5, flex: 3, dip: 0.04, nod: 9, reach: 18, sway: 0.5, tail: 58 },
    clips: {
      // Sits back on its hocks, rears with the hind feet under the belly, shoots one fore hoof straight out and drops onto both.
      attack: { seconds: 1.5, strike: 0.6, keys: [
        { t: 0 }, { t: 0.18, move: [0, -0.17, -0.12], bones: { body: [-5, 0, 0], neck: [-6, 0, 0], head: [16, 0, 0], ear: [-30, 0, 0], tail1: [-10, 0, 0] }, feet: { HL: [0, 0, 0.2, 0], F: [0, 0, 0, 14] } },
        { t: 0.42, move: [0, 0.14, -0.24], bones: { body: [-54, 0, 0], neck: [16, 0, 0], nape: [12, 0, 0], head: [22, 0, 0], ear: [-35, 0, 0], tail1: [64, 0, 0], tail2: [26, 0, 0], tail3: [14, 0, 0], tail4: [10, 0, 0] }, feet: { FL: [0, 1.36, 0.02, 95], FR: [0, 1.2, -0.06, 104], HL: [0, 0, 0.46, 0], HR: [0, 0, 0.18, 0] } },
        { t: 0.6, way: 'snap', move: [0, 0.1, -0.08], bones: { body: [-46, 0, 0], neck: [24, 0, 0], nape: [14, 0, 0], head: [10, 0, 0], ear: [-38, 0, 0], tail1: [68, 0, 0], tail2: [26, 0, 0], tail3: [14, 0, 0], tail4: [10, 0, 0] }, feet: { FL: [0, 1.24, 0.72, -62], FR: [0, 1.22, 0.02, 96], HL: [0, 0, 0.46, 0], HR: [0, 0, 0.18, 0] } },
        { t: 0.72, move: [0, 0.1, 0.02], bones: { body: [-30, 0, 0], neck: [22, 0, 0], nape: [8, 0, 0], head: [6, 0, 0], ear: [-30, 0, 0], tail1: [48, 0, 0], tail2: [18, 0, 0], tail3: [8, 0, 0] }, feet: { FL: [0, 0.72, 0.6, -14], FR: [0, 0.82, 0.42, 30], HL: [0, 0, 0.45, 0], HR: [0, 0, 0.18, 0] } },
        { t: 0.84, way: 'fall', move: [0, -0.12, 0.08], bones: { body: [6, 0, 0], neck: [16, 0, 0], head: [-6, 0, 0] }, feet: { FL: [0, 0, 0.3, 0], FR: [0, 0, 0.2, 0], HL: [0, 0, 0.3, 0], HR: [0, 0, 0.2, 0] } },
        { t: 0.93, move: [0, -0.03, 0.03], feet: { FL: [0, 0, 0.12, 0], FR: [0, 0.05, 0.1, 20], HL: [0, 0.05, 0.14, 16], HR: [0, 0, 0.08, 0] } }, { t: 1 } ] },
      // Rears high, paws the air and neighs.
      rear: { seconds: 2.6, keys: [
        { t: 0 }, { t: 0.12, move: [0, -0.08, -0.1], bones: { body: [3, 0, 0], neck: [6, 0, 0] } },
        { t: 0.32, move: [0, 0.16, -0.26], bones: { body: [-50, 0, 0], neck: [14, 0, 0], nape: [10, 0, 0], head: [12, 0, 0], jaw: [6, 0, 0], tail1: [22, 0, 0] }, feet: { FL: [0, 1.36, 0.02, 80], FR: [0, 1.2, -0.06, 105], HL: [0, 0, 0.45, 0], HR: [0, 0, 0.18, 0] } },
        { t: 0.45, move: [0, 0.18, -0.28], bones: { body: [-53, 0, 0], neck: [8, 0, 0], nape: [4, 0, 0], head: [2, 0, 0], jaw: [14, 0, 0], tail1: [26, 0, 0] }, feet: { FL: [0, 1.22, -0.06, 108], FR: [0, 1.4, 0.06, 74], HL: [0, 0, 0.45, 0], HR: [0, 0, 0.18, 0] } },
        { t: 0.58, move: [0, 0.18, -0.27], bones: { body: [-52, 0, 0], neck: [10, 0, 0], nape: [6, 0, 0], head: [4, 0, 0], jaw: [11, 0, 0], tail1: [24, 0, 0] }, feet: { FL: [0, 1.4, 0.08, 70], FR: [0, 1.24, -0.04, 106], HL: [0, 0, 0.45, 0], HR: [0, 0, 0.18, 0] } },
        { t: 0.7, move: [0, 0.2, -0.22], bones: { body: [-44, 0, 0], neck: [14, 0, 0], nape: [8, 0, 0], head: [10, 0, 0], jaw: [6, 0, 0], tail1: [18, 0, 0] }, feet: { FL: [0, 1.1, 0.06, 90], FR: [0, 1.16, 0.1, 76], HL: [0, 0, 0.45, 0], HR: [0, 0, 0.18, 0] } },
        { t: 0.86, way: 'fall', move: [0, -0.07, 0.02], bones: { body: [4, 0, 0], neck: [12, 0, 0] }, feet: { FL: [0, 0, 0.1, 0], FR: [0, 0, 0.03, 0] } },
        { t: 1 } ] },
      // Down on the breast: the fore legs kneel first, the hind legs are drawn in to the left, then one fore leg stays folded at the knee and the other slides out in front.
      // Asleep the neck keeps its bow: it sinks, nods twice and holds the head with the muzzle just above the fore leg.
      rest: { seconds: 4.2, hold: true, keys: [
        { t: 0 }, { t: 0.17, move: [0, -0.34, 0.05], bones: { body: [9, 0, 0], neck: [6, 0, 0] }, feet: { F: [0, 0, -0.06, 38], H: [0, 0, 0.14, 0] } },
        { t: 0.29, move: [0, -0.56, 0.02], lie: 0.4, bones: { body: [6, 0, 0], neck: [4, 0, 0], hoofF: [80, 0, 0], hoofH: [-22, 0, 0] }, feet: { F: [0.02, -0.08, -0.08, 84], H: [0.02, -0.03, 0.34, -30] } },
        { t: 0.38, move: [0, -0.68, 0.01], lie: 0.7, bones: { body: [2, 0, 4], neck: [2, 0, 0], hoofFL: [62, 0, 0], hoofFR: [30, 0, 0], hoofH: [-42, 0, 0], tail2: [13, 3, 0], tail3: [13, 5, 0] }, feet: { FL: [0.09, -0.08, 0.06, 94], FR: [0.06, 0.1, 0.5, 6], HL: [0.07, -0.08, 0.43, -54], HR: [0.02, -0.08, 0.39, -55] } },
        ...([[0.48, 0, 0], [0.6, 0.55, 0.3], [0.7, 0.95, 0.9], [0.76, 0.72, 0.8], [0.88, 1.06, 1], [0.93, 0.92, 1], [1, 1, 1]] as [number, number, number][]).map(([t, nod, shut]) => ({ t, move: [0, -0.8, 0] as V3, lie: 1, eyes: shut,
          bones: { body: [0, 0, 6], neck: [2 + 10 * nod, 6 * nod, -3], nape: [2 + 24 * nod, 8 * nod, 0], head: [-4 * nod, 4 * nod, 0], ear: [-16 * nod, 0, -16 * nod], hoofFL: [44, 0, 0], hoofFR: [16, 0, 0], hoofH: [-62, 0, 0], tail2: [26, 6, 0], tail3: [26, 10, 0], tail4: [14, 10, 0], tail5: [12, 12, 0] } as Record<string, V3>,
          feet: { FL: [0.17, -0.08, 0.17, 98], FR: [0.06, -0.09, 1.04, -78], HL: [0.12, -0.13, 0.52, -78], HR: [0.02, -0.13, 0.44, -80] } as Record<string, [number, number, number, number]> })) ] },
      // The fore legs buckle first, the haunches follow, then the body rolls onto its side and the neck comes down last.
      fall: { seconds: 1.5, hold: true, keys: [
        { t: 0 }, { t: 0.12, way: 'snap', move: [0, -0.06, -0.05], bones: { neck: [-14, 10, 0], head: [-10, 0, 0], jaw: [14, 0, 0], ear: [-30, 0, 0] } },
        { t: 0.34, way: 'fall', move: [0, -0.4, 0.12], bones: { body: [15, 0, 6], neck: [-8, 8, 0], head: [6, 0, 0], jaw: [8, 0, 0], hoofF: [60, 0, 0] }, feet: { F: [0, 0, -0.2, 70], H: [0, 0, 0.08, 0] } },
        { t: 0.52, move: [0, -0.68, 0.08], lie: 0.6, loose: 0.1, bones: { body: [5, 0, 26], neck: [10, 8, 8], head: [4, 0, 0], hoofF: [100, 0, 0], hoofH: [-40, 0, 0], tail1: [16, 0, 0] }, feet: { F: [0.02, -0.12, -0.08, 92], H: [0.08, -0.08, 0.4, -60] } },
        { t: 0.76, way: 'fall', move: [0.08, -0.66, 0.02], lie: 1, loose: 0.8, eyes: 0.4, bones: { body: [0, 0, 74], neck: [2, 0, -16], head: [4, 0, 0] }, feet: { FL: [0, 0.1, 0.06, 60], FR: [0, 0.1, -0.04, 70], HL: [0, 0.06, 0.16, 0], HR: [0, 0.06, 0.24, -10] } },
        { t: 0.88, way: 'fall', move: [0.13, -0.66, 0], lie: 1, loose: 1, eyes: 0.8, bones: { body: [0, 0, 88], neck: [6, -4, 6], head: [6, 0, 0], jaw: [5, 0, 0] }, feet: { FL: [0, 0.18, 0.26, 24], FR: [0, 0.14, 0.06, 40], HL: [0, 0.12, -0.12, 20], HR: [0, 0.1, 0.08, 10] } },
        { t: 1, move: [0.13, -0.66, 0], lie: 1, loose: 1, eyes: 1, bones: { body: [0, 0, 88], neck: [6, -4, 0], head: [8, 0, 0], jaw: [5, 0, 0] }, feet: { FL: [0, 0.14, 0.22, 30], FR: [0, 0.14, 0.02, 44], HL: [0, 0.11, -0.08, 24], HR: [0, 0.11, 0.1, 14] } } ] }, hurt: hurtClip({ leg: 1.1, fold: 'hooves' }),
      // Grazing: one fore foot ahead, lips working in the grass.
      eat: { seconds: 3, loop: 0.3, keys: [0, 0.3, 0.42, 0.54, 0.66, 0.78, 0.9, 1].map((t, i) => { const pull = i % 2, step = i === 4 || i === 5 ? 1 : 0; return i ? { t, move: [0, -0.055 - 0.01 * step, 0.06 + 0.02 * step] as V3, bones: { body: [5, 0, 0], chest: [8, 0, 0], neck: [88 - pull * 2, step * 6, 0], nape: [8 - pull * 2, step * 5, 0], head: [-87 + pull * 8, step * 6, 0], jaw: [pull ? 1 : 7, 0, 0], ear: [pull * 10, 0, 0] } as Record<string, V3>, feet: { FL: [0, 0, 0.13, 0], FR: [0, 0, -0.14, 8] } as Record<string, [number, number, number, number]> } : { t }; }) },
      call: { seconds: 1.9, keys: [{ t: 0 }, { t: 0.18, bones: { neck: [6, 0, 0], head: [8, 0, 0] } }, { t: 0.36, bones: { neck: [-9, 0, 0], nape: [-6, 0, 0], head: [-12, 0, 0], jaw: [12, 0, 0] } }, { t: 0.48, bones: { neck: [-8, 0, 0], nape: [-5, 0, 0], head: [-9, 0, 0], jaw: [10, 0, 0] } }, { t: 0.6, bones: { neck: [-9, 0, 0], nape: [-6, 0, 0], head: [-12, 0, 0], jaw: [12, 0, 0] } }, { t: 0.74, bones: { neck: [-5, 0, 0], head: [-6, 0, 0], jaw: [8, 0, 0] } }, { t: 1 }] },
    },
  },
  points: { mouth: { bone: 'head', at: H(0, -0.1, 0.6) }, feed: { bone: 'head', at: H(0, -0.12, 0.72) }, back: { bone: 'chest', at: [0, 1.5, 0.3] }, saddle: { bone: 'body', at: [0, 1.47, 0.08] },
    footL: { bone: 'body', at: [0.34, 0.86, 0.18] }, footR: { bone: 'body', at: [-0.34, 0.86, 0.18] }, hands: { bone: 'neck', at: [0, 1.66, 0.5] } },
  body: { radius: 0.34, height: 2.2, length: 2.5 },
};
