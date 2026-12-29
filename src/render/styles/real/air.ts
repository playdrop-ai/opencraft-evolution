/** What lies between the eye and a surface: haze by height, the Hush, water, and lit mist close by. */
import { Fn, If, abs, clamp, dot, exp, float, length, luminance, max, mix, select, smoothstep, texture, uniform, vec2, vec3, vec4, type N } from "./tsl";
import type { FrameNodes } from "../../types";
import { HUSH_TRACE, caveAir, clearSky, hazeMost, hushCover, hushKeep, hushSky, landEnd, waterKeep } from "../../core/hush";
import { cameraOpen } from "../../core/surroundings";
import { screenRay } from "../../moments/view";
import type { Sky } from "./sky";
import { Submerged } from "./submerged";

/** Lit mist in front of the camera. Returns vec4(light added, share of light kept). */
export interface Mist { at(metres: N): N }

/** Light of the shared air colours in this style, for the exposure of a moonlit night. By day the light of the Hush is measured against that of the hour. */
const HUSH_POWER = 0.85, CAVE_POWER = 0.4;
/** Most that lit mist may add around a diver in open water: a share of the light in the water, and one that does not ask for the hour. */
const MIST_SHARE = 0.45, LAMP_HALO = 0.08;
/**
 * While the Hush is still climbing the sky it stands as a dark curtain before the last light. Exposure is that of the
 * evening then, not of the night, and the curtain is darker by this share, or both would be the same grey. The picture
 * goes dark only as the sky closes. 0 while the curtain hangs, 1 once the Hush is full.
 */
export const HUSH_CURTAIN = 0.4, SETTLE_FROM = 0.45;
export const hushSettled = (hush: N): N => smoothstep(SETTLE_FROM, 1, hush);
/** Brightness of the Hush far away against a full one. */
const curtain = (hush: N): N => mix(float(HUSH_CURTAIN), float(1), hushSettled(hush));

export class Air {
  /** Share of open sky around the camera, so caves do not fill with daylight haze. */
  readonly openness = uniform(1);
  readonly density = uniform(0.0006);
  /** 1 while the night's cold still lies on the water and the sun has just come up. */
  readonly dawn = uniform(0);
  /** What stands around a diver in place of air. */
  readonly water: Submerged;
  private lit: Mist | null = null;
  constructor(private readonly sky: Sky, private readonly nodes: FrameNodes) { this.water = new Submerged(sky, nodes, this.openness); }

  get mist(): Mist | null { return this.lit; }
  set mist(m: Mist | null) { this.lit = m && { at: (metres) => this.settled(m.at(metres), metres) }; }
  /**
   * Mist is walked as if water were six times as thick as air, and in the evening it came out many times brighter than the water itself: a flat coloured fog. In open water it
   * may add no more than a share of the light that stands there, and what a lamp in the hand needs for its halo. In caves it stays as it is, but not in what shines by itself.
   */
  private readonly settled: N = Fn(([raw, metres]: [N, N]) => {
    const m = vec4(raw).toVar(), look = screenRay().toVar(), wet = this.water.wet(look).toVar();
    If(wet.greaterThan(0.001), () => {
      const most = luminance(this.water.glow(look)).mul(MIST_SHARE).mul(waterKeep(metres).oneMinus()).add(LAMP_HALO).add(this.outside.oneMinus().mul(this.water.shines.oneMinus()).mul(50)).toVar();
      m.xyz.mulAssign(mix(float(1), most.div(most.add(luminance(m.xyz))), wet));
    });
    return m;
  });

  /** 0 deep below the ground, 1 as soon as some sky can be seen from the camera. */
  get outside(): N { return smoothstep(0.0, 0.12, this.openness); }

  /** Light that distant rock gives back inside the ground. */
  private get cave(): N { return caveAir(this.nodes).mul(CAVE_POWER); }
  /** 0 where the camera sees only rock, 1 in the open. Shared by all styles. */
  private get sees(): N { return smoothstep(0.12, 0.6, cameraOpen); }

  /**
   * The Hush far away: the shared bruised violet, drifting in slow bands here. Things in front of it turn into dark
   * shapes, which threatens more than a black screen and shows the way. Below ground it is the shared air of caves.
   */
  readonly gloom: N = Fn(([dir]: [N]) => {
    const { nodes, sky } = this, t = nodes.time, high = abs(dir.y).toVar(), at = vec2(dir.x, dir.z).div(high.add(0.35)).toVar();
    const slow: N = texture(sky.noise, at.mul(0.16).add(vec2(t.mul(0.0016), t.mul(-0.0011)))).level(0), curl: N = texture(sky.noise, at.mul(vec2(0.42, 0.3)).add(slow.r.mul(0.16)).add(vec2(t.mul(-0.003), t.mul(0.0019)))).level(0);
    const bands = slow.g.mul(0.6).add(curl.r.mul(0.7)).toVar();
    return mix(this.cave, hushSky(nodes, dir).mul(curtain(nodes.hush).mul(HUSH_POWER).mul(sky.unit)).mul(bands.mul(0.9).add(0.42)), this.sees);
  });

  /** The Hush over the open sky. Its stars, clouds and discs go at the same moment as in the other styles. */
  dimSky(color: N, dir: N): N { return mix(color, this.gloom(dir), clearSky(this.nodes).oneMinus()); }
  /** What shows where nothing was drawn. From inside the ground that is rock too far to see, never the sky. */
  behind(color: N, dir: N): N { return mix(this.cave, this.dimSky(color, dir), this.sees); }

  /** Morning mist on low water, 0 clear to 1 white: a thin sheet that thins out within a few metres of height, in drifting banks. */
  private breath(world: N, eye: N, far: N): N {
    const k = 0.4, level = 40.4, a = max(eye.y.sub(level), 0), b = max(world.y.sub(level), 0), d = b.sub(a).toVar(), bank: N = texture(this.sky.noise, world.xz.mul(0.0105).add(this.nodes.time.mul(vec2(0.0021, -0.0013)))).level(0);
    const way = select(abs(d).lessThan(0.02), exp(a.mul(-k)), exp(a.mul(-k)).sub(exp(b.mul(-k))).div(d.mul(k)));
    return exp(way.mul(far).mul(-0.05).mul(smoothstep(0.3, 0.72, bank.r.mul(0.75).add(bank.g.mul(0.25))).mul(1.5).add(0.18)).mul(this.dawn).mul(smoothstep(3, 14, far))).oneMinus();
  }

  /**
   * vec4(light added, share kept) between the eye and a world point. `sight`: land that ends in the distance fades into
   * the clouds that stand behind it, not into clear sky, or every far tree would cut a hole into them. It also takes `hid`, the share of what lies
   * behind that the far mountains cover. They are laid over the picture later, by the same end of the land, and the air leaves that share to them:
   * land and mountain then change over once. When both faded, bare haze shone through between them, and every hill had a pale rim.
   */
  private path = (sight: boolean): N => Fn(([world, eye, lamp, hid]: [N, N, N, N]) => {
    const { sky, nodes } = this, d = world.sub(eye).toVar(), far = length(d).toVar(), dir = d.div(max(far, 1e-3)).toVar();
    // Density halves every 14 m of height; the integral along a straight ray is exact.
    const fall = 0.05, rise = dir.y.mul(far).mul(fall).toVar(), start = exp(eye.y.sub(52).mul(-fall)).min(2.2), day = mix(this.openness, float(1), smoothstep(30, 90, far).mul(this.outside)).toVar();
    const path = far.mul(start).mul(select(rise.abs().lessThan(1e-3), float(1), exp(rise.negate()).oneMinus().div(rise))).mul(day.mul(0.75).add(0.25));
    const edge = smoothstep(nodes.viewDistance.mul(0.62), nodes.viewDistance.mul(0.97), far), end = landEnd(nodes, length(d.xz)).toVar();
    if (sight) end.assign(end.mul(hid.oneMinus()).div(max(end.mul(hid).oneMinus(), 1e-4)));
    // The first stone's throw is nearly clear: the land there keeps its colours, and haze only gathers over real distance.
    const thick = path.mul(this.density).mul(smoothstep(40, 210, far).mul(0.75).add(0.25)).toVar();
    const keep = max(exp(vec3(0.85, 1.0, 1.32).mul(thick).negate()), hazeMost().oneMinus()).mul(end.oneMinus()).toVar();
    // Close haze is lit from all sides; only distant haze shows the glow around a low sun, and it must meet the sky.
    const away = max(smoothstep(30, 130, far), edge).toVar(), lift = mix(float(0.16), float(0.025), away);
    const around = sky.up.mul(0.2).add(sky.toward.add(sky.away).mul(0.08)), horizon = mix(around, sky.haze(dir, lift), away.mul(0.8).add(0.2)).toVar();
    if (sight) {
      const seen = end.mul(clearSky(nodes)).mul(this.sees).toVar();
      If(seen.greaterThan(0.03).and(dir.y.greaterThan(0.006)), () => { const c = sky.cloudsPlain(dir, horizon).toVar(); horizon.assign(mix(horizon, c.xyz, c.w.mul(seen))); });
    }
    // Under the horizon the drawn land goes over into the country beyond it, the same that the sky shows there, and not into a bare wall of haze.
    If(end.greaterThan(0.004).and(dir.y.lessThan(0)), () => { horizon.assign(mix(horizon, sky.country(dir, horizon), end)); });
    // How far one sees through the Hush is the same in every style. Its own haze gives way to it, the end of the land stays hidden.
    const gloom = this.gloom(dir).toVar(), cover = hushCover(nodes).toVar(), veil = max(hushKeep(nodes, far, lamp), HUSH_TRACE).toVar();
    keep.assign(mix(keep, vec3(end.oneMinus()), cover));
    // `open` is what the sky shows here. The Hush is thick over the land long before it closes the sky, so where the land ends its dark
    // gives way to that, or every evening would draw a hard line along the horizon. A roof over the eye takes light from the haze on the way
    // (`day`) and none from the sky behind the land, or every window would show a dark strip under the horizon.
    const open = mix(mix(this.cave, horizon, this.sees), gloom, cover).toVar(), haze = mix(mix(this.cave, horizon.mul(day), this.sees), gloom, cover);
    const light = haze.mul(vec3(end.oneMinus()).sub(keep)).add(open.mul(end)).toVar();
    light.mulAssign(veil); light.addAssign(mix(gloom, open, end).mul(veil.oneMinus())); keep.mulAssign(veil);
    If(this.dawn.greaterThan(0.002), () => {
      const white = this.breath(world, eye, far).mul(clearSky(nodes)).mul(smoothstep(35, 38.5, world.y)).toVar(), raw = sky.up.mul(0.17).add(sky.haze(dir, float(0.12)).mul(0.6)).toVar();
      // Light that went from drop to drop has seen the whole sky, the lit clouds and the land: mist is nearly white.
      const glow = mix(raw, vec3(dot(raw, vec3(0.2126, 0.7152, 0.0722))), 0.55).toVar();
      light.assign(mix(light, glow, white)); keep.mulAssign(white.oneMinus());
    });
    // Around a diver there is water instead (`submerged.ts`), and with the eye at the surface in a part of the picture.
    const wet = this.water.wet(d).toVar();
    If(wet.greaterThan(0.001), () => { const around = this.water.veil(eye, dir, far).toVar(); light.assign(mix(light, around.xyz, wet)); keep.assign(mix(keep, vec3(around.w), wet)); });
    return vec4(light, clamp(keep.g, 0, 1));
  });
  readonly between: N = this.path(false);
  private readonly toSight: N = this.path(true);

  /** A surface colour as the eye sees it. `lamp` is the strongest channel of its block light; solid things had theirs in `useCell`. `hid`, only with `sight`: see `path`. */
  see(color: N, world: N, eye: N, metres: N, lamp: N = float(0), sight = false, hid: N = float(0)): N {
    const a = (sight ? this.toSight(world, eye, lamp, hid) : this.between(world, eye, lamp)).toVar(), way = world.sub(eye).toVar(), far = length(way).toVar();
    const seen = color.mul(mix(vec3(a.w.pow(0.85), a.w, a.w.pow(1.25)), this.water.keeps(a.w, far), this.water.wet(way))).add(a.xyz);
    if (!this.mist) return seen;
    const m = this.mist.at(metres).toVar();
    return seen.mul(m.w).add(m.xyz);
  }

  /**
   * For a diver who looks out: the finished picture has water laid over the whole way to a thing on the land, but only the way up to the surface is wet. This takes all of it
   * off again. `way`: from the eye to the thing. Returns vec4(colour, how far it can be trusted): 0 where the picture held next to nothing of it any more.
   */
  unveil(color: N, eye: N, way: N, metres: N): N {
    const far = length(way).toVar(), a = this.water.veil(eye, way.div(max(far, 1e-3)), far).toVar(), wet = this.mist ? a.xyz.add(this.mist.at(metres).xyz) : a.xyz;
    return vec4(max(color.sub(wet).div(max(this.water.keeps(a.w, far), 0.03)), 0), smoothstep(0.06, 0.24, a.w));
  }
}
