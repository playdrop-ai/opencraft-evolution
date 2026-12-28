/**
 * The drawings on the graphics card and the way a shader reads them. Every texel is a sixteenth of a metre, on one grid
 * through the whole world. Near the eye a texel is a clean square whose edge is one pixel of the screen wide; from afar
 * the smaller levels take over, so a hillside grows calm and never crawls.
 */
import * as THREE from "three/webgpu";
import { BLOCKS } from "../../../content/blocks";
import { CARRIED, packTiles, shownTable, TABLE_WIDE, type TilePack } from "../../../art/tiles/pack";
import { createArrayTexture } from "../../../art/textures";
import type { BlockPlace, FrameNodes, N, TerrainVertex } from "../../types";
import { abs, clamp, dFdx, dFdy, exp2, float, floor, fract, hash3, int, ivec2, max, mix, mod, select, sin, step, texture, textureLoad, varying, vec2, vec3 } from "../../core/tsl";

const SIDE = 16;

export interface TileSet { color: THREE.DataArrayTexture; marks: THREE.DataArrayTexture; table: THREE.DataTexture; pack: TilePack; dispose(): void }
export function tileSet(renderer: THREE.WebGPURenderer, mobile: boolean): TileSet {
  const pack = packTiles(), smooth = Math.min(mobile ? 4 : 8, renderer.getMaxAnisotropy());
  const color = createArrayTexture(pack.color, renderer, smooth), marks = createArrayTexture(pack.marks, renderer, smooth);
  const table = new THREE.DataTexture(shownTable(pack.places) as Uint8Array<ArrayBuffer>, TABLE_WIDE, BLOCKS.length, THREE.RGBAFormat, THREE.UnsignedByteType);
  table.name = "pixel-table"; table.needsUpdate = true;
  return { color, marks, table, pack, dispose() { color.dispose(); marks.dispose(); table.dispose(); } };
}

/** What the drawing says about one point. `glow` is light of its own, `green` marks living green. */
export interface Texel { color: N; alpha: N; glow: N; green: N }
/** A place on the side of a block as somebody before it sees it: from the left and from the top, 0..1, with its screen slopes. */
interface Spot { at: N; dx: N; dy: N }

const bits = (word: N, from: number, count: number): N => mod(floor(word.div(2 ** from)), 2 ** count);
const row = (set: TileSet, column: N, block: N): N => textureLoad(set.table, ivec2(int(column), int(block))).mul(255).add(0.5).floor();

/** Squares near the eye, plain smoothing where a texel is smaller than a pixel: the border between two texels is as wide as one pixel. */
function sharp(at: N, dx: N, dy: N): N {
  const p = at.mul(SIDE), wide = max(abs(dx).add(abs(dy)).mul(SIDE), 1e-4), seam = floor(p.add(0.5));
  return seam.add(clamp(p.sub(seam).div(wide), -0.5, 0.5)).div(SIDE);
}
/** Mesh coordinates to the drawing: the first row is up, and on faces 0 and 5 the mesh runs from right to left. */
function upright(face: N, uv: N, dx: N, dy: N): Spot {
  const back = select(face.equal(int(0)).or(face.equal(int(5))), float(1), float(0)), flat = select(face.equal(int(2)).or(face.equal(int(3))), float(1), float(0));
  const way = vec2(back.mul(-2).add(1), flat.mul(2).sub(1)), from = vec2(back, flat.oneMinus());
  return { at: uv.mul(way).add(from), dx: dx.mul(way), dy: dy.mul(way) };
}
/** Undoes the mirror and the quarter turns of a drawing. `turn` 0..3, `mirror` 0 or 1; see `unturned` in src/art/shown.ts. */
function unturn(s: Spot, turn: N, mirror: N): Spot {
  const flip = vec2(mirror.mul(-2).add(1), 1), a = s.at.sub(0.5).mul(flip);
  const odd = step(0.5, mod(turn, 2)), half = step(1.5, turn), sign = half.mul(-2).add(1);
  const spin = (p: N): N => mix(p, vec2(p.y, p.x.negate()), odd).mul(sign);
  return { at: spin(a).add(0.5), dx: spin(s.dx.mul(flip)), dy: spin(s.dy.mul(flip)) };
}
function read(set: TileSet, layer: N, s: Spot): Texel {
  const at = sharp(s.at, s.dx, s.dy).toVar(), deep = int(layer);
  const color = texture(set.color, at).depth(deep).grad(s.dx, s.dy).toVar(), marks = texture(set.marks, at).depth(deep).grad(s.dx, s.dy).toVar();
  return { color: color.rgb, alpha: color.a, glow: marks.x, green: marks.y };
}
/** Layer for this moment, and how far the next picture has come in. Water flows softly from one to the next, fire jumps. */
function frameOf(entry: N, time: N, ahead: N = float(0)): { now: N; next: N; share: N } {
  const frames = exp2(bits(entry.y, 0, 4)), t = time.mul(floor(entry.y.div(16))).add(ahead), k = floor(t);
  return { now: entry.x.add(mod(k, frames)), next: entry.x.add(mod(k.add(1), frames)), share: fract(t) };
}

/**
 * Pictures by which a level pool runs ahead, texel by texel. It changes so slowly over the water that no seam shows, and
 * so far that no two cells in sight wear the same picture: a lake of one tile would look like woven cloth from a hill.
 */
function poolAhead(v: TerrainVertex): N {
  const at = floor(v.worldPosition.xz.mul(16)).div(16), x = at.x, z = at.y;
  return sin(x.mul(0.27).add(sin(z.mul(0.19)).mul(1.9))).add(sin(z.mul(0.33).add(sin(x.mul(0.15).add(1.1)).mul(2.2)))).mul(5).add(16).mul(step(0.5, v.normal.y));
}

/** One side of the land under this fragment. */
export interface LandTexel extends Texel { /** Place on the drawing before it was turned, for marks that lie over it. */ spot: Spot }
/**
 * Reads the drawing of the land. The place is taken in the middle of what a pixel covers of a face: at a block's edge the
 * plain middle of the pixel may lie beyond it, and would bring in a texel from the other end of the tile.
 */
export function landTexel(set: TileSet, n: FrameNodes, v: TerrainVertex, moving = false): LandTexel {
  const uv = varying(v.uv.mul(1), "v_pixelUv").setInterpolation("perspective", "centroid").toVar(), dx = dFdx(v.uv).toVar(), dy = dFdy(v.uv).toVar();
  const cell = floor(uv).toVar(), entry = row(set, v.variant.mul(8).add(v.face), v.block).toVar();
  const base = upright(v.face, uv.sub(cell), dx, dy), spot: Spot = { at: base.at.toVar(), dx: base.dx.toVar(), dy: base.dy.toVar() };
  // A wide field of one material is turned from cell to cell as far as its drawing allows.
  const loose = bits(entry.z, 3, 2).toVar(), luck = hash3(vec3(cell, float(v.face).add(v.worldPosition.mul(v.normal).dot(vec3(1)).add(0.5).floor().mul(7)))).mul(7.999).floor().toVar();
  const turn = bits(entry.z, 0, 2).add(step(2.5, loose).mul(mod(luck, 2))).add(step(1.5, loose).mul(bits(luck, 1, 1)).mul(2)).toVar();
  const mirror = max(bits(entry.z, 2, 1), step(0.5, loose).mul(bits(luck, 2, 1))).toVar(), at = unturn(spot, mod(turn, 4), mirror);
  const place: Spot = { at: at.at.toVar(), dx: at.dx.toVar(), dy: at.dy.toVar() }, f = frameOf(entry, n.time, moving ? poolAhead(v) : undefined), first = read(set, f.now.toVar(), place);
  if (!moving) return { ...first, spot };
  const second = read(set, f.next.toVar(), place), blend = (a: N, b: N): N => mix(a, b, f.share);
  return { color: blend(first.color, second.color), alpha: blend(first.alpha, second.alpha), glow: blend(first.glow, second.glow), green: first.green, spot };
}
/** A drawing without a block of its own, such as the cracks, over the place of a `landTexel`. */
export const overlayTexel = (set: TileSet, layer: N, spot: Spot): N => texture(set.color, sharp(spot.at, spot.dx, spot.dy)).depth(int(layer)).grad(spot.dx, spot.dy);

/** The same drawing on a block that is carried or lies on the ground, in the state such a block has. */
export function carriedTexel(set: TileSet, n: FrameNodes, { block, face, uv, dx, dy }: BlockPlace): Texel {
  const state = row(set, float(CARRIED), block).x, entry = row(set, state.mul(8).add(float(face)), block).toVar();
  const s = upright(int(face), uv, dx, dy), at = unturn(s, bits(entry.z, 0, 2), bits(entry.z, 2, 1));
  return read(set, frameOf(entry, n.time).now, { at: at.at.toVar(), dx: at.dx.toVar(), dy: at.dy.toVar() });
}
