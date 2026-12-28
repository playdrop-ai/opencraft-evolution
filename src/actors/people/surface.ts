/**
 * Shader graph of the painted bodies: four bones for each corner out of the pose texture, then paint, relief and roughness out of
 * the two pictures of the body. What comes out is what every other actor hands to the styles, so people stand in the same light.
 */
import * as THREE from "three/webgpu";
import { hash3 } from "../../render/core/tsl";
import * as TSL from "three/tsl";
import type { StyleId } from "../../contract";
import type { FrameNodes, N } from "../../render/types";
import { HEADER, WIDTH, type PosePalette } from "../draw/palette";
import { EYE_FROM, EYE_FULL, type ActorNodes } from "../draw/nodes";

const {
  attribute, cameraViewMatrix, cos, cross, dFdx, dFdy, dot, float, floor, fract, Fn, fwidth, int, ivec2, max, mix, mx_noise_float, normalGeometry, normalLocal, positionGeometry, positionPrevious, positionView, sin, smoothstep, step,
  texture, textureLoad, transformDirection, varying, vec2, vec3, vec4,
} = TSL as unknown as Record<string, N>;

/** How much a body is helped to stand out against the land: edge by day, edge and all over by night, light of a torch in a hand. */
const SHOW: Record<StyleId, { day: number; rim: number; fill: number; lamp: number }> = {
  pixel: { day: 0, rim: 0.12, fill: 0.02, lamp: 1 }, voxel: { day: 0.1, rim: 0.2, fill: 0.04, lamp: 0.9 }, toon: { day: 0.12, rim: 0.24, fill: 0.03, lamp: 1 }, real: { day: 0, rim: 0.05, fill: 0.006, lamp: 0.6 },
};

/** Share of its red, green and blue that one's own arm keeps in Voxel. */
const OWN_SHADE = [0.46, 0.52, 0.56] as const;

/** The helmet covers the brow and comes down lower behind the ears. */
export interface SkinPictures { paint: N; surface: N; eyeHeight: N }
/** Stand-ins until the body has arrived, so that the pipelines are there before the pictures are. */
export function blankPictures(look: StyleId): SkinPictures {
  const make = (rgba: [number, number, number, number], color: boolean) => { const t = new THREE.DataTexture(new Uint8Array(rgba), 1, 1); if (color) t.colorSpace = THREE.SRGBColorSpace; if (look !== "pixel" && look !== "voxel") { t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; } t.needsUpdate = true; return t; };
  return { eyeHeight: TSL.uniform(1.62), paint: texture(make([128, 128, 128, 255], true)), surface: texture(make([128, 128, 200, 255], false)) };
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
export function finishNodes(look: StyleId, frame: Partial<Pick<FrameNodes, "daylight">>, s: { read: (i: N) => N; base: N; position: N; before: N; normal: N; color: N; rough: N; metal: N; open: N; clear?: N; shine?: N }): ActorNodes {
  const { read, base } = s, show = SHOW[look], real = look === "real", dark = float(1).sub(frame.daylight ?? 1).clamp(0, 1) as N;
  const head = varying(vec4(read(base).y, read(base.add(3)).y, float(0), float(0)), "vPersonState") as N, place = varying(read(base.add(1)), "vActorLight") as N, others = head.y as N;
  const lampAt = varying(Fn(() => { const l = read(base.add(4)); return vec4(cameraViewMatrix.mul(vec4(l.xyz, 1)).xyz, l.w); })(), "vActorLamp") as N;
  const eye = positionView.negate().normalize() as N, facing = dot(s.normal, eye).clamp(0, 1) as N, up = transformDirection(cameraViewMatrix, vec3(0, 1, 0)) as N;
  const edge = (look === "pixel" ? step(facing, 0.35) : look === "toon" ? smoothstep(0.42, 0.36, facing) : facing.oneMinus().pow(3)) as N, rim = edge.mul(dot(s.normal, up).mul(0.4).add(0.6)).mul(others) as N;
  let color = s.color.mul(rim.mul(show.day).mul(dark.oneMinus()).add(1)) as N;
  // One's own arm lies in full sun right before the eye. In Voxel, which paints sunlight broad and bright, brown skin turned orange there and was not the skin of the figure in the pack.
  if (look === "voxel") color = color.mul(mix(vec3(...OWN_SHADE), vec3(1), others)) as N;
  const to = lampAt.xyz.sub(positionView) as N, far = to.length().max(0.05) as N, lamp = dot(s.normal, to.div(far)).mul(0.6).add(0.4).max(0).mul(lampAt.w).mul(smoothstep(7, 1, far)).div(far.mul(far).mul(0.9).add(1)) as N;
  const added = vec3(1, 0.7, 0.4).mul(lamp.mul(show.lamp)).add(vec3(0.5, 0.62, 0.95).mul(rim.mul(show.rim).add(show.fill)).mul(dark)) as N;
  const flash = head.x.mul(mix(float(0.3), float(1), others)) as N;
  color = mix(color, vec3(1, 0.2, 0.14), flash.mul(0.55)) as N;
  const shine = (s.shine ?? float(0)) as N;
  return {
    look, pass: "solid", position: s.position, was: real ? varying(s.before, "vActorWas") : undefined, normal: s.normal, color, rough: s.rough, metal: s.metal, sheen: float(0),
    glow: color.mul(shine).add(vec3(0.4, 0.05, 0.03).mul(flash).mul(others).mul(0.4)), open: s.open, light: real ? place : vec4(place.x, max(place.yzw, added).add(shine).min(1)), shed: real ? color.mul(added.add(shine.mul(1.1))) : vec3(0),
    opacity: float(1), shine, substance: int(1),
    clear: (s.clear ? s.clear : float(1)).mul(mix(float(1), smoothstep(EYE_FROM, EYE_FULL, positionView.length()), others)),
  };
}

/**
 * What the pictures of a body are too coarse to hold: the weave of its cloth, threads of two and a half millimetres, each dyed a
 * little otherwise, folds, wear, and the fine lines of skin. A sleeve right before the eye would be a hose of plastic without it.
 * Cloth is told from skin by how dull it is. Every slope is worked out where it is asked for: taken from pairs of points on the
 * screen it would run in steps of two points.
 */
function cloth(dull: N, normal: N, color: N): { normal: N; color: N; rough: N } {
  // One value for both: WebGPU hands sixteen from corner to pixel, and light and fog need the rest.
  const held = varying(vec4(positionGeometry, normalGeometry.z), "vPersonRest") as N, at = held.xyz as N, is = smoothstep(0.7, 0.8, dull) as N, wide = fwidth(at).length().toVar() as N;
  const ax = dFdx(at).toVar() as N, ay = dFdy(at).toVar() as N, arm = smoothstep(0.19, 0.24, at.x.abs()) as N;
  // Threads over and under each other in a twill. Some run along the limb, the others round it, seen from the front or from the side. The rest pose stretches the arms out.
  const K = (Math.PI * 2) / 0.0026, front = step(0.5, held.w.mul(held.w)) as N, limb = mix(vec3(0, 1, 0), vec3(1, 0, 0), arm) as N, round = mix(vec3(0, 0, 1), mix(vec3(1, 0, 0), vec3(0, 1, 0), arm), front) as N;
  const p = dot(at, limb).mul(K).toVar() as N, q = dot(at, round).mul(K).toVar() as N, near = smoothstep(0.0021, 0.001, wide).mul(is).toVar() as N;
  const stitch = sin(p.add(q)).mul(0.65).add(sin(p).mul(cos(q)).mul(0.35)).toVar() as N, both = cos(p.add(q)).mul(0.65) as N, weave = limb.mul(both.add(cos(p).mul(cos(q)).mul(0.35))).add(round.mul(both.sub(sin(p).mul(sin(q)).mul(0.35)))).mul(K * 0.00011).mul(near) as N;
  const dyed = (n: N, by: number): N => fract(sin(floor(n.div(Math.PI * 2)).mul(by)).mul(4375.85)) as N, thread = dyed(p, 12.99).add(dyed(q, 7.23)).sub(1).toVar() as N;
  // Folds that a joint has pressed in, slanting round the arm, and small creases across them. On skin: the net of fine lines.
  const pressed = (o: N, k: number, lean: number): N => mx_noise_float(o.mul(mix(vec3(0.3, 1, 0.3), vec3(1, 0.3, 0.3), arm)).mul(k).add(vec3(o.y, o.x, o.y).mul(k * lean))) as N;
  const ridge = (n: N, thin: number): N => n.mul(n).mul(thin).add(1).reciprocal() as N, folds = (o: N): N => ridge(pressed(o, 17, 0.45), 9).sub(0.55).add(ridge(pressed(o, 39, -0.6), 7).sub(0.6).mul(0.28)) as N;
  const close = smoothstep(0.0016, 0.0007, wide) as N, high = (o: N): N => mix(ridge(mx_noise_float(o.mul(620)), 14).mul(-0.00016).mul(close), folds(o).mul(0.0026), is) as N;
  const E = 0.0011, fold = folds(at).toVar() as N, here = high(at).toVar() as N, lx = ax.length().max(1e-7).toVar() as N, ly = ay.length().max(1e-7).toVar() as N;
  const hx = high(at.add(ax.div(lx).mul(E))).sub(here).div(E).mul(lx).add(dot(weave, ax)) as N, hy = high(at.add(ay.div(ly).mul(E))).sub(here).div(E).mul(ly).add(dot(weave, ay)) as N;
  const px = dFdx(positionView) as N, py = dFdy(positionView) as N, a = cross(py, normal) as N, b = cross(normal, px) as N, size = dot(px, a) as N;
  // Heights are those of the body as it stands, the picture may show it smaller: the ratio of the two takes that out.
  const scale = px.length().div(lx) as N, lean = a.mul(hx).add(b.mul(hy)).mul(size.sign()).mul(scale) as N, bent = normal.mul(size.abs().max(1e-12)).sub(lean).normalize() as N;
  const facing = normal.dot(positionView.negate().normalize()).clamp(0, 1) as N, fuzz = mx_noise_float(at.mul(900)) as N, worn = mx_noise_float(at.mul(vec3(17, 15, 17)).add(4.7)) as N;
  // Dye is weaker where cloth is rubbed and dirt sits where it is handled: the last hand's breadth of a sleeve. A nap of loose hairs catches the light at the edge.
  const dirt = smoothstep(0.52, 0.72, at.x.abs()).mul(worn.mul(0.5).add(0.6)).mul(0.4).add(smoothstep(0.1, 0.5, worn).mul(0.2)) as N, grey = dot(color, vec3(0.3, 0.55, 0.15)) as N, nap = facing.oneMinus().pow(3).mul(0.55) as N;
  const faded = mix(color, vec3(grey).mul(vec3(1.12, 1, 0.86)), 0.42).mul(0.92) as N, tone = stitch.mul(0.2).add(thread.mul(0.2)).add(fuzz.mul(0.08)).mul(near).add(fold.mul(0.14)).add(1).add(nap) as N;
  const skin = color.mul(fuzz.mul(0.07).mul(close).add(worn.mul(0.08)).add(1)) as N;
  return { normal: bent, color: mix(skin, mix(faded, faded.mul(vec3(0.5, 0.46, 0.42)), dirt).mul(tone), is), rough: mix(dull.sub(0.06).add(fuzz.mul(0.09).mul(close)).clamp(0.3, 1), float(0.97), is) };
}

export function skinNodes(look: StyleId, palette: PosePalette, frame: Partial<Pick<FrameNodes, "daylight">>, pictures: SkinPictures): ActorNodes {
  const s = skinned(palette), hat = step(0.5, floor(s.read(s.base).z.add(0.5)).mod(5)) as N, spot = varying(vec3(attribute("uv", "vec2"), positionGeometry.y.add(smoothstep(0.05, -0.01, positionGeometry.z).mul(0.122)).mul(hat)), "vPersonUv") as N, uv = spot.xy as N, tone = varying(attribute("color", "vec4"), "vPersonTone") as N, soft = look === "toon" || look === "real";
  const paint = pictures.paint.sample(uv) as N, matter = pictures.surface.sample(uv) as N;
  // Colours are stored as their roots: eight bits then do for dark cloth as well.
  let color = paint.rgb.mul(tone.rgb.mul(tone.rgb)) as N, open = tone.a.mul(tone.a) as N;
  let normal = varying(transformDirection(cameraViewMatrix, normalLocal), "vActorNormal").normalize() as N;
  // Hair and the inside of a hood are seen from behind too. Leaning such normals to the eye keeps them lit.
  const eye = positionView.negate().normalize() as N;
  const flat = normal;
  if (soft) { normal = relief(normal, uv, vec2(matter.x.mul(2).sub(1), matter.y.mul(2).sub(1).negate())); }
  let rough = (soft ? matter.z : float(0.85)) as N;
  if (look === "real") { const c = cloth(matter.z, normal, color); normal = c.normal; color = c.color; rough = c.rough; }
  normal = normal.add(eye.mul(max(dot(flat, eye).negate().add(0.05), 0).mul(1.6))).normalize();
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
  // Not fully dark even inside a sleeve: where a joint bends, a bit of the lining comes through the cloth, and black it would be a hole.
  return finishNodes(look, frame, { ...s, normal, color, rough, metal: float(0), open: soft ? open.max(0.38) : open, clear: step(0.6, paint.a).mul(step(spot.z, pictures.eyeHeight.add(0.052))) });
}
