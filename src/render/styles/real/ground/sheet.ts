/**
 * A fixture as a function of its own on the graphics card. The material of things made by hand draws doors, plants and beds as well: it has little room for variables,
 * and what is no fire should pay for none of it. All that such a function finds out about a place comes back as four lines of four numbers.
 */
import * as TSL from "three/tsl";
import { Fn, float, int, length, max, select, vec3, vec4, type N } from "../tsl";
import { burning } from "../flame";
import { PIECE } from "./craft";
import type { Dress, Where } from "./motifs";

const mat4 = (TSL as unknown as { mat4: (...columns: N[]) => N }).mat4;
/** Photo that lies under it all, for the finest grain. The last is that of the block itself. */
const UNDER = [PIECE.bark, PIECE.barkFlat, PIECE.coal, PIECE.iron, -1] as const;
/** The same by name, for `Sheet.under`. */
export const BARK = 0, BARK_FLAT = 1, COAL = 2, IRON = 3, OWN = 4;

/** Colour and its share; light and whether there is a hole; the way it looks, less that of the side it lies on, and how open it is; which photo is under it; four numbers more. */
export interface Sheet { over: N; glow: N; hole: N; lean: N; open: N; under: N; more: N }
/** What such a function is given: place, side and look in the world, how the block is turned (`f`), and in `k` the width of a pixel in sixteenths, the time, 1 while it burns, and how bright fire is for the camera. */
export interface Given { part: N; face: N; own: N; look: N; f: N; k: N }
const GIVEN = [["part", "vec3"], ["face", "vec3"], ["own", "vec3"], ["look", "vec3"], ["f", "int"], ["k", "vec4"]].map(([name, type]) => ({ name, type }));

export function fixture(name: string, body: (given: Given, out: Sheet) => void): N {
  return Fn(([part, face, own, look, f, k]: [N, N, N, N, N, N]) => {
    const s: Sheet = { over: vec4(0).toVar(), glow: vec3(0).toVar(), hole: float(0).toVar(), lean: vec3(0).toVar(), open: float(1).toVar(), under: float(OWN).toVar(), more: vec4(0).toVar() };
    body({ part, face, own, look, f, k }, s);
    return mat4(s.over, vec4(s.glow, s.under.mul(2).add(s.hole)), vec4(s.lean, s.open), s.more);
  }).setLayout({ name, type: "mat4", inputs: GIVEN });
}
/** Asks a fixture about the place at hand and hands on all but its last four numbers, which mean something else in each. */
export function ask(which: N, w: Where, d: Dress, lit: N, f: N): N {
  const m = which(w.part, w.face, w.own, w.look, f, vec4(max(length(w.dx), length(w.dy)).mul(16), w.time, lit, burning)).toVar(), light = m.element(int(1)).toVar(), way = m.element(int(2)).toVar(), code = int(light.w.add(0.5)).toVar(), under = code.shiftRight(int(1)).toVar();
  d.over.assign(m.element(int(0))); d.glow.assign(light.xyz); d.lean.assign(way.xyz); d.open.assign(way.w); d.hole.assign(float(code.bitAnd(int(1))));
  d.piece.assign(UNDER.reduce((all: N, piece, i) => select(under.equal(int(i)), int(piece), all), int(-1))); return m.element(int(3)).toVar();
}
