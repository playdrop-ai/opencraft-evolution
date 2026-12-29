/**
 * Things made by hand, from the photo materials: boards that are single boards, with gaps, ends and nails; masonry with
 * depth; sawn ends, cut slabs, cloth. They stay as crisp as they were built, only every open edge is worn.
 * The same table paints blocks that are carried or lie on the ground (`carried`).
 */
import * as THREE from "three/webgpu";
import { BLOCK, BLOCKS } from "../../../../content/blocks";
import { ownerCell } from "../../../core/decode";
import { awake } from "../../../core/surface-table";
import type { BlockPaint, BlockPlace, FrameNodes, TerrainVertex } from "../../../types";
import { cell } from "../cell";
import { giveRelief, hollowShade, type KeyLamps } from "../key-lamp";
import type { Sky } from "../sky";
import type { Stuff } from "../stuff";
import { useCell } from "../surface";
import {
  Break, Discard, Fn, If, Loop, abs, cameraPosition, clamp, dFdx, dFdy, dot, float, floor, fract, frontFacing, hash33, int, ivec3, log2, luminance, max, min, mix, normalize, select, sin, smoothstep, texture, vec2, vec3, vec4, type N,
} from "../tsl";
import { RAIL, RUNG } from "../../../core/ladder";
import { CraftTable, JOIN } from "./craft";
import { ladderFinish } from "./ladder";
import { THIN, dress } from "./motifs";


/** `objectMaterial` darkens what it is given by this much. The tones here are those of finished matter already. */
const MATTER = 0.72;
export interface MadeDeps {
  vertex: TerrainVertex; nodes: FrameNodes; noise: THREE.Texture; sky: Sky; stuff: Stuff; reach: N; buffered?: boolean;
  /** Lamps that relief is shaded for where the sun is weaker. */
  key?: KeyLamps;
  /** Cracks of a block that is being dug. `depth` is told how deep the hollow is. */
  dig: (color: N, open: N, normal: N, rough: N, face: N, wp: N, patch: N, fine: N, depth?: N) => void;
  /** Glass, bars and paper of the lamps, drawn by their place inside the block. */
  lamps: (color: N, rough: N, metal: N, part: N, shutter: N) => void;
}

// The held mesh presents +Z to the player, as in art/icons/forms.ts.
// The furniture shader's default front is +X. Keep the upright default for
// unturned pieces such as logs, where the same bits select the grain axis.
const FACING = BLOCKS.filter((b) => b.turn === "front" || b.shape === "chest");
export function carriedFacing(id: N): N {
  const turns = FACING.map((b) => id.equal(int(b.id))).reduce((a, b) => a.or(b));
  return select(turns, int(2), int(0));
}

export class Made {
  readonly table: CraftTable;
  constructor(private readonly d: MadeDeps, private readonly steps: number) { this.table = new CraftTable(d.stuff, d.buffered); }
  private read(block: N, slot: N, line: number): N { return this.table.read(block, slot, line); }

  /** What is left of a ladder or of bars, whose blocks are flat sides with holes. */
  private holes(join: N, at: N): N {
    const x = abs(at.x.sub(0.5)), rail = abs(x.sub(0.34)).lessThan(0.05), rung = x.lessThan(0.38).and(abs(fract(at.y.mul(4)).sub(0.5)).lessThan(0.15)), bar = abs(fract(at.x.mul(4)).sub(0.5)).lessThan(0.14).or(abs(at.y.sub(0.5)).greaterThan(0.44));
    const solid = this.d.vertex.variant.bitAnd(int(RAIL | RUNG)).notEqual(int(0));
    return select(join.equal(int(JOIN.ladder)), solid.or(rail).or(rung), select(join.equal(int(JOIN.bars)), bar, float(1).greaterThan(0)));
  }
  coverage(): N {
    const v = this.d.vertex;
    return Fn(() => { const seen = this.holes(int(this.read(v.block, int(0), 0).z.add(0.5)), fract(v.uv)).toVar(), wp = v.worldPosition.toVar(), own = ownerCell(v).toVar(); return seen.and(this.motif(true, wp, own, "holes").hole.lessThan(0.5)); })();
  }
  /** What the motif of the block at hand does here. */
  private motif(cut: boolean, wp: N, own: N, only: "all" | "holes" = "all", light: N = this.d.sky.lightDir): ReturnType<typeof dress> {
    const v = this.d.vertex, uv = fract(v.uv).toVar();
    return dress({ block: int(v.block), variant: int(v.variant), part: wp.sub(own), face: v.normal, uv, dx: dFdx(v.uv).toVar(), dy: dFdy(v.uv).toVar(), look: normalize(wp.sub(cameraPosition)), time: this.d.nodes.time, awake: only === "all" ? awake(v) : float(1), own, tangent: v.tangent, bitangent: v.bitangent, sun: cut ? undefined : light }, cut, this.d.stuff, only);
  }

  terrain(bucket: "opaque" | "cutout", position: N): THREE.MeshStandardNodeMaterial {
    const cut = bucket === "cutout", m = new THREE.MeshStandardNodeMaterial(); m.name = `real-made-${bucket}`; m.fog = false; m.positionNode = position; if (cut) m.side = THREE.DoubleSide;
    m.colorNode = this.shade(cut); m.userData.keyLamp = !cut && !!this.d.key; useCell(m, this.d.nodes); return m;
  }

  private shade(cut: boolean): N {
    const { vertex: v, noise, nodes, sky, stuff } = this.d;
    return Fn(() => {
      const wp = v.worldPosition.toVar(), eye = cameraPosition.sub(wp).toVar(), dist = eye.length().toVar(), look = eye.div(dist).toVar(), face = v.normal.toVar(), wall = abs(face.y).lessThan(0.5).toVar(), axisX = abs(face.x).greaterThan(0.5);
      const own = ownerCell(v).toVar(), part = wp.sub(own).toVar(), inBlock = fract(v.uv).toVar(), flat = select(axisX, wp.zy, select(wall, wp.xy, wp.xz)).toVar(), dfx = dFdx(v.uv).toVar(), dfy = dFdy(v.uv).toVar();
      const broad: N = texture(noise, flat.mul(0.031).add(wp.yz.mul(0.0037))).level(0).toVar(), patch: N = texture(noise, flat.mul(0.17).add(0.37)).level(0).toVar(), fine: N = texture(noise, flat.mul(0.93)).toVar();
      // One light for all the relief of a place: the sun, or a lamp that outshines it.
      const aim = cut ? undefined : this.d.key?.aim(wp, face, vec4(v.sky, v.blockLight), dist, this.d.reach), L = aim?.dir ?? sky.lightDir;
      const what = this.motif(cut, wp, own, "all", L), block = select(what.piece.greaterThanEqual(int(0)), what.piece, int(v.block)).toVar();
      if (cut) Discard(what.hole.greaterThan(0.5));
      const slot = select(face.y.greaterThan(0.5), int(1), select(face.y.lessThan(-0.5), int(2), int(0))).toVar(), A = this.read(block, slot, 0).toVar(), B = this.read(block, slot, 1).toVar(), C = this.read(block, slot, 2).toVar(), D = this.read(block, slot, 3).toVar(), join = int(A.z.add(0.5)).toVar(), layer = int(A.x.add(0.5)).toVar();
      if (cut) Discard(this.holes(join, inBlock).not());

      // ---- where in the picture this place lies. x runs along the grain, y up across it.
      const rung = join.equal(int(JOIN.ladder)).and(v.variant.bitAnd(int(RUNG)).notEqual(int(0)));
      const upright = A.w.lessThan(0).and(rung.not()), per = max(abs(A.w), 1).toVar(), frame = join.equal(int(JOIN.frame)).toVar(), rim = min(min(inBlock.x, inBlock.x.oneMinus()), min(inBlock.y, inBlock.y.oneMinus())).toVar(), onRim = frame.and(rim.lessThan(0.125)).toVar();
      // A frame: its four pieces run round, each along its own edge.
      const alongX = min(inBlock.y, inBlock.y.oneMinus()).lessThan(min(inBlock.x, inBlock.x.oneMinus())), laid = what.lay.w.greaterThan(0.5).toVar(), turned = select(laid, what.lay.z.greaterThan(0.5), select(onRim, alongX.not(), upright)).toVar(), swap = (a: N): N => select(turned, a.yx, a);
      const f = swap(v.uv).toVar(), gx = swap(dfx).toVar(), gy = swap(dfy).toVar(), wooden = join.equal(int(JOIN.boards)).or(frame).or(join.equal(int(JOIN.ladder))).toVar(), n0 = f.y.mul(per).toVar(), line = floor(n0).toVar(), s = fract(n0).toVar();
      const start = floor(hash33(ivec3(vec3(line.add(4096), float(slot).add(select(axisX, float(3), float(0))), floor(dot(wp, abs(face)).add(0.5)).add(4096)).add(0.5))).x.mul(2)), run = floor(f.x.add(start).mul(0.5)).toVar(), long = f.x.add(start).sub(run.mul(2)).toVar();
      const r = hash33(ivec3(vec3(line.add(4096), run.add(4096), floor(dot(wp, abs(face)).add(0.5)).add(float(slot).mul(97)).add(4096)).add(0.5))).toVar(), one = hash33(ivec3(own.add(4096))).toVar();
      const at = vec2(f.x, f.y.negate()).mul(A.y).toVar(), dx = vec2(gx.x, gx.y.negate()).mul(A.y).toVar(), dy = vec2(gy.x, gy.y.negate()).mul(A.y).toVar(), turn = floor(one.x.mul(4)).toVar(), piece = vec2(0).toVar();
      If(wooden, () => { at.assign(vec2(f.x.mul(A.y).add(r.x), floor(r.y.mul(C.z)).add(s).div(C.z).negate())); });
      If(join.equal(int(JOIN.end)), () => {
        // Each trunk was sawn another way round: a quarter turn, or a mirror.
        const spin = (a: N): N => { const q = select(turn.greaterThanEqual(2), a.yx, a); return vec2(q.x.mul(select(fract(turn.mul(0.5)).greaterThan(0.25), float(-1), float(1))), q.y); };
        at.assign(spin(inBlock.sub(0.5)).add(0.5)); dx.assign(spin(dfx)); dy.assign(spin(dfy));
      });
      // Courses of bricks: each comes from another place of the picture, whole bonds of cut stone move by whole blocks.
      If(D.z.greaterThan(0), () => { const y = v.uv.y.negate().mul(D.z).toVar(), q = hash33(ivec3(vec3(floor(y).add(4096), floor(dot(wp, abs(face)).add(0.5)).add(4096), float(slot).add(5)).add(0.5))).toVar(); at.assign(select(D.w.greaterThan(0), vec2(v.uv.x.add(floor(q.x.mul(8)).mul(D.w)).mul(A.y), at.y), vec2(v.uv.x.mul(A.y).add(q.x), floor(q.y.mul(C.z)).add(fract(y)).div(C.z)))); });
      // What is cut in relief knows itself where in the photo it lies.
      If(laid, () => { at.assign(vec2(what.lay.x.mul(A.y), what.lay.y.negate().mul(select(abs(A.w).greaterThan(0.5), float(1).div(C.z), A.y)))); });
      If(join.equal(int(JOIN.slabs)), () => { piece.assign(floor(v.uv.mul(2))); const q = hash33(ivec3(vec3(piece.add(4096), floor(dot(wp, abs(face)).add(0.5)).add(4096)).add(0.5))); at.addAssign(q.xy); });

      // ---- the joints of masonry are truly deep: the ray of the eye is followed down into them.
      const T = v.tangent.toVar(), Bt = v.bitangent.toVar(), deep = C.y.mul(C.w).mul(smoothstep(this.d.reach, this.d.reach.mul(0.45), dist)).mul(select(join.equal(int(JOIN.wall)), float(1), float(0))).toVar(), lit = float(1).toVar();
      if (!cut && this.steps > 0) If(deep.greaterThan(0.004), () => {
        const lod = max(log2(max(dot(dx, dx), dot(dy, dy)).mul(stuff.texels)).mul(0.5), 0).toVar(), high = (p: N): N => stuff.height(layer, p, lod);
        const t = vec3(dot(look, T), dot(look, Bt), max(dot(look, face), 0.12)), move = vec2(t.x.negate(), t.y).div(t.z).mul(deep).mul(A.y).toVar(), k = float(0).toVar(); at.subAssign(move.mul(D.x.oneMinus())); const h = high(at).toVar(), was = h.toVar(), step = 1 / this.steps;
        Loop({ start: int(0), end: int(this.steps), name: "p" }, () => { If(h.greaterThanEqual(k.oneMinus()), () => { Break(); }); was.assign(h); k.addAssign(step); h.assign(high(at.add(move.mul(k)))); });
        const under = h.sub(k.oneMinus()).max(0), over = k.oneMinus().add(step).sub(was).max(0); k.subAssign(under.div(under.add(over).add(1e-4)).mul(step)); k.assign(clamp(k, 0, 1)); at.addAssign(move.mul(k));
        const l = vec3(dot(L, T), dot(L, Bt), dot(L, face)).toVar(); If(aim ? l.z.greaterThan(0.03).and(aim.sure.greaterThan(0.01)) : l.z.greaterThan(0.03), () => {
          const from = high(at).toVar(), out = vec2(l.x, l.y.negate()).div(max(l.z, 0.15)).mul(deep).mul(A.y).toVar(), dark = float(0).toVar(); for (const q of [0.15, 0.35, 0.6]) dark.assign(max(dark, high(at.add(out.mul(q))).sub(from).sub(q)));
          lit.assign(smoothstep(0.02, 0.22, dark).mul(0.8).oneMinus());
        });
      });
      const tile = stuff.tile(layer, at, [dx, dy]), color = tile.albedo.mul(B.xyz).mul(what.tint).toVar(), rough = max(tile.rough, B.w).toVar(), open = tile.ao.mul(what.open).toVar(), metal = C.x.toVar(), glow = what.glow.toVar(), calm = smoothstep(70, 16, dist).toVar();
      const nx = tile.normal.x.toVar(), ny = tile.normal.y.toVar();

      // ---- what the hand did
      const grey = luminance(color).toVar(), pixel = dist.mul(0.0011).toVar();
      If(wooden.and(join.notEqual(int(JOIN.ladder))), () => {
        // No two boards of a wall are of one tree. Old ones go grey, and all are darker where hands and rain reach them.
        color.mulAssign(r.z.sub(0.5).mul(0.5).add(1).mul(mix(vec3(1.05, 1, 0.94), vec3(0.95, 1, 1.05), r.y))); color.assign(mix(color, vec3(grey).mul(1.06), r.x.mul(0.3).add(broad.g.mul(0.25))));
        const side = min(s, s.oneMinus()).div(per).toVar(), tip = min(long, long.sub(2).abs()).toVar(), slack = r.x.mul(0.0014).add(0.0016), gap = smoothstep(slack.add(max(pixel, 0.0012)), slack.mul(0.5), min(side, tip)).mul(clamp(float(0.006).div(max(pixel, 0.006)), 0.25, 1)).toVar();
        const bevel = smoothstep(0.009, 0.002, side).mul(calm).mul(0.55); ny.addAssign(bevel.mul(select(s.lessThan(0.5), float(-1), float(1)))); color.mulAssign(gap.mul(0.86).oneMinus()); open.mulAssign(gap.mul(0.8).oneMinus()); rough.addAssign(gap.mul(0.2));
        // Two nails at each end of a board, set by eye, with a little rust below them.
        If(dist.lessThan(18).and(onRim.not()), () => {
          const spotAt = vec2(tip.sub(0.045).sub(fine.r.mul(0.006)), abs(s.sub(0.5)).sub(0.27).div(per)).toVar(), far = spotAt.length().toVar(), fade = smoothstep(18, 9, dist), head = smoothstep(0.0056, 0.0044, far).mul(fade).toVar(), ringed = smoothstep(0.016, 0.005, far).mul(fade).mul(head.oneMinus());
          color.mulAssign(mix(vec3(1), vec3(0.5, 0.36, 0.28), ringed)); color.assign(mix(color, vec3(0.16, 0.135, 0.12), head)); metal.assign(max(metal, head.mul(0.75))); rough.assign(mix(rough, 0.55, head)); nx.addAssign(spotAt.x.div(0.006).mul(head).mul(0.4)); ny.addAssign(head.mul(0.15));
        });
        // The frame stands before its boards and throws a line of shade on them.
        const lee = select(frame, smoothstep(0.15, 0.125, rim).mul(select(onRim, float(0), float(1))), float(0)); open.mulAssign(lee.mul(0.6).oneMinus()); lit.mulAssign(lee.mul(0.6).oneMinus()); color.mulAssign(select(onRim, vec3(0.8, 0.77, 0.74), vec3(1)));
      });
      If(join.equal(int(JOIN.slabs)), () => {
        const q = fract(v.uv.mul(2)).toVar(), e = min(min(q.x, q.x.oneMinus()), min(q.y, q.y.oneMinus())).mul(0.5).toVar(), chip = fine.b.mul(0.004).add(patch.g.mul(0.003)), gap = smoothstep(chip.add(max(pixel, 0.002)), chip.mul(0.4), e).toVar(), tone = hash33(ivec3(vec3(piece.add(4096), float(slot).add(9)).add(0.5))).x;
        color.mulAssign(tone.mul(0.26).add(0.87)); color.mulAssign(gap.mul(0.72).oneMinus()); open.mulAssign(gap.mul(0.7).oneMinus()); rough.addAssign(gap.mul(0.2));
      });
      If(join.equal(int(JOIN.cloth)), () => { const sag = sin(flat.x.mul(9).add(patch.r.mul(6))).mul(sin(flat.y.mul(7).add(patch.b.mul(6)))); nx.addAssign(sag.mul(0.06)); color.mulAssign(patch.g.sub(0.5).mul(0.22).add(1)); });
      // What is painted or worked into this block.
      lit.mulAssign(what.lit); color.assign(mix(color, what.over.xyz, what.over.w)); rough.assign(mix(rough, what.rough.x, what.rough.y)); metal.assign(mix(metal, what.metal.x, what.metal.y));
      // Slow change over the wall, dirt where it meets the ground, damp and green in the joints low down on stone.
      color.mulAssign(broad.r.sub(0.5).mul(0.34).add(patch.b.sub(0.5).mul(0.16)).add(1)); color.mulAssign(mix(vec3(1.04, 1, 0.95), vec3(0.97, 1, 1.03), broad.a));
      const foot = select(wall, v.seams.z, float(0)).mul(smoothstep(patch.r.mul(0.28).add(0.1), 0, inBlock.y)).toVar(); color.mulAssign(mix(vec3(1), vec3(0.56, 0.5, 0.42), foot.mul(0.85))); rough.assign(mix(rough, max(rough, 0.85), foot));
      const green = select(wooden.or(metal.greaterThan(0.5)).or(join.equal(int(JOIN.worked))), float(0), smoothstep(0.62, 0.86, broad.b.mul(0.5).add(patch.g.mul(0.3)).add(tile.height.oneMinus().mul(0.3)).add(foot.mul(0.25)))).mul(v.sky).mul(select(join.equal(int(JOIN.cloth)), float(0), float(0.75))).toVar();
      color.assign(mix(color, vec3(0.052, 0.064, 0.024).mul(fine.r.add(0.6)), green)); rough.assign(mix(rough, 0.95, green));

      if (cut) ladderFinish({ color, open, rough, metal, lean: what.lean }, join.equal(int(JOIN.ladder)), v.variant, wp, face, dist, noise);

      // ---- the block as a thing: its open edges are rounded by use
      const edge = vec4(inBlock.x, inBlock.x.oneMinus(), inBlock.y, inBlock.y.oneMinus()).toVar(), soft = fine.g.mul(0.012).add(patch.b.mul(0.012)).add(select(wooden, float(0.004), float(0.008))).toVar(), near = smoothstep(34, 14, dist).toVar(), bent = smoothstep(vec4(soft), vec4(0), edge).mul(v.edges).mul(near).toVar();
      const lean = T.mul(bent.y.sub(bent.x)).add(Bt.mul(bent.w.sub(bent.z))).toVar(), wornAt = max(max(bent.x, bent.y), max(bent.z, bent.w)).toVar(); color.assign(mix(color, mix(color, vec3(grey), 0.25).mul(1.22), wornAt.mul(0.75)));
      const along = select(turned, Bt, T), across = select(turned, T, Bt), normal = normalize(along.mul(nx.mul(calm)).add(across.mul(ny.mul(calm))).add(T.mul(what.bump.x)).add(Bt.mul(what.bump.y)).add(what.lean).add(face).add(lean.mul(0.85))).toVar(); if (cut) normal.mulAssign(select(frontFacing, float(1), float(-1)));
      rough.assign(clamp(rough.add(calm.oneMinus().mul(0.12)), 0.05, 1));

      if (cut) {
        const shutter = float(1).toVar(); this.d.lamps(color, rough, metal, part, shutter);
      }
      const dug = aim ? float(0).toVar() : undefined;
      this.d.dig(color, open, normal, rough, face, wp, patch, fine, dug);
      if (aim) { If(aim.lamp, () => { lit.mulAssign(hollowShade(nodes, L, own, wp, face, dug)); }); lit.assign(giveRelief(aim, lit)); }
      cell.sky.assign(v.sky); cell.lamp.assign(v.blockLight); cell.thin.assign(cut ? select(THIN.reduce((any: N, k) => any.or(v.block.equal(int(BLOCK[k]))), v.block.lessThan(int(0))), float(0.7), float(0)) : float(0)); cell.open.assign(open); cell.corner.assign(v.ao.oneMinus().mul(0.55)); cell.relief.assign(lit); cell.normal.assign(normal); cell.face.assign(cut ? face.mul(select(frontFacing, float(1), float(-1))) : face);
      cell.rough.assign(rough); cell.metal.assign(metal); cell.glow.assign(glow); cell.spark.assign(0);
      return vec4(max(color, vec3(0.002)), 1);
    })();
  }

  /** Blocks in the hand, on the ground and in the pack: the same pictures and motifs, without what belongs to a place in the land. */
  carried(at: BlockPlace): BlockPaint {
    const f = at.face, u = at.uv, axis = f.shiftRight(int(1)).toVar(), far = float(f.bitAnd(int(1))).oneMinus().toVar(), normal = vec3(float(axis.equal(int(0))), float(axis.equal(int(1))), float(axis.equal(int(2)))).mul(far.mul(2).sub(1)).toVar();
    const part = select(axis.equal(int(0)), vec3(far, u.y, u.x), select(axis.equal(int(1)), vec3(u.x, far, u.y), vec3(u.x, u.y, far))).toVar(), T = select(axis.equal(int(0)), vec3(0, 0, 1), vec3(1, 0, 0)).toVar(), Bt = select(axis.equal(int(1)), vec3(0, 0, 1), vec3(0, 1, 0)).toVar();
    const w = { block: int(at.block), variant: carriedFacing(int(at.block)), part, face: normal, uv: u, dx: at.dx, dy: at.dy, look: normal.negate().add(vec3(0.05, -0.3, 0.08)), time: this.d.nodes.time, awake: float(1), own: vec3(0), tangent: T, bitangent: Bt }, first = dress(w, false, null), second = dress(w, true, null);
    const both = (get: (d: typeof first) => N): N => get(first).add(get(second)), piece = select(second.piece.greaterThan(first.piece), second.piece, first.piece).toVar(), over = select(second.over.w.greaterThan(first.over.w), second.over, first.over).toVar(), tint = first.tint.mul(second.tint), bump = both((d) => d.bump), lean = both((d) => d.lean), glow = both((d) => d.glow);
    const block = select(piece.greaterThanEqual(int(0)), piece, int(at.block)).toVar(), slot = select(f.equal(int(2)), int(1), select(f.equal(int(3)), int(2), int(0))), A = this.read(block, slot, 0).toVar(), B = this.read(block, slot, 1).toVar(), C = this.read(block, slot, 2).toVar(), layer = int(A.x.add(0.5)), join = int(A.z.add(0.5)), wooden = join.equal(int(JOIN.boards)).or(join.equal(int(JOIN.frame))).toVar(), laid = first.lay.w.greaterThan(0.5).toVar(), upright = select(laid, first.lay.z.greaterThan(0.5), A.w.lessThan(0)).toVar(), swap = (a: N): N => select(upright, a.yx, a), way = (a: N): N => { const q = swap(a); return vec2(q.x, q.y.negate()).mul(A.y); };
    // What is cut in relief knows itself where in the photo it lies.
    const spot = select(laid, vec2(first.lay.x.mul(A.y), first.lay.y.negate().mul(select(abs(A.w).greaterThan(0.5), float(1).div(C.z), A.y))), way(u)).toVar();
    const g = swap(u).toVar(), per = max(abs(A.w), 1), s = fract(g.y.mul(per)).toVar(), t = this.d.stuff.tile(layer, spot, [way(at.dx), way(at.dy)]), gap = select(wooden, smoothstep(0.03, 0.01, min(s, s.oneMinus())), float(0)), tone = select(wooden, sin(floor(g.y.mul(per)).mul(12.9)).mul(0.12).add(1), float(1));
    const rim = min(min(u.x, u.x.oneMinus()), min(u.y, u.y.oneMinus())), worn = smoothstep(0.03, 0.005, rim).mul(0.12).add(1), color = mix(t.albedo.mul(B.xyz).mul(tint).mul(tone).mul(worn).mul(gap.mul(0.75).oneMinus()), over.xyz, over.w).toVar();
    const shine = max(glow.x, max(glow.y, glow.z)).toVar(), flat = vec2(dot(lean, T), dot(lean, Bt)), rub = select(second.rough.y.greaterThan(first.rough.y), second.rough, first.rough), bare = select(second.metal.y.greaterThan(first.metal.y), second.metal, first.metal);
    return { color: mix(color.div(MATTER), glow.div(max(shine, 1e-3)), clamp(shine, 0, 1)), rough: mix(max(t.rough, B.w), rub.x, rub.y), metal: mix(C.x, bare.x, bare.y), open: t.ao.mul(gap.mul(0.6).oneMinus()).mul(first.open).mul(second.open), glow: min(shine, 4), tilt: swap(vec2(t.normal.x, t.normal.y)).add(bump).add(flat) };
  }
  dispose(): void { this.table.dispose(); }
}
