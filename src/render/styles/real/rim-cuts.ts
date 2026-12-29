/**
 * What time has taken from the open edges and sides of a block: chips, broken corners, dents, beds of sediment.
 *
 * Everything here only takes away. A point of a side is told by how deep it lies under the three planes of its block that
 * are nearest (`u`, zero or more), and every cut makes those numbers larger, never smaller. So no point can leave its
 * block, whatever stands around it, and a block never swells, fills a corner or pokes through its neighbour.
 *
 * An edge that stands free is cut by flat planes, each leaning its own way and running out along the edge, as stone breaks.
 * What is left of the edge is worn round, by a hair on rock and by a hand on sand. Walls get shallow bowls that meet in
 * creases, and sandstone steps back bed by bed. Tops and ceilings stay level between their edges: under a low sun a hollow
 * of a centimetre shifts a shadow by the length of a hand, and the coarser nets of the shadow maps cannot follow that.
 *
 * No crack can open, because a point that several sides share is moved by nothing but what all of them know: its place in
 * the world, the eight cells around the nearest corner, and the wear of that corner. Where a side ends at something that
 * goes on, a cut has run out before it gets there. Places are counted in whole blocks and a share of one, never as one
 * large number, so a cut is as fine a million blocks from the start as it is there. (Whoever adds it to a place in the
 * world has to keep that place fine enough.)
 *
 * Nothing hangs on the distance from the eye: a coarse net has fewer points of the very same shape, so an edge does not
 * grow or shrink as one walks up to it.
 *
 * Cuts follow each other, each taking a piece from what the one before has left. Where three edges meet in the open, a
 * later one can undercut an earlier by some millimetres, as in a real broken corner. The surface stays closed there.
 *
 * `cutRim` is for the vertex stage, `cutRimAt` is the same sum in plain numbers, for feet and for tests.
 */
import * as TSL from "three/tsl";
import { If, clamp, dot, float, floor, fract, int, ivec3, length, max, min, mix, normalize, select, smoothstep, uint, vec2, vec3, vec4, type N } from "./tsl";

/** Metres that a point can move along one axis at most. */
export const RIM_CUT = 0.145;
/** Pieces along an edge and bowls along a side, to a block. */
const PER = 2;
/** Beds of sediment to a block. */
const BEDS = 2;
/** Metres over which a cut runs out before a neighbour that goes on, and over which a side comes back to its plane at the foot of a wall. */
const RUN = 0.3, FOOT = 0.16;
/** So much of a cut is left at the very end of an edge where the corner stands free. Three edges meet there, and as deep as elsewhere their cuts would fold over each other. */
const FREE = 0.6;
/**
 * What the matters do, in the order of `split`: sand and bark slump, soil crumbles, sandstone lies in beds, rock breaks. All in metres: how deep a piece breaks
 * out of an edge and a corner, the least and the largest rounding of an edge, how deep a bowl in a side is.
 */
const MATTER = {
  chip: [0, 0.1, 0.1, 0.155], corner: [0.05, 0.13, 0.12, 0.2], least: [0.09, 0.04, 0.02, 0.008], round: [0.17, 0.15, 0.08, 0.034], bowl: [0.012, 0.022, 0.014, 0.034],
} as const;
/** How far a soft bed steps back at most, metres. */
const BED = 0.095;
/**
 * How far from the middle of a block, both ways, the outer row of points lies that every net of four cells and more has (`ground/sheets.ts`). A chip is deepest there or in
 * the middle: the nets that cast shadows have no other rows but the ends of a block, and would stand out in front of a deeper place and darken it.
 */
const ROW = 25 / 64;
/**
 * How soon a point looks the way of the facet it lies on, to a metre that has been cut away there: at once near an edge, slowly from the row of points on that has a hand's
 * length and more to the next one, or level ground would look like the facet all the way to that.
 */
const SOON = 120, LATE = 10, ROWS_PART = [0.05, 0.1] as const;
/** From here on a point lies on a side, and no bowl and bed together are deeper than this (0.095 and 1.09 times 0.014). */
const ON = 1e-5, DEEPEST = 0.115;
/** Beds rise and fall in waves that close after so many blocks, so that no sine is ever asked for a large number. */
const TURN = 1024, WAVES = [51, 28, 37].map((n) => (n * 2 * Math.PI) / TURN);
/** Where bowls begin to be counted in a block, so that none of them keeps to its edges. Shares of 256 add up without rounding. */
const SHIFT = [77 / 256, 149 / 256, 201 / 256] as const;
/** The two axes across an edge and the one along it. */
const EDGES = [[0, 1, 2], [1, 2, 0], [2, 0, 1]] as const;
const P = [374761393, 668265263, 1274126177] as const;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const t = TSL as any;

/** 30 random bits for three whole numbers. */
const dice = (a: N, b: N, c: N): N => {
  const n = a.mul(uint(P[0])).add(b.mul(uint(P[1]))).add(c.mul(uint(P[2]))).toVar();
  n.assign(n.bitXor(n.shiftRight(uint(13))).mul(uint(P[2]))); n.assign(n.bitXor(n.shiftRight(uint(15))).mul(uint(P[0])));
  return n.bitXor(n.shiftRight(uint(16))).toVar();
};
/** One of the six numbers from 0 to 1 in it. */
const roll = (n: N, i: number): N => float(n.shiftRight(uint(i * 5)).bitAnd(uint(31))).div(31);

/**
 * One piece broken out of an edge. `k`: the edge and the number of the piece on it, `at`: how far along, counted from where its cell begins, `start`: where in a block
 * that is. Gives how deep it is here (0 to 1), how that changes along the edge, which of the two sides it takes more of, and how round the edge is beside it.
 */
const chip: N = t.Fn(([k, at, start]: [N, N, N]) => {
  const n = dice(k.x, k.y, k.z), reach = roll(n, 1).mul(0.43).add(0.32).toVar(), middle = roll(n, 0).mul(0.5).add(0.25).toVar(), z = at.sub(middle).div(reach).toVar(), about = roll(n, 2).mul(1.3).sub(0.65).toVar();
  // Deepest at one place, from where it runs out gently to one side and breaks off to the other. That place moves to the next row of points, as far as the piece lets it. Where it does not get there it is less deep.
  const s = fract(start.add(about.mul(reach).add(middle).div(PER))).sub(0.5).toVar(), off = s.abs().toVar(), row = float(off.greaterThanEqual(ROW / 2)).mul(ROW);
  const to = about.add(row.sub(off).mul(float(s.lessThan(0)).mul(-2).add(1)).mul(PER).div(reach)).toVar(), top = clamp(to, -0.65, 0.65).toVar(), deep = roll(n, 3).mul(roll(n, 3).add(1)).mul(0.5).mul(smoothstep(0, 0.12, to.sub(top).abs().mul(reach)).mul(-0.5).add(1)).toVar();
  const side = float(z.lessThan(top)).mul(2).sub(1).toVar(), h = max(z.mul(side).add(1).div(top.mul(side).add(1)), 0).toVar();
  // Right at that place, where there are points now, it looks neither the one way nor the other.
  const turn = mix(float(-1).div(top.oneMinus()), float(1).div(top.add(1)), clamp(top.sub(z).mul(8).add(0.5), 0, 1));
  return vec4(h.mul(deep), turn.mul(deep).mul(float(h.greaterThan(0))).div(reach), roll(n, 4), roll(n, 5));
}).setLayout({ name: "rimChip", type: "vec4", inputs: [{ name: "k", type: "uvec3" }, { name: "at", type: "float" }, { name: "start", type: "float" }] });

/** Bowls in a side: how deep (0 to about 1) and how that changes along its two axes. The deepest counts, so two of them meet in a crease. */
const bowls: N = t.Fn(([k, at]: [N, N]) => {
  const best = vec3(0).toVar();
  for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    const n = dice(k.x.add(uint(i)), k.y.add(uint(j)), k.z), size = roll(n, 2).mul(0.33).add(0.42).toVar(), e = at.sub(vec2(i + 0.25, j + 0.25)).sub(vec2(roll(n, 0), roll(n, 1)).mul(0.5)).div(size).toVar();
    const lean = vec2(roll(n, 4), roll(n, 5)).sub(0.5).mul(0.9).toVar(), w = dot(e, e).oneMinus().toVar(), s = dot(lean, e).add(1).toVar(), h = roll(n, 3).toVar(), d = h.mul(w).mul(s).toVar();
    best.assign(mix(best, vec3(d, e.mul(s).mul(-2).add(lean.mul(w)).mul(h).div(size)), float(w.greaterThan(0).and(d.greaterThan(best.x)))));
  }
  return best;
}).setLayout({ name: "rimBowls", type: "vec3", inputs: [{ name: "k", type: "uvec3" }, { name: "at", type: "vec2" }] });

/** How far the bed at this height steps back, 0 to 1, and how that changes with height. `k`: number of the bed, `at`: share of it below. */
const bed: N = t.Fn(([k, at]: [N, N]) => {
  const soft = (n: N): N => { const r = roll(dice(n, uint(7), uint(11)), 3); return r.mul(r); }, under = soft(k.sub(uint(1))).toVar(), own = soft(k).toVar(), s = clamp(at.div(0.35), 0, 1).toVar();
  return vec2(mix(under, own, s), own.sub(under).div(0.35).mul(float(s.lessThan(1))));
}).setLayout({ name: "rimBed", type: "vec2", inputs: [{ name: "k", type: "uint" }, { name: "at", type: "float" }] });

export interface RimPoint {
  /** World cell of the block in whole numbers, the point of its plain side in it (0 to 1), and the way out of that side. */
  cell: N; inside: N; normal: N;
  /** Which of the 27 cells around are full: x fastest, then y, then z. */
  full: N;
  /** How far it may give way (0 where something made by hand touches), how it breaks (0 slumps, 1 splits), how much it has to keep the line of still water. Taken from the corners of the block. */
  soft: N; split: N; wet: N;
  /** How much of it lies in beds, 0 to 1: the share of the corners whose `split` is 2/3. A number of its own, for between soil (1/3) and rock (1) the other one passes 2/3 where there is no sandstone at all. */
  beds: N;
}
/** How a point moves, the way out of what is left, and how the ground bends: below 0 worn away, above 0 at the foot of a wall. */
export interface RimCut { move: N; out: N; bend: N }

/** Has to be called inside of a function of the shader. */
export function cutRim(p: RimPoint): RimCut {
  const part = (v: N, a: number): N => (a === 0 ? v.x : a === 1 ? v.y : v.z), axes = (f: (a: number) => N): N => vec3(f(0), f(1), f(2));
  const high = vec3(p.inside.greaterThan(vec3(0.5))).toVar(), way = high.mul(2).sub(1).toVar(), from = mix(p.inside, p.inside.oneMinus(), high).toVar(), u = from.toVar();
  // The eight cells around the nearest corner, seen from this block: one bit for each axis that is crossed.
  const cell = ivec3(p.cell).toVar(), plane = cell.add(ivec3(high)).toVar(), step = ivec3(way).mul(ivec3(1, 3, 9)).toVar();
  const has = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => { const o = [0, 1, 2].filter((a) => (c >> a) & 1).reduce((s: N, a) => s.add(part(step, a)), int(13)); return p.full.shiftRight(uint(o)).bitAnd(uint(1)).equal(uint(1)).toVar(); });
  const kind = p.split.mul(3).toVar(), of = (v: readonly number[]): N => v.slice(1).reduce((s: N, x, i) => (x === v[i] ? s : s.add(clamp(kind.sub(i), 0, 1).mul(x - v[i]))), float(v[0]));
  const stays = p.soft.toVar(), out = p.normal.toVar(), hollow = float(0).toVar(), worn = float(0).toVar();
  /** Where the point lies along an axis, counted anew every `TURN` blocks. A point on a border comes to the same number from both blocks. */
  const turn = (a: number): N => { const whole = floor(part(p.inside, a)); return float(part(cell, a).add(int(whole)).bitAnd(int(TURN - 1))).add(part(p.inside, a).sub(whole)); };
  /** `own`: 1 where this side bears a part of the new surface, 0 where it only ends at its outline and goes on looking its own way. `gap`: how far from the edge or corner the point lies. */
  const cutBy = (by: N, n: N, own: N, gap: N): void => { out.assign(normalize(mix(out, n, clamp(by.mul(mix(float(SOON), float(LATE), smoothstep(...ROWS_PART, gap))), 0, 1).mul(own)))); worn.assign(max(worn, by.mul(30))); };

  If(stays.greaterThan(0.002), () => {
    // ---- sides. A point gives way to the side it lies on and to every wall close by: were it only its own side, the last row of points before an edge would
    // stand out in front of an edge that has stepped back.
    for (const a of [0, 1, 2]) If(part(from, a).lessThan(a === 1 ? ON : DEEPEST).and(has[1 << a].not()), () => {
      const [b, c] = a === 0 ? [2, 1] : a === 1 ? [0, 2] : [0, 1], A = 1 << a, B = 1 << b, C = 1 << c;
      const near = (full: N, gap: N): N => select(full, smoothstep(FOOT, 0, gap), float(0));
      const wall = max(max(near(has[A | B], part(from, b)), near(has[A | C], part(from, c))), near(has[7], max(part(from, b), part(from, c)))).toVar(), open = wall.oneMinus().mul(stays).toVar();
      hollow.assign(max(hollow, wall.mul(float(part(p.normal, a).abs().greaterThan(0.5))))); if (a === 1) return; // Level ground stays level between its edges.
      const g = vec2(part(p.inside, b).mul(PER).add(SHIFT[b]), part(p.inside, c).mul(PER).add(SHIFT[c])).toVar(), first = floor(g.sub(0.5)).toVar();
      const k = (axis: number, n: N): N => uint(part(cell, axis).mul(int(PER)).add(int(n))), v: N = bowls(t.uvec3(k(b, first.x), k(c, first.y), uint(part(plane, a).mul(int(3)).add(int(a)))), g.sub(first)).toVar();
      const deep = of(MATTER.bowl).mul(open).toVar(), d = v.x.mul(deep).toVar(), slope = v.yz.mul(deep).mul(PER).toVar(), beds = p.beds.mul(BED).mul(open).toVar();
      If(beds.greaterThan(0.001), () => {
        const at = vec2(turn(0), turn(2)).toVar(), h = p.inside.y.mul(BEDS).add(at.x.mul(WAVES[0]).add(at.y.mul(WAVES[1]).sin().mul(1.7)).sin().mul(0.35)).add(at.y.mul(WAVES[2]).sin().mul(0.3)).toVar(), n = floor(h).toVar(), s: N = bed(uint(part(cell, 1).mul(int(BEDS)).add(int(n))), h.sub(n)).toVar();
        d.addAssign(s.x.mul(beds)); slope.y.addAssign(s.y.mul(beds).mul(BEDS));
      });
      part(u, a).addAssign(d.mul(part(from, a).div(DEEPEST).oneMinus())); // Rises all the way, so that no row of points overtakes the next.
      // The way out leans toward where the side lies deeper. Of two sides at an edge each tells its own.
      If(part(p.normal, a).abs().greaterThan(0.5), () => { out.assign(normalize(axes((x) => (x === a ? part(way, a) : x === b ? slope.x : slope.y)))); });
    });

    // ---- edges
    const free = has.slice(1).reduce((s, h) => s.or(h)).not().toVar();
    for (const [a, b, c] of EDGES) {
      const A = 1 << a, B = 1 << b, C = 1 << c;
      If(has[A].or(has[B]).or(has[A | B]).not().and(max(part(u, a), part(u, b)).lessThan(0.42)), () => {
        // Behind the corner the edge either goes on, or ends in the open. Anything else there knows nothing of this cut.
        const end = smoothstep(0, RUN, part(from, c)).toVar(), give = stays.mul(select(has[A | C].or(has[B | C]).or(has[7]), end, select(free, end.mul(1 - FREE).add(FREE), float(1)))).toVar();
        const line = t.uvec2(uint(part(plane, a)), uint(part(plane, b).mul(int(3)).add(int(c)))).toVar(), shift = float(dice(line.x, line.y, uint(5)).bitAnd(uint(255))).div(256);
        // Measured where the point is by now, not where it was: points that an earlier cut has brought together stay together.
        const g = mix(part(u, c), part(u, c).oneMinus(), part(high, c)).mul(PER).add(shift).toVar(), first = floor(g.sub(0.5)).toVar(), on = g.sub(first).toVar(), k = uint(part(cell, c).mul(int(PER)).add(int(first))).toVar(), deep = of(MATTER.chip).mul(give).toVar(), grain = float(0).toVar(), own = float(part(p.normal, c).abs().lessThan(0.5)).toVar(), gap = max(part(from, a), part(from, b)).toVar();
        for (const i of [0, 1]) {
          // Where a piece begins comes out the same to the last bit from both blocks that it may lie on: these are whole shares of 512.
          const s: N = chip(t.uvec3(line.x, line.y, k.add(uint(i))), on.sub(i), fract(first.add(i).sub(shift).div(PER))).toVar(), q = normalize(vec2(mix(float(0.42), float(1), s.z), mix(float(1), float(0.42), s.z))).toVar(), by = max(s.x.mul(deep).sub(q.x.mul(part(u, a))).sub(q.y.mul(part(u, b))), 0).toVar();
          part(u, a).addAssign(q.x.mul(by)); part(u, b).addAssign(q.y.mul(by)); grain.addAssign(s.w.mul(i ? on.sub(0.5) : float(1.5).sub(on)));
          cutBy(by, normalize(axes((x) => (x === a ? q.x.mul(part(way, a)) : x === b ? q.y.mul(part(way, b)) : s.y.mul(deep).mul(PER)))), own, gap);
        }
        const r = mix(of(MATTER.least), of(MATTER.round), grain).mul(give).toVar(), v = vec2(max(r.sub(part(u, a)), 0), max(r.sub(part(u, b)), 0)).toVar(), l = max(length(v), 1e-5).toVar();
        If(l.greaterThan(r).and(r.greaterThan(1e-4)), () => { const f = r.div(l); part(u, a).assign(max(part(u, a), r.sub(v.x.mul(f)))); part(u, b).assign(max(part(u, b), r.sub(v.y.mul(f)))); cutBy(l.sub(r), axes((x) => (x === a ? v.x.mul(part(way, a)) : x === b ? v.y.mul(part(way, b)) : float(0))).div(l), own, gap); });
      });
    }

    // ---- a corner that nothing else touches
    If(free, () => {
      const n = dice(uint(plane.x), uint(plane.y), uint(plane.z)), q = normalize(vec3(roll(n, 0), roll(n, 1), roll(n, 2)).mul(0.4).add(0.6)).toVar(), by = max(roll(n, 3).mul(roll(n, 3)).mul(of(MATTER.corner)).mul(stays).sub(dot(q, u)), 0).toVar();
      u.addAssign(q.mul(by)); cutBy(by, q.mul(way), float(1), max(max(from.x, from.y), from.z));
    });
  });
  const move = min(u.sub(from), vec3(RIM_CUT)).mul(way.negate()).mul(vec3(p.wet.oneMinus(), 1, p.wet.oneMinus())).toVar();
  return { move, out, bend: hollow.sub(clamp(worn, 0, 1)).toVar() };
}

// ---------------------------------------------------------------------------------------------------------------------
// The same in plain numbers.

type V3 = [number, number, number];
const hold = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x)), lerp = (a: number, b: number, k: number): number => a * (1 - k) + b * k, ease = (a: number, b: number, x: number): number => { const k = hold((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
const unit = (v: V3): V3 => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; };
const diceAt = (a: number, b: number, c: number): number => { let n = (Math.imul(a, P[0]) + Math.imul(b, P[1]) + Math.imul(c, P[2])) >>> 0; n = Math.imul(n ^ (n >>> 13), P[2]) >>> 0; n = Math.imul(n ^ (n >>> 15), P[0]) >>> 0; return (n ^ (n >>> 16)) >>> 0; };
const rollAt = (n: number, i: number): number => ((n >>> (i * 5)) & 31) / 31;

function chipAt(a: number, b: number, c: number, at: number, start: number): [number, number, number, number] {
  const n = diceAt(a, b, c), reach = rollAt(n, 1) * 0.43 + 0.32, middle = rollAt(n, 0) * 0.5 + 0.25, z = (at - middle) / reach, about = rollAt(n, 2) * 1.3 - 0.65, p = start + (about * reach + middle) / PER, s = p - Math.floor(p) - 0.5, off = Math.abs(s), row = off < ROW / 2 ? 0 : ROW;
  const to = about + ((row - off) * (s < 0 ? -1 : 1) * PER) / reach, top = hold(to, -0.65, 0.65), deep = ((rollAt(n, 3) * (rollAt(n, 3) + 1)) / 2) * (1 - ease(0, 0.12, Math.abs(to - top) * reach) / 2), h = Math.max(z < top ? (z + 1) / (top + 1) : (1 - z) / (1 - top), 0);
  return [h * deep, h > 0 ? (lerp(-1 / (1 - top), 1 / (top + 1), hold((top - z) * 8 + 0.5, 0, 1)) * deep) / reach : 0, rollAt(n, 4), rollAt(n, 5)];
}
function bowlsAt(a: number, b: number, c: number, x: number, y: number): V3 {
  let best: V3 = [0, 0, 0];
  for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    const n = diceAt(a + i, b + j, c), size = rollAt(n, 2) * 0.33 + 0.42, e = (x - i - 0.25 - rollAt(n, 0) * 0.5) / size, f = (y - j - 0.25 - rollAt(n, 1) * 0.5) / size, p = (rollAt(n, 4) - 0.5) * 0.9, q = (rollAt(n, 5) - 0.5) * 0.9, w = 1 - e * e - f * f, s = p * e + q * f + 1, h = rollAt(n, 3), d = h * w * s;
    if (w > 0 && d > best[0]) best = [d, ((-2 * e * s + p * w) * h) / size, ((-2 * f * s + q * w) * h) / size];
  }
  return best;
}
function bedAt(k: number, at: number): [number, number] { const soft = (n: number): number => rollAt(diceAt(n, 7, 11), 3) ** 2, under = soft(k - 1), own = soft(k), s = hold(at / 0.35, 0, 1); return [lerp(under, own, s), s < 1 ? (own - under) / 0.35 : 0]; }

/** `cutRim` for one point. `axis` and `sign`: the side it lies on. */
export function cutRimAt(p: { cell: V3; inside: V3; axis: number; sign: number; full: number; soft: number; split: number; beds: number; wet?: number }): { move: V3; out: V3; bend: number } {
  const { cell, inside, axis, sign, full, soft: stays, split, wet = 0 } = p, high = inside.map((x) => +(x > 0.5)) as V3, way = high.map((h) => h * 2 - 1) as V3, from = inside.map((x, a) => (high[a] ? 1 - x : x)) as V3, u = [...from] as V3, plane = cell.map((c, a) => c + high[a]) as V3;
  const has = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => ((full >>> (13 + (c & 1 ? way[0] : 0) + (c & 2 ? way[1] * 3 : 0) + (c & 4 ? way[2] * 9 : 0))) & 1) === 1), kind = split * 3, of = (v: readonly number[]): number => v.slice(1).reduce((s, x, i) => s + hold(kind - i, 0, 1) * (x - v[i]), v[0]);
  let out: V3 = [0, 0, 0], hollow = 0, worn = 0; out[axis] = sign;
  const cutBy = (by: number, n: V3, own: number, gap: number): void => { const k = hold(by * lerp(SOON, LATE, ease(...ROWS_PART, gap)), 0, 1) * own; out = unit(out.map((x, i) => lerp(x, n[i], k)) as V3); worn = Math.max(worn, by * 30); };
  if (stays > 0.002) {
    for (const a of [0, 1, 2]) {
      if (from[a] >= (a === 1 ? ON : DEEPEST) || has[1 << a]) continue;
      const [b, c] = a === 0 ? [2, 1] : a === 1 ? [0, 2] : [0, 1], A = 1 << a, B = 1 << b, C = 1 << c, near = (is: boolean, gap: number): number => (is ? 1 - ease(0, FOOT, gap) : 0);
      const wall = Math.max(near(has[A | B], from[b]), near(has[A | C], from[c]), near(has[7], Math.max(from[b], from[c]))), open = (1 - wall) * stays; hollow = Math.max(hollow, a === axis ? wall : 0); if (a === 1) continue;
      const g = inside[b] * PER + SHIFT[b], h = inside[c] * PER + SHIFT[c], i = Math.floor(g - 0.5), j = Math.floor(h - 0.5), v = bowlsAt(cell[b] * PER + i, cell[c] * PER + j, plane[a] * 3 + a, g - i, h - j), deep = of(MATTER.bowl) * open, slope = [v[1] * deep * PER, v[2] * deep * PER]; let d = v[0] * deep;
      const beds = p.beds * BED * open;
      if (beds > 0.001) { const [x, z] = [0, 2].map((k) => { const whole = Math.floor(inside[k]); return ((cell[k] + whole) & (TURN - 1)) + inside[k] - whole; }), y = inside[1] * BEDS + Math.sin(x * WAVES[0] + Math.sin(z * WAVES[1]) * 1.7) * 0.35 + Math.sin(z * WAVES[2]) * 0.3, n = Math.floor(y), s = bedAt(cell[1] * BEDS + n, y - n); d += s[0] * beds; slope[1] += s[1] * beds * BEDS; }
      u[a] += d * (1 - from[a] / DEEPEST); if (a === axis) { const w: V3 = [0, 0, 0]; w[a] = way[a]; w[b] = slope[0]; w[c] = slope[1]; out = unit(w); }
    }
    const free = !has.slice(1).some(Boolean);
    for (const [a, b, c] of EDGES) {
      const A = 1 << a, B = 1 << b, C = 1 << c; if (has[A] || has[B] || has[A | B] || Math.max(u[a], u[b]) >= 0.42) continue;
      const end = ease(0, RUN, from[c]), give = stays * (has[A | C] || has[B | C] || has[7] ? end : free ? end * (1 - FREE) + FREE : 1), line = [plane[a], plane[b] * 3 + c], shift = (diceAt(line[0], line[1], 5) & 255) / 256, gap = Math.max(from[a], from[b]), g = (high[c] ? 1 - u[c] : u[c]) * PER + shift, first = Math.floor(g - 0.5), on = g - first, deep = of(MATTER.chip) * give, own = c === axis ? 0 : 1; let grain = 0;
      const lean = (x: number, y: number, z: number): V3 => { const w: V3 = [0, 0, 0]; w[a] = x * way[a]; w[b] = y * way[b]; w[c] = z; return w; };
      for (const i of [0, 1]) {
        const start = (first + i - shift) / PER, s = chipAt(line[0], line[1], cell[c] * PER + first + i, on - i, start - Math.floor(start)), x = lerp(0.42, 1, s[2]), y = lerp(1, 0.42, s[2]), l = Math.hypot(x, y), q = [x / l, y / l], by = Math.max(s[0] * deep - q[0] * u[a] - q[1] * u[b], 0);
        u[a] += q[0] * by; u[b] += q[1] * by; grain += s[3] * (i ? on - 0.5 : 1.5 - on); cutBy(by, unit(lean(q[0], q[1], s[1] * deep * PER)), own, gap);
      }
      const r = lerp(of(MATTER.least), of(MATTER.round), grain) * give, v = [Math.max(r - u[a], 0), Math.max(r - u[b], 0)], l = Math.max(Math.hypot(v[0], v[1]), 1e-5);
      if (l > r && r > 1e-4) { u[a] = Math.max(u[a], r - (v[0] * r) / l); u[b] = Math.max(u[b], r - (v[1] * r) / l); cutBy(l - r, lean(v[0] / l, v[1] / l, 0), own, gap); }
    }
    if (free) {
      const n = diceAt(plane[0], plane[1], plane[2]), q = unit([0, 1, 2].map((i) => rollAt(n, i) * 0.4 + 0.6) as V3), by = Math.max(rollAt(n, 3) ** 2 * of(MATTER.corner) * stays - q[0] * u[0] - q[1] * u[1] - q[2] * u[2], 0);
      for (const a of [0, 1, 2]) u[a] += q[a] * by; cutBy(by, q.map((x, a) => x * way[a]) as V3, 1, Math.max(...from));
    }
  }
  return { move: u.map((x, a) => -way[a] * Math.min(x - from[a], RIM_CUT) * (a === 1 ? 1 : 1 - wet)) as V3, out, bend: hollow - hold(worn, 0, 1) };
}
