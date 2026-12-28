/**
 * The land as one body: where each corner of a block goes when natural ground is seen as a slope, a cliff or a hollow
 * and not as steps. Looks that draw the skin of the land (`skin.ts`) use it; no rule ever reads it.
 *
 * Around a corner the cells within four blocks are weighed like through a soft round window. Half full means that the
 * corner lies on the surface already; fuller or emptier tells how far away the surface runs, and where the weight lies
 * tells which way is out. On an even slope of steps all corners meet on one plane. Rock breaks into plates several blocks
 * wide, soil heaves a little. No corner goes farther than `BODY_MOST` along x, y or z.
 *
 * It is worked out from the land as it was made, before anybody dug or built. So a hole does not dent the hill around
 * it, and no other region has to be drawn anew. Corners that touch a changed cell or something built stay as they are.
 * Corners at the edge of water run out over it and dip under, see `lap`.
 *
 * One word a corner:
 *   where it goes, five bits an axis from bit 0, 16: stays, see `stepOf`: fine steps near the cube, wider ones far from it |
 *   the way out of the surface, folded onto a square, seven bits each from bit 15 and 22 | how much of this counts, three bits from bit 29, 7: all of it
 */
import { BLOCK, BLOCKS } from "../content/blocks";
import { CHUNK, HEIGHT, REGION } from "../contract";
import { keyOf, type ChunkStore } from "./chunks";
import type { EditStore } from "./edits";
import { BARK, LEAVES, MATTER, PLANTS, SPLIT } from "./matter";
import { V_WALL } from "./variants";

/** Blocks to every side that count, and how soft the window is. */
const REACH = 4, SOFT = 1.5;
/** Farthest that a corner goes along one axis, in blocks: a pit may fill by so much, while what stands out gives way by half a block at most. */
export const BODY_MOST = 0.96;
/** Steps to each side in which that is written down, and how much wider they get on the way out. */
export const BODY_STEPS = 15, BODY_BEND = 1.35;
const N = CHUNK * REGION, PAD = REACH + 1, W = N + PAD * 2, LAYER = W * W, C = N + 3;

/** How far a shore runs out over its water at the middle, and how far it lies under the top of its blocks there: water stands an eighth under it. */
const LAPS = 0.42, SINKS = 0.19, BEHIND = 0, BY = 3;

/** What a cell means for the surface around it: 0 open, 1 natural, 2 made by hand or otherwise not to be touched, 3 water. */
export const KIND = Uint8Array.from({ length: 1024 }, (_, id) => {
  const b = BLOCKS[id];
  if (!b || id === 0 || PLANTS[id] || b.shape === "plant" || b.shape === "crop" || b.shape === "ladder" || b.shape === "layer" || b.shape === "flat" || b.family === "leaf") return 0;
  if (b.shape === "liquid") return 3;
  return MATTER[id] ? 1 : 2;
});
/** A torch that was stuck into the ground. It is no wall: the ground around it goes on in one piece, only it does not sink under the foot of the stick. */
export const stuck = (state: number): boolean => (state & 1023) === BLOCK.torch && ((state >> 10) & V_WALL) === 0;
const STICK = 64;
/** The same with how it breaks from bit 2 and bark at bit 4, and whether a block fills its cell: 1 ground, 2 made by hand. Trees are not part of the ground they stand on. */
const NOW = Uint8Array.from(KIND, (k, id) => k | (SPLIT[id] << 2) | (BARK[id] << 4));
const SOLID = Uint8Array.from({ length: 1024 }, (_, id) => {
  const b = BLOCKS[id];
  if (!b || id === 0 || LEAVES[id] || BARK[id]) return 0;
  return MATTER[id] ? 1 : b.shape === "cube" || b.shape === "half" || b.shape === "stair" ? 2 : 0;
});

// Weights of the eight cells along one axis, and the way to each.
const weight = Array.from({ length: REACH * 2 }, (_, i) => Math.exp(-((i - REACH + 0.5) ** 2) / (2 * SOFT * SOFT))), sum = weight.reduce((a, b) => a + b, 0);
const G = Float64Array.from(weight, (w) => w / sum), D = Float64Array.from(weight, (w, i) => (w / sum) * (i - REACH + 0.5));
/** The same added up for any eight cells above each other, one bit a cell. */
const UP = new Float64Array(256), UPWARD = new Float64Array(256);
for (let m = 0; m < 256; m++) for (let i = 0; i < 8; i++) if (m & (1 << i)) { UP[m] += G[i]; UPWARD[m] += D[i]; }
/** Weight of an even half of space along its way out. */
const HALF = UPWARD[0xf0];

/** How far inside the surface a place lies whose window is filled by this share, in blocks: the bell curve added up, turned round. */
export function depthOf(share: number): number {
  const p = Math.min(0.999, Math.max(0.001, share)), low = p < 0.5, t = Math.sqrt(-2 * Math.log(low ? p : 1 - p));
  const v = t - (2.515517 + t * (0.802853 + t * 0.010328)) / (1 + t * (1.432788 + t * (0.189269 + t * 0.001308)));
  return (low ? -v : v) * SOFT;
}
const hash = (x: number, y: number, z: number): number => { let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177)) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); return (n ^ (n >>> 16)) >>> 0; };
/** Plates of rock: which of the scattered points around is nearest, and how far that plate stands out, -1 to 1. */
function plate(x: number, y: number, z: number): number {
  const px = x / 5.2, py = y / 3.7, pz = z / 5.2, i = Math.floor(px), j = Math.floor(py), k = Math.floor(pz); let best = 9, out = 0;
  for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
    const h = hash(i + a, j + b, k + c), dx = i + a + (h & 255) / 255 - px, dy = j + b + ((h >>> 8) & 255) / 255 - py, dz = k + c + ((h >>> 16) & 255) / 255 - pz, d = dx * dx + dy * dy + dz * dz;
    if (d < best) { best = d; out = (h >>> 24) / 127.5 - 1; }
  }
  return out;
}
/** Slow hills, -1 to 1, so that no slope is a plane drawn with a ruler. */
function swell(x: number, y: number, z: number): number {
  const px = x / 6.3, py = y / 6.3, pz = z / 6.3, i = Math.floor(px), j = Math.floor(py), k = Math.floor(pz), e = (v: number): number => v * v * (3 - 2 * v), u = e(px - i), v = e(py - j), w = e(pz - k), at = (a: number, b: number, c: number): number => (hash(i + a, j + b + 977, k + c) & 0xffff) / 32767.5 - 1;
  const l = (a: number, b: number, t: number): number => a + (b - a) * t;
  return l(l(l(at(0, 0, 0), at(1, 0, 0), u), l(at(0, 1, 0), at(1, 1, 0), u), v), l(l(at(0, 0, 1), at(1, 0, 1), u), l(at(0, 1, 1), at(1, 1, 1), u), v), w);
}

/** The twelve sides that can meet at a corner: the cell before each of them (bit 0 x, 1 y, 2 z), and the two ways along it, as twice the axis and one more for forward. */
const PAIRS = Uint8Array.from([0, 1, 2].flatMap((a) => { const u = (a + 1) % 3, v = (a + 2) % 3; return [0, 1].flatMap((du) => [0, 1].flatMap((dv) => [(du << u) | (dv << v), u * 2 + du, v * 2 + dv])); }));

/** Whether two lists begin with the same cells; there are always whole fours of them. */
function same(p: Uint8Array, q: Uint8Array, count: number): boolean { const a = new Uint32Array(p.buffer, 0, count >> 2), b = new Uint32Array(q.buffer, 0, count >> 2); for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; }
const step5 = (v: number): number => 16 + Math.sign(v) * Math.min(BODY_STEPS, Math.round((Math.abs(v) / BODY_MOST) ** (1 / BODY_BEND) * BODY_STEPS));
/** How far one of the five bits goes, in blocks. */
export const stepOf = (n: number): number => Math.sign(n - 16) * Math.min(1, Math.abs(n - 16) / BODY_STEPS) ** BODY_BEND * BODY_MOST;
const STEPS = Float64Array.from({ length: 32 }, (_, n) => stepOf(n));
/** A corner that goes nowhere, ground that looks up. */
export const STILL = pack(0, 0, 0, 0, 1, 0, 0);
/** The word of a corner that goes (x, y, z) and looks along (a, b, c); `counts` 0 to 1. */
export function pack(x: number, y: number, z: number, a: number, b: number, c: number, counts: number): number {
  const l = Math.abs(a) + Math.abs(b) + Math.abs(c) || 1; let u = a / l, v = c / l;
  if (b < 0) { const o = u; u = (1 - Math.abs(v)) * (u >= 0 ? 1 : -1); v = (1 - Math.abs(o)) * (v >= 0 ? 1 : -1); }
  return (step5(x) | (step5(y) << 5) | (step5(z) << 10) | ((63 + Math.round(u * 63)) << 15) | ((63 + Math.round(v * 63)) << 22) | (Math.round(counts * 7) << 29)) >>> 0;
}
export const goesOf = (w: number): [number, number, number] => [STEPS[w & 31], STEPS[(w >>> 5) & 31], STEPS[(w >>> 10) & 31]];
export function looksOf(w: number): [number, number, number] {
  let a = ((w >>> 15) & 127) / 63 - 1, b = ((w >>> 22) & 127) / 63 - 1; const y = 1 - Math.abs(a) - Math.abs(b), under = Math.max(-y, 0);
  a -= a >= 0 ? under : -under; b -= b >= 0 ? under : -under;
  const l = Math.hypot(a, y, b) || 1; return [a / l, y / l, b / l];
}
export const countsOf = (w: number): number => (w >>> 29) / 7;

/** What the records of the land (skin.ts) ask about its corners: the word of one, the same without working it out, and how closed in it lies. */
export interface Form { corner(x: number, y: number, z: number): number; seen(x: number, y: number, z: number): number; hollow(x: number, y: number, z: number): number }
/** For looks that draw blocks: nothing goes anywhere, and nothing has to be worked out. */
export const FLAT: Form = { corner: () => STILL, seen: () => STILL, hollow: () => 0 };

export class Body implements Form {
  /** Full cells of the land as it was made. */
  private readonly full = new Uint8Array(LAYER * HEIGHT);
  /** Eight of them above each other in one byte: bit 4 is the cell itself. */
  private readonly eight = new Uint8Array(LAYER * (HEIGHT + 1));
  /** The cells as they are now (`NOW`); bit 5: somebody dug here, or filled it with ground. */
  private readonly now = new Uint8Array(LAYER * HEIGHT);
  // By corner, from one before the region to one behind it: where it goes, which way is out of the soft window, and how much it counts. 255: not known yet.
  private readonly to = new Float32Array(C * C * (HEIGHT + 1) * 6);
  private readonly counts = new Uint8Array(C * C * (HEIGHT + 1));
  private readonly bend = new Uint8Array(C * C * (HEIGHT + 1));
  private readonly words = new Uint32Array(C * C * (HEIGHT + 1));
  // Eight columns side by side along x, weighed: how full, how much of that toward x and toward y. Corners behind each other share seven of their eight rows.
  private readonly rows = new Float32Array(C * W * (HEIGHT + 1) * 3);
  private readonly rowKnown = new Uint8Array(C * W * (HEIGHT + 1));
  /** The six steps to the next corners, once they have moved, and which of them are worked out. */
  private readonly steps = new Float64Array(18);
  private x0 = 0; private z0 = 0; private top = 0;

  // What the last region was made of. Digging changes a few cells of the same region again and again, never the land as it was made.
  private readonly fullWas = new Uint8Array(LAYER * HEIGHT);
  private readonly nowWas = new Uint8Array(LAYER * HEIGHT);
  private was = "";
  /** Regions begun, and how many of them could keep what was known. For tests. */
  readonly tally = { begun: 0, kept: 0 };

  /** Takes in one region with the land around it. The ring of chunks around must be loaded. */
  begin(store: ChunkStore, edits: EditStore | null, rx: number, rz: number, maxY: number): void {
    const x0 = rx * N, z0 = rz * N, top = Math.min(HEIGHT - 1, maxY + REACH), { full, eight, now } = this, made: number[] = [];
    this.x0 = x0; this.z0 = z0; this.top = top;
    full.fill(0, 0, (top + 1) * LAYER); now.fill(0, 0, (top + 1) * LAYER);
    for (let cz = -1; cz <= REGION; cz++) for (let cx = -1; cx <= REGION; cx++) {
      const kx = rx * REGION + cx, kz = rz * REGION + cz, c = store.at(kx, kz); if (!c) continue;
      const ox = cx * CHUNK + PAD, oz = cz * CHUNK + PAD, a0 = Math.max(0, -ox), a1 = Math.min(CHUNK, W - ox), b0 = Math.max(0, -oz), b1 = Math.min(CHUNK, W - oz), { blocks } = c;
      for (let y = 0; y <= top; y++) for (let b = b0; b < b1; b++) {
        let from = (y << 8) | (b << 4) | a0, to = y * LAYER + (b + oz) * W + a0 + ox;
        for (let a = a0; a < a1; a++, from++, to++) { const id = blocks[from] & 1023; if (!id) continue; now[to] = stuck(blocks[from]) ? STICK : NOW[id]; const s = SOLID[id]; if (s) { full[to] = s; if (s === 2) made.push(to); } }
      }
      const was = edits?.origins(keyOf(kx, kz));
      if (was) for (let i = 0; i < was.length; i += 2) {
        const index = was[i], y = index >> 8, a = index & 15, b = (index >> 4) & 15; if (y > top || a < a0 || a >= a1 || b < b0 || b >= b1) continue;
        const to = y * LAYER + (b + oz) * W + a + ox, before = SOLID[was[i + 1] & 1023];
        if (before !== SOLID[blocks[index] & 1023]) now[to] |= 32;
        full[to] = before; if (before === 2) made.push(to);
      }
    }
    // What the builders of the land set into the ground counts as ground, their walls do not: paving lies between earth on two sides at least.
    const held: number[] = [];
    for (const at of made) {
      if (full[at] !== 2) continue; let sides = at + LAYER < full.length && full[at + LAYER] === 1 ? 2 : 0;
      const x = at % W, z = Math.floor((at % LAYER) / W);
      for (const [step, room] of [[1, W - 1 - x], [-1, x], [W, W - 1 - z], [-W, z]]) { let p = at; for (let k = 0; k < Math.min(REACH, room); k++) { p += step; if (full[p] !== 2) break; } if (full[p] === 1) sides++; }
      if (sides >= 2) held.push(at);
    }
    for (const at of made) if (full[at] === 2) full[at] = 0;
    for (const at of held) full[at] = 1;
    const cells = (top + 1) * LAYER, name = `${rx},${rz},${top}`; this.tally.begun++;
    if (name === this.was && same(full, this.fullWas, cells) && this.mend(cells)) { this.tally.kept++; return; }
    this.was = name; this.fullWas.set(full.subarray(0, cells)); this.nowWas.set(now.subarray(0, cells));
    const known = C * C * Math.min(HEIGHT + 1, top + 2); this.counts.fill(255, 0, known); this.words.fill(0, 0, known); this.rowKnown.fill(0, 0, C * W * Math.min(HEIGHT + 1, top + 2));
    // Under the world lies rock.
    for (let c = 0; c < LAYER; c++) {
      let bits = 0x0f; for (let i = 0; i < REACH; i++) if (full[i * LAYER + c]) bits |= 16 << i;
      for (let y = 0; y <= top + 1; y++) { eight[y * LAYER + c] = bits; const next = y + REACH; bits = (bits >> 1) | (next <= top && full[next * LAYER + c] ? 128 : 0); }
    }
  }

  /** Forgets only the corners around cells that are not what they were. False when too much has changed. */
  private mend(cells: number): boolean {
    const { now, nowWas, counts, words } = this, a = new Uint32Array(now.buffer, 0, cells >> 2), b = new Uint32Array(nowWas.buffer, 0, cells >> 2), found: number[] = [];
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { for (let k = i * 4; k < i * 4 + 4; k++) if (now[k] !== nowWas[k]) found.push(k); if (found.length > 400) return false; }
    for (const at of found) {
      // Water that comes or goes also decides how low the ground around it may lie.
      const wet = (now[at] & 3) === 3 || (nowWas[at] & 3) === 3, near = wet ? BY - 1 : 0; nowWas[at] = now[at];
      // Corner 0 of the lists lies one before the region. A cell moves its own eight corners, and those turn the ones beside them.
      const x = (at % W) - REACH, z = Math.floor((at % LAYER) / W) - REACH, y = Math.floor(at / LAYER);
      for (let j = -1; j <= 2; j++) for (let k = -1 - near; k <= 2 + near; k++) for (let i = -1 - near; i <= 2 + near; i++) {
        const cx = x + i, cy = y + j, cz = z + k; if (cx < 0 || cz < 0 || cy < 0 || cx >= C || cz >= C || cy > this.top + 1) continue;
        const slot = (cy * C + cz) * C + cx; words[slot] = 0; if (i >= -near && i <= 1 + near && j >= 0 && j <= 1 && k >= -near && k <= 1 + near) counts[slot] = 255;
      }
    }
    return true;
  }

  /** Works out where a corner goes; x and z count from one before the region. Returns its place in the lists. */
  private find(x: number, y: number, z: number): number {
    const slot = (y * C + z) * C + x; if (this.counts[slot] !== 255) return slot;
    const { eight, now, to, top, rows, rowKnown } = this, o = slot * 6; let ground = 0, trunks = 0, hard = 0, held = y > top, shore = false, stick = false;
    if (y <= top && y > 0) for (let i = 0; i < 8; i++) {
      const at = (y - 1 + ((i >> 1) & 1)) * LAYER + (z + REACH - 1 + (i >> 2)) * W + x + REACH - 1 + (i & 1), n = now[at], k = n & 3;
      if (n & STICK) stick = true;
      if (n & 32 || k === 2) held = true; else if (k === 3 && !(i & 2) && (now[at + LAYER] & 3) !== 3) shore = true;
      if (k === 1) { hard += (n >> 2) & 3; if (n & 16) trunks++; else ground++; }
    } else held = true;
    to.fill(0, o, o + 6); to[o + 4] = 1; this.counts[slot] = 0; this.bend[slot] = 0;
    if (!ground) return slot;
    if (shore) { if (!held) this.lap(slot, x, y, z); return slot; }
    let share = 0, gx = 0, gy = 0, gz = 0;
    for (let k = 0; k < 8; k++) {
      const r = (y * W + z + k) * C + x, r3 = r * 3;
      if (!rowKnown[r]) {
        let at = y * LAYER + (z + k) * W + x, row = 0, rowX = 0, rowY = 0; rowKnown[r] = 1;
        for (let i = 0; i < 8; i++, at++) { const m = eight[at]; if (m) { const u = UP[m], w = G[i]; row += w * u; rowX += D[i] * u; rowY += w * UPWARD[m]; } }
        rows[r3] = row; rows[r3 + 1] = rowX; rows[r3 + 2] = rowY;
      }
      const w = G[k], row = rows[r3]; share += w * row; gx += w * rows[r3 + 1]; gy += w * rows[r3 + 2]; gz += D[k] * row;
    }
    const l = Math.hypot(gx, gy, gz), sure = l / HALF; if (sure < 0.05) return slot;
    const nx = -gx / l, ny = -gy / l, nz = -gz / l, level = Math.abs(ny) ** 6, wx = this.x0 + x - 1, wz = this.z0 + z - 1, split = Math.round(hard / (ground + trunks)) / 3;
    let out = depthOf(share) + split * plate(wx, y, wz) * 0.24 * (1 - 0.82 * level) + (1 - split) * swell(wx, y, wz) * 0.11;
    // Even slopes keep their plane; only what would go too far is held back, and softly.
    const most = Math.max(Math.abs(nx), Math.abs(ny), Math.abs(nz)), far = Math.abs(out) * most, soft = out > 0 ? 0.62 : 0.55, room = (out > 0 ? BODY_MOST : 0.8) - 0.02 - soft; if (far > soft) out *= (soft + room * (1 - Math.exp((soft - far) / room))) / far;
    // Walls one block thick, single blocks and thin roofs would vanish.
    let counts = Math.min(1, Math.max(0, (sure - 0.24) / 0.16)); if (held) counts = 0; else if (trunks) counts *= Math.min(1, Math.max(0.35, Math.abs(out) * 4));
    to[o] = nx * out; to[o + 1] = ny * out; to[o + 2] = nz * out; to[o + 3] = nx; to[o + 4] = ny; to[o + 5] = nz;
    if (stick) to[o + 1] = Math.min(0.12, Math.max(0, to[o + 1]));
    // Behind a shore the ground lies above the water at once, or it would show how far the water is drawn.
    if (ny > 0.3 && to[o + 1] * counts < BEHIND && this.byWater(x, y, z)) to[o + 1] = BEHIND;
    this.counts[slot] = Math.round(counts * 7); this.bend[slot] = share > 0.5 ? Math.min(3, Math.round((1 - sure) * 5)) : 0;
    return slot;
  }

  /** Whether a liquid has its surface in the layer below a corner, within `BY` blocks of it. */
  private byWater(x: number, y: number, z: number): boolean {
    const { now } = this, first = (y - 1) * LAYER + (z + REACH - BY) * W + x + REACH - BY;
    for (let k = 0; k < BY * 2; k++) for (let i = 0; i < BY * 2; i++) { const at = first + k * W + i; if ((now[at] & 3) === 3 && (now[at + LAYER] & 3) !== 3) return true; }
    return false;
  }

  /**
   * A corner at the edge of still water. Seen from above, the shore runs smoothly through the steps of its blocks, a little out
   * over the water, for that is drawn square by square and ends with them; and it slides under the surface there, so the line
   * where the two meet is one of the land and not of the squares.
   */
  private lap(slot: number, x: number, y: number, z: number): void {
    const { full, to } = this, o = slot * 6, first = (y - 1) * LAYER; let share = 0, gx = 0, gz = 0;
    for (let k = 0; k < 8; k++) for (let i = 0; i < 8; i++) if (full[first + (z + k) * W + x + i]) { const w = G[k] * G[i]; share += w; gx += D[i] * G[k]; gz += D[k] * G[i]; }
    const l = Math.hypot(gx, gz); if (l / HALF < 0.2) return;
    const nx = -gx / l, nz = -gz / l, wx = this.x0 + x - 1, wz = this.z0 + z - 1, out = Math.min(0.48, Math.max(0.08, depthOf(share) + LAPS + swell(wx, y, wz) * 0.16)) / Math.max(Math.abs(nx), Math.abs(nz), 0.8);
    to[o] = nx * out; to[o + 1] = -SINKS; to[o + 2] = nz * out; to[o + 3] = nx * 0.2; to[o + 4] = 0.98; to[o + 5] = nz * 0.2;
    this.counts[slot] = 7;
  }

  /** The word of a corner, counted in blocks from the corner of the region, 0 to 32 along x and z. */
  corner(x: number, y: number, z: number): number {
    const slot = this.find(x + 1, y, z + 1), known = this.words[slot]; if (known) return known;
    const { to, counts, now, top, steps } = this, o = slot * 6, own = counts[slot] / 7;
    // The surface looks the way that the sides look which meet here, once their corners have moved.
    let ax = to[o + 3] * 0.4, ay = to[o + 4] * 0.4, az = to[o + 5] * 0.4;
    if (own > 0) {
      const px = to[o] * own, py = to[o + 1] * own, pz = to[o + 2] * own, base = (z + PAD) * W + x + PAD; let full = 0, known = 0;
      for (let i = 0; i < 8; i++) { const h = y - 1 + ((i >> 1) & 1); if (h < 0 || (h <= top && (now[h * LAYER + base - (i & 4 ? 0 : W) - (i & 1 ? 0 : 1)] & 19) === 1)) full |= 1 << i; }
      for (let q = 0; q < 36; q += 3) {
        const low = (full >> PAIRS[q]) & 1; if (low === ((full >> (PAIRS[q] | (1 << (q / 12 | 0)))) & 1)) continue;
        const u = PAIRS[q + 1] * 3, v = PAIRS[q + 2] * 3;
        for (let e = u, turn = 0; turn < 2; e = v, turn++) {
          if (known & (1 << e)) continue; known |= 1 << e;
          const d = e % 6 ? 1 : -1, dx = e < 6 ? d : 0, dy = e > 5 && e < 12 ? d : 0, dz = e > 11 ? d : 0, next = this.find(x + 1 + dx, Math.max(0, y + dy), z + 1 + dz), n = next * 6, c = counts[next] / 7;
          steps[e] = to[n] * c - px + dx; steps[e + 1] = to[n + 1] * c - py + dy; steps[e + 2] = to[n + 2] * c - pz + dz;
        }
        const s = (u % 6 === v % 6 ? 1 : -1) * (low ? 1 : -1);
        ax += (steps[u + 1] * steps[v + 2] - steps[u + 2] * steps[v + 1]) * s; ay += (steps[u + 2] * steps[v] - steps[u] * steps[v + 2]) * s; az += (steps[u] * steps[v + 1] - steps[u + 1] * steps[v]) * s;
      }
    }
    return (this.words[slot] = pack(to[o], to[o + 1], to[o + 2], ax, ay, az, own));
  }
  /** How closed in a corner lies, 0 to 3, after `corner` has been asked. */
  hollow(x: number, y: number, z: number): number { return this.bend[(y * C + z + 1) * C + x + 1]; }
  /** The word that a side has asked for already, or one that says nothing. */
  seen(x: number, y: number, z: number): number { return this.words[(y * C + z + 1) * C + x + 1] || STILL; }
}
