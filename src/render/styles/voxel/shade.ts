/** Light, fog and film curve of the Voxel style. Terrain, water and movable objects all go through here. */
import type { FrameNodes, N } from "../../types";
import type * as THREE from "three/webgpu";
import { Fn, clamp, dot, exp, float, max, min, mix, normalize, pow, reflect, rgb, screenUV, smoothstep, step, texture, vec2, vec3 } from "../../core/tsl";
import { airShare, lampPeak, overGround, skyBehind, skyShows, waterKeep } from "../../core/hush";
import { keyLight, sunlit } from "../../core/evening";
import { springLit } from "../../core/lamps";
import { cameraOpen } from "../../core/surroundings";
import { LOW_SUN } from "./shadow";
import { caveAir, hourOf, skyGradient, waterMurk } from "./sky";

export interface Surface {
  albedo: N; normal: N; world: N;
  rough: N; metal: N;
  /** 0..1 occlusion, sky light, coloured block light and own light. */
  ao: N; sky: N; lamp: N; glow: N;
  /** 0..1 share of light that passes through from behind (leaves, cloth). */
  thin: N;
  /** Result of SunShadow.lit(). */
  sun: N;
  /** 0..1 how much the surface is a pile of soft tips (moss, straw, leaves) that catch the sky at a flat angle. */
  nap?: N;
}

type Day = Pick<FrameNodes, "cameraPos" | "dayPhase" | "daylight" | "hush" | "pulse" | "sunDir" | "sunSide"> & { openAir?: N };
const openness = (n: Day): N => n.openAir ?? cameraOpen;

/** How bright the place around the camera is, 0 night or cave, 1 noon in the open. The eye adapts to it. */
export const outside = (n: Day): N => n.daylight.mul(openness(n));
const hushTint = (n: Day): N => mix(vec3(1), vec3(1.22, 0.98, 1.3), n.hush);

/** Where the light on the land comes from: the sun, but never from lower than its shadows. */
export const keyDir = (n: Day): N => normalize(vec3(n.sunDir.x, max(n.sunDir.y, LOW_SUN), n.sunDir.z));
/** Evening light rakes over the ground and still paints it: a flat top takes more of it than the angle alone would give. */
const raking = (n: Day, nl: N): N => mix(max(nl, 0), pow(max(nl, 0.0001), float(0.45)), hourOf(n).dusk);

export const sunColor = (n: Day): N => {
  const { day, dusk } = hourOf(n);
  // Only the sun is gold in the evening. The moon that comes up into the same dusk is not.
  return mix(mix(rgb("#8fb4ff").mul(0.62), vec3(3.38, 2.92, 2.36), day), vec3(3.15, 1.38, 0.28), dusk.mul(0.96).mul(step(0, n.sunSide))).mul(keyLight(n)).mul(n.hush.mul(0.35).oneMinus());
};
/** Broken light through high clouds. The same floating patch reaches the terrain, crops and moving bodies. */
export function cloudLight(n: FrameNodes, field: THREE.Texture, world: N): N {
  const ray = keyDir(n), plane = world.xz.add(ray.xz.mul(float(96).sub(world.y).div(ray.y)));
  const cloud = texture(field, plane.div(105).add(vec2(0.003, 0.0012).mul(n.time))).level(0).r;
  return smoothstep(0.47, 0.73, cloud).mul(n.daylight).mul(-0.61).add(1);
}
/** Light from the sky dome on a surface that faces `up` (1 up, -1 down). In the evening it is blue violet, against the gold. */
export const skyLight = (n: Day, up: N): N => {
  const { day, dusk } = hourOf(n);
  const top = mix(mix(vec3(0.15, 0.215, 0.37), vec3(0.27, 0.395, 0.65), day), vec3(0.46, 0.46, 0.94), dusk.mul(0.92));
  const ground = mix(mix(vec3(0.07, 0.085, 0.12), vec3(0.195, 0.16, 0.156), day), vec3(0.26, 0.205, 0.41), dusk.mul(0.9));
  return mix(ground, top, up.mul(0.5).add(0.5)).mul(hushTint(n));
};

/** 0..1 how much a light comes from a flame: red leads in it. */
const flame = (light: N): N => smoothstep(0.75, 1, light.x.div(lampPeak(light).max(0.01)));

/** Lamplight that reaches a surface in full up to `from`. Whatever stands closer gets more and more of it, but never more than `most`. */
export const LAMP_NEAR = { from: 1.3, most: 2.1 } as const;
/** Within two blocks of a flame the light would bleach coat, face and lamp to one flat yellow. Its hue stays. In plain numbers, for tests: */
export function nearLamp(light: readonly number[]): number[] {
  const { from, most } = LAMP_NEAR, peak = Math.max(...light);
  return peak <= from ? [...light] : light.map((c) => (c * (most - Math.exp((from - peak) / (most - from)) * (most - from))) / peak);
}
const besideLamp = (light: N): N => {
  const { from, most } = LAMP_NEAR, c = light.toVar(), peak = lampPeak(c).max(from).toVar();
  return c.mul(float(most).sub(exp(float(from).sub(peak).div(most - from)).mul(most - from))).div(peak);
};

/** Light of nearby lamps. The eye adapts: the same lamp looks strong at night or in a cave and mild at noon. */
export const lampLight = (n: Day, blockLight: N): N => {
  // The land counts the three colours of a light down one after the other, blue first. Taken as they are they would paint
  // the grey stone of a cave red, so a good part of white goes in.
  const own = springLit(blockLight).toVar(), level = mix(own, vec3(max(own.x, max(own.y, own.z))), 0.4).toVar();
  const open = level.mul(level).mul(vec3(2.25, 2.12, 1.9)).add(level.mul(mix(vec3(1.32, 1.23, 1.1), vec3(1, 0.86, 0.66), outside(n))));
  // Under a roof one lamp shows a whole room: bright for four blocks, half of that at six, a glimmer at twelve.
  // Its hue is warm close to the lamp and pale further off, or every wall between two lamps would be orange.
  const peak = lampPeak(level).max(0.001).toVar(), warm = smoothstep(0.45, 0.95, peak);
  const deep = mix(level.div(peak), vec3(1), warm.mul(-0.4).add(0.5)).mul(peak.mul(peak).mul(1.3).add(peak.mul(0.34))), cave = openness(n).oneMinus();
  // Flames are amber. Springs, crystals and moonfern keep the hue they come with.
  return besideLamp(mix(open, deep, cave).mul(mix(vec3(1), mix(vec3(1.14, 0.93, 0.64), vec3(1.04, 0.98, 0.88), cave), flame(blockLight).mul(outside(n).mul(-0.7).add(1)))).mul(mix(mix(float(0.86), float(1), cave), float(0.34), outside(n))));
};

/** What the eye still makes out where no light falls. It comes from one side, so that steps and corners keep a shape. */
const restLight = (n: Day, normal: N): N => {
  const side = dot(normal, vec3(0.42, 0.7, 0.58)).mul(0.5).add(0.5);
  return mix(mix(vec3(0.075, 0.092, 0.115), vec3(0.15, 0.165, 0.215), side), vec3(0.03, 0.03, 0.042), mix(openness(n), float(1), outside(n)));
};

/**
 * What the eye does in the evening and at night, away from lamps and never in caves. At dusk yellow leans to copper and
 * rose, so gold turf glows instead of turning to mustard. At night yellow and red sink first, and what is left leans to
 * violet: gold turf and copper leaves then belong to the night and not to a brown afternoon.
 */
const nightEye = (n: Day, color: N, lamp: N, world: N, albedo: N): N => {
  const { dusk } = hourOf(n), dim = n.daylight.oneMinus(), away = openness(n).mul(smoothstep(0.05, 0.34, lampPeak(lamp)).oneMinus());
  const yellow = max(min(color.x, color.y).sub(color.z), 0).mul(max(dusk, dim)).mul(away), rose = color.add(yellow.mul(vec3(0.48, -0.06, 0.1)).mul(dusk.mul(0.8).oneMinus())).toVar();
  // The mitt and what it holds are too close to lose their colour. Under the Hush, which lays its own violet over all,
  // the eye takes less, or moss and copper leaves would lie there like ash.
  const share = dim.mul(n.hush.mul(-0.2).add(0.48)).mul(dusk.mul(0.85).oneMinus()).mul(away).mul(smoothstep(0.7, 3, world.sub(n.cameraPos).length()).mul(0.65).add(0.35));
  // Under the Hush white ground has nothing left to shine with. Snow and chalk sink to a dim violet grey.
  const palest = min(albedo.x, min(albedo.y, albedo.z)).toVar(), pale = smoothstep(0.12, 0.5, palest).mul(n.hush).mul(away).mul(0.77);
  // At noon the eye closes a little before a whole shore of chalk and silt, so that its courses stay to be seen.
  const glare = smoothstep(0.05, 0.24, palest).mul(n.daylight).mul(dusk.oneMinus()).mul(n.hush.oneMinus()).mul(away).mul(0.36);
  // And what a lamp lights turns amber, whatever colour it has by day. Springs and crystals keep the hue of their own light.
  // Grey stone takes on more of it than what has a strong colour of its own.
  const strong = float(1).sub(min(albedo.x, min(albedo.y, albedo.z)).add(0.01).div(max(albedo.x, max(albedo.y, albedo.z)).add(0.01)));
  // Below the ground there is neither day nor night: a cave looks at midnight as it does at noon.
  const amber = smoothstep(0.02, 0.22, lamp.x).mul(flame(lamp)).mul(dim).mul(openness(n)).mul(mix(float(0.8), float(0.22), smoothstep(0.35, 0.85, strong)));
  rose.assign(mix(rose, dot(rose, vec3(0.28, 0.55, 0.17)).mul(vec3(1.75, 1.06, 0.46)), amber));
  // Right before the eye, among grey stone, skin and sleeve under a lamp would glow like embers. A part of their colour goes.
  const mitt = smoothstep(0.9, 1.5, world.sub(n.cameraPos).length()).oneMinus().mul(openness(n).oneMinus()).mul(0.34);
  rose.assign(mix(rose, vec3(dot(rose, vec3(0.28, 0.55, 0.17))), mitt));
  return mix(rose, dot(rose, vec3(0.28, 0.55, 0.17)).mul(mix(vec3(0.74, 0.86, 1.36), vec3(0.96, 0.8, 1.42), n.hush)), share).mul(pale.oneMinus()).mul(glare.oneMinus());
};

function illuminate(n: Day, s: Surface, reflected: N): N {
  const view = normalize(n.cameraPos.sub(s.world)), nl = dot(s.normal, keyDir(n)).toVar(), sun = sunColor(n), facing = max(dot(s.normal, view), 0).toVar();
  const direct = raking(n, nl).add(max(nl.negate(), 0).mul(s.thin).mul(0.55)).add(s.thin.mul(0.12)).mul(s.sun).mul(s.thin.mul(-0.26).mul(n.daylight).mul(hourOf(n).dusk.oneMinus()).add(1));
  const open = s.sky.mul(s.sky).mul(0.92).add(s.sky.mul(0.08));
  // Lamps fall off fast at first and then linger, like light under a shade.
  // A small lantern still glows at noon, but a midday eye barely sees
  // its spill on open ground. Keep the full light inside and at dusk.
  const daylight = outside(n).mul(open).mul(hourOf(n).dusk.oneMinus()).toVar();
  const lamp = lampLight(n, s.lamp).mul(daylight.mul(-0.81).add(1));
  const base = s.albedo.mul(s.metal.mul(0.75).oneMinus());
  // Sunlit ground hands light back to whatever stands on it or hangs over it, warmer than it came.
  const bounce = sun.mul(vec3(0.09, 0.074, 0.055)).mul(max(n.sunDir.y, LOW_SUN)).mul(s.normal.y.mul(-0.5).add(0.5)).mul(open);
  const sheltered = daylight.mul(s.sun.oneMinus()).mul(0.32);
  const ambient = skyLight(n, s.normal.y).mul(open).add(bounce).mul(sheltered.oneMinus()).add(lamp).add(restLight(n, s.normal)).add(n.pulse.mul(vec3(0.6, 0.45, 0.25)));
  // In the evening the blue of the sky leaves whatever the gold falls on: side by side they would mix to pink.
  const gilded = clamp(direct.mul(1.6), 0, 1).mul(hourOf(n).gold).toVar();
  const color = base.mul(ambient.mul(mix(vec3(1), vec3(0.9, 0.62, 0.2), gilded)).mul(s.ao).add(sun.mul(direct).mul(mix(vec3(1), s.ao, 0.27)))).toVar();
  if (s.nap) {
    // What evening gold does not reach leans to blue violet, red ground and rust included, so one always sees where the
    // sun stands. Leaves keep more of their colour, for they are lit from all sides.
    const cool = hourOf(n).dusk.mul(gilded.oneMinus()).mul(open).mul(max(lamp.x.mul(2.5).oneMinus(), 0)).mul(max(s.thin.mul(-2.4).add(1), 0)).mul(0.36);
    color.assign(mix(color, dot(color, vec3(0.3, 0.55, 0.15)).mul(vec3(0.74, 0.7, 1.5)), cool));
    // Soft tips: they shine in the colour of the sky at a flat angle, and against the sun they light up from behind.
    const tips = pow(facing.oneMinus(), float(3)).mul(s.nap), against = pow(max(dot(view, n.sunDir).negate(), 0), float(4));
    color.addAssign(skyLight(n, float(1)).mul(open).mul(tips).mul(s.albedo.mul(0.5).add(0.075)).mul(s.ao));
    // Low light runs over the tips of turf and turns them to gold.
    color.addAssign(sun.mul(gilded).mul(s.nap).mul(s.albedo.mul(0.3).add(0.022)));
    color.addAssign(sun.mul(s.sun).mul(against).mul(tips.mul(0.6).add(s.thin.mul(0.35))).mul(s.albedo.add(0.02)));
  }
  // Sun glint and sky mirror.
  const half = normalize(view.add(n.sunDir)), gloss = s.rough.oneMinus(), power = exp(gloss.mul(6.2)).add(2);
  const f0 = mix(vec3(0.04), s.albedo, s.metal), edge = pow(facing.oneMinus(), float(5));
  const spec = pow(max(dot(s.normal, half), 0), power).mul(power.mul(0.045)).mul(max(nl, 0)).mul(s.sun).mul(gloss.mul(0.9).add(0.1));
  color.addAssign(sun.mul(spec).mul(f0.add(edge.mul(0.2))).mul(2.2));
  const mirror = reflected.mul(open).add(lamp.mul(0.25)).mul(f0.add(edge.mul(gloss).mul(0.35))).mul(gloss.mul(0.8).add(s.metal.mul(0.5)));
  color.addAssign(mirror.mul(s.ao));
  return nightEye(n, color, s.lamp, s.world, s.albedo).add(s.albedo.mul(s.glow).mul(mix(float(0.75), float(0.6), outside(n))));
}

/** Many independently dressed actors, held tools and effects use exactly the same light model.
 * A function layout lets TSL build its text once per backend. Only values cross this boundary,
 * including the sky reflection and camera openness. No uniform, vertex input or texture of the
 * first material may be captured in a cached function. Ground and leaves have an extra lobe. */
const fields = {
  cameraPos: "vec3", dayPhase: "float", daylight: "float", hush: "float", pulse: "vec3", sunDir: "vec3", sunSide: "float",
  openAir: "float", reflected: "vec3", albedo: "vec3", normal: "vec3", world: "vec3", rough: "float", metal: "float",
  ao: "vec3", sky: "float", lamp: "vec3", glow: "float", thin: "float", sun: "float",
} satisfies Record<keyof Day | Exclude<keyof Surface, "nap"> | "reflected", string>;

const lightModel = (name: string, inputs: Record<string, string>) =>
  Fn((p: Day & Surface & { reflected: N }) => illuminate(p, p, p.reflected)).setLayout({
    name, type: "vec3", inputs: Object.entries(inputs).map(([name, type]) => ({ name, type })),
  });

const objectLight = lightModel("voxelObjectLight", fields);
const groundLight = lightModel("voxelGroundLight", { ...fields, nap: "float" });

export function shade(n: FrameNodes, s: Surface): N {
  const view = normalize(n.cameraPos.sub(s.world));
  const reflected = skyGradient(n, reflect(view.negate(), s.normal));
  const light = s.nap ? groundLight : objectLight;
  const { cameraPos, dayPhase, daylight, hush, pulse, sunDir, sunSide } = n;
  return light({ ...s, cameraPos, dayPhase, daylight, hush, pulse, sunDir, sunSide, openAir: cameraOpen, reflected });
}

/**
 * Haze that thickens with distance and glows toward the sun. Under water it is a teal murk. `sky` and `lamp`
 * (strongest channel) are the light on the thing in the haze. The Hush and the air of caves are shared: core/hush.ts.
 * `behind` is the sky of this frame, clouds included: the further away a thing is, the more it takes on the very piece of
 * sky it stands before. So nothing is ever cut out of a cloud.
 */
export function fog(n: FrameNodes, behind: THREE.Texture, color: N, world: N, sky: N, lamp: N): N {
  const away = world.sub(n.cameraPos), d = away.length(), ground = overGround(n, world).toVar(), dir = away.div(max(d, 0.001));
  const reach = d.div(n.viewDistance.mul(mix(float(0.7), float(1), max(cameraOpen, skyBehind(sky)))));
  const low = exp(max(world.y.sub(46), 0).mul(-0.03)).mul(0.5).add(0.5);
  const own = clamp(float(1).sub(exp(pow(reach, float(5.4)).mul(-1.9).mul(low))).add(smoothstep(0.86, 1, reach)), 0, 1), air = airShare(n, d, own, lamp, ground, sky);
  const { dusk } = hourOf(n), ahead = max(dot(dir, n.sunDir), 0).mul(sunlit(n));
  // By day it is the blue a little above the horizon, not the white band on it: that would lie on the land like milk.
  const plain = skyGradient(n, vec3(dir.x, max(dir.y, mix(float(0.17), float(0.03), dusk)), dir.z)).add(mix(rgb("#ffe7b8").mul(0.16), rgb("#ff9f57").mul(0.45), dusk).mul(pow(ahead, float(6))));
  const haze = mix(plain, texture(behind, screenUV).level(0).rgb, skyShows(n, air, ground));
  const seen = mix(color, mix(caveAir(n), haze, skyBehind(sky)), air);
  // How far a diver sees is the same in all styles. Here red goes first.
  const wetKeep = waterKeep(d).toVar(), wet = color.mul(vec3(exp(d.mul(-0.09)), 1, 1)).mul(wetKeep).add(waterMurk(n).mul(wetKeep.oneMinus()));
  return mix(seen, wet, n.underwater);
}

/** Film curve: keeps colour in bright places, where a plain curve would bleach copper leaves and moss. */
export function film(c: N): N {
  const x = c.mul(0.49), curve = (v: N) => v.mul(v.mul(2.51).add(0.03)).div(v.mul(v.mul(2.43).add(0.59)).add(0.14));
  const peak = max(max(x.x, x.y), max(x.z, 0.0001)), rich = x.div(peak).mul(curve(peak));
  return clamp(mix(curve(x), rich, 0.35), 0, 1);
}
