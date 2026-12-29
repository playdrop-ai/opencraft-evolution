/** Worn wood on the solid ladder. Work in metres along a rung, up the
 * ladder, and out from the wall. The wall may face in any compass direction. */
import { RAIL, RUNG } from "../../../core/ladder";
import { If, abs, dot, float, fract, int, max, mix, select, sign, smoothstep, texture, vec2, vec3, type N } from "../tsl";

interface Finish { color: N; open: N; rough: N; metal: N; lean: N }

export function ladderFinish(material: Finish, isLadder: N, variant: N, wp: N, face: N, dist: N, noise: N): void {
  const { color, open, rough, metal, lean } = material;
  If(isLadder.and(variant.bitAnd(int(RAIL | RUNG)).notEqual(int(0))).and(dist.lessThan(32)), () => {
    const rung = variant.bitAnd(int(RUNG)).notEqual(int(0)), onX = variant.bitAnd(int(2)).equal(int(0));
    const out = select(variant.bitAnd(int(1)).equal(int(0)), float(1), float(-1));
    const u = select(onX, wp.z, wp.x), x = fract(u).sub(0.5).toVar(), depth = select(onX, wp.x, wp.z).mul(out);
    const z = fract(depth.add(0.5)).sub(0.5).toVar(), y = fract(wp.y.mul(4).sub(0.125)).sub(0.5).mul(0.25).toVar();
    const peg = x.sub(sign(x).mul(5 / 16)).toVar();
    const grain = texture(noise, select(rung, vec2(u.mul(0.06), wp.y.add(depth)), vec2(u.add(depth), wp.y.mul(0.07)))).level(0).toVar();
    const fade = smoothstep(32, 7, dist), towards = select(onX, face.x, face.z).mul(out);
    // Round the exposed edges. The fronts line up with the pegs which secure each joint.
    const chamfer = (p: N, radius: number): N => sign(p).mul(smoothstep(radius - 0.013, radius, abs(p)));
    const a = select(rung, float(0), chamfer(peg, 1 / 16)), b = select(rung, chamfer(y, 1 / 32), float(0));
    const c = select(rung, chamfer(z.sub(1.5 / 16), 1 / 32), smoothstep(0.109, 0.125, z)).mul(out);
    const tilt = select(onX, vec3(c, b, a), vec3(a, b, c)).toVar();
    const edge = tilt.sub(face.mul(dot(tilt, face))).toVar();
    lean.addAssign(edge.mul(fade).mul(0.82));
    const seam = select(rung, smoothstep(0.17, 0.25, abs(x)), smoothstep(0.105, 0.01, z)).toVar();
    const wear = smoothstep(0.245, 0.04, abs(x)).mul(max(face.y, 0)).mul(fade);
    open.mulAssign(seam.mul(0.64).oneMinus());
    const fibres = grain.x.sub(0.5).mul(fade).mul(1.08).add(1);
    color.mulAssign(mix(vec3(0.83, 0.64, 0.46), vec3(1.3, 1.12, 0.89), wear).mul(fibres));
    rough.assign(mix(rough, 0.38, wear));
    const hole = vec2(peg, y).length().toVar(), front = max(towards, 0).mul(fade);
    const head = smoothstep(0.0145, 0.010, hole).mul(front);
    color.mulAssign(smoothstep(0.03, 0.018, hole).mul(front).mul(0.74).oneMinus());
    color.assign(mix(color, vec3(0.15, 0.11, 0.07).mul(grain.g.add(0.45)), head));
    const pin = select(onX, vec3(0, y, peg), vec3(peg, y, 0));
    lean.addAssign(pin.mul(head).mul(55));
    metal.assign(max(metal, head.mul(0.83)));
    rough.assign(mix(rough, 0.35, head));
  });
}
