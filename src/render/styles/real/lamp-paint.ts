/** Paper, glass and bars of the lamps, drawn by the place inside their block. */
import { BLOCK } from "../../../content/blocks";
import { deadGlass } from "../../core/lamps";
import type { TerrainVertex } from "../../types";
import { If, abs, cos, exp, float, fract, int, luminance, max, min, mix, select, smoothstep, vec3, type N } from "./tsl";

export function paintLamps(v: TerrainVertex, color: N, rough: N, metal: N, part: N, shutter: N): void {
  // Glass without a flame carries the mark that all styles share.
  const dead = deadGlass(v), dull = mix(vec3(luminance(dead.color)), dead.color, 0.72).mul(0.7).toVar();
  If(v.block.equal(int(BLOCK.waylamp_dark)).or(v.block.equal(int(BLOCK.waylamp_lit))), () => {
    const y = part.y.mul(16), off = max(part.x.sub(0.5).abs(), part.z.sub(0.5).abs()).mul(16).toVar(), along = select(v.normal.x.abs().greaterThan(0.5), part.z, part.x).sub(0.5).mul(16).toVar(), wall = v.normal.y.abs().lessThan(0.5);
    const band = (at: number, wide: number): N => smoothstep(wide, wide * 0.6, y.sub(at).abs()), lens = y.greaterThan(10.02).and(off.lessThan(3.1)), stem = wall.and(y.greaterThan(3.02)).and(y.lessThan(7.9)).and(off.lessThan(3.2));
    const flute = cos(along.mul(Math.PI)).mul(0.5).add(0.5), brass = max(band(2.7, 0.32), max(band(8.35, 0.34), band(9.7, 0.24))).mul(float(wall)).toVar();
    color.mulAssign(select(stem, flute.mul(0.5).add(0.45), float(1)));
    // Four notches on each side of the foot.
    const notch = float(wall).mul(smoothstep(0.62, 0.5, abs(fract(along.div(3.5)).sub(0.5)).mul(3.5).add(y.sub(1.35).abs().mul(0.55)))).mul(smoothstep(2.3, 2.1, y)).toVar();
    color.assign(mix(color, vec3(0.05, 0.1, 0.105), notch)); color.assign(mix(color, vec3(0.62, 0.41, 0.15), brass)); metal.assign(max(metal, brass)); rough.assign(mix(rough, 0.34, brass));
    If(lens.and(v.block.equal(int(BLOCK.waylamp_dark))), () => { color.assign(dull); rough.assign(0.12); metal.assign(0); });
  });
}
