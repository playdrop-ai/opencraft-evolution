/**
 * Light that bounces, as the rest of the style sees it: a grid of cells, one block apart, that follows the camera and tells how much light arrives
 * at a place from each side. Which places are worth a look is in faces.ts, how a ray walks in tracer.ts, how the light is found in relight.ts.
 */
import * as THREE from "three/webgpu";
import type { RenderContext } from "../../types";
import { HEIGHT, type Vec3 } from "../../../contract";
import { BLOCK } from "../../../content/blocks";
import { Faces, FACE_JOBS, GX, GY, GZ, ROOM_JOBS, SLACK } from "./faces";
import type { Bounce } from "./light";
import type { Sky } from "./sky";
import { CarriedLamps } from "./carried-lamps";
import { RoomLight } from "./room-light";
import { ROUND, airLots, ball, opening, surfaceLots, widthAt } from "./even";
import { LivingFlames } from "./flicker";
import { LEAN, leading, squarely } from "./lead";
import { lampAir } from "./mist";
import { LAMP_SIGHT, Occupancy, SPAN, rankOf, type Lamp } from "./occupancy";
import { LAMPS, LAMP_CORE, ROW, Relight, pastFoot, shortOf } from "./relight";
import { Tracer, aimed, axisOf } from "./tracer";
import {
  If, Loop, abs, clamp, dot, float, floor, fract, int, ivec3, length, max, min, mix, normalize, select, smoothstep, sqrt, step, texture3D, uniform, uniformArray, vec2, vec3, vec4, type N,
} from "./tsl";

export { LAMP_CORE };
/**
 * Looks a frame can take, at faces and at open cells: all there is room for while the light of a place is still being found, and once it only has to be kept so many
 * that what is close comes round in every other frame. Where one lamp stands for all of them, on medium settings, half of that has to do.
 */
export const EFFORT = { first: [FACE_JOBS, ROOM_JOBS], kept: [3584, 768] } as const;
export const effortFor = (shown: boolean, high: boolean): readonly [number, number] => { const [f, r] = shown ? EFFORT.kept : EFFORT.first; return high ? [f, r] : [f / 2, r / 2]; };
/** Frames after which light is shown even if some of it is still missing. */
const PATIENCE = 45;
/** How thin turf is, as `ground/shade.ts` has it: the most that still lies flat on the ground. */
const TURF = 0.22;

export class BounceVolume implements Bounce {
  readonly occupancy = new Occupancy();
  /** 0 until the ground is known and everything around the eye was lit, then 1. */
  readonly share = uniform(0);
  private readonly list = new Faces(this.occupancy);
  private readonly tracer: Tracer;

  /** Whether a cell inside the lighting grid holds water. Shore shading and wind shelter use the same map. */
  waterAt(cell: N): N { return this.tracer.at(cell).x.equal(BLOCK.water); }

  private readonly relight: Relight;
  /** The picture of the light as all pixels read it. On low settings nobody needs what was followed, and its place in the shaders is `lent` to the picture of `room`. */
  private readonly picture: N;
  /** Daylight under roofs while no light is followed: see `stand`. */
  readonly room: RoomLight;
  private lent = false;
  /** While its place is lent: how far followed light would have come in by now. */
  private found = 0;
  private readonly eye = uniform(new THREE.Vector3());
  /** Metres from the eye at which the first lamps are missing, and the nearest one that found no place. */
  private readonly crowd = uniform(1e6); private left: Lamp | null = null;
  /** Lamps by the place they have in the shader. One keeps its place as long as it is among the nearest, so that nothing is mistaken for a change. */
  private readonly burning: (Lamp | null)[] = new Array<Lamp | null>(LAMPS).fill(null);
  /** The same for the one shadow map of figures, which goes to the strongest lamp near one and knows no sides: an opening counts for nothing there, or an oven would take the map from a torch
   * for somebody who stands behind it. */
  get sources(): readonly (Lamp | null)[] { return this.burning.map((l) => (l && l.foot < 0 ? { ...l, r: 0 } : l)); }
  private readonly lampFrom = new THREE.Vector3(1e9, 0, 0);
  /** The colours of the lamps as pixels see them, with the breath of each flame. Walls that hand light on know only the even ones in relight.ts. */
  readonly living = new LivingFlames();
  private readonly alive = Array.from({ length: LAMPS }, () => new THREE.Vector4()); private readonly flames: N = uniformArray(this.alive, "vec4");
  /** The carried flame that lights what flies about: its place with the square of its reach, and its light at one metre. */
  private readonly torch = uniform(new THREE.Vector4(0, 0, 0, 1)); private readonly torchHue = uniform(new THREE.Vector3());
  private lampSeen = -1;
  private carriedSeen = -1;
  private frame = 0; private waited = 0;
  /** Moves the even numbers of all lamp rays on from picture to picture, for steadying to average. Where pictures are not averaged it stands still, or every soft edge would boil. */
  private readonly turn = uniform(0); private readonly averaged: boolean;
  /** Light from above in the last frame. */
  private level = 0;
  private active = true;

  /** `carried`: the flames in hands. The style shares its list with `HandLight`, which shines for them wherever `share` does not (`carryFlames`). */
  constructor(private readonly ctx: RenderContext, private readonly sky: Sky, mean: Float32Array, readonly lampsApart: boolean, readonly carried = new CarriedLamps()) {
    this.tracer = new Tracer(this.occupancy, mean);
    this.relight = new Relight(ctx, this.list, this.tracer, sky, lampsApart);
    this.picture = texture3D(this.relight.light); this.room = new RoomLight(sky, mean, true, this.picture);
    // As `Post` decides it, once and for all. (A volume can also be asked without any picture, and then nobody has told its quality.)
    this.averaged = ctx.quality?.post !== false;
  }

  // ---- Shader: reading --------------------------------------------------------------------------------------------

  /** Light arriving on a surface that looks `dir`, from the cells around a point, and whether any of them knows. */
  private read(p: N, dir: N): N {
    const x = p.x.div(GX), z = p.z.div(GZ), y = fract(p.y.div(GY)).mul(GY).toVar(), way = dir.mul(dir).toVar(), sum = vec4(0).toVar();
    const one = (look: N, w: N): void => {
      // Cells in rock weigh nothing, and cells of open air little: each side is brought to full strength on its own before the three are mixed.
      const v: N = this.picture.sample(vec3(x, float(look).mul(ROW).add(1).add(y).div(ROW * 6), z)).level(0).toVar(), k = w.mul(smoothstep(0.002, 0.02, v.w));
      sum.addAssign(vec4(v.xyz.div(max(v.w, 1e-3)).mul(k), k));
    };
    one(select(dir.x.greaterThan(0), 0, 1), way.x); one(select(dir.y.greaterThan(0), 2, 3), way.y); one(select(dir.z.greaterThan(0), 4, 5), way.z);
    return vec4(sum.xyz.div(max(sum.w, 1e-3)), sum.w);
  }
  /** Fades out where the grid may end, and the flood-fill light takes over. It counts from the eye itself, for the grid moves in steps, and light would jump with it. */
  private inside(p: N): N {
    const d = abs(p.sub(this.eye)).toVar(), wide = GX / 2 - SLACK.x - 1, high = GY / 2 - SLACK.y - 0.6;
    return min(smoothstep(wide, wide - 6, max(d.x, d.z)), smoothstep(high, high - 3.4, d.y)).mul(step(p.y, HEIGHT - 0.5)).mul(this.share);
  }
  private known(v: N, p: N): N { return vec4(v.xyz, this.inside(p).mul(smoothstep(0.02, 0.2, v.w))); }

  /**
   * Where the grid is asked for a surface: in the middle of the open cell before it. The filter mixes that cell with those beside it, and now and then one of them is on
   * the other side of a wall: behind the line where two blocks touch by an edge alone, in a row of slabs that make a roof, or past the leaf of a door. The point keeps away
   * from those, or daylight would shine into a sealed room.
   */
  spot(world: N, face: N): N {
    // The cell it belongs to is the one before the face. What stands far inside of its cell, a lantern or a post, belongs to that cell: the one before it can be past the leaf of a door.
    // Worn edges and bent land lie inside of a full block, and water lies under open air: both ask from further out.
    const { tracer } = this, out = world.add(face.mul(0.4)).toVar(), close = world.add(face.mul(0.01)).toVar(), full = tracer.fills(tracer.at(ivec3(floor(close))).toVar()).whole;
    return this.held(world.add(face.mul(0.5)), mix(out, close, full.oneMinus().mul(tracer.stops(tracer.at(ivec3(floor(out))).toVar()))));
  }
  /**
   * The same for what is no face of a block but stands among them: people, animals, things, pebbles. It asks where it is, whichever way its skin looks, or its round
   * side would jump from cell to cell. A little higher than that, for feet are on the ground and not in it, but not in the roof when a head is close under it.
   */
  amid(world: N): N {
    const { tracer } = this, up = world.add(vec3(0, 0.02, 0)).toVar(), { whole, leaf } = tracer.fills(tracer.at(ivec3(floor(up))).toVar());
    return this.held(world.add(vec3(0, 0.1, 0)), mix(up, world, max(whole, step(leaf.y, -0.5))));
  }
  /**
   * `point`, kept from what lies past a wall. `inside`: a place in the cell it belongs to. The filter mixes the eight cells around the point, and this walks through them from the own
   * one: whatever holds light there but cannot be reached is on the other side of something, and from that the point keeps away, as far as it takes. From all others it never does, or
   * there would be hard lines in the light where one cell is held and the next is not.
   */
  private held(point: N, inside: N): N {
    const { tracer } = this, home = floor(inside).toVar(), middle = home.add(0.5).toVar(), off = vec3(point).sub(middle).toVar(), to = step(vec3(0), off).mul(2).sub(1).toVar();
    // The eight by number, with a bit for a step along each way: the two level ones, then up or down. A leaf counts as positive where it shuts the side toward the others.
    const WAYS = [0, 1, 2], EIGHT = [0, 1, 2, 3, 4, 5, 6, 7], along = (v: N, way: number): N => [v.x, v.z, v.y][way], when = (yes: N): N => select(yes, float(1), float(0));
    const cells = EIGHT.map((c) => { const f = tracer.fills(tracer.at(ivec3(home.add(vec3(c & 1 ? to.x : 0, c & 4 ? to.y : 0, c & 2 ? to.z : 0)))).toVar()); return { whole: f.whole.toVar(), part: f.part.toVar(), leaf: f.leaf.mul(to).toVar() }; });
    // Whether there is a way from a cell to the next one: not through a block, a leaf or the filled half of a slab, not into stairs or a chest, and not from the free lower half of one to the
    // free upper half of the other.
    const pass = EIGHT.map((c) => WAYS.map((way) => {
      if (c & (1 << way)) return float(0); const a = cells[c], b = cells[c | (1 << way)];
      return a.whole.oneMinus().mul(b.whole.oneMinus()).mul(b.part.oneMinus()).mul(when(along(a.leaf, way).lessThan(0.5).and(along(b.leaf, way).greaterThan(-0.5)))).mul(way === 2 ? 1 : when(a.leaf.y.mul(b.leaf.y).greaterThan(-0.5))).toVar();
    }));
    const reached: N[] = [float(1)]; for (const c of [1, 2, 4, 3, 5, 6, 7]) reached[c] = WAYS.filter((way) => c & (1 << way)).reduce((most: N, way) => max(most, reached[c ^ (1 << way)].mul(pass[c ^ (1 << way)][way])), float(0)).toVar();
    // Some are only reached around another one. That counts the more the closer the point is to the other side: past the middle the eight are others, and nothing may jump there.
    const near = WAYS.map((way) => { const t = abs(along(off, way)).mul(2).min(1); return t.mul(t).toVar(); });
    for (const c of [3, 5, 6, 1, 2, 4]) for (const way of WAYS) if (!(c & (1 << way))) reached[c].assign(max(reached[c], reached[c | (1 << way)].mul(pass[c][way]).mul(near[way])));
    const lost = (c: number): N => cells[c].whole.oneMinus().mul(reached[c].oneMinus()), go = WAYS.map((way) => abs(along(off, way)).min(1).mul(lost(1 << way).oneMinus()).toVar());
    // The cell across an edge is out of the mix as soon as the point moves along one of the two ways only. If just one of them leads to a block it gives up that one, for a block weighs nothing
    // in the filter anyway. Else it goes back along both alike.
    for (const [i, k] of [[0, 1], [0, 2], [1, 2]]) {
      const gone = lost((1 << i) | (1 << k)).toVar(), a = cells[1 << i].whole, b = cells[1 << k].whole, less = min(go[i], go[k]).toVar(), one = abs(a.sub(b)).toVar();
      go[i].subAssign(gone.mul(mix(less, go[i].mul(a), one))); go[k].subAssign(gone.mul(mix(less, go[k].mul(b), one)));
    }
    const less = min(go[0], min(go[1], go[2])).mul(lost(7)).toVar(); for (const g of go) g.subAssign(less);
    // Leaves that stick out into their neighbour, or a face that leans: from inside of a block nothing can be said about the cells around it.
    return mix(middle.add(vec3(go[0], go[2], go[1]).mul(to)), vec3(point), cells[0].whole);
  }
  gather(spot: N, normal: N, face: N): N { return this.known(this.read(spot, normalize(normal.add(face.mul(LEAN)))).toVar(), spot); }
  /** The leading part of the soft light on one side of a block (`lead.ts`): the way to where it comes from, and what it brings to a surface that faces it. `look`: the side, as faces are numbered. */
  lead(spot: N, look: N): { dir: N; light: N } {
    // Right of a side lies x, or y where it looks along x. Ahead lies z, or y where it looks along z. So a way in its frame only has to change places, and nothing is turned.
    const on = axisOf(int(look).shiftRight(int(1)).toVar()).toVar(), out = float(int(look).bitAnd(int(1))).mul(-2).add(1);
    // Of the picture only this one side is asked for. It says what `read` says to whoever looks straight out.
    const { x, y, z, w } = leading(this.relight.mean(spot, look, on)).toVar(), v: N = this.picture.sample(vec3(spot.x.div(GX), float(look).mul(ROW).add(1).add(fract(spot.y.div(GY)).mul(GY)).div(ROW * 6), spot.z.div(GZ))).level(0).toVar();
    return { dir: mix(vec3(x, mix(y, x, on.x), y), vec3(z.mul(out)), on), light: squarely(v.xyz.div(max(v.w, 1e-3)), w, z) };
  }
  shine(spot: N, dir: N): N { const v = this.known(this.read(spot, dir).toVar(), spot).toVar(); return vec4(v.xyz.div(Math.PI), v.w); }
  /** How much of the light of lamps is missing at a place because there are more around than can be followed. */
  unlit(p: N): N { return smoothstep(this.crowd, this.crowd.add(7), length(p.sub(this.eye))); }

  /**
   * What a mirrored ray meets among the blocks: vec4(light it sends back, 1 when it met something). `sunlit` tells
   * whether the sun reaches a point. For water, where the picture itself does not show what is mirrored.
   */
  mirrored(from: N, dir: N, reach: N, chance: N, sunlit: (at: N) => N): N {
    const { tracer, sky } = this, hit = tracer.march(from, dir, reach, chance).toVar(), { normal, line } = tracer.met(hit, dir), at = from.add(dir.mul(hit.x)).toVar(), v = this.known(this.read(at.add(normal.mul(0.5)), normal).toVar(), at).toVar();
    // Beyond the grid it is a guess, as for the rays in relight.ts: light of the open sky, and none under rock, or a lake in a dark cave would mirror the day.
    const soft = mix(sky.up.mul(0.35).add(sky.ground.mul(0.03)).mul(tracer.underSky(at.add(normal.mul(0.51)))), v.xyz, v.w), sun = sky.lightColor.mul(max(dot(normal, sky.lightDir), 0)).mul(sunlit(at.add(normal.mul(0.06))));
    return vec4(tracer.albedo(line).mul(soft.add(sun)).div(Math.PI).add(tracer.own(line)), hit.w);
  }

  /** Light a surface keeps under the plant that grows on it: a soft dark spot where the stem meets the ground. */
  rooted(world: N, face: N): N {
    const keep = float(1).toVar(), cell = ivec3(floor(world.add(vec3(0, 0.5, 0)))).toVar(), local = cell.sub(ivec3(int(this.tracer.window.x), int(0), int(this.tracer.window.y)));
    If(face.y.greaterThan(0.9).and(local.greaterThanEqual(ivec3(0)).all()).and(local.lessThan(ivec3(SPAN)).all()), () => {
      keep.assign(select(this.tracer.isPlant(this.tracer.at(cell).x), smoothstep(0.5, 0.04, length(fract(world.xz).sub(0.5))).mul(0.62).oneMinus(), float(1)));
    });
    return mix(float(1), keep, this.share);
  }

  /**
   * How far water has crept into the shore, 0 dry to 1 soaked: it climbs a hand's width above the lake and two into the
   * land, further where the noise says so. `uneven` 0 to 1.
   *
   * Each column is asked for two cells, the one at the point and the one over it: water that goes on above has no edge there, or a wall in a lake would dry at the top of
   * every block, and the bed would be dry altogether. Below the surface pores are full but no film lies on top, so what stands in the water counts for half (`sunk`).
   */
  shore(world: N, uneven: N): N {
    const wet = float(0).toVar(), y = floor(world.y.sub(0.3)).toVar(), over = world.y.sub(y).toVar(), local = ivec3(floor(world)).sub(ivec3(int(this.tracer.window.x), int(0), int(this.tracer.window.y)));
    If(local.greaterThanEqual(ivec3(1)).all().and(local.lessThan(ivec3(SPAN - 1)).all()), () => {
      const near = float(9).toVar(), sunk = float(0).toVar(), home = floor(world.xz).toVar();
      Loop({ start: int(0), end: int(5), name: "bank" }, ({ bank }: { bank: N }) => {
        const one = (plus: number, minus: number): N => select(bank.equal(int(plus)), float(1), select(bank.equal(int(minus)), float(-1), float(0)));
        const column = home.add(vec2(one(1, 2), one(3, 4))).toVar(), water = (up: number): N => this.waterAt(ivec3(int(column.x), int(y).add(int(up)), int(column.y))).toVar(), low = water(0), high = water(1);
        If(low.or(high), () => {
          const gap = length(max(max(column.sub(world.xz), world.xz.sub(column.add(1))), 0)).toVar(), beneath = select(low, float(0), over.oneMinus().max(0)).toVar();
          near.assign(min(near, gap.add(select(high, beneath, over.sub(0.86).max(0)).mul(1.7))));
          sunk.assign(max(sunk, select(high, smoothstep(0.35, 0.12, beneath), smoothstep(0.05, 0.5, float(0.86).sub(over))).mul(smoothstep(0.4, 0.15, gap))));
        });
      });
      // The window of the blocks ends some way off, and a whole lake bed must not change its colour along that line.
      const kept = smoothstep(54, 40, length(world.xz.sub(this.eye.xz))).mul(0.5);
      wet.assign(smoothstep(0.62, 0.12, near.add(uneven.sub(0.5).mul(0.42).mul(sunk.oneMinus()))).mul(mix(float(1), kept, sunk)));
    });
    return wet.mul(this.share);
  }

  /** Light arriving at a point from all sides, for mist. */
  around(p: N): N { return this.known(this.read(p, vec3(0.45, 0.77, 0.45)).toVar(), p); }
  /** The same for a speck of dust: the light of its own cell and of no other. Past a roof of slabs or a door that is shut the next one lies in the day, and the speck would shine in a dark room. */
  mote(p: N): N { return this.around(floor(p).add(0.5)); }

  /**
   * A mirror must see the real positions of the lamps. Averaging their directions
   * before evaluating the specular lobe draws a fictitious flame between them.
   * Weight by the light reflected toward this eye, then trace one shadow ray.
   * Each selection remaps the random number to the chosen interval. For lamps
   * of one colour with clear paths the answer is exact even with just one ray.
   */
  glints(world: N, face: N, noise: N, response: (dir: N, distance2: N) => N): N {
    const { places, lampCount } = this.relight, colors = this.flames, at = world.add(face.mul(0.03)).toVar();
    const tip = vec3(0).toVar(), hue = vec3(0).toVar(), short = float(0.5).toVar(), total = float(0).toVar(), chance = fract(noise.add(0.37)).toVar();
    Loop({ start: int(0), end: int(lampCount), name: "gleam" }, ({ gleam }: { gleam: N }) => {
      const place = places.element(gleam).toVar(), to = place.xyz.sub(at).toVar(), d2 = dot(to, to).toVar();
      If(d2.lessThan(place.w).and(dot(face, to).greaterThan(0.01)), () => {
        const dir = to.div(max(sqrt(d2), 0.01)).toVar(), color = colors.element(gleam).toVar();
        const falloff = d2.div(place.w).oneMinus().div(d2.add(1)).mul(pastFoot(to, color.w));
        const peak = max(color.r, max(color.g, color.b)).toVar(), w = peak.mul(falloff).mul(response(dir, d2)).toVar();
        If(w.greaterThan(1e-7), () => {
          const before = total.toVar();
          total.addAssign(w);
          const sample = chance.mul(total).toVar();
          If(sample.lessThan(w), () => {
            tip.assign(to); hue.assign(color.xyz.div(peak)); short.assign(shortOf(color.w, 0.5)); chance.assign(sample.div(w));
          }).Else(() => { chance.assign(sample.sub(w).div(max(before, 1e-7))); });
        });
      });
    });
    If(total.greaterThan(1e-6), () => {
      const far = max(length(tip), 0.01).toVar(), reach = far.sub(short).max(0).toVar();
      const hit = this.tracer.seek(at, tip.div(far), reach, noise, vec4(tip, aimed(far, short.sub(0.1))).toVar()).toVar();
      hue.mulAssign(hit.w.oneMinus());
    });
    return hue.mul(total.mul(LAMP_CORE));
  }

  /**
   * Lamp light on a surface. A shadow ray for every lamp would cost far too much, so two are traced: one to the
   * strongest lamp, and one to another picked by chance in proportion to its light, whose shadow stands for all the rest.
   * `lift` is the vector back to the uncut face. Starting inside a worn block would shadow the entire dent.
   * `lots`: two even numbers for the spot of the flame, and one for all that is left to choose. A pixel has its own (even.ts), and `noise` is for work that has no pixels.
   */
  lamps(world: N, face: N, thin: N, noise: N, lift: N, each: (dir: N, light: N, id: N) => void, lots: N = surfaceLots(this.turn, noise)): void {
    // Start the shadow ray clear of the surface. Keep the light at the surface itself. Three centimetres of bias
    // in the lighting angle would take a tenth of a furnace's light off the floor in front of it.
    const bias = face.mul(0.03).add(lift).toVar();
    const { places, lampCount } = this.relight, colors = this.flames, best = int(-1).toVar(), bestW = float(0).toVar(), other = int(-1).toVar(), rest = float(0).toVar(), sum = vec3(0).toVar(), toward = vec3(0).toVar();
    const lot = vec3(lots).toVar(), chance = min(lot.z, 0.9999).toVar();
    // Only keeps light from behind the face away. The angle itself is the matter of the material, and asked for twice it takes half of a torch's light off the floor.
    const wrap = clamp(thin.mul(2), 0, 1).toVar(), facing = (dir: N): N => smoothstep(-0.02, 0.1, dot(face, dir)).max(wrap);
    // A flame has a size, so its light stops growing within a metre of it (the 1 below), and all sides of a stick or a case look away from the flame in them. Only the bowl of a brazier lies
    // open right under its own fire and would burn to white. It is told by the slope of its foot and by where it is, inside the cell of the lamp: what stands beside any other lamp gets all of
    // its light, however close it is.
    const bowl = (from: N, shape: N): N => step(1, shape).mul(step(shape, 2)).mul(smoothstep(0.5, 0.42, length(from.xz))).mul(smoothstep(0.25, 0.14, from.y)).mul(smoothstep(-0.06, 0.02, from.y));
    const strength = (place: N, far2: N, shape: N): N => far2.div(place.w).oneMinus().clamp(0, 1).div(far2.add(1)).mul(bowl(place.xyz.sub(world).toVar(), shape).oneMinus());
    Loop({ start: int(0), end: int(lampCount), name: "lamp" }, ({ lamp }: { lamp: N }) => {
      const place = places.element(lamp).toVar(), to = place.xyz.sub(world).toVar(), far2 = dot(to, to).toVar(), dir = to.div(far2.sqrt().max(0.05)).toVar();
      const color = colors.element(lamp).toVar(), scale = strength(place, far2, color.w).mul(facing(dir)).mul(pastFoot(to, color.w)).toVar();
      const w = max(color.r, max(color.g, color.b)).mul(scale).toVar(), id = int(lamp).toVar();
      If(w.greaterThan(0.0002), () => {
        sum.addAssign(color.xyz.mul(scale)); toward.addAssign(dir.mul(w));
        If(w.greaterThan(bestW), () => { const i = best.toVar(), v = bestW.toVar(); best.assign(id); bestW.assign(w); id.assign(i); w.assign(v); });
        // What a choice leaves of the number is as even as before, and chooses again. So each of them comes up in just the share of the pictures that its light has in the light of all.
        If(w.greaterThan(0), () => {
          const before = rest.toVar(); rest.addAssign(w); const mark = chance.mul(rest).toVar(), own = mark.lessThan(w).toVar();
          other.assign(select(own, id, other)); chance.assign(select(own, mark.div(w), mark.sub(w).div(max(before, 1e-7))));
        });
      });
    });
    // Two beams can represent an entire room of lanterns. Ease their combined highlights toward
    // the brightness of a sunlit wall so adjacent light sources still leave grain in pale wood.
    const amount = bestW.add(rest).toVar();
    const power = float(LAMP_CORE).div(max(amount.sub(0.43), 0).mul(0.98).add(1)).toVar();
    // The others are not worth a ray where the strongest outshines them, by what reaches the face: a torch lights its own wall at a flat angle, and one across the room lights it
    // squarely. They come in little by little, or a line would run over the wall where they begin.
    const towardBest = places.element(max(best, 0)).xyz.sub(world).toVar();
    const straight = towardBest.div(length(towardBest).max(0.05)).toVar(), others = toward.sub(straight.mul(bestW)).toVar();
    const second = smoothstep(0.02, 0.06, mix(dot(face, others), rest, wrap).div(max(mix(dot(face, straight), 1, wrap).mul(bestW), 1e-6))).toVar();
    Loop({ start: int(0), end: int(2), name: "beam" }, ({ beam }: { beam: N }) => {
      const first = int(beam).equal(int(0)), id = select(first, best, other).toVar();
      // The others count in full, so that their light has no grain.
      If(id.greaterThanEqual(int(0)).and(first.or(second.greaterThan(0))), () => {
        const place = places.element(id).toVar(), color = colors.element(id).toVar(), mid = place.xyz.sub(world).toVar(), far2 = dot(mid, mid).toVar(), off = far2.sqrt().toVar();
        // A small ball, not a point: aim at a different spot of it each time, which softens the shadow. An opening is flat, and no spot of it lies inside of its block.
        const hole = color.w.lessThan(0).toVar(), spot = select(hole, opening(color.w, lot.xy), ball(mid.div(off.max(0.05)).toVar(), lot.xy));
        const to = mid.add(spot.mul(widthAt(off))).toVar(), far = length(to).max(0.05).toVar(), dir = to.div(far).toVar();
        const light = sum.toVar(), from = toward.toVar();
        If(first, () => {
          light.assign(color.xyz.mul(strength(place, far2, color.w)).mul(facing(dir)).mul(pastFoot(mid, color.w))); from.assign(dir);
          sum.assign(max(sum.sub(light), 0)); toward.subAssign(dir.mul(bestW));
        }).Else(() => {
          // Lamps on opposite sides of a floor pull their mean straight up, as if one hung over it. The mean is that much shorter, and with its length the light is the sum of what
          // each of them gives at its own angle. A leaf takes light from all sides, but turf, which is a little thin, lies flat and is lit like the path beside it.
          light.mulAssign(mix(min(length(from).div(max(rest, 1e-6)), 1), 1, clamp(thin.sub(TURF).mul(2.6), 0, 1)).mul(second));
        });
        light.mulAssign(power);
        // No whole block fits between a bare flame and what is so close to it, but the leaf of a door does, or a post. An opening can be shut: see `shortOf`.
        If(far.greaterThan(0.06), () => {
          const ray = to.sub(bias).toVar(), reach = length(ray).max(0.05).toVar(), whole = select(hole.or(far.greaterThan(0.75)), reach.sub(shortOf(color.w, 0.5)).max(0), float(0)).toVar();
          // (Leaves on the way let some rays pass, by the same number: whole for the first lamp, and what the choice has left of it for the other.)
          light.mulAssign(this.tracer.seek(world.add(bias).toVar(), ray.div(reach), whole, select(first, lot.z, chance), vec4(mid.sub(bias), aimed(reach, color.w)).toVar()).w.oneMinus());
        });
        each(from.div(length(from).max(1e-4)), light, id);
      });
    });
  }

  /**
   * Light of the nearest carried flame on a chip or a speck of dust. The flood fill has all placed lamps for them, but knows of none that is carried. Whatever tumbles through the air
   * catches a quarter of the light from one side, whichever way it is turned. There is no ray: `lightAir` has made sure that the flame is in sight.
   */
  airborne(world: N, normal: N): N {
    const to = this.torch.xyz.sub(world).toVar(), far2 = dot(to, to).toVar();
    return this.torchHue.mul(far2.div(this.torch.w).oneMinus().clamp(0, 1)).div(far2.add(1)).mul(max(dot(normal, to.div(far2.sqrt().max(0.05))), 0.25));
  }

  /** Lamp light met along a line of sight: the glow around a lantern, and what of it falls through a door. See mist.ts. */
  halo(eye: N, dir: N, end: N, noise: N = float(0.5), lots: N = airLots(this.turn, noise)): N { const { places, lampCount } = this.relight; return lampAir({ places, colors: this.flames, lampCount }, this.tracer, eye, dir, end, lots).mul(this.share); }

  // ---- Each frame -------------------------------------------------------------------------------------------------

  /** Off: no tracing and no lamp rays; the flood-fill light takes over, with `room` for daylight under roofs, and `HandLight` for the flames in hands, which no flood fill knows. */
  set enabled(on: boolean) { if (on === this.active) return; this.active = on; this.occupancy.forget(); this.dark(); }
  /**
   * Who knows of daylight under roofs in this frame when no light is followed, or null. To the flood fill a roof of slabs is none, and a room with one window lies in the open: without this such a room
   * would be as bright as the land around it, from the frame on in which quality is lowered. It stands in from that very frame, and when quality returns until followed light has been found again.
   * Comes after the sky of a frame and before anybody asks how much of it is seen. With light followed it is one question, and there is nothing to keep up.
   */
  stand(eye: Vec3, dt: number, cut: boolean): RoomLight | null {
    if (this.active && !this.lent) return null; const first = !this.lent;
    if (first) { this.lent = true; this.picture.value = this.room.open(); }
    this.room.update(this.ctx.world, eye, dt, cut, first); return this.room;
  }
  /**
   * Followed light comes in, little by little, or a wall would change at a stroke. Where the place of its picture is still lent the two cannot be mixed: then it has the same time to settle, unseen, and
   * takes over whole.
   */
  private rise(eye: THREE.Vector3, by: number): void {
    if (!this.lent) { this.share.value = Math.min(1, (this.share.value as number) + by); return; } this.found = Math.min(1, this.found + by); if (this.found < 1) return;
    this.lent = false; this.found = 0; this.room.forget(); this.picture.value = this.relight.light; this.share.value = 1; this.lightAir(eye);
  }
  /** Light and lamps are found anew from here. */
  private dark(): void { this.waited = this.found = 0; this.share.value = 0; this.relight.lampCount.value = 0; this.torchHue.value.setScalar(0); this.lampSeen = -1; this.burning.fill(null); this.list.forget(); }

  update(eye: THREE.Vector3, dt: number): void {
    const { world } = this.ctx, o = this.occupancy;
    if (!world || !this.active) return;
    if (this.averaged) this.turn.value = ((this.turn.value as number) + 1) % ROUND;
    // After fast travel or a change of world all the light is that of another place, and after a leap in time that of another hour: whoever comes back to this style by
    // night would see the ground in the light of noon until the last wall has heard of it. All else, a lamp or a hole in the roof, the faces notice by themselves.
    const level = this.daylight(), leapt = this.level > 0 && Math.max(level / this.level, this.level / level) > 1.5; this.level = level;
    if (o.enter(world) || leapt || this.list.lost(eye.x, eye.y, eye.z)) this.dark();
    o.follow(world, eye.x, eye.z, !o.settled ? 9 : (this.share.value as number) < 1 ? 4 : 1);
    if (!o.settled) return;
    o.findEdits(world, eye.x, eye.y, eye.z, this.frame++, () => undefined);
    this.tracer.upload(); this.list.follow(eye.x, eye.y, eye.z); this.eye.value.copy(eye); this.findLamps(eye); this.dimLamps(eye); this.lightAir(eye);
    const shown = (this.share.value as number) > 0 || this.found > 0;
    this.list.plan(eye.x, eye.y, eye.z, ...effortFor(shown, this.lampsApart)); this.relight.run();
    if (shown || this.list.close || ++this.waited > PATIENCE) this.rise(eye, Math.max(dt, 0.016) * 2.5);
  }
  /** How much light comes from above at this hour, sun or moon and the sky together. */
  private daylight(): number { const c = (this.sky.lightColor as unknown as { value: THREE.Vector3 }).value, u = (this.sky.up as unknown as { value: THREE.Vector3 }).value; return c.x + c.y + c.z + (u.x + u.y + u.z) * 4 + 0.02; }
  private findLamps(eye: THREE.Vector3): void {
    const { occupancy: o, relight, burning } = this;
    // Where not all of them can be followed their order counts at every step.
    const moving = this.carried.current;
    // A guest can walk into the pool of visible lamps while the eye stands
    // still. Refresh that ranking less often than the positions used to draw.
    const walked = moving.length > 0 && this.frame % 8 === 0;
    if (!walked && o.lampVersion === this.lampSeen && this.carried.version === this.carriedSeen && this.lampFrom.distanceToSquared(eye) <= (this.left ? 0 : 0.25)) return;
    this.lampSeen = o.lampVersion; this.carriedSeen = this.carried.version; this.lampFrom.copy(eye);
    const same = (a: Lamp | null, b: Lamp): boolean => a === b || (a !== null && !("holder" in a) && !("holder" in b) && a.x === b.x && a.y === b.y && a.z === b.z && a.r === b.r && a.b === b.b), list = o.nearestLamps(eye.x, eye.y, eye.z, LAMPS + 1), before = [...burning];
    if (moving.length) {
      for (const l of moving) if (Math.hypot(l.x - eye.x, l.y - eye.y, l.z - eye.z) < LAMP_SIGHT) list.push(l);
      list.sort((a, b) => rankOf(a, eye.x, eye.y, eye.z) - rankOf(b, eye.x, eye.y, eye.z));
    }
    this.left = list[LAMPS] ?? null; list.length = Math.min(list.length, LAMPS);
    for (let i = 0; i < LAMPS; i++) if (!list.some((l) => same(burning[i], l))) burning[i] = null;
    for (const l of list) if (!burning.some((b) => same(b, l))) burning[burning.indexOf(null)] = l;
    // Gaps are closed from the end, so that no ray is spent on a place that is empty.
    let count = LAMPS; for (;;) { while (count > 0 && !burning[count - 1]) count--; const gap = burning.indexOf(null); if (gap < 0 || gap >= count) break; burning[gap] = burning[count - 1]; burning[count - 1] = null; }
    relight.lampCount.value = count;
    // The faces are told of a lamp that is there or gone all at once, not of one that has faded out already.
    const seen = (l: Lamp | null, others: (Lamp | null)[]): boolean => l !== null && !others.includes(l) && this.strength(l, eye) > 0.02;
    if (before.some((l) => seen(l, burning)) || burning.some((l) => seen(l, before))) relight.lampList.value = ((relight.lampList.value as number) + 1) % 256;
    for (let i = 0; i < count; i++) { // As far as the lamp's level carries in the game, not a step further.
      const l = burning[i]!; relight.lampPlaces[i].set(l.x, l.y, l.z, this.reach2(l));
    }
  }
  private reach2(l: Lamp): number { return (1 + 15 * Math.max(l.r, l.g, l.b) ** (1 / 2.2)) ** 2; }
  /** Finds the carried flame for `airborne`: the first in line that the eye can see, or dust in this room would shine with the torch of a guest in the next one. */
  private lightAir({ x, y, z }: THREE.Vector3): void {
    let best: Lamp | null = null, rank = LAMP_SIGHT;
    // No whole block is asked for on the last half metre, as for any bare flame. A door is, wherever its leaf stands: a hand can hold the flame into its cell, before the leaf or behind it.
    for (const l of this.carried.current) { const r = rankOf(l, x, y, z), far = Math.hypot(l.x - x, l.y - y, l.z - z); if (r < rank && !this.occupancy.march(x, y, z, l.x - x, l.y - y, l.z - z, Math.max(0, 1 - 0.5 / Math.max(far, 0.5)), 1)) { best = l; rank = r; } }
    if (best) { this.torch.value.set(best.x, best.y, best.z, this.reach2(best)); this.torchHue.value.set(best.r, best.g, best.b).multiplyScalar(LAMP_CORE * (this.share.value as number)); }
    else this.torchHue.value.setScalar(0);
  }
  /** The last lamps on the list burn low, so that none goes on or out at once as the player walks: those that are nearly too far away, and where there are more than can be followed also the last in line. See `unlit`. */
  strength(l: Lamp, { x, y, z }: THREE.Vector3): number {
    const ease = (t: number): number => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k); };
    return ease((LAMP_SIGHT - Math.hypot(l.x - x, l.y - y, l.z - z)) / 8) * (this.left ? ease((rankOf(this.left, x, y, z) - rankOf(l, x, y, z)) / 6) : 1);
  }
  private dimLamps(eye: THREE.Vector3): void {
    this.crowd.value = this.left ? rankOf(this.left, eye.x, eye.y, eye.z) + 4 : 1e6;
    for (let i = 0; i < (this.relight.lampCount.value as number); i++) {
      const l = this.burning[i]!, k = this.strength(l, eye);
      if ("holder" in l) this.relight.lampPlaces[i].set(l.x, l.y, l.z, this.relight.lampPlaces[i].w);
      this.relight.lampColors[i].set(l.r * k, l.g * k, l.b * k, l.foot);
      const now = k * this.living.gain(l); this.alive[i].set(l.r * now, l.g * now, l.b * now, l.foot);
    }
  }
  /** A square of ground was rebuilt: look there first for blocks that changed. */
  rebuilt(x: number, z: number, size: number): void { if (this.active) this.occupancy.rebuilt(x, z, size); }

  /** Builds the compute pipelines before play. */
  async warm(): Promise<void> { await this.relight.warm(); }
  /** Faces whose light is kept, for the numbers on screen. */
  get faces(): number { return this.list.used; }
  get bytes(): number { return this.tracer.bytes + this.relight.bytes; }
  dispose(): void { this.relight.dispose(); this.room.dispose(); }
}
