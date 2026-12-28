/**
 * The real look of our three dangers. "body" is cloth that tears thread by thread, dry skin, bone and burning coal. "air" is
 * a box of fire or smoke: one square toward the eye, and at each pixel a walk through the cloud behind it.
 */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import type { FrameNodes, N } from "../../render/types";
import { EYE_FROM, EYE_FULL, type ActorNodes } from "../draw/nodes";
import { HEADER, WIDTH, type PosePalette } from "../draw/palette";
import { substanceId } from "../sculpt/model";
import { AIR } from "./rigs";

const { attribute, Break, cameraPosition, cameraViewMatrix, cross, dFdx, dFdy, Discard, dot, exp, float, floor, Fn, fract, fwidth, If, int, ivec2, Loop, max, min, mix, mx_noise_float, normalLocal, positionGeometry, positionPrevious, positionView, positionWorld, screenCoordinate, select, sin, smoothstep, step, texture3D, textureLoad, transformDirection, varying, vec2, vec3, vec4 } = TSL as unknown as Record<string, N>;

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
/** Colour of burning gas by its heat, 0..1: from a dull red through orange to a yellow that is nearly white. Brightness rises with it. */
const blaze = (h: N): N => mix(mix(vec3(0.75, 0.055, 0.004), vec3(1, 0.23, 0.02), smoothstep(0.08, 0.4, h)), mix(vec3(1, 0.42, 0.07), vec3(1, 0.74, 0.34), smoothstep(0.72, 1, h)), smoothstep(0.34, 0.76, h)) as N;

type Frame = Pick<FrameNodes, "time"> & Partial<Pick<FrameNodes, "daylight" | "sunDir">>;
function skeleton(palette: PosePalette) {
  const base = int(floor((attribute("aBase", "float") as N).add(0.001))) as N, read = (i: N): N => textureLoad(palette.texture, ivec2(i.bitAnd(int(WIDTH - 1)), i.shiftRight(int(8))));
  const bind = attribute("bind", "vec4") as N, w = attribute("share", "vec4") as N, boneAt = (k: N, last: N | number): N => base.add(HEADER).add(int(k.mul(255).add(0.5)).mul(3)).add(last);
  const move = (p: N, first: N): N => vec3(dot(read(first), p), dot(read(first.add(1)), p), dot(read(first.add(2)), p));
  const blend = (p: N, extra: N | number): N => move(p, boneAt(bind.x, extra)).mul(w.x).add(move(p, boneAt(bind.y, extra)).mul(w.y)).add(move(p, boneAt(bind.z, extra)).mul(w.z)).add(move(p, boneAt(bind.w, extra)).mul(w.w));
  return { base, read, blend, one: (p: N): N => move(p, boneAt(bind.x, 0)), old: () => int(read(base.add(3)).z.add(0.5)).mul(3) as N };
}

/** Smoke and worn cloth let light through as it is. */
const PLAIN = [1, 0.95, 0.88] as const;

export function dangerNodes(layer: "body" | "air", palette: PosePalette, frame: Frame, small = false): ActorNodes & { thin: N } {
  return layer === "body" ? body(palette, frame) : air(palette, frame, small ? STEPS.small : STEPS.large);
}

function body(palette: PosePalette, frame: Frame): ActorNodes & { thin: N } {
  const { base, read, blend, old } = skeleton(palette), rest = positionGeometry as N, time = frame.time as N, dark = float(1).sub(frame.daylight ?? 1).clamp(0, 1) as N;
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
  const vPaint = varying(vec4(linear(paint.xyz), paint.w), "vDangerPaint") as N, vMatter = varying(vec4(finish.x.mul(255), finish.y, finish.z, head0.x), "vDangerMatter") as N, vCloth = varying(vec4(across, down, uv4.z, uv4.w), "vDangerCloth") as N;
  const vNormal = varying(vec4(transformDirection(cameraViewMatrix, normalLocal), woven), "vDangerNormal") as N, vWas = varying(vec4(before, head0.y), "vDangerWas") as N, vRest = varying(vec4(rest, read(base.add(3)).x), "vDangerRest") as N, place = varying(read(base.add(1)), "vDangerLight") as N;

  const sub = floor(vMatter.x.add(0.5)) as N, is = (n: number): N => step(sub.sub(n).abs(), 0.5) as N, cloth = step(0.5, vNormal.w) as N, coal = is(substanceId("ember")), skin = is(substanceId("hide")), bone = is(substanceId("paper"));
  const at = vCloth.xy as N, edge = vCloth.z as N, rag = vMatter.y.mul(0.25) as N, inside = vCloth.w.mul(cloth) as N, p = vRest.xyz as N, face = vNormal.xyz.normalize() as N, eye = positionView.negate().normalize() as N;
  const fine = (freq: number): N => smoothstep(0.75, 0.2, fwidth(p.mul(freq)).length()) as N;
  /** Height of the surface in metres, and how dark its hollows are. */
  const shape = Fn(() => {
    const out = vec4(0, 1, 0, 0).toVar();
    If(cloth.greaterThan(0.5), () => {
      // Creases that run with the folds, then the threads themselves.
      const crease = mx_noise_float(vec3(at.x.mul(11), at.y.mul(2.6), 3)).add(mx_noise_float(vec3(at.x.mul(27), at.y.mul(7), 8)).mul(0.5)) as N, weave = sin(at.x.mul(1900)).mul(sin(at.y.mul(1900))).mul(smoothstep(1.6, 0.4, fwidth(at.mul(1900)).length())) as N;
      const coarse = mx_noise_float(vec3(at.x.mul(160), at.y.mul(34), 1)).mul(fine(120)) as N;
      out.assign(vec4(crease.mul(0.0085).add(coarse.mul(0.0021)).add(weave.mul(0.00022)), crease.mul(0.42).add(1).add(coarse.mul(0.5)), 0, 0));
    }).ElseIf(coal.greaterThan(0.5), () => {
      // Charred wood breaks into small plates; heat shows where they part.
      const a = mx_noise_float(p.mul(34)).abs().toVar(), b = mx_noise_float(p.mul(78).add(5)).abs().toVar(), gap = min(a, b.mul(1.5).add(0.03)).toVar() as N;
      out.assign(vec4(smoothstep(0, 0.14, gap).mul(0.006).add(b.mul(0.003)), smoothstep(0, 0.2, gap).mul(0.75).add(0.25), smoothstep(0.075, 0.008, gap), 0));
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
  const smoulder = step(0.75, vMatter.y) as N, t = time.add(vRest.w) as N;
  const heat = smoothstep(0.05, 0, loose).mul(smoulder).mul(cloth).mul(smoothstep(0.02, 0.5, mx_noise_float(vec3(at.mul(vec2(6, 5)), t.mul(0.25))))) as N;
  const lit = vPaint.w as N, breathe = mx_noise_float(vec3(p.xy.mul(9), t.mul(0.7))).mul(0.5).add(0.75) as N;
  const color = Fn(() => {
    Discard(cloth.greaterThan(0.5).and(loose.lessThan(0).or(holes.greaterThan(0.5))));
    const stain = mx_noise_float(vec3(at.mul(vec2(2.3, 1.7)), 12)).mul(0.3).mul(cloth).add(1) as N;
    const c = vPaint.xyz.mul(shape.y).mul(stain).mul(inside.mul(-0.6).add(1)).toVar();
    // Burnt black just behind the glow, and dead skin has some blood left between its cords.
    c.mulAssign(smoothstep(0, 0.12, loose).mul(0.8).add(0.2).mul(smoulder.mul(cloth)).add(smoulder.mul(cloth).oneMinus()));
    return c.mul(vMatter.w.sub(0.5).mul(0.12).add(1)).max(0.0015);
  })() as N;
  const facing = dot(normal, eye).clamp(0, 1) as N, up = transformDirection(cameraViewMatrix, vec3(0, 1, 0)) as N, rim = facing.oneMinus().pow(3).mul(dot(normal, up).mul(0.4).add(0.6)) as N;
  const embers = blaze(shape.z.mul(breathe).clamp(0, 1)).mul(shape.z.mul(breathe).pow(1.5).mul(9)) as N;
  const lights = vPaint.xyz.mul(lit).mul(mix(float(1.5), float(11), coal)) as N, flash = vWas.w as N;
  const shed = lights.add(embers.mul(coal).mul(lit.oneMinus())).add(blaze(heat.mul(0.8)).mul(heat).mul(7)).add(vec3(0.5, 0.62, 0.95).mul(rim.mul(0.05).add(0.004)).mul(dark)).add(vec3(0.5, 0.06, 0.03).mul(flash).mul(0.5)) as N;
  return {
    look: "real", pass: "solid", position, was: vWas.xyz, normal, color: mix(color, vec3(1, 0.3, 0.2), flash.mul(0.5)), rough: mix(mix(float(0.94), float(0.5), skin), float(0.42), bone), metal: float(0), sheen: float(0.2), glow: vec3(0), open: vMatter.z.mul(inside.mul(-0.5).add(1)), light: place, shed, shine: float(0), opacity: float(1), substance: int(sub),
    clear: smoothstep(EYE_FROM, EYE_FULL, positionView.length()) as N, thin: mix(float(0.03), smoothstep(0.7, 0, edge).mul(0.3).add(0.12), cloth) as N, through: PLAIN,
  };
}
/** Share of the way down a cloth of this size, as far as holes are concerned: they sit in its lower half. */
const down01 = (v: N, rag: N): N => v.div(rag.mul(20).add(0.4)).clamp(0, 1) as N;

function air(palette: PosePalette, frame: Frame, steps: number): ActorNodes & { thin: N } {
  const { base, read, one } = skeleton(palette), rest = positionGeometry as N, uv4 = attribute("uv4", "vec4") as N, paint = attribute("paint", "vec4") as N, finish = attribute("finish", "vec4") as N, noise = (q: N): N => (texture3D as N)(cloudTexture(), q, 0).x as N;
  // The bone gives the box its place, its lean and its size. The square stands before it and covers it from any distance.
  const middle = one(vec4(rest, 1)) as N, X = one(vec4(1, 0, 0, 0)) as N, Y = one(vec4(0, 1, 0, 0)) as N, Z = one(vec4(0, 0, 1, 0)) as N;
  const wide = uv4.z.mul(X.length()).max(1e-3) as N, tall = uv4.w.mul(Y.length()).max(1e-3) as N, reach = max(wide, tall) as N, toEye = (cameraPosition as N).sub(middle) as N, far = toEye.length().max(1e-3) as N, d = toEye.div(far) as N;
  const position = Fn(() => {
    const right = cross(vec3(0, 1, 0), d).normalize() as N, over = cross(d, right) as N, near = reach.mul(0.92).min(far.mul(0.7)) as N, half = far.sub(near).mul(reach).div(far.mul(far).sub(reach.mul(reach)).max(reach.mul(reach).mul(0.12)).sqrt()).mul(1.04) as N;
    normalLocal.assign(vec3(0, 1, 0));
    return middle.add(d.mul(near)).add(right.mul(uv4.x.sub(0.5).mul(2).mul(half))).add(over.mul(uv4.y.sub(0.5).mul(2).mul(half)));
  })() as N;
  /** World to box: the box is the ball of size one. */
  const into = (v: N): N => vec3(dot(v, X.normalize()).div(wide), dot(v, Y.normalize()).div(tall), dot(v, Z.normalize()).div(wide));
  const vFrom = varying(vec4(into(toEye), read(base.add(3)).x), "vAirFrom") as N, vTo = varying(vec4(into(position.sub(middle)), finish.x.mul(255)), "vAirTo") as N;
  const vSize = varying(vec4(uv4.z, uv4.w, Y.length(), read(base).y), "vAirSize") as N, vTone = varying(vec4(paint), "vAirTone") as N, vSun = varying(vec4(frame.sunDir ? into(frame.sunDir).normalize() : vec3(0, 1, 0), 0), "vAirSun") as N, place = varying(read(base.add(1)), "vAirLight") as N;
  const cloudy = step(0.5, vTo.w) as N, t = (frame.time as N).add(vFrom.w) as N;

  const flame = (q: N): N => Fn(() => {
    const h = q.y.mul(0.5).add(0.5).toVar(), m = q.mul(vec3(vSize.x, vSize.y, vSize.x)).toVar();
    // Fire is pulled upward faster than it can keep its shape, more so toward the tips.
    const bend = vec2(noise(m.mul(vec3(1.1, 0.75, 1.1)).sub(vec3(0, t.mul(0.62), 0))), noise(m.mul(vec3(1.1, 0.75, 1.1)).add(vec3(0.5, t.mul(-0.62), 0.3)))).sub(0.5).mul(h.mul(1.7).add(0.1)) as N;
    const r = q.xz.add(bend).length() as N, girth = smoothstep(-0.02, 0.2, h).mul(h.oneMinus().max(0).pow(0.62)).mul(0.86) as N;
    const n = noise(m.mul(vec3(2.7, 1.05, 2.7)).sub(vec3(0, t.mul(1.25), 0))).mul(0.65).add(noise(m.mul(vec3(6.1, 2.6, 6.1)).sub(vec3(0.2, t.mul(2.3), 0))).mul(0.35)) as N;
    return girth.sub(r).mul(2.4).add(n.sub(0.52).mul(h.mul(3.4).add(1.3))).clamp(0, 1);
  })() as N;
  const smoke = (q: N): N => Fn(() => {
    const m = q.mul(vec3(vSize.x, vSize.y, vSize.x)).div(vSize.x.add(0.35)).toVar(), curl = noise(m.mul(0.42).add(vec3(t.mul(0.02), t.mul(-0.03), 0.4))).sub(0.5) as N;
    const n = noise(m.mul(0.62).add(curl.mul(0.55)).sub(vec3(0, t.mul(0.05), t.mul(-0.03)))).mul(0.62).add(noise(m.mul(1.7).add(curl).sub(vec3(t.mul(0.03), t.mul(0.11), 0))).mul(0.38)) as N;
    return n.sub(0.4).sub(q.dot(q).mul(0.24)).mul(4.2).clamp(0, 1);
  })() as N;
  // red, green, blue of the fire; or how much light reaches the smoke, then what still shines through.
  const seen = Fn(() => {
    const o = vFrom.xyz.toVar(), dir = vTo.xyz.sub(o).normalize().toVar(), b = dot(o, dir).toVar(), h = b.mul(b).sub(dot(o, o)).add(1).toVar(), sum = vec4(0, 0, 0, 1).toVar();
    Discard(h.lessThan(0));
    const from = b.negate().sub(h.sqrt()).max(0).toVar(), to = b.negate().add(h.sqrt()).max(0).toVar();
    // Fire ends at the coal it burns on, or its far half would shine through. The coal is no perfect ball, so the end fades in from the rim.
    const c = vec3(0, AIR.coal[0], 0), oc = o.sub(c).div(vec3(AIR.coal[1], AIR.coal[2], AIR.coal[1])).toVar(), dc = dir.div(vec3(AIR.coal[1], AIR.coal[2], AIR.coal[1])).toVar(), A = dot(dc, dc).toVar(), B = dot(oc, dc).toVar(), C = dot(oc, oc).sub(1).toVar(), H = B.mul(B).sub(A.mul(C)).toVar();
    If(cloudy.lessThan(0.5).and(H.greaterThan(0)), () => { const hit = B.negate().sub(H.sqrt()).div(A); to.assign(select(hit.greaterThan(0), mix(to, min(to, hit), smoothstep(0, 0.5, H.div(A))), to)); });
    const len = to.sub(from).div(steps).toVar(), grain = fract(fract(screenCoordinate.xy.floor().dot(vec2(0.06711056, 0.00583715))).mul(52.9829189)) as N;
    const metre = len.mul(mix(vSize.x, vSize.x.add(vSize.y).mul(0.5), cloudy)).mul(vSize.z).toVar();
    Loop(steps, ({ i }: { i: N }) => {
      const q = o.add(dir.mul(from.add(len.mul(float(i).add(grain))))).toVar();
      If(cloudy.lessThan(0.5), () => {
        const d1 = flame(q).toVar(), up = q.y.mul(0.5).add(0.5);
        const hot = d1.mul(up.mul(-0.6).add(1.02)).clamp(0, 1).toVar();
        // Near the coal the gas is clear and hardly shines.
        sum.xyz.addAssign(blaze(hot).mul(hot.mul(hot)).mul(smoothstep(0.2, 0.52, up).mul(0.94).add(0.06)).mul(metre.mul(26)).mul(sum.w));
        sum.w.mulAssign(exp(d1.mul(metre).mul(-5)));
      }).Else(() => {
        const d1 = smoke(q).toVar();
        If(d1.greaterThan(0.01), () => {
          const shade = smoke(q.add(vSun.xyz.mul(0.24))).mul(0.62).add(smoke(q.add(vSun.xyz.mul(0.55))).mul(0.38)) as N, a = exp(d1.mul(metre).mul(vTone.w).mul(-9)).toVar() as N;
          sum.x.addAssign(exp(shade.mul(-1.9)).mul(a.oneMinus()).mul(sum.w)); sum.w.mulAssign(a);
        });
      });
      If(sum.w.lessThan(0.02), () => { Break(); });
    });
    return sum;
  })().toVar() as N;
  const clear = smoothstep(EYE_FROM, EYE_FULL.valueOf() + 0.5, positionView.length()) as N, bright = max(seen.x, max(seen.y, seen.z)) as N, gone = seen.w.oneMinus() as N;
  const opacity = mix(bright.mul(1.5).clamp(0, 1), gone.clamp(0, 0.97), cloudy).mul(clear) as N, burning = seen.xyz.div(mix(bright.mul(1.5).clamp(0.02, 1), float(1), cloudy)).mul(cloudy.oneMinus()) as N;
  const up = transformDirection(cameraViewMatrix, vec3(0, 1, 0)) as N, sunward = frame.sunDir ? transformDirection(cameraViewMatrix, frame.sunDir) as N : up;
  return {
    look: "real", pass: "veil", position, normal: up.add(sunward).normalize(), color: mix(vec3(0.002), linear(vTone.xyz).mul(seen.x.div(gone.max(0.02))).mul(1.6), cloudy), rough: float(1), metal: float(0), sheen: float(0), glow: vec3(0), open: float(1), light: place, shed: burning.mul(4.2), shine: float(0), opacity, substance: int(0),
    clear: float(1), thin: float(0.6), through: PLAIN, was: undefined,
  };
}
void positionWorld;
