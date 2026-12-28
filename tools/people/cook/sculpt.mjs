/**
 * Bones, sculpted by rule: a distance to every bone, meshed with surface nets, and ribs drawn as bands along a curve. No file of
 * a scanned or bought skeleton is behind it. The measures are those of a slight adult of 1.74 m, eyes at 1.62 m.
 */
import * as THREE from "three";

const { min, max, abs, hypot, sin, cos, PI } = Math, mixed = (a, b, t) => a + (b - a) * t, clamp = (x, a = 0, b = 1) => min(b, max(a, x));
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], less = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], times = (a, k) => [a[0] * k, a[1] * k, a[2] * k], between = (a, b, t) => [0, 1, 2].map((k) => mixed(a[k], b[k], t));
/** Soft union, so that one bone grows out of another without a seam. */
const melt = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k * 0.25; };
const carve = (a, b, k) => -melt(-a, b, k);
const ball = (c, r) => (p) => hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) - r;
const egg = (c, r) => (p) => { const a = hypot((p[0] - c[0]) / r[0], (p[1] - c[1]) / r[1], (p[2] - c[2]) / r[2]), b = hypot((p[0] - c[0]) / r[0] ** 2, (p[1] - c[1]) / r[1] ** 2, (p[2] - c[2]) / r[2] ** 2); return b > 1e-9 ? a * (a - 1) / b : -min(...r); };
/** A rod from a to b; `r` is its thickness, a number or by the way along it. */
const rod = (a, b, r, s = r) => { const d = less(b, a), l = d[0] ** 2 + d[1] ** 2 + d[2] ** 2; return (p) => { const t = clamp(((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / l); return hypot(p[0] - a[0] - d[0] * t, p[1] - a[1] - d[1] * t, p[2] - a[2] - d[2] * t) - (typeof r === "function" ? r(t) : mixed(r, s, t)); }; };
const block = (c, h, r) => (p) => { const q = [0, 1, 2].map((k) => abs(p[k] - c[k]) - h[k] + r); return hypot(max(q[0], 0), max(q[1], 0), max(q[2], 0)) + min(0, max(...q)) - r; };
const all = (k, ...f) => (p) => f.reduce((d, g) => melt(d, g(p), k), 1e3);
/** Shaft of a long bone: slim in the middle, swelling toward the ends. */
const shaft = (r, a = 1.5, b = 1.4) => (t) => r * (1 + (a - 1) * (1 - clamp(t / 0.22)) ** 2 + (b - 1) * clamp((t - 0.78) / 0.22) ** 2);

/** Surface nets over a box: one corner in every cell the surface passes, a quad across every edge. */
function net(f, lo, hi, step) {
  const n = [0, 1, 2].map((k) => Math.ceil((hi[k] - lo[k]) / step) + 2), at = (i, j, k) => (k * n[1] + j) * n[0] + i, d = new Float32Array(n[0] * n[1] * n[2]), p = [0, 0, 0];
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) { p[0] = lo[0] + (i - 0.5) * step; p[1] = lo[1] + (j - 0.5) * step; p[2] = lo[2] + (k - 0.5) * step; d[at(i, j, k)] = f(p); }
  const id = new Int32Array(d.length).fill(-1), spot = [], index = [];
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    let sum = [0, 0, 0], c = 0;
    for (const [a, b] of EDGES) { const A = d[at(i + (a & 1), j + ((a >> 1) & 1), k + (a >> 2))], B = d[at(i + (b & 1), j + ((b >> 1) & 1), k + (b >> 2))]; if (A < 0 === B < 0) continue; const t = A / (A - B); c++; sum[0] += mixed(a & 1, b & 1, t); sum[1] += mixed((a >> 1) & 1, (b >> 1) & 1, t); sum[2] += mixed(a >> 2, b >> 2, t); }
    if (!c) continue; id[at(i, j, k)] = spot.length / 3; spot.push(lo[0] + (i - 0.5 + sum[0] / c) * step, lo[1] + (j - 0.5 + sum[1] / c) * step, lo[2] + (k - 0.5 + sum[2] / c) * step);
  }
  const step3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) for (let x = 0; x < 3; x++) {
    const s = step3[x], a = d[at(i, j, k)] < 0, b = d[at(i + s[0], j + s[1], k + s[2])] < 0; if (a === b) continue;
    const u = step3[(x + 1) % 3], v = step3[(x + 2) % 3], q = [at(i - u[0] - v[0], j - u[1] - v[1], k - u[2] - v[2]), at(i - v[0], j - v[1], k - v[2]), at(i, j, k), at(i - u[0], j - u[1], k - u[2])].map((c) => id[c]);
    if (q.some((c) => c < 0)) continue; index.push(...(a ? [q[0], q[1], q[2], q[0], q[2], q[3]] : [q[0], q[2], q[1], q[0], q[3], q[2]]));
  }
  const look = []; for (let i = 0; i < spot.length; i += 3) { const e = step * 0.4, g = [0, 1, 2].map((k) => { const a = spot.slice(i, i + 3), b = [...a]; a[k] += e; b[k] -= e; return f(a) - f(b); }), l = hypot(...g) || 1; look.push(g[0] / l, g[1] / l, g[2] / l); }
  return { spot, look, index };
}
const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];

/** A flat band along a curve: a rib. `high` and `thick` are its half measures. */
function band(points, high, thick, around = 6) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), rings = 15, spot = [], look = [], index = [], mid = new THREE.Vector3(0, 0, 0); points.forEach((p) => mid.add(new THREE.Vector3(...p))); mid.divideScalar(points.length);
  for (let i = 0; i < rings; i++) {
    const t = i / (rings - 1), c = curve.getPoint(t), along = curve.getTangent(t), up = new THREE.Vector3(0, 1, 0).addScaledVector(along, -along.y).normalize(), out = new THREE.Vector3().crossVectors(along, up).normalize(), full = i === 0 || i === rings - 1 ? 0.45 : 1;
    for (let k = 0; k < around; k++) { const a = k / around * 2 * PI + 0.5, n = up.clone().multiplyScalar(cos(a) * high * full).addScaledVector(out, sin(a) * thick * full); spot.push(...c.clone().add(n).toArray()); look.push(...up.clone().multiplyScalar(cos(a) / high).addScaledVector(out, sin(a) / thick).normalize().toArray()); }
    if (i) for (let k = 0; k < around; k++) { const a = (i - 1) * around + k, b = (i - 1) * around + (k + 1) % around, c2 = a + around, e = b + around; index.push(a, b, e, a, e, c2); }
  }
  for (const [b, flip] of [[0, true], [(rings - 1) * around, false]]) for (let k = 1; k < around - 1; k++) index.push(...(flip ? [b, b + k + 1, b + k] : [b, b + k, b + k + 1]));
  // The winding depends on which way the curve runs; the first triangle tells.
  const A = [0, 1, 2].map((k) => index.slice(0, 3).map((i) => spot[i * 3 + k])), e = [0, 1, 2].map((k) => A[k][1] - A[k][0]), f = [0, 1, 2].map((k) => A[k][2] - A[k][0]), N = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], L = look.slice(index[0] * 3, index[0] * 3 + 3);
  if (N[0] * L[0] + N[1] * L[1] + N[2] * L[2] < 0) for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
  return { spot, look, index };
}

const FINGERS = [["Index", 0.03, 1], ["Middle", 0.009, 1.08], ["Ring", -0.012, 1], ["Pinky", -0.032, 0.8]];
/** Where the joints of the skeleton are at rest. */
function places() {
  const at = { hips: [0, 0.955, 0], spine: [0, 1.04, -0.025], spine1: [0, 1.15, -0.03], spine2: [0, 1.27, -0.05], neck: [0, 1.46, -0.045], head: [0, 1.555, -0.018] }, two = (k, p) => { at[`${k}L`] = p; at[`${k}R`] = [-p[0], p[1], p[2]]; };
  two("shoulder", [0.03, 1.43, 0.01]); two("arm", [0.175, 1.42, -0.025]); two("forearm", [0.47, 1.42, -0.025]); two("hand", [0.715, 1.42, -0.02]); two("upLeg", [0.09, 0.93, 0]); two("leg", [0.09, 0.5, 0.005]); two("foot", [0.09, 0.08, -0.02]);
  for (const [side, s, k] of [["Left", 1, "L"], ["Right", -1, "R"]]) {
    const [x, y, z] = at[`hand${k}`], put = (n, l, p) => { at[`mixamorig${side}Hand${n}${l}`] = p; };
    for (const [n, dz, long] of FINGERS) [0.098, 0.142, 0.169, 0.19].forEach((d, i) => put(n, i + 1, [x + s * (0.098 * (n === "Pinky" ? 0.94 : 1) + (d - 0.098) * long), y - i * 0.0015, z + dz * (1 + i * 0.04)]));
    [[0.018, -0.006, 0.03], [0.052, -0.016, 0.054], [0.084, -0.022, 0.07], [0.108, -0.026, 0.078]].forEach((d, i) => put("Thumb", i + 1, [x + s * d[0], y + d[1], z + d[2]]));
  }
  return at;
}
const UP = { hips: null, spine: "hips", spine1: "spine", spine2: "spine1", neck: "spine2", head: "neck" };
export function skeletonBones() {
  const at = places(), bones = new Map();
  const parent = (n) => { if (n in UP) return UP[n]; const f = /^(mixamorig(?:Left|Right)Hand\D+)(\d)$/.exec(n); if (f) return +f[2] > 1 ? f[1] + (+f[2] - 1) : f[1].includes("Left") ? "handL" : "handR"; const [, k, s] = /^(.+)([LR])$/.exec(n); return { shoulder: "spine2", arm: `shoulder${s}`, forearm: `arm${s}`, hand: `forearm${s}`, upLeg: "hips", leg: `upLeg${s}`, foot: `leg${s}` }[k]; };
  const order = Object.keys(at).sort((a, b) => depth(a) - depth(b)); function depth(n) { let d = 0; while ((n = parent(n))) d++; return d; }
  for (const n of order) { const b = new THREE.Bone(), up = parent(n); b.name = n; b.position.set(...(up ? less(at[n], at[up]) : at[n])); if (up) bones.get(up).add(b); bones.set(n, b); }
  bones.get("hips").updateMatrixWorld(true);
  return [...bones.values()];
}

/**
 * The bones as meshes. `thick` makes them stouter, `head` enlarges the skull about its lowest point, `fine` is the size of the cells against
 * the usual: a drawn skeleton wants few and round shapes.
 */
export function sculpt({ thick = 1, head = 1, fine = 1, jaw = 0.12 }, bones) {
  const J = Object.fromEntries(bones.map((b) => [b.name, new THREE.Vector3().setFromMatrixPosition(b.matrixWorld).toArray()])), T = thick, out = { Skull: [], Bones: [], Teeth: [] };
  const keep = (m, on, into = "Bones") => out[into].push({ ...m, on }), mesh = (f, lo, hi, step, on, into) => keep(net(f, lo, hi, step * fine), typeof on === "string" ? () => [[on, 1]] : on, into);
  const flip = (p, s) => [p[0] * s, p[1], p[2]], round = (points, pad) => [[0, 1, 2].map((k) => min(...points.map((p) => p[k])) - pad), [0, 1, 2].map((k) => max(...points.map((p) => p[k])) + pad)];
  const chain = [["spine", 1.02], ["spine1", 1.13], ["spine2", 1.25], ["neck", 1.47], ["head", 1.545]];
  const carried = (p) => { let i = 0; while (i < chain.length - 1 && p[1] > chain[i + 1][1]) i++; if (p[1] < chain[0][1]) return [["hips", 1]]; const next = chain[i + 1], t = next ? clamp((p[1] - chain[i][1]) / (next[1] - chain[i][1])) : 0; return next && t > 0 ? [[chain[i][0], 1 - t], [next[0], t]] : [[chain[i][0], 1]]; };

  // --- The skull, about its own middle; `S` brings it to its size.
  const base = 1.505, S = (p) => [p[0] / head, base + (p[1] - 1.62) / head + (1.62 - base), p[2] / head], sized = (m) => ({ ...m, spot: m.spot.map((x, i) => (i % 3 === 1 ? 1.62 + (x - 1.62) * head : x * head)) });
  const cranium = (q) => {
    const p = [abs(q[0]), q[1], q[2]];
    let d = all(0.03, egg([0, 1.668, -0.018], [0.073, 0.070, 0.092]), egg([0, 1.668, 0.03], [0.058, 0.055, 0.05]), egg([0.03, 1.625, -0.055], [0.036, 0.036, 0.04]), egg([0, 1.603, -0.032], [0.03, 0.022, 0.034]))(p);
    d = melt(d, all(0.012, rod([0.012, 1.640, 0.078], [0.042, 1.645, 0.066], 0.0085, 0.008), rod([0.042, 1.645, 0.066], [0.053, 1.625, 0.052], 0.0075), rod([0.053, 1.625, 0.052], [0.049, 1.597, 0.053], 0.0065, 0.009))(p), 0.014);     // rim of the eye
    d = melt(d, all(0.016, block([0, 1.58, 0.054], [0.028, 0.032, 0.026], 0.014), rod([0.024, 1.592, 0.066], [0.05, 1.594, 0.05], 0.010, 0.0085), egg([0, 1.61, 0.03], [0.045, 0.03, 0.035]))(p), 0.016);     // the face
    d = melt(d, rod([0, 1.640, 0.076], [0, 1.611, 0.0905], 0.0075, 0.0055)(p), 0.010);
    d = carve(d, egg([0.031, 1.617, 0.082], [0.0195, 0.0172, 0.036])(p), 0.007); d = carve(d, egg([0.026, 1.617, 0.05], [0.012, 0.012, 0.02])(p), 0.006);                      // eyes
    d = carve(d, all(0.008, egg([0.0055, 1.584, 0.088], [0.0075, 0.0105, 0.022]), egg([0.0, 1.598, 0.088], [0.0052, 0.012, 0.02]))(p), 0.003);                                   // nose
    d = carve(d, egg([0.079, 1.622, 0.022], [0.017, 0.036, 0.034])(p), 0.012);                                                                                                  // temples
    d = carve(d, egg([0, 1.545, 0.032], [0.021, 0.018, 0.036])(p), 0.006); 
    return min(d, all(0.006, rod([0.05, 1.594, 0.05], [0.0675, 1.602, 0.018], 0.0058, 0.0042), rod([0.0675, 1.602, 0.018], [0.0665, 1.606, -0.012], 0.0042, 0.006))(p));         // cheek arch
  };
  mesh(cranium, [-0.09, 1.52, -0.12], [0.09, 1.75, 0.105], 0.0027, "head", "Skull"); out.Skull.push(sized(out.Skull.pop()));
  // The jaw hangs a little, about the joint in front of the ear.
  const hinge = [0, 1.592, -0.008], tip = (p, a) => { const y = p[1] - hinge[1], z = p[2] - hinge[2]; return [p[0], hinge[1] + y * cos(a) - z * sin(a), hinge[2] + y * sin(a) + z * cos(a)]; };
  const mandible = (r) => { const q = tip(r, -jaw), p = [abs(q[0]), q[1], q[2]]; let d = all(0.012, rod([0, 1.513, 0.073], [0.021, 1.516, 0.064], 0.0105, 0.0095), rod([0.021, 1.516, 0.064], [0.045, 1.532, 0.012], 0.0095, 0.0085), rod([0, 1.528, 0.071], [0.024, 1.53, 0.058], 0.008), rod([0.024, 1.53, 0.058], [0.04, 1.538, 0.018], 0.008))(p); d = melt(d, all(0.01, rod([0.046, 1.532, 0.006], [0.052, 1.582, -0.004], 0.0065, 0.0055), rod([0.046, 1.536, 0.018], [0.05, 1.584, 0.016], 0.005, 0.003), ball([0.052, 1.587, -0.006], 0.0065))(p), 0.012); return melt(d, egg([0, 1.508, 0.079], [0.013, 0.008, 0.006])(p), 0.008); };
  mesh(mandible, [-0.07, 1.47, -0.03], [0.07, 1.6, 0.095], 0.0027, "head", "Skull"); out.Skull.push(sized(out.Skull.pop()));
  for (const low of [false, true]) for (let i = 0; i < 14; i++) {
    const u = (i - 6.5) / 6.5, a = u * 1.25, w = [4.4, 3.4, 4, 3.6, 3.6, 5, 4.8][Math.floor(abs(i - 6.5))] / 1000 * (low ? 0.88 : 1), long = abs(i - 6.5) > 2 && abs(i - 6.5) < 3 ? 0.0078 : 0.0066;
    if (!low && i === 9 || low && i === 4) continue;                                                                                                                             // one is gone in each row
    const c = [sin(a) * (low ? 0.0265 : 0.028), low ? 1.5435 : 1.5495, (low ? 0.045 : 0.048) + cos(a) * 0.033], f = (p) => { let q = low ? tip(p, -jaw) : p; q = less(q, c); const x = q[0] * cos(a) - q[2] * sin(a), z = q[0] * sin(a) + q[2] * cos(a); return block([0, 0, 0], [w * 0.98, long, 0.0033], 0.0022)([x, q[1], z]); };
    const m = low ? tip(c, jaw) : c; mesh(f, m.map((x) => x - 0.012), m.map((x) => x + 0.012), 0.0021, "head", "Teeth"); out.Teeth.push(sized(out.Teeth.pop()));
  }

  // --- The spine: 24 of the same kind, growing from the neck to the loins.
  const line = new THREE.CatmullRomCurve3([[0, 0.985, -0.05], [0, 1.09, -0.026], [0, 1.2, -0.04], [0, 1.33, -0.075], [0, 1.44, -0.066], [0, 1.515, -0.034], [0, 1.565, -0.022]].map((p) => new THREE.Vector3(...p))), joint = [];
  const spines = Math.round(24 / (fine > 1.3 ? 1.6 : 1));
  for (let i = 0; i < spines; i++) {
    const t = 1 - ((spines - 0.5 - i) / spines) ** 0.93, c = line.getPoint(t * 0.985 + 0.01).toArray(), big = mixed(1.0, 0.42, t ** 0.85) * (thick > 1 ? 1.12 : 1), tall = line.getLength() / spines * mixed(1.18, 0.72, t); joint.push([c, t]);
    const neck = t > 0.78, f = (p) => { const q = less(p, c); let d = max(hypot(q[0], q[2] * 1.18) - 0.0235 * big * (1 + 0.12 * (q[1] / tall * 2) ** 2), abs(q[1]) - tall * 0.41); d = melt(d, rod([0, 0, -0.018 * big], [0, -0.012 * (neck ? 0.4 : 1), -0.056 * big ** 0.6], 0.0068 * T, 0.0045 * T)(q), 0.012); return melt(d, rod([0.012 * big, 0, -0.018 * big], [neck ? 0.022 : 0.04 * big ** 0.5, 0.004, -0.03 * big], 0.0062 * T, 0.005 * T)([abs(q[0]), q[1], q[2]]), 0.010); };
    const on = carried(c); mesh(f, [c[0] - 0.05, c[1] - 0.034, c[2] - 0.075], [c[0] + 0.05, c[1] + 0.022, c[2] + 0.032], 0.0040, () => on);
  }
  const back = (y) => { let best = joint[0][0]; for (const [c] of joint) if (abs(c[1] - y) < abs(best[1] - y)) best = c; return best; };
  // --- Ribs, ten that reach the front and two short pairs. The breastbone holds them.
  const count = fine > 1.3 ? 9 : 12;
  for (let i = 0; i < count; i++) {
    const u = i / (count - 1), y = 1.437 - u * 0.255, c = back(y), wide = [0.062, 0.093, 0.111, 0.122, 0.129, 0.132, 0.133, 0.13, 0.125, 0.117, 0.104, 0.088], w = wide[Math.round(u * 11)], deep = mixed(0.075, 0.093, clamp(u * 2)) , drop = mixed(0.03, 0.115, clamp(u * 1.5)), short = u > 0.86 ? (u > 0.95 ? 0.34 : 0.45) : 1, front = [0.018, 1.405 - min(u, 0.62) * 0.235, 0.064 + min(u, 0.6) * 0.045];
    for (const s of [1, -1]) {
      const pts = []; for (let k = 0; k <= 10; k++) { const a = k / 10 * short * PI, z = c[2] - 0.012 + deep - deep * cos(a) - 0.022 * sin(a * 2), x = 0.014 + (w - 0.014) * sin(a) ** 0.62; pts.push([s * x, y - drop * (k / 10 * short) ** 1.15, z]); }
      if (short === 1) { pts.pop(); pts.pop(); pts.push([s * (front[0] + 0.045 * (0.5 + u * 0.8)), front[1] - 0.012 - u * 0.03, front[2] - 0.008], [s * front[0], front[1], front[2]]); }
      keep(band(pts, 0.0066 * mixed(1, T, 0.8), 0.0036 * T), () => [["spine2", 0.75], ["spine1", 0.25]]);
    }
  }
  mesh(all(0.01, egg([0, 1.402, 0.066], [0.026, 0.022, 0.007 * T]), rod([0, 1.385, 0.07], [0, 1.27, 0.094], 0.0135, 0.0135), egg([0, 1.25, 0.092], [0.009, 0.018, 0.005])), [-0.04, 1.22, 0.04], [0.04, 1.435, 0.12], 0.0042, "spine2");

  for (const [k, s] of [["L", 1], ["R", -1]]) {
    const F = (f) => (p) => f(flip(p, s)), at = (n) => flip(J[`${n}${k}`], s), box = (points, pad) => { const [lo, hi] = round(points.map((p) => flip(p, s)), pad); return [lo, hi]; };
    const put = (f, points, pad, step, on) => mesh(F(f), ...box(points, pad), step, on);
    // Collarbone and shoulder blade.
    const A = at("arm"), acromion = [A[0] + 0.004, A[1] + 0.032, A[2] - 0.012];
    put(all(0.008, rod([0.018, 1.418, 0.066], [0.075, 1.436, 0.05], 0.0072 * T, 0.0058 * T), rod([0.075, 1.436, 0.05], [0.13, 1.452, 0.01], 0.0058 * T, 0.006 * T), rod([0.13, 1.452, 0.01], acromion, 0.006 * T, 0.0066 * T)), [[0.018, 1.41, 0.066], acromion, [0.08, 1.45, 0.05]], 0.018, 0.0042, `shoulder${k}`);
    const tri = [[0.075, 1.435, -0.095], [0.082, 1.285, -0.112], [A[0] - 0.022, A[1] - 0.002, A[2] - 0.022]], n = (() => { const a = less(tri[1], tri[0]), b = less(tri[2], tri[0]), c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], l = hypot(...c); return times(c, 1 / l); })();
    const plate = (p) => { const q = less(p, tri[0]), h = q[0] * n[0] + q[1] * n[1] + q[2] * n[2]; let e = -1; for (let i = 0; i < 3; i++) { const a = tri[i], b = tri[(i + 1) % 3], d = less(b, a), o = [d[1] * n[2] - d[2] * n[1], d[2] * n[0] - d[0] * n[2], d[0] * n[1] - d[1] * n[0]], l = hypot(...o), r = less(p, a); e = max(e, (r[0] * o[0] + r[1] * o[1] + r[2] * o[2]) / l); } return hypot(max(e, 0), max(abs(h) - 0.0018 * T, 0)) + min(0, max(e, abs(h) - 0.0018 * T)) - 0.0026; };
    put(all(0.009, plate, rod(tri[0], tri[1], 0.005 * T), rod(tri[1], tri[2], 0.0055 * T), rod([0.078, 1.41, -0.103], [0.13, 1.43, -0.085], 0.0055 * T, 0.0068 * T), rod([0.13, 1.43, -0.085], acromion, 0.0068 * T, 0.0095 * T), ball([A[0] - 0.02, A[1] - 0.004, A[2] - 0.01], 0.0145), rod([A[0] - 0.022, A[1] + 0.012, A[2]], [A[0] - 0.014, A[1] + 0.012, A[2] + 0.028], 0.006 * T, 0.0055 * T)), [...tri, acromion, [A[0], A[1] + 0.02, 0.012]], 0.018, 0.0044, `shoulder${k}`);
    // Arm. The elbow folds forward, so its width runs up and down.
    const E = at("forearm"), H = at("hand");
    put(all(0.012, ball([A[0] + 0.006, A[1], A[2]], 0.0215 * mixed(1, T, 0.4)), ball([A[0] + 0.026, A[1] + 0.012, A[2] + 0.004], 0.0145 * mixed(1, T, 0.5)), rod([A[0] + 0.02, A[1], A[2]], [E[0] - 0.012, E[1], E[2]], shaft(0.0108 * T, 1.5, 1.25)), rod([E[0] - 0.012, E[1] - 0.023, E[2] - 0.004], [E[0] - 0.012, E[1] + 0.023, E[2] - 0.004], 0.0088 * mixed(1, T, 0.5)), rod([E[0] + 0.001, E[1] - 0.013, E[2] + 0.002], [E[0] + 0.001, E[1] + 0.013, E[2] + 0.002], 0.0098 * mixed(1, T, 0.5))), [A, E], 0.04, 0.0044, `arm${k}`);
    put(all(0.010, ball([E[0] - 0.004, E[1] - 0.009, E[2] - 0.017], 0.0115 * mixed(1, T, 0.5)), rod([E[0], E[1] - 0.009, E[2] - 0.014], [E[0] + 0.03, E[1] - 0.008, E[2] - 0.010], 0.012 * mixed(1, T, 0.5), 0.0085 * T), rod([E[0] + 0.03, E[1] - 0.008, E[2] - 0.01], [H[0] - 0.012, H[1] - 0.001, H[2] - 0.021], shaft(0.0066 * T, 1.3, 1.25)), ball([H[0] - 0.012, H[1], H[2] - 0.022], 0.0082 * mixed(1, T, 0.5))), [E, H], 0.032, 0.004, `forearm${k}`);
    put(all(0.010, ball([E[0] + 0.012, E[1] + 0.013, E[2] - 0.001], 0.0105 * mixed(1, T, 0.5)), rod([E[0] + 0.012, E[1] + 0.013, E[2] - 0.001], [H[0] - 0.012, H[1] + 0.001, H[2] + 0.008], shaft(0.0068 * T, 1.15, 1.7)), egg([H[0] - 0.013, H[1], H[2] + 0.007], [0.0105, 0.0105, 0.0165])), [E, H], 0.032, 0.004, `forearm${k}`);
    const wrist = [[0.003, 0, 0.018], [0.004, 0.001, 0.004], [0.004, 0, -0.012], [0.016, 0, 0.024], [0.016, 0.001, 0.009], [0.016, 0, -0.006], [0.016, -0.001, -0.02]].map((d) => ball(add(H, d), 0.0086 * mixed(1, T, 0.4)));
    put((p) => min(...wrist.map((f) => f(p))), [H, add(H, [0.02, 0, 0.026]), add(H, [0.02, 0, -0.024])], 0.016, 0.004, `hand${k}`);
    const side = k === "L" ? "Left" : "Right", finger = (n, l) => flip(J[`mixamorig${side}Hand${n}${l}`], s), link = (a, b, r, on) => put(all(0.006, rod(a, b, shaft(r * T, 1.45, 1.35)), ball(a, r * 1.55 * mixed(1, T, 0.7)), ball(between(a, b, 0.94), r * 1.4 * mixed(1, T, 0.7))), [a, b], 0.013, 0.0033, on);
    for (const [n, dz] of FINGERS) { const b = finger(n, 1); link(add(H, [0.026, 0.002, dz * 0.72]), between(H, b, 0.985).map((x, i) => (i === 2 ? b[2] : x)), 0.0043, `hand${k}`); for (let l = 1; l < 4; l++) link(finger(n, l), between(finger(n, l), finger(n, l + 1), 0.93), 0.0041 - l * 0.0004, `mixamorig${side}Hand${n}${l}`); }
    for (let l = 1; l < 4; l++) link(finger("Thumb", l), between(finger("Thumb", l), finger("Thumb", l + 1), 0.93), 0.0048 - l * 0.0004, `mixamorig${side}HandThumb${l}`);
    // Leg.
    const U = at("upLeg"), K = at("leg"), Q = at("foot"), hip = [U[0] + 0.056, U[1] - 0.022, U[2] - 0.004];
    put(all(0.013, ball(U, 0.0228 * mixed(1, T, 0.3)), rod(U, hip, 0.0135 * mixed(1, T, 0.5), 0.0165), egg([hip[0] + 0.004, hip[1] + 0.004, hip[2] - 0.004], [0.0155, 0.022, 0.018]), rod([hip[0] - 0.004, hip[1] - 0.02, hip[2]], [K[0] + 0.022, (U[1] + K[1]) / 2, 0.014], 0.0165 * mixed(1, T, 0.7), 0.0128 * T), rod([K[0] + 0.022, (U[1] + K[1]) / 2, 0.014], [K[0] + 0.002, K[1] + 0.03, K[2]], 0.0128 * T, 0.0175 * mixed(1, T, 0.6)), egg([K[0] - 0.02, K[1] + 0.012, K[2] - 0.006], [0.0165, 0.02, 0.0245]), egg([K[0] + 0.021, K[1] + 0.013, K[2] - 0.006], [0.0165, 0.02, 0.024])), [U, hip, K], 0.045, 0.0052, `upLeg${k}`);
    put(egg([K[0], K[1] + 0.014, K[2] + 0.036], [0.0175, 0.019, 0.0085]), [[K[0], K[1] + 0.014, K[2] + 0.036]], 0.024, 0.0042, `upLeg${k}`);
    put(all(0.012, egg([K[0], K[1] - 0.022, K[2] - 0.002], [0.036, 0.014, 0.023]), rod([K[0], K[1] - 0.03, K[2]], [Q[0] - 0.002, Q[1] + 0.02, Q[2] + 0.008], shaft(0.0135 * T, 1.65, 1.4)), ball([K[0], K[1] - 0.06, K[2] + 0.014], 0.0085), egg([Q[0] - 0.012, Q[1] + 0.008, Q[2] + 0.004], [0.0115, 0.017, 0.013])), [K, Q], 0.05, 0.0048, `leg${k}`);
    put(all(0.008, ball([K[0] + 0.036, K[1] - 0.045, K[2] - 0.014], 0.0098), rod([K[0] + 0.036, K[1] - 0.045, K[2] - 0.014], [Q[0] + 0.026, Q[1] + 0.012, Q[2]], 0.0056 * T, 0.0062 * T), egg([Q[0] + 0.026, Q[1] + 0.003, Q[2]], [0.0088, 0.0165, 0.0105])), [K, Q, [K[0] + 0.04, K[1], 0]], 0.03, 0.0044, `leg${k}`);
    put(all(0.010, egg([Q[0], 0.062, Q[2] + 0.012], [0.021, 0.017, 0.027]), egg([Q[0] + 0.004, 0.034, Q[2] - 0.034], [0.018, 0.0225, 0.031]), egg([Q[0] + 0.004, 0.036, Q[2] - 0.004], [0.016, 0.018, 0.03]), egg([Q[0], 0.05, Q[2] + 0.05], [0.027, 0.0155, 0.024])), [[Q[0], 0.04, Q[2] - 0.05], [Q[0], 0.05, Q[2] + 0.06]], 0.04, 0.0048, `foot${k}`);
    for (let i = 0; i < 5; i++) { const x = -0.026 + i * 0.0135, big = i === 0 ? 1.55 : 1, a = [Q[0] + x * 0.8, 0.049 - i * 0.004, Q[2] + 0.07], b = [Q[0] + x * 1.22 + 0.002, 0.0135, Q[2] + 0.142 - i * 0.008], c = add(b, [x * 0.06, -0.001, 0.03 - i * 0.002]), e = add(c, [0, -0.003, 0.021 - i * 0.002]); link(a, b, 0.0046 * big, `foot${k}`); link(b, c, 0.0040 * big, `foot${k}`); link(c, e, 0.0036 * big, `foot${k}`); }
    // Half of the hips: a wing of bone, the socket, and the ring under it.
    const wing = (p) => { const e = egg([0.052, 0.985, 0.008], [0.082, 0.082, 0.072])(p), cut = max(-(p[1] - 0.945), max(p[2] - 0.045 - (p[1] - 0.95) * 0.1, max(0.028 - p[0] + (p[2] > 0 ? 0.03 : 0) - max(0, -p[2] - 0.03) * 0.6, p[1] - 1.05 + (p[2] - 0.0) ** 2 * 6))); return max(abs(e) - 0.0034 * T, cut) ; };
    const crest = [[0.048, 1.012, -0.062], [0.085, 1.045, -0.035], [0.118, 1.043, 0.005], [0.122, 1.012, 0.04]], rim = crest.slice(1).map((c, i) => rod(crest[i], c, 0.0068 * T)), socket = [U[0] + 0.008, U[1] + 0.004, 0];
    put((p) => { let d = all(0.012, wing, ...rim, rod([0.122, 1.012, 0.04], [0.108, 0.965, 0.03], 0.0068 * T), ball(socket, 0.031), rod([0.1, 0.95, 0.015], [0.022, 0.9, 0.056], 0.0095 * T, 0.0088 * T), rod([0.022, 0.9, 0.056], [0.007, 0.888, 0.056], 0.0105 * T), rod([0.092, 0.92, -0.018], [0.07, 0.862, -0.018], 0.014, 0.0125 * T), rod([0.07, 0.862, -0.018], [0.03, 0.876, 0.034], 0.0085 * T, 0.007 * T), rod([0.03, 0.876, 0.034], [0.01, 0.884, 0.054], 0.007 * T), rod([0.05, 1.0, -0.06], [0.03, 0.965, -0.066], 0.012, 0.011))(p); return carve(d, ball(U, 0.0262 * mixed(1, T, 0.3))(p), 0.004); }, [[0, 0.85, -0.075], [0.135, 1.06, 0.07]], 0.016, 0.0052, "hips");
  }
  mesh(all(0.014, rod([0, 1.0, -0.058], [0, 0.925, -0.085], 0.024, 0.014), rod([0.014, 0.995, -0.06], [0.034, 0.982, -0.062], 0.019, 0.014), rod([-0.014, 0.995, -0.06], [-0.034, 0.982, -0.062], 0.019, 0.014), rod([0, 0.925, -0.085], [0, 0.888, -0.076], 0.0095, 0.005)), [-0.07, 0.87, -0.12], [0.07, 1.035, -0.02], 0.005, "hips");

  const meshes = Object.entries(out).map(([name, list]) => {
    const spot = [], look = [], index = [], skin = []; for (const m of list) { const b = spot.length / 3; for (const x of m.spot) spot.push(x); for (const x of m.look) look.push(x); for (const i of m.index) index.push(i + b); const how = m.on(); for (let i = 0; i < m.spot.length / 3; i++) skin.push(how); }
    return { name, index: Uint32Array.from(index), spot: Float32Array.from(spot), look: Float32Array.from(look), skin, tone: null, uvA: null, uvN: null, material: { color: { r: 1, g: 1, b: 1 }, roughness: 0.75 }, n: spot.length / 3 };
  });
  return { meshes, say: meshes.map((m) => `${m.name}: ${m.index.length / 3} triangles of ${out[m.name].length} bones`) };
}
