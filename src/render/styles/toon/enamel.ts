/** Shader pieces every surface of this style is made of: the pour, its marks, the brass wire and the rounded lip. */
import type * as THREE from "three/webgpu";
import type { FrameNodes, N, TerrainVertex } from "../../types";
import {
  abs, attribute, clamp, dFdx, dFdy, dot, float, fract, int, ivec2, length, max, min, mix, normalize, rgb, select, smoothstep, sqrt, step, texture, textureLoad, uint, varying, vec2, vec3, vec4,
} from "../../core/tsl";
import { FIELD_REACH, NOISE_LAYER, PATTERN_SPAN, SET } from "./marks";
import { BRASS, CUT, SHAPE_ROW, WASH_ROW } from "./palette";

export interface PourNodes {
  light: N; mid: N; deep: N; accent: N; gloss: N; glow: N; layer: N; cut: N;
}

const byteOf = (word: N, shift: number): N => float((shift ? word.shiftRight(uint(shift)) : word).bitAnd(uint(255))).div(255);
/** sRGB to linear, close enough for eight bits and far cheaper than a power. */
const linear = (c: N): N => c.mul(c.mul(c.mul(0.305306011).add(0.682171111)).add(0.012522878));
const paintOf = (word: N): N => linear(vec3(byteOf(word, 16), byteOf(word, 8), byteOf(word, 0)));

const flatOf = (face: N): N => select(face.equal(int(2)).or(face.equal(int(3))), int(1), int(0));
/** The pour of one drawing (its layer) on one side of a block. */
export function readPour(palette: THREE.Texture, drawing: N, face: N): PourNodes {
  const t = textureLoad(palette, ivec2(drawing, flatOf(face))).toVar();
  return {
    light: paintOf(t.x).toVar(), mid: paintOf(t.y).toVar(), deep: paintOf(t.z).toVar(), accent: paintOf(t.w).toVar(),
    gloss: byteOf(t.x, 24).toVar(), layer: int(t.y.shiftRight(uint(24))).toVar(), cut: int(t.z.shiftRight(uint(24))).toVar(), glow: byteOf(t.w, 24).toVar(),
  };
}
/** True for a block that does not fill its cell: its borders are those of its parts. */
export const isPart = (palette: THREE.Texture, block: N): N => textureLoad(palette, ivec2(block, int(SHAPE_ROW))).x.equal(uint(1));

/** What a picture turns into under the three steps of light. Shade falls toward ink, as the hand picked pours do. */
const UNDER = { light: vec3(1.13, 1.12, 1.08), mid: vec3(0.79, 0.79, 0.8), deep: vec3(0.42, 0.43, 0.52) };
/**
 * Where a drawing keeps its picture, puts the colours of the picture into the pour and hides the marks. `at` is the place
 * inside the drawing, `dx` and `dy` how far it moves per pixel. Gives 1 for a picture, how much of the texel is there,
 * and whether brass runs round it.
 */
export function layPicture(pictures: THREE.Texture, pour: PourNodes, at: N, dx: N, dy: N): { drawn: N; there: N; brass: N } {
  const drawn = pour.cut.equal(int(CUT.drawn)).toVar(), t = texture(pictures, at).depth(select(drawn, pour.layer, int(0))).grad(dx, dy).toVar(), brass = select(drawn, pour.glow, float(1)).toVar();
  for (const k of ["light", "mid", "deep"] as const) pour[k].assign(select(drawn, t.rgb.mul(UNDER[k]), pour[k]));
  pour.accent.assign(select(drawn, t.rgb, pour.accent));
  pour.glow.assign(select(drawn, smoothstep(0.52, 0.95, t.a), pour.glow));
  pour.layer.assign(select(drawn, int(0), pour.layer));
  return { drawn, there: select(drawn, t.a.mul(2).min(1), float(1)).toVar(), brass };
}

/** True where something is set into the stone: crystals, coal, metal. */
export const isSet = (layer: N): N => layer.greaterThanEqual(int(SET[0])).and(layer.lessThanEqual(int(SET[1])));

/** The two wash pigments of a drawing, as factors on its three steps. */
export function readWash(palette: THREE.Texture, drawing: N, face: N, pour: PourNodes): [N, N] {
  const t = textureLoad(palette, ivec2(drawing, flatOf(face).add(int(WASH_ROW)))).toVar(), base = pour.light.add(0.02), drawn = pour.cut.equal(int(CUT.drawn));
  return [select(drawn, vec3(1), paintOf(t.x).add(0.02).div(base)).toVar(), select(drawn, vec3(1), paintOf(t.y).add(0.02).div(base)).toVar()];
}

/** Pick paint at a level between 0 (deep) and 2 (light); a little outside that range is allowed for tone patches. */
export function paint(p: { light: N; mid: N; deep: N }, level: N): N {
  const c = mix(mix(p.deep, p.mid, clamp(level, 0, 1)), p.light, clamp(level.sub(1), 0, 1));
  return c.mul(clamp(level.sub(2), 0, 1).mul(0.14).add(clamp(level, -1, 0).mul(0.3)).add(1));
}

const packed = attribute("position", "uvec4");
/**
 * The place inside the block face, 0..1. Sampled at the covered part of the pixel: with several samples per pixel the
 * plain value can land just past the end of a quad, wrap round, and draw a dotted line of the opposite border.
 */
const cellUv: N = varying(vec2(float(packed.w.bitAnd(uint(0xffff))), float(packed.w.shiftRight(uint(16)))).div(16), "v_toonCell").setInterpolation("perspective", "centroid");
export const cellOf = (): N => clamp(fract(cellUv), 0, 1);
/** The place inside the quad, 0..1 from corner to corner. The mesh stores the number of the corner with every vertex. */
const corner = packed.y.shiftRight(uint(22)).bitAnd(uint(3));
const quadUv: N = varying(vec2(float(corner.equal(uint(1)).or(corner.equal(uint(2)))), float(corner.greaterThan(uint(1)))), "v_toonQuad").setInterpolation("perspective", "centroid");
/**
 * How a corner of a leaf block sinks to make a cushion of its crown, in parts of a block: a little where the outline of a tier
 * steps in, more along an outer edge, most at an outer corner. The mesh says it for the place (`crownCode` in world/quads.ts),
 * so all sides that meet there sink together. Edge and corner sink nearly alike: a long side has no corner in its middle, and what
 * lies beside it would stand off from it otherwise. Read once more from the packed words: a pixel must not share these values, see `decodeTerrain`.
 */
export function sinking(): N {
  const two = (from: number): N => float(packed.y.shiftRight(uint(from)).bitAnd(uint(3))), bare = two(30);
  return vec3(two(24), two(26), two(28)).sub(1).mul(min(bare.mul(0.14), 0.34));
}
/** The way a side looks when its outer edges are rounded off, `r` of a block wide: at such an edge it looks halfway to the next side. */
export function roundNormal(v: TerrainVertex, r: number): N {
  const c = cellOf(), near = vec4(c.x, c.x.oneMinus(), c.y, c.y.oneMinus()).div(r).oneMinus().max(0).mul(v.edges).toVar();
  return normalize(v.normal.add(v.tangent.mul(near.y.sub(near.x))).add(v.bitangent.mul(near.w.sub(near.z))));
}

/**
 * Blocks from this point to the four borders of its pour: -u, +u, -v, +v. A full block ends at the cell. A half step, a
 * post or the lens of a lamp ends where its own quad ends, and the quad's size follows from how fast both coordinates run.
 */
export function borders(px: { u: N; v: N }, model: N): N {
  const c = cellOf().toVar(), q = clamp(quadUv, 0, 1).toVar(), dx = dFdx(quadUv), dy = dFdy(quadUv);
  const wide = px.u.div(length(vec2(dx.x, dy.x)).max(1e-6)), tall = px.v.div(length(vec2(dx.y, dy.y)).max(1e-6));
  return select(model, vec4(q.x.mul(wide), q.x.oneMinus().mul(wide), q.y.mul(tall), q.y.oneMinus().mul(tall)), vec4(c.x, c.x.oneMinus(), c.y, c.y.oneMinus())).toVar();
}

/** Blocks per pixel along u and v. */
export function footprint(uv: N): { u: N; v: N; both: N } {
  const dx = dFdx(uv).toVar(), dy = dFdy(uv).toVar();
  const u = length(vec2(dx.x, dy.x)).max(1e-5).toVar(), v = length(vec2(dx.y, dy.y)).max(1e-5).toVar();
  return { u, v, both: max(u, v).toVar() };
}

/** Cut a stored distance field at its zero line, one pixel wide, and let it melt before it aliases. */
export function cutField(field: N, blocksPerPixel: N, span: number): N {
  const h = clamp(blocksPerPixel.mul(0.7 / (2 * span * FIELD_REACH)), 0.012, 0.5).toVar();
  return smoothstep(float(0.5).sub(h), float(0.5).add(h), field).mul(smoothstep(0.5, 0.3, h));
}
export const markTap = (marks: THREE.Texture, uv: N, layer: N): N => texture(marks, uv.div(PATTERN_SPAN)).depth(layer).toVar();
/** Slow noise in world space, so patches cross block borders. `scale` is the size of one repeat in blocks. */
/** `level` picks the size of the picture by hand, for taps inside a branch, where the size of a pixel is not known. */
export const noiseTap = (marks: THREE.Texture, at: N, scale: number, level?: number): N => {
  const tap = texture(marks, at.div(scale)).depth(int(NOISE_LAYER));
  return (level === undefined ? tap : tap.level(level)).toVar();
};

/** Flat coordinates on a face that carry on across neighbouring blocks. */
export const planar = (v: TerrainVertex, at: N = v.worldPosition): N => select(v.normal.y.abs().greaterThan(0.5), at.xz, vec2(at.x.add(at.z), at.y.mul(1.3)));

/** Where the eye ends up after looking through `depth` blocks of glass. Things drawn there slide under the surface as you walk. */
export function through(v: TerrainVertex, toCam: N, depth: number): N {
  const straight = dot(toCam, v.normal).toVar();
  return v.worldPosition.sub(toCam.sub(v.normal.mul(straight)).div(max(straight, 0.3)).mul(depth / 1.5));
}

export interface Wire {
  cover: N; normal: N;
  /** Unit vector along the wire. */
  run: N;
  /** One pixel along silhouettes that are too far away to carry a wire. */
  ink: N;
  /** 1 in the narrow strip of glass next to a wire, where a real pour runs thicker. */
  rim: N;
}

/**
 * Widths in blocks. A seam between two pours is shared by both, and so is an outer edge with both sides in view. Where one
 * side of an edge is turned away, the other carries the whole wire.
 */
const SEAM_HALF = 0.016, EDGE_HALF = 0.0125, SILHOUETTE = 0.023, FILLET = 0.105, POOL = 0.075;
/** No wire is wider than this on screen, in pixels of a 720 line picture. Close to the eye it would turn into a plank. */
const WIDEST = 3;

/** 1 where an exposed border's far side turns away from the camera, per border. Measured at the border itself. */
export function hiddenEdges(v: TerrainVertex, nodes: FrameNodes, d: N): N {
  const toCam = nodes.cameraPos.sub(v.worldPosition).toVar(), range = length(toCam).max(0.5);
  const cu = dot(v.tangent, toCam).toVar(), cv = dot(v.bitangent, toCam).toVar();
  return smoothstep(0.03, -0.03, vec4(cu.negate().sub(d.x), cu.sub(d.y), cv.negate().sub(d.z), cv.sub(d.w)).div(range)).mul(v.edges).toVar();
}

/**
 * Brass wire round every pour: where the material changes, and along every outer edge of the land. An edge whose far
 * side turns away is an exact silhouette for block geometry, so no outline pass and no depth reads are needed.
 * `d` comes from `borders`; `seams` may leave out borders that should not show.
 */
export function brassWire(v: TerrainVertex, nodes: FrameNodes, px: { u: N; v: N }, d: N, seams: N = v.seams): Wire {
  // Small parts wear finer wire and tighter corners.
  const part = min(min(d.x.add(d.y), d.z.add(d.w)), 1).toVar(), fine = clamp(part.mul(2.2), 0.4, 1).toVar(), fillet = float(FILLET).min(part.mul(0.28)).toVar();
  const hidden = hiddenEdges(v, nodes, d), rate = vec4(px.u, px.u, px.v, px.v).toVar();
  // Wires thin out after dark, so lamps stay the brightest thing in the picture.
  const thin = mix(float(0.78), float(1), nodes.daylight).toVar(), most = nodes.resolution.y.mul(WIDEST / 720 / 2);
  const share = max(seams.mul(SEAM_HALF), v.edges.mul(mix(vec4(EDGE_HALF), vec4(SILHOUETTE), hidden))).mul(fine).toVar();
  const half = min(share, rate.mul(most)).mul(thin).toVar(), whole = half.mul(mix(vec4(2), vec4(1), hidden)).toVar();
  // Distance to the wire, negative on it. Borders without a wire are far away.
  const s = d.sub(half).add(step(share, vec4(0)).mul(9)).toVar();
  const su = min(s.x, s.y).toVar(), sv = min(s.z, s.w).toVar(), a = fillet.sub(su), b = fillet.sub(sv);
  const near = select(a.greaterThan(0).and(b.greaterThan(0)), fillet.sub(length(vec2(a, b))), min(su, sv)).toVar();
  const alongV = su.lessThan(sv).toVar(), low = select(alongV, s.x.lessThan(s.y), s.z.lessThan(s.w)).toVar();
  const pick = (n: N): N => select(alongV, select(low, n.x, n.y), select(low, n.z, n.w));
  const w = select(alongV, px.u, px.v).toVar(), h = w.mul(0.6), h1 = pick(half).max(1e-4).toVar();
  // Fade a wire out before it gets thinner than a pixel; thin broken lines are worse than none.
  const cover = smoothstep(h, h.negate(), near).mul(smoothstep(0.75, 1.7, pick(whole).div(w))).toVar();

  // Landmarks against the sky: once the wire has gone, their outline is still drawn, one pixel wide.
  const strongest = max(max(hidden.x, hidden.y), max(hidden.z, hidden.w)), bare = d.add(step(hidden, vec4(0.01)).mul(9)).toVar();
  const ou = min(bare.x, bare.y).toVar(), ov = min(bare.z, bare.w).toVar(), side = ou.lessThan(ov), reach = select(side, px.u, px.v);
  const rise = v.worldPosition.y.sub(nodes.cameraPos.y).div(length(v.worldPosition.sub(nodes.cameraPos)).max(1));
  const ink = smoothstep(1.7, 0.7, min(ou, ov).div(reach)).mul(strongest).mul(smoothstep(1.2, 0.6, float(SILHOUETTE).mul(thin).div(reach))).mul(smoothstep(0.03, 0.09, rise))
    .mul(select(side, mix(float(0.3), float(1), nodes.daylight), float(1))).toVar();   // the moon catches ledges, not corners

  // A half-round bead. It lies in a seam, and sits astride an outer edge, so each wire has a lit and a dark flank.
  const inward = select(alongV, v.tangent, v.bitangent).mul(select(low, float(1), float(-1)));
  // Its flanks are only told apart while each is wider than a pixel.
  const place = clamp(pick(s).div(h1).add(1), 0, 1), round = smoothstep(1.2, 3, h1.div(w));
  const lean = mix(place.mul(0.95).mul(round), mix(float(-0.55), mix(float(-0.72), float(0.6), place), round), pick(v.edges)).toVar();
  return {
    cover, ink, run: select(alongV, v.bitangent, v.tangent),
    normal: normalize(v.normal.mul(sqrt(lean.mul(lean).oneMinus())).add(inward.mul(lean))).toVar(),
    rim: smoothstep(w, w.negate(), near.sub(fine.mul(POOL))).mul(smoothstep(0.5, 0.2, w.div(POOL))).toVar(),
  };
}

/**
 * Light that runs along the wires. A round wire shines where the half vector stands square to it, which is one short
 * stretch that travels as you walk. The noise breaks that stretch, so a seam flares up for a moment and goes out.
 */
export function wireGlint(wire: Wire, toCam: N, sunDir: N, noise: N, width: N): N {
  const half = normalize(toCam.add(sunDir)), off = abs(dot(wire.run, half).add(noise.sub(0.5).mul(0.42))), edge = float(0.03).add(width.mul(0.4));
  return smoothstep(edge, edge.mul(0.45), off).mul(smoothstep(0.25, 0.6, dot(wire.normal, half))).mul(wire.cover);
}

/** Lean the normal over exposed edges, as if the glaze had pulled back from them while cooling. */
export function lipNormal(v: TerrainVertex, base: N, blocksPerPixel: N, d: N, reach = 0.085, lean = 0.95): N {
  const near = clamp(d.div(reach).oneMinus(), 0, 1).mul(v.edges).toVar();
  const seen = smoothstep(1.2, 3.6, float(reach).div(blocksPerPixel));
  return normalize(base.add(v.tangent.mul(near.y.sub(near.x)).add(v.bitangent.mul(near.w.sub(near.z))).mul(seen.mul(lean)))).toVar();
}

const moonlit = rgb("#D8E9DF");
const brass = { light: rgb(BRASS.light), mid: rgb(BRASS.mid), deep: rgb(BRASS.deep) };

/** Sky tint as metal shows it. Blue night light on yellow brass would come out olive, so most of the hue is dropped. */
export const onBrass = (tint: N): N => mix(tint, vec3(1.06, 1, 0.9).mul(dot(tint, vec3(0.3, 0.59, 0.11))), 0.7);

/**
 * Colour of a wire. By day it follows the ramp of the pour next to it, one step livelier. By night it answers lamp
 * light more strongly than glass does, so a build draws itself in lines near a lantern.
 */
export function brassColor(normal: N, sunDir: N, skyTint: N, level: N, lamp: { color: N; strength: N }, daylight: N = float(1)): N {
  const key = normalize(sunDir.add(vec3(0, 0.7, 0)));
  const k = dot(normal, key).mul(1.25).add(level.mul(0.42)).toVar();
  const lit = smoothstep(0.42, 0.5, k).add(smoothstep(1.2, 1.28, k));
  const day = paint(brass, lit).mul(onBrass(skyTint)).mul(mix(float(0.42), float(1), daylight));
  // After dark the moon turns every wire that looks up to silver. Under the Hush those lines are what is left of the land.
  const ledge = smoothstep(0.35, 0.85, normal.y).mul(daylight.oneMinus());
  return day.add(moonlit.mul(skyTint).mul(ledge.mul(0.8))).add(brass.light.mul(lamp.color).mul(1.25));
}
export const brassPaint = brass;
