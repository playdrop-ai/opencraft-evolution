/**
 * Coats of the real look. One graph for all animals: four bones a point, colour and relief from the baked pictures, close
 * detail from the pelt tile. The same mesh drawn some more times, each a little further out and with holes where no hair
 * reaches, is the fur; long hair of manes and tails comes as strips cut out by a picture of strands. What a point belongs
 * to, coat, eye, horn or a wet nose, it brings along (`anatomy.ts`), and only that part of the graph runs for it.
 */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import type { FrameNodes, N } from "../../render/types";
import { cell } from "../../render/styles/real/cell";
import { lightOver } from "../../render/styles/real/ground/foliage";
import type { ActorNodes } from "../draw/nodes";
import { EYE_FROM, EYE_FULL } from "../draw/nodes";
import { HEADER, WIDTH, type PosePalette } from "../draw/palette";
import type { Pictures } from "../pictures";
import { EYE, HOOF, HORN, IRIS, PLAIN, SKIN, WIDE } from "./anatomy";
import { combed, falling, fringe, gleam, pebbles, rings, type Laid } from "./coat";
import { eyeball } from "./eye";
import { MEAN, peltTile } from "./pelt";

const { attribute, cameraViewMatrix, clamp, cross, dFdx, dFdy, Discard, dot, float, floor, Fn, fract, If, int, ivec2, mat4, max, min, mix, normalLocal, positionGeometry, positionPrevious, positionView, sign, smoothstep, step, texture, textureLoad, transformDirection, varying, vec2, vec3, vec4 } = TSL as unknown as Record<string, N>;

/** A body, or the fur on it. */
export type Layer = "body" | "fur";
/** Shells the fur is drawn as, by level of detail. Wool and a wolf's coat are deep; hide is short, and a few do. Far off no shell is seen. */
export const shellsOf = (kind: string): readonly [number, number, number] => (/^(sheep|wolf)$/.test(kind) ? [9, 4, 0] : [4, 2, 0]);
/**
 * How far out shell `k` of `n` stands, 0..1, and how a row number carries that in its fraction. The outermost comes first: what it covers is then turned away by its depth
 * and never worked out. The last one lies on the skin.
 */
export const shellLevel = (k: number, n: number): number => (k === n - 1 ? 0.04 : 1 - k / (n - 1));
export const SHELL_SHARE = 0.9;
/** Sun behind an ear shines red: blood lets nothing else pass. */
const FLESH = [0.95, 0.42, 0.34] as const;
/** Longest hair a mesh can ask for, metres. */
const LONGEST = 0.05;
/** With SKIN and PLAIN of `anatomy.ts` these must be the numbers of PELT in tools/beasts/bake/herd.ts. */
const WOOL = 1, FEATHER = 3, BRISTLE = 4, STRANDS = 9;
/** How often the bumps of a bare nose repeat over the whole picture of the coats: a bump is four to five millimetres wide on a cow. */
const PEBBLED = 56;
/** How much of the sun the sleekest coat throws at the eye. A white card scatters 0.32 that way, the snow of this style glints with up to 0.8, and the black of a cow gives back 0.005. */
const SHEEN = 0.034;

/**
 * What a blow does to a coat. Red all over, a cow was a toy: now dust is beaten out of it, which is pale on a black hide and warm on a white
 * one, so both change. It is there in full at once and mostly gone after a tenth of a second. `night`: what is left of it where nothing else is lit.
 */
export const BLOW = { tint: [0.78, 0.46, 0.32], share: 0.46, lift: 0.3, night: 0.07, /** How far the hair stands up, and how much longer it looks. */ bristle: 0.55, longer: 0.2 } as const;
/** How hard a blow still shows, from the 1 to 0 that the rules count down. */
const fresh = (hurt: N): N => hurt.mul(hurt.mul(0.65).add(0.35)) as N;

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

export function beastNodes(layer: Layer, palette: PosePalette, frame: Pick<FrameNodes, "time"> & Partial<Pick<FrameNodes, "daylight" | "sunDir">>, coats: CoatPictures): ActorNodes & { thin: N } {
  const raw = attribute("aBase", "float") as N, base = int(floor(raw.add(0.001))) as N, level = layer === "fur" ? fract(raw.add(0.001)).sub(0.001).max(0).div(SHELL_SHARE).min(1) as N : float(0) as N;
  const dark = float(1).sub(frame.daylight ?? 1).clamp(0, 1) as N, read = (i: N): N => textureLoad(palette.texture, ivec2(i.bitAnd(int(WIDTH - 1)), i.shiftRight(int(8))));
  const bind = attribute("bind", "vec4") as N, share = attribute("share", "vec4") as N, paint = attribute("paint", "vec4") as N, finish = attribute("finish", "vec4") as N, uv4 = attribute("uv4", "vec4") as N, packed = attribute("normal", "vec4") as N, rest = positionGeometry as N;
  const boneAt = (k: N, last: N | number): N => base.add(HEADER).add(int(k.mul(255).add(0.5)).mul(3)).add(last), move = (p: N, first: N): N => vec3(dot(read(first), p), dot(read(first.add(1)), p), dot(read(first.add(2)), p));
  const substance = floor(finish.x.mul(255).add(0.5)) as N, is = (n: number): N => step(substance.sub(n).abs(), 0.5) as N;
  // Which way the hair lies was folded into the fourth number of the normal: see foldWay in the bakery. For an eye it is the way up.
  const way = Fn(() => {
    const k = floor(packed.w.mul(32767).add(0.5)).toVar(), a = floor(k.div(181)).toVar(), u = a.div(90).sub(1).toVar(), v = k.sub(a.mul(181)).div(90).sub(1).toVar(), y = float(1).sub(u.abs()).sub(v.abs()).toVar(), t = y.negate().max(0);
    return vec3(u.sub(sign(u).mul(t)), y, v.sub(sign(v).mul(t))).normalize();
  })() as N;
  // Fur leans over and lies down toward its tips; wool stands.
  // A blow makes it stand up, all of it at once, and it lies down again as the blow wears off.
  const rises = (layer === "fur" ? fresh(read(base).y) : float(0)) as N;
  const lift = mix(mix(mix(float(0.42), float(1), is(WOOL)), float(0.72), is(BRISTLE)), float(1), rises.mul(BLOW.bristle)) as N, long = finish.y.mul(LONGEST).mul(rises.mul(BLOW.longer).add(1)) as N;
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
  const lit = dot(blend(vec4(packed.xyz, 0), 0).normalize(), toLamp.div(far)).mul(0.6).add(0.4).max(0).mul(lampAt.w).mul(falling(1, 7, far)).div(far.mul(far).mul(0.9).add(1)) as N;
  const vPaint = varying(vec4(tint, lit), "vBeastPaint") as N, vMatter = varying(vec4(substance, finish.y, finish.z, finish.w), "vBeastMatter") as N;
  const vNormal = varying(vec4(transformDirection(cameraViewMatrix, normalLocal), level), "vBeastNormal") as N, vWas = varying(vec4(before, head0.y), "vBeastWas") as N;
  const vWay = varying(vec4(transformDirection(cameraViewMatrix, move(vec4(way, 0), boneAt(bind.x, 0)).normalize()), head0.x), "vBeastWay") as N;

  // Four rows of what the skin is like at a pixel: colour and roughness; normal and openness; sun kept, sun thrown at the eye, light let through, loose hair; the round shape without its relief.
  const made = Fn(() => {
    const sub = floor(vMatter.x.add(0.5)).toVar() as N, on = (n: number): N => step(sub.sub(n).abs(), 0.5) as N, pictured = step(0, vUv.x).toVar() as N, at = vUv.xy.max(0).toVar() as N, face = vNormal.xyz.normalize().toVar() as N, eye = positionView.negate().normalize().toVar() as N, up = transformDirection(cameraViewMatrix, vec3(0, 1, 0)).toVar() as N;
    const hair = vMatter.y.toVar() as N, along = vWay.xyz.normalize().toVar() as N, night = dark.toVar() as N;
    const sun = (frame.sunDir ? transformDirection(cameraViewMatrix, lightOver({ sunDir: vec3(frame.sunDir) } as unknown as FrameNodes)).toVar() : null) as N | null;
    // Every slope over the screen and every picture that finds its own level is asked for here, before any branch.
    const p0 = dFdx(positionView).toVar() as N, p1 = dFdy(positionView).toVar() as N, d0 = dFdx(vUv).toVar() as N, d1 = dFdy(vUv).toVar() as N, a = cross(p1, face).toVar() as N, b = cross(face, p0).toVar() as N, det = dot(p0, a).toVar() as N, per = det.div(det.mul(det).add(1e-20)).toVar() as N;
    const grows = (x: N, y: N): N => a.mul(x).add(b.mul(y)).mul(per).toVar() as N, laid: Laid = { at: vUv.zw, dx: d0.zw, dy: d1.zw, u: grows(d0.z, d1.z), v: grows(d0.w, d1.w) };
    const picture = coats.paint.sample(at).toVar() as N, lean = coats.lean.sample(at).toVar() as N, iso = coats.pelt.sample(vUv.zw.mul(mix(float(1), float(0.75), on(WOOL)))).toVar() as N, dusty = coats.pelt.sample(vUv.zw.mul(vec2(0.25, 0.13)).add(0.37)).w.toVar() as N;
    const strand = (layer === "body" ? coats.paint.sample(vUv.zw.fract().mul(vec2(0.125, 0.125)).add(vec2(0.875, 0.875))).toVar() : null) as N | null;
    /** Tilts the smooth normal by the picture, whose axes are the ones it was unfolded along. */
    const T = a.mul(d0.x).add(b.mul(d1.x)).mul(sign(det)).toVar() as N, B = a.mul(d0.y).add(b.mul(d1.y)).mul(sign(det)).toVar() as N, size = max(dot(T, T), dot(B, B)).max(1e-20).inverseSqrt() as N, n = lean.xy.mul(2).sub(1).mul(pictured).toVar() as N;
    const normal = T.mul(size).mul(n.x).add(B.mul(size).mul(n.y)).add(face.mul(n.dot(n).oneMinus().max(0.05).sqrt())).normalize().toVar() as N;
    const own = mix(vPaint.xyz, picture.xyz.mul(vPaint.xyz), pictured).toVar() as N, color = own.toVar() as N, rough = vMatter.w.toVar() as N, open = mix(float(1), lean.z, pictured).toVar() as N, relief = float(1).toVar() as N, spark = float(0).toVar() as N, thin = vMatter.z.mul(0.55).add(0.006).toVar() as N, loose = float(0).toVar() as N, shape = face.toVar() as N;

    /** Everything with hair, wool or feathers on it, and the bare skin between. */
    const coat = (): void => {
      const s = vNormal.w as N, woolly = on(WOOL).mul(smoothstep(0.1, 0.2, hair)).toVar() as N, bristly = on(BRISTLE).toVar() as N, bare = on(SKIN).toVar() as N, plume = on(FEATHER).toVar() as N, furry = smoothstep(0.012, 0.05, hair).toVar() as N, deep = smoothstep(0.12, 0.4, hair).toVar() as N;
      const high = mix(iso.y, iso.z, bristly).toVar() as N, tone = iso.w.sub(0.5).toVar() as N, tilt = vec3(0).toVar() as N;
      // Wool and the bristles of a spider have no way they lie; all others do. The large feathers of a wing have no loose hair, and their barbs lie as `anatomy.ts` has laid them.
      const vane = plume.mul(furry.oneMinus()).toVar() as N;
      If(max(woolly, bristly).lessThan(0.99).and(hair.greaterThan(0.004).or(vane.greaterThan(0.5))), () => { const c = combed(coats.pelt, laid, mix(along, laid.v.div(max(laid.v.length(), 1e-4)), vane).toVar()); high.assign(mix(c.high, high, max(woolly, bristly))); tone.assign(mix(c.tone, tone, max(woolly, bristly))); tilt.assign(c.tilt.mul(max(woolly, bristly).oneMinus())); });
      const crest = high.sub(MEAN).toVar() as N, tall = smoothstep(0.42, 0.82, high).mul(furry).toVar() as N;
      if (layer === "fur") {
        // Each hair ends at its own height and thins toward its tip. Short hide stays dense, or its few longest hairs would sparkle. A pig has few hairs and shows its skin between them; the vanes of a feather
        // close over each other. Further off single hairs melt into their mean, and what still parts the coat are its tufts.
        const stands = mix(mix(high, smoothstep(0.44, 0.92, high), bare), high.mul(0.5).add(0.42), plume).toVar() as N;
        Discard(stands.lessThan(s.mul(mix(float(0.62), float(0.86), deep))).or(hair.lessThan(0.011)));
        // Roots lie in the dark, and least of all they shine. That is most of what makes hair look deep.
        color.mulAssign(mix(mix(float(0.86), float(0.5), deep), mix(float(1.02), float(1.12), deep), s.pow(0.7))); color.assign(mix(color, color.mul(0.5).add(vec3(0.34, 0.27, 0.19)), bare.mul(0.55)));
        open.assign(open.mul(s.mul(0.45).add(0.6)).min(1)); relief.assign(mix(float(0.78), float(1), s)); thin.assign(mix(mix(float(0.008), float(0.03), deep), float(0.14), woolly));
      } else {
        // Under fur the skin lies in its shade, and where nothing is drawn over it any more it is the coat itself.
        const seen = falling(0.2, 0.7, d0.zw.abs().dot(vec2(1)).add(d1.zw.abs().dot(vec2(1))).mul(20)) as N;
        color.mulAssign(mix(float(1), high.mul(0.5).add(0.6), furry.mul(seen).mul(max(woolly, bristly)))); color.mulAssign(mix(float(1), float(0.93), furry.mul(max(max(woolly, bristly), bare).oneMinus())));
        color.assign(mix(color, color.mul(0.6).add(vec3(0.27, 0.21, 0.15)), tall.mul(bare).mul(0.3))); thin.assign(max(thin, plume.mul(0.03)));
      }
      const combs = max(furry, vane).mul(max(woolly, bristly).oneMinus()).mul(mix(float(1), float(0.45), bare)).toVar() as N;
      color.mulAssign(tone.mul(mix(float(0.55), float(0.95), combs)).add(1).mul(crest.mul(combs).mul(0.7).add(1)).max(0.2));
      // Black hair is not black all through: at its crests a little light comes back whatever colour it has. Without that the dark patches of a cow are holes.
      color.addAssign(vec3(0.0125, 0.012, 0.0118).mul(tall).mul(combs));
      relief.mulAssign(crest.mul(combs).mul(0.75).add(1).clamp(0.55, 1.3)); open.mulAssign(crest.mul(combs).mul(0.4).add(1).clamp(0.7, 1)); normal.addAssign(tilt.mul(combs));

      // How sleek: short hide lies close and shines, a wolf's guard hair does so a little, wool hardly at all.
      const sleek = mix(mix(mix(float(1), float(0.4), smoothstep(0.16, 0.5, hair)), float(0.85), plume), float(0.4), bare).mul(max(woolly.mul(0.9), bristly.mul(0.4)).oneMinus()).mul(furry).toVar() as N;
      rough.assign(mix(rough, mix(float(0.84), float(0.66), sleek).sub(crest.mul(0.16)), furry)); loose.assign(smoothstep(0.05, 0.45, hair).mul(high.mul(1.2).add(0.45)));
      if (sun) spark.assign(gleam({ way: along, normal: normal.normalize(), face, eye, sun, lean: tone.mul(0.7) }).mul(SHEEN).mul(sleek).mul(high.mul(1.5).add(0.35)).add(fringe(face, eye, sun).mul(loose).mul(color.dot(vec3(0.3, 0.55, 0.15)).mul(0.8).add(0.2)).mul(0.05)));

      // A nose is bare and wet, and like leather it is made of small round fields with furrows between them. Skin and comb have the same in small.
      const wet = falling(0.4, 0.56, vMatter.w).mul(on(PLAIN).oneMinus()).mul(furry.oneMinus()).toVar() as N, bumpy = max(wet, bare.mul(0.3)).toVar() as N;
      If(bumpy.greaterThan(0.01), () => {
        const k = mix(float(1), float(PEBBLED), pictured).toVar() as N, pick = (z: N, x: N): N => mix(z, x, pictured).mul(k).toVar() as N;
        const kx = pick(d0.zw, d0.xy), ky = pick(d1.zw, d1.xy), p = pebbles(coats.pelt, { at: pick(vUv.zw, vUv.xy), dx: kx, dy: ky, u: grows(kx.x, ky.x), v: grows(kx.y, ky.y) });
        const lost = smoothstep(0.012, 0.07, max(kx.length(), ky.length())) as N;
        color.mulAssign(mix(float(1), p.high.mul(0.7).add(0.68), bumpy.mul(0.8))); open.mulAssign(mix(float(1), p.high.mul(0.5).add(0.72).min(1), wet)); normal.addAssign(p.tilt.mul(bumpy));
        // Bumps too small to be drawn still scatter what they mirror.
        rough.addAssign(wet.mul(p.high.oneMinus().mul(0.16).add(lost.mul(0.12))));
      });
      normal.assign(normal.normalize());
    };
    /** Claws, hooves, horn and beak: grown in layers, with fibres that run to the tip. */
    const hard = (): void => {
      const hoof = on(HOOF).toVar() as N, tip = hair.mul(hoof.oneMinus()).toVar() as N, c = vUv.zw.mul(vec2(1.6, 0.35)).toVar() as N, gx = d0.zw.mul(vec2(1.6, 0.35)).toVar() as N, gy = d1.zw.mul(vec2(1.6, 0.35)).toVar() as N;
      const fibre = coats.pelt.sample(c).grad(gx, gy).x.sub(MEAN).toVar() as N, ring = rings(vUv.w, d0.w, d1.w, laid.v, 11, mix(tip.oneMinus().max(0).pow(1.3), float(0.6), hoof)), low = falling(0.02, 0.3, vUv.w).mul(hoof) as N;
      color.mulAssign(fibre.mul(0.55).add(1).mul(ring.high.mul(0.15).add(1))); color.assign(mix(color, vec3(0.17, 0.125, 0.08), low.mul(0.4)));
      normal.addAssign(ring.tilt); normal.assign(normal.normalize()); open.mulAssign(ring.high.mul(0.12).add(0.9)); rough.assign(clamp(rough.sub(tip.mul(0.1)).sub(fibre.mul(0.2)).sub(ring.high.mul(0.06)).add(low.mul(0.25)), 0.28, 0.9));
    };
    if (layer === "fur") coat();
    else If(on(EYE).greaterThan(0.5), () => {
      const e = eyeball({ at: vUv.zw, fine: max(d0.zw.length(), d1.zw.length()), normal: face, up: along, sky: up, eye, iris: own, bar: vMatter.z, wide: hair.mul(WIDE), rim: vMatter.w.mul(IRIS), nose: step(vUv.y, -1.5).mul(2).sub(1), day: night.oneMinus().mul(place.x).clamp(0, 1) });
      color.assign(e.color); normal.assign(e.normal); rough.assign(e.rough); open.assign(e.open); relief.assign(e.relief); thin.assign(0);
    }).ElseIf(on(HOOF).add(on(HORN)).greaterThan(0.5), hard).ElseIf(on(STRANDS).greaterThan(0.5), () => {
      // Long hair of manes and tails: strips cut out by a picture of strands. A strip has two sides and neither is its true shape, so locks face the eye: anything else mirrors the sun in white patches.
      Discard(strand!.w.lessThan(0.42)); color.assign(vPaint.xyz.mul(strand!.x.mul(0.9).add(0.4))); normal.assign(eye.add(face.mul(0.3)).normalize()); shape.assign(normal); rough.assign(0.7); thin.assign(0.03); loose.assign(0.6);
      if (sun) spark.assign(gleam({ way: along, normal, face: normal, eye, sun, lean: strand!.x.sub(0.5).mul(0.3) }).mul(SHEEN).mul(strand!.x.mul(1.4).add(0.2)));
    }).Else(coat);

    const body = on(EYE).oneMinus().toVar() as N;
    color.mulAssign(vWay.w.sub(0.5).mul(0.16).mul(body).add(1));
    // No animal in a field is as clean as paint: strong colours lose a part of themselves, and dust lies in the coat in patches.
    const most = max(max(color.x, color.y), color.z) as N, least = min(min(color.x, color.y), color.z) as N, strong = smoothstep(0.35, 0.95, most.sub(least).div(most.max(0.01))) as N, wetness = falling(0.4, 0.56, vMatter.w) as N, dust = smoothstep(0.42, 0.62, dusty).mul(pictured).mul(wetness.oneMinus()) as N;
    color.assign(mix(color, mix(vec3(dot(color, vec3(0.3, 0.55, 0.15))), color, strong.mul(-0.3).add(0.88)).mul(mix(vec3(1), vec3(0.8, 0.74, 0.64), dust.mul(0.7))), body));
    // Loose hair on the outline catches the sky: the longer the coat the more, tuft by tuft, and none where there is no hair.
    const edge = dot(face, eye).abs().oneMinus().clamp(0, 1).pow(2.5).mul(dot(face, up).mul(0.4).add(0.6)).mul(loose).toVar() as N;
    color.mulAssign(edge.mul(0.34).mul(night.oneMinus()).add(1));
    return mat4(vec4(color, rough), vec4(normal, open), vec4(relief, spark, thin, edge), vec4(shape, sub));
  })().toVar() as N;
  const row = (i: number): N => made.element(int(i)) as N, r0 = row(0), r1 = row(1), r2 = row(2), r3 = row(3);

  // Eyes stay as they are: what is struck still looks at one.
  const lamp = vPaint.w as N, flash = fresh(vWas.w).mul(step(0.5, r3.w.sub(EYE).abs())).toVar() as N, open = r1.w as N, dusted = vec3(...BLOW.tint) as N;
  const beaten = mix(r0.xyz.mul(flash.mul(BLOW.lift).mul(r0.xyz.dot(vec3(0.3, 0.55, 0.15)).oneMinus().max(0)).add(1)), dusted, flash.mul(BLOW.share)) as N;
  // At night the outline takes a little of the sky, but only where there is a sky.
  const shed = r0.xyz.mul(vec3(1, 0.7, 0.4).mul(lamp.mul(0.6).mul(open.mul(0.5).add(0.5))).add(vec3(0.5, 0.62, 0.95).mul(r2.w.mul(0.22).add(0.012)).mul(dark).mul(mix(float(0.3), float(1), place.x.clamp(0, 1))))) as N;
  // The style reads these last, after its factory has filled them. It asks whether a material throws light at the eye while it builds the light, which is after this.
  const thin = Fn((_: unknown, builder: N) => { if (builder?.material) builder.material.userData.sparkle = true; cell.relief.assign(r2.x); cell.spark.assign(r2.y); return r2.z; })() as N;
  return { look: "real", pass: "solid", position, was: vWas.xyz, normal: r1.xyz, face: r3.xyz, color: beaten, rough: r0.w, metal: float(0), sheen: float(0.2), glow: vec3(0), open, light: place, shed: shed.add(dusted.mul(flash).mul(dark.mul(0.75).add(0.25)).mul(BLOW.night)), shine: float(0), opacity: float(1), substance: int(r3.w.add(0.5)),
    clear: smoothstep(EYE_FROM, EYE_FULL, positionView.length()) as N, thin, through: FLESH };
}
