/**
 * Relief cut into the flat sides of a solid block: panels behind their frame, straps on boards, tools in a recess, books on a shelf.
 *
 * A block that hides its neighbours can have no holes. So nothing here changes an outline: the frame of each piece lies in the side of the block, everything else lies
 * deeper, and the ray of the eye goes on from the side until it meets the true surface. The frame is drawn as if it went on past the edge of the block for ever, so
 * every ray meets something. From the same shape come the way each place looks, the shade in its corners and the shadow of the sun.
 *
 * A side is always seen in directions of its own, in sixteenths of a block from its middle: x and y lie in it, z comes out of it. z is 0 on the side and below 0 within.
 * On an upright side y is up. On the front, the back and both level sides x runs along the front, so what turns over an edge meets itself there.
 */
import * as TSL from "three/tsl";
import { Break, Fn, If, Loop, abs, clamp, float, floor, fract, hash33, int, ivec3, length, max, min, mix, normalize, select, sign, smoothstep, sqrt, vec2, vec3, vec4, type N } from "../tsl";
import { PIECE } from "./craft";
import type { Dress, Where } from "./motifs";
import { hills } from "./shape";

const mat4 = (TSL as unknown as { mat4: (...columns: N[]) => N }).mat4;

// ---- shapes

/** How far outside of a rectangle with round corners a place lies, below 0 within. `x`, `y`: half its sides. */
export const plate = (p: N, x: number, y: number, round = 0): N => { const q = abs(p).sub(vec2(x - round, y - round)).toVar(); return length(max(q, vec2(0))).add(min(max(q.x, q.y), 0)).sub(round); };
/** What stands on the ground of a side up to the height `top`, with its edges rounded by `soft`. `across`: how far outside of its outline a place lies. */
export const raised = (across: N, z: N, top: number | N, soft: number | N): N => { const q = vec2(across, z.sub(top)).add(soft).toVar(); return length(max(q, vec2(0))).add(min(max(q.x, q.y), 0)).sub(soft); };
/** Takes `hole` out of a shape. */
export const without = (shape: N, hole: N): N => max(shape, hole.negate());
/** For rows of the same thing `wide` across, beginning at 0: how far the next joint is. */
export const joint = (at: N, wide: number | N): N => float(0.5).sub(abs(fract(at.div(wide)).sub(0.5))).mul(wide);

/** Kinds of sides, for `s.x`. */
export const FRONT = 0, BACK = 1, FLANK = 2, TOP = 3, UNDER = 4;

/**
 * A shape and how a ray meets it. `parts` tells how far a place is from each of up to four kinds of matter. With every question comes `s`: which kind of side it is about,
 * how high it reaches over the side, a number of its own, and the width of a pixel.
 */
export interface Relief { parts: N; meet: N; shade: N }
export function relief(name: string, body: (p: N, s: N) => N, steps: number): Relief {
  const place = { name: "p", type: "vec3" }, about = { name: "s", type: "vec4" };
  const parts: N = Fn(([p, s]: [N, N]) => body(p, s)).setLayout({ name: `${name}Parts`, type: "vec4", inputs: [place, about] });
  const far = (p: N, s: N): N => { const d = parts(p, s).toVar(); return min(min(d.x, d.y), min(d.z, d.w)); };
  /** The way out of the surface in xyz, and in w how far off it is. A ray that runs out of steps stays where it is, for there is no place without a surface. */
  const meet: N = Fn(([p, dir, s]: [N, N, N]) => {
    // Along a flat side the free room around a place shrinks only little from step to step. So each step goes as far as it would be right before a plane, up to nearly twice
    // that room. If the free rooms of both ends then do not touch, something may lie between them, and the step is taken again with care.
    const t = float(0).toVar(), near = max(s.w.mul(0.15), 0.012).toVar(), room = far(p, s).toVar(), go = room.mul(0.94).toVar();
    Loop({ start: int(0), end: int(steps), name: "c" }, () => {
      If(room.lessThan(near).or(t.greaterThan(26)), () => { Break(); });
      const next = far(p.add(dir.mul(t.add(go))), s).toVar();
      If(go.greaterThan(room.mul(0.95)).and(go.greaterThan(room.add(next))), () => { go.assign(room.mul(0.94)); }).Else(() => { const bend = next.sub(room).div(go).toVar(); t.addAssign(go); room.assign(next); go.assign(room.mul(clamp(float(1.88).div(float(1).sub(bend)), 0.94, 1.8))); });
    });
    // An edge smaller than a pixel is rounded over a pixel, or it would sparkle.
    const at = p.add(dir.mul(t)).toVar(), way = vec3(0).toVar(), e = clamp(s.w.mul(0.45), 0.03, 0.18).toVar();
    Loop({ start: int(0), end: int(4), name: "k" }, ({ k }: { k: N }) => { const w = vec3(float(k.add(int(3)).shiftRight(int(1)).bitAnd(int(1))), float(k.shiftRight(int(1)).bitAnd(int(1))), float(k.bitAnd(int(1)))).mul(2).sub(1).toVar(); way.addAssign(w.mul(far(at.add(w.mul(e)), s))); });
    // What is still missing to the surface follows from the way it lies.
    const out = normalize(way.add(vec3(0, 0, 1e-5))).toVar(), steep = out.dot(dir).negate().toVar();
    return vec4(out, max(t.add(clamp(room.mul(steep).div(steep.mul(steep).add(0.002)), -0.4, max(room, 0.4))), 0));
  }).setLayout({ name: `${name}Meet`, type: "vec4", inputs: [place, { name: "dir", type: "vec3" }, about] });
  /** How open the place is to light from all around, and how much of the sun gets there. */
  const shade: N = Fn(([p, out, sun, s]: [N, N, N, N]) => {
    const open = float(0).toVar(), reach = float(0.32).toVar(), share = float(0.42).toVar(), lit = float(0).toVar();
    Loop({ start: int(0), end: int(2), name: "k" }, () => { open.addAssign(clamp(far(p.add(out.mul(reach)), s).div(reach), 0, 1).mul(share)); reach.assign(1.3); share.assign(0.58); });
    // The sun behind the side reaches nothing that is cut into it, whichever way that looks.
    If(sun.z.greaterThan(0.02), () => {
      const t = float(0.08).toVar(), from = p.add(out.mul(0.06)).toVar(); lit.assign(1);
      Loop({ start: int(0), end: int(9), name: "c" }, () => {
        const q = from.add(sun.mul(t)).toVar(); If(q.z.greaterThan(s.y.add(0.01)).or(lit.lessThan(0.02)), () => { Break(); });
        const off = far(q, s).toVar(); lit.assign(min(lit, clamp(off.mul(9).div(t), 0, 1))); t.addAssign(clamp(off, 0.1, 2.4));
      });
      // A ray that after all these steps is still deep below the side does not find its way out.
      lit.assign(lit.mul(lit).mul(lit.mul(-2).add(3)).mul(smoothstep(0.02, 0.1, sun.z)).mul(smoothstep(-1.6, -0.3, from.z.add(sun.z.mul(t)))));
    });
    return vec2(open, lit);
  }).setLayout({ name: `${name}Shade`, type: "vec2", inputs: [place, { name: "surfaceAxis", type: "vec3" }, { name: "sun", type: "vec3" }, about] });
  return { parts, meet, shade };
}

// ---- a piece of work

/** What such pieces are made of, as columns of the craft table. */
const STOCK = ["plank", "walnut", "maple", "ashlar", "rubble", "wrought", "leather"] as const;
export type Stock = (typeof STOCK)[number];
export const stock = (name: Stock): N => float(STOCK.indexOf(name));

/** What such a function finds out about a place. Everything starts out neutral. */
export interface Work {
  /** Which photo, where in it (metres; of a board: metres along the grain, then its row and the place across it), and 1 when the grain runs along y. */
  matter: N; lay: N; turn: N;
  /** Factor for the photo, and colour laid over it with its share. */
  tone: N; over: N;
  /** Roughness, 0 for that of the photo, and metal. */
  rough: N; metal: N;
  glow: N; open: N; lit: N;
  /** The way out of the surface, as its side sees it. */
  out: N;
}
/** Where one looks, as the side sees it: place on the side, unit way of the eye, unit way to the sun. */
export interface Side {
  at: N; go: N; sun: N;
  /** 1 near by, 0 where the relief is smaller than a pixel. */
  near: N;
  /** `FRONT` and so on, and 1 or -1 for the two flanks. */
  kind: N; hand: N;
  /** Whether x and y of the side run with the world or against it, 1 or -1: photos hang on the world. */
  ways: N;
  /** Low corner of the block in the world, and three numbers of its own. */
  own: N; one: N;
  /** Width of a pixel in sixteenths, the time, 1 while it burns, how bright fire is for the camera. */
  px: N; time: N; burns: N; bright: N;
}

const GIVEN = [["part", "vec3"], ["face", "vec3"], ["own", "vec3"], ["look", "vec3"], ["sun", "vec3"], ["f", "int"], ["k", "vec4"]].map(([name, type]) => ({ name, type }));
/**
 * A piece of furniture as a function of its own on the graphics card, as in `sheet.ts`: the material of things made by hand pays for none of its variables. `half`: half its
 * height in sixteenths, and so how far each side is from its middle. `proud`: half the width, the foot and the top of a box that stands before the front by one sixteenth. It
 * belongs to the front with all of its sides. What is carried counts every side from the full block, so here each is put back to where it is.
 */
export function workpiece(name: string, half: number, proud: readonly [wide: number, low: number, high: number] | null, body: (side: Side, out: Work) => void): N {
  return Fn(([part, face, own, look, sun0, f, k]: [N, N, N, N, N, N, N]) => {
    // Out of the world into the directions of the block, whose front looks along +x, and from there into those of the side.
    const c = select(f.equal(int(0)), float(1), select(f.equal(int(1)), float(-1), float(0))).toVar(), r = select(f.equal(int(2)), float(1), select(f.equal(int(3)), float(-1), float(0))).toVar();
    const turned = (v: N): N => vec3(v.x.mul(c).add(v.z.mul(r)), v.y, v.z.mul(c).sub(v.x.mul(r))), back = (v: N): N => vec3(v.x.mul(c).sub(v.z.mul(r)), v.y, v.z.mul(c).add(v.x.mul(r)));
    const spot = turned(part.mul(16).sub(vec3(8, half, 8))).toVar(), n = turned(face).toVar(), before = float(0).toVar();
    if (proud) If(spot.x.greaterThan(half + 0.03), () => { const [wide, low, high] = proud; If(abs(n.x).lessThan(0.5), () => { spot.assign(clamp(spot, vec3(half, low, -wide), vec3(half + 1, high, wide))); }); n.assign(vec3(1, 0, 0)); before.assign(clamp(spot.x.sub(half), 0, 1)); });
    const onX = abs(n.x).greaterThan(0.5).toVar(), level = abs(n.y).greaterThan(0.5).toVar(), sg = sign(n.x.add(n.y).add(n.z)).toVar();
    const into = (v: N): N => select(onX, vec3(v.z, v.y, v.x.mul(sg)), select(level, vec3(v.z, v.x, v.y.mul(sg)), vec3(v.x, v.y, v.z.mul(sg)))), outOf = (v: N): N => select(onX, vec3(v.z.mul(sg), v.y, v.x), select(level, vec3(v.y, v.z.mul(sg), v.x), vec3(v.x, v.y, v.z.mul(sg))));
    const from = vec3(into(spot).xy, before).toVar(), px = k.x.toVar();
    // Far off relief is smaller than a pixel. There one looks straight at it, and since that comes on slowly nothing pops.
    const near = smoothstep(0.75, 0.3, px).toVar(), go = into(turned(normalize(look))).toVar(); go.assign(normalize(mix(vec3(0, 0, -1), vec3(go.xy, min(go.z, -0.04)), near)));
    const right = back(outOf(vec3(1, 0, 0))).toVar(), up = back(outOf(vec3(0, 1, 0))).toVar();
    const side: Side = {
      at: from, go, sun: into(turned(sun0)).toVar(), near, kind: select(onX, select(sg.greaterThan(0), float(FRONT), float(BACK)), select(level, select(sg.greaterThan(0), float(TOP), float(UNDER)), float(FLANK))).toVar(), hand: sg,
      ways: vec2(right.x.add(right.y).add(right.z), up.x.add(up.y).add(up.z)).toVar(), own, one: hash33(ivec3(own.add(4096.5))).toVar(), px, time: k.y, burns: k.z, bright: k.w,
    };
    const out: Work = { matter: float(0).toVar(), lay: vec2(0).toVar(), turn: float(0).toVar(), tone: float(1).toVar(), over: vec4(0).toVar(), rough: float(0).toVar(), metal: float(0).toVar(), glow: vec3(0).toVar(), open: float(1).toVar(), lit: float(1).toVar(), out: vec3(0, 0, 1).toVar() };
    body(side, out);
    // The photo knows only the directions of the world. On a level side x may lie along either of them.
    const turn = select(level.and(f.lessThan(int(2))), out.turn.oneMinus(), out.turn), way = back(outOf(normalize(mix(vec3(0, 0, 1), out.out, near.mul(0.85).add(0.15)))));
    return mat4(out.over, vec4(out.glow, out.matter.mul(2).add(turn).add(clamp(out.lit, 0, 1).mul(0.96))), vec4(way, mix(float(0.88), out.open, near.mul(0.8).add(0.2))), vec4(out.lay, out.tone, floor(clamp(out.metal, 0, 1).mul(48)).add(clamp(out.rough, 0, 1).mul(0.96))));
  }).setLayout({ name, type: "mat4", inputs: GIVEN });
}
/** Asks the one workpiece whose condition holds about the place at hand, and hands on all that it says. What it says is taken apart once for all of them. `bright`: how bright fire is for the camera. */
export function fit(pieces: readonly (readonly [is: N, piece: N])[], w: Where, d: Dress, lit: N, f: N, bright: N): void {
  // Seen flat a pixel is long. What is thinner than it is wide would sparkle, what is only shorter than it is long can still be drawn.
  const a = length(w.dx).toVar(), b = length(w.dy).toVar(), k = vec4(min(sqrt(a.mul(b)), min(a, b).mul(2)).mul(16), w.time, lit, bright).toVar(), none = vec4(0), m = mat4(none, none, none, none).toVar();
  for (const [is, piece] of pieces) If(is, () => { m.assign(piece(w.part, w.face, w.own, w.look, w.sun ?? w.face, f, k)); });
  const light = m.element(int(1)).toVar(), way = m.element(int(2)).toVar(), last = m.element(int(3)).toVar();
  const code = floor(light.w).toVar(), kind = floor(code.div(2)).toVar(), shine = floor(last.w).toVar(), rough = last.w.sub(shine).div(0.96).toVar();
  d.over.assign(m.element(int(0))); d.glow.assign(light.xyz); d.lean.assign(way.xyz.sub(w.face)); d.open.assign(way.w); if (w.sun) d.lit.assign(light.w.sub(code).div(0.96));
  d.lay.assign(vec4(last.xy, code.sub(kind.mul(2)), 1)); d.tint.assign(vec3(last.z)); d.metal.assign(vec2(shine.div(48), 1)); d.rough.assign(vec2(rough, select(rough.greaterThan(0.01), float(1), float(0))));
  d.piece.assign(STOCK.reduce((all: N, one, i) => select(kind.equal(float(i)), int(PIECE[one]), all), int(PIECE.plank)));
}

/** Follows the eye to the surface. Returns the place there, how far each kind of matter is from it, and how far the nearest is. `s` as in `Relief`. */
export function reach(shape: Relief, side: Side, o: Work, s: N): { p: N; d: N; least: N; t: N } {
  const met = shape.meet(side.at, side.go, s).toVar(), p = side.at.add(side.go.mul(met.w)).toVar(), d = shape.parts(p, s).toVar(), dim = shape.shade(p, met.xyz, side.sun, s).toVar();
  o.out.assign(met.xyz); o.open.assign(dim.x); o.lit.assign(dim.y); return { p, d, least: min(min(d.x, d.y), min(d.z, d.w)).add(0.002).toVar(), t: met.w };
}

// ---- finish

/** Rows of boards in the photo of oak, and how long it is before it repeats, metres. */
const ROWS = 13, LONG = 1.857;
/** Three numbers for the piece `id` of a block, from the three of the block. No two that follow each other are alike. */
export const pieceOf = (one: N, id: N): N => fract(one.add(vec3(0.618034, 0.754878, 0.56984).mul(id)));
/** Lays a board. `along`: place along its grain in sixteenths, `across`: 0 to 1 from one long edge to the other, `turn`: 1 where the grain runs along y, `r`: three numbers of its own. */
export function board(side: Side, o: Work, of: Stock, along: N, across: N, turn: N, r: N): void {
  const upright = turn.greaterThan(0.5).toVar(), run = select(upright, side.ways.y, side.ways.x), wide = select(upright, side.ways.x, side.ways.y);
  o.matter.assign(stock(of)); o.turn.assign(turn); o.tone.assign(r.z.mul(0.34).add(0.83)); const k = clamp(across, 0, 1).toVar();
  o.lay.assign(vec2(along.mul(run).div(16).add(r.x.mul(LONG)), floor(r.y.mul(ROWS - 0.01)).add(select(wide.greaterThan(0), k, k.oneMinus()).mul(0.8).add(0.1))));
}
/** Lays a photo that has no grain. What is seen from the side in a recess would be drawn out into threads, so its place moves on with the depth. */
export function lay(side: Side, o: Work, of: Stock, p: N, shift: N): void { o.matter.assign(stock(of)); o.turn.assign(0); o.lay.assign(p.xy.mul(side.ways).add(p.z).div(16).add(shift)); }

/** How much a place is the edge of something: there hands have been. */
export const arris = (out: N): N => smoothstep(0.965, 0.8, max(max(abs(out.x), abs(out.y)), abs(out.z)));
/** Rounds the outer edges of a box that is smaller than its block, for the light only. The others are worn by the material itself. */
export function rounded(o: Work, at: N, half: number, soft: number): void { o.out.assign(normalize(o.out.add(vec3(smoothstep(half - soft, half, abs(at.xy)).mul(sign(at.xy)).mul(0.85), 0)))); }
/** Wood where it is handled: the edges are pale and smooth, dirt stays in the corners. */
export function handled(side: Side, o: Work, p: N, pale: number): void {
  const spots = hills(p.mul(0.9).add(side.one.mul(37)).add(4096)).w.toVar(), worn = arris(o.out).mul(side.near).mul(smoothstep(0.2, 0.7, spots)).toVar();
  o.over.assign(vec4(vec3(0.4, 0.265, 0.15), worn.mul(pale))); o.tone.mulAssign(smoothstep(0.1, 0.85, o.open).mul(0.42).add(0.6)); o.rough.assign(mix(float(0.7), float(0.5), worn).add(spots.mul(0.1)));
}
/** Forged iron: dark with scale, uneven from the hammer, bright where it is rubbed. */
export function iron(side: Side, o: Work, p: N, rubbed: N): void {
  const beat = hills(p.mul(0.85).add(side.one.mul(41)).add(4096)).toVar(), fine = hills(p.mul(3.1).add(side.one.mul(67)).add(4096)).w.toVar(), bare = clamp(rubbed.mul(fine.mul(0.8).add(0.5)), 0, 1).toVar();
  const scale = mix(vec3(0.15, 0.147, 0.152).mul(beat.w.mul(0.7).add(0.62)), vec3(0.15, 0.072, 0.034), smoothstep(0.56, 0.8, fine.mul(0.5).add(beat.w.mul(0.5))).mul(0.45));
  o.matter.assign(stock("wrought")); o.turn.assign(0); o.lay.assign(p.xy.div(16)); o.over.assign(vec4(mix(scale, vec3(0.5, 0.485, 0.46), bare), 0.84));
  o.metal.assign(mix(float(0.72), float(0.95), bare)); o.rough.assign(mix(fine.mul(0.16).add(0.4), float(0.27), bare)); o.out.assign(normalize(o.out.sub(beat.xyz.mul(0.1))));
}
/** Cast brass: gold where it is touched, brown in its corners. */
export function brass(side: Side, o: Work, p: N, rubbed: N): void {
  const spots = hills(p.mul(1.9).add(side.one.mul(53)).add(4096)).w.toVar(), clean = clamp(smoothstep(0.3, 0.85, o.open).mul(spots.mul(0.4).add(0.66)).add(rubbed.mul(0.4)), 0, 1).toVar();
  o.matter.assign(stock("wrought")); o.turn.assign(0); o.lay.assign(p.xy.div(16)); o.over.assign(vec4(mix(vec3(0.15, 0.078, 0.026), vec3(0.78, 0.48, 0.165), clean), 0.93)); o.metal.assign(0.92); o.rough.assign(mix(float(0.5), float(0.24), clean));
}
/** Ground steel. `grind`: the place, with the way it was ground along x. */
export function steel(side: Side, o: Work, p: N, grind: N, rubbed: N): void {
  const lines = hills(vec3(grind.x.mul(0.35), grind.y.mul(6), side.one.x.mul(90)).add(4096)).w.toVar(), spots = hills(p.mul(1.3).add(side.one.mul(59)).add(4096)).w;
  o.matter.assign(stock("wrought")); o.turn.assign(0); o.lay.assign(p.xy.div(16)); o.over.assign(vec4(mix(vec3(0.42, 0.43, 0.445).mul(lines.mul(0.3).add(0.82)), vec3(0.17, 0.12, 0.085), smoothstep(0.62, 0.86, spots).mul(0.6)).add(rubbed.mul(0.2)), 0.93)); o.metal.assign(0.94); o.rough.assign(lines.mul(0.14).add(0.24));
}
/** Lays a colour over what is there. */
export function cover(o: Work, color: N, share: N): void { const s = clamp(share, 0, 1).toVar(), all = o.over.w.oneMinus().mul(s.oneMinus()).oneMinus().toVar(); o.over.assign(vec4(mix(o.over.xyz, color, s.div(max(all, 1e-3))), all)); }
