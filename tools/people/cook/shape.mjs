/** Bones, simplifying and the soft shade in folds: what the cook does to the shape of a body. */

/** The helpers of the builder that sit between two joints. Their skin goes to the two joints themselves. */
const BETWEEN = [
  [/^(Left|Right)ForeArmTwist([1-4])$/, (s, k) => [[`forearm${s}`, 1 - k / 5], [`hand${s}`, k / 5]]],
  [/^(Left|Right)ForeArmTwistBend$/, (s) => [[`arm${s}`, 0.5], [`forearm${s}`, 0.5]]],
  [/^(Left|Right)LegTwistArc([1-3])$/, (s, k) => [[`upLeg${s}`, 1 - k / 4], [`leg${s}`, k / 4]]],
  [/^(Left|Right)UpLegTwistFlex$/, (s) => [["hips", 0.5], [`upLeg${s}`, 0.5]]],
  [/^(Left|Right)ToeBase$/, (s) => [[`foot${s}`, 1]]],
  [/^(Left|Right)Eye$/, () => [["head", 1]]],
  [/^face$/, () => [["head", 1]]],
];
export const JOINTS = "hips spine spine1 spine2 neck head shoulderL armL forearmL handL shoulderR armR forearmR handR upLegL legL footL upLegR legR footR".split(" ");

/** The last link of a finger moves with the one before: `…Index4` and the tips are marks, no joints that bend. */
const finger = (name) => /(Hand(Thumb|Index|Middle|Ring|Pinky)[1-3]|Starter.*Base\.?[LR])$/.test(name);
export const helperOf = (name) => { for (const [re, to] of BETWEEN) { const m = re.exec(name); if (m) return to(m[1]?.[0], +m[2]); } return null; };
export const isKept = (name) => JOINTS.includes(name) || finger(name);

/** For every bone of the raw skeleton: which kept bones carry its skin, and how much each. */
export function carriers(bones) {
  const by = new Map(bones.map((b) => [b.name, b]));
  const of = (b) => { if (isKept(b.name)) return [[b.name, 1]]; const h = helperOf(b.name); if (h && h.every(([n]) => by.has(n))) return h; return b.parent?.isBone ? of(b.parent) : [["hips", 1]]; };
  return new Map(bones.map((b) => [b.name, of(b)]));
}

/** At most four bones for a vertex, the strongest, adding up to 255. */
export function weigh(list) {
  const sum = new Map();
  for (const [bone, w] of list) if (w > 0) sum.set(bone, (sum.get(bone) ?? 0) + w);
  const best = [...sum].sort((a, b) => b[1] - a[1]).slice(0, 4), all = best.reduce((s, b) => s + b[1], 0) || 1;
  const out = best.map(([b, w]) => [b, Math.round(w / all * 255)]);
  if (out.length) out[0][1] += 255 - out.reduce((s, b) => s + b[1], 0);
  while (out.length < 4) out.push([0, 0]);
  return out;
}

/** A tree of boxes over triangles, for rays that only ask: is something near in this direction? */
export function rays(position, index) {
  const n = index.length / 3, mid = new Float32Array(n * 3), order = Array.from({ length: n }, (_, i) => i);
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) mid[t * 3 + k] = (position[index[t * 3] * 3 + k] + position[index[t * 3 + 1] * 3 + k] + position[index[t * 3 + 2] * 3 + k]) / 3;
  const nodes = [];
  const build = (from, to) => {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], me = nodes.length; nodes.push(null);
    for (let i = from; i < to; i++) for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) { const x = position[index[order[i] * 3 + c] * 3 + k]; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; }
    if (to - from <= 6) { nodes[me] = { lo, hi, from, to }; return me; }
    const axis = [0, 1, 2].sort((a, b) => (hi[b] - lo[b]) - (hi[a] - lo[a]))[0], part = order.slice(from, to).sort((a, b) => mid[a * 3 + axis] - mid[b * 3 + axis]);
    for (let i = from; i < to; i++) order[i] = part[i - from];
    const half = (from + to) >> 1, a = build(from, half), b = build(half, to);
    nodes[me] = { lo, hi, a, b }; return me;
  };
  build(0, n);
  const stack = new Int32Array(64);
  /** How far the first thing is, up to `far`; `far` itself for nothing. */
  return (o, d, far) => {
    let near = far, top = 0; stack[top++] = 0;
    const inv = [1 / d[0], 1 / d[1], 1 / d[2]];
    while (top) {
      const b = nodes[stack[--top]]; let a0 = 0, a1 = near;
      for (let k = 0; k < 3; k++) { let x = (b.lo[k] - o[k]) * inv[k], y = (b.hi[k] - o[k]) * inv[k]; if (x > y) [x, y] = [y, x]; if (x > a0) a0 = x; if (y < a1) a1 = y; }
      if (a0 > a1) continue;
      if (b.a !== undefined) { stack[top++] = b.a; stack[top++] = b.b; continue; }
      for (let i = b.from; i < b.to; i++) {
        const t = order[i] * 3, A = index[t] * 3, B = index[t + 1] * 3, C = index[t + 2] * 3;
        const e1x = position[B] - position[A], e1y = position[B + 1] - position[A + 1], e1z = position[B + 2] - position[A + 2];
        const e2x = position[C] - position[A], e2y = position[C + 1] - position[A + 1], e2z = position[C + 2] - position[A + 2];
        const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x, det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-12) continue;
        const f = 1 / det, tx = o[0] - position[A], ty = o[1] - position[A + 1], tz = o[2] - position[A + 2], u = (tx * px + ty * py + tz * pz) * f;
        if (u < 0 || u > 1) continue;
        const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x, v = (d[0] * qx + d[1] * qy + d[2] * qz) * f;
        if (v < 0 || u + v > 1) continue;
        const h = (e2x * qx + e2y * qy + e2z * qz) * f;
        if (h > 1e-4 && h < near) near = h;
      }
    }
    return near;
  };
}

/** How open the sky is over every vertex, 0..1: soft shade in folds, under the chin, between the fingers. */
export function openness(position, normal, index, { count = 40, far = 0.3 } = {}) {
  const ray = rays(position, index), n = position.length / 3, out = new Float32Array(n), dirs = [];
  for (let i = 0; i < count; i++) { const r = Math.sqrt((i + 0.5) / count), a = i * 2.399963; dirs.push([r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - r * r)]); }
  for (let i = 0; i < n; i++) {
    const N = [normal[i * 3], normal[i * 3 + 1], normal[i * 3 + 2]], s = Math.abs(N[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let T = [s[1] * N[2] - s[2] * N[1], s[2] * N[0] - s[0] * N[2], s[0] * N[1] - s[1] * N[0]]; const l = Math.hypot(...T) || 1; T = T.map((x) => x / l);
    const B = [N[1] * T[2] - N[2] * T[1], N[2] * T[0] - N[0] * T[2], N[0] * T[1] - N[1] * T[0]];
    const o = [0, 1, 2].map((k) => position[i * 3 + k] + N[k] * 0.0025);
    let open = 0;
    for (const d of dirs) open += Math.min(1, ray(o, [0, 1, 2].map((k) => T[k] * d[0] + B[k] * d[1] + N[k] * d[2]), far) / far) ** 0.6;
    out[i] = open / count;
  }
  return out;
}
