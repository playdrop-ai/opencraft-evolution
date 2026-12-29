/** Everything after the solid world is drawn: soft occlusion, air, see-through things, steadying, glow, exposure, film. */
import * as THREE from "three/webgpu";
import type { RenderContext, StyleOutput } from "../../types";
import type { Ridges } from "./ridges";
import { WATER_GONE, clearSky, landEnd, hushCover } from "../../core/hush";
import type { Air } from "./air";
import type { BounceVolume } from "./bounce";
import { sunOnBed } from "./caustics";
import { LEAK, cloudGap, shadeTakes, sunnyShare, type Look } from "./cloud-beams";
import type { SunShadows } from "./shadows";
import type { Sky } from "./sky";
import { develop, nightSight, placed, stepAt, stopsOf, surroundings } from "./film";
import { isLand, readWay, sunIn, type View } from "./view";
import { EVEN, flameWhite, flamesRule, lightOfAll } from "./white";
import {
  Break, Fn, If, Loop, abs, acos, clamp, cos, cross, dot, exp, exp2, float, floor, fract, depthAt, hash33, int, ivec3, length, log2, luminance, max, min, mix, normalize, pixelNoise, pow, screenCoordinate, screenUV, select, sign, sin,
  smoothstep, step, texture, uint, uniform, vec2, vec3, vec4, type N,
} from "./tsl";

// Downsample by 4, then 2 and 2. The first 5x5 footprint covers a 4x4
// output cell, so we can skip allocating and drawing a half-size copy.
const GLOW_STEPS = 3;
/** Share of the lift for deep shade (`film.ts`) that is left in the evening, and inside the ground at every hour. By night the open land gets none. */
const LATE = 0.45, BELOW = 0.4;
/**
 * Share of all light that glass, or the eye itself, scatters: close around its source, and over some fifty pixels. First by day, then where the
 * pupil stands wide open. A point gives up as much as it gets of its surroundings, so the picture as a whole grows no brighter.
 */
const NEAR_VEIL = [0.006, 0.012] as const, WIDE_VEIL = [0.006, 0.008] as const;
/** Brightness on the screen at which half of the light is taken back into black: by day and inside the ground, and in a night outside. */
const BLACK = 0.009, BLACK_NIGHT = 0.00375;
type Quad = THREE.QuadMesh;
/** What is left of the open-air mist under a high sun. */
export const NOON_MIST = 0.12;
/** Share of the beams of a low sun that a thick cloud holds back. The rest comes through its thin places, which the maps do not tell apart. */
const CLOUDED = 0.85;
/** Share of the last picture that steadying keeps: where the picture stands still, and where it moves by two pixels or more. */
const REST = 0.93, MOVE = 0.72;
/**
 * Pixels beside a window of three by three that steadying also asks where a lamp's shadow is soft. With the steps of `lotAt` (even.ts) the numbers of these 21 lie nowhere more than 0.072 apart,
 * and those of the nine alone up to 0.135: a place that sees a fourteenth of its flame has a lit one among them in every picture.
 */
export const FURTHER = [[2, 1], [-1, 2], [-2, -1], [1, -2], [1, 2], [-2, 1], [-1, -2], [2, -1], [1, 3], [-3, 1], [-1, -3], [3, -1]] as const;
/**
 * Light that the last picture had beyond even those, as a share of white on the screen: up to `SPARE` it is only a look that was rare, and `LINGER` of it stays for the next picture. Twice as
 * much, in light or in colour, is a change and goes at once and altogether. So the front of a shadow that walks by is softer over three pixels, by less than a third of its depth, and after
 * them no more than a tenth is left, half of it for two pictures. Light so faint that all of it could be a rare look takes a fifth of a second to go. Behind the shadow nothing is left: what was
 * darker is never spared.
 */
const SPARE = 0.04, LINGER = 0.75;
/**
 * Metres over which things take soft light from each other, and steps of the short walk toward the sun. No more than a hand's reach: what whole blocks do
 * to each other is followed from wall to wall already, and counted twice it draws soot into every corner.
 */
const OCCLUDES = 0.65, CONTACT = 14;
/** The same where no light is followed, and nothing else tells of a wall nearby. */
const OCCLUDES_ALONE = 1.5;
const COMPACT = { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat };

/** `compact`: eleven bits a channel, no alpha, half the memory. Enough for everything but the steadied picture. */
function picture(name: string, depthBuffer = false, compact = false): THREE.RenderTarget {
  const t = new THREE.RenderTarget(1, 1, { ...(compact ? COMPACT : { type: THREE.HalfFloatType }), depthBuffer, generateMipmaps: false, colorSpace: THREE.LinearSRGBColorSpace });
  t.texture.name = name; t.texture.wrapS = t.texture.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}
function pass(name: string, node: N, extra: (m: THREE.NodeMaterial) => void = () => undefined): Quad {
  const m = new THREE.NodeMaterial(); m.name = `real-${name}`; m.fragmentNode = node; m.depthTest = m.depthWrite = false; m.fog = m.lights = false; m.toneMapped = false;
  extra(m); const q = new THREE.QuadMesh(m); q.name = m.name; return q;
}

/** Seconds the exposure moves on in one frame at the most. After a stutter it goes on from where it was, and pays nothing back. */
const LONGEST = 1 / 30;
/**
 * How much faster than life the exposure moves, `age` seconds after a new place, an hour slept through or a switch of
 * style. The first picture there may be half empty, so it starts at nine times and slows down without a step.
 */
export const haste = (age: number): number => 1 + 8 * Math.max(0, 1 - age / 2.5) ** 2;

/** Exposure in log light. A one-stop change settles gently. The first
 * torch in a mine can change the light by six stops in one frame. */
export function stepExposure(was: N, wish: N, dt: N): N {
  const closing = wish.lessThan(was);
  const stops = abs(log2(wish.div(was)));
  const rate = select(closing, mix(float(2.6), float(9), smoothstep(1, 3, stops)), mix(float(1.4), float(5), smoothstep(0.3, 2.4, stops)));
  // After the pupil has moved, keep a sudden burst of light from erasing
  // the picture. Allow one stop, then gradually limit larger lags.
  const lag = stops.mul(clamp(dt.mul(rate), 0, 1).oneMinus()).toVar();
  const excess = max(lag.sub(1), 0).toVar(), shoulder = select(closing, float(0.15), float(0.65));
  const left = lag.sub(excess.mul(excess).div(excess.add(shoulder)));
  return wish.mul(exp2(select(closing, left, left.negate())));
}

export class Post {
  /** Solid world: colour, the part of it that is soft light, and with steadying the way that bodies have gone by themselves. */
  readonly main: THREE.RenderTarget;
  /** Solid world with occlusion, air and sky, and depth. See-through things are drawn over it. */
  readonly scene: THREE.RenderTarget;
  /** A copy from before that, for water and glass to look through. With steadying, the older of its two pictures lends its place. */
  private readonly solid: THREE.RenderTarget;
  /** Where that copy is this frame. */
  seen: (t: THREE.Texture) => void = () => undefined;
  private readonly compact: boolean;
  readonly steady: boolean;
  /** Occlusion, and the share of the far haze that lies in the sun (`cloud-beams.ts`), smoothed. As they are drawn, with all their grain, they only pass through `lend`. */
  private readonly shaded: THREE.RenderTarget;
  private readonly shadedSize = uniform(new THREE.Vector2(1, 1));
  private readonly history: [THREE.RenderTarget, THREE.RenderTarget] = [picture("real-history-0"), picture("real-history-1")];
  /** Size of the last picture. For one frame after a change of resolution it is not that of the new one. */
  private readonly oldSize = uniform(new THREE.Vector2(1, 1));
  private readonly glow: THREE.RenderTarget[] = [];
  private readonly meter: [THREE.RenderTarget, THREE.RenderTarget] = [picture("real-meter-0"), picture("real-meter-1")];
  private readonly quads: { quad: Quad; target: () => THREE.RenderTarget | null }[] = [];
  private readonly tex: Record<string, N> = {};
  private readonly dt = uniform(0); private readonly fresh = uniform(1); private readonly glowSize = uniform(new THREE.Vector2(1, 1));
  /**
   * What the camera is set to: the exposure that fits the light in the open, and how far the picture itself may move it,
   * down and up. Set each frame.
   */
  readonly setting = uniform(new THREE.Vector3(1, 0.5, 2));
  readonly windowLight = uniform(0);
  private readonly peak: N;
  /** Mist is lit in its own passes. Without them a cave has no glow in its air, and the film opens the shadows instead. */
  readonly misty: boolean;
  private readonly mist = picture("real-mist");
  private readonly mistSize = uniform(new THREE.Vector2(1, 1));
  private mistQuads: [Quad, Quad] | null = null;
  private extras = true;
  private flip = 0;
  /** The meter keeps its own order: a new place asks it several times in one frame. */
  private meterFlip = 0;
  private age = 0;
  private readonly q: Record<"ao" | "aoSoft" | "lit" | "copy" | "still" | "down" | "meter" | "film", Quad>;

  constructor(private readonly ctx: RenderContext, private readonly view: View, sky: Sky, private readonly air: Air, shadows: SunShadows, bounce: BounceVolume | null, private readonly ridges?: Ridges) {
    this.steady = ctx.quality.post;
    this.misty = this.steady && ctx.caps.backend === "webgpu" && !ctx.quality.mobile && ctx.quality.tier !== "low";
    this.peak = ctx.caps.hdr ? uniform(3.2) : 1;
    const compact = this.compact = ctx.caps.backend !== "webgpu" || ctx.renderer.hasFeature("rg11b10ufloat-renderable");
    this.scene = picture("real-scene", true, compact); this.solid = picture("real-solid", false, compact);
    // Water writes its own depth over the bed, and what floats on it has to be found again where the water was.
    if (this.steady) { this.scene.depthTexture = new THREE.DepthTexture(1, 1, THREE.FloatType); this.scene.depthTexture.name = "real-over"; }
    this.main = new THREE.RenderTarget(1, 1, { count: this.steady ? 3 : 2, type: THREE.HalfFloatType, generateMipmaps: false, colorSpace: THREE.LinearSRGBColorSpace, depthTexture: new THREE.DepthTexture(1, 1, THREE.FloatType) });
    const way = this.main.textures[2] as THREE.Texture | undefined; if (way) { way.name = "way"; way.format = THREE.RGFormat; way.minFilter = way.magFilter = THREE.NearestFilter; }
    if (compact) for (const t of this.main.textures.slice(0, 2)) { t.type = COMPACT.type; t.format = COMPACT.format; }
    this.main.textures[0].name = "output"; this.main.textures[1].name = "soft"; this.main.depthTexture!.name = "real-depth";
    this.shaded = new THREE.RenderTarget(1, 1, { type: THREE.UnsignedByteType, format: THREE.RGFormat, depthBuffer: false, generateMipmaps: false }); this.shaded.texture.name = "real-ao";
    if (this.steady) for (let i = 0; i < GLOW_STEPS; i++) this.glow.push(picture(`real-glow-${i}`, false, compact));
    this.meter[0].setSize(1, 1); this.meter[1].setSize(1, 1);
    this.q = this.build(sky, bounce, ridges);
    if (ridges) this.quads.push({ quad: ridges.quad, target: () => this.behind });
    if (this.misty) this.buildMist(sky, shadows, bounce);
  }

  /** Light caught by mist and dust between the eye and the ground, walked on a coarser grid with a turning offset. */
  private buildMist(sky: Sky, shadows: SunShadows, bounce: BounceVolume | null): void {
    const { view } = this, { nodes } = this.ctx, STEPS = 14, REACH = 72;
    const cast = pass("mist", Fn(() => {
      // The first pass only uses the top left of the next full-size history frame.
      const uv = screenCoordinate.xy.div(this.mistSize).toVar();
      const look = this.look(uv, this.read("depth", uv).x.toVar()), { dir, metres } = look, end = min(metres, float(REACH)).toVar();
      const jump = pixelNoise(screenCoordinate.xy, view.frame).toVar(), light = vec3(0).toVar(), keep = float(1).toVar(), last = float(0).toVar();
      const c = dot(dir, sky.lightDir), hg = (g: number): N => float((1 - g * g) / (4 * Math.PI)).div(pow(c.mul(-2 * g).add(1 + g * g), 1.5)), phase = hg(0.72).mul(0.6).add(hg(0.1).mul(0.4)).toVar();
      // Below ground the maps miss casters far to the side and above: only a high sun may send shafts down there, and only
      // where some sky can be seen at all, or the air of a closed cave would shine in daylight.
      const inside = float(1).sub(this.air.openness).toVar(), shafts = max(this.air.openness, smoothstep(0.2, 0.45, sky.lightDir.y).mul(smoothstep(0.01, 0.12, this.air.openness))).toVar();
      // The sun stands behind the curtain of the Hush: where that hangs, no light of the evening comes through the mist.
      const veiled = hushCover(nodes, dir).mul(0.94).oneMinus().toVar(), beam = this.shafts(uv, jump, look, 14, sky).toVar();
      // The mist lies in the same shade of the clouds as the ground below it.
      const gap = cloudGap(sky), lit = (p: N): N => mix(float(LEAK), float(1), gap(p));
      // The moon is too weak to draw rays: they would fall from an empty sky.
      const moon = sky.night.mul(nodes.hush.oneMinus()).mul(-0.85).add(1).toVar();
      const low = smoothstep(0.55, 0.08, sky.lightDir.y).toVar(), thickNear = float(0.0037).sub(inside.mul(0.001));
      // Mist belongs to low light and to caves. Under a high sun it would only lay grey over a clear day, and devices
      // without these passes would show the sunnier picture.
      const hazy = max(low, max(inside, nodes.hush)).mul(1 - NOON_MIST).add(NOON_MIST).toVar(), wet = this.air.water.wet(dir).toVar(), tint = mix(vec3(1), this.air.water.tint, wet).toVar();
      Loop({ start: int(0), end: int(STEPS), name: "s" }, ({ s }: { s: N }) => {
        const k = float(s).add(jump).div(STEPS), t = end.mul(k.mul(k).mul(0.6).add(k.mul(0.4))).toVar(), step1 = t.sub(last).toVar(), p = view.eye.add(dir.mul(t)).toVar(); last.assign(t);
        const drift: N = texture(sky.noise, p.xz.mul(0.013).add(vec2(nodes.time.mul(0.004), p.y.mul(0.021)))).level(0);
        const pool = exp(max(p.y.sub(41), 0).mul(-0.16)).mul(drift.r.mul(1.6).sub(0.35).clamp(0, 1)).mul(low.mul(0.026).add(0.0018));
        const thick = pool.add(0.0008).mul(hazy).add(inside.mul(0.0017)).add(nodes.hush.mul(this.air.outside).mul(drift.g.mul(0.006)).mul(smoothstep(9, 24, t))).mul(wet.mul(5).add(1)).toVar();
        const sun = sky.lightColor.mul(shadows.quick(p, float(1))).mul(lit(p)).mul(phase).mul(shafts).mul(veiled).mul(moon).toVar(), all = vec3(sky.up.mul(0.08).mul(this.air.openness)).toVar();
        if (bounce) { const g = bounce.around(p).toVar(); all.assign(mix(all, g.xyz.div(4 * Math.PI).mul(1.6), g.w)); }
        const pass1 = exp(thick.mul(step1).negate()).toVar();
        light.addAssign(sun.add(all).mul(keep).mul(pass1.oneMinus()).mul(mix(vec3(1), vec3(0.34, 0.2, 0.46), nodes.hush)).mul(tint)); keep.mulAssign(pass1);
      });
      light.addAssign(beam.mul(keep));
      if (bounce) light.addAssign(this.motes(dir, metres, sky, shadows, bounce, inside.mul(0.9).add(low.mul(0.35)), shafts.mul(lit(view.eye))));
      if (bounce?.lampsApart) light.addAssign(bounce.halo(view.eye, dir, end).mul(thickNear).div(4 * Math.PI));
      // Under water the mist only adds its light: how far a diver sees is settled in air.ts, the same as in all styles.
      return vec4(light, mix(keep, float(1), wet));
    })());
    const px = vec2(1).div(this.mistSize), metresAt = (at: N): N => view.metres(this.read("depth", at).x);
    const soft = pass("mist-soft", Fn(() => {
      // Match depth to the centre of each mist sample, including our own.
      const z = metresAt(screenUV).toVar(), sum = vec4(0, 0, 0, 1e-4).toVar(), all = float(1e-4).toVar();
      for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
        const q = screenUV.add(vec2(x, y).mul(px)), w = exp(abs(metresAt(q).sub(z)).div(z).mul(-14));
        sum.addAssign(this.lent(q, this.mistSize).mul(w)); all.addAssign(w);
      }
      return sum.div(all);
    })());
    this.mistQuads = [cast, soft]; this.quads.push({ quad: cast, target: () => this.behind }, { quad: soft, target: () => this.mist });
  }

  /**
   * The last hand's width of shadow, which the maps are too coarse for: a short walk toward the light over the picture, for
   * every pixel that the light gets to. Pebbles, blades and the feet of things stand on the ground by it. 1 lit, 0 in shade.
   * `at`, `d`: the pixel and its stored depth. `sun`: share of that light in what the shade will be laid on. `land`: whether this is the bent land.
   */
  private contact(at: N, d: N, world: N, z: N, sky: Sky, sun: N, land: N): N {
    const { view } = this, lit = float(1).toVar();
    If(z.lessThan(38).and(z.greaterThan(0.75)).and(sun.greaterThan(0.004)), () => {
      const far = clamp(z.mul(0.055), 0.22, 1.1).toVar(), jump = pixelNoise(screenCoordinate.xy.add(17), view.frame).toVar(), from = view.now.mul(vec4(world, 1)).toVar(), to = view.now.mul(vec4(world.add(sky.lightDir.mul(far)), 1)).toVar();
      If(to.w.greaterThan(0.1), () => {
        const slack = z.mul(0.0011).add(0.0025).toVar(), px = vec2(1).div(view.size).toVar(), perMetre = view.planes.x.div(z.mul(z)).toVar();
        // Depth comes from whole pixels. Under a low sun the walk stays so close to flat ground that half a pixel of it, seen aslant, reaches above
        // the ray, and the ground lay in a shade of its own. So whatever shades a pixel has to stand off the plane of that pixel, on the side
        // of the light. The plane goes on from the nearer neighbours. Where both lie far off, as beside a blade, it faces the eye.
        // Beyond the border of the picture there is none.
        const bend = float(0).toVar(), lean = (step: N): N => {
          const last = at.sub(step), next = at.add(step), a = d.sub(this.read("depth", last).x).toVar(), b = this.read("depth", next).x.sub(d).toVar(); a.assign(select(min(last.x, last.y).lessThan(0), b, a)); b.assign(select(max(next.x, next.y).greaterThan(1), a, b));
          const least = select(abs(a).lessThan(abs(b)), a, b).toVar(); bend.assign(max(bend, abs(a.sub(b)))); return select(abs(least).lessThan(perMetre.mul(z).mul(0.05)), least, float(0)).toVar();
        };
        const slope = vec2(lean(vec2(px.x, 0)), lean(vec2(0, px.y))).mul(view.size).toVar(), plane = (q: N): N => d.add(dot(q.sub(at), slope)), on = (p: N): N => vec2(p.x.div(p.w).mul(0.5).add(0.5), p.y.div(p.w).mul(-0.5).add(0.5));
        // A leaf can have its light from behind, and does not shade itself either. But the last row of a floor before a wall takes the plane of the wall for
        // its own, and seems to have its light from behind too: that way round the plane counts only where the pixels on all sides lie in it.
        const front = plane(on(to).sub(view.shift)).greaterThan(view.depth(to.w)).toVar(), side = select(front, float(1), float(-1)).toVar(), sure = front.or(bend.lessThan(slack.mul(perMetre).mul(0.1))).toVar();
        Loop({ start: int(0), end: int(CONTACT), name: "h" }, ({ h }: { h: N }) => {
          const k = float(h).add(jump).add(0.15).div(CONTACT).toVar(), p = mix(from, to, k.mul(k.mul(0.6).add(0.4))).toVar(), q = on(p).toVar();
          If(q.x.lessThan(0).or(q.y.lessThan(0)).or(q.x.greaterThan(1)).or(q.y.greaterThan(1)), () => { Break(); });
          q.subAssign(view.shift); const met = this.read("depth", q).x.toVar(), under = p.w.sub(view.metres(met)).toVar(), off = plane(clamp(floor(q.mul(view.size)), vec2(0), view.size.sub(1)).add(0.5).mul(px)).sub(met).mul(side);
          If(under.greaterThan(slack.add(far.mul(k).mul(0.03))).and(under.lessThan(far.mul(0.22).add(0.05))).and(sure.not().or(off.greaterThan(slack.mul(perMetre)))), () => {
            // A blade or a twig is open on both sides. It shades what lies right behind it, and not a hand's width as a stone does.
            const beside = (x: number): N => p.w.sub(view.metres(this.read("depth", q.add(vec2(x, 0).mul(px))).x)).lessThan(slack), slim = beside(2.5).and(beside(-2.5));
            // Bent land is made of flat pieces, which would hide behind each other and draw black specks on a sunny slope. Its own shade is in the maps.
            const self = land.and(isLand(this.read("way", q)));
            If(slim.not().or(under.lessThan(slack.add(0.02))).and(self.not()), () => { lit.assign(smoothstep(0.7, 1, k)); Break(); });
          });
        });
        lit.assign(mix(lit, float(1), max(smoothstep(26, 38, z), smoothstep(1.7, 0.8, z))));
      });
    });
    return lit;
  }

  /** Dust that hangs in the light: a few shells around the eye, each cell of a shell holding one speck at most. */
  private motes(dir: N, end: N, sky: Sky, shadows: SunShadows, bounce: BounceVolume, share: N, shafts: N): N {
    const { view } = this, { nodes } = this.ctx, sum = vec3(0).toVar();
    If(share.mul(nodes.hush.oneMinus()).greaterThan(0.02), () => {
      [1.3, 2.3, 3.9, 6.4].forEach((t, i) => {
        If(end.greaterThan(t), () => {
          const p = view.eye.add(dir.mul(t)).toVar(), q = p.div(t * 0.11).add(vec3(nodes.time.mul(0.05), nodes.time.mul(-0.018).add(i * 7.3), nodes.time.mul(0.031))).toVar(), r = hash33(ivec3(floor(q).add(4096))).toVar();
          const speck = smoothstep(0.042, 0.0, length(fract(q).sub(0.5).sub(r.sub(0.5).mul(0.6)))).mul(step(0.72, r.x)).toVar();
          If(speck.greaterThan(0.01), () => {
            const g = bounce.mote(p).toVar(), sun = sky.lightColor.mul(shadows.quick(p, float(0))).mul(shafts);
            sum.addAssign(g.xyz.mul(g.w).div(4 * Math.PI).mul(0.9).add(sun.mul(0.03)).mul(speck).mul(r.y.mul(0.8).add(0.3)));
          });
        });
      });
    });
    return sum.mul(share).mul(nodes.hush.oneMinus());
  }

  /** The line of sight through a point of the picture. `d`: the depth that is stored there. */
  private look(at: N, d: N): Look {
    const { view } = this, ray = view.worldRay(at).toVar(), long = length(ray).toVar(), dir = ray.div(long).toVar(), metres = view.metres(d).mul(long).toVar();
    return { eye: view.eye, dir, metres, beyond: select(d.greaterThanEqual(1), float(1), landEnd(this.ctx.nodes, length(dir.xz).mul(metres))).toVar() };
  }

  /**
   * Beams of a low sun between crowns, mountains and clouds. The shadow maps end after some thirty metres, but the picture knows
   * where the sky is open around the sun, and the maps of the clouds know where those stand, also beside the picture: a walk
   * toward the sun counts how much of the way is free. Returns light to add.
   */
  private shafts(at: N, jitter: N, { dir, metres, beyond }: Look, taps: number, sky: Sky): N {
    const { view, air } = this, { nodes } = this.ctx, out = vec3(0).toVar(), s = view.now.mul(vec4(view.eye.add(sky.lightDir.mul(900)), 1)).toVar(), low = this.beams;
    If(low.greaterThan(0.004).and(s.w.greaterThan(1)), () => {
      const sun = vec2(s.x.div(s.w).mul(0.5).add(0.5), s.y.div(s.w).mul(-0.5).add(0.5)).toVar(), off = max(abs(sun.x.sub(0.5)), abs(sun.y.sub(0.5))), seen = smoothstep(0.95, 0.52, off).toVar();
      If(seen.greaterThan(0.004), () => {
        const way = sun.sub(at).toVar(), wide = vec2(way.x.mul(view.size.x.div(view.size.y)), way.y).toVar(), long = length(wide).toVar(), open = float(0).toVar(), all = float(0).toVar();
        way.mulAssign(min(float(0.62).div(max(long, 1e-3)), 1));
        // What is straight in the picture is straight across the directions too.
        const first = view.worldRay(at).toVar(), turn = view.worldRay(at.add(way)).sub(first).toVar(), clear = (to: N): N => sky.maps.hides(to).mul(CLOUDED).oneMinus(), shines = clear(sky.lightDir).toVar();
        Loop({ start: int(0), end: int(taps), name: "tap" }, ({ tap }: { tap: N }) => {
          const k = jitter.add(float(tap)).div(taps).toVar(), w = float(1.25).sub(k).toVar(), to = normalize(first.add(turn.mul(k))).toVar(), d = this.read("depth", clamp(at.add(way.mul(k)), 0.002, 0.998)).x.toVar();
          // Far land under the horizon is where beams fall, if the sun itself is clear. What stands up before the sky parts them at any distance, a mountain as well as a trunk.
          open.addAssign(select(d.lessThan(1), step(90, view.metres(d)).mul(smoothstep(0.05, 0, to.y)).mul(shines), clear(to)).mul(w)); all.addAssign(w);
        });
        // The glow before the sky stands in the sky already, and far land goes over into it without a step.
        const share = open.div(all).toVar(), near = exp(long.mul(-3.4)).mul(0.9).add(0.1), deep = mix(exp(metres.mul(-0.012)).oneMinus(), float(0.16), max(beyond, smoothstep(95, 200, metres)));
        out.assign(sky.lightColor.mul(0.1).mul(share.mul(share)).mul(near).mul(deep).mul(low).mul(seen).mul(air.outside).mul(nodes.hush.oneMinus()).mul(hushCover(nodes, dir).mul(0.94).oneMinus()).mul(air.water.wet(dir).oneMinus()));
      });
    });
    return out;
  }
  /** Strength of the beams of this hour. */
  readonly beams = uniform(0);

  private source(name: string, t: THREE.Texture): N { return (this.tex[name] ??= texture(t)); }
  private read(name: string, at: N): N { return name === "depth" || name === "over" ? vec4(depthAt(this.tex[name], at, this.ctx.caps.backend === "webgpu"), 0, 0, 1) : this.tex[name].sample(at).level(0); }
  /**
   * Reads what the last `lend` drew, as if it had a picture of its own. `at`: 0 to 1 over the `size` that is in use.
   * Clamp to texel centres so filtering cannot touch the unused part, even at odd sizes.
   */
  private lent(at: N, size: N): N { return this.read("lent", clamp(at.mul(size), vec2(0.5), size.sub(0.5)).div(this.view.size)); }

  private build(sky: Sky, bounce: BounceVolume | null, ridges?: Ridges): Post["q"] {
    const occludes = bounce ? OCCLUDES : OCCLUDES_ALONE, followed: N = bounce ? bounce.share : float(0);
    const { view, air } = this, depthTex = this.main.depthTexture!, blank = this.scene.texture;
    if (this.misty) {
      this.source("mistSoft", this.mist.texture);
      // Things in front of the ground get the share of mist that lies before them.
      // Each mist ray stops at the land. A reed before the sea is thinner than that: with the
      // mist of the sea on it, it would come and go along its length. So the four nearest looks are asked how far they went.
      air.mist = { at: (metres) => Fn(() => {
        const small = this.mistSize, p = screenUV.mul(small).sub(0.5).toVar(), f = fract(p).toVar(), own = view.metres(this.read("depth", screenUV).x).toVar(), sum = vec4(0).toVar(), all = float(0).toVar();
        for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
          const q = floor(p).add(vec2(x + 0.5, y + 0.5)).div(small).toVar(), z = view.metres(this.read("depth", q).x).toVar(), m = this.read("mistSoft", q).toVar(), k = clamp(metres.div(max(min(z, float(72)), 0.05)), 0, 1).toVar();
          const w = (x ? f.x : f.x.oneMinus()).mul(y ? f.y : f.y.oneMinus()).mul(exp(abs(z.sub(own)).div(own).mul(-6)).add(1e-3)).add(1e-6).toVar(); sum.addAssign(vec4(m.xyz.mul(k), pow(max(m.w, 1e-3), k)).mul(w)); all.addAssign(w);
        }
        return sum.div(all);
      })() };
    }
    this.source("depth", depthTex); this.source("color", this.main.textures[0]); this.source("soft", this.main.textures[1]); this.source("aoSoft", this.shaded.texture); this.source("lent", this.behind.texture);
    if (this.steady) { this.source("way", this.main.textures[2]); this.source("over", this.scene.depthTexture!); }
    // three makes one input of two that hold the same texture while a shader is written. The last picture begins with one of its own,
    // or it would be the new picture for ever, and nothing would be steadied.
    this.source("scene", this.scene.texture); this.source("old", this.history[1].texture); this.source("from", blank); this.source("still", blank); this.source("meterOld", this.meter[0].texture); this.source("meterNow", this.meter[1].texture);
    this.source("tiny", blank);
    // The same trap in the film: the picture and its soft copy have to be two textures from the start. While both began as one, the film took every point for
    // its own surroundings, pressed the shade flat and had no veil at all. This copy, an eighth of the picture, never changes its place.
    if (this.steady) this.source("around", this.glow[1].texture);
    const rawAt = (at: N): N => this.read("depth", at).x, metresAt = (at: N): N => view.metres(rawAt(at));
    const px = vec2(1).div(view.size);

    // Depth comes from whole pixels. A point rebuilt from between two of them would lie off its own surface, and flat ground
    // would shade itself in stripes, so every position is moved to the pixel its depth was read from.
    const whole = (u: N): N => floor(u.mul(view.size)).add(0.5).mul(px);
    // Occlusion at half size. Two planes through the line of sight turn from picture to picture; in each the half circle over
    // the ground is cut into 32 slices, and whatever stands near covers those between its front and its back. So a blade of
    // grass hides the little that a blade hides, and light still comes in behind it: a horizon would call it a wall.
    const ao = pass("ao", Fn(() => {
      // (Drawn into the corner of a larger picture, whose own size says nothing here.)
      const at = whole(screenCoordinate.xy.div(this.shadedSize).sub(px.mul(0.25))).toVar(), z = metresAt(at).toVar(), out = float(1).toVar();
      If(z.lessThan(90), () => {
        const p = view.place(at, z).toVar(), l = view.place(at.sub(vec2(px.x, 0)), metresAt(at.sub(vec2(px.x, 0)))).toVar(), r = view.place(at.add(vec2(px.x, 0)), metresAt(at.add(vec2(px.x, 0)))).toVar();
        const t = view.place(at.sub(vec2(0, px.y)), metresAt(at.sub(vec2(0, px.y)))).toVar(), b = view.place(at.add(vec2(0, px.y)), metresAt(at.add(vec2(0, px.y)))).toVar();
        const dx = select(abs(r.z.sub(p.z)).lessThan(abs(p.z.sub(l.z))), r.sub(p), p.sub(l)), dy = select(abs(t.z.sub(p.z)).lessThan(abs(p.z.sub(b.z))), t.sub(p), p.sub(b));
        const n = normalize(cross(dx, dy)).toVar(), toEye = normalize(p).negate().toVar(), turn = pixelNoise(screenCoordinate.xy, view.frame).toVar(), jump = fract(turn.mul(7.13).add(0.37)).toVar(), open = float(0).toVar();
        // Never wider than a quarter of the picture.
        const reach = clamp(float(occludes).div(z.mul(view.spread.y).mul(2)), 0.006, 0.26).toVar(), start = p.add(n.mul(z.mul(0.0012).add(0.0015))).toVar();
        for (let d = 0; d < 2; d++) {
          const a = turn.add(d).mul(Math.PI / 2), line = vec2(cos(a), sin(a)).toVar(), along = vec3(line.x, line.y.negate(), 0).toVar(), flat = along.sub(toEye.mul(dot(along, toEye))).toVar(), axis = normalize(cross(flat, toEye)).toVar();
          const inPlane = n.sub(axis.mul(dot(n, axis))).toVar(), lean = acos(clamp(dot(inPlane, toEye).div(max(length(inPlane), 1e-4)), -1, 1)).mul(sign(dot(flat, inPlane))).toVar(), hidden = uint(0).toVar();
          for (const side of [1, -1]) for (let s = 0; s < 6; s++) {
            const k = jump.add(s).div(6), q = whole(at.add(line.mul(vec2(view.size.y.div(view.size.x), 1)).mul(reach).mul(side).mul(k.mul(k).add(0.012)))).toVar(), v = view.place(q, metresAt(q)).sub(start).toVar(), far = length(v).toVar();
            // Bodies are taken to be a hand deep, and thicker the further off they stand.
            const back = v.sub(toEye.mul(far.mul(0.25).add(0.16)));
            const angle = (w: N): N => clamp(acos(clamp(dot(w, toEye).div(max(length(w), 1e-4)), -1, 1)).mul(side).sub(lean).div(Math.PI).add(0.5), 0, 1);
            const f = angle(v).toVar(), g = angle(back).toVar(), lo = min(f, g).toVar(), wide = min(floor(max(f, g).sub(lo).mul(32).add(0.5)), 32).toVar(), from = uint(min(floor(lo.mul(32)), 31)).toVar();
            // Beyond the reach it counts less and less, by chance, so that nothing ends along a line.
            If(wide.greaterThan(0.5).and(far.lessThan(float(occludes).mul(fract(jump.mul(3.7).add(s * 0.618 + d * 0.31)).mul(0.6).add(0.9)))), () => { hidden.assign(hidden.bitOr(uint(0xffffffff).shiftRight(uint(float(32).sub(wide))).shiftLeft(from))); });
          }
          // Ones in a word.
          const c = hidden.sub(hidden.shiftRight(uint(1)).bitAnd(uint(0x55555555))).toVar(); c.assign(c.bitAnd(uint(0x33333333)).add(c.shiftRight(uint(2)).bitAnd(uint(0x33333333)))); c.assign(c.add(c.shiftRight(uint(4))).bitAnd(uint(0x0f0f0f0f)));
          open.addAssign(float(c.mul(uint(0x01010101)).shiftRight(uint(24))).div(32).oneMinus());
        }
        out.assign(mix(open.div(2), float(1), smoothstep(60, 90, z)));
      });
      // The second number of this picture is for the far air: how much of the haze on this look lies in the sun. It needs as few pixels, and the same soft hand after it. All of it where nobody asks.
      return vec4(out, sunnyShare(sky, this.look(at, rawAt(at).toVar()), air.outside, pixelNoise(screenCoordinate.xy.add(9), view.frame)), 0, 1);
    })());
    const aoSoft = pass("ao-soft", Fn(() => {
      const z = metresAt(screenUV).toVar(), sum = vec2(0).toVar(), all = float(1e-4).toVar();
      for (let y = -1; y <= 2; y++) for (let x = -1; x <= 2; x++) {
        const q = screenUV.add(vec2(x - 0.5, y - 0.5).mul(px).mul(2)), w = exp(abs(metresAt(q).sub(z)).div(z).mul(-60)); sum.addAssign(this.lent(q, this.shadedSize).xy.mul(w)); all.addAssign(w);
      }
      return vec4(sum.div(all), 0, 1);
    })());

    const mountains = (at: N): N => this.lent(at, ridges!.size);
    const lit = pass("lit", Fn(() => {
      const at = screenUV.toVar(), d = rawAt(at).toVar(), ray = view.worldRay().toVar(), out = vec3(0).toVar();
      // Where two nets of the land meet, a point of sky can show between them. What lies above and below it at one distance closes it.
      If(d.greaterThanEqual(1), () => {
        const over = rawAt(screenUV.sub(vec2(0, px.y))).toVar(), under = rawAt(screenUV.add(vec2(0, px.y))).toVar(), a = view.metres(over), b = view.metres(under);
        If(max(over, under).lessThan(1).and(abs(a.sub(b)).lessThan(min(a, b).mul(0.12))), () => { at.addAssign(vec2(0, px.y)); d.assign(under); });
      });
      If(d.greaterThanEqual(1), () => {
        const dir = normalize(ray).toVar(); out.assign(sky.full(dir, float(1)));
        ridges?.blend(out, float(1), mountains);
        out.assign(air.behind(out, dir));
        out.assign(mix(out, air.between(view.eye.add(dir.mul(40)), view.eye, float(0)).xyz, air.water.wet(dir)));
        // Lit mist is nearer than the sky, so it comes after everything that dims the sky.
        if (air.mist) { const m = air.mist.at(float(200)).toVar(); out.assign(out.mul(m.w).add(m.xyz)); }
      }).Else(() => {
        const z = view.metres(d).toVar(), world = view.eye.add(ray.mul(z)), color = this.read("color", at).rgb.toVar(), sunny = vec3(0).toVar(), wet = air.water.wet(ray).toVar();
        if (this.steady) {
          const soft = this.read("soft", at).rgb.toVar(), share = this.read("aoSoft", at).x.toVar(), tint = soft.div(max(luminance(soft), 1e-4)).clamp(0, 2).toVar(), way = this.read("way", at).toVar(), sun = sunIn(way).toVar();
          // Of what is not soft light a short shadow takes the share of the sun. Lamps, glowing things and mirrored light keep theirs.
          // It goes as one number: taken colour by colour, a leaf in the shade kept only the blue of its shine.
          const direct = max(color.sub(soft), vec3(0)).toVar(), reached = this.contact(at, d, world, z, sky, sun, isLand(way).toVar());
          // Light bounces inside corners too, so occlusion keeps a little of the surface colour.
          color.assign(direct.mul(sun.mul(reached.oneMinus()).oneMinus()).add(soft.mul(mix(vec3(share), vec3(1), clamp(tint.mul(share.oneMinus()).mul(0.16), 0, 1)))));
          sunny.assign(direct.mul(sun).mul(reached));
        }
        // Under water the same nets of light run over the bed that show from above. Waves gather the sun and nothing else: the shade of a cave, a lamp and what glows stay as they are,
        // and so does what a diver holds. The sun also loses its red on the way down.
        If(wet.greaterThan(0.01).and(z.greaterThan(0.7)).and(world.y.lessThan(air.water.surface)), () => {
          // (Without steadying no pixel says what of its light is the sun's. All that is not soft stands for it: lamps are soft light there, but what glows by itself ripples with the rest.)
          if (!this.steady) sunny.assign(max(color.sub(this.read("soft", at).rgb), vec3(0)));
          // A cloud lets light through but no beam, and dust between the eye and the bed softens what is far off.
          const net = float(1).toVar(), strong = air.water.caustics(world.y).toVar();
          If(strong.greaterThan(0.004).and(luminance(sunny).greaterThan(1e-5)).and(z.lessThan(WATER_GONE)), () => {
            const cloud = max(sky.cloudShade(world), 0.4).toVar(), room = bounce?.lampsApart ? mix(float(1), air.water.room, bounce.share) : float(1);
            strong.mulAssign(cloud.sub(0.4).div(cloud.mul(0.6)));
            If(strong.greaterThan(0.004), () => {
              net.addAssign(sunOnBed(sky, this.ctx.nodes.time, { at: world, level: air.water.surface, room, outside: air.water.outside, flows: air.water.flows, soft: z.mul(view.spread.y.div(view.size.y).add(0.004)), pairs: this.steady }).sub(1).mul(strong));
            });
          });
          color.addAssign(sunny.mul(air.water.sunk(world.y).mul(net).sub(1)).mul(smoothstep(0.7, 1.3, z)).mul(wet));
        });
        // Where a mountain stands behind the end of the drawn land the air leaves its place to it, or bare haze would shine through between the two.
        const end = ridges ? landEnd(this.ctx.nodes, length(world.xz.sub(view.eye.xz))).toVar() : null, free = ridges ? clearSky(this.ctx.nodes).mul(wet.oneMinus()).toVar() : null;
        const hid = ridges ? ridges.cover(free.mul(step(0.001, end)), mountains) : float(0);
        out.assign(air.see(max(color, vec3(0)), world, view.eye, z, float(0), true, hid));
        if (ridges) ridges.blend(out, end.mul(free), mountains);
      });
      if (this.steady) {
        const look = this.look(at, d), open = air.outside.mul(air.water.wet(look.dir).oneMinus()).mul(clearSky(this.ctx.nodes));
        // Haze is as bright under a cloud as beside it. Here it gives back what the clouds keep from it, before hills as before the sky.
        out.assign(shadeTakes(out, sky, look, open, this.read("aoSoft", at).y));
        if (!this.misty) out.addAssign(this.shafts(screenUV, pixelNoise(screenCoordinate.xy, view.frame), look, 8, sky));
      }
      // Eleven bits step by a sixty-fourth. Moving grain of that size hides the steps of a smooth sky, and steadying removes the grain.
      if (this.compact) out.mulAssign(hash33(ivec3(vec3(screenCoordinate.xy, view.frame))).sub(0.5).mul(vec3(1 / 72, 1 / 72, 1 / 36)).add(1));
      return vec4(out, 1);
    })(), (m) => { m.depthTest = true; m.depthWrite = true; m.depthFunc = THREE.AlwaysDepth; m.depthNode = rawAt(screenUV); });
    const copy = pass("copy", vec4(this.read("scene", screenUV).rgb, 1));

    const toYco = (c: N): N => vec3(dot(c, vec3(0.25, 0.5, 0.25)), dot(c, vec3(0.5, 0, -0.5)), dot(c, vec3(-0.25, 0.5, -0.25)));
    const fromYco = (c: N): N => vec3(c.x.add(c.y).sub(c.z), c.x.add(c.z), c.x.sub(c.y).sub(c.z));
    const still = !this.steady ? copy : pass("still", Fn(() => {
      const set = this.read("meterOld", vec2(0.5)).x.toVar(), press = (c: N): N => c.div(luminance(c).mul(set).add(1)), release = (c: N): N => c.div(max(luminance(c).mul(set).oneMinus(), 0.02));
      const at = screenUV, mid = press(this.read("scene", at).rgb).toVar(), mean = vec3(0).toVar(), square = vec3(0).toVar(), low = vec3(1e3).toVar(), high = vec3(-1e3).toVar(), nearAt = vec2(0).toVar(), nearest = float(1).toVar();
      for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
        const q = at.add(vec2(x, y).mul(px)), c = toYco(x || y ? press(this.read("scene", q).rgb) : mid).toVar(); mean.addAssign(c); square.addAssign(c.mul(c)); low.assign(min(low, c)); high.assign(max(high, c));
        if ((x + y) % 2 === 0) { const d = this.read("over", q).x.toVar(); If(d.lessThan(nearest), () => { nearest.assign(d); nearAt.assign(vec2(x, y)); }); }
      }
      mean.divAssign(9); const dev = max(square.div(9).sub(mean.mul(mean)), 0).sqrt().mul(1.15).toVar();
      // As wide as the neighbours differ, yet never wider than their own colours: beside a hard edge the sharp look at the last
      // picture overshoots, and a cap before the sky wore a blue rim.
      const least = low.toVar(), most = high.toVar(); low.assign(max(low, mean.sub(dev))); high.assign(min(high, mean.add(dev)));
      // Bodies have a way of their own on top of that of the camera. One that stands in water is found by its own depth, not by that of the water.
      const q = at.add(nearAt.mul(px)).toVar(), { body, way } = readWay(this.read("way", q)), left = this.read("way", at).toVar(), here = readWay(left).body;
      // (Asked for before any branch: three asks for the size of a depth picture just once, where it is read first.)
      const bed = rawAt(at).toVar();
      // WebGL does not always wipe this picture where only sky is: the maps of the shadows switch colour off, and wiping heeds that. A body that has gone would stay there.
      if (this.ctx.caps.backend !== "webgpu") { body.assign(body.and(rawAt(q).lessThan(1))); here.assign(here.and(bed.lessThan(1))); }
      // The sky is as far as can be: it turns with the camera, but nobody walks past it.
      // A pixel shows what lies `shift` beside it, and the last picture holds everything at its true place.
      const stood = (q: N, depth: N): N => view.old(view.eye.add(view.worldRay(q).mul(select(depth.greaterThanEqual(1), float(1e5), view.metres(depth))))).sub(q).add(at).sub(view.shift);
      // (The last picture may have had more or fewer pixels than this one. Places are shares of the picture, so only who counts its pixels has to know.)
      const heldAt = (at: N): N => this.read("old", floor(at.mul(this.oldSize)).add(0.5).div(this.oldSize)).a;
      const old = stood(q, select(body, rawAt(q), nearest)).add(way).toVar(), held = heldAt(old).toVar();
      // An edge goes with its body. The land right beside it does not: what was no body then and is none now stayed where it is.
      If(body.and(here.not()).and(held.greaterThanEqual(0)), () => { old.assign(stood(at, this.read("over", at).x)); held.assign(heldAt(old)); body.assign(false); });
      const inside = step(0, old.x).mul(step(old.x, 1)).mul(step(0, old.y)).mul(step(old.y, 1)).mul(this.fresh.oneMinus());
      // How many pictures the last one holds here, below zero on a body. Where a body has just gone away it holds nothing of what
      // now comes into view, so that begins anew. A young average takes in more of each picture, and is soon as good as an old one.
      // Reject both transitions. A newly arrived blade has no share in the
      // bright sand behind it, just as the sand has none in a departed blade.
      const sameSurface = select(body, held.lessThan(0), held.greaterThanEqual(0));
      const age = select(sameSurface, abs(held), float(0)).mul(inside).toVar();
      const past = toYco(press(this.sharp("old", old, this.oldSize))).toVar(), speed = length(old.sub(at).mul(view.size)).toVar();
      const middle = (): N => low.add(high).mul(0.5), beyond = (): N => { const away = past.sub(middle()).div(high.sub(low).mul(0.5).add(0.001)).abs().toVar(); return max(max(away.x, away.y), max(away.z, 1)); }, over = beyond().toVar(), spare = vec3(0).toVar();
      // One look in many reaches the flame where a lamp's shadow begins, and where fewer than one in nine do most windows hold none. The last pictures knew better, but were
      // cut back to such a window, and what was left was the dots of the newest one on black. So before still ground forgets, it asks further off (see `FURTHER`): under a roof, and
      // everywhere by night. In the open by day no lamp draws an edge, but leaves sway there. A pixel whose look missed the flame has the moon for its only light, and that counts as sun.
      const day = sky.night.oneMinus(), lamps = air.openness.sub(sky.night.mul(2)).lessThan(0.4).and(sunIn(left).mul(day).lessThan(0.5));
      if (bounce?.lampsApart) If(over.greaterThan(1).and(here.or(body).not()).and(left.x.greaterThan(1)).and(lamps).and(speed.lessThan(0.5)).and(this.read("over", at).x.greaterThanEqual(bed)), () => {
        for (const [x, y] of FURTHER) { const c = toYco(press(this.read("scene", at.add(vec2(x, y).mul(px))).rgb)).toVar(); mean.addAssign(c.div(9)); square.addAssign(c.mul(c)); least.assign(min(least, c)); most.assign(max(most, c)); }
        const all = 9 + FURTHER.length; mean.mulAssign(9 / all); dev.assign(max(square.div(all).sub(mean.mul(mean)), 0).sqrt().mul(1.15));
        low.assign(min(low, max(least, mean.sub(dev)))); high.assign(max(high, min(most, mean.add(dev)))); over.assign(beyond());
        const cut = past.sub(middle()).mul(over.reciprocal().oneMinus()).toVar(), size = max(cut.x, max(abs(cut.y), abs(cut.z))).mul(set); spare.assign(cut.mul(smoothstep(SPARE * 2, SPARE, size)).mul(step(0, cut.x)).mul(LINGER));
      });
      const centre = middle().toVar(); past.assign(centre.add(past.sub(centre).div(over)).add(spare));
      // Each look at the last picture between its pixels costs sharpness, and blades and waves hide each other anew. So whatever
      // moves by two pixels or more takes in more of the new picture, or grass and water go soft with every step.
      // Thin moving geometry crosses many pixels between samples. Keep the
      // steady pose sharp but shorten the trail through fast cuts and impacts.
      const motion = mix(float(REST), float(MOVE), clamp(speed.mul(0.5), 0, 1));
      const retain = select(body, mix(motion, float(0.18), smoothstep(4, 18, speed)), motion);
      const keep = min(retain, age.div(age.add(1))).toVar();
      // What is kept is worth no more pictures than its share says: after a stop the average fills up again at once.
      return vec4(max(release(fromYco(mix(toYco(mid), past, keep))), vec3(0)), keep.oneMinus().reciprocal().mul(select(here.or(body.and(held.lessThan(0))), float(-1), float(1))));
    })());

    const cell = vec2(1).div(this.glowSize), tap = (x: number, y: number): N => this.read("from", screenUV.add(vec2(x, y).mul(cell))).rgb;
    const down = pass("glow-down", Fn(() => {
      const box = (x: number, y: number): N => { const c = tap(x - 1, y - 1).add(tap(x + 1, y - 1)).add(tap(x - 1, y + 1)).add(tap(x + 1, y + 1)).mul(0.25).toVar(); return vec4(c, 1).div(luminance(c).mul(0.12).add(1)); };
      const s = box(0, 0).mul(0.5).add(box(-1, -1).add(box(1, -1)).add(box(-1, 1)).add(box(1, 1)).mul(0.125)).toVar();
      return vec4(min(s.xyz.div(s.w), vec3(1500)), 1);
    })());
    // The camera is set by the light that falls on the land. The picture it sees moves that by a stop or so in the open, slowly,
    // so snow stays bright, a dark wood dark, and a night a night; inside the ground, where nothing else tells, by much more.
    const meter = pass("meter", Fn(() => {
      // A low sun should not push the land into black. Limit the
      // influence of bright paper, but meter at least two stops beyond
      // the daylight setting even if the eye was adapted to a cave.
      const set = this.setting as N, was = max(this.read("meterOld", vec2(0.5)).x, 1e-4).toVar(), sum = float(0).toVar(), all = float(0).toVar(), paper = mix(float(2.8), sky.night.mul(0.97).add(0.7), air.outside).div(mix(min(was, set.x.mul(4)), set.x, this.fresh)).toVar();
      Loop({ start: int(0), end: int(9), name: "y" }, { start: int(0), end: int(13), name: "x" }, ({ x, y }: { x: N; y: N }) => {
        const at = vec2(float(x), float(y)).toVar(), off = at.sub(vec2(6, 4.8)).toVar(), w = exp(off.x.mul(off.x).div(-26).sub(off.y.mul(off.y).div(14))).toVar();
        sum.addAssign(log2(clamp(luminance(this.read("tiny", at.add(0.5).div(vec2(13, 9))).rgb), 1e-4, paper)).mul(w)); all.addAssign(w);
      });
      // What a picture is brought toward: middle grey by day, as every camera does, and less by night, which has to stay one. Three parts in four
      // of the way, so that snow is still brighter than a wood, and a little further inside the ground where light is followed, for there nothing is added to what gets in.
      // Lamps outdoors after dusk can fill the whole view. Let the eye close enough to see
      // grain beneath a light without bringing the midnight sky up to a daytime brightness.
      const seen = pow(float(2), sum.div(all)), usual = mix(float(0.165), float(0.12), sky.night).div(set.x), ask = usual.div(seen), wish = set.x.mul(clamp(pow(ask, select(ask.greaterThan(1), mix(float(0.7).add(air.outside.mul(0.05)), float(0.8).sub(air.outside.mul(0.05)), followed), mix(float(0.84), sky.night.mul(0.42).add(0.25), air.outside))), set.y, set.z)).toVar();
      return vec4(mix(stepExposure(was, wish, this.dt), wish, this.fresh), 0, 0, 1);
    })());

    const film = pass("film", Fn(() => {
      const at = screenUV, soft = this.read("still", at).rgb.toVar(), c = soft.toVar();
      if (this.steady) {
        // Give back the crispness that steadying takes, without halos.
        const n = this.read("still", at.sub(vec2(0, px.y))).rgb, s = this.read("still", at.add(vec2(0, px.y))).rgb, w = this.read("still", at.sub(vec2(px.x, 0))).rgb, e = this.read("still", at.add(vec2(px.x, 0))).rgb;
        const lo = min(min(n, s), min(w, e)), hi = max(max(n, s), max(w, e));
        c.assign(clamp(c.add(c.mul(4).sub(n.add(s).add(w).add(e)).mul(0.14)), min(lo, c), max(hi, c)));
        c.assign(mix(c, soft, 0.045));
      }
      // What a good lens does and no more: corners a tenth of a stop darker, and a hundredth of all light spread around where it came from.
      const from = at.sub(0.5), corner = dot(from, from).mul(0.14).oneMinus(), set = this.read("meterNow", vec2(0.5)).x.toVar(), night = sky.night.mul(air.outside).toVar();
      // Inside the ground flames are the only light, and a camera forgives them some of their gold. Without a soft copy of the picture nobody can tell where they shine. One
      // faint white has to do for all then: more of it, and rock that no flame reaches turns blue.
      let below: N = vec3(0.97, 0.965, 1.1);
      if (this.steady) {
        const own = stopsOf(c).toVar(), around = surroundings((q) => this.read("around", q).rgb, at, max(view.size.div(16), 1), own), wide = around.wide.toVar();
        const dark = max(sky.night, air.outside.oneMinus()).toVar(), close = mix(float(NEAR_VEIL[0]), float(NEAR_VEIL[1]), dark).toVar(), far = mix(float(WIDE_VEIL[0]), float(WIDE_VEIL[1]), dark).toVar();
        c.assign(c.mul(close.add(far).oneMinus()).add(this.read("around", at).rgb.mul(close)).add(around.light.mul(far)));
        // Every camera of today opens the shade of a sunny day by itself, by more than a stop where it is wide and deep, and holds back a sky that would come
        // out white. The surroundings decide, so leaves in the shade keep their contrast. A spot of sun is a place of its own: the shade around it opens, and it
        // stays as it is, brighter by four stops instead of five. A cave is the same at every hour.
        const opened = mix(float(BELOW), sky.night.oneMinus().mul(sky.evening.mul(LATE - 1).add(1)), air.outside), exposed = log2(set).toVar();
        // Here every place has a white of its own, by the light that is there: see white.ts.
        const flames = flameWhite(c, around.light, exposed, lightOfAll(followed, sky.ground, air.outside), flamesRule(sky.night, air.outside)).toVar();
        // Let the meter decide how much daylight to recover. At the outdoor
        // exposure nothing changes. Three stops above it use the full curve.
        const gain = exposed.sub(log2((this.setting as N).x));
        const daylight = smoothstep(0, 3, gain).mul(this.windowLight);
        c.mulAssign(exp2(placed(own.add(exposed), wide.add(exposed), opened, around.calm, daylight))); c.mulAssign(flames); below = vec3(EVEN);
      }
      c.mulAssign(set.mul(corner)); c.mulAssign(mix(below, sky.white, air.outside));
      // Eyes lose colour in moonlight. Lamps, fires and crystals are bright enough to keep theirs.
      const dim = smoothstep(0.16, 0.02, luminance(c)).mul(sky.night).mul(air.outside).mul(this.ctx.nodes.hush.mul(-0.65).add(1)).mul(0.45);
      c.assign(mix(c, vec3(0.78, 0.98, 1.4).mul(luminance(c)), dim));
      const shown = develop(nightSight(c, night), this.peak).toVar();
      // The opened shade still ends in black: where hardly any light gets out, between roots and under leaves, a photograph has no detail left.
      const deep = luminance(shown).toVar(); shown.mulAssign(deep.mul(1.02).div(deep.add(mix(float(BLACK), float(BLACK_NIGHT), night))).min(1));
      const grain = hash33(ivec3(vec3(screenCoordinate.xy, view.frame))), speck = grain.x.add(grain.y).add(grain.z).sub(1.5);
      const finish = max(shown.add(pow(max(shown, 1e-5), vec3(0.6)).mul(speck).mul(0.007)), 0).add(this.dither(shown));
      return vec4(clamp(finish, 0, this.peak), 1);
    })());
    const targets: Record<keyof Post["q"], () => THREE.RenderTarget | null> = {
      ao: () => this.behind, aoSoft: () => this.shaded, lit: () => this.scene, copy: () => (this.steady ? this.history[0] : this.solid), still: () => this.history[0], down: () => this.glow[0], meter: () => this.meter[0], film: () => null,
    };
    const all = { ao, aoSoft, lit, copy, still, down, meter, film };
    for (const [k, quad] of Object.entries(all)) if (this.steady || k === "lit" || k === "copy" || k === "film" || k === "meter") this.quads.push({ quad, target: targets[k as keyof Post["q"]] });
    return all;
  }

  /** Bicubic read in five taps, so the picture does not go soft while the camera moves. */
  private sharp(name: string, at: N, size: N): N {
    const p = at.mul(size), c = floor(p.sub(0.5)).add(0.5).toVar(), f = p.sub(c).toVar(), f2 = f.mul(f).toVar(), f3 = f2.mul(f).toVar();
    const w0 = f2.sub(f3.add(f).mul(0.5)), w1 = f3.mul(1.5).sub(f2.mul(2.5)).add(1), w3 = f3.sub(f2).mul(0.5), w2 = float(1).sub(w0).sub(w1).sub(w3), w12 = w1.add(w2).toVar();
    const a = c.sub(1).div(size).toVar(), b = c.add(w2.div(w12)).div(size).toVar(), d = c.add(2).div(size).toVar();
    const s = vec4(this.read(name, vec2(b.x, a.y)).rgb, 1).mul(w12.x.mul(w0.y)).add(vec4(this.read(name, vec2(a.x, b.y)).rgb, 1).mul(w0.x.mul(w12.y))).add(vec4(this.read(name, b).rgb, 1).mul(w12.x.mul(w12.y)))
      .add(vec4(this.read(name, vec2(d.x, b.y)).rgb, 1).mul(w3.x.mul(w12.y))).add(vec4(this.read(name, vec2(b.x, d.y)).rgb, 1).mul(w12.x.mul(w3.y))).toVar();
    return max(s.xyz.div(s.w), vec3(0));
  }

  /**
   * Hides the steps of the screen under noise that reaches one of them to either side. Fixed to display pixels, so it never crawls. A screen with room above
   * paper white counts in ten bits.
   */
  private dither(shown: N): N { const h = hash33(ivec3(vec3(screenCoordinate.xy, 7))); return stepAt(shown, this.ctx.caps.hdr ? 1023 : 255).mul(h.x.add(h.y).sub(1)); }

  /**
   * More or fewer pixels of the same view: the exposure stays, and steadying goes on from the last picture, which keeps its old size until it has been
   * read. After `reset` nobody will read it, and both pictures change at once.
   */
  resize(w: number, h: number): void {
    this.main.setSize(w, h); this.scene.setSize(w, h);
    if (!this.steady) { this.solid.setSize(w, h); return; }
    const hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1);
    this.shaded.setSize(hw, hh); this.shadedSize.value.set(hw, hh);
    if (this.misty) {
      // A third per axis at 720p and up. Keep at least 240 samples on the short
      // side when resolution drops, subject to a half-size ceiling.
      const step = Math.max(2, Math.min(3, Math.min(w, h) / 240));
      const mw = Math.max(1, Math.floor(w / step)), mh = Math.max(1, Math.floor(h / step));
      this.mist.setSize(mw, mh);
      this.mistSize.value.set(mw, mh);
    }
    if (!this.extras) { this.extras = true; this.setExtras(false); }
    if (this.fresh.value) for (const t of this.history) t.setSize(w, h);
    this.glow.forEach((t, i) => t.setSize(Math.max(1, w >> (i + 2)), Math.max(1, h >> (i + 2))));
  }
  /** Turns occlusion and mist off in play. The shaders keep reading their pictures, so those are left blank: no shade, clear air. */
  setExtras(on: boolean): void {
    if (on === this.extras) return;
    this.extras = on; if (on) return;
    const r = this.ctx.renderer, target = r.getRenderTarget(), color = new THREE.Color().copy(r.getClearColor(new THREE.Color() as never) as unknown as THREE.Color), alpha = r.getClearAlpha();
    const wipe = (t: THREE.RenderTarget, hex: number): void => { r.setClearColor(hex, 1); r.setRenderTarget(t); r.clear(true, false, false); };
    if (this.steady) wipe(this.shaded, 0xffffff);
    if (this.misty) wipe(this.mist, 0x000000);
    r.setClearColor(color, alpha); r.setRenderTarget(target);
  }
  /** Start from a clean slate: after a jump or a long pause. */
  reset(): void { this.fresh.value = 1; this.age = 0; }

  /** The picture that `finish` writes next holds nothing anyone needs until then. */
  get behind(): THREE.RenderTarget { return this.steady ? this.history[1 - this.flip] : this.solid; }

  private run(quad: Quad, target: THREE.RenderTarget): void { const r = this.ctx.renderer; r.setRenderTarget(target); quad.render(r); }
  /**
   * Draws a picture that only the very next pass reads into the top left of `behind`, instead of one of its own. The next to be lent the
   * place wipes it, so each has to be read before the following one is drawn. Last come the copy for refraction and the history.
   */
  private lend(quad: Quad, size: THREE.Vector2): void {
    const to = this.behind;
    to.viewport.set(0, 0, size.x, size.y);
    try { this.run(quad, to); }
    finally { to.viewport.set(0, 0, to.width, to.height); }
    this.tex.lent.value = to.texture;
  }

  /** After the solid world is in `main`: occlusion, air and sky into `scene`, and a copy when something looks through it. */
  beforeFluids(seenThrough: boolean, fire?: THREE.Scene): void {
    // What it held was read for the last time a frame ago. If the resolution has changed since it was drawn, it follows now.
    this.behind.setSize(this.scene.width, this.scene.height);
    // `lit` stays bound to the lent place even while no mountains are drawn into it. Bound to the other history, it would hold on to one that a change of size has thrown away.
    this.tex.lent.value = this.behind.texture;
    if (this.extras && this.mistQuads) { this.lend(this.mistQuads[0], this.mistSize.value); this.run(this.mistQuads[1], this.mist); }
    if (this.extras && this.steady) { this.lend(this.q.ao, this.shadedSize.value); this.run(this.q.aoSoft, this.shaded); }
    // `lit` reads the mountains, so nothing may come between.
    if (this.ridges?.shown) this.lend(this.ridges.quad, this.ridges.size.value);
    this.run(this.q.lit, this.scene);
    // The copy is the only picture a pane or a wave can see through to. Draw fire into it as well.
    if (fire) {
      const r = this.ctx.renderer, clear = r.autoClear;
      r.autoClear = false;
      try { r.render(fire, this.view.camera); }
      finally { r.autoClear = clear; }
    }
    if (seenThrough) this.snapshot();
  }

  /** Reuse the next history target. Nothing samples it while the copy is drawn. */
  snapshot(): void {
    const to = this.behind;
    this.run(this.q.copy, to);
    this.seen(to.texture);
  }

  /** The meter and the glow must see this frame, including on edits that
   * redraw shadows. Otherwise a new opening can turn the whole view white. */
  finish(out: StyleOutput, dt: number): void {
    // Adjust the shoulder before colour mapping. Clipping HDR to 1 at the
    // compositor burns out lamps and clouds when the window moves to SDR.
    if (this.ctx.caps.hdr) this.peak.value = this.ctx.caps.hdrDisplay?.matches === false ? 1 : 3.2;
    const r = this.ctx.renderer, i = this.flip, j = 1 - i; this.flip = j;
    if (this.view.cut) this.fresh.value = 1;
    const step = dt > 0 ? Math.min(dt, LONGEST) : 1 / 60;
    this.age = this.fresh.value ? 0 : this.age + step;
    this.dt.value = step * haste(this.age);
    const a = this.meterFlip, b = 1 - a; this.tex.meterOld.value = this.meter[a].texture;
    let picture = this.scene.texture;
    if (this.steady) {
      const old = this.history[i]; this.tex.old.value = old.texture; this.oldSize.value.set(old.width, old.height);
      this.run(this.q.still, this.history[j]); picture = this.history[j].texture;
      for (let k = 0; k < GLOW_STEPS; k++) {
        const from = k ? this.glow[k - 1] : null;
        this.tex.from.value = from?.texture ?? picture;
        this.glowSize.value.set(from?.width ?? this.scene.width, from?.height ?? this.scene.height);
        this.run(this.q.down, this.glow[k]);
      }
      this.tex.tiny.value = this.glow[GLOW_STEPS - 1].texture;
    } else this.tex.tiny.value = this.scene.texture;
    this.run(this.q.meter, this.meter[b]); this.meterFlip = b;
    if (this.fresh.value) this.settle();
    this.fresh.value = 0; this.tex.meterNow.value = this.meter[this.meterFlip].texture; this.tex.still.value = picture;
    const { target, clip } = out, had = target.scissorTest;
    if (clip) { target.scissor.set(clip.x, clip.y, clip.width, clip.height); target.scissorTest = true; }
    this.run(this.q.film, target);
    target.scissorTest = had; if (clip) target.scissor.set(0, 0, target.width, target.height);
    void r;
  }

  /** The meter judges a picture by the exposure it has, so it needs a few looks to agree with itself. A new place gets them all at once. */
  private settle(): void {
    this.fresh.value = 0; this.dt.value = 9;
    for (let n = 0; n < 5; n++) { const a = this.meterFlip, b = 1 - a; this.tex.meterOld.value = this.meter[a].texture; this.run(this.q.meter, this.meter[b]); this.meterFlip = b; }
  }

  async warm(finalTarget: THREE.RenderTarget, each: () => void): Promise<void> {
    // The caller frees finalTarget when we return. Even if a pass fails,
    // its neighbours may still need that target after their next yield.
    const results = await Promise.allSettled(this.quads.map(async ({ quad, target }) => {
      await this.ctx.compile([quad], null, target() ?? finalTarget, quad.camera);
      each();
    }));
    for (const result of results) if (result.status === "rejected") throw result.reason;
  }
  warmScenes(): Quad[] { return this.quads.map(({ quad }) => quad); }

  get passes(): number { return this.quads.length; }
  get bytes(): number {
    const small = this.compact ? 4 : 8, sum = (list: THREE.RenderTarget[], each: number): number => list.reduce((n, t) => n + t.width * t.height * each, 0);
    // The last ones are the depth of the solid world and of `scene`, and with steadying the way of bodies.
    return sum([this.main, this.main, ...(this.steady ? [] : [this.solid]), this.scene, ...this.glow], small) + sum([...this.history, ...(this.misty ? [this.mist] : [])], 8) + sum([this.shaded], 2) + sum(this.steady ? [this.main, this.main, this.scene] : [this.main, this.scene], 4);
  }
  dispose(): void { for (const t of [this.main, this.solid, this.scene, this.shaded, ...this.history, ...this.glow, ...this.meter, this.mist]) t.dispose(); this.main.depthTexture?.dispose(); for (const q of [...Object.values(this.q), ...(this.mistQuads ?? [])]) (q.material as THREE.Material).dispose(); }
}
