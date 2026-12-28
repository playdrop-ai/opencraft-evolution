/** The one light of the style: sun or moon, light through leaves, and everything that arrives indirectly. */
import * as THREE from "three/webgpu";
import { SPRING_HUE, springLit, springShare } from "../../core/lamps";
import { cell } from "./cell";
import type { Sky } from "./sky";
import type { SunShadows } from "./shadows";
import { cameraOpen } from "../../core/surroundings";
import {
  If, cameraPosition, cameraViewMatrix, clamp, diffuseContribution, dot, float, max, mix, normalize, pixelNoise, positionWorld, pow, reflect, roughness, screenCoordinate, smoothstep, texture, vec3, vec4, luminance, type N,
} from "./tsl";

/** Irradiance one block away from a full-strength lamp. The sun at noon gives about 160. */
export const LAMP_POWER = 8;
/** Tint of sunlight behind a leaf. */
const LEAF = [1.25, 1.5, 0.55] as const;
/** What stands in for followed light where none is followed: more of a warm lamp. */
const LAMP_STAND_IN = 0.7;
/** Irradiance where the play of light from a glowing lake is brightest. */
const SPRING_PLAY = 9;
/** What the open land gives back of the light that falls on it: grass, earth and stone together. */
const LAND = [0.125, 0.12, 0.07] as const;

/** Indirect light traced through the world, when the device can. Returns vec4(irradiance, weight against the base level). */
export interface Bounce { readonly lampsApart: boolean; readonly share: N; lamps(world: N, face: N, thin: N, noise: N, lift: N, each: (dir: N, light: N) => void): void; gather(world: N, normal: N, face: N): N; shine(world: N, dir: N, face: N): N; rooted(world: N, face: N): N; shore(world: N, uneven: N): N; mirrored(from: N, dir: N, reach: N, chance: N, sunlit: (at: N) => N): N }

export interface LightDeps { sky: Sky; shadows: SunShadows; bounce: Bounce | null; frame: N; pulse: N; hush: N; time: N }

export class RealLight extends THREE.Light {
  readonly isRealLight = true;
  constructor(readonly deps: LightDeps) { super(0xffffff, 1); this.name = "real-light"; }
}

/** Sky light on a surface that sees the whole sky, by direction, with what the sunlit land below throws back at it. */
export function openSky(sky: Sky, n: N): N {
  const flat = normalize(vec3(sky.sunDir.x, 0, sky.sunDir.z).add(1e-5)), side = dot(n, flat);
  const wall = mix(sky.away, sky.toward, side.mul(0.5).add(0.5)), land = sky.ground.mul(vec3(...LAND)).mul(clamp(n.y.oneMinus().mul(0.5), 0, 1)).mul(clamp(n.y.negate(), 0, 1).mul(-0.35).add(1));
  return mix(wall, sky.up, clamp(n.y, 0, 1)).mul(clamp(n.y.add(1), 0, 1)).add(land);
}
/** Flood-fill levels fall in a straight line; light does not. */
export const skyShare = (level: N): N => pow(clamp(level, 0, 1), 1.6);
/**
 * Strength falls steeply with distance while the tint stays. The flood fill takes the same step off every channel, so the
 * weak ones run out first and a lamp turns red with distance; adding a step back to each before comparing undoes that.
 */
export const lampLight = (level: N): N => {
  const spring = springShare(level).toVar(), l = max(springLit(level), 0).toVar(), top = max(max(l.x, l.y), max(l.z, 1e-3)), warm = clamp(l.x.sub(l.z).div(top).mul(2.6), 0, 1), violet = smoothstep(0.45, 0.8, l.z.sub(l.y).div(top));
  return l.add(0.45).div(top.add(0.45)).mul(mix(vec3(1), vec3(1.05, 0.74, 0.38), warm)).mul(mix(vec3(1), vec3(1.6, 0.9, 2.6), violet)).mul(mix(vec3(1), vec3(...SPRING_HUE), spring.mul(0.6))).mul(pow(top, 2.2)).mul(LAMP_POWER);
};

/**
 * What an eye used to the dark still makes out where no light falls: next to nothing in the open, and inside the ground just
 * enough that no wall turns into a hole. It comes a little from one side. Where light is not followed through the world
 * (far walls, phones, WebGL 2) a little more stands in for what rock hands on to rock.
 */
const restLight = (n: N, traced: N): N => mix(vec3(0.0215, 0.0214, 0.0212).mul(mix(float(2.4), float(1), traced)).mul(dot(n, vec3(0.42, 0.7, 0.58)).mul(0.42).add(0.7)), vec3(0.0016, 0.0019, 0.0026), smoothstep(0.12, 0.6, cameraOpen));

class RealLightNode extends (THREE.AnalyticLightNode as unknown as { new (light: THREE.Light): { light: THREE.Light; color: THREE.Color } }) {
  static get type(): string { return "RealLightNode"; }

  setup(builder: N): void {
    const { sky, shadows, bounce, frame, pulse, hush, time } = (this.light as RealLight).deps, { irradiance, radiance, ambientOcclusion } = builder.context;
    const world = positionWorld, n = cell.normal, face = cell.face, L = sky.lightDir;
    const noise = pixelNoise(screenCoordinate.xy, frame).toVar();
    // Dust, smoke, footprints, guides and distant specks have no reflective
    // surface. Keep the sun map and lamp colours, but skip wetness, shoreline
    // tests, mirror rays and the search for individual bounce lights.
    if (builder.material.userData.diffuseOnly) {
      const share = skyShare(cell.sky);
      const visible = shadows.visible(world, face, noise, smoothstep(0.86, 0.99, cell.sky), L.mul(cell.thin));
      const sun = sky.lightColor.mul(visible).mul(sky.cloudShade(world)).mul(smoothstep(0, 0.1, cell.sky));
      const soft = openSky(sky, n).mul(share).add(lampLight(cell.lamp).mul(1 + LAMP_STAND_IN))
        .add(restLight(n, float(0))).add(vec3(1, 0.86, 0.6).mul(pulse).mul(1.5)).toVar();
      irradiance.addAssign(soft.add(sun.mul(max(dot(n, L), cell.thin.mul(0.48)))));
      cell.soft.assign(soft.mul(diffuseContribution).div(Math.PI));
      return;
    }
    // The Hush is damp: whatever lies open to the sky takes on a film of water, and the hidden moon runs over it.
    const wet = hush.mul(smoothstep(0.3, 0.85, n.y)).mul(smoothstep(0.35, 0.9, cell.sky)).mul(cell.metal.oneMinus()).mul(smoothstep(0.16, 0.03, cell.thin).mul(0.85).add(0.15)).mul(smoothstep(0.96, 0.78, cell.rough).mul(0.75).add(0.25)).toVar();
    cell.rough.assign(mix(cell.rough, cell.rough.mul(0.42).add(0.05), wet)); roughness.assign(mix(roughness, roughness.mul(0.42).add(0.05), wet));
    if (bounce) {
      cell.open.mulAssign(bounce.rooted(world, face));
      // Where a lake has soaked the shore the ground is darker, for light that enters wet matter finds its way out less often, and it shines.
      If(world.y.greaterThan(1).and(cell.metal.lessThan(0.5)).and(cell.thin.lessThan(0.1)), () => {
        const soaked = bounce.shore(world, texture(sky.noise as unknown as THREE.Texture, world.xz.add(world.y.mul(0.7)).mul(0.21)).level(0).r).mul(cell.body.oneMinus()).toVar();
        diffuseContribution.mulAssign(mix(vec3(1), vec3(0.5, 0.47, 0.44), soaked)); roughness.assign(mix(roughness, roughness.mul(0.5).add(0.2), soaked)); cell.rough.assign(mix(cell.rough, cell.rough.mul(0.5).add(0.2), soaked));
      });
    }
    // Worn edges and drifts lean away from the flat face they replace, while the shadow maps still hold the whole block:
    // such places ask a little further out, and face the sun as they are shaped.
    const shaped = smoothstep(0.95, 0.5, dot(n, face)).mul(smoothstep(0.12, 0.02, cell.thin)).toVar();
    // The same holds for the flat pieces that a round slope is drawn with: one that leans from the sun more than the slope does lies in a shade
    // of its own making, with a hard rim.
    const shade = shadows.visible(world.add(n.mul(shaped.mul(0.42))).add(face.mul(cell.sunk)), face, noise, smoothstep(0.86, 0.99, cell.sky), L.mul(smoothstep(0.12, 0.3, cell.thin).mul(1.25))).mul(sky.cloudShade(world)).toVar();
    // Casters above a deep cave can lie outside the maps, and a low sun would shine through the hill. Where the flood fill
    // finds no sky at all, no sun gets in either.
    const direct = sky.lightColor.mul(shade).mul(smoothstep(0, 0.1, cell.sky)).toVar();
    // A face turned away from the sun gets none, whatever its relief says.
    const front = smoothstep(-0.02, 0.1, dot(face, L)).max(clamp(cell.thin.mul(3), 0, 1)).max(smoothstep(0.12, 0.8, dot(n, L)).mul(shaped));
    builder.lightsNode.setupDirectLight(builder, this, { lightDirection: normalize(cameraViewMatrix.mul(vec4(L, 0)).xyz), lightColor: direct.mul(cell.relief).mul(front) });
    if (builder.material.userData.sparkle) builder.context.reflectedLight.directSpecular.addAssign(direct.mul(front).mul(cell.spark));
    // Light takes the colour of what it passes through: green in a leaf, red in an ear. A material may name its own.
    // Leaves and blades glow when one looks at them against the sun, however their shading leans.
    const through = (builder.material.userData.through ?? LEAF) as readonly [number, number, number], against = smoothstep(-0.1, 0.95, dot(normalize(world.sub(cameraPosition)), L)).mul(0.8);
    irradiance.addAssign(direct.mul(vec3(...through)).mul(cell.thin).mul(max(clamp(dot(n, L).negate().mul(0.7).add(0.35), 0, 1), against)));

    const eye = normalize(cameraPosition.sub(world)), mirror = reflect(eye.negate(), n).toVar();
    // A lake that shines throws the play of its waves on the rock over it and on the stones beside it.
    const spring = springShare(cell.lamp).mul(smoothstep(0.25, 0.02, cell.sky)).toVar(), play = float(0).toVar();
    If(spring.greaterThan(0.01), () => {
      const near = max(cell.lamp.y, cell.lamp.z), at = world.add(face.zxy.mul(world.y.mul(0.6))), net = sky.net(at.mul(1.5), time.mul(1.3)).add(sky.net(at.mul(2.7), time.mul(1.9)).mul(0.5));
      play.assign(spring.mul(pow(near, 0.7)).mul(net.mul(2.6).add(0.1)).mul(face.y.mul(-0.45).add(0.6)));
    });
    const share = skyShare(cell.sky).toVar(), base = openSky(sky, n).mul(share).add(lampLight(cell.lamp)).toVar();
    const gloss = float(1).sub(cell.rough).toVar(), sharp = gloss.mul(gloss), soft = base.toVar(), traced = float(0).toVar();
    let shine: N = mix(openSky(sky, mirror).div(Math.PI), sky.clear(mirror), sharp).mul(share).add(lampLight(cell.lamp).div(Math.PI));
    if (!bounce) {
      // Nothing is followed through the world here (WebGL 2, phones), so one thing that following adds is stood in for:
      // lamps that shine at a place directly and not only through the air of the cells between.
      soft.addAssign(lampLight(cell.lamp).mul(mix(float(LAMP_STAND_IN), float(-0.25), max(springShare(cell.lamp), smoothstep(0.05, 0.4, cell.lamp.z.sub(cell.lamp.y))))));
    }
    if (bounce) {
      const g = bounce.gather(world, n, face).toVar();
      // The shade of a day is not as blue as the sky that lights it (see `calm` in sky.ts). Light of lamps and glowing lakes stays what it is.
      const blue = smoothstep(0, 0.4, g.z.sub(g.x).div(max(g.z, 1e-4))).mul(sky.calm).mul(share.mul(3).min(1)); g.xyz.assign(mix(g.xyz, vec3(1.02, 1, 0.96).mul(luminance(g.xyz)), blue));
      soft.assign(mix(base, g.xyz, g.w));
      // Lamps lit one by one leave the side of a step in full shadow. The air and the ground around them give some of it back.
      if (bounce.lampsApart) soft.addAssign(lampLight(cell.lamp).mul(g.w).mul(0.1)); traced.assign(g.w);
      const s = bounce.shine(world, mirror, face).toVar();
      // What matter mirrors dully is light of the shade too. A clear mirror keeps the colour of the sky.
      s.xyz.assign(mix(s.xyz, vec3(1.02, 1, 0.96).mul(luminance(s.xyz)), smoothstep(0, 0.4, s.z.sub(s.x).div(max(s.z, 1e-4))).mul(sky.calm).mul(sharp.oneMinus()).mul(share.mul(3).min(1)))); // see `gather`
      // Where lamps are lit one by one the volume leaves them out; reflections still need the lit room around them.
      if (bounce.lampsApart) s.xyz.addAssign(lampLight(cell.lamp).div(Math.PI).mul(0.55));
      shine = mix(shine, mix(s.xyz, sky.clear(mirror).mul(clamp(luminance(s.xyz).mul(Math.PI).div(luminance(sky.up).mul(0.5).add(1e-3)), 0, 1)), sharp.mul(step01(share))), s.w);
    }
    if (bounce?.lampsApart) {
      bounce.lamps(world, face, cell.thin, noise, cell.toGrid.add(face.mul(cell.body.mul(0.6))), (dir, light) => {
        const here = light.mul(bounce.share).mul(cell.open.mul(0.6).add(0.4)).toVar();
        builder.lightsNode.setupDirectLight(builder, this, { lightDirection: normalize(cameraViewMatrix.mul(vec4(dir, 0)).xyz), lightColor: here });
      });
    }
    // A leaf takes light from both sides, and what its neighbours let through reaches it too: a crown is never black inside.
    soft.mulAssign(vec3(0.95, 1.15, 0.5).mul(cell.thin).add(1));
    soft.addAssign(vec3(1.0, 0.86, 0.6).mul(pulse).mul(1.5)); soft.addAssign(restLight(n, traced)); soft.addAssign(vec3(...SPRING_HUE).mul(play).mul(SPRING_PLAY));
    irradiance.addAssign(soft); radiance.addAssign(shine);
    cell.open.mulAssign(cell.corner.mul(traced.mul(-0.7).add(1)).oneMinus());
    // three also hides mirrored light in cracks by this, the more the rougher the matter and the flatter the look.
    ambientOcclusion.mulAssign(cell.open);
    cell.soft.assign(soft.mul(diffuseContribution).div(Math.PI).mul(cell.open));
  }
}
const step01 = (x: N): N => smoothstep(0.02, 0.4, x);

export function registerLight(renderer: THREE.WebGPURenderer): void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const library = renderer.library as any;
  if (!library.getLightNodeClass(RealLight)) library.addLight(RealLightNode, RealLight);
}
