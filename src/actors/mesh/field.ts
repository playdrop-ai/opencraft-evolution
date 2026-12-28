/** Turns a group of primitives into one distance field, and finds which bones move a point. */
import type { Group, Sculpt } from "../sculpt/model";
import type { Prim, V3 } from "../sculpt/prims";

export interface Field {
  group: Group;
  prims: Prim[];               // primitives that decide the bone weights
  min: V3; max: V3;
  /** Distance to the finished surface, relief included when asked for. */
  d(x: number, y: number, z: number): number;
  /** For a patch that lies on another group: distance to the patch's outline, not to the skin under it. */
  outline?(x: number, y: number, z: number): number;
}

const outside = (p: { min: V3; max: V3 }, x: number, y: number, z: number): number => {
  const dx = Math.max(p.min[0] - x, 0, x - p.max[0]), dy = Math.max(p.min[1] - y, 0, y - p.max[1]), dz = Math.max(p.min[2] - z, 0, z - p.max[2]);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
};

function union(prims: readonly Prim[], k: number): (x: number, y: number, z: number) => number {
  return (x, y, z) => {
    let d = 1e9;
    for (const p of prims) {
      // The bounding box gives a cheap lower bound, so far primitives cost almost nothing.
      if (outside(p, x, y, z) > d + k) continue;
      const e = p.d(x, y, z);
      if (k > 0) { const h = Math.max(k - Math.abs(d - e), 0) / k; d = Math.min(d, e) - h * h * k * 0.25; } else if (e < d) d = e;
    }
    return d;
  };
}

export function boundsOf(prims: readonly Prim[], pad: number): { min: V3; max: V3 } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity], max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const p of prims) for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], p.min[i] - pad); max[i] = Math.max(max[i], p.max[i] + pad); }
  return { min, max };
}

/** `least` keeps patches clear of the skin below them when the mesh is too coarse to follow both exactly. */
export function makeField(sculpt: Sculpt, group: Group, relief: boolean, least = 0): Field {
  const k = group.blend ?? 0;
  const shape = group.whole ?? union(group.add, group.on ? 0 : k);
  let d = shape, prims = group.add, box = boundsOf(group.add, k * 0.25 + (relief && group.relief ? 0.03 * sculpt.scale : 0));
  if (group.on) {
    const base = sculpt.groups.find((g) => g.name === group.on);
    if (!base) throw new Error(`${sculpt.key}: ${group.name} sits on a missing group`);
    const under = makeField(sculpt, base, relief), lift = Math.max(least, group.lift ?? 0.008 * sculpt.scale);
    // A shell: near the base surface, inside the region, and hollow so that no hidden inner wall is meshed deep down.
    const hole = group.cut?.length ? union(group.cut, 0) : null;
    d = (x, y, z) => { const b = under.d(x, y, z), a = Math.max(b - lift, shape(x, y, z), -b - lift * 3); return hole ? Math.max(a, -hole(x, y, z)) : a; };
    prims = under.prims;
    box = { min: box.min.map((v, i) => Math.max(v, under.min[i] - lift)) as unknown as V3, max: box.max.map((v, i) => Math.min(v, under.max[i] + lift)) as unknown as V3 };
  } else if (group.cut?.length) {
    const hole = union(group.cut, 0), c = group.cutBlend ?? 0, solid = d;
    d = (x, y, z) => {
      const a = solid(x, y, z), b = -hole(x, y, z);
      const h = c > 0 ? Math.max(c - Math.abs(a - b), 0) / c : 0;
      return Math.max(a, b) + h * h * c * 0.25;
    };
  }
  if (relief && group.relief) { const flat = d, bump = group.relief; d = (x, y, z) => { const v = flat(x, y, z); return Math.abs(v) > 0.12 * sculpt.scale ? v : v - bump(x, y, z); }; }
  return { group, prims, d, outline: group.on ? shape : undefined, ...box };
}

/** Two nearest bones and the share of the second, from distances to the primitives. */
export function boneWeights(prims: readonly Prim[], soft: number, x: number, y: number, z: number): [number, number, number] {
  let b0 = prims[0].bone, d0 = Infinity, b1 = b0, d1 = Infinity;
  for (const p of prims) {
    const d = p.d(x, y, z);
    if (p.bone === b0) { if (d < d0) d0 = d; }
    else if (d < d0) { b1 = b0; d1 = d0; b0 = p.bone; d0 = d; }
    else if (d < d1) { b1 = p.bone; d1 = d; }
  }
  if (b0 === b1 || !Number.isFinite(d1)) return [b0, b0, 0];
  const t = Math.min(1, Math.max(0, (d1 - d0) / soft));
  return [b0, b1, 0.5 * (1 - t) * (1 - t)];
}

/** Distance to the nearest surface of the whole model, for occlusion. */
export function wholeField(fields: readonly Field[]): (x: number, y: number, z: number) => number {
  return (x, y, z) => {
    let d = 1e9;
    for (const f of fields) { if (outside(f, x, y, z) >= d) continue; const e = f.d(x, y, z); if (e < d) d = e; }
    return d;
  };
}
export { outside };
