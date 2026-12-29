/**
 * Ore in the rock. The shader only works it out where the world marks a seam (`src/world/skin.ts`), and the block keeps its shape.
 *
 * Ore is lumps as large as a fist or a hand that sit in sockets of the rock. They come from one field in the world, not from a picture on each side: a lump goes on
 * round the edge of its block, no two blocks show the same ones, and they are there before any photo has arrived. A lump is ore or it is rock as a whole. That is
 * settled at its heart, by how close it lies to a vein, and veins lie so near to each other that one crosses every side of every block.
 *
 * Six ores, six habits: coal in flat black cakes, iron in rusty beads, copper in branches with green on them, gold in small nuggets with pale quartz around,
 * diamond in single cut stones, umbrite in bundles of leaning prisms. The palette follows the shared drawing with an allowance for warm underground light.
 *
 * Nothing is lit here. Facets lean the normal and lower the roughness, and the light of the style does the rest. Only what the art bible lets shine sends light.
 */
import type { Texture } from "three/webgpu";
import { CRYSTAL_GLOW } from "../../../../art/bible";
import { MINERALS } from "../../../../world/matter";
import { TILES, type Stuff, type TileName } from "../stuff";
import {
  If, Loop, abs, cameraPosition, clamp, cos, dot, float, floor, fract, hash33, int, ivec3, length, linear, max, min, mix,
  normalize, sign, sin, smoothstep, texture, vec2, vec3, vec4, type N,
} from "../tsl";
import { bits } from "./shape";
import type { SheetPixel } from "./sheets";

/** The seams of ore by the number of the mineral in the skin. The fourth is glowing crystal, which is drawn here (`prisms`) and has no picture. */
const SEAMS = {
  none: null, coal_ore: "ore_coal", copper_ore: "ore_copper", iron_ore: "ore_iron",
  glow_crystal: null, umbrite_ore: "ore_umbrite", gold_ore: "ore_gold", diamond_ore: "ore_diamond",
} as const satisfies Record<(typeof MINERALS)[number], TileName | null>;
export const ORES = MINERALS.map((key) => SEAMS[key]);
const CRYSTAL = MINERALS.indexOf("glow_crystal");

type Three = readonly [number, number, number];
/** How one ore grows. */
export interface Habit {
  /** Lit, plain and shaded faces based on the shared drawing (src/art/tiles/rock.ts). */
  tones: readonly [string, string, string];
  /** Lumps to a metre along the lie of the rock, across it, and through it. */
  per: Three;
  /** How far from a vein a lump may still be ore, 0 to 1.5. */
  much: number;
  /** 1 breaks along flat planes, 0 is round like a bead. */
  cut: number;
  /** 1: flat along the lump, as a prism is. */
  prism: number;
  /** How far its faces lean. */
  steep: number;
  rough: number; metal: number;
  /** How much of its shaded part is tarnish: dull, and no metal. */
  tarnish: number;
  /** 1: light goes in and comes back from inside, more from one side than from another. */
  clear: number;
  /** What it makes of the rock close around it, factors for its colour. */
  halo: Three;
}
export const HABITS: Partial<Record<(typeof MINERALS)[number], Habit>> = {
  coal_ore: { tones: ["#4c4c50", "#2c2c30", "#1b1b1e"], per: [3.3, 6.6, 3.6], much: 0.62, cut: 0.9, prism: 0, steep: 0.5, rough: 0.36, metal: 0, tarnish: 0, clear: 0, halo: [0.62, 0.62, 0.63] },
  copper_ore: { tones: ["#e8936a", "#c9683f", "#4f9a7c"], per: [3.0, 6.4, 6.0], much: 0.62, cut: 0.15, prism: 0, steep: 0.9, rough: 0.4, metal: 0.85, tarnish: 1, clear: 0, halo: [0.72, 1.02, 0.86] },
  iron_ore: { tones: ["#e6c3a6", "#cf9f7c", "#ab7b5b"], per: [5.0, 5.6, 5.0], much: 0.62, cut: 0, prism: 0, steep: 0.9, rough: 0.6, metal: 0, tarnish: 0, clear: 0, halo: [1.12, 0.78, 0.56] },
  umbrite_ore: { tones: ["#e0b8ff", "#a565e8", "#6a34b0"], per: [5.8, 2.5, 6.2], much: 0.62, cut: 1, prism: 1, steep: 0.85, rough: 0.16, metal: 0, tarnish: 0, clear: 1, halo: [0.84, 0.76, 1.04] },
  gold_ore: { tones: ["#fdf08a", "#f2cb3b", "#c99526"], per: [6.2, 6.8, 6.2], much: 0.6, cut: 0.35, prism: 0, steep: 0.9, rough: 0.27, metal: 0.85, tarnish: 0, clear: 0, halo: [1.9, 1.86, 1.76] },
  // Colour the transmission more blue so that diamonds still read as cyan under amber lamps and lava.
  diamond_ore: { tones: ["#93e8ff", "#27b3ff", "#1179cb"], per: [4.5, 4.9, 4.5], much: 0.58, cut: 1, prism: 0, steep: 0.9, rough: 0.09, metal: 0, tarnish: 0, clear: 1, halo: [0.8, 0.88, 0.92] },
};
/** Radiance of what shines by itself, for a strength of 1. Umbrite lights its surroundings (`blocks.ts`). Diamond does not, it only never goes quite out. */
const SHINES = { umbrite_ore: 0.42, diamond_ore: 0.07 } as const;

/** Three axes that stand upright on each other and along none of the world, so that the net of lumps never lies along a wall: the first and the third nearly level, the second nearly upright. */
const LIE: readonly Three[] = ((): Three[] => {
  const unit = (v: Three): Three => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; }, a = unit([0.9, 0.22, -0.38]), near: Three = [-0.17, 0.95, 0.26], on = a[0] * near[0] + a[1] * near[1] + a[2] * near[2], b = unit([near[0] - a[0] * on, near[1] - a[1] * on, near[2] - a[2] * on]);
  return [a, b, [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]];
})();
/** Veins to a metre along each axis of the world. A side of a block is crossed by the sum of two of these: 1.3 veins at least. */
export const VEINS: Three = [0.583, 1, 0.764];
/** Share of a side that ore covers in the end. From far away, where no lump can be told from the next, this much of its colour stays. */
const COVER = 0.25;

/** The two nearest hearts of a scatter of points: the way to each, a number of each, and which way the plane between them faces. */
function lumps(at: N): { a: N; b: N; idA: N; idB: N; across: N } {
  const from = floor(at.sub(0.5)).toVar(), near1 = float(9).toVar(), near2 = float(9).toVar(), a = vec3(0).toVar(), b = vec3(0).toVar(), idA = vec3(0).toVar(), idB = vec3(0).toVar();
  // Hearts keep to the middle of their cells, so that one beyond the eight asked here is hardly ever nearer than they are.
  Loop({ start: int(0), end: int(8), name: "l" }, ({ l }: { l: N }) => {
    const box = from.add(vec3(l.bitAnd(int(1)), l.shiftRight(int(1)).bitAnd(int(1)), l.shiftRight(int(2)))).toVar(), r = hash33(ivec3(box.add(4096.5))).toVar(), to = box.add(r.mul(0.56).add(0.22)).sub(at).toVar(), far = to.length().toVar();
    If(far.lessThan(near1), () => { near2.assign(near1); b.assign(a); idB.assign(idA); near1.assign(far); a.assign(to); idA.assign(r); }).ElseIf(far.lessThan(near2), () => { near2.assign(far); b.assign(to); idB.assign(r); });
  });
  return { a, b, idA, idB, across: normalize(b.sub(a).add(1e-4)).toVar() };
}
/** A bed of crystals: numbers of the one that fills this place, and how far off its nearest neighbour begins, 0 at the gap between two. */
function prisms(at: N): { id: N; gap: N } {
  const from = floor(at.sub(0.5)).toVar(), first = float(9).toVar(), second = float(9).toVar(), id = vec3(0).toVar();
  Loop({ start: int(0), end: int(8), name: "c" }, ({ c }: { c: N }) => {
    const box = from.add(vec3(c.bitAnd(int(1)), c.shiftRight(int(1)).bitAnd(int(1)), c.shiftRight(int(2)))).toVar(), r = hash33(ivec3(box.add(4096.5))).toVar(), to = box.add(r.mul(0.7).add(0.15)).sub(at).toVar();
    // Flat sides, not round ones: distance is taken along the axes of the crystal as much as straight.
    const far = max(max(abs(to.x), abs(to.y)), abs(to.z)).mul(0.6).add(to.length().mul(0.5)).sub(r.x.mul(0.16)).toVar();
    If(far.lessThan(first), () => { second.assign(first); first.assign(far); id.assign(r); }).ElseIf(far.lessThan(second), () => { second.assign(far); });
  });
  return { id, gap: second.sub(first).toVar() };
}

interface Rock {
  color: N; rough: N; metal: N; open: N; glow: N; tilt: N;
}
interface Projection {
  uv: N; dx: N; dy: N; right: N; up: N;
}
/** `aside`: how far the relief pushes what is seen along the wall, in the world. `pixel`: metres from one pixel to the next. */
interface Sample {
  A: Projection; move: N; aside: N; pixel: N; patch: N; fine: N; N0: N;
  wp: N; look: N; dist: N; share: N; words: N;
}

/** Apply the ore to the existing rock and return the change to its surface normal. */
export function mineralSurface(p: SheetPixel, maps: Stuff, noise: Texture, stone: Rock, sample: Sample): N {
  const { color, rough, metal, open, glow } = stone;
  const { A, move, aside, pixel, patch, fine, N0, wp, look, dist, share, words } = sample;
  const ore = int(bits(words.x, 23, 7)).toVar(), lean = vec3(0).toVar(), tangent = p.tangent.toVar(), bitangent = p.bitangent.toVar();
  // How far it is to where the mineral ends, in blocks, round at the corners. Over edges beyond which it goes on nothing is counted.
  const bit = (w: N, at: number): N => float(bits(w, at, 1)), past = vec4(bit(words.x, 30), bit(words.x, 31), bit(words.z, 30), bit(words.z, 31)).toVar();
  const endAt = (s: N): N => float(0.5).sub(vec2(0.5).sub(min(s.add(past.xz), s.oneMinus().add(past.yw))).max(0).length()), end = float(1).toVar();
  If(ore.greaterThan(int(0)), () => { end.assign(endAt(share)); });
  If(ore.greaterThan(int(0)).and(ore.notEqual(int(CRYSTAL))), () => {
    const pale = vec3(0).toVar(), body = vec3(0).toVar(), deep = vec3(0).toVar(), per = vec3(1).toVar(), halo = vec3(1).toVar(), self = vec3(0).toVar(), grows = vec4(0).toVar(), skin = vec4(0).toVar(), layer = int(0).toVar();
    MINERALS.forEach((key, i) => {
      const h = HABITS[key], tile = SEAMS[key]; if (!h || !tile) return; const [lit, plain, shaded] = h.tones.map((c) => vec3(...linear(c).map((v) => Math.min(v, 0.9))));
      If(ore.equal(int(i)), () => {
        pale.assign(lit); body.assign(plain); deep.assign(shaded); per.assign(vec3(...h.per)); halo.assign(vec3(...h.halo)); grows.assign(vec4(h.much, h.cut, h.prism, h.steep)); skin.assign(vec4(h.rough, h.metal, h.tarnish, h.clear)); layer.assign(int(TILES[tile].layer));
        if (key in SHINES) { const { color: c, strength } = CRYSTAL_GLOW[key as keyof typeof SHINES], own = linear(c), top = Math.max(...own); self.assign(vec3(...own.map((v) => (v / top) * strength * SHINES[key as keyof typeof SHINES]))); }
      });
    });
    const [much, cut, prism, steep] = [grows.x, grows.y, grows.z, grows.w], [e0, e1, e2] = LIE.map((v) => vec3(...v));
    const q = p.flat.add(aside).toVar(), at = vec3(dot(q, e0), dot(q, e1), dot(q, e2)).mul(per).toVar();
    /** From the net of lumps back to metres in the world. */
    const world = (v: N): N => { const w = v.div(per).toVar(); return e0.mul(w.x).add(e1.mul(w.y)).add(e2.mul(w.z)); };
    /** How far a place lies from the nearest vein, 0 to 1 halfway to the next. */
    const vein = (c: N): N => abs(fract(dot(c, vec3(...VEINS)).add(sin(c.x.mul(1.7).add(sin(c.z.mul(1.1)).mul(1.3))).mul(0.11)).add(sin(c.y.mul(2.3).add(c.z.mul(0.9))).mul(0.08))).sub(0.5)).mul(2);
    /** Whether a lump is ore. Asked at its heart, so that every pixel of it gets the same answer. None sits across the line where the ore ends. */
    const isOre = (id: N, to: N): N => { const off = world(to).toVar(), way = off.add(aside).toVar(); return smoothstep(0.02, -0.02, vein(q.add(off)).add(id.z.mul(0.5)).sub(much)).mul(smoothstep(0.045, 0.085, endAt(share.add(vec2(dot(way, tangent), dot(way, bitangent))).toVar()))); };
    const near = lumps(at), own = isOre(near.idA, near.a).toVar(), beside = isOre(near.idB, near.b).toVar();
    // Metres to the plane where this lump meets the next one. Beads and branches have a wavering outline, crystals a straight one.
    const rim = near.a.add(near.b).mul(0.5).dot(near.across).div(max(length(near.across.mul(per)), 1e-3)).toVar(), waver = fine.r.sub(0.5).mul(cut.oneMinus()).mul(0.02);
    // Too far away to tell one lump from the next, a mean of them is left. So nothing flickers.
    const blur = smoothstep(0.02, 0.08, pixel).toVar(), soft = max(pixel.mul(0.75), 0.0015).toVar(), gap = mix(float(0.01), float(0.0025), beside).toVar();
    const hit = mix(own.mul(smoothstep(gap.sub(soft), gap.add(soft), rim.add(waver))), smoothstep(0, 0.12, end).mul(COVER), blur).toVar();

    // The rock around a lump: a dark socket a finger wide, and as far as a hand what the ore has stained.
    const outside = beside.mul(own.oneMinus()).mul(blur.oneMinus()).toVar(), socket = smoothstep(0.022, 0.003, rim).mul(outside).toVar();
    color.mulAssign(mix(vec3(1), halo, smoothstep(0.07, 0.008, rim.add(waver.mul(1.5))).mul(outside).mul(0.75))); color.mulAssign(socket.mul(-0.26).add(1)); open.mulAssign(socket.mul(-0.45).add(1));

    // The lump itself, seen from its heart: flat faces that meet in edges, or a round back.
    const here = world(near.a).negate().toVar(), mean = dot(per, vec3(1 / 3)).mul(1.6).toVar(), on = vec2(dot(here, A.right), dot(here, A.up)).mul(mean).toVar();
    const turn = near.idA.y.mul(Math.PI * 2).toVar(), stem = vec2(dot(e1, A.right), dot(e1, A.up)).toVar(), way = normalize(mix(vec2(cos(turn), sin(turn)), vec2(stem.y, stem.x.negate()), prism).add(1e-4)).toVar(), side = vec2(way.y.negate(), way.x).toVar();
    const lies = vec2(dot(on, way), dot(on, side).mul(prism.mul(-0.7).add(1))).toVar(), from = abs(lies).toVar(), edge = max(pixel.mul(mean), 0.02).toVar(), table = near.idA.x.mul(0.22).add(prism.mul(-0.16)).add(0.34).toVar();
    const top = smoothstep(table.add(edge), table.sub(edge), max(from.x, from.y)).toVar(), crown = mix(vec2(0, sign(lies.y)), vec2(sign(lies.x), 0), smoothstep(edge.negate(), edge, from.x.sub(from.y))).toVar();
    const facet = mix(way.mul(crown.x).add(side.mul(crown.y)).mul(0.9), near.idA.xy.sub(0.5).mul(0.5), top), leans = mix(on.mul(0.9), facet, cut).mul(steep).toVar();
    lean.assign(A.right.mul(leans.x).add(A.up.mul(leans.y)).mul(hit).mul(blur.oneMinus()));
    // The grain of the rock around it does not go on over a clean face.
    stone.tilt.mulAssign(hit.mul(cut.mul(0.6).add(0.3)).oneMinus());

    // One face pale, most plain, some dark, as in the drawing. In a clear stone that changes as one walks by, for light comes back from inside only one way. It is part of
    // its colour and not light, so in the dark it is dark.
    const inside = abs(dot(normalize(look.add(normalize(N0.add(lean)).mul(0.7))), normalize(near.idA.sub(0.5).add(1e-3)))).sub(0.5).mul(skin.w).mul(0.7);
    const crease = smoothstep(gap.add(0.016), gap, rim).mul(blur.oneMinus()).toVar(), tone = clamp(near.idA.x.mul(0.72).add(fine.b.mul(0.28)).add(inside).sub(crease.mul(0.22)), 0, 1).toVar();
    const bare = mix(float(1), smoothstep(0.18, 0.4, tone), skin.z).toVar(), dull = mix(float(0.88), skin.x, bare).toVar();
    color.assign(mix(color, mix(mix(mix(deep, body, smoothstep(0.12, 0.4, tone)), pale, smoothstep(0.7, 0.95, tone)), body, blur), hit));
    rough.assign(mix(rough, dull, hit)); metal.assign(skin.y.mul(bare).mul(hit)); open.assign(mix(open, crease.mul(-0.4).add(1), hit));
    glow.assign(self.mul(hit).mul(tone.mul(0.9).add(0.4)));

    // At arm's length the photo adds what no sum gives: crumbs of the ore in the rock beside a vein, and the grain on its lumps.
    const close = smoothstep(8, 3, dist).toVar();
    If(close.greaterThan(0.01), () => {
      const facts = maps.facts(layer).toVar(), s = facts.x, t = maps.tile(layer, A.uv.add(move).mul(s), [A.dx.mul(s), A.dy.mul(s)]);
      const crumbs = smoothstep(-0.0035, 0.0005, t.height.sub(facts.z).mul(facts.y)).mul(facts.w).mul(close).mul(smoothstep(0.02, 0.12, end)).mul(hit.oneMinus()).mul(smoothstep(0.9, 0.5, vein(q))).mul(0.75).toVar();
      color.assign(mix(color, mix(t.albedo, body, 0.5), crumbs)); rough.assign(mix(rough, mix(t.rough, dull, 0.5), crumbs)); metal.assign(max(metal, skin.y.mul(crumbs).mul(0.6)));
      lean.addAssign(A.right.mul(t.normal.x).add(A.up.mul(t.normal.y)).mul(hit.add(crumbs)).mul(close).mul(cut.mul(-0.4).add(0.6)));
    });
  });
  // Glowing crystal is no speckle on rock but a body of its own, like rock salt with a flame behind it: milky, broken into a few large
  // faces, bright where it is thin and deep red where it is thick, with cloudy veins inside and a dull crust. No line is drawn anywhere.
  If(ore.equal(int(CRYSTAL)), () => {
    const stone = color.toVar(), q = p.flat.toVar(), look = normalize(wp.sub(cameraPosition)).toVar(), inside = q.add(look.mul(0.09)).toVar();
    const at = (v: N, scale: number, off: number): N => texture(noise, v.xz.add(v.y.mul(vec2(0.71, 0.53))).mul(scale).add(off)).level(smoothstep(4, 30, dist).mul(3));
    const prism = prisms(vec3(q.x.add(q.y.mul(0.34)), q.y.mul(0.62), q.z.sub(q.y.mul(0.27))).mul(3.1).add(patch.xyz.mul(0.8))), face = prism.id.toVar(), body = at(inside, 0.11, 0.2).toVar(), veins = at(inside, 0.37, 0.6).toVar(), skinned = at(q, 1.9, 0.1).toVar();
    const facet = normalize(N0.add(face.sub(0.5).mul(1.1)).add(vec3(skinned.r, skinned.g, skinned.b).sub(0.5).mul(0.5))).toVar(), into = abs(dot(facet, look)).toVar();
    const thin = clamp(body.r.sub(0.5).mul(2.1).add(veins.g.sub(0.5).mul(0.9)).add(face.y.sub(0.5).mul(0.34)).add(into.sub(0.6).mul(0.3)).add(0.42), 0, 1).toVar(), crust = smoothstep(0.52, 0.74, skinned.a.mul(0.6).add(veins.b.mul(0.4))).toVar();
    color.assign(mix(mix(vec3(0.3, 0.12, 0.05), vec3(0.6, 0.38, 0.22), thin), vec3(0.46, 0.36, 0.28), crust.mul(0.6))); rough.assign(crust.mul(0.3).add(0.34)); metal.assign(0); open.assign(max(open, 0.7)); lean.assign(facet.sub(N0).mul(0.8));
    // Every crystal burns by itself, some hardly at all, and toward the gap between two of them it gets a little darker.
    const deep = smoothstep(0, 0.42, prism.gap).toVar(); open.mulAssign(deep.mul(0.25).add(0.75));
    glow.assign(mix(vec3(0.6, 0.06, 0.004), vec3(1, 0.42, 0.11), smoothstep(0.05, 0.9, thin)).mul(thin.mul(thin).mul(1.5).add(0.05)).mul(crust.mul(-0.55).add(1)).mul(face.x.mul(face.x).mul(1.9).add(0.12)).mul(deep.mul(0.25).add(0.75)));
    // It sits in pockets of the rock, whose ragged rim closes over it before the block ends. The rim itself glows a little, as thin stone does.
    const rim = end.sub(fine.r.mul(0.12)).sub(patch.g.mul(0.32)).add(0.14).sub(face.z.mul(0.14)).toVar();
    const glint = smoothstep(0.04, 0.34, prism.gap).mul(face.y.mul(0.78).add(0.22));
    glow.addAssign(vec3(1.0, 0.36, 0.042).mul(glint).mul(1.12));
    // The rock stands over them: at the rim they lie in its shade.
    const bare = smoothstep(0.0, 0.05, rim).toVar(), under = smoothstep(0.02, 0.24, rim).toVar(); open.mulAssign(mix(float(1), under.mul(0.7).add(0.3), bare)); glow.mulAssign(under.mul(0.72).add(0.28));
    color.assign(mix(stone, color.mul(under.mul(0.5).add(0.5)), bare)); glow.assign(mix(vec3(0.5, 0.11, 0.015).mul(smoothstep(-0.16, 0.0, rim).mul(0.22)), glow, bare)); rough.assign(mix(float(0.85), rough, bare)); lean.mulAssign(bare);
  });
  return lean;
}
