/**
 * Coats of the real look. One graph for all animals: four bones a point, colour and relief from the baked pictures, close
 * detail from the pelt tile. The same mesh drawn some more times, each a little further out and with holes where no hair
 * reaches, is the fur; long hair of manes and tails comes as strips cut out by a picture of strands.
 */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import type { FrameNodes, N } from "../../render/types";
import type { ActorNodes } from "../draw/nodes";
import { EYE_FROM, EYE_FULL } from "../draw/nodes";
import { HEADER, WIDTH, type PosePalette } from "../draw/palette";
import type { Pictures } from "../pictures";
import { peltTile } from "./pelt";

const { attribute, cameraViewMatrix, cross, dFdx, dFdy, Discard, dot, float, floor, Fn, fract, fwidth, int, ivec2, max, min, mix, normalLocal, positionGeometry, positionPrevious, positionView, sign, smoothstep, step, texture, textureLoad, transformDirection, varying, vec2, vec3, vec4 } = TSL as unknown as Record<string, N>;

/** A body, or the fur on it. */
export type Layer = "body" | "fur";
/** Shells the fur is drawn as, by level of detail. Wool and a wolf's coat are deep; hide is short, and a few do. Far off no shell is seen. */
export const shellsOf = (kind: string): readonly [number, number, number] => (/^(sheep|wolf)$/.test(kind) ? [9, 4, 0] : [4, 2, 0]);
/** How far out shell `k` of `n` stands, 0..1, and how a row number carries that in its fraction. The first one lies on the skin. */
export const shellLevel = (k: number, n: number): number => (k === 0 ? 0.04 : k / (n - 1));
export const SHELL_SHARE = 0.9;
/** Sun behind an ear shines red: blood lets nothing else pass. */
const FLESH = [0.95, 0.42, 0.34] as const;
/** Longest hair a mesh can ask for, metres. */
const LONGEST = 0.05;
/** Must be the numbers of PELT in tools/beasts/bake/herd.ts. */
const WOOL = 1, SKIN = 2, FEATHER = 3, BRISTLE = 4, STRANDS = 9;

/** The pictures all coats share. They start as one grey dot, so that shaders can be built before they arrive. */
export class CoatPictures {
  private readonly dot = new THREE.DataTexture(new Uint8Array([150, 130, 110, 255]), 1, 1); private readonly flat = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
  readonly paint: N; readonly lean: N; readonly pelt: N; private readonly tile = peltTile(); /** Those of the file, once they are there. */ own: Pictures | null = null;
  constructor() {
    this.dot.colorSpace = THREE.SRGBColorSpace;
    for (const t of [this.dot, this.flat]) { t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true; }
    this.paint = texture(this.dot); this.lean = texture(this.flat); this.pelt = texture(this.tile);
  }
  /** Kept by every use of the node, so all materials change at once. */
  show(p: Pictures): void { this.own = p; [this.paint.value, this.lean.value] = p.textures; }
  dispose(): void { this.paint.value = this.dot; this.lean.value = this.flat; this.own?.dispose(); this.own = null; }
}

export function beastNodes(layer: Layer, palette: PosePalette, frame: Pick<FrameNodes, "time"> & Partial<Pick<FrameNodes, "daylight">>, coats: CoatPictures): ActorNodes & { thin: N } {
  const raw = attribute("aBase", "float") as N, base = int(floor(raw.add(0.001))) as N, level = layer === "fur" ? fract(raw.add(0.001)).sub(0.001).max(0).div(SHELL_SHARE).min(1) as N : float(0) as N;
  const dark = float(1).sub(frame.daylight ?? 1).clamp(0, 1) as N, read = (i: N): N => textureLoad(palette.texture, ivec2(i.bitAnd(int(WIDTH - 1)), i.shiftRight(int(8))));
  const bind = attribute("bind", "vec4") as N, share = attribute("share", "vec4") as N, paint = attribute("paint", "vec4") as N, finish = attribute("finish", "vec4") as N, uv4 = attribute("uv4", "vec4") as N, packed = attribute("normal", "vec4") as N, rest = positionGeometry as N;
  const boneAt = (k: N, last: N | number): N => base.add(HEADER).add(int(k.mul(255).add(0.5)).mul(3)).add(last), move = (p: N, first: N): N => vec3(dot(read(first), p), dot(read(first.add(1)), p), dot(read(first.add(2)), p));
  const substance = floor(finish.x.mul(255).add(0.5)) as N, is = (n: number): N => step(substance.sub(n).abs(), 0.5) as N;
  // Which way the hair lies was folded into the fourth number of the normal: see foldWay in the bakery.
  const way = Fn(() => {
    const k = floor(packed.w.mul(32767).add(0.5)).toVar(), a = floor(k.div(181)).toVar(), u = a.div(90).sub(1).toVar(), v = k.sub(a.mul(181)).div(90).sub(1).toVar(), y = float(1).sub(u.abs()).sub(v.abs()).toVar(), t = y.negate().max(0);
    return vec3(u.sub(sign(u).mul(t)), y, v.sub(sign(v).mul(t))).normalize();
  })() as N;
  // Fur leans over and lies down toward its tips; wool stands.
  const lift = mix(mix(float(0.42), float(1), is(WOOL)), float(0.72), is(BRISTLE)) as N, long = finish.y.mul(LONGEST) as N;
  const grown = rest.add(packed.xyz.normalize().mul(long.mul(level).mul(lift))).add(way.mul(long.mul(level.pow(1.4)).mul(lift.oneMinus().mul(1.25)))) as N;
  const w = share as N, blend = (p: N, extra: N | number): N => move(p, boneAt(bind.x, extra)).mul(w.x).add(move(p, boneAt(bind.y, extra)).mul(w.y)).add(move(p, boneAt(bind.z, extra)).mul(w.z)).add(move(p, boneAt(bind.w, extra)).mul(w.w));
  const position = Fn((_: unknown, builder: N) => {
    const p4 = vec4(grown, 1).toVar(), old = int(read(base.add(3)).z.add(0.5)).mul(3);
    if (builder?.needsPreviousData?.()) positionPrevious.assign(blend(p4, old));
    normalLocal.assign(blend(vec4(packed.xyz, 0), 0).normalize());
    return blend(p4, 0);
  })() as N;
  const before = Fn(() => blend(vec4(grown, 1), int(read(base.add(3)).z.add(0.5)).mul(3)))() as N;

  const head0 = read(base) as N, head2 = read(base.add(2)) as N, place = varying(read(base.add(1)), "vBeastLight") as N, vUv = varying(uv4, "vBeastUv") as N;
  const linear = paint.xyz.mul(paint.xyz.mul(paint.xyz.mul(0.305306011).add(0.682171111)).add(0.012522878)) as N;
  // WebGPU hands over sixteen things from points to pixels and the style needs seven of them. So the dye of a collar and the light of a lamp are worked out at the points.
  const painted = step(0, uv4.x).mul(step(0.5, substance.sub(STRANDS).abs())) as N, tint = mix(vec3(1), head2.xyz, step(0.5, paint.w)).mul(mix(linear, vec3(1), painted)) as N;
  const lampAt = read(base.add(4)) as N, toLamp = lampAt.xyz.sub(blend(vec4(rest, 1), 0)) as N, far = toLamp.length().max(0.05) as N;
  const lit = dot(blend(vec4(packed.xyz, 0), 0).normalize(), toLamp.div(far)).mul(0.6).add(0.4).max(0).mul(lampAt.w).mul(smoothstep(7, 1, far)).div(far.mul(far).mul(0.9).add(1)) as N;
  const vPaint = varying(vec4(tint, lit), "vBeastPaint") as N, vMatter = varying(vec4(substance, finish.y, finish.z, finish.w), "vBeastMatter") as N;
  const vNormal = varying(vec4(transformDirection(cameraViewMatrix, normalLocal), level), "vBeastNormal") as N, vWas = varying(vec4(before, head0.y), "vBeastWas") as N;
  const vWay = varying(vec4(transformDirection(cameraViewMatrix, move(vec4(way, 0), boneAt(bind.x, 0)).normalize()), head0.x), "vBeastWay") as N;

  const sub = floor(vMatter.x.add(0.5)) as N, on = (n: number): N => step(sub.sub(n).abs(), 0.5) as N, pictured = step(0, vUv.x) as N, at = vUv.xy.max(0) as N, face = vNormal.xyz.normalize() as N;
  // One repeat of the tile is about ten centimetres of coat.
  const close = vUv.zw.mul(mix(float(1), float(0.75), on(WOOL))) as N, hair = coats.pelt.sample(close).toVar() as N, high = mix(mix(hair.x, hair.y, on(WOOL)), hair.z, on(BRISTLE)) as N;
  const lean = coats.lean.sample(at) as N, eye = positionView.negate().normalize() as N;
  /** Tilts the smooth normal by the picture, whose axes are the ones it was unfolded along. */
  const bent = Fn(() => {
    const p0 = dFdx(positionView).toVar(), p1 = dFdy(positionView).toVar(), t0 = dFdx(at).toVar(), t1 = dFdy(at).toVar(), a = cross(p1, face).toVar(), b = cross(face, p0).toVar(), way1 = sign(dot(p0, a)).toVar();
    const T = a.mul(t0.x).add(b.mul(t1.x)).mul(way1).toVar(), B = a.mul(t0.y).add(b.mul(t1.y)).mul(way1).toVar(), size = max(dot(T, T), dot(B, B)).max(1e-20).inverseSqrt();
    const n = lean.xy.mul(2).sub(1).mul(pictured).toVar();
    return T.mul(size).mul(n.x).add(B.mul(size).mul(n.y)).add(face.mul(n.dot(n).oneMinus().max(0.05).sqrt())).normalize();
  })() as N;
  let color: N, normal = bent, open = mix(float(1), lean.z, pictured) as N, thin = vMatter.z.mul(0.55).add(0.02) as N, rough = vMatter.w as N;
  const picture = coats.paint.sample(at) as N;
  // Hair has no flat side: light runs along it. Leaning its normal to the eye across the hair is close enough and never sparkles.
  const along = vWay.xyz.normalize() as N, round = eye.sub(along.mul(dot(eye, along))).normalize() as N;
  if (layer === "fur") {
    const s = vNormal.w as N, deep = smoothstep(0.12, 0.4, vMatter.y) as N;
    color = Fn(() => {
      // Each hair ends at its own height and thins toward its tip. Short hide stays dense, or its few longest hairs would sparkle. Far off the tile fades to its mean, and with it the holes.
      Discard(high.lessThan(s.mul(mix(float(0.62), float(0.86), deep))));
      return mix(vPaint.xyz, picture.xyz.mul(vPaint.xyz), pictured).mul(mix(mix(float(0.86), float(0.5), deep), mix(float(1.02), float(1.12), deep), s.pow(0.7))).mul(hair.w.sub(0.5).mul(0.55).add(1));
    })() as N;
    normal = bent.add(round.mul(0.22)).normalize(); open = open.mul(s.mul(0.45).add(0.6)).min(1); thin = mix(float(0.05), float(0.2), on(WOOL)) as N; rough = float(0.82) as N;
  } else {
    // Bare places show pores and creases of their own; under fur the skin lies in its shade.
    const d = hair.w.sub(0.5) as N, furry = step(0.02, vMatter.y).mul(on(SKIN).oneMinus()) as N;
    // Long hair of manes and tails: strips cut out by a picture of strands.
    const lock = on(STRANDS) as N, strand = coats.paint.sample(vUv.zw.fract().mul(vec2(0.125, 0.125)).add(vec2(0.875, 0.875))) as N;
    const skin = mix(vPaint.xyz, picture.xyz.mul(vPaint.xyz), pictured).mul(d.mul(mix(float(0.3), float(0.5), furry)).add(1)).mul(mix(float(1), high.mul(0.5).add(0.6), furry.mul(smoothstep(0.7, 0.2, fwidth(close.x).add(fwidth(close.y)).mul(20))))) as N;
    color = Fn(() => { Discard(lock.greaterThan(0.5).and(strand.w.lessThan(0.42))); return mix(skin, vPaint.xyz.mul(strand.x.mul(0.9).add(0.4)), lock); })() as N;
    // A strip of a mane has two sides and neither is its true shape, so locks face the eye: anything else mirrors the sun in white patches.
    normal = mix(bent, eye.add(face.mul(0.3)), lock).normalize(); rough = mix(rough, float(0.78), lock) as N;
    thin = max(thin, max(on(FEATHER).mul(0.06), lock.mul(0.03))) as N;
  }
  color = color.mul(vWay.w.sub(0.5).mul(0.16).add(1)) as N;
  // No animal in a field is as clean as paint: strong colours lose a part of themselves, and dust lies in the coat in patches.
  const most = max(max(color.x, color.y), color.z) as N, least = min(min(color.x, color.y), color.z) as N, strong = smoothstep(0.35, 0.95, most.sub(least).div(most.max(0.01))) as N, dust = smoothstep(0.42, 0.62, coats.pelt.sample(vUv.zw.mul(0.13).add(0.37)).w).mul(pictured) as N;
  color = mix(vec3(dot(color, vec3(0.3, 0.55, 0.15))), color, strong.mul(-0.3).add(0.88)).mul(mix(vec3(1), vec3(0.8, 0.74, 0.64), dust.mul(0.7))) as N;
  const facing = dot(normal, eye).clamp(0, 1) as N, up = transformDirection(cameraViewMatrix, vec3(0, 1, 0)) as N;
  // Hair on the outline catches the sky.
  const edge = facing.oneMinus().pow(3).mul(dot(normal, up).mul(0.4).add(0.6)).mul(step(0.02, vMatter.y)) as N;
  color = color.mul(edge.mul(0.3).mul(dark.oneMinus()).add(1)) as N;
  const lamp = vPaint.w as N;
  const shed = color.mul(vec3(1, 0.7, 0.4).mul(lamp.mul(0.6)).add(vec3(0.5, 0.62, 0.95).mul(edge.mul(0.22).add(0.012)).mul(dark))) as N;
  const flash = vWas.w as N; color = mix(color, vec3(1, 0.3, 0.2), flash.mul(0.6)) as N;
  return { look: "real", pass: "solid", position, was: vWas.xyz, normal, color, rough, metal: float(0), sheen: float(0.2), glow: vec3(0.5, 0.08, 0.04).mul(flash).mul(0.5), open, light: place, shed: shed.add(vec3(0.5, 0.08, 0.04).mul(flash).mul(0.3)), shine: float(0), opacity: float(1), substance: int(sub),
    clear: smoothstep(EYE_FROM, EYE_FULL, positionView.length()) as N, thin, through: FLESH };
}
