/**
 * Whether a place still shows what its draft shows. Two questions that must not be mixed up:
 *
 *   does it LOOK different    `apart`. Another light, another sky, a new pattern on a stone. That is what painters do; it is told, and nothing stops
 *   is something WRONG        `flaws`. The lens stands in a block, somebody has left the picture, a creature is not drawn. That stops a shoot
 *
 * For the second one colours say nothing. What stays when only the light changes is the SHAPE of a picture: where it is brighter and
 * darker than its own surroundings. So the picture is cut into cells, and in each the pattern of light and dark is laid over the one of the
 * draft, without its mean and its contrast. And the log of a shot says who stands where, so everybody whom the draft shows is looked for by name.
 */
import { boxOf, roomIn } from "./bodies.mjs";
import { project } from "./masks.mjs";

/**
 * Above this a place is told to look different. Measured on the trailer: two drawings of one and the same game are at most 5 apart, most of them
 * less than 3. Chips fly by chance, so shots in which somebody digs are up to 28 apart in the same game, and more is asked there.
 */
export const FITS = 8, LOOSE = 32;
export const limitOf = (shot) => (shot.maker?.do?.some((d) => d.dig) ? LOOSE : FITS);
/**
 * Share of the cells that may have lost their shape. Measured with 195 pairs of pictures from three films, between which painters had changed the
 * light, the sky and a few stones: 0.11 at most, with chips in the air, and 0.07 without. Pictures of another place in the same land: 0.26 at least, mostly 0.9.
 * Clouds are the exception: a sky with other clouds in it lost 0.25 and nothing was wrong. So up to MOST the land has to say it too, which is what lies
 * below the horizon: 0.00 under that new sky, 0.29 and more with somebody missing in front, 0.6 with a wall before the lens, 0.78 in another place.
 */
const SHAPE = 0.2, MOST = 0.4, BODY = 0.6;
const GRID = [48, 27];

/** Mean colours of a picture on a coarse grid, 0 to 1. */
function coarse(pixels, [w, h]) {
  const [gw, gh] = GRID, sum = new Float64Array(gw * gh * 3), n = new Float64Array(gw * gh);
  for (let y = 0, i = 0; y < h; y++) { const row = Math.floor((y * gh) / h) * gw; for (let x = 0; x < w; x++, i += 4) { const c = row + Math.floor((x * gw) / w); n[c]++; for (let k = 0; k < 3; k++) sum[c * 3 + k] += pixels[i + k]; } }
  return sum.map((v, i) => v / n[Math.floor(i / 3)] / 255);
}
/**
 * How far two pictures are apart, 0 to 100: `all` is the mean over the picture, `worst` the mean of the twentieth part of it that differs
 * most. A creature with a new body or a block before the lens is small in the first number and large in the second, so that one counts.
 */
export function apart(a, b, size) {
  const x = coarse(a, size), y = coarse(b, size), cells = Array.from({ length: x.length / 3 }, (_, i) => Math.max(...[0, 1, 2].map((k) => Math.abs(x[i * 3 + k] - y[i * 3 + k])))).sort((p, q) => q - p), mean = (list) => Math.round((list.reduce((s, v) => s + v, 0) / list.length) * 1000) / 10;
  return { all: mean(cells), worst: mean(cells.slice(0, Math.ceil(cells.length / 20))) };
}
/** A lens inside a block or before a wall sees one colour. */
export function blind(pixels, size) { const x = coarse(pixels, size), n = x.length / 3; let most = 0; for (const k of [0, 1, 2]) { let m = 0, v = 0; for (let i = 0; i < n; i++) m += x[i * 3 + k] / n; for (let i = 0; i < n; i++) v += (x[i * 3 + k] - m) ** 2 / n; most = Math.max(most, Math.sqrt(v)); } return most < 0.02; }

/**
 * Which share of the cells that show something in the draft shows something else now, 0 to 1, or null where the draft shows nothing
 * to go by. `box` is [left, right, top, bottom] in pixels; `rows` says how many cells the height of the picture has.
 */
export function shapeLost(a, b, [w, h], { box = [0, w - 1, 0, h - 1], rows = 13.5, least = 1 } = {}) {
  const side = Math.max(6, Math.round(h / rows)), step = side >= 24 ? 2 : 1, light = (p, i) => p[i] + p[i + 1] + p[i + 2];
  let seen = 0, lost = 0;
  for (let top = box[2]; top + side <= box[3] + 1; top += side) for (let left = box[0]; left + side <= box[1] + 1; left += side) {
    let n = 0, sa = 0, sb = 0, aa = 0, bb = 0, ab = 0;
    for (let y = top; y < top + side; y += step) for (let x = left; x < left + side; x += step) { const i = (y * w + x) * 4, p = light(a, i) / 3, q = light(b, i) / 3; n++; sa += p; sb += q; aa += p * p; bb += q * q; ab += p * q; }
    const va = Math.max(0, aa / n - (sa / n) ** 2), vb = Math.max(0, bb / n - (sb / n) ** 2);
    if (va < 16) continue;
    seen++; if ((ab / n - (sa * sb) / n / n) / (Math.sqrt(va * vb) + 1e-3) < 0.35) lost++;
  }
  return seen < least ? null : lost / seen;
}

/** The row of the picture in which the horizon lies, from 0 to its height. */
export function horizon(camera, size) {
  const p = project([camera.x - Math.sin(camera.yaw) * 1000, camera.y, camera.z - Math.cos(camera.yaw) * 1000], camera, size);
  return p ? Math.max(0, Math.min(size[1], Math.round(p[1]))) : camera.pitch > 0 ? size[1] : 0;
}
/** Which share of the picture shows something else, or 0 when only the sky does. */
function elsewhere(draft, now, size) {
  const whole = shapeLost(draft.pixels, now.pixels, size);
  if (!(whole > SHAPE) || whole > MOST) return whole;
  return shapeLost(draft.pixels, now.pixels, size, { box: [0, size[0] - 1, horizon(draft.camera, size), size[1] - 1], least: 20 }) > SHAPE ? whole : 0;
}

/** The middle of a body in the picture, how tall it is there as a share of the height, and the part of the picture that is surely body. */
function seenAt(actor, camera, size) {
  const room = boxOf(actor), high = room.high - Math.max(0, room.low), at = (up) => project([actor.x, actor.y + up, actor.z], camera, size), middle = at(high / 2), head = at(high), feet = at(0);
  if (!middle || !head || !feet || middle[2] < 0.8 || middle[0] < 0 || middle[0] >= size[0] || middle[1] < 0 || middle[1] >= size[1]) return null;
  const core = { ...room, side: room.side * 0.5, ahead: room.ahead * 0.5, back: room.back * 0.5, low: Math.max(0, room.low) + high * 0.12, high: Math.max(0, room.low) + high * 0.82 };
  return { x: middle[0] / size[0], y: middle[1] / size[1], tall: Math.abs(feet[1] - head[1]) / size[1], core: roomIn(core, camera, size) };
}
/** Smaller bodies than this, as a share of the height of the picture, are not looked for: at 540 rows they are a dozen pixels. */
const TINY = 0.05;
/**
 * What is wrong with a frame, as sentences, none if it shows what the draft shows. `draft` and `now` are { pixels, camera, actors }, the last two from the log.
 */
export function flaws(draft, now, size) {
  const out = [], whole = elsewhere(draft, now, size), call = (a) => a.name ?? a.kind;
  if (whole > SHAPE) out.push(`${Math.round(whole * 100)} % of the picture show something else than the draft`);
  for (const a of draft.actors) {
    const was = seenAt(a, draft.camera, size);
    if (!was || was.tall < TINY) continue;
    const b = now.actors.filter((x) => x.kind === a.kind && x.name === a.name).map((x) => ({ x, is: seenAt(x, now.camera, size) })).filter(({ is }) => is).sort((p, q) => Math.hypot(p.is.x - was.x, p.is.y - was.y) - Math.hypot(q.is.x - was.x, q.is.y - was.y))[0];
    if (!b) { out.push(`${call(a)} is not in the picture any more`); continue; }
    if (Math.hypot(b.is.x - was.x, b.is.y - was.y) > 0.2 || b.is.tall < was.tall * 0.5) { out.push(`${call(a)} stands somewhere else`); continue; }
    const lost = shapeLost(draft.pixels, now.pixels, size, { box: was.core, rows: 54, least: 6 });
    if (lost > BODY) out.push(`${call(a)} cannot be made out where the draft shows it (${Math.round(lost * 100)} % of its shape is gone)`);
  }
  return out;
}
