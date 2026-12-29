/**
 * Steps on the round net of the far land. The near land is made of blocks and so are the ridges behind the net, and a smooth slope between the two showed as
 * a band of its own. The net keeps its few triangles: a pixel follows its ray over the columns of blocks that stand around the plane of its triangle, and
 * says whether it ends on top of one or at a side. Where blocks are too small to be seen, or the ray too flat to follow, all that is left is what
 * they come to together: how much of the picture their sides take, and which way tops and sides look in the mean.
 */
import { Break, If, Loop, abs, dot, float, floor, int, max, min, mix, round, select, sin, smoothstep, step, vec2, vec4, type N } from "./tsl";
import { CELL } from "../../core/far-tile";

/** Columns that a ray may cross on a desktop with WebGPU. Elsewhere the mean has to do. */
export const COLUMNS = 14;

/** Where between two whole heights a column goes up, 0 to 1. Slow over the land, so that a step runs on as a line with corners and does not fall to rubble. */
const wobble = (c: N): N => sin(c.x.mul(0.53).add(c.y.mul(0.29))).mul(0.24).add(sin(c.y.mul(0.61).sub(c.x.mul(0.23)).add(1.7)).mul(0.2)).add(0.5);

/**
 * `p`: place on the net. `v`: from there to the eye, one long. `grade`: how much the net rises along x and z. `size`: pixels that a block takes there.
 * Returns vec4(the way it looks, share of it that is the side of a block). The way is shorter than one where it is a mean of several.
 */
export function steps(p: N, v: N, grade: N, size: N, columns: number): N {
  // Sides that look away from the eye are never seen, so along each axis there is one that can be.
  const side = step(vec2(0), v.xz).mul(2).sub(1).toVar(), walls = max(grade.mul(v.xz).negate(), vec2(0)).toVar(), top = max(v.y, 1e-3).toVar(), all = walls.x.add(walls.y).add(top).toVar();
  const out = vec4(side.x.mul(walls.x), top, side.y.mul(walls.y), walls.x.add(walls.y)).div(all).toVar();
  if (!columns) return out;
  // Over a column the plane rises by `lean`. No top stands higher over it than `room`, none deeper under it, and the ray nears it by `sink` a metre.
  const lean = abs(grade.x).add(abs(grade.y)).toVar(), room = lean.mul(0.5).add(1).toVar(), sink = max(v.y.sub(dot(grade, v.xz)), 0.01).toVar();
  const crossed = room.mul(2).mul(abs(v.x).add(abs(v.z))).div(sink).add(2), clear = smoothstep(1.2, 2.6, size).mul(smoothstep(columns, columns * 0.65, crossed)).toVar();
  If(clear.greaterThan(0.004), () => {
    // Corners of the net lie on tenths and its slopes on fortieths. Rounded to them, the plane is the very same for every eye and the steps stand still.
    const home = floor(p.xz.div(CELL)).mul(CELL).toVar(), base = round(p.y.sub(dot(grade, p.xz.sub(home))).mul(10)).div(10).toVar();
    const go = side.negate().toVar(), pace = vec2(1).div(max(abs(v.xz), vec2(1e-5))).toVar(), t = room.div(sink).negate().toVar();
    const from = p.xz.sub(home).sub(v.xz.mul(t)).toVar(), column = floor(from).toVar(), across = max(column.add(max(go, vec2(0))).sub(from).mul(go), vec2(0)).mul(pace).add(t).toVar();
    const met = vec2(0).toVar(), found = out.toVar();
    Loop({ start: int(0), end: int(columns), name: "s" }, () => {
      const level = floor(base.add(dot(grade, column.add(0.5))).add(wobble(column.add(home)))).toVar(), leave = min(across.x, across.y).toVar();
      // A ray that comes in at the very rim meets the top. Rounded the other way, level ground would get dark specks.
      If(p.y.sub(v.y.mul(t)).lessThan(level.sub(0.002)), () => { found.assign(vec4(side.x.mul(met.x), met.x.add(met.y).oneMinus(), side.y.mul(met.y), met.x.add(met.y))); Break(); });
      If(p.y.sub(v.y.mul(leave)).lessThanEqual(level), () => { found.assign(vec4(0, 1, 0, 0)); Break(); });
      met.assign(select(across.x.lessThan(across.y), vec2(1, 0), vec2(0, 1)));
      across.addAssign(met.mul(pace)); column.addAssign(met.mul(go)); t.assign(leave);
    });
    out.assign(mix(out, found, clear));
  });
  return out;
}

/** How much the net rises along x and z. `n`: the way out of its triangle, of any length and sign; `soft`: that of its corners, for a place that has no triangle. */
export function gradeOf(n: N, soft: N): N {
  const flat = abs(n.y).toVar(), own = select(flat.greaterThan(1e-7), n, soft).toVar(), up = own.y.toVar();
  return round(own.xz.div(select(abs(up).greaterThan(1e-4), up, float(1e-4))).negate().mul(40)).div(40).clamp(-8, 8).toVar();
}
