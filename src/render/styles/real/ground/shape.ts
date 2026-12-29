/**
 * The shape of the ground: how far a point of a block's side moves, and which way the surface then faces.
 *
 * The game draws "cut blocks" (`form` 0): every cube stays a cube, and what time has taken from its open edges and sides is
 * worked out in `rim-cuts.ts`, at most CUT metres deep and only ever inward. Everything hangs on the place alone and on the
 * eight cells around the nearest lattice corner, so two sides that meet always agree, also across regions: no crack can
 * open. Where something made by hand touches a corner nothing moves.
 *
 * "Grown land" (`form` 1) is an old study of smooth hills that only the local art lab can show. A built game does not
 * contain its shader. There the blocks are full or empty space, blurred a little, and a point moves to where that space is
 * half full, at most GROWN metres. Land that nobody has dug or built on is seen as one body: the world thread has looked at
 * four blocks around every corner and says where it goes (src/world/body.ts), at most WHOLE metres from the true cubes.
 * The records are those of src/world/skin.ts.
 */
import * as TSL from "three/tsl";
import { BODY_BEND, BODY_MOST, BODY_STEPS, countsOf, goesOf, looksOf } from "../../../../world/body";
import { MATTERS } from "../../../../world/matter";
import { RIM_CUT, cutRim, cutRimAt } from "../rim-cuts";
import { If, clamp, dot, float, floor, int, length, max, min, mix, normalize, pow, select, smoothstep, uint, vec3, vec4, type N } from "../tsl";

export const CUT = RIM_CUT, GROWN = 0.3;
/** How much the far nets still show of the way a worn side looks (`sheets.ts` takes 0.82 of it away): they have too few corners for it. The near nets come to the same before they hand over. */
const FAR = 0.18;
/** First and last matter that is bark. */
const BARKS = [MATTERS.indexOf("oak_bark"), MATTERS.indexOf("spruce_bark")] as const;
/** Wood gives way like sand, for the corners cannot tell the two apart. To the light its sides turn round an edge by this share only, so that a trunk keeps an arris like hewn timber. */
const ARRIS = 0.5;
/** What a lump adds to the way of a corner of the one body, and the farthest that a point of it can lie from the true cube. */
const LUMP = 0.07;
/** Steep rock lies in banks: how far the large and the small ones step out, metres. */
const BANK = 0.56, SHELF = 0.26;
export const WHOLE = BODY_MOST + 0.12 + (BANK + SHELF) / 2;
/** Land that slopes into still water ends this far under the top of its block: a finger above the water. */
export const SHORE = 0.1;
/** What laps out over the water may end so much deeper still. */
export const DIP = 0.1;
/** How far a point walks at most in search of the surface, as a share of the blur. */
const REACH = 0.83;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const t = TSL as any;
export const bits = (w: N, from: number, mask: number): N => (from ? w.shiftRight(uint(from)) : w).bitAnd(uint(mask));

/** Smooth random hills in space, 0 to 1, and their slope: xyz slope, w height. */
export const hills: N = t.Fn(([p]: [N]) => {
  const i = floor(p).toVar(), f = p.sub(i).toVar(), cell = t.uvec3(t.ivec3(i)).toVar();
  const u = f.mul(f).mul(f).mul(f.mul(f.mul(6).sub(15)).add(10)).toVar(), du = f.mul(f).mul(30).mul(f.mul(f.sub(2)).add(1)).toVar();
  const at = (x: number, y: number, z: number): N => {
    const n = cell.x.add(uint(x)).mul(uint(374761393)).add(cell.y.add(uint(y)).mul(uint(668265263))).add(cell.z.add(uint(z)).mul(uint(1274126177))).toVar();
    n.assign(n.bitXor(n.shiftRight(uint(13))).mul(uint(1274126177)));
    return float(n.bitXor(n.shiftRight(uint(16))).bitAnd(uint(0xffffff))).div(16777215).toVar();
  };
  const a = at(0, 0, 0), b = at(1, 0, 0), c = at(0, 1, 0), d = at(1, 1, 0), e = at(0, 0, 1), g = at(1, 0, 1), h = at(0, 1, 1), k = at(1, 1, 1);
  const k1 = b.sub(a), k2 = c.sub(a), k3 = e.sub(a), k4 = a.sub(b).sub(c).add(d), k5 = a.sub(c).sub(e).add(h), k6 = a.sub(b).sub(e).add(g), k7 = b.add(c).add(e).add(k).sub(a).sub(d).sub(g).sub(h);
  const v = a.add(k1.mul(u.x)).add(k2.mul(u.y)).add(k3.mul(u.z)).add(k4.mul(u.x).mul(u.y)).add(k5.mul(u.y).mul(u.z)).add(k6.mul(u.z).mul(u.x)).add(k7.mul(u.x).mul(u.y).mul(u.z));
  return vec4(du.mul(vec3(k1.add(k4.mul(u.y)).add(k6.mul(u.z)).add(k7.mul(u.y).mul(u.z)), k2.add(k5.mul(u.z)).add(k4.mul(u.x)).add(k7.mul(u.z).mul(u.x)), k3.add(k6.mul(u.x)).add(k5.mul(u.y)).add(k7.mul(u.x).mul(u.y)))), v);
}).setLayout({ name: "groundHills", type: "vec4", inputs: [{ name: "p", type: "vec3" }] });

/** An open side as the graphics card holds it, taken apart. All vertex-stage values. */
export interface Side {
  /** Low corner of the block, counted from the mesh. */
  cell: N; face: N; plus: N; axis: N; normal: N; tangent: N; bitangent: N;
  full: N; soft: N; split: N;
  /** 1 on the sides of a trunk. */
  bark: N;
}
export function sideOf(a: N, b: N): Side {
  const w = a.x, face = int(bits(w, 18, 7)).toVar(), axis = face.shiftRight(int(1)).toVar(), plus = face.bitAnd(int(1)).equal(int(0)).toVar();
  const cell = vec3(float(bits(w, 0, 31)).add(float(bits(w, 23, 15)).sub(8).mul(32)), float(bits(w, 10, 255)), float(bits(w, 5, 31)).add(float(bits(w, 27, 15)).sub(8).mul(32))).toVar();
  const normal = vec3(float(axis.equal(int(0))), float(axis.equal(int(1))), float(axis.equal(int(2)))).mul(select(plus, float(1), float(-1))).toVar();
  return {
    cell, face, plus, axis, normal, tangent: select(axis.equal(int(0)), vec3(0, 0, 1), vec3(1, 0, 0)).toVar(), bitangent: select(axis.equal(int(1)), vec3(0, 0, 1), vec3(0, 1, 0)).toVar(),
    full: b.x, soft: b.y, split: b.w,
    bark: float(bits(a.y, 18, 31).greaterThanEqual(uint(BARKS[0])).and(bits(a.y, 18, 31).lessThanEqual(uint(BARKS[1])))).toVar(),
  };
}
/** Point of the plain side for (s, t) in 0..1, inside its block. */
export const onSide = (o: Side, s: N, r: N): N => max(o.normal, vec3(0)).add(o.tangent.mul(s)).add(o.bitangent.mul(r));

export interface Shaped {
  /** World place, the way out of the surface as it is lit, and how the ground bends here: below 0 worn away, above 0 at the foot of a wall. The last two show less of a worn edge where the net gets coarse. */
  place: N; out: N; bend: N;
  /** The way out of the surface itself, the same from near and far, for what grows on it. */
  looks: N;
  /** How much the ground is one body here, 0 to 1. */
  whole: N;
}
/** The four corner words of a side taken apart: where the corner goes, which way it looks, how much of that counts. */
export interface Corners { goes: N[]; out: N[]; counts: N[] }
export function cornersOf(c: N): Corners {
  const words = [c.x, c.y, c.z, c.w].map((w) => w.toVar());
  return {
    goes: words.map((w) => { const n = vec3(float(bits(w, 0, 31)), float(bits(w, 5, 31)), float(bits(w, 10, 31))).sub(16).toVar(); return n.sign().mul(pow(min(n.abs().div(BODY_STEPS), vec3(1)), vec3(BODY_BEND))).mul(BODY_MOST).toVar(); }), counts: words.map((w) => float(bits(w, 29, 7)).div(7).toVar()),
    out: words.map((w) => {
      const a = float(bits(w, 15, 127)).div(63).sub(1).toVar(), b = float(bits(w, 22, 127)).div(63).sub(1).toVar(), y = float(1).sub(a.abs()).sub(b.abs()).toVar(), under = max(y.negate(), 0).toVar();
      return normalize(vec3(a.sub(select(a.greaterThanEqual(0), under, under.negate())), y, b.sub(select(b.greaterThanEqual(0), under, under.negate())))).toVar();
    }),
  };
}

/**
 * Moves a point of a side. `inside`: the point within its block, `at`: the same in the world, `s` and `r` its share along
 * the side. `form`: 0 cut blocks, 1 grown land, nothing between. `away`: metres from the eye. `lumps`: over which of them
 * the small things leave that the coarse nets cannot show, null for those nets themselves. The place never hangs on it.
 */
export function shapeSide(o: Side, body: Corners, inside: N, at: N, s: N, r: N, form: N, away: N, lumps: N | null): Shaped {
  const { axis, plus } = o, first = select(plus, uint(1), uint(0)).toVar();
  const cornerAt = (u: number, v: number): N => {
    const x = select(axis.equal(int(0)), first, uint(u)), y = select(axis.equal(int(1)), first, uint(v)), z = select(axis.equal(int(0)), uint(u), select(axis.equal(int(1)), uint(v), first));
    return x.add(y.mul(uint(2))).add(z.mul(uint(4))).toVar();
  };
  const corners = [cornerAt(0, 0), cornerAt(1, 0), cornerAt(1, 1), cornerAt(0, 1)], spread = (a: N[]): N => mix(mix(a[0], a[1], s), mix(a[3], a[2], s), r).toVar();
  const nibble = corners.map((c) => o.soft.shiftRight(c.mul(uint(4))).bitAnd(uint(15)).toVar());
  const breaks = corners.map((c) => o.split.shiftRight(c.mul(uint(2)).add(uint(10))).bitAnd(uint(3)).toVar());
  const soft = spread(nibble.map((n) => float(n.bitAnd(uint(7))).div(7))), wet = spread(nibble.map((n) => float(n.shiftRight(uint(3))))), split = spread(breaks.map((k) => float(k).div(3)));

  const blocks = (): Shaped => {
    const beds = spread(breaks.map((k) => float(k.equal(uint(2))))), worn = cutRim({ cell: floor(at.sub(inside).add(0.5)), inside, normal: o.normal, full: o.full, soft, split, beds, wet });
    const looks = normalize(mix(o.normal, worn.out, o.bark.mul(ARRIS - 1).add(1))).toVar();
    // Chips catch the light until the rows of the net begin to slide together. Their bare and paler rim goes with them, or it would grow as wide as the last two rows lie apart.
    const keeps = lumps ? smoothstep(lumps.y, mix(lumps.x, lumps.y, 0.45), away).mul(1 - FAR).add(FAR).toVar() : float(FAR);
    return { place: at.add(worn.move).toVar(), out: lumps ? normalize(mix(o.normal, looks, keeps)).toVar() : looks, bend: worn.bend.max(0).add(worn.bend.min(0).mul(keeps)).toVar(), looks, whole: float(0) };
  };
  if (!import.meta.env.DEV) return blocks();
  const place = at.toVar(), out = o.normal.toVar(), bend = float(0).toVar(), looks = o.normal.toVar(), whole = float(0).toVar(), take = (x: Shaped): void => { place.assign(x.place); out.assign(x.out); bend.assign(x.bend); looks.assign(x.looks); whole.assign(x.whole); };
  If(form.greaterThan(0.5), () => take(hillside(o, body, inside, at, s, r, away, lumps, soft, wet, split, spread))).Else(() => take(blocks()));
  return { place, out, bend, looks, whole };
}

/** The study of smooth hills, for the local art lab only. */
function hillside(o: Side, body: Corners, inside: N, at: N, s: N, r: N, away: N, lumps: N | null, soft: N, wet: N, split: N, spread: (a: N[]) => N): Shaped {
  // Soft banks roll steadily. The width is the support of the density filter, not the displacement.
  const slow = hills(at.mul(0.83)).toVar(), v = slow.w;
  const w = clamp(soft.mul(mix(smoothstep(0.32, 0.66, v).mul(0.27).add(0.23), smoothstep(0.35, 0.65, v).mul(0.2).add(0.28), split)), 0.004, 0.5).toVar();

  const full = (i: N): N => float(o.full.shiftRight(uint(i)).bitAnd(uint(1)));
  /** How full the blurred space is at a point of the block (w), and which way it fills (xyz). */
  const field = (p: N): N => {
    const high = vec3(p.greaterThan(vec3(0.5))).toVar(), side = high.mul(2).sub(1).toVar(), gap = mix(p, p.oneMinus(), high).toVar(), f = clamp(w.sub(gap).div(w.mul(2)), 0, 1).toVar();
    const step = t.ivec3(side).mul(t.ivec3(1, 3, 9)).toVar(), c = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => full(int(13).add(i & 1 ? step.x : int(0)).add(i & 2 ? step.y : int(0)).add(i & 4 ? step.z : int(0))).toVar());
    const x00 = mix(c[0], c[1], f.x), x10 = mix(c[2], c[3], f.x), x01 = mix(c[4], c[5], f.x), x11 = mix(c[6], c[7], f.x);
    const gx = mix(mix(c[1].sub(c[0]), c[3].sub(c[2]), f.y), mix(c[5].sub(c[4]), c[7].sub(c[6]), f.y), f.z), gy = mix(x10.sub(x00), x11.sub(x01), f.z), gz = mix(x01, x11, f.y).sub(mix(x00, x10, f.y));
    const active = vec3(f.greaterThan(vec3(0))).mul(vec3(f.lessThan(vec3(1))));
    return vec4(vec3(gx, gy, gz).mul(side).mul(active), mix(mix(x00, x10, f.y), mix(x01, x11, f.y), f.z));
  };
  const walk = (g: N): N => g.xyz.mul(g.w.sub(0.5)).mul(w.mul(-2)).div(max(dot(g.xyz, g.xyz), 0.12));
  // Half a block further another corner would be asked, and right at the rim of the blur rounding would say which way is
  // up, by one side otherwise than by the other. So the walk stays inside of both.
  const room = w.mul(REACH).toVar(), g0 = field(inside).toVar(), p1 = inside.add(clamp(walk(g0), room.negate(), room)).toVar(), g1 = field(p1).toVar(), p2 = inside.add(clamp(p1.add(walk(g1)).sub(inside), room.negate(), room)).toVar(), g2 = field(p2).toVar();
  // A corner may have walked right onto the flat of the block, where nothing slopes any more. Then the slope it came from
  // counts, which all sides that meet there share. With the way of its own side each, they would part and leave a hole.
  const slope = select(length(g2.xyz).greaterThan(0.05), g2.xyz, select(length(g1.xyz).greaterThan(0.05), g1.xyz, g0.xyz)).toVar();
  const sure = length(slope).greaterThan(0.05).toVar(), out = select(sure, normalize(slope.negate()), o.normal).toVar(), off = g0.w.sub(0.5).toVar();

  // Lumps of earth, ledges of rock. What is walked on stays nearly level.
  const level = smoothstep(0.55, 0.95, out.y.abs()).toVar(), beds = hills(at.mul(vec3(0.7, 3.1, 0.7)).add(vec3(3.7, slow.w.mul(1.6), 9.1))).toVar();
  const wide = mix(slow, beds.mul(vec4(0.7, 3.1, 0.7, 1)), split).toVar();
  // Where two blocks touch along one edge only, nothing says which way is out, and every side would lump its own way.
  const lumpy = soft.mul(float(sure)).toVar(), big = lumpy.mul(mix(float(0.12), float(0.17), split)).mul(mix(float(1), float(0.22), level)).toVar();
  const lump = wide.w.sub(0.5).mul(big).toVar(), bump = wide.xyz.mul(big).toVar();
  if (lumps) {
    const near = smoothstep(lumps.y, lumps.x, away).toVar(), quick = hills(at.mul(3.3).add(17.3)).toVar(), small = lumpy.mul(mix(float(0.026), float(0.05), split)).mul(mix(float(1), float(0.4), level)).mul(near).toVar();
    lump.addAssign(quick.w.sub(0.5).mul(small)); bump.addAssign(quick.xyz.mul(small.mul(3.3)));
  }
  const most = float(GROWN), d = p2.sub(inside).add(out.mul(lump)).toVar();
  d.assign(clamp(d, -GROWN, GROWN).mul(clamp(soft.mul(12), 0, 1)));
  const turned = normalize(out.sub(bump.sub(out.mul(dot(out, bump))))).toVar();

  const inward = d.xz.dot(out.xz).lessThan(0).and(out.y.abs().lessThan(0.98)), hold = select(inward, wet.oneMinus(), float(1));
  // Water is drawn square by square, so a bank that ended at its own square would have a ruled waterline. It laps out over the
  // water in slow uneven tongues, and only what lies out there may dip under the surface.
  const lap = float(0).toVar(); If(wet.greaterThan(0), () => { lap.assign(hills(at.mul(1.9).add(5.3)).w); });
  const edge = clamp(off.mul(-4), 0, 1).toVar(), aside = length(out.xz).toVar(), bank = wet.mul(max(edge, out.y.abs().oneMinus())).mul(smoothstep(0.1, 0.4, aside)).mul(clamp(soft.mul(12), 0, 1)).toVar();
  const beyond = out.xz.div(max(aside, 1e-3)).mul(bank).mul(most).mul(smoothstep(0.25, 0.75, v.add(lap).mul(0.5)).mul(0.58).add(0.42)).add(d.xz.mul(hold)).toVar(); beyond.mulAssign(min(float(1), most.div(max(length(beyond), 1e-3))));
  d.assign(vec3(beyond.x, mix(d.y, max(d.y, pow(edge, 6).mul(-DIP).sub(SHORE)), wet), beyond.y));

  // ---- the same place on the one body of the land. Along an edge only its two corners count, so sides meet there.
  const whole = spread(body.counts), part = [s.oneMinus().mul(r.oneMinus()), s.mul(r.oneMinus()), s.mul(r), s.oneMinus().mul(r)].map((w) => w.toVar());
  const all = (f: (i: number) => N): N => part.map((w, i) => f(i).mul(w)).reduce((a, b) => a.add(b)).toVar();
  const ends = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v], i) => onSide(o, float(u), float(v)).add(body.goes[i]).toVar());
  const plain = all((i) => ends[i]), round = all((i) => plain.sub(body.out[i].mul(dot(plain.sub(ends[i]), body.out[i]).mul(body.counts[i])))), way = normalize(all((i) => body.out[i]).add(vec3(0, 1e-4, 0))).toVar();
  const flat = smoothstep(0.6, 0.97, way.y.abs()).toVar(), calm = smoothstep(30, 10, away).toVar();
  // Ledges run level through rock, soil only heaves a little.
  const rise = mix(slow, beds.mul(vec4(0.7, 3.1, 0.7, 1)), split.mul(calm)).toVar(), grown2 = mix(float(LUMP), mix(float(0.1), float(0.2), calm), split).mul(mix(float(1), float(0.45), flat)).toVar();
  const lump2 = rise.w.sub(0.5).mul(grown2).toVar(), bump2 = rise.xyz.mul(grown2).mul(0.83).toVar();
  // Steep rock breaks along its beds. It stands out in banks of a man's height and shelves of a hand's length, each uneven along its run, and what lies under one is in its shade.
  const steep = split.mul(flat.oneMinus()).toVar(), banks = hills(at.mul(vec3(0.27, 0.62, 0.27)).add(vec3(7.3, 1.7, 2.9))).toVar(), shelves = hills(at.mul(vec3(0.55, 1.45, 0.55)).add(vec3(1.9, banks.w.mul(2.3), 6.1))).toVar();
  const stepped = (h: N, most: N): { by: N; up: N } => { const k = clamp(h.w.sub(0.36).div(0.28), 0, 1).toVar(); return { by: k.mul(k).mul(k.mul(-2).add(3)).sub(0.5).mul(most).toVar(), up: k.mul(k.oneMinus()).mul(6 / 0.28).mul(most) }; };
  // Coarse nets and their shadows would not agree on such steps. So the shape itself gives way first, and only the light on it remembers.
  const holds = smoothstep(38, 15, away), one = stepped(banks, steep.mul(BANK)), two = stepped(shelves, steep.mul(SHELF).mul(calm)), under = one.by.add(two.by).toVar();
  lump2.addAssign(one.by.mul(holds).add(two.by)); bump2.addAssign(banks.xyz.mul(vec3(0.27, 0.62, 0.27)).mul(one.up)); bump2.addAssign(shelves.xyz.mul(vec3(0.55, 1.45, 0.55)).mul(two.up));
  if (lumps) {
    const near = smoothstep(lumps.y, lumps.x, away).toVar(), quick = hills(at.mul(3.3).add(17.3)).toVar(), small = mix(float(0.022), float(0.06), split).mul(mix(float(1), float(0.45), flat)).mul(near).toVar();
    lump2.addAssign(quick.w.sub(0.5).mul(small)); bump2.addAssign(quick.xyz.mul(small.mul(3.3)));
  }
  const place = mix(at.add(d), at.sub(inside).add(mix(plain, round, mix(float(0.92), float(0.72), split))).add(way.mul(lump2)), whole).toVar(), facing = normalize(mix(turned, way.sub(bump2.sub(way.mul(dot(way, bump2)))), whole)).toVar();
  return { place, out: facing, bend: clamp(off.mul(4), -1, 1).mul(whole.oneMinus()).add(clamp(under.mul(-2.6), -0.8, 1).mul(whole)).toVar(), looks: facing, whole };
}

// ---------------------------------------------------------------------------------------------------------------------
// The same in plain numbers, for tests and for things the main thread sets on the ground.

const lerp = (a: number, b: number, k: number): number => a + (b - a) * k, hold1 = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));
const ease = (a: number, b: number, x: number): number => { const k = hold1((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
type V3 = [number, number, number];

export function hillsAt(x: number, y: number, z: number): [number, number, number, number] {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), f = [x - i, y - j, z - k], u = f.map((q) => q * q * q * (q * (q * 6 - 15) + 10)), du = f.map((q) => 30 * q * q * (q * (q - 2) + 1));
  const at = (a: number, b: number, c: number): number => {
    let n = (Math.imul(i + a, 374761393) + Math.imul(j + b, 668265263) + Math.imul(k + c, 1274126177)) >>> 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177) >>> 0;
    return ((n ^ (n >>> 16)) & 0xffffff) / 16777215;
  };
  const a = at(0, 0, 0), b = at(1, 0, 0), c = at(0, 1, 0), d = at(1, 1, 0), e = at(0, 0, 1), g = at(1, 0, 1), h = at(0, 1, 1), m = at(1, 1, 1);
  const k1 = b - a, k2 = c - a, k3 = e - a, k4 = a - b - c + d, k5 = a - c - e + h, k6 = a - b - e + g, k7 = -a + b + c - d + e - g - h + m, [p, q, r] = u;
  return [du[0] * (k1 + k4 * q + k6 * r + k7 * q * r), du[1] * (k2 + k5 * r + k4 * p + k7 * r * p), du[2] * (k3 + k6 * p + k5 * q + k7 * p * q), a + k1 * p + k2 * q + k3 * r + k4 * p * q + k5 * q * r + k6 * r * p + k7 * p * q * r];
}

/** `shapeSide` for one record (twelve words from `at`), at (s, r) of the side. `x`, `z`: corner of the region. Of cut blocks `out` and `bend` are what they are close to the eye. */
export function shapeAt(skin: Uint32Array, at: number, x: number, z: number, s: number, r: number, form: number, away = 0): { place: V3; out: V3; bend: number; whole: number } {
  const w0 = skin[at], fullBits = skin[at + 4], softBits = skin[at + 5], splitBits = skin[at + 7], face = (w0 >>> 18) & 7, axis = face >> 1, plus = !(face & 1), sign = plus ? 1 : -1;
  const n: V3 = [axis === 0 ? sign : 0, axis === 1 ? sign : 0, axis === 2 ? sign : 0], T: V3 = axis === 0 ? [0, 0, 1] : [1, 0, 0], B: V3 = axis === 1 ? [0, 0, 1] : [0, 1, 0];
  const cell: V3 = [x + (w0 & 31) + (((w0 >>> 23) & 15) - 8) * 32, (w0 >>> 10) & 255, z + ((w0 >>> 5) & 31) + ((w0 >>> 27) & 15) * 32 - 256], inside = [0, 1, 2].map((i) => Math.max(n[i], 0) + T[i] * s + B[i] * r) as V3, p = inside.map((q, i) => q + cell[i]) as V3;
  const one = plus ? 1 : 0, corner = (u: number, v: number): number => (axis === 0 ? one : u) + (axis === 1 ? one : v) * 2 + (axis === 0 ? u : axis === 1 ? v : one) * 4;
  const cs = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)], spread = (f: (c: number) => number): number => lerp(lerp(f(cs[0]), f(cs[1]), s), lerp(f(cs[3]), f(cs[2]), s), r);
  const breaks = (c: number): number => (splitBits >>> (10 + c * 2)) & 3, soft = spread((c) => ((softBits >>> (c * 4)) & 7) / 7), wet = spread((c) => (softBits >>> (c * 4 + 3)) & 1), split = spread((c) => breaks(c) / 3);
  if (form === 0) {
    const { move, out, bend } = cutRimAt({ cell, inside, axis, sign, full: fullBits, soft, split, beds: spread((c) => +(breaks(c) === 2)), wet });
    const matter = (skin[at + 1] >>> 18) & 31, turns = matter >= BARKS[0] && matter <= BARKS[1] ? ARRIS : 1, looks = out.map((a, i) => lerp(n[i], a, turns)), far = Math.hypot(...looks);
    return { place: p.map((a, i) => a + move[i]) as V3, out: looks.map((a) => a / far) as V3, bend, whole: 0 };
  }
  const slow = hillsAt(p[0] * 0.83, p[1] * 0.83, p[2] * 0.83), v = slow[3];
  const w = hold1(soft * lerp(ease(0.32, 0.66, v) * 0.27 + 0.23, ease(0.35, 0.65, v) * 0.2 + 0.28, split), 0.004, 0.5);
  const field = (q: V3): { g: V3; f: number } => {
    const side = q.map((a) => (a > 0.5 ? 1 : -1)), f = q.map((a) => hold1((w - (a > 0.5 ? 1 - a : a)) / (2 * w), 0, 1)), full = (i: number, j: number, k: number): number => (fullBits >>> (13 + i * side[0] + j * side[1] * 3 + k * side[2] * 9)) & 1;
    const c = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => full(i & 1, (i >> 1) & 1, i >> 2)), on = f.map((a) => (a > 0 && a < 1 ? 1 : 0));
    const x00 = lerp(c[0], c[1], f[0]), x10 = lerp(c[2], c[3], f[0]), x01 = lerp(c[4], c[5], f[0]), x11 = lerp(c[6], c[7], f[0]);
    return { g: [lerp(lerp(c[1] - c[0], c[3] - c[2], f[1]), lerp(c[5] - c[4], c[7] - c[6], f[1]), f[2]) * side[0] * on[0], lerp(x10 - x00, x11 - x01, f[2]) * side[1] * on[1], (lerp(x01, x11, f[1]) - lerp(x00, x10, f[1])) * side[2] * on[2]], f: lerp(lerp(x00, x10, f[1]), lerp(x01, x11, f[1]), f[2]) };
  };
  const len = (a: V3): number => Math.hypot(...a), walk = (q: V3, g: { g: V3; f: number }): V3 => { const k = ((g.f - 0.5) * -2 * w) / Math.max(g.g[0] ** 2 + g.g[1] ** 2 + g.g[2] ** 2, 0.12); return q.map((a, i) => a + g.g[i] * k) as V3; };
  const g0 = field(inside), room = w * REACH, near = (q: V3): V3 => q.map((a, i) => inside[i] + hold1(a - inside[i], -room, room)) as V3, p1 = near(walk(inside, g0)), g1 = field(p1), p2 = near(walk(p1, g1)), g2 = field(p2), slope = len(g2.g) > 0.05 ? g2.g : len(g1.g) > 0.05 ? g1.g : g0.g, l = len(slope), lumpy = l > 0.05 ? soft : 0, out = (l > 0.05 ? slope.map((a) => -a / l) : n) as V3;
  const level = ease(0.55, 0.95, Math.abs(out[1])), beds = hillsAt(p[0] * 0.7 + 3.7, p[1] * 3.1 + v * 1.6, p[2] * 0.7 + 9.1), wide = [lerp(slow[0], beds[0] * 0.7, split), lerp(slow[1], beds[1] * 3.1, split), lerp(slow[2], beds[2] * 0.7, split), lerp(v, beds[3], split)];
  const big = lumpy * lerp(0.12, 0.17, split) * lerp(1, 0.22, level), quick = hillsAt(p[0] * 3.3 + 17.3, p[1] * 3.3 + 17.3, p[2] * 3.3 + 17.3), small = lumpy * lerp(0.026, 0.05, split) * lerp(1, 0.4, level) * (1 - ease(9, 26, away));
  const lump = (wide[3] - 0.5) * big + (quick[3] - 0.5) * small, bump = [0, 1, 2].map((i) => wide[i] * big + quick[i] * small * 3.3), most = GROWN, pinned = hold1(soft * 12, 0, 1), d = p2.map((a, i) => hold1(a - inside[i] + out[i] * lump, -most, most) * pinned) as V3;
  const keep = d[0] * out[0] + d[2] * out[2] < 0 && Math.abs(out[1]) < 0.98 ? 1 - wet : 1;
  const edge = hold1((g0.f - 0.5) * -4, 0, 1), aside = Math.hypot(out[0], out[2]), bank = wet * Math.max(edge, 1 - Math.abs(out[1])) * ease(0.1, 0.4, aside) * pinned, lap = wet > 0 ? hillsAt(p[0] * 1.9 + 5.3, p[1] * 1.9 + 5.3, p[2] * 1.9 + 5.3)[3] : 0;
  const push = (bank * most * (ease(0.25, 0.75, (v + lap) * 0.5) * 0.58 + 0.42)) / Math.max(aside, 1e-3), bx = d[0] * keep + out[0] * push, bz = d[2] * keep + out[2] * push, short = Math.min(1, most / Math.max(Math.hypot(bx, bz), 1e-3));
  d[0] = bx * short; d[2] = bz * short; d[1] = lerp(d[1], Math.max(d[1], -SHORE - DIP * edge ** 6), wet);
  const along = out[0] * bump[0] + out[1] * bump[1] + out[2] * bump[2], turned = out.map((a, i) => a - (bump[i] - a * along)) as V3, tl = len(turned);
  // The one body of the land.
  const words = [8, 9, 10, 11].map((k) => skin[at + k]), part = [(1 - s) * (1 - r), s * (1 - r), s * r, (1 - s) * r], whole = words.reduce((a, q, i) => a + countsOf(q) * part[i], 0), ways = words.map(looksOf), goes = words.map(goesOf), all = (f: (i: number, k: number) => number): V3 => [0, 1, 2].map((k) => part.reduce((a, q, i) => a + q * f(i, k), 0)) as V3;
  const ends = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, q], i) => [0, 1, 2].map((k) => Math.max(n[k], 0) + T[k] * u + B[k] * q + goes[i][k])), plain = all((i, k) => ends[i][k]);
  const drops = ways.map((q, i) => (q[0] * (plain[0] - ends[i][0]) + q[1] * (plain[1] - ends[i][1]) + q[2] * (plain[2] - ends[i][2])) * countsOf(words[i])), round = all((i, k) => plain[k] - ways[i][k] * drops[i]), sum = all((i, k) => ways[i][k]), wl = Math.hypot(sum[0], sum[1] + 1e-4, sum[2]), way = [sum[0] / wl, (sum[1] + 1e-4) / wl, sum[2] / wl] as V3;
  const flat = ease(0.6, 0.97, Math.abs(way[1])), calm = 1 - ease(10, 30, away), kc = split * calm, rise = [lerp(slow[0], beds[0] * 0.7, kc), lerp(slow[1], beds[1] * 3.1, kc), lerp(slow[2], beds[2] * 0.7, kc), lerp(v, beds[3], kc)], heave = lerp(LUMP, lerp(0.1, 0.2, calm), split) * lerp(1, 0.45, flat), small2 = lerp(0.022, 0.06, split) * lerp(1, 0.45, flat) * (1 - ease(9, 26, away));
  const steep = split * (1 - flat), banks = hillsAt(p[0] * 0.27 + 7.3, p[1] * 0.62 + 1.7, p[2] * 0.27 + 2.9), shelves = hillsAt(p[0] * 0.55 + 1.9, p[1] * 1.45 + banks[3] * 2.3, p[2] * 0.55 + 6.1);
  const stepped = (h: number, most: number): [number, number] => { const k = hold1((h - 0.36) / 0.28, 0, 1); return [(k * k * (3 - 2 * k) - 0.5) * most, ((k * (1 - k) * 6) / 0.28) * most]; };
  const [by1, up1] = stepped(banks[3], steep * BANK), [by2, up2] = stepped(shelves[3], steep * SHELF * calm), under = by1 + by2;
  const lump2 = (rise[3] - 0.5) * heave + (quick[3] - 0.5) * small2 + by1 * (1 - ease(15, 38, away)) + by2, bump2 = [0, 1, 2].map((i) => rise[i] * heave * 0.83 + quick[i] * small2 * 3.3 + banks[i] * (i === 1 ? 0.62 : 0.27) * up1 + shelves[i] * (i === 1 ? 1.45 : 0.55) * up2), dot2 = way[0] * bump2[0] + way[1] * bump2[1] + way[2] * bump2[2];
  const facing = [0, 1, 2].map((i) => lerp(turned[i] / tl, way[i] - (bump2[i] - way[i] * dot2), whole)) as V3, fl = len(facing);
  return { place: p.map((a, i) => lerp(a + d[i], cell[i] + lerp(plain[i], round[i], lerp(0.92, 0.72, split)) + way[i] * lump2, whole)) as V3, out: facing.map((a) => a / fl) as V3, bend: hold1((g0.f - 0.5) * 4, -1, 1) * (1 - whole) + hold1(under * -2.6, -0.8, 1) * whole, whole };
}
