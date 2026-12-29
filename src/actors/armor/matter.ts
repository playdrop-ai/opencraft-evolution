/** Shader graph of the armor: which pieces show, and what leather, iron, gold and diamond look like in each look. What they are made of in the Real one is in `patina.ts`. */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import type { StyleId } from "../../contract";
import { cell } from "../../render/styles/real/cell";
import { lightOver } from "../../render/styles/real/ground/foliage";
import type { FrameNodes, N } from "../../render/types";
import type { ActorNodes } from "../draw/nodes";
import type { PosePalette } from "../draw/palette";
import { brushed } from "../draw/wear";
import { finishNodes, skinned } from "../people/surface";
import { classicSheet } from "./classic";
import { matterOf, worked } from "./patina";
import { SHARE } from "./smith";
import { MADE, type Made } from "./worn";

const { attribute, cameraViewMatrix, cross, dFdx, dFdy, dot, float, floor, Fn, fract, frontFacing, int, min, mix, normalLocal, positionGeometry, positionView, select, step, texture, transformDirection, uniformArray, varying, vec2, vec3, vec4 } = TSL as unknown as Record<string, N>;

/** Colour, roughness and metal of a sheet, its edge, its straps and its rivets. */
type Matter = readonly [color: string, rough: number, metal: number];
const STRAP: Matter = ["#4d3222", 0.72, 0];
/** Painted looks: quieter than the drawing of the item, because whole sheets of it stand in full light. */
const PAINT: Record<Made, readonly [sheet: string, edge: string, stud: string]> = { leather: ["#855735", "#5b3822", "#c79a55"], iron: ["#9298a3", "#c3c8d0", "#7c828d"], gold: ["#e0a62e", "#f7d65a", "#b97a1c"], diamond: ["#35b9ba", "#8fe9e4", "#1f9196"] };
const painted = (made: Made): readonly Matter[] => { const [sheet, edge, stud] = PAINT[made], [rough, metal] = made === "leather" ? [0.62, 0] : made === "diamond" ? [0.2, 0.15] : [0.34, 0.7]; return [[sheet, rough, metal], [edge, rough, metal], made === "leather" ? ["#3a2114", 0.7, 0] : STRAP, [stud, rough, metal]]; };

let sheet: THREE.DataTexture | null = null;
function drawing(): THREE.DataTexture {
  if (sheet) return sheet;
  const { data, width, height } = classicSheet(); sheet = new THREE.DataTexture(data, width, height); sheet.colorSpace = THREE.SRGBColorSpace; sheet.needsUpdate = true;
  return sheet;
}

type Skin = ReturnType<typeof skinned>;
/** Hides the pieces that are not worn. `digit`: 0 for nothing, else what the piece is made of, from 1. */
function pieces(s: Skin, piece: N): { digit: N; position: N; before: N } {
  const share = uniformArray([1, 5, 25, 125], "float") as N;
  // One digit for each piece; 0 folds all its corners into one point, so nothing of it is drawn.
  const digit = Fn(() => { const code = floor(s.read(s.base).z.add(0.5)).toVar(); return floor(code.div(share.element(piece)).add(0.001)).mod(5); })() as N;
  const worn = step(0.5, digit) as N; return { digit, position: s.position.mul(worn) as N, before: s.before.mul(worn) as N };
}

export function mailNodes(look: StyleId, palette: PosePalette, frame: Partial<Pick<FrameNodes, "daylight" | "sunDir">>): ActorNodes {
  const s = skinned(palette), kind = attribute("kind", "vec4") as N; if (look === "real") return forged(s, kind, frame);
  const piece = int(kind.x.add(0.5)) as N, sub = int(kind.y.add(0.5)) as N, { digit, position, before } = pieces(s, piece);
  const print = step(3.5, kind.y) as N;
  const row = digit.sub(1).max(0) as N, slot = int(row.mul(4).add(0.5)).add(print.greaterThan(0.5).select(int(0), sub)) as N, all = MADE.flatMap(painted);
  const paint = uniformArray(all.map(([c, r]) => { const k = new THREE.Color(c); return new THREE.Vector4(k.r, k.g, k.b, r); }), "vec4") as N, more = uniformArray(all.map(([, , m]) => m), "float") as N;
  let normal = varying(transformDirection(cameraViewMatrix, normalLocal), "vActorNormal").normalize() as N;
  const flat = normal, eye = positionView.negate().normalize() as N, inside = step(dot(flat, eye), 0) as N;
  if (look === "pixel") {
    const uv = varying(vec4(kind.z.div(64), kind.w.add(row.mul(64)).div(256), print, float(0)), "vMailUv") as N, c = texture(drawing()).sample(uv.xy) as N, plain = varying(paint.element(slot), "vMailPaint") as N;
    normal = normal.add(eye.mul(dot(flat, eye).negate().max(0).mul(2))).normalize();
    return finishNodes(look, frame, { ...s, position, before, normal, color: mix(plain.rgb, c.rgb, uv.z).mul(inside.mul(-0.45).add(1)), rough: float(0.6), metal: float(0), open: float(1), clear: mix(float(1), step(0.5, c.a), uv.z) });
  }
  const a = varying(paint.element(slot), "vMailPaint") as N, b = varying(vec4(more.element(slot), row, kind.z.min(1), kind.w.min(1)), "vMailMatter") as N;
  const stone = step(2.5, b.y) as N; let color = a.rgb as N, open = b.z as N; const rough = a.w as N, metal = b.x as N;
  if (look === "voxel") {
    color = color.mul(b.w.mul(0.2).add(0.9)); open = float(1);
  } else {
    open = open.mul(0.5).add(0.5) as N;
    // Flat pieces of a cut stone instead of a smooth sheet.
    const facet = cross(dFdx(positionView), dFdy(positionView)).normalize() as N, face = facet.mul(dot(facet, flat).sign()) as N;
    normal = mix(normal, face, stone.mul(0.92)).normalize();
  }
  normal = normal.add(eye.mul(dot(flat, eye).negate().add(0.03).max(0).mul(1.8))).normalize();
  const deep = inside.mul(0.65).oneMinus() as N;
  return finishNodes(look, frame, { ...s, position, before, normal, color: color.mul(deep), rough: mix(rough, float(0.85), inside), metal: metal.mul(inside.oneMinus()), open: open.mul(deep), shine: undefined });
}

/** The Real look: takes apart what `packed` in `smith.ts` has put together, and lays what `patina.ts` makes of it on the skin of the plate. */
function forged(s: Skin, kind: N, frame: Partial<Pick<FrameNodes, "daylight" | "sunDir">>): ActorNodes {
  const { digit, position, before } = pieces(s, int(floor(kind.x))), word = floor(kind.y) as N, row = digit.sub(1).max(0) as N, sub = word.mod(4) as N, own = matterOf(row, sub);
  // The number of a sheet comes in steps, so that it is the same all over the sheet, to the last digit.
  const lean = varying(vec4(transformDirection(cameraViewMatrix, normalLocal), floor(fract(kind.x).div(SHARE).mul(255).add(0.5)).div(256)), "vActorNormal") as N;
  const paint = varying(vec4(own.color, own.rough), "vMailPaint") as N, more = varying(vec4(own.metal, row.mul(12).add(word), fract(kind.y).div(SHARE), kind.w), "vMailMatter") as N, rest = varying(vec4(positionGeometry, kind.z), "vMailRest") as N;
  const code = floor(more.y.add(0.5)).toVar() as N, at = rest.xyz as N, inside = select(frontFacing, float(0), float(1)).toVar() as N, eye = positionView.negate().normalize().toVar() as N;

  // How everything runs over the screen is asked for here, before any branch.
  const px = dFdx(positionView).toVar() as N, py = dFdy(positionView).toVar() as N, dx = dFdx(at).toVar() as N, dy = dFdy(at).toVar() as N, flat = lean.xyz.normalize().mul(inside.mul(-2).add(1)).toVar() as N, nx = dFdx(flat).toVar() as N, ny = dFdy(flat).toVar() as N;
  const across = cross(py, flat).toVar() as N, down = cross(flat, px).toVar() as N, det = dot(px, across).toVar() as N, firm = det.abs().max(1e-12).toVar() as N, way = det.sign().toVar() as N;
  // One's own arms are drawn smaller than they are and nearer. A slope in metres of the rest pose has to grow by as much.
  const zoom = px.length().add(py.length()).div(dx.length().add(dy.length()).max(1e-9)).toVar() as N;
  // The way to the eye along the skin, brought back from the view to the rest pose.
  const aslant = eye.sub(flat.mul(dot(eye, flat))).toVar() as N, gaze = dx.mul(dot(aslant, across)).add(dy.mul(dot(aslant, down))).mul(way.mul(zoom).div(firm)).toVar() as N;
  const w = worked({ at, dx, dy, along: rest.w, alongRun: vec2(dFdx(rest.w), dFdy(rest.w)).toVar(), edge: more.w, edgeRun: vec2(dFdx(more.w), dFdy(more.w)).toVar(), gaze: gaze.div(gaze.length().max(1)), color: paint.rgb, rough: paint.w, metal: more.x, open: more.z.clamp(0, 1), made: floor(code.div(12)), sub: code.mod(4), axis: floor(code.div(4)).mod(3), seed: lean.w });

  // A cut face looks everywhere the way the plate does in the middle of it. The inside of a plate is plain and dark.
  const turn = nx.mul(w.back.x).add(ny.mul(w.back.y)).toVar() as N, level = flat.sub(turn.mul(min(float(0.5).div(turn.length().max(1e-6)), 1)).mul(inside.oneMinus())).normalize().toVar() as N;
  const rise = across.mul(w.slope.x).add(down.mul(w.slope.y)).mul(way.mul(zoom).div(firm)).mul(inside.oneMinus()) as N, relief = level.sub(rise).normalize().toVar() as N;
  // What turns faster than the points of the screen can follow is no mirror. This is what keeps a row of rivets or a hammered plate from sparkling as it moves.
  const bx = dFdx(relief.sub(flat)).toVar() as N, by = dFdy(relief.sub(flat)).toVar() as N, wild = dot(bx, bx).add(dot(by, by)).mul(0.5).min(0.12) as N, r2 = w.rough.mul(w.rough) as N, rough = r2.mul(r2).add(w.spread).add(wild).clamp(1e-4, 1).sqrt().sqrt() as N;
  // A normal that looks away from the eye is brought back to where it just does not.
  const normal = relief.add(eye.mul(dot(relief, eye).negate().add(0.03).max(0))).normalize().toVar() as N, deep = inside.mul(0.65).oneMinus() as N;
  const n = finishNodes("real", frame, { ...s, position, before, normal, color: w.color.mul(deep), rough: mix(rough.clamp(0.2, 0.95), float(0.85), inside), metal: w.metal.mul(inside.oneMinus()), open: w.open.mul(deep), shine: undefined });

  // Brushed metal draws a light out across the brush, under the open sky, where there is a sun to draw. Which side of it faces the sun is still for the surface itself to say.
  const b = frame.sunDir ? brushed(normal, w.brushRun, { across, down, det }, zoom, transformDirection(cameraViewMatrix, lightOver({ sunDir: vec3(frame.sunDir) } as unknown as FrameNodes)), w.brush.mul(inside.oneMinus()).mul(n.light.x.clamp(0, 1))) : null, sun = (b ? w.sun.mul(b.lit) : w.sun) as N;
  // Nothing shines through a plate, and the relief of its own skin keeps the sun out of its folds.
  return { ...n, normal: b ? b.normal : normal, face: normal, thin: Fn(() => { cell.relief.assign(sun); return float(0); })() as N };
}
