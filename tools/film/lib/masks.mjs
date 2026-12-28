/**
 * Transitions between two recorded pictures of the same frame. Every one of them is a number for each pixel that says how
 * far away the new picture still is there, and a front that moves past those numbers. What changes from one to the next is
 * only where the numbers come from:
 *
 *   on the screen    "diagonal" a slanted edge, "tiles" squares that turn over one by one
 *   in the world     "blocks" every block of the land turns over for itself, "depth" a front that runs into the distance,
 *                    "ring" a ring that travels over the land from a point in it
 *
 * World transitions need the depth stream of the take (depth: true in the shot) and the camera of each frame, both of
 * which the recorder wrote down. They stay fixed to hills and walls while the camera moves.
 *
 * Three rules keep a transition on its beat and everybody in one piece:
 *
 *   It begins on its frame. Before the first frame is mixed, the numbers of the whole picture are looked through. The front
 *   starts where the nearest `first` of the picture (1.6 %) has already arrived, not at a zero that nobody can see, and from
 *   there on it is led by how much of the picture it covers. It neither waits where nothing is in view nor leaps at the end.
 *
 *   The sky has a front of its own. It has no place in the land, so it rises from the horizon, begins before the middle of
 *   the transition and arrives at the top of the picture in the last frame.
 *
 *   Whoever it starts from stays whole. The front and its glow are as wide as a person, and a front that begins at
 *   somebody's feet would bleach them for a third of a second and show the legs of two pictures at once. So the one named
 *   as `center`, with a mount or a rider, takes on the new look as a whole in the first frame, in clear colours, and the
 *   front begins around them. `solid` names others, or is false. Which pixels are somebody: lib/bodies.mjs.
 */
import { easing } from "./path.mjs";

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v), DEG = 180 / Math.PI;

/** sRGB to linear light and back. Pictures are mixed and lit in linear light, as the game does it. */
export const LINEAR = Float32Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
const STEPS = 4095, BACK = Uint8Array.from({ length: STEPS + 1 }, (_, i) => { const v = i / STEPS; return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)); });
export const toByte = (light) => BACK[light >= 1 ? STEPS : light <= 0 ? 0 : (light * STEPS + 0.5) | 0];

/** Any whole numbers to 0..1, the same on every machine. */
export function noise(x, y, z = 0) {
  let h = Math.imul(x | 0, 0x9e3779b1) ^ Math.imul(y | 0, 0x85ebca77) ^ Math.imul(z | 0, 0xc2b2ae3d);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** Eye of one frame as three directions. A point at depth d behind pixel (sx, sy) is eye + d * (ahead + sx * right + sy * up). */
export function lensOf({ x, y, z, yaw, pitch, fov }, w, h) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), t = Math.tan((fov * Math.PI) / 360), a = t * (w / h);
  return { x, y, z, ahead: [-sy * cp, sp, -cy * cp], right: [cy * a, 0, -sy * a], up: [sy * sp * t, cp * t, cy * sp * t] };
}
/** Where a point of the world stands in the picture, in pixels, or null when it is behind the eye. */
export function project(point, camera, [w, h]) {
  const { x, y, z, ahead, right, up } = lensOf(camera, w, h), v = [point[0] - x, point[1] - y, point[2] - z], dot = (a) => a[0] * v[0] + a[1] * v[1] + a[2] * v[2], size = (a) => a[0] ** 2 + a[1] ** 2 + a[2] ** 2, d = dot(ahead);
  return d <= 0.01 ? null : [(dot(right) / size(right) / d + 1) * w * 0.5, (1 - dot(up) / size(up) / d) * h * 0.5, d];
}
const NEAR = 0.05;
const scales = new Map();
/** Distance behind the picture plane for each 16-bit code of the depth stream. 65535 is sky. */
export function depthScale(far) {
  if (!scales.has(far)) { const s = new Float32Array(65536), k = Math.log(far / NEAR) / 65534; for (let i = 0; i < 65535; i++) s[i] = NEAR * Math.exp(i * k); s[65535] = Infinity; scales.set(far, s); }
  return scales.get(far);
}

/** Share of the distance one can see from which on land is haze. */
const HAZE = 0.45;
/**
 * Runs through the picture and hands out for each pixel the point in the world behind it: land(x, y, z, distance). For
 * sky it hands out the direction: sky(height above the horizon in degrees, direction x, z). Both return the number of the
 * pixel. `kind` notes which of the two it was.
 * Land so far away that it is only a shape in the haze belongs to the sky behind it. With a front of its own, pale spires
 * of an old day would stand for half a second before a new night. How far is measured from the first camera of the
 * transition, so that nothing changes sides while the camera flies.
 */
function overWorld({ field, kind }, { depth, camera, far, size: [w, h] }, first, land, sky) {
  if (!depth) throw new Error("This transition follows the world and needs a take with depth: true");
  const { x, y, z, ahead, right, up } = lensOf(camera, w, h), scale = depthScale(far), haze = (HAZE * far) ** 2;
  for (let row = 0, i = 0, j = 0; row < h; row++) {
    const sy = 1 - (2 * (row + 0.5)) / h, ax = ahead[0] + up[0] * sy, ay = ahead[1] + up[1] * sy, az = ahead[2] + up[2] * sy;
    for (let col = 0; col < w; col++, i++, j += 4) {
      const sx = (2 * (col + 0.5)) / w - 1, rx = ax + right[0] * sx, ry = ay, rz = az + right[2] * sx, code = depth[j] * 256 + depth[j + 1];
      if (code === 65535) { kind[i] = 1; field[i] = sky(Math.atan2(ry, Math.hypot(rx, rz)) * DEG, rx, rz); continue; }
      const d = scale[code], px = x + rx * d, py = y + ry * d, pz = z + rz * d;
      if ((px - first.x) ** 2 + (py - first.y) ** 2 + (pz - first.z) ** 2 > haze) { kind[i] = 1; field[i] = sky(Math.atan2(ry, Math.hypot(rx, rz)) * DEG, rx, rz); continue; }
      kind[i] = 0; field[i] = land(px, py, pz, d * Math.hypot(rx, ry, rz));
    }
  }
}

/** The sky of the smooth fronts: an edge three degrees soft that rises from the horizon, with a breath of glow on it. */
const RISING = (glow) => ({ soft: 3, rim: 0.55 * glow, faint: 0.35 });
/**
 * Each kind gives { still, land, sky, fill(sheet, frame, first) }.
 *   fill    writes the number of every pixel into sheet.field, and into sheet.kind whether it is land (0) or sky (1).
 *           `first` is the camera of the first frame of the transition
 *   still   the numbers do not depend on the frame, so they are made once
 *   land    how the edge looks, in the units of the numbers: `soft` its width, `rim` the width of the glow around it,
 *           `flash` the length of the glow behind it, `faint` how strong the glow is
 *   sky     the same for the sky, whose numbers are degrees above the horizon
 */
export const TRANSITIONS = {
  /** Slanted edge across the screen. angle: degrees from upright. steps: the edge climbs in that many blocks, 0 is straight. */
  diagonal({ angle = 24, steps = 18, from = "left", glow = 1 }, [w, h]) {
    const t = Math.tan((angle * Math.PI) / 180), side = h / (steps || 1);
    return {
      still: true, land: { soft: 1.5, rim: 14 * glow * (h / 1080) },
      fill({ field }) {
        for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
          const row = steps ? (Math.floor(y / side) + 0.5) * side : y + 0.5, jag = steps ? (noise(Math.floor(y / side), 3, 7) - 0.5) * side * 0.8 : 0, along = x + 0.5 + row * t + jag;
          field[i] = from === "right" ? -along : along;
        }
      },
    };
  },
  /** Squares of the screen turn over one by one. side: in pixels of a film that is 1080 high, smaller in a draft. order: 0 all at random, 1 strictly along `way`. */
  tiles({ side: full = 60, order = 0.55, way = [1, 0.6], glow = 1 }, [w, h]) {
    const side = Math.max(2, Math.round((full * h) / 1080));
    const reach = Math.abs(way[0]) * w + Math.abs(way[1]) * h;
    return {
      still: true, land: { soft: 0.004, flash: 0.07 * glow },
      fill({ field }) {
        for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
          const cx = Math.floor(x / side), cy = Math.floor(y / side), along = ((way[0] < 0 ? w - cx * side : cx * side) * Math.abs(way[0]) + (way[1] < 0 ? h - cy * side : cy * side) * Math.abs(way[1])) / reach;
          field[i] = clamp01(along * order + noise(cx, cy, 11) * (1 - order));
        }
      },
    };
  },
  /**
   * Every block of the land turns over for itself, the near ones first. center: a point in the world, the camera's first
   * place when left out. order as in tiles. The sky follows from the horizon up, in squares of the dome.
   */
  blocks({ center, order = 0.6, reach = 150, glow = 1 }) {
    return {
      still: false, land: { soft: 0.006, flash: 0.05 * glow }, sky: { soft: 0.2, flash: 2.5 * glow },
      fill(sheet, frame, first) {
        const c = frame.camera, [cx, cy, cz] = center ?? [first.x, first.y, first.z], k = 1 / Math.log(1 + reach / 6);
        overWorld(sheet, frame, first, (x, y, z, d) => {
          // A little further along the view the point lies inside the block whose face is seen.
          const push = 1 + Math.max(0.02, d * 0.0015) / d, bx = Math.floor(c.x + (x - c.x) * push), by = Math.floor(c.y + (y - c.y) * push), bz = Math.floor(c.z + (z - c.z) * push);
          return Math.log(1 + Math.hypot(bx + 0.5 - cx, by + 0.5 - cy, bz + 0.5 - cz) / 6) * k * order + noise(bx, by, bz) * (1 - order);
        }, (rise, dx, dz) => { const turn = Math.floor((Math.atan2(dz, dx) * DEG) / 3), step = Math.floor(rise / 3); return step * 3 + noise(turn, step, 5) * 14; });
      },
    };
  },
  /** A front that runs from the camera into the distance, or back from there (back: true), after the sky has come down. */
  depth({ back = false, near = 0.5, glow = 1 }) {
    return {
      still: false, back, land: { soft: 0.05, rim: 0.075 * glow }, sky: RISING(glow),
      fill(sheet, frame, first) {
        // The logarithm of the distance: a step from 2 to 4 blocks is as long as one from 50 to 100.
        const sign = back ? -1 : 1;
        overWorld(sheet, frame, first, (x, y, z, d) => sign * Math.log(Math.max(near, d)), (rise) => sign * rise);
      },
    };
  },
  /**
   * A ring that grows over the land from a point. center: that point in the world. width: of the glow, in blocks. flat: it
   * goes by the map and not up and down.
   */
  ring({ center, width = 0.9, flat = false, glow = 1 }) {
    if (!center) throw new Error("A ring needs a center in the world");
    const [cx, cy, cz] = center;
    return {
      still: false, land: { soft: 0.12, rim: width * glow }, sky: RISING(glow),
      fill(sheet, frame, first) { overWorld(sheet, frame, first, (x, y, z) => Math.hypot(x - cx, flat ? 0 : y - cy, z - cz), (rise) => rise); },
    };
  },
};
export const needsDepth = (kind) => kind === "blocks" || kind === "depth" || kind === "ring";
/** Options that every transition knows, besides its own. */
export const MIX_WORDS = ["ease", "color", "first", "sky", "solid"];
/**
 * Who stays whole in a transition: a list of names. Somebody named as its center always does, unless `solid` is false.
 * Those are the ones that `at once` belongs to; everybody else turns, also as a whole, when the front reaches them.
 */
export const solidIn = (kind, { center, solid } = {}) => {
  if (!needsDepth(kind) || solid === false) return [];
  return [...new Set([...(typeof center === "string" ? [center] : []), ...(typeof solid === "string" ? [solid] : solid ?? [])])];
};

/** Colour of the edge: the light of the lanterns, as in the wipe that the game shows on a switch. */
const LANTERN = [1, 0.694, 0.352];
/** Part of the transition in which the sky changes. */
const SKY_WINDOW = [0.38, 1], SKY_WINDOW_BACK = [0, 0.62];
/** Every how many pixels one is looked at to learn how the numbers are spread. */
const SAMPLE = 3;

/**
 * Mixes two pictures along one transition. Made once for a transition and used for all its frames. `ends` are the world of
 * its first and its last frame ({ depth, camera, far, solids } each), for the kinds that follow the world.
 *
 * Options of every kind: `ease`, `color` of the glow, `first` share of the picture that is new in the first frame, and
 * `sky: [from, to]`, the part of the transition in which the sky changes.
 */
export class Mixer {
  constructor(kind, options, size, frames, ends = null) {
    if (!TRANSITIONS[kind]) throw new Error(`Unknown transition "${kind}". Known: cut, ${Object.keys(TRANSITIONS).join(", ")}`);
    this.rule = TRANSITIONS[kind](options, size); this.size = size; this.frames = frames;
    this.ease = easing(options.ease ?? "strike"); this.color = options.color ?? LANTERN;
    const n = size[0] * size[1];
    this.sheet = { field: new Float32Array(n), kind: new Uint8Array(n) }; this.first = ends?.[0].camera ?? null;
    if (needsDepth(kind) && !ends) throw new Error(`"${kind}" has to see the world of its first and its last frame`);
    this.plan(options, ends ?? [{}]);
  }
  fill(frame) { this.rule.fill(this.sheet, { ...frame, size: this.size }, this.first); }
  /** The numbers of land and sky in one frame, sorted, from a part of the pixels. Whoever turns at once has no part in it, or the front would spend its first frames on them. */
  spread(frame) {
    this.fill(frame);
    const { field, kind } = this.sheet, [w, h] = this.size, found = [[], []], taken = (frame.solids ?? []).filter((s) => s.now).map((s) => s.core);
    for (let y = SAMPLE >> 1; y < h; y += SAMPLE) for (let x = SAMPLE >> 1; x < w; x += SAMPLE) { const i = y * w + x; if (!taken.some((core) => core[i])) found[kind[i]].push(field[i]); }
    return found.map((v) => Float32Array.from(v).sort());
  }
  /** Decides where the fronts of land and sky stand in each frame, from what is in view at the beginning and at the end. */
  plan({ first = 0.016, sky: window }, ends) {
    const { rule, frames, ease } = this, spreads = ends.map((e) => this.spread(e)), all = spreads[0][0].length + spreads[0][1].length, shares = [0, 1].map((k) => spreads[0][k].length / all);
    this.ready = rule.still;
    const windows = [[0, 1], window ?? (rule.back ? SKY_WINDOW_BACK : SKY_WINDOW)];
    if (rule.back && !window) windows[0] = [0.3, 1];
    // Whoever is alone in the picture, or nearly, has the whole time to itself.
    for (const k of [0, 1]) if (shares[1 - k] < first * 2.5) windows[k] = [0, 1];
    this.fronts = [0, 1].map((k) => {
      const { soft } = (k ? rule.sky : rule.land) ?? { soft: 0 }, [from, to] = windows[k], rows = spreads.map((s) => s[k]).filter((v) => v.length), out = new Float64Array(frames);
      // Only the one that begins with the transition has to bring the first piece, all of it.
      const start = from === 0 ? Math.min(0.5, first / Math.max(1e-6, shares[k])) : 0, valueAt = (row, share) => row[Math.min(row.length - 1, Math.max(0, Math.round(share * (row.length - 1))))];
      for (let f = 0; f < frames; f++) {
        const u = f / frames;
        if (u < from || !rows.length) { out[f] = -Infinity; continue; }
        const v = clamp01((u - from) / (to - from)), share = start + (1 - start) * ease(v), a = valueAt(rows[0], share), b = valueAt(rows.at(-1), share);
        out[f] = a + (b - a) * u + soft / 2;
      }
      return smooth(out);
    });
  }
  /**
   * `step` counts from 0. The first frame already shows a piece of the new picture, the frame after the last one all of it.
   * `solids` are those who stay whole: { mask, skin, core, box, now }, see silhouette() in lib/bodies.mjs. `now` says that they
   * show the new picture from the first frame on; without it they turn when the front has reached their middle. The light
   * keeps off their skin, but not off the ground where only the old picture had a leg.
   */
  mix(before, after, step, frame, out, solids = []) {
    const { rule, sheet: { field, kind }, color } = this;
    if (!this.ready) this.fill(frame);
    const whole = solids.map((s) => ({ ...s, turned: s.now || this.reached(s, step) }));
    const looks = [rule.land, rule.sky ?? rule.land].map(({ soft, rim = 0, flash = 0, faint }, k) => ({ front: this.fronts[k][step], half: soft / 2, soft, rim, flash, wide: rim * 5, tail: flash * 5, power: faint ?? (rim ? 0.9 : 0.55) }));
    // The glow dies down before the end. In the last frame it would otherwise go out like a lamp.
    const dying = clamp01((this.frames - 1 - step) / Math.max(1, this.frames * 0.2));
    for (const l of looks) l.power *= dying;
    let fresh = 0;
    for (let i = 0, j = 0; i < field.length; i++, j += 4) {
      const { front, half, soft, rim, flash, wide, tail, power } = looks[kind[i]], gap = front - field[i];                       // above 0 the new picture has arrived
      let share = gap >= half ? 1 : gap <= -half ? 0 : (gap + half) / soft, light = 0, clear = 1;
      for (const { mask, skin, turned } of whole) { const m = mask[i]; if (m) { share = turned ? Math.max(share, m) : Math.min(share, 1 - m); clear = Math.min(clear, 1 - (turned ? skin[i] : m)); } }
      if (share > 0.5) fresh++;
      if (!clear) light = 0;
      else if (rim && gap < wide && gap > -wide) light = Math.exp(-Math.abs(gap) / rim) * power;
      else if (flash && gap > 0 && gap < tail) light = Math.exp(-gap / flash) * power;
      light *= clear;
      if (light < 0.004) {
        if (share === 1 || share === 0) { const from = share ? after : before; out[j] = from[j]; out[j + 1] = from[j + 1]; out[j + 2] = from[j + 2]; out[j + 3] = 255; continue; }
        light = 0;
      }
      for (let k = 0; k < 3; k++) out[j + k] = toByte(LINEAR[before[j + k]] * (1 - share) + LINEAR[after[j + k]] * share + color[k] * light);
      out[j + 3] = 255;
    }
    /** Share of the picture that shows the new look in this frame. */
    this.fresh = fresh / field.length;
    return out;
  }
  /** Whether the front has passed the middle of somebody: half of their pixels lie behind it. */
  reached({ core, box: [x0, y0, x1, y1] }, step) {
    const { field, kind } = this.sheet, [w] = this.size;
    let all = 0, behind = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = y * w + x; if (core[i]) { all++; if (field[i] < this.fronts[kind[i]][step]) behind++; } }
    return behind * 2 > all;
  }
}
/** Takes the jolts out of a front without letting it wait or go back. Its first and last places stay as they are. */
function smooth(fronts) {
  const n = fronts.length, from = fronts.findIndex((v) => v !== -Infinity);
  if (from < 0) return fronts;
  const reach = Math.max(1, Math.round((n - from) / 24)), out = fronts.slice();
  for (let i = from; i < n; i++) { const r = Math.min(reach, i - from, n - 1 - i); let sum = 0; for (let k = -r; k <= r; k++) sum += fronts[i + k]; out[i] = sum / (2 * r + 1); }
  for (let i = from + 1; i < n; i++) if (out[i] < out[i - 1]) out[i] = out[i - 1];
  return out;
}
