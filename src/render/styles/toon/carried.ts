/**
 * Blocks that are carried or lie on the ground, in the same enamel as the placed ones: their own pour with its marks and
 * inlays. What belongs to a place in the land stays behind: wide pools, clouds, crazing.
 */
import type { BlockPaint, BlockPlace, N } from "../../types";
import { clamp, float, int, length, max, min, mix, rgb, select, smoothstep, texture, vec2, vec3 } from "../../core/tsl";
import { carriedLookup, onTile } from "../../core/surface-table";
import { brassPaint, cutField, isSet, layPicture, paint, readPour } from "./enamel";
import { LIP, PATTERN_SPAN, layerOf } from "./marks";
import { LOAM, PALE, RUST, SLATE, type Pour } from "./palette";
import type { ToonKit } from "./terrain";

/** Objects get their own light and shade from one colour, so it is taken between the middle and the light step of a pour. */
const LEVEL = 1.25;
/** Which of the 4 by 4 blocks of a drawing is worn: one that shows a good piece of every mark. */
const PIECE = vec2(2, 2), FLECKS = vec2(2, 3);
/** A carried block turns with the hand. Its own three tones keep it a solid thing from every side, as walls do in the land. */
const SIDES = { x: vec3(0.72, 0.75, 0.8), z: vec3(0.86, 0.88, 0.91) };
const colorOf = (p: Pour): N => paint({ light: rgb(p.light), mid: rgb(p.mid), deep: rgb(p.deep) }, float(LEVEL));

export function carriedPaint(kit: Pick<ToonKit, "palette" | "marks" | "pictures">, at: BlockPlace): BlockPaint {
  const look = carriedLookup(at.block, at.face), pour = readPour(kit.palette, look.layer, at.face), laid = (g: N): N => mix(g, g.yx, look.lies.x), wall = at.face.notEqual(int(2)).and(at.face.notEqual(int(3)));
  const { drawn } = layPicture(kit.pictures, pour, onTile(look.lies, clamp(at.uv, 0, 1)), laid(at.dx), laid(at.dy));
  const width = max(length(at.dx), length(at.dy)).max(1e-5).toVar(), w = clamp(width.mul(0.6), 0.002, 0.2).toVar(), is = (l: N): N => select(l, float(1), float(0));
  const mark = texture(kit.marks, at.uv.add(select(pour.layer.equal(int(layerOf("speckle"))), FLECKS, PIECE)).div(PATTERN_SPAN)).depth(pour.layer).grad(at.dx.div(PATTERN_SPAN), at.dy.div(PATTERN_SPAN)).toVar();
  const cut = (f: N): N => cutField(f, width, PATTERN_SPAN).toVar(), f = { x: cut(mark.x), y: cut(mark.y), z: cut(mark.z), w: cut(mark.w) };
  // Ground in cross section, as `ground` in terrain.ts cuts it: a plaited lip over brass wire, then clay with its courses.
  const sod = is(pour.layer.equal(int(layerOf("sod"))).and(wall)).toVar(), d = float(LIP).sub(at.uv.y).toVar(), bare = max(smoothstep(w.negate(), w, d).mul(sod), is(pour.layer.equal(int(layerOf("loam"))))).toVar(), left = bare.oneMinus();
  const earth = mix(mix(mix(colorOf(LOAM), colorOf(SLATE), f.x), colorOf(RUST), f.y), colorOf(PALE), max(f.z, f.w));
  const wire = smoothstep(w, w.negate(), d.abs().sub(min(float(0.017), width.mul(2.4)))).mul(sod).toVar();

  const tone = f.y.sub(f.x).mul(mix(float(0.42), float(0.62), sod)), crystal = is(isSet(pour.layer)).toVar(), inlay = f.z.mul(left).toVar();
  const color = mix(paint(pour, tone.add(LEVEL)), earth, bare).toVar();
  color.assign(mix(color, pour.accent.mul(mix(float(1), f.y.mul(0.5).add(0.85), crystal)), inlay));
  color.mulAssign(cut(mark.z.add(0.09)).sub(f.z).max(0).mul(crystal).mul(0.62).oneMinus());                 // the dark line of a bezel
  color.assign(mix(color, color.mul(vec3(0.5, 0.56, 0.62)), f.w.mul(left).mul(0.8)));
  color.assign(mix(color, brassPaint.mid, wire));
  color.mulAssign(select(wall, select(at.face.lessThan(int(2)), SIDES.x, SIDES.z), vec3(1)));
  return { color, rough: float(0.34), metal: wire.mul(0.9), open: float(1), glow: select(drawn, pour.glow, mix(pour.glow, pour.glow.mul(inlay), crystal)), tilt: vec2(0) };
}
