/**
 * Shapes cut out of the plain boxes of a model. The ray of the eye goes on from the side of a box until it meets the true surface inside of it, and where it meets
 * none the box has a hole. All of it lies within the box, so the block keeps its place, its outline in the grid and what one can bump into.
 */
import { Break, Fn, If, Loop, abs, dot, float, int, length, max, min, normalize, select, vec2, vec3, vec4, type N } from "../tsl";

/** Answer of a tracer whose ray met nothing. */
export const MISSED = 90;
/** How far outside of a square with round corners a place lies, below 0 within. `half`: half its side, `round`: radius of a corner. */
export const square = (p: N, half: N | number, round: N | number): N => { const q = abs(p).sub(float(half as N).sub(round)).toVar(); return length(max(q, vec2(0))).add(min(max(q.x, q.y), 0)).sub(round); };
/** The same for an upright slab that is `flat(p.xz)` across: from `low` to `high`, with its edges rounded by `soft`. */
export const slab = (across: N, y: N, low: number, high: number, soft: number): N => { const q = vec2(across.add(soft), abs(y.sub((low + high) / 2)).sub((high - low) / 2 - soft)).toVar(); return length(max(q, vec2(0))).add(min(max(q.x, q.y), 0)).sub(soft); };

/**
 * Makes a function for shaders that follows a ray to a shape. `field`: how far a place is from the surface at least, in the unit of the place, with four numbers `s`
 * that tell one thing from the next. The function takes place, unit way and `s` and returns the way out of the surface in xyz and in w how far off it is, or 99.
 * It is a function of its own on the graphics card: its variables do not count toward those of the material, and it is written there once.
 */
export function tracer(name: string, field: (p: N, s: N) => N, steps: number, share = 0.94): N {
  const far: N = Fn(([p, s]: [N, N]) => field(p, s)).setLayout({ name: `${name}Far`, type: "float", inputs: [{ name: "p", type: "vec3" }, { name: "s", type: "vec4" }] });
  return Fn(([p, dir, s]: [N, N, N]) => {
    const t = float(0).toVar(), off = float(0).toVar();
    Loop({ start: int(0), end: int(steps), name: "c" }, () => { off.assign(far(p.add(dir.mul(t)), s)); If(off.lessThan(0.012).or(t.greaterThan(26)), () => { Break(); }); t.addAssign(off.mul(share)); });
    const at = p.add(dir.mul(t)).toVar(), way = vec3(0).toVar();
    for (const k of [[1, -1, -1], [-1, -1, 1], [-1, 1, -1], [1, 1, 1]]) way.addAssign(vec3(...k).mul(far(at.add(vec3(...k).mul(0.035)), s)));
    return vec4(normalize(way.add(vec3(0, 1e-5, 0))), select(off.lessThan(0.08), t, float(99)));
  }).setLayout({ name, type: "vec4", inputs: [{ name: "p", type: "vec3" }, { name: "dir", type: "vec3" }, { name: "s", type: "vec4" }] });
}

/**
 * The cell a side belongs to is found by stepping half a block back from it (`ownerCell`). Sides within a block that look at its middle are too near to the far wall for
 * that and come out one block off. Their place then lies outside of 0 to 1 along the way they face, and is put right here. The least that such a side is off by is two
 * sixteenths. Half of that is asked for: far from the middle of the world a side at the very edge of its block is a few thousandths off as well, and is right all the same.
 */
export function housed(part: N, face: N, own: N): { part: N; own: N } {
  const off = dot(part, max(face, vec3(0))).greaterThan(1.06).or(dot(part, min(face, vec3(0))).greaterThan(0.06)), by = face.mul(select(off, float(1), float(0))).toVar();
  return { part: part.sub(by).toVar(), own: own.add(by).toVar() };
}
