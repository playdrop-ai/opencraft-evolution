/** The one light of the style: sun or moon, light through leaves, and everything that arrives indirectly. */
import * as THREE from "three/webgpu";
import { SPRING_HUE, springLit, springShare } from "../../core/lamps";
import type { Around } from "./around";
import { cell } from "./cell";
import type { Sky } from "./sky";
import type { HandLight } from "./carried-lamps";
import { LEAD, keyed } from "./key-lamp";
import { LEAN, led, lit } from "./lead";
import type { RoomLight } from "./room-light";
import type { SunShadows } from "./shadows";
import {
  If, cameraPosition, cameraViewMatrix, clamp, diffuseContribution, dot, float, length, max, min, mix, normalize, pixelNoise, positionWorld, pow, reflect, roughness, screenCoordinate, select, smoothstep, texture, vec3, vec4, luminance, type N,
} from "./tsl";
import { SHEDS, agreed, drinks, filmed, pores, shored, standing, wetted } from "./wet";

/** Irradiance one block away from a full-strength lamp. The sun at noon gives about 160. */
export const LAMP_POWER = 8;
/** Tint of sunlight behind a leaf. */
const LEAF = [1.25, 1.5, 0.55] as const;
/** What stands in for followed light where none is followed: more of a warm lamp. */
export const LAMP_STAND_IN = 0.7;
/** Irradiance where the play of light from a glowing lake is brightest. */
const SPRING_PLAY = 9;
/** What the open land gives back of the light that falls on it: grass, earth and stone together. */
export const LAND = [0.125, 0.12, 0.07] as const;
/**
 * How dull metal is for what it mirrors, against how dull it is for a lamp. One number stands for all of worn steel, but its flats between the scratches are far smoother than the
 * scratches, and it is they that show the horizon. As one even matt, steel of 0.6 would blur the world almost as far as chalk does.
 */
const KEEN = 0.7;
/** Metres from the eye up to which metal mirrors what lies around the eye, and from where on only the light of its own place. */
const NEAR = 6, FAR = 16;
/** What rock shows of the light that an eye makes out in the dark, as radiance. Metal mirrors rock there, and must not be the blacker of the two. */
const ROCK = 0.3 / Math.PI;

/** Indirect light traced through the world, when the device can, asked at the `spot` that stands for a face of a block, or `amid` the cells for all that is none. Returns vec4(irradiance, weight against the base level). */
export interface Bounce { readonly lampsApart: boolean; readonly share: N; glints(world: N, face: N, noise: N, response: (dir: N, distance2: N) => N): N; lamps(world: N, face: N, thin: N, noise: N, lift: N, each: (dir: N, light: N, id: N) => void): void; spot(world: N, face: N): N; amid(world: N): N; gather(spot: N, normal: N, face: N): N; shine(spot: N, dir: N): N; unlit(world: N): N; rooted(world: N, face: N): N; shore(world: N, uneven: N): N; waterAt(cell: N): N; mirrored(from: N, dir: N, reach: N, chance: N, sunlit: (at: N) => N): N; airborne?(world: N, normal: N): N; /** Who stands in for it under roofs while it is switched off. */ readonly room?: RoomLight }

/** `room`: daylight under roofs where there is no `bounce` (`room-light.ts`), which else has one of its own for low settings. Without it the flood fill has the word alone. */
export interface LightDeps { sky: Sky; around?: Around; room?: RoomLight; handLight?: HandLight; openness: N; shadows: SunShadows; bounce: Bounce | null; frame: N; pulse: N; hush: N; time: N }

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
 * What the levels of a warm lamp tell of its colour, all as shares of a full level. The flood fill takes the same step off every channel, so what lies between red and green is the same at any
 * distance and names the lamp: 3 to 5 levels for flames and crystals, 7 for lava. `full`: red at the lamp itself. `warm`: from which share of green missing in red a light counts as that of a
 * flame. `green`, `blue`: by how much each stays below the one before it at least, which is all there is to go by once it has run out. `lava`: where a flame ends and lava begins. `bends`: how
 * steeply light falls with its level, for flames, and by how much more for lava and where green has run out, for that happens to lava first.
 */
export const EMBER = { full: 14.5 / 15, warm: [0.04, 0.16], over: [0, 0.1], green: 3.5 / 14.5, blue: 5.5 / 14.5, lava: [4.4 / 15, 7 / 15], dry: 1 / 15, bends: [1.6, 0.8, 0.6] } as const;
/**
 * Strength falls steeply with distance while the tint stays. The flood fill takes the same step off every channel, so the weak ones run out first and a lamp turns red with distance. A fixed step
 * added back to each undoes that for cool lights. Of a warm one it made pink: far from a crystal or from lava it left twice as much blue as light has that was followed from there, and the
 * white of the film (`white.ts`) doubled that again. So a warm light gets back just the steps it has lost. Its red stays as it is, and with it its strength.
 */
export const lampLight = (level: N): N => {
  const spring = springShare(level).toVar(), l = max(springLit(level), 0).toVar(), top = max(max(l.x, l.y), max(l.z, 1e-3)).toVar(), warm = clamp(l.x.sub(l.z).div(top).mul(2.6), 0, 1), violet = smoothstep(0.45, 0.8, l.z.sub(l.y).div(top));
  const cool = l.add(0.45).div(top.add(0.45)).mul(mix(vec3(1), vec3(1.05, 0.74, 0.38), warm)).mul(mix(vec3(1), vec3(1.6, 0.9, 2.6), violet)).mul(mix(vec3(1), vec3(...SPRING_HUE), spring.mul(0.6)));
  const E = EMBER, apart = l.x.sub(l.y).toVar(), whole = max(top, E.full).toVar(), lost = whole.sub(top), bend = smoothstep(E.lava[0], E.lava[1], apart).mul(E.bends[1]).add(smoothstep(E.dry, 0, l.y).mul(E.bends[2])).add(E.bends[0]).toVar();
  const green = min(l.y.add(lost).div(whole), 1 - E.green).toVar(), blue = max(min(l.z.add(lost).div(whole), green.sub(E.blue)), 0.02), flame = smoothstep(E.warm[0], E.warm[1], apart.div(top)).mul(smoothstep(E.over[0], E.over[1], l.x.sub(l.z).div(top)));
  return mix(cool, vec3(1, pow(green, bend), pow(blue, bend)).mul(1.05), flame).mul(pow(top, 2.2)).mul(LAMP_POWER);
};
/**
 * The same where light is followed through the world (`followed` 1), for what lies too far away for that. Level ground gets the light of a lamp at a flat angle, the flatter
 * the farther it is, and the ground around a far lamp would be several times brighter than around a near one. The flood fill knows how far a lamp is but not how high it hangs, so this is a
 * mean between a torch in the grass, for which it takes too little off, and a lantern on its post, for which it takes too much. `up`: how level it is.
 */
export const farLamps = (level: N, up: N, followed: N): N => lampLight(level).mul(mix(float(1), max(level.x, max(level.y, level.z)), clamp(up, 0, 1).mul(followed)));

/**
 * What an eye used to the dark still makes out where no light falls: next to nothing in the open, and inside the ground just
 * enough that no wall turns into a hole. It comes a little from one side. Where no light is followed through the world
 * (phones, WebGL 2) a little more stands in for what rock hands on to rock.
 */
const restLight = (n: N, traced: N, openness: N): N => mix(vec3(0.0215, 0.0214, 0.0212).mul(mix(float(2.4), float(1), traced)).mul(dot(n, vec3(0.42, 0.7, 0.58)).mul(0.42).add(0.7)), vec3(0.0016, 0.0019, 0.0026), smoothstep(0.12, 0.36, openness));

/**
 * What rock hands on to rock where no light is followed through the world. The flood fill ends fourteen steps from a lamp, and past that a cave had nothing but `restLight`: black holes beside
 * bright walls. `given` is what the lit rock that the eye can see sends to such a place (`Around.handed`). It stands in for light that is missing and is no second light: as much as all that is `known`
 * there halves it, and where a lamp shines next to nothing comes on top. There is none under the sky, nor for an eye that stands there.
 */
export const relayed = (given: N, known: N, sky: N, openness: N): N => { const p = luminance(given).toVar(); return given.mul(p.div(p.add(max(luminance(known), 0)).add(1e-4))).mul(smoothstep(0.25, 0.02, sky)).mul(smoothstep(0.36, 0.12, openness)); };
/** The same at a place, worked out only where any of it is left: a pixel in the open pays nothing for it. */
const fromRock = (around: Around, world: N, n: N, known: N, sky: N, openness: N): N => { const got = vec3(0).toVar(); If(sky.lessThan(0.25).and(openness.lessThan(0.36)), () => { got.assign(relayed(around.handed(world, n), known, sky, openness)); }); return got; };

class RealLightNode extends (THREE.AnalyticLightNode as unknown as { new (light: THREE.Light): { light: THREE.Light; color: THREE.Color } }) {
  static get type(): string { return "RealLightNode"; }

  setup(builder: N): void {
    const { sky, around, handLight, openness, shadows, bounce, frame, pulse, hush, time, room: alone } = (this.light as RealLight).deps, room = bounce ? bounce.room : alone, { irradiance, iblIrradiance, radiance, ambientOcclusion } = builder.context;
    const world = positionWorld, n = cell.normal, face = cell.face, L = sky.lightDir;
    const noise = pixelNoise(screenCoordinate.xy, frame).toVar();
    // Dust, smoke, footprints, guides and distant specks have no reflective
    // surface. Keep the sun map and lamp colours, but skip wetness, shoreline
    // tests, mirror rays and the search for individual bounce lights.
    if (builder.material.userData.diffuseOnly) {
      const share = skyShare(cell.sky);
      const visible = shadows.visible(world, face, noise, smoothstep(0.86, 0.99, cell.sky), L.mul(cell.thin));
      const sun = sky.lightColor.mul(visible).mul(sky.cloudShade(world)).mul(smoothstep(0, 0.1, cell.sky));
      const known = room ? room.at(world, normalize(n)) : null, day = openSky(sky, n).mul(share);
      const soft = (known ? mix(day, known.light, known.share) : day).add(lampLight(cell.lamp).mul(1 + LAMP_STAND_IN))
        .add(restLight(n, float(0), openness)).add(vec3(1, 0.86, 0.6).mul(pulse).mul(1.5)).toVar();
      // A torch in the hand is in no flood fill. Without this, chips fly black before the wall it lights. The two never count twice: `handLight` holds what the volume leaves (`carryFlames`).
      if (bounce?.airborne) soft.addAssign(bounce.airborne(world, n));
      if (handLight) soft.addAssign(handLight.at(world, n));
      if (!bounce && around) soft.addAssign(fromRock(around, world, n, soft, known ? mix(cell.sky, known.sky, known.share) : cell.sky, openness));
      const fallen = sun.mul(max(dot(n, L), cell.thin.mul(0.48))).toVar();
      irradiance.addAssign(soft.add(fallen));
      cell.soft.assign(soft.mul(diffuseContribution).div(Math.PI)); cell.sun.assign(luminance(fallen.mul(diffuseContribution)).div(Math.PI));
      return;
    }
    // The Hush is damp: whatever lies open to the sky takes on a film of water, and the hidden moon runs over it.
    const film = hush.mul(smoothstep(0.3, 0.85, n.y)).mul(smoothstep(0.35, 0.9, cell.sky)).mul(cell.metal.oneMinus()).mul(smoothstep(0.16, 0.03, cell.thin).mul(0.85).add(0.15)).mul(smoothstep(0.96, 0.78, cell.rough).mul(0.75).add(0.25)).toVar();
    // Ground tells beside its colour what it would be when wet, and how far the sea may have come. Whatever else stands in a lake is asked about by its place alone.
    const lands = builder.material.userData.shored === true; if (bounce) cell.open.mulAssign(bounce.rooted(world, face));
    if (bounce || lands) {
      // Where water has soaked the shore the ground is darker, for light that enters wet matter finds its way out less often. Close to the water it shines as well (`wet.ts`).
      If(lands ? cell.metal.lessThan(SHEDS.metal).and(cell.thin.lessThan(SHEDS.thin)) : world.y.greaterThan(1).and(cell.metal.lessThan(0.5)).and(cell.thin.lessThan(0.1)), () => {
        const uneven = lands ? shored.y : texture(sky.noise as unknown as THREE.Texture, world.xz.add(world.y.mul(0.7)).mul(0.21)).level(0).r, asked = bounce?.shore(world, uneven);
        // The one body of the land lies off the blocks that know the water, and goes by its height.
        const cubes = cell.body.oneMinus(), told = !lands ? asked! : asked && bounce ? agreed(shored.x, asked.mul(cubes), length(world.xz.sub(cameraPosition.xz)), bounce.share.mul(cubes)) : shored.x;
        const soaked = told.mul(drinks(cell.metal, lands ? cell.thin : float(0))).toVar();
        diffuseContribution.assign(wetted(diffuseContribution, soaked.mul(lands ? shored.w : pores(cell.rough)))); film.assign(max(film, standing(soaked)));
      });
    }
    // One film and no more, whether it came from the air or from the lake.
    cell.rough.assign(mix(cell.rough, lands ? shored.z : filmed(cell.rough), film)); roughness.assign(mix(roughness, lands ? max(shored.z, 0.0525) : filmed(roughness), film));
    // Worn edges and drifts lean away from the flat face they replace, while the shadow maps still hold the whole block:
    // such places ask a little further out, and face the sun as they are shaped.
    const shaped = smoothstep(0.95, 0.5, dot(n, face)).mul(smoothstep(0.12, 0.02, cell.thin)).toVar();
    // The same holds for the flat pieces that a round slope is drawn with: one that leans from the sun more than the slope does lies in a shade
    // of its own making, with a hard rim.
    const shade = shadows.visible(world.add(n.mul(shaped.mul(0.06))).add(face.mul(cell.sunk)), face, noise, smoothstep(0.86, 0.99, cell.sky), L.mul(smoothstep(0.12, 0.3, cell.thin).mul(1.25))).mul(sky.cloudShade(world)).toVar();
    // Casters above a deep cave can lie outside the maps, and a low sun would shine through the hill. Where the flood fill
    // finds no sky at all, no sun gets in either.
    const direct = sky.lightColor.mul(shade).mul(smoothstep(0, 0.1, cell.sky)).toVar();
    // A face turned away from the sun gets none, whatever its relief says.
    const front = smoothstep(-0.02, 0.1, dot(face, L)).max(clamp(cell.thin.mul(3), 0, 1)).max(smoothstep(0.12, 0.8, dot(n, L)).mul(shaped));
    builder.lightsNode.setupDirectLight(builder, this, { lightDirection: normalize(cameraViewMatrix.mul(vec4(L, 0)).xyz), lightColor: direct.mul(cell.relief).mul(front) });
    const { directDiffuse, directSpecular } = builder.context.reflectedLight;
    if (builder.material.userData.sparkle) directSpecular.addAssign(direct.mul(front).mul(cell.spark));
    // No other light has been added up to here.
    cell.sun.assign(luminance(directDiffuse.add(directSpecular)));
    // Light takes the colour of what it passes through: green in a leaf, red in an ear. A material may name its own.
    // Leaves and blades glow when one looks at them against the sun, however their shading leans.
    const through = (builder.material.userData.through ?? LEAF) as readonly [number, number, number], against = smoothstep(-0.1, 0.95, dot(normalize(world.sub(cameraPosition)), L)).mul(0.8);
    const passed = direct.mul(vec3(...through)).mul(builder.material.userData.handShadow ? cell.thin.mul(cell.stopped.oneMinus()) : cell.thin).mul(max(clamp(dot(n, L).negate().mul(0.7).add(0.35), 0, 1), against)).toVar();
    irradiance.addAssign(passed);

    // Brushed steel leans its normal toward the sun to draw that out (`brushed` in wear.ts). Such things keep the way they really face in `face`, and that is what the world is mirrored
    // about, or it would swim after the sun.
    const eye = normalize(cameraPosition.sub(world)), mirror = reflect(eye.negate(), builder.material.userData.loose ? face : n).toVar();
    // Under a roof the flood fill takes too much for sky (`room-light.ts`). The open cell before a side is asked, from the block that the land was before it was worn, and what is no block asks where it is.
    const place = builder.material.userData.loose ? world.add(vec3(0, 0.1, 0)) : lands ? world.add(cell.toGrid).add(face.mul(cell.body.mul(0.25).add(0.5))) : world.add(face.mul(0.5));
    // (Where light is followed that is only so while it is switched off. Then all of it lies behind one question, the place as well.)
    const known = room ? room.at(bounce ? place : place.toVar(), normalize(n.add(face.mul(LEAN)))) : null, seen = known ? mix(cell.sky, known.sky, known.share).toVar() : cell.sky;
    // A lake that shines throws the play of its waves on the rock over it and on the stones beside it.
    const spring = springShare(cell.lamp).mul(smoothstep(0.25, 0.02, seen)).toVar(), play = float(0).toVar();
    If(spring.greaterThan(0.01), () => {
      const near = max(cell.lamp.y, cell.lamp.z), at = world.add(face.zxy.mul(world.y.mul(0.6))), net = sky.net(at.mul(1.5), time.mul(1.3)).add(sky.net(at.mul(2.7), time.mul(1.9)).mul(0.5));
      play.assign(spring.mul(pow(near, 0.7)).mul(net.mul(2.6).add(0.1)).mul(face.y.mul(-0.45).add(0.6)));
    });
    const lamps = (bounce ? farLamps(cell.lamp, n.y, bounce.share) : lampLight(cell.lamp)).toVar();
    const share = skyShare(cell.sky).toVar(), day = openSky(sky, n).mul(share), base = (known ? mix(day, known.light, known.share) : day).add(lamps).toVar();
    const gloss = float(1).sub(cell.rough).toVar(), sharp = gloss.mul(gloss), soft = base.toVar(), traced = float(0).toVar();
    let above: N = mix(openSky(sky, mirror).div(Math.PI), sky.clear(mirror), sharp).mul(share), wideSky: N = openSky(sky, mirror).mul(share);
    if (known) {
      // What is mirrored under a roof are the walls. A clear mirror shows the sky itself, where it can be seen.
      const own = vec3(above).toVar(), wide = vec3(wideSky).toVar(); above = own; wideSky = wide;
      If(known.share.greaterThan(0), () => {
        const far = room!.at(place.toVar(), mirror), clear = sky.clear(mirror).mul(clamp(luminance(far.light).div(luminance(sky.up).mul(0.5).add(1e-3)), 0, 1));
        own.assign(mix(own, mix(far.light.div(Math.PI), clear, sharp.mul(step01(seen))), far.share)); wide.assign(mix(wide, far.light, far.share));
      });
    }
    let shine: N = above.add(lamps.div(Math.PI)), told: N = null;
    // The flame in a hand, as far as no volume lights it: all of it without one and on low settings, nothing once light is followed. That share is in its light already (`carryFlames`),
    // so where it is 0 a pixel asks one question and is done. What the relief keeps from the flame is lit by its fill alone.
    const inHand = (): void => { if (!handLight) return; const near = handLight.at(world, n); soft.addAssign(builder.material.userData.keyLamp ? near.mul(keyed.relief.mul(0.86).add(0.14)) : near); };
    // A placed lamp has the same direct component on Low whether we started there
    // or switched off light tracing while exploring this room.
    const directFill = (): N => lamps.mul(mix(float(LAMP_STAND_IN), float(-0.25),
      max(springShare(cell.lamp), smoothstep(0.05, 0.4, cell.lamp.z.sub(cell.lamp.y)))));
    if (!bounce) {
      // Nothing is followed through the world here (WebGL 2, phones), so one thing that following adds is stood in for:
      // lamps that shine at a place directly and not only through the air of the cells between.
      inHand();
      soft.addAssign(directFill());
      // And the other: rock that no lamp reaches is lit by the rock across from it.
      if (around) soft.addAssign(fromRock(around, world, n, soft, seen, openness));
    }
    if (bounce) {
      // Followed from wall to wall, in the colour of all it touched: nothing is added to it here, and nothing taken away. Only where there are more
      // lamps than can be followed the flood fill speaks for the rest.
      // Ground in a cave has asked for its place already, to know from where most of this light comes.
      const leads = builder.material.userData.led === true, spot = (leads ? vec3(led.spot.xyz) : builder.material.userData.loose ? bounce.amid(world) : bounce.spot(world, face)).toVar(); if (leads) If(led.spot.w.lessThan(0.5), () => { spot.assign(bounce.spot(world, face)); });
      const g = bounce.gather(spot, n, face).toVar(), s = bounce.shine(spot, mirror).toVar(), rest = lamps.mul(bounce.unlit(world)).toVar();
      // That part falls on the relief as it comes, and one ledge keeps it off the next.
      if (leads) g.xyz.assign(lit(g.xyz, n, face, select(keyed.id.sub(LEAD).abs().lessThan(0.5), keyed.relief, float(1))));
      g.xyz.addAssign(rest); s.xyz.addAssign(rest.div(Math.PI)); soft.assign(mix(base, g.xyz, g.w)); inHand(); traced.assign(g.w); told = s;
      if (room) If(room.share.greaterThan(0), () => { soft.addAssign(directFill().mul(room.share)); });
      // What matter mirrors dully is the light of its surroundings. A clear mirror shows the sky itself, where it can be seen.
      shine = mix(shine, mix(s.xyz, sky.clear(mirror).mul(clamp(luminance(s.xyz).mul(Math.PI).div(luminance(sky.up).mul(0.5).add(1e-3)), 0, 1)), sharp.mul(step01(share))), s.w);
    }
    if (bounce?.lampsApart) {
      bounce.lamps(world, face, cell.thin, noise, cell.toGrid.add(face.mul(cell.body.mul(0.6))), (dir, light, id) => {
        // They go as the flood fill comes, or a lamp beyond the grid would count twice.
        const here = light.mul(traced).mul(cell.open.mul(0.6).add(0.4)).toVar();
        if (shadows.lamp) here.mulAssign(shadows.lamp.seen(id, world));
        // Relief is shaded for one lamp, and takes from no other.
        if (builder.material.userData.keyLamp) here.mulAssign(select(float(id).sub(keyed.id).abs().lessThan(0.5), keyed.relief, float(1)));
        builder.lightsNode.setupDirectLight(builder, this, { lightDirection: normalize(cameraViewMatrix.mul(vec4(dir, 0)).xyz), lightColor: here });
      });
    }
    if (around) {
      // Metal has no colour of its own, so it needs to know from where the light comes, and not only how much there is.
      const own = vec3(shine).toVar(); shine = own;
      const metal = cell.metal.greaterThan(0.02);
      If(metal, () => {
        const plain = wideSky.add(lamps).div(Math.PI), wide = told ? mix(plain, told.xyz, told.w) : plain.add(around.fill);
        let seen: N = wide.mul(around.ratio(mirror, roughness.mul(KEEN))).add(restLight(mirror, bounce ? max(traced, bounce.share) : traced, openness).mul(ROCK));
        // A flame in the hand is in no flood fill, and too close to the metal to be told by its direction from the eye.
        if (handLight) seen = seen.add(handLight.at(world, mirror).div(Math.PI));
        own.assign(mix(own, seen, clamp(cell.metal.mul(1.25), 0, 1).mul(around.share).mul(smoothstep(FAR, NEAR, length(cameraPosition.sub(world))))));
      });
      // Rough steel scatters light between scratches. Accumulate outside the branch so
      // Three also initializes the shared IBL term on the non-metal path.
      iblIrradiance.addAssign(own.mul(Math.PI).mul(select(metal, cell.metal, float(0))));
    }
    // A leaf takes light from both sides, and what its neighbours let through reaches it too: a crown is never black inside.
    soft.mulAssign(vec3(0.95, 1.15, 0.5).mul(cell.thin).add(1));
    soft.addAssign(vec3(1.0, 0.86, 0.6).mul(pulse).mul(1.5)); soft.addAssign(restLight(n, bounce ? max(traced, bounce.share) : traced, openness)); soft.addAssign(vec3(...SPRING_HUE).mul(play).mul(SPRING_PLAY));
    irradiance.addAssign(soft); radiance.addAssign(shine);
    cell.open.mulAssign(cell.corner.mul(traced.mul(-0.7).add(1)).oneMinus());
    // three also hides mirrored light in cracks by this, the more the rougher the matter and the flatter the look.
    ambientOcclusion.mulAssign(cell.open);
    cell.soft.assign(soft.mul(diffuseContribution).div(Math.PI).mul(cell.open)); cell.sun.addAssign(luminance(passed.mul(diffuseContribution)).div(Math.PI).mul(cell.open));
  }
}
const step01 = (x: N): N => smoothstep(0.02, 0.4, x);

export function registerLight(renderer: THREE.WebGPURenderer): void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const library = renderer.library as any;
  if (!library.getLightNodeClass(RealLight)) library.addLight(RealLightNode, RealLight);
}
