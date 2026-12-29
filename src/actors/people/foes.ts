/**
 * The faces, skin, bone and rags of the two common dead in the Real look. Two things made them flat grey people: the eyes lay almost shut in
 * one dark patch as wide as the whole face, and skin, shirt and trousers were equally bright.
 *
 * Once for each model the head is pressed into another shape by a few soft lumps, each of which fades out to nothing: no triangle is added,
 * lost or torn. The eyes come open over the same ball. In the shader the place on the body at rest says what each point is made of. Nothing
 * glows. What can be seen at night is pale because it is pale, wet because it is wet, and stands beside something dark.
 */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import type { N } from "../../render/types";
import type { PersonModel } from "./model";

const { abs, cross, dFdx, dFdy, dot, float, fwidth, max, mix, mx_noise_float, positionView, smoothstep, step, uniform, vec2, vec3 } = TSL as unknown as Record<string, N>;
type V3 = readonly [number, number, number];
export type FoeKind = "zombie" | "skeleton";

/** A place that is moved, how far around it that is felt, and where to. */
interface Lump { at: V3; size: V3; move: V3 }
/** The middle of the zombie's left eyeball, as the bakery reckons with it (`rot` in `dress.mjs`), and its size. The other is its mirror image. */
const BALL = { x: 0.034, y: 1.62, z: 0.098, r: 0.012 } as const;
/** The same of the sockets of the skull, as they were carved: aside, up, ahead. */
const SOCKET: V3 = [0.03, 1.617, 0.048];

const both = (make: (s: 1 | -1) => Lump[]): Lump[] => [...make(-1), ...make(1)];
/**
 * Lids apart, one eye wider than the other. Brow low and heavy toward the nose. Cheekbones out, cheeks and temples fallen in. The file has of an
 * eye only what shows between its lids. That moves along with them, so the gap grows and nothing opens behind it.
 */
export const gaunt: readonly Lump[] = both((s) => {
  const wide = s < 0 ? 1.12 : 0.9, by = (x: number, y: number, z: number): V3 => [s * BALL.x + x, BALL.y + y, BALL.z + z];
  return [
    { at: by(0, 0.0055, 0.011), size: [0.0165, 0.0095, 0.018], move: [0, 0.0027 * wide, -0.0008 * wide] }, { at: by(0, -0.006, 0.011), size: [0.015, 0.009, 0.018], move: [0, -0.0016 * wide, -0.0004] },
    { at: [s * 0.017, BALL.y + 0.0225, BALL.z + 0.018], size: [0.018, 0.0135, 0.026], move: [0, -0.003, 0.0028] }, { at: by(s * 0.014, -0.027, 0.008), size: [0.019, 0.0145, 0.028], move: [s * 0.0012, 0, 0.0026] },
    { at: by(s * 0.012, -0.06, -0.006), size: [0.023, 0.03, 0.036], move: [-s * 0.0052, 0, -0.0042] }, { at: by(s * 0.036, 0.03, -0.03), size: [0.024, 0.03, 0.036], move: [-s * 0.0045, 0, 0] },
  ];
});
/** The ridge over each socket comes down toward the nose, and the socket reaches lower: a skull has no lids to frown with. */
const frown: Lump[] = both((s) => [
  { at: [s * 0.018, 1.64, 0.078], size: [0.018, 0.0135, 0.026], move: [0, -0.0036, 0.0026] }, { at: [s * 0.05, 1.632, 0.06], size: [0.016, 0.015, 0.024], move: [s * 0.0012, 0.0018, 0] }, { at: [s * 0.034, 1.598, 0.074], size: [0.017, 0.011, 0.022], move: [0, -0.0018, 0] },
]);

/** Moves `p` and turns `n` along with the surface, both in place. Returns how much room is left between neighbours: 1 untouched, 0 would be a fold. */
export function press(lumps: readonly Lump[], p: [number, number, number], n: [number, number, number]): number {
  let hit = false; const j = [1, 0, 0, 0, 1, 0, 0, 0, 1], d = [0, 0, 0];
  for (const l of lumps) {
    const u = (p[0] - l.at[0]) / l.size[0], v = (p[1] - l.at[1]) / l.size[1], w = (p[2] - l.at[2]) / l.size[2], q = u * u + v * v + w * w; if (q >= 1) continue;
    hit = true; const k = 1 - q, f = k * k * k, g = -6 * k * k, slope = [g * u / l.size[0], g * v / l.size[1], g * w / l.size[2]];
    for (let r = 0; r < 3; r++) { d[r] += l.move[r] * f; for (let c = 0; c < 3; c++) j[r * 3 + c] += l.move[r] * slope[c]; }
  }
  if (!hit) return 1;
  // A normal follows the turned plane: the cofactors of how the place moves.
  const [a, b, c, e, f, g, h, i, k] = j, [x, y, z] = n, cx = f * k - g * i, cy = g * h - e * k, cz = e * i - f * h;
  const nx = cx * x + cy * y + cz * z, ny = (c * i - b * k) * x + (a * k - c * h) * y + (b * h - a * i) * z, nz = (b * g - c * f) * x + (c * e - a * g) * y + (a * f - b * e) * z, long = Math.hypot(nx, ny, nz) || 1;
  n[0] = nx / long; n[1] = ny / long; n[2] = nz / long; p[0] += d[0]; p[1] += d[1]; p[2] += d[2];
  return a * cx + b * cy + c * cz;
}

export interface Shape { attributes: Record<string, THREE.BufferAttribute>; /** The least room left between neighbours, see `press`. */ room: number }
const shapes = new WeakMap<PersonModel, Shape>();
/** The body with its new head, made once. Only places and normals are copies: the triangles, pictures and bones are those of the file. */
export function shapeOf(model: PersonModel, kind: FoeKind): Shape {
  const old = shapes.get(model); if (old) return old;
  const from = model.mesh.attributes, p = from.position, n = from.normal, count = p.count, place = new Float32Array(count * 3), normal = new Int8Array(count * 4), lumps = kind === "skeleton" ? frown : gaunt;
  const tips = kind === "zombie" ? nailsOf(model) : null, a: [number, number, number] = [0, 0, 0], b: [number, number, number] = [0, 0, 0]; let room = 1;
  for (let i = 0; i < count; i++) {
    a[0] = p.getX(i); a[1] = p.getY(i); a[2] = p.getZ(i); b[0] = n.getX(i); b[1] = n.getY(i); b[2] = n.getZ(i);
    if (a[1] > 1.5) room = Math.min(room, press(lumps, a, b));
    const o = i * 3, q = i * 4; place[o] = a[0]; place[o + 1] = a[1]; place[o + 2] = a[2]; normal[q] = Math.round(b[0] * 127); normal[q + 1] = Math.round(b[1] * 127); normal[q + 2] = Math.round(b[2] * 127); normal[q + 3] = tips?.[i] ?? 0;
  }
  const shape = { attributes: { ...from, position: new THREE.BufferAttribute(place, 3), normal: new THREE.BufferAttribute(normal, 4, true) }, room };
  shapes.set(model, shape); return shape;
}
/** The nails, for the byte of each normal that the file leaves empty: the last centimetre of each finger, on the side that looks up while the palms look down. */
function nailsOf(model: PersonModel): Uint8Array {
  const { position: p, normal: n, bones, pull } = model.mesh.attributes, out = new Uint8Array(p.count), ends = new Map(model.bones.flatMap((b, i): [number, { at: V3; far: number }][] => (b.finger?.link === 2 ? [[i, { at: b.at, far: 0 }]] : []))), mine: [number, { at: V3; far: number }, number][] = [];
  for (let i = 0; i < p.count; i++) {
    let best = 0, k = 0; for (let c = 0; c < 4; c++) { const w = pull.getComponent(i, c); if (w > best) { best = w; k = c; } }
    const end = ends.get(Math.round(bones.getComponent(i, k) * 255)); if (!end) continue;
    const far = Math.hypot(p.getX(i) - end.at[0], p.getY(i) - end.at[1], p.getZ(i) - end.at[2]); end.far = Math.max(end.far, far); mine.push([i, end, far]);
  }
  const soft = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (const [i, end, far] of mine) out[i] = Math.round(127 * soft(0.0135, 0.0095, end.far - far) * soft(0.25, 0.55, n.getY(i)));
  return out;
}

/** What a blow does to the colour of one of the dead: a short warm flicker, as of dust knocked out of old cloth. Red all over, a grey man looks skinned. */
export const DUST = { tint: [0.8, 0.63, 0.46], share: 0.34 } as const;

/** What the shader of one of the two knows about the body it is on. */
export class FoeLook {
  /** 0 while another body stands in for it: that one has its eyes and hems elsewhere. */
  readonly on: N = uniform(0);
  constructor(readonly kind: FoeKind) {}
  /** The places and normals to draw this model with, or null when it is to be drawn as it is. */
  wear(model: PersonModel): Shape["attributes"] | null {
    const fits = model.level === 5; this.on.value = fits ? 1 : 0; return fits ? shapeOf(model, this.kind).attributes : null;
  }

  /**
   * Colour, dullness and openness of a point before threads and lines are laid on it, and what they may not touch afterwards. `at`: place at rest.
   * `mark`: how much of a nail it is. The dullness that comes back says plainly what is cloth: moss and dry bone are as dull and were woven too.
   */
  matter(at: N, mark: N, dull: N, color: N, open: N): { dull: N; color: N; open: N; after: (c: { normal: N; rough: N }, flat: N) => { normal: N; rough: N } } {
    const { on } = this, wide = fwidth(at).length().toVar() as N, m = this.kind === "zombie" ? this.dead(at, wide, mark, dull, color, open) : this.bone(at, wide, dull, color, open);
    return {
      dull: mix(dull, mix(dull.min(0.68), float(0.92), m.woven), on).toVar() as N, color: mix(color, m.color, on).toVar() as N, open: mix(open.max(0.38), m.open, on).toVar() as N,
      // What one sees of an eye looks at one, whichever way round its corners were written.
      after: (c, flat) => ({ normal: mix(m.high ? bumped(c.normal, m.high.mul(on)) : c.normal, flat.mul(step(0, flat.dot(positionView)).mul(-2).add(1)), m.smooth.mul(on)).normalize(), rough: mix(c.rough, mix(m.rough, c.rough, m.woven), on) }),
    };
  }

  private dead(at: N, wide: N, mark: N, dull: N, color: N, open: N): Made {
    // The bakery made nothing on this body as smooth as its eyes. Only the mouth comes near, and that is further down.
    const arm = abs(at.x) as N, y = at.y as N, s = step(0, at.x).mul(2).sub(1) as N, off = at.sub(vec3(s.mul(BALL.x), BALL.y, BALL.z)).toVar() as N;
    const eye = smoothstep(0.3, 0.42, dull).oneMinus().mul(step(off.xy.length(), 0.024)).toVar() as N, nail = mark.clamp(0, 1).mul(eye.oneMinus()) as N;
    // Cloth is dull and never as green as skin. The moss on skin is duller still but greener, and so is everything between the two.
    const woven = smoothstep(0.84, 0.88, dull).mul(smoothstep(0.85, 0.89, color.r.div(color.g.max(1e-4)))).mul(eye.oneMinus()).toVar() as N;
    // Blotches as wide as a hand, spots like a coin, pores. Each is gone before it is finer than a point of the screen: far off the skin has the mean of them all and does not crawl.
    const blot = mx_noise_float(at.mul(13)).toVar() as N, mottle = mx_noise_float(at.mul(47).add(3.1)).mul(smoothstep(0.009, 0.026, wide).oneMinus()).toVar() as N, pore = mx_noise_float(at.mul(210).add(6.7)).mul(smoothstep(0.0016, 0.0048, wide).oneMinus()).toVar() as N;

    // The picture darkens everything within a hand's breadth of the eyes, and the whole hand. That is taken out again and laid only into the sockets and on the finger ends.
    const ring = vec3(arm.sub(0.034), y.sub(1.62), at.z.sub(0.11)).mul(vec3(1, 1.1, 0.7)).length() as N, feet = smoothstep(0.02, 0.16, y).oneMinus() as N, ends = (from: number, to: number): N => smoothstep(from, to, arm).add(feet).mul(0.7).min(1) as N;
    const was = max(smoothstep(0.02, 0.075, ring).oneMinus(), ends(0.7, 0.86)) as N, now = max(smoothstep(0.012, 0.034, ring).oneMinus(), ends(0.785, 0.875)) as N, gain = now.mul(-0.66).add(1).div(was.mul(-0.66).add(1)) as N;
    const cheek = smoothstep(0.35, 1, off.sub(vec3(s.mul(0.013), -0.058, 0.004)).div(vec3(0.021, 0.029, 0.05)).length()).oneMinus() as N, high = smoothstep(0.55, 0.95, open) as N;
    const bare = color.mul(gain).mul(1.24).mul(blot.mul(0.18).add(mottle.mul(0.24)).add(pore.mul(0.16)).add(1)) as N, grey = bare.dot(vec3(0.3, 0.55, 0.15)) as N;
    // Metal has one colour and dark hollows without any. So this has three that run into each other, waxy yellow, sallow green and the dull mauve of old bruises, and earth where it is deep.
    const bruise = smoothstep(0.1, 0.46, mottle.mul(0.75).sub(blot.mul(0.6))) as N, hue = mix(mix(vec3(1.1, 1, 0.78), vec3(0.9, 1.03, 0.84), smoothstep(-0.25, 0.3, blot)), vec3(0.86, 0.8, 0.86), bruise.mul(0.8)) as N, soil = smoothstep(0.4, 0.85, open).oneMinus() as N;
    // Waxy where a bone lies under it, dull where it has fallen in. Veins are as grey as the rest.
    const vein = smoothstep(0, 0.06, abs(mx_noise_float(at.mul(34).add(8.3)))).oneMinus().mul(smoothstep(-0.05, 0.3, blot)).mul(smoothstep(0.002, 0.005, wide).oneMinus()) as N;
    const skin = mix(bare, vec3(grey).mul(vec3(1.02, 1.05, 0.83)), 0.12).mul(hue).mul(mix(vec3(1), vec3(0.74, 0.58, 0.42), soil.mul(0.6))).mul(high.mul(0.24).add(0.86)).mul(cheek.mul(-0.36).add(1)).mul(mix(vec3(1), vec3(0.6, 0.7, 0.69), vein.mul(0.6))) as N;

    // Linen that was pale once: brown with age, bleached on the shoulders, soaked dark from the hems up. Beside it the skin is the paler of the two.
    const shirt = smoothstep(0.9, 0.97, y) as N, hem = max(smoothstep(0.96, 1.12, y).oneMinus().mul(shirt), max(smoothstep(0.42, 0.62, arm), smoothstep(0.18, 0.56, y).oneMinus())) as N, run = mx_noise_float(at.mul(vec3(26, 4.5, 26)).add(1.7)) as N;
    const rags = color.mul(mix(vec3(0.76, 0.72, 0.66), vec3(0.62, 0.54, 0.45), shirt)).mul(smoothstep(1.3, 1.46, y).mul(high).mul(0.6).add(1)).mul(hem.mul(-0.45).add(1)).mul(run.mul(0.24).add(1)) as N;

    // A clouded eye: a pale ball, a paler iris with a dark edge, a pupil like the prick of a pin. The two do not look quite the same way. Its edges are as soft as a point of the screen is wide.
    const d = off.div(BALL.r) as N, k = d.xy.sub(vec2(s.mul(0.05), -0.02)).length() as N, blur = wide.div(BALL.r).mul(0.5).add(0.025).min(0.3) as N;
    const disc = smoothstep(blur.negate(), blur, k.sub(0.48)).oneMinus() as N, edge = smoothstep(0.3, 0.47, k) as N, pupil = smoothstep(blur.negate(), blur, k.sub(0.16)).oneMinus() as N;
    const ball = mix(vec3(0.6, 0.57, 0.45).mul(smoothstep(0.3, 0.95, abs(d.x)).mul(-0.4).add(1)), mix(vec3(0.5, 0.57, 0.5), vec3(0.09, 0.105, 0.08), edge.mul(0.85)), disc) as N;
    // Its lids shade it from above. How open it is was reckoned while it was still shut.
    const seen = open.mul(0.2).add(0.68).mul(smoothstep(0.1, 0.6, d.y).mul(-0.45).add(1)) as N, wet = wide.div(BALL.r) as N;
    return {
      woven, smooth: eye, color: mix(mix(mix(skin, rags, woven), vec3(0.085, 0.07, 0.045), nail.mul(0.85).mul(woven.oneMinus())), mix(ball, vec3(0.012), pupil), eye), open: mix(max(open, 0.3), seen, eye),
      // A curve that turns within one point of the screen throws its light wider: without that a wet eye far away would sparkle.
      // Dry skin has no streak of light on it: that was the pewter. Pores and spots break up what is left. Heights in metres, for skin alone.
      high: pore.mul(0.0002).add(mottle.mul(0.0011)).mul(woven.oneMinus()).mul(nail.oneMinus()),
      rough: mix(mix(dull.mul(0.28).add(0.515).sub(high.mul(0.03)).add(pore.mul(0.05)).add(bruise.mul(0.03)), float(0.36), nail), wet.mul(wet).mul(0.25).add(0.0008).pow(0.25).min(0.5), eye),
    };
  }

  private bone(at: N, wide: N, dull: N, color: N, open: N): Made {
    const arm = abs(at.x) as N, hole = smoothstep(0.019, 0.0268, vec3(arm.sub(SOCKET[0]), at.y.sub(SOCKET[1]), at.z.sub(SOCKET[2])).mul(vec3(1, 1.05, 0.62)).length()).oneMinus() as N, nose = smoothstep(0.011, 0.018, vec3(at.x.mul(1.4), at.y.sub(1.588).mul(0.8), at.z.sub(0.066).mul(0.8)).length()).oneMinus() as N, dark = max(hole, nose.mul(0.9)).toVar() as N;
    // Earth stays in the hollows, what sticks out is rubbed pale and dry. Fine cracks run along each bone: down the body, and out along the arms.
    const deep = smoothstep(0.3, 0.86, open).oneMinus() as N, along = smoothstep(0.19, 0.24, arm) as N, grain = mix(vec3(64, 13, 64), vec3(13, 64, 64), along) as N, tooth = smoothstep(0.42, 0.54, dull).oneMinus() as N;
    const crack = smoothstep(0, 0.05, abs(mx_noise_float(at.mul(grain).add(5.9)))).oneMinus().mul(smoothstep(0.0015, 0.004, wide).oneMinus()).mul(tooth.oneMinus()) as N, blot = mx_noise_float(at.mul(17).add(2.2)) as N;
    const old = color.mul(1.1).mul(mix(vec3(1), vec3(0.46, 0.35, 0.23), deep.mul(0.8))).mul(blot.mul(0.14).add(1)).mul(mix(vec3(1), vec3(0.5, 0.41, 0.31), crack.mul(0.6))) as N;
    return { woven: float(0), smooth: float(0), color: old.mul(dark.mul(-0.93).add(1)), open: max(open, 0.24).mul(dark.mul(-0.86).add(1)), rough: mix(mix(dull.mul(0.55).add(0.17).add(blot.mul(0.05)), float(0.34), tooth), float(0.95), dark) };
  }
}
/** `woven`: how much of it is cloth. `smooth`: where the relief of the picture is left out. `high`: how far it stands out, in metres. */
interface Made { woven: N; smooth: N; color: N; open: N; rough: N; high?: N }
/** Leans a normal by how a height runs over the screen. Where the screen says nothing it stays as it is. */
function bumped(n: N, high: N): N {
  const h = high.toVar() as N, x = dFdx(positionView) as N, y = dFdy(positionView) as N, a = cross(y, n) as N, b = cross(n, x) as N, size = dot(x, a) as N;
  return n.mul(size.abs().max(1e-12)).sub(a.mul(dFdx(h)).add(b.mul(dFdy(h))).mul(size.sign())).normalize() as N;
}
