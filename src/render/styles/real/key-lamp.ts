/**
 * The light that fine relief is shaded by. By day that is the sun. Where the sun does not reach, it is the lamp that lights a place most, so that joints, ledges and the
 * hollow under a pick lie in the shade of the torch that is really there, and the shade turns round when the torch goes to the other side.
 *
 * A place still follows one light only: the walk through the relief costs what it did, it only knows where to go. The main thread names a few lamps that light what is in
 * the picture, and each pixel takes the one that gives it most. The shade is then taken from the light of that lamp alone (`light.ts`), which has been followed through the
 * blocks already, so a lamp behind a wall has nothing to darken. Nor may it take the place of the light that is really there: the flood fill tells how long the way from a
 * lamp is through open air, and one that is much farther by that than in a straight line does not count.
 *
 * Wherever the choice changes, from lamp to lamp or from lamp to sun, both are about equally strong, and there the shade has faded out: no line runs over the wall.
 */
import * as THREE from "three/webgpu";
import type { Vec3 } from "../../../contract";
import type { FrameNodes } from "../../types";
import type { HandLight } from "./carried-lamps";
import { HOLLOW } from "./cracks";
import type { Lamp, Occupancy } from "./occupancy";
import { LAMPS, LAMP_CORE, pastFoot } from "./relight";
import type { Sky } from "./sky";
import { strikeAt } from "./strike";
import { Fn, If, abs, clamp, dot, float, floor, fract, luminance, max, min, mix, property, select, smoothstep, sqrt, uniform, vec3, vec4, type N } from "./tsl";

/** What a material hands to the light node beside `cell`: the number of the lamp its relief was shaded for, or -1, and what is left of the light of that one. Only read for materials that say they have a `keyLamp`. */
export const keyed = { id: property("float", "realKeyLamp") as N, relief: property("float", "realKeyRelief") as N };

/** The number under which relief is shaded for the leading light of crystals and lava (`lead.ts`): one that no lamp has. */
export const LEAD = LAMPS;

/** Lamps that a pixel can choose from. */
export const KEYS = 4;
/** Metres up to which the place one looks at is searched for, frames from choice to choice, and seconds in which a lamp comes in or goes out. */
const SIGHT = 14, EVERY = 4, EASE = 0.16;
/** How much stronger another lamp must be before one that is held gives way, and the share of a full lamp at one metre below which none is worth a place. */
const HELD = 1.35, FAINT = 0.0005;
/** Metres around the eye in which a lamp is looked for even where relief ends sooner: as far as an arm with a pick reaches. */
const ARM = 6;
/** One more look each time, this wide around the middle of the picture, and for how many choices a lamp is kept that none of them has found again. */
const WIDE = 0.6, KEPT = 24;
/** Levels of the flood fill that may be missing on the way from a lamp before it counts for less, and before it counts for nothing. What a lamp shines at directly lacks one at most. */
const LACKS = [1.5, 3.5] as const;

interface Key { /** Where it burns, and its squared reach. */ readonly place: N; /** Its light at one metre, its foot (below 0: it is carried, and no flood fill knows it), its number among the lamps of the shader, and how far it has come in. */ readonly light: N; lamp: Lamp | null; goal: number; unseen: number }
/** The light that one place is shaded for: the way to it, whether it is a lamp and which, and how much of the shade counts, 0 to 1. */
export interface Aim { dir: N; lamp: N; id: N; sure: N }

const same = (a: Lamp | null, b: Lamp): boolean => a === b || (a !== null && !("holder" in a) && !("holder" in b) && a.state === b.state && a.x === b.x && a.y === b.y && a.z === b.z);
const peak = (l: Lamp): number => Math.max(l.r, l.g, l.b), reach2 = (l: Lamp): number => (1 + 15 * peak(l) ** (1 / 2.2)) ** 2;
const glow = (l: Lamp, p: Vec3): number => { const d2 = (l.x - p.x) ** 2 + (l.y - p.y) ** 2 + (l.z - p.z) ** 2; return (peak(l) * Math.max(0, 1 - d2 / reach2(l))) / (d2 + 1); };
/** No whole block is asked for on the last half metre, as for any bare flame (`bounce.ts`). Doors, stairs and fences count in their true shape. */
const sees = (grid: Pick<Occupancy, "march">, p: Vec3, l: Lamp): boolean => { const x = l.x - p.x, y = l.y - p.y, z = l.z - p.z, far = Math.hypot(x, y, z); return !grid.march(p.x, p.y, p.z, x, y, z, Math.max(0, 1 - 0.5 / Math.max(far, 0.5)), 1); };

export class KeyLamps {
  private readonly keys: readonly Key[];
  private readonly ask: N;
  /** The same with a leading light among those to choose from. Only made where there is one. */
  private askLed?: N;
  private tick = 0; private round = 0;

  constructor(private readonly sky: Sky, count = KEYS) {
    this.keys = Array.from({ length: count }, () => ({ place: uniform(new THREE.Vector4(0, 0, 0, 1)), light: uniform(new THREE.Vector4(0, 0, -1, 0)), lamp: null, goal: 0, unseen: 0 }));
    this.ask = this.choice(false);
  }

  /**
   * A function of its own, so that the large materials pay for none of its variables. In w it packs which light it is: 1 and up a lamp, 0 and below the sun.
   * three writes such a function once and hands the same text to every shader, where a uniform has another name each time. So it is given all it needs, and may never ask for a uniform itself.
   * `air`: how much sky the place has, its light of lamps in the flood fill, both 0 to 1, and how far lamps count there at all. `leads`: whether the last thing given is the leading light,
   * the way to it and its strength.
   */
  private choice(leads: boolean): N {
    const count = this.keys.length;
    return Fn(([at, side, air, sunDir, sunLight, ...given]: N[]) => {
      const best = float(0).toVar(), next = float(0).toVar(), id = float(0).toVar(), come = float(0).toVar(), dir = vec3(0, 1, 0).toVar();
      for (let i = 0; i < count; i++) {
        const place = given[i * 2], light = given[i * 2 + 1], to = place.xyz.sub(at).toVar(), d2 = dot(to, to).toVar(), way = to.div(max(sqrt(d2), 0.05)).toVar(), slant = dot(side, way).toVar();
        // From block to block light loses a level, so in the open the flood fill has at least those of the lamp less the steps to it.
        const lacks = min(sqrt(place.w).sub(1), 15).sub(abs(to).dot(vec3(1))).sub(air.y.mul(15)), reaches = select(light.y.lessThan(0), float(1), smoothstep(LACKS[1], LACKS[0], lacks));
        // What arrives counts, with its angle: a torch lights its own wall from close by and yet less than one that shines at it squarely.
        const w = light.x.mul(light.w).mul(air.z).mul(d2.div(place.w).oneMinus().max(0)).div(d2.add(1)).mul(smoothstep(-0.02, 0.1, slant)).mul(max(slant, 0)).mul(pastFoot(to, max(light.y, 0))).mul(reaches).toVar();
        If(w.greaterThan(best), () => { next.assign(best); best.assign(w); dir.assign(way); id.assign(light.z); come.assign(light.w.mul(air.z)); }).Else(() => { next.assign(max(next, w)); });
      }
      // The leading light has come through the blocks already, and by its own way into this place.
      if (leads) {
        const lead = given[count * 2], w = lead.w.mul(max(dot(side, lead.xyz), 0)).mul(air.z).toVar();
        If(w.greaterThan(best), () => { next.assign(best); best.assign(w); dir.assign(lead.xyz); id.assign(LEAD); come.assign(air.z); }).Else(() => { next.assign(max(next, w)); });
      }
      // Nobody knows here yet whether something shades the sun. Under little sky it seldom comes in.
      const day2 = air.x.mul(air.x), sun = sunLight.mul(max(dot(side, sunDir), 0)).mul(day2.mul(day2)), share = best.div(best.add(sun).add(1e-4)).toVar(), settled = smoothstep(0, 0.25, abs(share.sub(0.5))).toVar();
      // Light that only grazes a side throws shade without end, and hardly any light.
      const sure = settled.mul(smoothstep(0, 0.5, best.sub(next).div(max(best, 1e-4)))).mul(come).mul(smoothstep(0.03, 0.14, dot(side, dir))).mul(smoothstep(0.01, 0.04, best));
      return select(share.greaterThan(0.5), vec4(dir, id.add(1).add(clamp(sure, 0, 1).mul(0.48))), vec4(sunDir, settled.negate()));
    }).setLayout({ name: leads ? "keyLeadAt" : "keyLampAt", type: "vec4", inputs: [["at", "vec3"], ["side", "vec3"], ["air", "vec3"], ["sunDir", "vec3"], ["sunLight", "float"], ...this.keys.flatMap((_, i) => [[`place${i}`, "vec4"], [`light${i}`, "vec4"]]), ...(leads ? [["lead", "vec4"]] : [])].map(([name, type]) => ({ name, type })) });
  }

  // ---- Each frame -------------------------------------------------------------------------------------------------

  /** `lamps`: by the numbers they have in the shader. `ahead`: unit way of the eye. `drawn`: how much of the light of one is shown, 0 to 1. Call it after they have moved. */
  follow(lamps: readonly (Lamp | null)[], grid: Pick<Occupancy, "march">, eye: Vec3, ahead: Vec3, dt: number, cut = false, drawn: (l: Lamp) => number = () => 1): void {
    if (cut) for (const k of this.keys) this.drop(k);
    if (cut || this.tick % EVERY === 0) this.choose(lamps, grid, eye, ahead, drawn);
    this.tick++;
    for (const k of this.keys) {
      const id = k.lamp ? lamps.findIndex((l) => same(l, k.lamp!)) : -1; if (id < 0) { this.drop(k); continue; }
      const l = k.lamp = lamps[id]!, was = k.light.value.w as number, now = cut ? k.goal : was + (k.goal - was) * -Math.expm1(-dt / EASE);
      if (k.goal === 0 && now < 0.01) { this.drop(k); continue; }
      k.place.value.set(l.x, l.y, l.z, reach2(l)); k.light.value.set(peak(l) * LAMP_CORE * drawn(l), "holder" in l ? -1 : l.foot, id, now);
    }
  }
  /** The same where no light is followed through the world: the one flame that shines there has been looked for already. */
  hold({ point, light }: HandLight): void {
    const { x, y, z } = light.value as THREE.Vector3, power = Math.max(x, y, z), [k] = this.keys;
    k.place.value.copy(point.value); k.light.value.set(power, -1, 0, power > 0 ? 1 : 0);
  }
  private drop(k: Key): void { k.lamp = null; k.goal = k.unseen = 0; k.light.value.set(0, 0, -1, 0); }

  /**
   * Lamps count by what they give to the eye or to the place it looks at, whichever is more, and only where they are in sight of it. An opening knows its own side alone and is left out.
   * A lamp in the next passage may light a floor that is in the picture though neither of the two sees it. One more look, each time to another side, finds it. It then stays as long as
   * no other needs its place, or the shade would come and go with every turn of the head.
   */
  private choose(lamps: readonly (Lamp | null)[], grid: Pick<Occupancy, "march">, eye: Vec3, ahead: Vec3, drawn: (l: Lamp) => number): void {
    const meets = (x: number, y: number, z: number): Vec3 => { const hit = grid.march(eye.x, eye.y, eye.z, x, y, z, SIGHT), far = hit ? Math.max(0, hit.t - 0.1) : SIGHT / 2; return { x: eye.x + x * far, y: eye.y + y * far, z: eye.z + z * far }; };
    const n = this.round++, turn = n * 2.399963, off = WIDE * Math.sqrt((n * 0.618034) % 1), flat = Math.hypot(ahead.x, ahead.z), rx = flat > 1e-3 ? -ahead.z / flat : 1, rz = flat > 1e-3 ? ahead.x / flat : 0, a = Math.cos(turn) * off, b = Math.sin(turn) * off, long = Math.hypot(1, off);
    const spot = meets(ahead.x, ahead.y, ahead.z), aside = meets((ahead.x + rx * a - rz * ahead.y * b) / long, (ahead.y + (rz * ahead.x - rx * ahead.z) * b) / long, (ahead.z + rz * a + rx * ahead.y * b) / long);
    const list: { lamp: Lamp; score: number; key?: Key }[] = [];
    for (const lamp of lamps) {
      if (!lamp || lamp.foot < 0) continue;
      const part = drawn(lamp), gives = (p: Vec3): number => { const g = glow(lamp, p) * part; return g >= FAINT && sees(grid, p, lamp) ? g : 0; };
      const key = this.keys.find((k) => same(k.lamp, lamp)), seen = Math.max(gives(eye), gives(spot)), beside = seen > 0 ? 0 : gives(aside);
      if (key) key.unseen = seen > 0 || beside > 0 ? 0 : key.unseen + 1;
      // No flood fill tells where a carried flame does not reach, so that one goes at once.
      const kept = seen > 0 || beside > 0 || !key || "holder" in lamp || key.unseen > KEPT ? 0 : Math.max(glow(lamp, eye), glow(lamp, spot)) * part;
      const score = (seen > 0 ? seen : Math.max(beside, kept) * 1e-3) * (key ? HELD : 1); if (score > 0) list.push({ lamp, score, key });
    }
    list.sort((p, q) => q.score - p.score); list.length = Math.min(list.length, this.keys.length);
    for (const k of this.keys) k.goal = list.some((e) => e.key === k) ? 1 : 0;
    // Nobody is pushed out at once. A new one waits until a place is free.
    for (const e of list) if (!e.key) { const free = this.keys.find((k) => !k.lamp); if (free) { free.lamp = e.lamp; free.goal = 1; } }
  }

  // ---- Shader -----------------------------------------------------------------------------------------------------

  /**
   * `side`: the way out of the face. `air`: its light in the flood fill, sky first and then that of lamps. `reach`: metres from the eye at which relief ends. `lead`: the leading light of the
   * place, if it has been looked for: the way to it, and what it brings to a surface that faces it.
   */
  aim(at: N, side: N, air: N, dist: N, reach: N, lead?: N): Aim {
    const { lightDir, lightColor } = this.sky, end = max(reach, ARM).toVar(), told = vec4(lightDir, -1).toVar(), ask = lead ? (this.askLed ??= this.choice(true)) : this.ask, more = lead ? [lead] : [];
    // Toward the end of it lamps count less and less. The sun takes over before, or a line would run where they stop.
    If(dist.lessThan(end), () => { told.assign(ask(at, side, vec3(air.x, max(air.y, max(air.z, air.w)), smoothstep(end, end.mul(0.8), dist)), lightDir, luminance(lightColor), ...this.keys.flatMap(({ place, light }) => [place, light]), ...more)); });
    const lamp = told.w.greaterThan(0.5).toVar();
    return { dir: told.xyz, lamp, id: floor(told.w).sub(1), sure: select(lamp, fract(told.w).div(0.48), told.w.negate()).toVar() };
  }
}

/** Takes `kept`, what the relief leaves of the light it was asked for, from that light and from no other. Returns what is left of the sun. */
export function giveRelief(aim: Aim, kept: N): N {
  const left = mix(float(1), kept, aim.sure).toVar();
  keyed.id.assign(select(aim.lamp, aim.id, float(-1))); keyed.relief.assign(select(aim.lamp, left, float(1)));
  return select(aim.lamp, float(1), left);
}

/**
 * What the rim of the hollow under a tool leaves of the light from `dir`. The floor of a piece that is gone is flat, so one line from there up to the side of the block
 * tells whether it comes out within the hollow. `deep`: how far below the side the floor lies there, as `drawCracks` tells it.
 */
export function hollowShade(nodes: FrameNodes, dir: N, own: N, wp: N, face: N, deep: N): N {
  const kept = float(1).toVar(), strike = strikeAt(nodes), bite = strike.at, grain = strike.grain;
  If(abs(own.sub(nodes.dig.xyz)).dot(vec3(1)).lessThan(0.5).and(bite.w.greaterThan(0.001)).and(bite.xyz.dot(face).greaterThan(0.49)), () => {
    const level = (v: N): N => v.sub(face.mul(v.dot(face))), across = grain.xyz.add(1).mul(0.5), wide = sqrt(bite.w).mul(HOLLOW - 0.05).add(0.05).mul(grain.w.mul(0.2).add(1)).toVar();
    const from = level(wp.sub(own).sub(0.5).sub(bite.xyz)).toVar();
    const out = from.add(level(dir).div(max(dir.dot(face), 0.12)).mul(deep)).mul(across).length(), within = smoothstep(wide.mul(1.2), wide, from.mul(across).length());
    kept.assign(smoothstep(wide.mul(0.85), wide.mul(1.1), out).mul(within).mul(smoothstep(0.004, 0.02, deep)).mul(0.85).oneMinus());
  });
  return kept;
}
