/** Rings on water as Real shows them: no line is drawn, the surface itself leans, and whatever stands in the mirror and on the bed leans with it. */
import { RINGS_FAR, ringCount, ringRows } from "../../moments/rings";
import { If, Loop, abs, cos, dot, exp, int, length, max, select, smoothstep, type N } from "./tsl";
import { FADE } from "./waves";

/**
 * Adds the rings around a place on the water to `lean` and `lost`, which are as `waves` returns them. `across`, `along`: how the place moves from one pixel to the next, in metres. A ring that a pixel
 * cannot hold turns to roughness, as a wave does. Where no ring runs this costs one comparison.
 */
export function ripples(wp: N, dist: N, across: N, along: N, lean: N, lost: N): void {
  If(ringCount.greaterThan(0).and(dist.lessThan(RINGS_FAR + 4)), () => {
    Loop({ start: int(0), end: int(ringCount), name: "drop" }, ({ drop }: { drop: N }) => {
      const place = ringRows.element(int(drop).mul(int(2))).toVar(), wave = ringRows.element(int(drop).mul(int(2)).add(int(1))).toVar(), off = wp.xz.sub(place.xz).toVar(), far = length(off).toVar(), past = far.sub(place.w).toVar();
      const q = past.div(select(past.greaterThan(0), wave.z, wave.w)).toVar();
      // A ring belongs to the water it was made on, and to no pool on the floor above.
      If(abs(q).lessThan(2.5).and(abs(wp.y.sub(place.y)).lessThan(0.3)), () => {
        const way = off.div(max(far, 1e-3)).toVar(), high = wave.x.mul(exp(q.mul(q).negate())).mul(smoothstep(0.01, 0.11, far)).toVar();
        const x = dot(way, across).mul(wave.y), y = dot(way, along).mul(wave.y), kept = exp(x.mul(x).add(y.mul(y)).mul(-FADE)).toVar();
        lean.subAssign(way.mul(cos(past.mul(wave.y)).mul(high).mul(kept)));
        lost.addAssign(high.mul(high).mul(kept.mul(kept).oneMinus()).mul(0.5));
      });
    });
  });
}
