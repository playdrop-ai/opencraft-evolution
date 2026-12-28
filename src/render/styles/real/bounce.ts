/**
 * Light that bounces. A grid of cells, one block apart, follows the camera; each holds the light arriving from six
 * sides. A sixteenth of the grid is refreshed every frame by tracing rays through the block occupancy on the GPU.
 * A ray that hits something reads last frame's light there, so light keeps bouncing from frame to frame.
 */
import * as THREE from "three/webgpu";
import type { RenderContext } from "../../types";
import { BLOCK, BLOCKS } from "../../../content/blocks";
import type { Bounce } from "./light";
import type { Sky } from "./sky";
import { BRICKS, Occupancy, SPAN } from "./occupancy";
import {
  Break, Continue, Fn, If, Loop, Return, abs, atan, clamp, cos, dot, float, floor, fract, hash33, instanceIndex, int, ivec3, length, max, min, mix, normalize, packHalf2x16, pow, select, sin, smoothstep, sqrt, step, storage, texture3D,
  textureStore, uint, uniform, uniformArray, unpackHalf2x16, uvec2, uvec3, vec2, vec3, vec4, type N,
} from "./tsl";

const GX = 64, GY = 32, GZ = 64, CELLS = GX * GY * GZ, SLICES = 16, ROW = GY + 2;
/** Rays a cell sends out: many while the light of a place is still being found, fewer once it only has to be kept. */
export const RAYS = { first: 40, kept: 16 };
const REACH = 52, LAMPS = 16, BOX = 16;
/** Glowing blocks are shown by a few bright crystals, but the tracer sees one even face: this makes up for the difference. */
const SEAM = 4.6, POOL = 0.72;
/** What the surface of a glowing lake sends into the hall, as a share of what its table row says. */
const LAKE = 1.4;
/** Strength of the glow in the air around a lamp. */
const HALO = 2.1;
/** Light of a full-strength lamp at one metre, on a surface that faces it. */
export const LAMP_CORE = 72;

/** How many rays a cell sends in a frame, `lit` slices after the light was started over, while `edits` places are being relit. */
export const raysFor = (lit: number, edits: number): number => (lit < SLICES * 10 || edits > 0 ? RAYS.first : RAYS.kept);

/** Refreshes of a cell that are counted. The numbers above are for cells that have been filled in and still keep their light. */
const OLD = 120;
const words = (data: Uint32Array, size: number): THREE.StorageBufferAttribute => new THREE.StorageBufferAttribute(data, size);

export class BounceVolume implements Bounce {
  readonly occupancy = new Occupancy();
  /** 0 until the ground is known and every cell was lit once, then 1. */
  readonly share = uniform(0);
  private readonly maskData = words(this.occupancy.masks, 2);
  private readonly idData = words(this.occupancy.ids, 1);
  private readonly light = new THREE.Storage3DTexture(GX, ROW * 6, GZ);
  private readonly base = uniform(new THREE.Vector3());
  private readonly middle = uniform(new THREE.Vector3());
  private readonly window = uniform(new THREE.Vector2());
  private readonly phase = uniform(new THREE.Vector3());
  private readonly seed = uniform(0);
  private readonly rays = uniform(RAYS.first);
  /** Above 0 while old light has to go quickly. */
  private readonly hurry = uniform(0);
  private readonly boxAt = uniform(new THREE.Vector3());
  private readonly openness: N;
  private readonly lampCount = uniform(0);
  private readonly lampPlaces = Array.from({ length: LAMPS }, () => new THREE.Vector4());
  private readonly lampColors = Array.from({ length: LAMPS }, () => new THREE.Vector4());
  private readonly places: N; private readonly colors: N;
  private readonly masks: N; private readonly ids: N; private readonly mean: N; private readonly cells: N; private readonly cellsRead: N; private readonly tags: N;
  private readonly slice: THREE.ComputeNode;
  private readonly box: THREE.ComputeNode;
  private frame = 0; private lit = 0; private lampSeen = -1;
  private readonly lampFrom = new THREE.Vector3(1e9, 0, 0);
  private level = -1;
  private active = true;
  private readonly was = new THREE.Vector3(1e9, 0, 0);
  private boxes: { x: number; y: number; z: number; left: number }[] = [];

  constructor(private readonly ctx: RenderContext, private readonly sky: Sky, mean: Float32Array, openness: N, readonly lampsApart: boolean) {
    this.openness = openness;
    this.light.name = "real-bounce"; this.light.type = THREE.HalfFloatType; this.light.format = THREE.RGBAFormat;
    this.light.minFilter = this.light.magFilter = THREE.LinearFilter; this.light.generateMipmaps = false;
    this.light.wrapS = this.light.wrapR = THREE.RepeatWrapping; this.light.wrapT = THREE.ClampToEdgeWrapping;
    this.masks = storage(this.maskData, "uvec2", BRICKS).toReadOnly(); this.ids = storage(this.idData, "uint", BRICKS * 16).toReadOnly();
    // The last number of each row is free: 2 marks a plant, whose foot shades the ground it stands on.
    const table = mean.slice(); for (const b of BLOCKS) {
      if (b.shape === "plant") table[b.id * 24 + 7] = 2;
      // The volume samples liquid emission across the whole pool. Keep the direct lamp list
      // for small lights, so a lava lake never uses the spots reserved for torches.
      const own = b.key === "lava" ? [2.9, 0.42, 0.018] : b.key === "glowspring" ? [0.05, 1.1, 0.95] : b.shape === "plant" || b.shape === "lamp" ? [0, 0, 0] : null;
      if (own) for (let side = 0; side < 3; side++) table.set(own, (b.id * 3 + side) * 8 + 4);
    }
    this.mean = storage(new THREE.StorageBufferAttribute(table, 4), "vec4", table.length / 4).toReadOnly();
    const cells = new THREE.StorageBufferAttribute(new Uint32Array(CELLS * 12), 2); this.cells = storage(cells, "uvec2", CELLS * 6); this.cellsRead = this.cells;
    this.tags = storage(words(new Uint32Array(CELLS), 1), "uint", CELLS);
    this.places = uniformArray(this.lampPlaces, "vec4"); this.colors = uniformArray(this.lampColors, "vec4");
    this.slice = this.sliceNode(); this.box = this.boxNode();
  }

  // ---- Shader: tracing --------------------------------------------------------------------------------------------

  /**
   * Walks a ray through the blocks. Written out at each use: as a shared shader function three binds its buffers only
   * for the first program that uses it. Returns vec4(metres, axis 0-2, block id, 1 when something was hit).
   */
  readonly march: N = Fn(([from, toward, reach, chance]: [N, N, N, N]) => {
    // Every choice between two vectors is arithmetic here. three's `select` asks one question for all three parts (it wraps the
    // answer in `all()`), and with that a ray never left the first four blocks and took every room for open sky.
    const d = toward.add(step(abs(toward), vec3(1e-5)).mul(2e-5)).toVar(), inv = vec3(1).div(d).toVar(), up = step(vec3(0), d).toVar();
    const cell = ivec3(floor(from)).toVar(), t = float(0).toVar(), axis = int(0).toVar(), out = vec4(REACH, 0, 0, 0).toVar(), dice = float(chance).toVar();
    const w0 = ivec3(int(this.window.x), int(0), int(this.window.y)).toVar();
    Loop({ start: int(0), end: int(84), name: "m" }, () => {
      const local = cell.sub(w0);
      If(t.greaterThan(reach).or(local.x.lessThan(int(0))).or(local.y.lessThan(int(0))).or(local.z.lessThan(int(0))).or(local.x.greaterThanEqual(int(SPAN))).or(local.y.greaterThanEqual(int(SPAN))).or(local.z.greaterThanEqual(int(SPAN))), () => { Break(); });
      const w = uvec3(cell.bitAnd(ivec3(127))).toVar(), brick = w.z.shiftRight(2).mul(32).add(w.x.shiftRight(2)).mul(32).add(w.y.shiftRight(2)).toVar(), mask = this.masks.element(brick).toVar();
      const size = int(4).toVar();
      If(mask.x.bitOr(mask.y).notEqual(0), () => {
        size.assign(int(1));
        const bit = w.x.bitAnd(3).bitOr(w.z.bitAnd(3).shiftLeft(2)).bitOr(w.y.bitAnd(3).shiftLeft(4)).toVar(), word = select(bit.lessThan(32), mask.x, mask.y);
        If(word.shiftRight(bit.bitAnd(31)).bitAnd(1).notEqual(0), () => {
          const id = this.ids.element(brick.mul(16).add(bit.shiftRight(2))).shiftRight(bit.bitAnd(3).mul(8)).bitAnd(255).toVar();
          // Leaves let light through, and there are gaps between them: a block of them stops about half of what comes.
          const thin = this.mean.element(id.mul(6)).w;
          dice.assign(fract(dice.mul(7.31).add(0.618)));
          If(dice.greaterThanEqual(min(thin.mul(4), 0.52)), () => { out.assign(vec4(t, float(axis), float(id), 1)); Break(); });
        });
      });
      const base = select(size.equal(int(4)), cell.bitAnd(ivec3(-4)), cell).toVar(), at = vec3(base).add(up.mul(float(size))).sub(from).mul(inv).toVar();
      axis.assign(select(at.x.lessThan(at.y), select(at.x.lessThan(at.z), int(0), int(2)), select(at.y.lessThan(at.z), int(1), int(2))));
      t.assign(min(at.x, min(at.y, at.z)));
      const next = clamp(ivec3(floor(from.add(d.mul(t)))), base, base.add(size.sub(1))), jump = base.add(ivec3(mix(vec3(-1), vec3(float(size)), up))), on = vec3(axis.equal(int(0)).select(1, 0), axis.equal(int(1)).select(1, 0), axis.equal(int(2)).select(1, 0));
      cell.assign(ivec3(mix(vec3(next), vec3(jump), on)));
    });
    return out;
  });

  /** What stands in a cell: uvec2(block id, 1 when it stops light). Only asked close to the camera, so the window is not checked. */
  private blockAt(cell: N): N {
    const w = uvec3(cell.bitAnd(ivec3(127))).toVar(), brick = w.z.shiftRight(2).mul(32).add(w.x.shiftRight(2)).mul(32).add(w.y.shiftRight(2)).toVar(), mask = this.masks.element(brick);
    const bit = w.x.bitAnd(3).bitOr(w.z.bitAnd(3).shiftLeft(2)).bitOr(w.y.bitAnd(3).shiftLeft(4)).toVar();
    return uvec2(this.ids.element(brick.mul(16).add(bit.shiftRight(2))).shiftRight(bit.bitAnd(3).mul(8)).bitAnd(255), select(bit.lessThan(32), mask.x, mask.y).shiftRight(bit.bitAnd(31)).bitAnd(1));
  }
  /**
   * Crystals stand a little out of the rock and light the wall around themselves, which rays between flat block faces
   * cannot see: a pool of their colour, two blocks wide. Only for the eye, it is not handed on to other cells.
   */
  private pools(cell: N): N {
    const sum = vec3(0).toVar();
    Loop({ start: int(0), end: int(125), name: "g" }, ({ g }: { g: N }) => {
      const off = ivec3(int(g).mod(5), int(g).div(5).mod(5), int(g).div(25)).sub(2).toVar(), far2 = float(off.x.mul(off.x).add(off.y.mul(off.y)).add(off.z.mul(off.z))).toVar();
      If(far2.lessThan(8.5), () => {
        const at = cell.add(off).toVar(), own = this.mean.element(int(this.blockAt(at).x).mul(6).add(1)).xyz.toVar();
        If(own.x.add(own.z).greaterThan(0.35), () => {
          // Rock in between keeps it from shining through.
          const a = abs(off).toVar(), way = ivec3(select(a.x.greaterThanEqual(max(a.y, a.z)), int(off.x).sign().negate(), int(0)), select(a.y.greaterThan(a.x).and(a.y.greaterThanEqual(a.z)), int(off.y).sign().negate(), int(0)), select(a.z.greaterThan(max(a.x, a.y)), int(off.z).sign().negate(), int(0)));
          const free = select(far2.lessThan(1.5), float(1), float(this.blockAt(at.add(way)).y).oneMinus().mul(0.85).add(0.15));
          const w = far2.div(9).oneMinus(); sum.addAssign(own.mul(w.mul(w)).mul(free));
        });
      });
    });
    return sum;
  }

  private slotOf(cell: N): N { const w = uvec3(cell.bitAnd(ivec3(GX - 1, GY - 1, GZ - 1))); return w.z.mul(GY).add(w.y).mul(GX).add(w.x); }
  /** Names a world cell, so a slot that wrapped around is known to be stale. */
  private tagOf(cell: N): N { const w = uvec3(cell.bitAnd(ivec3(1023, 127, 255))); return w.x.bitOr(w.y.shiftLeft(10)).bitOr(w.z.shiftLeft(17)); }

  /** Light on a surface the tracer hit. */
  private surfaceLight(at: N, normal: N, side: N, chance: N): N {
    const cell = ivec3(floor(at.add(normal.mul(0.5)))).toVar(), local = cell.sub(ivec3(this.base)).toVar(), slot = this.slotOf(cell).toVar();
    const known = local.greaterThanEqual(ivec3(0)).all().and(local.lessThan(ivec3(GX, GY, GZ)).all()).and(this.tags.element(slot).bitAnd(0x1ffffff).equal(this.tagOf(cell)));
    const kept = this.unpack(this.cellsRead.element(slot.mul(6).add(side))).xyz, guess = this.sky.up.mul(this.openness).mul(0.3).add(this.sky.ground.mul(0.02).mul(this.openness));
    const L = this.sky.lightDir, slant = max(dot(normal, L), 0).toVar(), sun = vec3(0).toVar();
    If(slant.mul(this.sky.lightColor.g).greaterThan(0.002), () => { sun.assign(this.sky.lightColor.mul(slant).mul(this.march(at.add(normal.mul(0.02)), L, float(90), chance).w.oneMinus())); });
    return select(known, kept, guess).add(sun);
  }
  private unpack(v: N): N { return vec4(unpackHalf2x16(v.x), unpackHalf2x16(v.y)); }

  /** Refreshes one cell. `quick` lets new light in faster, for places that just changed. */
  private refresh(cell: N, quick: number): void {
    const slot = this.slotOf(cell).toVar(), w = uvec3(cell.bitAnd(ivec3(127))).toVar(), brick = w.z.shiftRight(2).mul(32).add(w.x.shiftRight(2)).mul(32).add(w.y.shiftRight(2)), mask = this.masks.element(brick).toVar();
    const bit = w.x.bitAnd(3).bitOr(w.z.bitAnd(3).shiftLeft(2)).bitOr(w.y.bitAnd(3).shiftLeft(4)).toVar(), solid = select(bit.lessThan(32), mask.x, mask.y).shiftRight(bit.bitAnd(31)).bitAnd(1).notEqual(0);
    const row = int(slot.div(GX).mod(GY)).toVar(), gx = int(slot.mod(GX)).toVar(), gz = int(slot.div(GX * GY)).toVar();
    const put = (face: number, value: N): void => {
      const y = row.add(face * ROW + 1).toVar(), v = vec4(value).toVar();
      textureStore(this.light, ivec3(gx, y, gz), v);
      // The rows above and below repeat the far end, so that filtering can wrap.
      If(row.equal(int(0)), () => { textureStore(this.light, ivec3(gx, face * ROW + GY + 1, gz), v); });
      If(row.equal(int(GY - 1)), () => { textureStore(this.light, ivec3(gx, face * ROW, gz), v); });
    };
    If(solid.or(cell.y.lessThan(int(0))).or(cell.y.greaterThanEqual(int(SPAN))), () => {
      // A block that was set just now is known here some pictures before its land is drawn anew. Until then the walls it will hide are still in sight, and without the
      // light of this cell they would flare up in that of the open air. So the light stays until a slice has come by twice.
      const had = this.tags.element(slot).toVar(), age = had.shiftRight(25).toVar(), stays = solid.and(had.notEqual(0)).and(had.bitAnd(0x1ffffff).equal(this.tagOf(cell))).toVar(), next = age.add(quick > 0.1 ? 0 : 1);
      If(stays.and(age.lessThanEqual(OLD)), () => { this.tags.element(slot).assign(had.bitAnd(0x1ffffff).bitOr(uint((OLD + 1) << 25 >>> 0))); })
        .ElseIf(stays.and(next.lessThan(OLD + 3)), () => { this.tags.element(slot).assign(had.bitAnd(0x1ffffff).bitOr(next.shiftLeft(25))); })
        .Else(() => { this.tags.element(slot).assign(0); for (let f = 0; f < 6; f++) { this.cells.element(slot.mul(6).add(f)).assign(uvec2(0)); put(f, vec4(0)); } });
    }).Else(() => {
      const tag = this.tagOf(cell).toVar(), old = this.tags.element(slot).toVar(), age = select(old.bitAnd(0x1ffffff).equal(tag).and(old.shiftRight(25).lessThanEqual(OLD)), old.shiftRight(25), 0).toVar();
      const from = vec3(cell).add(0.5).toVar(), r = hash33(uvec3(slot, this.seed, 77)).toVar();
      const faces = Array.from({ length: 6 }, () => vec4(0).toVar());
      const spread = (dir: N, L: N): void => {
        const plus = max(dir, 0).toVar(), minus = max(dir.negate(), 0).toVar();
        [plus.x, minus.x, plus.y, minus.y, plus.z, minus.z].forEach((k, f) => faces[f].addAssign(vec4(L.mul(k), k)));
      };
      Loop({ start: int(0), end: int(this.rays), name: "k" }, ({ k }: { k: N }) => {
        const i = float(k), y = i.add(r.x).div(this.rays).mul(2).oneMinus(), flat = sqrt(max(y.mul(y).oneMinus(), 0)), a = i.mul(2.399963).add(r.y.mul(6.2832));
        const dir = vec3(cos(a).mul(flat), y, sin(a).mul(flat)).toVar(), dice = fract(r.z.add(i.mul(0.618))).toVar(), hit = this.march(from, dir, float(REACH), dice).toVar(), L = vec3(0).toVar();
        If(hit.w.greaterThan(0.5), () => {
          const axis = int(hit.y).toVar(), n = vec3(axis.equal(int(0)).select(1, 0), axis.equal(int(1)).select(1, 0), axis.equal(int(2)).select(1, 0)).mul(select(dot(dir, vec3(axis.equal(int(0)).select(1, 0), axis.equal(int(1)).select(1, 0), axis.equal(int(2)).select(1, 0))).greaterThan(0), float(-1), float(1))).toVar();
          const down = dot(n, vec3(1)).lessThan(0), side = axis.mul(2).add(select(down, int(1), int(0))).toVar(), line = int(hit.z).mul(3).add(select(axis.equal(int(1)), select(down, int(2), int(1)), int(0))).toVar();
          const color = this.mean.element(line.mul(2)).xyz, own = this.mean.element(line.mul(2).add(1)).xyz.mul(SEAM), at = from.add(dir.mul(hit.x)).toVar();
          // Rays pass through water, and glowing water lies in front of the bed they end on: a whole lake lights the hall over it.
          const shining = this.mean.element(int(this.blockAt(ivec3(floor(at.add(n.mul(0.5))))).x).mul(6).add(1)).xyz.mul(LAKE);
          L.assign(color.mul(this.surfaceLight(at, n, side, dice)).div(Math.PI).add(own).add(shining));
        }).Else(() => {
          // Past the edge of the known world: sky above, sunlit ground below.
          // A long ray can also just run out inside a cave, where it must bring nothing: it counts from where it got above the hills.
          const out = max(smoothstep(0.02, 0.2, this.openness), smoothstep(50, 64, from.y.add(dir.y.mul(REACH)))).toVar();
          const far = this.sky.ground.mul(vec3(0.125, 0.12, 0.07)).div(Math.PI);
          L.assign(mix(far, this.sky.glow(normalize(vec3(dir.x, max(dir.y, 0.03), dir.z))), smoothstep(-0.05, 0.05, dir.y)).mul(out));
        });
        spread(dir, min(L, vec3(240)));
      });
      const direct = Array.from({ length: 6 }, () => vec3(0).toVar());
      Loop({ start: int(0), end: int(this.lampCount), name: "q" }, ({ q }: { q: N }) => {
        const place = this.places.element(q).toVar(), to = place.xyz.sub(from).toVar(), far2 = dot(to, to).toVar();
        If(far2.greaterThan(place.w), () => { Continue(); });
        const far = sqrt(far2).max(0.05).toVar(), dir = to.div(far).toVar();
        const seen = select(far.lessThan(0.8), float(1), this.march(from, dir, far.sub(0.45), r.z).w.oneMinus());
        // Fades to nothing at its reach, so a lamp that drops off the list is not missed.
        const fade = far2.div(place.w).oneMinus().clamp(0, 1), glow = this.colors.element(q).xyz.mul(LAMP_CORE).div(far2.add(1)).mul(fade).mul(seen).toVar();
        const plus = max(dir, 0).toVar(), minus = max(dir.negate(), 0).toVar();
        [plus.x, minus.x, plus.y, minus.y, plus.z, minus.z].forEach((k, f) => direct[f].addAssign(glow.mul(k)));
      });
      const pool = this.pools(cell).mul(POOL).toVar();
      const keep = max(max(float(1).div(float(age).add(1)), quick), this.hurry).toVar();
      for (let f = 0; f < 6; f++) {
        const now = faces[f].xyz.mul(Math.PI).div(max(faces[f].w, 1e-3)).add(direct[f]), e = this.cells.element(slot.mul(6).add(f)), next = mix(this.unpack(e).xyz, now, keep).toVar();
        // Bounces need all the light; what pixels read leaves out the lamps when they are lit one by one.
        e.assign(uvec2(packHalf2x16(next.xy), packHalf2x16(vec2(next.z, 1)))); put(f, vec4((this.lampsApart ? max(next.sub(direct[f]), 0) : next).add(pool), 1));
      }
      this.tags.element(slot).assign(tag.bitOr(min(age.add(1), OLD).shiftLeft(25)));
    });
  }

  private sliceNode(): THREE.ComputeNode {
    return (Fn(() => {
      const i = instanceIndex, at = ivec3(int(i.bitAnd(15)).mul(4), int(i.shiftRight(4).bitAnd(15)).mul(2), int(i.shiftRight(8)).mul(2)).add(ivec3(this.phase));
      this.refresh(at.add(ivec3(this.base)).toVar(), 0.03);
    })() as N).compute(CELLS / SLICES);
  }
  private boxNode(): THREE.ComputeNode {
    return (Fn(() => {
      const i = instanceIndex, cell = ivec3(int(i.bitAnd(15)), int(i.shiftRight(4).bitAnd(15)), int(i.shiftRight(8))).add(ivec3(this.boxAt)).toVar(), local = cell.sub(ivec3(this.base));
      If(local.lessThan(ivec3(0)).any().or(local.greaterThanEqual(ivec3(GX, GY, GZ)).any()), () => { Return(); });
      this.refresh(cell, 0.2);
    })() as N).compute(BOX * BOX * BOX);
  }

  // ---- Shader: reading --------------------------------------------------------------------------------------------

  private read(p: N, dir: N): N {
    const x = p.x.div(GX), z = p.z.div(GZ), y = fract(p.y.div(GY)).mul(GY).toVar(), way = dir.mul(dir).toVar();
    const one = (face: N): N => texture3D(this.light, vec3(x, float(face).mul(ROW).add(1).add(y).div(ROW * 6), z)).level(0);
    const a = one(select(dir.x.greaterThan(0), 0, 1)), b = one(select(dir.y.greaterThan(0), 2, 3)), c = one(select(dir.z.greaterThan(0), 4, 5));
    return a.mul(way.x).add(b.mul(way.y)).add(c.mul(way.z));
  }
  /** Fades the grid out before its edge, where the flood-fill light takes over. */
  private inside(p: N): N {
    const d = abs(p.sub(this.middle)).div(vec3(GX / 2, GY / 2, GZ / 2)), edge = max(d.x, max(d.y, d.z));
    return smoothstep(0.96, 0.78, edge).mul(this.share);
  }

  gather(world: N, normal: N, face: N): N {
    const p = world.add(face.mul(0.5)).toVar(), v = this.read(p, normalize(normal.add(face.mul(0.35)))).toVar(), known = v.w.toVar();
    return vec4(v.xyz.div(max(known, 0.02)), this.inside(world).mul(smoothstep(0.04, 0.2, known)));
  }
  shine(world: N, dir: N, face: N): N {
    const v = this.read(world.add(face.mul(0.5)), dir).toVar();
    return vec4(v.xyz.div(max(v.w, 0.02)).div(Math.PI), this.inside(world).mul(smoothstep(0.04, 0.2, v.w)));
  }
  /**
   * What a mirrored ray meets among the blocks: vec4(light it sends back, 1 when it met something). `sunlit` tells
   * whether the sun reaches a point. For water, where the picture itself does not show what is mirrored.
   */
  mirrored(from: N, dir: N, reach: N, chance: N, sunlit: (at: N) => N): N {
    const hit = this.march(from, dir, reach, chance).toVar(), axis = int(hit.y).toVar(), side = (k: number): N => axis.equal(int(k)).select(1, 0), n = vec3(side(0), side(1), side(2)).toVar();
    n.mulAssign(select(dot(dir, n).greaterThan(0), float(-1), float(1)));
    const line = int(hit.z).mul(3).add(select(axis.equal(int(1)), select(n.y.lessThan(0), int(2), int(1)), int(0))).toVar(), at = from.add(dir.mul(hit.x)).toVar();
    const v = this.read(at.add(n.mul(0.5)), n).toVar(), known = this.inside(at).mul(smoothstep(0.04, 0.2, v.w)), sky = this.sky;
    const soft = mix(sky.up.mul(0.35).add(sky.ground.mul(0.03)), v.xyz.div(max(v.w, 0.02)), known), sun = sky.lightColor.mul(max(dot(n, sky.lightDir), 0)).mul(sunlit(at.add(n.mul(0.06))));
    return vec4(this.mean.element(line.mul(2)).xyz.mul(soft.add(sun)).div(Math.PI).add(this.mean.element(line.mul(2).add(1)).xyz.mul(SEAM)), hit.w);
  }

  /** Light a surface keeps under the plant that grows on it: a soft dark spot where the stem meets the ground. */
  rooted(world: N, face: N): N {
    const keep = float(1).toVar(), cell = ivec3(floor(world.add(vec3(0, 0.5, 0)))).toVar(), local = cell.sub(ivec3(int(this.window.x), int(0), int(this.window.y)));
    If(face.y.greaterThan(0.9).and(local.greaterThanEqual(ivec3(0)).all()).and(local.lessThan(ivec3(SPAN)).all()), () => {
      const w = uvec3(cell.bitAnd(ivec3(127))).toVar(), brick = w.z.shiftRight(2).mul(32).add(w.x.shiftRight(2)).mul(32).add(w.y.shiftRight(2)), bit = w.x.bitAnd(3).bitOr(w.z.bitAnd(3).shiftLeft(2)).bitOr(w.y.bitAnd(3).shiftLeft(4)).toVar();
      const id = this.ids.element(brick.mul(16).add(bit.shiftRight(2))).shiftRight(bit.bitAnd(3).mul(8)).bitAnd(255);
      const off = length(fract(world.xz).sub(0.5));
      keep.assign(select(this.mean.element(id.mul(6).add(1)).w.greaterThan(1.5), smoothstep(0.5, 0.04, off).mul(0.62).oneMinus(), float(1)));
    });
    return mix(float(1), keep, this.share);
  }

  /**
   * How far water has crept into the shore, 0 dry to 1 soaked: it climbs a hand's width above the lake and two into the
   * land, further where the noise says so. `uneven` 0 to 1.
   */
  shore(world: N, uneven: N): N {
    const wet = float(0).toVar(), y = floor(world.y.sub(0.3)).toVar(), up = world.y.sub(y).sub(0.86).max(0).toVar(), local = ivec3(floor(world)).sub(ivec3(int(this.window.x), int(0), int(this.window.y)));
    If(local.greaterThanEqual(ivec3(1)).all().and(local.lessThan(ivec3(SPAN - 1)).all()), () => {
      const near = float(9).toVar(), home = floor(world.xz).toVar(), at = world.xz.sub(home).toVar();
      for (const [i, k] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const id = this.blockAt(ivec3(int(home.x).add(i), int(y), int(home.y).add(k))).x;
        const gap = length(max(max(vec2(i, k).sub(at), at.sub(vec2(i + 1, k + 1))), 0));
        near.assign(select(id.equal(BLOCK.water), min(near, gap), near));
      }
      wet.assign(smoothstep(0.62, 0.12, near.add(up.mul(1.7)).add(uneven.sub(0.5).mul(0.42))));
    });
    return wet.mul(this.share);
  }

  /** Light arriving at a point from all sides, for mist. */
  around(p: N): N { const v = this.read(p, vec3(0.45, 0.77, 0.45)).toVar(); return vec4(v.xyz.div(max(v.w, 0.05)), this.inside(p).mul(smoothstep(0.02, 0.15, v.w))); }

  /**
   * Lamp light on a surface. A shadow ray for every lamp would cost far too much, so two are traced: one to the
   * strongest lamp, and one to another picked by chance in proportion to its light, whose shadow stands for all the rest.
   * `lift` is the vector back to the uncut face. Starting inside a worn block would shadow the entire dent.
   */
  lamps(world: N, face: N, thin: N, noise: N, lift: N, each: (dir: N, light: N) => void): void {
    const at = world.add(face.mul(0.03)).toVar(), best = int(-1).toVar(), bestW = float(0).toVar(), other = int(-1).toVar(), rest = float(0).toVar(), sum = vec3(0).toVar(), toward = vec3(0).toVar();
    const facing = (dir: N): N => smoothstep(-0.05, 0.25, dot(face, dir)).max(clamp(thin.mul(2), 0, 1));
    // A lamp does not light its own case, which would burn out to white. The floor it stands on is no case, or every torch would stand in a dark spot.
    const strength = (place: N, far2: N): N => far2.div(place.w).oneMinus().clamp(0, 1).div(far2.add(1)).mul(max(smoothstep(0.35, 1.5, far2), smoothstep(0.1, 0.4, face.y).mul(smoothstep(0.35, 0.5, place.y.sub(world.y)))));
    Loop({ start: int(0), end: int(this.lampCount), name: "lamp" }, ({ lamp }: { lamp: N }) => {
      const place = this.places.element(lamp).toVar(), to = place.xyz.sub(at).toVar(), far2 = dot(to, to).toVar(), dir = to.div(far2.sqrt().max(0.05)).toVar();
      const color = this.colors.element(lamp).toVar(), w = color.w.mul(strength(place, far2)).mul(facing(dir)).toVar(), id = int(lamp).toVar();
      If(w.greaterThan(0.0002), () => {
        sum.addAssign(color.xyz.mul(w.div(color.w))); toward.addAssign(dir.mul(w));
        If(w.greaterThan(bestW), () => { const i = best.toVar(), v = bestW.toVar(); best.assign(id); bestW.assign(w); id.assign(i); w.assign(v); });
        rest.addAssign(w);
        If(w.greaterThan(0).and(fract(noise.mul(17.31).add(float(lamp).mul(0.618))).mul(rest).lessThan(w)), () => { other.assign(id); });
      });
    });
    // Two beams can represent an entire room of lanterns. Ease their combined highlights toward
    // the brightness of a sunlit wall so adjacent light sources still leave grain in pale wood.
    const amount = bestW.add(rest).toVar();
    const power = float(LAMP_CORE).div(max(amount.sub(0.43), 0).mul(0.98).add(1)).toVar();
    Loop({ start: int(0), end: int(2), name: "beam" }, ({ beam }: { beam: N }) => {
      const first = int(beam).equal(int(0)), id = select(first, best, other).toVar();
      // The others count in full, so that their light has no grain. The rest is not worth a ray where one lamp outshines them.
      If(id.greaterThanEqual(int(0)).and(first.or(rest.greaterThan(bestW.mul(0.06)))), () => {
        const place = this.places.element(id).toVar(), far2 = dot(place.xyz.sub(at), place.xyz.sub(at)).toVar();
        // A small ball, not a point: aim at a different spot of it each time, which softens the shadow.
        const to = place.xyz.sub(at).add(hash33(uvec3(fract(noise.mul(vec3(1, 7.13, 13.7))).mul(65535))).sub(0.5).mul(min(far2.sqrt().mul(0.25), 0.3))).toVar(), far = length(to).max(0.05).toVar(), dir = to.div(far).toVar();
        const light = sum.toVar(), from = toward.toVar();
        If(first, () => {
          light.assign(this.colors.element(id).xyz.mul(strength(place, far2)).mul(facing(dir))); from.assign(dir);
          sum.assign(max(sum.sub(light), 0)); toward.subAssign(dir.mul(bestW));
        });
        light.mulAssign(power);
        If(far.greaterThan(0.75), () => {
          const ray = to.sub(lift).toVar(), reach = length(ray).max(0.05).toVar();
          light.mulAssign(this.march(at.add(lift), ray.div(reach), reach.sub(0.5).max(0), noise).w.oneMinus());
        });
        each(from.div(length(from).max(1e-4)), light);
      });
    });
  }

  /** Lamp light met along a line of sight, solved in one step per lamp instead of sampled: the glow around a lantern. */
  halo(eye: N, dir: N, end: N): N {
    const sum = vec3(0).toVar();
    Loop({ start: int(0), end: int(this.lampCount), name: "lamp" }, ({ lamp }: { lamp: N }) => {
      const place = this.places.element(lamp).toVar(), to = place.xyz.sub(eye).toVar(), mid = dot(to, dir).toVar(), miss = max(dot(to, to).sub(mid.mul(mid)), 0).toVar();
      // Only the inner part of a lamp's reach glows visibly, or every flower would sit in a ball of chalk.
      const core = place.w.mul(0.4).toVar();
      If(miss.lessThan(core), () => {
        const half = sqrt(core.sub(miss)), a = clamp(mid.sub(half), 0, end), b = clamp(mid.add(half), 0, end), d = sqrt(miss.add(1)).toVar();
        // Air near a flame takes the colour of the flame, deeper than the light on a wall: thin pale light over violet air would only be mud.
        const own = this.colors.element(lamp).toVar(), flame = pow(own.xyz.div(own.w.max(1e-3)), vec3(1.9)).mul(own.w);
        sum.addAssign(flame.mul(LAMP_CORE * HALO).mul(pow(miss.div(core).oneMinus(), 7)).mul(atan(b.sub(mid).div(d)).sub(atan(a.sub(mid).div(d))).div(d)));
      });
    });
    return sum.mul(this.share);
  }

  // ---- Each frame -------------------------------------------------------------------------------------------------

  /** Off: no tracing and no lamp rays; the flood-fill light takes over. */
  set enabled(on: boolean) { if (on === this.active) return; this.active = on; this.dark(); }
  /** Light and lamps are found anew from here. */
  private dark(): void { this.lit = 0; this.share.value = 0; this.lampCount.value = 0; this.lampSeen = -1; }

  update(eye: THREE.Vector3, dt: number): void {
    const { world, renderer } = this.ctx;
    if (!world || !this.active) return;
    const o = this.occupancy;
    if (o.enter(world)) { this.dark(); this.boxes = []; }
    const first = !o.settled;
    o.follow(world, eye.x, eye.z, first ? 9 : 1);
    if (!o.settled) return;
    o.findEdits(world, eye.x, eye.y, eye.z, this.frame, (x, y, z) => this.touch(x, y, z));
    for (const { start, count } of o.takeRanges()) {
      this.maskData.addUpdateRange(start * 2, count * 2); this.idData.addUpdateRange(start * 16, count * 16);
      this.maskData.needsUpdate = this.idData.needsUpdate = true;
    }
    this.window.value.set(o.origin.x, o.origin.z);
    this.base.value.set(Math.floor(eye.x) - GX / 2, Math.min(SPAN - GY, Math.max(0, Math.floor(eye.y) - GY / 2)), Math.floor(eye.z) - GZ / 2);
    this.middle.value.set(this.base.value.x + GX / 2, this.base.value.y + GY / 2, this.base.value.z + GZ / 2);
    if (o.lampVersion !== this.lampSeen || this.lampFrom.distanceToSquared(eye) > 4) {
      this.lampSeen = o.lampVersion; this.lampFrom.copy(eye);
      const list = o.nearestLamps(eye.x, eye.y, eye.z, LAMPS); this.lampCount.value = list.length;
      list.forEach((l, i) => { // As far as the lamp's level carries in the game, not a step further.
        const top = Math.max(l.r, l.g, l.b), reach = 1 + 15 * top ** (1 / 2.2); this.lampPlaces[i].set(l.x, l.y, l.z, reach * reach); this.lampColors[i].set(l.r, l.g, l.b, top);
      });
    }
    this.noticeJump(eye);
    this.frame++; this.hurry.value = this.lit < SLICES * 4 ? 0.6 : 0; this.rays.value = raysFor(this.lit, this.boxes.length);
    for (let n = this.lit < SLICES * 4 ? 4 : 1; n > 0; n--) this.runSlice();
    const box = this.boxes[0];
    if (box) { this.boxAt.value.set(box.x, box.y, box.z); renderer.compute(this.box); if (--box.left <= 0) this.boxes.shift(); else this.boxes.push(this.boxes.shift()!); }
    this.share.value = this.lit < SLICES * 2 ? 0 : Math.min(1, (this.share.value as number) + Math.max(dt, 0.016) * 2.5);
  }
  /** Cells keep light for seconds. After sleep, fast travel or a change of world that light is wrong: start over. */
  private noticeJump(eye: THREE.Vector3): void {
    const c = this.sky.lightColor.value as THREE.Vector3, u = this.sky.up.value as THREE.Vector3, level = c.x + c.y + c.z + (u.x + u.y + u.z) * 4 + 0.02;
    if (this.level > 0 && (level > this.level * 1.3 || level < this.level / 1.3 || this.was.distanceToSquared(eye) > 24 * 24)) { this.lit = 0; this.share.value = 0; }
    this.level = level; this.was.copy(eye);
  }
  private runSlice(): void {
    const p = [0, 10, 5, 15, 3, 9, 6, 12, 1, 11, 4, 14, 2, 8, 7, 13][this.lit++ % SLICES];
    this.phase.value.set(p & 3, (p >> 2) & 1, (p >> 3) & 1); this.seed.value = (this.lit * 7) % 8191;
    this.ctx.renderer.compute(this.slice);
  }
  /** A square of ground was rebuilt: look there first for blocks that changed. */
  rebuilt(x: number, z: number, size: number): void { if (this.active) this.occupancy.rebuilt(x, z, size); }
  /** Something changed at a block: relight around it for a while. */
  touch(x: number, y: number, z: number): void {
    const half = BOX / 2, near = this.boxes.find((b) => Math.abs(b.x + half - x) < 4 && Math.abs(b.y + half - y) < 4 && Math.abs(b.z + half - z) < 4);
    if (near) near.left = 18; else { this.boxes.push({ x: x - half, y: y - half, z: z - half, left: 18 }); if (this.boxes.length > 4) this.boxes.shift(); }
  }

  /** Builds the compute pipelines before play. */
  async warm(): Promise<void> { for (const node of [this.slice, this.box]) { await this.ctx.renderer.computeAsync(node); await this.ctx.breathe(); } this.lit = 0; }
  get bytes(): number { return this.occupancy.masks.byteLength + this.occupancy.ids.byteLength + CELLS * 52 + GX * ROW * 6 * GZ * 8; }
  dispose(): void { this.light.dispose(); this.slice.dispose(); this.box.dispose(); }
}
