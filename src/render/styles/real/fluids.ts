/** Water, glowspring and window glass. They look through the finished solid picture, so they can bend and tint it. */
import * as THREE from "three/webgpu";
import { BLOCK } from "../../../content/blocks";
import type { FrameNodes, TerrainVertex } from "../../types";
import type { Air } from "./air";
import { breeze } from "./breeze";
import { sunOnBed } from "./caustics";
import type { Bounce } from "./light";
import { lava } from "./lava";
import { BLOW } from "./ground/foliage";
import { bits } from "./ground/shape";
import { farLamps, lampLight, openSky, skyShare } from "./light";
import { ROWS, type LookTables } from "./looks";
import { ICE, PANE, SIGHT, WATER, bothFaces, follow, glitter, inside, lobe, mirrors, mirrorsFromBelowRough, mirrorsRough, strip } from "./optics";
import { ripples } from "./ripples";
import type { SunShadows } from "./shadows";
import type { Sky } from "./sky";
import type { Stuff } from "./stuff";
import type { View } from "./view";
import { FETCH, RIPPLES, drifts, seaOf, waves } from "./waves";
import {
  Fn, If, Loop, abs, attribute, clamp, cos, dFdx, dFdy, depthAt, dot, exp, float, floor, fract, hash33, int, ivec3, length, linear, log2, luminance, max, min, mix, modelWorldMatrix, normalize, pixelNoise, pow, reflect, refract, screenCoordinate, screenUV, select, sign, sin, smoothstep, sqrt, step, texture, uint, uniformArray, varying,
  vec2, vec3, vec4, type N,
} from "./tsl";
import { MIRRORED_LIGHTS, type LightsOnWater } from "../../core/camps";
import { FAR_CORNERS } from "../../core/decode";
import { bedKeep, clearSky, lampPeak } from "../../core/hush";

/**
 * Share of the light that the water itself sends back, linear: over a shelf two blocks deep, and over the deep. A clear lake
 * scatters two or three parts in a hundred, green first; what else one sees in it is the bed and the sky.
 */
export const SHELF = [0.0105, 0.03, 0.029] as const;
export const DEEP = [0.0035, 0.0125, 0.0125] as const;
/** Metres over which the bed is shown to fall away from the shore, how many places on the water are asked for that, and by how much the bed may be shown to rise there. */
const SHELF_WIDE = 3.2, SHELF_LOOKS = 4, SHELF_RISE = 1.2;
/** Metres around the bed itself over which its steps are eased, how many places on it are asked, and the step from which on it is no bed any more but a post or a cliff. */
const STEP_WIDE = 2.6, STEP_LOOKS = 2, STEP_MOST = 3;
/** How far behind its edge a bank still counts as one, in metres, how high the land is that a look may graze on top of that, and the most of both. What stands farther before the place that was asked for only hides it. */
const BANK_DEEP = 1.6, BANK_LOW = 0.25, BANK_MOST = 4;
/** Most that a mirror gives back of a light that stands in it as a point. Beyond that single pixels would only burn holes into the picture. */
const GLARE = 40;
/** Share that the surface throws back from below up to which a diver looks out through it, how far to both sides of that the change is spread, and how much brighter than what the camera takes for full light the sun may stand there. */
const WINDOW = 0.35, WINDOW_SOFT = 0.2, SUN_BELOW = 6;
/** How much brighter than its mean a flake of the glitter may be. Without steadying it is less, for nothing takes the edge off it. */
const FLAKE = 6, FLAKE_BARE = 3;
/** What is left of the colours of the land where too much water lies before it: a dark shape before the sky. */
const SILHOUETTE = [0.05, 0.06, 0.042] as const;
/** Half the width of the lead between two panes, of that around amber ones, and of the strip that crosses those. */
const LEAD = 0.028, LEAD_AMBER = 0.031, LEAD_CROSS = 0.017;
/** What one metre of ice takes from red, green and blue. Clear ice is nearly as clear as water, so a flame behind it stays warm; what makes it white is in it. */
const ICE_TAKES = [0.27, 0.075, 0.04] as const;
/** Colour of a wall that nobody has seen, where only its light can be guessed. */
const ROCK = linear("#8a5a45");

/** How far water is drawn on into the solid block at its shore. */
const INTO = 0.75;
/**
 * Where the water stands. The mesh ends at the squares of the blocks, the shore of this look does not (`body.ts`): it may lie
 * inside of them. So every side that has a full block beside it goes on a little way into that block, where the land hides it.
 * Read from the packed words and with sums alone, for the reason told in `decode.ts`.
 */
function waterPosition(v: TerrainVertex): { position: N; bankUV: N } {
  const raw = attribute("position", "uvec4"), turn = int(bits(raw.y, 22, 3)), masks = raw.z.shiftRight(uint(16)), top = float(int(bits(raw.y, 16, 7)).equal(int(2)));
  const far = ([a, b]: readonly [number, number]): N => float(turn.equal(int(a)).or(turn.equal(int(b)))), solid = (i: number): N => float(bits(masks, 4 + i, 1)), u = far(FAR_CORNERS.u), w = far(FAR_CORNERS.v);
  const reach = vec3(u.mul(solid(1)).sub(u.oneMinus().mul(solid(0))), 0, w.mul(solid(3)).sub(w.oneMinus().mul(solid(2)))).mul(top.mul(INTO));
  // A merged quad can span many blocks along the bank but only one across it (a shore bit prevents a merge).
  return { position: v.position.add(reach), bankUV: varying(vec2(u, w).add(reach.xz), "v_bankUV") };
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

/** A place on the water, as both sides of it are asked about it. All of these are set before the ways part. */
interface Place {
  wp: N; dir: N; toEye: N; dist: N; z: N; top: N; spring: N;
  /** Place in the plane of the surface, metres a pixel is wide there, two slow noises, and what stirs the water, as `Stirred` has it. */
  lie: N; pixel: N; a: N; c: N; room: N; outside: N; flows: N;
  /** The surface toward the eye, how much it looks at it, and twice the slope that no pixel shows, squared. */
  n: N; seen: N; nv: N; wide: N;
  /** What stands behind, bent: where in the picture, how far behind the surface along the view, and how far along the straight ray. */
  at: N; straight: N; perZ: N;
  /** The mirrored ray, its share, what the picture knows of it, whether it ends in the open sky, and whether no lamp close by can be in it. */
  r: N; share: N; held: N; open: N; bare: N; grain: N;
  /** For a diver: the ray that goes out through the surface, 1 where `held` and `open` tell of that one and not of the mirrored one, and how far it went to what it met. */
  out: N; aimed: N; reach: N;
}

export class Fluids {
  readonly water: THREE.NodeMaterial;
  readonly glass: THREE.NodeMaterial;
  private readonly solid: N;
  private readonly depth: N;
  /** A place on the water, in the world. */
  private readonly at: N;
  private readonly bankUV: N;

  constructor(private readonly d: FluidDeps) {
    this.solid = texture(d.solid); this.depth = texture(d.depth);
    const { position: water, bankUV } = waterPosition(d.vertex);
    this.bankUV = bankUV; this.at = varying(modelWorldMatrix.mul(vec4(water, 1)).xyz, "v_waterWorld");
    const make = (name: string, node: N, position: N): THREE.NodeMaterial => {
      const m = new THREE.NodeMaterial(); m.name = name; m.positionNode = position; m.fragmentNode = node; m.lights = m.fog = false; m.toneMapped = false; m.side = THREE.DoubleSide; m.depthWrite = true; return m;
    };
    this.water = make("real-water", this.shadeWater(), water); this.glass = make("real-glass", this.shadeGlass(), d.vertex.position);
  }

  /** The picture to look through can lie elsewhere every frame. */
  through(t: THREE.Texture): void { this.solid.value = t; }

  private color(at: N): N { return this.solid.sample(at).level(0).rgb; }
  private metres(at: N): N { return this.d.view.metres(depthAt(this.depth, at, this.d.webgpu)); }
  /** Metres to a place along the view, and not along the ray to it. */
  private ahead(eye: N): N { return dot(eye, (this.d.view.toWorld as N).element(2).xyz).negate(); }
  /** What a pixel is wide, `dist` metres off. */
  private pixel(dist: N): N { const { spread, size } = this.d.view as unknown as { spread: N; size: N }; return dist.mul(spread.y).mul(2).div(size.y); }

  /**
   * Where in the picture stands what is seen through a surface `z` metres ahead that moves it by `by`, in metres where it stands, `far` metres ahead. Nothing is taken from
   * outside of the picture, or its rim would be drawn out into bands, and nothing that stands in front of the surface.
   */
  private bent(by: N, far: N, z: N): N {
    const { toWorld, spread } = this.d.view as unknown as { toWorld: N; spread: N }, rim = min(screenUV, screenUV.oneMinus()), room = min(min(rim.x, rim.y).div(0.06), 1);
    const move = vec2(dot(by, toWorld.element(0).xyz).div(spread.x), dot(by, toWorld.element(1).xyz).div(spread.y).negate()).div(max(far, 0.1).mul(2)), at = screenUV.add(clamp(move, -0.06, 0.06).mul(room)).toVar();
    return select(this.metres(at).lessThan(z), screenUV, at);
  }

  /**
   * What the picture itself knows of a mirrored ray. Sets `held` to vec4(light, how sure), `open` to 1 where the ray ends in the open sky, and `bare` to 0 where the picture
   * may hold a lamp close by. A flame has no depth, so a ray goes through it to what stands behind; but what is farther off than any lamp shines is not the lamp.
   * `wide`: slope that no pixel shows. It draws a mirror image out, up and down, the more the farther from the water a thing stands. `reach`, if asked for, is set to the metres
   * that the ray went.
   */
  private mirrored(held: N, open: N, bare: N, from: N, r: N, p: { grain: N; wide: N; dist: N; reach?: N }): void {
    const { sky } = this.d, view = this.d.view as unknown as { now: N; shift: N; planes: N; spread: N; size: N }, way = view.now.mul(vec4(r, 0)).toVar();
    If(way.w.greaterThan(-0.15), () => {
      // The picture shows what lies `shift` beside a pixel, and `now` knows nothing of that.
      const found = follow(view.now.mul(vec4(from, 1)).toVar(), way, float(SIGHT), p.grain, view.planes.y, (q) => this.metres(q.sub(view.shift)));
      // Inside the ground rock that is too far off to be drawn looks like sky, and it must not shine.
      open.assign(found.open.mul(smoothstep(0.02, 0.3, this.d.vertex.sky)));
      If(found.sure.greaterThan(0.001), () => {
        p.reach?.assign(found.far);
        bare.assign(mix(float(1), smoothstep(10, 15, found.far), found.sure));
        const at = found.at.sub(view.shift).toVar(), light = this.color(at).toVar(), draw = sqrt(p.wide.mul(0.5)).mul(0.6).div(view.spread.y).mul(found.far.div(found.far.add(p.dist))).min(0.1).toVar();
        If(draw.mul(view.size.y).greaterThan(1), () => {
          const below = at.add(vec2(0, draw.mul(0.6))).toVar(), near = this.metres(below).greaterThan(this.metres(at).mul(0.9));
          light.assign(light.mul(0.45).add(this.color(at.sub(vec2(0, draw)).max(0.001)).mul(0.3)).add(this.color(select(near, below, at)).mul(0.25)));
        });
        // The disc of the sun is not taken from here. It has a mirror image of its own, as wide as the waves make it.
        held.assign(vec4(light, found.sure.mul(mix(float(1), smoothstep(0.9993, 0.998, dot(r, sky.lightDir)), found.open))));
      });
    });
  }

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
    const { vertex: v, nodes, air, view, noise } = this.d;
    return Fn(() => {
      const wp = this.at.toVar(), eye = wp.sub(view.eye).toVar(), dist = length(eye).toVar(), dir = eye.div(dist).toVar(), z = this.ahead(eye).toVar();
      const top = v.face.equal(int(2)), color = vec3(0).toVar();
      If(v.block.equal(int(BLOCK.lava)), () => {
        // The same four sides that extend under the bank also cool the crust. Only a narrow band goes dark,
        // even in a single block of lava or when the rock it touches is off camera.
        const q = this.bankUV, seams = v.seams;
        const dx = min(q.x.add(seams.x.oneMinus()), q.x.oneMinus().add(seams.y.oneMinus()));
        const dz = min(q.y.add(seams.z.oneMinus()), q.y.oneMinus().add(seams.w.oneMinus()));
        const shore = select(top, smoothstep(0.18, 0.01, min(dx, dz)), float(0));
        color.assign(lava(noise, wp, top, nodes.time, { eye: view.eye, shore }));
      }).Else(() => {
        color.assign(this.waterColor(wp, dir, dist, z, top));
      });
      // Close before the eye the camera cuts the surface off. Toward that line it goes over into what is drawn beyond it, where `air` has the other side already.
      const seen = max(air.see(color, wp, view.eye, z, lampPeak(v.blockLight)), vec3(0)).toVar(), gone = air.water.cutAt(z).toVar();
      If(gone.greaterThan(0), () => { seen.assign(mix(seen, this.color(screenUV), gone)); });
      return vec4(seen, 1);
    })();
  }

  /**
   * How much water lies before the wind at a place: 0 close behind the bank it comes over, 1 where it has run over the water for sixteen metres. So a pond stays a mirror under a wind that roughens
   * a lake, and a lake is smooth in the lee of its bank, of an island, or of a wall that someone built in it. This asks the blocks themselves, so it is only known around the eye and on the best
   * settings; all other water counts as open. `uneven`, 0 to 1, draws the places in and out, or the lee would end along a line.
   */
  private fetch(wp: N, dist: N, uneven: N): N {
    const { bounce } = this.d, open = float(1).toVar();
    // The window of the blocks may end 56 metres off along an axis.
    if (bounce?.lampsApart) If(bounce.share.greaterThan(0).and(dist.lessThan(36)), () => {
      const y = int(floor(wp.y.sub(0.3))).toVar(), drawn = uneven.mul(0.8).add(0.6).toVar(), run = float(1).toVar(), sum = float(0).toVar();
      for (const [metres, part] of FETCH) {
        // Between the middles of four columns, so that no edge of a block is seen in the waves.
        const at = wp.xz.sub(vec2(...BLOW).mul(drawn.mul(metres))).sub(0.5).toVar(), home = floor(at).toVar(), f = at.sub(home).toVar(), k = f.mul(f).mul(f.mul(-2).add(3)).toVar();
        const wet = (x: number, z: number): N => select(bounce.waterAt(ivec3(int(home.x).add(int(x)), y, int(home.y).add(int(z)))), float(1), float(0));
        run.mulAssign(mix(mix(wet(0, 0), wet(1, 0), k.x), mix(wet(0, 1), wet(1, 1), k.x), k.y)); sum.addAssign(run.mul(part));
      }
      open.assign(mix(float(1), sum, smoothstep(36, 26, dist).mul(bounce.share)));
    });
    return open;
  }

  private waterColor(wp: N, dir: N, dist: N, z: N, onTop: N): N {
    const { vertex: v, nodes, noise, mirror, view, air } = this.d, t = nodes.time;
    const top = onTop.toVar(), spring = v.block.equal(int(BLOCK.glowspring)).toVar(), under = air.water.under.toVar();
    // Sides of falls run downward.
    const lie = select(top, wp.xz, vec2(wp.x.add(wp.z), wp.y.mul(0.45).add(t.mul(1.5)))).toVar(), w = (at: N): N => texture(noise, at);
    const { slow, quick } = drifts(lie, t), a = w(slow).toVar(), c = w(quick).toVar();
    // One looks along far water, so a pixel holds a hand's width of it from side to side, and metres of it away from the eye.
    const pixel = this.pixel(dist).toVar(), flat = normalize(dir.xz.add(1e-5)).toVar(), low = max(abs(dir.y), 0.02).toVar();
    const across = select(top, vec2(flat.y.negate(), flat.x).mul(pixel), vec2(pixel.mul(1.4), 0)).toVar(), along = select(top, flat.mul(pixel.div(low)), vec2(0, pixel.mul(0.63))).toVar();
    // The wind comes in where the sky does, and takes hold of a lake sooner than of a pond. It leaves cat's paws and smooth lanes.
    const { ruffle, lanes } = breeze(noise, lie, t, pixel.div(pow(low, 0.7))), outside = smoothstep(0.1, 0.85, v.sky).toVar(), room = this.fetch(wp, dist, a.r).toVar();
    const flows = select(float(v.variant.bitAnd(int(15))).greaterThan(0), float(1), float(0)).toVar(), { roused, long, short } = seaOf({ ruffle, lanes, outside, room, flows });
    // What falls is carried down by `lie` alone, or some of the waves would climb.
    const { lean, lost } = waves(lie, select(top, t, float(0)), across, along, { long: select(top, long, float(1)), short: select(top, short, float(1)).mul(c.r.mul(0.9).add(0.55)), bend: a.a, bendShort: c.a }, mirror);
    // Whoever wades or falls in sends out rings. They bend the mirror and the bed as the waves do.
    If(top, () => { ripples(wp, dist, across, along, lean, lost); });
    const wide = lost.add(min(roused, 1.3).mul(1.2).add(0.4).mul(RIPPLES)).toVar();
    const n = select(top, normalize(vec3(lean.x, 1, lean.y)), normalize(v.normal.add(v.tangent.mul(lean.x)).add(vec3(0, lean.y, 0)))).toVar();
    // The far side of a wave is hidden by the near one. What would look away from the eye is turned until it just does not.
    const toEye = dir.negate().toVar(), near = n.mul(select(dot(v.normal, dir).greaterThan(0), float(-1), float(1))).toVar(), seen = normalize(near.add(toEye.mul(max(float(0.04).sub(dot(near, toEye)), 0)))).toVar(), nv = clamp(dot(seen, toEye), 0.02, 1).toVar();

    // What lies behind, bent by the waves: light goes into water toward the steeper, and out of it toward the flatter way.
    const perZ = dist.div(max(z, 0.05)).toVar(), straight = max(this.metres(screenUV).sub(z), 0).toVar(), tall = select(top, straight.mul(perZ).mul(abs(dir.y)), straight).min(2.5);
    const at = this.bent(n.sub(v.normal).mul(tall).mul(select(under, float(1 - WATER), float(1 / WATER - 1))), z.add(straight), z).toVar();

    // Of waves too fine to see, one sees more of the sides that lean toward the eye. So far water mirrors the sky well above the horizon.
    const lifted = normalize(seen.add(toEye.sub(seen.mul(nv)).mul(lost.mul(0.5).div(nv.add(sqrt(lost.mul(0.5)).mul(0.8)))))), r = reflect(dir, lifted).toVar();
    r.y.assign(select(top, max(abs(r.y), 0.015).mul(select(under, float(-1), float(1))), r.y)); r.assign(normalize(r));
    const share = mirrorsRough(nv, lost).toVar(), grain = pixelNoise(screenCoordinate.xy, view.frame).toVar(), held = vec4(0).toVar(), open = float(0).toVar(), bare = float(1).toVar();
    // Through the window over a diver next to nothing is mirrored. There the same walk goes out along the bent ray instead, and finds the banks and trees that stand around the water.
    const out = vec3(0, 1, 0).toVar(), aimed = float(0).toVar(), reach = float(0).toVar();
    // Around its rim some pixels look out and some do not, each with its own turn of the grain, and steadying makes a soft change of it. Where nothing is steadied that would stay as dots.
    If(under, () => {
      share.assign(mirrorsFromBelowRough(nv, wide)); out.assign(normalize(refract(dir, seen, float(WATER)).add(vec3(0, 1e-3, 0))));
      aimed.assign(step(share, mirror ? fract(grain.mul(13.7)).sub(0.5).mul(WINDOW_SOFT * 2).add(WINDOW) : float(WINDOW)));
    });
    if (mirror) If(dist.lessThan(110), () => { this.mirrored(held, open, bare, wp.add(seen.mul(aimed.mul(-0.06).add(0.03))), mix(r, out, aimed).toVar(), { grain, wide: lost, dist, reach }); held.w.mulAssign(smoothstep(110, 85, dist)); });

    const place: Place = { wp, dir, toEye, dist, z, top, spring, lie, pixel, a, c, room, outside, flows, n, seen, nv, wide, at, straight, perZ, r, share, held, open, bare, grain, out, aimed, reach }, color = vec3(0).toVar();
    If(under, () => { color.assign(this.fromBelow(place)); }).Else(() => { color.assign(this.fromAbove(place)); });
    return color;
  }

  /**
   * How deep the water is shown to be, and how much of a shore it has here, 0 to 1. Water has no edges inside it: over a step of the bed its colour changes across a
   * stride, not along a line, and at a bank the bed rises as a beach does. So a few places are asked around this one, that turn from picture to picture: steadying
   * makes a soft disc of them. `bed`: the place on the bed that is seen here.
   *
   * What a pixel gets from its looks must not hang on how they happen to turn, or a woven net lies on the water. So each of them only tells of what it really met: of
   * the bed if it came down close to this piece of it, and of a bank if that begins where the look was sent. The lower the eye, the farther apart these two are: a
   * look that goes in three metres off may come down thirty metres away, and a post before the eye hides half of the lake.
   */
  private eased(p: Place, deep: N, bed: N): { eased: N; shore: N } {
    const { view } = this.d, { a, c, dist, top, wp } = p, own = deep.min(9).toVar(), eased = own.toVar(), shore = float(0).toVar();
    If(top.and(dist.lessThan(45)), () => {
      const now = view.now as N, east = now.element(0).toVar(), south = now.element(2).toVar(), high = max(view.eye.y.sub(wp.y), 0.02).toVar();
      // Where no pictures are added up, a turn of its own for each pixel would stay on the screen as a band of dots. There pixels side by side turn alike.
      const steady = this.d.mirror, swing = (steady ? p.grain : a.b).mul(Math.PI * 2).toVar(), jump = steady ? fract(p.grain.mul(13.7)).toVar() : float(0.5);
      // (A little is known to be water before anybody is asked, or a single look could make a shore.)
      const dry = float(0).toVar(), asked = float(0.4).toVar(), off = float(0).toVar(), agreed = float(1).toVar();
      /** One look at a place `low` metres under the water, `wish` metres beside `home`. `part`: what it counts for the shore. */
      const ask = (onBed: boolean, home: N, from: N, low: N, wish: N, part: N): void => {
        // One that would leave the picture is cut short at its rim, and tells the less the shorter it is. To drop such looks would leave a pixel before the feet with two or
        // three of them, and those do not agree with the ones of the next.
        const goes = east.mul(wish.x).add(south.mul(wish.y)).toVar(), rim = (v: N): N => vec4(v.w.add(v.x), v.w.sub(v.x), v.w.add(v.y), v.w.sub(v.y)), room = max(rim(from), 0).div(max(rim(goes).negate(), 1e-4)).toVar(), cut = min(min(min(room.x, room.y), min(room.z, room.w)).mul(0.97), 1).toVar(), by = wish.mul(cut).toVar();
        const spot = from.add(goes.mul(cut)).toVar(), ahead = max(spot.w, 0.1).toVar(), q = vec2(spot.x.div(ahead).mul(0.5).add(0.5), spot.y.div(ahead).mul(-0.5).add(0.5)).sub(view.shift).toVar();
        // How far the look went, as a share of the way to that place, and as another at which it went through the surface. So much under the water it ended.
        const went = this.metres(clamp(q, 0.001, 0.999)).div(ahead).toVar(), reach = high.add(low).toVar(), enters = high.div(reach).toVar(), y = reach.mul(went).sub(high).toVar();
        const flat = home.add(by).sub(view.eye.xz).toVar(), long = length(flat).toVar(), known = step(0.1, spot.w).mul(step(abs(q.x.sub(0.5)), 0.5)).mul(step(abs(q.y.sub(0.5)), 0.5)).toVar(), weighs = known.mul(part).mul(cut).toVar();
        // A bank stands where the look would have gone in, or a little before it. A post, a jetty and the hand of the player stand somewhere on the way. Along a shore a look
        // grazes the low land for metres before it would get to the water's height, the farther off and the lower the eye the more: that much is granted to a bank.
        const gap = enters.sub(went).mul(long).toVar(), grazes = min(long.div(reach).mul(BANK_LOW).add(BANK_DEEP), BANK_MOST), hand = enters.mul(long).mul(smoothstep(0.8, 1.3, went.mul(long)).mul(0.5).add(0.5));
        const bank = smoothstep(1, 0.6, gap.div(min(hand, grazes).max(0.05))).mul(smoothstep(-1.7, -1.25, y)).toVar();
        // What it meets a hand under the water right there is as good as land.
        const land = smoothstep(0.35, 0.03, y).mul(smoothstep(-0.8, -0.1, gap)).toVar();
        dry.addAssign(land.mul(bank).mul(weighs)); asked.addAssign(mix(float(1), bank, step(y, 0)).mul(weighs));
        // The bed counts the more the closer the look came down to it. A step of a block is eased, and a whole wall not at all. (A look at the surface tells
        // nothing of it: what stands upright is met by each of those at another height.) Two looks to both sides have to agree that it is a bed: beside a post one of
        // them goes by, and along a wall what the one finds too high the other finds too low.
        if (!onBed) return;
        const lies = view.eye.xz.add(flat.mul(went)).sub(bed.xz).toVar(), rises = y.sub(own).toVar(), close = max(dot(lies, lies).div(STEP_WIDE * STEP_WIDE).oneMinus(), 0), alike = max(rises.mul(rises).div(STEP_MOST * STEP_MOST).oneMinus(), 0).toVar();
        off.addAssign(rises); agreed.assign(min(agreed, close.mul(alike).mul(alike).mul(step(0.03, y)).mul(known)));
      };
      // Over a bed a block deep all looks go to the surface, for there the shore is everything. Where it is deeper two of them go to the bed. Each has another that looks
      // the opposite way, so at the very edge of a straight shore half of them are dry however they turn.
      const shoal = smoothstep(1.5, 1, own).toVar(), all = shoal.mul(STEP_LOOKS).add(SHELF_LOOKS).toVar();
      const way = (deepTurn: number, shoalTurn: number): N => { const turn = swing.add(mix(float(deepTurn), float(shoalTurn), shoal).mul(Math.PI)).toVar(); return vec2(cos(turn), sin(turn)); }, ring = (i: N): N => sqrt(jump.add(i).div(all)).mul(SHELF_WIDE);
      const surface = now.mul(vec4(wp, 1)).toVar(), low = max(wp.y.sub(bed.y), 0).mul(shoal.oneMinus()).toVar(), home = mix(bed.xz, wp.xz, shoal).toVar(), ground = now.mul(vec4(home.x, wp.y.sub(low), home.y, 1)).toVar(), seenThrough = high.div(high.add(low)).toVar();
      // (Those two take the inner rings there, so that they still come down near enough to tell of a step.)
      for (const [i, deepTurn, shoalTurn] of [[0, 0, 0], [1, 1, 1], [2, 0.5, 1 / 3], [3, 1.5, 4 / 3]] as const) ask(false, wp.xz, surface, float(0), way(deepTurn, shoalTurn).mul(ring(shoal.mul(STEP_LOOKS).add(i))), float(1));
      for (const [i, deepTurn, shoalTurn] of [[0, 0.25, 2 / 3], [1, 1.25, 5 / 3]] as const) ask(true, home, ground, low, way(deepTurn, shoalTurn).mul(mix(jump.mul(0.5).add(0.3).mul(STEP_WIDE), ring(float(i)), shoal)), seenThrough.mul(seenThrough));
      const sum = own.add(off.mul(agreed).div(STEP_LOOKS)).toVar(); sum.assign(max(sum.add(a.b.add(c.g.mul(0.5)).sub(0.75).mul(0.7).mul(smoothstep(0.4, 1.6, sum))), 0));
      // Along a straight shore half of the looks are dry at its very edge. A bed that is only a block deep comes all the way up there, and beside a sheer wall the deep stays deep.
      shore.assign(min(dry.div(asked).mul(2 * (1 + 0.4 / SHELF_LOOKS)), 1));
      // A beach is wide and flat. In deep water a few dry looks are no more than a post.
      const rises = mix(pow(shore, 1.3), pow(shore.oneMinus(), 1.35).oneMinus(), shoal);
      sum.subAssign(min(sum, SHELF_RISE).mul(smoothstep(4, 1.5, sum).mul(0.65).add(0.35)).mul(rises));
      eased.assign(mix(sum, own, smoothstep(32, 45, dist)));
    });
    return { eased, shore };
  }

  /** Refraction moves the image, but the other looks use the straight sight line
   * for visibility. Keep the same limit even from just above the water. */
  private sight(p: Place, eased: N, deep: N, through: N): N {
    const slant = through.add(0.1).div(deep.add(0.1)).clamp(1, 12);
    return select(p.top, mix(eased.mul(slant), through, smoothstep(30, 45, p.dist)), through);
  }

  private fromAbove(p: Place): N {
    const { vertex: v, nodes, sky, shadows, air, view, noise, bounce } = this.d, { wp, dir, toEye, dist, z, top, spring, lie, pixel, a, c, room, outside, flows, n, seen, nv, wide, at, straight, perZ, r, share, held, open, bare, grain } = p, t = nodes.time, w = (q: N): N => texture(noise, q);
    const behind = this.metres(at).toVar(), through = max(behind.sub(z), 0).mul(perZ).toVar(), floorAt = view.eye.add(view.worldRay(at).mul(behind)).toVar(), deep = max(wp.y.sub(floorAt.y), 0).toVar(), { eased, shore } = this.eased(p, deep, floorAt);
    // The way of the eye through the water follows the eased depth, or it would draw the edge of the bed again.
    const way = this.sight(p, eased, deep, through).toVar();

    // Light in the open, what of it the sun sends here, and that part alone which can stand in the water as an image: a cloud leaves light, but no sun.
    const cloud = sky.cloudShade(wp).toVar(), lets = float(0).toVar(), clearing = clearSky(nodes).toVar();
    If(v.sky.greaterThan(0), () => { lets.assign(shadows.visible(wp, vec3(0, 1, 0), grain, smoothstep(0.8, 1, v.sky)).mul(smoothstep(0, 0.1, v.sky))); });
    const free = sky.lightColor.mul(cloud).toVar(), sun = free.mul(lets).toVar(), beam = sky.lightColor.mul(lets).mul(clamp(cloud.sub(0.4).div(0.6), 0, 1)).mul(clearing).toVar();
    const daylight = skyShare(v.sky).toVar(), lamps = lampLight(v.blockLight).toVar(), above = openSky(sky, vec3(0, 1, 0)).toVar(), skyLight = above.mul(daylight).add(lamps).toVar(), high = max(sky.lightDir.y, 0).toVar(), sunDown = sun.mul(high).toVar(), falls = skyLight.add(sunDown).div(Math.PI).toVar();

    // The bed. What is wet is darker, and a little fine silt lies where it is deep.
    const ground = this.color(at).toVar();
    // Where the blocks around are known the bed is drawn wet already (`shore` in bounce.ts), as far as that goes. Twice would be too dark. (It knows nothing of springs.)
    const soaked: N = bounce ? bounce.share.mul(smoothstep(54, 40, dist)).mul(select(spring, float(0), float(1))) : float(0);
    ground.mulAssign(mix(vec3(1), mix(vec3(0.86, 0.87, 0.88), vec3(1), soaked), smoothstep(0, 0.1, deep))); ground.mulAssign(mix(vec3(1), vec3(0.93, 0.88, 0.78), smoothstep(0.3, 2.4, deep).mul(a.g.mul(0.6).add(0.4)).mul(top.select(1, 0))));
    // How much of the bed shows is the same in all styles.
    const kept = bedKeep(eased, way).pow(a.g.mul(0.3).add(0.85)).toVar();
    // Bright nets of light on the bed, drawn by the waves between it and the sun. Those only gather what comes as a beam, so the share of the sky and of a cloud lies there as it did.
    const fallen = sky.lightColor.g.mul(high).mul(smoothstep(0, 0.1, v.sky)).toVar(), beamed = fallen.mul(clamp(cloud.sub(0.4).div(0.6), 0, 1)).div(fallen.mul(cloud).add(skyLight.g).max(1e-4)), strong = air.water.gathers(deep).mul(smoothstep(9, 6, deep)).mul(smoothstep(60, 22, dist)).mul(beamed).toVar();
    If(top.and(strong.greaterThan(0.004)).and(kept.greaterThan(0)), () => {
      // The bed may lie in the shade of a bank or a jetty while the water before it does not, and the other way round. (WebGL has no hard test, see `quick`, and asks the soft one.)
      const bed = floorAt.add(sky.lightDir.mul(0.12)).toVar(); strong.mulAssign(this.d.webgpu ? shadows.quick(bed, lets) : shadows.visible(bed, vec3(0, 1, 0), grain, lets));
      If(strong.greaterThan(0.004), () => {
        // Half of what a pixel holds of the bed, and what dust in the water spreads on the way to it, as for a diver.
        const soft = pixel.mul(through.div(dist).add(1)).mul(0.5).div(sqrt(max(abs(dir.y), 0.05))).add(through.mul(0.004));
        ground.mulAssign(sunOnBed(sky, t, { at: floorAt, level: wp.y, room, outside, flows, soft, pairs: this.d.mirror }).sub(1).mul(strong).add(1));
      });
    });

    // Red goes first. Over a shelf blue stays as long as green, in the deep it goes a little before, for hardly a lake is without a leaf in it.
    const reach = max(eased, way.mul(0.3)).add(a.g.sub(0.5).mul(0.8)).toVar(), absorb = vec3(kept.pow(1.75), kept, kept.pow(mix(float(0.94), float(1.14), smoothstep(0.8, 4, reach)))).toVar();
    // The little light that clear water sends back by itself: olive green over a shelf, a dark blue green over the deep. It throws more of the sun onward than back, so
    // the waves that lean against a low sun are lit from within.
    const own = mix(vec3(...SHELF), vec3(...DEEP), smoothstep(0.7, 4.4, reach)).toVar(), onward = dot(refract(sky.lightDir.negate(), vec3(0, 1, 0), float(1 / WATER)), refract(dir, seen, float(1 / WATER)).negate()).add(0.45).mul(0.55).add(1);
    // Light wanders sideways in water, so a shadow on it is only half as deep as on land. By night a lake is darker than its
    // shore: what little falls in does not come back.
    const still = sky.night.mul(nodes.hush.oneMinus()).toVar(), lit = skyLight.add(sunDown.mul(onward)).div(Math.PI).add(free.sub(sun).mul(high).mul(0.4 / Math.PI).mul(smoothstep(0.5, 0.95, v.sky))).add(above.mul(smoothstep(0.02, 0.4, v.sky)).mul(0.06));
    const murk = own.mul(still.mul(-0.7).add(1)).mul(lit).mul(select(spring, float(0.12), float(1)));
    const glow = vec3(0).toVar(); If(spring, () => { glow.assign(this.spring(lie, deep, through, straight, a, c, t)); });
    // The bed of a glowing lake lies in its brightest light. Seen from the dark hall it must not outshine the water itself.
    ground.mulAssign(select(spring, mix(float(0.62), float(0.26), smoothstep(0.1, 1.6, deep)), float(1)));
    const body = ground.mul(absorb).add(murk.mul(absorb.oneMinus())).add(glow).toVar();

    // Mirror: the scene where the ray finds it, the sky elsewhere. In a canyon the water sees a strip of sky between two walls. They stand higher the less sky reaches the water.
    const around = vec3(0).toVar();
    If(held.w.lessThan(0.999), () => {
      const lit = lamps.mul(0.6).toVar(), wall = v.sky.oneMinus().mul(1.15).sub(0.1).toVar(), rock = vec3(...ROCK).mul(openSky(sky, vec3(0, 0.3, 0)).mul(daylight.mul(0.6).add(smoothstep(0, 0.1, v.sky).mul(0.12))).add(sky.lightColor.mul(high).mul(0.1).mul(smoothstep(0.1, 0.5, v.sky))).add(lit)).div(Math.PI);
      const clear = max(smoothstep(wall.sub(0.14), wall.add(0.2), r.y.add(a.g.sub(0.5).mul(0.3))).mul(smoothstep(0.02, 0.3, v.sky)), open).toVar(), heaven = sky.haze(r, float(0.025)).toVar();
      // The sky is only asked for clouds where the mirror shows it.
      If(held.w.lessThan(0.97).and(clear.greaterThan(0.02)), () => { const puffs = sky.cloudsPlain(r).toVar(); heaven.assign(mix(heaven, puffs.xyz, puffs.w)); });
      heaven.assign(air.dimSky(heaven, r)); around.assign(mix(rock, heaven, clear));
      // Where the picture does not hold what is mirrored, ask the blocks themselves. Who looks straight down sees so little of it that a guess will do.
      if (bounce) If(held.w.lessThan(0.97).and(open.lessThan(0.5)).and(dist.lessThan(60)).and(top).and(share.greaterThan(0.0205)).and(bounce.share.greaterThan(0)), () => {
        const m = bounce.mirrored(wp.add(vec3(0, 0.06, 0)), r, float(44), grain, (q) => shadows.quick(q, smoothstep(0.35, 0.8, v.sky)).mul(cloud)).toVar();
        // Where lamps are lit one by one the grid leaves their own light out, and nobody asks for it at the far end of this ray. Some of the light that they have here stands for it.
        if (bounce.lampsApart) m.xyz.addAssign(vec3(...ROCK).mul(lit).div(Math.PI));
        around.assign(mix(around, mix(heaven.mul(smoothstep(0.0, 0.12, v.sky)), m.xyz, m.w), bounce.share.mul(smoothstep(60, 40, dist)).mul(smoothstep(0.0205, 0.024, share))));
      });
    });
    // Where no lamp is asked for one by one, a faint warm sheen stands for the images of all the flames around.
    const mirror = mix(around, held.xyz, held.w).add(lamps.mul(select(spring, float(0.012), bare.mul(bounce?.lampsApart ? 0 : 0.12))));
    // The sun's own image, broken into flakes by the waves close by. Those that a pixel can no longer hold widen it with distance into a road of light, and that road glitters.
    const half = normalize(sky.lightDir.add(toEye)).toVar(), glint = lobe(dot(seen, half), nv, dot(seen, sky.lightDir), wide).mul(mirrors(dot(half, toEye), 0.02)).toVar();
    If(top.and(dist.greaterThan(5)).and(glint.mul(beam.g).greaterThan(1e-3)), () => {
      const flakes = glitter(lie, t, pixel.mul(1.4).div(sqrt(max(abs(dir.y), 0.02))), this.d.mirror ? FLAKE : FLAKE_BARE);
      glint.mulAssign(mix(float(1), flakes, smoothstep(0.0012, 0.006, wide).mul(smoothstep(5, 16, dist))));
    });
    const color = mix(body, mirror, share).add(beam.mul(min(glint, GLARE))).toVar();

    // A flame that stands before the dark has no depth, so no ray meets it. The lamps themselves know where they are.
    if (bounce?.lampsApart) If(top.and(spring.not()).and(lampPeak(v.blockLight).greaterThan(0.15)).and(dist.lessThan(30)).and(bare.greaterThan(0.1)), () => {
      const here = bounce.share.mul(smoothstep(30, 18, dist)).mul(smoothstep(0.15, 0.3, lampPeak(v.blockLight))).mul(bare).toVar();
      const light = bounce.glints(wp, vec3(0, 1, 0), grain, (to, d2) => {
        // A flame is a hand wide and no more. The waves draw its image out into a road, not its size.
        const h = normalize(to.add(toEye)).toVar(), spread = wide.add(0.0008).add(float(0.006).div(d2.add(0.15))).toVar();
        return min(lobe(dot(seen, h), nv, dot(seen, to), spread).mul(mirrors(dot(h, toEye), 0.02)), GLARE);
      });
      color.addAssign(light.mul(here));
    });
    // Without a mirror of the scene, the camps on the far bank still lay their road over the ripples: a flame is found
    // wherever a wave is tilted right, and the warm wall behind it in a wider, fainter patch.
    if (this.d.lights) {
      const fires: N = uniformArray(this.d.lights.spots, "vec4");
      If(sky.night.greaterThan(0.2).and(spring.not()).and(top), () => {
        Loop({ start: int(0), end: int(MIRRORED_LIGHTS), name: "f" }, ({ f }: { f: N }) => {
          const fire = fires.element(f), to = fire.xyz.sub(wp).toVar(), h = normalize(normalize(to).sub(dir)), ripple = normalize(vec3(n.x.mul(2.2), n.y, n.z.mul(2.2))), rh = clamp(dot(ripple, h), 0, 1).toVar();
          const spot = (k: number): N => { const q = rh.mul(rh).mul(k - 1).add(1); return float(k * k).div(q.mul(q)); };
          color.addAssign(vec3(1.0, 0.46, 0.13).mul(fire.w).mul(spot(0.0016).mul(0.62).add(spot(0.012).mul(0.18))).mul(share.mul(1.6).add(0.05).min(1)).mul(smoothstep(0.2, 0.7, sky.night)));
        });
      });
    }

    // Foam only where water breaks: churned white where it falls.
    const foam = float(0).toVar(), read = (q: N, tiles: number): N => w(q).level(max(log2(pixel.mul(tiles * 256)), 0));
    If(float(v.variant.bitAnd(int(8))).greaterThan(0).or(top.not()), () => { foam.assign(smoothstep(0.4, 0.8, read(vec2(lie.x.mul(0.6), lie.y.mul(0.35)), 0.6).g.mul(0.7).add(c.r.mul(0.4))).mul(0.75)); });
    // Along a bank a broken line of bubbles, two fingers wide, that the small waves bring and take. The mesh knows where the bank stands, the bed where a beach comes up. A post
    // is a bank to the mesh too, but no waves run up on it, and a white ribbon around its foot looks like chalk. It fills far less of what lies around than a shore does.
    const q = this.bankUV, seams = v.seams, beside = (x: N, near: N, far: N): N => min(abs(x).add(near.oneMinus()), abs(x.oneMinus()).add(far.oneMinus())), bank = min(min(beside(q.x, seams.x, seams.y), beside(q.y, seams.z, seams.w)), deep.mul(1.5)).toVar(), line = max(pixel.mul(1.5), 0.04).toVar();
    If(top.and(spring.not()).and(bank.lessThan(line)).and(dist.lessThan(40)), () => {
      const swash = sin(t.mul(0.9).add(a.r.mul(19))).mul(0.35).add(0.65), bubbles = smoothstep(0.42, 0.68, read(lie.mul(1.9).add(vec2(t.mul(0.021), t.mul(-0.017))), 1.9).g.mul(0.65).add(c.r.mul(0.35)));
      foam.assign(max(foam, smoothstep(line, 0, bank).mul(float(0.04).div(line)).mul(bubbles).mul(swash).mul(0.5).mul(smoothstep(0.3, 0.6, shore)).mul(smoothstep(40, 26, dist))));
    });
    return mix(color, skyLight.add(sunDown).mul(0.62 / Math.PI), clamp(foam, 0, 1));
  }

  /**
   * From below: all that is over the water in a bright round window straight up, drawn together toward its rim, with the sun as the waves break it. Around it the bed and
   * the walls once more, upside down, in a mirror that never rests.
   */
  private fromBelow(p: Place): N {
    const { vertex: v, nodes, sky, air, view } = this.d, { wp, z, at, perZ, r, share, held, open, grain, out, aimed, reach } = p, daylight = skyShare(v.sky).toVar(), window = vec3(0).toVar();
    If(share.lessThan(0.999), () => {
      // What stands out there: what the walk met, and else what the picture has straight behind the surface. The less sure the walk is, the fewer pixels take its word, and
      // steadying makes a soft change of that. Only where nothing stands straight behind does a thing it is not sure of give way to the sky.
      const covered = open.mul(aimed).oneMinus().toVar(), met = held.w.mul(aimed).mul(covered).toVar(), behind = this.metres(at).toVar(), plain = step(behind, view.planes.y.mul(0.95)).mul(covered).toVar();
      const walked = met.greaterThan(mix(float(0.02), max(grain, 0.02), plain)).toVar();
      // Then how far off it is, and how the air takes it. While land is still missing the view may end close by, and the fade must not turn round.
      const to = select(walked, wp.add(out.mul(reach)).sub(view.eye), view.worldRay(at).mul(behind)).toVar(), away = select(walked, reach, max(behind.sub(z), 0).mul(perZ)).toVar();
      const there = select(walked, max(met, plain), plain).mul(smoothstep(30, max(nodes.viewDistance.mul(0.95), 45), away).oneMinus()).toVar(), thing = vec3(0).toVar(), heaven = vec3(0).toVar();
      If(there.greaterThan(0.004), () => {
        const clear = air.unveil(select(walked, held.xyz, this.color(at)), view.eye, to, this.ahead(to)).toVar();
        thing.assign(mix(vec3(...SILHOUETTE).mul(sky.ground).mul(daylight).div(Math.PI), clear.xyz, clear.w));
      });
      If(there.lessThan(0.996), () => { heaven.assign(min(air.dimSky(sky.full(out, float(1)), out).mul(daylight), vec3(float(SUN_BELOW).div(sky.exposure)))); });
      window.assign(mix(heaven, thing, there));
    });
    // What the picture does not hold lies behind the diver: the water itself, as `submerged.ts` has it that way, and through it the bed close below. In a cave no day falls into it, and a spring needs none.
    const veil = air.water.glow(r).mul(max(smoothstep(0, 0.3, v.sky), air.water.shines)), bed = vec3(0.075, 0.1, 0.08).mul(sky.ground.mul(daylight).add(lampLight(v.blockLight))).div(Math.PI);
    return mix(window, mix(veil.add(bed.mul(smoothstep(0.05, 0.9, r.y.negate()))), held.xyz, held.w.mul(aimed.oneMinus())), share);
  }

  private shadeGlass(): N {
    const { vertex: v, nodes, sky, air, view, looks, noise, bounce, shadows, stuff, mirror } = this.d;
    return Fn(() => {
      const wp = v.worldPosition.toVar(), eye = wp.sub(view.eye).toVar(), dist = max(length(eye), 0.01).toVar(), dir = eye.div(dist).toVar(), toEye = dir.negate().toVar(), z = this.ahead(eye).toVar();
      const ice = v.block.equal(int(BLOCK.ice)).toVar(), amber = v.block.equal(int(BLOCK.amber_glass)).toVar(), front = v.normal.mul(select(dot(v.normal, dir).greaterThan(0), float(-1), float(1))).toVar(), right = v.tangent.toVar(), up = v.bitangent.toVar();
      const f = fract(v.uv).toVar(), wave: N = texture(noise, v.uv.mul(0.17)).toVar(), pixel = this.pixel(dist).div(max(abs(dot(front, dir)), 0.12)).toVar(), grain = pixelNoise(screenCoordinate.xy, view.frame).toVar();
      const tint = texture(looks.ramp, vec2(wave.g.mul(0.35).add(0.6), float(v.block.mul(3)).add(0.5).div(ROWS))).level(0).rgb.toVar();
      // A place on the photograph, how it changes from pixel to pixel, and the way the eye goes along it.
      const level = abs(v.normal.y).greaterThan(0.5).toVar(), onX = abs(v.normal.x).greaterThan(0.5).toVar(), lay = (p: N): N => select(level, p.xz, vec2(select(onX, p.z, p.x), p.y.negate())), lie = lay(wp).toVar(), goes = lay(dir).toVar(), dx = dFdx(lie).toVar(), dy = dFdy(lie).toVar();

      // ---- The surface: which way it looks, how fine it is, and what lies on it and in it.
      const n = front.toVar(), wide = float(4e-4).toVar(), dust = vec4(0).toVar(), frost = float(0).toVar(), milk = float(0).toVar(), marks = float(0).toVar();
      If(ice, () => {
        // The photograph once on the face, and once more deeper in the block, where the eye gets to by the bent way. There its cracks and bubbles hang in the clear.
        const layer = float(stuff.layer("ice")), facts = stuff.facts(layer).toVar(), mean = stuff.mean(layer).xyz.toVar(), weigh = vec3(0.3, 0.5, 0.2), s = facts.x, steps = [dx.mul(s), dy.mul(s)] as const, face = stuff.tile(layer, lie.mul(s), steps);
        const deeper = lie.add(goes.div(sqrt(float(ICE * ICE).sub(dot(goes, goes)).max(0.3))).mul(0.32)), inner = mix(mean, stuff.read("colour", layer, deeper.mul(s).add(vec2(0.37, 0.61)), steps).rgb, facts.w), white = (c: N): N => smoothstep(1.3, 3.4, dot(c, weigh).div(dot(mean, weigh)));
        // Open edges have been knocked and thawed: rime and small chips, as ragged as the ice there is.
        const e = v.edges, rim = min(min(f.x.add(e.x.oneMinus()), f.x.oneMinus().add(e.y.oneMinus())), min(f.y.add(e.z.oneMinus()), f.y.oneMinus().add(e.w.oneMinus()))), chip = smoothstep(0.17, 0.02, rim.add(face.height.sub(0.4).mul(0.22)).add(wave.b.sub(0.5).mul(0.16)));
        // Trapped air forms streaks below a clean surface, broken up by smaller inclusions.
        const striae = texture(noise, deeper.mul(vec2(0.47, 1.45))).grad(dx.mul(vec2(0.47, 1.45)), dy.mul(vec2(0.47, 1.45))).toVar();
        const depth = inner.div(mean).toVar(), cloud = dot(depth, weigh).mul(0.24).add(wave.b.mul(0.28)).add(striae.r.mul(0.32)).add(striae.b.mul(0.16));
        marks.assign(white(inner)); milk.assign(smoothstep(0.39, 0.88, cloud).mul(0.46).add(0.08)); frost.assign(clamp(white(face.albedo).mul(0.7).add(chip.mul(0.7)), 0, 1));
        n.assign(normalize(front.add(right.mul(face.normal.x.mul(0.5))).add(up.mul(face.normal.y.mul(select(level, float(-0.5), float(0.5))))))); wide.assign(max(pow(face.rough, 4), 4e-4).add(frost.mul(0.1)));
      }).Else(() => {
        // No two panes hang quite alike, and none is quite flat. That is what tells glass from a hole.
        const layer = float(stuff.layer("glass_smudge")), s = stuff.facts(layer).x.toVar(), smear = stuff.tile(layer, lie.mul(s), [dx.mul(s), dy.mul(s)]), hung = hash33(ivec3(floor(wp.sub(v.normal.mul(0.5))).add(512))).sub(0.5).toVar();
        const sway = vec2(wave.r.sub(0.5), wave.a.sub(0.5)).mul(select(amber, float(0.05), float(0.014))).add(hung.xy.mul(0.012)).add(smear.normal.xy.mul(0.01)).toVar();
        dust.assign(vec4(smear.albedo, clamp(smear.height, 0, 1))); n.assign(normalize(front.add(right.mul(sway.x)).add(up.mul(sway.y)))); wide.assign(select(amber, float(16e-4), float(4e-4)));
      });
      const nv = clamp(dot(n, toEye), 0.03, 1).toVar(), r = reflect(dir, n).toVar(); r.assign(normalize(r.add(front.mul(max(float(0.02).sub(dot(r, front)), 0)))));
      // The lead between the panes is half round: `lean` is the way it looks at this place of it.
      const side = min(f, f.oneMinus()).toVar(), rim = min(side.x, side.y).toVar(), cross = f.x.add(f.y).sub(1).toVar(), off = abs(cross).mul(Math.SQRT1_2).toVar(), crossed = amber.and(off.div(LEAD_CROSS).lessThan(rim.div(LEAD_AMBER)));
      const lead = select(ice, float(0), select(amber, max(strip(rim, LEAD_AMBER, pixel), strip(off, LEAD_CROSS, pixel)), strip(rim, LEAD, pixel))).toVar(), out = select(crossed, off.div(LEAD_CROSS), rim.div(LEAD)).clamp(0, 1).mul(smoothstep(0.05, 0.015, pixel)).toVar();
      const into = select(crossed, right.add(up).mul(sign(cross)).mul(Math.SQRT1_2), select(side.x.lessThan(side.y), right.mul(sign(float(0.5).sub(f.x))), up.mul(sign(float(0.5).sub(f.y))))), lean = normalize(front.mul(sqrt(out.mul(out).mul(0.9).oneMinus())).add(into.mul(out).mul(0.95))).toVar(), leanEye = max(dot(lean, toEye), 0.1).toVar();

      // ---- The light that falls on it.
      const cloud = sky.cloudShade(wp).toVar(), lets = float(0).toVar(); If(v.sky.greaterThan(0.005), () => { lets.assign(shadows.visible(wp, front, grain, smoothstep(0.86, 0.99, v.sky)).mul(smoothstep(0, 0.1, v.sky))); });
      const sun = sky.lightColor.mul(cloud).mul(lets).toVar(), beam = sky.lightColor.mul(lets).mul(clamp(cloud.sub(0.4).div(0.6), 0, 1)).mul(clearSky(nodes)).toVar(), lit = abs(dot(n, sky.lightDir)).toVar(), daylight = skyShare(v.sky).toVar();
      const lamps = (bounce ? farLamps(v.blockLight, front.y, bounce.share) : lampLight(v.blockLight)).toVar(), base = openSky(sky, front).mul(daylight).add(lamps).toVar(), known = float(0).toVar(), shine = vec4(0).toVar();
      if (bounce) {
        const ask = (): void => { const spot = bounce.spot(wp, front).toVar(), g = bounce.gather(spot, front, front).toVar(); base.assign(mix(base, g.xyz.add(lamps.mul(bounce.unlit(wp))), g.w)); known.assign(g.w); if (!bounce.lampsApart) shine.assign(bounce.shine(spot, r)); };
        // Clear panes throw next to nothing back that is not a mirror image, and that is followed on its own below.
        const on = bounce.share.greaterThan(0); If(bounce.lampsApart ? ice.and(on) : on, ask);
      }
      // Where pixels light their lamps one by one the grid leaves them out, here as in light.ts, and ice beside a torch would stay black.
      const flames = vec3(0).toVar(), onPane = vec3(0).toVar(), onLead = vec3(0).toVar();
      // A pane only shows their images, and those only close to them; ice is lit by them.
      const peak = lampPeak(v.blockLight).toVar();
      if (bounce?.lampsApart) If(ice.and(peak.greaterThan(0.02)).and(dist.lessThan(48)).or(ice.not().and(peak.greaterThan(0.15)).and(dist.lessThan(24))), () => {
        const others = float(0).toVar();
        bounce.lamps(wp, front, float(0), grain, vec3(0), (to, light) => {
          const h = normalize(to.add(toEye)).toVar(), blur = others.mul(0.05).toVar();
          flames.addAssign(light.mul(max(dot(front, to), 0)));
          onPane.addAssign(light.mul(min(lobe(dot(n, h), nv, dot(n, to), wide.add(0.0015).add(blur)).mul(mirrors(dot(h, toEye), 0.04)), GLARE)));
          onLead.addAssign(light.mul(lobe(dot(lean, h), leanEye, dot(lean, to), blur.add(0.09)))); others.addAssign(1);
        });
        const share = bounce.share.mul(select(ice, smoothstep(48, 32, dist), smoothstep(24, 16, dist).mul(smoothstep(0.15, 0.3, peak)))).toVar(); onPane.mulAssign(share); onLead.mulAssign(share);
      });
      base.addAssign(flames.mul(known));

      // ---- What it mirrors: the picture where that holds it, then the blocks around, then the sky as far as it can be seen from here.
      const held = vec4(0).toVar(), open = float(0).toVar(), heaven = air.dimSky(sky.haze(r, float(0.025)), r).toVar(), around = heaven.mul(daylight).toVar(), clear = frost.lessThan(0.8).and(lead.lessThan(0.999)).toVar();
      if (mirror) If(clear.and(dist.lessThan(60)), () => { this.mirrored(held, open, float(1).toVar(), wp.add(front.mul(0.03)), r, { grain, wide: float(0), dist }); });
      if (bounce?.lampsApart) If(clear.and(dist.lessThan(40)).and(held.w.lessThan(0.97)).and(open.lessThan(0.5)).and(bounce.share.greaterThan(0)), () => {
        const m = bounce.mirrored(wp.add(front.mul(0.04)), r, float(18), grain, (q) => shadows.quick(q, smoothstep(0.35, 0.8, v.sky)).mul(cloud)).toVar(); m.xyz.addAssign(vec3(...ROCK).mul(lamps).mul(0.6 / Math.PI));
        around.assign(mix(around, mix(heaven.mul(smoothstep(0, 0.12, v.sky)), m.xyz, m.w), bounce.share.mul(smoothstep(40, 30, dist))));
      });
      else if (bounce) around.assign(mix(around, mix(shine.xyz, heaven.mul(clamp(luminance(shine.xyz).mul(Math.PI).div(luminance(sky.up).mul(0.5).add(1e-3)), 0, 1)), smoothstep(0.02, 0.4, daylight)), shine.w));
      const image = mix(around, held.xyz, held.w).toVar(), half = normalize(sky.lightDir.add(toEye)).toVar(), glint = beam.mul(min(lobe(dot(n, half), nv, dot(n, sky.lightDir), wide).mul(mirrors(dot(half, toEye), 0.04)), GLARE)).add(onPane).toVar();

      // ---- What shows through. A flat pane moves nothing; only where it is uneven do things behind it swim, the more the farther off they stand.
      const perZ = dist.div(max(z, 0.05)).toVar(), gap = max(this.metres(screenUV).sub(z), 0).mul(perZ).toVar(), by = n.sub(front.mul(dot(n, front))).mul(select(ice, min(gap, 1.2).mul(1 / ICE - 1), min(gap, 4).mul((1 / PANE - 1) * 0.7)));
      const at = this.bent(by, z.add(gap.div(perZ)), z).toVar(), back = this.color(at).toVar(), color = vec3(0).toVar();
      If(ice, () => {
        // The way through one block, bent toward the short one, or up to what stands in it. Whatever is behind that is seen through air again.
        const long = min(float(1).div(inside(nv, ICE)), max(this.metres(at).sub(z), 0).mul(perZ).add(0.04)).toVar(), blur = frost.mul(0.7).add(milk.mul(0.28)).add(0.03).mul(gap.min(3).div(dist.add(gap))).mul(0.045).toVar();
        // Four looks are only soft where the pictures of a moment are added up. Elsewhere they would be four copies of a lamp.
        if (mirror) If(blur.greaterThan(0.0012), () => {
          const sum = back.toVar(), turn = grain.mul(Math.PI / 2);
          for (let i = 0; i < 4; i++) { const a = turn.add(i * Math.PI / 2), q = clamp(at.add(vec2(cos(a), sin(a).mul(1.6)).mul(blur).mul(i % 2 ? 0.6 : 1)), 0.001, 0.999).toVar(); sum.addAssign(select(this.metres(q).lessThan(z), back, this.color(q))); }
          back.assign(sum.div(5));
        });
        const all = base.add(sun.mul(lit)).div(Math.PI).toVar(), kept = exp(vec3(...ICE_TAKES).mul(long).negate()).toVar(), veil = exp(long.mul(milk.mul(0.85).add(0.1)).negate()).oneMinus().toVar();
        const body = mix(mix(back.mul(kept), vec3(0.4, 0.55, 0.62).mul(all), veil), vec3(0.6, 0.72, 0.78).mul(kept.sqrt()).mul(all), marks.mul(0.5)), face = mix(body, vec3(0.72, 0.78, 0.82).mul(all), frost.mul(0.78));
        color.assign(mix(face, mix(image, base.div(Math.PI), frost), mirrors(nv, 0.018).mul(frost.mul(-0.7).add(1))).add(glint.mul(0.5)));
      }).Else(() => {
        const both = bothFaces(mirrors(nv, 0.043)).toVar(), all = base.add(sun.mul(lit)).toVar(), thick = select(amber, wave.g.sub(0.5).mul(0.7).add(1), float(1)).add(smoothstep(0.1, 0, rim).mul(0.8)).div(inside(nv, PANE)), pass = select(amber, tint.mul(tint).mul(1.7).add(0.04), mix(vec3(0.93), tint, 0.22));
        const pane = back.mul(pow(pass, vec3(thick))).mul(both.oneMinus()).add(image.mul(both)).add(glint.mul(1.9)).add(tint.mul(all).mul(select(amber, float(0.012), float(0)))).toVar();
        // A little dust, more of it where no cloth gets to. It only shows against the light, as dust does.
        pane.assign(mix(pane, dust.xyz.mul(all).div(Math.PI), dust.w.mul(smoothstep(0.3, 0.03, rim).mul(0.06).add(0.018)).min(0.1)));
        // Lead is nearly black, with one thin bright line where its round back finds a light, and it leaves a little shade on the glass at its foot.
        const metal = vec3(0.045, 0.043, 0.04).mul(base.add(sun.mul(max(dot(lean, sky.lightDir), 0)))).div(Math.PI).add(vec3(0.33, 0.32, 0.31).mul(base.mul(0.3 / Math.PI).add(beam.mul(lobe(dot(lean, half), leanEye, dot(lean, sky.lightDir), float(0.09)))).add(onLead)));
        color.assign(mix(pane.mul(mix(float(1), smoothstep(LEAD, 0.06, rim).mul(0.35).add(0.65), smoothstep(0.04, 0.01, pixel))), metal, lead));
      });
      return vec4(max(air.see(color, wp, view.eye, z, lampPeak(v.blockLight)), vec3(0)), 1);
    })();
  }

  dispose(): void { this.water.dispose(); this.glass.dispose(); }
}
