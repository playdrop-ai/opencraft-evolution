/** One sculpt in, one mesh per look out. Pure functions, so they run in the worker, in tests and on the page. */
import type { StyleId } from "../../contract";
import { thingOf } from "../../art/styles/toon-things";
import { hash3, substanceId, type Group, type Sculpt } from "../sculpt/model";
import { colorAt, flatBoxes, voxelise } from "./blocks";
import { makeField, wholeField, type Field } from "./field";
import { patternBlock, SQUARES } from "./pattern";
import { iconMesh } from "./icon";
import { paintedMesh } from "./painted";
import { hexToInt, MeshSink, type MeshData } from "./sink";
import { skinField } from "./skin";

/** 0 is close up, 1 is for a few steps away and small screens, 2 is for the horizon. */
export type Detail = 0 | 1 | 2;
const COARSER = [1, 2, 3.6];
/** Size of a cube of the voxel look at each level, against `Sculpt.voxel`. The shader needs it too, to draw the edges of the cubes. */
export const CUBE: readonly [number, number, number] = [1, 1.5, 2];
/** Size of a square on this sculpt in the voxel look, in metres. */
export const cubeOf = (s: Sculpt, detail: Detail): number => s.voxel * (s.block ? SQUARES[0] / SQUARES[detail] : CUBE[detail]);
export interface LookMesh { solid: MeshData; veil: MeshData | null }

/** Seam wire of the Enamel look. */
export const BRASS = 0xc79a4b;
/** Seam distances are stored as a share of this many scale units. */
export const SEAM_REACH = 0.06;

export function buildLook(model: Sculpt, look: StyleId, detail: Detail = 0): LookMesh {
  // Groups may exist once per look under one name, so patches must only ever find the one of this look.
  const groups = model.groups.filter((g) => (!g.looks || g.looks.includes(look)) && !(g.near && detail >= (g.near === "close" ? 1 : 2)) && !(g.far && !detail)), sculpt = { ...model, groups };
  const solid = new MeshSink(), veil = new MeshSink();
  const painted = look === "toon" && model.icon?.painted ? thingOf(model.icon.painted.name) : null;
  if (painted) {
    paintedMesh(solid, model.icon!, painted, detail);
    return { solid: solid.done(), veil: null };
  }
  if (model.block) {
    patternBlock(solid, model, look, detail, substanceId(model.groups[0].sub));
    return { solid: solid.done(), veil: null };
  }
  if (look === "pixel" && model.icon) {
    iconMesh(solid, model.icon);
    for (const g of groups) if (g.looks) flatBoxes(solid, sculpt, g);
  } else if (look === "pixel") for (const g of groups) flatBoxes(solid, sculpt, g);        // blocky looks tear cloth instead of fading it
  else if (look === "voxel") voxelise(solid, veil, sculpt, groups, CUBE[detail]);
  else smooth(solid, veil, sculpt, groups, look, detail);
  return { solid: solid.done(), veil: veil.count ? veil.done() : null };
}

function smooth(solid: MeshSink, veil: MeshSink, sculpt: Sculpt, groups: Group[], look: StyleId, detail: Detail): void {
  const real = look === "real", cell = sculpt.cell * (real ? 1 : 1.3) * COARSER[detail];
  // Coarse meshes use no cells wider than a group's thinnest part, or wings, stalks and legs would vanish.
  // Patches lie on another skin and are cut to it, so their own thickness does not matter.
  const cellFor = (g: Group): number => { const c = cell * (g.coarse ?? 1); return detail && !g.on ? Math.min(c, Math.max(c / COARSER[detail], (g.thin ?? thinnest(g)) * 1.9)) : c; };
  const fields: Field[] = [];
  const spans: { field: Field | null; group: Group; from: number; to: number }[] = [];
  for (const g of groups) {
    const out = g.veil ? veil : solid;
    out.coat = {
      color: typeof g.color === "string" ? ((c) => () => c)(hexToInt(g.color)) : (x, y, z) => hexToInt(colorAt(g, x, y, z)),
      // Enamel plates are held by a brass rim. Glowing and glassy parts keep their own edge.
      trim: look === "toon" && !sculpt.icon && !g.glow && g.sub !== "eye" && g.wire !== false ? BRASS : null,
      glow: g.glow ?? 0, sub: substanceId(g.sub), trimSub: substanceId("metal"), last: g.veil ? 1 : g.dye ?? 0, plain: g.undyed?.map(hexToInt),
    };
    const from = out.count;
    if (g.sheets) for (const s of g.sheets) sheetMesh(out, s, g, detail);
    let field: Field | null = null;
    if (g.add.length) {
      field = makeField(sculpt, g, real, cell * (g.coarse ?? 1) * 0.5);
      if (g.exact) {
        for (const p of g.add) {
          const a = out.count;
          p.exact(out, cell * (g.coarse ?? 1) * (g.sub === "eye" ? 0.4 : 1.4));
          if (g.flutter) for (let i = a; i < out.count; i++) out.flutter(i, g.flutter(out.position[i * 3], out.position[i * 3 + 1], out.position[i * 3 + 2]));
        }
      } else skinField(out, field, cellFor(g), g.soft ?? Math.max((g.blend ?? 0) * 1.5, 0.05 * sculpt.scale));
      if (g.dyed) for (let i = from; i < out.count; i++) out.last(i, (g.dye ?? 0) * g.dyed(out.position[i * 3], out.position[i * 3 + 1], out.position[i * 3 + 2]));
      if (real && detail === 0 && g.fur) furTufts(out, g, field, from);
      if (!g.veil) fields.push(field);
    }
    if (!g.veil) spans.push({ field, group: g, from, to: out.count });
  }
  // Openness: how much of the sky a point sees past the rest of the body.
  const whole = wholeField(fields), reach = sculpt.scale;
  const steps = [0.03 * reach, 0.09 * reach, 0.2 * reach];
  // Parts not much wider than the wire itself would turn into solid brass, so they go without.
  const tiny = new Set(groups.filter((g) => g.wire === false || g.add.length && Math.max(...g.add.map((q) => Math.min(q.max[0] - q.min[0], q.max[1] - q.min[1], q.max[2] - q.min[2]))) < SEAM_REACH * reach * 1.1));
  for (const s of spans) for (let i = s.from; i < s.to; i++) {
    const [x, y, z] = [solid.position[i * 3], solid.position[i * 3 + 1], solid.position[i * 3 + 2]];
    const [nx, ny, nz] = [solid.normal[i * 4] / 32767, solid.normal[i * 4 + 1] / 32767, solid.normal[i * 4 + 2] / 32767];
    let shut = 0;
    for (const h of steps) shut += Math.max(0, 1 - Math.max(0, whole(x + nx * h, y + ny * h, z + nz * h)) / h) / steps.length;
    solid.open(i, 1 - shut * 0.85);
    if (look === "toon" && !sculpt.icon && !s.group.exact && !tiny.has(s.group)) {
      // Distance to the nearest differently coloured neighbour. Where it reaches zero, two enamels meet.
      let d = 1;
      for (const o of spans) {
        if (!o.field || o.group === s.group || o.group.sub === "eye" || tiny.has(o.group) || sameEnamel(o.group, s.group)) continue;
        const f = o.group.on === s.group.name || (o.group.on && o.group.on === s.group.on) ? o.field.outline! : s.group.on === o.group.name ? s.field!.outline! : o.field.d;
        d = Math.min(d, along(f, x, y, z, nx, ny, nz, SEAM_REACH * reach));
      }
      solid.seam(i, d);
    }
  }
}
/** Distance to where a field crosses zero, walked along the surface: skins that meet at a shallow angle keep a thin seam. 0..1 of `reach`. */
function along(f: (x: number, y: number, z: number) => number, x: number, y: number, z: number, nx: number, ny: number, nz: number, reach: number): number {
  const d = Math.abs(f(x, y, z));
  if (d >= reach) return 1;
  const e = reach * 0.08, gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e), l = Math.hypot(gx, gy, gz) || 1;
  const steep = Math.hypot(gy * nz - gz * ny, gz * nx - gx * nz, gx * ny - gy * nx) / l;
  return Math.min(1, d / (Math.max(steep, 0.12) * reach));
}
/** Half the thickness of a group's thinnest part, sampled, since parts lean every way. */
function thinnest(g: Group): number {
  let least = Infinity;
  for (const p of g.add) {
    let deep = 0;
    const N = 8, at = (k: 0 | 1 | 2, i: number) => p.min[k] + ((i + 0.5) / N) * (p.max[k] - p.min[k]);
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) for (let k = 0; k < N; k++) deep = Math.max(deep, -p.d(at(0, i), at(1, j), at(2, k)));
    if (deep > 0) least = Math.min(least, deep);
  }
  return least;
}
const sameEnamel = (a: Group, b: Group) => a.color === b.color && a.sub === b.sub;

function sheetMesh(out: MeshSink, s: NonNullable<Group["sheets"]>[number], g: Group, detail: Detail): void {
  const nu = Math.max(3, s.nu >> detail), nv = Math.max(3, s.nv >> detail);
  const front = out.coat, back = { ...front, color: g.lining ? ((c) => () => c)(hexToInt(g.lining)) : front.color };
  const e = 1e-3;
  for (const side of [1, -1]) {
    out.coat = side > 0 ? front : back;
    const first = out.count;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv, p = s.at(u, v);
      const pu = s.at(Math.min(1, u + e), v), qu = s.at(Math.max(0, u - e), v), pv = s.at(u, Math.min(1, v + e)), qv = s.at(u, Math.max(0, v - e));
      const ax = pu[0] - qu[0], ay = pu[1] - qu[1], az = pu[2] - qu[2], bx = pv[0] - qv[0], by = pv[1] - qv[1], bz = pv[2] - qv[2];
      let nx = by * az - bz * ay, ny = bz * ax - bx * az, nz = bx * ay - by * ax;
      const l = Math.hypot(nx, ny, nz) || 1; nx = (nx / l) * side; ny = (ny / l) * side; nz = (nz / l) * side;
      const h = s.thick / 2;
      const id = out.vertex(p[0] + nx * h, p[1] + ny * h, p[2] + nz * h, nx, ny, nz, 0, false);
      const [b0, b1, w] = s.bones(u, v);
      out.weights(id, b0, b1, w);
      out.flutter(id, s.flutter?.(u, v) ?? 0);
      // Distance to the nearest border, so that the toon look can hem the cloth in brass.
      out.seam(id, Math.min(1, (s.round ? 1 - v : Math.min(u, 1 - u, 1 - v)) * 4));
      if (g.veil) out.last(id, s.opacity?.(u, v) ?? 1);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = first + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
      if (side > 0) { out.tri(a, c, d); out.tri(a, d, b); } else { out.tri(a, d, c); out.tri(a, b, d); }
    }
  }
  out.coat = front;
}

/** Short tapering locks scattered over a skin, for the real look at close range. */
function furTufts(out: MeshSink, g: Group, field: Field, from: number): void {
  const f = g.fur!, to = out.count, tip = hexToInt(f.tip);
  const rnd = (i: number, k: number) => hash3(i, k, 17);
  for (let i = 0; i < f.count; i++) {
    const v = from + Math.floor(rnd(i, 1) * (to - from));
    const [x, y, z] = [out.position[v * 3], out.position[v * 3 + 1], out.position[v * 3 + 2]];
    const [nx, ny, nz] = [out.normal[v * 4] / 32767, out.normal[v * 4 + 1] / 32767, out.normal[v * 4 + 2] / 32767];
    // Lay the lock over: down with gravity and back along the body.
    let dx = nx * (1 - f.droop) + (rnd(i, 2) - 0.5) * 0.7, dy = ny * (1 - f.droop) - f.droop * 0.8, dz = nz * (1 - f.droop) - f.droop * 0.6 + (rnd(i, 3) - 0.5) * 0.7;
    const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
    let sx = dy * nz - dz * ny, sy = dz * nx - dx * nz, sz = dx * ny - dy * nx;
    const sl = Math.hypot(sx, sy, sz) || 1; sx /= sl; sy /= sl; sz /= sl;
    const len = f.length * (0.6 + rnd(i, 4) * 0.8), w = f.width * (0.7 + rnd(i, 5) * 0.6);
    const root = out.coat.color(x, y, z), b = [out.bind[v * 4], out.bind[v * 4 + 1], out.bind[v * 4 + 2] / 255] as const;
    const put = (px: number, py: number, pz: number, c: number, sway: number) => {
      const keep = out.coat; out.coat = { ...keep, color: () => c };
      const id = out.vertex(px, py, pz, nx, ny, nz, b[0], false); out.coat = keep;
      out.weights(id, b[0], b[1], b[2]); out.flutter(id, sway);
      return id;
    };
    const k = 0.55, ox = x - nx * w * 0.6, oy = y - ny * w * 0.6, oz = z - nz * w * 0.6;
    const mx = ox + dx * len * k + nx * len * 0.22, my = oy + dy * len * k + ny * len * 0.22, mz = oz + dz * len * k + nz * len * 0.22;
    const a = put(ox - sx * w, oy - sy * w, oz - sz * w, root, 0), c = put(ox + sx * w, oy + sy * w, oz + sz * w, root, 0);
    const d = put(mx - sx * w * 0.8, my - sy * w * 0.8, mz - sz * w * 0.8, tip, 0.1), e = put(mx + sx * w * 0.8, my + sy * w * 0.8, mz + sz * w * 0.8, tip, 0.1);
    const t = put(ox + dx * len, oy + dy * len, oz + dz * len, tip, 0.2);
    // Both windings: locks are seen from either side and materials stay single sided.
    for (const [p, q, r] of [[a, c, e], [a, e, d], [d, e, t]]) { out.tri(p, q, r); out.tri(p, r, q); }
  }
  void field;
}
