/**
 * Shader graph shared by every actor and item material: poses the vertex, then works out the surface of one look.
 * Styles light the result. All nodes read the same vertex layout, so one material covers all actors of a look.
 */
import * as THREE from "three/webgpu";
import { hash3 } from "../../render/core/tsl";
import * as TSL from "three/tsl";
import type { StyleId } from "../../contract";
import type { BlockPaint, FrameNodes, N, StyleRenderer } from "../../render/types";
import { TEXEL_SPAN } from "../mesh/blocks";
import { BLOCK_HALF } from "../mesh/pattern";
import { SUBSTANCES } from "../sculpt/model";
import { HEADER, WIDTH, type PosePalette } from "./palette";

// three's typings lose track of long node chains, so the graph below is written against loose types.
const {
  attribute, cameraViewMatrix, cross, dFdx, dFdy, dot, float, floor, Fn, fract, If, fwidth, int, ivec2, mat3, max, min, mix, mx_noise_float, normalLocal, positionGeometry,
  positionPrevious, positionView, sin, smoothstep, step, textureLoad, transformDirection, uniformArray, varying, vec2, vec3, vec4,
} = TSL as unknown as Record<string, N>;

export type ActorPass = "solid" | "veil";

/** Everything a style needs to light an actor the way it lights its terrain. */
export interface ActorNodes {
  look: StyleId;
  pass: ActorPass;
  /** For `material.positionNode`. World space: actor meshes sit at the origin. Also turns the normal. */
  position: N;
  /** Real look, which averages its frames: where this point was one frame ago, with the pose of then. */
  was?: N;
  /** View-space normal with this look's own relief. */
  normal: N;
  /** Linear albedo, with dye and hurt flash already in. */
  color: N;
  rough: N; metal: N; sheen: N;
  /** Linear emitted light. */
  glow: N;
  /** 0 creased to 1 open. */
  open: N;
  /** Light at the actor: sky, red, green, blue, 0..1. Outside the real look it also holds the nearest lantern, the rim and what the actor gives off. */
  light: N;
  /** Real look: the same additions as linear light leaving the surface. Black elsewhere. */
  shed: N;
  opacity: N;
  /** 1 where this point may be drawn, going to 0 in front of the eye: see `clearOfEye`. */
  clear: N;
  /** 0..1, how much of this point is its own light source. */
  shine: N;
  /** Real look: share of light that comes through, as through an ear. Left out, the style's own guess stands. */
  thin?: N;
  /** Tint of that light, linear. Left out it is the green of a leaf. */
  through?: readonly [number, number, number];
  /** Substance id from SUBSTANCES, constant over a triangle. */
  substance: N;
}

/** Substance of a hide or a coat. */
const FUR = 2;
const GEM = SUBSTANCES.findIndex((s) => s.id === "crystal"), METAL = SUBSTANCES.findIndex((s) => s.id === "metal"), WOOD = SUBSTANCES.findIndex((s) => s.id === "wood");
/** Real look: [grain size x, y, z per metre, relief] and [weave, colour variation, streak, 0] per substance. */
const GRAIN: Record<(typeof SUBSTANCES)[number]["id"], readonly [number, number, number, number, number, number]> = {
  hide: [70, 70, 70, 0.0008, 0, 0.16], cloth: [46, 46, 46, 0.0024, 0.0004, 0.2], fur: [120, 26, 120, 0.0035, 0, 0.35], leather: [130, 130, 130, 0.0012, 0, 0.3],
  wood: [70, 9, 70, 0.0022, 0, 0.4], stone: [34, 34, 34, 0.0045, 0, 0.32], metal: [160, 12, 160, 0.00025, 0, 0.12], paper: [55, 90, 55, 0.0009, 0, 0.12],
  ember: [48, 48, 48, 0.005, 0, 0.4], eye: [1, 1, 1, 0, 0, 0], leaf: [44, 20, 44, 0.0018, 0, 0.3], veil: [40, 10, 40, 0.0014, 0.0008, 0.22],
  crystal: [18, 18, 18, 0.0005, 0, 0.12], sand: [130, 130, 130, 0.003, 0, 0.2], straw: [188, 21, 188, 0.00054, 0, 0.27],
};

/**
 * What is right before the eye would hide the whole view: a finger, a wing, a tail of a body that brushes past. So a body
 * is drawn from `EYE_FULL` blocks on, and dissolves grain by grain until nothing of it is left at `EYE_FROM`. One's own
 * hands stand closer than that and stay.
 */
export const EYE_FROM = 0.14, EYE_FULL = 0.5;
/** Range of the grain that thins a body out. Never 0, so that nothing is left at 0, and never 1, or a whole body would have pinholes. */
export const SIEVE = { from: 0.002, span: 0.995 } as const;
export const clearOfEye = (blocks: number, own = false): number => { const k = Math.min(1, Math.max(0, (blocks - EYE_FROM) / (EYE_FULL - EYE_FROM))); return own ? 1 : k * k * (3 - 2 * k); };

export const toLinear = (c: N): N => c.mul(c.mul(c.mul(0.305306011).add(0.682171111)).add(0.012522878));
const hash = (p: N): N => fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))).mul(43758.5453));

/**
 * How a body stands out in each look: lighter paint on its edge by day, cool light on its edge and all over by night, and
 * lantern light. `mine` is the share of the edge light that first-person hands keep: they need no help to be seen.
 */
const SHOW: Record<StyleId, { day: number; rim: number; fill: number; lamp: number; self: number; mine: number }> = {
  pixel: { day: 0.16, rim: 0.34, fill: 0.035, lamp: 1, self: 0, mine: 0.3 }, voxel: { day: 0.3, rim: 0.42, fill: 0.085, lamp: 0.9, self: 0, mine: 0.3 },
  toon: { day: 0.2, rim: 0.34, fill: 0.04, lamp: 1.1, self: 0, mine: 0.25 }, real: { day: 0.5, rim: 0.32, fill: 0.02, lamp: 0.6, self: 1.1, mine: 0.07 },
};

export function actorNodes(look: StyleId, pass: ActorPass, palette: PosePalette, frame: Pick<FrameNodes, "time"> & Partial<Pick<FrameNodes, "daylight" | "sunDir" | "sunSide" | "hush">>, blockPaint?: StyleRenderer["blockPaint"]): ActorNodes {
  const show = SHOW[look], time = frame.time as N, dark = float(1).sub(frame.daylight ?? 1).clamp(0, 1) as N;
  const base = int(attribute("aBase", "float").add(0.5)) as N;
  const read = (i: N): N => textureLoad(palette.texture, ivec2(i.bitAnd(int(WIDTH - 1)), i.shiftRight(int(8))));
  const bind = attribute("bind", "vec4") as N, paint = attribute("paint", "vec4") as N, finish = attribute("finish", "vec4") as N, rest = positionGeometry as N;
  const boneAt = (k: N, last: number): N => base.add(HEADER).add(int(k.mul(255).add(0.5)).mul(3)).add(last);
  const move = (p: N, first: N): N => vec3(dot(read(first), p), dot(read(first.add(1)), p), dot(read(first.add(2)), p));

  const head0 = read(base) as N, head2 = read(base.add(2)) as N, head3 = read(base.add(3)) as N, place = varying(read(base.add(1)), "vActorLight") as N;
  const wind = look === "pixel" ? null : Fn(() => {
    const h = read(base).toVar(), ph = read(base.add(3)).x, p = rest.div(max(h.w, 0.001)).mul(0.16);
    const a = time.mul(2.3).add(ph), v = vec3(sin(a.add(p.y.mul(5)).add(p.z.mul(3))), sin(a.mul(1.3).add(p.x.mul(6))).mul(0.5), sin(a.mul(0.8).add(p.y.mul(4)).add(1.7)));
    return v.mul(bind.w).mul(h.w);
  })() as N;

  const position = Fn((_: unknown, builder: N) => {
    const p4 = vec4(rest, 1), n4 = vec4(normalLocal, 0), w = bind.z;
    const b0 = boneAt(bind.x, 0).toVar(), b1 = boneAt(bind.y, 0).toVar();
    if (builder?.needsPreviousData?.()) {
      // Last frame's matrices sit right after this frame's, one skeleton further on.
      const n = int(read(base.add(3)).z.add(0.5)).mul(3), q0 = b0.add(n), q1 = b1.add(n);
      positionPrevious.assign(mix(move(p4, q0), move(p4, q1), w));
    }
    let world = mix(move(p4, b0), move(p4, b1), w) as N;
    if (wind) world = world.add(wind);
    normalLocal.assign(mix(move(n4, b0), move(n4, b1), w).normalize());
    return world;
  })() as N;
  const before = Fn(() => {
    const n = int(read(base.add(3)).z.add(0.5)).mul(3), p4 = vec4(rest, 1), old = mix(move(p4, boneAt(bind.x, 0).add(n)), move(p4, boneAt(bind.y, 0).add(n)), bind.z) as N;
    return wind ? old.add(wind) : old;
  })() as N;

  // Bone axes in the world, to turn relief that is worked out in rest pose.
  const axis = (k: 0 | 1): N => varying(Fn(() => move(k === 0 ? vec4(1, 0, 0, 0) : vec4(0, 1, 0, 0), boneAt(bind.x, 0)).normalize())(), `vActorAxis${k}`) as N;
  // WebGPU passes at most 16 values from vertex to pixel, and the styles need about half of them for light, fog and
  // motion. So dye, glow, flash and opacity are worked out per vertex and every value below fills all four slots.
  const real = look === "real", slot = int(finish.x.mul(255).add(0.5)) as N;
  const table = uniformArray(SUBSTANCES.map((s) => new THREE.Vector4(s.rough, s.metal, s.sheen, GRAIN[s.id][5])), "vec4") as N, row = table.element(slot) as N;
  const grain = uniformArray(SUBSTANCES.map((s) => new THREE.Vector4(GRAIN[s.id][0], GRAIN[s.id][1], GRAIN[s.id][2], GRAIN[s.id][3])), "vec4") as N;
  const weave = uniformArray(SUBSTANCES.map((s) => GRAIN[s.id][4]), "float") as N;
  // Between saffron and shade the pixel look has only olive, so dyed cloth is laid on a step brighter there.
  // Under a real sun the same cloth would be as loud as a road sign, so there it is a quieter, heavier weave.
  const vivid = look === "pixel" ? vec3(1.3) : real ? vec3(0.66, 0.68, 0.9) : vec3(1), dyed = pass === "solid" ? toLinear(paint.xyz).mul(mix(vec3(1), head2.xyz.mul(vivid), finish.w)) : toLinear(paint.xyz);
  const vPaint = varying(vec4(dyed, paint.w.mul(head2.w)), "vActorPaint") as N;                                   // colour, shine
  const vRest = varying(vec4(rest, head0.y), "vActorRest") as N;                                                  // rest position, flash
  const vFinish = varying(vec4(finish.xyz, pass === "veil" ? finish.w.mul(head3.y) : head3.y), "vActorFinish") as N; // substance, seam, open, opacity (solid: see `wearing`)
  // Roughness, metal, sheen, and one number that means something else in each look.
  const matter = varying(vec4(row.xyz, look === "pixel" ? bind.w : look === "voxel" ? head0.z : row.w), "vActorMatter") as N;
  const vNormal = varying(vec4(transformDirection(cameraViewMatrix, normalLocal), real ? weave.element(slot).mul(head3.w) : float(0)), "vActorNormal") as N;
  // The nearest lantern, seen from the camera, so that its light can be worked out per pixel.
  const vLamp = varying(Fn(() => { const l = read(base.add(4)); return vec4(cameraViewMatrix.mul(vec4(l.xyz, 1)).xyz, l.w); })(), "vActorLamp") as N;
  const sub = int(vFinish.x.mul(255).add(0.5)) as N, faceNormal = vNormal.xyz as N, restAt = vRest.xyz as N, own = matter.w as N;

  // Share of the marks that make others stand out: none in one's own hands.
  const others = vFinish.w.clamp(0, 1) as N;
  // Blocks that are carried or lie about wear the pictures of the placed ones, in styles that keep those on the graphics card.
  const printed = blockPaint && pass === "solid" ? carried(blockPaint, restAt, faceNormal, vFinish.w) : null;
  const shine = (printed ? mix(vPaint.w, printed.glow, printed.on).toVar() : vPaint.w) as N;
  let was: N | undefined, color = vPaint.xyz as N, rough = matter.x as N, metal = matter.y as N, open = vFinish.z as N, normal = faceNormal.normalize() as N;

  if (look === "pixel") {
    // Four flat tones per colour, laid out on the texel grid of each box face.
    // Blocks come with the texels of their own picture and have both channels full.
    const cell = floor(vFinish.yz.mul(TEXEL_SPAN).add(0.001)) as N, h = hash(vec3(cell, own.mul(97))), plain = step(cell.x.add(cell.y), TEXEL_SPAN * 2 - 0.5) as N;
    color = color.mul(mix(float(1), step(0.72, h).mul(0.16).add(step(h, 0.26).mul(-0.17)).add(1), shine.oneMinus().clamp(0, 1).max(0).mul(plain)));
    open = float(1);
  } else if (look === "voxel") {
    const restN = varying(attribute("normal", "vec3"), "vActorRestN") as N;
    const at = restAt.div(own), across = restN.abs().greaterThan(0.5).select(float(0), float(1)) as N;
    const near = smoothstep(0.48, 0.05, fwidth(at).length()) as N;
    const f = fract(at).sub(0.5), lean = smoothstep(0.395, 0.5, f.abs()).mul(f.sign()).mul(across).mul(near) as N;
    const x = axis(0), y = axis(1), z = cross(x, y), n = restN.add(lean.mul(0.24)).normalize() as N;
    normal = transformDirection(cameraViewMatrix, x.mul(n.x).add(y.mul(n.y)).add(z.mul(n.z))).normalize();
    const edge = max(max(lean.x.abs(), lean.y.abs()), lean.z.abs()), id = hash3(at.sub(restN.mul(0.5)));
    // Keep the sculpt's little planes visible in a held item. Fade the
    // per-cube tone with the bevel so distant animals stay steady in motion.
    const grain = id.sub(0.5).mul(0.36).mul(near).add(1);
    // Separate catching edges from recesses, especially on the forearm close to the eye.
    const bevel = dot(lean, vec3(-0.078, 0.12, 0.056)).sub(edge.mul(0.097));
    color = color.mul(grain).mul(bevel.add(1));
  } else if (look === "toon") {
    // Brass wire where two enamels meet, with the glaze pooling darker beside it.
    if (printed) color = mix(color, printed.color, printed.on) as N;
    const d = vFinish.y as N, aa = fwidth(d).max(0.001), wire = smoothstep(aa, aa.negate(), d.sub(0.15)) as N;
    const pool = smoothstep(0.12, 0.85, d) as N;
    color = mix(color.mul(mix(float(0.72), float(1.04), pool)), toLinear(vec3(0.78, 0.604, 0.294)), wire);
    metal = mix(metal, float(0.9), wire); rough = mix(min(rough, 0.34), float(0.26), wire);
    if (printed) metal = max(metal, printed.metal.mul(printed.on)) as N;
  } else {
    // Relief shrinks with the body, or first-person arms would look like gravel.
    const line = grain.element(sub) as N, sent = varying(vec4(before, head3.w), "vActorWas") as N, ga = vec4(line.xyz, line.w.mul(sent.w)) as N;
    was = sent.xyz as N;
    const q = restAt.mul(ga.xyz) as N, fade = smoothstep(0.9, 0.25, fwidth(q).length()) as N;
    const n1 = mx_noise_float(q) as N, n2 = mx_noise_float(q.mul(2.7).add(9.1)) as N;
    // Threads: two crossing sets of ridges.
    const t = restAt.mul(1150) as N, threads = sin(t.x.add(t.z)).mul(sin(t.y)).mul(smoothstep(1.6, 0.5, fwidth(t).length())) as N;
    const height = n1.mul(0.7).add(n2.mul(0.35)).mul(ga.w).mul(fade).add(threads.mul(vNormal.w)) as N;
    // What a tool has been through. Iron keeps the dark scale of the forge where nothing rubs it, shows the hammer, and is
    // scratched bright along its length; its edges are paler paint already and stay clean. A haft shows its long grain, and is dark
    // and smooth where the hand holds it.
    const iron = sub.equal(int(METAL)).select(float(1), float(0)).toVar() as N, timber = sub.equal(int(WOOD)).select(float(1), float(0)).toVar() as N, close = smoothstep(0.0032, 0.0011, fwidth(restAt).length()) as N;
    const pale = dot(color, vec3(0.3, 0.55, 0.15)) as N, hammered = mx_noise_float(restAt.mul(46)) as N, scale = smoothstep(-0.75, 0.8, hammered.mul(0.5).add(mx_noise_float(restAt.mul(170)).mul(0.4)).add(smoothstep(0.13, 0.03, restAt.z.abs()).mul(0.55))).mul(smoothstep(0.8, 0.45, pale)).mul(iron).toVar() as N;
    const scratch = smoothstep(0.42, 0.6, mx_noise_float(restAt.mul(vec3(520, 26, 60)).add(3.3))).mul(iron).mul(close) as N;
    const handled = mx_noise_float(restAt.mul(vec3(20, 5, 20)).add(8.1)).mul(0.5).add(smoothstep(0.24, 0.05, restAt.y.add(0.03).abs()).mul(0.45)).add(0.2).clamp(0, 1).mul(timber) as N;
    const rings = mx_noise_float(restAt.mul(vec3(210, 4.5, 210))).mul(0.65).add(mx_noise_float(restAt.mul(vec3(520, 9, 520))).mul(0.35).mul(close)).mul(timber) as N, check = smoothstep(0.2, 0.75, rings) as N;
    normal = bump(faceNormal.normalize(), height.add(hammered.mul(iron).mul(0.0011).sub(rings.mul(0.0003)).sub(scratch.mul(0.0002)).mul(sent.w)));
    // The drawn looks give their iron a blue of its own. Bare iron has none: what is blue about it is the sky it mirrors.
    const most = max(max(color.x, color.y), color.z) as N, least = min(min(color.x, color.y), color.z) as N, plain = smoothstep(0.42, 0.2, most.sub(least).div(most.max(0.01))).mul(iron) as N;
    color = mix(color, vec3(1.03, 1, 0.95).mul(pale), plain.mul(0.85)) as N;
    color = color.mul(scale.mul(-0.62).add(1)).mul(scratch.mul(0.35).add(1)).mul(mix(vec3(1), vec3(0.62, 0.52, 0.43), handled)).mul(rings.mul(0.16).add(1).sub(check.mul(0.28))) as N;
    // Gems are as clear as ice under a real sky, and only their depth has a colour.
    color = mix(color, mix(vec3(pale), color, 0.42).mul(1.05), sub.equal(int(GEM)).select(float(1), float(0)).mul(smoothstep(0.15, 0.4, color.z.sub(color.x).div(color.z.max(0.01))))) as N;
    rough = rough.add(iron.mul(0.14)).add(scale.mul(0.3)).sub(scratch.mul(0.1)).sub(handled.mul(0.2)); metal = metal.mul(scale.mul(-0.45).add(1)) as N;
    const grained = color.mul(n1.add(n2.mul(0.5)).mul(own).mul(fade).add(1)).mul(mix(float(0.74), float(1), open)) as N;
    color = grained; rough = rough.add(n2.mul(0.07)).clamp(0.05, 1);
    if (printed) { color = mix(grained, printed.color, printed.on) as N; rough = mix(rough, printed.rough, printed.on) as N; metal = mix(metal, printed.metal, printed.on) as N; open = mix(open, printed.open, printed.on) as N; normal = mix(normal, printed.lean, printed.on).normalize(); }
  }

  // Locks and cloth are seen from behind too. Leaning such normals back toward the eye keeps them lit.
  if (look === "toon" || look === "real") { const eye = positionView.negate().normalize() as N; normal = normal.add(eye.mul(max(dot(normal, eye).negate().add(0.1), 0))).normalize(); }

  // The style lays plain white light over every place that mirrors the sun, which turns hides and what lies in one's own hand to glass.
  // Their normals keep just clear of that spot.
  if (look === "toon" && pass === "solid" && frame.sunDir) {
    const eye = positionView.negate().normalize() as N, h = eye.add(transformDirection(cameraViewMatrix, frame.sunDir)).normalize() as N, near = dot(normal, h).toVar() as N;
    const aside = normal.sub(h.mul(near)).toVar() as N, bent = h.mul(0.95).add(aside.div(aside.length().max(1e-4)).mul(0.3122)) as N;
    const mine = others.oneMinus().mul(step(metal, 0.5)) as N;
    normal = mix(normal, bent, step(0.95, near).mul(max(mine, sub.equal(int(FUR)).select(float(1), float(0))))).normalize();
  }

  // A figure must stand clear of the ground behind it. Its edge catches the sky: a lighter paint by day, a cool light by night.
  const toEye = positionView.negate().normalize() as N, facing = dot(normal, toEye).clamp(0, 1) as N, up = transformDirection(cameraViewMatrix, vec3(0, 1, 0)) as N;
  const edge = look === "pixel" ? step(facing, 0.4) : look === "toon" ? smoothstep(0.44, 0.38, facing) : look === "voxel" ? smoothstep(0.62, 0.2, facing) : facing.oneMinus().pow(2.6);
  const share = (pass === "solid" ? mix(float(show.mine), float(1), others) : float(1)) as N;
  const rim = (edge as N).mul(dot(normal, up).mul(0.4).add(0.6)).mul(shine.oneMinus().clamp(0, 1).max(0)).mul(share) as N;
  color = color.mul(rim.mul(show.day).mul(dark.oneMinus()).add(1)).add(vec3(0.05, 0.06, 0.07).mul(rim.mul(dark.oneMinus()))) as N;
  // Warm light of the lantern at a Maker's hip, on its owner and on whoever comes close.
  const toLamp = vLamp.xyz.sub(positionView) as N, far = toLamp.length().max(0.05) as N;
  const lamp = dot(normal, toLamp.div(far)).mul(0.6).add(0.4).max(0).mul(vLamp.w).mul(smoothstep(7, 1, far)).div(far.mul(far).mul(0.9).add(1)) as N;
  const added = vec3(1, 0.7, 0.4).mul(lamp.mul(show.lamp)).add(vec3(0.5, 0.62, 0.95).mul(rim.mul(show.rim).add(share.mul(show.fill))).mul(dark)) as N;
  // Glowing parts stand in light of their own colour, or lamps would bleach to white.
  const peak = max(max(color.x, color.y), max(color.z, 0.02)) as N, self = mix(vec3(1), color.div(peak), 0.6).mul(shine.min(1)) as N;
  // The real look may swap the light given here for its own bounced light, depending on tier and graphics backend. So what
  // actors add leaves the surface as light of its own there, which every path keeps.
  const light = (real ? place : vec4(place.x, max(place.yzw, self).add(added).min(1))) as N;
  const shed = (real ? color.mul(added.add(shine.mul(show.self))) : vec3(0)) as N;

  // Being hit: a quick warm flush that stays readable in every look.
  // Your own hands take only a hint of it, and no light of their own: in the dark they would outshine everything else.
  const theirs = (pass === "solid" ? others : float(1)) as N, flash = vRest.w.mul(mix(float(0.3), float(1), theirs)) as N;
  // Preserve the creature's eyes and surface detail through a short warm flash.
  color = mix(color, vec3(1, 0.36, 0.24), flash.mul(flash).mul(0.38));
  const glow = color.mul(shine).add(vec3(0.5, 0.1, 0.05).mul(flash).mul(theirs).mul(0.5)) as N;
  return { look, pass, position, was, normal, color, rough, metal, sheen: matter.z, glow, open, light, shed, shine: shine.min(1), opacity: pass === "veil" ? vFinish.w : float(1), substance: sub,
    clear: mix(float(1), smoothstep(EYE_FROM, EYE_FULL, positionView.length()), theirs) as N };
}

/**
 * Number that `vFinish.w` carries for what is not a plain body: a block with this id, in one's own hand or not. Bodies carry
 * 1, one's own hands 0. So the part between 0 and 1 always tells whether something belongs to others.
 */
export const wearing = (block: number, own: boolean): number => (own ? -1 - block : 2 + block);
/** Asks the style how a block looks at a place of its rest pose. `on` is 1 where there is one; `lean` is the normal it gives, in view space. */
function carried(paint: NonNullable<StyleRenderer["blockPaint"]>, rest: N, normal: N, worn: N): BlockPaint & { on: N; lean: N } {
  // Which face this is comes from the slope of the rest position, so rounded edges need no choice of their own.
  const rx = dFdx(rest).toVar() as N, ry = dFdy(rest).toVar() as N, px = dFdx(positionView).toVar() as N, py = dFdy(positionView).toVar() as N;
  const n = cross(rx, ry).mul(dot(cross(px, py), normal).sign()).toVar() as N, a = n.abs().toVar() as N, side = float(BLOCK_HALF * 2) as N;
  const level = a.y.greaterThan(a.x.max(a.z)).toVar() as N, along = a.x.greaterThan(a.z).toVar() as N, on = (v: N): N => level.select(v.xz, along.select(v.zy, v.xy)) as N;
  const face = level.select(n.y.greaterThan(0).select(int(2), int(3)), along.select(n.x.greaterThan(0).select(int(0), int(1)), n.z.greaterThan(0).select(int(4), int(5)))).toVar() as N;
  const uv = on(rest.div(side).add(vec3(0.5, 0, 0.5))).clamp(0.002, 0.998).toVar() as N, dx = on(rx).div(side).toVar() as N, dy = on(ry).div(side).toVar() as N;
  const id = worn.lessThan(-0.5).select(worn.negate().sub(1), worn.sub(2)).add(0.5).toVar() as N, is = worn.lessThan(-0.5).or(worn.greaterThan(1.5)).toVar() as N;
  // Most of what this material draws are bodies: they skip the pictures.
  const all = Fn(() => {
    const m = mat3(vec3(0), vec3(0.8, 0, 1), vec3(0)).toVar();
    // Worked out here, before any branch: a value first asked for inside a choice of the picture would be there for that choice only.
    const place = { block: int(id).toVar(), face: face.toVar(), uv: uv.toVar(), dx: dx.toVar(), dy: dy.toVar() };
    If(is, () => { const p = paint(place); m.assign(mat3(p.color, vec3(p.rough, p.metal, p.open), vec3(p.glow, p.tilt))); });
    return m;
  })().toVar() as N, matter = all.element(int(1)) as N, rest3 = all.element(int(2)) as N, tilt = rest3.yz as N;
  const det = dx.x.mul(dy.y).sub(dx.y.mul(dy.x)).toVar() as N, t = px.mul(dy.y).sub(py.mul(dx.y)).mul(det.sign()) as N, b = py.mul(dx.x).sub(px.mul(dy.x)).mul(det.sign()) as N;
  const unit = (v: N): N => v.div(v.length().max(1e-9)) as N, lean = unit(normal.mul(tilt.dot(tilt).oneMinus().max(0.05).sqrt()).add(unit(t).mul(tilt.x)).add(unit(b).mul(tilt.y)));
  return { on: is.select(float(1), float(0)), color: all.element(int(0)), rough: matter.x, metal: matter.y, open: matter.z, glow: rest3.x, tilt, lean };
}

/** Tilts a view-space normal by a height field, from screen derivatives. */
function bump(n: N, height: N): N {
  const px = dFdx(positionView), py = dFdy(positionView), r1 = cross(py, n), r2 = cross(n, px), det = dot(px, r1) as N;
  const grad = r1.mul(dFdx(height)).add(r2.mul(dFdy(height))).mul(det.sign());
  return det.abs().max(1e-9).mul(n).sub(grad).normalize();
}
