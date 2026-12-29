/**
 * Damp and dust on the rock of caves.
 *
 * Under the level of the lakes water finds its way through rock. It comes out along a few winding lines, fills what lies low beside them and leaves what stands out dry. Most of a
 * wall has none. Dust goes the other way: it falls on what is level, lies deepest in the hollows and at the foot of walls, and never holds on an edge or where it is wet.
 *
 * Where the lines run hangs on the place in the world alone, so they go on from block to block and round every edge. How far the water spreads from them hangs on the relief of
 * the picture. Both are asked as one level against one height, as `shade.ts` does it for every seam: nothing is strewn over the rock that the rock does not know of.
 *
 * What water does to matter is said in `wet.ts` and only used here. None of this is for daylight: there the rain has its own streaks.
 */
import type { Texture } from "three/webgpu";
import { SEA } from "../../../../contract";
import { Fn, If, abs, clamp, float, log2, max, mix, smoothstep, texture, vec2, vec3, vec4, type N } from "../tsl";
import { filmed, pores, standing, wetted } from "../wet";
import type { SheetPixel } from "./sheets";

/** Sky in the flood fill up to which a place is all cave, and from which on it is none. The leading light of caves (`lead.ts`) ends there too. */
export const DAY = [0.1, 0.34] as const;
/** Heights between which the rock dries out upward. No water stands higher than the sea, and a house of rough stone on a meadow is no cave. */
export const DRY = [SEA - 6, SEA] as const;
/** Heights between which water begins. Up to the first lie the lakes and their shores, and there is nothing of all this: lava keeps rock dry and swept, and water wets its own (`wet.ts`). */
export const HOT = [16, 18.5] as const;
/** Repeats of the noise a metre along a wall and up it. Lines are nearly four times as tall as wide, and two slower noises bend them out of the plumb. */
const RUN = [0.11, 0.029] as const, BEND = [0.09, 0.22] as const;
/** How much the place across the first of these moves the second. Without it one level direction would move neither: a roof would have stripes, and a wall in steps the same line on every step. */
const CROSS = 0.06;
/** In steps of the noise: how far water reaches from its line where most of it comes, how far below nothing a dry stretch lies, and how much a hollow draws it in. */
const WIDE = 0.1, REST = 0.1, DRAWS = 0.3;
/** Half the way from dry to soaked, in the same steps, and from bare to buried in heights of the relief: close by, and where the relief is smaller than a pixel and only its mean is left. */
const SOFT = { wet: [0.03, 0.09], dust: [0.11, 0.3] } as const;
/** How high dust stands in the relief where least and where most of it lies, and the most of the rock it hides. */
const LEVEL = [-0.2, 0.17] as const, HIDES = 0.72;
/** What dust adds to the rock it lies on, of which it still shows this much: a veil, pale on dark rock and dull on pale. */
const DUST = [0.108, 0.099, 0.085] as const, SHOWS = 0.55;

/**
 * How soaked a place is (x) and how much dust hides of it (y), 0 to 1. `run`: the noise its lines are drawn with, `slow`: four slow noises. `form`: how far it stands out of its relief, how
 * far it looks up, how near a wall it lies and how the block bends there. `rest`: 1 where the relief cannot be seen any more, and how much water there is at that height. What it keeps for
 * itself takes no room in the pixel stage.
 */
export const settled: N = Fn(([run, slow, form, rest]: N[]) => {
  const { x: lead, y: up, z: near, w: bend } = form, { x: vague, y: water } = rest, foot = clamp(near.mul(1.5), 0, 1).toVar(), hollow = max(bend, 0).toVar(), level = smoothstep(0.45, 0.85, up);
  // Along each line the water swells and fails, so that lines are slivers with two ends and no rings.
  const comes = smoothstep(0.34, 0.62, slow.x.mul(0.42).add(run.w.mul(0.36)).add(slow.y.mul(0.22))).toVar();
  // From a wall it runs out over the first step of the floor. What hangs lets it drip.
  const reach = comes.mul(WIDE + REST).sub(REST).sub(abs(run.x.sub(0.5))).sub(clamp(lead, -0.25, 0.25).mul(DRAWS)).add(hollow.mul(0.02)).sub(level.mul(foot.oneMinus()).mul(0.15)).sub(smoothstep(-0.5, -0.95, up).mul(0.03)).toVar();
  const wide = mix(float(SOFT.wet[0]), float(SOFT.wet[1]), vague).toVar(), soaked = smoothstep(wide.negate(), wide, reach).mul(water).toVar();
  const lies = clamp(smoothstep(0.32, 0.64, slow.z.mul(0.5).add(slow.w.mul(0.5))).mul(0.5).add(foot.mul(0.45)).add(hollow.mul(0.5)).add(bend.min(0).mul(1.4)), 0, 1), soft = mix(float(SOFT.dust[0]), float(SOFT.dust[1]), vague).toVar();
  const dust = smoothstep(soft.negate(), soft, mix(float(LEVEL[0]), float(LEVEL[1]), lies).sub(lead)).mul(smoothstep(0.8, 0.97, up)).mul(smoothstep(0.35, 0, soaked)).mul(HIDES);
  return vec2(soaked, dust);
}).setLayout({ name: "groundSettled", type: "vec2", inputs: [["run", "vec4"], ["slow", "vec4"], ["form", "vec4"], ["rest", "vec2"]].map(([name, type]) => ({ name, type })) });

/** `up`: how far the side looks up, `rocky`: how much of it is rock, `broad` and `patch`: the slow noises of the ground, `pixel`: metres from one pixel to the next. */
interface Place { wp: N; up: N; lead: N; rocky: N; broad: N; patch: N; pixel: N }
/**
 * Lays both on the rock, before ore and crystals are set into it: those stay as they are. Returns how full of water its pores are already, for whoever wets it once more. It costs one read
 * of a small picture, and by day not even that.
 */
export function underground(noise: Texture, p: SheetPixel, { color, rough, tilt }: { color: N; rough: N; tilt: N }, { wp, up, lead, rocky, broad, patch, pixel }: Place): N {
  const full = float(0).toVar(), cave = smoothstep(DAY[1], DAY[0], p.light.x).mul(smoothstep(DRY[1], DRY[0], wp.y)).mul(smoothstep(HOT[0], HOT[0] + 0.5, wp.y)).mul(rocky).toVar();
  If(cave.greaterThan(0.004), () => {
    // Both walls of a corner have the same x and z there, so whatever is made of the place alone goes on round it.
    const at = vec2(wp.x.add(wp.z.mul(0.83)).mul(RUN[0]).add(patch.r.sub(0.5).mul(BEND[0])), wp.y.mul(RUN[1]).add(wp.x.sub(wp.z).mul(CROSS)).add(broad.g.mul(BEND[1]))), run: N = texture(noise, at).level(log2(max(pixel.mul(RUN[0] * 256), 1)));
    const lies = settled(run, vec4(broad.a, patch.g, patch.a, broad.g), vec4(lead, up, p.shade.oneMinus(), p.bend), vec2(smoothstep(0.01, 0.1, pixel), smoothstep(HOT[0], HOT[1], wp.y))).mul(cave).toVar(), dust = lies.y; full.assign(lies.x);
    // At the heart of a line water runs, and is smoother than a film that only clings. It fills the grain, but not the large shapes: those break its gleam.
    const film = standing(full).toVar(); color.assign(wetted(color, full.mul(pores(rough)))); rough.assign(mix(rough, mix(filmed(rough), filmed(filmed(rough)), film.mul(0.6)), film));
    color.assign(mix(color, color.mul(SHOWS).add(vec3(...DUST)), dust)); rough.assign(mix(rough, 0.96, dust)); tilt.mulAssign(film.mul(-0.3).sub(dust.mul(0.6)).add(1));
  });
  return full;
}
