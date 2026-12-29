/**
 * Shader graph of the painted bodies: four bones for each corner out of the pose texture, then paint, relief and roughness out of
 * the two pictures of the body. What comes out is what every other actor hands to the styles, so people stand in the same light.
 */
import * as THREE from "three/webgpu";
import { hash3 } from "../../render/core/tsl";
import * as TSL from "three/tsl";
import type { StyleId } from "../../contract";
import type { FrameNodes, N } from "../../render/types";
import { cell } from "../../render/styles/real/cell";
import type { HandShadow } from "../../render/styles/real/hand-shadow";
import { ablaze } from "../draw/blaze-body";
import { HEADER, WIDTH, type PosePalette } from "../draw/palette";
import { EYE_FROM, EYE_FULL, type ActorNodes } from "../draw/nodes";
import { NAIL } from "./arms";
import { flesh, skinlike } from "./flesh";
import { DUST, type FoeLook } from "./foes";

const {
  attribute, cameraViewMatrix, cos, cross, dFdx, dFdy, dot, float, floor, fract, Fn, fwidth, If, int, ivec2, mat3, max, mix, mx_noise_float, normalGeometry, normalLocal, positionGeometry, positionPrevious, positionView, sin, smoothstep, step,
  texture, textureLoad, transformDirection, varying, vec2, vec3, vec4,
} = TSL as unknown as Record<string, N>;

/** How much a body is helped to stand out against the land: edge by day, edge and all over by night, light of a torch in a hand. */
const SHOW: Record<StyleId, { day: number; rim: number; fill: number; lamp: number }> = {
  pixel: { day: 0, rim: 0.12, fill: 0.02, lamp: 1 }, voxel: { day: 0.1, rim: 0.2, fill: 0.04, lamp: 0.9 }, toon: { day: 0.12, rim: 0.24, fill: 0.03, lamp: 1 }, real: { day: 0, rim: 0.05, fill: 0.006, lamp: 0.6 },
};

/** Share of its red, green and blue that one's own arm keeps in Voxel. */
const OWN_SHADE = [0.46, 0.52, 0.56] as const;

/** What red light does in flesh: it comes out again beside the place where it went in. */
const FLESH = [1, 0.4, 0.24] as const;

/** The helmet covers the brow and comes down lower behind the ears. */
export interface SkinPictures {
  paint: N; surface: N; eyeHeight: N;
  /** 1 when one's own arms are those of `arms.ts`, which says where the nails are. */ made: N;
  /** The haft in one's own fist, in the axes of the eye: both ends of its middle line and how thick it is. 0 thick: there is none. */ haft: { a: N; b: N };
}
/** Stand-ins until the body has arrived, so that the pipelines are there before the pictures are. */
export function blankPictures(look: StyleId): SkinPictures {
  const make = (rgba: [number, number, number, number], color: boolean) => { const t = new THREE.DataTexture(new Uint8Array(rgba), 1, 1); if (color) t.colorSpace = THREE.SRGBColorSpace; if (look !== "pixel" && look !== "voxel") { t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; } t.needsUpdate = true; return t; };
  return { eyeHeight: TSL.uniform(1.62), made: TSL.uniform(0), haft: { a: TSL.uniform(new THREE.Vector4()), b: TSL.uniform(new THREE.Vector3()) }, paint: texture(make([128, 128, 128, 255], true)), surface: texture(make([128, 128, 200, 255], false)) };
}

/** The bones of one corner: `now` and, for looks that average their frames, `before`. Shared with the armor. */
export function skinned(palette: PosePalette): { base: N; read: (i: N) => N; position: N; before: N } {
  const base = int(attribute("aBase", "float").add(0.5)) as N;
  const read = (i: N): N => textureLoad(palette.texture, ivec2(i.bitAnd(int(WIDTH - 1)), i.shiftRight(int(8))));
  const bones = attribute("bones", "vec4") as N, pull = attribute("pull", "vec4") as N, rest = positionGeometry as N;
  const row = (last: N, line: number): N => {
    const of = (k: "x" | "y" | "z" | "w"): N => read(base.add(HEADER + line).add(int(bones[k].mul(255).add(0.5)).mul(3)).add(last)).mul(pull[k]);
    return of("x").add(of("y")).add(of("z")).add(of("w"));
  };
  const count = (): N => int(read(base.add(3)).z.add(0.5)).mul(3);
  const position = Fn((_: unknown, builder: N) => {
    const zero = int(0), a = row(zero, 0).toVar(), b = row(zero, 1).toVar(), c = row(zero, 2).toVar(), p = vec4(rest, 1), n = normalLocal.xyz.toVar();
    if (builder?.needsPreviousData?.()) { const last = count(); positionPrevious.assign(vec3(dot(row(last, 0), p), dot(row(last, 1), p), dot(row(last, 2), p))); }
    normalLocal.assign(vec3(dot(a.xyz, n), dot(b.xyz, n), dot(c.xyz, n)).normalize());
    return vec3(dot(a, p), dot(b, p), dot(c, p));
  })() as N;
  const before = Fn(() => { const last = count(), p = vec4(rest, 1); return vec3(dot(row(last, 0), p), dot(row(last, 1), p), dot(row(last, 2), p)); })() as N;
  return { base, read, position, before };
}

/** Relief of a picture without stored tangents: how the picture runs over the screen says where its x and y point. */
export function relief(n: N, uv: N, tilt: N): N {
  const px = dFdx(positionView) as N, py = dFdy(positionView) as N, u = dFdx(uv) as N, v = dFdy(uv) as N, a = cross(py, n) as N, b = cross(n, px) as N;
  const t = a.mul(u.x).add(b.mul(v.x)) as N, s = a.mul(u.y).add(b.mul(v.y)) as N, long = max(dot(t, t), dot(s, s)) as N;
  const scale = long.max(1e-20).inverseSqrt().mul(dot(cross(px, py), n).sign()) as N;
  return n.mul(tilt.dot(tilt).oneMinus().max(0.04).sqrt()).add(t.mul(tilt.x.mul(scale))).add(s.mul(tilt.y.mul(scale))).normalize();
}

/** The rest of what every body shares: lamp light, the edge, the flash of a blow, and making way for the eye. */
export function finishNodes(look: StyleId, frame: Partial<Pick<FrameNodes, "daylight" | "resolution">>, s: { /** Real: whoever can burn. The place at rest, and how much of it is cloth. */ burns?: { held: N; cloth: N }; read: (i: N) => N; base: N; position: N; before: N; normal: N; color: N; rough: N; metal: N; open: N; clear?: N; shine?: N; thin?: N; /** What a blow looks like on it, where it is not the red flash of everybody. */ blow?: typeof DUST }): ActorNodes {
  const { read, base } = s, show = SHOW[look], real = look === "real", dark = float(1).sub(frame.daylight ?? 1).clamp(0, 1) as N;
  const head = varying(vec4(read(base).y, read(base.add(3)).y, s.burns ? read(base).w : float(0), float(0)), "vPersonState") as N, place = varying(read(base.add(1)), "vActorLight") as N, others = head.y as N;
  const lampAt = varying(Fn(() => { const l = read(base.add(4)); return vec4(cameraViewMatrix.mul(vec4(l.xyz, 1)).xyz, l.w); })(), "vActorLamp") as N;
  const eye = positionView.negate().normalize() as N, facing = dot(s.normal, eye).clamp(0, 1) as N, up = transformDirection(cameraViewMatrix, vec3(0, 1, 0)) as N;
  const edge = (look === "pixel" ? step(facing, 0.35) : look === "toon" ? smoothstep(0.42, 0.36, facing) : facing.oneMinus().pow(3)) as N, rim = edge.mul(dot(s.normal, up).mul(0.4).add(0.6)).mul(others) as N;
  let color = s.color.mul(rim.mul(show.day).mul(dark.oneMinus()).add(1)) as N;
  // One's own arm lies in full sun right before the eye. In Voxel, which paints sunlight broad and bright, brown skin turned orange there and was not the skin of the figure in the pack.
  if (look === "voxel") color = color.mul(mix(vec3(...OWN_SHADE), vec3(1), others)) as N;
  const to = lampAt.xyz.sub(positionView) as N, far = to.length().max(0.05) as N, lamp = dot(s.normal, to.div(far)).mul(0.6).add(0.4).max(0).mul(lampAt.w).mul(smoothstep(7, 1, far)).div(far.mul(far).mul(0.9).add(1)) as N;
  const added = vec3(1, 0.7, 0.4).mul(lamp.mul(show.lamp)).add(vec3(0.5, 0.62, 0.95).mul(rim.mul(show.rim).add(show.fill)).mul(dark)) as N;
  const { blow } = s, struck = head.x.mul(mix(float(0.3), float(1), others)) as N, flash = (blow ? struck.mul(struck) : struck) as N;
  color = mix(color, blow ? vec3(...blow.tint) : vec3(1, 0.2, 0.14), flash.mul(blow?.share ?? 0.55)) as N;
  const shine = (s.shine ?? float(0)) as N, hot = blow ? vec3(0) : vec3(0.4, 0.05, 0.03).mul(flash).mul(others).mul(0.4) as N;
  // Their own fire lights them, and the last of its gas lies on them. It shines as the lamps do, past the light of the place.
  const fire = s.burns && real ? ablaze({ climb: head.z, from: positionView, lamp: lampAt.xyz, normal: s.normal, facing, held: s.burns.held, cloth: s.burns.cloth, rows: frame.resolution?.y as N | undefined }) : null;
  if (fire) color = color.mul(fire.tint) as N;
  const shed = (real ? color.mul(added.add(shine.mul(1.1))) : vec3(0)) as N;
  return {
    look, pass: "solid", position: s.position, was: real ? varying(s.before, "vActorWas") : undefined, normal: s.normal, color, rough: s.rough, metal: s.metal, sheen: float(0),
    glow: color.mul(shine).add(hot), open: s.open, light: real ? place : vec4(place.x, max(place.yzw, added).add(shine).min(1)), shed: fire ? shed.add(color.mul(fire.warm)).add(fire.light) : shed,
    opacity: float(1), shine, substance: int(1), ...(s.thin ? { thin: s.thin, through: FLESH } : {}), own: real ? others.oneMinus() : undefined,
    clear: (s.clear ? s.clear : float(1)).mul(mix(float(1), smoothstep(EYE_FROM, EYE_FULL, positionView.length()), others)),
  };
}

/**
 * What the pictures of a body are too coarse to hold: the weave of its cloth, threads of two and a half millimetres, each dyed a
 * little otherwise, folds, wear, and the fine lines of skin. A sleeve right before the eye would be a hose of plastic without it.
 * Cloth is told from skin by how dull it is. Every slope is worked out where it is asked for: taken from pairs of points on the
 * screen it would run in steps of two points. `own` is 1 on one's own arm, and `woven` where its folds are really there and need none
 * painted on: the arms of a skin from the host have none. `held`: the place at rest, and how far the surface looks ahead there.
 */
function cloth(held: N, dull: N, normal: N, color: N, open: N, own: N, woven: N, nail: N): { normal: N; color: N; rough: N; is: N; /** How much of it is the bare skin of one's own hand. */ human: N } {
  const at = held.xyz as N, is = smoothstep(0.7, 0.8, dull) as N, wide = fwidth(at).length().toVar() as N;
  const ax = dFdx(at).toVar() as N, ay = dFdy(at).toVar() as N, arm = smoothstep(0.19, 0.24, at.x.abs()) as N;
  // Threads over and under each other in a twill. Some run along the limb, the others round it, seen from the front or from the side. The rest pose stretches the arms out.
  const K = (Math.PI * 2) / 0.0026, front = step(0.5, held.w.mul(held.w)) as N, limb = mix(vec3(0, 1, 0), vec3(1, 0, 0), arm) as N, round = mix(vec3(0, 0, 1), mix(vec3(1, 0, 0), vec3(0, 1, 0), arm), front) as N;
  const p = dot(at, limb).mul(K).toVar() as N, q = dot(at, round).mul(K).toVar() as N, near = smoothstep(0.0021, 0.001, wide).mul(is).toVar() as N;
  const stitch = sin(p.add(q)).mul(0.65).add(sin(p).mul(cos(q)).mul(0.35)).toVar() as N, both = cos(p.add(q)).mul(0.65) as N, weave = limb.mul(both.add(cos(p).mul(cos(q)).mul(0.35))).add(round.mul(both.sub(sin(p).mul(sin(q)).mul(0.35)))).mul(K * 0.00011).mul(near) as N;
  const dyed = (n: N, by: number): N => fract(sin(floor(n.div(Math.PI * 2)).mul(by)).mul(4375.85)) as N, thread = dyed(p, 12.99).add(dyed(q, 7.23)).sub(1).toVar() as N;
  // Folds that a joint has pressed in, slanting round the arm, and small creases across them. On skin: the net of fine lines.
  const pressed = (o: N, limb: N, k: number, lean: number): N => mx_noise_float(o.mul(mix(vec3(0.3, 1, 0.3), vec3(1, 0.3, 0.3), limb)).mul(k).add(vec3(o.y, o.x, o.y).mul(k * lean))) as N;
  const ridge = (n: N, thin: number): N => n.mul(n).mul(thin).add(1).reciprocal() as N, folds = (o: N, limb: N): N => ridge(pressed(o, limb, 17, 0.45), 9).sub(0.55).add(ridge(pressed(o, limb, 39, -0.6), 7).sub(0.6).mul(0.28)) as N;
  const close = smoothstep(0.0016, 0.0007, wide).toVar() as N, deep = woven.mul(-0.0018).add(0.0026) as N, fuzz = mx_noise_float(at.mul(900)).toVar() as N;
  // One's own hand has more to show, as far as it is a hand. Of what the host sends only the colour tells a palm from a glove, and it may be a paw: that gets the lines, not so deep, and no blood.
  const like = skinlike(color) as N, human = max(like.mul(own).mul(0.6), like.max(0.6).mul(woven)).mul(is.oneMinus()).toVar() as N;
  // Folds are for cloth, lines for skin, and the skin of one's own hand has a file of its own (`flesh.ts`): nobody pays for what he does not show. Out come the fold and how
  // heights rise to the right and down, then the colour and the dullness of that skin.
  const E = 0.0011, lx = ax.length().max(1e-7).toVar() as N, ly = ay.length().max(1e-7).toVar() as N;
  const form = Fn(() => {
    const o = at.toVar() as N, to = vec2(lx, ly).div(E).toVar() as N, right = o.add(ax.div(to.x)).toVar() as N, under = o.add(ay.div(to.y)).toVar() as N, kind = is.toVar() as N, mine = human.toVar() as N, depth = deep.toVar() as N, fine = close.toVar() as N, limbs = arm.toVar() as N;
    const given = { at: o, ax: ax.toVar() as N, ay: ay.toVar() as N, color: color.toVar() as N, open: open.toVar() as N, nail: nail.toVar() as N, dull: dull.toVar() as N, blood: woven.toVar() as N, fuzz: fuzz.mul(fine).toVar() as N };
    const bend = float(0).toVar() as N, rise = vec2(0).toVar() as N, hue = given.color.toVar() as N, matt = float(0).toVar() as N;
    If(kind.greaterThan(0), () => { const f = folds(o, limbs).toVar() as N; bend.assign(f); rise.assign(vec2(folds(right, limbs), folds(under, limbs)).sub(f).mul(depth.mul(kind)).mul(to)); });
    If(kind.lessThan(1).and(mine.lessThan(1)), () => { const lines = (p: N): N => ridge(mx_noise_float(p.mul(620)), 14), l = lines(o).toVar() as N; rise.addAssign(vec2(lines(right), lines(under)).sub(l).mul(fine.mul(kind.oneMinus()).mul(mine.oneMinus()).mul(-0.00016)).mul(to)); });
    If(mine.greaterThan(0), () => { const f = flesh(given); hue.assign(f.color); matt.assign(f.rough); rise.addAssign(f.slope.mul(mine)); });
    return mat3(vec3(bend, rise), hue, vec3(matt, 0, 0));
  })().toVar() as N, laid = form.element(int(0)) as N, fold = laid.x as N, hx = laid.y.add(dot(weave, ax)) as N, hy = laid.z.add(dot(weave, ay)) as N;
  const px = dFdx(positionView) as N, py = dFdy(positionView) as N, a = cross(py, normal) as N, b = cross(normal, px) as N, size = dot(px, a) as N;
  // Heights are those of the body as it stands, the picture may show it smaller: the ratio of the two takes that out.
  const scale = px.length().div(lx) as N, lean = a.mul(hx).add(b.mul(hy)).mul(size.sign()).mul(scale) as N, bent = normal.mul(size.abs().max(1e-12)).sub(lean).normalize() as N;
  const facing = normal.dot(positionView.negate().normalize()).clamp(0, 1) as N, worn = mx_noise_float(at.mul(vec3(17, 15, 17)).add(4.7)) as N;
  // Dye is weaker where cloth is rubbed and dirt sits where it is handled: the last hand's breadth of a sleeve. A nap of loose hairs catches the light at the edge.
  const dirt = smoothstep(0.52, 0.72, at.x.abs()).mul(worn.mul(0.5).add(0.6)).mul(0.4).add(smoothstep(0.1, 0.5, worn).mul(0.2)) as N, grey = dot(color, vec3(0.3, 0.55, 0.15)) as N, nap = facing.oneMinus().pow(3).mul(woven.mul(-0.2).add(0.55)) as N;
  // Yarn is spun by hand, thick and thin along its way: streaks a few points long, which show where single threads no longer do. On skin the same noise is the flush under it, in spots of half a centimetre.
  const spun = mx_noise_float(at.mul(mix(vec3(150), vec3(95, 560, 560), is))).mul(own).mul(smoothstep(0.0026, 0.0012, wide)).toVar() as N;
  const faded = mix(color, vec3(grey).mul(vec3(1.12, 1, 0.86)), woven.mul(-0.12).add(0.42)).mul(0.92) as N, tone = stitch.mul(0.2).add(thread.mul(0.2)).add(fuzz.mul(0.08)).mul(near).add(fold.mul(woven.mul(-0.1).add(0.14))).add(spun.mul(0.17)).add(1).add(nap) as N;
  const plate = color.mul(0.92).add(vec3(0.075, 0.045, 0.038)) as N, skin = mix(color.mul(fuzz.mul(0.07).mul(close).add(worn.mul(0.08)).add(1)).mul(vec3(1).sub(vec3(0.03, 0.085, 0.11).mul(spun))), plate, nail.mul(0.75)) as N;
  // Dry skin throws back a broad soft light, never a streak. It is smoother where it is thin over a bone, and a nail is smoother still.
  const body = dull.sub(0.06).add(fuzz.mul(0.09).mul(close)).clamp(0.3, 1) as N, dry = dull.mul(0.4).add(0.36).add(fuzz.mul(0.07).mul(close)).add(spun.mul(0.05)).add(worn.mul(0.05)).clamp(0.46, 0.8) as N;
  const mine = human.div(is.oneMinus().max(0.01)).clamp(0, 1) as N, bare = mix(mix(body, dry, own), float(0.34), nail.mul(0.85)) as N;
  return { normal: bent, color: mix(mix(skin, form.element(int(1)), mine), mix(faded, faded.mul(vec3(0.5, 0.46, 0.42)), dirt).mul(tone), is), rough: mix(mix(bare, form.element(int(2)).x, mine), float(0.97), is), is, human };
}

/**
 * What keeps the sun from one's own arm: nothing here is in the shadow maps, whose points are as large as a finger. A crease lets in no
 * more light from the side than it lets in sky. And the haft in the fist, a round bar, lays its shadow over fingers and wrist, softer the
 * further off it is, and darkens the skin that lies against it.
 *
 * Where the hands have a map of their own that all stands in it as it is. Then the bar throws no second shadow (`mapped` is 1), and of the
 * creases only so much is left as is finer than a point of that map.
 */
function shade(normal: N, open: N, wool: N, L: N, haft: SkinPictures["haft"], mapped: N | undefined): { sun: N; open: N } {
  const from = positionView.sub(haft.a.xyz) as N, bar = haft.b.sub(haft.a.xyz) as N, thick = haft.a.w as N, long = dot(bar, bar).max(1e-8) as N, lean = dot(bar, L) as N, down = dot(bar, from) as N, off = dot(L, from) as N;
  const t0 = lean.mul(down).sub(off.mul(long)).div(long.sub(lean.mul(lean)).max(1e-8)).max(0) as N, s = down.add(t0.mul(lean)).div(long).clamp(0, 1) as N, t = s.mul(lean).sub(off).max(0) as N, past = from.add(L.mul(t)).sub(bar.mul(s)).length() as N, soft = t.mul(0.09).add(0.0007) as N;
  const lit = float(1).sub(smoothstep(thick.sub(soft), thick.add(soft), past).oneMinus().mul(smoothstep(float(0), thick.mul(0.6).add(1e-5), t)).mul(step(1e-5, thick))) as N;
  const to = bar.mul(down.div(long).clamp(0, 1)).sub(from) as N, far = to.length().max(1e-5) as N, near = dot(normal, to).div(far).mul(0.7).add(0.3).max(0).mul(thick.div(far).min(1).pow(2)) as N;
  // The openness of a hand counts the whole hand, which the sun gets past: only what is well below that is a gap or a crease.
  const seen = open.mul(mix(float(1.45), float(1.1), wool)).min(1) as N;
  const crease = dot(normal, L).max(0).add(seen.mul(seen).mul(2)).sub(1).clamp(0, 1) as N, sun = crease.mul(lit) as N;
  return { sun: mapped ? mix(sun, crease.mul(0.3).add(0.7), mapped) : sun, open: open.mul(near.mul(0.75).oneMinus()) };
}

export function skinNodes(look: StyleId, palette: PosePalette, frame: Partial<Pick<FrameNodes, "daylight" | "sunDir" | "resolution">>, pictures: SkinPictures, hands?: Pick<HandShadow, "on" | "toward"> | null, foe: FoeLook | null = null): ActorNodes {
  const s = skinned(palette), hat = step(0.5, floor(s.read(s.base).z.add(0.5)).mod(5)) as N, high = positionGeometry.y.add(smoothstep(0.05, -0.01, positionGeometry.z).mul(0.122)).mul(hat) as N;
  // Real: 0 on everybody else, 1 on one's own arm, up to 2 on its nails. The two common dead have no arm before the eye and keep there what each corner is, see `foes.ts`.
  const mark = (): N => foe ? attribute("normal", "vec4").w.mul(foe.on) : s.read(s.base.add(3)).y.oneMinus().clamp(0, 1).mul(step(attribute("pull", "vec4").w, 0.002).mul(attribute("bones", "vec4").w).mul(255 / NAIL).mul(pictures.made).clamp(0, 1).add(1));
  const spot = varying(look === "real" ? vec4(attribute("uv", "vec2"), high, mark()) : vec3(attribute("uv", "vec2"), high), "vPersonUv") as N, uv = spot.xy as N, tone = varying(attribute("color", "vec4"), "vPersonTone") as N, soft = look === "toon" || look === "real";
  const paint = pictures.paint.sample(uv) as N, matter = pictures.surface.sample(uv) as N;
  // Colours are stored as their roots: eight bits then do for dark cloth as well.
  let color = paint.rgb.mul(tone.rgb.mul(tone.rgb)) as N, open = tone.a.mul(tone.a) as N;
  let normal = varying(transformDirection(cameraViewMatrix, normalLocal), "vActorNormal").normalize() as N;
  // Hair and the inside of a hood are seen from behind too. Leaning such normals to the eye keeps them lit.
  const eye = positionView.negate().normalize() as N;
  const flat = normal;
  if (soft) { normal = relief(normal, uv, vec2(matter.x.mul(2).sub(1), matter.y.mul(2).sub(1).negate())); }
  let rough = (soft ? matter.z : float(0.85)) as N, thin: N | undefined;
  const own = (look === "real" && !foe ? spot.w.clamp(0, 1) : float(0)) as N; let wool = float(0) as N, bare = float(0) as N, burns: { held: N; cloth: N } | undefined;
  if (look === "real") {
    // One value for both: WebGPU hands sixteen from corner to pixel, and light and fog need the rest.
    const held = varying(vec4(positionGeometry, normalGeometry.z), "vPersonRest") as N, f = foe?.matter(held.xyz, spot.w, matter.z, color, open);
    const c = cloth(held, f?.dull ?? matter.z, normal, f?.color ?? color, open, own, own.mul(pictures.made), foe ? float(0) : spot.w.sub(1).clamp(0, 1)); normal = c.normal; color = c.color; rough = c.rough; wool = c.is; bare = c.human;
    if (f) { ({ normal, rough } = f.after(c, flat)); open = f.open; burns = { held: held.xyz as N, cloth: wool }; }
  }
  normal = normal.add(eye.mul(max(dot(flat, eye).negate().add(0.05), 0).mul(1.6))).normalize();
  if (look === "real") {
    // One's own skin lets a little of the light through, most where a finger is thin and one looks past its edge. Cloth hardly does. Everybody else keeps what every body has.
    // Bare skin reddens where the light runs out on it as well. More than 0.095 is no skin any more for the light (`light.ts`): it would be soaked at a shore.
    const past = dot(normal, eye).clamp(0, 1).oneMinus().pow(2) as N, share = mix(float(0.04), mix(past.mul(0.05).add(0.045).add(past.oneMinus().mul(bare).mul(0.025)), float(0.018), wool), own) as N;
    if (frame.sunDir) {
      const n = normal.toVar() as N, d = shade(n, open, wool, hands ? hands.toward : transformDirection(cameraViewMatrix, frame.sunDir), pictures.haft, hands?.on), sun = mix(float(1), d.sun, own).toVar() as N; normal = n; open = mix(open, d.open, own).toVar() as N;
      // `relief` is the light cell's word for sunlight that the surface keeps from itself. The cell takes `thin` last of all, so it goes in with it.
      thin = Fn(() => { cell.relief.assign(sun); return share; })() as N;
    } else thin = share;
  }
  if (look === "voxel") {
    // Small facets live in the rest pose. They follow bent fingers and sleeves
    // without sliding or changing the rig shared by every body.
    const rest = varying(positionGeometry, "vPersonGrid").mul(48) as N;
    const face = varying(normalGeometry, "vPersonAxes") as N, axes = face.abs() as N;
    const f = fract(rest).sub(0.5) as N, near = smoothstep(0.52, 0.075, fwidth(rest).length()) as N;
    const across = axes.mul(axes).oneMinus() as N;
    const rim = smoothstep(0.385, 0.5, f.abs()).mul(across).mul(near) as N;
    const shade = max(max(rim.x, rim.y), rim.z).mul(0.065).oneMinus() as N;
    // Project onto the actual face, so the light follows the knuckles as the hand rotates.
    const x = axes.x.greaterThan(axes.y.max(axes.z)), y = axes.y.greaterThan(axes.z);
    const plane = (a: N): N => x.select(a.zy, y.select(a.xz, a.xy));
    const slope = rim.mul(f.sign()).mul(0.17) as N;
    normal = relief(normal, plane(rest), plane(slope));
    const grain = hash3(rest.sub(face.mul(0.5))) as N;
    color = color.mul(open.mul(0.35).add(0.65)).mul(shade).mul(grain.sub(0.5).mul(near).mul(0.40).add(1)) as N;
  }
  if (look === "pixel") open = float(1);
  // Not fully dark even inside a sleeve: where a joint bends, a bit of the lining comes through the cloth, and black it would be a hole. Between two folds cloth hands its light on, and black they would be burns.
  return finishNodes(look, frame, { ...s, normal, color, rough, thin, metal: float(0), burns, ...(foe ? { blow: DUST } : {}), open: foe ? open : soft ? open.max(own.mul(wool.mul(0.06).sub(0.2)).add(0.38)) : open, clear: step(0.6, paint.a).mul(step(spot.z, pictures.eyeHeight.add(0.052))) });
}
