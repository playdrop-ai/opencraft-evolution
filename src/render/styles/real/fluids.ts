/** Water, glowspring and window glass. They look through the finished solid picture, so they can bend and tint it. */
import * as THREE from "three/webgpu";
import { BLOCK } from "../../../content/blocks";
import type { FrameNodes, TerrainVertex } from "../../types";
import type { Air } from "./air";
import type { Bounce } from "./light";
import { lava } from "./lava";
import { bits } from "./ground/shape";
import { lampLight, openSky, skyShare } from "./light";
import { ROWS, type LookTables } from "./looks";
import type { SunShadows } from "./shadows";
import type { Sky } from "./sky";
import type { Stuff } from "./stuff";
import type { View } from "./view";
import {
  Break, Fn, If, Loop, abs, attribute, clamp, cos, depthAt, dot, exp, float, fract, int, length, linear, max, min, mix, modelWorldMatrix, normalize, pixelNoise, pow, reflect, refract, screenCoordinate, screenUV, select, sin, smoothstep, step, texture, uint, uniformArray, varying,
  vec2, vec3, vec4, type N,
} from "./tsl";
import { MIRRORED_LIGHTS, type LightsOnWater } from "../../core/camps";
import { FAR_CORNERS } from "../../core/decode";
import { bedKeep, lampPeak } from "../../core/hush";

/**
 * Share of the light that the water itself sends back, linear: over a shelf two blocks deep, and over the deep. A clear lake
 * scatters two or three parts in a hundred, green first; what else one sees in it is the bed and the sky.
 */
export const SHELF = [0.0105, 0.03, 0.029] as const;
export const DEEP = [0.0035, 0.0125, 0.0125] as const;
/** Metres over which the bed is shown to fall away from the shore, and how many places are asked for that. */
const SHELF_WIDE = 3.2, SHELF_LOOKS = 8;

/** How far water is drawn on into the solid block at its shore. */
const INTO = 0.75;
/**
 * Where the water stands. The mesh ends at the squares of the blocks, the shore of this look does not (`body.ts`): it may lie
 * inside of them. So every side that has a full block beside it goes on a little way into that block, where the land hides it.
 * Read from the packed words and with sums alone, for the reason told in `decode.ts`.
 */
function waterPosition(v: TerrainVertex): N {
  const raw = attribute("position", "uvec4"), turn = int(bits(raw.y, 22, 3)), masks = raw.z.shiftRight(uint(16)), top = float(int(bits(raw.y, 16, 7)).equal(int(2)));
  const far = ([a, b]: readonly [number, number]): N => float(turn.equal(int(a)).or(turn.equal(int(b)))), solid = (i: number): N => float(bits(masks, 4 + i, 1)), u = far(FAR_CORNERS.u), w = far(FAR_CORNERS.v);
  return v.position.add(vec3(u.mul(solid(1)).sub(u.oneMinus().mul(solid(0))), 0, w.mul(solid(3)).sub(w.oneMinus().mul(solid(2)))).mul(top.mul(INTO)));
}

export interface FluidDeps {
  vertex: TerrainVertex; nodes: FrameNodes; sky: Sky; shadows: SunShadows; air: Air; view: View; looks: LookTables; noise: THREE.Texture; stuff: Stuff; bounce: Bounce | null;
  /** Finished solid picture and its depth. */
  solid: THREE.Texture; depth: THREE.Texture;
  /** Mirror the scene itself, not only the sky. */
  mirror: boolean;
  /** The camps across the water, for a tier that cannot mirror the scene. */
  lights: LightsOnWater | null;
  webgpu: boolean;
}

export class Fluids {
  readonly water: THREE.NodeMaterial;
  readonly glass: THREE.NodeMaterial;
  private readonly solid: N;
  private readonly depth: N;
  /** A place on the water, in the world. */
  private readonly at: N;

  constructor(private readonly d: FluidDeps) {
    this.solid = texture(d.solid); this.depth = texture(d.depth);
    const water = waterPosition(d.vertex); this.at = varying(modelWorldMatrix.mul(vec4(water, 1)).xyz, "v_waterWorld");
    const make = (name: string, node: N, position: N): THREE.NodeMaterial => {
      const m = new THREE.NodeMaterial(); m.name = name; m.positionNode = position; m.fragmentNode = node; m.lights = m.fog = false; m.toneMapped = false; m.side = THREE.DoubleSide; m.depthWrite = true; return m;
    };
    this.water = make("real-water", this.shadeWater(), water); this.glass = make("real-glass", this.shadeGlass(), d.vertex.position);
  }

  /** The picture to look through can lie elsewhere every frame. */
  through(t: THREE.Texture): void { this.solid.value = t; }

  private color(at: N): N { return this.solid.sample(at).level(0).rgb; }
  private metres(at: N): N { return this.d.view.metres(depthAt(this.depth, at, this.d.webgpu)); }

  /** Follows a mirrored ray across the picture. Returns vec4(colour, how sure). */
  private readonly trace: N = Fn(([from, dir, noise]: [N, N, N]) => {
    const { view } = this.d, found = vec4(0).toVar(), t = noise.mul(0.35).add(0.12).toVar(), last = float(0).toVar(), hit = float(0).toVar(), uvAt = vec2(0).toVar();
    const look = (s: N): N => { const p = view.now.mul(vec4(from.add(dir.mul(s)), 1)).toVar(); return vec3(p.x.div(p.w).mul(0.5).add(0.5), p.y.div(p.w).mul(-0.5).add(0.5), p.w); };
    Loop({ start: int(0), end: int(26), name: "r" }, () => {
      const p = look(t).toVar();
      If(p.z.lessThan(0.05).or(p.x.lessThan(0)).or(p.x.greaterThan(1)).or(p.y.lessThan(0)).or(p.y.greaterThan(1)), () => { Break(); });
      const gap = p.z.sub(this.metres(p.xy)).toVar();
      If(gap.greaterThan(0).and(gap.lessThan(t.sub(last).mul(1.6).add(0.35))), () => {
        const a = last.toVar(), b = t.toVar();
        for (let i = 0; i < 4; i++) { const m = a.add(b).mul(0.5).toVar(), q = look(m).toVar(), under = q.z.greaterThan(this.metres(q.xy)); a.assign(select(under, a, m)); b.assign(select(under, m, b)); }
        uvAt.assign(look(b).xy); hit.assign(1); Break();
      });
      last.assign(t); t.mulAssign(1.24); t.addAssign(0.12);
    });
    If(hit.greaterThan(0.5), () => {
      const e = min(uvAt, uvAt.oneMinus()), sure = smoothstep(0, 0.07, e.x).mul(smoothstep(0, 0.07, e.y));
      found.assign(vec4(this.color(uvAt), sure));
    });
    return found;
  });

  /**
   * The glowing lakes of Glasshollow. The light sits in the water, not on it: a hand's depth over wet stone hardly shines,
   * so the rim has no line; over the shelf it gathers to teal, and the deep swallows most of it again. Slow veins of light
   * part and meet below the surface, only here and there. What it sends out it does not need from outside, so it keeps its
   * colours in the dark, yet stays dim enough that the hall can mirror itself in it.
   */
  private spring(lie: N, deep: N, through: N, straight: N, a: N, c: N, t: N): N {
    const { noise } = this.d, w = (at: N): N => texture(noise, at);
    const drift = w(lie.mul(0.021).add(vec2(t.mul(0.0021), t.mul(-0.0016)))).toVar(), veinAt = lie.mul(0.05).add(drift.rg.mul(0.11)).add(vec2(t.mul(-0.0019), t.mul(0.0012))).toVar();
    const vein = pow(abs(w(veinAt).r.sub(w(veinAt.mul(1.3).add(0.47)).a)).mul(5.2).oneMinus().max(0), 3).mul(smoothstep(0.4, 0.66, w(lie.mul(0.017).add(0.21)).b.mul(0.7).add(a.g.mul(0.3)))).toVar();
    const water = max(deep, straight.mul(0.35)).add(a.g.sub(0.5).mul(0.9)).max(0).toVar(), wide = smoothstep(0.7, 4.2, water).toVar();
    const full = exp(through.mul(-0.42)).oneMinus().mul(smoothstep(0, 1.5, water.add(c.b.sub(0.5).mul(0.25)))).toVar();
    const body = mix(vec3(...linear("#35cfb4")), vec3(...linear("#0a4f6b")), wide).mul(mix(float(0.2), float(0.34), wide));
    return body.add(vec3(...linear("#5ff2d4")).mul(vein).mul(wide.mul(0.12).add(0.3))).mul(full);
  }

  private shadeWater(): N {
    const { vertex: v, nodes, sky, shadows, air, view, noise, mirror, bounce } = this.d;
    return Fn(() => {
      const wp = this.at.toVar(), eye = wp.sub(view.eye).toVar(), dist = length(eye).toVar(), dir = eye.div(dist).toVar(), z = dot(eye, view.worldRay(vec2(0.5)).normalize()).toVar();
      const top = v.face.equal(int(2)), spring = v.block.equal(int(BLOCK.glowspring)), falling = float(v.variant.bitAnd(int(8))).greaterThan(0), under = nodes.underwater, t = nodes.time;
      // Two sheets of small waves crossing, on a slow swell. Sides of falls run downward.
      const lie = select(top, wp.xz, vec2(wp.x.add(wp.z), wp.y.mul(0.45).add(t.mul(1.5)))).toVar();
      const w = (at: N): N => texture(noise, at);
      const height = (q: N): N => w(q.mul(vec2(0.13, 0.17)).add(vec2(t.mul(0.021), t.mul(0.013)))).r.mul(0.34).add(w(q.mul(0.29).add(vec2(t.mul(-0.031), t.mul(0.037))).add(0.31)).g.mul(0.13)).add(w(q.mul(0.83).add(vec2(t.mul(0.05), t.mul(-0.06)))).a.mul(0.05));
      const a = w(lie.mul(0.047).add(vec2(t.mul(0.011), t.mul(0.007)))).toVar(), c = w(lie.mul(0.31).add(vec2(t.mul(0.03), t.mul(-0.041)))).toVar();
      const calm = exp(dist.mul(-0.024)), e = max(dist.mul(0.006), 0.045).toVar(), h0 = height(lie).toVar(), gust = a.r.mul(1.5).add(0.25);
      const slope = vec2(h0.sub(height(lie.add(vec2(e, 0)))), h0.sub(height(lie.add(vec2(0, e))))).div(e).mul(0.42).mul(gust).toVar();
      slope.mulAssign(calm.mul(0.86).add(0.14));
      const n = select(top, normalize(vec3(slope.x, 1, slope.y)), normalize(v.normal.add(v.tangent.mul(slope.x)).add(vec3(0, slope.y, 0)))).toVar();
      const facing = dot(n, dir.negate()).toVar(), seen = n.mul(select(facing.lessThan(0), float(-1), float(1))).toVar();

      // What lies behind, bent by the waves. Fall back to the straight view when the bent one hits something in front.
      const bend = vec2(n.x.mul(view.toWorld.element(0).x).add(n.z.mul(view.toWorld.element(0).z)), n.z.mul(0.5)).mul(float(0.55).div(dist.max(1.5))).mul(0.32).toVar();
      const straight = max(this.metres(screenUV).sub(z), 0).toVar(), at = screenUV.add(bend.mul(clamp(straight, 0, 1))).toVar();
      at.assign(select(this.metres(at).lessThan(z), screenUV, at));
      const behind = this.metres(at).toVar(), through = max(behind.sub(z), 0).mul(dist.div(max(z, 0.05))).toVar(), floorAt = view.eye.add(view.worldRay(at).mul(behind)).toVar(), deep = max(wp.y.sub(floorAt.y), 0).toVar();
      const ground = this.color(at).toVar();

      const grain = pixelNoise(screenCoordinate.xy, view.frame), free = sky.lightColor.mul(sky.cloudShade(wp)).toVar(), sun = free.mul(shadows.visible(wp, vec3(0, 1, 0), grain, smoothstep(0.8, 1, v.sky))).toVar(), share = skyShare(v.sky.max(0.02)).toVar();
      const skyLight = openSky(sky, vec3(0, 1, 0)).mul(share).add(lampLight(v.blockLight)).toVar();
      const calmSky = max(sky.lightDir.y, 0).toVar(), falls = skyLight.add(sun.mul(calmSky)).div(Math.PI).toVar();
      // Water has no edges inside it: over a step of the bed its colour changes across a stride, not along a line.
      const eased = deep.min(9).toVar(), shore = float(0).toVar(), swing = grain.mul(Math.PI * 2).toVar(), wideAt = float(0.75).div(dist.max(2)).toVar();
      If(top.and(dist.lessThan(45)), () => {
        // Eight looks at places on the water around this one, up to three metres off, that turn from picture to picture: steadying makes a soft
        // disc of them. What comes up dry there tells how far the shore is, and the bed is shown to rise toward it as a beach does.
        const dry = float(0).toVar();
        for (let i = 0; i < SHELF_LOOKS; i++) {
          const far1 = Math.sqrt((i + 0.5) / SHELF_LOOKS) * SHELF_WIDE, turn = swing.add(i * 2.39996), spot = view.now.mul(vec4(wp.add(vec3(cos(turn).mul(far1), 0, sin(turn).mul(far1))), 1)).toVar();
          const q = clamp(vec2(spot.x.div(spot.w).mul(0.5).add(0.5), spot.y.div(spot.w).mul(-0.5).add(0.5)), 0.001, 0.999).toVar(), m = this.metres(q).toVar(), y = wp.y.sub(view.eye.y.add(view.worldRay(q).y.mul(m))).toVar();
          const known = step(0.1, spot.w).mul(step(abs(m.sub(spot.w)), 7)).toVar(); dry.addAssign(step(y, 0.03).mul(known)); eased.addAssign(select(known.lessThan(0.5), deep.min(9), y.clamp(0, 9)));
        }
        // How near dry land is: half of the looks end on it at the very edge, none a stride out. Six round one turning ring, so that hardly any grain is left.
        for (let i = 0; i < 6; i++) {
          const turn = swing.div(6).add((i * Math.PI) / 3), q = clamp(at.add(vec2(cos(turn).mul(0.6), sin(turn)).mul(wideAt).mul(i % 2 ? 0.7 : 1.1)), 0.001, 0.999).toVar(), m = this.metres(q).toVar();
          shore.addAssign(step(wp.y.sub(view.eye.y.add(view.worldRay(q).y.mul(m))), 0.02).mul(step(m.sub(z).abs(), 1.8)).div(6));
        }
        eased.divAssign(SHELF_LOOKS + 1); eased.assign(max(eased.add(a.b.add(c.g.mul(0.5)).sub(0.75).mul(1.1).mul(smoothstep(0.4, 1.6, eased))), 0));
        // The bed falls away by a whole block there; the eye is shown a shelf. Along a straight shore half of the looks are dry at its very edge.
        eased.mulAssign(pow(dry.mul(2 / SHELF_LOOKS).min(0.96).oneMinus(), 1.35));
      });
      // The way of the eye through the water follows the eased depth, or it would draw the edge of the bed again.
      const slant = through.add(0.1).div(deep.add(0.1)).clamp(1, 12), way = select(top, mix(eased.mul(slant), through, smoothstep(30, 45, dist)), through).toVar();
      // Fine brown silt lies on every bed, thin over the shelf. Slow water combs it into ripples, a hand apart, and pebbles
      // stand out of it.
      const closeBy = smoothstep(26, 8, dist).toVar(), ripple = float(0.56).toVar(), stones = float(0).toVar();
      If(closeBy.greaterThan(0.01).and(deep.lessThan(6)), () => {
        ripple.assign(sin(floorAt.x.mul(11).add(floorAt.z.mul(5)).add(w(floorAt.xz.mul(0.09)).level(0).r.mul(26))).mul(0.5).add(0.5)); stones.assign(smoothstep(0.54, 0.76, w(floorAt.xz.mul(0.47)).level(dist.mul(0.08).add(0.8)).b));
      });
      const silt = smoothstep(0.15, 1.2, deep).mul(0.3).mul(stones.mul(closeBy).mul(0.4).oneMinus()).mul(top.select(1, 0)).mul(nodes.hush.mul(-0.5).add(1)).mul(select(spring, float(0.3), float(1)));
      ground.assign(mix(ground, vec3(0.17, 0.142, 0.098).mul(falls).mul(exp(deep.mul(-0.12))).mul(a.g.mul(0.3).add(0.85)).mul(mix(float(1), ripple.mul(0.5).add(0.72), closeBy)), silt));
      ground.mulAssign(stones.mul(closeBy).mul(smoothstep(0.1, 0.5, deep)).mul(0.14).oneMinus());
      // Bright nets of light on a shallow bed, wide and slow at a depth, fine and quick at the shore.
      const bright = float(0).toVar();
      If(dist.lessThan(60).and(deep.lessThan(9)).and(sun.g.greaterThan(0.01)), () => { bright.assign(sky.net(floorAt, t).add(sky.net(floorAt.mul(2.1), t.mul(1.6)).mul(0.5).mul(smoothstep(2.2, 0.4, deep)))); });
      ground.mulAssign(float(1).add(bright.mul(1.9).mul(smoothstep(0.08, 0.6, deep)).mul(exp(deep.mul(-0.3))).mul(smoothstep(60, 22, dist)).mul(clamp(sun.g.div(max(free.g, 1e-3)), 0, 1)).mul(sky.night.oneMinus())));

      // How much of the bed shows is the same in all styles. Silt makes it a little more here and a little less there; red goes first,
      // and blue a little before green, for hardly a lake is without a leaf in it.
      const kept = bedKeep(eased, way).pow(a.g.mul(0.3).add(0.85)).toVar(), absorb = vec3(kept.pow(1.75), kept, kept.pow(1.16)).toVar();
      const glow = select(spring, this.spring(lie, deep, through, straight, a, c, t), vec3(0));
      // The little light that clear water sends back by itself: olive green over a shelf, a dark blue green over the deep.
      const reach = max(eased, way.mul(0.3)).add(a.g.sub(0.5).mul(0.8)).toVar(), own = mix(vec3(...SHELF), vec3(...DEEP), smoothstep(0.7, 4.4, reach)).toVar();
      // Light wanders sideways in water, so a shadow on it is only half as deep as on land. By night a lake is darker than its
      // shore: what little falls in does not come back.
      const still = sky.night.mul(nodes.hush.oneMinus()).toVar(), murk = own.mul(still.mul(-0.7).add(1)).mul(falls.add(free.sub(sun).mul(calmSky).mul(0.4 / Math.PI).mul(smoothstep(0.5, 0.95, v.sky))).add(openSky(sky, vec3(0, 1, 0)).mul(smoothstep(0.02, 0.4, v.sky)).mul(0.06))).mul(select(spring, float(0.12), float(1)));
      // The bed of a glowing lake lies in its brightest light. Seen from the dark hall it must not outshine the water itself.
      ground.mulAssign(select(spring, mix(float(0.62), float(0.26), smoothstep(0.1, 1.6, deep)), float(1)));
      const body = ground.mul(absorb).add(murk.mul(absorb.g.oneMinus())).add(glow).toVar();

      // Mirror: the scene where the ray finds it, the sky elsewhere.
      const r = reflect(dir, seen).toVar(); r.y.assign(select(top, max(r.y.abs(), 0.015), r.y)); r.assign(normalize(r));
      // In a canyon the water sees a strip of sky between two walls. The walls stand higher the less sky reaches the water.
      const wall = v.sky.oneMinus().mul(1.15).sub(0.1).toVar(), rock = vec3(...linear("#8a5a45")).mul(openSky(sky, vec3(0, 0.3, 0)).mul(share.mul(0.6).add(0.12)).add(sky.lightColor.mul(max(sky.lightDir.y, 0)).mul(0.1).mul(smoothstep(0.1, 0.5, v.sky)))).div(Math.PI);
      const clear = smoothstep(wall.sub(0.14), wall.add(0.2), r.y.add(a.g.sub(0.5).mul(0.3))).mul(smoothstep(0.02, 0.3, v.sky)).toVar(), seenAt = vec4(0).toVar();
      if (mirror) If(under.lessThan(0.5).and(dist.lessThan(110)), () => { seenAt.assign(this.trace(wp.add(n.mul(0.03)), r, grain)); });
      // The sky is only asked for clouds where the mirror shows it.
      const heaven = sky.haze(r, float(0.025)).toVar();
      If(seenAt.w.lessThan(0.97).and(clear.greaterThan(0.02)), () => { const puffs = sky.cloudsPlain(r).toVar(); heaven.assign(mix(heaven, puffs.xyz, puffs.w)); });
      heaven.assign(air.dimSky(heaven, r));
      const around = mix(rock, heaven, clear).toVar();
      // Where the picture does not hold what is mirrored, ask the blocks themselves.
      if (bounce) If(seenAt.w.lessThan(0.97).and(dist.lessThan(60)).and(under.lessThan(0.5)).and(top), () => {
        const m = bounce.mirrored(wp.add(vec3(0, 0.06, 0)), r, float(44), grain, () => smoothstep(0.35, 0.8, v.sky)).toVar();
        around.assign(mix(around, mix(heaven.mul(smoothstep(0.0, 0.12, v.sky)), m.xyz, m.w), bounce.share.mul(smoothstep(60, 40, dist))));
      });
      heaven.assign(mix(around, seenAt.xyz, seenAt.w).add(lampLight(v.blockLight).mul(select(spring, float(0.012), float(0.12)))));
      const fresnel = float(0.02).add(pow(clamp(facing.abs().oneMinus(), 0, 1), 5).mul(0.98)).mul(mix(float(0.88), float(1), calm)).toVar();
      // The sun's own mirror image. The waves that a pixel can no longer hold widen it with distance into a road of light.
      const half = normalize(sky.lightDir.sub(dir)).toVar(), nh = clamp(dot(seen, half), 0, 1).toVar(), tight = mix(float(0.022), float(0.0011), calm).toVar(), nv = max(facing.abs(), 0.04), nl = max(dot(seen, sky.lightDir), 0.03);
      const back = float(0.02).add(pow(clamp(dot(half, dir.negate()).oneMinus(), 0, 1), 5).mul(0.98)).toVar(), glint = tight.div(pow(nh.mul(nh).mul(tight.sub(1)).add(1), 2).mul(Math.PI)).mul(back).div(nv.mul(nl.add(nv)).mul(2)).mul(nl);
      const color = mix(body, heaven, fresnel).add(sun.mul(min(glint, 40)).mul(step(0, dot(seen, sky.lightDir)))).toVar();
      // Glitter: single small facets that catch the sun for a blink, around its path on the water.
      const fleck = w(lie.mul(2.9).add(vec2(t.mul(0.07), t.mul(-0.05)))).a.mul(w(lie.mul(4.1).add(vec2(t.mul(-0.06), t.mul(0.083)))).a).toVar(), path = pow(nh, 110);
      color.addAssign(sun.mul(smoothstep(0.4, 0.52, fleck)).mul(path).mul(step(0, sky.lightDir.y)).mul(top.select(1, 0)).mul(smoothstep(90, 30, dist)).mul(back.mul(20)));

      // Without a mirror of the scene, the camps on the far bank still lay their road over the ripples: a flame is found
      // wherever a wave is tilted right, and the warm wall behind it in a wider, fainter patch.
      if (this.d.lights) {
        const fires: N = uniformArray(this.d.lights.spots, "vec4");
        If(sky.night.greaterThan(0.2).and(spring.not()).and(top).and(under.lessThan(0.5)), () => {
          Loop({ start: int(0), end: int(MIRRORED_LIGHTS), name: "f" }, ({ f }: { f: N }) => {
            const fire = fires.element(f), to = fire.xyz.sub(wp).toVar(), h = normalize(normalize(to).sub(dir)), ripple = normalize(vec3(n.x.mul(2.2), n.y, n.z.mul(2.2))), rh = clamp(dot(ripple, h), 0, 1).toVar();
            const lobe = (w: number): N => { const q = rh.mul(rh).mul(w - 1).add(1); return float(w * w).div(q.mul(q)); };
            color.addAssign(vec3(1.0, 0.46, 0.13).mul(fire.w).mul(lobe(0.0016).mul(0.62).add(lobe(0.012).mul(0.18))).mul(fresnel.mul(1.6).add(0.05).min(1)).mul(smoothstep(0.2, 0.7, sky.night)));
          });
        });
      }

      // Foam only where water breaks: churned white where it falls, and a few flakes that have drifted off from there.
      const churn = select(falling.or(top.not()), smoothstep(0.4, 0.8, w(vec2(lie.x.mul(0.6), lie.y.mul(0.35))).g.mul(0.7).add(c.r.mul(0.4))).mul(0.75), float(0)).toVar();
      // Along a shore small waves run up and leave a thin lace of bubbles, that breaks, thins out and comes again.
      const lace = float(0).toVar();
      If(top.and(spring.not()).and(under.lessThan(0.5)).and(shore.greaterThan(0.01).or(eased.lessThan(0.5))).and(dist.lessThan(45)), () => {
        const swash = sin(t.mul(0.9).add(a.r.mul(19))).mul(0.5).add(0.5).toVar(), line = swash.mul(0.09).add(0.09), run = smoothstep(line.add(0.09), line, eased).mul(smoothstep(line.sub(0.1), line.sub(0.02), eased).mul(0.7).add(0.3));
        const thread = (q: number, wide: number): N => smoothstep(wide, wide * 0.15, abs(w(lie.mul(q).add(vec2(t.mul(0.02), t.mul(-0.017)))).g.sub(w(lie.mul(q * 1.37).add(0.33)).r))); 
        // The front of the last wave is a seam of bubbles a few hands wide, thick here and gone there; behind it lies a net that the water draws back.
        const wavy = w(lie.mul(0.071).add(vec2(t.mul(0.004), 0))).toVar(), reach = clamp(wavy.r.sub(0.3).mul(1.5).add(swash.mul(0.35)), 0.1, 1).toVar(), holes = w(lie.mul(0.33)).g.mul(0.55).add(w(lie.mul(0.87).add(0.4)).r.mul(0.45)).toVar();
        // In a straight line with `shore`, which is grainy: only so do the pictures of a moment add up to a soft edge.
        const seam = shore.mul(2.1).min(1).mul(reach).mul(smoothstep(0.4, 0.6, holes).mul(0.9).add(0.1));
        lace.assign(max(seam.mul(0.85), run.mul(max(thread(1.1, 0.14), thread(2.3, 0.15).mul(0.7))).mul(swash.mul(0.35).add(0.4)).mul(smoothstep(0.35, 0.6, a.b.add(c.g.mul(0.3))))).mul(smoothstep(45, 25, dist)));
      });
      churn.assign(max(churn, lace));
      const white = skyLight.add(sun.mul(max(sky.lightDir.y, 0))).mul(0.62 / Math.PI);
      color.assign(mix(color, white, clamp(churn, 0, 1)));

      // From below: a bright round window straight up, a mirror of the deep around it.
      If(under.greaterThan(0.5), () => {
        const bent = refract(dir, seen, float(1.33)).toVar(), open = step(0.01, dot(bent, bent)), window = sky.full(normalize(bent.add(vec3(0, 1e-3, 0))), float(1)).mul(share).min(vec3(30));
        const rim = pow(clamp(facing.abs().oneMinus().mul(1.45), 0, 1), 4);
        color.assign(mix(vec3(0.02, 0.075, 0.07).mul(skyLight.mul(0.12)), mix(window, this.color(at), step(0.4, screenDepthShare(straight))), open.mul(rim.oneMinus())));
      });
      // The crust lives on lava only. Ordinary water pays for none of its texture reads or cell searches.
      If(v.block.equal(int(BLOCK.lava)), () => { color.assign(lava(noise, wp, top, t)); });
      return vec4(max(air.see(color, wp, view.eye, z, lampPeak(v.blockLight)), vec3(0)), 1);
    })();
  }

  private shadeGlass(): N {
    const { vertex: v, sky, air, view, looks, noise, bounce, shadows, stuff } = this.d;
    return Fn(() => {
      const wp = v.worldPosition.toVar(), eye = wp.sub(view.eye).toVar(), dist = length(eye).toVar(), dir = eye.div(dist).toVar(), z = dot(eye, view.worldRay(vec2(0.5)).normalize());
      const wave: N = texture(noise, v.uv.mul(0.17)).toVar(), f = fract(v.uv), n = normalize(v.normal.add(v.tangent.mul(wave.r.sub(0.5).mul(0.014))).add(v.bitangent.mul(wave.a.sub(0.5).mul(0.014)))).toVar();
      n.mulAssign(select(dot(n, dir).greaterThan(0), float(-1), float(1)));
      const tint = texture(looks.ramp, vec2(wave.g.mul(0.35).add(0.6), float(v.block.mul(3)).add(0.5).div(ROWS))).level(0).rgb, amber = v.block.equal(int(BLOCK.amber_glass));
      const at = screenUV.add(vec2(wave.r.sub(0.5), wave.a.sub(0.5)).mul(select(amber, float(0.016), float(0.0016)))), back = this.color(select(this.metres(at).lessThan(z), screenUV, at));
      // Lead strips and a deeper tint toward the rim, where the pane is seen through its length.
      const rim = min(min(f.x, f.x.oneMinus()), min(f.y, f.y.oneMinus())), strip = select(amber, max(smoothstep(0.035, 0.02, rim), smoothstep(0.022, 0.012, abs(f.x.add(f.y).sub(1).mul(0.707)))), smoothstep(0.03, 0.018, rim)).toVar();
      const base = openSky(sky, n).mul(skyShare(v.sky)).add(lampLight(v.blockLight)).toVar(), r = reflect(dir, n).toVar();
      if (bounce) { const g = bounce.gather(wp, n, n).toVar(); base.assign(mix(base, g.xyz, g.w)); }
      const sun = sky.lightColor.mul(shadows.visible(wp, n, pixelNoise(screenCoordinate.xy, view.frame), smoothstep(0.86, 0.99, v.sky))), lit = clamp(dot(n, sky.lightDir).abs(), 0, 1);
      const edge = pow(clamp(dot(n, dir).abs().oneMinus(), 0, 1), 5).mul(0.94).add(0.05), mirror = mix(base.div(Math.PI), sky.clear(r).mul(skyShare(v.sky)), 0.6);
      const pass = select(amber, tint.mul(tint).mul(1.7).add(0.04), mix(vec3(0.93), tint, 0.22));
      const clear = mix(back.mul(pass), mirror, edge).add(tint.mul(sun).mul(lit).mul(0.012)), metal = vec3(0.05, 0.047, 0.043).mul(base.add(sun.mul(lit)));
      // Ice is no pane: frost, cracks and bubbles of the photo lie in a cold, clear body, and below them the same once more, deeper.
      const layer = float(stuff.layer("ice")), wide = stuff.facts(layer).x, lie = select(v.normal.y.abs().greaterThan(0.5), wp.xz, vec2(select(v.normal.x.abs().greaterThan(0.5), wp.z, wp.x), wp.y.negate())).toVar();
      const slip = select(v.normal.y.abs().greaterThan(0.5), dir.xz, vec2(select(v.normal.x.abs().greaterThan(0.5), dir.z, dir.x), dir.y.negate())).div(max(dot(v.normal, dir).abs(), 0.25)).mul(0.13), face = stuff.tile(layer, lie.mul(wide)), under = stuff.tile(layer, lie.add(slip).mul(wide).add(vec2(0.37, 0.61)));
      const bright = (c: N): N => smoothstep(0.1, 0.5, dot(c, vec3(0.3, 0.5, 0.2))), frost = clamp(bright(face.albedo).add(bright(under.albedo).mul(0.35)), 0, 1).toVar(), all = base.add(sun.mul(lit)).toVar(), deepIn = max(this.metres(at).sub(z), 0).min(4).toVar();
      const n2 = normalize(n.add(v.tangent.mul(face.normal.x.mul(0.5))).add(v.bitangent.mul(face.normal.y.mul(0.5)))), edge2 = pow(clamp(dot(n2, dir).abs().oneMinus(), 0, 1), 5).mul(0.94).add(0.03).mul(frost.mul(-0.7).add(1)), look = reflect(dir, n2), shine = mix(base.div(Math.PI), sky.clear(look).mul(skyShare(v.sky)), 0.7);
      const kept = exp(vec3(1.7, 0.85, 0.62).mul(deepIn.add(0.15)).negate()).mul(0.62), body = mix(vec3(0.075, 0.15, 0.19), vec3(0.12, 0.2, 0.235), wave.g).mul(all).div(Math.PI).mul(kept.oneMinus()).add(back.mul(kept));
      const ice = mix(mix(body, vec3(0.62, 0.68, 0.73).mul(all).div(Math.PI), frost.mul(0.82)), shine, edge2);
      return vec4(max(air.see(select(v.block.equal(int(BLOCK.ice)), ice, mix(clear, metal, strip)), wp, view.eye, z, lampPeak(v.blockLight)), vec3(0)), 1);
    })();
  }

  dispose(): void { this.water.dispose(); this.glass.dispose(); }
}
/** Near things above the surface stay visible from below; beyond that the window shows the sky. */
const screenDepthShare = (gap: N): N => smoothstep(60, 20, gap);
