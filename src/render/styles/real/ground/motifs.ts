/**
 * What makes a crafting table a crafting table: for every block that is more than one plain matter, which photo material
 * each piece of it has (`piece`, a column of the craft table), and what is worked into it: straps, coals, books, ribs, panes.
 * All of it is drawn by the place inside the block, in sixteenths, with the front of the block toward +X, as the models in
 * src/world/shapes.ts are written. The measures follow the drawings that all four looks share.
 */
import { BLOCK, BLOCKS } from "../../../../content/blocks";
import { If, abs, atan, clamp, cos, exp, float, floor, fract, hash33, int, ivec3, length, max, min, mix, normalize, select, sign, sin, smoothstep, sqrt, vec2, vec3, vec4, type N } from "../tsl";
import type { Stuff } from "../stuff";
import { CARDS } from "../stuff";
import { PIECE } from "./craft";
import { CARD_CUT } from "./cards";
import { hills } from "./shape";
import { V_WALL } from "../../../../world/variants";

/** Where on which block. `part`: place inside the block, 0..1. `uv`: place on the side, 0..1. `look`: from the eye to here. */
export interface Where { block: N; variant: N; part: N; face: N; uv: N; dx: N; dy: N; look: N; time: N; awake: N; own: N; tangent: N; bitangent: N }
/** What a motif does to a place. Everything starts out neutral. */
export interface Dress {
  /** Column of the craft table to read instead of the block's own, or -1. */
  piece: N;
  tint: N;
  /** Colour laid over the photo, and how much of it. */
  over: N;
  /** Roughness and metal, each with its share. */
  rough: N; metal: N;
  open: N; glow: N;
  /** Slope along u and v, and a lean of the whole surface in the world. */
  bump: N; lean: N;
  /** The surface has a hole here. */
  hole: N;
}

const id = (key: string): N => int(BLOCK[key]);
const inside = (p: N, x0: number, y0: number, x1: number, y1: number): N => p.x.greaterThan(x0).and(p.x.lessThan(x1)).and(p.y.greaterThan(y0)).and(p.y.lessThan(y1));
/** How far outside of a box a place lies, negative within. */
const boxed = (p: N, x0: number, y0: number, x1: number, y1: number): N => max(max(float(x0).sub(p.x), p.x.sub(x1)), max(float(y0).sub(p.y), p.y.sub(y1)));
const has = (cut: boolean, key: string): boolean => (BLOCKS[BLOCK[key]].bucket === "cutout") === cut;
const EMBER = [1, 0.27, 0.045] as const;

/** Glass, folded rims, brass guard wires and a wick behind the pane. All coordinates are in sixteenths of a block. */
function lantern(w: Where, d: Dress, q: N, wall: N, upper: N, lit: N): void {
  const y = q.y.sub(select(upper, float(2), float(0))).toVar();
  const side = select(abs(w.face.x).greaterThan(0.5), q.z, q.x).sub(8).toVar(), high = y.sub(3.5).toVar();
  const edge = max(abs(side).sub(2.57), abs(high).sub(2.48)).toVar();
  const feather = clamp(max(length(w.dx), length(w.dy)).mul(6), 0.032, 0.21).toVar();
  const stroke = (signed: N): N => smoothstep(feather, feather.negate(), signed);
  const pane = stroke(edge).mul(float(wall)).toVar();
  // The wires join half way up each side. Catch the same glint on both faces of the lamp.
  const rail = abs(abs(side).mul(0.91).add(abs(high)).sub(2.33)).toVar();
  const guard = stroke(rail.sub(0.094)).mul(pane).toVar();
  const rim = stroke(abs(edge).sub(0.15)).mul(float(wall)).toVar();
  const bolt = stroke(length(vec2(abs(side).sub(2.62), abs(high).sub(2.56))).sub(0.19)).mul(float(wall));
  const brass = max(max(guard, rim), bolt).toVar(), glass = pane.mul(brass.oneMinus()).toVar();
  const vent = abs(fract(side.mul(1.21)).sub(0.5)).sub(0.21);
  const vents = stroke(max(vent, abs(y.sub(7.82)).sub(0.39))).mul(float(wall)).toVar();
  const phase = w.time.mul(4.9).add(w.own.x.mul(4.12)).add(w.own.z.mul(8.3)).toVar();
  const sway = sin(phase).mul(0.13).add(sin(phase.mul(2.31)).mul(0.08)).toVar();
  const head = high.add(1.38).mul(0.33).toVar(), depth = select(abs(w.face.x).greaterThan(0.5), w.look.z, w.look.x);
  const wick = side.add(depth.mul(0.47)).sub(head.mul(head).mul(sway.add(0.13)).mul(2)).toVar();
  const flame = smoothstep(0.038, -0.045, length(vec2(wick.mul(head.mul(1.23).add(0.9)), high.add(0.23).mul(0.44))).sub(0.68).add(sway.mul(0.22))).toVar();
  const hot = exp(wick.mul(wick).mul(-5).sub(high.add(0.51).mul(high.add(0.51)).mul(0.9))).toVar();
  const halo = exp(side.mul(side).mul(-0.36).sub(high.mul(high).mul(0.21))).toVar();
  const wickCup = stroke(max(abs(wick).sub(0.51), high.add(1.39))).toVar();
  const shine = smoothstep(0.085, 0, abs(side.add(1.87).add(high.mul(0.072)))).mul(0.22);
  const burnish = stroke(abs(rail).sub(0.028)).mul(0.26).add(smoothstep(0.09, 0, abs(edge))).mul(0.41);
  const bronze = vec3(0.36, 0.16, 0.039).add(vec3(1, 0.79, 0.33).mul(burnish));
  const smoked = mix(vec3(0.032, 0.026, 0.02), vec3(0.38, 0.126, 0.018), halo.mul(lit)).add(shine);
  const glassColor = mix(smoked, vec3(0.049, 0.028, 0.015), wickCup);
  d.over.assign(vec4(mix(glassColor, bronze, brass), max(brass, pane)));
  d.tint.mulAssign(vents.mul(-0.91).add(1));
  d.metal.assign(vec2(glass.oneMinus().mul(0.68), 1));
  d.rough.assign(vec2(mix(float(0.54), float(0.17), glass).sub(brass.mul(0.18)), 1));
  d.open.mulAssign(vents.mul(-0.69).add(1).mul(glass.mul(-0.69).add(1)));
  const fire = vec3(1, 0.31, 0.045).mul(flame.mul(8).add(hot.mul(5))).add(vec3(1, 0.79, 0.34).mul(hot.mul(18)));
  const light = fire.add(vec3(1, 0.354, 0.072).mul(halo.mul(1.6).add(0.11)));
  d.glow.assign(light.mul(glass.mul(wickCup.oneMinus()).mul(lit)).add(vec3(1, 0.34, 0.04).mul(vents.mul(0.37).mul(lit))));
  const turn = sign(side).mul(0.15).mul(guard).add(glass.mul(side).mul(0.033));
  d.bump.assign(vec2(turn, sign(high).mul(guard).mul(0.16).add(sign(high).mul(rim).mul(0.27))));
}

/** Iron-bound chest. Use the same local sixteenths as CHEST so straps turn over its lid
 * and the keyway stays on the latch when a player turns the chest. */
function chest(d: Dress, p: N, n: N, back: (value: N) => N): void {
  const wall = abs(n.y).lessThan(0.5).toVar(), flank = abs(n.z).greaterThan(0.5).toVar();
  const latch = p.x.greaterThan(15.005).toVar(), front = latch.and(n.x.greaterThan(0.5)).toVar();
  const zl = p.z.sub(8).toVar(), xl = p.x.sub(8).toVar(), height = p.y.sub(7).toVar();
  const band = select(flank, abs(xl).sub(5.82), abs(zl).sub(4.12)).toVar();
  const gap = abs(band).sub(0.67).toVar(), iron = gap.lessThan(0).and(latch.not()).toVar();
  const y = select(wall, p.y, p.x.sub(1)).toVar();
  const head = vec2(band, fract(y.div(2.8)).sub(0.5).mul(2.8)).toVar();
  const r = length(head).toVar(), rivet = smoothstep(0.25, 0.16, r).mul(float(iron)).toVar();
  const split = p.y.sub(64 / 7).toVar(), lip = smoothstep(0.3, 0.12, abs(split)).mul(float(wall.and(latch.not()))).toVar();
  const brass = vec3(0.7, 0.375, 0.091).toVar();
  d.piece.assign(select(iron.or(latch), int(PIECE.iron), d.piece));
  d.tint.assign(select(iron, vec3(0.45, 0.48, 0.54), vec3(1.28, 0.86, 0.54)));
  d.tint.mulAssign(select(gap.greaterThan(0), smoothstep(0, 0.46, gap).mul(0.6).add(0.4), float(1)));
  d.tint.mulAssign(lip.mul(-0.93).add(1));
  d.open.mulAssign(lip.mul(-0.55).add(1));
  const polished = smoothstep(-0.13, -0.025, gap).mul(float(iron)).toVar();
  d.over.assign(vec4(mix(vec3(0.21, 0.21, 0.215), brass, rivet), max(rivet, polished.mul(0.56))));
  d.metal.assign(vec2(0.76, float(iron)));
  d.rough.assign(vec2(0.4, float(iron)));
  // Rolled corners of the lid and the upper and lower edges of each iron strap.
  const v = vec3(xl, height, zl).toVar(), rim = smoothstep(6.63, 7, abs(v)).mul(sign(v)).toVar();
  const turn = sign(band).mul(smoothstep(-0.19, -0.04, gap)).mul(float(iron)).mul(0.6).add(head.x.mul(rivet).mul(4)).toVar();
  const across = select(flank, vec3(turn.mul(sign(xl)), 0, 0), vec3(0, 0, turn.mul(sign(zl)))).toVar();
  const along = select(wall, vec3(0, 1, 0), vec3(1, 0, 0)).mul(head.y.mul(rivet).mul(4).sub(sign(split).mul(lip).mul(0.48)));
  const curve = rim.mul(abs(n).oneMinus()).mul(0.82).add(across).add(along).toVar();
  // The inset plate has a bevel, a hinge pin and an actual key-shaped cut in the brass.
  const key = vec2(zl, p.y.sub(8.65)).toVar();
  const slot = max(abs(zl).sub(0.105).add(key.y.mul(0.11)), abs(key.y.add(0.32)).sub(0.38));
  const cut = smoothstep(0.04, -0.03, min(slot, length(key).sub(0.29))).toVar();
  const edge = max(abs(zl).sub(1), abs(p.y.sub(9)).sub(2)).toVar();
  const border = smoothstep(0.075, 0, abs(edge.add(0.23))).toVar();
  const pin = abs(p.y.sub(10.4)).toVar();
  const trim = smoothstep(0.26, 0.2, pin).toVar();
  const lock = brass.mul(border.mul(-0.72).add(1)).mul(trim.mul(0.33).add(0.88)).mul(cut.mul(-0.99).add(1));
  d.over.assign(select(latch, vec4(select(front, lock, brass.mul(0.62)), cut.mul(float(front)).mul(0.2).add(0.8)), d.over));
  d.metal.assign(select(latch, vec2(0.72, 1), d.metal));
  d.rough.assign(select(latch, vec2(0.31, 1), d.rough));
  const tilt = sign(p.y.sub(10.4)).mul(trim).mul(pin).mul(4);
  const bevel = vec3(0, sign(p.y.sub(9)).mul(smoothstep(1.8, 2, abs(p.y.sub(9)))).add(tilt), sign(zl).mul(smoothstep(0.79, 1, abs(zl)))).mul(float(front));
  d.lean.addAssign(back(select(latch, bevel, curve)));
}

/** Runs the motif of the block at hand. `cut`: for the bucket with holes. Call it inside a shader function. */
export function dress(w: Where, cut: boolean, stuff: Stuff | null, only: "all" | "holes" = "all"): Dress {
  const d: Dress = {
    piece: int(-1).toVar(), tint: vec3(1).toVar(), over: vec4(0).toVar(), rough: vec2(0).toVar(), metal: vec2(0).toVar(), open: float(1).toVar(), glow: vec3(0).toVar(),
    bump: vec2(0).toVar(), lean: vec3(0).toVar(), hole: float(0).toVar(),
  };
  const f = w.variant.bitAnd(int(3)).toVar(), q = w.part.mul(16).toVar(), n = w.face.toVar();
  const turn = (v: N, whole: number): N => vec3(select(f.equal(int(0)), v.x, select(f.equal(int(1)), float(whole).sub(v.x), select(f.equal(int(2)), v.z, float(whole).sub(v.z)))), v.y, select(f.equal(int(0)), v.z, select(f.equal(int(1)), float(whole).sub(v.z), select(f.equal(int(2)), float(whole).sub(v.x), v.x))));
  /** From the block's own directions back into the world. */
  const back = (v: N): N => vec3(select(f.equal(int(0)), v.x, select(f.equal(int(1)), v.x.negate(), select(f.equal(int(2)), v.z.negate(), v.z))), v.y, select(f.equal(int(0)), v.z, select(f.equal(int(1)), v.z.negate(), select(f.equal(int(2)), v.x, v.x.negate()))));
  const at = turn(q, 16).toVar(), face = turn(n, 0).toVar(), lit = w.awake, p = w.uv.mul(16).toVar(), upper = w.variant.bitAnd(int(4)).notEqual(int(0)).toVar();
  const wall = abs(n.y).lessThan(0.5).toVar(), top = n.y.greaterThan(0.5).toVar(), ends = abs(face.x).greaterThan(0.5).toVar(), flanks = abs(face.z).greaterThan(0.5).toVar();
  const on = (key: string, body: () => void): void => { if (has(cut, key)) If(w.block.equal(id(key)), body); };
  const put = (piece: keyof typeof PIECE, where: N): void => { d.piece.assign(select(where, int(PIECE[piece]), d.piece)); };
  const paint = (color: N, share: N): void => { d.over.assign(mix(d.over, vec4(color, 1), share)); };
  const smooth = (value: number | N, share: N): void => { d.rough.assign(mix(d.rough, vec2(value, 1), share)); };
  /** Coals: a bed of dark lumps with fire in the gaps. `g`: a place in sixteenths. */
  const coals = (g: N, alight: N): { color: N; glow: N } => {
    const a = hills(g.mul(0.62)).w.toVar(), b = hills(g.mul(1.7).add(w.own.mul(3.1))).w.toVar(), heat = smoothstep(0.62, 0.3, a.mul(0.6).add(b.mul(0.4))).toVar(), breath = sin(w.time.mul(1.7).add(a.mul(19))).mul(0.18).add(0.82);
    return { color: mix(vec3(0.03, 0.027, 0.025), vec3(0.16, 0.15, 0.14), smoothstep(0.55, 0.75, b).mul(0.6)), glow: vec3(...EMBER).mul(heat.mul(heat)).mul(breath).mul(alight).mul(9) };
  };

  if (only === "all") {
    on("crafting_table", () => {
      // A bench: its top is scribed for laying things out, the tools hang on its sides.
      If(top, () => {
        const g = abs(fract(p.sub(2).div(4)).sub(0.5)).sub(0.5).negate().mul(4).toVar(), field = float(inside(p, 1.8, 1.8, 14.2, 14.2)), line = smoothstep(0.2, 0.08, min(g.x, g.y)).mul(field); paint(vec3(0.035, 0.024, 0.016), line.mul(0.85)); d.bump.addAssign(vec2(line.mul(0.2)));
      });
      const saw = max(boxed(p, 2.8, 6.6, 10.2, 11), p.y.sub(p.x.sub(2.8).mul(0.3).add(8.2))).max(float(6.9).add(abs(fract(p.x.mul(1.6)).sub(0.5)).mul(0.7)).sub(p.y)), grip = max(boxed(p, 9.6, 6.2, 13.2, 10.8), float(0.95).sub(length(p.sub(vec2(11.5, 8.4)))));
      const square = min(boxed(p, 2.8, 3.6, 4.3, 12.6), boxed(p, 2.8, 11.1, 8.4, 12.6)), shaft = boxed(p, 10.7, 3.2, 11.9, 10.4), head = min(boxed(p, 9.3, 10.2, 13.3, 12.4), boxed(p, 8.6, 10.7, 9.4, 11.9));
      const steel = select(ends, min(square, head), saw).toVar(), wood = select(ends, shaft, grip).toVar(), tool = min(steel, wood).toVar();
      put("steel", wall.and(steel.lessThan(0))); put("handle", wall.and(wood.lessThan(0)).and(steel.greaterThanEqual(0)));
      const shade = select(ends, min(min(boxed(p, 2.4, 3.1, 3.9, 12.1), boxed(p, 2.4, 10.6, 8, 12.1)), min(boxed(p, 10.3, 2.7, 11.5, 10), boxed(p, 8.9, 9.7, 12.9, 12))), min(boxed(p, 2.4, 6, 9.8, 9), boxed(p, 9.2, 5.7, 12.8, 10.3)));
      d.tint.mulAssign(select(wall.and(tool.greaterThanEqual(0)), smoothstep(0.5, -0.4, shade).mul(-0.55).add(1), float(1)));
      // A bevel catches the light on steel and a pair of small brass studs fasten each
      // tool to the board. The ruler has alternating half and full depth graduations.
      const marking = min(p.x.sub(2.8), float(12.6).sub(p.y)).toVar();
      const along = select(p.x.lessThan(4.3), p.y, p.x).toVar();
      const tick = smoothstep(0.075, 0.025, abs(fract(along.mul(2)).sub(0.5)).mul(0.5));
      const measure = tick.mul(smoothstep(select(fract(along).lessThan(0.5), float(0.74), float(0.41)), 0.25, marking));
      const scored = select(ends.and(square.lessThan(0)), measure.mul(0.73), float(0)).toVar();
      const stud = select(ends, min(length(p.sub(vec2(3.8, 11.52))), length(p.sub(vec2(11.32, 11.26)))),
        length(vec2(p.x.sub(10.04), abs(p.y.sub(8.5)).sub(1.34)))).toVar();
      const bolt = smoothstep(0.23, 0.15, stud).mul(float(wall)).toVar();
      const sheen = smoothstep(-0.22, 0, steel).mul(float(steel.lessThan(0).and(wall))).toVar();
      const bevel = smoothstep(-0.29, 0, wood).mul(float(wood.lessThan(0).and(wall))).toVar();
      d.tint.mulAssign(select(wood.lessThan(0).and(wall), vec3(1.45, 0.8, 0.42), vec3(1)));
      d.tint.mulAssign(bevel.mul(0.55).add(1));
      paint(vec3(0.5, 0.54, 0.58), sheen.mul(0.68));
      paint(vec3(0.03, 0.02, 0.01), scored.mul(float(wall)));
      paint(vec3(0.64, 0.36, 0.094), bolt);
      smooth(0.32, max(sheen, bolt));
      d.metal.assign(vec2(0.78, max(sheen, bolt)));
    });
    on("furnace", () => {
      const front = face.x.greaterThan(0.5).toVar(); put("stone", wall.not());
      If(front, () => {
        const g = vec2(at.z, at.y).toVar(), mouth = boxed(g, 3.2, 2, 12.8, 7.2).toVar(), slot = boxed(g, 3.6, 10.6, 12.4, 12.9).toVar(), rim = min(mouth, slot).toVar();
        put("iron", rim.lessThan(1.05)); d.tint.mulAssign(smoothstep(1.9, 1, rim).mul(-0.5).add(1));
        // Soot above both openings.
        d.tint.mulAssign(smoothstep(0, 1, float(inside(g, 2.4, 7.2, 13.6, 16))).mul(smoothstep(15.5, 8, g.y)).mul(-0.35).add(1));
        const bars = abs(fract(g.x.mul(0.5)).sub(0.5)).lessThan(0.17).and(slot.lessThan(0)), grate = abs(fract(g.x.mul(0.42).add(0.1)).sub(0.5)).lessThan(0.1).and(mouth.lessThan(0)).and(g.y.lessThan(3.3)).toVar();
        // Behind the front there is a room: the ray of the eye goes on into it until it meets a wall, the back or the coals.
        If(rim.lessThan(0).and(bars.or(grate).not()), () => {
          const go = turn(w.look, 0).toVar(), low = select(mouth.lessThan(0), float(2), float(10.6)), high = select(mouth.lessThan(0), float(7.2), float(12.9)), safe = (v: N): N => select(abs(v).lessThan(1e-3), float(1e-3), v);
          const tz = select(go.z.greaterThan(0), float(12.8), float(3.2)).sub(g.x).div(safe(go.z)), ty = select(go.y.greaterThan(0), high, low).sub(g.y).div(safe(go.y)), tx = float(9).div(max(go.x.negate(), 0.05)), t = min(tx, min(ty, tz)).toVar();
          const hit = vec3(go.x.mul(t), g.y.add(go.y.mul(t)), g.x.add(go.z.mul(t))).toVar(), bed = mouth.lessThan(0).and(hit.y.lessThan(3.6)).toVar(), c = coals(hit, lit), near = exp(hit.y.sub(2).mul(-0.42)).mul(lit).toVar();
          d.piece.assign(int(PIECE.stone)); paint(select(bed, c.color, vec3(0.02, 0.017, 0.015)), float(1)); smooth(0.95, float(1)); d.open.assign(0.3);
          d.glow.assign(select(bed, c.glow, vec3(...EMBER).mul(near).mul(select(mouth.lessThan(0), float(0.55), float(0.12))).mul(hills(hit.mul(0.5).add(vec3(0, w.time.mul(-1.6), 0))).w.mul(0.8).add(0.6))));
        });
      });
    });
    on("chest", () => chest(d, at, face, back));
    on("bookshelf", () => {
      const row = p.y.greaterThan(8).toVar(), frame = p.y.lessThan(1.15).or(p.y.greaterThan(14.85)).or(abs(p.y.sub(8)).lessThan(0.55)).or(p.x.lessThan(0.85)).or(p.x.greaterThan(15.15)); put("shelf", wall);
      If(wall.and(frame.not()), () => {
        const base = select(row, float(8.55), float(1.15)), seed = vec3(w.own.mul(vec3(3, 5, 7))).add(vec3(n.x.mul(2).add(n.z), float(row), 0)).add(4096).toVar(), wide = float(1.43), i0 = floor(p.x.sub(0.85).div(wide)).toVar(), edge = (i: N): N => i.mul(wide).add(0.85).add(hash33(ivec3(seed.add(vec3(0, 0, i.mul(11))).add(0.5))).x.sub(0.5).mul(0.7));
        // Books are not all as thick, so the back of one starts where the last one ends.
        const i = select(p.x.lessThan(edge(i0)), i0.sub(1), select(p.x.greaterThan(edge(i0.add(1))), i0.add(1), i0)).toVar(), a = edge(i).max(0.85).toVar(), b = edge(i.add(1)).min(15.15).toVar(), k = clamp(p.x.sub(a).div(max(b.sub(a), 0.2)), 0, 1).toVar(), r = hash33(ivec3(seed.add(vec3(9, 0, i.mul(13))).add(0.5))).toVar(), tall = r.y.mul(1.5).add(4.35).toVar(), up = p.y.sub(base).toVar();
        const dye = select(r.x.lessThan(0.2), vec3(0.17, 0.022, 0.018), select(r.x.lessThan(0.38), vec3(0.03, 0.06, 0.035), select(r.x.lessThan(0.56), vec3(0.03, 0.045, 0.1), select(r.x.lessThan(0.74), vec3(0.15, 0.082, 0.038), select(r.x.lessThan(0.88), vec3(0.055, 0.036, 0.026), vec3(0.32, 0.26, 0.16)))))), there = up.lessThan(tall).toVar(), round = k.mul(2).sub(1).toVar();
        d.piece.assign(int(PIECE.leather)); d.tint.assign(dye.div(vec3(0.15, 0.08, 0.044)).mul(r.z.mul(0.5).add(0.75))); d.bump.assign(vec2(round.mul(abs(round)).mul(0.75), 0)); d.open.assign(mix(float(1), float(0.35), smoothstep(0.75, 1, abs(round))));
        const gilt = smoothstep(0.2, 0.1, min(abs(up.sub(1)), abs(up.sub(tall).add(0.9)))).mul(float(r.z.greaterThan(0.4))); paint(vec3(0.5, 0.34, 0.1), gilt.mul(0.8)); d.metal.assign(vec2(1, gilt.mul(0.8)));
        If(there.not(), () => { d.piece.assign(int(PIECE.shelf)); d.tint.assign(vec3(0.16)); d.bump.assign(vec2(0)); d.over.assign(vec4(0)); d.metal.assign(vec2(0)); d.open.assign(0.25); });
      });
    });
    on("powder_keg", () => {
      const hoop = min(abs(p.y.sub(3)), abs(p.y.sub(13))).sub(0.72).toVar(), m = p.sub(8).toVar(), rim = length(m).sub(6.6).toVar();
      put("iron", select(wall, hoop.lessThan(0), abs(rim).lessThan(0.5))); d.tint.mulAssign(select(wall, smoothstep(0.55, 0, hoop).mul(float(hoop.greaterThan(0))).mul(-0.45).add(1), smoothstep(-0.5, 0.5, rim).mul(-0.3).add(1)));
      // The sign that everybody understands is painted on: a flame.
      const y = p.y.sub(4.8).toVar(), bow = sin(clamp(y.div(6.4), 0, 1).mul(Math.PI).pow(1)).mul(2.35).mul(smoothstep(6.6, 1.6, y).mul(0.55).add(0.45)), flame = abs(p.x.sub(8).sub(sin(y.mul(0.9)).mul(0.45))).sub(bow).toVar(), heart = abs(p.x.sub(8)).sub(sin(clamp(y.sub(0.3).div(3.2), 0, 1).mul(Math.PI)).mul(1.05));
      const dry = hills(w.part.mul(23)).w, sign = smoothstep(0.12, -0.12, flame).mul(smoothstep(0.22, 0.42, dry)).mul(float(wall)).toVar(); paint(mix(vec3(0.42, 0.045, 0.018), vec3(0.6, 0.33, 0.05), smoothstep(0.1, -0.1, heart)), sign.mul(0.88)); smooth(0.7, sign);
      paint(vec3(0.03, 0.022, 0.016), smoothstep(1.3, 1, length(m)).mul(float(wall.not())));
    });
    const gourd = (): void => {
      const round = p.sub(8).toVar(), angle = atan(round.y, round.x).mul(16 / (2 * Math.PI)).toVar(), off = length(round).toVar(), rib = select(wall, p.x.div(3.2), angle.mul(0.75)).toVar(), c = fract(rib).sub(0.5).toVar(), groove = smoothstep(0.26, 0.5, abs(c)).toVar();
      d.bump.assign(select(wall, vec2(c.mul(1.5), smoothstep(12.5, 16, p.y).mul(0.55).sub(smoothstep(3.5, 0, p.y).mul(0.55))), round.div(max(off, 0.3)).mul(smoothstep(4, 9, off)).mul(0.5)));
      d.tint.mulAssign(mix(vec3(1.08, 1.05, 1), vec3(0.55, 0.42, 0.35), groove)); d.tint.mulAssign(select(wall, smoothstep(0, 4, p.y).mul(0.3).add(0.72), float(1))); d.open.mulAssign(groove.mul(-0.5).add(1));
      const stem = smoothstep(2, 1.6, off.add(cos(angle.mul(2.4)).mul(0.2))).mul(float(top)); paint(vec3(0.12, 0.11, 0.045).mul(sin(angle.mul(6)).mul(0.25).add(0.8)), stem); d.tint.mulAssign(smoothstep(3.4, 1.8, off).mul(float(top)).mul(-0.45).add(1));
    };
    on("pumpkin", gourd);
    on("jack_o_lantern", () => {
      gourd();
      // Cut from the drawing of the other looks: two slanted eyes, a nose, a grin with a tooth on each side. Behind the holes a flame lights the hollow.
      const g = vec2(at.z, at.y).toVar(), u = abs(g.x.sub(8)).toVar(), eye = max(max(float(1.6).sub(u), u.sub(6)), max(float(9.6).sub(g.y), g.y.sub(u.mul(0.42).add(10.9)))), nose = max(g.y.sub(9), max(float(7.6).sub(g.y), u.sub(float(9.2).sub(g.y).mul(0.8))));
      const smile = g.y.sub(u.mul(u).mul(0.055)).toVar(), tooth = max(abs(u.sub(3)).sub(0.75), smile.sub(4.3)), mouth = max(max(float(2.4).sub(smile), smile.sub(5.4)), u.sub(6.3)).max(tooth.negate()), cut2 = min(eye, min(nose, mouth)).toVar(), front = face.x.greaterThan(0.5).toVar();
      const hole2 = smoothstep(0.12, -0.12, cut2).mul(float(front)).toVar(), flesh = smoothstep(0.85, 0.25, cut2).mul(float(front)).mul(hole2.oneMinus()), near = exp(length(vec2(u, g.y.sub(5.5))).mul(-0.13)).mul(sin(w.time.mul(7.3)).mul(0.06).add(sin(w.time.mul(11.9)).mul(0.04)).add(0.9));
      paint(vec3(0.5, 0.22, 0.035), flesh); paint(vec3(0.05, 0.016, 0.004), hole2); smooth(0.8, hole2); d.bump.mulAssign(hole2.oneMinus()); d.glow.addAssign(vec3(1, 0.42, 0.09).mul(near).mul(hole2).mul(13)); d.glow.addAssign(vec3(1, 0.3, 0.04).mul(flesh).mul(0.8));
    });
    for (const key of ["copper_block", "iron_block", "gold_block"]) on(key, () => {
      // Bars laid on each other: a groove between two, and a rounded edge that catches the light.
      const row = p.y.div(4).toVar(), joint = abs(fract(row.add(0.5)).sub(0.5)).mul(4).toVar(), rim = min(min(p.x, float(16).sub(p.x)), min(p.y, float(16).sub(p.y))), dark = smoothstep(0.34, 0.1, min(joint, rim));
      d.tint.mulAssign(dark.mul(-0.6).add(1)); d.open.mulAssign(dark.mul(-0.4).add(1)); d.bump.addAssign(vec2(0, smoothstep(0.9, 0.2, joint).mul(sign(fract(row).sub(0.5))).mul(0.5)));
    });
    on("hay_bale", () => {
      const ax = f.toVar(), long = select(ax.equal(int(0)), q.y, select(ax.equal(int(1)), q.x, q.z)).toVar(), end = select(ax.equal(int(0)), wall.not(), select(ax.equal(int(1)), abs(n.x).greaterThan(0.5), abs(n.z).greaterThan(0.5))).toVar();
      // Straw runs along the bale. On the walls of an upright one it stands, on a lying one it lies.
      const across = select(ax.equal(int(0)), wall, wall.not().and(ax.equal(int(2)))); d.piece.assign(select(across, int(PIECE.strawUp), int(PIECE.straw)));
      const cord = min(abs(long.sub(4.2)), abs(long.sub(11.8))).toVar(), twine = smoothstep(0.42, 0.3, cord).mul(float(end.not())).toVar(); d.tint.mulAssign(select(end, vec3(0.8, 0.78, 0.74), vec3(1).mul(smoothstep(1.7, 0.4, cord).mul(-0.4).add(1)))); d.open.mulAssign(smoothstep(1.6, 0.4, cord).mul(float(end.not())).mul(-0.4).add(1));
      paint(vec3(0.2, 0.05, 0.028).mul(sin(p.x.add(p.y).mul(7)).mul(0.3).add(0.8)), twine); smooth(0.95, twine);
    });
    on("farmland", () => {
      const wet = float(w.variant.bitAnd(int(1))).toVar();
      // Two crests beneath the planted rows. A meandering dark furrow
      // catches water in the bottom, and the whole edge stays in its cell.
      If(top, () => {
        const along = q.z.mul(Math.PI / 4), sway = sin(along).mul(0.095).add(sin(along.mul(5)).mul(0.048));
        const phase = q.x.mul(Math.PI / 4).add(sway), ridge = cos(phase).mul(-0.5).add(0.5).toVar();
        const channel = smoothstep(0.34, 0.035, ridge).toVar();
        d.bump.assign(vec2(sin(phase).mul(-0.86), cos(along.mul(5)).mul(0.12)));
        d.tint.assign(vec3(ridge.mul(0.43).add(0.67)).mul(vec3(1.07, 0.95, 0.81)));
        d.open.assign(channel.mul(-0.48).add(0.97));
        smooth(0.41, wet.mul(channel));
      });
      d.tint.mulAssign(mix(vec3(1), vec3(0.41, 0.35, 0.29), wet)); smooth(0.65, wet.mul(0.63));
    });
    on("bed", () => {
      const head = upper, soft = at.y.greaterThan(5.4).toVar(), rail = at.y.lessThan(5.4).or(head.not().and(face.x.lessThan(-0.5)).and(at.y.lessThan(8.2))).or(head.and(face.x.greaterThan(0.5)).and(at.y.lessThan(8.4))).toVar(), pillow = at.y.greaterThan(9.02).or(top.and(at.y.greaterThan(9.5))).toVar(), fold = head.and(at.x.greaterThan(4.2)).and(at.x.lessThan(6.2)).toVar(), red = head.not().or(at.x.lessThan(4.2)).toVar();
      put("handle", rail); put("linen", rail.not()); put("redCloth", rail.not().and(red)); void soft;
      // A quilt: stitched squares that puff up between the seams.
      const g = vec2(at.x, select(top, at.z, at.y)).div(4).toVar(), s = sin(g.mul(Math.PI)).toVar(), puff = abs(s.x.mul(s.y)).toVar(); d.tint.mulAssign(select(rail, vec3(1), select(red, vec3(puff.mul(0.35).add(0.72)), vec3(0.97)))); d.open.mulAssign(select(rail.or(red.not()), float(1), puff.mul(0.4).add(0.6)));
      const slope = vec2(cos(g.x.mul(2 * Math.PI)), cos(g.y.mul(2 * Math.PI))).mul(-0.16), across = back(vec3(slope.x, 0, slope.y)); d.lean.assign(select(rail.not().and(red).and(top), across, vec3(0)));
      const m = vec2(at.x.sub(11.5).div(3.5), at.z.sub(8).div(7)).toVar(); d.lean.addAssign(select(pillow.and(top), back(vec3(m.x.pow(3), 0, m.y.pow(3)).mul(0.8)), vec3(0))); d.open.mulAssign(select(head.and(pillow.not()).and(top).and(at.x.greaterThan(6.2)), smoothstep(-0.1, 0.9, max(abs(m.x), abs(m.y)).sub(1).mul(2.2)).mul(0.45).add(0.55), float(1)));
      d.tint.mulAssign(select(fold, smoothstep(0.5, 0, abs(at.x.sub(4.3))).mul(-0.35).add(1), float(1)));
    });

    on("cactus", () => {
      const round = p.sub(8).toVar(), off = length(round).toVar(), rib = select(wall, p.x.sub(1).div(2), atan(round.y, round.x).mul(14 / (2 * Math.PI))).toVar(), c = fract(rib).sub(0.5).toVar(), crest = smoothstep(0.35, 0, abs(c)).toVar();
      d.tint.mulAssign(mix(vec3(0.4, 0.46, 0.36), vec3(1.16, 1.12, 1), smoothstep(0.48, 0.12, abs(c)))); d.bump.assign(select(wall, vec2(c.mul(2.1), 0), round.div(max(off, 0.4)).mul(smoothstep(2, 8, off)).mul(0.7))); d.open.mulAssign(crest.mul(0.45).add(0.55));
      // Tufts of spines sit on the crests, a hand apart.
      const lift = select(wall, p.y, off).mul(0.62).add(hash33(ivec3(w.own.mul(3).add(vec3(floor(rib), 0, n.x.add(2))).add(4096.5))).x), star = vec2(c.mul(2), fract(lift).sub(0.5).div(0.62)).toVar(), ray = abs(sin(atan(star.y, star.x).mul(3.5))), spine = smoothstep(0.62, 0.1, length(star)).mul(smoothstep(0.35, 0.95, ray).mul(0.75).add(smoothstep(0.24, 0.12, length(star)))).toVar();
      paint(vec3(0.5, 0.42, 0.28), clamp(spine, 0, 1).mul(0.85));
    });
    on("lily_pad", () => {
      const m = w.uv.sub(0.5).toVar(), a = atan(m.y, m.x).toVar(), off = length(m).toVar(), vein = smoothstep(0.16, 0.03, abs(sin(a.mul(5.5))).mul(off).mul(4)).toVar();
      d.tint.mulAssign(mix(vec3(0.85, 0.95, 0.8), vec3(1.5, 1.35, 1.1), vein.mul(0.5))); d.tint.mulAssign(mix(vec3(1), vec3(1.5, 0.95, 0.7), smoothstep(0.36, 0.45, off).mul(0.55))); d.bump.assign(m.div(max(off, 0.02)).mul(smoothstep(0.34, 0.46, off)).mul(-0.35)); smooth(0.3, float(1));
    });
    on("torch", () => {
      // The model is a square post. Inside of it stands a round stick with a rag wound about its end: the ray of the eye goes
      // on until it meets one of them, and what misses both is a hole. On a wall the stick leans, so the ray is leaned back.
      const hung = w.variant.bitAnd(int(V_WALL)).notEqual(int(0)).toVar(), slope = select(hung, float(0.4), float(0)).toVar(), go = turn(w.look, 0).toVar(), h0 = at.y.sub(select(hung, float(3), float(0))).toVar();
      const from = vec2(at.x.sub(select(hung, float(1), float(8))).sub(h0.mul(slope)), at.z.sub(8)).toVar(), way = vec2(go.x.sub(go.y.mul(slope)), go.z).toVar(), a = max(way.dot(way), 1e-4).toVar(), b = from.dot(way).toVar();
      const meet = (r: number): N => { const c = from.dot(from).sub(r * r), under = b.mul(b).sub(a.mul(c)), t = b.negate().sub(sqrt(max(under, 0))).div(a); return select(under.greaterThan(0).and(t.greaterThan(-0.03)), t, float(99)).toVar(); };
      const head = meet(0.98), stick = meet(0.6), low = float(6.3), cap = top.and(from.dot(from).lessThan(0.98 * 0.98)).toVar(), onHead = head.lessThan(90).and(h0.add(go.y.mul(head)).greaterThan(low)).and(h0.add(go.y.mul(head)).lessThan(10.02)).toVar();
      const up = low.sub(h0).div(max(go.y, 1e-3)).toVar(), below = go.y.greaterThan(0.02).and(up.greaterThan(0)).and(length(from.add(way.mul(up))).lessThan(0.98)).and(up.lessThan(stick)).toVar(), onStick = stick.lessThan(90).and(h0.add(go.y.mul(stick)).greaterThan(-0.05)).and(h0.add(go.y.mul(stick)).lessThan(low.add(0.4))).toVar();
      const t = select(cap, float(0), select(below, up, select(onHead, head, stick))).toVar(), h = h0.add(go.y.mul(t)).toVar(), on2 = from.add(way.mul(t)).toVar(), wrap = h.greaterThan(6.29).toVar(), round = atan(on2.y, on2.x).toVar();
      d.hole.assign(select(cap.or(below).or(onHead).or(onStick).and(n.dot(w.look).lessThan(0)), float(0), float(1)));
      const side = normalize(vec3(on2.x, 0, on2.y)); d.lean.assign(select(cap, vec3(0), back(select(below, vec3(0, -1, 0), side)).sub(n.mul(0.96))));
      // The rag: strips wound upward one over the other, pale where the fire has not been, charred above, and frayed at its lower end.
      const wound = h.mul(0.92).add(round.div(Math.PI * 2)).add(sin(round.mul(3).add(h)).mul(0.07)).toVar(), strip = fract(wound).toVar(), lap = smoothstep(0.24, 0.02, strip).toVar(), burnt = smoothstep(6.3, 8.1, h.add(sin(round.mul(4).add(1)).mul(0.35))).toVar(), fire = smoothstep(8, 9.76, h.add(sin(round.mul(7).add(h)).mul(0.29))).toVar();
      const threads = sin(round.mul(46)).mul(sin(h.mul(31))).mul(0.12).add(1);
      put("handle", h.lessThan(20)); d.tint.mulAssign(mix(vec3(0.72, 0.66, 0.6), vec3(0.3, 0.26, 0.24), smoothstep(4.4, 6.3, h))); paint(mix(vec3(0.27, 0.2, 0.125), vec3(0.021, 0.018, 0.016), burnt).mul(threads).mul(lap.mul(-0.72).add(1)), float(wrap));
      smooth(0.95, float(1)); d.bump.y.assign(select(wrap, lap.mul(0.55).sub(smoothstep(0.7, 1, strip).mul(0.35)), float(0))); d.open.mulAssign(select(wrap, lap.mul(-0.5).add(1), smoothstep(6.3, 5.4, h).mul(0.4).add(0.6)));
      // Embers eat along the edges of the strips, and a little light falls on the binding and handle.
      d.glow.assign(vec3(1, 0.093, 0.012).mul(fire.mul(fire)).mul(lap.mul(0.65).add(0.16)).mul(lit).mul(float(wrap)).mul(sin(w.time.mul(7).add(wound.mul(3))).mul(0.18).add(1)).mul(2.4));
      d.glow.addAssign(vec3(0.15, 0.047, 0.008).mul(smoothstep(3.4, 8, h)).mul(threads).mul(lit).mul(lap.mul(-0.87).add(1)));
    });
    on("lantern", () => lantern(w, d, q, wall, upper, lit));
    on("campfire", () => {
      const low = at.y.lessThan(4.01).and(at.x.greaterThan(5.99).and(at.x.lessThan(10.01)).and(at.z.greaterThan(5.99)).and(at.z.lessThan(10.01)).not()).toVar(), high = at.y.greaterThan(3.99).and(at.y.greaterThan(4.01).or(low.not())).and(at.x.lessThan(6.01).or(at.x.greaterThan(9.99))).and(at.y.greaterThan(4.01).or(face.y.lessThan(-0.5))).toVar(), log = low.or(high).toVar();
      // The two lower logs lie along x, the two upper ones across them.
      const end = select(high, flanks, ends).toVar(), mid = select(high, vec2(select(at.x.lessThan(8), float(4), float(12)), 6), vec2(select(at.z.lessThan(8), float(4), float(12)), 2)).toVar(), off = vec2(select(high, at.x, at.z), at.y).sub(mid).toVar(), way = select(high, at.z, at.x).toVar();
      const lengthwise = f.lessThan(int(2)).equal(low); put("bark", log.and(wall.or(lengthwise))); put("barkFlat", log.and(wall.or(lengthwise).not())); put("ringed", log.and(end)); put("coal", log.not());
      const grown = off.div(max(length(off), 0.3)).mul(0.9); d.lean.assign(select(log.and(end.not()), back(select(high, vec3(grown.x, grown.y, 0), vec3(0, grown.y, grown.x))).sub(n.mul(0.55)), vec3(0)));
      const burnt = smoothstep(6.2, 1.5, abs(way.sub(8))).mul(float(log)).toVar(); d.tint.mulAssign(mix(vec3(1), vec3(0.13, 0.12, 0.12), burnt)); const c = coals(q, lit), low2 = smoothstep(6.5, 3, abs(way.sub(8))).mul(smoothstep(6, 1, at.y)).mul(float(log));
      paint(c.color, float(log.not())); d.glow.assign(c.glow.mul(max(float(log.not()), low2.mul(0.35))));
    });
    on("brazier", () => {
      const bowl = top.and(max(abs(q.x.sub(8)), abs(q.z.sub(8))).lessThan(5.01)).and(q.y.lessThan(11.5)).toVar(), c = coals(q, lit); put("coal", bowl); paint(c.color, float(bowl)); d.metal.assign(select(bowl, vec2(0, 1), d.metal)); d.glow.assign(c.glow.mul(float(bowl)));
      const within = q.y.greaterThan(11).and(bowl.not()).and(wall).and(max(abs(q.x.sub(8)), abs(q.z.sub(8))).lessThan(5.02)); d.glow.addAssign(vec3(...EMBER).mul(0.5).mul(lit).mul(float(within)));
    });
    on("signal_flag", () => {
      const pole = at.x.lessThan(8.01).toVar(), band = smoothstep(0.55, 0.45, abs(at.y.sub(11.7))).toVar(); put("handle", pole); put("redCloth", pole.not()); paint(vec3(0.55, 0.52, 0.45), band.mul(float(pole.not()))); d.bump.x.assign(select(pole, float(0), sin(at.x.mul(1.5).add(at.y.mul(0.25)).sub(w.time.mul(2.1))).mul(0.35)));
    });
    on("waylamp_lit", () => {
      const off = max(abs(q.x.sub(8)), abs(q.z.sub(8))), lens = q.y.greaterThan(10.02).and(off.lessThan(3.1)), ring = abs(fract(length(vec2(p.x.sub(8), p.y.sub(12.5))).mul(0.8)).sub(0.5)); paint(vec3(0.6, 0.52, 0.4), float(lens)); smooth(0.12, float(lens)); d.metal.assign(select(lens, vec2(0, 1), d.metal)); d.glow.assign(select(lens, vec3(1, 0.86, 0.62).mul(smoothstep(0.1, 0.5, ring).mul(5).add(7)), vec3(0)));
    });
  }

  if (cut) {
    // Doors: a frame with two panels below, and above them four small openings to look through.
    for (const wood of ["oak", "birch", "spruce"] as const) if (has(cut, `${wood}_door`)) If(w.block.equal(id(`${wood}_door`)), () => {
      const high = w.variant.bitAnd(int(8)).notEqual(int(0)).toVar(), open = upper, flip = w.variant.bitAnd(int(16)).notEqual(int(0));
      // An open leaf stands on another side than it was hung on, see doorPart in shapes.ts.
      const side = select(open, select(f.equal(int(0)), int(2), select(f.equal(int(1)), int(3), select(f.equal(int(2)), int(1), int(0)))).bitXor(select(flip, int(1), int(0))), f).toVar(), broad = select(side.lessThan(int(2)), abs(n.x), abs(n.z)).greaterThan(0.5).toVar();
      const along = select(side.equal(int(0)), q.z, select(side.equal(int(1)), float(16).sub(q.z), select(side.equal(int(2)), float(16).sub(q.x), q.x))).toVar(), far = select(open, flip.not(), flip), g = vec2(select(far, float(16).sub(along), along), q.y).toVar();   // the hinge is at 16, the handle near 0
      const pane = min(max(abs(g.x.sub(5.4)).sub(1.75), abs(g.y.sub(5.6)).sub(1.9)), min(max(abs(g.x.sub(10.6)).sub(1.75), abs(g.y.sub(5.6)).sub(1.9)), min(max(abs(g.x.sub(5.4)).sub(1.75), abs(g.y.sub(10.8)).sub(1.9)), max(abs(g.x.sub(10.6)).sub(1.75), abs(g.y.sub(10.8)).sub(1.9))))).toVar();
      d.hole.assign(select(high.and(broad).and(pane.lessThan(0)), float(1), float(0)));
      if (only === "all") {
        const panel = min(max(abs(g.x.sub(5.2)).sub(2), abs(g.y.sub(7.6)).sub(5)), max(abs(g.x.sub(10.8)).sub(2), abs(g.y.sub(7.6)).sub(5))).toVar(), moulding = select(high, pane, panel).toVar(), line = smoothstep(0.6, 0.05, abs(moulding.sub(select(high, float(0.4), float(0))))).mul(float(broad)).toVar(); d.tint.mulAssign(line.mul(-0.5).add(1)); d.open.mulAssign(line.mul(-0.35).add(1));
        const hinge = max(abs(g.y.sub(select(high, float(13.4), float(2.6)))).sub(0.6), float(10.6).sub(g.x).add(abs(g.y.sub(select(high, float(13.4), float(2.6)))).mul(0.9))), plate = max(abs(g.x.sub(1.75)).sub(0.7), abs(g.y.sub(13.6)).sub(1.7)), knob = length(vec2(g.x.sub(1.75), g.y.sub(13.8))).sub(0.62).toVar(), fitted = select(high, hinge, min(hinge, plate)).toVar();
        d.piece.assign(select(broad.and(fitted.lessThan(0)), int(PIECE.iron), d.piece)); d.tint.mulAssign(select(broad.and(fitted.greaterThan(0)), smoothstep(0.5, 0, fitted).mul(-0.45).add(1), float(1))); d.tint.mulAssign(select(broad.and(high.not()), smoothstep(0.1, -0.2, knob).mul(0.9).add(1).mul(smoothstep(0.35, 0.05, abs(knob.sub(0.15))).mul(-0.5).add(1)), float(1)));
      }
    });
    If(w.block.equal(id("lily_pad")), () => {
      const m = w.uv.sub(0.5).toVar(), a = atan(m.y, m.x).add(w.own.x.add(w.own.z.mul(3)).mul(1.7)).toVar(), notch = abs(sin(a.mul(0.5))).mul(length(m)).lessThan(0.035).and(cos(a).greaterThan(0)); d.hole.assign(select(length(m).greaterThan(sin(a.mul(3)).mul(0.012).add(0.45)).or(notch).or(n.y.abs().lessThan(0.5)), float(1), float(0)));
    });
    if (stuff) If(w.block.equal(id("vines")), () => {
      // Two loose curtains of leafy sprays from the photo of birch leaves, and the strands they hang on.
      const cells = CARDS.birch_leaves.cells, best = vec4(0).toVar(), way = vec2(0).toVar(), whole = w.uv.add(vec2(w.own.x.add(w.own.z), w.own.y)).toVar();
      for (let k = 0; k < 3; k++) {
        const g = whole.mul(vec2(2, 1.7)).add(vec2(k * 0.37, k * 0.61)).toVar(), i = floor(g).toVar(), r = hash33(ivec3(vec3(i.x, i.y, k).add(4096.5))).toVar(), local = fract(g).sub(0.5).toVar(), a = r.x.sub(0.5).mul(1.3), s = vec2(local.x.mul(cos(a)).sub(local.y.mul(sin(a))), local.x.mul(sin(a)).add(local.y.mul(cos(a)))).mul(1.02).add(0.5).toVar();
        // Sprays hang, so their stems are at the top.
        const which = int(r.y.mul(3.99)), u = select(r.z.lessThan(0.5), s.x, s.x.oneMinus()), from = [0, 1, 2, 3].reduce((all: N, c) => select(which.equal(int(c)), vec2(cells[c].uv[0], cells[c].uv[1]), all), vec2(0)), c = stuff.cutout(int(CARDS.birch_leaves.layer), from.add(vec2(clamp(u, 0.01, 0.99), clamp(s.y.oneMinus(), 0.01, 0.99)).mul(0.5)), [w.dx.mul(1.02), w.dy.mul(0.87)]);
        const cover = select(s.x.greaterThan(0).and(s.x.lessThan(1)).and(s.y.greaterThan(0)).and(s.y.lessThan(1)), c.alpha, float(0)).toVar(); If(cover.greaterThan(CARD_CUT).and(best.w.lessThan(0.5)), () => { best.assign(vec4(c.albedo.mul(1 - k * 0.17), 1)); way.assign(c.normal.xy); });
      }
      const strand = min(abs(w.uv.x.sub(0.3).sub(sin(whole.y.mul(5)).mul(0.05))), abs(w.uv.x.sub(0.72).sub(sin(whole.y.mul(4.1).add(1)).mul(0.06)))).lessThan(0.011).toVar();
      d.hole.assign(select(best.w.greaterThan(0.5).or(strand), float(0), float(1))); d.over.assign(select(best.w.greaterThan(0.5), vec4(best.xyz.mul(vec3(0.8, 0.92, 0.8)), 1), vec4(0.06, 0.05, 0.028, 1))); d.rough.assign(vec2(0.6, 1)); d.bump.assign(way.mul(0.8));
    });
  }
  return d;
}
/** Blocks whose colour comes from a motif, not from a photo, when a bright spot of light meets them: light passes through their leaves. */
export const THIN: readonly string[] = ["vines", "lily_pad"];
