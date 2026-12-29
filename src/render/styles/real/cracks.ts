/**
 * A block that is being dug. It does not get lines drawn on it, it comes apart: matter breaks along planes into angular pieces.
 * Where the tool lands, one piece after the other leaves a hollow with a floor, walls and fresh matter in it, and from there gaps
 * run outward, first those that point away from the bite, then those between them. A gap is dark only in its depth. Its lips are
 * bruised pale and crumble, dust lies about, and the more blows, the more the pieces sit askew.
 *
 * Nothing here is a picture: one scatter of pieces in space gives colour, lean, openness and depth alike, so a crack that
 * reaches an edge goes on round it. The hollow belongs to the struck side alone (`strike.ts`).
 */
import type * as THREE from "three/webgpu";
import type { FrameNodes } from "../../types";
import { strikeAt } from "./strike";
import { If, Loop, abs, cameraPosition, clamp, float, floor, fract, fwidth, hash33, int, ivec3, luminance, max, min, mix, normalize, sign, smoothstep, sqrt, step, texture, vec2, vec3, type N } from "./tsl";

/** How far from the bite the cracks of a block reach at the first blow, how much further at the last one, and how softly they end. As long as nobody knows the bite, it is the middle of the block. */
export const CRACKS = { from: 0.47, spread: 0.5, soft: 0.17 } as const;
/** Pieces to the length of a block, large ones and the crumbs between them, and half the width of a gap when the block is about to go, in blocks: a finger's nail, not a finger. */
const PIECES = 3.1, CRUMBS = 8.3, GAP = 0.0052, HAIR = 0.0015;
/** The hollow under the tool when the block is about to go: how wide from its middle, and how deep. */
export const HOLLOW = 0.215; const DEEP = 0.075;

interface Parts { off: N; across: N; toA: N; toB: N; idA: N; idB: N }
/**
 * The two nearest hearts of a scatter of points around `q`: how far the plane between them is, which way it faces, the ways to both, and a number of each piece.
 * Only eight cells are asked. The hearts keep to the middle of theirs, or the second nearest would often lie in a ninth, and a wall would end on a level line.
 */
function parts(q: N, name: string): Parts {
  const from = floor(q.sub(0.5)).toVar(), near1 = float(9).toVar(), near2 = float(9).toVar(), a = vec3(0).toVar(), b = vec3(0).toVar(), idA = vec3(0).toVar(), idB = vec3(0).toVar();
  Loop({ start: int(0), end: int(8), name }, (at: Record<string, N>) => {
    const c = at[name], box = from.add(vec3(c.bitAnd(int(1)), c.shiftRight(int(1)).bitAnd(int(1)), c.shiftRight(int(2)))).toVar(), r = hash33(ivec3(box.add(4096.5))).toVar(), to = box.add(r.mul(0.6).add(0.2)).sub(q).toVar(), far = to.length().toVar();
    If(far.lessThan(near1), () => { near2.assign(near1); b.assign(a); idB.assign(idA); near1.assign(far); a.assign(to); idA.assign(r); }).ElseIf(far.lessThan(near2), () => { near2.assign(far); b.assign(to); idB.assign(r); });
  });
  const across = normalize(b.sub(a).add(1e-4)).toVar(); return { off: a.add(b).mul(0.5).dot(across).toVar(), across, toA: a, toB: b, idA, idB };
}

/** `share` is the place on the side of the block, 0..1 each way, where the ground is bent and the place in space does not tell it. `depth` is told how far below the side the floor of the hollow lies. */
export function drawCracks({ nodes, noise }: { nodes: FrameNodes; noise: THREE.Texture }, own: N, color: N, open: N, normal: N, rough: N, face: N, wp: N, patch: N, fine: N, share?: N, depth?: N): void {
  const mine = (what: N): N => abs(own.sub(what)).dot(vec3(1)).lessThan(0.5);
  If(mine(nodes.aim.xyz).and(nodes.aim.w.greaterThan(0.5)), () => {
    // Which block one means: a line a pixel and a half wide where its sides end, on the matter itself, pale on dark and dark on pale.
    const p = wp.sub(own), side = share ? min(share, share.oneMinus()).toVar() : min(p, p.oneMinus()).add(abs(face).mul(9)).toVar(), wide = fwidth(share ?? wp).max(1e-5).mul(1.5).toVar(), line = smoothstep(wide, wide.mul(0.35), side).toVar();
    const l = luminance(color), on = share ? max(line.x, line.y) : max(line.x, max(line.y, line.z)); color.assign(mix(color, mix(color.mul(2.4).add(0.05), color.mul(0.3), smoothstep(0.2, 0.34, l)), on.mul(0.5)));
  });
  const strike = strikeAt(nodes), bite = strike.at, w = bite.w;
  // The frame keeps the last dug coordinates when progress clears. Strike
  // controls the last moment of damage until the old mesh is replaced.
  If(mine(nodes.dig.xyz).and(w.greaterThan(0.001)), () => {
    const stretch = strike.grain.xyz, loose = strike.grain.w, pixel = fwidth(wp).length().mul(0.6).max(1e-4).toVar(), p = wp.sub(own).sub(0.5).toVar(), q = p.mul(stretch).toVar(), seed = hash33(ivec3(own.add(4096.5))).toVar();
    const way = q.xz.add(q.y.mul(vec2(0.63, 0.41))).toVar(), grit: N = texture(noise, way.mul(2.9)).level(0).toVar(), grain: N = texture(noise, way.mul(11.3)).level(0).toVar();
    // Every place belongs to the piece whose heart is nearest. The plane halfway to the next one is where the two would part. Wood is looked at shortened along its grain, so its pieces are splinters.
    const bent = q.add(grit.xyz.sub(0.5).mul(0.05)).add(grain.xyz.sub(0.5).mul(0.004)).toVar(), big = parts(bent.mul(PIECES).add(seed.mul(9)), "c"), small = parts(bent.mul(CRUMBS).add(seed.mul(23)), "e");
    const plane = (x: Parts, size: number): { off: N; across: N } => { const real = x.across.mul(stretch).toVar(), long = real.length().toVar(); return { off: x.off.div(long.mul(size)).toVar(), across: real.div(long).toVar() }; };
    const gap = plane(big, PIECES), joint = plane(small, CRUMBS);

    // ---- from the bite. On the struck side only the way along it counts, for some sides lie a little inside their block.
    const known = step(0.2, bite.xyz.dot(bite.xyz)).toVar(), struck = step(0.49, bite.xyz.dot(face)).toVar(), apart = p.sub(bite.xyz).toVar(), from = apart.sub(face.mul(apart.dot(face)).mul(struck)).toVar(), far = from.length().toVar(), out = from.div(max(far, 1e-3)).toVar();
    // The sides round the corner crack later, and only where a gap has come that far.
    const reach = sqrt(w).mul(CRACKS.spread).add(CRACKS.from).sub(known.mul(struck.oneMinus()).mul(0.24)).toVar(), within = smoothstep(reach, reach.sub(CRACKS.soft), far).toVar(), late = (x: Parts): N => fract(x.idA.x.add(x.idB.x).mul(5.37));
    // Which gaps open first is part chance, part force: a star round the bite at the first blow, a net at the last.
    const ring = abs(gap.across.dot(out)).mul(known), age = clamp(w.add(0.16).sub(late(big).mul(0.5)).sub(ring.mul(0.2)).sub(max(far.sub(known.mul(-0.3).add(0.5)), 0).mul(0.42)).mul(2.6), 0, 1).mul(within).toVar();
    const close = max(smoothstep(0.09, 0.02, gap.off).mul(0.8), smoothstep(0.34, 0.08, far).mul(struck).mul(0.8)).add(0.2), age2 = clamp(w.sub(0.12).sub(late(small).mul(0.95)).mul(2.2), 0, 1).mul(within).mul(close).toVar();

    // ---- the hollow: pieces near the bite are gone, whole ones, and those below show their broken faces
    const wideAt = struck.mul(sqrt(w).mul(HOLLOW - 0.05).add(0.05)).mul(loose.mul(0.2).add(1)).max(0.01).toVar(), metric = stretch.add(1).mul(0.5).toVar(), flat = abs(p.sub(face.mul(p.dot(face)))).toVar();
    // It climbs back to the surface before the rim of the side: the outline of the block stays whole, and the side round the corner knows of no hollow.
    const taper = smoothstep(wideAt.mul(1.75), wideAt.mul(0.95), from.mul(metric).length()).mul(smoothstep(0.49, 0.43, max(flat.x, max(flat.y, flat.z)))).toVar();
    const piece = (to: N, id: N): { gone: N; deep: N } => {
      const heart = from.add(to.div(stretch.mul(CRUMBS))).toVar(), away = heart.sub(face.mul(heart.dot(face))).mul(metric).length().toVar(), gone = smoothstep(0, 0.012, wideAt.add(id.z.sub(0.5).mul(0.07)).sub(away)).mul(struck).mul(taper).toVar();
      return { gone, deep: gone.mul(w.mul(0.65).add(0.35)).mul(id.x.mul(0.5).add(0.65)).mul(clamp(away.div(wideAt), 0, 1).mul(-0.5).add(1)).mul(DEEP).toVar() };
    };
    const here = piece(small.toA, small.idA), next = piece(small.toB, small.idB), rise = max(here.deep.sub(next.deep), 0).toVar(), drop = max(next.deep.sub(here.deep), 0).toVar(); depth?.assign(here.deep);
    // The ray of the eye goes down to the floor of the piece that is gone, or meets the wall of the one beside it on its way. Both are flat, so this is one division and no march.
    const look = normalize(cameraPosition.sub(wp)).toVar(), facing = max(look.dot(face), 0.25).toVar(), lean = joint.across.dot(look).toVar(), meets = joint.off.mul(facing).div(max(lean.negate(), 1e-3)).toVar(), soft = pixel.add(0.0012).toVar();
    const wall = smoothstep(here.deep.add(soft), here.deep.sub(soft), meets).mul(smoothstep(next.deep.sub(soft), next.deep.add(soft), meets)).mul(clamp(rise.mul(120), 0, 1)).mul(here.gone).toVar();
    // Light gets less far to the foot of a wall.
    const foot = max(joint.off.add(lean.mul(here.deep).div(facing)), 0), shut = rise.div(rise.add(foot.mul(1.4)).add(0.004)).mul(0.6).add(here.deep.mul(0.22 / DEEP)).mul(here.gone).toVar();

    // ---- matter. Fresh stone is paler, fresh earth darker and damp, and under bark and turf lies something else.
    const base = color.toVar(), pale = mix(base, vec3(luminance(base)), 0.3).mul(grain.b.mul(0.3).add(1.2)).add(0.008).toVar(), inner = mix(mix(pale, base.mul(grain.b.mul(0.24).add(0.6)), loose), strike.fresh.xyz.mul(grit.g.mul(0.3).add(grain.b.mul(0.35)).add(0.66)), strike.fresh.w).toVar();
    // Right under the tool it is crushed to powder.
    const core = w.mul(0.03).add(0.03), crush = smoothstep(core, core.mul(0.35), far.add(grain.g.sub(0.5).mul(0.02))).mul(struck).mul(loose.oneMinus()).toVar(), chip = smoothstep(0.014, 0.003, joint.off.add(grain.g.mul(0.006))).mul(clamp(drop.mul(90), 0, 1)).mul(here.gone.oneMinus()).toVar();

    // ---- the gaps, thinner the further they have run
    const wide = age.mul(grit.a.mul(0.8).add(0.55)).mul(smoothstep(0, 0.6, far).mul(-0.75).add(1.45)).mul(loose.mul(0.7).add(1)).mul(GAP).toVar(), hair = age2.mul(HAIR).toVar(), kept = here.gone.mul(0.75).oneMinus().toVar();
    const gapAt = (half: N, off: N, a: N): N => smoothstep(half.add(pixel.mul(0.7)), half.sub(pixel.mul(0.7)), off).mul(clamp(half.mul(2).div(max(pixel, 1e-4)), 0.3, 1)).mul(clamp(a.mul(6), 0, 1));
    const crack = max(gapAt(wide, gap.off, age), gapAt(hair, joint.off, age2).mul(0.7)).mul(kept).toVar();
    // The eye looks at one of the two flanks of a gap. The deeper down it meets it, the less light is there.
    const flank = gap.across.dot(look).toVar(), sink = wide.sub(gap.off.mul(sign(flank))).max(0).div(max(abs(flank), 0.05)).mul(facing), dark = smoothstep(0.002, 0.02, sink).toVar();
    // The lips have broken off at a slant, here a hand's breadth of splinters, there hardly anything. What is broken catches the light.
    const broad = age.mul(smoothstep(0.42, 0.7, grit.g).mul(0.03).add(grain.g.mul(0.006)).add(0.002)).toVar(), lip = smoothstep(wide.add(broad).add(1e-5), wide.add(broad.mul(0.8)), gap.off).mul(crack.oneMinus()).mul(clamp(age.mul(4), 0, 1)).mul(kept).toVar();
    const dust = smoothstep(0.45, 0.8, grit.b.mul(0.6).add(grain.r.mul(0.45))).mul(w).mul(within).mul(smoothstep(0.75, 0.1, far).mul(known).mul(0.6).add(0.4)).mul(kept).toVar();

    // ---- all of it on the block
    const skin = mix(mix(base, inner, clamp(lip.mul(0.9).add(dust.mul(0.4)), 0, 0.9)), inner, chip.mul(0.85)), hollow = mix(skin, inner.mul(here.deep.mul(-0.22 / DEEP).add(1)), here.gone);
    color.assign(mix(mix(mix(hollow, inner.mul(0.85), wall), pale.mul(1.1), crush.mul(0.7)), base.mul(dark.mul(-0.36).add(0.62)), crack));
    open.mulAssign(shut.min(0.8).oneMinus().mul(wall.mul(0.35).oneMinus()).mul(crack.mul(dark.mul(0.45).add(0.35)).oneMinus()));
    rough.assign(mix(rough, 1, max(max(crack, crush), max(max(here.gone, wall).mul(0.85), max(max(lip, chip).mul(0.7), dust.mul(0.6))))));
    const flake = small.idA.sub(0.5), askew = big.idA.sub(0.5).mul(w.mul(0.42)).mul(within), rub = grain.xyz.sub(0.5);
    const upper = normal.add(gap.across.mul(lip.mul(0.75))).add(flake.mul(0.9).mul(lip)).add(joint.across.mul(chip.mul(0.9))).add(gap.across.mul(sign(flank)).mul(crack.mul(0.5))).add(askew).add(flake.mul(age2.mul(0.2))).sub(from.mul(crush.mul(6))).add(face.mul(0.1));
    // The floor falls toward the bite, each piece at a slant of its own. A wall faces the hollow.
    const floorway = face.add(flake.mul(loose.mul(-0.3).add(0.65))).sub(out.mul(clamp(far.div(wideAt), 0, 1).mul(0.45))).add(rub.mul(0.35)), wallway = face.mul(0.25).sub(joint.across).add(rub.mul(0.3));
    normal.assign(normalize(mix(mix(normalize(upper), normalize(floorway), here.gone), normalize(wallway), wall)));
  });
}
