/**
 * How the light is found, in a few small programs for the graphics card.
 *
 * A face between a block and open air sends out rays to all sides, sixteen each time its turn comes, and remembers what each of them ended on: which face of
 * which block, or which part of the sky. Then it adds up the light that all of those send back right now. So a lamp that goes out or a sun that is shut off
 * is gone with the next look, nothing flickers where nothing changes, and only a wall that comes or goes takes a round of looks to be noticed by every ray.
 *
 * What a face sends back is the light that arrives there, with its share of the sun, in its own colour. Light goes from wall to wall like that, one more wall
 * with each turn. Open cells do the same more simply, for bodies, leaves and mist.
 */
import * as THREE from "three/webgpu";
import type { RenderContext } from "../../types";
import { CELLS, EIGHT_CELLS, FACES, FACE_JOBS, FORGET, GX, GY, GZ, LATE, ROOM_JOBS, type Faces } from "./faces";
import { EVEN, keepMean, meanOf, readMean } from "./lead";
import type { Sky } from "./sky";
import { REACH, SPRING, aimed, axisOf, type Tracer } from "./tracer";
import { LEAF_DEEP } from "./true-shapes";
import {
  Continue, Fn, If, Loop, Return, abs, clamp, cos, countOneBits, dot, exp2, float, floor, fract, hash33, instanceIndex, int, ivec3, length, log2, luminance, max, min, mix, normalize, select, sin, smoothstep, sqrt, step, storage,
  textureStore, uint, uniform, uniformArray, uvec2, uvec3, uvec4, vec2, vec3, vec4, type N,
} from "./tsl";

/** Rays of soft light in one look, looks that are remembered, and rays toward the sun. */
export const RAYS = 16, LOOKS_KEPT = 4, SUN_RAYS = 4;
const KEPT = RAYS * LOOKS_KEPT;
/** Sets of rays: the faces of a wall take them in turn, in a pattern of two by two. */
const SETS = 4;
/** Rays of an open cell, the same ones each time. */
export const ROOM_RAYS = 32;
/** Lamps that are followed at once. */
export const LAMPS = 16;
/** Light of a full-strength lamp at one metre, on a surface that faces it. */
export const LAMP_CORE = 72;

/** Direct rays below a lamp can meet its foot. Use the same soft cone for what the eye sees and what the walls reflect.
 * The epsilon on both sides leaves a source without a foot fully bright, including on its very axis.
 * `to`: from the place that is lit to the lamp. `shape`: the fourth number of its colour, `foot` in occupancy.ts. Below 0 the lamp
 * is the opening of an oven or a gourd. A lit hole is flat: full strength straight ahead, less with the angle, nothing beside it and behind. */
export function pastFoot(to: N, shape: N): N {
  const down = max(to.y, 0), square = down.mul(down).mul(max(shape, 0)).toVar(), foot = smoothstep(square.mul(0.065), square.add(1e-6), dot(to.xz, to.xz).add(1e-6));
  // 1 to 4: out of the side toward +x, -x, +z or -z.
  const side = int(max(shape.negate(), 0).add(0.5)).toVar(), ahead = select(side.greaterThan(int(2)), to.z, to.x).mul(select(side.bitAnd(int(1)).equal(int(1)), float(-1), float(1)));
  return select(side.equal(int(0)), foot, max(ahead, 0).div(max(length(to), 1e-3)));
}
/** How far before a lamp its ray ends. A bare flame has its cell for itself, and `bare` metres of it are not asked. An opening lies on the border of the next cell, and whatever stands there may shut it. */
export const shortOf = (shape: N, bare: number): N => select(shape.lessThan(0), float(0.03), float(bare));
/**
 * Words a face remembers: what its rays ended on, four looks at the lamps, one of counters, the light it gets, the soft part and that of lamps, and what it sends
 * back: itself, and together with the faces around it.
 */
export const WORDS = KEPT + 4 + 1 + 4, LAMPS_AT = KEPT, STATE_AT = KEPT + 4, SOFT_AT = KEPT + 5, FLAMES_AT = KEPT + 6, BACK_AT = KEPT + 7, AROUND_AT = KEPT + 8;
/** Two more where pixels light their lamps one by one: from where its soft light comes on the whole (`lead.ts`), by its own rays and together with the faces around it. */
const LEAD_WORDS = 2, LEAD_AT = WORDS, LED_AT = WORDS + 1;
/** Rows of the picture that belong to one way of looking: the height of the grid, and one more on either side, so that filtering can wrap. */
export const ROW = GY + 2;
/** Weight of light found in an open cell against that found on a face, where a pixel lies between both. */
const AIRY = 0.12;
/** The pool of light that crystals throw on the wall they stand in. */
const POOL = 0.72;
const WIPES = 8192;
/** The sky is looked up in so many by so many directions. */
const SKY = 32, SKY_AT = KEPT * SETS;
/** What a ray ended on: a face in the grid, one beyond it, nothing, or something behind the outer leaves of a crown, where no face keeps light. */
const INSIDE = 0, OUTSIDE = 1, AWAY = 2, CROWN = 3;
/** Light in there, against that of the open sky. */
const DUSK = 0.25;

const words = (data: Uint32Array, size: number): THREE.StorageBufferAttribute => new THREE.StorageBufferAttribute(data, size);
const slotOf = (cell: N): N => { const w = uvec3(cell.bitAnd(ivec3(GX - 1, GY - 1, GZ - 1))); return w.z.mul(GY).add(w.y).mul(GX).add(w.x); };
const cellAt = (slot: N): N => ivec3(int(slot.bitAnd(GX - 1)), int(slot.shiftRight(6).bitAnd(GY - 1)), int(slot.shiftRight(11)));
const bit = (word: N, n: number): N => float(word.shiftRight(n).bitAnd(1));

/** Three numbers in the lower 29 bits of a word: eight bits each and an exponent they share. Fine to a hundredth of a stop, from starlight to the sun. */
function squeeze(light: N): N {
  const v = max(light, vec3(0)).toVar(), top = max(max(v.x, v.y), max(v.z, 2 ** -14)), e = clamp(floor(log2(top)).add(1), -14, 17).toVar(), q = uvec3(min(v.mul(exp2(float(8).sub(e))).add(0.5), 255)).toVar();
  return q.x.bitOr(q.y.shiftLeft(8)).bitOr(q.z.shiftLeft(16)).bitOr(uint(e.add(14)).shiftLeft(24));
}
const release = (w: N): N => vec3(float(w.bitAnd(255)), float(w.shiftRight(8).bitAnd(255)), float(w.shiftRight(16).bitAnd(255))).mul(exp2(float(w.shiftRight(24).bitAnd(31)).sub(22)));

/** All directions laid out on a square: an octahedron, opened from below. */
const signs = (v: N): N => step(vec2(0), v).mul(2).sub(1);
function skyCell(dir: N): N {
  const flat = dir.xz.div(abs(dir.x).add(abs(dir.y)).add(abs(dir.z))).toVar(), open = mix(vec2(1).sub(abs(flat.yx)).mul(signs(flat)), flat, step(0, dir.y)).mul(0.5).add(0.5).mul(SKY), at = uvec2(clamp(open, 0, SKY - 0.5)).toVar();
  return at.y.mul(SKY).add(at.x);
}
function skyDir(cell: N): N {
  const at = vec2(float(cell.mod(SKY)), float(cell.div(SKY))).add(0.5).div(SKY).mul(2).sub(1).toVar(), y = float(1).sub(abs(at.x)).sub(abs(at.y)).toVar(), flat = mix(vec2(1).sub(abs(at.yx)).mul(signs(at)), at, step(0, y)).toVar();
  return normalize(vec3(flat.x, y, flat.y));
}

/**
 * Where rays go and from where on a face they start, a byte each: two for the direction, two for the place. A look takes sixteen that follow each other, a face
 * keeps to its own 64, and four faces that lie together have all 256: each of those is spread evenly over all directions. (Sobol's points: the first two of
 * his sequences, and the next two.)
 */
export function evenRays(): Uint32Array {
  const steps = [[0x80, 0x40, 0x20, 0x10, 8, 4, 2, 1], [0x80, 0xc0, 0xa0, 0xf0, 0x88, 0xcc, 0xaa, 0xff], [0x80, 0xc0, 0x60, 0x90, 0xe8, 0x5c, 0x8e, 0xc5], [0x80, 0xc0, 0x20, 0x50, 0xf8, 0x74, 0xa2, 0x93]];
  return Uint32Array.from({ length: KEPT * SETS }, (_, i) => steps.reduce((all, row, k) => all | (row.reduce((v, s, b) => ((i >> b) & 1 ? v ^ s : v), 0) << (k * 8)), 0));
}

export class Relight {
  /** What pixels read: light arriving from the six sides, for each cell. */
  readonly light = new THREE.Storage3DTexture(GX, ROW * 6, GZ);
  readonly base = uniform(new THREE.Vector3());
  readonly lampCount = uniform(0);
  /** Counts up to 255 and starts over. Another number tells the faces that lamps came or went. */
  readonly lampList = uniform(0);
  readonly lampPlaces = Array.from({ length: LAMPS }, () => new THREE.Vector4());
  /** RGB intensity, and which way the light gets out: see `pastFoot`. */
  readonly lampColors = Array.from({ length: LAMPS }, () => new THREE.Vector4());
  readonly places: N; readonly colors: N;
  readonly faces: THREE.ComputeNode;
  readonly rooms: THREE.ComputeNode;
  readonly wipe: THREE.ComputeNode;
  readonly heavens: THREE.ComputeNode;
  private readonly faceCount = uniform(0); private readonly roomCount = uniform(0);
  private readonly wipeAt = uniform(new THREE.Vector3()); private readonly wipeSize = uniform(new THREE.Vector3());
  private readonly jobData: THREE.StorageBufferAttribute; private readonly numberData: THREE.StorageBufferAttribute; private readonly rayData: THREE.StorageBufferAttribute;
  private readonly jobs: N; private readonly numbers: N; private readonly kept: N; private readonly rays: N;
  /** What the faces remember, for pixels: they may only read it. */
  private readonly told: N;
  /** Words from one face to the next. */
  readonly stride: number;

  constructor(private readonly ctx: RenderContext, private readonly list: Faces, private readonly tracer: Tracer, private readonly sky: Sky, private readonly lampsApart: boolean) {
    this.stride = WORDS + (lampsApart ? LEAD_WORDS : 0);
    const t = this.light; t.name = "real-bounce"; t.type = THREE.HalfFloatType; t.format = THREE.RGBAFormat;
    t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.wrapS = t.wrapR = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
    this.jobData = words(list.jobs, 2); this.jobs = storage(this.jobData, "uvec2", FACE_JOBS + ROOM_JOBS).toReadOnly();
    // Which face lies on each side of each cell, two in a word.
    this.numberData = words(new Uint32Array(list.told.buffer), 1); this.numbers = storage(this.numberData, "uint", CELLS * 3).toReadOnly();
    const kept = words(new Uint32Array(FACES * this.stride), 1); this.kept = storage(kept, "uint", kept.count); this.told = storage(kept, "uint", kept.count).toReadOnly();
    // Behind the rays lies the sky, a word for each direction.
    const rays = new Uint32Array(SKY_AT + SKY * SKY); rays.set(evenRays());
    this.rayData = words(rays, 1); this.rays = storage(this.rayData, "uint", rays.length).toReadOnly();
    this.places = uniformArray(this.lampPlaces, "vec4"); this.colors = uniformArray(this.lampColors, "vec4");
    this.faces = this.faceNode(); this.rooms = this.roomNode(); this.wipe = this.wipeNode(); this.heavens = this.skyNode();
  }

  /** Does the work that the list holds. */
  run(): void {
    const { renderer } = this.ctx, { list } = this, b = list.base;
    this.base.value.set(b.x, b.y, b.z);
    for (const [x, y, z, sx, sy, sz] of list.wipes.splice(0)) { this.wipeAt.value.set(x, y, z); this.wipeSize.value.set(sx, sy, sz); renderer.compute(this.wipe); }
    this.faceCount.value = list.faceJobs; this.roomCount.value = list.roomJobs;
    if (list.faceJobs) this.jobData.addUpdateRange(0, list.faceJobs * 2);
    if (list.roomJobs) this.jobData.addUpdateRange(FACE_JOBS * 2, list.roomJobs * 2);
    for (const [first, count] of list.takeNews()) { this.numberData.addUpdateRange(first / 2, count / 2); this.numberData.needsUpdate = true; }
    if (!list.faceJobs && !list.roomJobs) return;
    this.jobData.needsUpdate = true; renderer.compute(this.heavens);
    if (list.faceJobs) renderer.compute(this.faces, list.faceJobs);
    if (list.roomJobs) renderer.compute(this.rooms, list.roomJobs);
  }

  // ---- What they share --------------------------------------------------------------------------------------------

  /** Writes one side of one cell into the picture. The rows above and below repeat the far end, so that filtering can wrap. */
  private put(slot: N, look: N, value: N): void {
    const row = int(slot.div(GX).mod(GY)).toVar(), x = int(slot.mod(GX)).toVar(), z = int(slot.div(GX * GY)).toVar(), first = int(look).mul(ROW).toVar(), v = vec4(value).toVar();
    textureStore(this.light, ivec3(x, first.add(row).add(1), z), v);
    If(row.equal(int(0)), () => { textureStore(this.light, ivec3(x, first.add(GY + 1), z), v); });
    If(row.equal(int(GY - 1)), () => { textureStore(this.light, ivec3(x, first, z), v); });
  }
  /** Where in memory the face on one side of a cell begins, whether there is one that is known, and whether there is one that found no room. */
  private faceAt(slot: N, look: N): { home: N; is: N; late: N } {
    const at = slot.mul(6).add(uint(look)).toVar(), n = this.numbers.element(at.shiftRight(1)).shiftRight(at.bitAnd(1).mul(16)).bitAnd(0xffff).toVar(), late = n.equal(uint(LATE)), is = n.notEqual(0).and(n.notEqual(uint(LATE))).toVar();
    return { home: select(is, n, uint(1)).sub(1).mul(this.stride).toVar(), is, late };
  }
  /**
   * For pixels: from where the soft light of one side comes around a point, in the frame of that side, mixed from the four faces that the picture mixes there and by how bright each of them is.
   * Open cells have no part in it. Where there is no face at all it is that of even light. `on`: 1 along the axis of the side, 0 along the two others.
   *
   * All rock of a cave asks this, and a read is the longest wait there is. So none of the four waits for another: first all their numbers are read, then all their words.
   */
  mean(p: N, look: N, on: N): N {
    const q = p.sub(on.oneMinus().mul(0.5)).toVar(), low = floor(q).toVar(), part = q.sub(low).toVar(), uv = mix(part.xz, part.yy, on.xz).toVar(), far = uvec3(GX - 1, GY - 1, GZ - 1);
    // One corner has an address, and the others lie a step to the right and a step ahead of it. At the far end of the grid such a step leads back to its beginning. Two numbers share a word, three
    // words a cell, so a side is found in the same half of all four.
    const cell = uvec3(ivec3(low)).bitAnd(far).toVar(), steps = cell.add(uvec3(1)).bitAnd(far).sub(cell).mul(uvec3(3, GX * 3, GX * GY * 3)).toVar(), side = uint(look).toVar();
    const first = cell.z.mul(GY).add(cell.y).mul(GX).add(cell.x).mul(3).add(side.shiftRight(1)).toVar(), right = select(on.x.greaterThan(0.5), steps.y, steps.x).toVar(), ahead = first.add(select(on.z.greaterThan(0.5), steps.y, steps.z)).toVar();
    const at = uvec4(first, first.add(right), ahead, ahead.add(right)).toVar(), number = (i: N): N => this.numbers.element(i);
    // Counted from 0, "none" and "no room" both lie beyond the last face. Such a corner reads the word of that one, which is there, and gives it no weight.
    const face = uvec4(number(at.x), number(at.y), number(at.z), number(at.w)).shiftRight(uvec4(side.bitAnd(1).mul(16))).bitAnd(uvec4(0xffff)).sub(uvec4(1)).toVar(), home = min(face, uvec4(FACES - 1)).mul(uvec4(this.stride)).add(uvec4(LED_AT)).toVar(), word = (i: N): N => this.told.element(i);
    const near = uv.oneMinus().toVar(), weights = vec4(near.x, uv.x, near.x, uv.x).mul(vec4(near.y, near.y, uv.y, uv.y)).mul(vec4(face.lessThan(uvec4(FACES))));
    return meanOf(uvec4(word(home.x), word(home.y), word(home.z), word(home.w)).toVar(), weights);
  }
  private cellOf(place: N): N { return ivec3(int(place.bitAnd(255)), int(place.shiftRight(8).bitAnd(255)), int(place.shiftRight(16).bitAnd(255))).add(ivec3(this.base)); }

  /**
   * What a ray of soft light ended on, in one word. A face: the cell before it (17 bits), the way it looks (3), its matter (8), what kind of end this is (2),
   * whether the open sky is over it, and whether glowing water lies before it. Nothing: a direction in the sky, and whether the ray ended above the land.
   */
  private note(from: N, dir: N, hit: N): N {
    const { tracer } = this, out = uint(0).toVar(), end = from.add(dir.mul(hit.x)).toVar();
    If(hit.w.greaterThan(0.5), () => {
      const { normal, look } = tracer.met(hit, dir), front = end.add(normal.mul(0.51)).toVar(), cell = ivec3(floor(front)).toVar(), local = cell.sub(ivec3(this.base)).toVar();
      const inside = local.greaterThanEqual(ivec3(0)).all().and(local.lessThan(ivec3(GX, GY, GZ)).all()), before = tracer.at(cell).toVar(), wet = before.y.equal(0).and(dot(tracer.ownOf(before.x), vec3(1)).greaterThan(0)), leafy = before.y.equal(1).and(tracer.isCrown(before.x));
      out.assign(slotOf(cell).bitOr(uint(look).shiftLeft(17)).bitOr(uint(hit.z).shiftLeft(20)).bitOr(select(leafy, uint(CROWN), select(inside, uint(INSIDE), uint(OUTSIDE))).shiftLeft(28)).bitOr(uint(tracer.underSky(front)).shiftLeft(30)).bitOr(select(wet, uint(1), uint(0)).shiftLeft(31)));
    }).Else(() => {
      // A long ray can also run out inside a cave, and there it brings nothing: only one that ends above the land has seen the sky.
      out.assign(skyCell(dir).bitOr(uint(AWAY).shiftLeft(28)).bitOr(uint(tracer.underSky(end)).shiftLeft(30)));
    });
    return out;
  }
  /**
   * Light that comes back from there now, and in the fourth number whether it is known. `sun`: sunlight on a surface that faces it, under the clouds of this
   * place. `there`: whether the place in the grid still stands for the same cell. `far`: metres to it. The next ray passes a long way from this one by then, and what lies
   * between them would be missed or counted twice: a pool of lava or a patch of sun makes blotches. So from afar a face answers for those around it as well.
   */
  private answer(word: N, sun: N, there: N, far: N): N {
    const { tracer, sky } = this, out = vec4(0, 0, 0, 1).toVar(), kind = word.shiftRight(28).bitAnd(3).toVar();
    If(kind.equal(AWAY), () => { out.assign(vec4(release(this.rays.element(word.bitAnd(SKY * SKY - 1).add(SKY_AT))).mul(bit(word, 30)), 1)); })
      .Else(() => {
        const look = word.shiftRight(17).bitAnd(7).toVar(), axis = look.shiftRight(1).toVar(), line = int(word.shiftRight(20).bitAnd(255)).mul(3).add(select(axis.equal(1), int(look).sub(1), int(0))).toVar();
        const toward = select(axis.equal(0), sky.lightDir.x, select(axis.equal(1), sky.lightDir.y, sky.lightDir.z)), slant = max(toward.mul(float(look.bitAnd(1)).mul(-2).add(1)), 0).toVar();
        // Beyond the grid nothing is kept. Open land there gets the light of the open sky, and what lies under rock none.
        const arrives = sky.up.mul(0.6).add(sun.mul(slant).mul(0.8)).mul(bit(word, 30)).toVar();
        If(kind.equal(CROWN), () => { arrives.assign(sky.up.mul(bit(word, 30).mul(DUSK))); });
        out.xyz.assign(tracer.albedo(line).mul(arrives).div(Math.PI).add(tracer.own(line)));
        If(kind.equal(INSIDE).and(there), () => {
          const { home, is, late } = this.faceAt(word.bitAnd(CELLS - 1), look);
          If(is, () => { out.xyz.assign(mix(release(this.kept.element(home.add(BACK_AT))), release(this.kept.element(home.add(AROUND_AT))), smoothstep(3, 7, far))); });
          // A block may stand there by now, or nobody has looked yet: then the other rays have to speak for this one. Where a face found no room the guess has to do.
          out.w.assign(select(is.or(late), float(1), float(0)));
        });
        // Rays pass through water, and glowing water lies before the bed they end on: a whole lake lights the hall over it.
        out.xyz.addAssign(vec3(...SPRING).mul(bit(word, 31)));
      });
    return out;
  }
  /** Lamp light at a point without its angle and its shadow, or nothing where the lamp does not reach. */
  private lampAt(lamp: N, far2: N, to: N): N {
    const place = this.places.element(lamp), color = this.colors.element(lamp).toVar();
    // Fades to nothing at its reach, so a lamp that drops off the list is not missed.
    return color.xyz.mul(pastFoot(to, color.w)).mul(LAMP_CORE).div(far2.add(1)).mul(far2.div(place.w).oneMinus().clamp(0, 1));
  }

  // ---- Sky --------------------------------------------------------------------------------------------------------

  /** Light from each direction where nothing is in the way: the sky, and the far land below it. */
  private skyNode(): THREE.ComputeNode {
    const { sky } = this, out = storage(this.rayData, "uint", SKY_AT + SKY * SKY);
    return (Fn(() => {
      const dir = skyDir(instanceIndex).toVar(), sight = sky.glow(normalize(vec3(dir.x, max(dir.y, 0.03), dir.z))).toVar(), land = sky.ground.mul(vec3(0.125, 0.12, 0.07)).div(Math.PI);
      // The shade of a day is not as blue as the sky that lights it: see `calm` in sky.ts.
      const blue = smoothstep(0, 0.4, sight.z.sub(sight.x).div(max(sight.z, 1e-4))).mul(sky.calm); sight.assign(mix(sight, vec3(1.02, 1, 0.96).mul(luminance(sight)), blue));
      out.element(instanceIndex.add(SKY_AT)).assign(squeeze(mix(land, sight, smoothstep(-0.05, 0.05, dir.y))));
    })() as N).compute(SKY * SKY);
  }

  // ---- Faces ------------------------------------------------------------------------------------------------------

  private faceNode(): THREE.ComputeNode {
    const { sky, tracer } = this;
    return (Fn(() => {
      If(instanceIndex.greaterThanEqual(uint(this.faceCount)), () => { Return(); });
      const job = this.jobs.element(instanceIndex).toVar(), home = job.x.bitAnd(0xffff).mul(this.stride).toVar(), look = job.x.shiftRight(16).bitAnd(7).toVar(), first = job.x.shiftRight(19).bitAnd(1).equal(1).toVar(), glows = job.x.shiftRight(20).bitAnd(1).equal(1).toVar();
      const cell = this.cellOf(job.y).toVar(), slot = slotOf(cell).toVar(), axis = int(look.shiftRight(1)).toVar(), across = axisOf(axis).toVar(), normal = across.mul(select(look.bitAnd(1).equal(1), float(-1), float(1))).toVar();
      const right = axisOf(select(axis.equal(int(0)), int(1), int(0))).toVar(), ahead = axisOf(select(axis.equal(int(2)), int(1), int(2))).toVar(), middle = vec3(cell).add(0.5).sub(normal.mul(0.499)).toVar();
      // The leaf of a door or of an open hatch in this very cell, as the direction of the side it stands on.
      const leaf = tracer.fills(tracer.at(cell).toVar()).leaf.mul(vec3(1, 0, 1)).toVar();

      // ---- what it remembers
      const state = this.kept.element(home.add(STATE_AT)).toVar(), age = select(first, uint(0), state.bitAnd(31)).toVar(), at = select(first, uint(0), state.shiftRight(5).bitAnd(LOOKS_KEPT - 1)).toVar(), suns = select(first, uint(0), state.shiftRight(16)).toVar(), quarter = at.bitAnd(3).toVar();

      // ---- one look around
      const luck = hash33(uvec3(cell.bitAnd(ivec3(4095))).add(uvec3(look.mul(4096), 0, 0))).x.toVar(), lit = uint(0).toVar();
      // Light of lamps is the mean of four looks, each from another place of the face, for soft shadows. When a lamp came or went all four are asked in one look: so it is there
      // or gone at once, and the shadows of the others do not stir.
      const anew = first.or(state.shiftRight(8).bitAnd(255).notEqual(uint(this.lampList))).toVar(), places = select(anew, int(4), int(1)).toVar(), lamps = [0, 1, 2, 3].map(() => vec3(0).toVar());
      // One in four of a wall has each set of rays, so that three by three of them, weighed as below, see with all sets alike.
      const own = cell.sub(ivec3(this.base)).toVar(), set = uint(dot(vec3(cell.bitAnd(ivec3(1))), right.add(ahead.mul(2)))).mul(KEPT).toVar();
      const sun = sky.lightColor.mul(sky.cloudShade(middle)).toVar(), faces = dot(normal, sky.lightDir).mul(sky.lightColor.y).greaterThan(0.002), sunRays = select(faces, int(SUN_RAYS), int(0)).toVar();
      // All lamps are asked each time; those out of reach or behind the wall cost nothing.
      Loop({ start: int(0), end: sunRays.add(int(this.lampCount).mul(places)).add(int(RAYS)), name: "k" }, ({ k }: { k: N }) => {
        const n = int(k).toVar(), soft = n.lessThan(int(RAYS)).toVar(), j = n.sub(int(RAYS)).toVar(), toSun = soft.not().and(j.lessThan(sunRays)).toVar(), turn4 = max(j.sub(sunRays), 0).toVar(), from4 = select(anew, uint(turn4).bitAnd(3), quarter).toVar();
        // Rays for the sun start from sixteen places of the face, a quarter of them each time; those for a lamp from four, the same for all lamps: with places of its own
        // the shadow of each would change as soon as another one leaves the list.
        const pick = select(soft, at.mul(RAYS).add(uint(n)), select(toSun, quarter.mul(4).add(uint(max(j, 0))), from4)).toVar(), s = this.rays.element(set.add(pick)).toVar();
        const place = vec2(float(s.shiftRight(16).bitAnd(255)), float(s.shiftRight(24))).add(0.5).div(256).sub(0.5).mul(0.98), from = middle.add(right.mul(place.x)).add(ahead.mul(place.y)).toVar();
        // What the leaf covers has no light of its own, and a ray from inside of it would come out on its far side. So all places move together on the free part of the cell.
        from.subAssign(leaf.mul(dot(from.sub(vec3(cell)).sub(0.5), leaf).add(0.5).mul(LEAF_DEEP + 0.01)));
        // Only a ray to a lamp has a flame, and only that one asks for the true shape of doors, stairs and fences: see `seek`.
        const dir = vec3(sky.lightDir).toVar(), reach = float(100).toVar(), gain = vec3(0).toVar(), flame = vec4(0).toVar();
        If(soft, () => {
          // As many rays go one way as light from there counts on this face.
          const u = float(s.bitAnd(255)).add(0.5).div(256).toVar(), turn = float(s.shiftRight(8).bitAnd(255)).add(0.5).mul(Math.PI / 128).toVar();
          dir.assign(right.mul(cos(turn)).add(ahead.mul(sin(turn))).mul(sqrt(u)).add(normal.mul(sqrt(u.oneMinus())))); reach.assign(REACH);
        }).ElseIf(toSun.not(), () => {
          // What reaches the face as a whole is the same for all its places, a sixth being the mean square of their distance from its middle. Only the shadow is found from one of them.
          const lamp = turn4.div(places).toVar(), place = this.places.element(lamp).toVar(), whole = place.xyz.sub(middle).toVar(), far2 = dot(whole, whole).add(1 / 6).toVar(), slant = dot(whole, normal).div(sqrt(far2)).toVar();
          If(far2.greaterThan(place.w).or(slant.lessThanEqual(0)), () => { Continue(); });
          const to = place.xyz.sub(from).toVar(), far = length(to).max(0.05).toVar();
          dir.assign(to.div(far)); reach.assign(max(far.sub(shortOf(this.colors.element(lamp).w, 0.45)), 0)); gain.assign(this.lampAt(lamp, far2, to).mul(slant)); flame.assign(vec4(to, aimed(far, this.colors.element(lamp).w)));
        });
        const hit = tracer.seek(from, dir, reach, fract(luck.add(float(pick).mul(0.618034))), flame).toVar();
        If(soft, () => { this.kept.element(home.add(pick)).assign(this.note(from, dir, hit)); })
          .ElseIf(toSun, () => { lit.assign(lit.bitOr(select(hit.w.lessThan(0.5), uint(1), uint(0)).shiftLeft(uint(max(j, 0))))); })
          .Else(() => { gain.mulAssign(hit.w.oneMinus()); lamps.forEach((l, q) => l.addAssign(gain.mul(select(from4.equal(uint(q)), float(1), float(0))))); });
      });

      // ---- what everything it sees sends back
      // `from`: the ways of the rays, each by the brightness of what it ended on, and the sum of those.
      const known = min(age.add(1), LOOKS_KEPT).toVar(), sum = vec4(0).toVar(), from = this.lampsApart ? vec4(0).toVar() : null;
      Loop({ start: uint(0), end: known.mul(RAYS), type: "uint", condition: "<", name: "b" }, ({ b }: { b: N }) => {
        const word = this.kept.element(home.add(uint(b))).toVar(), turn = this.rays.element(set.add(uint(b))).shiftRight(8).bitAnd(255).toVar();
        // The grid moves on, and another cell takes the place of one that was left behind. It then lies on the wrong side of this face, where the ray never went.
        const far = vec3(cellAt(word).sub(ivec3(this.base)).bitAnd(ivec3(GX - 1, GY - 1, GZ - 1)).sub(own)).toVar();
        const side = dot(far, right).mul(select(turn.add(64).bitAnd(255).lessThan(128), float(1), float(-1))), front = dot(far, ahead).mul(select(turn.lessThan(128), float(1), float(-1))), there = min(min(side, front), dot(far, normal)).greaterThan(-1.5);
        const v = this.answer(word, sun, there, length(far)).toVar(); sum.addAssign(vec4(v.xyz.mul(v.w), v.w));
        if (from) { const u = float(this.rays.element(set.add(uint(b))).bitAnd(255)).add(0.5).div(256).toVar(), a = float(turn).add(0.5).mul(Math.PI / 128).toVar(); from.addAssign(vec4(vec2(cos(a), sin(a)).mul(sqrt(u)), sqrt(u.oneMinus()), 1).mul(luminance(v.xyz).mul(v.w))); }
      });
      const soft = sum.xyz.mul(Math.PI).div(max(sum.w, 1)).toVar();

      // The sun falls on it or not: sixteen places are asked, four at a time. The first four speak for all until the others had their turn.
      suns.assign(select(first, lit.mul(0x1111), suns.bitAnd(uint(0xffff).bitXor(uint(15).shiftLeft(quarter.mul(4)))).bitOr(lit.shiftLeft(quarter.mul(4)))));

      const flames = vec3(0).toVar();
      lamps.forEach((l, q) => { const e = this.kept.element(home.add(LAMPS_AT + q)); If(anew.or(quarter.equal(uint(q))), () => { e.assign(squeeze(l)); }); flames.addAssign(release(e).div(4)); });

      this.kept.element(home.add(STATE_AT)).assign(known.bitOr(at.add(1).bitAnd(LOOKS_KEPT - 1).shiftLeft(5)).bitOr(uint(this.lampList).shiftLeft(8)).bitOr(suns.shiftLeft(16)));
      this.kept.element(home.add(SOFT_AT)).assign(squeeze(soft)); this.kept.element(home.add(FLAMES_AT)).assign(squeeze(flames));
      // What it sends back, in the colour of the block it belongs to.
      const line = int(tracer.at(cell.sub(ivec3(normal))).x).mul(3).add(select(axis.equal(int(1)), int(look).sub(1), int(0))).toVar(), sunny = sun.mul(max(dot(normal, sky.lightDir), 0)).mul(float(countOneBits(suns)).div(16));
      const back = tracer.albedo(line).mul(soft.add(flames).add(sunny)).div(Math.PI).add(tracer.own(line)).toVar(); this.kept.element(home.add(BACK_AT)).assign(squeeze(back));

      // Crystals stand a little out of the rock and light the wall around themselves, which rays between flat faces cannot see: a pool of
      // their colour, two blocks wide. Only for the eye, it is not handed on.
      const pool = vec3(0).toVar();
      If(glows, () => {
        const wall = cell.sub(ivec3(normal)).toVar(), r = ivec3(right).toVar(), a = ivec3(ahead).toVar();
        Loop({ start: int(-2), end: int(3), name: "v" }, { start: int(-2), end: int(3), name: "h" }, ({ v, h }: { v: N; h: N }) => {
          const x = int(h).toVar(), y = int(v).toVar(), off = r.mul(x).add(a.mul(y)).toVar(), far2 = float(x.mul(x).add(y.mul(y)).add(int(1))).toVar(), stone = tracer.at(wall.add(off)).toVar();
          If(far2.lessThan(8.5).and(stone.y.equal(1)), () => {
            const open = (i: N, k: N): N => tracer.stops(tracer.at(cell.add(r.mul(i)).add(a.mul(k))).toVar()).oneMinus(), w = far2.div(9).oneMinus();
            // Not through a wall that stands between them, nor past the edge where two walls touch: it takes a way of open cells that lie side by side. For a stone two along and one
            // across there are three that keep to the straight line, by where the step across is taken: at its end, in the middle or at its beginning.
            const toward = (c: N): N => c.sub(select(c.greaterThan(int(0)), int(1), select(c.lessThan(int(0)), int(-1), int(0)))).toVar(), wide = x.mul(x).greaterThanEqual(y.mul(y)).toVar(), tx = toward(x), ty = toward(y), both = open(tx, ty).toVar();
            const way = max(open(select(wide, tx, x), select(wide, y, ty)).mul(max(both, open(select(wide, int(0), x), select(wide, y, int(0))))), both.mul(open(select(wide, x, tx), select(wide, ty, y))));
            pool.addAssign(tracer.ownOf(stone.x).mul(w.mul(w)).mul(open(x, y)).mul(way));
          });
        });
      });
      // For the eye each face is weighed against those beside it in the same wall, which had the other rays: 4, 2 and 1 give each of the four sets the same weight.
      // Not across the leaf of a door, in this cell or in the other one: the sill before it can lie in the light and the floor behind it in the dark.
      type Beside = { light: N; back: N; is: N; mean?: N };
      const mean = from?.xyz.div(max(from.w, 1e-9)).toVar(), lean = mean ? vec4(mean, 1).mul(luminance(soft)).mul(4).toVar() : null; if (mean) this.kept.element(home.add(LEAD_AT)).assign(keepMean(mean, luminance(soft)));
      const beside = (i: number, k: number): Beside => {
        const by = right.mul(i).add(ahead.mul(k)).toVar(), at = own.add(ivec3(by)).toVar(), there = at.add(ivec3(this.base)).toVar(), f = this.faceAt(slotOf(there), look), inside = at.greaterThanEqual(ivec3(0)).all().and(at.lessThan(ivec3(GX, GY, GZ)).all());
        const open = dot(leaf, by).lessThan(0.5).and(dot(tracer.fills(tracer.at(there).toVar()).leaf, by).greaterThan(-0.5));
        return { light: release(this.kept.element(f.home.add(SOFT_AT))).toVar(), back: release(this.kept.element(f.home.add(BACK_AT))).toVar(), is: select(f.is.and(inside).and(open), float(1), float(0)).toVar(), mean: lean ? readMean(this.kept.element(f.home.add(LEAD_AT)).toVar()).mean.toVar() : undefined };
      };
      const even = vec4(soft, 1).mul(4).toVar(), around = back.mul(4).toVar(), add = (n: Beside, w: N): void => { even.addAssign(vec4(n.light, 1).mul(n.is).mul(w)); around.addAssign(n.back.mul(n.is).mul(w)); lean?.addAssign(vec4(n.mean, 1).mul(luminance(n.light)).mul(n.is).mul(w)); };
      const [e, w, u, d] = [beside(1, 0), beside(-1, 0), beside(0, 1), beside(0, -1)]; for (const n of [e, w, u, d]) add(n, 2);
      // Across a corner only where one of the two on the way is part of the wall as well.
      add(beside(1, 1), max(e.is, u.is)); add(beside(1, -1), max(e.is, d.is)); add(beside(-1, 1), max(w.is, u.is)); add(beside(-1, -1), max(w.is, d.is));
      this.kept.element(home.add(AROUND_AT)).assign(squeeze(around.div(even.w)));
      // A pool comes from crystals that stand out of this very wall, and nothing is known of its direction: it counts as even light.
      if (lean) { lean.divAssign(even.w); lean.addAssign(vec4(0, 0, EVEN, 1).mul(luminance(pool).mul(POOL))); this.kept.element(home.add(LED_AT)).assign(keepMean(lean.xyz.div(max(lean.w, 1e-9)), lean.w)); }
      this.put(slot, look, vec4(even.xyz.div(even.w).add(this.lampsApart ? vec3(0) : flames).add(pool.mul(POOL)), 1));
    })() as N).compute(FACE_JOBS);
  }

  // ---- Open cells -------------------------------------------------------------------------------------------------

  private roomNode(): THREE.ComputeNode {
    const { sky, tracer } = this;
    return (Fn(() => {
      If(instanceIndex.greaterThanEqual(uint(this.roomCount)), () => { Return(); });
      const job = this.jobs.element(instanceIndex.add(FACE_JOBS)).toVar(), mask = job.x.bitAnd(63).toVar(), kind = job.x.shiftRight(6).bitAnd(3).toVar(), half = job.x.shiftRight(8).bitAnd(3).toVar();
      const cell = this.cellOf(job.y).toVar(), slot = slotOf(cell).toVar(), eight = kind.equal(EIGHT_CELLS).toVar();
      const each = (then: (face: number) => void): void => { for (let f = 0; f < 6; f++) then(f); };
      // A block stands here now, and its cell keeps no light.
      If(kind.equal(FORGET), () => { each((f) => { this.put(slot, int(f), vec4(0)); }); Return(); });
      const from = vec3(cell).add(0.5).toVar(); from.addAssign(select(eight, float(0.5), float(0))); from.y.addAssign(select(half.equal(1), float(0.25), select(half.equal(2), float(-0.25), float(0))));
      const luck = hash33(uvec3(cell.bitAnd(ivec3(4095))).add(uvec3(0, 8192, 0))).toVar(), sun = sky.lightColor.mul(sky.cloudShade(from)).toVar(), sums = Array.from({ length: 6 }, () => vec4(0).toVar()), direct = Array.from({ length: 6 }, () => vec3(0).toVar());
      const shares = (dir: N): N[] => { const plus = max(dir, 0).toVar(), minus = max(dir.negate(), 0).toVar(); return [plus.x, minus.x, plus.y, minus.y, plus.z, minus.z]; };
      // A door that is shut parts its own cell, and so does a slab: what lies beyond is not seen from this side of it, and `march` stops for no slab in the cell a ray starts in. (`seek` does, for lamps.)
      const leaf = tracer.fills(tracer.at(cell).toVar()).leaf.toVar(), kept = (dir: N): N => { const a = abs(dir), toward = dot(dir, leaf); return select(toward.greaterThan(0).and(toward.greaterThanEqual(max(a.x, max(a.y, a.z)).sub(1e-4))), float(0), float(1)); };
      // Pixels that light their lamps one by one must not find them here again.
      const lampRays = this.lampsApart ? int(0) : int(this.lampCount);
      Loop({ start: int(0), end: lampRays.add(int(ROOM_RAYS)), name: "k" }, ({ k }: { k: N }) => {
        // The same rays for every cell: neighbours then err the same way, and a body that walks past finds no steps between them.
        const n = int(k).toVar(), soft = n.lessThan(int(ROOM_RAYS)).toVar(), i = float(n).toVar(), y = i.add(0.5).div(ROOM_RAYS / 2).oneMinus().toVar(), a = i.mul(2.399963), flat = sqrt(max(y.mul(y).oneMinus(), 0));
        const dir = vec3(cos(a).mul(flat), y, sin(a).mul(flat)).toVar(), reach = float(REACH).toVar(), gain = vec3(0).toVar(), flame = vec4(0).toVar(), dice = fract(luck.z.add(i.mul(0.618034))).toVar();
        if (!this.lampsApart) If(soft.not(), () => {
          const lamp = n.sub(int(ROOM_RAYS)).toVar(), to = this.places.element(lamp).xyz.sub(from).toVar(), far2 = dot(to, to).toVar(), far = sqrt(far2).max(0.05).toVar();
          If(far2.greaterThan(this.places.element(lamp).w), () => { Continue(); });
          dir.assign(to.div(far)); reach.assign(max(far.sub(shortOf(this.colors.element(lamp).w, 0.45)), 0)); gain.assign(this.lampAt(lamp, far2, to)); flame.assign(vec4(to, aimed(far, this.colors.element(lamp).w)));
        });
        const hit = (this.lampsApart ? tracer.march(from, dir, reach, dice) : tracer.seek(from, dir, reach, dice, flame)).toVar(), parts = shares(dir), here = kept(dir).toVar();
        If(soft, () => { const v = this.answer(this.note(from, dir, hit), sun, int(1).equal(int(1)), hit.x).toVar(); parts.forEach((p, f) => sums[f].addAssign(vec4(v.xyz, 1).mul(p.mul(v.w).mul(here)))); });
        if (!this.lampsApart) If(soft.not(), () => { gain.mulAssign(hit.w.oneMinus()); parts.forEach((p, f) => direct[f].addAssign(gain.mul(p))); });
      });
      each((f) => {
        const next = sums[f].xyz.mul(Math.PI).div(max(sums[f].w, 0.5)).add(direct[f]).toVar();
        // A face that keeps its own light knows better.
        If(mask.shiftRight(f).bitAnd(1).equal(0), () => {
          Loop({ start: int(0), end: select(eight, int(8), int(1)), name: "c" }, ({ c }: { c: N }) => {
            this.put(slotOf(cell.add(ivec3(int(c).bitAnd(1), int(c).shiftRight(1).bitAnd(1), int(c).shiftRight(2)))).toVar(), int(f), vec4(next.mul(AIRY), AIRY));
          });
        });
      });
    })() as N).compute(ROOM_JOBS);
  }

  /** Empties a box of cells that held the light of another place. */
  private wipeNode(): THREE.ComputeNode {
    return (Fn(() => {
      const size = ivec3(this.wipeSize).toVar(), total = size.x.mul(size.y).mul(size.z).toVar(), run = total.add(int(WIPES - 1)).div(int(WIPES)).toVar();
      Loop({ start: int(0), end: run, name: "r" }, ({ r }: { r: N }) => {
        const i = int(instanceIndex).mul(run).add(int(r)).toVar(); If(i.greaterThanEqual(total), () => { Return(); });
        const slot = slotOf(ivec3(this.wipeAt).add(ivec3(i.mod(size.x), i.div(size.x).mod(size.y), i.div(size.x.mul(size.y))))).toVar();
        for (let f = 0; f < 6; f++) this.put(slot, int(f), vec4(0));
      });
    })() as N).compute(WIPES);
  }

  /** Builds the compute pipelines before play. Nothing is on the list yet, so they have nothing to do. */
  async warm(): Promise<void> { for (const node of this.all) { await this.ctx.renderer.computeAsync(node); await this.ctx.breathe(); } }
  private get all(): THREE.ComputeNode[] { return [this.wipe, this.heavens, this.faces, this.rooms]; }
  /** The numbers of the faces, what they remember, the rays, the list of work, and the picture. */
  get bytes(): number { return CELLS * 12 + FACES * this.stride * 4 + this.rayData.array.byteLength + this.list.jobs.byteLength + GX * ROW * 6 * GZ * 8; }
  dispose(): void { this.light.dispose(); for (const n of this.all) n.dispose(); }
}
