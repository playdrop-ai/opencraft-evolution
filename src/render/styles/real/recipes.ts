/**
 * Height recipes for every material family. Each recipe draws one seamless tile in the shader, once, at warm-up.
 * It returns vec4(height, tone, accent, roughness or cut-out coverage), all 0..1. `tone` picks a colour between a
 * block's darkest and lightest tone, so one recipe can serve several blocks and stays true to the shared palette.
 */
import { FERN_BOW, FERN_FRONDS, FERN_STEM } from "../../../art/motifs/plants";
import { FAN, RIBS, SCORES, SHELLS } from "../../../art/motifs/rock";
import { BLADES, COAL, TWIGS } from "../../../art/motifs/seams";
import { Fn, If, Loop, abs, atan, clamp, cos, dot, exp, float, floor, fract, hash33, int, ivec3, length, max, min, mix, pow, select, sin, smoothstep, sqrt, step, vec2, vec3, vec4, type N } from "./tsl";

const wrap = (c: N, p: N): N => c.sub(floor(c.div(p)).mul(p));
/** Random numbers for a cell, the same again one tile further on. */
const at = (c: N, p: N, seed: N | number): N => hash33(ivec3(vec3(wrap(c, p), float(seed)).add(0.5)));

const gnoise: N = Fn(([x, p, seed]: [N, N, N]) => {
  const i = floor(x), f = fract(x), u = f.mul(f).mul(f).mul(f.mul(f.mul(6).sub(15)).add(10));
  const corner = (a: number, b: number): N => { const g = at(i.add(vec2(a, b)), p, seed).xy.mul(2).sub(1); return dot(g, f.sub(vec2(a, b))); };
  return mix(mix(corner(0, 0), corner(1, 0), u.x), mix(corner(0, 1), corner(1, 1), u.x), u.y).mul(0.95).add(0.5);
}).setLayout({ name: "realNoise", type: "float", inputs: [{ name: "x", type: "vec2" }, { name: "p", type: "vec2" }, { name: "seed", type: "float" }] });

/** Nearest and second nearest feature point, plus two random numbers of the nearest cell. */
const cells: N = Fn(([x, p, seed]: [N, N, N]) => {
  const i = floor(x), f = fract(x), best = vec4(9, 9, 0, 0).toVar();
  Loop({ start: int(-1), end: int(1), condition: "<=", name: "cy" }, ({ cy }: { cy: N }) => {
    Loop({ start: int(-1), end: int(1), condition: "<=", name: "cx" }, ({ cx }: { cx: N }) => {
      const o = vec2(float(cx), float(cy)), r = at(i.add(o), p, seed).toVar();
      const d = length(o.add(r.xy.mul(0.86).add(0.07)).sub(f)).toVar();
      If(d.lessThan(best.x), () => { best.assign(vec4(d, best.x, r.z, fract(r.x.mul(71.3)))); }).ElseIf(d.lessThan(best.y), () => { best.y.assign(d); });
    });
  });
  return best;
}).setLayout({ name: "realCells", type: "vec4", inputs: [{ name: "x", type: "vec2" }, { name: "p", type: "vec2" }, { name: "seed", type: "float" }] });

/** One leaf around its middle. Returns vec4(roundness, shading of its two halves, rib, coverage). */
const oneLeaf: N = Fn(([d, angle, reach, girth, bend, belly]: [N, N, N, N, N, N]) => {
  const c = cos(angle), n = sin(angle), along = d.x.mul(c).add(d.y.mul(n)).div(reach).add(0.5).toVar(), t = clamp(along, 0, 1).toVar();
  const across = d.y.mul(c).sub(d.x.mul(n)).add(t.sub(0.5).mul(t.sub(0.5)).mul(bend)).toVar(), w = girth.mul(sin(pow(t, belly).mul(3.1416))).toVar();
  const inside = step(abs(across), w).mul(step(0, along)).mul(step(along, 1)), rib = smoothstep(0.16, 0.04, abs(across).div(max(girth, 1e-4)));
  const veins = abs(fract(t.mul(6).sub(abs(across).div(max(girth, 1e-4)).mul(0.9))).sub(0.5)).mul(2);
  return vec4(abs(across).div(max(w, 1e-4)).oneMinus(), step(0, across).mul(0.09).add(t.mul(0.12)).add(veins.mul(0.05)), rib, inside);
}).setLayout({ name: "realOneLeaf", type: "vec4", inputs: [{ name: "d", type: "vec2" }, { name: "angle", type: "float" }, { name: "reach", type: "float" }, { name: "girth", type: "float" }, { name: "bend", type: "float" }, { name: "belly", type: "float" }] });

/** Overlapping blades, straws, needles or leaves. Returns vec4(height, tone, share along the blade, coverage). */
const blades: N = Fn(([x, p, seed, shape, turn]: [N, N, N, N, N]) => {
  // shape: length, half width, bend, tip sharpness. turn: base angle, spread.
  const i = floor(x), f = fract(x), best = vec4(0).toVar();
  Loop({ start: int(-2), end: int(2), condition: "<=", name: "by" }, ({ by }: { by: N }) => {
    Loop({ start: int(-2), end: int(2), condition: "<=", name: "bx" }, ({ bx }: { bx: N }) => {
      const o = vec2(float(bx), float(by)), r = at(i.add(o), p, seed).toVar(), s = at(i.add(o), p, seed.add(17)).toVar();
      const angle = turn.x.add(r.z.sub(0.5).mul(turn.y)), c = cos(angle), n = sin(angle);
      const d = f.sub(o.add(r.xy)).toVar();
      const along = d.x.mul(c).add(d.y.mul(n)).div(shape.x.mul(s.x.mul(0.5).add(0.7))).add(0.5).toVar();
      const across = d.y.mul(c).sub(d.x.mul(n)).add(along.sub(0.5).mul(along.sub(0.5)).mul(shape.z).mul(s.y.sub(0.5))).toVar();
      const w = shape.y.mul(pow(clamp(along.mul(along.oneMinus()).mul(4), 0, 1), shape.w));
      const inside = step(abs(across), w).mul(step(0, along)).mul(step(along, 1));
      const ridge = abs(across).div(max(w, 1e-4)).oneMinus();
      const h = s.z.mul(0.5).add(along.mul(0.3)).add(ridge.mul(0.2)).mul(inside).toVar();
      If(h.greaterThan(best.x), () => { best.assign(vec4(h, s.x.mul(0.5).add(along.mul(0.35)).add(ridge.mul(0.15)), along, inside)); });
    });
  });
  return best;
}).setLayout({ name: "realBlades", type: "vec4", inputs: [{ name: "x", type: "vec2" }, { name: "p", type: "vec2" }, { name: "seed", type: "float" }, { name: "shape", type: "vec4" }, { name: "turn", type: "vec2" }] });

/** Whole leaves, each with its own tone and a pale rib. Returns vec4(height, tone, rib, coverage). */
const foliage: N = Fn(([x, p, seed, shape, turn]: [N, N, N, N, N]) => {
  // shape: length, half width, bend, how far the widest place sits from the stalk. turn: base angle, spread.
  const i = floor(x), f = fract(x), best = vec4(0).toVar();
  Loop({ start: int(-2), end: int(2), condition: "<=", name: "ly" }, ({ ly }: { ly: N }) => {
    Loop({ start: int(-2), end: int(2), condition: "<=", name: "lx" }, ({ lx }: { lx: N }) => {
      const o = vec2(float(lx), float(ly)), r = at(i.add(o), p, seed).toVar(), s = at(i.add(o), p, seed.add(17)).toVar();
      const leaf = oneLeaf(f.sub(o.add(r.xy)), turn.x.add(r.z.sub(0.5).mul(turn.y)), shape.x.mul(s.x.mul(0.45).add(0.75)), shape.y, shape.z.mul(s.y.sub(0.5)), shape.w).toVar();
      const h = s.z.mul(0.7).add(leaf.x.mul(0.3)).mul(leaf.w).toVar();
      If(h.greaterThan(best.x), () => { best.assign(vec4(h, s.y.mul(0.42).add(s.z.mul(0.3)).add(leaf.y), leaf.z, leaf.w)); });
    });
  });
  return best;
}).setLayout({ name: "realFoliage", type: "vec4", inputs: [{ name: "x", type: "vec2" }, { name: "p", type: "vec2" }, { name: "seed", type: "float" }, { name: "shape", type: "vec4" }, { name: "turn", type: "vec2" }] });

const v2 = (a: N | number, b?: N | number): N => vec2(a, b ?? a);
const noise = (uv: N, p: number, seed: number, q = p): N => gnoise(uv.mul(v2(p, q)), v2(p, q), float(seed));
function fbm(uv: N, p: number, octaves: number, seed: number, q = p): N {
  let sum: N = float(0), amp = 0.5, total = 0, a = p, b = q;
  for (let o = 0; o < octaves; o++) { sum = sum.add(noise(uv, a, seed + o, b).mul(amp)); total += amp; amp *= 0.5; a *= 2; b *= 2; }
  return sum.div(total);
}
const cell = (uv: N, p: number, seed: number, q = p): N => cells(uv.mul(v2(p, q)), v2(p, q), float(seed));
const blade = (uv: N, p: number, seed: number, len: number, width: number, bend: number, tip: number, angle: number, spread: number): N =>
  blades(uv.mul(p), v2(p), float(seed), vec4(len, width, bend, tip), vec2(angle, spread));
const leaves = (uv: N, p: number, seed: number, len: number, half: number, bend: number, belly: number, angle: number, spread: number): N =>
  foliage(uv.mul(p), v2(p), float(seed), vec4(len, half, bend, belly), vec2(angle, spread));
const bump = (d: N, r: N | number): N => sqrt(max(float(1).sub(d.div(r).mul(d.div(r))), 0));
const warpBy = (uv: N, p: number, amount: number, seed: number): N => uv.add(vec2(fbm(uv, p, 3, seed), fbm(uv, p, 3, seed + 40)).sub(0.5).mul(amount));
const ramp = (a: number, b: number, x: N): N => smoothstep(a, b, x);
const out = (h: N, tone: N, accent: N | number = 0, rough: N | number = 0.5): N => vec4(clamp(h, 0, 1), clamp(tone, 0, 1), accent, rough);

export interface Recipe {
  /** Metres covered by one tile. */
  span: number;
  /** Metres between the lowest and highest point. */
  depth: number;
  /** The fourth channel is a cut-out mask instead of roughness. */
  cutout?: boolean;
  /** Has beds that must stay level: the tile slides sideways only. */
  layered?: boolean;
  draw(uv: N): N;
}

/** Rows of blocks with random lengths and offsets: used by bricks, slabs and scales. Returns edge distances and randoms. */
function courses(uv: N, rows: number, cols: number, seed: number, stagger: number): { edge: N; r: N; f: N; id: N } {
  const y = uv.y.mul(rows), row = floor(y), rr = at(vec2(0, row), v2(1, rows), seed);
  const x = uv.x.mul(cols).add(wrap(row, float(2)).mul(stagger)).add(rr.x.mul(stagger === 0.5 ? 0.12 : 1));
  const col = floor(x), f = vec2(fract(x), fract(y)), r = at(vec2(col, row), v2(cols, rows), seed + 5);
  const edge = vec2(min(f.x, f.x.oneMinus()).div(cols / rows), min(f.y, f.y.oneMinus()));
  return { edge, r, f, id: vec2(col, row) };
}

const soil = (uv: N, wet: number): N => {
  const q = warpBy(uv, 6, 0.05, 3), lumps = fbm(q, 5, 5, 11), clod = cell(q, 24, 21), crumb = cell(q, 70, 31), stone = cell(uv, 11, 41);
  const isStone = step(0.72, stone.z), dome = bump(stone.x, stone.w.mul(0.16).add(0.16)).mul(isStone);
  const h = lumps.mul(0.55).add(ramp(0.75, 0.1, clod.x).mul(0.24)).add(ramp(0.7, 0.1, crumb.x).mul(0.12)).sub(0.08);
  const rooty = ramp(0.03, 0.0, abs(noise(q, 7, 61).sub(0.5))).mul(ramp(0.5, 0.65, noise(uv, 5, 62)));
  const stony = dome.greaterThan(0.02);
  return out(select(stony, max(h, dome.mul(0.4).add(0.34)), h.add(rooty.mul(0.1))), select(stony, stone.w.mul(0.3).add(0.62), lumps.mul(0.7).add(clod.z.mul(0.18)).add(crumb.w.mul(0.16)).sub(wet)), rooty.mul(0.5), select(stony, float(0.35), float(0.6)));
};
/** Old mud laid down in beds of uneven height. Few cracks run through a bed and none lines up with the next, or a cliff would look built. */
const slabs = (uv: N): N => {
  const bent = uv.y.add(fbm(uv, 2, 4, 5).sub(0.5).mul(0.1)).toVar(), y = bent.add(sin(bent.mul(6.2832)).mul(0.085)).add(sin(bent.mul(12.566).add(2)).mul(0.026)).toVar();
  const c = courses(vec2(uv.x.add(fbm(uv, 5, 3, 7).sub(0.5).mul(0.09)), y), 4, 2, 9, 1), chip = fbm(uv, 18, 4, 15).sub(0.5).toVar(), row = floor(y.mul(4)), bed = at(vec2(0, row), v2(1, 4), 19).toVar();
  const joint = at(vec2(c.id.x.add(step(0.5, c.f.x)), row), v2(2, 4), 21).toVar(), split = select(joint.x.greaterThan(0.5), c.edge.x.mul(2.2), float(1));
  const gap = ramp(0.0, 0.12, min(split, c.edge.y).add(chip.mul(0.16))).toVar(), thin = noise(vec2(uv.x, y), 4, 23, 40).mul(0.6).add(noise(vec2(uv.x, y), 6, 29, 90).mul(0.4)).toVar();
  // Each bed stands out by its own amount and rounds off below, so that light picks out ledges.
  const h = gap.mul(0.7).add(0.3).mul(bed.x.mul(0.46).add(c.r.x.mul(0.08)).add(0.26)).add(c.f.y.mul(0.08)).add(thin.sub(0.5).mul(0.14)).add(chip.mul(0.3)).toVar();
  return out(h, bed.y.mul(0.3).add(c.r.y.mul(0.1)).add(thin.mul(0.26)).add(fbm(uv, 7, 4, 33).mul(0.3)).sub(0.04).mul(gap.mul(0.4).add(0.6)), 0, bed.z.mul(0.25).add(0.42));
};
const plates = (uv: N, p: number, seed: number): N => {
  const q = warpBy(uv, 5, 0.06, seed), big = cell(q, p, seed + 1), small = cell(q, p * 3, seed + 2), grit = fbm(uv, 20, 4, seed + 3);
  const gap = ramp(0.01, 0.11, big.y.sub(big.x).add(grit.sub(0.5).mul(0.08))), crack = ramp(0.0, 0.05, small.y.sub(small.x));
  const h = gap.mul(big.z.mul(0.36).add(0.44)).sub(crack.oneMinus().mul(0.08).mul(step(0.45, big.w))).add(grit.sub(0.5).mul(0.2));
  return out(h, big.w.mul(0.4).add(grit.mul(0.5)).add(small.z.mul(0.1)).mul(gap.mul(0.5).add(0.5)), 0, big.z.mul(0.25).add(0.4));
};
const grain = (uv: N, along: number, across: number, seed: number): N => fbm(uv.add(vec2(fbm(uv, 3, 3, seed + 9).sub(0.5).mul(0.03), 0)), across, 4, seed, along);

/** Where a point lies along a bar and beside it, on a tile that repeats. `arm` runs from the middle of the bar to its end. Returns vec4(share along, distance beside, distance to the bar's line, distance past its ends). */
const barAt: N = Fn(([uv, mid, arm]: [N, N, N]) => {
  const d = fract(uv.sub(mid).add(0.5)).sub(0.5).toVar(), reach = length(arm).toVar(), dir = arm.div(reach).toVar();
  const along = dot(d, dir).toVar(), beside = d.y.mul(dir.x).sub(d.x.mul(dir.y)), t = clamp(along.div(reach), -1, 1).toVar();
  return vec4(t.mul(0.5).add(0.5), beside, length(d.sub(arm.mul(t))), abs(along).sub(reach));
}).setLayout({ name: "realBar", type: "vec4", inputs: [{ name: "uv", type: "vec2" }, { name: "mid", type: "vec2" }, { name: "arm", type: "vec2" }] });

/**
 * A mineral set into the common shale: where it lies (0..1), how high it stands, its tone and roughness. `near` runs from 0
 * to 1 toward its edge: there the rock sinks into a dark socket, so the mineral sits in the wall and does not hang on it.
 */
const setIn = (uv: N, on: N, high: N, tone: N, rough: N | number, near: N): N => {
  const host = slabs(uv), socket = near.mul(near).toVar();
  return vec4(mix(host.x.mul(socket.mul(-0.8).add(1)), clamp(high, 0, 1), on), mix(host.y.mul(socket.mul(-0.85).add(1)), clamp(tone, 0, 1), on), on, mix(host.w, float(rough), on));
};
/** The way from a place on the tile to a point given in blocks, in blocks. The tile is two blocks wide and repeats. */
const wayTo = (uv: N, x: number, y: number): N => fract(uv.sub(vec2(x / 2, y / 2)).add(0.5)).sub(0.5).mul(2);
// The shapes below are the ones every look draws; see src/art/motifs/seams.ts. Here they get depth and grain.
/** Coal lies in flat lenses that pinch out. Slanting cleats part each into blocks, and every block shines its own way. */
const coalBeds = (uv: N): N => {
  const best = float(-1).toVar(), above = float(0).toVar(), rag = fbm(uv, 24, 3, 354).sub(0.5).mul(0.05).toVar();
  for (const [cx, cy, long, thick] of COAL) {
    const p = wayTo(uv, cx, cy).toVar(), t = p.x.div(long).toVar(), a = t.mul(t).oneMinus().max(0).toVar(), up = p.y.sub(sin(p.x.mul(5).add(cy * 9)).mul(0.04)).toVar(), k = sqrt(a).mul(a.mul(0.5).add(0.5)).mul(thick).sub(abs(up)).sub(abs(t).sub(1).max(0).mul(long)).add(rag).toVar();
    above.assign(select(k.greaterThan(best), up, above)); best.assign(max(best, k));
  }
  const cleat = vec2(uv.x.mul(14).add(uv.y.mul(7)), uv.y.mul(16)).add(noise(uv, 14, 356).sub(0.5).mul(0.35)).toVar(), id = floor(cleat).toVar(), c = at(vec2(id.x, id.y), v2(14, 16), 355).toVar(), f = fract(cleat).toVar(), gap = min(min(f.x, f.x.oneMinus()), min(f.y, f.y.oneMinus()).mul(1.4)).toVar();
  const edge = ramp(0.035, 0.008, best).mul(ramp(0, 0.03, above));
  return setIn(uv, ramp(0, 0.014, best), c.x.mul(0.26).add(f.x.mul(c.y.sub(0.5)).mul(0.5)).add(0.5).sub(ramp(0.07, 0.0, gap).mul(0.2)), c.z.mul(c.z).mul(0.5).add(f.x.mul(0.12)).add(edge.mul(0.55)), c.y.mul(0.3).add(0.26), ramp(-0.1, 0, best));
};
/** Grown metal: trees that fork again and again, thick at the foot, with rounded limbs. */
const grownBranches = (uv: N): N => {
  const q = warpBy(uv, 9, 0.014, 361).toVar(), best = float(0).toVar(), lit = float(0).toVar(), near = float(9).toVar();
  for (const t of TWIGS) {
    const w = t.w / 4, b = barAt(q, vec2((t.ax + t.bx) / 4, (t.ay + t.by) / 4), vec2((t.bx - t.ax) / 4, (t.by - t.ay) / 4)).toVar(), h = b.z.div(w).toVar(), up = sqrt(max(h.mul(h).oneMinus(), 0)).mul(w * 9 + 0.5).toVar();
    const side = (t.bx - t.ax) * 0.8 + (t.by - t.ay) * 0.6 > 0 ? 1 : -1;
    lit.assign(select(up.greaterThan(best), b.y.div(w).mul(side * 0.42).add(0.36), lit)); best.assign(max(best, up)); near.assign(min(near, b.z.sub(w)));
  }
  const grit = fbm(uv, 30, 3, 363).toVar();
  return setIn(uv, ramp(0.1, 0.3, best), best.mul(0.62).add(0.36).add(grit.sub(0.5).mul(0.2)), lit.mul(1.35).sub(0.14).add(grit.sub(0.5).mul(0.9)).add(fbm(uv, 7, 3, 364).sub(0.5).mul(0.9)), grit.mul(0.4).add(0.3), ramp(0.05, 0, near));
};
/** Cooling iron parts in sheaves: flat blades that open from one foot like the sticks of a fan, each lit on one half. */
const crossedBlades = (uv: N): N => {
  const best = float(0).toVar(), face = float(0).toVar(), near = float(-9).toVar(), p = uv.mul(2).toVar();
  for (const l of BLADES) {
    const d = wayTo(uv, l.x + l.c * l.long / 2, l.y + l.s * l.long / 2).toVar(), along = d.x.mul(l.c).add(d.y.mul(l.s)).add(l.long / 2).toVar(), across = d.y.mul(l.c).sub(d.x.mul(l.s)).toVar(), w = min(along.div(l.long).mul(1.7), 1).mul(0.8).add(0.5).mul(l.w).toVar();
    const k = min(min(w.sub(abs(across)), along), float(l.long).sub(along).sub(across.mul(1.1)).mul(0.7)).toVar(), q = across.div(w.max(1e-3)).toVar(), up = ramp(0, 0.007, k).mul(abs(q).mul(-0.34).add(0.72 + l.id * 0.26)).toVar();
    face.assign(select(up.greaterThan(best), step(0, q).mul(0.42).add(l.id * 0.2 + 0.1).add(ramp(0.02, 0.006, k).mul(step(0, q)).mul(0.3)), face)); best.assign(max(best, up)); near.assign(max(near, k));
  }
  const brushed = noise(p.mul(0.5), 8, 371, 90);
  return setIn(uv, ramp(0.15, 0.4, best), best, face.add(brushed.sub(0.5).mul(0.2)), brushed.mul(0.25).add(0.2), ramp(-0.1, 0, near));
};
/** Violet stone in thin sheets, folded like cloth. A broad band runs on, a narrow one swells once and ends in the rock. */
const openFolds = (uv: N): N => {
  const q = uv.mul(2).toVar(), wobble = fbm(uv, 12, 2, 385).sub(0.5).mul(0.05), l = q.y.sub(q.x).add(sin(q.x.mul(Math.PI).add(0.2 * Math.PI)).mul(0.13)).add(sin(q.y.add(0.35).mul(6.2832)).mul(0.09)).add(sin(q.x.mul(2).add(0.35).mul(6.2832)).mul(0.05)).add(wobble).add(0.3).toVar();
  const lane = floor(l).toVar(), broad = step(wrap(lane, float(2)), 0.5), along = q.x.add(q.y).mul(Math.PI).toVar();
  const half = mix(sqrt(max(sin(along.add(2.6)).mul(0.9).add(0.3), 0)).mul(0.19), sin(along.add(0.6)).mul(0.075).add(0.25), broad).toVar(), t = l.sub(lane).sub(0.5).div(half.max(1e-3)).toVar();
  const count = select(half.greaterThan(0.18), float(3), float(2)), k = t.mul(0.5).add(0.5).mul(count).toVar(), f = fract(k).toVar(), n = at(vec2(floor(k).add(1), 0), v2(8, 1), 387).toVar(), grit = fbm(uv, 26, 3, 383).toVar(), gap = abs(t).oneMinus().mul(half).toVar(), here = step(0.04, half).toVar();
  const inside = ramp(0, 0.016, gap).mul(here), sheet = ramp(0.0, 0.12, f).mul(f.mul(0.45).add(0.5)).mul(ramp(1.0, 0.95, f)).toVar();
  return setIn(uv, inside.mul(ramp(0.1, 0.3, sheet)), sheet.mul(0.6).add(0.4), f.mul(f).mul(0.72).add(n.y.mul(0.14)).add(grit.mul(0.4)).sub(0.12), grit.mul(0.3).add(0.2), ramp(-0.11, 0, gap).mul(here));
};

/** Recipes by name. Blocks point at these from looks.ts. */
export const RECIPES = {
  soil: { span: 2, depth: 0.05, draw: (uv) => soil(uv, 0.02) },
  peat: { span: 2, depth: 0.055, draw: (uv) => {
    const lump = fbm(uv, 4, 5, 131).toVar(), clod = cell(warpBy(uv, 6, 0.06, 132), 9, 133).toVar(), round = ramp(0.75, 0.05, clod.x).toVar(), mat = blade(warpBy(uv, 5, 0.05, 134), 13, 135, 2.1, 0.035, 2.6, 0.6, 0.4, 5.5).toVar(), hair = blade(uv, 34, 137, 2, 0.05, 2, 0.6, 1.2, 6.2).toVar(), sprig = cell(uv, 17, 139);
    return out(lump.mul(0.52).add(round.mul(0.24)).add(mat.x.mul(0.13)).add(hair.x.mul(0.1)), lump.mul(0.34).add(round.mul(0.12)).add(mat.y.mul(0.34)).add(hair.y.mul(0.14)).add(clod.w.mul(0.08)), ramp(0.3, 0.16, sprig.x).mul(step(0.86, sprig.z)).mul(0.7), 0.72);
  } },
  /**
   * Ground in section: beds of plum earth and rust, one band of pebbles, pale root threads wandering down through them.
   * Accent is the share of rust, the fourth channel the share of pale matter (pebbles dark in tone, threads bright).
   */
  beds: { span: 2, depth: 0.075, layered: true, draw: (uv) => {
    const BEDS = 5, wavy = uv.y.add(fbm(uv, 2, 4, 501).sub(0.5).mul(0.1)), y = wavy.add(sin(wavy.mul(6.2832)).mul(0.045)).add(sin(wavy.mul(12.566).add(1)).mul(0.02)).toVar();
    const k = y.mul(BEDS).toVar(), id = wrap(floor(k), float(BEDS)).toVar(), f = fract(k).toVar(), r = at(vec2(0, id), v2(1, BEDS), 503).toVar(), is = (n: number): N => step(abs(id.sub(n)), 0.5);
    const rust = is(1).toVar(), stony = is(3).toVar(), crumb = cell(uv, 38, 507).toVar(), clod = cell(warpBy(uv, 6, 0.05, 509), 9, 511).toVar(), silt = fbm(uv, 9, 5, 513).toVar(), thin = noise(vec2(uv.x, y), 3, 517, 46).toVar();
    const part = ramp(0.0, 0.07, min(f, f.oneMinus()).add(silt.sub(0.5).mul(0.12))).toVar(), split = ramp(0.0, 0.06, clod.y.sub(clod.x).add(silt.sub(0.5).mul(0.05))).toVar();
    // Rust beds are hard and stand out in blocks; plum earth is soft and crumbles back.
    const hard = split.mul(0.14).add(0.58).add(clod.z.mul(0.12)), soft = r.y.mul(0.2).add(0.22).add(ramp(0.7, 0.1, crumb.x).mul(0.09)).add(silt.sub(0.5).mul(0.42));
    const h = mix(soft, hard, rust).mul(part.mul(0.45).add(0.55)).add(thin.sub(0.5).mul(0.07)).toVar(), tone = mix(r.z.mul(0.24).add(silt.mul(0.56)).add(crumb.w.mul(0.06)).add(0.02), clod.w.mul(0.14).add(thin.mul(0.2)).add(silt.mul(0.44)).add(0.08), rust).mul(part.mul(0.35).add(0.65)).toVar(), pale = float(0).toVar();
    for (const [n, seed, low, high] of [[11, 521, 0.026, 0.058], [21, 527, 0.012, 0.026]]) {
      const q = uv.x.mul(n), i = floor(q), a = at(vec2(i, 0), v2(n, 1), seed).toVar(), rad = a.z.mul(high - low).add(low), at2 = vec2(fract(q).sub(0.5).sub(a.x.sub(0.5).mul(0.3)).div(n).mul(2), f.sub(0.5).sub(a.y.sub(0.5).mul(n > 20 ? 0.8 : 0.45)).div(BEDS).mul(2)), dome = bump(length(at2.mul(vec2(0.8, 1))), rad).mul(stony).mul(step(0.3, fract(a.z.mul(7.3)))).toVar(), on = step(0.12, dome);
      h.assign(mix(h, max(h, dome.mul(0.5).add(0.36)), on)); tone.assign(mix(tone, a.y.mul(0.24).add(0.08).add(silt.mul(0.1)), on)); pale.assign(max(pale, on));
    }
    // Roots come down in a few loose bundles and leave most of the bank clean.
    const wander = warpBy(uv, 7, 0.07, 529).toVar(), bundle = fbm(uv, 3, 3, 533).toVar(), long = blade(wander, 3, 531, 1.7, 0.011, 1.6, 0.35, 1.57, 0.75).toVar(), fine = blade(wander, 6, 537, 1.5, 0.0085, 2.4, 0.35, 1.57, 1.9).toVar();
    const thread = max(long.w.mul(step(0.5, bundle)), fine.w.mul(step(0.6, bundle))).mul(pale.oneMinus()).toVar();
    h.addAssign(thread.mul(0.12)); tone.assign(mix(tone, float(0.62).add(silt.mul(0.3)), thread)); pale.assign(max(pale, thread.mul(0.5)));
    return vec4(clamp(h, 0, 1), clamp(tone, 0, 1), rust.mul(ramp(0.2, 0.5, part)), pale);
  } },
  /** The hem of the turf: three runners of moss plaited along the edge. v runs from the top edge down, one tile is the whole hem. */
  lip: { span: 1, depth: 0.05, draw: (uv) => {
    const best = vec3(0.1, 0.12, 0).toVar(), fuzz = fbm(uv, 40, 3, 541, 9).toVar();
    for (let i = 0; i < 3; i++) {
      const p = uv.x.mul(Math.PI * 2 * 4).add(noise(uv, 3, 543 + i, 1).sub(0.5).mul(1.4)).add(i * 2.0944), over = sin(p.mul(2)).mul(0.5).add(0.5), mid = sin(p).mul(0.24).add(0.5), d = abs(uv.y.sub(mid)).div(sqrt(cos(p).mul(cos(p)).mul(0.55).add(1))).toVar();
      const round = bump(d, 0.225), lay = abs(fract(uv.x.mul(46).add(uv.y.sub(mid).mul(cos(p)).mul(5.5)).add(i * 0.31)).sub(0.5)).mul(2), h = round.mul(0.42).add(over.mul(0.4)).add(lay.mul(0.09)).mul(step(d, 0.225)).toVar();
      best.assign(mix(best, vec3(h, round.mul(0.3).add(over.mul(0.22)).add(lay.mul(0.16)).add(fuzz.mul(0.2)).sub(0.06), 0), step(best.x, h)));
    }
    return out(best.x.add(fuzz.sub(0.5).mul(0.12)), best.y, 0, 0.6);
  } },
  /** Cushions of soft moss with short blades pushing through. */
  moss: { span: 2, depth: 0.07, draw: (uv) => {
    // Cushions of short, soft shoots. The shoots are fine strokes, thick on the domes and lost in the hollows.
    const q = warpBy(uv, 5, 0.09, 80), big = cell(q, 6, 81), small = cell(q, 14, 83), dome = ramp(0.8, 0.05, big.x).mul(0.55).add(ramp(0.75, 0.05, small.x).mul(0.45)).toVar(), fuzz = fbm(uv, 60, 3, 88).toVar(), frond = cell(warpBy(uv, 30, 0.012, 90), 56, 85);
    const a = blade(uv, 40, 86, 1.8, 0.1, 1.8, 0.6, 0.4, 6.2).toVar(), b = blade(uv, 62, 92, 1.9, 0.12, 1.4, 0.6, 1.9, 6.2).toVar(), shoot = max(a.x, b.x.mul(0.85)).toVar(), bud = cell(uv, 11, 89), bloom = ramp(0.07, 0.035, bud.x).mul(step(0.955, bud.z));
    return out(dome.mul(0.5).add(shoot.mul(0.3)).add(fuzz.mul(0.16)).add(ramp(0.6, 0.1, frond.x).mul(0.05)).add(bloom.mul(0.2)), dome.mul(0.32).add(max(a.y.mul(a.w), b.y.mul(b.w)).mul(0.3)).add(big.z.mul(0.14)).add(fuzz.mul(0.26)).sub(0.04), bloom, 0.62);
  } },
  /** Long dry meadow straw, combed roughly one way. */
  straw: { span: 2, depth: 0.08, draw: (uv) => {
    const a = blade(uv, 46, 91, 2.4, 0.075, 1.8, 0.7, 1.1, 2.6), b = blade(uv, 30, 95, 2.4, 0.06, 2.2, 0.8, 1.5, 3.2), low = fbm(uv, 6, 4, 97), top = max(a.x.mul(0.6), b.x.mul(0.85));
    const seed = step(0.8, b.z).mul(b.w).mul(step(0.62, b.y));
    return out(low.mul(0.25).add(top.mul(0.75)), select(b.x.mul(0.85).greaterThan(a.x.mul(0.6)), b.y.mul(0.75).add(0.25), a.y.mul(0.7).add(0.05)).mul(low.mul(0.5).add(0.72)), seed.mul(0.7), 0.6);
  } },
  /** Drifted snow: long smooth backs that the wind has combed one way, a crust that breaks in a few places, hardly any grain. */
  frost: { span: 4, depth: 0.075, draw: (uv) => {
    const bend = fbm(uv, 2, 3, 101).sub(0.5).mul(0.24).toVar(), back = fbm(uv, 2, 3, 103).toVar(), q = vec2(uv.x.add(bend), uv.y.add(bend.mul(0.5))), comb = noise(q, 3, 105, 13).mul(0.62).add(noise(q, 6, 107, 29).mul(0.38)).toVar();
    // A long rise on the windward side, a short fall behind.
    const wave = fract(uv.y.mul(5).add(fbm(uv, 3, 3, 109).mul(2.6))).toVar(), drift = select(wave.lessThan(0.78), smoothstep(0, 0.78, wave), smoothstep(1, 0.78, wave)).mul(ramp(0.36, 0.6, fbm(uv, 3, 3, 113))).toVar();
    const crust = ramp(0.6, 0.625, fbm(uv, 5, 5, 115)).toVar(), grain1 = noise(uv, 220, 117).sub(0.5);
    return out(back.mul(0.44).add(drift.mul(0.27)).add(comb.mul(0.2)).add(crust.mul(0.05)).add(grain1.mul(0.02)), back.mul(0.34).add(drift.mul(0.26)).add(comb.mul(0.24)).add(crust.mul(0.09)).add(grain1.mul(0.05)).add(0.12), 0, mix(float(0.62), float(0.42), crust));
  } },
  /** Wind ripples: a long back and a short slip face, forked by a warp. */
  ripple: { span: 4, depth: 0.06, draw: (uv) => {
    const bend = fbm(uv, 3, 3, 111).sub(0.5).mul(3.2).add(fbm(uv, 9, 3, 114).sub(0.5).mul(0.8)).toVar(), swell = fbm(uv, 3, 4, 117).toVar(), live = ramp(0.3, 0.62, fbm(uv, 4, 3, 118)).toVar();
    const crest = (n: number, s: number): N => { const t = fract(uv.y.mul(n).add(bend.mul(n / 22)).add(s)); return select(t.lessThan(0.72), pow(t.div(0.72), 1.35), t.oneMinus().div(0.28)); };
    const wide = crest(26, 0).toVar(), tight = crest(74, 0.3), grit = noise(uv, 240, 119).sub(0.5), grain1 = cell(uv, 150, 123), stone = cell(uv, 34, 125), pebble = bump(stone.x, stone.w.mul(0.12).add(0.08)).mul(step(0.965, stone.z)).toVar();
    return out(wide.mul(live.mul(0.34).add(0.14)).add(tight.mul(live.oneMinus().mul(0.09))).add(swell.mul(0.3)).add(grit.mul(0.12)).add(pebble.mul(0.4)), wide.mul(live).mul(0.16).add(swell.mul(0.46)).add(grit.mul(0.34)).add(grain1.w.sub(0.5).mul(0.22)).add(0.13).sub(pebble.mul(0.25)), step(0.95, grain1.z).mul(0.3).add(step(0.1, pebble).mul(0.45)), 0.5);
  } },
  /** The same sand cut open: sets of fine sloping layers, each planed off by the next, as wind lays them. */
  sandBeds: { span: 2, depth: 0.035, layered: true, draw: (uv) => {
    const y = uv.y.add(fbm(uv, 2, 3, 551).sub(0.5).mul(0.07)).toVar(), k = y.mul(5).add(uv.x.mul(6.2832).sin().mul(0.12)).toVar(), id = wrap(floor(k), float(5)).toVar(), f = fract(k).toVar(), r = at(vec2(0, id), v2(1, 5), 553).toVar();
    const way = select(r.x.greaterThan(0.45), float(1), float(-1)), c = uv.x.mul(way).mul(16).add(pow(f, 0.7).mul(9)).add(fbm(uv, 8, 2, 555).mul(0.7)).toVar(), i = floor(c), a = at(vec2(i, id), v2(16, 5), 557), b = at(vec2(i.add(1), id), v2(16, 5), 557), lam = mix(a.x, b.x, smoothstep(0, 1, fract(c))).toVar();
    // Packed grain: crumbs that break away in lumps, a few small stones, and only a breath of the layers between.
    const thin = noise(vec2(c.div(16), y), 16, 565, 40).toVar(), grit = noise(uv, 190, 559).sub(0.5), lump = fbm(uv, 9, 5, 561).toVar(), crumb = cell(warpBy(uv, 8, 0.03, 567), 26, 569), stone = cell(uv, 21, 563), pebble = bump(stone.x, stone.w.mul(0.1).add(0.07)).mul(step(0.95, stone.z)).toVar(), ledge = smoothstep(0, 0.35, f);
    return out(lam.mul(0.06).add(thin.mul(0.04)).add(lump.mul(0.5)).add(ledge.mul(0.07)).add(ramp(0.7, 0.1, crumb.x).mul(0.17)).add(grit.mul(0.1)).add(pebble.mul(0.3)), lam.mul(0.09).add(r.y.mul(0.3)).add(lump.mul(0.3)).add(thin.sub(0.5).mul(0.1)).add(grit.mul(0.3)).add(crumb.w.mul(0.08)).add(0.02), step(0.1, pebble).mul(0.4), 0.6);
  } },
  clay: { span: 2, depth: 0.03, draw: (uv) => {
    const q = warpBy(uv, 4, 0.1, 131), c = cell(q, 7, 133), s = cell(q, 19, 135), g = c.y.sub(c.x), gap = ramp(0.0, 0.055, g), fine = ramp(0.0, 0.05, s.y.sub(s.x)), silt = fbm(uv, 12, 5, 137);
    return out(gap.mul(0.72).add(ramp(0.3, 0.02, g).mul(gap).mul(0.12)).sub(fine.oneMinus().mul(0.14)).add(silt.sub(0.5).mul(0.12)), c.z.mul(0.24).add(silt.mul(0.6)).add(0.08).mul(gap.mul(0.55).add(0.45)), 0, silt.mul(0.4).add(0.25));
  } },
  slab: { span: 2, depth: 0.085, layered: true, draw: slabs },
  slabTop: { span: 2, depth: 0.05, draw: (uv) => plates(uv, 4, 141) },
  /** Soft beds of old sand, eaten at different speeds. */
  bands: { span: 2, depth: 0.09, layered: true, draw: (uv) => {
    const y = uv.y.add(fbm(uv, 2, 4, 151).sub(0.5).mul(0.075)).toVar(), k = y.mul(8).add(sin(y.mul(12.566)).mul(0.35)).toVar(), id = wrap(floor(k), float(8)).toVar(), f = fract(k).toVar(), r = at(vec2(0, id), v2(1, 8), 153).toVar(), thin = noise(vec2(uv.x, y), 3, 157, 70).toVar(), grit = fbm(uv, 26, 4, 161).toVar();
    const cream = step(0.62, r.x).toVar(), joint = cell(vec2(uv.x, y), 5, 165, 8), split = ramp(0.0, 0.05, joint.y.sub(joint.x).add(grit.sub(0.5).mul(0.05))).toVar(), part = ramp(0.0, 0.12, min(f, f.oneMinus()).add(grit.sub(0.5).mul(0.16))).toVar(), pits = cell(uv, 30, 159), pit = ramp(0.34, 0.1, pits.x).mul(step(0.62, pits.z)).toVar();
    const h = mix(r.y.mul(0.2).add(0.26), r.y.mul(0.1).add(0.68), cream).mul(part.mul(0.4).add(0.6)).mul(split.mul(0.18).add(0.82)).add(thin.sub(0.5).mul(0.22)).add(grit.sub(0.5).mul(0.24)).sub(pit.mul(cream.oneMinus()).mul(0.16));
    return out(h, mix(r.z.mul(0.28).add(0.12), float(0.76), cream).add(thin.sub(0.5).mul(0.42)).add(grit.sub(0.5).mul(0.3)).mul(part.mul(0.35).add(0.65)), step(abs(id.sub(5)), 0.5).mul(ramp(0.32, 0.4, f)).mul(ramp(0.68, 0.6, f)).mul(0.55), mix(float(0.62), float(0.42), cream));
  } },
  /** Chalk: soft white beds two hands high and fine blunt breaks. */
  chalk: { span: 2, depth: 0.06, layered: true, draw: (uv) => {
    const soft = fbm(warpBy(uv, 4, 0.08, 171), 4, 5, 173).toVar(), y = uv.y.add(fbm(uv, 2, 3, 175).sub(0.5).mul(0.07)).toVar(), k = y.add(sin(y.mul(6.2832)).mul(0.07)).mul(3).toVar(), id = wrap(floor(k), float(3)), f = fract(k).toVar(), r = at(vec2(0, id), v2(1, 3), 177).toVar(), part = max(ramp(0.0, 0.09, min(f, f.oneMinus()).add(soft.sub(0.5).mul(0.16))), ramp(0.42, 0.56, noise(uv, 4, 187))).toVar();
    const c = cell(warpBy(uv, 5, 0.06, 179), 5, 180, 7), g = c.y.sub(c.x), hair = ramp(0.0, 0.03, g).mul(step(0.35, c.w)).add(step(c.w, 0.35)).clamp(0, 1).toVar(), chip = fbm(uv, 16, 3, 183).toVar();
    const h = soft.mul(0.42).add(r.x.mul(0.18)).add(c.z.mul(0.1)).add(chip.mul(0.12)).mul(part.mul(0.3).add(0.7)).sub(hair.oneMinus().mul(0.14));
    return out(h, soft.mul(0.3).add(r.y.mul(0.16)).add(c.w.mul(0.08)).add(chip.mul(0.1)).add(0.42).mul(hair.mul(0.16).add(0.84)).mul(part.mul(0.12).add(0.88)), 0, 0.7);
  } },
  /** The ribbed scallops that lie in some blocks of chalk. `accent` is their cover: surface.ts lays them over the chalk of the place. */
  shells: { span: 2, depth: 0.06, draw: (uv) => {
    const chip = fbm(uv, 16, 3, 183).toVar(), best = float(-1).toVar(), rib = float(0).toVar(), far = float(0).toVar();
    for (const [x, y2, r2, aim] of SHELLS) {
      const p = wayTo(uv, x, y2).toVar(), d = length(p).toVar(), c2 = Math.cos(aim), s2 = Math.sin(aim), turn = abs(atan(p.y.mul(c2).sub(p.x.mul(s2)), p.x.mul(c2).add(p.y.mul(s2)))).toVar();
      const wave = abs(fract(turn.mul(RIBS / FAN).add(0.5)).mul(2).sub(1)).oneMinus().toVar(), k2 = min(wave.mul(0.07).add(0.93).mul(r2).sub(d), float(FAN).sub(turn).mul(d.max(0.02))).toVar();
      rib.assign(select(k2.greaterThan(best), wave, rib)); far.assign(select(k2.greaterThan(best), d.div(r2), far)); best.assign(max(best, k2));
    }
    best.addAssign(chip.sub(0.5).mul(0.012));
    const shell = ramp(0, 0.012, best).toVar(), rim = ramp(-0.05, -0.004, best).toVar(), swell = sin(far.mul(1.9).add(0.5));
    const h = mix(rim.mul(-0.3).add(0.45), swell.mul(0.4).add(rib.mul(0.34)).add(0.24).add(chip.mul(0.06)), shell);
    return out(h, mix(rim.mul(-0.3).add(0.62), rib.mul(0.62).add(0.34).add(chip.sub(0.5).mul(0.16)), shell), max(shell, rim.mul(0.75)), mix(float(0.7), float(0.42), shell));
  } },
  /** Cooled columns seen from the side, no two of one width. Each breaks at heights of its own, and shows a pale end there. */
  columns: { span: 2, depth: 0.09, draw: (uv) => {
    const x = uv.x.add(fbm(uv, 3, 3, 191, 1).sub(0.5).mul(0.05)).mul(6).add(sin(uv.x.mul(6.2832)).mul(0.36)).add(sin(uv.x.mul(6.2832 * 2).add(1.3)).mul(0.17)).toVar(), col = wrap(floor(x), float(6)), f = fract(x), r = at(vec2(col, 0), v2(6, 1), 193).toVar();
    const y = uv.y.mul(2).add(r.x.mul(2)).toVar(), n = at(vec2(col, floor(y)), v2(6, 6), 194).toVar(), up = fract(y).toVar(), joint = min(up, up.oneMinus()), face = sqrt(max(f.mul(f.oneMinus()).mul(4), 0)).toVar(), wear = fbm(uv, 14, 4, 195).toVar(), streak = fbm(uv, 40, 3, 197, 5);
    const end = ramp(0.9, 0.915, up.add(face.oneMinus().mul(0.05)).add(wear.sub(0.5).mul(0.04))).mul(ramp(1.0, 0.985, up)).toVar();
    return out(pow(face, 0.55).mul(n.y.mul(0.3).add(0.56)).mul(ramp(0.0, 0.035, joint.add(wear.sub(0.5).mul(0.03))).mul(0.45).add(0.55)).add(end.mul(0.16)).add(wear.sub(0.5).mul(0.18)), n.z.mul(0.32).add(streak.mul(0.42)).add(wear.mul(0.2)).add(end.mul(0.22)), end.mul(0.4), 0.5);
  } },
  columnTop: { span: 2, depth: 0.05, draw: (uv) => { const c = cell(uv, 7, 201), g = c.y.sub(c.x), w = fbm(uv, 16, 4, 203); return out(ramp(0.0, 0.09, g).mul(c.z.mul(0.3).add(0.5)).add(w.mul(0.2)), c.w.mul(0.4).add(w.mul(0.5)), 0, 0.5); } },
  /** A crust of pale ash that baked shut over its fire, scored in long lines that run from block to block, with raised, sooty lips. */
  crust: { span: 2, depth: 0.1, draw: (uv) => {
    const rough = fbm(uv, 12, 5, 217).toVar(), swell = fbm(uv, 3, 3, 219).toVar(), crack = cell(warpBy(uv, 6, 0.1, 211), 6, 213), hair = ramp(0.03, 0.0, crack.y.sub(crack.x)).mul(step(0.55, crack.z)), holes = cell(uv, 40, 215), pit = ramp(0.34, 0.12, holes.x).mul(step(0.8, holes.z)), best = float(-1).toVar();
    const q = warpBy(uv, 9, 0.03, 221).toVar();
    for (const [x0, y0, x1, y1, w0, w1] of SCORES) {
      const b = barAt(q, vec2((x0 + x1) / 4, (y0 + y1) / 4), vec2((x1 - x0) / 4, (y1 - y0) / 4)).toVar();
      best.assign(max(best, mix(float(w0 / 2), float(w1 / 2), b.x).mul(rough.mul(0.7).add(0.62)).sub(b.z)));
    }
    const hot = ramp(-0.001, 0.005, best).toVar(), lip = ramp(-0.03, -0.002, best).mul(hot.oneMinus()), soot = ramp(-0.05, -0.004, best).mul(rough.mul(0.8).add(0.4)).clamp(0, 1);
    const h = swell.mul(0.34).add(rough.mul(0.3)).add(0.18).sub(hair.mul(0.1)).sub(pit.mul(0.1)).add(lip.mul(0.26));
    return out(mix(h, float(0.04).add(rough.mul(0.1)), hot), rough.mul(0.5).add(swell.mul(0.35)).add(0.3).sub(hair.mul(0.18)).sub(pit.mul(0.15)).mul(soot.mul(0.7).oneMinus()), hot, 0.72);
  } },
  /** Petrified roots, plaited over each other. */
  roots: { span: 2, depth: 0.1, draw: (uv) => {
    const strand = (a: N, b: N, k: number, s: number): N => { const t = fract(a.mul(k).add(fbm(uv, 3, 3, s).sub(0.5).mul(1.8))); return sqrt(max(t.mul(t.oneMinus()).mul(4), 0)).mul(noise(vec2(a, b), 5, s + 4).mul(0.6).add(0.45)); };
    const a = strand(uv.x, uv.y, 6, 221), b = strand(uv.y, uv.x, 5, 231), fibre = fbm(uv, 30, 3, 241);
    return out(max(a, b.mul(0.92)).mul(0.86).add(fibre.sub(0.5).mul(0.16)), select(a.greaterThan(b), a.mul(0.4).add(0.2), b.mul(0.5).add(0.1)).add(fibre.mul(0.3)), 0, 0.45);
  } },
  /** Tall plates that lift at the edges and show copper underneath. */
  barkPlates: { span: 1, depth: 0.06, draw: (uv) => {
    const q = warpBy(uv, 4, 0.08, 251), c = cell(q, 6, 253, 2), g = c.y.sub(c.x), fib = grain(uv, 5, 34, 255), gap = ramp(0.02, 0.2, g.add(fib.sub(0.5).mul(0.14)));
    return out(gap.mul(c.z.mul(0.26).add(0.5)).add(fib.mul(0.26)), fib.mul(0.55).add(c.w.mul(0.32)).mul(gap.mul(0.65).add(0.35)), ramp(0.16, 0.06, g).mul(gap).mul(step(0.55, c.w)).mul(0.8), 0.6);
  } },
  /** Slow twisted ropes. */
  barkRopes: { span: 1, depth: 0.05, draw: (uv) => {
    const lean = fbm(uv, 2, 3, 261).sub(0.5).mul(1.6), t = fract(uv.x.mul(7).add(uv.y).add(lean)), rope = sqrt(max(t.mul(t.oneMinus()).mul(4), 0)), fib = grain(uv, 4, 44, 263), split = ramp(0.0, 0.06, abs(noise(uv, 9, 265, 2).sub(0.5)));
    return out(rope.mul(0.62).mul(split.mul(0.4).add(0.6)).add(fib.mul(0.3)), rope.mul(0.32).add(fib.mul(0.6)).add(0.02), 0, 0.6);
  } },
  /** Overlapping scales, ragged at the lower lip. */
  barkScales: { span: 1, depth: 0.05, draw: (uv) => {
    const q = warpBy(uv, 5, 0.06, 271), c = courses(q, 10, 5, 273, 0.5), rag = fbm(uv, 26, 3, 275), lip = c.f.y.add(abs(c.f.x.sub(0.5)).mul(0.5)).add(rag.sub(0.5).mul(0.5));
    const side = ramp(0.0, 0.12, c.edge.x.add(rag.sub(0.5).mul(0.1)));
    return out(ramp(1.25, 0.1, lip).mul(0.62).mul(side.mul(0.4).add(0.6)).add(c.r.x.mul(0.2)).add(rag.mul(0.16)), c.r.y.mul(0.42).add(rag.mul(0.5)).mul(side.mul(0.4).add(0.6)), 0, 0.55);
  } },
  /** Cut end of a log, drawn for exactly one block. */
  rings: { span: 1, depth: 0.012, draw: (uv) => {
    const p = uv.sub(vec2(0.53, 0.47)), r = length(p).add(fbm(uv, 4, 3, 281).sub(0.5).mul(0.07)), a = atan(p.y, p.x), wave = r.mul(15).add(noise(uv, 3, 285).mul(1.6)).add(sin(r.mul(31)).mul(0.35)), ring = abs(fract(wave).sub(0.5)).mul(2);
    const split = ramp(0.03, 0.0, abs(fract(a.mul(0.7958).add(noise(uv, 6, 283).mul(0.12))).sub(0.5))).mul(ramp(0.08, 0.35, r)).mul(step(0.4, noise(uv, 5, 287)));
    const rim = ramp(0.485, 0.5, max(abs(uv.x.sub(0.5)), abs(uv.y.sub(0.5))).add(fbm(uv, 9, 2, 289).sub(0.5).mul(0.05)));
    return out(ring.mul(0.24).add(0.6).sub(split.mul(0.6)), mix(ring.mul(noise(uv, 5, 286).mul(0.34)).add(0.1).add(r.oneMinus().mul(0.36)).add(noise(uv, 70, 288).mul(0.14)).sub(split.mul(0.4)), float(0), rim.mul(0.8)), 0, 0.5);
  } },
  /** Four planks a block, with end joints two blocks apart. */
  boards: { span: 2, depth: 0.016, draw: (uv) => {
    const c = courses(uv, 8, 1, 291, 0.5), shift = c.r.x.mul(7), g = grain(vec2(uv.y.add(shift), uv.x), 3, 46, 293), knot = cell(vec2(uv.x, uv.y.add(shift)), 5, 297, 8);
    const eye = ramp(0.3, 0.05, knot.x).mul(step(0.86, knot.z)), gap = min(ramp(0.0, 0.05, c.edge.y), ramp(0.0, 0.012, min(c.f.x, c.f.x.oneMinus())));
    const nail = ramp(0.09, 0.05, length(vec2(min(c.f.x, c.f.x.oneMinus()).mul(8).sub(0.16), abs(c.f.y.sub(0.5)).sub(0.24))));
    return out(gap.mul(0.72).add(g.mul(0.22)).sub(eye.mul(0.08)).sub(nail.mul(0.25)), g.mul(0.66).add(c.r.y.mul(0.36)).sub(eye.mul(0.4)).sub(0.04).mul(gap.mul(0.7).add(0.3)), nail, 0.5);
  } },
  /** Hand-hewn timber: shallow scallops from the adze, long checks along the grain. */
  beam: { span: 1, depth: 0.022, draw: (uv) => {
    const g = grain(uv, 3, 30, 301), cut = cell(uv, 5, 303, 9), check = ramp(0.0, 0.05, abs(noise(uv, 8, 305, 1).sub(0.5))), edge = min(uv.x, uv.x.oneMinus());
    return out(ramp(0.0, 0.05, edge).mul(0.55).add(cut.x.mul(0.22)).add(g.mul(0.18)).sub(check.oneMinus().mul(0.3)), g.mul(0.72).add(cut.z.mul(0.2)).mul(check.mul(0.4).add(0.6)), 0, 0.5);
  } },
  planed: { span: 1, depth: 0.008, draw: (uv) => { const g = grain(uv, 3, 34, 311); return out(g.mul(0.5).add(0.3), g.mul(0.85).add(fbm(uv, 4, 2, 315).mul(0.2)).sub(0.05), 0, 0.5); } },
  /** Broad leaves, rounded with a small notch. */
  leafBroad: { span: 1, depth: 0.1, cutout: true, draw: (uv) => { const a = leaves(uv, 7, 321, 1.3, 0.34, 0.9, 0.8, 0.7, 6.2), b = leaves(uv, 6, 325, 1.25, 0.33, 0.9, 0.8, 2.1, 6.2), l = select(b.x.greaterThan(a.x), b, a); return vec4(l.x, l.y.mul(0.9), l.z.mul(0.35), max(a.w, b.w)); } },
  leafNarrow: { span: 1, depth: 0.1, cutout: true, draw: (uv) => { const a = leaves(uv, 10, 331, 2.3, 0.15, 1.2, 0.8, 1.57, 1.1), b = leaves(uv, 8, 335, 2.3, 0.14, 1.4, 0.8, 1.45, 1.5), l = select(b.x.greaterThan(a.x), b, a); return vec4(l.x, l.y.mul(0.9), l.z.mul(0.3), max(a.w, b.w)); } },
  needles: { span: 1, depth: 0.12, cutout: true, draw: (uv) => { const a = blade(uv, 17, 341, 2.4, 0.07, 0.6, 0.4, 0.9, 1.7), b = blade(uv, 14, 345, 2.5, 0.075, 0.6, 0.4, 2.3, 1.7), c = blade(uv, 6, 349, 2.4, 0.06, 0.6, 0.2, 1.57, 0.8), up = b.x.greaterThan(a.x); const l = select(up, b, a); return vec4(max(l.x, c.x.mul(0.5)), l.y.mul(0.9), 0, max(max(a.w, b.w), c.w)); } },
  // Sprays for the leaf cards. The stalk enters at the bottom, the tip is at the top.
  spray: { span: 1, depth: 0.1, cutout: true, draw: (uv) => {
    const best = vec4(0).toVar(), stem = (t: N): N => vec2(sin(t.mul(3)).mul(0.05).add(0.5), t.mul(0.78).add(0.02));
    Loop({ start: int(0), end: int(34), name: "i" }, ({ i }: { i: N }) => {
      const r = hash33(ivec3(i, 571, 3)).toVar(), s = hash33(ivec3(i, 571, 8)).toVar(), t = float(i).add(r.x).div(34).toVar(), side = select(i.bitAnd(int(1)).equal(int(0)), float(1), float(-1));
      const spread = t.oneMinus().mul(0.75).add(0.35).mul(side).add(r.y.sub(0.5).mul(0.9)).toVar(), dir = vec2(sin(spread), cos(spread)).toVar(), out1 = r.z.mul(0.2).mul(t.mul(3.1416).sin().mul(0.8).add(0.2)).toVar(), long = s.x.mul(0.07).add(0.17);
      const mid = stem(t).add(dir.mul(long.mul(0.5).add(out1))), leaf = oneLeaf(uv.sub(mid), atan(dir.y, dir.x), long, s.y.mul(0.014).add(0.044), s.z.sub(0.5).mul(0.12), float(0.8)).toVar(), h = float(i).div(34).mul(0.45).add(s.z.mul(0.3)).add(leaf.x.mul(0.25)).mul(leaf.w).toVar();
      If(h.greaterThan(best.x), () => { best.assign(vec4(h, s.y.mul(0.4).add(t.mul(0.24)).add(leaf.y).add(0.02), leaf.z.mul(0.35), leaf.w)); });
    });
    const twig = step(abs(uv.x.sub(stem(uv.y.sub(0.02).div(0.78)).x)), uv.y.oneMinus().mul(0.008)).mul(step(uv.y, 0.8)).mul(best.w.oneMinus());
    return mix(best, vec4(0.1, 0.02, 0, 1), twig);
  } },
  strand: { span: 1, depth: 0.08, cutout: true, draw: (uv) => {
    const best = vec4(0).toVar();
    Loop({ start: int(0), end: int(9), name: "i" }, ({ i }: { i: N }) => {
      const r = hash33(ivec3(i, 581, 3)).toVar(), s = hash33(ivec3(i, 581, 8)).toVar(), end = r.x.mul(0.45).add(0.54).toVar(), x = float(i).add(0.5).div(9).mul(0.8).add(0.1).add(sin(uv.y.mul(r.y.mul(3).add(2)).add(r.z.mul(6))).mul(0.035)), d = uv.x.sub(x).toVar(), a = abs(d).toVar(), reach = float(0.052).mul(smoothstep(end, end.mul(0.6), uv.y).mul(0.7).add(0.3)).toVar();
      const k = uv.y.sub(a.mul(1.7)).mul(19).add(step(0, d).mul(0.5)).add(r.x).toVar(), f = fract(k), wide = sin(clamp(a.div(reach), 0, 1).mul(2.7).add(0.4)).mul(0.36), on = max(step(abs(f.sub(0.5)), wide).mul(step(a, reach)), step(a, 0.0045)).mul(step(uv.y, end)).toVar(), q = at(vec2(floor(k), float(i)), v2(64), 583);
      const h = s.x.mul(0.6).add(abs(f.sub(0.5)).oneMinus().mul(0.35)).mul(on).toVar();
      If(h.greaterThan(best.x), () => { best.assign(vec4(h, q.x.mul(0.36).add(s.y.mul(0.28)).add(uv.y.mul(0.16)).add(step(0, d).mul(0.07)), 0, 1)); });
    });
    return best;
  } },
  bough: { span: 1, depth: 0.08, cutout: true, draw: (uv) => {
    const best = vec4(0).toVar();
    Loop({ start: int(0), end: int(23), name: "i" }, ({ i }: { i: N }) => {
      const r = hash33(ivec3(i, 591, 3)).toVar(), last = i.equal(int(22)), t = float(i).div(22).mul(0.86).toVar(), side = select(i.bitAnd(int(1)).equal(int(0)), float(1), float(-1)), turn = select(last, float(0), side.mul(r.x.mul(0.25).add(0.72))), dir = vec2(sin(turn), cos(turn)).toVar();
      const long = select(last, float(0.94), t.oneMinus().mul(0.44).add(0.07).mul(r.y.mul(0.35).add(0.8))).toVar(), p = uv.sub(vec2(0.5, select(last, float(0.01), t.add(0.02)))).toVar(), s = dot(p, dir).toVar(), a = p.x.mul(dir.y).sub(p.y.mul(dir.x)).toVar(), droop = a.add(s.mul(s).mul(side).mul(0.25)).toVar(), b = abs(droop).toVar();
      const reach = float(0.048).mul(smoothstep(long, long.mul(0.7), s)).mul(smoothstep(-0.02, 0.05, s)).toVar(), comb = fract(s.sub(b.mul(0.85)).mul(52).add(step(0, droop).mul(0.5)).add(r.z)), on = max(step(abs(comb.sub(0.5)), float(0.3).sub(b.div(0.048).mul(0.12))).mul(step(b, reach)), step(b, 0.0055)).mul(step(0, s)).mul(step(s, long)).toVar();
      const h = r.z.mul(0.5).add(b.div(0.05).oneMinus().mul(0.3)).add(0.1).mul(on).toVar();
      If(h.greaterThan(best.x), () => { best.assign(vec4(h, r.y.mul(0.24).add(s.div(long).mul(0.34)).add(b.div(0.05).mul(0.24)).add(0.02), 0, 1)); });
    });
    return best;
  } },
  coalBeds: { span: 2, depth: 0.06, draw: coalBeds },
  grownBranches: { span: 2, depth: 0.085, draw: grownBranches },
  crossedBlades: { span: 2, depth: 0.085, draw: crossedBlades },
  openFolds: { span: 2, depth: 0.07, draw: openFolds },
  /** Dressed stone in running courses, no two faces alike. */
  brickLong: { span: 2, depth: 0.06, draw: (uv) => {
    const c = courses(warpBy(uv, 9, 0.014, 381), 8, 4, 383, 0.5), rag = fbm(uv, 20, 4, 385).toVar(), e = min(c.edge.x, c.edge.y).add(rag.sub(0.5).mul(0.16)).toVar(), on = ramp(0.045, 0.1, e).toVar(), belly = ramp(0.05, 0.2, e), pick = cell(uv, 40, 387), dent = ramp(0.34, 0.1, pick.x).mul(step(0.62, pick.z)).mul(on), tilt = c.f.x.sub(0.5).mul(c.r.y.sub(0.5)).add(c.f.y.sub(0.5).mul(c.r.z.sub(0.5))).mul(0.34), moon = cell(uv, 8, 389), chip = ramp(0.3, 0.22, moon.x).mul(step(0.8, moon.z)).mul(ramp(0.2, 0.1, e));
    return out(on.mul(c.r.x.mul(0.16).add(0.5)).add(belly.mul(0.12)).add(tilt.mul(on)).add(rag.mul(0.18)).sub(dent.mul(0.08)).sub(chip.mul(0.3)), mix(rag.mul(0.3).add(0.42), c.r.y.mul(0.52).add(rag.mul(0.4)).add(chip.mul(0.2)).sub(dent.mul(0.1)), on), on.oneMinus().mul(0.4), mix(float(0.85), c.r.z.mul(0.3).add(0.3), on));
  } },
  brickSmall: { span: 1, depth: 0.032, draw: (uv) => {
    const c = courses(warpBy(uv, 8, 0.01, 391), 8, 3, 393, 0.5), rag = fbm(uv, 20, 4, 395).toVar(), e = min(c.edge.x, c.edge.y).add(rag.sub(0.5).mul(0.1)).toVar(), on = ramp(0.06, 0.15, e).toVar(), soot = fbm(uv, 3, 3, 397), tilt = c.f.x.sub(0.5).mul(c.r.y.sub(0.5)).mul(0.3), pore = cell(uv, 44, 399);
    return out(on.mul(c.r.x.mul(0.2).add(0.52)).add(ramp(0.06, 0.4, e).mul(0.1)).add(tilt.mul(on)).add(rag.mul(0.18)).sub(ramp(0.3, 0.1, pore.x).mul(step(0.7, pore.z)).mul(0.12)), mix(float(0.78), c.r.y.mul(0.56).add(rag.mul(0.32)).add(soot.sub(0.5).mul(0.34)).add(0.02), on), 0, mix(float(0.85), c.r.z.mul(0.25).add(0.32), on));
  } },
  /** Glazed tile, one to a block: a teal ring in the middle, quarter rings that close with the tiles beside it. */
  tile: { span: 1, depth: 0.011, draw: (uv) => {
    const p = abs(uv.sub(0.5)), e = float(0.5).sub(max(p.x, p.y)), glaze = fbm(uv, 5, 4, 403), hand = fbm(uv, 7, 3, 405).sub(0.5).mul(0.016), line = (d: N, w: number): N => ramp(w, w * 0.72, abs(d.add(hand))), ring = max(line(length(p).sub(0.245), 0.036), line(length(p.sub(0.5)).sub(0.215), 0.036)), dot1 = ramp(0.052, 0.04, length(p).add(hand)), inlay = max(ring, dot1).toVar(), web = cell(uv, 9, 407), craze = ramp(0.0, 0.018, web.y.sub(web.x)).toVar(), on = ramp(0.008, 0.02, e).toVar();
    return out(on.mul(0.72).sub(inlay.mul(0.2)).add(fbm(uv, 16, 3, 409).mul(0.1)).sub(craze.oneMinus().mul(0.05)), glaze.mul(0.42).add(0.36).mul(on.mul(0.55).add(0.45)).sub(craze.oneMinus().mul(0.08)), inlay.mul(on), mix(float(0.34), float(0.2), inlay));
  } },
  /** Straw mat with a pattern of dyed strands: two stepped lozenges between a pair of teal lines. */
  weave: { span: 1, depth: 0.018, draw: (uv) => {
    const px = floor(uv.mul(12)).sub(5.5).toVar(), ring = abs(px.x.abs().sub(3).abs().add(px.y.abs()).sub(2.5)), dye = max(step(ring, 0.6), step(abs(px.y.abs().sub(4.5)), 0.5));
    const g = uv.mul(12), i = floor(g), f = fract(g), over = wrap(i.x.add(i.y), float(2)), a = select(over.greaterThan(0.5), f.x, f.y), b = select(over.greaterThan(0.5), f.y, f.x), strand = sqrt(max(a.mul(a.oneMinus()).mul(4), 0)), arch = b.mul(b.oneMinus()).mul(4), r = at(i, v2(12), 411);
    return out(strand.mul(arch.mul(0.5).add(0.4)), r.x.mul(0.25).add(strand.mul(0.4)).add(noise(uv, 90, 413).mul(0.3)), dye.mul(0.92), 0.6);
  } },
  /** Finer cloth with a coral stripe. */
  cloth: { span: 1, depth: 0.008, draw: (uv) => {
    const g = uv.mul(34), i = floor(g), f = fract(g), over = wrap(i.x.add(i.y), float(2)), a = select(over.greaterThan(0.5), f.x, f.y), b = select(over.greaterThan(0.5), f.y, f.x), strand = sqrt(max(a.mul(a.oneMinus()).mul(4), 0)), arch = b.mul(b.oneMinus()).mul(4), r = at(i, v2(34), 415), t = uv.x.mul(34).floor();
    return out(strand.mul(arch.mul(0.5).add(0.4)), r.x.mul(0.2).add(strand.mul(0.34)).add(fbm(uv, 4, 3, 417).mul(0.42)), step(abs(t.sub(8)), 1.5).add(step(abs(t.sub(25)), 0.6)).mul(0.9), 0.6);
  } },
  coil: { span: 1, depth: 0.03, draw: (uv) => {
    const row = uv.y.mul(9), t = fract(row), rope = sqrt(max(t.mul(t.oneMinus()).mul(4), 0)), tw = fract(uv.x.mul(16).add(t.mul(0.8)).add(floor(row).mul(0.37))), lay = sqrt(max(tw.mul(tw.oneMinus()).mul(4), 0));
    return out(rope.mul(0.7).add(lay.mul(0.25).mul(rope)), lay.mul(0.4).add(rope.mul(0.3)).add(noise(uv, 60, 421).mul(0.3)), step(abs(wrap(floor(row), float(9)).sub(6)), 0.5).mul(0.9), 0.6);
  } },
  /** Combed straw in four courses a tile. The stalks run straight down, thin and pale, and each course ends in a ragged lip over the next. */
  thatch: { span: 2, depth: 0.1, draw: (uv) => {
    const lane = floor(uv.x.mul(64)), lip = at(vec2(lane, 0), v2(64, 1), 433).x.mul(0.2).add(fbm(uv, 5, 3, 435, 2).mul(0.5)).toVar(), k = uv.y.mul(4).add(lip).toVar(), f = fract(k).toVar(), id = wrap(floor(k), float(4)).toVar();
    // f runs from the lip of a course up to where the next one covers it.
    const lean = fbm(vec2(uv.x, uv.y), 4, 3, 437).sub(0.5).mul(0.05), x = uv.x.add(lean).add(id.mul(0.37)), n = 72, q = x.mul(n), i = floor(q), a = at(vec2(i, id), v2(n, 4), 439).toVar(), u = fract(q).sub(0.5).abs().mul(2).toVar(), stalk = sqrt(max(u.mul(u).oneMinus(), 0)).toVar();
    const loose = blade(uv, 14, 441, 2.6, 0.034, 0.8, 0.3, 1.57, 0.55).toVar(), end = ramp(0.0, 0.07, f), lift = f.oneMinus().toVar();
    // A few knots of teal cord hold the courses down.
    const knot = float(0).toVar();
    for (const [x0, y0] of [[0.2, 0.11], [0.797, 0.172], [0.516, 0.39], [0.11, 0.61], [0.86, 0.86]]) {
      knot.assign(max(knot, ramp(1.0, 0.75, length(fract(uv.sub(vec2(x0, y0)).add(0.5)).sub(0.5).div(vec2(0.036, 0.015))))));
    }
    return out(mix(lift.mul(0.5).add(stalk.mul(0.2)).add(a.x.mul(0.14)).mul(end.mul(0.4).add(0.6)).add(loose.x.mul(0.16)), 0.8, knot), mix(a.y.mul(0.42).add(stalk.mul(0.16)).add(lift.mul(0.26)).add(0.14), loose.y.mul(0.3).add(0.66), loose.w.mul(0.75)).mul(ramp(1.0, 0.72, f).mul(0.5).add(0.5)), knot, 0.6);
  } },
  /** Beaten metal with soft dents and darker hollows. */
  beaten: { span: 1, depth: 0.006, draw: (uv) => { const c = cell(uv, 13, 441), s = fbm(uv, 7, 5, 443); return out(ramp(0.7, 0.0, c.x).oneMinus().mul(0.5).add(s.mul(0.3)), s.mul(0.7).add(c.z.mul(0.2)), ramp(0.6, 0.72, s).mul(0.4), s.mul(0.6).add(0.2)); } },
  paper: { span: 1, depth: 0.012, draw: (uv) => { const t = fract(uv.y.mul(16)), rib = ramp(0.16, 0.05, min(t, t.oneMinus())), fib = blade(uv, 30, 451, 2.4, 0.02, 2, 0.4, 0, 6.2); return out(rib.mul(0.6).add(0.2), fib.w.mul(0.14).add(fbm(uv, 6, 3, 455).mul(0.5)).add(0.3).sub(rib.mul(0.3)), rib.mul(0.5), 0.6); } },

  // Cards: one plant per block, root at the bottom.
  reed: { span: 1, depth: 0.03, cutout: true, draw: (uv) => reeds(uv) },
  bellcap: { span: 1, depth: 0.05, cutout: true, draw: (uv) => caps(uv) },
  thistle: { span: 1, depth: 0.05, cutout: true, draw: (uv) => { const s = stems(uv, 5, 491, 0.62, 0.02, 0.3, 0), out4 = s.toVar(); for (const [x, y, r] of [[0.3, 0.66, 0.13], [0.62, 0.78, 0.15], [0.76, 0.5, 0.1]]) { const p = uv.sub(vec2(x, y)), d = length(p), a = atan(p.y, p.x), hair = abs(fract(a.mul(5.1)).sub(0.5)).mul(2), on = step(d, float(r).mul(hair.mul(0.45).add(0.6))); out4.assign(mix(out4, vec4(d.div(r).oneMinus().mul(0.5).add(0.5), hair.mul(0.25).add(0.72), 0, 1), on)); } return out4; } },
  fern: { span: 1, depth: 0.04, cutout: true, draw: (uv) => fronds(uv) },
  berryBush: { span: 1, depth: 0.08, cutout: true, draw: (uv) => { const a = blade(uv, 8, 501, 1.2, 0.3, 0.6, 0.6, 1.2, 6.2), dome = step(length(vec2(uv.x.sub(0.5).mul(1.05), uv.y.mul(0.95))).add(noise(uv, 8, 503).mul(0.2)), 0.62), c = cell(uv, 7, 505), berry = step(c.x, 0.24).mul(step(0.62, c.z)).mul(dome); return vec4(mix(a.x, bump(c.x, 0.24), berry), mix(a.y.mul(0.85), bump(c.x, 0.24).mul(0.6).add(0.3), berry), berry, max(a.w.mul(dome), berry)); } },
  broom: { span: 1, depth: 0.08, cutout: true, draw: (uv) => { const a = blade(uv, 8, 501, 1.2, 0.3, 0.6, 0.6, 1.2, 6.2), dome = step(length(vec2(uv.x.sub(0.5).mul(1.05), uv.y.mul(0.5))).add(noise(uv, 8, 503).mul(0.2)), 0.62), c = cell(uv, 7, 505), berry = step(c.x, 0.24).mul(step(0.62, c.z)).mul(dome); return vec4(mix(a.x, bump(c.x, 0.24), berry), mix(a.y.mul(0.85), bump(c.x, 0.24).mul(0.6).add(0.3), berry), berry, max(a.w.mul(dome), berry)); } },
  lampwort: { span: 1, depth: 0.05, cutout: true, draw: (uv) => lamps(uv) },
  ladder: { span: 1, depth: 0.05, cutout: true, draw: (uv) => { const side = min(abs(uv.x.sub(0.16)), abs(uv.x.sub(0.84))), rung = abs(fract(uv.y.mul(4)).sub(0.5)).div(4), rope = step(side, 0.045), wood = step(rung, 0.035).mul(step(abs(uv.x.sub(0.5)), 0.42)), tw = fract(uv.y.mul(14).add(uv.x.mul(6))); return vec4(max(bump(side, 0.045).mul(rope), bump(rung, 0.035).mul(wood).mul(0.9)), mix(noise(uv, 40, 521).mul(0.5).add(0.3), tw.mul(0.5).add(0.3), rope), 0, max(rope, wood)); } },
} satisfies Record<string, Recipe>;
export type RecipeName = keyof typeof RECIPES;

/** Curved stems that rise from the bottom edge. */
function stems(uv: N, count: number, seed: number, height: number, width: number, bend: number, plume: number): N {
  const best = vec4(0).toVar();
  for (let i = 0; i < count; i++) {
    const r = hash33(ivec3(i, seed, 3)), s = hash33(ivec3(i, seed, 8)), top = float(height).mul(r.x.mul(0.45).add(0.55)), t = uv.y.div(top);
    const x = r.y.mul(0.6).add(0.2).add(s.x.sub(0.5).mul(bend).mul(t.mul(t))), d = abs(uv.x.sub(x)), w = float(width).mul(t.oneMinus().mul(0.85).add(0.15)).mul(s.z.mul(0.5).add(0.75));
    const head = plume > 0 ? step(0.74, t).mul(plume).mul(sin(clamp(t.sub(0.74).div(0.26), 0, 1).mul(Math.PI))) : float(0), full = w.add(head);
    const on = step(d, full).mul(step(t, 1)), h = s.y.mul(0.4).add(d.div(full.max(1e-3)).oneMinus().mul(0.5));
    best.assign(mix(best, vec4(h, t.mul(0.55).add(s.y.mul(0.35)), step(0.74, t).mul(plume > 0 ? 0.6 : 0), 1), on.mul(step(best.x, h))));
  }
  return best;
}
/** Ribbon reeds: broad leaves that arch over, and slim amber heads that stand above them. */
function reeds(uv: N): N {
  const best = vec4(0).toVar();
  for (let i = 0; i < 11; i++) {
    const r = hash33(ivec3(i, 601, 3)), s = hash33(ivec3(i, 601, 8)), way = r.z.sub(0.5).mul(2), top = r.x.mul(0.35).add(0.6), t = uv.y.div(top), x = r.y.mul(0.34).add(0.33).add(way.mul(0.42).mul(pow(clamp(t, 0, 1), 1.9))), slope = way.mul(0.42 * 1.9).mul(clamp(t, 0, 1)).div(top);
    const d = abs(uv.x.sub(x)).div(sqrt(slope.mul(slope).add(1))), w = float(0.03).mul(sin(clamp(t.mul(0.86).add(0.14), 0, 1).mul(3.1416)).mul(0.75).add(0.16)), on = step(d, w).mul(step(t, 1)), h = s.y.mul(0.45).add(d.div(w.max(1e-3)).mul(0.35)).add(0.1);
    best.assign(mix(best, vec4(h, t.mul(0.5).add(s.y.mul(0.3)).add(step(uv.x, x).mul(0.08)), 0, 1), on.mul(step(best.x, h))));
  }
  for (const [x0, lean, top] of [[0.42, -0.1, 0.9], [0.55, 0.12, 0.97], [0.5, 0.02, 0.78]]) {
    const t = clamp(uv.y.div(top), 0, 1), x = float(x0).add(float(lean).mul(t.mul(t))), d = abs(uv.x.sub(x)), stalk = step(d, 0.007).mul(step(uv.y, top - 0.04)), v = uv.y.sub(top - 0.2).div(0.2), ear = float(0.026).mul(sin(clamp(pow(clamp(v, 0, 1), 0.7), 0, 1).mul(3.1416))), scale = abs(fract(uv.y.mul(42).sub(d.mul(26))).sub(0.5)).mul(2);
    best.assign(mix(best, vec4(0.7, 0.5, 0, 1), stalk));
    best.assign(mix(best, vec4(bump(d, ear.add(1e-3)).mul(0.4).add(0.6), scale.mul(0.3).add(0.6), scale.mul(0.35).add(0.6), 1), step(d, ear).mul(step(0, v)).mul(step(v, 1))));
  }
  return best;
}
/** A tall stalk with three seed lamps that hang from bowed stems, each under a pointed green hood. */
function lamps(uv: N): N {
  const best = stems(uv, 9, 511, 0.34, 0.05, 0.62, 0).toVar(), mid = sin(uv.y.mul(5.2)).mul(0.03).add(0.49);
  best.assign(mix(best, vec4(0.62, uv.y.mul(0.25).add(0.2), 0, 1), step(abs(uv.x.sub(mid)), uv.y.mul(-0.007).add(0.016)).mul(step(uv.y, 0.93))));
  for (const [x, y, r, from] of [[0.21, 0.47, 0.115, 0.6], [0.78, 0.58, 0.125, 0.74], [0.38, 0.75, 0.085, 0.92]]) {
    const q = uv.sub(vec2(x, y)).div(r).toVar(), k = clamp(uv.x.sub(mid).div(float(x).sub(mid)), 0, 1).toVar();
    // The stem leaves the stalk upward and comes down over the lamp.
    const bow = mix(float(from), float(y + r * 1.35), k).add(k.mul(k.oneMinus()).mul(0.46)), on = step(abs(uv.y.sub(bow)), k.mul(0.022).add(0.013)).mul(step(0.002, k)).mul(step(k, 0.995));
    best.assign(mix(best, vec4(0.6, 0.42, 0, 1), on));
    const low = q.y.lessThan(0).select(q.y.div(1.6), q.y.div(1.05)), half = sqrt(clamp(low.mul(low).oneMinus(), 0, 1)).mul(0.86).toVar(), bulb = step(abs(q.x), half).mul(step(-1.6, q.y)).mul(step(q.y, 1.05));
    const round = clamp(q.x.div(half.max(1e-3)).pow(2).oneMinus(), 0, 1), rib = smoothstep(0.16, 0.0, abs(abs(q.x.div(half.max(1e-3))).sub(0.45))), heart = clamp(length(q.sub(vec2(0, -0.35)).mul(vec2(0.95, 0.62))).oneMinus(), 0, 1);
    best.assign(mix(best, vec4(round.mul(0.45).add(0.45), heart.mul(0.5).add(0.45), heart.mul(0.55).add(0.42).sub(rib.mul(0.16)), 1), bulb));
    const hood = step(abs(q.x), float(1.75).sub(q.y).mul(0.86)).mul(step(abs(sin(q.x.mul(3.6))).mul(0.34).add(0.24), q.y)).mul(step(q.y, 1.7)).mul(step(abs(q.x), 1.02));
    best.assign(mix(best, vec4(round.mul(0.3).add(0.6), q.y.mul(0.18).add(0.24), 0, 1), hood));
  }
  return best;
}
/** Hanging bells on bent stalks. */
function caps(uv: N): N {
  const best = vec4(0).toVar();
  for (const [x, y, w, lean] of [[0.3, 0.46, 0.17, -0.06], [0.63, 0.7, 0.21, 0.09], [0.8, 0.3, 0.12, 0.04], [0.47, 0.24, 0.1, -0.03]]) {
    const t = clamp(uv.y.div(y), 0, 1), sx = float(x).add(float(lean).mul(t.mul(t))), stalk = step(abs(uv.x.sub(sx)), float(0.017)).mul(step(uv.y, y));
    const p = uv.sub(vec2(x + lean, y)), v = p.y.div(w * 1.25).add(0.5), rim = sqrt(clamp(v.oneMinus(), 0, 1)).mul(0.72).add(exp(v.mul(-7)).mul(0.34)).mul(w), bell = step(abs(p.x), rim).mul(step(0, v)).mul(step(v, 1));
    const rib = abs(fract(p.x.div(rim.max(1e-3)).mul(2.5)).sub(0.5)).mul(2);
    best.assign(mix(best, vec4(0.4, 0.12, 0, 1), stalk));
    best.assign(mix(best, vec4(bump(abs(p.x), rim.add(1e-3)).mul(0.5).add(0.5), rib.mul(0.2).add(v.mul(0.5)).add(0.3), step(v, 0.12), 1), bell));
  }
  return best;
}
/** Broad toothed fronds in pairs, and in front of them one stem that curls over at the top. `accent` is the light in the tips. */
function fronds(uv: N): N {
  const best = vec4(0).toVar(), grain = noise(uv, 40, 531).toVar();
  FERN_FRONDS.forEach(({ foot, tip, wide, tone }, i) => {
    const ex = tip[0] - foot[0], ey = tip[1] - foot[1], long = Math.hypot(ex, ey), p = uv.sub(v2(foot[0], foot[1])).toVar(), t = clamp(dot(p, v2(ex, ey)).div(long * long), 0, 1).toVar();
    const d = p.sub(v2(ex, ey).mul(t)).sub(vec2(0, t.mul(t.oneMinus()).mul(4 * FERN_BOW))), across = d.y.mul(ex / long).sub(d.x.mul(ey / long)).toVar(), side = abs(across).toVar();
    // Teeth lean towards the tip, and a side rib runs out into each of them.
    const comb = fract(t.mul(9).sub(side.mul(16))).toVar(), w = t.mul(t.oneMinus()).mul(2.4).add(0.35).mul(pow(t, 5).oneMinus()).mul(wide).mul(comb.mul(0.3).add(0.78)).toVar(), k = side.div(w.max(1e-3)).toVar();
    const on = step(side, w).mul(step(1e-4, t)).mul(step(t, 0.995)), rib = max(smoothstep(0.007, 0.002, side), smoothstep(0.14, 0.02, comb).mul(0.5)), tipLight = smoothstep(0.8, 0.98, t);
    best.assign(mix(best, vec4(clamp(k.mul(k).oneMinus(), 0, 1).mul(0.25).add(0.25 + i * 0.05).add(rib.mul(0.12)), clamp(t.mul(0.24).add(tone * 0.6 + 0.12).add(rib.mul(0.22)).add(step(0, across).mul(0.08)).add(grain.sub(0.5).mul(0.12)).add(tipLight.mul(0.2)), 0, 1), tipLight, 1), on));
  });
  const n = FERN_STEM.length - 1, near = float(9).toVar(), way = float(0).toVar();
  for (let i = 0; i < n; i++) {
    const [ax, ay] = FERN_STEM[i], dx = FERN_STEM[i + 1][0] - ax, dy = FERN_STEM[i + 1][1] - ay, p = uv.sub(v2(ax, ay)), k = clamp(dot(p, v2(dx, dy)).div(dx * dx + dy * dy), 0, 1).toVar(), d = length(p.sub(v2(dx, dy).mul(k))).toVar();
    way.assign(select(d.lessThan(near), k.add(i).div(n), way)); near.assign(min(near, d));
  }
  const thick = way.mul(-0.018).add(0.034), curl = smoothstep(0.86, 1.0, way);
  best.assign(mix(best, vec4(bump(near, thick).mul(0.3).add(0.68), way.mul(0.5).add(0.16).add(grain.sub(0.5).mul(0.16)), curl, 1), step(near, thick)));
  return best;
}
export const RECIPE_NAMES = Object.keys(RECIPES) as RecipeName[];
