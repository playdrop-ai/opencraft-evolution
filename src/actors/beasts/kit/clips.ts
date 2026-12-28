/** Ready actions for four-legged animals. An animal file takes the set for its build and changes what is its own.
 * Lengths follow the leg: `leg` is the height of the shoulder joint in metres. */
import type { Clip } from './types';

export interface Build {
  leg: number;
  /** How far the body sinks to lie down, metres. The body stops by itself when it touches the ground. */
  sink?: number;
  /** Paws reach forward (cat, dog), or legs fold under the chest (cow, horse). */
  fold: 'paws' | 'hooves';
}

/** Rest: lies on its chest, head up, breathing. */
export function restClip({ leg, sink = leg, fold }: Build): Clip {
  const paws = fold === 'paws';
  const down = { move: [0, -sink, 0] as [number, number, number], lie: 1,
    feet: { F: (paws ? [0.02, 0, leg * 0.42, 0] : [0.05 * leg, 0.02 * leg, -0.1 * leg, 118]) as [number, number, number, number], H: (paws ? [leg * 0.1, 0, leg * 0.3, -58] : [leg * 0.14, 0, leg * 0.34, -62]) as [number, number, number, number] },
    bones: { neck: [paws ? -6 : -10, 0, 0] as [number, number, number], hips: [0, 0, paws ? 6 : 4] as [number, number, number] } };
  return { seconds: 1.5, hold: true, keys: [
    { t: 0 },
    { t: 0.45, move: [0, -sink * 0.42, 0], feet: { F: [0, 0, leg * 0.1, 10], H: [0, 0, leg * 0.1, 0] }, bones: { neck: [14, 0, 0], hips: [6, 0, 0] } },
    { ...down, t: 1 },
  ] };
}

/** Fall: the legs give way, the body rolls onto its side and stays there with closed eyes. */
export function fallClip({ leg }: Build, side: 1 | -1 = 1): Clip {
  return { seconds: 1.25, hold: true, keys: [
    { t: 0 },
    { t: 0.16, move: [0, -leg * 0.08, 0], bones: { neck: [-14, 12 * side, 0], jaw: [18, 0, 0] } },
    { t: 0.42, way: 'fall', move: [0, -leg * 0.42, 0], loose: 0.25, bones: { body: [6, 0, 22 * side], neck: [18, 10 * side, 0], jaw: [8, 0, 0] }, feet: { F: [0, 0, leg * 0.08, 30], H: [0, 0, leg * 0.06, 20] } },
    { t: 0.74, way: 'fall', move: [0.1 * side, -leg * 0.6, 0], loose: 1, lie: 1, eyes: 0.6, bones: { body: [0, 0, 84 * side], neck: [6, -12 * side, 0], head: [4, 0, 6 * side] }, feet: { F: [0, leg * 0.16, leg * 0.14, 24], H: [0, leg * 0.12, -leg * 0.02, 18] } },
    { t: 0.84, move: [0.12 * side, -leg * 0.6, 0], loose: 1, lie: 1, eyes: 1, bones: { body: [0, 0, 90 * side], neck: [2, 4 * side, 0], head: [2, 0, 0] }, feet: { F: [0, leg * 0.2, leg * 0.2, 26], H: [0, leg * 0.15, 0, 22] } },
    { t: 1, move: [0.12 * side, -leg * 0.6, 0], loose: 1, lie: 1, eyes: 1, bones: { body: [0, 0, 88 * side], neck: [4, -4 * side, 0], head: [6, 0, 0], jaw: [6, 0, 0] }, feet: { F: [0, leg * 0.13, leg * 0.16, 30], H: [0, leg * 0.1, -leg * 0.05, 24] } },
  ] };
}

/** Eat: head to the ground, jaw working. `down` is degrees the neck bends in all. */
export function eatClip({ leg }: Build, down: number, bend = 0): Clip {
  const low = (jaw: number, dip: number): Pick<import('./types').Key, 'move' | 'bones' | 'feet'> => ({ move: [0, -leg * bend, 0], bones: { neck: [down + dip, 0, 0], head: [down * 0.1 - dip, 0, 0], jaw: [jaw, 0, 0] } });
  return { seconds: 2.4, loop: 0.3, keys: [{ t: 0 }, { t: 0.28, ...low(2, 0) }, { t: 0.42, ...low(14, 2) }, { t: 0.54, ...low(1, -3) }, { t: 0.66, ...low(12, 1) }, { t: 0.78, ...low(1, -4) }, { t: 0.9, ...low(10, 2) }, { t: 1, ...low(2, 0) }] };
}

/** Hurt: flinches away from a hit. */
export const hurtClip = ({ leg }: Build): Clip => ({ seconds: 0.45, keys: [
  { t: 0 }, { t: 0.25, way: 'snap', move: [0, -leg * 0.1, -leg * 0.08], bones: { neck: [-16, 14, 0], head: [-8, 10, 12], jaw: [16, 0, 0], ear: [30, 0, 0], chest: [0, 6, 0] }, eyes: 0.7 }, { t: 1 }] });
