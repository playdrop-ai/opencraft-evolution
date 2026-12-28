/**
 * The cracks in a block that is being dug, the same on every material. Stone does not break along curls but along planes: the
 * block falls into angular pieces, and where two of them part a thin gap opens. It is dark only in its depth. Its lips are
 * bruised pale and crumble, dust lies about, and the more blows, the more the pieces sit askew.
 */
import type * as THREE from "three/webgpu";
import type { FrameNodes } from "../../types";
import { If, Loop, abs, clamp, float, floor, fract, fwidth, hash33, int, ivec3, luminance, max, min, mix, normalize, smoothstep, sqrt, texture, vec2, vec3, type N } from "./tsl";

/** How far from the middle of a block its cracks reach at the first blow, how much further at the last one, and how softly they end. */
export const CRACKS = { from: 0.47, spread: 0.5, soft: 0.17 } as const;
/** Pieces to the length of a block, large ones and the crumbs between them, and half the width of a gap when the block is about to go, in blocks: a finger's nail, not a finger. */
const PIECES = 3.1, CRUMBS = 8.3, GAP = 0.0052, HAIR = 0.0015;

/** The two nearest hearts of a scatter of points around `q`: how far the plane between them is, which way it faces, and a number of each piece. */
function parts(q: N, name: string): { off: N; across: N; idA: N; idB: N } {
  const from = floor(q.sub(0.5)).toVar(), near1 = float(9).toVar(), near2 = float(9).toVar(), a = vec3(0).toVar(), b = vec3(0).toVar(), idA = vec3(0).toVar(), idB = vec3(0).toVar();
  Loop({ start: int(0), end: int(8), name }, (at: Record<string, N>) => {
    const c = at[name], box = from.add(vec3(c.bitAnd(int(1)), c.shiftRight(int(1)).bitAnd(int(1)), c.shiftRight(int(2)))).toVar(), r = hash33(ivec3(box.add(4096.5))).toVar(), to = box.add(r.mul(0.8).add(0.1)).sub(q).toVar(), far = to.length().toVar();
    If(far.lessThan(near1), () => { near2.assign(near1); b.assign(a); idB.assign(idA); near1.assign(far); a.assign(to); idA.assign(r); }).ElseIf(far.lessThan(near2), () => { near2.assign(far); b.assign(to); idB.assign(r); });
  });
  const across = normalize(b.sub(a).add(1e-4)).toVar(); return { off: a.add(b).mul(0.5).dot(across).toVar(), across, idA, idB };
}

/** `share` is the place on the side of the block, 0..1 each way, where the ground is bent and the place in space does not tell it. */
export function drawCracks({ nodes, noise }: { nodes: FrameNodes; noise: THREE.Texture }, own: N, color: N, open: N, normal: N, rough: N, face: N, wp: N, patch: N, fine: N, share?: N): void {
  const mine = (what: N): N => abs(own.sub(what)).dot(vec3(1)).lessThan(0.5);
  If(mine(nodes.aim.xyz).and(nodes.aim.w.greaterThan(0.5)), () => {
    // Which block one means: a line a pixel and a half wide where its sides end, on the matter itself, pale on dark and dark on pale.
    const p = wp.sub(own), side = share ? min(share, share.oneMinus()).toVar() : min(p, p.oneMinus()).add(abs(face).mul(9)).toVar(), wide = fwidth(share ?? wp).max(1e-5).mul(1.5).toVar(), line = smoothstep(wide, wide.mul(0.35), side).toVar();
    const l = luminance(color), on = share ? max(line.x, line.y) : max(line.x, max(line.y, line.z)); color.assign(mix(color, mix(color.mul(2.4).add(0.05), color.mul(0.3), smoothstep(0.2, 0.34, l)), on.mul(0.5)));
  });
  If(mine(nodes.dig.xyz).and(nodes.dig.w.greaterThan(0.001)), () => {
    const pixel = fwidth(wp).length().mul(0.6).toVar(), p = wp.sub(own).sub(0.5).toVar(), w = nodes.dig.w, seed = hash33(ivec3(own.add(4096.5))).toVar(), way = p.xz.add(p.y.mul(vec2(0.63, 0.41))).toVar(), grit: N = texture(noise, way.mul(2.9)).level(0).toVar(), grain: N = texture(noise, way.mul(11.3)).level(0).toVar();
    // Every place belongs to the piece whose heart is nearest. The plane halfway to the next one is where the two would part.
    const bent = p.add(grit.xyz.sub(0.5).mul(0.05)).add(grain.xyz.sub(0.5).mul(0.004)).toVar(), big = parts(bent.mul(PIECES).add(seed.mul(9)), "c"), small = parts(bent.mul(CRUMBS).add(seed.mul(23)), "e"), off = big.off.div(PIECES).toVar(), off2 = small.off.div(CRUMBS).toVar();
    // Which gaps open first is chance, and those near the middle come before the others: a star at the first blow, a net at the last.
    const mid = p.length().toVar(), reach = sqrt(w).mul(CRACKS.spread).add(CRACKS.from).toVar(), within = smoothstep(reach, reach.sub(CRACKS.soft), mid).toVar(), late = (x: N): N => fract(x.idA.x.add(x.idB.x).mul(5.37));
    const age = clamp(w.add(0.14).sub(late(big).mul(0.62)).sub(mid.sub(0.5).max(0).mul(0.5)).mul(2.6), 0, 1).mul(within).toVar(), age2 = clamp(w.sub(0.12).sub(late(small).mul(0.95)).mul(2.2), 0, 1).mul(within).mul(smoothstep(0.09, 0.02, off).mul(0.8).add(0.2)).toVar();
    // A gap is as dark as it is deep, and no darker: a thin black thread in the middle, half shade on its flanks.
    const wide = age.mul(grit.a.mul(0.8).add(0.55)).mul(GAP).toVar(), hair = age2.mul(HAIR).toVar(), gapAt = (half: N, far: N, a: N): N => smoothstep(half.add(pixel.mul(0.7)), half.sub(pixel.mul(0.7)), far).mul(clamp(half.mul(2).div(max(pixel, 1e-4)), 0.3, 1)).mul(clamp(a.mul(6), 0, 1));
    const crack = max(gapAt(wide, off, age), gapAt(hair, off2, age2).mul(0.7)).toVar();
    // The lips have broken off at a slant, here a hand's breadth of splinters, there hardly anything. Fresh stone is paler and catches the light.
    const broad = age.mul(smoothstep(0.42, 0.7, grit.g).mul(0.03).add(grain.g.mul(0.006)).add(0.002)).toVar(), lip = smoothstep(wide.add(broad), wide.add(broad.mul(0.8)), off).mul(crack.oneMinus()).mul(clamp(age.mul(4), 0, 1)).toVar(), dust = smoothstep(0.45, 0.8, grit.b.mul(0.6).add(grain.r.mul(0.45))).mul(w).mul(within).toVar();
    const pale = mix(color, vec3(luminance(color)), 0.3).mul(grain.b.mul(0.3).add(1.2)).add(0.008);
    color.assign(mix(color, pale, clamp(lip.mul(0.9).add(dust.mul(0.4)), 0, 0.9))); color.assign(mix(color, color.mul(0.42), crack)); open.mulAssign(crack.mul(0.55).oneMinus()); rough.assign(mix(rough, 1, max(crack, max(lip.mul(0.7), dust.mul(0.6)))));
    const flake = small.idA.sub(0.5).mul(0.9);
    normal.assign(normalize(normal.add(big.across.mul(lip.mul(0.75)).add(big.across.mul(crack.mul(0.5)))).add(flake.mul(lip)).add(big.idA.sub(0.5).mul(w.mul(0.42)).mul(within)).add(small.idA.sub(0.5).mul(age2.mul(0.2))).add(face.mul(0.1))));
  });
}
