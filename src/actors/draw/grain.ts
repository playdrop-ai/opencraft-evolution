/**
 * Fine matter for what is held right before the eye. Relief needs the slope of a noise, and a slope taken from pairs of points on the screen runs in steps of
 * two points, while one taken from two more samples costs three noises. This noise knows its slope: one sum gives both.
 */
import * as TSL from "three/tsl";
import type { N } from "../../render/types";

const { floor, Fn, dot, ivec3, mix, smoothstep, uint, uvec3, vec3, vec4 } = TSL as unknown as Record<string, N>;

/** Smooth noise about 0, nearly all of it within -1 to 1 (x), and how it rises along the three axes (yzw), for each step of 1. */
export const grain: N = Fn(([p]: [N]) => {
  const cell = floor(p).toVar() as N, f = p.sub(cell).toVar() as N, at = uvec3(ivec3(cell)).toVar() as N;
  const k = f.mul(f).mul(f).mul(f.mul(f.mul(6).sub(15)).add(10)).toVar() as N, up = f.mul(f).mul(f.oneMinus()).mul(f.oneMinus()).mul(30).toVar() as N;
  const corner = (x: number, y: number, z: number): N => {
    const c = at.add(uvec3(x, y, z)) as N, h = c.x.mul(uint(2654435761)).bitXor(c.y.mul(uint(2246822519))).bitXor(c.z.mul(uint(3266489917))).toVar() as N;
    h.assign(h.bitXor(h.shiftRight(uint(15))).mul(uint(739982445))); h.assign(h.bitXor(h.shiftRight(uint(12))).mul(uint(695872825))); h.assign(h.bitXor(h.shiftRight(uint(15))));
    const way = vec3(uvec3(h.bitAnd(uint(1023)), h.shiftRight(uint(10)).bitAnd(uint(1023)), h.shiftRight(uint(20)).bitAnd(uint(1023)))).div(511.5).sub(1) as N;
    return vec4(dot(way, f.sub(vec3(x, y, z))), way).toVar() as N;
  };
  /** Between two of them along one axis: what lies between rises by their difference as well. */
  const join = (a: N, b: N, axis: "x" | "y" | "z"): N => { const rise = b.x.sub(a.x).mul(up[axis]) as N; return mix(a, b, k[axis]).add(vec4(0, axis === "x" ? rise : 0, axis === "y" ? rise : 0, axis === "z" ? rise : 0)).toVar() as N; };
  const side = (z: number): N => join(join(corner(0, 0, z), corner(1, 0, z), "x"), join(corner(0, 1, z), corner(1, 1, z), "x"), "y");
  return join(side(0), side(1), "z").mul(1.6);
}).setLayout({ name: "actorGrain", type: "vec4", inputs: [{ name: "p", type: "vec3" }] });

/**
 * How much of a grain of `scale` cells for each metre can be drawn: all of it while a cell is wider than two points or so, nothing once it is hardly one. `dx` and `dy`:
 * how the place runs over the screen. Each direction counts by its own scale, so a scratch seen from its end stays and one seen across goes. Holds however the thing is turned.
 */
export const drawable = (dx: N, dy: N, scale: N): N => { const a = dx.mul(scale) as N, b = dy.mul(scale) as N; return smoothstep(0.42, 1.05, dot(a, a).add(dot(b, b)).sqrt()).oneMinus() as N; };

/** A narrow line where a noise goes through 0: 1 on it. `thin`: the higher the narrower. */
export const line = (n: N, thin: number): N => n.mul(n).mul(thin).add(1).reciprocal() as N;
/** How that line rises with the noise. */
export const lineRise = (n: N, on: N, thin: number): N => on.mul(on).mul(n).mul(-2 * thin) as N;
