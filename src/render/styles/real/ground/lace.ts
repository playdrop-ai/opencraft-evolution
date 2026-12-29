/**
 * A compound leaf cut out of one ribbon: a bare stalk, then pairs of leaflets that lean toward the tip, each with lobes of its own.
 *
 * It needs no picture, so a bed is green from its first frame. What a pixel can no longer tell apart grows together, first the
 * lobes and then the leaflets, and the outline draws in by about what was open between them: far off the leaf stays as green as it
 * was and does not break into dots.
 */
import { abs, clamp, float, floor, fract, max, mix, select, sin, smoothstep, sqrt, type N } from "../tsl";

/** `stalk`: share of the length without leaflets. `pairs`: leaflets on each side. `lean`: how far one runs up the leaf until it is as far out as the ribbon is wide. `lobes`: to each side of the middle. */
export const LACE = { stalk: 0.24, pairs: 8, lean: 0.23, lobes: 7 } as const;

export interface Lace {
  gone: N;
  /** Place across a leaflet, -0.5 to 0.5 toward the tip of the leaf, and along it, 0 at the midrib to 1 at its end. */
  fold: N; out: N;
}
/** `s`: -1 to 1 across the ribbon, `t`: 0 to 1 along it, `own`: a number of the leaf. `ds`, `dt`: how much both change from pixel to pixel. */
export function lace(s: N, t: N, own: N, ds: N, dt: N): Lace {
  const { stalk, pairs, lean, lobes } = LACE, a = abs(s).toVar(), side = select(s.greaterThan(0), float(0.24), float(0)).toVar();
  // Leaflets are counted where they leave the midrib. Those of one side stand a little higher than those of the other.
  const at = t.sub(stalk).div(1 - stalk).sub(a.mul(lean)).mul(pairs).add(side).toVar(), count = floor(at).toVar(), fold = fract(at).sub(0.5).toVar(), from = clamp(count.add(0.5).sub(side).div(pairs), 0, 1).toVar();
  const joined = smoothstep(0.35, 1, dt.div(1 - stalk).add(ds.mul(lean)).mul(pairs)).toVar(), fine = smoothstep(0.6, 0.25, ds.mul(lobes));
  // Longest a third of the way up, and no two quite the same.
  const long = max(sqrt(from).mul(from.oneMinus()).mul(2.5).mul(sin(count.mul(2.4).add(own.mul(40))).mul(0.13).add(0.95)), 1e-3), out = a.div(long.mul(joined.mul(-0.36).add(1))).toVar();
  const gap = abs(fract(a.mul(lobes).sub(abs(fold).mul(1.4)).add(count.mul(0.37))).sub(0.5)).mul(2).toVar();
  const wide = sqrt(max(out.oneMinus(), 0)).mul(smoothstep(0, 0.22, out).mul(0.4).add(0.6)).mul(0.52).mul(mix(float(1 / 3), gap.mul(gap), fine).mul(-0.7).add(1));
  // The midrib is never thinner than a pixel, or it would crawl.
  const rib = max(t.mul(-0.022).add(0.03), ds.mul(0.5));
  return { gone: a.greaterThanEqual(rib).and(abs(fold).mul(joined.oneMinus()).greaterThanEqual(wide)), fold, out: clamp(out, 0, 1) };
}
