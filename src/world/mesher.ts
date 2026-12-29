/**
 * Turns one 32 x 32 region into the style-neutral mesh of src/contract.ts.
 *
 * Face space, shared with every style: u runs along +X (along +Z on X faces) and v along +Y (along +Z on Y faces), in
 * blocks from the region origin. Corner index 0-3 is (-u,-v), (+u,-v), (+u,+v), (-u,+v). Triangles are counter-clockwise
 * seen from outside; cutout and liquid quads exist once, so their materials must be double-sided.
 *
 * Masks: an edge is "exposed" when the surface ends there in open air. It is a "material" edge when the surface goes on,
 * or meets a wall, in another block. For a still liquid the material bit marks its shore.
 *
 * One texel is a sixteenth of a block everywhere: u and v always run as far as the face does, so a thin post shows a thin
 * strip of its texture. A plant is two cards, a crop four, and every card shows the whole 16 x 16 texture, foot down.
 */
import { CHUNK, HEIGHT, REGION, stateId, type RegionMesh } from "../contract";
import { BLOCK, blockDef } from "../content/blocks";
import { BUCKET, BucketCode, FADE, OPAQUE, SHAPE, SWAYS, ShapeCode } from "./blockinfo";
import { OPEN_SKY, type Chunk, type ChunkStore } from "./chunks";
import { hash2 } from "./hash";
import { QuadBuilder, crownCode, type WorldBucket } from "./quads";
import { LAYER_TOP, LOW_TOP, TORCH_AWAY, TORCH_DOWN, isLinked, linksTo, modelOf, stairCorner, type Model, type Part } from "./shapes";
import { LEAVES, MATTER, PLANTS } from "./matter";
import { Body, FLAT } from "./body";
import type { EditStore } from "./edits";
import { SkinBuilder, V_ON_LAND, onLand, type LandSkin } from "./skin";
import { FACING_X, FACING_Z, facingOf, isFalling, LIQUID_HEIGHT, liquidLevel } from "./variants";

export const REGION_BLOCKS = CHUNK * REGION;
const W = REGION_BLOCKS + 2;                         // region plus one cell of its neighbours on every side
const LAYER = W * W;
const N = REGION_BLOCKS;

/** Per face: step to the cell in front, steps along u and v, and which of x (0), y (1), z (2) each axis is. */
const STEP = [1, -1, LAYER, -LAYER, W, -W];
const U_STEP = [W, W, 1, 1, 1, 1], V_STEP = [LAYER, LAYER, W, W, LAYER, LAYER];
const N_AXIS = [0, 0, 1, 1, 2, 2], U_AXIS = [2, 2, 0, 0, 0, 0], V_AXIS = [1, 1, 2, 2, 1, 1];

/** Rounded average of up to four 4-bit levels. */
const MEAN = [1, 1, 2, 3, 4].map((n) => Uint8Array.from({ length: 64 }, (_, sum) => Math.min(15, Math.floor((sum + (n >> 1)) / n))));

export type WorldRegionMesh = RegionMesh & Record<"opaque" | "cutout" | "glass" | "liquid", WorldBucket> & { skin: LandSkin };

export class Mesher {
  private readonly blocks = new Uint16Array(LAYER * (HEIGHT + 2));
  private readonly light = new Uint16Array(LAYER * (HEIGHT + 2));
  private readonly builders = [new QuadBuilder(), new QuadBuilder(), new QuadBuilder(), new QuadBuilder()];
  // One slice of faces waiting to be merged: what they are, then their four corner lights in two words.
  private readonly what = new Uint32Array(N * HEIGHT);
  private readonly lightA = new Uint32Array(N * HEIGHT);
  private readonly lightB = new Uint32Array(N * HEIGHT);
  private readonly odd: number[] = [];               // cells that are neither air nor cubes
  private readonly ao = new Uint8Array(4);
  private readonly shade4 = new Uint16Array(4);
  private readonly crown = new Uint8Array(4);
  private maxY = 0;
  private lo = 0;
  private hi = 0;
  private originX = 0;
  private originZ = 0;
  private readonly skin = new SkinBuilder();
  private readonly body = new Body();
  private built = 0;
  private ladders = 0;
  private readonly fixtures: number[] = [];
  private cut = 0;

  /** The region and the ring of chunks around it must be loaded and lit. `edits` tell where somebody dug or built. */
  build(store: ChunkStore, rx: number, rz: number, version: number, edits: EditStore | null = null, bent = true): WorldRegionMesh {
    this.originX = rx * N; this.originZ = rz * N;
    this.stage(store, rx * REGION, rz * REGION);
    for (const b of this.builders) b.reset();
    this.lo = 2048; this.hi = 0; this.built = this.cut = this.ladders = this.fixtures.length = 0;
    this.collect();
    for (let face = 0; face < 6; face++) this.cubes(face);
    for (const cell of this.odd) this.shape(cell);
    const [opaque, cutout, glass, liquid] = this.builders.map((b) => b.finish());
    const empty = this.hi === 0;
    if (bent) this.body.begin(store, edits, rx, rz, this.maxY);
    const skin = this.skin.build({ blocks: this.blocks, light: this.light, width: W, size: N, maxY: this.maxY }, { shade: (f, us, vs) => this.shade(f, us, vs), light: this.shade4, masks: (at, step, us, vs, id) => this.edgeMask(at, step, us, vs, id) }, bent ? this.body : FLAT);
    if (this.fixtures.length) skin.fixtures = Uint32Array.from(this.fixtures);
    return { rx, rz, version, minY: empty ? 0 : Math.floor(this.lo / 16), maxY: empty ? 0 : Math.ceil(this.hi / 16), opaque, cutout, glass, liquid, skin: { ...skin, built: this.built, cut: this.cut, ladders: this.ladders } };
  }

  /** Copies blocks and light into padded arrays, so faces at the border need no special case. */
  private stage(store: ChunkStore, cx0: number, cz0: number): void {
    const { blocks, light } = this;
    const ring: Chunk[] = [];
    let top = 0;
    for (let cz = -1; cz <= REGION; cz++) for (let cx = -1; cx <= REGION; cx++) {
      const c = store.at(cx0 + cx, cz0 + cz);
      if (!c) throw new Error(`Region needs chunk ${cx0 + cx},${cz0 + cz}, which is not loaded`);
      ring.push(c);
      for (let i = 0; i < 256; i++) if (c.tops[i] > top) top = c.tops[i];
    }
    this.maxY = Math.min(HEIGHT - 1, top + 1);
    blocks.fill(BLOCK.bedrock, 0, LAYER); light.fill(0, 0, LAYER);
    const above = (this.maxY + 2) * LAYER;           // one clear layer over the highest cell
    blocks.fill(0, above, Math.min(blocks.length, above + LAYER)); light.fill(OPEN_SKY, above, Math.min(light.length, above + LAYER));
    for (let pz = 0; pz < W; pz++) {
      const wz = pz - 1, row = ((wz >> 4) + 1) * (REGION + 2), z = (wz & 15) << 4;
      for (let cx = 0; cx < REGION + 2; cx++) {
        const c = ring[row + cx];
        const from = cx === 0 ? 15 : 0, len = cx === 0 || cx === REGION + 1 ? 1 : 16, px = cx === 0 ? 0 : (cx - 1) * 16 + 1;
        for (let y = 0; y <= this.maxY; y++) {
          const src = (y << 8) | z | from, dst = (y + 1) * LAYER + pz * W + px;
          // Plain loops beat subarray copies at 16 cells.
          for (let i = 0; i < len; i++) { blocks[dst + i] = c.blocks[src + i]; light[dst + i] = c.light[src + i]; }
        }
      }
    }
  }

  private collect(): void {
    this.odd.length = 0;
    for (let y = 0; y <= this.maxY; y++) for (let z = 0; z < N; z++) {
      let at = (y + 1) * LAYER + (z + 1) * W + 1;
      for (let x = 0; x < N; x++, at++) {
        const s = this.blocks[at];
        if (s !== 0 && SHAPE[s & 1023] !== ShapeCode.Cube) this.odd.push(at);
      }
    }
  }

  /** All cube faces that look one way, merged slice by slice. Flat liquids, snow and farmland join the upward pass. */
  private cubes(face: number): void {
    const { blocks, what } = this, step = STEP[face], ny = this.maxY + 1;
    const upright = N_AXIS[face] !== 1, slices = upright ? N : ny, rows = upright ? ny : N;
    const sliceStep = N_AXIS[face] === 0 ? 1 : N_AXIS[face] === 1 ? LAYER : W, us = U_STEP[face], vs = V_STEP[face];
    const origin = LAYER + W + 1;
    for (let s = 0; s < slices; s++) {
      let any = false, n = 0;
      for (let v = 0; v < rows; v++) {
        let at = origin + s * sliceStep + v * vs;
        for (let u = 0; u < N; u++, n++, at += us) {
          const state = blocks[at], id = state & 1023;
          what[n] = 0;
          if (state === 0) continue;
          const front = blocks[at + step] & 1023;
          if (SHAPE[id] !== ShapeCode.Cube) {
            if (face !== 2) continue;
            if (SHAPE[id] === ShapeCode.Liquid) {
              if (front === id || !this.isFlat(at, id)) continue;
              // A still pool stops two texels short of the block above it. You can see the surface
              // through that gap under a ledge. Sample light in the gap, never inside the rock.
              this.shade(OPAQUE[front] ? at : at + step, us, vs);
              this.mark(n, state, this.shoreMask(at, id), 255);
              any = true;
            } else if (SHAPE[id] === ShapeCode.Layer || SHAPE[id] === ShapeCode.Low) {
              const ao = this.shade(at + step, us, vs);
              this.mark(n, this.sheetState(at, state), this.sheetMask(at, id), ao);
              any = true;
            }
            continue;
          }
          // Hidden behind a full cube, under snow or farmland, or leaves against the same leaves.
          if (OPAQUE[front] || front === id || (face === 2 && (SHAPE[front] === ShapeCode.Layer || SHAPE[front] === ShapeCode.Low))) continue;
          const ao = this.shade(at + step, us, vs);
          this.mark(n, state, this.edgeMask(at, step, us, vs, id), ao);
          any = true;
        }
      }
      if (any) this.merge(face, s, rows);
    }
  }
  /** Snow on natural ground or on leaves is marked, for looks whose own land carries it. */
  private sheetState(at: number, state: number): number { return SHAPE[state & 1023] === ShapeCode.Layer && onLand(this.blocks[at - LAYER]) ? state | (V_ON_LAND << 10) : state; }
  private mark(n: number, state: number, masks: number, ao: number): void {
    const l = this.shade4;
    this.what[n] = (state | (masks << 16) | (ao << 24)) >>> 0;
    this.lightA[n] = (l[0] | (l[1] << 16)) >>> 0;
    this.lightB[n] = (l[2] | (l[3] << 16)) >>> 0;
  }

  /**
   * Corner occlusion and smoothed light for a face whose front cell is `f`. Fills `ao` and `shade4` and returns the
   * four AO levels packed two bits each.
   */
  private shade(f: number, us: number, vs: number): number {
    const { light, shade4, ao } = this, own = light[f];
    const blocks = this.blocks;
    const a = f - us, b = f + us, c = f - vs, d = f + vs;
    const la = light[a], lb = light[b], lc = light[c], ld = light[d];
    const oa = blocks[a], ob = blocks[b], oc = blocks[c], od = blocks[d];
    const p = light[a - vs], q = light[b - vs], r = light[b + vs], s = light[a + vs];
    const bp = blocks[a - vs], bq = blocks[b - vs], br = blocks[b + vs], bs = blocks[a + vs];
    // Open flat ground is by far the most common case.
    if ((oa | ob | oc | od | bp | bq | br | bs) === 0 && la === own && lb === own && lc === own && ld === own && p === own && q === own && r === own && s === own) {
      shade4[0] = shade4[1] = shade4[2] = shade4[3] = own;
      ao[0] = ao[1] = ao[2] = ao[3] = 3;
      return 255;
    }
    const xa = CASTS[oa & 1023], xb = CASTS[ob & 1023], xc = CASTS[oc & 1023], xd = CASTS[od & 1023];
    this.corner(0, own, la, lc, p, xa, xc, CASTS[bp & 1023], oa, oc, bp);
    this.corner(1, own, lb, lc, q, xb, xc, CASTS[bq & 1023], ob, oc, bq);
    this.corner(2, own, lb, ld, r, xb, xd, CASTS[br & 1023], ob, od, br);
    this.corner(3, own, la, ld, s, xa, xd, CASTS[bs & 1023], oa, od, bs);
    return ao[0] | (ao[1] << 2) | (ao[2] << 4) | (ao[3] << 6);
  }
  private corner(i: number, own: number, l1: number, l2: number, l3: number, c1: number, c2: number, c3: number, s1: number, s2: number, s3: number): void {
    this.ao[i] = c1 && c2 ? 0 : 3 - c1 - c2 - c3;
    // Light averages over the cells it can stand in; a corner behind two walls is out of reach.
    const o1 = FADE[s1 & 1023] === 15, o2 = FADE[s2 & 1023] === 15;
    let odd = own & 0x0f0f, even = (own >> 4) & 0x0f0f, n = 1;
    if (!o1) { odd += l1 & 0x0f0f; even += (l1 >> 4) & 0x0f0f; n++; }
    if (!o2) { odd += l2 & 0x0f0f; even += (l2 >> 4) & 0x0f0f; n++; }
    if (!(o1 && o2) && FADE[s3 & 1023] !== 15) { odd += l3 & 0x0f0f; even += (l3 >> 4) & 0x0f0f; n++; }
    const m = MEAN[n];
    this.shade4[i] = (m[even >> 8] << 12) | (m[odd >> 8] << 8) | (m[even & 255] << 4) | m[odd & 255];
  }

  /** Exposed edges in the low four bits, material edges in the high four. */
  private edgeMask(at: number, step: number, us: number, vs: number, id: number): number {
    return this.edge(at - us, step, id, 1) | this.edge(at + us, step, id, 2) | this.edge(at - vs, step, id, 4) | this.edge(at + vs, step, id, 8);
  }
  private edge(beside: number, step: number, id: number, bit: number): number {
    const wall = this.blocks[beside + step] & 1023;
    if (wall !== 0 && SHAPE[wall] === ShapeCode.Cube) return wall !== id ? bit << 4 : 0;
    const next = this.blocks[beside] & 1023;
    // Tilled soil is one texel below a full block. Its hidden side cannot
    // back a two-texel surface recess. Keep a seam here even on a long quad.
    if (SHAPE[next] === ShapeCode.Low) return bit << 4;
    if (next === 0 || SHAPE[next] !== ShapeCode.Cube) return bit;
    return next !== id ? bit << 4 : 0;
  }

  /** The same for the top of a layer of snow or of farmland, which ends at everything but its own kind. */
  private sheetMask(at: number, id: number): number { return this.boxEdge(at - 1, id, 1) | this.boxEdge(at + 1, id, 2) | this.boxEdge(at - W, id, 4) | this.boxEdge(at + W, id, 8); }

  /** Greedy rectangles. A rectangle grows along an axis only if its corner shading does not change along that axis. */
  private merge(face: number, slice: number, rows: number): void {
    const { what, lightA, lightB } = this;
    for (let v = 0, n = 0; v < rows; v++) for (let u = 0; u < N;) {
      const w = what[n];
      if (w === 0) { u++; n++; continue; }
      const a = lightA[n], b = lightB[n], ao = w >>> 24;
      const l0 = a & 0xffff, l1 = a >>> 16, l2 = b & 0xffff, l3 = b >>> 16;
      const a0 = ao & 3, a1 = (ao >> 2) & 3, a2 = (ao >> 4) & 3, a3 = ao >> 6;
      let width = 1, height = 1;
      if (l0 === l1 && l2 === l3 && a0 === a1 && a2 === a3) {
        while (u + width < N && what[n + width] === w && lightA[n + width] === a && lightB[n + width] === b) width++;
      }
      if (l0 === l3 && l1 === l2 && a0 === a3 && a1 === a2) {
        grow: while (v + height < rows) {
          const row = n + height * N;
          for (let k = 0; k < width; k++) if (what[row + k] !== w || lightA[row + k] !== a || lightB[row + k] !== b) break grow;
          height++;
        }
      }
      for (let j = 0; j < height; j++) what.fill(0, n + j * N, n + j * N + width);
      this.emitMerged(face, slice, u, v, width, height, w, l0, l1, l2, l3);
      u += width; n += width;
    }
  }
  private readonly px = new Uint16Array(4);
  private readonly py = new Uint16Array(4);
  private readonly pz = new Uint16Array(4);
  private readonly pu = new Uint16Array(4);
  private readonly pv = new Uint16Array(4);
  private emitMerged(face: number, slice: number, u: number, v: number, width: number, height: number, w: number, l0: number, l1: number, l2: number, l3: number): void {
    const state = w & 0xffff, id = state & 1023, ao = w >>> 24, q = this.ao, l = this.shade4;
    const plane = slice * 16 + (face & 1 ? 0 : TOP[id]);
    q[0] = ao & 3; q[1] = (ao >> 2) & 3; q[2] = (ao >> 4) & 3; q[3] = ao >> 6;
    l[0] = l0; l[1] = l1; l[2] = l2; l[3] = l3;
    this.rect(face, plane, u * 16, v * 16, (u + width) * 16, (v + height) * 16);
    if (CROWNS[id]) for (let c = 0; c < 4; c++) this.crown[c] = this.onCrown(this.px[c] >> 4, this.py[c] >> 4, this.pz[c] >> 4);
    this.send(face, state, (w >>> 16) & 255, SWAYS[id] ? 15 : 0, CROWNS[id] ? this.crown : undefined);
  }
  /** What the eight cells around a corner of the grid say about it. */
  private onCrown(x: number, y: number, z: number): number {
    const { blocks } = this, at = y * LAYER + z * W + x; let cells = 0;
    for (let c = 0; c < 8; c++) if (CASTS[blocks[at + (c & 1) + ((c >> 1) & 1) * LAYER + (c >> 2) * W] & 1023]) cells |= 1 << c;
    return crownCode[cells];
  }
  /** Sets the four corners of an axis-aligned rectangle, in sixteenths. */
  private rect(face: number, plane: number, u0: number, v0: number, u1: number, v1: number): void {
    const axes = [this.px, this.py, this.pz], pn = axes[N_AXIS[face]], pu = axes[U_AXIS[face]], pv = axes[V_AXIS[face]];
    for (let c = 0; c < 4; c++) {
      const u = c === 1 || c === 2 ? u1 : u0, v = c > 1 ? v1 : v0;
      pn[c] = plane; pu[c] = u; pv[c] = v; this.pu[c] = u; this.pv[c] = v;
    }
  }
  private send(face: number, state: number, masks: number, sway: number, crown?: Uint8Array): void {
    const { px, py, pz } = this, id = state & 1023;
    if (BUCKET[id] === BucketCode.Opaque) { if (!MATTER[id]) this.built++; } else if (BUCKET[id] === BucketCode.Cutout && !LEAVES[id] && !PLANTS[id]) this.cut++;
    this.builders[BUCKET[state & 1023]].add(face, state, masks, sway, px, py, pz, this.pu, this.pv, this.ao, this.shade4, crown);
    for (let c = 0; c < 4; c++) { if (py[c] < this.lo) this.lo = py[c]; if (py[c] > this.hi) this.hi = py[c]; }
  }

  // ---- shapes that are not cubes -------------------------------------------------------------------------------

  private shape(at: number): void {
    const state = this.blocks[at], id = stateId(state);
    const y = Math.floor(at / LAYER) - 1, rest = at % LAYER, z = Math.floor(rest / W) - 1, x = (rest % W) - 1;
    switch (SHAPE[id]) {
      case ShapeCode.Liquid: return this.liquid(at, state, id, x, y, z);
      case ShapeCode.Plant: return this.plant(at, state, id, x, y, z);
      case ShapeCode.Crop: return this.crop(at, state, x, y, z);
      case ShapeCode.Ladder: return this.ladder(at, state, x, y, z);
      case ShapeCode.Flat: return this.pad(at, state, x, y, z);
    }
    // Record each fixture once, regardless of how many parts its model has.
    if (BUCKET[id] === BucketCode.Cutout && blockDef(state).glow[0]) this.fixtures.push(x | (z << 5) | (y << 10), state);
    let links = 0;
    const shape = SHAPE[id] as ShapeCode;
    if (isLinked(shape)) {
      for (let f = 0; f < 4; f++) if (linksTo(shape, this.blocks[at + (f < 2 ? STEP[f] : STEP[f + 2])], f)) links |= 1 << f;
    }
    if (shape === ShapeCode.Stair) links = stairCorner(state, this.blocks[at + STEP[0]], this.blocks[at + STEP[1]], this.blocks[at + STEP[4]], this.blocks[at + STEP[5]]);
    const m = modelOf(state, links);
    m.parts.forEach((p, i) => this.box(at, state, id, x, y, z, p, m, i >= m.swayFrom));
  }

  private box(at: number, state: number, id: number, x: number, y: number, z: number, p: Part, m: Model, sways: boolean): void {
    const base = [x * 16, y * 16, z * 16], sheet = SHAPE[id] === ShapeCode.Layer || SHAPE[id] === ShapeCode.Low;
    for (let face = 0; face < 6; face++) {
      if (sheet && N_AXIS[face] === 1) continue;     // the top came with the cubes, and what is under it stays hidden
      const axis = N_AXIS[face], ua = U_AXIS[face], va = V_AXIS[face];
      const edge = face & 1 ? p[axis] : p[axis + 3], flush = edge === (face & 1 ? 0 : 16);
      if (flush) {
        const beyond = this.blocks[at + STEP[face]], other = beyond & 1023;
        if (OPAQUE[other]) continue;
        if (other === id && joins(SHAPE[id] as ShapeCode, N_AXIS[face] === 1, beyond === state)) continue;
      } else if (this.buried(m, p, face, edge, sways)) continue;
      const us = U_STEP[face], vs = V_STEP[face];
      this.shade(flush ? at + STEP[face] : at, us, vs);
      const u0 = p[ua], v0 = p[va], u1 = p[ua + 3], v1 = p[va + 3];
      this.spreadShade(u0, v0, u1, v1);
      let masks = 0;
      masks |= u0 > 0 ? this.partEdge(m, p, face, ua, va, false, 1) : this.boxEdge(at - us, id, 1);
      masks |= u1 < 16 ? this.partEdge(m, p, face, ua, va, true, 2) : this.boxEdge(at + us, id, 2);
      masks |= v0 > 0 ? this.partEdge(m, p, face, va, ua, false, 4) : this.boxEdge(at - vs, id, 4);
      masks |= v1 < 16 ? this.partEdge(m, p, face, va, ua, true, 8) : this.boxEdge(at + vs, id, 8);
      this.rect(face, base[axis] + edge, base[ua] + u0, base[va] + v0, base[ua] + u1, base[va] + v1);
      if (m.lean > 0) this.lean(state, m.lean, base[1] + p[4], face);
      this.send(face, sheet ? this.sheetState(at, state) : state, masks, sways ? 15 : 0);
    }
  }
  /**
   * A torch on a wall: pushes the upper corners of the face just set toward the way it looks. The texture goes with it
   * unbent, and is that of a torch on the floor, whose stick stands in the middle of the picture.
   */
  private lean(state: number, by: number, top: number, face: number): void {
    const f = facingOf(state), back = [FACING_X[f] * TORCH_AWAY, -TORCH_DOWN, FACING_Z[f] * TORCH_AWAY], du = back[U_AXIS[face]], dv = back[V_AXIS[face]];
    for (let c = 0; c < 4; c++) {
      this.pu[c] += du; this.pv[c] += dv;
      if (this.py[c] === top) { this.px[c] += FACING_X[f] * by; this.pz[c] += FACING_Z[f] * by; }
    }
  }
  /** Another part of the same model lies over the whole of this face, so nobody can ever see it. Parts in the wind move apart from the still ones. */
  private buried(m: Model, p: Part, face: number, edge: number, sways: boolean): boolean {
    const axis = N_AXIS[face], ua = U_AXIS[face], va = V_AXIS[face];
    return m.parts.some((q, i) => q !== p && (i >= m.swayFrom) === sways && (face & 1 ? q[axis] < edge && q[axis + 3] >= edge : q[axis] <= edge && q[axis + 3] > edge)
      && q[ua] <= p[ua] && q[ua + 3] >= p[ua + 3] && q[va] <= p[va] && q[va + 3] >= p[va + 3]);
  }
  /**
   * The border of a part inside its block. Where a part of the same height goes on in the same plane, as an arm of a
   * screen does beside its post, the two are one surface and there is no edge: a wall of screens is one sheet.
   */
  private partEdge(m: Model, p: Part, face: number, along: number, across: number, far: boolean, bit: number): number {
    const side = face & 1 ? N_AXIS[face] : N_AXIS[face] + 3;
    const goesOn = m.parts.some((q) => q !== p && q[side] === p[side] && (far ? q[along] === p[along + 3] : q[along + 3] === p[along]) && q[across] === p[across] && q[across + 3] === p[across + 3]);
    return goesOn ? 0 : bit;
  }
  private boxEdge(beside: number, id: number, bit: number): number {
    const next = this.blocks[beside] & 1023;
    if (next === id) return 0;
    return SHAPE[next] === ShapeCode.Cube ? bit << 4 : bit;
  }
  /** Small faces take the shading of the nearest cell corner. */
  private spreadShade(u0: number, v0: number, u1: number, v1: number): void {
    const { ao, shade4 } = this;
    const a0 = ao[0], a1 = ao[1], a2 = ao[2], a3 = ao[3], l0 = shade4[0], l1 = shade4[1], l2 = shade4[2], l3 = shade4[3];
    for (let c = 0; c < 4; c++) {
      const right = (c === 1 || c === 2 ? u1 : u0) >= 8, up = (c > 1 ? v1 : v0) >= 8;
      ao[c] = right ? (up ? a2 : a1) : up ? a3 : a0;
      shade4[c] = right ? (up ? l2 : l1) : up ? l3 : l0;
    }
  }
  private plain(at: number): void { this.ao.fill(3); this.shade4.fill(this.light[at]); }

  /** Two cards that cross, moved by a whole texel or none per cell, so that rows do not line up. */
  private plant(at: number, state: number, id: number, x: number, y: number, z: number): void {
    const h = hash2(0x5eed, this.originX + x, this.originZ + z), cx = x * 16 + 7 + (h % 3), cz = z * 16 + 7 + ((h >>> 4) % 3);
    // A cane stands on a cane: what moved at the top of one would tear away from the next.
    const sway = id === BLOCK.sugar_cane ? 0 : 12;
    this.plain(at);
    this.card(state, cx - 6, cz - 6, cx + 6, cz + 6, x, y, z, y * 16, sway);
    this.card(state, cx - 6, cz + 6, cx + 6, cz - 6, x, y, z, y * 16, sway);
  }
  /** Four cards in a square, their feet a texel deep in the farmland, which is that much lower than a block. */
  private crop(at: number, state: number, x: number, y: number, z: number): void {
    const X = x * 16, Z = z * 16, foot = y * 16 - 1;
    this.plain(at);
    for (const d of [4, 12]) { this.card(state, X + d, Z, X + d, Z + 16, x, y, z, foot, 12); this.card(state, X, Z + d, X + 16, Z + d, x, y, z, foot, 12); }
  }
  /** An upright card with the whole texture on it, from one point of the ground to another. */
  private card(state: number, x0: number, z0: number, x1: number, z1: number, x: number, y: number, z: number, foot: number, sway: number): void {
    const { px, py, pz, pu, pv, ao } = this, along = x0 === x1 ? z : x;
    for (let c = 0; c < 4; c++) {
      const right = c === 1 || c === 2, up = c > 1;
      px[c] = right ? x1 : x0; pz[c] = right ? z1 : z0; py[c] = foot + (up ? 16 : 0);
      pu[c] = along * 16 + (right ? 16 : 0); pv[c] = y * 16 + (up ? 16 : 0);
      ao[c] = up ? 3 : 2;
    }
    this.send(6, state, 15, sway);
  }
  /** A leaf on the water: one card, a texel under the edge of its cell, for the water lies two under it. */
  private pad(at: number, state: number, x: number, y: number, z: number): void {
    this.plain(at);
    this.rect(2, y * 16 - 1, x * 16, z * 16, x * 16 + 16, z * 16 + 16);
    this.send(2, state, 15, 0);
  }
  private ladder(at: number, state: number, x: number, y: number, z: number): void {
    if (stateId(state) === BLOCK.ladder) this.ladders++;
    const f = facingOf(state), face = f < 2 ? f : f + 2;
    this.plain(at);
    const base = (N_AXIS[face] === 0 ? x : z) * 16, u = (N_AXIS[face] === 0 ? z : x) * 16;
    this.rect(face, base + (face & 1 ? 15 : 1), u, y * 16, u + 16, y * 16 + 16);
    this.send(face, state, 3, 0);
  }

  /** Still, level surface: every cell around it that holds the same liquid is full and open too. */
  private isFlat(at: number, id: number): boolean {
    for (let dz = -W; dz <= W; dz += W) for (let dx = -1; dx <= 1; dx++) {
      const s = this.blocks[at + dz + dx];
      if ((s & 1023) === id && (s >>> 10 !== 0 || (this.blocks[at + dz + dx + LAYER] & 1023) === id)) return false;
    }
    return true;
  }
  private shoreMask(at: number, id: number): number {
    const side = (n: number, bit: number): number => { const o = this.blocks[n] & 1023; return o === id ? 0 : OPAQUE[o] ? bit << 4 : bit; };
    return side(at - 1, 1) | side(at + 1, 2) | side(at - W, 4) | side(at + W, 8);
  }
  private liquidHeight(at: number, id: number): number {
    const s = this.blocks[at];
    if ((s & 1023) !== id) return -1;
    return (this.blocks[at + LAYER] & 1023) === id || isFalling(s) ? 16 : LIQUID_HEIGHT[liquidLevel(s)];
  }
  /** Height where four cells meet: full if any is full, else the mean of those that hold the liquid. */
  private cornerHeight(at: number, dx: number, dz: number, id: number): number {
    let sum = 0, n = 0;
    for (const cell of [at, at + dx, at + dz, at + dx + dz]) {
      const h = this.liquidHeight(cell, id);
      if (h === 16) return 16;
      if (h >= 0) { sum += h; n++; }
    }
    return Math.round(sum / n);
  }
  private liquid(at: number, state: number, id: number, x: number, y: number, z: number): void {
    const { px, py, pz, pu, pv } = this, covered = (this.blocks[at + LAYER] & 1023) === id;
    // Corner heights at (-x,-z), (+x,-z), (+x,+z), (-x,+z).
    const h = covered ? [16, 16, 16, 16] : [this.cornerHeight(at, -1, -W, id), this.cornerHeight(at, 1, -W, id), this.cornerHeight(at, 1, W, id), this.cornerHeight(at, -1, W, id)];
    const X = x * 16, Y = y * 16, Z = z * 16;
    const roof = OPAQUE[this.blocks[at + LAYER] & 1023];
    if (!covered && !this.isFlat(at, id) && (!roof || h.some((y) => y < 16))) {
      this.shade(roof ? at : at + LAYER, 1, W); this.ao.fill(3);
      this.rect(2, 0, X, Z, X + 16, Z + 16);
      for (let c = 0; c < 4; c++) py[c] = Y + h[c];
      this.send(2, state, this.shoreMask(at, id), 0);
    }
    for (let face = 0; face < 6; face++) {
      if (face === 2) continue;
      const other = this.blocks[at + STEP[face]] & 1023;
      if (other === id || OPAQUE[other]) continue;
      this.plain(at + STEP[face]);
      if (face === 3) { this.rect(3, Y, X, Z, X + 16, Z + 16); this.send(3, state, 0, 0); continue; }
      const along = N_AXIS[face] === 0, near = face & 1 ? 0 : 16;
      const left = along ? (near ? h[1] : h[0]) : near ? h[3] : h[0], right = along ? (near ? h[2] : h[3]) : near ? h[2] : h[1];
      for (let c = 0; c < 4; c++) {
        const s = c === 1 || c === 2 ? 16 : 0, top = c > 1;
        px[c] = X + (along ? near : s); pz[c] = Z + (along ? s : near); py[c] = Y + (top ? (s ? right : left) : 0);
        pu[c] = (along ? Z : X) + s; pv[c] = py[c];
      }
      this.send(face, state, 0, 0);
    }
  }
}

/** Blocks that shade the corners next to them: every full cube, leaves included. */
const CASTS = Uint8Array.from({ length: 1024 }, (_, id) => (SHAPE[id] === ShapeCode.Cube ? 1 : 0));
const CROWNS = Uint8Array.from({ length: 1024 }, (_, id) => (id === BLOCK.oak_leaves || id === BLOCK.birch_leaves || id === BLOCK.spruce_leaves ? 1 : 0));
/** Height of the upward face of a block that is drawn with the cubes. */
const TOP = Uint8Array.from({ length: 1024 }, (_, id) => (SHAPE[id] === ShapeCode.Liquid ? LIQUID_HEIGHT[0] : SHAPE[id] === ShapeCode.Layer ? LAYER_TOP : SHAPE[id] === ShapeCode.Low ? LOW_TOP : 16));
/** Whether two blocks of one kind that touch are one body, without a wall between them. */
function joins(shape: ShapeCode, upright: boolean, same: boolean): boolean {
  switch (shape) {
    case ShapeCode.Pane: case ShapeCode.Rail: case ShapeCode.Wall: return true;
    case ShapeCode.Door: case ShapeCode.Station: return upright || same;   // the two halves of a door, a tall cactus
    case ShapeCode.Bed: case ShapeCode.Low: case ShapeCode.Layer: return !upright;
    case ShapeCode.Stair: return false;
    default: return same && !upright;
  }
}
