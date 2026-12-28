/**
 * Worn, slumped and chipped blocks near the camera, in one draw. Every face whose surroundings bend within reach is drawn
 * a second time as a fine sheet, and the ground shader leaves the flat original out (`rim-reach.ts`).
 *
 * The shape: think of the blocks as full or empty space and blur that a little. The sheet moves to where the blurred
 * space is half full. Outer edges wear round, inner corners fill with what has run down, and because the result hangs on
 * the place alone, sheets that meet always agree and no crack opens. How far the blur reaches belongs to the matter:
 * sand slumps, rock only loses chips, made things stay crisp.
 */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import type { FrameView, WorldView } from "../../../contract";
import { BLOCKS } from "../../../content/blocks";
import type { FrameNodes, QualityProfile, TerrainVertex } from "../../types";
import { facesOf, type Growth, type Plot } from "./growth";
import { RIM_SPAN, rimEnd, rimOrigin, rimShare, rimTable } from "./rim-reach";
import type { SurfaceShader } from "./surface";
import {
  Fn, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, clamp, dot, float, floor, int, length, max, mix, normalize, positionGeometry, select, smoothstep, texture, uint,
  uniform, vec2, vec3, vec4, type N,
} from "./tsl";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const shared = (type: string, name: string): N => (TSL as any).varyingProperty(type, name);

/** Blur in metres, and how sharply the matter breaks: 0 slumps, 1 splits. */
export interface Wear { blur: number; split: number }
const NONE: Wear = { blur: 0, split: 0 };
const BY_KEY: Record<string, Wear> = {
  dirt: { blur: 0.3, split: 0.35 }, coarse_dirt: { blur: 0.3, split: 0.35 }, grass_block: { blur: 0.3, split: 0.3 }, forest_floor: { blur: 0.3, split: 0.3 }, snowy_grass: { blur: 0.34, split: 0.15 }, snow_block: { blur: 0.4, split: 0 },
  sand: { blur: 0.5, split: 0 }, red_sand: { blur: 0.5, split: 0 }, gravel: { blur: 0.45, split: 0.1 }, clay: { blur: 0.34, split: 0.1 }, mud: { blur: 0.34, split: 0.25 },
  stone: { blur: 0.34, split: 1 }, granite: { blur: 0.34, split: 1 }, diorite: { blur: 0.34, split: 1 }, andesite: { blur: 0.34, split: 1 }, dark_stone: { blur: 0.32, split: 1 },
  sandstone: { blur: 0.34, split: 0.9 }, red_sandstone: { blur: 0.34, split: 0.9 }, limestone: { blur: 0.32, split: 0.7 },
};
/** What each block does at its open edges. */
export const WEAR: readonly Wear[] = BLOCKS.map((b) => (b.shape !== "cube" || b.bucket !== "opaque" ? NONE : BY_KEY[b.key] ?? (b.key.endsWith("_log") ? { blur: 0.5, split: 0.12 } : b.key.endsWith("_ore") ? { blur: 0.34, split: 1 } : NONE)));
const MOST = 0.5;

/** What a cell means for the surface around it: open air (0), matter that wears (its blur), or matter that must stay as it is. */
const FIXED = -1, WET = -2;
/** Stands for a cell of land that has not arrived yet. It counts as matter that stays as it is, so nothing slumps toward it. */
const UNKNOWN = 1023;
const KIND = Float32Array.from({ length: 1024 }, (_, id) => {
  if (id === UNKNOWN) return FIXED;
  const b = BLOCKS[id]; if (!b || id === 0 || b.family === "plant" || b.shape === "ladder") return 0;
  if (b.shape === "liquid") return WET;
  // Leaves hide nothing behind them, so what they touch is still seen.
  if (b.family === "leaf") return 0;
  return WEAR[id].blur || FIXED;
});
const TRUNK = Uint8Array.from({ length: 1024 }, (_, id) => (BLOCKS[id]?.key.endsWith("_log") ? 1 : 0));

/** Space around a block: which of its 27 cells are full, blur and split at its eight lattice corners (four bits each), and which corners touch trunk only. */
export interface Around { full: number; blur: number; split: number; lone: number }
export function around(get: (x: number, y: number, z: number) => number, x: number, y: number, z: number): Around {
  const kind = new Float32Array(27), wood = new Uint8Array(27), hard = new Float32Array(27); let full = 0, blur = 0, split = 0, lone = 0;
  for (let i = 0; i < 27; i++) { const id = get(x - 1 + (i % 3), y - 1 + (Math.floor(i / 3) % 3), z - 1 + Math.floor(i / 9)) & 1023; kind[i] = KIND[id]; wood[i] = TRUNK[id]; hard[i] = WEAR[id]?.split ?? 0; if (kind[i] > 0 || kind[i] === FIXED) full |= 1 << i; }
  for (let c = 0; c < 8; c++) {
    let sum = 0, rough = 0, count = 0, limit = MOST, trunk = true;
    for (let o = 0; o < 8; o++) {
      const i = (c & 1) + (o & 1) + ((c >> 1) & 1) * 3 + ((o >> 1) & 1) * 3 + ((c >> 2) & 1) * 9 + ((o >> 2) & 1) * 9, k = kind[i];
      if (k === FIXED) limit = 0; else if (k === WET) limit = Math.min(limit, 0.24); else if (k > 0) { sum += k; rough += hard[i]; count++; if (!wood[i]) trunk = false; }
    }
    // Every block that shares this corner works out the same number.
    blur |= Math.round((Math.min(limit, count ? sum / count : 0) / MOST) * 15) << (c * 4);
    split |= Math.round((count ? rough / count : 0) * 15) << (c * 4);
    if (trunk && count) lone |= 1 << c;
  }
  return { full, blur: blur >>> 0, split: split >>> 0, lone };
}

/**
 * Space around the blocks of each square of land, worked out once. A square arrives before its neighbours do, and
 * nobody tells it when they come. So what a block at the border finds there is kept only once every column it touches
 * stands; until then it is asked again each time. Otherwise the two sides of a border would bend differently, and the
 * sky would show through the ground between them.
 */
export class Surrounds {
  private readonly kept = new WeakMap<Plot, Map<number, Around>>();
  constructor(private readonly world: WorldView) {}

  of(p: Plot): (x: number, y: number, z: number) => Around {
    const { world } = this, plain = (a: number, b: number, c: number): number => world.get(a, b, c), careful = (a: number, b: number, c: number): number => (world.isLoaded(a, c) ? world.get(a, b, c) : UNKNOWN);
    let kept = this.kept.get(p); if (!kept) this.kept.set(p, (kept = new Map()));
    const known = kept;
    return (x, y, z) => {
      const key = ((x - p.x) & 31) | (((z - p.z) & 31) << 5) | (y << 10), had = known.get(key);
      if (had) return had;
      const lx = x - p.x, lz = z - p.z, whole = (lx > 0 && lx < 31 && lz > 0 && lz < 31) || (world.isLoaded(x - 1, z - 1) && world.isLoaded(x + 1, z - 1) && world.isLoaded(x - 1, z + 1) && world.isLoaded(x + 1, z + 1));
      const a = around(whole ? plain : careful, x, y, z);
      if (whole) known.set(key, a);
      return a;
    };
  }
}

const DIR = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const;
/** For each face: cells beside it that must be full and cells before it that must be open for the face to stay flat, and its lattice corners. */
const FLAT = DIR.map((n) => {
  let beside = 0, before = 0, corners = 0;
  for (let i = 0; i < 27; i++) { const d = [(i % 3) - 1, (Math.floor(i / 3) % 3) - 1, Math.floor(i / 9) - 1], along = d[0] * n[0] + d[1] * n[1] + d[2] * n[2]; if (along === 0) beside |= 1 << i; else if (along === 1) before |= 1 << i; }
  for (let c = 0; c < 8; c++) if ((n[0] + n[1] + n[2] > 0 ? 1 : 0) === ((c >> (n[0] ? 0 : n[1] ? 1 : 2)) & 1)) corners |= (15 << (c * 4)) >>> 0;
  return { beside, before, corners: corners >>> 0 };
});
export const bends = (a: Around, face: number): boolean => ((a.blur & FLAT[face].corners) >>> 0) !== 0 && ((a.full & FLAT[face].beside) !== FLAT[face].beside || (a.full & FLAT[face].before) !== 0);

/**
 * Rows of a sheet from edge to edge, closer together where it bends. Further off a sheet needs only some of them: `far`
 * says which. Before a fine sheet hands over to a coarse one, its other rows have slid onto those, so nothing jumps
 * and the two meet without a gap.
 */
export const GRID = {
  plain: { rows: [0, 0.09, 0.2, 0.34, 0.5, 0.66, 0.8, 0.91, 1], rest: [0, 0.2, 0.2, 0.2, 0.5, 0.8, 0.8, 0.8, 1], far: [0, 0.2, 0.5, 0.8, 1] },
  coarse: { rows: [0, 0.13, 0.31, 0.5, 0.69, 0.87, 1], rest: [0, 0.13, 0.13, 0.5, 0.87, 0.87, 1], far: [0, 0.13, 0.5, 0.87, 1] },
};
/** Metres: ground, trunks, and where the fine sheets end. The table of `rim-reach.ts` holds 32 to each side, and none may pass that. */
export const REACH = { high: [30, 31, 11], medium: [22, 26, 8], low: [14, 18, 5], phone: [11, 13, 4], phoneLow: [7, 9, 3] } as const;
/** A list is made again after this many metres; from the eye to the corner of a block it is up to this much further than to its middle. */
const STEP = 0.75, CORNER = 0.87;
export const reachFor = (q: QualityProfile): readonly [number, number, number] => (q.mobile ? (q.tier === "low" ? REACH.phoneLow : REACH.phone) : REACH[q.tier]);

export interface RimDeps { nodes: FrameNodes; noise: THREE.Texture; growth: Growth; surface: SurfaceShader; /** Leave the plain faces out, so that edges may be worn away and not only built up. */ cut: boolean }

/** Sheets of one fineness, eight whole numbers each. */
class Band {
  readonly geometry = new THREE.InstancedBufferGeometry();
  list = new Uint32Array(1024 * 8);
  count = 0;
  private parts: THREE.InstancedBufferAttribute[] = [];

  constructor(rows: readonly number[], rest: readonly number[]) {
    const n = rows.length, points: number[] = [], rests: number[] = [], index: number[] = [];
    rows.forEach((t, j) => rows.forEach((s, i) => { points.push(s, t, 0); rests.push(rest[i], rest[j]); }));
    // Split each cell so that its diagonal points to the nearest corner; the bend then stays smooth.
    for (let j = 0; j + 1 < n; j++) for (let i = 0; i + 1 < n; i++) {
      const a = j * n + i, b = a + 1, c = a + n + 1, e = a + n;
      if ((i < n >> 1) === (j < n >> 1)) index.push(a, b, c, a, c, e); else index.push(a, b, e, b, c, e);
    }
    this.geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3)); this.geometry.setAttribute("rest", new THREE.Float32BufferAttribute(rests, 2)); this.geometry.setIndex(index);
    this.room(1024); this.geometry.instanceCount = 0;
  }
  private room(count: number): void { this.parts = ["spot", "more"].map((name) => { const a = new THREE.InstancedBufferAttribute(new Uint32Array(count * 4), 4); this.geometry.setAttribute(name, a); return a; }); }
  /** Where the next sheet is written. */
  next(): number {
    if ((this.count + 1) * 8 > this.list.length) { const more = new Uint32Array(this.list.length * 2); more.set(this.list); this.list = more; }
    return this.count++ * 8;
  }
  send(): void {
    const n = this.count;
    if (n * 4 > this.parts[0].array.length) this.room(Math.ceil(n * 1.4));
    this.parts.forEach((p, half) => {
      const to = p.array as Uint32Array;
      for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) to[i * 4 + k] = this.list[i * 8 + half * 4 + k];
      p.clearUpdateRanges(); p.addUpdateRange(0, n * 4); p.needsUpdate = true;
    });
    this.geometry.instanceCount = n;
  }
}

export class Rims {
  /** Fine sheets close by, coarse ones beyond. */
  readonly mesh: THREE.Mesh;
  readonly farMesh: THREE.Mesh;
  private readonly bands: Band[];
  private reach: readonly [number, number, number];
  private readonly origin = uniform(new THREE.Vector3());
  private readonly ends = uniform(new THREE.Vector3(16, 26, 11));
  private readonly last = { x: 1e9, y: 0, z: 0, yaw: 0, pitch: 0, version: -1 };
  private near: { world: WorldView; spaces: Surrounds } | null = null;
  private place!: N;

  constructor(private readonly d: RimDeps, q: QualityProfile) {
    this.reach = reachFor(q);
    const grid = q.mobile || q.tier === "low" ? GRID.coarse : GRID.plain;
    this.bands = [new Band(grid.rows, grid.rest), new Band(grid.far, grid.far)];
    const vertex = this.vertex();
    // The light is asked at the plain block: the shadow maps know only that one, and a worn edge would lie in its shadow.
    const material = d.surface.rims(vertex, this.place, cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(vertex.worldPosition, 1)));
    const [near, far] = this.bands.map((b, i) => { const m = new THREE.Mesh(b.geometry, material); m.name = i ? "real-rims-far" : "real-rims"; m.frustumCulled = false; m.renderOrder = -2; return m; });
    this.mesh = near; this.farMesh = far;
    this.tune(q);
  }

  tune(q: QualityProfile): void { this.reach = reachFor(q); this.ends.value.set(...this.reach); rimEnd.value = this.d.cut ? this.reach[0] : 0; this.last.version = -1; }

  /** Lists the sheets in view and tells the ground which faces they replace. */
  update(frame: FrameView, camera: THREE.PerspectiveCamera, world: WorldView | null): void {
    const c = frame.camera, l = this.last, { growth, cut } = this.d;
    const moved = l.version !== growth.version || Math.abs(c.x - l.x) + Math.abs(c.z - l.z) + Math.abs(c.y - l.y) >= STEP;
    if (!moved && Math.abs(c.yaw - l.yaw) < 0.05 && Math.abs(c.pitch - l.pitch) < 0.05) return;
    const table = rimTable.image.data as unknown as Uint8Array, half = RIM_SPAN / 2;
    if (moved) { Object.assign(l, { x: c.x, y: c.y, z: c.z, version: growth.version }); if (cut) { table.fill(0); (rimOrigin.value as THREE.Vector3).set(Math.floor(c.x) - half, Math.floor(c.y) - half, Math.floor(c.z) - half); rimTable.needsUpdate = true; } }
    l.yaw = c.yaw; l.pitch = c.pitch;
    const { x: tx, y: ty, z: tz } = rimOrigin.value as THREE.Vector3, [ground, trunks, fine] = this.reach, ground2 = ground * ground, trunk2 = trunks * trunks, fine2 = fine * fine, [near, far] = this.bands;
    near.count = far.count = 0;
    if (world) {
      const e = camera.matrixWorld.elements, fx = -e[8], fy = -e[9], fz = -e[10], rx = e[0], ry = e[1], rz = e[2], ux = e[4], uy = e[5], uz = e[6];
      const tanY = Math.tan((camera.fov * Math.PI) / 360) + 0.12, tanX = tanY * camera.aspect, sx = Math.hypot(1, tanX), sy = Math.hypot(1, tanY);
      const ox = Math.floor(l.x), oz = Math.floor(l.z);
      if (this.near?.world !== world) this.near = { world, spaces: new Surrounds(world) };
      for (const p of growth.plots.values()) {
        if (Math.hypot(Math.max(p.x - l.x, 0, l.x - p.x - 32), Math.max(p.z - l.z, 0, l.z - p.z - 32)) > trunks || !p.solid) continue;
        const faces = facesOf(p), space = this.near.spaces.of(p);
        for (let i = 0; i < faces.length; i += 4) {
          const w = faces[i], block = faces[i + 1] & 1023, bx = p.x + (w & 31), bz = p.z + ((w >>> 5) & 31), by = (w >>> 10) & 255;
          // Measured from where the list was last made, so that turning on the spot never changes what the ground leaves out.
          const dx = bx + 0.5 - l.x, dy = by + 0.5 - l.y, dz = bz + 0.5 - l.z;
          const gap3 = dx * dx + dy * dy + dz * dz;
          if (gap3 > (TRUNK[block] ? trunk2 : ground2)) continue;
          const face = (w >>> 18) & 7, a = space(bx, by, bz);
          if (!bends(a, face)) continue;
          if (moved && cut) { const vx = bx - tx, vy = by - ty, vz = bz - tz; if (vx < 0 || vy < 0 || vz < 0 || vx >= RIM_SPAN || vy >= RIM_SPAN || vz >= RIM_SPAN) continue; table[(vz * RIM_SPAN + vy) * RIM_SPAN + vx] |= 1 << face; }
          const ex = bx + 0.5 - c.x, ey = by + 0.5 - c.y, ez = bz + 0.5 - c.z, ahead = ex * fx + ey * fy + ez * fz;
          if (ahead < -1 || Math.abs(ex * rx + ey * ry + ez * rz) - ahead * tanX > 1.1 * sx || Math.abs(ex * ux + ey * uy + ez * uz) - ahead * tanY > 1.1 * sy) continue;
          const nx = DIR[face][0], ny = DIR[face][1], nz = DIR[face][2];
          // Seen from behind, even where it bends.
          const qx = ex + nx * 0.5, qy = ey + ny * 0.5, qz = ez + nz * 0.5, behind = qx * nx + qy * ny + qz * nz;
          if (behind > 0.9) { const gap2 = qx * qx + qy * qy + qz * qz; if (behind * behind > (gap2 > 40 ? 0.76 : 0.92) * gap2) continue; }
          const band = gap3 > fine2 ? far : near, at = band.next(), L = band.list;
          L[at] = (bx - ox + 512) | ((bz - oz + 512) << 10) | (by << 20); L[at + 1] = block | (((faces[i + 1] >>> 10) & 255) << 10) | (face << 24); L[at + 2] = faces[i + 2]; L[at + 3] = faces[i + 3];
          L[at + 4] = a.blur; L[at + 5] = a.full; L[at + 6] = ((w >>> 21) & 255) | (a.lone << 8); L[at + 7] = a.split;
        }
      }
      (this.origin.value as THREE.Vector3).set(ox, 0, oz); for (const m of [this.mesh, this.farMesh]) { m.position.set(ox, 0, oz); m.updateMatrixWorld(); }
    }
    for (const b of this.bands) b.send();
  }

  /** Works out the sheet in the vertex step and stands in for the decoded vertex of the shared mesh. */
  private vertex(): ShapedVertex {
    const { noise, cut } = this.d, bits = (w: N, from: number, mask: number): N => (from ? w.shiftRight(uint(from)) : w).bitAnd(uint(mask));
    const vPlace = shared("vec3", "vRimPlace"), vShape = shared("vec4", "vRimShape"), vUv = shared("vec4", "vRimUv"), vLight = shared("vec4", "vRimLight"), vCell = shared("vec3", "vRimCell"), vFlat = shared("vec3", "vRimFlat");
    const light4 = (w: N, from: number): N => vec4(bits(w, from + 12, 15), bits(w, from + 8, 15), bits(w, from + 4, 15), bits(w, from, 15)).div(15);

    this.place = Fn(() => {
      const spot = attribute("spot", "uvec4"), more = attribute("more", "uvec4"), rest = attribute("rest", "vec2");
      const corner = this.origin.add(vec3(float(bits(spot.x, 0, 1023)).sub(512), float(bits(spot.x, 20, 255)), float(bits(spot.x, 10, 1023)).sub(512))).toVar();
      const block = int(bits(spot.y, 0, 1023)).toVar(), face = int(bits(spot.y, 24, 7)).toVar();
      // Half of the faces run the other way round; walk those backwards so that every sheet shows its front.
      const turned = face.equal(int(0)).or(face.equal(int(2))).or(face.equal(int(5))), along = (v: N): N => vec2(select(turned, v.x.oneMinus(), v.x), v.y);
      const axis = face.shiftRight(int(1)).toVar(), plus = face.bitAnd(int(1)).equal(int(0)).toVar();
      const n = vec3(float(axis.equal(int(0))), float(axis.equal(int(1))), float(axis.equal(int(2)))).mul(select(plus, float(1), float(-1))).toVar();
      const T = select(axis.equal(int(0)), vec3(0, 0, 1), vec3(1, 0, 0)).toVar(), Bt = select(axis.equal(int(1)), vec3(0, 0, 1), vec3(0, 1, 0)).toVar();
      // Rows slide by the distance of the place they start from, the same for every sheet that shares it.
      const on = (v: N): N => max(n, vec3(0)).add(T.mul(v.x)).add(Bt.mul(v.y)), begun = along(positionGeometry.xy).toVar(), slid = smoothstep(this.ends.z.mul(0.55), this.ends.z.sub(STEP + CORNER), length(cameraPosition.sub(corner.add(on(begun)))));
      const st = mix(begun, along(rest), slid).toVar(), s = st.x, t = st.y;
      const inside = on(st).toVar(), at = corner.add(inside).toVar(), away = length(cameraPosition.sub(at)).toVar();

      // Noise that belongs to the place, the same for every sheet that touches it.
      const key = vec2(at.x.add(at.y.mul(0.71)), at.z.add(at.y.mul(0.53))).toVar(), slow: N = texture(noise, key.mul(0.21)).level(2).toVar(), quick: N = texture(noise, key.mul(0.62).add(0.4)).level(1.5).toVar();

      // Blur here, from the four lattice corners of the face. It runs out before the end of the reach.
      const first = select(plus, uint(1), uint(0)), cornerAt = (u: number, v: number): N => {
        const x = select(axis.equal(int(0)), first, uint(u)), y = select(axis.equal(int(1)), first, uint(v)), z = select(axis.equal(int(0)), uint(u), select(axis.equal(int(1)), uint(v), first));
        return x.add(y.mul(uint(2))).add(z.mul(uint(4))).toVar();
      };
      const corners = [cornerAt(0, 0), cornerAt(1, 0), cornerAt(1, 1), cornerAt(0, 1)], nibble = (word: N, c: N): N => float(word.shiftRight(c.mul(uint(4))).bitAnd(uint(15))).div(15), spread = (a: N[]): N => mix(mix(a[0], a[1], s), mix(a[3], a[2], s), t);
      const blurAt = (c: N): N => {
        const end = select(more.z.shiftRight(c.add(uint(8))).bitAnd(uint(1)).equal(uint(1)), this.ends.y, this.ends.x);
        return nibble(more.x, c).mul(MOST).mul(rimShare(away, end));
      };
      // How sharply it breaks belongs to the corners too, or two matters would part where they meet.
      const even = spread(corners.map(blurAt)).toVar(), split = spread(corners.map((c) => nibble(more.w, c))).toVar();
      // Soft matter slumps by a smooth, uneven measure. Rock keeps most of its edge and loses a piece here and there.
      const slump = slow.r.mul(0.8).add(quick.r.sub(0.5).mul(0.55)).add(0.42), chipped = smoothstep(0.42, 0.62, slow.r.add(quick.r.sub(0.5).mul(0.6))).mul(0.85).add(0.25);
      const w = clamp(even.mul(mix(slump, chipped, split)), 0.004, 0.5).toVar();

      const full = (i: N): N => float(more.y.shiftRight(uint(i)).bitAnd(uint(1)));
      /** How full the blurred space is at a point of the block, and which way it empties. */
      const field = (p: N): N => {
        const high = vec3(p.greaterThan(vec3(0.5))).toVar(), side = high.mul(2).sub(1).toVar(), gap = mix(p, p.oneMinus(), high).toVar(), f = clamp(w.sub(gap).div(w.mul(2)), 0, 1).toVar();
        const step = ivec3of(side).mul(ivec3of(vec3(1, 3, 9))).toVar(), cell = (x: number, y: number, z: number): N => full(int(13).add(x ? step.x : int(0)).add(y ? step.y : int(0)).add(z ? step.z : int(0)));
        const c = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => cell(i & 1, (i >> 1) & 1, i >> 2).toVar());
        const x00 = mix(c[0], c[1], f.x), x10 = mix(c[2], c[3], f.x), x01 = mix(c[4], c[5], f.x), x11 = mix(c[6], c[7], f.x);
        const gx = mix(mix(c[1].sub(c[0]), c[3].sub(c[2]), f.y), mix(c[5].sub(c[4]), c[7].sub(c[6]), f.y), f.z), gy = mix(x10.sub(x00), x11.sub(x01), f.z), gz = mix(x01, x11, f.y).sub(mix(x00, x10, f.y));
        const active = vec3(f.greaterThan(vec3(0))).mul(vec3(f.lessThan(vec3(1))));
        return vec4(vec3(gx, gy, gz).mul(side).mul(active), mix(mix(x00, x10, f.y), mix(x01, x11, f.y), f.z));
      };
      const g0 = field(inside).toVar(), off = g0.w.sub(0.5).toVar(), walk = (g: N): N => g.xyz.mul(g.w.sub(0.5)).mul(w.mul(-2)).div(max(dot(g.xyz, g.xyz), 0.12));
      const p1 = inside.add(walk(g0)).toVar(), g1 = field(p1).toVar(), p2 = p1.add(walk(g1)).toVar(), g2 = field(p2).toVar();
      // A corner may have walked right onto the flat of the block, where nothing slopes any more. Then the slope it came from
      // counts, which all sheets that meet there share. With the side of its own face each, they would part and leave a hole.
      const slope = select(length(g2.xyz).greaterThan(0.05), g2.xyz, select(length(g1.xyz).greaterThan(0.05), g1.xyz, g0.xyz)).toVar();
      const out = select(length(slope).greaterThan(0.05), normalize(slope.negate()), n).toVar();
      const worn = clamp(off.mul(-4), 0, 1).toVar(), filled = clamp(off.mul(4), 0, 1).toVar();
      // Lumps and crumbs along the bend.
      const lump = quick.g.mul(0.7).add(quick.b.mul(0.5)).sub(cut ? 0.5 : 0.25).mul(w).mul(mix(float(0.5), float(0.62), split)).mul(worn.add(filled.mul(0.8)));
      const moved = (cut ? p2 : mix(inside, p2, float(off.greaterThan(0)))).add(out.mul(cut ? lump : max(lump, 0.004))).toVar();

      const place = corner.add(moved).toVar();
      vPlace.assign(place); vShape.assign(vec4(out, worn)); vCell.assign(corner); vFlat.assign(vec3(float(block), float(face), float(more.z.bitAnd(uint(255)))));
      const level = (a: N, b: N, c: N, d: N): N => mix(mix(a, b, s), mix(d, c, s), t), dim = (i: number): N => float(bits(spot.y, 10 + i * 2, 3)).div(3);
      vLight.assign(level(light4(spot.z, 0), light4(spot.z, 16), light4(spot.w, 0), light4(spot.w, 16)));
      vUv.assign(vec4(select(axis.equal(int(1)), at.xz, select(axis.equal(int(0)), at.zy, at.xy)), mix(level(dim(0), dim(1), dim(2), dim(3)), float(1), max(filled, worn).mul(0.7)), filled));
      // For the light: on the plain block, before it where matter has gathered, and off it where an edge has gone, or the
      // corner that the maps still hold would throw a square shadow over the round one.
      return select(off.greaterThan(0.01), place.add(out.mul(0.03)), at.add(out.mul(worn.mul(w).mul(0.6)))).sub(this.origin);
    })();

    const whole = (x: N): N => int(floor(x.add(0.5))), face = whole(vFlat.y), masks = whole(vFlat.z), axis = face.shiftRight(int(1)), bit = (i: number): N => float(masks.shiftRight(int(i)).bitAnd(int(1)));
    return {
      position: this.place, worldPosition: vPlace, normal: vec3(float(axis.equal(int(0))), float(axis.equal(int(1))), float(axis.equal(int(2)))).mul(float(1).sub(float(face.bitAnd(int(1))).mul(2))),
      block: whole(vFlat.x), variant: int(0), face, ao: vUv.z, sway: float(0), sky: vLight.x, blockLight: vLight.yzw,
      edges: vec4(bit(0), bit(1), bit(2), bit(3)), seams: vec4(bit(4), bit(5), bit(6), bit(7)), uv: vUv.xy,
      tangent: select(axis.equal(int(0)), vec3(0, 0, 1), vec3(1, 0, 0)), bitangent: select(axis.equal(int(1)), vec3(0, 0, 1), vec3(0, 1, 0)),
      shape: vShape.xyz, worn: vShape.w, cell: vCell, filled: vUv.w,
    };
  }

  get sheets(): number { return this.bands.reduce((n, b) => n + b.count, 0); }
  dispose(): void { (rimTable.image.data as unknown as Uint8Array).fill(0); rimTable.dispose(); rimTable.needsUpdate = true; (rimOrigin.value as THREE.Vector3).set(0, -9999, 0); for (const b of this.bands) b.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ivec3of = (v: N): N => (TSL as any).ivec3(v);

/** A decoded vertex that also knows the shape it was given. */
export interface ShapedVertex extends TerrainVertex {
  /** Smooth direction out of the shaped surface. */
  shape: N;
  /** 0..1: how much has been worn away here, and how much has gathered. */
  worn: N; filled: N;
  /** World cell of the block. */
  cell: N;
}
