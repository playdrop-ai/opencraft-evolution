/** The blocks around the camera on the graphics card, and the walk of a ray through them. */
import * as THREE from "three/webgpu";
import { BLOCKS } from "../../../content/blocks";
import { BRICKS, HIGH, LOW, MATTERS, SHAPES, SHARED, SPAN, opens, type Occupancy } from "./occupancy";
import { SKIN, shapeLines } from "./true-shapes";
import { Break, Fn, If, Loop, abs, clamp, dot, float, floor, fract, int, ivec2, ivec3, max, min, mix, select, step, storage, uint, uniform, uvec2, uvec3, vec3, vec4, type N } from "./tsl";

/** How far a ray of soft light looks, in metres. */
export const REACH = 52;
/** A glowing block is shown by a few bright crystals, but the tracer sees one even face: this makes up for the difference. */
const SEAM = 4.6;
/** What the skin of a lava lake sends out as radiance: the mean of its bright cracks and its dark crust. */
const LAVA = [4.06, 0.588, 0.0252];
/** The same for the whole depth of a glowing spring, which rays pass through. */
export const SPRING = [0.07, 1.54, 1.33] as const;
/** Share of the light that finds its way between the leaves of one block. */
const GAPS = 0.52;
/**
 * Marks in the table, in the last number of a line: a plant, whose foot shades the ground it stands on; a block that fills half its cell, or some other part
 * of it; a door or an open hatch by the side its leaf stands on, one after the other as `facing` counts them; and a fence, a wall or a gate, which only the light of a lamp cannot pass.
 * From the third on they have a shape of their own.
 */
const PLANT = 2, LOWER = 3, UPPER = 4, PART = 5, LEAF = 6, FRAME = 10;
/** Lines of the table for each kind of matter, two for each side. The last numbers of the third to the fifth tell of its true shape: `first`, `beside` and `turns` in true-shapes.ts. */
const LINES = 6, FIRST = 2, BESIDE = 3, TURNS = 4;

export class Tracer {
  readonly window = uniform(new THREE.Vector2());
  private readonly maskData: THREE.StorageBufferAttribute;
  private readonly idData: THREE.StorageBufferAttribute;
  private readonly masks: N; private readonly ids: N; private readonly table: N;

  constructor(private readonly blocks: Occupancy, mean: Float32Array) {
    this.maskData = new THREE.StorageBufferAttribute(blocks.masks, 2); this.idData = new THREE.StorageBufferAttribute(blocks.ids, 1);
    this.masks = storage(this.maskData, "uvec2", blocks.masks.length / 2).toReadOnly(); this.ids = storage(this.idData, "uint", BRICKS * 16).toReadOnly();
    const table = matterTable(mean);
    this.table = storage(new THREE.StorageBufferAttribute(table, 4), "vec4", table.length / 4).toReadOnly();
  }

  /** Sends what changed to the graphics card. */
  upload(): void {
    for (const { start, count } of this.blocks.takeRanges()) {
      this.maskData.addUpdateRange(start * 2, count * 2); this.idData.addUpdateRange(start * 16, count * 16);
      this.maskData.needsUpdate = this.idData.needsUpdate = true;
    }
    if (this.blocks.takeRoofs()) { this.maskData.addUpdateRange(BRICKS * 2, this.blocks.masks.length - BRICKS * 2); this.maskData.needsUpdate = true; }
    this.window.value.set(this.blocks.origin.x, this.blocks.origin.z);
  }

  private brick(w: N): N { return w.z.shiftRight(2).mul(32).add(w.x.shiftRight(2)).mul(32).add(w.y.shiftRight(2)); }
  private bit(w: N): N { return w.x.bitAnd(3).bitOr(w.z.bitAnd(3).shiftLeft(2)).bitOr(w.y.bitAnd(3).shiftLeft(4)); }
  private matter(brick: N, bit: N): N { return this.ids.element(brick.mul(16).add(bit.shiftRight(2))).shiftRight(bit.bitAnd(3).mul(8)).bitAnd(255); }

  /**
   * Walks a ray through the blocks. Written out at each use: as a shared shader function three binds its buffers only for the first program that
   * uses it. The cell a ray starts in never stops it: whoever stands beside half a block is not inside it. Only the leaf of a door or of an open hatch does. Returns vec4(metres, axis 0-2,
   * matter, 1 when something was hit); where nothing was, the metres tell how far the ray got.
   */
  readonly march: N = Fn(([from, toward, reach, chance]: [N, N, N, N]) => this.walk(from, toward, reach, chance, null));
  /**
   * The same for a ray that looks for a lamp. It meets everything in its true shape, in the first cell as well, and whole blocks as far as `reach`. `flame`: the way from the start to the
   * middle of the flame, and how far off the spot of it is that the ray aims at: see `aimed`. True shapes are asked all the way to there. With 0 for that it is a ray like all others. Only the
   * fourth number of the answer means anything here.
   */
  readonly seek: N = Fn(([from, toward, reach, chance, flame]: [N, N, N, N, N]) => this.walk(from, toward, reach, chance, flame));

  private walk(from: N, toward: N, reach: N, chance: N, flame: N | null): N {
    // Every choice between two vectors is arithmetic here. three's `select` asks one question for all three parts (it wraps the
    // answer in `all()`), and with that a ray never left the first four blocks and took every room for open sky.
    const d = toward.add(step(abs(toward), vec3(1e-5)).mul(2e-5)).toVar(), inv = vec3(1).div(d).toVar(), up = step(vec3(0), d).toVar();
    const cell = ivec3(floor(from)).toVar(), t = float(0).toVar(), axis = int(0).toVar(), out = vec4(0).toVar(), dice = float(chance).toVar();
    const w0 = ivec3(int(this.window.x), int(0), int(this.window.y)).toVar(), last = (flame ? max(reach, abs(flame.w)) : float(reach)).toVar();
    Loop({ start: int(0), end: int(84), name: "m" }, ({ m }: { m: N }) => {
      const local = cell.sub(w0);
      If(t.greaterThan(last).or(local.x.lessThan(int(0))).or(local.y.lessThan(int(0))).or(local.z.lessThan(int(0))).or(local.x.greaterThanEqual(int(SPAN))).or(local.y.greaterThanEqual(int(SPAN))).or(local.z.greaterThanEqual(int(SPAN))), () => { Break(); });
      const w = uvec3(cell.bitAnd(ivec3(SPAN - 1))).toVar(), brick = this.brick(w).toVar(), mask = this.masks.element(brick).toVar(), size = select(mask.x.bitOr(mask.y).equal(0), int(4), int(1)).toVar();
      const base = select(size.equal(int(4)), cell.bitAnd(ivec3(-4)), cell).toVar(), at = vec3(base).add(up.mul(float(size))).sub(from).mul(inv).toVar(), next = min(at.x, min(at.y, at.z)).toVar();
      If(size.equal(int(1)), () => {
        const bit = this.bit(w).toVar(), word = select(bit.lessThan(32), mask.x, mask.y);
        If(word.shiftRight(bit.bitAnd(31)).bitAnd(1).notEqual(0), () => {
          const id = this.matter(brick, bit).toVar(), kind = this.table.element(id.mul(LINES).add(1)).w.toVar(), begins = int(m).equal(int(0)).toVar();
          const leaf = kind.greaterThan(LEAF - 0.5).and(kind.lessThan(FRAME - 0.5)), own = flame ? leaf.or(abs(flame.w).greaterThan(0).and(kind.greaterThan(LOWER - 0.5))) : leaf;
          If(own, () => {
            const near = this.pierced(id, cell, from, inv, last, begins, flame).toVar();
            // It is told by the side where the ray came into the cell, for that is where a face keeps its light. In the first cell there is no such side, and the leaf itself has to do.
            If(near.greaterThan(0), () => { out.assign(vec4(select(begins, near, t), select(begins, select(kind.lessThan(LEAF + 1.5), float(0), float(2)), float(axis)), float(id), 1)); Break(); });
          }).ElseIf(begins.not().and(t.lessThanEqual(reach)).and(kind.lessThan(FRAME - 0.5)), () => {
            dice.assign(fract(dice.mul(7.31).add(0.618)));
            If(kind.greaterThan(LOWER - 0.5).and(kind.lessThan(UPPER + 0.5)), () => {
              // Half a cell is met from the side, or on its cut face.
              const way = select(kind.lessThan(LOWER + 0.5), float(1), float(-1)).toVar(), cut = float(cell.y).add(0.5).toVar();
              If(from.y.add(d.y.mul(t)).sub(cut).mul(way).lessThan(0), () => { out.assign(vec4(t, float(axis), float(id), 1)); Break(); });
              // Not where the ray ends in the free half before it gets there.
              If(from.y.add(d.y.mul(next)).sub(cut).mul(way).lessThan(0).and(cut.sub(from.y).mul(inv.y).lessThanEqual(reach)), () => { out.assign(vec4(cut.sub(from.y).mul(inv.y), 1, float(id), 1)); Break(); });
            }).ElseIf(dice.greaterThanEqual(this.table.element(id.mul(LINES)).w), () => { out.assign(vec4(t, float(axis), float(id), 1)); Break(); });
          });
        });
      });
      axis.assign(select(at.x.lessThan(at.y), select(at.x.lessThan(at.z), int(0), int(2)), select(at.y.lessThan(at.z), int(1), int(2)))); t.assign(next);
      const beside = clamp(ivec3(floor(from.add(d.mul(t)))), base, base.add(size.sub(1))), jump = base.add(ivec3(mix(vec3(-1), vec3(float(size)), up)));
      cell.assign(ivec3(mix(vec3(beside), vec3(jump), axisOf(axis))));
    });
    return mix(vec4(min(t, reach), 0, 0, 0), out, out.w);
  }
  /** How far off a ray meets the true shape of what stands in a cell, or 0. Only asked where there is one, so all others pay nothing for it. `meets` in true-shapes.ts is the same in plain code. */
  private pierced(id: N, cell: N, from: N, inv: N, last: N, begins: N, flame: N | null): N {
    const met = float(0).toVar(), least = select(begins, float(SKIN), float(-SKIN)).toVar(), body = int(this.table.element(id.mul(LINES).add(FIRST)).w).toVar(), off = vec3(cell).sub(from).toVar();
    // A leaf looks the same whatever stands beside it, and a ray of soft light asks for nothing else.
    if (flame) { const turns = int(this.table.element(id.mul(LINES).add(TURNS)).w).toVar(); If(turns.greaterThan(int(0)), () => { body.addAssign(this.links(cell, turns)); }); }
    const head = this.table.element(body).toVar();
    Loop({ start: int(0), end: int(head.y), name: "piece" }, ({ piece }: { piece: N }) => {
      const line = int(head.x).add(int(piece).mul(int(2))).toVar(), low = this.table.element(line).xyz.add(off).toVar(), high = this.table.element(line.add(int(1))).xyz.add(off).toVar();
      const a = low.mul(inv).toVar(), b = high.mul(inv).toVar(), n = min(a, b).toVar(), f = max(a, b).toVar(), near = max(n.x, max(n.y, n.z)).toVar(), far = min(f.x, min(f.y, f.z)).toVar();
      If(near.greaterThan(least).and(near.lessThan(far)).and(near.lessThan(last)), () => {
        const hides = float(1).toVar();
        // The ball of a flame can reach into a door or a post close by, and then a ray may aim at a spot in there. Whether that hides the flame is up to its middle: not from the side it burns on,
        // and from the other side always. A box that has the middle in it hides nothing. An opening is no ball: whatever lies over a spot of it shuts that spot.
        if (flame) If(flame.w.greaterThan(0).and(far.greaterThanEqual(last)), () => {
          const way = flame.xyz.add(step(abs(flame.xyz), vec3(1e-5)).mul(2e-5)).toVar(), p = low.div(way).toVar(), q = high.div(way).toVar(), i = min(p, q).toVar(), o = max(p, q).toVar(), enters = max(i.x, max(i.y, i.z)), leaves = min(o.x, min(o.y, o.z)).toVar();
          hides.assign(select(enters.lessThan(leaves).and(leaves.greaterThan(0)).and(leaves.lessThan(1)), float(1), float(0)));
        });
        If(hides.greaterThan(0.5), () => { met.assign(max(near, SKIN)); Break(); });
      });
    });
    return met;
  }
  /** How a fence, a wall or a stair turns with those beside it, as `linksAt` in the world tells it: they are asked here and now, so nothing has to be kept or brought up to date. */
  private links(cell: N, turns: N): N {
    // A byte for each of the four sides.
    const all = uint(0).toVar(), out = int(0).toVar();
    Loop({ start: int(0), end: int(4), name: "side" }, ({ side }: { side: N }) => {
      const s = int(side).toVar(), way = int(1).sub(s.bitAnd(int(1)).mul(int(2))).toVar(), x = select(s.lessThan(int(2)), way, int(0)), z = select(s.lessThan(int(2)), int(0), way);
      const w = uvec3(cell.add(ivec3(x, int(0), z)).bitAnd(ivec3(SPAN - 1))).toVar(), beside = this.table.element(this.matter(this.brick(w), this.bit(w)).mul(LINES).add(BESIDE)).w;
      all.assign(all.bitOr(uint(beside).shiftLeft(uint(s.mul(int(8))))));
    });
    If(turns.lessThan(int(3)), () => {
      // The sides toward which a fence or a wall reaches. Each of the two has a bit of its own for x and for z.
      const kind = turns.sub(int(1)).mul(int(2)).toVar();
      for (let s = 0; s < 4; s++) out.assign(out.bitOr(int(all.shiftRight(uint(kind.add(int(s * 8 + (s >> 1))))).bitAnd(uint(1)).shiftLeft(uint(s)))));
    }).Else(() => {
      // The corner of a stair: `stairCorner` in the world. One in line with it, on the side where the other one looks from, keeps it straight.
      const own = turns.sub(int(2)).toVar(), look = own.sub(int(1)).toVar(), stair = (s: N): N => int(all.shiftRight(uint(s.mul(int(8)).add(int(4)))).bitAnd(uint(15)));
      const across = (c: N): N => c.greaterThan(int(0)).and(c.sub(int(1)).bitXor(look).bitAnd(int(6)).equal(int(2))), facing = (c: N): N => c.sub(int(1)).bitAnd(int(3));
      const front = stair(look.bitAnd(int(3))).toVar(), back = stair(look.bitAnd(int(3)).bitXor(int(1))).toVar();
      const outer = across(front).and(stair(facing(front).bitXor(int(1))).notEqual(own)), inner = across(back).and(stair(facing(back)).notEqual(own));
      out.assign(select(outer, facing(front).bitAnd(int(1)).add(int(1)), select(inner, facing(back).bitAnd(int(1)).add(int(3)), int(0))));
    });
    return out;
  }

  /** What stands in a cell: uvec2(matter, 1 when some ray may stop at it). Only asked close to the camera, so the window is not checked. See `stops` for soft light. */
  at(cell: N): N {
    const w = uvec3(cell.bitAnd(ivec3(SPAN - 1))).toVar(), brick = this.brick(w).toVar(), mask = this.masks.element(brick), bit = this.bit(w).toVar();
    return uvec2(this.matter(brick, bit), select(bit.lessThan(32), mask.x, mask.y).shiftRight(bit.bitAnd(31)).bitAnd(1));
  }
  /** 1 where nothing but air and leaves stands over a point. A ray that leaves the window ends right on its border, and has to ask the last column before it, not the first one of the far side. */
  underSky(p: N): N {
    const w0 = ivec2(int(this.window.x), int(this.window.y)), c = clamp(ivec2(int(floor(p.x)), int(floor(p.z))).sub(w0), ivec2(0), ivec2(SPAN - 1)).add(w0).bitAnd(ivec2(SPAN - 1)).toVar(), column = uvec2(c).y.mul(SPAN).add(uvec2(c).x).toVar(), word = this.masks.element(column.shiftRight(3).add(BRICKS)).toVar();
    return step(float(select(column.bitAnd(4).equal(0), word.x, word.y).shiftRight(column.bitAnd(3).mul(8)).bitAnd(255)), p.y);
  }

  /** What a ray met: the way that face looks, its number as in `LOOKS`, and the line of its colours. */
  met(hit: N, dir: N): { normal: N; look: N; line: N } {
    const axis = int(hit.y).toVar(), on = axisOf(axis).toVar(), down = dot(dir, on).greaterThan(0).toVar(), normal = on.mul(select(down, float(-1), float(1))).toVar();
    return { normal, look: axis.mul(2).add(select(down, int(1), int(0))).toVar(), line: int(hit.z).mul(3).add(select(axis.equal(int(1)), select(down, int(2), int(1)), int(0))).toVar() };
  }
  /** Share of light the face gives back, by colour. */
  albedo(line: N): N { return this.table.element(line.mul(2)).xyz; }
  /** Radiance it sends out by itself. */
  own(line: N): N { return this.table.element(line.mul(2).add(1)).xyz; }
  /** The same for whatever stands in a cell, as `at` tells it. */
  ownOf(matter: N): N { return this.table.element(int(matter).mul(6).add(1)).xyz; }
  private mark(matter: N): N { return this.table.element(int(matter).mul(6).add(1)).w; }
  /** 1 where what `at` found is in the way of soft light, 0 where that passes it: through air, and through a fence, a wall and a gate as well. */
  stops(found: N): N { return float(found.y).mul(step(this.mark(found.x), FRAME - 0.5)); }
  isPlant(matter: N): N { const mark = this.mark(matter); return mark.greaterThan(PLANT - 0.5).and(mark.lessThan(PLANT + 0.5)); }
  /** Whether rays find a way through it here and there: a crown. */
  isCrown(matter: N): N { return this.table.element(int(matter).mul(6)).w.greaterThan(0); }
  /**
   * How what `at` found fills its cell. `whole`: 1 for a full block. `part`: 1 for stairs or a chest, which fill some of it. `leaf`: the side that is shut, as a direction, where the
   * leaf of a door stands or a slab fills half of the cell. The half counts double: from the middle of what is left free it is only half as far as the sides of the cell, so
   * more of the rays from there end on it.
   */
  fills(found: N): { whole: N; part: N; leaf: N } {
    const mark = select(found.y.equal(1), this.mark(found.x), float(-1)).toVar(), between = (low: number, high: number): N => step(low - 0.5, mark).mul(step(mark, high + 0.5));
    const side = int(mark.add(0.5)).sub(int(LEAF)).toVar(), door = select(side.greaterThanEqual(int(0)).and(side.lessThan(int(4))), float(side.bitAnd(1)).mul(-2).add(1), float(0)).toVar(), first = step(float(side), 1.5).toVar();
    return { whole: between(0, LOWER - 1), part: between(PART, PART), leaf: vec3(door.mul(first), between(LOWER, UPPER).mul(mark.sub((LOWER + UPPER) / 2)).mul(4), door.mul(first.oneMinus())) };
  }

  /**
   * Metres that a place has to go `way` until it is out of the leaf, the slab, the hatch or the bed in its cell, or 0 where it is not inside of one or right on its skin. `found`: as `at` tells it.
   * `off`: the place, from the low corner of the cell. Each of these is a single box.
   */
  depth(found: N, off: N, way: N): N {
    const deep = float(0).toVar(), mark = this.mark(found.x).toVar();
    If(found.y.equal(1).and(mark.greaterThan(LOWER - 0.5)).and(mark.lessThan(FRAME - 0.5)).and(abs(mark.sub(PART)).greaterThan(0.5)), () => {
      const line = int(this.table.element(int(this.table.element(int(found.x).mul(LINES).add(FIRST)).w)).x).toVar(), low = this.table.element(line).xyz.sub(0.002).toVar(), high = this.table.element(line.add(int(1))).xyz.add(0.002).toVar(), out = min(off.sub(low), high.sub(off)).toVar();
      If(min(out.x, min(out.y, out.z)).greaterThan(0), () => {
        const w = way.add(step(abs(way), vec3(1e-5)).mul(2e-5)).toVar(), d = mix(low, high, step(vec3(0), w)).sub(off).div(w).toVar(); deep.assign(min(d.x, min(d.y, d.z)));
      });
    });
    return deep;
  }

  get bytes(): number { return this.blocks.masks.byteLength + this.blocks.ids.byteLength; }
}

/** The fourth number of a `flame` for `seek`: metres to the spot that is aimed at, below 0 where the lamp is the opening of an oven or a gourd (`shape` as `pastFoot` in relight.ts has it). */
export const aimed = (far: N, shape: N): N => select(shape.lessThan(0), far.negate(), far);

/** (1,0,0), (0,1,0) or (0,0,1). */
export const axisOf = (axis: N): N => vec3(select(axis.equal(int(0)), float(1), float(0)), select(axis.equal(int(1)), float(1), float(0)), select(axis.equal(int(2)), float(1), float(0)));

/**
 * Colours for each side of each kind of matter: three of what it gives back and the share of rays it lets pass, three of what it sends out and a mark.
 * Only crowns let rays pass. Whatever else is thin, a wall of wool above all, is a wall. Behind all of them come the boxes of what has a shape of its own.
 */
export function matterTable(mean: Float32Array): Float32Array {
  const bodies = shapeLines(SHAPES, MATTERS.length * LINES), table = new Float32Array(MATTERS.length * 24 + bodies.length); table.set(bodies, MATTERS.length * 24);
  MATTERS.forEach((m, i) => {
    const b = BLOCKS[m.block], first = m.block * 24;
    table.set(mean.subarray(first, first + 24), i * 24);
    // Small lamps and what grows are traced one by one, so the volume must not count them again.
    const own: readonly number[] | null = m.cold || opens(b.id) || b.shape === "plant" || b.shape === "crop" || b.shape === "lamp" || b.shape === "torch" || b.shape === "station" ? [0, 0, 0] : b.key === "lava" ? LAVA : b.key === "glowspring" ? SPRING : null;
    for (let side = 0; side < 3; side++) {
      const at = i * 24 + side * 8;
      table[at + 3] = b.family === "leaf" ? GAPS : 0; table[at + 7] = m.leaf >= 0 ? LEAF + m.leaf : m.body === LOW ? LOWER : m.body === HIGH ? UPPER : m.body === SHARED ? PART : SHAPES.first[i] >= 0 ? FRAME : b.shape === "plant" ? PLANT : 0;
      for (let c = 0; c < 3; c++) table[at + 4 + c] = own ? own[c] : table[at + 4 + c] * SEAM;
    }
    // Both numbers are the same on all three sides, and only those of the first are ever read.
    for (const [line, value] of [[FIRST, SHAPES.first[i] < 0 ? 0 : MATTERS.length * LINES + SHAPES.first[i]], [BESIDE, SHAPES.beside[i]], [TURNS, SHAPES.turns[i]]]) table[i * 24 + line * 4 + 3] = value;
  });
  return table;
}
