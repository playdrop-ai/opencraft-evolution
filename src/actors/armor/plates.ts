/**
 * Armor of the Toon and the Real look: bent plates with rolled edges that overlap as a smith would lay them. Breast and back with a
 * collar, shoulders with two loose bands, bracers; a belt with a skirt, thighs and knees; greaves with a foot; an open helmet.
 */
import { add, mix, step, STRAP, Suit, TRIM, unit, type Axis, type Rim, type V3, type Weigh } from "./smith";
import { follow, pointsOf, reach, slices, type Figure, type Slice } from "./measure";

export interface Cut { /** Room between cloth and plate. */ room: number; rim: Rim; /** Rivets on the seams. */ studs: boolean; /** How fine the sheets are, 1 for close by. */ fine: number; keel: number; /** Size of the skull in all that is on the head. */ skull: number; /** Real look: plates shade each other where they overlap, straps have a middle that a thread can run beside, and the belt clears the band under it. */ laid?: boolean }
export const CUTS: Record<4 | 5, Cut> = { 4: { room: 0.014, rim: { out: 0.0065, deep: 0.012 }, studs: false, fine: 0.66, keel: 0.016, skull: 0.88 }, 5: { room: 0.011, rim: { out: 0.0038, deep: 0.009 }, studs: true, fine: 0.8, keel: 0.012, skull: 0.96, laid: true } };
/** Least open sky of a sheet that goes under another one. */
const COVERED = 0.35;

const UP: V3 = [0, 1, 0], FRONT: V3 = [0, 0, 1], LEFT: V3 = [1, 0, 0], PI = Math.PI;
const all = (bone: string): Weigh => () => [[bone, 1]];
/** Angle away from `f`, never more than half a turn. */
const off = (f: number, from: number): number => { const d = Math.abs(((f - from) % (2 * PI) + 2 * PI) % (2 * PI)); return Math.min(d, 2 * PI - d); };

interface Laying { /** Open sky along a sheet that is free at `from` and covered from `to` on, in shares of its length. */ under: (from: number, to: number) => ((s: number) => number) | undefined; strapRows: number; /** How much further out the belt lies. */ lift: number }
const laying = (suit: Suit, cut: Cut): Laying => ({ under: (from, to) => (cut.laid ? (s) => 1 - (1 - COVERED) * step(from, to, s) : undefined), strapRows: cut.laid && !suit.light ? 2 : 1, lift: cut.laid ? 0.005 : 0 });

/** Every `yield` is a place where the picture may have its turn. */
export function* plateSuit(suit: Suit, b: Figure, cut: Cut): Generator<void> {
  const J = b.at, n = (x: number, least = 3) => Math.max(least, Math.round(x * (suit.coarse ? 0.45 : cut.fine * (suit.light ? 0.72 : 1)))), { room, rim } = cut;
  const hips = J("hips"), spine = J("spine"), spine2 = J("spine2"), neck = J("neck"), arm = J("armL"), waist = mix(hips[1], spine2[1], 0.42), broad = arm[0] - (arm[0] + J("armR")[0]) / 2;
  const middle = (arm[0] + J("armR")[0]) / 2, { under, strapRows, lift } = laying(suit, cut);

  // --- trunk -------------------------------------------------------------------------------------------------------
  const trunk: Axis = { o: [middle, 0, 0], a: UP, u: FRONT, v: LEFT };
  const skin = pointsOf(b, ["hips", "spine", "spine1", "spine2", "shoulderL", "shoulderR"]).filter((p) => Math.abs(p[0] - middle) < broad * 1.02), girth = slices(skin, trunk, hips[1] - 0.12, neck[1], { hu: 0.098, hv: 0.142, most: 1.75 }, 16);
  const bendAt = [["hips", hips[1]], ["spine", spine[1]], ["spine1", J("spine1")[1]], ["spine2", spine2[1]]] as const;
  /** A plate on the trunk follows the two joints it lies between. */
  const back: Weigh = (p) => { for (let i = 0; i < 3; i++) { const [lo, y0] = bendAt[i], [hi, y1] = bendAt[i + 1]; if (p[1] < y1) { const k = step(y0, y1, p[1]); return [[hi, k], [lo, 1 - k]]; } } return [["spine2", 1]]; };
  const chestY = mix(spine2[1], arm[1], 0.5), body = (t: number): Slice => girth(Math.min(t, arm[1] - 0.02));

  suit.piece = 1;
  const ridge = (f: number): number => cut.keel * Math.exp(-((off(f, 0) / 0.2) ** 2));
  /** The upper edge: a round neck in front, straps over the shoulders, deep holes for the arms. */
  const top = (f: number): number => { const side = off(f, PI / 2) < off(f, -PI / 2) ? off(f, PI / 2) : off(f, -PI / 2), front = Math.cos(f) > 0; return mix(arm[1] - 0.085, mix(neck[1] - (front ? 0.045 : 0.015), arm[1] + 0.05, step(0.25, 0.62, Math.min(off(f, 0), off(f, PI)))), step(0.34, 0.72, side)); };
  // Above the arms the sheet leans in, as shoulders do.
  const chest = (t: number, f: number): number => reach(body(t), f) * mix(1, 0.8, step(arm[1] - 0.05, neck[1], t)) + room + 0.004 + ridge(f) * step(waist - 0.05, chestY, t) * (Math.cos(f) > 0 ? 1 : 0.3) + (Math.cos(f) > 0 ? 0.012 * Math.exp(-(((t - chestY) / 0.09) ** 2)) : 0);
  const mid = (t: number): readonly [number, number] => { const s = body(t); return [s.mu, s.mv]; };
  const gap = suit.coarse ? 0 : 0.1;
  for (const [f0, f1] of [[-PI / 2 + gap, PI / 2 - gap], [PI / 2 + gap, PI * 1.5 - gap]]) {
    const on = suit.loft({ on: trunk, mid, from: () => waist - 0.01, to: top, r: chest, arc: [f0, f1], rows: n(9), cols: n(22, 6), weigh: back, low: rim, high: rim, sides: rim, open: under(0.8, 1.05) });
    if (cut.studs) for (const s of [0.06, 0.3, 0.54]) for (const f of [f0 + 0.07, f1 - 0.07]) suit.stud(on(s, f), 0.0052, back);
  }
  if (!suit.coarse) for (const f of [PI / 2, -PI / 2]) for (const y of [0.22, 0.62]) { const t = mix(waist, arm[1] - 0.085, y); suit.loft({ on: trunk, mid, from: () => t - 0.011, to: () => t + 0.011, r: (q, g) => chest(q, g) + 0.003, arc: [f - gap - 0.1, f + gap + 0.1], rows: strapRows, cols: 6, weigh: back, sub: STRAP, low: { out: 0.0015, deep: 0.004, sub: STRAP }, high: { out: 0.0015, deep: 0.004, sub: STRAP } }); }
  // Two bands over the belly, each under the one above it.
  for (const k of suit.coarse ? [0] : [0, 1]) { const y = waist - 0.052 * (k + 0.15) - (suit.coarse ? 0.05 : 0), tall = suit.coarse ? 0.11 : 0.06; const band = suit.loft({ on: trunk, mid: (t) => { const s = girth(t); return [s.mu, s.mv]; }, from: () => y - tall * 0.5, to: () => y + tall * 0.5, r: (t, f) => reach(girth(t), f) + room + 0.002 + k * 0.0045 + ridge(f) * 0.3, rows: 2, cols: n(30, 8), weigh: back, low: rim, open: k ? under(0.5, 1) : under(0, 0.5) }); if (cut.laid) for (const f of [-1.2, -0.55, 0.55, 1.2]) suit.stud(band(k ? 0.46 : 0.27, f), 0.0044, back); }
  // The collar lies on the shoulders and stands up around the neck.
  const throat = slices(pointsOf(b, ["neck"]), trunk, neck[1] - 0.02, neck[1] + 0.05, { hu: 0.058, hv: 0.055, most: 1.35 }, 4), nape = throat(neck[1] + 0.03);
  suit.loft({ on: trunk, mid: (t) => { const k = step(neck[1] - 0.075, neck[1] + 0.02, t), s = body(t); return [mix(s.mu, nape.mu, k), mix(s.mv, nape.mv, k)]; }, from: (f) => neck[1] - 0.062 + 0.012 * Math.cos(f * 2) - 0.03 * Math.exp(-((off(f, 0) / 0.5) ** 2)), to: () => neck[1] + 0.036,
    r: (t, f) => { const k = step(neck[1] + 0.012, neck[1] - 0.085, t); return reach(nape, f, 2.1) + room + 0.012 + 0.016 * step(0.35, 1, k) * Math.max(0, Math.cos(f)) + k * mix(0.05, 0.062, Math.abs(Math.sin(f))) * 1.25; }, rows: n(6), cols: n(28, 8), weigh: (p) => [["spine2", 0.7], ["neck", 0.3 * step(neck[1] - 0.03, neck[1] + 0.03, p[1])]], high: { ...rim, out: rim.out * 1.3 }, low: rim });

  yield;
  for (const side of ["L", "R"] as const) yield* limbs(suit, b, cut, side, n);
  helmet(suit, b, cut, n);
  yield;

  // --- belt and skirt ----------------------------------------------------------------------------------------------
  suit.piece = 2;
  const belt = hips[1] + 0.045, loin = (t: number): readonly [number, number] => { const s = girth(t); return [s.mu, s.mv]; };
  if (!suit.coarse) {
    suit.loft({ on: trunk, mid: loin, from: () => belt - 0.021, to: () => belt + 0.021, r: (t, f) => reach(girth(t), f) + room + 0.006 + lift, rows: strapRows, cols: n(28), weigh: back, sub: STRAP, low: { out: 0.002, deep: 0.006, sub: STRAP }, high: { out: 0.002, deep: 0.006, sub: STRAP } });
    const s = girth(belt), z = s.mu + s.hu + room + 0.012 + lift; suit.block([middle + s.mv, belt, z], [0.026, 0.026, 0.006], back, TRIM, 0.004);
  }
  // Each half of the skirt goes a little with the thigh under it.
  const sway: Weigh = (p) => { const k = 0.6 * step(hips[1] + 0.02, hips[1] - 0.13, p[1]), l = step(-0.05, 0.05, p[0] - middle); return [["hips", 1 - k], ["upLegL", k * l], ["upLegR", k * (1 - l)]]; };
  const loins = slices(pointsOf(b, ["hips", "upLegL", "upLegR"]), trunk, hips[1] - 0.18, hips[1] + 0.06, { hu: 0.105, hv: 0.16, most: 1.7 }, 6);
  for (const k of suit.coarse ? [0] : [0, 1]) {
    const y0 = belt - 0.012 - 0.058 * k, tall = suit.coarse ? 0.17 : 0.078 + k * 0.012;
    const lame = suit.loft({ on: trunk, mid: (t) => { const s = loins(t); return [s.mu, s.mv]; }, from: (f) => y0 - tall - (k || suit.coarse ? 0.022 * Math.abs(Math.sin(f)) - 0.012 : 0), to: () => y0, r: (t, f) => reach(loins(t), f, 2.3) + room + 0.007 - k * 0.004 + (y0 - t) * 0.16, rows: n(3, 2), cols: n(32, 10), weigh: sway, low: rim, open: under(0.5, 1) });
    if (cut.laid) for (const f of [-2.4, -1.7, -1.05, -0.4, 0.4, 1.05, 1.7, 2.4]) suit.stud(lame(k ? 0.42 : 0.52, f), 0.0044, sway);
  }
}

type Fine = (x: number, least?: number) => number;

function* limbs(suit: Suit, b: Figure, cut: Cut, side: "L" | "R", n: Fine): Generator<void> {
  const J = b.at, s = side === "L" ? 1 : -1, { room, rim } = cut, { under } = laying(suit, cut), out: V3 = [s, 0, 0], arm = J(`arm${side}`), elbow = J(`forearm${side}`), hand = J(`hand${side}`);
  // --- shoulder and arm: angle 0 is up at rest, which is outward once the arm hangs down ----------------------------
  suit.piece = 1;
  const upper: Axis = { o: arm, a: out, u: UP, v: [0, 0, s] }, sleeve = slices(pointsOf(b, [`arm${side}`, `shoulder${side}`]).filter((p) => (p[0] - arm[0]) * s > -0.03), upper, 0, Math.abs(elbow[0] - arm[0]), { hu: 0.047, hv: 0.05, most: 1.75 }), hung = all(`arm${side}`);
  const cap = sleeve(0.035), R = Math.max(cap.hu, cap.hv) + room + 0.012, girdle: V3 = add(arm, UP, cap.mu * 0.6);
  // The cap is part of a ball about the joint, open toward the armpit and the chest.
  const lean = unit([-s * 0.62, 0.78, 0]), across = unit([s * 0.78, 0.62, 0]);
  const dome: Axis = { o: girdle, a: lean, u: across, v: [0, 0, s] };
  const ball = (t: number): number => Math.sqrt(Math.max(1e-7, 1 - t * t));
  const on = suit.loft({ on: { ...dome, o: add(girdle, lean, 0) }, from: (f) => R * mix(0.02, -0.2, step(0.4, 1.2, off(f, 0))) - R * 0.12 * Math.cos(f), to: () => R * (cut.laid ? 0.999999 : 0.9998), r: (t) => R * ball(Math.max(-0.45, t / R)) * (1 + 0.1 * step(0.2, -0.3, t / R)), rows: n(9, 4), cols: n(24, 8), dome: true, weigh: hung, low: { ...rim, out: rim.out * 1.25 } });
  if (cut.studs) for (const f of [-1.6, -0.8, 0, 0.8, 1.6]) suit.stud(on(0.09, f), 0.005, hung);
  const span = Math.abs(elbow[0] - arm[0]);
  for (const i of suit.coarse ? [0] : [0, 1]) {
    const t0 = span * (0.13 + 0.13 * i), t1 = t0 + span * (suit.coarse ? 0.36 : 0.2), shell = (t: number, f: number): number => reach(sleeve(t), f, 2.2) + room + 0.007 - i * 0.0035 + 0.006 * step(t0, t1, t);
    const band = suit.loft({ on: upper, mid: (t) => { const q = sleeve(t); return [q.mu, q.mv]; }, from: () => t0, to: (f) => t1 - span * 0.05 * (1 - Math.cos(f)), r: shell, arc: [-2.15, 2.15], rows: n(3, 2), cols: n(16, 6), weigh: hung, high: rim, sides: rim, open: under(0.5, 0) });
    if (cut.studs) for (const f of [-1.95, 1.95]) suit.stud(band(0.5, f), 0.0045, hung);
  }
  const fore: Axis = { o: elbow, a: out, u: UP, v: [0, 0, s] }, long = Math.abs(hand[0] - elbow[0]), cuff = slices(pointsOf(b, [`forearm${side}`]), fore, 0, long, { hu: 0.033, hv: 0.036, most: 1.9 }), lower = follow(b, [`forearm${side}`, `hand${side}`, `arm${side}`], fore, 0, long);
  const first = suit.near.length, bracer = suit.loft({ on: fore, mid: (t) => { const q = cuff(t); return [q.mu, q.mv]; }, from: (f) => long * (0.26 - 0.06 * Math.cos(f)), to: () => long * 0.86, r: (t, f) => reach(cuff(t), f, 2.2) + room + 0.007 + 0.008 * step(long * 0.45, long * 0.2, t), rows: n(6, 2), cols: n(18, 6), weigh: lower, low: rim, high: rim });
  if (cut.studs) for (const t of [0.12, 0.5, 0.88]) suit.stud(bracer(t, PI), 0.004, lower);
  if (!suit.coarse) suit.instead.push([first, suit.near.length]);

  yield;
  // --- thigh and knee: angle 0 is the front --------------------------------------------------------------------------
  suit.piece = 2;
  const hip = J(`upLeg${side}`), knee = J(`leg${side}`), foot = J(`foot${side}`), down = unit([knee[0] - hip[0], knee[1] - hip[1], knee[2] - hip[2]]), tall = Math.hypot(knee[0] - hip[0], knee[1] - hip[1], knee[2] - hip[2]);
  const flank: V3 = unit(add([s, 0, 0], down, -down[0] * s)), fore2: V3 = unit(add([0, 0, 1], down, -down[2]));
  const thigh: Axis = { o: hip, a: down, u: fore2, v: flank }, meat = slices(pointsOf(b, [`upLeg${side}`]), thigh, tall * 0.12, tall, { hu: 0.066, hv: 0.064, most: 1.7 }), high = follow(b, [`upLeg${side}`, `leg${side}`, "hips"], thigh, 0, tall);
  const cuisse = (t: number, f: number): number => reach(meat(t), f, 2.3) + room + 0.008;
  const plate = suit.loft({ on: thigh, mid: (t) => { const q = meat(t); return [q.mu, q.mv]; }, from: (f) => tall * (0.2 + 0.1 * step(0.2, -0.9, Math.sin(f))), to: (f) => tall * (0.84 + 0.05 * Math.cos(f)), r: (t, f) => cuisse(t, f) + 0.004 * Math.exp(-((off(f, 0) / 0.25) ** 2)), rows: n(7, 3), cols: n(22, 8), weigh: high, high: rim, low: rim, open: under(0.2, -0.05) });
  if (cut.studs) for (const t of [0.12, 0.5, 0.88]) suit.stud(plate(t, PI / 2), 0.0046, high);
  const shin = unit([foot[0] - knee[0], foot[1] - knee[1], foot[2] - knee[2]]), drop = Math.hypot(foot[0] - knee[0], foot[1] - knee[1], foot[2] - knee[2]), ahead = unit(add([0, 0, 1], shin, -shin[2])), aside = unit(add([s, 0, 0], shin, -shin[0] * s));
  const calf: Axis = { o: knee, a: shin, u: ahead, v: aside }, bone = slices(pointsOf(b, [`leg${side}`]), calf, 0, drop, { hu: 0.05, hv: 0.048, most: 2 });
  const joint: Weigh = () => [[`upLeg${side}`, 0.5], [`leg${side}`, 0.5]], at = bone(0.02), K = Math.max(at.hu, at.hv) * 0.92 + room;
  // A cap over the knee, pointing forward.
  suit.loft({ on: { o: add(add(knee, ahead, at.mu + at.hu - K * 0.62), aside, at.mv), a: ahead, u: UP, v: aside }, from: (f) => K * (0.3 - 0.3 * Math.abs(Math.sin(f))), to: () => K * 0.999999, r: (t, f) => K * ball(t / K) * (1.02 + 0.12 * Math.abs(Math.cos(f))), rows: n(6, 3), cols: n(18, 6), dome: true, weigh: joint, low: rim });

  yield;
  // --- greave and shoe -------------------------------------------------------------------------------------------------
  suit.piece = 3;
  const boot = follow(b, [`leg${side}`, `foot${side}`, `upLeg${side}`], calf, 0, drop), sole = all(`foot${side}`), greave = suit.loft({ on: calf, mid: (t) => { const q = bone(t); return [q.mu, q.mv]; }, from: (f) => drop * (0.3 - 0.06 * Math.cos(f)), to: () => drop * 0.94, r: (t, f) => reach(bone(t), f, 2.3) + room + 0.004 + 0.007 * Math.exp(-((off(f, 0) / 0.22) ** 2)), rows: n(8, 3), cols: n(20, 8), weigh: boot, low: rim, high: rim });
  if (cut.studs) for (const t of [0.1, 0.5, 0.9]) for (const f of [PI / 2]) suit.stud(greave(t, f), 0.0046, boot);
  const toes = pointsOf(b, [`foot${side}`]), z0 = Math.min(...toes.map((p) => p[2])), z1 = Math.max(...toes.map((p) => p[2]));
  if (toes.length > 8) {
    const tread: Axis = { o: [foot[0], 0, 0], a: FRONT, u: UP, v: [s, 0, 0] }, last = slices(toes, tread, z0, z1, { hu: 0.035, hv: 0.045, most: 2 }, 10), from = mix(z0, z1, 0.36), tip = z1 + room + 0.012;
    /** The shoe closes over the toes, with some air: its few flat faces would else cut into the round boot. */
    const close = (t: number): number => Math.sqrt(Math.max(1e-6, 1 - step(z1 - 0.05, tip, t) ** 2));
    const parts = suit.coarse ? [[from, tip]] : [[from, mix(from, tip, 0.36)], [mix(from, tip, 0.3), mix(from, tip, 0.62)], [mix(from, tip, 0.56), tip]];
    parts.forEach(([a, c], i) => { const end = i === parts.length - 1; suit.loft({ on: tread, mid: (t) => { const q = last(t); return [q.mu - 0.004, q.mv]; }, from: () => a, to: () => c, r: (t, f) => (reach(last(t), f, 2.4) + room * 0.7 + 0.002 + (parts.length - i) * 0.0022 + (end ? 0.0045 : 0)) * (end ? close(t) : 1) * (Math.cos(f) < 0 ? 0.88 : 1), arc: end ? undefined : [-1.9, 1.9], rows: n(end ? 7 : 3, end ? 4 : 2), cols: n(16, 6), weigh: sole, high: end ? undefined : rim, low: i === 0 ? rim : undefined, sides: rim, open: i ? under(0.3, 0) : undefined }); });
  }
  yield;
}

function helmet(suit: Suit, b: Figure, cut: Cut, n: Fine): void {
  suit.piece = 0;
  const head = b.at("head"), points = pointsOf(b, ["head"]), brow = b.eye[1] + 0.034, top = Math.max(...points.map((p) => p[1])), rigid = all("head"), { room, rim } = cut;
  // Only what is above the brow gives the measure, less a share for the hair: nothing of that is drawn under a helmet.
  const crown = points.filter((p) => p[1] > brow - 0.02), least = b.thin ? 0.078 : 0.08, zs = crown.map((p) => p[2]), xs = crown.map((p) => p[0]);
  const lo = (v: number[]): number => Math.min(...v), hi = (v: number[]): number => Math.max(...v), z0 = lo(zs), z1 = hi(zs), x0 = lo(xs), x1 = hi(xs), axis: Axis = { o: [(x0 + x1) / 2, 0, (z0 + z1) / 2], a: UP, u: FRONT, v: LEFT };
  const s: Slice = { mu: 0, mv: 0, hu: Math.max(least + 0.012, (z1 - z0) / 2 * cut.skull) + room, hv: Math.max(least, (x1 - x0) / 2 * cut.skull) + room }, mid = brow + 0.012, tall = (top - mid) * cut.skull + room + 0.012;
  /** Lowest line: over the brow in front, down the cheeks, short at the nape. */
  const low = (f: number): number => { const d = off(f, 0); return mix(brow, mix(b.eye[1] - 0.085, b.eye[1] - 0.075 + 0.02 * step(1.9, 2.6, d), step(1.0, 2.0, d)), step(0.74, 0.92, d)); };
  const shell = (t: number, f: number): number => { const k = Math.max(0, (t - mid) / tall); return reach(s, f, 2.15) * Math.sqrt(Math.max(1e-5, 1 - Math.min(1, k) ** 2.2)) + (t < mid ? (mid - t) * 0.05 * step(1.6, 2.6, off(f, 0)) * 2 : 0); };
  const on = suit.loft({ on: axis, from: low, to: () => mid + tall * 0.9995, r: (t, f) => Math.max(0.0005, shell(t, f)), rows: n(14, 6), cols: n(56, 14), dome: true, weigh: rigid, low: { ...rim, out: rim.out * 1.2 } });
  if (suit.coarse) return;
  // A comb from brow to nape, and a band around the brow.
  const comb: Axis = { o: [axis.o[0], mid, axis.o[2]], a: LEFT, u: FRONT, v: UP }, w = 0.011;
  suit.loft({ on: comb, from: () => -w, to: () => w, r: (t, f) => { const c = Math.cos(f), v = Math.sin(f), r = 1 / Math.sqrt((c / s.hu) ** 2 + (v / tall) ** 2); return r + 0.004 + 0.012 * (1 - Math.abs(t / w) ** 2) * Math.sin(f) ** 0.5; }, arc: [0.22, PI - 0.22], rows: 4, cols: n(24), weigh: rigid, sub: TRIM });
  suit.loft({ on: axis, from: (f) => Math.max(low(f), brow) + 0.004, to: (f) => Math.max(low(f), brow) + 0.03, r: (t, f) => shell(t, f) + 0.0035, rows: laying(suit, cut).strapRows, cols: n(40), weigh: rigid, sub: TRIM, high: { out: 0.0015, deep: 0.006 }, low: { out: 0.0015, deep: 0.006 } });
  if (cut.studs) for (let i = 0; i < 12; i++) { const f = (i + 0.5) / 12 * 2 * PI, y = brow + 0.017, t = (y - low(f)) / (mid + tall * 0.9995 - low(f)), q = on(t, f); suit.stud({ p: add(q.p, q.n, 0.003), n: q.n }, 0.0046, rigid); }
}
