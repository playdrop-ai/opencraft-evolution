/**
 * The water around a diver: the light that stands in it, the slow columns that waves gather the sun into, and what a way through it takes from each colour.
 * All of it is sums over the ray, exact from end to end. Nothing is walked and no shadow map is asked, so a phone gets the same water as a desktop.
 * The glowing springs and lava go by the same sums, with light of their own (`LIQUIDS`).
 */
import * as THREE from "three/webgpu";
import { HEIGHT, SEA, stateId, stateVariant, type WorldView } from "../../../contract";
import { BLOCK, blockDef } from "../../../content/blocks";
import { isFalling, LIQUID_HEIGHT, liquidLevel } from "../../../world/variants";
import { clamp, cos, uniform, dot, exp, float, max, min, mix, pow, select, sin, smoothstep, sqrt, step, vec2, vec3, vec4, type N } from "./tsl";
import type { FrameNodes } from "../../types";
import { WATER_GONE, caveAir, waterKeep } from "../../core/hush";
import { burning } from "./flame";
import { BLOW } from "./ground/foliage";
import { WATER } from "./optics";
import type { Sky } from "./sky";
import { FETCH } from "./waves";

/** Share of the light on open ground that water sends to the eye, linear: for one who looks straight down into the blue, and straight up. */
export const DOWNWARD = [0.0055, 0.03, 0.035] as const, UPWARD = [0.0125, 0.042, 0.033] as const;
/** How much brighter it is toward the surface than along the water. Deep down light has settled into one shape, 1 / (1 - STEEP · height of the look). */
const STEEP = 0.55;
/** Water throws most of the sun onward and little aside: how much brighter it stands around the beam, and how closely. */
const TOWARD = 1.5, AHEAD = 10;
/** Share of the hue of the hour that the water takes on: gold in the evening, blue under the moon. */
const HUE = 0.4;
/** The dark of caves (`air.ts`) as water has it, for each colour. */
const SUNKEN = [0.14, 0.38, 0.34] as const;
/** What a metre takes from red beside what it takes from all colours, and the metres that take nothing: what a diver holds keeps its colour. */
const RED = 0.12, RED_FROM = 0.6;
/** What a metre of depth takes from the sun on its way down, for each colour, and what dust in the water takes from the nets of light that waves draw with it. How the waves themselves blur is in caustics.ts. */
const SUN_FALLS = [0.1, 0.025, 0.03] as const, NET_FALLS = 0.12;

/**
 * What an eye can be in. `up`, `down`: light the liquid gives off by itself, for one who looks straight up and straight down. `day`: share of the light from outside that stands in it.
 * `near`: how soon its own light fills the way, per metre; how far one sees is the same in all of them. `takes`: what a metre takes from each colour beside that.
 */
interface Liquid { readonly up: readonly [number, number, number]; readonly down: readonly [number, number, number]; readonly day: number; readonly near: number; readonly takes: readonly [number, number, number] }
const ORDINARY: Liquid = { up: [0, 0, 0], down: [0, 0, 0], day: 1, near: 0, takes: [RED, 0, 0] };
const LIQUIDS = new Map<number, Liquid>([
  [BLOCK.water, ORDINARY],
  // The two colours that a glowing lake has from above (`Fluids.spring`): teal toward its shelf, blue toward the deep.
  [BLOCK.glowspring, { up: [0.007, 0.124, 0.091], down: [0.001, 0.027, 0.05], day: 1, near: 0.1, takes: [RED, 0, 0] }],
  // Melt lets no day in. It is a red glow and no wall of fire: a tenth of what its open cracks shine, so that the way out stays in sight. It goes by the camera as fire does.
  [BLOCK.lava, { up: [0.22, 0.044, 0.0026], down: [0.36, 0.085, 0.006], day: 0, near: 0.3, takes: [0, 0.08, 0.2] }],
]);
/** How much of the columns there is in a liquid that shines by itself. No sun draws them there: they are slow currents, and stand upright. */
const CURRENTS = 0.5;
/**
 * Metres above and below the surface within which the camera can cut it: the near plane reaches less far, even into the corners of a wide view. And half the width of the
 * line that is left on the near plane between water and air.
 */
export const CLOSE = 0.12;
const SEAM = 0.0006;

/**
 * Waves are lenses: below them the light goes down in brighter and darker columns that stand along the beam. Eight trains across it: metres from one column to the
 * next, seconds until the next has come, strength. Each runs its own way, a golden turn on from the last.
 */
export const COLUMNS = [[9.4, 13, 1], [7.1, 11, 1], [5.6, 9, 1], [4.5, 7.6, 1], [3.6, 6.4, 0.7], [2.9, 5.4, 0.7], [2.3, 4.7, 0.7], [1.8, 4, 0.7]] as const;
export const columnWay = (i: number): number => 0.5 + i * 2.39996;
/** Weight of the light close by against that farther off, per metre. */
export const SPREAD = 0.2;
/** How far the columns stand out, and the most that one adds, as powers of e. */
const CONTRAST = 0.55, MOST = 1.25;
/** Height from which the columns are counted: that of the sea. The sun moves, and far from there it would drag them along. */
const LEVEL = SEA;
/** The shortest way that is summed. On a shorter one the sum is a small number over a small number. */
const LEAST = 0.25;

/**
 * The columns along a ray of so many `metres`, as the eye adds them up: the sum over the way of cos(phase) · exp(-SPREAD · way), over that of exp(-SPREAD · way) alone.
 * `from`: where the ray starts across the beam, `by`: how it moves there with each metre. Returns vec2(sum of all trains, mean square of that over all places).
 */
export function columns(from: N, by: N, metres: N, time: N): N {
  const at = from.toVar(), goes = by.toVar(), long = metres.toVar(), left = exp(long.mul(-SPREAD)).toVar(), all = float(SPREAD).div(left.oneMinus()).toVar();
  const [wide, fine] = [0, 4].map((first) => {
    const four = [0, 1, 2, 3].map((i) => first + i), pick = (f: (i: number) => number): N => vec4(...four.map(f)), size = (i: number): number => (Math.PI * 2) / COLUMNS[i][0];
    const kx = pick((i) => Math.cos(columnWay(i)) * size(i)), kz = pick((i) => Math.sin(columnWay(i)) * size(i)), speed = pick((i) => (Math.PI * 2) / COLUMNS[i][1]);
    const start = kx.mul(at.x).add(kz.mul(at.y)).sub(speed.mul(time)).toVar(), turn = kx.mul(goes.x).add(kz.mul(goes.y)).toVar(), end = start.add(turn.mul(long)).toVar(), both = turn.mul(turn).add(SPREAD * SPREAD).toVar();
    const share = pick((i) => COLUMNS[i][2]).mul(all).div(both).toVar();
    const sum = cos(start).mul(SPREAD).sub(sin(start).mul(turn)).sub(cos(end).mul(SPREAD).sub(sin(end).mul(turn)).mul(left));
    const swing = both.mul(left.mul(left).add(1).sub(cos(turn.mul(long)).mul(left).mul(2)));
    return vec2(dot(share, sum), dot(share.mul(share), swing).mul(0.5));
  });
  return wide.add(fine);
}

type Blocks = Pick<WorldView, "get"> & Partial<Pick<WorldView, "light">>;
interface Point { readonly x: number; readonly y: number; readonly z: number }
/**
 * Where the surface is drawn over a place in the top cell of a pool. It slopes from corner to corner as in `mesher.ts`: full where any of the four cells that meet there is,
 * as at the foot of a fall, else at the mean of those that hold the liquid.
 */
function drawnTop(world: Blocks, id: number, x: number, y: number, z: number): number {
  const cx = Math.floor(x), cz = Math.floor(z), between = (a: number, b: number, k: number): number => a + (b - a) * k;
  const height = (i: number, k: number): number => { const s = world.get(i, y, k); return stateId(s) !== id ? -1 : isFalling(s) || stateId(world.get(i, y + 1, k)) === id ? 16 : LIQUID_HEIGHT[liquidLevel(s)]; };
  const corner = (i: number, k: number): number => { const all = [height(cx, cz), height(cx + i, cz), height(cx, cz + k), height(cx + i, cz + k)].filter((h) => h >= 0); return all.includes(16) ? 16 : Math.round(all.reduce((a, b) => a + b, 0) / all.length); };
  return y + between(between(corner(-1, -1), corner(1, -1), x - cx), between(corner(-1, 1), corner(1, 1), x - cx), z - cz) / 16;
}
/**
 * Find the pool a point is in, including placed water far above sea level: what it is, where its surface is drawn, and whether that lies open.
 * One short column read per submerged frame keeps edits visible immediately.
 */
interface Pool { id: number; top: number; open: boolean; x: number; z: number }
function poolAt(world: Blocks, { x: px, y: py, z: pz }: Point): Pool | null {
  const x = Math.floor(px), y = Math.floor(py), z = Math.floor(pz), id = stateId(world.get(x, y, z));
  if (!LIQUIDS.has(id)) return null;
  const high = highest(world, id, x, y, z); return { id, top: drawnTop(world, id, px, high, pz), open: !shut(world, x, high, z), x: px, z: pz };
}
/** The uppermost cell of a liquid over one of its cells, and whether a full block lies right on that. */
function highest(world: Blocks, id: number, x: number, y: number, z: number): number { while (y < HEIGHT - 1 && stateId(world.get(x, y + 1, z)) === id) y++; return y; }
function shut(world: Blocks, x: number, y: number, z: number): boolean { if (y >= HEIGHT - 1) return false; const cap = blockDef(world.get(x, y + 1, z)); return cap.solid && cap.bucket === "opaque" && cap.shape === "cube"; }
/** How far from under a lid the open water beside it is looked for. */
const ASIDE = 6;
/** The same water where it lies open, straight on from an eye that swims under a jetty or a ledge: what is lit beside it stays lit. Null in a pool that is shut. Only asked under a lid. */
function openAside(world: Blocks, id: number, eye: Point): Pool | null {
  const y = Math.floor(eye.y); let ends = 0;
  for (let far = 1; far <= ASIDE; far++) for (let way = 0; way < 4; way++) {
    if (ends & (1 << way)) continue;
    const px = eye.x + (way === 0 ? far : way === 1 ? -far : 0), pz = eye.z + (way === 2 ? far : way === 3 ? -far : 0), x = Math.floor(px), z = Math.floor(pz);
    if (stateId(world.get(x, y, z)) !== id) ends |= 1 << way;
    else { const high = highest(world, id, x, y, z); if (!shut(world, x, high, z)) return { id, top: drawnTop(world, id, px, high, pz), open: true, x: px, z: pz }; }
  }
  return null;
}

const ease = (f: number): number => f * f * (3 - 2 * f), wetAt = (world: Blocks, x: number, y: number, z: number): number => (stateId(world.get(x, y, z)) === BLOCK.water ? 1 : 0);
/** `Fluids.fetch` on plain numbers, for the water over a diver: twelve blocks a frame, and none while the eye is well over the water. `y`: the cell its surface is in. */
export function roomAt(world: Blocks, x: number, y: number, z: number): number {
  let run = 1, sum = 0;
  for (const [metres, part] of FETCH) {
    const ax = x - BLOW[0] * metres - 0.5, az = z - BLOW[1] * metres - 0.5, i = Math.floor(ax), k = Math.floor(az), u = ease(ax - i), v = ease(az - k);
    run *= (wetAt(world, i, y, k) * (1 - u) + wetAt(world, i + 1, y, k) * u) * (1 - v) + (wetAt(world, i, y, k + 1) * (1 - u) + wetAt(world, i + 1, y, k + 1) * u) * v; sum += run * part;
  }
  return sum;
}
/** The rest of what stirs that water (`Stirred` in waves.ts), between the middles of four columns, so that nothing jumps as one swims: how open it lies to the wind, and how much of it runs from level to level. */
export function stirredAt(world: Blocks, x: number, y: number, z: number, out: { outside: { value: unknown }; flows: { value: unknown } }): void {
  const i = Math.floor(x - 0.5), k = Math.floor(z - 0.5), u = ease(x - 0.5 - i), v = ease(z - 0.5 - k); let all = 0, sky = 0, runs = 0;
  for (let c = 0; c < 4; c++) {
    const cx = i + (c & 1), cz = k + (c >> 1), state = world.get(cx, y, cz), part = (c & 1 ? u : 1 - u) * (c >> 1 ? v : 1 - v); if (stateId(state) !== BLOCK.water) continue;
    all += part; if (stateVariant(state) & 15) runs += part; sky += part * (world.light ? world.light(cx, y + 1, cz) >> 12 : 15);
  }
  out.outside.value = all > 0 ? THREE.MathUtils.smoothstep(sky / all / 15, 0.1, 0.85) : 1; out.flows.value = all > 0 ? runs / all : 0;
}

export class Submerged {
  /** Height of the surface that lets the day into the pool, or -1: there is none under a solid lid, or in lava. */
  readonly surface = uniform(SEA);
  /** What the eye is in, as `LIQUIDS` has it. */
  private readonly up = uniform(new THREE.Vector3()); private readonly down = uniform(new THREE.Vector3()); private readonly takes = uniform(new THREE.Vector3(...ORDINARY.takes));
  private readonly day = uniform(ORDINARY.day); private readonly near = uniform(ORDINARY.near);
  /** 1 in a liquid that gives off light of its own. */
  readonly shines = uniform(0);
  /** What stirs the water over a diver, as `Stirred` in waves.ts has it: a pond is smooth and draws faint nets, a lake or a brook is not. */
  readonly room = uniform(1); readonly outside = uniform(1); readonly flows = uniform(0);
  /** Where the camera looks, and how far before the eye it begins to see: 0 as long as no surface is `CLOSE`. And how far the eye is above that surface. */
  private readonly line = uniform(new THREE.Vector4(0, 0, -1, 0)); private readonly over = uniform(1);

  /** `openness`: that of `air.ts`. It falls with every metre of water over the diver, as the light does. */
  constructor(private readonly sky: Sky, private readonly nodes: FrameNodes, private readonly openness: N) {}

  /**
   * Once a frame: what the eye is in or right above, and where its surface stands. `under`: what the game says of the eye. Its water stands up to four fingers higher or lower than the
   * one that is drawn, so close to a surface the picture goes by its own. Returns whether the eye is below the surface that is drawn.
   */
  follow(world: Blocks | null, eye: Point, under: boolean, ahead: THREE.Vector3, near: number): boolean {
    const pool = world && (poolAt(world, eye) ?? poolAt(world, { x: eye.x, y: eye.y - CLOSE, z: eye.z })), liquid = (pool && LIQUIDS.get(pool.id)) || ORDINARY, over = pool ? eye.y - pool.top : 1, close = Math.abs(over) < CLOSE;
    const lit = !world || !pool || liquid.day === 0 ? null : pool.open ? pool : openAside(world, pool.id, eye); this.surface.value = !world ? SEA : lit ? lit.top : -1;
    const glows = pool?.id === BLOCK.lava ? (burning.value as number) : 1; this.up.value.set(...liquid.up).multiplyScalar(glows); this.down.value.set(...liquid.down).multiplyScalar(glows);
    this.takes.value.set(...liquid.takes); this.day.value = liquid.day; this.near.value = liquid.near; this.shines.value = liquid === ORDINARY ? 0 : 1;
    if (world && lit?.id === BLOCK.water) { this.room.value = roomAt(world, lit.x, Math.floor(lit.top - 0.3), lit.z); stirredAt(world, lit.x, Math.ceil(lit.top) - 1, lit.z, this); }
    this.line.value.set(ahead.x, ahead.y, ahead.z, close ? near : 0); this.over.value = over;
    return close ? over < 0 : under;
  }

  /** Whether the eye itself is under the surface that is drawn. */
  get under(): N { return select(this.line.w.greaterThan(0), step(this.over, 0), this.nodes.underwater).greaterThan(0.5); }
  /**
   * 1 where the picture begins in the liquid, 0 where it begins in air. `way`: from the eye to what is seen, of any length. The camera sees nothing nearer than its near plane, so with
   * the eye a hand over or under the surface part of the picture begins on the other side of it, and no surface is drawn there that could tell.
   */
  wet(way: N): N {
    const { line, over } = this, starts = over.add(way.y.div(max(dot(way, line.xyz), 1e-4)).mul(line.w));
    return select(line.w.greaterThan(0), smoothstep(SEAM, -SEAM, starts), this.nodes.underwater);
  }
  /** How far a surface `metres` ahead has gone where the camera cuts it off: 1 right at the cut, 0 a little behind it and everywhere else. */
  cutAt(metres: N): N { const { line } = this; return select(line.w.greaterThan(0), smoothstep(1.15, 1, metres.div(max(line.w, 1e-4))), float(0)); }

  /** Share of the sun or the moon that comes `deep` metres down as one beam, for waves to gather. The same for one who stands on the bank and for a diver, so nothing changes as the eye goes under. */
  gathers(deep: N): N { return this.beamed.mul(smoothstep(0, 0.12, deep)).mul(exp(max(deep, 0).mul(-NET_FALLS))); }
  /**
   * The same on what lies at a height, for a diver: nets of light belong on the bed, never above water or in a dark cavern. Only where no sky at all is seen is there none: at the bottom of a gorge, or
   * through a hole in the roof of a cave, there is little of it, and the sun comes down there all the same.
   */
  caustics(y: N): N { return this.gathers(this.surface.sub(y).toVar()).mul(smoothstep(0, 0.02, this.openness)); }
  /** What is left of each colour of the sun at a height below the surface. */
  sunk(y: N): N { return exp(vec3(...SUN_FALLS).mul(max(this.surface.sub(y), 0)).negate()); }

  /** Unit vec3 toward sun or moon as a diver has them. The surface bends their light toward straight down. */
  private get beam(): N { const flat = this.sky.lightDir.xz.div(WATER).toVar(); return vec3(flat.x, sqrt(float(1).sub(dot(flat, flat))), flat.y); }
  /** Share of the light in the water that came down as one beam. None under a closed sky, in a cave or from a sun that skims the surface; the moon draws faint columns. */
  private get direct(): N {
    const { sky } = this;
    return clamp(sky.lightColor.y.mul(sky.lightDir.y).div(max(sky.ground.y, 1e-4)), 0, 1).mul(this.beamed).mul(smoothstep(0.02, 0.4, this.openness));
  }
  /** How much of the light of sun or moon still comes as a beam at this hour. */
  private get beamed(): N { const { sky } = this; return smoothstep(0.03, 0.3, sky.lightDir.y).mul(sky.night.mul(-0.65).add(1)).mul(this.nodes.hush.oneMinus()); }

  /** The light that stands in the water in a direction, as an endless way through it would show it. Where no sky can be seen it is the dark of the cave, whatever the hour, and what the liquid gives off itself. */
  glow(look: N): N {
    const { nodes, openness } = this, { ground } = this.sky, dir = look.toVar(), day = mix(vec3(ground.y), ground, HUE).mul(0.32).add(0.01);
    const onward = pow(max(dot(dir, this.beam).mul(0.5).add(0.5), 0), AHEAD).mul(this.direct).mul(TOWARD).add(1);
    const open = mix(vec3(...DOWNWARD), vec3(...UPWARD), dir.y.mul(0.5).add(0.5)).mul(day).mul(openness.mul(0.8).add(0.2)).mul(onward).div(dir.y.mul(-STEEP).add(1));
    return mix(caveAir(nodes).mul(vec3(...SUNKEN)), open, smoothstep(0, 0.12, openness)).mul(this.day).add(mix(this.down, this.up, dir.y.mul(0.5).add(0.5)));
  }
  /** Colour that the liquid gives to light on its way through lit mist. */
  get tint(): N { return mix(vec3(1), vec3(0.25, 0.85, 0.9), this.day); }

  /** What the columns make of that light along a ray: 1 on the whole, so they only gather light and never add to it. */
  shafts(eye: N, dir: N, far: N): N {
    const { sky, nodes, shines } = this, beam = this.beam.toVar(), slope = beam.xz.div(beam.y).mul(shines.oneMinus()).toVar(), here = clamp(sky.cloudShade(eye).sub(0.4).div(0.6), 0, 1);
    // Who looks along the beam stays in one column, so they all run together toward the sun, and there they show best.
    const c = columns(eye.xz.sub(slope.mul(eye.y.sub(LEVEL))), dir.xz.sub(slope.mul(dir.y)), clamp(far, LEAST, WATER_GONE), nodes.time).toVar();
    return mix(float(1), exp(min(c.x.mul(CONTRAST).sub(c.y.mul(CONTRAST * CONTRAST * 0.5)), MOST)), mix(this.direct.mul(here), float(CURRENTS), shines));
  }

  /**
   * vec4(light added, share kept) between a diver and a place `far` metres off. How far one sees is the same in all styles and in every liquid. One that shines
   * by itself does so from close by, but not on what a diver holds.
   */
  veil(eye: N, dir: N, far: N): N {
    const clear = waterKeep(far).toVar(), own = exp(max(far.sub(RED_FROM), 0).mul(this.near).negate()).oneMinus();
    return vec4(this.glow(dir).mul(this.shafts(eye, dir, far)).mul(max(clear.oneMinus(), own)), clear);
  }

  /** The share kept for each colour, from the share of all. In water red goes first, in melt blue. */
  keeps(clear: N, far: N): N { return exp(this.takes.mul(max(far.sub(RED_FROM), 0)).negate()).mul(clear); }
}
