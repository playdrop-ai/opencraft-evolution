/** CPU-only cloud geometry. The worker transfers these buffers directly to the renderer. */
export interface CloudData {
  position: Float32Array;
  facet: Float32Array;
  soft: Float32Array;
  mark: Float32Array;
  index: Uint16Array | Uint32Array;
}

/** Where a heap stands: its compass angle from the great bank in degrees, how high its base lies, and its size in cubes. */
export interface Heap { yaw: number; base: number; wide: number; tall: number; deep: number; seed: number }
/**
 * The first heap is the great bank. The shared sky rule says where it stands: 30 degrees beside the landmark of the first
 * view, on the left in one world and on the right in the next. So nothing hangs above ten degrees around 30 on either
 * side of it, and the landmark has open sky over it. One big bank for every direction one can look, never two of a size
 * side by side, with small heaps and scraps between them; and more open blue the higher one looks.
 */
export const HEAPS: readonly Heap[] = [
  { yaw: 0, base: 8, wide: 52, tall: 19, deep: 11, seed: 31 }, { yaw: 72, base: 11, wide: 45, tall: 17, deep: 10, seed: 43 },
  { yaw: 134, base: 10, wide: 49, tall: 19, deep: 12, seed: 3 }, { yaw: 193, base: 11, wide: 40, tall: 17, deep: 11, seed: 11 },
  { yaw: 242, base: 10, wide: 32, tall: 13, deep: 9, seed: 19 }, { yaw: 291, base: 9, wide: 45, tall: 18, deep: 11, seed: 23 },
  { yaw: 165, base: 22, wide: 20, tall: 8, deep: 7, seed: 5 }, { yaw: 220, base: 24, wide: 24, tall: 8, deep: 8, seed: 7 }, { yaw: 268, base: 25, wide: 18, tall: 7, deep: 5, seed: 13 },
  { yaw: 310, base: 33, wide: 19, tall: 8, deep: 7, seed: 17 }, { yaw: 52, base: 32, wide: 19, tall: 8, deep: 8, seed: 29 }, { yaw: 102, base: 24, wide: 20, tall: 8, deep: 7, seed: 37 },
  { yaw: 163, base: 7, wide: 17, tall: 7, deep: 5, seed: 61 }, { yaw: 219, base: 7, wide: 19, tall: 7, deep: 5, seed: 67 }, { yaw: 266, base: 8, wide: 18, tall: 7, deep: 5, seed: 71 }, { yaw: 330, base: 5, wide: 16, tall: 6, deep: 5, seed: 73 },
  { yaw: 151, base: 36, wide: 26, tall: 7, deep: 10, seed: 41 }, { yaw: 206, base: 39, wide: 19, tall: 5, deep: 8, seed: 59 }, { yaw: 283, base: 38, wide: 22, tall: 7, deep: 9, seed: 47 }, { yaw: 1, base: 40, wide: 25, tall: 7, deep: 10, seed: 53 },
];
/** Blocks from the camera to a heap, and the edge of one cube there: a little under one degree. */
export const AWAY = 520, CUBE = 8;
/** Degrees from which one looks down on the top of a heap that stands low, and up at the base of one overhead. */
const TIP = 15, OVERHEAD = -30;
const dice = (seed: number) => { let s = Math.imul(seed, 0x9e3779b1) >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

/** The cubes of a heap: domes that lean on each other over one flat base, drawn in a little at the foot. */
export function heapCubes(h: Heap): (x: number, y: number, z: number) => boolean {
  const rnd = dice(h.seed), domes: { x: number; z: number; r: number; top: number }[] = [], main = 0.3 + rnd() * 0.4;
  const count = Math.max(3, Math.round(h.wide / 4.2));
  for (let i = 0; i < count; i++) {
    const at = (i + 0.5) / count + (rnd() - 0.5) * 0.06, near = 1 - Math.min(1, Math.abs(at - main) / Math.max(main, 1 - main)), rise = 0.26 + 0.74 * near ** 0.8;
    const top = Math.max(2, h.tall * rise * (0.78 + rnd() * 0.22) * (i % 2 ? 0.8 : 1)), r = Math.max(2.1, Math.min(h.deep * 0.5, 1.7 + top * 0.62));
    domes.push({ x: r + at * (h.wide - 2 * r), z: h.deep / 2 + (rnd() - 0.5) * Math.max(0, h.deep - 2 * r), r, top });
  }
  // Small puffs in front of the big domes: the steps between them give the front its light and shade.
  for (let i = 0; i < Math.round(count * 0.8); i++) { const r = 1.8 + rnd() * 1.3; domes.push({ x: r + rnd() * (h.wide - 2 * r), z: h.deep - r - rnd(), r, top: 1.6 + rnd() * h.tall * 0.3 }); }
  const high = new Float32Array(h.wide * h.deep);
  for (let z = 0; z < h.deep; z++) for (let x = 0; x < h.wide; x++) for (const d of domes) {
    const q = Math.hypot(x + 0.5 - d.x, z + 0.5 - d.z) / d.r;
    if (q < 1) high[z * h.wide + x] = Math.max(high[z * h.wide + x], Math.round(d.top * Math.sqrt(1 - q * q)));
  }
  const at = (x: number, z: number) => (x < 0 || z < 0 || x >= h.wide || z >= h.deep ? 0 : high[z * h.wide + x]);
  // Where a neighbour is missing, the lowest cube is missing too, so the base is round and not a tray.
  const foot = (x: number, z: number) => (at(x, z) > 1 && Math.min(at(x - 1, z), at(x + 1, z), at(x, z + 1), at(x, z - 1)) === 0 ? 1 : 0);
  return (x, y, z) => y >= foot(x, z) && y < at(x, z);
}

const FACES: readonly (readonly [number, number, number])[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
type V3 = [number, number, number];
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], inner = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** All heaps as one mesh, in blocks around the camera. */
export function buildClouds(heaps: readonly Heap[] = HEAPS): CloudData {
  const place: number[] = [], facet: number[] = [], soft: number[] = [], mark: number[] = [], index: number[] = [];
  for (const h of heaps) {
    const has = heapCubes(h), yaw = (h.yaw * Math.PI) / 180, lift = ((h.base + h.tall * 0.45) * Math.PI) / 180, k = Math.min(1, Math.max(0, (h.base - 24) / 14));
    const flat: V3 = [Math.sin(yaw), 0, Math.cos(yaw)], out = unit([flat[0] * Math.cos(lift), Math.sin(lift), flat[2] * Math.cos(lift)]);
    // Three axes of the heap: along it, up through it, and toward the viewer. `lean` is how far it is tipped forward.
    const lean = lift + ((TIP + (OVERHEAD - TIP) * k) * Math.PI) / 180, right: V3 = [-Math.cos(yaw), 0, Math.sin(yaw)];
    const up: V3 = [-flat[0] * Math.sin(lean), Math.cos(lean), -flat[2] * Math.sin(lean)], near: V3 = [-flat[0] * Math.cos(lean), -Math.sin(lean), -flat[2] * Math.cos(lean)];
    const turn = (v: readonly number[]): V3 => add(add([right[0] * v[0], right[1] * v[0], right[2] * v[0]], up, v[1]), near, v[2]);
    const at = (x: number, y: number, z: number): V3 => add([out[0] * AWAY, out[1] * AWAY, out[2] * AWAY], turn([(x - h.wide / 2) * CUBE, (y - h.tall * 0.45) * CUBE, (z - h.deep / 2) * CUBE]));
    const rnd = dice(h.seed + 900);
    for (let z = 0; z < h.deep; z++) for (let y = 0; y < h.tall + 2; y++) for (let x = 0; x < h.wide; x++) {
      if (!has(x, y, z)) continue;
      // Keep the random sequence even when an interior cube has no face to draw.
      const tone = rnd();
      if (has(x + 1, y, z) && has(x - 1, y, z) && has(x, y + 1, z) && has(x, y - 1, z) && has(x, y, z + 1) && has(x, y, z - 1)) continue;
      // Which way the heap as a whole curves here: away from where most cubes are.
      let sx = 0, sy = 0, sz = 0;
      for (let c = -2; c <= 2; c++) for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) if (has(x + a, y + b, z + c)) { const w = 1 / (a * a + b * b + c * c + 0.5); sx -= a * w; sy -= b * w; sz -= c * w; }
      const curve = turn(unit([sx, sy, sz]));
      let thick = 0; for (let c = 0; c < h.deep; c++) if (has(x, y, c)) thick++;
      for (const f of FACES) {
        if (has(x + f[0], y + f[1], z + f[2])) continue;
        const normal = turn(f), middle = at(x + 0.5 + f[0] / 2, y + 0.5 + f[1] / 2, z + 0.5 + f[2] / 2);
        if (inner(normal, middle) >= 0) continue;
        const a: V3 = f[0] ? [0, 0, 1] : [1, 0, 0], b: V3 = f[1] ? [0, 0, 1] : [0, 1, 0], first = place.length / 3;
        const open = (i: number, j: number) => !has(x + f[0] + a[0] * i + b[0] * j, y + f[1] + a[1] * i + b[1] * j, z + f[2] + a[2] * i + b[2] * j);
        for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const c = [x + 0.5 + (f[0] + a[0] * i + b[0] * j) / 2, y + 0.5 + (f[1] + a[1] * i + b[1] * j) / 2, z + 0.5 + (f[2] + a[2] * i + b[2] * j) / 2];
          place.push(...at(c[0], c[1], c[2])); facet.push(...normal, tone); soft.push(...curve, y / h.tall);
          const s = +!open(i, 0), t = +!open(0, j), shut = s && t ? 3 : s + t + +!open(i, j);
          mark.push((i + 1) / 2, (j + 1) / 2, 1 - shut / 3, Math.exp((1 - thick) * 0.32));
        }
        index.push(first, first + 1, first + 2, first, first + 2, first + 3);
      }
    }
  }
  return {
    position: new Float32Array(place), facet: new Float32Array(facet), soft: new Float32Array(soft),
    mark: new Float32Array(mark), index: place.length / 3 > 65535 ? new Uint32Array(index) : new Uint16Array(index),
  };
}
