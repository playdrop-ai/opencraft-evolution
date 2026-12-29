/**
 * The skin of the land for looks that draw it with shapes of their own: every open side of a natural block, every open
 * leaf block and every plant of a region, one record each. It is made together with the region mesh from the same cells,
 * so the two always agree, also across the border of a region, where the main thread may not know the neighbours yet.
 *
 * Open side of a natural block, twelve words:
 *  0: x bits 0-4 | z bits 5-9 | y bits 10-17 | face bits 18-20 | bit 21 nothing but plants stands on it | bit 22 sees the sky | region along x and z, four
 *     bits each from bit 23, counted from eight: 8 here, other numbers only in lists that a look makes from several regions
 *  1: block bits 0-9 | corner shade, two bits each from bit 10 | matter bits 18-22 | mineral bits 23-25 | a trunk that lies: bit 26 along x, bit 27 along z |
 *     bit 28 a layer of snow lies on the block | bit 29 wood that still grows: leaves are near it | the mineral goes on beyond the edge: bit 30 at -u, bit 31 at +u
 *  2: light of corners 0 and 1      3: light of corners 2 and 3
 *  4: which of the 27 cells around are full, x fastest, then y, then z
 *  5: how far the surface may give way at the eight corners of the block, four bits each, x fastest, then y, then z: 0..7, 0 where something made by
 *     hand touches, and 8 more where the corner lies at the top of still water, which has to find the shore where it expects it
 *  6: matter of the neighbours in the plane of the side, as it is seen there: the walls of a block of grass are earth. Five bits each: (-u,-v) (0,-v) (+u,-v) (-u,0) (+u,0) (-u,+v)
 *  7: the last two (0,+v) (+u,+v) bits 0-9 | how it breaks at the eight corners, two bits each from bit 10 | exposed edges bits 26-29 | the mineral goes on: bit 30 at -v, bit 31 at +v; on the sides of a trunk bit 30 says that it
 *     stands on earth here
 *  8 to 11: where the four corners go when the land is seen as one body (body.ts): (0,0) (1,0) (1,1) (0,1) along u and v
 * Open leaf block, four words:
 *  0: x | z << 5 | y << 10 | kind << 18 | open sides, one bit a face, from bit 20 | bit 26 snow lies on it
 *  1: light bits 0-15 | way out of the crown, five bits an axis from bit 16
 *  2: which of the 27 cells around hold leaves      3: open sides around it, a measure of how thin the crown is here
 * Plant, two words:
 *  0: x | z << 5 | y << 10 | kind << 18 | bit 22 the same plant above | bit 23 the same below | matter below bits 24-28 | bit 29 the fifth bit of the kind (see plantKind)
 *  1: light bits 0-15 | how much higher the ground stands there when the land is seen as one body, bits 16-21, 32: as the block, `STANDS` steps to a metre | crop age in bits 22-24
 */
import { BLOCK } from "../content/blocks";
import { HEIGHT } from "../contract";
import { OPAQUE } from "./blockinfo";
import { facingOf } from "./variants";
import { KIND, STILL, countsOf, goesOf, stuck, type Form } from "./body";
import { BARK, LEAVES, MATTER, MATTERS, ORE, PLANTS, SOFT, SPLIT, WALL, plantOf } from "./matter";

export interface LandSkin {
  /** Records of sides that see the sky come first; `open` says how many. */
  ground: Uint32Array; open: number;
  leaves: Uint32Array; plants: Uint32Array;
  /** Sides in the opaque and the cutout bucket that belong to things made by hand. */
  built: number; cut: number;
  /** Flat ladder cards in the cutout bucket. Detailed looks can give them thickness. */
  ladders?: number;
  /** Light fixtures in the actual mesh. Pairs of local x | z << 5 | y << 10 and block state. */
  fixtures?: Uint32Array;
}
/** "This region" in the first word of an open side. */
export const HERE = (8 << 23) | (8 << 27);
/** Steps to a metre in which a plant is told how much the ground under it has moved: up to 0.8 m down and up. */
export const STANDS = 40;
export const GROUND_WORDS = 12, LEAF_WORDS = 4, PLANT_WORDS = 2;

const SNOW_LAYER = BLOCK.snow_layer ?? -1, SNOW = MATTERS.indexOf("snow");
/** Bit 0 of a snow layer in a mesh: natural ground or leaves below carry the snow themselves in looks that draw the skin. */
export const V_ON_LAND = 1;
export const onLand = (below: number): boolean => MATTER[below & 1023] !== 0 || LEAVES[below & 1023] !== 0;
/** Corners of a block that belong to each of its sides, one bit each. */
const CORNERS = [0b10101010, 0b01010101, 0b11001100, 0b00110011, 0b11110000, 0b00001111];
// A ladder pins the four corners on its support, never the four on the
// other side of the gap. These masks are all greater than the cell kinds 0..3.
const LADDER = [CORNERS[0], CORNERS[1], CORNERS[4], CORNERS[5]];
const SUPPORT = new Int8Array(256);
// In the 3 x 3 x 3 neighbourhood a stride of one runs along X, nine along Z.
for (const [direction, offset] of [-1, 1, -9, 9].entries()) SUPPORT[LADDER[direction]] = offset;
const five = (v: number): number => Math.round((v * 0.5 + 0.5) * 31);

/** Kind of plant in the first word of its record. */
export const cropAge = (lightWord: number): number => (lightWord >>> 22) & 7;
export const plantKind = (word: number): number => ((word >>> 18) & 15) | (((word >>> 29) & 1) << 4);

class Words {
  private data = new Uint32Array(4096 * 8);
  n = 0;
  room(k: number): Uint32Array { if (this.n + k > this.data.length) { const b = new Uint32Array(this.data.length * 2); b.set(this.data); this.data = b; } return this.data; }
  copy(): Uint32Array { return this.data.subarray(0, this.n); }
}

export interface Padded { blocks: Uint16Array; light: Uint16Array; width: number; size: number; maxY: number }
/** Fills `ao` and `light` for a side whose front cell is `front`. */
export interface Shader { shade(front: number, us: number, vs: number): number; light: Uint16Array; masks(at: number, step: number, us: number, vs: number, id: number): number }

export class SkinBuilder {
  private readonly sky = new Words();
  private readonly deep = new Words();
  private readonly leaves = new Words();
  private readonly plants = new Words();
  private readonly near = new Uint8Array(27);
  private readonly body8 = new Uint32Array(8);

  build(p: Padded, s: Shader, body: Form): Omit<LandSkin, "built" | "cut"> {
    for (const w of [this.sky, this.deep, this.leaves, this.plants]) w.n = 0;
    const { blocks, width: W, size, maxY } = p, LAYER = W * W, step = [1, -1, LAYER, -LAYER, W, -W], top = Math.min(maxY, HEIGHT - 1);
    for (let y = 0; y <= top; y++) for (let z = 0; z < size; z++) {
      let at = (y + 1) * LAYER + (z + 1) * W + 1;
      for (let x = 0; x < size; x++, at++) {
        const id = blocks[at] & 1023;
        if (id === 0) continue;
        if (MATTER[id]) {
          let open = 0;
          for (let f = 0; f < 6; f++) if (!OPAQUE[blocks[at + step[f]] & 1023]) open |= 1 << f;
          if (open) this.sides(p, s, body, at, id, x, y, z, open, step);
        } else if (LEAVES[id]) this.leaf(p, at, id, x, y, z, step);
        else if (PLANTS[id]) this.plant(p, body, at, id, x, y, z, LAYER);
      }
    }
    const ground = new Uint32Array(this.sky.n + this.deep.n); ground.set(this.sky.copy()); ground.set(this.deep.copy(), this.sky.n);
    return { ground, open: this.sky.n / GROUND_WORDS, leaves: this.leaves.copy().slice(), plants: this.plants.copy().slice() };
  }

  private sides(p: Padded, s: Shader, body: Form, at: number, id: number, x: number, y: number, z: number, open: number, step: number[]): void {
    const { blocks, light, width: W } = p, LAYER = W * W, { near, body8 } = this;
    let full = 0, green = 0;
    for (let dz = -1, i = 0; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++, i++) {
      const state = blocks[at + dx + dy * LAYER + dz * W], n = state & 1023, k = n === BLOCK.ladder ? LADDER[facingOf(state)] : stuck(state) ? 0 : KIND[n];
      near[i] = k; green |= LEAVES[n]; if (k === 1 || k === 2) full |= 1 << i;
    }
    let soft = 0, split = 0, needed = 0; for (let f = 0; f < 6; f++) if (open & (1 << f)) needed |= CORNERS[f];
    for (let c = 0; c < 8; c++) {
      let sum = 0, hard = 0, count = 0, ground = false, fixed = false, water = false, laid = false, lit = 0;
      for (let o = 0; o < 8; o++) {
        const dx = (c & 1) + (o & 1) - 1, dy = ((c >> 1) & 1) + ((o >> 1) & 1) - 1, dz = ((c >> 2) & 1) + ((o >> 2) & 1) - 1, j = dx + 1 + (dy + 1) * 3 + (dz + 1) * 9, k = near[j]; lit |= light[at + dx + dy * LAYER + dz * W];
        // o indexes the cells at a corner. On the back of a +X ladder,
        // for example, the ladder is the neighbour on the positive X side.
        if (k === 2 || (k > 3 && (k & (1 << o)) && near[j + SUPPORT[k]] === 1)) fixed = true;
        else if (k === 3) { if (!((o >> 1) & 1) && near[dx + 1 + (dy + 2) * 3 + (dz + 1) * 9] !== 3) water = true; } else if (k === 1) { const n = blocks[at + dx + dy * LAYER + dz * W] & 1023; sum += SOFT[n]; hard += SPLIT[n]; if (SPLIT[n] === 2) laid = true; if (!BARK[n]) ground = true; count++; }
      }
      // Every block that shares this corner works out the same number, or the skin would tear.
      if (!fixed && count) {
        soft |= (Math.round((sum / count) * (7 / 15)) | (water ? 8 : 0)) << (c * 4);
        // 2 stands for the beds of sandstone. Soil (1) on rock (3) has that mean too and lies in no beds: there the one counts of which there is more.
        const even = Math.round(hard / count); split |= (even !== 2 || laid ? even : hard >= count * 2 ? 3 : 1) << (c * 2);
      }
      // Nobody sees the shape of a cave without any light: it is worked out when the first torch burns there.
      body8[c] = needed & (1 << c) && ground && lit ? body.corner(x + (c & 1), y + ((c >> 1) & 1), z + (c >> 2)) : STILL;
    }
    const bark = BARK[id], snowy = (cell: number): boolean => (blocks[cell + LAYER] & 1023) === SNOW_LAYER, cover = snowy(at), matter = MATTER[id], lies = bark ? (blocks[at] >> 10) & 3 : 0;
    const under = blocks[at - LAYER] & 1023, foot = bark && !lies && MATTER[under] && !BARK[under] ? 1 : 0;
    const flags = ((lies === 1 ? 1 : lies === 2 ? 2 : 0) << 26) | (cover ? 1 << 28 : 0) | (bark && green ? 1 << 29 : 0);
    for (let f = 0; f < 6; f++) {
      if (!(open & (1 << f))) continue;
      const st = step[f], us = f < 2 ? W : 1, vs = f === 2 || f === 3 ? W : LAYER, front = at + st, shade = s.shade(front, us, vs), l = s.light, masks = s.masks(at, st, us, vs, id);
      const seen = (l[0] | l[1] | l[2] | l[3]) >> 12 !== 0, to = seen ? this.sky : this.deep, d = to.room(GROUND_WORDS), n = to.n; to.n += GROUND_WORDS;
      const beside = (du: number, dv: number): number => {
        const cell = at + du * us + dv * vs, before = blocks[cell + st] & 1023, own = blocks[cell] & 1023;
        // A wall that rises there counts, so that dirt gathers at its foot. Bark keeps to itself.
        const rises = OPAQUE[before] !== 0, m = rises ? MATTER[before] : OPAQUE[own] ? MATTER[own] : 0;
        if (!m || BARK[rises ? before : own] !== bark) return f === 2 ? (cover ? SNOW : matter) : WALL[matter];
        return (f === 2 ? rises : !(rises && f !== 3 && dv < 0)) ? WALL[m] : snowy(rises ? cell + st : cell) ? SNOW : m;
      };
      // A mineral goes on where the next side in sight has it too: beside this one, on a wall that rises there, or round the edge on the same block.
      const o = ORE[id], goes = (step: number): number => { if (!o) return 0; const before = blocks[at + step + st] & 1023, own = blocks[at + step] & 1023; return OPAQUE[before] ? +(ORE[before] === o) : OPAQUE[own] ? +(ORE[own] === o) : 1; };
      const above = blocks[front] & 1023, clear = above === 0 || PLANTS[above] !== 0;
      d[n] = (x | (z << 5) | (y << 10) | (f << 18) | (clear ? 1 << 21 : 0) | (seen ? 1 << 22 : 0) | HERE) >>> 0;
      d[n + 1] = (id | (shade << 10) | (matter << 18) | (o << 23) | flags | (goes(-us) << 30) | (goes(us) << 31)) >>> 0;
      d[n + 2] = (l[0] | (l[1] << 16)) >>> 0; d[n + 3] = (l[2] | (l[3] << 16)) >>> 0;
      d[n + 4] = full; d[n + 5] = soft >>> 0;
      d[n + 6] = (beside(-1, -1) | (beside(0, -1) << 5) | (beside(1, -1) << 10) | (beside(-1, 0) << 15) | (beside(1, 0) << 20) | (beside(-1, 1) << 25)) >>> 0;
      d[n + 7] = (beside(0, 1) | (beside(1, 1) << 5) | (split << 10) | ((masks & 15) << 26) | ((bark ? foot : goes(-vs)) << 30) | (goes(vs) << 31)) >>> 0;
      const one = f & 1 ? 0 : 1, cu = f < 2 ? 4 : 1, cv = f === 2 || f === 3 ? 4 : 2, c0 = one * (f < 2 ? 1 : f < 4 ? 2 : 4);
      for (let k = 0, shades = shade; k < 4; k++, shades >>= 2) {
        const c = c0 + (k === 1 || k === 2 ? cu : 0) + (k > 1 ? cv : 0), w = body8[c], counts = countsOf(w); d[n + 8 + k] = w;
        // On a slope no step throws a shade; only where the body itself is hollow it is darker.
        if (counts) d[n + 1] = (d[n + 1] & ~(3 << (10 + k * 2))) | (Math.round((shades & 3) * (1 - counts) + (3 - body.hollow(x + (c & 1), y + ((c >> 1) & 1), z + (c >> 2))) * counts) << (10 + k * 2));
      }
    }
  }

  private leaf(p: Padded, at: number, id: number, x: number, y: number, z: number, step: number[]): void {
    const { blocks, light, width: W } = p, LAYER = W * W;
    let open = 0, sky = 0, r = 0, g = 0, b = 0;
    for (let f = 0; f < 6; f++) {
      const n = blocks[at + step[f]] & 1023;
      if (LEAVES[n] || OPAQUE[n]) continue;
      open |= 1 << f; const l = light[at + step[f]]; sky = Math.max(sky, l >> 12); r = Math.max(r, (l >> 8) & 15); g = Math.max(g, (l >> 4) & 15); b = Math.max(b, l & 15);
    }
    if (!open) return;
    let full = 0, ox = 0, oy = 0, oz = 0, thin = 0;
    for (let dz = -1, i = 0; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++, i++) {
      const n = blocks[at + dx + dy * LAYER + dz * W] & 1023;
      if (LEAVES[n]) full |= 1 << i; else if (!OPAQUE[n]) { const k = 1 / Math.max(1, Math.abs(dx) + Math.abs(dy) + Math.abs(dz)); ox += dx * k; oy += dy * k; oz += dz * k; thin++; }
    }
    const len = Math.hypot(ox, oy, oz) || 1, d = this.leaves.room(LEAF_WORDS), n = this.leaves.n; this.leaves.n += LEAF_WORDS;
    d[n] = (x | (z << 5) | (y << 10) | (LEAVES[id] << 18) | (open << 20) | ((blocks[at + LAYER] & 1023) === SNOW_LAYER ? 1 << 26 : 0)) >>> 0;
    d[n + 1] = (((sky << 12) | (r << 8) | (g << 4) | b) | (five(ox / len) << 16) | (five(oy / len) << 21) | (five(oz / len) << 26)) >>> 0;
    d[n + 2] = full; d[n + 3] = thin;
  }

  private plant(p: Padded, body: Form, at: number, id: number, x: number, y: number, z: number, LAYER: number): void {
    const { blocks, light } = p, kind = plantOf(blocks[at]), up = (blocks[at + LAYER] & 1023) === id, down = (blocks[at - LAYER] & 1023) === id, d = this.plants.room(PLANT_WORDS), n = this.plants.n; this.plants.n += PLANT_WORDS;
    d[n] = (x | (z << 5) | (y << 10) | ((kind & 15) << 18) | ((kind >> 4) << 29) | (up ? 1 << 22 : 0) | (down ? 1 << 23 : 0) | (MATTER[blocks[at - LAYER] & 1023] << 24)) >>> 0;
    // It stands on the body of the land: the middle of the four corners around it.
    let high = 0; const below = blocks[at - LAYER] & 1023;
    if (MATTER[below] && !BARK[below]) for (let c = 0; c < 4; c++) { const w = body.seen(x + (c & 1), y, z + (c >> 1)); high += (goesOf(w)[1] * countsOf(w)) / 4; }
    const age = id === BLOCK.wheat || id === BLOCK.carrots ? (blocks[at] >>> 10) & 7 : 0;
    d[n + 1] = light[at] | ((32 + Math.min(31, Math.max(-32, Math.round(high * STANDS)))) << 16) | (age << 22);
  }
}
