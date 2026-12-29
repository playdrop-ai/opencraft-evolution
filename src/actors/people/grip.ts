/**
 * How a hand of flesh lies round what it holds, for one's own eyes in the Real look. Everybody else closes their fist by one number;
 * a hand's breadth before the eye that number runs a haft through three fingers and leaves the thumb in the air. Here the hand is
 * laid on the thing until the palm gives a little, every finger closes link by link until its own flesh lies on it, and the thumb
 * comes round from the other side. The thing itself stays where it is: aim, reach and blows know nothing of this.
 *
 * All of it is worked out once for each body and thing, in the axes of the hand at rest, from the joint of the hand, in metres.
 */
import * as THREE from "three/webgpu";
import { itemModel } from "../items";
import { carryOf, LAYS, solidsOf, takenBy, type Carry, type Lay } from "./carry";
import { placeIn } from "./hold";
import type { PersonModel } from "./model";
import { SOCKET } from "./skin";

type Side = "R" | "L";
/** The knuckles sit at an angle to the cutting edge. This is fixed throughout the swing.
 * Measure the fit in the rotated frame too, since tool handles are rarely circular.
 * `BRACED`: behind a shield the fist goes this much further round the handle, or the eye would look along the edge where its fingers end. */
const DEG = Math.PI / 180, TURN = 20 * DEG, BRACED = 36 * DEG;
/** Distance to what is held: below 0 inside of it. */
export type Sense = (x: number, y: number, z: number) => number;
/** `turns`: every bone of a finger against the one before it. `lean` and `seat`: how the grip lies in the hand. `bar`: the haft in it as a round bar along the grip, from here to there. `wide`: how far a thing on a haft reaches to both its sides, and to the one where it reaches furthest, metres. `turn`: how far the hand is turned about the grip against the thing in it, radians, the same way round for the eye on both sides. `carry`: how it takes a thing without a haft. */
export interface Closed { lean: THREE.Quaternion; seat: THREE.Vector3; turns: Map<number, THREE.Quaternion>; bar?: { from: number; to: number; thick: number }; wide?: { both: number; most: number }; turn?: number; carry?: Carry }
interface Link { bone: number; at: THREE.Vector3; /** The skin that this bone carries as corners, and roughly as a few balls: a middle and how thick it is there, four numbers each. */ flesh: Float32Array; balls: Float32Array; /** From the bone to the middle of its flesh, and how thick that is. */ off: THREE.Vector3; thick: number }
interface Chain { links: Link[]; end: THREE.Vector3; hinge: THREE.Vector3; /** How far every joint is bent already as the body stands in its file. */ bent: number[] }

/** Skin gives way under a hard thing: this deep, in metres. The palm is softer than a finger, and a haft that is held fast makes itself a bed in it: only from there do short fingers come round. A `load` only lies in the hand by its weight, and nobody crushes a `stalk`. */
const GIVE = { palm: 0.0062, bed: 0.0092, finger: 0.004, load: 0.005, firm: 0.003, stalk: 0.0075 };
/** What is thinner than the depth to which skin gives way is felt as if it had at least this half thickness: stalks in a fist, and all else. The palm
 * would look for its depth in vain and sink through it, and a finger would not notice that it runs through a sheet of paper. What it needs beyond
 * that depth is what `NET` and the gaps between corners of the skin may hide. */
const LEAST = { fist: GIVE.stalk + 0.003, load: GIVE.load + 0.002 };
/** Corners can reach farther into the web between fingers than the centre of
 * a flat palm. Keep blocks and bars nearer the surface. */
const depthOf = ({ way }: Carry): number => way === "block" || way === "bar" ? GIVE.firm : GIVE.load;
/** A haft lies this much further in the hollow of the hand than a thing that is only carried, toward the wrist: only then do the fingers come round it. Metres. */
const HOLLOW = 0.015;
/** What a joint can do, in degrees from a straight finger: knuckle, middle, tip. */
const LOW = [-14, 0, -4], HIGH = [96, 112, 74];
/** Fingers that close come together: each of them leans this much toward the middle one while it bends, in degrees. */
const TOGETHER = [-6, 0, 6, 12];
/** A hand with nothing in it hangs open, or the eye would see knuckles and no fingers. The little finger curls most, but rises at its knuckle: else it would lie hidden behind the ring finger. */
const LOOSE = [[15, 26, 12], [20, 31, 14], [23, 35, 16], [19, 37, 18]] as const;
/** There the fingers stand apart as well, each by this many degrees toward the thumb. */
const APART = [4, 1, -4, -14] as const, BACK = new THREE.Vector3(0, 1, 0);
/** A fist with nothing in it, and one round a haft before it has felt for it. */
const FIST = (nth: number): number[] => [77 + 3 * nth, 99, 51], ROUND = (nth: number): number[] => [66 + 3 * nth, 86, 48];
/** The thumb: swung in under the palm about the length of the arm, then bent at its root, its middle and its tip. */
const THUMB = { low: [-45, -48, -22, -14], high: [50, 46, 56, 62], ease: [6, 4, 10, 14] };
/** The thumb of an empty hand stands out beside the index finger: its first link this many degrees below the side of the hand, whatever a body does with it in its file (ours hold it at some 64, under the palm). Then its three bends. */
const BESIDE = 44, HANGS = [-2, 6, 10] as const;
/**
 * Where the end of the thumb goes on a haft, seen along it: `round` it by this many degrees from the side that looks out of the palm toward
 * the wrist, never further `behind` than that, where the palm is. Along the haft it lies this much `before` the last joint of the index
 * finger, metres: these thumbs are short, and one that is sent as far as the middle finger folds up at the side of the haft instead.
 */
const LOCK = { round: -10, behind: 74, before: 0.014 };
/** The thumb beside a thing without a haft, before it has felt for it: about where a body holds it in its file. */
const ASIDE = [0, 0, 6, 10];

const flat = (v: THREE.Vector3, along: THREE.Vector3): THREE.Vector3 => v.clone().addScaledVector(along, -v.dot(along));
const row = (points: readonly THREE.Vector3[]): Float32Array => Float32Array.from(points.flatMap((p) => [p.x, p.y, p.z, 0]));
/** One corner for each little patch of skin, of this size in metres, stands for all in it, the one that lies furthest out: a hand is then some hundred points. */
const PATCH = 0.004;
/** `of` says to which patch a corner belongs and how far out it lies. */
function furthest(all: readonly THREE.Vector3[], of: (p: THREE.Vector3, i: number) => readonly [patch: number, out: number]): THREE.Vector3[] {
  const best = new Map<number, { p: THREE.Vector3; out: number }>(); all.forEach((p, i) => { const [patch, out] = of(p, i), old = best.get(patch); if (!old || out > old.out) best.set(patch, { p, out }); }); return [...best.values()].map(({ p }) => p);
}
/**
 * Fingers feel for the same few places again and again. What they find there is kept on a net of `NET` metres and read between its
 * knots, which is off by less than a tenth of a millimetre on anything that a fist goes round.
 */
const NET = 0.0032, KNOTS = 64;
function kept(sense: Sense): Sense {
  const net = new Float32Array(KNOTS ** 3).fill(NaN), half = (NET * KNOTS) / 2, knot = (i: number, j: number, k: number): number => { const n = (i * KNOTS + j) * KNOTS + k, d = net[n]; return d === d ? d : (net[n] = sense(i * NET - half, j * NET - half, k * NET - half)); };
  return (x, y, z) => {
    const a = (x + half) / NET, b = (y + half) / NET, c = (z + half) / NET, i = Math.floor(a), j = Math.floor(b), k = Math.floor(c); if (i < 0 || j < 0 || k < 0 || i > KNOTS - 2 || j > KNOTS - 2 || k > KNOTS - 2) return sense(x, y, z);
    const u = a - i, v = b - j, w = c - k, line = (p: number, q: number): number => knot(p, q, k) * (1 - w) + knot(p, q, k + 1) * w; return (line(i, j) * (1 - v) + line(i, j + 1) * v) * (1 - u) + (line(i + 1, j) * (1 - v) + line(i + 1, j + 1) * v) * u;
  };
}
/** Walks to the least of a function of a few angles in steps of `step` degrees, then of half of that, down to `end`. */
function walk(from: readonly number[], low: readonly number[], high: readonly number[], step: number, end: number, cost: (x: number[]) => number): { x: number[]; cost: number } {
  const x = from.map((v, i) => Math.min(high[i], Math.max(low[i], v))); let best = cost(x);
  for (; step >= end; step /= 2) for (let again = true, n = 0; again && n < 6; n++) {
    again = false;
    for (let i = 0; i < x.length; i++) for (const way of [step, -step]) { const old = x[i]; x[i] = Math.min(high[i], Math.max(low[i], old + way)); const c = cost(x); if (c < best - 1e-6) { best = c; again = true; } else x[i] = old; }
  }
  return { x, cost: best };
}
/** Work that stops for breath again and again: somebody may be playing meanwhile. */
type Steps<T> = Generator<void, T>;
/** From several beginnings with rough flesh, then on from the best of them with all of it. */
function* least(starts: readonly (readonly number[])[], low: readonly number[], high: readonly number[], cost: (x: number[], rough: boolean) => number): Steps<number[]> {
  let best = { x: [...starts[0]], cost: Infinity }; for (const s of starts) { const one = walk(s, low, high, 16, 2, (x) => cost(x, true)); if (one.cost < best.cost) best = one; yield; }
  for (let step = 4; step >= 0.5; step /= 2) { best = walk(best.x, low, high, step, step, (x) => cost(x, false)); yield; } return best.x;
}
/** What it costs to be this far off the skin of a thing: much inside of it, less before it. */
const off = (d: number, give: number): number => { const g = (d + give) * 1000; return g < 0 ? g * g * 6 : Math.min(g, 22) ** 2; };

/** One hand of one body, taken from its own skin. */
class Fist {
  private readonly fingers: Chain[]; private readonly thumb: Chain; private readonly line: THREE.Vector3;
  private constructor(private readonly side: Side, chains: Chain[], private readonly palm: Float32Array, private readonly socket: THREE.Vector3) {
    this.fingers = chains.slice(0, 4); this.thumb = chains[4]; this.line = this.fingers[0].links[0].at.clone().sub(this.fingers[3].links[0].at).normalize();
  }
  static *of(model: PersonModel, side: Side): Steps<Fist | null> {
    const s = side === "L" ? 1 : -1, { bones } = model, hand = bones.findIndex((b) => b.name === `hand${side}`), rows = [0, 1, 2, 3, 4].map((n) => bones.flatMap((b, i) => (b.finger && b.finger.side === s && (n === 4 ? b.finger.thumb : !b.finger.thumb && b.finger.nth === n) ? [i] : [])).sort((a, b) => bones[a].finger!.link - bones[b].finger!.link));
    if (hand < 0 || rows.some((r) => r.length !== 3)) return null;
    const root = new THREE.Vector3(...bones[hand].at), { position: p, bones: b, pull } = (model.mesh.own ?? model.mesh).attributes, list = (model.mesh.own?.index ?? model.mesh.arm).array, by = new Map<number, THREE.Vector3[]>(), seen = new Uint8Array(p.count);
    for (let t = 0; t < list.length; t++) {
      if (t % 24576 === 0) yield; const i = list[t]; if (seen[i]) continue; seen[i] = 1; const x = p.array[i * p.itemSize] - root.x, y = p.array[i * p.itemSize + 1] - root.y, z = p.array[i * p.itemSize + 2] - root.z; if (x * s < -0.01) continue;
      let best = 0, bone = 0; for (let k = 0; k < 4; k++) if (pull.array[i * pull.itemSize + k] > best) { best = pull.array[i * pull.itemSize + k]; bone = b.array[i * b.itemSize + k]; }
      // What lies under the cuff touches nothing.
      if (bone === hand ? x * s < 0.03 : !bones[bone]?.finger) continue;
      const all = by.get(bone), at = new THREE.Vector3(x, y, z); if (all) all.push(at); else by.set(bone, [at]);
    }
    const at = (i: number): THREE.Vector3 => new THREE.Vector3(...bones[i].at).sub(root), palm = by.get(hand); if (!palm || rows.some((r) => (by.get(r[2])?.length ?? 0) < 8)) return null;
    const line = at(rows[0][0]).sub(at(rows[3][0])).normalize();
    const chains: Chain[] = []; for (const [n, r] of rows.entries()) {
      yield; const last = at(r[2]), way = last.clone().sub(at(r[1])).normalize(), end = last.clone().addScaledVector(way, Math.max(...by.get(r[2])!.map((q) => q.clone().sub(last).dot(way))));
      const links = r.map((bone, k): Link => {
        const from = at(bone), along = (k < 2 ? at(r[k + 1]) : end).clone().sub(from).normalize(), all = by.get(bone) ?? [], round = all.map((q) => flat(q.clone().sub(from), along)), mid = round.reduce((m, q) => m.add(q), new THREE.Vector3()).divideScalar(all.length || 1);
        const thick = round.reduce((m, q) => m + q.distanceTo(mid), 0) / (all.length || 1), long = (k < 2 ? at(r[k + 1]) : end).distanceTo(from) - (k < 2 ? 0 : thick), balls = [0, 1, 2, 3].flatMap((j) => {
          const t = (long * j) / 3, near = all.flatMap((q, i) => (Math.abs(q.clone().sub(from).dot(along) - t) < long / 5 + 0.002 ? [round[i].distanceTo(mid)] : [])); return [...from.clone().addScaledVector(along, t).add(mid).toArray(), near.length > 3 ? near.reduce((a, b) => a + b, 0) / near.length : thick];
        });
        // Of all its corners only the outermost ones ever touch anything: one in each `PATCH` along the link and in each of 16 ways round it.
        const side = flat(line, along).normalize(), up = side.clone().cross(along), skin = furthest(all, (q, i) => { const o = round[i].clone().sub(mid); return [Math.round(q.clone().sub(from).dot(along) / PATCH) * 16 + Math.round((Math.atan2(o.dot(up), o.dot(side)) / Math.PI) * 8 + 8) % 16, o.length()]; });
        return { bone, at: from, flesh: row(skin), balls: Float32Array.from(balls), off: mid, thick };
      });
      // Fingers fold about the line of the knuckles. A thumb folds toward its pad, and the pad is where the flesh is: bones run close under the back.
      const first = links[1].at.clone().sub(links[0].at).normalize(), hinge = n < 4 ? flat(line, first).normalize() : new THREE.Vector3().crossVectors(end.clone().sub(last).normalize(), links[2].off).normalize();
      if (n < 4 && new THREE.Vector3().crossVectors(hinge, first).y > 0) hinge.negate();
      const ways = [links[0].at, ...links.map((l, k) => (k < 2 ? links[k + 1].at : end).clone().sub(l.at))].map((d) => flat(d, hinge).normalize());
      const bent = [0, 1, 2].map((k) => Math.atan2(new THREE.Vector3().crossVectors(ways[k], ways[k + 1]).dot(hinge), ways[k].dot(ways[k + 1])) / DEG);
      if (n < 4) { const up = new THREE.Vector3(0, 1, 0), a = TOGETHER[n] * DEG * Math.sign(new THREE.Vector3().crossVectors(up, first).dot(line)); hinge.multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a)).normalize(); }
      chains.push({ links, end, hinge, bent });
    }
    // Things come to the palm from below.
    return new Fist(side, chains, row(furthest(palm, (q) => [Math.round(q.x / PATCH) * 256 + Math.round(q.z / PATCH), -q.y])), model.sockets[`hand${side}`]);
  }

  /** Joints and turns of a finger bent to `to`, degrees from straight. */
  private posed(c: Chain, to: readonly number[]): { q: THREE.Quaternion[]; p: THREE.Vector3[] } {
    const q: THREE.Quaternion[] = [], p: THREE.Vector3[] = []; let sum = 0;
    c.links.forEach((l, k) => { p.push(k ? l.at.clone().sub(c.links[k - 1].at).applyQuaternion(q[k - 1]).add(p[k - 1]) : l.at.clone()); sum += to[k] - c.bent[k]; q.push(new THREE.Quaternion().setFromAxisAngle(c.hinge, sum * DEG)); });
    return { q, p };
  }
  private thumbed(to: readonly number[]): { q: THREE.Quaternion[]; p: THREE.Vector3[]; own: THREE.Quaternion[] } {
    const { links, hinge } = this.thumb, own = [new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), to[0] * DEG).multiply(new THREE.Quaternion().setFromAxisAngle(hinge, to[1] * DEG)), new THREE.Quaternion().setFromAxisAngle(hinge, to[2] * DEG), new THREE.Quaternion().setFromAxisAngle(hinge, to[3] * DEG)];
    const q = [own[0], own[0].clone().multiply(own[1])], p = [links[0].at.clone()]; q.push(q[1].clone().multiply(own[2]));
    for (let k = 1; k < 3; k++) p.push(links[k].at.clone().sub(links[k - 1].at).applyQuaternion(q[k - 1]).add(p[k - 1]));
    return { q, p, own };
  }
  /** How near the flesh of a link comes to what is held. */
  private gap({ at, flesh, balls }: Link, { x, y, z, w }: THREE.Quaternion, p: THREE.Vector3, sense: Sense, rough: boolean): number {
    const f = rough ? balls : flesh, a = 1 - 2 * (y * y + z * z), b = 2 * (x * y - z * w), c = 2 * (x * z + y * w), e = 2 * (x * y + z * w), g = 1 - 2 * (x * x + z * z), h = 2 * (y * z - x * w), l = 2 * (x * z - y * w), m = 2 * (y * z + x * w), n = 1 - 2 * (x * x + y * y); let d = 9;
    for (let i = 0; i < f.length; i += 4) { const u = f[i] - at.x, v = f[i + 1] - at.y, t = f[i + 2] - at.z; d = Math.min(d, sense(a * u + b * v + c * t + p.x, e * u + g * v + h * t + p.y, l * u + m * v + n * t + p.z) - f[i + 3]); }
    return d;
  }
  /** Fingers as round bars, so that a thumb can lie on them and not in them. */
  private bars(which: readonly number[], to: readonly (readonly number[])[]): Sense {
    const all = which.flatMap((n) => { const c = this.fingers[n], { q, p } = this.posed(c, to[n]); return c.links.map((l, k) => { const o = l.off.clone().applyQuaternion(q[k]), a = p[k].clone().add(o), b = (k < 2 ? c.links[k + 1].at : c.end).clone().sub(l.at).multiplyScalar(k < 2 ? 1 : 0.8).applyQuaternion(q[k]).add(p[k]).add(o).sub(a); return { a, b, r: l.thick, l2: b.lengthSq() }; }); });
    return (x, y, z) => { let d = 9; for (const { a, b, r, l2 } of all) { const px = x - a.x, py = y - a.y, pz = z - a.z, t = Math.min(1, Math.max(0, (px * b.x + py * b.y + pz * b.z) / l2)), u = px - b.x * t, v = py - b.y * t, w = pz - b.z * t; d = Math.min(d, Math.sqrt(u * u + v * v + w * w) - r); } return d; };
  }

  /**
   * Closes a finger round a haft as a hand does: nearly straight it swings out at the knuckle, past the haft; then the middle joint bends
   * until flesh meets the haft, and then the last one. So the haft is always inside of the curl. All joints at once would curl the finger
   * up beside the haft, with its tip against the palm. How far the knuckle goes is tried out. Then every joint gives a little, until the
   * last two links lie on the haft as flat as they can. The first one may stand off, as it does in anybody's fist.
   */
  private *closed(n: number, sense: Sense): Steps<number[]> {
    const c = this.fingers[n], like = ROUND(n), cost = (x: number[], rough: boolean): number => {
      const { q, p } = this.posed(c, x); let sum = ((x[0] - like[0]) / 7) ** 2 + ((x[1] - like[1]) / 12) ** 2 + ((x[2] - x[1] * 0.56) / 9) ** 2;
      c.links.forEach((l, k) => { const d = this.gap(l, q[k], p[k], sense, rough); sum += off(d, GIVE.finger) * (d + GIVE.finger < 0 ? 1 : [0.02, 0.8, 1.4][k]); }); return sum;
    };
    let best: number[] = [...like], least = Infinity;
    for (const knuckle of [-18, -9, 0, 9, 18]) {
      const x = [Math.min(HIGH[0], like[0] + knuckle), 4, 4], met = (from: number): boolean => { const { q, p } = this.posed(c, x); for (let k = from; k < 3; k++) if (this.gap(c.links[k], q[k], p[k], sense, true) < -GIVE.finger) return true; return false; };
      for (const k of [1, 2]) while (x[k] < HIGH[k] && !met(k)) x[k] = Math.min(HIGH[k], x[k] + 5);
      const now = cost(x, true); if (now < least) { least = now; best = x; }
    }
    // Not further than this, or a tip might find a way under the haft after all.
    const low = best.map((v, k) => Math.max(LOW[k], v - 14)), high = best.map((v, k) => Math.min(HIGH[k], v + 14)); for (const step of [6, 3, 1.5, 0.75, 0.4]) { yield; best = walk(best, low, high, step, step, (x) => cost(x, false)).x; } return best;
  }
  /**
   * Closes a finger round the far side of a thing without a haft. How far its knuckle goes is tried out from nearly straight to upright;
   * each time the middle joint bends until flesh meets the thing, and then the last one. The best of them gives a little in every joint.
   * `like` is the shape that such a thing asks for, `beside` the finger before this one: where there is nothing to touch it goes along with that.
   */
  private *wrapped(n: number, sense: Sense, like: readonly number[], beside?: readonly number[]): Steps<number[]> {
    const c = this.fingers[n], cost = (x: number[], rough: boolean): number => {
      const { q, p } = this.posed(c, x); let sum = ((x[0] - like[0]) / 36) ** 2 + ((x[1] - like[1]) / 32) ** 2 + ((x[2] - x[1] * 0.62) / 24) ** 2;
      if (beside) sum += ((x[0] - beside[0]) / 16) ** 2 + ((x[1] - beside[1]) / 20) ** 2;
      c.links.forEach((l, k) => { const d = this.gap(l, q[k], p[k], sense, rough); sum += off(d, GIVE.finger) * (d + GIVE.finger < 0 ? 1 : [0.02, 0.12, 0.3][k]); }); return sum;
    };
    let best: number[] = [...like], least = cost(best, true);
    for (let knuckle = -8; knuckle <= 82; knuckle += 9) {
      const x = [knuckle, 4, 4], met = (from: number): boolean => { const { q, p } = this.posed(c, x); for (let k = from; k < 3; k++) if (this.gap(c.links[k], q[k], p[k], sense, true) < -GIVE.finger) return true; return false; };
      for (const k of [1, 2]) while (x[k] < HIGH[k] && !met(k)) x[k] = Math.min(HIGH[k], x[k] + 5);
      const now = cost(x, true); if (now < least) { least = now; best = x; } yield;
    }
    const low = best.map((v, k) => Math.max(LOW[k], v - 14)), high = best.map((v, k) => Math.min(HIGH[k], v + 14)); for (const step of [6, 3, 1.5, 0.75, 0.4]) { yield; best = walk(best, low, high, step, step, (x) => cost(x, false)).x; } return best;
  }
  /**
   * Lays the thumb down. Without `lock` it takes the nearest place where it touches. With it, it comes round the haft from the side of the
   * wrist and lies across the front of it, on the ends of the fingers where they are in its way: nearest is no good there, for nearest is
   * between haft and palm. `lock` turns a place at the hand into one at the grip and says how far along it the thumb goes.
   */
  private *thumbOn(sense: Sense | null, fingers: Sense, like: readonly number[], press: number, lock?: { at: (p: THREE.Vector3) => THREE.Vector3; along: number }): Steps<THREE.Quaternion[]> {
    const { links, end } = this.thumb, tip = end.clone().sub(links[2].at), spot = new THREE.Vector3(), cost = (x: number[], rough: boolean): number => {
      const { q, p } = this.thumbed(x); let sum = x.reduce((s, v, i) => s + ((v - like[i]) / [26, 22, 24, 26][i]) ** 2 * (lock ? 0.3 : 1), 0), touch = 9;
      for (let k = 1; k < 3; k++) {
        const f = this.gap(links[k], q[k], p[k], fingers, rough), held = sense ? this.gap(links[k], q[k], p[k], sense, rough) : f, near = lock ? Math.min(f + 0.0005, held) : held; touch = Math.min(touch, held);
        sum += off(near, GIVE.finger) * (near + GIVE.finger < 0 ? 1 : press * (k === 2 ? 1 : 0.35)); if (sense && f < -0.001) sum += ((f + 0.001) * 1000) ** 2 * 5; if (lock && held < -GIVE.finger) sum += ((held + GIVE.finger) * 1000) ** 2 * 6;
      }
      // The ball of the thumb presses the haft into the palm. And a thumb may rest on the fingers, but somewhere it has to lie on the haft as well.
      if (lock && sense) { const d = this.gap(links[0], q[0], p[0], sense, rough); sum += off(d, GIVE.palm) * (d + GIVE.palm < 0 ? 1 : 0.12) + off(Math.max(Math.min(touch, d), -GIVE.finger), GIVE.finger) * 0.14; }
      // Not the end alone: that would come round the front and leave the pad at the side.
      if (lock) for (const [t, share, before] of [[1, 1, 0], [0.4, 1, 8]] as const) {
        const { x: out, y, z } = lock.at(spot.copy(tip).multiplyScalar(t).applyQuaternion(q[2]).add(p[2])), a = Math.atan2(y, out) / DEG;
        sum += (((a - LOCK.round - before) / 9) ** 2 + (before ? 0 : ((z - lock.along) * 200) ** 2)) * share + (Math.max(0, a - LOCK.behind, -a - 90) / 5) ** 2;
      }
      return sum;
    };
    // Round a haft there are more ways to go wrong than right, so the whole room of the joint is looked through once before the walk begins.
    let starts: readonly number[][] = [[...like], [34, -6, 10, 24], [-24, 12, 14, 20], [8, -22, 34, 36], [30, 24, 0, 10]];
    if (lock) {
      // The best few of all of them lie side by side and lead to one place. The best for each swing of the root does not.
      const all: number[][] = []; for (const a of [-36, -18, 0, 18, 36]) { let s: number[] = [], least = Infinity; for (const b of [-36, -16, 4, 24]) for (const c of [0, 24, 48]) for (const d of [4, 32, 58]) { const x = [a, b, c, d], now = cost(x, true); if (now < least) { least = now; s = x; } } all.push(s); yield; }
      starts = all;
    }
    return this.thumbed(yield* least(starts, THUMB.low, THUMB.high, cost)).own;
  }
  /** Lays the pad of the thumb on one place of the thing, from outside, clear of the fingers. */
  private *opposed(sense: Sense, fingers: Sense, { at, out }: { at: THREE.Vector3; out: THREE.Vector3 }): Steps<THREE.Quaternion[]> {
    const { links, end } = this.thumb, last = links[2], face = last.off.clone().normalize(), pad = end.clone().sub(last.at).multiplyScalar(0.55).add(last.off), goal = at.clone().addScaledVector(out, last.thick - GIVE.finger), v = new THREE.Vector3();
    const cost = (x: number[], rough: boolean): number => {
      const { q, p } = this.thumbed(x); let sum = x.reduce((s, a, i) => s + ((a - ASIDE[i]) / [34, 30, 28, 28][i]) ** 2, 0);
      for (let k = 0; k < 3; k++) {
        const held = this.gap(links[k], q[k], p[k], sense, rough); sum += off(held, GIVE.finger) * (held + GIVE.finger < 0 ? 1 : [0, 0.02, 0.25][k]);
        const f = k ? this.gap(links[k], q[k], p[k], fingers, rough) : 0; if (f < -0.001) sum += ((f + 0.001) * 1000) ** 2 * 5;
      }
      // Short thumbs come as near to it as they can. It has to be the pad, though, and not the side with the nail.
      return sum + v.copy(pad).applyQuaternion(q[2]).add(p[2]).distanceToSquared(goal) * 2e4 + (1 + v.copy(face).applyQuaternion(q[2]).dot(out)) * 8;
    };
    const starts: number[][] = [ASIDE]; for (const a of [-36, -18, 0, 18, 36]) { let s = ASIDE, least = Infinity; for (const b of [-36, -16, 4, 24]) for (const c of [0, 24, 48]) for (const d of [4, 32, 58]) { const x = [a, b, c, d], now = cost(x, true); if (now < least) { least = now; s = x; } } starts.push(s); yield; }
    return this.thumbed(yield* least(starts, THUMB.low, THUMB.high, cost)).own;
  }

  private turnsOf(bends: readonly (readonly number[])[], thumb: readonly THREE.Quaternion[], apart?: readonly number[]): Map<number, THREE.Quaternion> {
    const out = new Map<number, THREE.Quaternion>(), way = this.side === "R" ? DEG : -DEG;
    this.fingers.forEach((c, n) => c.links.forEach((l, k) => {
      const turn = new THREE.Quaternion().setFromAxisAngle(c.hinge, (bends[n][k] - c.bent[k]) * DEG);
      // Only the knuckle lets a finger to the side.
      if (apart && !k) turn.premultiply(new THREE.Quaternion().setFromAxisAngle(BACK, apart[n] * way));
      out.set(l.bone, turn);
    }));
    this.thumb.links.forEach((l, k) => out.set(l.bone, thumb[k])); return out;
  }
  /** The hand with nothing in it: at ease, or a fist. */
  *empty(fist: boolean): Steps<Closed> {
    const lean = new THREE.Quaternion(), seat = this.socket.clone();
    if (!fist) {
      const [root, next] = this.thumb.links, below = Math.atan2(root.at.y - next.at.y, next.at.z - root.at.z) / DEG;
      return { lean, seat, turns: this.turnsOf(LOOSE, this.thumbed([Math.min(THUMB.high[0], Math.max(THUMB.low[0], BESIDE - below)), ...HANGS]).own, APART) };
    }
    const bends = [0, 1, 2, 3].map(FIST);
    return { lean, seat, turns: this.turnsOf(bends, yield* this.thumbOn(null, this.bars([0, 1], bends), [20, 10, 20, 30], 1)) };
  }
  /** A thing as the hand at rest feels it while its grip lies at `seat`, turned by `lean`; and how deep the palm is in it. `m` leads from the hand to the grip. */
  private felt(inGrip: Sense, lean: THREE.Quaternion, seat: THREE.Vector3): { m: number[]; sense: Sense; deep: () => number } {
    const m = new THREE.Matrix4().makeRotationFromQuaternion(lean.clone().multiply(SOCKET[this.side]).invert()).elements;
    const sense: Sense = (x, y, z) => { const a = x - seat.x, b = y - seat.y, c = z - seat.z; return inGrip(m[0] * a + m[4] * b + m[8] * c, m[1] * a + m[5] * b + m[9] * c, m[2] * a + m[6] * b + m[10] * c); };
    return { m, sense, deep: () => { let d = 9; for (let i = 0; i < this.palm.length; i += 4) d = Math.min(d, sense(this.palm[i], this.palm[i + 1], this.palm[i + 2])); return d; } };
  }
  /** Out of the palm to its furthest skin. */
  private skin(): number { let low = 0; for (let i = 1; i < this.palm.length; i += 4) low = Math.min(low, this.palm[i]); return low; }
  /** Brings a thing to the palm from outside until this much of the skin gives way. Each step is shorter than the way that is still free, so nothing is stepped over, however thin. */
  private *settle(seat: THREE.Vector3, deep: () => number, give: number): Steps<void> {
    for (let out = 0.045; out > -0.035; yield) { seat.y = this.socket.y - out; const free = deep() + give; if (free < 0.0002) return; out -= Math.max(free * 0.7, 0.0002); }
    seat.y = this.skin() + give;
  }
  /** The hand round a haft: `inGrip` is its shape in the axes of the grip, as `placeIn` lays it there. `stalks`: it is no haft, but goes into a fist like one. */
  *round(inGrip: Sense, stalks = false): Steps<Closed> {
    // A haft lies along the knuckles, aslant across the palm from the root of the index finger to the heel of the hand.
    const lean = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), this.line), seat = this.socket.clone(), { m, sense, deep } = this.felt(inGrip, lean, seat);
    seat.x -= HOLLOW * (this.side === "L" ? 1 : -1);
    // Down out of the palm, until only the skin gives way.
    if (stalks) yield* this.settle(seat, deep, GIVE.stalk);
    else { let near = -0.02, far = 0.045; for (let k = 0; k < 8; k++) { const mid = (near + far) / 2; seat.y = this.socket.y - mid; if (deep() < -GIVE.bed) near = mid; else far = mid; } seat.y = this.socket.y - far; }
    const bends: number[][] = []; for (const n of [0, 1, 2, 3]) { yield; bends.push(yield* this.closed(n, sense)); } yield;
    // On the left the grip counts into the palm, on the right out of it.
    const at = (p: THREE.Vector3): THREE.Vector3 => { const a = p.x - seat.x, b = p.y - seat.y, c = p.z - seat.z; return p.set((m[0] * a + m[4] * b + m[8] * c) * (this.side === "L" ? -1 : 1), m[1] * a + m[5] * b + m[9] * c, m[2] * a + m[6] * b + m[10] * c); };
    const along = at(this.posed(this.fingers[0], bends[0]).p[2]).z + LOCK.before;
    return { lean, seat, turns: this.turnsOf(bends, yield* this.thumbOn(sense, this.bars([0, 1, 2], bends), THUMB.ease, 1, { at, along })) };
  }

  /** Where a thing without a haft lies in this hand, counted from its own knuckles, so that a small hand takes it as a large one does. */
  private under({ past }: Carry): THREE.Vector3 {
    const [index, middle, , little] = this.fingers.map((c) => c.links[0].at); return new THREE.Vector3(middle.x + past * (this.side === "L" ? 1 : -1), this.socket.y, (index.z + little.z) / 2);
  }
  /** What a line from outside meets first on its way to the middle of what the hand holds, and which way the skin of the thing looks there. */
  private pressed(sense: Sense, seat: THREE.Vector3, rise: number, { beside: [along, up], from }: Lay["thumb"]): { at: THREE.Vector3; out: THREE.Vector3 } {
    const s = this.side === "L" ? 1 : -1, way = new THREE.Vector3(from[0] * s, -from[1], from[2]).normalize(), at = new THREE.Vector3();
    // A drawing may have a gap just there. Then nearer to its middle.
    for (const share of [1, 0.5, 0]) {
      at.set(seat.x + along * s * share, seat.y - rise, seat.z + up * share).addScaledVector(way, 0.16);
      for (let left = 0.2; left > 0;) {
        const d = sense(at.x, at.y, at.z);
        if (d < 0.0008) { const e = 0.0015, out = new THREE.Vector3(sense(at.x + e, at.y, at.z) - sense(at.x - e, at.y, at.z), sense(at.x, at.y + e, at.z) - sense(at.x, at.y - e, at.z), sense(at.x, at.y, at.z + e) - sense(at.x, at.y, at.z - e)); return { at, out: out.lengthSq() > 1e-12 ? out.normalize() : way }; }
        const step = Math.max(d * 0.8, 0.001); at.addScaledVector(way, -step); left -= step;
      }
    }
    return { at: at.set(seat.x, seat.y - rise, seat.z), out: way };
  }
  /** The hand under, behind or across a thing without a haft: that comes to rest on the palm, the fingers close from its far side and the thumb from the near one. */
  *carried(inGrip: Sense, carry: Carry, lay: Lay): Steps<Closed> {
    const lean = new THREE.Quaternion(), seat = this.under(carry), { sense, deep } = this.felt(inGrip, lean, seat);
    yield* this.settle(seat, deep, depthOf(carry));
    const bends: number[][] = []; for (const n of [0, 1, 2, 3]) { yield; bends.push(yield* this.wrapped(n, sense, lay.bends, bends[n - 1])); } yield;
    return { lean, seat, turns: this.turnsOf(bends, yield* this.opposed(sense, this.bars([0, 1, 2], bends), this.pressed(sense, seat, carry.rise, lay.thumb))) };
  }
  /** The same at once, before anything has been felt: half closed about where the thing will lie. */
  cradle(carry: Carry, lay: Lay): Closed {
    const seat = this.under(carry); seat.y = this.skin() + depthOf(carry);
    return { lean: new THREE.Quaternion(), seat, turns: this.turnsOf([0, 1, 2, 3].map(() => lay.bends.map((v) => v * 0.8)), this.thumbed(ASIDE).own), carry };
  }
}

/** A thing in the axes of the grip, and what else the arm has to know of it. */
interface Shape { grip: Pick<Closed, "bar" | "wide" | "turn" | "carry">; sense: Sense }
/** How a hand lies on a thing without a haft; null for one that goes into a fist. */
const layOf = (carry: Carry | undefined): Lay | null => (carry && carry.way !== "stems" ? LAYS[carry.way] : null);
function shapeOf(side: Side, key: string, more: number): Shape {
  const item = itemModel(key), carry = carryOf(item), { place: [px, py, pz], spin, zoom } = placeIn({ place: new THREE.Vector3(), spin: new THREE.Quaternion(), zoom: 1, firstPerson: 5 }, item, side), m = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion(...spin).invert()).elements;
  // Only what is within reach of the fingers.
  const mid = [0, 1, 2].map((k) => -(m[k] * px + m[k + 4] * py + m[k + 8] * pz) / zoom), all = solidsOf(item), parts = all.filter((p) => Math.hypot(...mid.map((c, a) => Math.max(0, p.min[a] - c, c - p.max[a]))) < 0.12 / zoom);
  const to = (list: typeof all): Sense => (x, y, z) => {
    const u = (x - px) / zoom, v = (y - py) / zoom, w = (z - pz) / zoom, a = m[0] * u + m[4] * v + m[8] * w, b = m[1] * u + m[5] * v + m[9] * w, c = m[2] * u + m[6] * v + m[10] * w; let d = 9;
    // A part whose box is further off than what was found already cannot be nearer. A guard alone is made of thirty.
    for (const { min, max, d: far } of list) { const e = Math.max(0, min[0] - a, a - max[0]), f = Math.max(0, min[1] - b, b - max[1]), g = Math.max(0, min[2] - c, c - max[2]); if (d > 0 && e * e + f * f + g * g >= d * d) continue; const o = far(a, b, c); if (o < d) d = o; } return d * zoom;
  };
  const close: Shape["grip"] = carry ? { carry } : {}, whole = to(all), thick = -whole(0, 0, 0);
  // The fist is all that has to know of stalks: between those of a sheaf there is air, and further up they part.
  if (carry?.way === "stems") close.bar = { from: -0.06, to: 0.06, thick: carry.stalk ?? 0.024 };
  if (item.grip === "tool" && thick > 0.004) { const ends = [-1, 1].map((way) => { let z = 0; while (z < 1.2 && whole(0, 0, way * (z + 0.02)) < 0) z += 0.02; return way * z; }); close.bar = { from: ends[0], to: ends[1], thick: Math.min(thick, 0.024) }; }
  if (takenBy(key) === "handle") { const q = new THREE.Quaternion(...spin), v = new THREE.Vector3(), ys = all.flatMap((p) => [0, 1, 2, 3, 4, 5, 6, 7].map((n) => v.set((n & 1 ? p.max : p.min)[0], (n & 2 ? p.max : p.min)[1], (n & 4 ? p.max : p.min)[2]).applyQuaternion(q).y * zoom + py)); const ends = [Math.max(...ys), -Math.min(...ys)]; close.wide = { both: Math.max(0, Math.min(...ends)), most: Math.max(...ends) }; }
  const near = to(parts), fist = carry?.way === "stems", stalk = carry?.stalk === undefined ? 0 : Math.max(carry.stalk, LEAST.fist), pad = carry ? Math.max(0, LEAST[fist ? "fist" : "load"] - carry.thin) : 0;
  const sense: Sense = stalk ? (x, y) => Math.hypot(x, y) - stalk : pad ? (x, y, z) => near(x, y, z) - pad : near;
  if (close.wide || item.grip === "arm") {
    close.turn = close.wide ? TURN + more : BRACED;
    const c = Math.cos(close.turn), s = Math.sin(close.turn) * (side === "R" ? 1 : -1);
    return { grip: close, sense: (x, y, z) => sense(c * x - s * y, s * x + c * y, z) };
  }
  return { grip: close, sense };
}

/** `more` counts for a haft alone: whatever else a hand holds has one fit for pictures of every shape. */
const fitOf = (side: Side, key: string, more: number): string => side + " " + (carryOf(itemModel(key))?.fit ?? key) + (more && takenBy(key) === "handle" ? " " + more : "");

function* around(fist: Fist, { grip, sense }: Shape): Steps<Closed> {
  const lay = layOf(grip.carry), result = yield* lay ? fist.carried(kept(sense), grip.carry!, lay) : fist.round(kept(sense), !!grip.carry);
  return Object.assign(result, grip);
}

/**
 * All the ways both hands of one body have closed so far. A new one takes some 12 to 30 milliseconds, more than a picture has. So in a
 * game it is worked out in small steps while the hand comes up with the new thing. A plain round grip keeps the fingers
 * wrapped around a new handle while the individual fit is still being worked out.
 */
export class Grips {
  private static readonly all = new WeakMap<PersonModel, Grips>();
  private readonly known = new Map<string, Closed>();
  private readonly jobs = new Map<string, Steps<Closed>>();
  private readonly active = new Map<Side, { id: string; shape: Shape; first?: Closed }>();
  private hands: Steps<Record<Side, Fist> | null> | null; private fists: Record<Side, Fist> | null = null; private until = Infinity;
  private constructor(model: PersonModel) { this.hands = (function* () { const R = yield* Fist.of(model, "R"), L = R && (yield* Fist.of(model, "L")); return R && L ? { R, L } : null; })(); }
  /** One for each body, for as long as that is there. */
  static of(model: PersonModel): Grips { let g = Grips.all.get(model); if (!g) Grips.all.set(model, (g = new Grips(model))); return g; }
  /** From now on there are this many milliseconds, until somebody says so again. */
  allow(ms: number): void { this.until = performance.now() + ms; }
  empty(side: Side, fist: boolean): Closed | null { return this.ask(`${side} ${fist}`, (f) => f[side].empty(fist)); }
  /** Give the hooked fingers a contact area around the cord and the arrow nock.
   * A cord by itself would disappear inside the palm's allowance for soft tissue. */
  string(): Closed | null {
    return this.ask("R:bowstring", (f) => f.R.round((x, y) => Math.sqrt(x * x + y * y) - 0.0105));
  }

  /** Fit a simple round handle, fourteen millimetres in radius, in the frame's remaining time. */
  ready(side: Side): Closed | null {
    return this.ask(side + "@", (f) => f[side].round((x, y) => Math.sqrt(x * x + y * y) - 0.014));
  }

  /** An interrupted fit can hold a 1 MiB grid. Drop it as soon as this hand moves on. */
  release(side: Side): void {
    const current = this.active.get(side);
    if (!current) return;
    this.jobs.delete(current.id);
    this.active.delete(side);
  }

  /** The fingers take their shape from the handle, grip or object in this hand.
   * `more`: how much further round a haft than usual the hand lies, radians. Hafts are oval, so that is a fit of its own. */
  on(side: Side, key: string, more = 0): Closed | null {
    if (!this.hands && !this.fists) return null;
    const id = fitOf(side, key, more);
    const known = this.known.get(id);
    if (known) { this.release(side); return known; }

    let current = this.active.get(side);
    if (current?.id !== id) {
      this.release(side);
      current = { id, shape: shapeOf(side, key, more) };
      this.active.set(side, current);
    }
    const { shape } = current;
    const full = this.ask(id, (f) => around(f[side], shape));
    if (full) this.active.delete(side);
    return full;
  }

  /** Use only the new item's dimensions. A wide pick must never get the narrower sword's orientation.
   * What the hand is turned about has that turn from the start, bar or no bar: it must not swing round once the fit is there. */
  first(side: Side, key: string, more = 0): Closed | null {
    const current = this.active.get(side);
    if (current?.id !== fitOf(side, key, more) || !(current.shape.grip.bar || current.shape.grip.turn)) return null;
    const ready = this.ready(side);
    if (!ready) return null;
    return current.first ??= { ...ready, ...current.shape.grip };
  }
  /** What has no haft lies in a hand half closed until its fit is there, and never on a fist. It takes no time worth counting, so it does not ask for any. */
  cradle(side: Side, key: string): Closed | null {
    const current = this.active.get(side), carry = current?.shape.grip.carry, lay = layOf(carry);
    if (!this.fists || !current || !carry || !lay || current.id !== fitOf(side, key, 0)) return null;
    return current.first ??= this.fists[side].cradle(carry, lay);
  }

  /** Always null for a body without three links in each finger; its fists close by one number, as those of everybody else. */
  private ask(key: string, make: (fists: Record<Side, Fist>) => Steps<Closed>): Closed | null {
    const known = this.known.get(key); if (known) return known;
    while (this.hands) { if (performance.now() >= this.until) return null; const s = this.hands.next(); if (s.done) { this.hands = null; this.fists = s.value; } }
    if (!this.fists) return null; let job = this.jobs.get(key); if (!job) this.jobs.set(key, (job = make(this.fists)));
    while (performance.now() < this.until) { const s = job.next(); if (s.done) { this.jobs.delete(key); this.known.set(key, s.value); return s.value; } } return null;
  }
}
