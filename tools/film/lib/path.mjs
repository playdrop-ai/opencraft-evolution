/**
 * Curves in time and space for shots. Plain code without Node or the DOM: the page flies the camera with it, and Node uses
 * the very same functions to check a shot list before a browser starts.
 */

/** Easing curves, 0..1 in and out. "inOut" has no jump in speed or acceleration at either end, so it is the default. */
export const EASE = {
  linear: (t) => t,
  in: (t) => t * t * t,
  out: (t) => 1 - (1 - t) ** 3,
  inOut: (t) => t * t * t * (t * (t * 6 - 15) + 10),
  /** Fast start, long landing: for the first seconds of the trailer. */
  punch: (t) => (t >= 1 ? 1 : 1 - 2 ** (-9 * t) * (1 - t)),
  /** Waits, then rushes. The mirror image of "punch". */
  rush: (t) => 1 - EASE.punch(1 - t),
  /** Constant speed in the middle with a soft start and stop over a fifth of the way each. */
  glide: (t) => { const r = 0.2, v = 1 / (1 - r); return t < r ? (v * t * t) / (2 * r) : t > 1 - r ? 1 - (v * (1 - t) ** 2) / (2 * r) : v * (t - r / 2); },
  /** Slow at first and ever faster, but never still: for rings and fronts, which cover little ground near the camera. */
  swell: (t) => 0.25 * t + 0.75 * t ** 2.2,
  /** At full speed almost at once, then a soft landing: for transitions, whose first piece has to stand on its frame. */
  strike: (t) => { const a = 0.06, b = 0.3, v = 1 / (1 - (a + b) / 2); return t < a ? (v * t * t) / (2 * a) : t > 1 - b ? 1 - (v * (1 - t) ** 2) / (2 * b) : v * (t - a / 2); },
  hold: (t) => (t >= 1 ? 1 : 0),
};
export const easing = (e) => { const f = typeof e === "function" ? e : EASE[e ?? "inOut"]; if (!f) throw new Error(`Unknown easing "${e}". Known: ${Object.keys(EASE).join(", ")}`); return f; };
const clamp01 = (t) => Math.min(1, Math.max(0, t));

/**
 * A value over time. A plain number stays what it is. A list of keys [seconds, value, easing?] moves from key to key; the
 * easing belongs to the way that leads to its key.
 */
export function track(value, fallbackEase = "inOut") {
  if (typeof value === "number") return () => value;
  if (!Array.isArray(value) || !value.length || !Array.isArray(value[0])) throw new Error(`Not a number or a list of [seconds, value] keys: ${JSON.stringify(value)}`);
  const keys = value.map(([t, v, e]) => ({ t, v, ease: easing(e ?? fallbackEase) }));
  for (let i = 1; i < keys.length; i++) if (!(keys[i].t > keys[i - 1].t)) throw new Error(`Keys must go forward in time: ${keys[i - 1].t} then ${keys[i].t}`);
  return (t) => {
    if (t <= keys[0].t) return keys[0].v;
    for (let i = 1; i < keys.length; i++) if (t < keys[i].t) {
      const a = keys[i - 1], b = keys[i];
      return a.v + (b.v - a.v) * b.ease((t - a.t) / (b.t - a.t));
    }
    return keys[keys.length - 1].v;
  };
}

/** Second derivatives of a natural cubic spline through (x, y): the smoothest curve through its points. */
function bends(x, y) {
  const n = x.length, m = new Array(n).fill(0), u = new Array(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    const s = (x[i] - x[i - 1]) / (x[i + 1] - x[i - 1]), p = s * m[i - 1] + 2;
    m[i] = (s - 1) / p;
    u[i] = (y[i + 1] - y[i]) / (x[i + 1] - x[i]) - (y[i] - y[i - 1]) / (x[i] - x[i - 1]);
    u[i] = ((6 * u[i]) / (x[i + 1] - x[i - 1]) - s * u[i - 1]) / p;
  }
  for (let i = n - 2; i >= 0; i--) m[i] = m[i] * m[i + 1] + u[i];
  return m;
}

/**
 * A smooth curve through points in space, walked at even speed: `at(0)` is the first point, `at(0.5)` half of the length.
 * Position, direction and curvature are continuous, so a camera on it never jerks when it passes a point.
 */
export class Curve {
  constructor(points) {
    if (!points?.length) throw new Error("A path needs at least one point");
    for (const p of points) if (!Array.isArray(p) || p.length !== 3 || !p.every(Number.isFinite)) throw new Error(`Not a point [x, y, z]: ${JSON.stringify(p)}`);
    this.points = points;
    if (points.length === 1) { this.length = 0; return; }
    // Square root of the distance as parameter: no loops or overshoot where points lie unevenly.
    this.u = [0];
    for (let i = 1; i < points.length; i++) this.u.push(this.u[i - 1] + Math.max(1e-6, Math.sqrt(dist(points[i], points[i - 1]))));
    this.axes = [0, 1, 2].map((k) => { const y = points.map((p) => p[k]); return { y, m: bends(this.u, y) }; });
    const steps = (points.length - 1) * 256, end = this.u[this.u.length - 1];
    this.table = [0]; this.end = end;
    let last = this.raw(0);
    for (let i = 1; i <= steps; i++) { const p = this.raw((end * i) / steps); this.table.push(this.table[i - 1] + dist(p, last)); last = p; }
    this.length = this.table[steps];
  }
  raw(u) {
    const { u: x } = this;
    let i = 0;
    while (i < x.length - 2 && u > x[i + 1]) i++;
    const h = x[i + 1] - x[i], a = (x[i + 1] - u) / h, b = 1 - a;
    return this.axes.map(({ y, m }) => a * y[i] + b * y[i + 1] + (((a ** 3 - a) * m[i] + (b ** 3 - b) * m[i + 1]) * h * h) / 6);
  }
  /** Share of the way, 0..1, at which a control point lies. */
  shareOf(index) { return this.length ? this.lengthTo(this.u[index]) / this.length : 0; }
  lengthTo(u) { const k = (u / this.end) * (this.table.length - 1), i = Math.min(this.table.length - 2, Math.floor(k)); return this.table[i] + (this.table[i + 1] - this.table[i]) * (k - i); }
  at(share) {
    if (!this.length) return [...this.points[0]];
    const want = clamp01(share) * this.length, t = this.table;
    let lo = 0, hi = t.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (t[mid] <= want) lo = mid; else hi = mid; }
    const k = t[hi] > t[lo] ? (want - t[lo]) / (t[hi] - t[lo]) : 0;
    return this.raw((this.end * (lo + k)) / (t.length - 1));
  }
}
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * Where somebody on a route is at a second: at every point of the curve at its own time. Between two of them the speed goes
 * evenly over into that of the next stretch; if it changed at once, somebody who climbs would snap their nose down at every point.
 */
export function routed(curve, times) {
  const along = passing(times, curve.points.map((_, i) => (curve.length ? curve.shareOf(i) : 0)), true);
  return (t) => curve.at(along(t));
}

/**
 * The way that somebody has gone since the shot began, smoothed so that their steps and hops do not shake a camera that
 * travels with them. `soft` and `rise` are seconds, along the ground and up. It is asked in every frame that is drawn, also
 * in those before frame 0: whoever starts to run in the lead is followed from there, so frame 0 is already in step.
 */
export class Follower {
  constructor({ soft = 0.12, rise = 0.35 } = {}, fps = 60) { this.share = [soft, rise, soft].map((s) => 1 - Math.exp(-1 / fps / s)); this.home = null; this.gone = [0, 0, 0]; this.seen = -Infinity; }
  /** `at` is where they are now, or null when they are not there. Frames before the first one that is drawn have the number -Infinity. */
  to(frame, at) {
    if (!at) return this.home && this.gone;
    this.home ??= at;
    const elapsed = this.seen === -Infinity ? (frame === -Infinity ? 0 : 1) : frame - this.seen;
    if (elapsed > 0) this.gone = this.gone.map((v, i) => {
      const fraction = elapsed === 1 ? this.share[i] : 1 - (1 - this.share[i]) ** elapsed;
      return v + (at[i] - this.home[i] - v) * fraction;
    });
    this.seen = Math.max(this.seen, frame);
    return this.gone;
  }
}

/** How far along a curve the camera is at a time. With `times`, one per point, it passes each point at its second. */
function progress(curve, seconds, ease, times) {
  if (!times) { const f = easing(ease); return (t) => f(clamp01(t / seconds)); }
  if (times.length !== curve.points.length) throw new Error(`${curve.points.length} points need as many times, not ${times.length}`);
  return passing(times, curve.points.map((_, i) => (curve.length ? curve.shareOf(i) : 0)));
}
/** Times against lengths as one more smooth curve, held to go forward only. It starts and ends at rest, or at full speed if `rolling`. */
function passing(x, y, rolling = false) {
  if (x.length < 2) return () => 0;
  const slope = x.slice(1).map((b, i) => { if (!(b > x[i])) throw new Error("Times of a path must go forward"); return (y[i + 1] - y[i]) / (b - x[i]); });
  const last = x.length - 1, tangent = x.map((_, i) => (i === 0 || i === last ? (rolling ? slope[i ? last - 1 : 0] : 0) : slope[i - 1] * slope[i] <= 0 ? 0 : 2 / (1 / slope[i - 1] + 1 / slope[i])));
  return (t) => {
    if (t <= x[0]) return y[0];
    for (let i = 0; i < slope.length; i++) if (t < x[i + 1]) {
      const h = x[i + 1] - x[i], s = (t - x[i]) / h, s2 = s * s, s3 = s2 * s;
      return (2 * s3 - 3 * s2 + 1) * y[i] + (s3 - 2 * s2 + s) * h * tangent[i] + (3 * s2 - 2 * s3) * y[i + 1] + (s3 - s2) * h * tangent[i + 1];
    }
    return y[y.length - 1];
  };
}

/** Slow, repeatable wandering between -1 and 1: three waves whose periods never line up. */
const drift = (t, seed) => (Math.sin(t * 1.13 + seed * 12.9) + Math.sin(t * 1.87 + seed * 78.2) * 0.6 + Math.sin(t * 3.41 + seed * 37.7) * 0.25) / 1.85;

const DEG = Math.PI / 180;
/**
 * Turns the camera part of a shot into a function of seconds.
 *
 *   path   points [x, y, z] the camera flies through          times  seconds at which it passes them (instead of `ease`)
 *   look   points it looks at, on a curve of their own         ease   one easing for the whole way, default "inOut"
 *   turn   instead of look: { yaw, pitch } in degrees, each a number or a list of keys
 *   fov    vertical angle in degrees, number or keys           lookEase, lookTimes   the same for `look`
 *   hand   0..1, how much the camera breathes like one held by a person, default 0
 *
 * `add(t)` may give an offset for path and look, for a camera that travels with somebody.
 */
export function cameraMove(c, seconds) {
  if (!c?.path) throw new Error("A camera needs a path");
  const path = new Curve(c.path), along = progress(path, seconds, c.ease, c.times), fov = track(c.fov ?? 60), hand = c.hand ?? 0;
  const look = c.look ? new Curve(c.look) : null, lookAlong = look && progress(look, seconds, c.lookEase ?? c.ease, c.lookTimes);
  const turn = c.turn ? { yaw: track(c.turn.yaw ?? 0), pitch: track(c.turn.pitch ?? 0) } : null;
  if (!look === !turn) throw new Error("A camera needs either look or turn");
  let last = null;
  const move = (t, add = null) => {
    const [x, y, z] = path.at(along(t)).map((v, i) => v + (add?.[i] ?? 0));
    let yaw, pitch;
    if (look) {
      const [lx, ly, lz] = look.at(lookAlong(t)).map((v, i) => v + (add?.[i] ?? 0)), dx = lx - x, dy = ly - y, dz = lz - z;
      yaw = Math.atan2(-dx, -dz); pitch = Math.atan2(dy, Math.hypot(dx, dz));
    } else { yaw = turn.yaw(t) * DEG; pitch = turn.pitch(t) * DEG; }
    if (hand) { yaw += drift(t, 1) * hand * 0.012; pitch += drift(t, 2) * hand * 0.009; }
    // One full turn is the same view, but a sudden step of a full turn would look like a jump in the numbers.
    if (last !== null) yaw += Math.round((last - yaw) / (Math.PI * 2)) * Math.PI * 2;
    last = yaw;
    return { x: x + (hand ? drift(t, 3) * hand * 0.02 : 0), y: y + (hand ? drift(t, 4) * hand * 0.02 : 0), z, yaw, pitch, fov: fov(t) };
  };
  move.distance = path.length;
  return move;
}
