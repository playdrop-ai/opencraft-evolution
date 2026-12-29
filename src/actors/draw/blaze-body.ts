/**
 * What fire does to the body it burns on, in the Real look. The gas around it is a card of its own (`blaze-gas.ts`) that ends a hand's breadth before the skin: the
 * solid pass has no half-clear pixels, and thin gas over a dark shirt was a grid of bright dots. That last bit is drawn here, by the pixels of the body, where light can
 * simply be added. It is the same gas with the same folds and the same clock.
 *
 * And it lights the body. The lamp of a fire hangs inside of the chest, so it shines on nobody who wears it: every side looks away from it. Here each point is lit by
 * the folds that pass before it, from below more than from above, and hottest at the edges, behind which there is more of it. Cloth chars, and glows where that ends.
 */
import { burning } from "../../render/styles/real/flame";
import { Fn, If, abs, cameraViewMatrix, clamp, exp, float, int, length, mat3, max, mix, normalize, pow, smoothstep, vec2, vec3, type N } from "../../render/styles/real/tsl";
import { between, DENSE, folds, glowOf, heightOf, lensAt, lumps, SKIN } from "./blaze-gas";

/** Height over the feet at which the lamp of a fire hangs. The body reads from it where its own feet are. */
export const HEART = 1.1;
/** Light of the gas on what is right behind it, and of the gas past an edge. */
const LIT = 1.9, RIM = 1.9;

/**
 * Three colours for a point of the body: what is left of its own, the light that gas and embers add, and the light that falls on it and that its colour throws back.
 * `climb`: how far the folds have climbed, or 0 for whoever does not burn. `q`: the place, from the feet. `held`: the same on the body at rest, arms stretched out.
 * `kind`: how far it faces the eye, and how much of it is cloth.
 */
const onBody: N = Fn(([climb, q, eye, n, held, kind, lens]: [N, N, N, N, N, N, N]) => {
  const tint = vec3(1).toVar(), light = vec3(0).toVar(), warm = vec3(0).toVar();
  If(climb.greaterThan(0.5), () => {
    const arm = abs(held.x).toVar(), y = held.y.toVar(), face = smoothstep(1.46, 1.53, y).mul(smoothstep(0.2, 0.14, arm)).toVar(), chest = smoothstep(1.02, 1.2, y).mul(smoothstep(0.24, 0.17, arm)).mul(smoothstep(-0.04, 0.04, held.z)).toVar();
    // Legs, back and sleeves burn. The chest does here and there, hands hardly, and the face not at all.
    const fuel = face.mul(-0.97).add(1).mul(chest.mul(-0.7).add(1)).mul(smoothstep(0.72, 0.82, arm).mul(-0.6).add(1)).toVar();
    const at = (far: number): N => { const p = q.add(eye.mul(far)).toVar(); return folds(vec3(p.x, heightOf(p.y).sub(climb), p.z), lens).toVar(); }, a = at(0.01), b = at(SKIN / 2), c = at(SKIN);
    const there = (f: N): N => smoothstep(0.05, 0.6, fuel.sub(0.4).add(f.y.mul(0.36)).add(f.z.mul(lens.x).mul(0.22))).toVar(), m0 = there(a), m1 = there(b), m2 = there(c);
    // On cloth the gas lies in the lee of the folds, so there is more of it than on the same way through the open.
    const tau = between(a.x, b.x, lens.z).mul(m0.add(m1)).add(between(b.x, c.x, lens.z).mul(m1.add(m2))).mul(lens.w).mul(SKIN * 0.25 * DENSE * 1.7).toVar(), veil = exp(tau.negate()).oneMinus().toVar();
    light.assign(glowOf(clamp(pow(clamp(tau.div(2), 0, 1), float(0.6)).mul(0.75).add(0.1), 0, 1)).mul(veil));
    // How much fire passes here just now, and from where it looks at the point.
    const passing = smoothstep(-0.45, 0.65, b.y.mul(0.6).add(b.z.mul(0.5))).toVar(), below = n.y.mul(-0.38).add(0.62).toVar();
    warm.assign(vec3(1, 0.4, 0.1).mul(passing.mul(1.15).add(0.12)).mul(below).mul(LIT).mul(face.mul(-0.6).add(1)).mul(chest.mul(-0.25).add(1)));
    light.addAssign(vec3(1, 0.36, 0.05).mul(pow(max(kind.x.oneMinus(), 0), float(2.6))).mul(passing.mul(0.9).add(0.08)).mul(below).mul(RIM).mul(face.mul(-0.55).add(1)));
    // Burnt patches stand still on the cloth. Around each runs a thin line that still glows, and flares up under a flame.
    const burnt = lumps(held.mul(vec3(19, 17, 21)).add(lumps(held.mul(41)).mul(0.8))).add(fuel.sub(1).mul(0.6)).toVar(), char = smoothstep(0.1, 0.45, burnt).mul(kind.y).toVar(), off = burnt.sub(0.12).div(0.05).toVar(), line = float(1).div(off.mul(off).add(1)).toVar();
    light.addAssign(vec3(1, 0.2, 0.012).mul(line.mul(line)).mul(kind.y).mul(fuel).mul(passing.mul(0.9).add(0.25)).mul(0.9));
    // The gas hides as much as it shines, or by day the lit shirt behind it would wash it out. Bone only gets sooty.
    tint.assign(mix(vec3(1), vec3(0.32, 0.27, 0.25), char.mul(0.85)).mul(fuel.mul(kind.y.oneMinus()).mul(-0.12).add(1)).mul(veil.mul(-0.7).add(1)));
  });
  return mat3(tint, light, warm);
}).setLayout({ name: "bodyAblaze", type: "mat3", inputs: [{ name: "climb", type: "float" }, { name: "q", type: "vec3" }, { name: "eye", type: "vec3" }, { name: "n", type: "vec3" }, { name: "held", type: "vec3" }, { name: "kind", type: "vec2" }, { name: "lens", type: "vec4" }] });

/** From the axes of the eye to those of the world. */
const world = (v: N): N => { const row = (i: number): N => vec3(cameraViewMatrix.element(0).element(i), cameraViewMatrix.element(1).element(i), cameraViewMatrix.element(2).element(i)); return v.x.mul(row(0)).add(v.y.mul(row(1))).add(v.z.mul(row(2))); };

/** `from`, `lamp` and `normal` in the axes of the eye: this point, the lamp of its fire and the way it faces. `rows`: how many pixels high the picture is. */
export interface Alight { climb: N; from: N; lamp: N; normal: N; facing: N; held: N; cloth: N; rows?: N }
/** `tint` is what the colour of the body is multiplied by, `light` what it sends out, `warm` what falls on it. Without a fire: 1, 0 and 0. */
export function ablaze({ climb, from, lamp, normal, facing, held, cloth, rows }: Alight): { tint: N; light: N; warm: N } {
  const all = onBody(climb, world(from.sub(lamp)).add(vec3(0, HEART, 0)), world(normalize(from.negate())), world(normal), held, vec2(facing, cloth), lensAt(length(from), rows)).toVar();
  return { tint: all.element(int(0)), light: all.element(int(1)).mul(burning), warm: all.element(int(2)).mul(burning) };
}
