/**
 * Friends in a shared world. Eight of them set down more than twenty feet a second and a dozen blocks, which is rain, not company. So only
 * the nearest are heard, hardly ever two sounds at once, and the more there are close by, the softer is each: together they stay under
 * what you do yourself, however many are beside you. What they do has weight 0: any other sound may have its voice (see VoicePool).
 *
 * Feet, picks and blocks are counted in one place. Three friends who walk, dig and build beside you would otherwise be three crowds, each just under you.
 * Near means loud at your ear, so a wall between you counts as distance. Who cannot be heard takes no turn and makes nobody softer.
 */

/** So many friends are heard. A fourth pair of feet tells nobody anything. */
const HEARD = 3;
/** Seconds between two sounds of the crowd. Feet that land closer together than this are one step to the ear. */
const APART = 0.09;
/** So much louder a friend has to be than the one just heard to go ahead without waiting: half a decibel, more than two who walk side by side differ by. */
const AHEAD = 1.06;
/**
 * dB under the same sound of your own, for one friend. Two takes of a step differ by up to 2 dB by chance, so with this even the loudest step of a
 * friend at your side lies clearly under the softest of yours.
 */
export const UNDER = 6;
/** dB of each thing friends do above one step, as the clips are made (see materials.ts). */
export const LEVEL = { step: 0, row: 0, dig: 6, place: 9, break: 11 } as const;
/** Seconds after which somebody who made no sound counts as standing still. */
const STILL = 1.2;
/** Seconds over which it is added up how much each of them is heard: a while, and as long as the ear takes for one moment, so that no two fall on top of each other. */
const SPANS = [1.2, 0.25] as const;
/** Whatever arrives at the ear with less than this of its strength is not played at all. */
export const FAINT = 0.012;

/** `loud` is the loudest thing somebody did lately, `peak` when; `sums` is how much was heard of them, one for each of SPANS, at the time `then`. */
interface Friend { at: number; loud: number; peak: number; sums: [number, number]; then: number }

export class Crowd {
  private readonly there = new Map<number, Friend>(); private readonly last: { at: number; loud: number; who: number }[] = [];
  /**
   * What to add to a sound of friend `who`, dB. `near` is what distance and walls leave of it at the ear, 0 to 1, and `level` how far it lies above a step.
   * Null when it is better left out; what is `rare`, such as a door, never is. `now` may lie a little ahead, for a sound that is asked for early.
   */
  hears(who: number, near: number, now: number, level = 0, rare = false): number | null {
    if (near < FAINT) { this.there.delete(who); return null; }
    const loud = near * 10 ** (level / 20); let me = this.there.get(who);
    if (!me) this.there.set(who, (me = { at: now, loud, peak: now, sums: [0, 0], then: now }));
    me.at = now; if (loud >= me.loud || now - me.peak > STILL) { me.loud = loud; me.peak = now; }
    let nearer = 0;
    for (const [id, o] of this.there) if (now - o.at > STILL) this.there.delete(id); else if (id !== who && (o.loud > me.loud || (o.loud === me.loud && id < who))) nearer++;
    while (this.last.length && now - this.last[0].at > 1) this.last.shift();
    if (!rare && (nearer >= HEARD || this.last.some((o) => Math.abs(now - o.at) < APART && (o.who === who || loud < o.loud * AHEAD)))) return null;
    this.last.push({ at: now, loud, who });
    const had = me.sums.map((x, i) => x * fading(now - me.then, i) + loud * loud); me.sums = [had[0], had[1]]; me.then = now;
    // All of them together are as loud as the one of them who is heard most. A friend far away takes nothing from one at your side.
    const share = (i: number) => { let all = 0, most = 0; for (const o of this.there.values()) { const sum = o.sums[i] * fading(now - o.then, i); all += sum; most = Math.max(most, sum); } return all / most; };
    return -UNDER - 10 * Math.log10(Math.max(share(0), share(1)));
  }
}
const fading = (seconds: number, i: number): number => Math.exp(-Math.max(0, seconds) / SPANS[i]);
