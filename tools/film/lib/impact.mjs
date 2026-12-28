/**
 * The weight of a blow. On one frame the picture takes a short punch, made by the editor from recorded frames, so it can be
 * tuned or taken out without filming again:
 *
 *   kick    the camera is thrown a few pixels and swings back within a quarter of a second. The picture is drawn a little
 *           larger for as long, so no edge of it ever comes into view
 *   flash   light from the place of the blow. With the depth of the take it falls on the land around that place, strong
 *           near it and weaker further away, as the light of a spark would; without depth it falls off across the picture.
 *           A blow whose place is somebody lights what stands around them and leaves them their colours
 *   hold    the scene stands still for two or three frames while kick and flash go on, and then catches up at double speed.
 *           So no moment is lost, the sound stays where it was, and two frames are never the same, which would look like a
 *           fault of the film
 *
 * In a cut:  impacts: [{ at: 120, place: "blow", kick: 9, flash: 1, hold: 2 }]   and `punch: false` on the clip takes them out.
 */
import { LINEAR, depthScale, lensOf, project, toByte } from "./masks.mjs";

export const IMPACT = { place: "blow", kick: 9, flash: 1, hold: 2, zoom: 0.016, way: [0.35, 1], reach: 5, color: [1, 0.86, 0.62], off: false };
export const IMPACT_WORDS = new Set(["at", ...Object.keys(IMPACT)]);
/** Frames after which nothing of a blow is left. The picture is then bit for bit the recorded one again. */
export const LENGTH = 16;
/** How far the picture is off its place and how much larger it is, `t` frames after the blow. */
export function swing(t, { kick, zoom, way }, h) {
  if (t < 0 || t >= LENGTH) return null;
  // The first frame is the strongest. A window brings the last trace of the swing to nothing, so it does not end in a step.
  const fade = (1 - t / LENGTH) ** 2, size = (kick * h) / 1080, l = Math.hypot(...way) || 1, wave = Math.cos((t * Math.PI) / 3.4) * Math.exp(-t / 4.2) * fade, x = (way[0] / l) * size * wave, y = (way[1] / l) * size * wave;
  return { x, y, scale: 1 + Math.max(zoom * Math.exp(-t / 5) * fade, (2 * (Math.abs(y) + 1)) / h, (2 * (Math.abs(x) + 1)) / h) * (Math.abs(x) + Math.abs(y) < 0.02 && zoom * Math.exp(-t / 5) * fade < 2e-4 ? 0 : 1) };
}
/** Strength of the light, `t` frames after the blow. */
export const spark = (t) => (t < 0 || t >= LENGTH ? 0 : Math.exp(-t / 2.1) * (1 - t / LENGTH));

/** The frame of the clip that stands in frame `f` of it: the held one, then every second one until it has caught up. */
export function heldFrame(f, impacts) {
  for (const { at, hold } of impacts) if (hold && f > at && f < at + hold * 2 + 1) return f <= at + hold ? at : at + (f - at - hold) * 2;
  return f;
}

/** Weights of a Catmull-Rom curve: they keep edges as crisp as moving a picture by part of a pixel allows. */
const cubic = (t) => [((2 - t) * t - 1) * t * 0.5, ((3 * t - 5) * t * t + 2) * 0.5, ((4 - 3 * t) * t + 1) * t * 0.5, ((t - 1) * t * t) * 0.5];
/** Where each column (or row) of the new picture comes from: four places and their weights. */
function taps(n, scale, shift, step) {
  const from = new Int32Array(n * 4), weight = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { const p = Math.min(n - 1, Math.max(0, (i + 0.5 - n / 2 - shift) / scale + n / 2 - 0.5)), k = Math.floor(p), w = cubic(p - k); for (let q = 0; q < 4; q++) { from[i * 4 + q] = Math.min(n - 1, Math.max(0, k - 1 + q)) * step; weight[i * 4 + q] = w[q]; } }
  return { from, weight };
}

/** Lays the punch on finished frames. One for each impact of a clip. */
export class Punch {
  /** `where` is the place of the blow in the world, or [x, y] on the picture as shares of its width and height. */
  constructor(impact, size, where) { this.spec = impact; this.size = size; this.where = where; this.half = new Float32Array(size[0] * size[1] * 3); this.out = Buffer.alloc(size[0] * size[1] * 4); }
  /** `t` frames after the blow; `world` as in a transition, or null in a take without depth. `skin` says for each pixel how much of it belongs to somebody whom the light leaves alone. */
  draw(picture, t, camera, world, skin = null) {
    const { spec, size: [w, h], out } = this, move = swing(t, spec, h), light = spark(t) * spec.flash;
    if (!move) return picture;
    let lit = picture;
    if (light > 0.002) lit = this.shine(picture, light, camera, world, skin);
    if (move.scale === 1) { if (lit !== out) lit.copy(out); return out; }
    const across = taps(w, move.scale, move.x, 4), down = taps(h, move.scale, move.y, w * 3), { half } = this;
    for (let y = 0, o = 0; y < h; y++) { const row = y * w * 4; for (let x = 0; x < w; x++, o += 3) { const q = x * 4, [a, b, c, d] = [row + across.from[q], row + across.from[q + 1], row + across.from[q + 2], row + across.from[q + 3]], wa = across.weight[q], wb = across.weight[q + 1], wc = across.weight[q + 2], wd = across.weight[q + 3]; half[o] = lit[a] * wa + lit[b] * wb + lit[c] * wc + lit[d] * wd; half[o + 1] = lit[a + 1] * wa + lit[b + 1] * wb + lit[c + 1] * wc + lit[d + 1] * wd; half[o + 2] = lit[a + 2] * wa + lit[b + 2] * wb + lit[c + 2] * wc + lit[d + 2] * wd; } }
    for (let y = 0, j = 0; y < h; y++) {
      const q = y * 4, a = down.from[q], b = down.from[q + 1], c = down.from[q + 2], d = down.from[q + 3], wa = down.weight[q], wb = down.weight[q + 1], wc = down.weight[q + 2], wd = down.weight[q + 3];
      for (let x = 0, i = 0; x < w; x++, j += 4) { for (let k = 0; k < 3; k++, i++) { const v = half[a + i] * wa + half[b + i] * wb + half[c + i] * wc + half[d + i] * wd; out[j + k] = v < 0 ? 0 : v > 255 ? 255 : v + 0.5; } out[j + 3] = 255; }
    }
    return out;
  }
  shine(picture, light, camera, world, skin) {
    const { spec, size: [w, h], where } = this, lit = (this.lit ??= Buffer.alloc(picture.length)), { color, reach } = spec, onScreen = where.length === 2;
    const at = onScreen ? [where[0] * w, where[1] * h, 4] : project(where, camera, [w, h]);
    if (!at) return picture;
    // The glow in the air around the spark: about a block wide where it happened, never more than a fifth of the picture.
    const [cx, cy, away] = at, tall = h / (2 * Math.tan((camera.fov * Math.PI) / 360)), glow = Math.min(h * 0.2, Math.max(h * 0.03, (tall * 0.55) / Math.max(0.5, away))), wide = (glow * 6) ** 2;
    const { x: ex, y: ey, z: ez, ahead, right, up } = lensOf(camera, w, h), scale = world?.depth && !onScreen ? depthScale(world.far) : null, flat = (h * 0.42) ** 2, r2 = reach * reach;
    for (let y = 0, j = 0; y < h; y++) {
      const dy = y + 0.5 - cy, sy = 1 - (2 * (y + 0.5)) / h, ax = ahead[0] + up[0] * sy, ay = ahead[1] + up[1] * sy, az = ahead[2] + up[2] * sy;
      for (let x = 0; x < w; x++, j += 4) {
        const dx = x + 0.5 - cx, far = dx * dx + dy * dy;
        let fall;
        if (scale) {
          const code = world.depth[j] * 256 + world.depth[j + 1];
          if (code === 65535) fall = 0; else { const d = scale[code], sx = (2 * (x + 0.5)) / w - 1, px = ex + (ax + right[0] * sx) * d - where[0], py = ey + ay * d - where[1], pz = ez + (az + right[2] * sx) * d - where[2]; fall = 1 / (1 + (px * px + py * py + pz * pz) / r2) ** 2; }
        } else fall = 1 / (1 + far / flat) ** 2;
        const bare = skin ? 1 - skin[y * w + x] : 1, air = far < wide ? Math.exp(-Math.sqrt(far) / glow) * 0.5 * light * bare : 0, gain = fall * light * 1.5 * bare;
        for (let k = 0; k < 3; k++) lit[j + k] = toByte(LINEAR[picture[j + k]] * (1 + gain * color[k]) + color[k] * (air + gain * 0.02));
        lit[j + 3] = 255;
      }
    }
    return lit;
  }
}
