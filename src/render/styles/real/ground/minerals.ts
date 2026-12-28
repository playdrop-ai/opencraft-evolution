/** Material overlays for solid resource blocks. The shader only evaluates
 * them where the world marks a seam, without changing the collision mesh. */
import type { Texture } from "three/webgpu";
import { MINERALS } from "../../../../world/matter";
import { TILES, type Stuff, type TileFacts, type TileName } from "../stuff";
import {
  If, Loop, abs, cameraPosition, clamp, dot, float, floor, fract, hash33, int, ivec3, max, min, mix,
  normalize, select, smoothstep, texture, vec2, vec3, type N,
} from "../tsl";
import { bits } from "./shape";
import type { SheetPixel } from "./sheets";

/** The seams of ore by the number of the mineral in the skin. The fourth is glowing crystal, which is drawn here (`prisms`) and has no picture. */
const SEAMS = {
  none: null, coal_ore: "ore_coal", copper_ore: "ore_copper", iron_ore: "ore_iron",
  glow_crystal: null, umbrite_ore: "ore_umbrite", gold_ore: "ore_gold", diamond_ore: "ore_diamond",
} as const satisfies Record<(typeof MINERALS)[number], TileName | null>;
export const ORES = MINERALS.map((key) => SEAMS[key]);
const COAL = MINERALS.indexOf("coal_ore"), COPPER = MINERALS.indexOf("copper_ore"), IRON = MINERALS.indexOf("iron_ore");
const CRYSTAL = MINERALS.indexOf("glow_crystal"), UMBRITE = MINERALS.indexOf("umbrite_ore");
const GOLD = MINERALS.indexOf("gold_ore"), DIAMOND = MINERALS.indexOf("diamond_ore");
/** A bed of crystals: numbers of the one that fills this place, and how far off its nearest neighbour begins, 0 at the gap between two. */
function prisms(at: N): { id: N; gap: N; offset: N } {
  const from = floor(at.sub(0.5)).toVar(), first = float(9).toVar(), second = float(9).toVar(), id = vec3(0).toVar(), offset = vec3(0).toVar();
  Loop({ start: int(0), end: int(8), name: "c" }, ({ c }: { c: N }) => {
    const box = from.add(vec3(c.bitAnd(int(1)), c.shiftRight(int(1)).bitAnd(int(1)), c.shiftRight(int(2)))).toVar(), r = hash33(ivec3(box.add(4096.5))).toVar(), to = box.add(r.mul(0.7).add(0.15)).sub(at).toVar();
    // Flat sides, not round ones: distance is taken along the axes of the crystal as much as straight.
    const far = max(max(abs(to.x), abs(to.y)), abs(to.z)).mul(0.6).add(to.length().mul(0.5)).sub(r.x.mul(0.16)).toVar();
    If(far.lessThan(first), () => { second.assign(first); first.assign(far); id.assign(r); offset.assign(to); }).ElseIf(far.lessThan(second), () => { second.assign(far); });
  });
  return { id, gap: second.sub(first).toVar(), offset };
}

interface Rock {
  color: N; rough: N; metal: N; open: N; glow: N;
}
interface Projection {
  uv: N; dx: N; dy: N; right: N; up: N;
}
interface Sample {
  A: Projection; move: N; patch: N; fine: N; calm: N; N0: N;
  wp: N; look: N; dist: N; share: N; words: N;
}

/** Apply the ore to the existing rock and return the change to its surface normal. */
export function mineralSurface(p: SheetPixel, maps: Stuff, noise: Texture, stone: Rock, sample: Sample): N {
  const { color, rough, metal, open, glow } = stone;
  const { A, move, patch, fine, calm, N0, wp, look, dist, share, words } = sample;
  // Minerals: seams that run through the rock from block to block, and end raggedly where the ore ends.
  const ore = int(bits(words.x, 23, 7)).toVar(), lean = vec3(0).toVar();
  // How far it is to where the mineral ends, in blocks, round at the corners. Over edges beyond which it goes on nothing is counted.
  const end = float(1).toVar(); If(ore.greaterThan(int(0)), () => {
    const past = (w: N, bit: number): N => float(bits(w, bit, 1)), q = vec2(min(share.x.add(past(words.x, 30)), share.x.oneMinus().add(past(words.x, 31))), min(share.y.add(past(words.z, 30)), share.y.oneMinus().add(past(words.z, 31)))).toVar();
    end.assign(float(0.5).sub(vec2(0.5).sub(q).max(0).length()));
  });
  If(ore.greaterThan(int(0)).and(ore.notEqual(int(CRYSTAL))), () => {
    const q = p.flat.toVar(), edge = end;
    const pick = (get: (f: TileFacts) => number): N => ORES.reduce((all: N, name, i) => (name ? select(ore.equal(int(i)), float(get(TILES[name])), all) : all), float(0)).toVar();
    const layer = pick((f) => f.layer), metres = pick((f) => f.metres), depth = pick((f) => f.depth), zero = pick((f) => f.zero), bare = pick((f) => f.metal ?? 0);
    const g2 = (v: N): N => v.div(metres), t = maps.tile(int(layer.add(0.5)), g2(A.uv.add(move)), [g2(A.dx), g2(A.dy)]), there = maps.facts(int(layer.add(0.5))).w;
    const run = abs(fract(q.y.mul(1.9).add(patch.r.mul(1.3)).add(fine.b.mul(0.35))).sub(0.5)).mul(2);
    // A broken line of ore sits in the rock. Preserve some contrast at
    // torch distance even when one photo texel covers several fragments.
    const core = smoothstep(0.012, 0.14, edge.add(fine.g.sub(0.5).mul(0.12))).toVar();
    const high = t.height.sub(zero).mul(depth).sub(smoothstep(0.31, 0.85, run).mul(0.007))
      .add(fine.r.sub(0.5).mul(0.009)).add(patch.g.sub(0.5).mul(0.01)).toVar();
    const grain = smoothstep(-0.0035, 0.001, high).mul(there).toVar();
    const coal = ore.equal(int(COAL)), copper = ore.equal(int(COPPER)), iron = ore.equal(int(IRON));
    const gold = ore.equal(int(GOLD)), diamond = ore.equal(int(DIAMOND)), gem = diamond.or(ore.equal(int(UMBRITE)));
    const quartz = prisms(q.mul(vec3(5.2, 6.8, 5.4)).add(patch.xyz.mul(1.8)).add(fine.xyz.mul(0.16)));
    const face = quartz.id.toVar(), crack = smoothstep(0.008, 0.055, quartz.gap).toVar();
    const cluster = smoothstep(0.42, 0.59, face.z.mul(0.47).add(patch.b.mul(0.25)).add(grain.mul(0.38))).mul(crack);
    const hit = core.mul(select(gem, cluster, grain.mul(crack.mul(0.42).add(0.58)))).toVar();
    const stain = smoothstep(-0.009, -0.001, high).mul(core);
    color.mulAssign(mix(vec3(1), vec3(0.52, 0.46, 0.41), stain.mul(0.78)));

    // Reflect a little sky colour inside a cut crystal. Its planes are fixed
    // to the rock, so only the glints travel as the player walks past it.
    const base = select(diamond, vec3(0.01, 0.60, 0.99), vec3(0.37, 0.045, 0.86));
    const local = quartz.offset;
    const side = vec2(dot(local, A.right), dot(local, A.up)).toVar();
    const point = select(abs(side.x).greaterThan(abs(side.y)), A.right.mul(side.x.sign()), A.up.mul(side.y.sign()));
    const plane = point.mul(0.48).add(A.right.mul(side.x.sign().mul(0.16))).add(A.up.mul(side.y.sign().mul(0.16)));
    const facet = normalize(N0.add(face.sub(0.5).mul(0.95)).sub(plane)).toVar();
    const fresnel = abs(dot(facet, look)).oneMinus().toVar();
    const halfway = normalize(look.add(A.up.mul(0.46)).sub(A.right.mul(0.58)).add(N0.mul(0.36)));
    const flash = smoothstep(0.85, 0.994, dot(facet, halfway)).toVar();
    const facets = dot(facet, vec3(0.49, 0.81, -0.26)).mul(0.35).add(0.4);
    const inside = mix(base.mul(0.13), base, clamp(facets.add(face.y.mul(0.32)).add(fresnel.mul(0.28)), 0, 1));
    const rim = smoothstep(0.12, 0.026, quartz.gap).mul(0.25).mul(facets);
    const cut = mix(inside, vec3(0.94, 1, 1), flash.mul(0.70).add(rim)).toVar();
    const tint = select(coal, vec3(0.016, 0.017, 0.022), select(copper, vec3(0.81, 0.23, 0.08),
      select(iron, vec3(0.65, 0.54, 0.49), vec3(1, 0.62, 0.056))));
    const vein = mix(t.albedo, tint, select(gold, float(0.75), float(0.52))).mul(face.r.mul(0.5).add(0.75));
    color.assign(mix(color, select(gem, cut, vein), hit));
    rough.assign(mix(rough, select(gem, t.rough.mul(0.14).add(0.08), t.rough.mul(0.44).add(0.16)), hit));
    metal.assign(bare.mul(hit).mul(0.55));
    open.assign(mix(open, t.ao.mul(0.75).add(0.25), hit));
    const tilt = A.right.mul(t.normal.x).add(A.up.mul(t.normal.y));
    lean.assign(select(gem, facet.sub(N0).add(tilt.mul(0.3)), tilt).mul(hit).mul(calm));
    const reflected = max(max(p.light.x, p.light.y), max(p.light.z, p.light.w));
    const glint = flash.mul(flash).mul(0.28).add(0.21);
    const light = smoothstep(0.03, 0.44, reflected);
    const returnLight = select(gold, tint.mul(0.011), select(iron, vec3(0.009, 0.014, 0.021), vec3(0)));
    glow.assign(select(gem, cut.mul(glint), returnLight).mul(hit).mul(light));
  });
  // Glowing crystal is no speckle on rock but a body of its own, like rock salt with a flame behind it: milky, broken into a few large
  // faces, bright where it is thin and deep red where it is thick, with cloudy veins inside and a dull crust. No line is drawn anywhere.
  If(ore.equal(int(CRYSTAL)), () => {
    const stone = color.toVar(), q = p.flat.toVar(), look = normalize(wp.sub(cameraPosition)).toVar(), inside = q.add(look.mul(0.09)).toVar();
    const at = (v: N, scale: number, off: number): N => texture(noise, v.xz.add(v.y.mul(vec2(0.71, 0.53))).mul(scale).add(off)).level(smoothstep(4, 30, dist).mul(3));
    const prism = prisms(vec3(q.x.add(q.y.mul(0.34)), q.y.mul(0.62), q.z.sub(q.y.mul(0.27))).mul(3.1).add(patch.xyz.mul(0.8))), face = prism.id.toVar(), body = at(inside, 0.11, 0.2).toVar(), veins = at(inside, 0.37, 0.6).toVar(), skinned = at(q, 1.9, 0.1).toVar();
    const facet = normalize(N0.add(face.sub(0.5).mul(1.1)).add(vec3(skinned.r, skinned.g, skinned.b).sub(0.5).mul(0.5))).toVar(), into = abs(dot(facet, look)).toVar();
    const thin = clamp(body.r.sub(0.5).mul(2.1).add(veins.g.sub(0.5).mul(0.9)).add(face.y.sub(0.5).mul(0.34)).add(into.sub(0.6).mul(0.3)).add(0.42), 0, 1).toVar(), crust = smoothstep(0.52, 0.74, skinned.a.mul(0.6).add(veins.b.mul(0.4))).toVar();
    color.assign(mix(mix(vec3(0.3, 0.12, 0.05), vec3(0.6, 0.38, 0.22), thin), vec3(0.46, 0.36, 0.28), crust.mul(0.6))); rough.assign(crust.mul(0.3).add(0.34)); metal.assign(0); open.assign(max(open, 0.7)); lean.assign(facet.sub(N0).mul(0.8));
    // Every crystal burns by itself, some hardly at all, and toward the gap between two of them it gets a little darker.
    const deep = smoothstep(0, 0.42, prism.gap).toVar(); open.mulAssign(deep.mul(0.25).add(0.75));
    glow.assign(mix(vec3(0.6, 0.06, 0.004), vec3(1, 0.42, 0.11), smoothstep(0.05, 0.9, thin)).mul(thin.mul(thin).mul(1.5).add(0.05)).mul(crust.mul(-0.55).add(1)).mul(face.x.mul(face.x).mul(1.9).add(0.12)).mul(deep.mul(0.25).add(0.75)));
    // It sits in pockets of the rock, whose ragged rim closes over it before the block ends. The rim itself glows a little, as thin stone does.
    const rim = end.sub(fine.r.mul(0.12)).sub(patch.g.mul(0.32)).add(0.14).sub(face.z.mul(0.14)).toVar();
    const glint = smoothstep(0.04, 0.34, prism.gap).mul(face.y.mul(0.78).add(0.22));
    glow.addAssign(vec3(1.0, 0.36, 0.042).mul(glint).mul(1.12));
    // The rock stands over them: at the rim they lie in its shade.
    const bare = smoothstep(0.0, 0.05, rim).toVar(), under = smoothstep(0.02, 0.24, rim).toVar(); open.mulAssign(mix(float(1), under.mul(0.7).add(0.3), bare)); glow.mulAssign(under.mul(0.72).add(0.28));
    color.assign(mix(stone, color.mul(under.mul(0.5).add(0.5)), bare)); glow.assign(mix(vec3(0.5, 0.11, 0.015).mul(smoothstep(-0.16, 0.0, rim).mul(0.22)), glow, bare)); rough.assign(mix(float(0.85), rough, bare)); lean.mulAssign(bare);
  });
  return lean;
}
