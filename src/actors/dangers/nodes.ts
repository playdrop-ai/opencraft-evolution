/**
 * The real look of our three dangers. "body" is cloth that tears thread by thread, dry skin, bone and burning coal. "air" is
 * a box of fire or smoke: one square toward the eye, and at each pixel a walk through the cloud behind it.
 *
 * All three live where it is dark, and the film of this look lets what is nearly black fall to black. So nothing here is darker than singed felt is,
 * felt has the pale down that catches light at its folds, and each of them brings a light that falls on its own body: see `KINDS`.
 */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import { cell } from "../../render/styles/real/cell";
import { burning, fire, startAt } from "../../render/styles/real/flame";
import { lightOver } from "../../render/styles/real/ground/foliage";
import { smoothstep } from "../../render/styles/real/tsl";
import type { FrameNodes, N } from "../../render/types";
import { EYE_FROM, EYE_FULL, type ActorNodes } from "../draw/nodes";
import { HEADER, WIDTH, type PosePalette } from "../draw/palette";
import { substanceId } from "../sculpt/model";
import { dimming, emberwisp, hushling } from "./index";
import { KINDS, type Kind } from "./rigs";

const { attribute, Break, cameraPosition, cameraViewMatrix, cos, cross, dFdx, dFdy, Discard, dot, exp, float, floor, Fn, fract, fwidth, If, int, ivec2, Loop, max, min, mix, mx_noise_float, normalLocal, positionGeometry, positionPrevious, positionView, pow, property, screenCoordinate, select, sin, step, texture3D, textureLoad, transformDirection, varying, vec2, vec3, vec4 } = TSL as unknown as Record<string, N>;

/** Steps through a box of air: fewer on small screens, where the squares are small too. */
export const STEPS = { small: 11, large: 22 } as const;
const SIDE = 32;
let cloud: THREE.Data3DTexture | null = null;
/** A block of soft noise that repeats without a seam: two sizes of lumps, 32 kB, made on the spot. */
export function cloudTexture(): THREE.Data3DTexture {
  if (cloud) return cloud;
  const grid = (n: number, seed: number): Float32Array => { const g = new Float32Array(n ** 3); let h = seed; for (let i = 0; i < g.length; i++) { h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0; h ^= h >>> 13; g[i] = (h >>> 0) / 4294967296; } return g; };
  const data = new Uint8Array(SIDE ** 3), soft = (t: number): number => t * t * (3 - 2 * t), layers = [[8, 0.68, grid(8, 7)], [16, 0.32, grid(16, 91)]] as const;
  for (let z = 0; z < SIDE; z++) for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    let v = 0;
    for (const [n, much, g] of layers) {
      const at = [x, y, z].map((c) => (c / SIDE) * n), i = at.map(Math.floor), f = at.map((c, k) => soft(c - i[k])), q = (a: number, b: number, c: number): number => g[((i[0] + a) % n) + n * ((i[1] + b) % n) + n * n * ((i[2] + c) % n)], l = (a: number, b: number, t: number): number => a + (b - a) * t;
      v += much * l(l(l(q(0, 0, 0), q(1, 0, 0), f[0]), l(q(0, 1, 0), q(1, 1, 0), f[0]), f[1]), l(l(q(0, 0, 1), q(1, 0, 1), f[0]), l(q(0, 1, 1), q(1, 1, 1), f[0]), f[1]), f[2]);
    }
    data[x + SIDE * (y + SIDE * z)] = Math.round(v * 255);
  }
  cloud = new THREE.Data3DTexture(data, SIDE, SIDE, SIDE);
  cloud.format = THREE.RedFormat; cloud.minFilter = cloud.magFilter = THREE.LinearFilter; cloud.wrapS = cloud.wrapT = cloud.wrapR = THREE.RepeatWrapping; cloud.needsUpdate = true;
  return cloud;
}

const linear = (c: N): N => c.mul(c.mul(c.mul(0.305306011).add(0.682171111)).add(0.012522878)) as N;
/** Colour of what glows by its heat, 0..1: from a dull red through orange to a yellow that is nearly white. Brightness rises with it. */
const blaze = (h: N): N => mix(mix(vec3(0.75, 0.055, 0.004), vec3(1, 0.23, 0.02), smoothstep(0.08, 0.4, h)), mix(vec3(1, 0.42, 0.07), vec3(1, 0.74, 0.34), smoothstep(0.72, 1, h)), smoothstep(0.34, 0.76, h)) as N;
/** What glows without burning. The camera makes good only half of what the day does to it, so that it is faint at noon and never a white hole by night. */
const awake = (): N => burning.sqrt() as N;

type Frame = Pick<FrameNodes, "time"> & Partial<Pick<FrameNodes, "daylight" | "sunDir">>;
function skeleton(palette: PosePalette) {
  const base = int(floor((attribute("aBase", "float") as N).add(0.001))) as N, read = (i: N): N => textureLoad(palette.texture, ivec2(i.bitAnd(int(WIDTH - 1)), i.shiftRight(int(8))));
  const bind = attribute("bind", "vec4") as N, w = attribute("share", "vec4") as N, boneAt = (k: N, last: N | number): N => base.add(HEADER).add(int(k.mul(255).add(0.5)).mul(3)).add(last);
  const move = (p: N, first: N): N => vec3(dot(read(first), p), dot(read(first.add(1)), p), dot(read(first.add(2)), p));
  const blend = (p: N, extra: N | number): N => move(p, boneAt(bind.x, extra)).mul(w.x).add(move(p, boneAt(bind.y, extra)).mul(w.y)).add(move(p, boneAt(bind.z, extra)).mul(w.z)).add(move(p, boneAt(bind.w, extra)).mul(w.w));
  // Which of the three it is: none has as many bones as another, and the head of its pose says how many.
  const bones = read(base.add(3)).z as N, kind = step(emberwisp.bones.length + 0.5, bones).add(step(hushling.bones.length + 0.5, bones)) as N;
  /** A place or a way that is fixed to any one bone of this body, now. */
  const on = (bone: N, p: N): N => move(p, base.add(HEADER).add(int(bone.add(0.5)).mul(3)));
  return { base, read, blend, kind, on, one: (p: N): N => move(p, boneAt(bind.x, 0)), old: () => int(bones.add(0.5)).mul(3) as N };
}
/** What belongs to one of the three, by its number. */
const each = (kind: N, of: (k: Kind) => N): N => select(kind.lessThan(0.5), of(KINDS[0]), select(kind.lessThan(1.5), of(KINDS[1]), of(KINDS[2]))) as N;

/** The number of its matter and which of the three it is go to a pixel as one: there are fewer matters than this. */
const WHOSE = 32;
/** Smoke and worn cloth let light through as it is. */
const PLAIN = [1, 0.95, 0.88] as const;

export function dangerNodes(layer: "body" | "air", palette: PosePalette, frame: Frame, small = false): ActorNodes & { thin: N } {
  return layer === "body" ? body(palette, frame) : air(palette, frame, small);
}

function body(palette: PosePalette, frame: Frame): ActorNodes & { thin: N } {
  const { base, read, blend, old, kind, on } = skeleton(palette), rest = positionGeometry as N, time = frame.time as N;
  const paint = attribute("paint", "vec4") as N, finish = attribute("finish", "vec4") as N, uv4 = attribute("uv4", "vec4") as N, packed = attribute("normal", "vec4") as N, head0 = read(base) as N;
  const woven = step(0, uv4.x) as N, down = uv4.y.mul(8) as N, across = uv4.x.mul(16) as N;
  // Loose cloth stirs, the more the further it hangs from where it lies on something.
  const stir = Fn(() => { const t = time.add(read(base.add(3)).x), k = smoothstep(0.35, 1, down.div(finish.y.mul(5).add(1.1))).mul(woven), a = across.mul(1.9), v = vec3(sin(t.mul(1.9).add(a).sub(down.mul(2.2))), sin(t.mul(2.6).add(a.mul(1.7))).mul(0.3), sin(t.mul(1.6).add(a.mul(1.3)).sub(down.mul(1.8)).add(2))); return v.mul(k).mul(finish.y.mul(0.09).add(0.012)); })() as N;
  const position = Fn((_: unknown, builder: N) => {
    const p4 = vec4(rest, 1);
    if (builder?.needsPreviousData?.()) positionPrevious.assign(blend(p4, old()).add(stir));
    normalLocal.assign(blend(vec4(packed.xyz, 0), 0).normalize());
    return blend(p4, 0).add(stir);
  })() as N;
  const before = Fn(() => blend(vec4(rest, 1), old()).add(stir))() as N;
  /** Its own light: where it is before the eye, and how strong. It swells and dies down with the bone it hangs on, as a drop that drinks or a fire that goes out. */
  const glow = Fn(() => {
    const bone = each(kind, (k) => float(k.glow.bone)).toVar() as N, tall = on(bone, vec4(0, 1, 0, 0)).toVar() as N;
    return vec4(cameraViewMatrix.mul(vec4(on(bone, vec4(each(kind, (k) => vec3(...k.glow.at)), 1)), 1)).xyz, each(kind, (k) => float(k.glow.power)).mul(dot(tall, tall)));
  })() as N;
  // The bakery took the two sides of the cloth for each other: what looks out was painted as lining, with a fifth of its own colour left in it, and what looks in
  // as felt. That fifth is enough to have the colour back. `outer` is the side that looks out.
  const outer = uv4.w as N, lining = each(kind, (k) => vec3(...k.lining)) as N, dyed = mix(paint.xyz, mix(mix(lining, paint.xyz, 0.2), paint.xyz.sub(lining.mul(0.8)).mul(5).clamp(0, 1), step(0.5, outer)), woven) as N;
  /** Light of the nearest lantern anyone carries, as it falls on everybody else here. Found at the corners, which lie close enough: a pixel is sent no more than other bodies send. */
  const lantern = Fn(() => { const l = read(base.add(4)).toVar(), to = l.xyz.sub(before).toVar(), off = to.length().max(0.05).toVar(); return dot(normalLocal, to.div(off)).mul(0.6).add(0.4).max(0).mul(l.w).mul(smoothstep(7, 1, off)).div(off.mul(off).mul(0.9).add(1)).mul(0.6); })() as N;
  const vPaint = varying(vec4(linear(dyed), paint.w), "vDangerPaint") as N, vMatter = varying(vec4(finish.x.mul(255).add(kind.mul(WHOSE)), finish.y, finish.z, head0.x), "vDangerMatter") as N, vCloth = varying(vec4(across, down, uv4.z, outer.oneMinus()), "vDangerCloth") as N;
  const vNormal = varying(vec4(transformDirection(cameraViewMatrix, normalLocal), lantern), "vDangerNormal") as N, vWas = varying(vec4(before, head0.y), "vDangerWas") as N, vRest = varying(vec4(rest, read(base.add(3)).x), "vDangerRest") as N, place = varying(read(base.add(1)), "vDangerLight") as N, vGlow = varying(glow, "vDangerGlow") as N;

  const whose = floor(vMatter.x.add(0.5).div(WHOSE)) as N, sub = floor(vMatter.x.add(0.5).sub(whose.mul(WHOSE))) as N, is = (n: number): N => step(sub.sub(n).abs(), 0.5) as N;
  // What is no cloth lies far below 0 on it.
  const cloth = step(-0.5, vCloth.x) as N, coal = is(substanceId("ember")), skin = is(substanceId("hide")), bone = is(substanceId("paper")), drop = is(substanceId("crystal")), hollow = is(substanceId("cloth")).mul(cloth.oneMinus()) as N;
  const at = vCloth.xy as N, edge = vCloth.z as N, rag = vMatter.y.mul(0.25) as N, inside = vCloth.w.mul(cloth) as N, p = vRest.xyz as N, face = vNormal.xyz.normalize() as N, eye = positionView.negate().normalize() as N, t = time.add(vRest.w) as N;
  const fine = (freq: number): N => smoothstep(0.75, 0.2, fwidth(p.mul(freq)).length()) as N;
  /** Height of the surface in metres, how dark its hollows are, and how far a thread is worn or how hot a joint is. */
  const shape = Fn(() => {
    const out = vec4(0, 1, 0, 0).toVar();
    If(cloth.greaterThan(0.5), () => {
      // Long hanging folds, creases that run with them, then the threads themselves.
      const fold = mx_noise_float(vec3(at.x.mul(4.6), at.y.mul(1.05), 5)).toVar() as N, crease = mx_noise_float(vec3(at.x.mul(11), at.y.mul(2.6), 3)).add(mx_noise_float(vec3(at.x.mul(27), at.y.mul(7), 8)).mul(0.5)).toVar() as N, weave = sin(at.x.mul(1900)).mul(sin(at.y.mul(1900))).mul(smoothstep(1.6, 0.4, fwidth(at.mul(1900)).length())) as N;
      const coarse = mx_noise_float(vec3(at.x.mul(160), at.y.mul(34), 1)).mul(fine(120)).toVar() as N;
      out.assign(vec4(fold.mul(0.016).add(crease.mul(0.0085)).add(coarse.mul(0.0021)).add(weave.mul(0.00022)), crease.mul(0.36).add(fold.mul(0.24)).add(1).add(coarse.mul(0.4)), smoothstep(0.12, 0.62, crease.add(fold.mul(0.5)).add(coarse.mul(0.4))), 0));
    }).ElseIf(coal.greaterThan(0.5), () => {
      // Charred wood breaks into plates. Heat shows in the deep joints of the lump, and as hairlines where two plates part; from afar those run together.
      const a = mx_noise_float(p.mul(26)).abs().toVar(), b = mx_noise_float(p.mul(64).add(5)).abs().toVar(), gap = min(a, b.mul(1.5).add(0.03)).toVar() as N;
      // A line is never drawn finer than a pixel, only fainter, or it would flicker. The crust beside it glows dully.
      const pixel = fwidth(gap).mul(0.7).min(0.2) as N, line = smoothstep(pixel.add(0.055), 0, gap).mul(float(0.055).div(pixel.add(0.055))) as N, halo = exp(gap.mul(-13)).mul(0.26) as N;
      out.assign(vec4(smoothstep(0, 0.14, gap).mul(0.006).add(b.mul(0.003)), smoothstep(0, 0.2, gap).mul(0.75).add(0.25), max(mix(float(0.2), max(line, halo), fine(26)), smoothstep(0.55, 0.28, vMatter.z)), smoothstep(0.1, 0.25, gap)));
    }).Else(() => {
      const stringy = mx_noise_float(p.mul(vec3(46, 20, 46))).add(mx_noise_float(p.mul(120)).mul(0.5).mul(fine(100))) as N, crack = smoothstep(0.03, 0.002, mx_noise_float(p.mul(vec3(9, 6, 9)).add(mx_noise_float(p.mul(30)).mul(0.35))).abs()).mul(bone) as N;
      out.assign(vec4(stringy.mul(mix(float(0.003), float(0.0011), bone)).sub(crack.mul(0.004)), stringy.mul(0.2).add(1).mul(crack.mul(0.62).oneMinus()), 0, 0));
    });
    return out;
  })().toVar() as N;
  const px = dFdx(positionView) as N, py = dFdy(positionView) as N, r1 = cross(py, face) as N, r2 = cross(face, px) as N, det = dot(px, r1) as N;
  let normal = det.abs().max(1e-9).mul(face).sub(r1.mul(dFdx(shape.x)).add(r2.mul(dFdy(shape.x))).mul(det.sign())).normalize() as N;
  normal = normal.add(eye.mul(max(dot(normal, eye).negate().add(0.08), 0))).normalize();

  // What is left of a torn edge: threads of their own length, longer along the cloth than across.
  const loose = Fn(() => {
    const k = mx_noise_float(vec3(at.x.mul(34), at.y.mul(3), 2)).mul(0.62).add(mx_noise_float(vec3(at.x.mul(150), at.y.mul(7), 4)).mul(0.55).mul(fine(90))).add(0.45).clamp(0, 1.15) as N;
    return edge.sub(rag.mul(k));
  })().toVar() as N;
  const holes = Fn(() => mx_noise_float(vec3(at.mul(vec2(9, 6)), 6)).add(mx_noise_float(vec3(at.mul(vec2(60, 26)), 9)).mul(0.35)).sub(smoothstep(0, 1, down01(at.y, rag)).mul(-0.16)).greaterThan(0.66).select(float(1), float(0)))() as N;
  // Felt that was singed goes on glowing in some places along its tears. The glow creeps, and lights the felt beside it.
  const singed = step(0.75, vMatter.y).mul(cloth) as N, alight = smoothstep(0.02, 0.5, mx_noise_float(vec3(at.mul(vec2(6, 5)), t.mul(0.25)))).mul(singed).toVar() as N;
  const heat = smoothstep(0.05, 0, loose).mul(alight).toVar() as N, spill = smoothstep(0.2, 0.02, loose).mul(alight).mul(0.3) as N;
  const lit = vPaint.w as N, breathe = sin(p.x.mul(31).add(t.mul(0.9))).mul(sin(p.y.mul(27).sub(t.mul(1.3)))).mul(0.25).add(0.8) as N;
  /** One noise for all kinds of matter: stains in cloth, ash on coal, blotches on skin. */
  const spot = mx_noise_float(mix(p.mul(vec3(19, 13, 19)), vec3(at.mul(vec2(2.3, 1.7)), 12), cloth)).toVar() as N;
  /** Down on felt stands off it and is seen against the light at every fold, wherever that light comes from. It follows the smooth surface, or each thread would sparkle. */
  const down1 = dot(face, eye).clamp(0, 1).oneMinus().pow(3).mul(cloth).mul(inside.mul(-0.7).add(1)) as N;
  const color = Fn(() => {
    Discard(cloth.greaterThan(0.5).and(loose.lessThan(0).or(holes.greaterThan(0.5))));
    const own = vPaint.xyz, wool = pow(own, vec3(0.62)).mul(0.8).mul(mix(vec3(0.95, 0.985, 1.05), vec3(1), step(1.5, whose))) as N;
    // Cloth: threads worn pale on the ridges, stains, a dark lining. Burnt black just behind the glow, with a hem of white ash behind that.
    const felt = wool.mul(spot.mul(0.3).add(1)).mul(shape.z.mul(0.38).add(1)).mul(inside.mul(-0.45).add(1)).mul(mix(float(1), smoothstep(0, 0.1, loose).mul(0.82).add(0.18), singed)) as N;
    const ash = smoothstep(0.03, 0.065, loose).mul(smoothstep(0.15, 0.08, loose)).mul(singed).mul(alight.mul(-0.7).add(0.55)) as N;
    const crust = mix(vec3(0.03, 0.025, 0.023), vec3(0.3, 0.285, 0.27), smoothstep(-0.05, 0.4, spot).mul(shape.w).mul(0.6)) as N;
    const flesh = pow(own, vec3(0.85)).mul(spot.mul(0.32).add(1)) as N;
    const c = mix(mix(own, flesh, skin), crust, coal).add(hollow.mul(0.006)).toVar() as N;
    c.assign(mix(c, mix(felt, vec3(0.42, 0.4, 0.38), ash).add(mix(vec3(0.2, 0.212, 0.235), vec3(0.25, 0.235, 0.21), step(1.5, whose)).mul(down1)), cloth).mul(shape.y.max(0.2)));
    return c.mul(vMatter.w.sub(0.5).mul(0.12).add(1)).max(0.0015);
  })().toVar() as N;
  const facing = dot(normal, eye).clamp(0, 1) as N, up = transformDirection(cameraViewMatrix, vec3(0, 1, 0)) as N, rim = facing.oneMinus().pow(3).mul(dot(normal, up).mul(0.4).add(0.6)) as N;
  /** How dark it is around it: under the ground it is night at noon. */
  const dark = (frame.daylight ?? float(1)).mul(smoothstep(0.05, 0.6, place.x)).clamp(0, 1).oneMinus() as N;
  // The light it brings along. Cloth takes it a little around the corner, but lets none of it through: from behind, the hood stays dark.
  const lent = Fn(() => {
    const to = vGlow.xyz.sub(positionView).toVar(), far2 = dot(to, to).toVar(), far = far2.max(1e-6).sqrt().toVar(), wrap = cloth.mul(0.3).add(0.05), turned = dot(normal, to.div(far)).add(wrap).div(wrap.add(1)).max(0).toVar();
    const taken = turned.mul(turned).mul(vMatter.z.mul(0.6).add(0.4)), ends = each(whose, (k) => float(k.glow.reach));
    return each(whose, (k) => vec3(...k.glow.tint)).mul(vGlow.w).mul(taken).mul(smoothstep(0, 0.7, far.div(ends).oneMinus())).div(far2.add(each(whose, (k) => float(k.glow.soft)))).mul(mix(burning, awake(), step(0.5, whose)));
  })() as N;
  /** Dust on what is nearly black. It only shows where such a light is close, or the hollow of a hood would have no depth at all. */
  const dusty = color.add(hollow.mul(0.035)).add(inside.mul(0.03)) as N;
  // A lantern is mostly carried by whoever looks: relief that leans away from the eye leans away from it too.
  const carried = vNormal.w.max(0).mul(dot(normal, eye).add(0.3).div(dot(face, eye).max(0).add(0.3)).clamp(0.45, 1.5)) as N;
  /** How well its fire burns: less while it draws that in, more when it spits, nothing once it is out. Each plate wakes and dulls in its own time. */
  const vigour = vGlow.w.div(KINDS[0].glow.power).clamp(0, 2.2) as N, wakes = sin(t.mul(0.8).add(spot.mul(9))).mul(0.24).add(0.76) as N;
  const joint = shape.z.mul(breathe).mul(wakes).clamp(0, 1).mul(coal).mul(lit.oneMinus()).mul(vigour.min(1).mul(0.85).add(0.15)) as N;
  // The eyes of the coal look out of its heat. Behind the slits of the mask something pale drifts, and the drop is glass: deep in the middle, thin at its rim.
  const drift = sin(p.y.mul(23).sub(t.mul(1.1)).add(sin(p.x.mul(31).add(t.mul(0.4))).mul(1.6))).mul(0.2).add(0.8) as N;
  const stare = vec3(1, 0.56, 0.13).mul(lit.mul(lit)).mul(coal).mul(3).mul(vigour).mul(burning).add(vec3(0.4, 0.95, 0.86).mul(lit.mul(lit)).mul(drift).mul(bone).mul(1.7).mul(awake())).add(vec3(0.3, 0.93, 1).mul(lit).mul(facing.mul(0.75).add(0.25)).mul(drop).mul(5).mul(awake())) as N;
  // A blow beats dust out of felt and bone, which is pale on them. Coal is knocked open: for a moment its joints burn as they do deep inside.
  const flash = vWas.w.mul(vWas.w.mul(0.65).add(0.35)).toVar() as N, beaten = vec3(0.62, 0.5, 0.4) as N;
  const glowing = blaze(joint).mul(joint.pow(1.6)).mul(3.2).add(blaze(heat.mul(0.8)).mul(heat.pow(1.4)).mul(3.4)).add(vec3(1, 0.24, 0.03).mul(color).mul(spill)).mul(burning).mul(flash.mul(coal).mul(1.4).add(1)) as N;
  const shed =stare.add(glowing).add(dusty.mul(lent)).add(color.mul(vec3(1, 0.7, 0.4)).mul(carried)).add(vec3(0.5, 0.62, 0.95).mul(rim.mul(0.014).add(0.004)).mul(dark).mul(vMatter.z)).add(beaten.mul(flash).mul(dark.mul(0.75).add(0.25)).mul(0.08)) as N;
  const damp = smoothstep(0.5, 0.05, edge).mul(cloth).mul(step(1.5, whose).oneMinus()) as N;
  return {
    look: "real", pass: "solid", position, was: vWas.xyz, normal, color: mix(color, beaten, flash.mul(coal.mul(-0.25).add(0.42))), rough: mix(mix(mix(mix(float(0.94), float(0.6), damp), float(0.48), skin), float(0.42), bone), float(0.16), drop), metal: float(0), sheen: float(0.2), glow: vec3(0),
    // Felt is no wall: what a fold hides from the sky it still gets from the fold beside it.
    open: mix(vMatter.z, float(1), cloth.mul(0.3)).mul(inside.mul(-0.4).add(1)), light: place, shed, shine: float(0), opacity: float(1), substance: int(sub),
    // The sun comes through a worn hem, but not much of it: behind the cloth one sees hangs the other side of the bell.
    clear: smoothstep(EYE_FROM, EYE_FULL, positionView.length()) as N, thin: mix(float(0.03), smoothstep(0.35, 0, edge).mul(0.07).add(0.11), cloth) as N, through: PLAIN,
  };
}
/** Share of the way down a cloth of this size, as far as holes are concerned: they sit in its lower half. */
const down01 = (v: N, rag: N): N => v.div(rag.mul(20).add(0.4)).clamp(0, 1) as N;

/** Light of smoke that the sun reaches, 0..1. Set by the walk, and read right after it. */
const sunlit = property("float", "dangerSunlit") as N;

function air(palette: PosePalette, frame: Frame, small: boolean): ActorNodes & { thin: N } {
  const { base, read, one, kind, on } = skeleton(palette), rest = positionGeometry as N, uv4 = attribute("uv4", "vec4") as N, paint = attribute("paint", "vec4") as N, finish = attribute("finish", "vec4") as N, noise = (q: N): N => (texture3D as N)(cloudTexture(), q, 0).x as N;
  const most = small ? STEPS.small : STEPS.large;
  // The bone gives the box its place, its lean and its size. The square stands before it and covers it from any distance.
  const middle = one(vec4(rest, 1)) as N, X = one(vec4(1, 0, 0, 0)) as N, Y = one(vec4(0, 1, 0, 0)) as N;
  /** 0 fire, 1 smoke that lies on the ground around a hem, 2 smoke that rises from the back. That one stands behind its body, so its square goes through its middle and the body itself hides it. */
  const sort = step(0.5, finish.x.mul(255)).mul(step(2, rest.y).add(1)) as N, plume = step(1.5, sort) as N, spread = mix(each(kind, (k) => float(k.wide)), float(1), plume) as N;
  const wide = uv4.z.mul(X.length()).mul(spread).max(1e-3) as N, tall = uv4.w.mul(Y.length()).max(1e-3) as N, reach = max(wide, tall) as N, toEye = (cameraPosition as N).sub(middle) as N, far = toEye.length().max(1e-3) as N, d = toEye.div(far) as N;
  const position = Fn(() => {
    const right = cross(vec3(0, 1, 0), d).normalize() as N, over = cross(d, right) as N, near = reach.mul(plume.mul(-0.92).add(0.92)).min(far.mul(0.7)) as N, half = far.sub(near).mul(reach).div(far.mul(far).sub(reach.mul(reach)).max(reach.mul(reach).mul(0.12)).sqrt()).mul(1.04) as N;
    normalLocal.assign(vec3(0, 1, 0));
    return middle.add(d.mul(near)).add(right.mul(uv4.x.sub(0.5).mul(2).mul(half))).add(over.mul(uv4.y.sub(0.5).mul(2).mul(half)));
  })() as N;
  // A body that falls into a heap leans its bones out of square, and its air is squared up again.
  const U = Y.normalize() as N, S = X.sub(U.mul(dot(X, U))).normalize() as N, F = cross(S, U) as N;
  /** From the middle of the box along its own sides, in metres of the world. */
  const into = (v: N): N => vec3(dot(v, S), dot(v, U), dot(v, F));
  const vFrom = varying(vec4(into(toEye), read(base.add(3)).x), "vAirFrom") as N, vTo = varying(vec4(into(position.sub(middle)), sort), "vAirTo") as N;
  // Beside the size of the box: how deep below its middle the ground is, and how coarse its lumps are.
  const vSize = varying(vec4(wide, tall, rest.y.mul(Y.length()).negate(), uv4.z.mul(X.length()).add(0.35)), "vAirSize") as N, vTone = varying(vec4(pow(linear(paint.xyz), vec3(0.58)).mul(0.8), paint.w), "vAirTone") as N;
  /** Toward the sun or the moon, leaned as this look leans it. */
  const sun = (frame.sunDir ? lightOver({ sunDir: vec3(frame.sunDir) } as unknown as FrameNodes) : vec3(0, 1, 0)) as N;
  const vSun = varying(vec4(into(sun), kind), "vAirSun") as N, place = varying(read(base.add(1)), "vAirLight") as N;
  /** What stands in it: the coal in its fire, the body under the cloth. */
  const hull = varying(vec4(into(on(each(kind, (k) => float(k.hull.bone)), vec4(each(kind, (k) => vec3(...k.hull.at)), 1)).sub(middle)), each(kind, (k) => float(k.hull.size[0]))), "vAirHull") as N;
  const smoky = step(0.5, vTo.w) as N, rises = step(1.5, vTo.w) as N, whose = floor(vSun.w.add(0.5)) as N, time = frame.time as N, t = time.add(vFrom.w) as N;
  const tint = each(whose, (k) => vec3(...k.glow.tint)) as N;

  /** Sparks on winding ways, each a small ball of light in the same space as the smoke, so near ones pass before far ones. No finer than a pixel, or they would blink. */
  const sparks = (from: N, dir: N, end: N): N => {
    let sum = float(0) as N;
    for (let i = 0; i < (small ? 3 : 6); i++) {
      const age = t.mul(0.23 + 0.05 * ((i * 5) % 7)).add(i * 0.371) as N, life = fract(age) as N, a = floor(age).mul(1.9).add(i * 2.4).add(sin(age.mul(9 + i)).mul(0.35)) as N;
      // From the coal they fly up and apart. What rises around a hem is drawn in: to the drop that drinks light, or to the heat under the bell.
      const ring = mix(life.mul(0.45).add(0.2), life.mul(each(whose, (k) => float(k === KINDS[1] ? -0.85 : -0.3))).add(1.1).mul(hull.w).div(vSize.x), smoky).mul(vSize.x) as N, high = mix(life.mul(1.25).sub(0.45), life.mul(1.7).sub(0.7), smoky).mul(vSize.y) as N;
      const to = vec3(cos(a).mul(ring), high, sin(a).mul(ring)).sub(from).toVar() as N, along = dot(to, dir).toVar() as N, size = mix(float(0.0055), vSize.y.mul(0.007), smoky) as N, seen = max(size, along.mul(0.0014)) as N, off = dot(to, to).sub(along.mul(along)).max(0) as N;
      sum = sum.add(exp(off.div(seen.mul(seen)).negate()).mul(size.div(seen).pow(2)).mul(smoothstep(0, 0.12, life)).mul(smoothstep(1, 0.55, life)).mul(step(0.02, along)).mul(step(along, end)));
    }
    return sum;
  };
  // Of fire its light and what still shines through; of smoke, in y, the light it holds itself.
  const seen = Fn(() => {
    const from = vFrom.xyz.toVar(), dir = vTo.xyz.sub(from).normalize().toVar(), away = from.length().toVar(), out = vec4(0, 0, 0, 1).toVar(), jump = startAt(screenCoordinate.xy).toVar();
    sunlit.assign(0);
    // The body in it is no perfect ball, so what it hides fades in from its rim.
    const round = vec3(hull.w, hull.w.mul(each(whose, (k) => float(k.hull.size[1] / k.hull.size[0]))), hull.w).toVar(), oc = from.sub(hull.xyz).div(round).toVar(), dc = dir.div(round).toVar(), A = dot(dc, dc).toVar(), B = dot(oc, dc).toVar(), H = B.mul(B).sub(A.mul(dot(oc, oc).sub(1))).toVar(), root = H.max(0).sqrt().toVar(), met = B.negate().sub(root).div(A).toVar();
    const stop = select(H.greaterThan(0).and(met.greaterThan(0)), met.add(smoothstep(0.55, 0, root.div(A).div(hull.w)).mul(vSize.x.mul(2))), float(99)).toVar();
    If(smoky.lessThan(0.5), () => {
      // The same gas as in every other fire here. It stands on the back of the coal, so the face of that looks out of it.
      const foot = vec3(0, vSize.y.mul(-0.54), vSize.x.mul(-0.15)), steps = mix(float(most), float(small ? 6 : 8), smoothstep(3, 20, away));
      out.assign(fire(from.sub(foot), dir, vec2(vSize.x.mul(0.56), vSize.y.mul(1.33)), stop, time, fract(vFrom.w.mul(0.137)), jump, steps, float(0.5)));
      out.xyz.mulAssign(2.2); out.xyz.addAssign(vec3(1, 0.34, 0.03).mul(sparks(from, dir, stop)).mul(2.6));
    }).Else(() => {
      const size = vec3(vSize.x, vSize.y, vSize.x), o = from.div(size).toVar(), r = dir.div(size).toVar(), a = dot(r, r).toVar(), b = dot(o, r).toVar(), h = b.mul(b).sub(a.mul(dot(o, o).sub(1))).toVar();
      If(h.greaterThan(0), () => {
        const near = b.negate().sub(h.sqrt()).div(a).max(0).toVar(), floorAt = select(dir.y.lessThan(-1e-3), vSize.z.sub(from.y).div(dir.y.min(-1e-3)), float(99)), end = min(min(b.negate().add(h.sqrt()).div(a), stop), max(floorAt, 0)).toVar();
        // Far off it is a few pixels high, and half the steps do.
        const steps = floor(mix(float(most), float(most / 2), smoothstep(7, 24, away))).toVar(), long = end.sub(near).max(0).div(steps).toVar(), k = near.add(long.mul(jump)).toVar();
        const way = rises.mul(-2).add(1).toVar(), drift = vec3(0, t.mul(0.05).mul(way), t.mul(0.03)).toVar();
        Loop({ start: int(0), end: int(steps), name: "s" }, () => {
          const p = from.add(dir.mul(k)).toVar(), q = p.div(size).toVar(), left = dot(q, q).oneMinus().max(0).toVar();
          // It pours out from under the hem and lies on the ground, thick at the bottom; the plume trails off upward.
          const m = p.div(vSize.w).toVar(), low = mix(exp(p.y.sub(vSize.z).max(0).mul(-1.6).div(vSize.y)), float(0.6), rises).toVar(), curl = noise(m.mul(0.42).add(vec3(t.mul(0.02), t.mul(0.03).mul(way), 0.4))).sub(0.5).toVar() as N;
          // Two sizes of lumps on axes of their own, so the block of noise never shows that it repeats.
          const large = (at: N): N => noise(at.mul(0.62).add(curl.mul(0.55)).add(drift)), thick = (n: N): N => n.sub(0.42).add(low.mul(0.12)).mul(4).clamp(0, 1).mul(left).mul(low);
          const much = thick(large(m).mul(0.62).add(noise(m.zxy.mul(1.73).add(curl).add(vec3(t.mul(0.03), 0, t.mul(0.11).mul(way)))).mul(0.38))).toVar() as N;
          If(much.greaterThan(0.01), () => {
            // What stands between this place and the sun: the large lumps a step further on, and the half of the cloud it lies in.
            const over = thick(large(m.add(vSun.xyz.mul(0.3))).mul(0.62).add(0.19)) as N, gone = exp(much.mul(long).mul(vTone.w).mul(-8)).oneMinus().mul(out.w).toVar() as N, side = p.xz.sub(hull.xz).div(hull.w) as N;
            sunlit.addAssign(exp(over.mul(-2.6)).mul(dot(q, vSun.xyz).mul(0.35).add(0.65)).mul(gone)); out.y.addAssign(gone.mul(exp(dot(side, side).negate()))); out.w.subAssign(gone);
          });
          k.addAssign(long);
          If(out.w.lessThan(0.03).or(long.lessThan(1e-4)), () => { Break(); });
        });
        // Light from under the hem hangs in the smoke, and sparks go through it.
        out.y.assign(out.y.mul(0.05).add(sparks(from, dir, end).mul(0.7).mul(rises.oneMinus()).mul(out.w)));
      });
    });
    Discard(out.w.greaterThan(0.996).and(max(out.x, max(out.y, out.z)).lessThan(0.002)));
    return out;
  })().toVar() as N;
  const clear = smoothstep(EYE_FROM, EYE_FULL + 0.5, positionView.length()) as N, gone = seen.w.oneMinus() as N, light = mix(seen.xyz, tint.mul(seen.y), smoky) as N, bright = max(light.x, max(light.y, light.z)) as N;
  // Gas shines and hides next to nothing. The picture takes light times cover, so thin light is handed over as much brighter as its cover is small.
  const cover = max(gone, bright.min(0.02)).max(1e-4) as N;
  const L = transformDirection(cameraViewMatrix, sun) as N, up = transformDirection(cameraViewMatrix, vec3(0, 1, 0)) as N;
  return {
    // Light is asked for on the flat square, and the body beside it would print its shadow there. So the sun is asked for beyond the body, and comes through the smoke
    // without a shine on the square: `relief` holds what falls on a surface. Where in the smoke it gets was found on the walk.
    look: "real", pass: "veil", position, normal: up.sub(L.mul(dot(up, L))).add(vec3(0.02, 0, 0.01)).normalize(), face: L, thin: Fn(() => { cell.relief.assign(0); cell.sunk.assign(vSize.x.max(vSize.y).mul(2.2)); return smoky.mul(0.25); })() as N,
    // `open` holds back the shine of the sky on the square as well, and the colour makes up for what that takes from the smoke.
    color: Fn(() => { const w = seen.w.toVar(); return vTone.xyz.mul(vec3(0.98, 0.95, 1.05)).mul(sunlit.div(w.oneMinus().max(0.02)).add(0.35)).div(0.6).mul(smoky); })() as N, open: smoky.mul(0.6),
    rough: float(1), metal: float(0), sheen: float(0), glow: vec3(0), light: place, shed: light.div(cover).mul(mix(burning, awake(), smoky)), shine: float(0), opacity: cover.clamp(0, 0.97).mul(clear), substance: int(0),
    clear: float(1), through: PLAIN, was: undefined,
  };
}
