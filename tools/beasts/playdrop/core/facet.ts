/** Level 3: rings pulled tight around the sculpture, one clean flat facet per side. */
import { add, along, cross, dot, flipX, len, mul, norm, shade, sub, type RGB, type V3 } from './math';
import { bothSides, type Field } from './field';
import type { Hold, Sheet } from './sheet';
import type { Mouth } from './mouth';
import type { Facet } from './types';
import { border, split } from './net';

const otherSide = (b: string): string => b.replace(/L(\d*)$/, 'R$1');

export function facetTubes(list: Facet[], level: 3): Facet[] {
  return bothSides(list.filter(f => !f.only || f.only.includes(level)).map(f => ({ ...f, bone: f.bones[0] })), f => ({
    ...f, bones: f.bones.map(otherSide), path: f.path.map(flipX), up: f.up && flipX(f.up),
  }));
}

/** `tone` is the bare coat, used to find the borders of markings; `color` adds the painted shade; `buried` is true deep inside other flesh. */
export interface Painter { tone: (p: V3, n: V3, hold: Hold) => RGB; color: (p: V3, n: V3, hold: Hold) => RGB; open: (p: V3, n: V3) => number; buried: (p: V3) => boolean }

/** Returns the corners it made, so hair can grow on them. */
export function buildFacets(sheet: Sheet, all: Field, tube: Facet, paint: Painter, holdAt: (p: V3) => Hold, mouth?: Mouth, lower = false): V3[][] {
  const flesh = all.only(tube.bones), { sides, rings } = tube, up = tube.up ?? [0, 1, 0];
  const trace = (c: V3, d: V3): V3 => {
    let r = 0;
    for (let i = 0; i < 40; i++) {
      const v = flesh.at(c[0] + d[0] * r, c[1] + d[1] * r, c[2] + d[2] * r);
      if (v > -0.0008) break;
      r += Math.max(-v * 0.9, 0.0015);
    }
    return add(c, mul(d, Math.max(r, 0.004)));
  };
  const loops: V3[][] = [], centres: V3[] = [];
  for (let i = 0; i < rings; i++) {
    const t = i / (rings - 1), c = along(tube.path, t), d = norm(sub(along(tube.path, Math.min(1, t + 0.04)), along(tube.path, Math.max(0, t - 0.04))));
    let side = cross(up, d);
    if (len(side) < 0.05) side = [1, 0, 0];
    side = norm(side);
    const top = norm(cross(d, side));
    centres.push(c);
    loops.push(Array.from({ length: sides }, (_, j) => {
      const a = (j + 0.5) / sides * Math.PI * 2 + (tube.twist ?? 0) * Math.PI / 180;
      return trace(c, add(mul(side, Math.cos(a)), mul(top, Math.sin(a))));
    }));
  }
  if (mouth) loops.forEach((loop, i) => { loops[i] = loop.map(p => mouth.clip(p, lower)); });
  const first = trace(centres[0], norm(sub(centres[0], centres[1]))), last = trace(centres[rings - 1], norm(sub(centres[rings - 1], centres[rings - 2])));
  // One shared list of points, so a split edge is split for both its facets and no crack can open.
  const points: V3[] = [...loops.flat(), mouth ? mouth.clip(first, lower) : first, mouth ? mouth.clip(last, lower) : last], ring = (i: number, j: number): number => i * sides + j % sides;
  let tris: [number, number, number][] = [], plane: V3[] = [];
  const face = (a: number, b: number, c: number, n?: V3): void => { tris.push([a, b, c]); plane.push(n ?? norm(cross(sub(points[b], points[a]), sub(points[c], points[a])))); };
  for (let i = 0; i < rings - 1; i++) for (let j = 0; j < sides; j++) {
    const [a, b, c, d] = [ring(i, j), ring(i, j + 1), ring(i + 1, j + 1), ring(i + 1, j)], [pa, pb, pc, pd] = [a, b, c, d].map(k => points[k]);
    // Winding: the ring runs anticlockwise round the path, so a, b, c faces out.
    const n1 = norm(cross(sub(pb, pa), sub(pc, pa))), n2 = norm(cross(sub(pc, pa), sub(pd, pa)));
    if (dot(n1, n2) > 0.97) { const n = norm(add(n1, n2)); face(a, b, c, n); face(a, c, d, n); }
    // Fold along the diagonal that bulges outward.
    else if (dot(sub(pd, pa), n1) < 0) { face(a, b, c); face(a, c, d); } else { face(a, b, d); face(b, c, d); }
  }
  for (let j = 0; j < sides; j++) { face(ring(0, j + 1), ring(0, j), rings * sides); face(ring(rings - 1, j), ring(rings - 1, j + 1), rings * sides + 1); }
  // Facets deep inside the rest of the body are never seen.
  const hidden = points.map(paint.buried), keep = tris.map((t, k) => !t.every(i => hidden[i]) || !!mouth?.faces(mul(add(add(points[t[0]], points[t[1]]), points[t[2]]), 1 / 3), plane[k], lower, mouth.half * 0.5));
  tris = tris.filter((_, i) => keep[i]); plane = plane.filter((_, i) => keep[i]);
  const holds: Hold[] = [], tones: RGB[] = [], round: V3[] = [], size = len(sub(loops[0][0], loops[1][0])) + 0.001;
  const middle = (p: V3): V3 => { let best = centres[0]; for (const c of centres) if (len(sub(p, c)) < len(sub(p, best))) best = c; return norm(sub(p, best)); };
  const learn = (): void => { for (let i = holds.length; i < points.length; i++) { holds.push(holdAt(points[i])); round.push(middle(points[i])); tones.push(paint.tone(points[i], round[i], holds[i])); } };
  learn();
  // Split facets along the border of a marking. The pieces stay in the plane of their facet, so it keeps its clean face.
  for (let pass = 0; pass < 3; pass++) {
    const done = split(points, tris, (a, b) => border(points[a], points[b], tones[a], tones[b], p => paint.tone(p, round[a], holds[a]), 0.2, size * 0.12));
    if (done.tris.length === tris.length) break;
    plane = done.from.map(k => plane[k]); tris = done.tris; learn();
  }
  tris.forEach(([a, b, c], k) => {
    const n = plane[k], corners = [points[a], points[b], points[c]], mid = mul(add(add(corners[0], corners[1]), corners[2]), 1 / 3), base = mouth?.faces(mid, n, lower, mouth.half * 0.5) ? mouth.inside : paint.color(mid, n, holds[a]);
    // Shade each corner by how open it is: soft shadow in the folds, clean light on the edges.
    sheet.face(corners, corners.map(p => shade(base, 0.62 + 0.38 * paint.open(p, n))), [holds[a], holds[b], holds[c]], n);
  });
  return loops;
}
