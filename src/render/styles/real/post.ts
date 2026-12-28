/** Everything after the solid world is drawn: soft occlusion, air, see-through things, steadying, glow, exposure, film. */
import * as THREE from "three/webgpu";
import type { RenderContext, StyleOutput } from "../../types";
import { hushCover } from "../../core/hush";
import type { Air } from "./air";
import type { BounceVolume } from "./bounce";
import type { SunShadows } from "./shadows";
import type { Sky } from "./sky";
import { LAND, readWay, type View } from "./view";
import {
  Break, Fn, If, Loop, abs, acos, clamp, cos, cross, dot, exp, exp2, float, floor, fract, depthAt, hash33, int, ivec3, length, log2, luminance, max, min, mix, normalize, pixelNoise, pow, screenCoordinate, screenUV, select, sign, sin,
  smoothstep, step, texture, uint, uniform, vec2, vec3, vec4, type N,
} from "./tsl";

const GLOW_STEPS = 4;
/** How far the camera opens deep shade under a day's sky, in stops, and what is left of that by the evening. */
const LIFT = 2.05, LATE = 0.45;
type Quad = THREE.QuadMesh;
/** What is left of the open-air mist under a high sun. */
export const NOON_MIST = 0.12;
/** Share of the last picture that steadying keeps: where the picture stands still, and where it moves by two pixels or more. */
const REST = 0.93, MOVE = 0.72;
/** Metres over which things take light of the sky from each other, and steps of the short walk toward the sun. */
const OCCLUDES = 1.5, CONTACT = 14;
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
  private readonly shaded: [THREE.RenderTarget, THREE.RenderTarget];
  private readonly history: [THREE.RenderTarget, THREE.RenderTarget] = [picture("real-history-0"), picture("real-history-1")];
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
  readonly peak: number;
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

  constructor(private readonly ctx: RenderContext, private readonly view: View, sky: Sky, private readonly air: Air, shadows: SunShadows, bounce: BounceVolume | null) {
    this.steady = ctx.quality.post;
    this.misty = this.steady && ctx.caps.backend === "webgpu" && !ctx.quality.mobile && ctx.quality.tier !== "low";
    this.peak = ctx.caps.hdr ? 3.2 : 1;
    const compact = this.compact = ctx.caps.backend !== "webgpu" || ctx.renderer.hasFeature("rg11b10ufloat-renderable");
    this.scene = picture("real-scene", true, compact); this.solid = picture("real-solid", false, compact);
    // Water writes its own depth over the bed, and what floats on it has to be found again where the water was.
    if (this.steady) { this.scene.depthTexture = new THREE.DepthTexture(1, 1, THREE.FloatType); this.scene.depthTexture.name = "real-over"; }
    this.main = new THREE.RenderTarget(1, 1, { count: this.steady ? 3 : 2, type: THREE.HalfFloatType, generateMipmaps: false, colorSpace: THREE.LinearSRGBColorSpace, depthTexture: new THREE.DepthTexture(1, 1, THREE.FloatType) });
    const way = this.main.textures[2] as THREE.Texture | undefined; if (way) { way.name = "way"; way.format = THREE.RGFormat; way.minFilter = way.magFilter = THREE.NearestFilter; }
    if (compact) for (const t of this.main.textures.slice(0, 2)) { t.type = COMPACT.type; t.format = COMPACT.format; }
    this.main.textures[0].name = "output"; this.main.textures[1].name = "soft"; this.main.depthTexture!.name = "real-depth";
    const pair = (name: string) => { const t = new THREE.RenderTarget(1, 1, { type: THREE.UnsignedByteType, format: THREE.RGFormat, depthBuffer: false, generateMipmaps: false }); t.texture.name = name; return t; };
    this.shaded = [pair("real-ao-0"), pair("real-ao-1")];
    if (this.steady) for (let i = 0; i < GLOW_STEPS; i++) this.glow.push(picture(`real-glow-${i}`, false, compact));
    this.meter[0].setSize(1, 1); this.meter[1].setSize(1, 1);
    this.q = this.build(sky);
    if (this.misty) this.buildMist(sky, shadows, bounce);
  }

  /** Light caught by mist and dust between the eye and the ground, walked at half size with a turning offset. */
  private buildMist(sky: Sky, shadows: SunShadows, bounce: BounceVolume | null): void {
    const { view } = this, { nodes } = this.ctx, STEPS = 14, REACH = 72;
    const cast = pass("mist", Fn(() => {
      // The first pass only uses the top left of the next full-size history frame.
      const uv = screenCoordinate.xy.div(this.mistSize).toVar();
      const z = view.metres(this.read("depth", uv).x).toVar(), ray = view.worldRay(uv).toVar(), long = length(ray).toVar(), dir = ray.div(long).toVar(), end = min(z.mul(long), float(REACH)).toVar();
      const jump = pixelNoise(screenCoordinate.xy, view.frame).toVar(), light = vec3(0).toVar(), keep = float(1).toVar(), last = float(0).toVar();
      const c = dot(dir, sky.lightDir), hg = (g: number): N => float((1 - g * g) / (4 * Math.PI)).div(pow(c.mul(-2 * g).add(1 + g * g), 1.5)), phase = hg(0.72).mul(0.6).add(hg(0.1).mul(0.4)).toVar();
      // Below ground the maps miss casters far to the side and above: only a high sun may send shafts down there, and only
      // where some sky can be seen at all, or the air of a closed cave would shine in daylight.
      const inside = float(1).sub(this.air.openness).toVar(), shafts = max(this.air.openness, smoothstep(0.2, 0.45, sky.lightDir.y).mul(smoothstep(0.01, 0.12, this.air.openness))).toVar();
      // The sun stands behind the curtain of the Hush: where that hangs, no light of the evening comes through the mist.
      const veiled = hushCover(nodes).mul(0.94).oneMinus().toVar(), beam = this.shafts(uv, jump, z.mul(long), 14, sky).toVar();
      // The moon is too weak to draw rays: they would fall from an empty sky.
      const moon = sky.night.mul(nodes.hush.oneMinus()).mul(-0.85).add(1).toVar();
      const low = smoothstep(0.55, 0.08, sky.lightDir.y).toVar(), thickNear = float(0.0037).sub(inside.mul(0.001));
      // Mist belongs to low light and to caves. Under a high sun it would only lay grey over a clear day, and devices
      // without these passes would show the sunnier picture.
      const hazy = max(low, max(inside, nodes.hush)).mul(1 - NOON_MIST).add(NOON_MIST).toVar();
      Loop({ start: int(0), end: int(STEPS), name: "s" }, ({ s }: { s: N }) => {
        const k = float(s).add(jump).div(STEPS), t = end.mul(k.mul(k).mul(0.6).add(k.mul(0.4))).toVar(), step1 = t.sub(last).toVar(), p = view.eye.add(dir.mul(t)).toVar(); last.assign(t);
        const drift: N = texture(sky.noise, p.xz.mul(0.013).add(vec2(nodes.time.mul(0.004), p.y.mul(0.021)))).level(0);
        const pool = exp(max(p.y.sub(41), 0).mul(-0.16)).mul(drift.r.mul(1.6).sub(0.35).clamp(0, 1)).mul(low.mul(0.026).add(0.0018));
        const thick = pool.add(0.0008).mul(hazy).add(inside.mul(0.0017)).add(nodes.hush.mul(this.air.outside).mul(drift.g.mul(0.006)).mul(smoothstep(9, 24, t))).mul(nodes.underwater.mul(5).add(1)).toVar();
        const sun = sky.lightColor.mul(shadows.quick(p, float(1))).mul(phase).mul(shafts).mul(veiled).mul(moon).toVar(), all = vec3(sky.up.mul(0.08).mul(this.air.openness)).toVar();
        if (bounce) { const g = bounce.around(p).toVar(); all.assign(mix(all, g.xyz.div(4 * Math.PI).mul(1.6), g.w)); }
        const pass1 = exp(thick.mul(step1).negate()).toVar();
        light.addAssign(sun.add(all).mul(keep).mul(pass1.oneMinus()).mul(mix(vec3(1), vec3(0.34, 0.2, 0.46), nodes.hush)).mul(mix(vec3(1), vec3(0.25, 0.85, 0.9), nodes.underwater))); keep.mulAssign(pass1);
      });
      light.addAssign(beam.mul(keep));
      if (bounce) light.addAssign(this.motes(dir, z.mul(long), sky, shadows, bounce, inside.mul(0.9).add(low.mul(0.35)), shafts));
      if (bounce?.lampsApart) light.addAssign(bounce.halo(view.eye, dir, end).mul(thickNear).div(4 * Math.PI));
      // Under water the mist only adds its light: how far a diver sees is settled in air.ts, the same as in all styles.
      return vec4(light, mix(keep, float(1), nodes.underwater));
    })());
    const px = vec2(2).div(view.size), metresAt = (at: N): N => view.metres(this.read("depth", at).x); this.source("mist", this.behind.texture);
    const soft = pass("mist-soft", Fn(() => {
      // Clear air where nothing around lies as near, not blackness.
      const z = metresAt(screenUV).toVar(), sum = vec4(0, 0, 0, 1e-4).toVar(), all = float(1e-4).toVar();
      for (let y = -1; y <= 2; y++) for (let x = -1; x <= 2; x++) {
        const q = screenUV.add(vec2(x - 0.5, y - 0.5).mul(px)), w = exp(abs(metresAt(q).sub(z)).div(z).mul(-14));
        // Clamp to texel centres so filtering cannot touch the unused part, even at odd sizes.
        const uv = clamp(q.mul(this.mistSize), vec2(0.5), this.mistSize.sub(0.5)).div(view.size);
        sum.addAssign(this.read("mist", uv).mul(w)); all.addAssign(w);
      }
      return sum.div(all);
    })());
    this.mistQuads = [cast, soft]; this.quads.push({ quad: cast, target: () => this.behind }, { quad: soft, target: () => this.mist });
  }

  /**
   * The last hand's width of shadow, which the maps are too coarse for: a short walk toward the light over the picture, for
   * every pixel. Pebbles, blades and the feet of things stand on the ground by it. 1 lit, 0 in shade.
   */
  private contact(world: N, z: N, sky: Sky): N {
    const { view } = this, lit = float(1).toVar();
    If(z.lessThan(38).and(z.greaterThan(0.75)).and(sky.key.greaterThan(0.02)), () => {
      const far = clamp(z.mul(0.055), 0.22, 1.1).toVar(), jump = pixelNoise(screenCoordinate.xy.add(17), view.frame).toVar(), from = view.now.mul(vec4(world, 1)).toVar(), to = view.now.mul(vec4(world.add(sky.lightDir.mul(far)), 1)).toVar();
      If(to.w.greaterThan(0.1), () => {
        const slack = z.mul(0.0011).add(0.0025).toVar(), land = this.read("way", screenUV).x.greaterThan(LAND / 2).toVar();
        Loop({ start: int(0), end: int(CONTACT), name: "h" }, ({ h }: { h: N }) => {
          const k = float(h).add(jump).add(0.15).div(CONTACT).toVar(), p = mix(from, to, k.mul(k.mul(0.6).add(0.4))).toVar(), q = vec2(p.x.div(p.w).mul(0.5).add(0.5), p.y.div(p.w).mul(-0.5).add(0.5)).toVar();
          If(q.x.lessThan(0).or(q.y.lessThan(0)).or(q.x.greaterThan(1)).or(q.y.greaterThan(1)), () => { Break(); });
          const under = p.w.sub(view.metres(this.read("depth", q.sub(view.shift)).x)).toVar();
          If(under.greaterThan(slack.add(far.mul(k).mul(0.03))).and(under.lessThan(far.mul(0.22).add(0.05))), () => {
            // A blade or a twig is open on both sides. It shades what lies right behind it, and not a hand's width as a stone does.
            const beside = (x: number): N => p.w.sub(view.metres(this.read("depth", q.sub(view.shift).add(vec2(x, 0).div(view.size))).x)).lessThan(slack), slim = beside(2.5).and(beside(-2.5));
            // Bent land is made of flat pieces, which would hide behind each other and draw black specks on a sunny slope. Its own shade is in the maps.
            const self = land.and(this.read("way", q.sub(view.shift)).x.greaterThan(LAND / 2));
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
            const g = bounce.around(p).toVar(), sun = sky.lightColor.mul(shadows.quick(p, float(0))).mul(shafts);
            sum.addAssign(g.xyz.mul(g.w).div(4 * Math.PI).mul(0.9).add(sun.mul(0.03)).mul(speck).mul(r.y.mul(0.8).add(0.3)));
          });
        });
      });
    });
    return sum.mul(share).mul(nodes.hush.oneMinus());
  }

  /**
   * Beams of a low sun between crowns and towers. The shadow maps end after some thirty metres, but the picture knows
   * where the sky is open around the sun: a walk toward it counts how much of the way is. Returns light to add.
   */
  private shafts(at: N, jitter: N, metres: N, taps: number, sky: Sky): N {
    const { view, air } = this, { nodes } = this.ctx, out = vec3(0).toVar(), s = view.now.mul(vec4(view.eye.add(sky.lightDir.mul(900)), 1)).toVar(), low = this.beams;
    If(low.greaterThan(0.004).and(s.w.greaterThan(1)), () => {
      const sun = vec2(s.x.div(s.w).mul(0.5).add(0.5), s.y.div(s.w).mul(-0.5).add(0.5)).toVar(), off = max(abs(sun.x.sub(0.5)), abs(sun.y.sub(0.5))), seen = smoothstep(0.95, 0.52, off).toVar();
      If(seen.greaterThan(0.004), () => {
        const way = sun.sub(at).toVar(), wide = vec2(way.x.mul(view.size.x.div(view.size.y)), way.y).toVar(), long = length(wide).toVar(), open = float(0).toVar(), all = float(0).toVar();
        way.mulAssign(min(float(0.62).div(max(long, 1e-3)), 1));
        for (let i = 0; i < taps; i++) { const k = jitter.add(i).div(taps), w = float(1.25).sub(k), q = clamp(at.add(way.mul(k)), 0.002, 0.998); open.addAssign(step(90, view.metres(this.read("depth", q).x)).mul(w)); all.addAssign(w); }
        const share = open.div(all).toVar(), near = exp(long.mul(-3.4)).mul(0.9).add(0.1), deep = select(metres.greaterThan(155), float(0.16), exp(metres.mul(-0.012)).oneMinus());
        out.assign(sky.lightColor.mul(0.1).mul(share.mul(share)).mul(near).mul(deep).mul(low).mul(seen).mul(air.outside).mul(nodes.hush.oneMinus()).mul(hushCover(nodes).mul(0.94).oneMinus()).mul(nodes.underwater.oneMinus()));
      });
    });
    return out;
  }
  /** Strength of the beams of this hour. */
  readonly beams = uniform(0);

  private source(name: string, t: THREE.Texture): N { return (this.tex[name] ??= texture(t)); }
  private read(name: string, at: N): N { return name === "depth" || name === "over" ? vec4(depthAt(this.tex[name], at, this.ctx.caps.backend === "webgpu"), 0, 0, 1) : this.tex[name].sample(at).level(0); }

  private build(sky: Sky): Post["q"] {
    const { view, air } = this, depthTex = this.main.depthTexture!, blank = this.scene.texture;
    if (this.misty) {
      this.source("mistSoft", this.mist.texture);
      // Things in front of the ground get the share of mist that lies before them.
      // The mist has half the pixels, and each was walked as far as the land goes there. A reed before the sea is thinner than that: with the
      // mist of the sea on it, it would come and go along its length. So the four nearest looks are asked how far they went.
      air.mist = { at: (metres) => Fn(() => {
        const small = floor(view.size.mul(0.5)).toVar(), p = screenUV.mul(small).sub(0.5).toVar(), f = fract(p).toVar(), own = view.metres(this.read("depth", screenUV).x).toVar(), sum = vec4(0).toVar(), all = float(0).toVar();
        for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
          const q = floor(p).add(vec2(x + 0.5, y + 0.5)).div(small).toVar(), z = view.metres(this.read("depth", q).x).toVar(), m = this.read("mistSoft", q).toVar(), k = clamp(metres.div(max(min(z, float(72)), 0.05)), 0, 1).toVar();
          const w = (x ? f.x : f.x.oneMinus()).mul(y ? f.y : f.y.oneMinus()).mul(exp(abs(z.sub(own)).div(own).mul(-6)).add(1e-3)).add(1e-6).toVar(); sum.addAssign(vec4(m.xyz.mul(k), pow(max(m.w, 1e-3), k)).mul(w)); all.addAssign(w);
        }
        return sum.div(all);
      })() };
    }
    this.source("depth", depthTex); this.source("color", this.main.textures[0]); this.source("soft", this.main.textures[1]); this.source("ao", this.shaded[0].texture); this.source("aoSoft", this.shaded[1].texture);
    if (this.steady) { this.source("way", this.main.textures[2]); this.source("over", this.scene.depthTexture!); }
    // three makes one input of two that hold the same texture while a shader is written. The last picture begins with one of its own,
    // or it would be the new picture for ever, and nothing would be steadied.
    this.source("scene", this.scene.texture); this.source("old", this.history[1].texture); this.source("from", blank); this.source("still", blank); this.source("meterOld", this.meter[0].texture); this.source("meterNow", this.meter[1].texture); this.source("tiny", blank);
    const rawAt = (at: N): N => this.read("depth", at).x, metresAt = (at: N): N => view.metres(rawAt(at));
    const px = vec2(1).div(view.size);

    // Depth comes from whole pixels. A point rebuilt from between two of them would lie off its own surface, and flat ground
    // would shade itself in stripes, so every position is moved to the pixel its depth was read from.
    const whole = (u: N): N => floor(u.mul(view.size)).add(0.5).mul(px);
    // Occlusion at half size. Two planes through the line of sight turn from picture to picture; in each the half circle over
    // the ground is cut into 32 slices, and whatever stands near covers those between its front and its back. So a blade of
    // grass hides the little that a blade hides, and light still comes in behind it: a horizon would call it a wall.
    const ao = pass("ao", Fn(() => {
      const at = whole(screenUV.sub(px.mul(0.25))).toVar(), z = metresAt(at).toVar(), out = float(1).toVar();
      If(z.lessThan(90), () => {
        const p = view.place(at, z).toVar(), l = view.place(at.sub(vec2(px.x, 0)), metresAt(at.sub(vec2(px.x, 0)))).toVar(), r = view.place(at.add(vec2(px.x, 0)), metresAt(at.add(vec2(px.x, 0)))).toVar();
        const t = view.place(at.sub(vec2(0, px.y)), metresAt(at.sub(vec2(0, px.y)))).toVar(), b = view.place(at.add(vec2(0, px.y)), metresAt(at.add(vec2(0, px.y)))).toVar();
        const dx = select(abs(r.z.sub(p.z)).lessThan(abs(p.z.sub(l.z))), r.sub(p), p.sub(l)), dy = select(abs(t.z.sub(p.z)).lessThan(abs(p.z.sub(b.z))), t.sub(p), p.sub(b));
        const n = normalize(cross(dx, dy)).toVar(), toEye = normalize(p).negate().toVar(), turn = pixelNoise(screenCoordinate.xy, view.frame).toVar(), jump = fract(turn.mul(7.13).add(0.37)).toVar(), open = float(0).toVar();
        // As far as a man's arm in the world, and never wider than a quarter of the picture.
        const reach = clamp(float(OCCLUDES).div(z.mul(view.spread.y).mul(2)), 0.006, 0.26).toVar(), start = p.add(n.mul(z.mul(0.0012).add(0.0015))).toVar();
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
            If(wide.greaterThan(0.5).and(far.lessThan(float(OCCLUDES).mul(fract(jump.mul(3.7).add(s * 0.618 + d * 0.31)).mul(0.6).add(0.9)))), () => { hidden.assign(hidden.bitOr(uint(0xffffffff).shiftRight(uint(float(32).sub(wide))).shiftLeft(from))); });
          }
          // Ones in a word.
          const c = hidden.sub(hidden.shiftRight(uint(1)).bitAnd(uint(0x55555555))).toVar(); c.assign(c.bitAnd(uint(0x33333333)).add(c.shiftRight(uint(2)).bitAnd(uint(0x33333333)))); c.assign(c.add(c.shiftRight(uint(4))).bitAnd(uint(0x0f0f0f0f)));
          open.addAssign(float(c.mul(uint(0x01010101)).shiftRight(uint(24))).div(32).oneMinus());
        }
        out.assign(mix(open.div(2), float(1), smoothstep(60, 90, z)));
      });
      return vec4(out, 1, 0, 1);
    })());
    const aoSoft = pass("ao-soft", Fn(() => {
      const z = metresAt(screenUV).toVar(), sum = vec2(0).toVar(), all = float(1e-4).toVar();
      for (let y = -1; y <= 2; y++) for (let x = -1; x <= 2; x++) {
        const q = screenUV.add(vec2(x - 0.5, y - 0.5).mul(px).mul(2)), w = exp(abs(metresAt(q).sub(z)).div(z).mul(-60)); sum.addAssign(this.read("ao", q).xy.mul(w)); all.addAssign(w);
      }
      return vec4(sum.div(all), 0, 1);
    })());

    const lit = pass("lit", Fn(() => {
      const at = screenUV.toVar(), d = rawAt(at).toVar(), ray = view.worldRay().toVar(), out = vec3(0).toVar();
      // Where two nets of the land meet, a point of sky can show between them. What lies above and below it at one distance closes it.
      If(d.greaterThanEqual(1), () => {
        const over = rawAt(screenUV.sub(vec2(0, px.y))).toVar(), under = rawAt(screenUV.add(vec2(0, px.y))).toVar(), a = view.metres(over), b = view.metres(under);
        If(max(over, under).lessThan(1).and(abs(a.sub(b)).lessThan(min(a, b).mul(0.12))), () => { at.addAssign(vec2(0, px.y)); d.assign(under); });
      });
      If(d.greaterThanEqual(1), () => {
        const dir = normalize(ray).toVar(); out.assign(sky.full(dir, float(1)));
        out.assign(air.behind(out, dir));
        out.assign(mix(out, air.between(view.eye.add(dir.mul(40)), view.eye, float(0)).xyz, this.ctx.nodes.underwater));
        // Lit mist is nearer than the sky, so it comes after everything that dims the sky.
        if (air.mist) { const m = air.mist.at(float(200)).toVar(); out.assign(out.mul(m.w).add(m.xyz)); }
      }).Else(() => {
        const z = view.metres(d).toVar(), world = view.eye.add(ray.mul(z)), color = this.read("color", at).rgb.toVar();
        if (this.steady) {
          const soft = this.read("soft", at).rgb.toVar(), kept = this.read("aoSoft", at).xy.toVar(), share = kept.x, tint = soft.div(max(luminance(soft), 1e-4)).clamp(0, 2).toVar();
          // The sun's part is not stored, only bounded: no matter gives back more than this. Lamps and glowing things keep theirs.
          kept.y.assign(this.contact(world, z, sky));
          // The sun's share of what is not soft light goes as one number: taken colour by colour, a leaf in the shade kept only the blue of its shine.
          const direct = max(color.sub(soft), vec3(0)).toVar(), most = min(luminance(sky.lightColor.mul(tint)).mul(0.2).div(max(luminance(direct), 1e-5)), 1).toVar();
          // Light bounces inside corners too, so occlusion keeps a little of the surface colour.
          color.assign(direct.mul(most.mul(kept.y.oneMinus()).oneMinus()).add(soft.mul(mix(vec3(share), vec3(1), clamp(tint.mul(share.oneMinus()).mul(0.16), 0, 1)))));
        }
        // Under water the same nets of light run over the bed that show from above.
        const { underwater, time } = this.ctx.nodes;
        If(underwater.greaterThan(0.01).and(z.greaterThan(0.75)), () => { color.mulAssign(pow(sky.net(world.mul(2.3), time), 0.6).mul(1.9).sub(0.32).mul(underwater).mul(clamp(sky.lightDir.y, 0.2, 1)).mul(exp(z.mul(-0.07))).add(1)); });
        out.assign(air.see(max(color, vec3(0)), world, view.eye, z, float(0), true));
      });
      if (!this.misty && this.steady) out.addAssign(this.shafts(screenUV, pixelNoise(screenCoordinate.xy, view.frame), select(d.greaterThanEqual(1), float(160), view.metres(d)), 8, sky));
      // Eleven bits step by a sixty-fourth. Moving grain of that size hides the steps of a smooth sky, and steadying removes the grain.
      if (this.compact) out.mulAssign(hash33(ivec3(vec3(screenCoordinate.xy, view.frame))).sub(0.5).mul(vec3(1 / 72, 1 / 72, 1 / 36)).add(1));
      return vec4(out, 1);
    })(), (m) => { m.depthTest = true; m.depthWrite = true; m.depthFunc = THREE.AlwaysDepth; m.depthNode = rawAt(screenUV); });
    const copy = pass("copy", vec4(this.read("scene", screenUV).rgb, 1));

    const toYco = (c: N): N => vec3(dot(c, vec3(0.25, 0.5, 0.25)), dot(c, vec3(0.5, 0, -0.5)), dot(c, vec3(-0.25, 0.5, -0.25)));
    const fromYco = (c: N): N => vec3(c.x.add(c.y).sub(c.z), c.x.add(c.z), c.x.sub(c.y).sub(c.z));
    const press = (c: N): N => c.div(luminance(c).mul(this.read("meterOld", vec2(0.5)).x).add(1)), release = (c: N): N => c.div(max(luminance(c).mul(this.read("meterOld", vec2(0.5)).x).oneMinus(), 0.02));
    const still = !this.steady ? copy : pass("still", Fn(() => {
      const at = screenUV, mid = press(this.read("scene", at).rgb).toVar(), mean = vec3(0).toVar(), square = vec3(0).toVar(), low = vec3(1e3).toVar(), high = vec3(-1e3).toVar(), nearAt = vec2(0).toVar(), nearest = float(1).toVar();
      for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
        const q = at.add(vec2(x, y).mul(px)), c = toYco(x || y ? press(this.read("scene", q).rgb) : mid).toVar(); mean.addAssign(c); square.addAssign(c.mul(c)); low.assign(min(low, c)); high.assign(max(high, c));
        if ((x + y) % 2 === 0) { const d = this.read("over", q).x.toVar(); If(d.lessThan(nearest), () => { nearest.assign(d); nearAt.assign(vec2(x, y)); }); }
      }
      mean.divAssign(9); const dev = max(square.div(9).sub(mean.mul(mean)), 0).sqrt().mul(1.15).toVar();
      // As wide as the neighbours differ, yet never wider than their own colours: beside a hard edge the sharp look at the last
      // picture overshoots, and a cap before the sky wore a blue rim.
      low.assign(max(low, mean.sub(dev))); high.assign(min(high, mean.add(dev))); const centre = low.add(high).mul(0.5).toVar();
      // Bodies have a way of their own on top of that of the camera. One that stands in water is found by its own depth, not by that of the water.
      const q = at.add(nearAt.mul(px)).toVar(), { body, way } = readWay(this.read("way", q)), here = readWay(this.read("way", at)).body;
      // The sky is as far as can be: it turns with the camera, but nobody walks past it.
      // A pixel shows what lies `shift` beside it, and the last picture holds everything at its true place.
      const stood = (q: N, depth: N): N => view.old(view.eye.add(view.worldRay(q).mul(select(depth.greaterThanEqual(1), float(1e5), view.metres(depth))))).sub(q).add(at).sub(view.shift);
      const old = stood(q, select(body, rawAt(q), nearest)).add(way).toVar(), held = this.read("old", whole(old)).a.toVar();
      // An edge goes with its body. The land right beside it does not: what was no body then and is none now stayed where it is.
      If(body.and(here.not()).and(held.greaterThanEqual(0)), () => { old.assign(stood(at, this.read("over", at).x)); held.assign(this.read("old", whole(old)).a); body.assign(false); });
      const inside = step(0, old.x).mul(step(old.x, 1)).mul(step(0, old.y)).mul(step(old.y, 1)).mul(this.fresh.oneMinus());
      // How many pictures the last one holds here, below zero on a body. Where a body has just gone away it holds nothing of what
      // now comes into view, so that begins anew. A young average takes in more of each picture, and is soon as good as an old one.
      const age = select(held.lessThan(0).and(body.not()), float(0), abs(held)).mul(inside).toVar();
      const past = toYco(press(this.sharp("old", old, view.size))).toVar(), half = high.sub(low).mul(0.5).add(0.001), away = past.sub(centre).div(half).abs(), over = max(max(away.x, away.y), max(away.z, 1));
      past.assign(centre.add(past.sub(centre).div(over)));
      // Each look at the last picture between its pixels costs sharpness, and blades and waves hide each other anew. So whatever
      // moves by two pixels or more takes in more of the new picture, or grass and water go soft with every step.
      const speed = length(old.sub(at).mul(view.size)), keep = min(mix(float(REST), float(MOVE), clamp(speed.mul(0.5), 0, 1)), age.div(age.add(1))).toVar();
      // What is kept is worth no more pictures than its share says: after a stop the average fills up again at once.
      return vec4(max(release(fromYco(mix(toYco(mid), past, keep))), vec3(0)), keep.oneMinus().reciprocal().mul(select(here, float(-1), float(1))));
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
      // What already shows as bright paper counts as no more than that: a low sun must not push the land into black.
      const set = this.setting as N, was = max(this.read("meterOld", vec2(0.5)).x, 1e-4).toVar(), sum = float(0).toVar(), all = float(0).toVar(), paper = mix(float(2.8), sky.night.mul(0.97).add(0.7), air.outside).div(mix(was, set.x, this.fresh)).toVar();
      Loop({ start: int(0), end: int(9), name: "y" }, { start: int(0), end: int(13), name: "x" }, ({ x, y }: { x: N; y: N }) => {
        const at = vec2(float(x), float(y)).toVar(), off = at.sub(vec2(6, 4.8)).toVar(), w = exp(off.x.mul(off.x).div(-26).sub(off.y.mul(off.y).div(14))).toVar();
        sum.addAssign(log2(clamp(luminance(this.read("tiny", at.add(0.5).div(vec2(13, 9))).rgb), 1e-4, paper)).mul(w)); all.addAssign(w);
      });
      // What a picture is brought toward: middle grey by day, as every camera does, and less by night, which has to stay one. Seven parts in ten
      // of the way, so that snow is still brighter than a wood and a little further in the shade of a day.
      // Lamps outdoors after dusk can fill the whole view. Let the eye close enough to see
      // grain beneath a light without bringing the midnight sky up to a daytime brightness.
      const seen = pow(float(2), sum.div(all)), usual = mix(float(0.165), float(0.12), sky.night).div(set.x), ask = usual.div(seen), wish = set.x.mul(clamp(pow(ask, select(ask.greaterThan(1), float(0.7).add(air.outside.mul(0.05)), mix(float(0.84), sky.night.mul(0.42).add(0.25), air.outside))), set.y, set.z)).toVar();
      const rate = select(wish.lessThan(was), float(2.6), float(1.1));
      return vec4(mix(exp(mix(was.log(), wish.log(), clamp(this.dt.mul(rate), 0, 1))), wish, this.fresh), 0, 0, 1);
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
      // What a good lens does and no more: corners a tenth of a stop darker, and one part in two hundred of all light spread over the picture.
      const from = at.sub(0.5), corner = dot(from, from).mul(0.14).oneMinus();
      if (this.steady) c.assign(mix(c, this.read("tiny", at).rgb, 0.005));
      const set = this.read("meterNow", vec2(0.5)).x;
      // Every camera of today opens the shade of a sunny day by itself, by more than a stop where it is wide and deep. The surroundings decide, and
      // the point itself a little: so a spot of sun in a wood stays as much brighter than its shade as it is, and no rim shows where a crown stands against the sky.
      if (this.steady) {
        const stops = (l: N): N => log2(l.mul(set).add(1e-7)), wide = stops(luminance(this.read("tiny", at).rgb)).mul(0.88).add(stops(luminance(c)).mul(0.12));
        c.mulAssign(exp2(smoothstep(-2.8, -6.6, wide).mul(sky.night.oneMinus()).mul(air.outside.mul(0.6).add(0.4)).mul(sky.evening.mul(LATE - 1).add(1)).mul(LIFT)));
      }
      c.mulAssign(set.mul(corner)); c.mulAssign(mix(vec3(0.97, 0.965, 1.1), sky.white, air.outside));
      // (Inside the ground flames are the only light, and a camera forgives them a third of their gold. More of it, and rock that no flame reaches turns blue.)
      // Eyes lose colour in moonlight. Lamps, fires and crystals are bright enough to keep theirs.
      const dim = smoothstep(0.16, 0.02, luminance(c)).mul(sky.night).mul(air.outside).mul(this.ctx.nodes.hush.mul(-0.65).add(1)).mul(0.45);
      c.assign(mix(c, vec3(0.78, 0.98, 1.4).mul(luminance(c)), dim));
      const shown = this.curve(c).toVar();
      // The opened shade still ends in black: where hardly any light gets out, between roots and under leaves, a photograph has no detail left.
      const deep = luminance(max(shown, 0)).toVar(); shown.mulAssign(deep.mul(1.02).div(deep.add(sky.night.mul(-0.7).add(1).mul(0.0125))).min(1));
      const grain = hash33(ivec3(vec3(screenCoordinate.xy, view.frame))), speck = grain.x.add(grain.y).add(grain.z).sub(1.5);
      return vec4(max(shown.add(pow(max(shown, 1e-5), vec3(0.6)).mul(speck).mul(0.007)), 0).add(this.dither()), 1);
    })());
    const targets: Record<keyof Post["q"], () => THREE.RenderTarget | null> = {
      ao: () => this.shaded[0], aoSoft: () => this.shaded[1], lit: () => this.scene, copy: () => (this.steady ? this.history[0] : this.solid), still: () => this.history[0], down: () => this.glow[0], meter: () => this.meter[0], film: () => null,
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
   * Film response. Each layer of the film sees a little of its neighbours' colours, so that strong light runs through
   * paler tones into white instead of clipping to a pure colour; each has a soft toe and a long shoulder, and middle grey
   * stays middle grey. On an HDR screen the picture is the same up to bright paper; only what shines climbs past it.
   */
  private curve(c: N): N {
    const grey = 0.18, slope = 1.34, white = this.peak, weights = vec3(0.24, 0.6, 0.16), mixed = 0.14, back = 0.165;
    const film = (x: N, top: number): N => { const p = pow(max(x, 1e-6), slope); return p.mul(top).div(p.add(Math.pow(grey, slope) * (top / grey - 1))); };
    // White paper in the sun, four and a half times middle grey, stays just below the shoulder. Three stops over grey the film is full.
    const paper = 0.72, full = (x: N): N => { const y = film(x, 1.6); return mix(y, max(y.sub(paper), 0).div(paper - 1).exp().oneMinus().mul(1 - paper).add(paper), step(paper, y)); };
    const seen = mix(vec3(c), vec3(dot(c, weights)), mixed).toVar(), low = full(seen), out = (white > 1 ? mix(low, film(seen, white), smoothstep(0.8, 6, seen)) : low).toVar();
    return clamp(out.sub(dot(out, weights).mul(back)).div(1 - back), 0, white);
  }
  /** Fixed to display pixels, so it never crawls. */
  private dither(): N { const h = hash33(ivec3(vec3(screenCoordinate.xy, 7))); return h.x.add(h.y).sub(1).div(255 * 2); }

  resize(w: number, h: number): void {
    this.main.setSize(w, h); this.scene.setSize(w, h); this.fresh.value = 1;
    if (!this.steady) { this.solid.setSize(w, h); return; }
    const hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1);
    for (const t of this.shaded) t.setSize(hw, hh);
    if (this.misty) { this.mist.setSize(hw, hh); this.mistSize.value.set(hw, hh); }
    if (!this.extras) { this.extras = true; this.setExtras(false); }
    for (const t of this.history) t.setSize(w, h);
    this.glow.forEach((t, i) => t.setSize(Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1))));
  }
  /** Turns occlusion and mist off in play. The shaders keep reading their pictures, so those are left blank: no shade, clear air. */
  setExtras(on: boolean): void {
    if (on === this.extras) return;
    this.extras = on; if (on) return;
    const r = this.ctx.renderer, target = r.getRenderTarget(), color = new THREE.Color().copy(r.getClearColor(new THREE.Color() as never) as unknown as THREE.Color), alpha = r.getClearAlpha();
    const wipe = (t: THREE.RenderTarget, hex: number): void => { r.setClearColor(hex, 1); r.setRenderTarget(t); r.clear(true, false, false); };
    if (this.steady) wipe(this.shaded[1], 0xffffff);
    if (this.misty) wipe(this.mist, 0x000000);
    r.setClearColor(color, alpha); r.setRenderTarget(target);
  }
  /** Start from a clean slate: after a jump, a resize or a long pause. */
  reset(): void { this.fresh.value = 1; this.age = 0; }

  /** The picture that `finish` writes next holds nothing anyone needs until then. */
  get behind(): THREE.RenderTarget { return this.steady ? this.history[1 - this.flip] : this.solid; }

  private run(quad: Quad, target: THREE.RenderTarget): void { const r = this.ctx.renderer; r.setRenderTarget(target); quad.render(r); }

  /** After the solid world is in `main`: occlusion, air and sky into `scene`, and a copy when something looks through it. */
  beforeFluids(seenThrough: boolean): void {
    if (this.extras && this.mistQuads) {
      // This frame writes the same scratch space again for refraction and then temporal history.
      const next = this.behind;
      next.viewport.set(0, 0, this.mist.width, this.mist.height);
      try { this.run(this.mistQuads[0], next); }
      finally { next.viewport.set(0, 0, next.width, next.height); }
      this.tex.mist.value = next.texture;
      this.run(this.mistQuads[1], this.mist);
    }
    if (this.extras && this.steady) { this.run(this.q.ao, this.shaded[0]); this.run(this.q.aoSoft, this.shaded[1]); }
    this.run(this.q.lit, this.scene); if (seenThrough) { const to = this.behind; this.run(this.q.copy, to); this.seen(to.texture); }
  }

  /**
   * `hold`: a busy frame keeps the glow of the one before. Nobody can see that for one frame, and it saves four draws. The
   * exposure is one more and never waits: time held back would have to be paid at once, and the whole picture would step.
   */
  finish(out: StyleOutput, dt: number, hold = false): void {
    const r = this.ctx.renderer, i = this.flip, j = 1 - i; this.flip = j;
    if (this.view.cut) this.fresh.value = 1;
    hold &&= this.steady && this.fresh.value === 0; const step = Math.min(Math.max(dt, 0.016), LONGEST); // eyes settle even while the clock stands still
    this.age = this.fresh.value ? 0 : this.age + step;
    this.dt.value = step * haste(this.age);
    const a = this.meterFlip, b = 1 - a; this.tex.meterOld.value = this.meter[a].texture;
    let picture = this.scene.texture;
    if (this.steady) {
      this.tex.old.value = this.history[i].texture; this.run(this.q.still, this.history[j]); picture = this.history[j].texture;
      if (!hold) for (let k = 0; k < GLOW_STEPS; k++) { const from = k ? this.glow[k - 1] : null, t = from?.texture ?? picture; this.tex.from.value = t; this.glowSize.value.set(from?.width ?? this.scene.width, from?.height ?? this.scene.height); this.run(this.q.down, this.glow[k]); }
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
    await Promise.all(this.quads.map(async ({ quad, target }) => { await this.ctx.compile([quad], null, target() ?? finalTarget, quad.camera); each(); }));
  }
  get passes(): number { return this.quads.length; }
  get bytes(): number {
    const small = this.compact ? 4 : 8, sum = (list: THREE.RenderTarget[], each: number): number => list.reduce((n, t) => n + t.width * t.height * each, 0);
    // The last ones are the depth of the solid world and of `scene`, and with steadying the way of bodies.
    return sum([this.main, this.main, ...(this.steady ? [] : [this.solid]), this.scene, ...this.glow], small) + sum([...this.history, ...(this.misty ? [this.mist] : [])], 8) + sum(this.shaded, 2) + sum(this.steady ? [this.main, this.main, this.scene] : [this.main, this.scene], 4);
  }
  dispose(): void { for (const t of [this.main, this.solid, this.scene, ...this.shaded, ...this.history, ...this.glow, ...this.meter, this.mist]) t.dispose(); this.main.depthTexture?.dispose(); for (const q of [...Object.values(this.q), ...(this.mistQuads ?? [])]) (q.material as THREE.Material).dispose(); }
}
