/**
 * How much room a body takes. The log of a take says where everybody stands and which way they face, the depth of the take
 * says what is behind every pixel; together they tell which pixels are somebody. The rig needs that for two things:
 *
 *   a transition that starts from somebody must not bleach or split them    silhouette()
 *   nobody should stand between the lens and the name of the game           blocks()
 */
import { depthScale, lensOf, project } from "./masks.mjs";
import { roomOfTitle } from "./title.mjs";

/**
 * Blocks from the feet to the side, ahead, behind, down and up, with arms, hat, tail and spread wings. Read off from the
 * models in src/actors/models, not from the smaller boxes with which the game keeps bodies out of walls.
 */
export const BODIES = {
  maker: { side: 0.85, ahead: 0.85, back: 0.85, low: 0, high: 2.3 },
  cow: { side: 0.55, ahead: 1.6, back: 1.2, low: 0, high: 1.8 },
  pig: { side: 0.5, ahead: 1.1, back: 0.9, low: 0, high: 1.1 },
  sheep: { side: 0.6, ahead: 1, back: 0.9, low: 0, high: 1.4 },
  chicken: { side: 0.45, ahead: 0.4, back: 0.45, low: 0, high: 0.8 },
  horse: { side: 0.6, ahead: 1.5, back: 1.4, low: 0, high: 2.4 },
  wolf: { side: 0.4, ahead: 1, back: 0.95, low: 0, high: 1.15 },
  fish: { side: 0.2, ahead: 0.35, back: 0.35, low: 0, high: 0.4 },
  zombie: { side: 0.85, ahead: 1, back: 0.85, low: 0, high: 2.2 },
  skeleton: { side: 0.85, ahead: 1, back: 0.85, low: 0, high: 2.2 },
  spider: { side: 1.2, ahead: 1.3, back: 1.1, low: 0, high: 1.1 },
  emberwisp: { side: 0.5, ahead: 0.5, back: 0.5, low: 0, high: 1.2 },
  hushling: { side: 0.7, ahead: 0.7, back: 0.7, low: 0, high: 2.2 },
  dimming: { side: 2.4, ahead: 2.4, back: 2.4, low: 0, high: 6.6 },
};
/** The room around one actor of the log. `name` is what the rig calls it when it speaks. */
export function boxOf({ kind, name, x, y, z, yaw }) {
  const room = BODIES[kind] ?? { side: 1, ahead: 1, back: 1, low: 0, high: 2 };
  return { ...room, kind, x, y, z, cos: Math.cos(yaw), sin: Math.sin(yaw), name: name ?? kind };
}
/** A point as the body sees it: to its side, ahead of it, above its feet. */
const own = (b, x, y, z) => { const dx = x - b.x, dz = z - b.z; return [b.cos * dx - b.sin * dz, -b.sin * dx - b.cos * dz, y - b.y]; };
/** The ground under the feet is not part of anybody. */
const SOLE = 0.03;
const holds = (b, x, y, z) => { const [side, ahead, up] = own(b, x, y, z); return up > b.low + SOLE && up < b.high && Math.abs(side) < b.side && ahead < b.ahead && ahead > -b.back; };

/**
 * Whom a name means: "maker", a kind of creature (the first of it), the name of a player, or "title". Who rides somebody,
 * or is ridden, belongs to them: both move as one, and a line of light between them would cut them in two.
 */
export function party(names, actors, title = null) {
  const out = [];
  for (const name of names) {
    if (name === "title") { if (title) out.push(roomOfTitle(title)); continue; }
    const one = actors.find((a) => a.kind === name || a.name === name);
    if (!one) continue;
    out.push(boxOf(one));
    for (const a of actors) if (a !== one && Math.hypot(a.x - one.x, a.z - one.z) < 0.5 && Math.abs(a.y - one.y) < 0.8 && (a.kind === "horse" || one.kind === "horse")) out.push(boxOf(a));
  }
  return out;
}

/**
 * Pixels around a body, in a film that is 1080 high, that go with it: hair, cloth and the coarse squares of the Pixel style
 * reach over the edge that the depth knows. Between two scenes the seam shows a piece of the new place, so it is narrow.
 */
const SEAM = { one: [2.5, 7], two: [1.5, 4] };
/**
 * A picture of how much each pixel belongs to somebody, 0 to 1, with a soft seam. `scenes` are { depth, camera, far, bodies }:
 * the scene of the new picture and, when the old one shows another scene, that one too, so that no leg of the old picture
 * is left standing beside the new ones. Returns { mask, skin, core }, or null when nobody is in sight: `mask` holds both
 * bodies, `skin` only the one in the new picture, and `core` is 1 inside of either and 0 outside.
 */
export function silhouette(scenes, [w, h], room = {}) {
  const core = (room.core ??= new Uint8Array(w * h)), mask = (room.mask ??= new Float32Array(w * h));
  core.fill(0); mask.fill(0);
  const box = [w, h, -1, -1], seam = scenes.length > 1 ? SEAM.two : SEAM.one;
  let skin = null;
  scenes.forEach(({ depth, camera, far, bodies }, n) => {
    if (n === 1 && box[2] >= 0) { skin = (room.skin ??= new Float32Array(w * h)); skin.fill(0); grow(core, box, skin, seam, [w, h]); }
    if (!depth) return;
    const { x, y, z, ahead, right, up } = lensOf(camera, w, h), scale = depthScale(far);
    for (const b of bodies) {
      const [l, r, t, u] = roomIn(b, camera, [w, h]);
      for (let row = t; row <= u; row++) {
        const sy = 1 - (2 * (row + 0.5)) / h, ax = ahead[0] + up[0] * sy, ay = ahead[1] + up[1] * sy, az = ahead[2] + up[2] * sy;
        for (let col = l; col <= r; col++) {
          const i = row * w + col, code = depth[i * 4] * 256 + depth[i * 4 + 1];
          if (core[i] || code === 65535) continue;
          const sx = (2 * (col + 0.5)) / w - 1, d = scale[code];
          if (!holds(b, x + (ax + right[0] * sx) * d, y + ay * d, z + (az + right[2] * sx) * d)) continue;
          core[i] = 1; if (col < box[0]) box[0] = col; if (row < box[1]) box[1] = row; if (col > box[2]) box[2] = col; if (row > box[3]) box[3] = row;
        }
      }
    }
  });
  if (box[2] < 0) return null;
  grow(core, box, mask, seam, [w, h]);
  return { mask, skin: skin ?? mask, core, box };
}
/** Gives the pixels in `core` their soft seam. `box` holds all of them and is `[left, top, right, bottom]`. */
function grow(core, box, mask, seam, [w, h]) {
  const wide = Math.max(1, (seam[1] * h) / 1080), full = Math.min(wide / 2, (seam[0] * h) / 1080), edge = Math.ceil(wide) + 1;
  const x0 = Math.max(0, box[0] - edge), y0 = Math.max(0, box[1] - edge), x1 = Math.min(w - 1, box[2] + edge), y1 = Math.min(h - 1, box[3] + edge);
  // Distance to the nearest pixel of the body in two walks, straight steps 1 and slanted ones 1.4 long.
  const far = wide + 2, reach = (i, by) => { const v = mask[i + by] + (Math.abs(by) === 1 || Math.abs(by) === w ? 1 : 1.4); if (v < mask[i]) mask[i] = v; };
  for (let row = y0; row <= y1; row++) for (let col = x0; col <= x1; col++) {
    const i = row * w + col; mask[i] = core[i] ? 0 : far;
    if (col > x0) reach(i, -1);
    if (row > y0) { reach(i, -w); if (col > x0) reach(i, -w - 1); if (col < x1) reach(i, -w + 1); }
  }
  for (let row = y1; row >= y0; row--) for (let col = x1; col >= x0; col--) {
    const i = row * w + col;
    if (col < x1) reach(i, 1);
    if (row < y1) { reach(i, w); if (col < x1) reach(i, w + 1); if (col > x0) reach(i, w - 1); }
  }
  for (let row = y0; row <= y1; row++) for (let col = x0; col <= x1; col++) { const i = row * w + col, v = mask[i]; mask[i] = v <= full ? 1 : v >= wide ? 0 : (wide - v) / (wide - full); }
}
/** The part of the picture that a body can be in: left, right, top, bottom. */
export function roomIn(b, camera, [w, h]) {
  let l = Infinity, r = -Infinity, t = Infinity, u = -Infinity;
  for (const s of [-b.side, b.side]) for (const a of [-b.back, b.ahead]) for (const v of [b.low, b.high]) {
    const p = project([b.x + b.cos * s - b.sin * a, b.y + v, b.z - b.sin * s - b.cos * a], camera, [w, h]);
    // A corner behind the lens: the body may be anywhere.
    if (!p) return [0, w - 1, 0, h - 1];
    l = Math.min(l, p[0]); r = Math.max(r, p[0]); t = Math.min(t, p[1]); u = Math.max(u, p[1]);
  }
  return [Math.max(0, Math.floor(l)), Math.min(w - 1, Math.ceil(r)), Math.max(0, Math.floor(t)), Math.min(h - 1, Math.ceil(u))];
}

/**
 * What of a room really hides something behind it. A horse is mostly legs with air between them and a neck,
 * so it has boxes of its own, after the bones of its model: from side to side, from back to front, from low to high.
 * Everybody else is taken for one box, a third narrower than the room in which arms and tails swing.
 */
const PARTS = {
  horse: [[-0.28, 0.28, -0.85, 0.75, 0.8, 1.65], [-0.2, 0.2, -0.9, -0.55, 0, 0.8], [-0.2, 0.2, 0.4, 0.75, 0, 0.8], [-0.15, 0.15, 0.6, 1.35, 1.4, 2.25]],
};
const partsOf = (b) => PARTS[b.kind] ?? [[-b.side * 0.65, b.side * 0.65, -b.back * 0.65, b.ahead * 0.65, b.low, b.low + (b.high - b.low) * 0.85]];
/** Whether a body stands between an eye and a point. */
export function blocks(b, eye, point) {
  const from = own(b, ...eye), to = own(b, ...point);
  return partsOf(b).some((part) => {
    let enter = 0, leave = 1;
    for (let k = 0; k < 3; k++) {
      const d = to[k] - from[k], lo = part[k * 2], hi = part[k * 2 + 1];
      if (Math.abs(d) < 1e-9) { if (from[k] < lo || from[k] > hi) return false; continue; }
      const p = (lo - from[k]) / d, q = (hi - from[k]) / d;
      enter = Math.max(enter, Math.min(p, q)); leave = Math.min(leave, Math.max(p, q));
    }
    return enter < leave;
  });
}
