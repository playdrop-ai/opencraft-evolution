/** A cold skin, stretched and split as the melt moves below it. Uses the same noise tile as the water. */
import type { Texture } from "three/webgpu";
import { Loop, abs, clamp, dot, float, floor, fract, hash33, int, ivec3, max, min, mix, pow, select, sin, smoothstep, texture, vec2, vec3, type N } from "./tsl";

/** Distance between the closest and the next closest seed. Near a break in the crust it approaches zero. */
function fracture(q: N): N {
  const p = floor(q).toVar(), f = fract(q).toVar(), near = float(5).toVar(), next = float(5).toVar();
  Loop({ start: int(-1), end: int(2), name: "row" }, { start: int(-1), end: int(2), name: "col" }, ({ row, col }: { row: N; col: N }) => {
    const cell = vec2(float(col), float(row)), point = hash33(ivec3(p.add(cell), 43)).xy.mul(0.84).add(0.08);
    const delta = cell.add(point).sub(f), d = dot(delta, delta).toVar();
    next.assign(min(next, max(d, near))); near.assign(min(near, d));
  });
  return next.sqrt().sub(near.sqrt());
}

export function lava(noise: Texture, world: N, top: N, time: N): N {
  const field = (p: N) => texture(noise, p).level(0);
  const pool = world.xz.add(vec2(0.023, -0.036).mul(time));
  // Hotter, stretched rivulets on vertical faces. The same stream runs through every block in a fall.
  const fall = vec2(world.x.add(world.z).mul(1.36), world.y.mul(0.39).add(time.mul(0.26)));
  const uv = select(top, pool, fall).toVar(), spin = field(uv.mul(0.21).add(vec2(0.017, 0).mul(time))).toVar();
  const curl = uv.add(spin.ra.sub(0.5).mul(0.56)).toVar(), crust = field(curl.mul(0.39)).toVar();
  const grit = field(curl.mul(1.9)).toVar(), warp = crust.rb.sub(0.5).mul(0.21).add(grit.ra.sub(0.5).mul(0.058));
  const gap = fracture(curl.add(warp).mul(1.91)).toVar();
  const thin = smoothstep(0.29, 0.74, spin.g.mul(0.62).add(crust.a.mul(0.38))).toVar();
  const split = smoothstep(0.175, 0, gap).mul(smoothstep(0.32, 0.59, crust.r).mul(0.82).add(0.22)).toVar();
  const open = smoothstep(0.66, 0.16, gap).mul(thin).toVar();
  const seam = smoothstep(0.032, 0.002, abs(crust.r.sub(grit.a.mul(0.24).add(0.42)))).mul(thin);
  const heat = clamp(split.mul(0.86).add(open.mul(0.73)).add(seam.mul(0.49)).add(grit.b.sub(0.5).mul(0.13))
    .add(select(top, float(0), spin.r.mul(0.61).add(crust.r.mul(0.25)).add(0.07))), 0, 1).toVar();
  // Basalt loses its glow first at the centre. Fractures turn red, orange and finally yellow at the hottest tears.
  const cold = vec3(0.034, 0.023, 0.024).mul(grit.b.add(crust.b).mul(0.88).add(0.13));
  const dark = cold.add(vec3(0.31, 0.009, 0.001).mul(smoothstep(0.67, 0.08, gap)).mul(mix(float(0.34), float(1), thin)));
  const molten = vec3(1.94, 0.095, 0.003).mul(heat).add(vec3(3.46, 0.89, 0.022).mul(pow(heat, 2.45)));
  const flash = pow(heat, 7).mul(sin(time.mul(2.1).add(crust.a.mul(12))).mul(0.23).add(0.8));
  return mix(dark, molten, smoothstep(0.015, 0.34, heat)).add(vec3(3.2, 1.57, 0.25).mul(flash));
}
