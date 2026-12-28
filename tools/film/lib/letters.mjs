/**
 * The shape of the name without a browser, so that a rehearsal knows whom the letters hide. The page measures the lines of
 * src/ui/screens/wordmark.ts with the browser's own drawing; here the same lines are walked by hand, and lib/title.mjs lays
 * the same blocks along them. lib/rehearse.mjs fetches them from the game. The page loads this file too, so it needs nothing of Node.
 */
import { TITLE, bounds, roomOfTitle } from "./title.mjs";

const COUNT = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, A: 7, Z: 0 };
/** An arc of an ellipse whose axes lie level, as SVG tells it: from a to b with radii rx and ry, the large way or not, and which way round. */
function arc([x0, y0], [rx, ry, , large, sweep, x1, y1]) {
  const hx = (x0 - x1) / 2, hy = (y0 - y1) / 2, grow = Math.max(1, Math.sqrt((hx / rx) ** 2 + (hy / ry) ** 2)), a = rx * grow, b = ry * grow, u = hx / a, v = hy / b, k = Math.sqrt(Math.max(0, 1 / (u * u + v * v) - 1)) * (large === sweep ? -1 : 1);
  const mx = k * v, my = -k * u, from = Math.atan2(v - my, u - mx);
  let turn = Math.atan2(-v - my, -u - mx) - from;
  if (sweep && turn < 0) turn += 2 * Math.PI; if (!sweep && turn > 0) turn -= 2 * Math.PI;
  return (t) => [(x0 + x1) / 2 + a * (mx + Math.cos(from + turn * t)), (y0 + y1) / 2 + b * (my + Math.sin(from + turn * t))];
}
/** The lines of a path, each a list of points at most `step` apart. */
export function linesOf(d, step = 0.5) {
  const lines = [];
  let line = null, at = [0, 0], start = [0, 0], bend = null;
  const walk = (f) => { let long = 0, p = f(0); for (let i = 1; i <= 24; i++) { const q = f(i / 24); long += Math.hypot(q[0] - p[0], q[1] - p[1]); p = q; } const n = Math.max(1, Math.ceil(long / step)); for (let i = 1; i <= n; i++) line.push(f(i / n)); };
  const straight = (to) => { const from = at; walk((t) => [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]); return to; };
  for (const [, letter, args] of d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
    const n = (args.match(/-?\d*\.?\d+/g) ?? []).map(Number), big = letter.toUpperCase(), own = letter !== big, count = COUNT[big];
    if (count === undefined) throw new Error(`The lettering of the game draws with "${letter}", which lib/letters.mjs does not know`);
    for (let i = 0; i === 0 || i < n.length; i += count || 1) {
      const v = n.slice(i, i + count), [ox, oy] = own ? at : [0, 0], pair = (k) => [v[k] + ox, v[k + 1] + oy];
      let next = at, hand = null;
      if (big === "M" && i === 0) { next = start = pair(0); lines.push(line = [next]); }
      else if (big === "M" || big === "L") next = straight(pair(0));
      else if (big === "H") next = straight([v[0] + ox, at[1]]);
      else if (big === "V") next = straight([at[0], v[0] + oy]);
      else if (big === "Z") next = straight(start);
      else if (big === "A") { const to = pair(5); walk(arc(at, [...v.slice(0, 5), ...to])); next = to; }
      else {
        const [p, q, to] = big === "C" ? [pair(0), pair(2), pair(4)] : [bend ? [2 * at[0] - bend[0], 2 * at[1] - bend[1]] : at, pair(0), pair(2)], from = at;
        walk((t) => [0, 1].map((k) => (1 - t) ** 3 * from[k] + 3 * (1 - t) ** 2 * t * p[k] + 3 * (1 - t) * t * t * q[k] + t ** 3 * to[k])); next = to; hand = q;
      }
      at = next; bend = hand;
    }
  }
  return lines;
}

/** A test for one title: is there a letter between the lens and a point? */
export function screenOf(title, blocks) {
  const [left, right, low, high] = bounds(blocks), { x, y, z, sin, cos } = roomOfTitle(title), k = (title.width ?? TITLE.width) / (right - left), wide = Math.ceil(right - left), tall = Math.ceil(high - low), map = new Uint8Array(wide * tall), deep = 5 * k;
  for (const b of blocks) for (let j = Math.floor(b.y - b.size / 2 - low); j < b.y + b.size / 2 - low; j++) for (let i = Math.floor(b.x - b.size / 2 - left); i < b.x + b.size / 2 - left; i++) if (i >= 0 && j >= 0 && i < wide && j < tall) map[j * wide + i] = 1;
  return (c, p) => {
    const before = (c.x - x) * sin + (c.z - z) * cos, behind = (p[0] - x) * sin + (p[2] - z) * cos;
    // The letters are as thick as a wall: they are asked at their front, their middle and their back.
    return [-deep, 0, deep].some((o) => {
      if ((before - o) * (behind - o) >= 0) return false;
      const t = (before - o) / (before - behind), q = [c.x + (p[0] - c.x) * t - x, c.y + (p[1] - c.y) * t - y, c.z + (p[2] - c.z) * t - z], i = Math.floor((q[0] * cos - q[2] * sin) / k + (right - left) / 2), j = Math.floor(q[1] / k);
      return i >= 0 && j >= 0 && i < wide && j < tall && map[j * wide + i] === 1;
    });
  };
}
