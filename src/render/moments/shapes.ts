/**
 * What small loose things look like in each style. One particle is the same bit of matter in all four looks, at the same
 * place and size, but it is cut from what the style is made of: flat square chips in Pixel, tiny cubes in Voxel, glass
 * shards and brass needles in Toon, splinters, bent leaves and beads of water in Real.
 *
 * Every instance carries four vec4: `place` (world xyz, size), `turn` (axis, angle, flutter, shape), `fly` (velocity,
 * and a number 0..1 of its own). A style's geometry holds all its parts at once; the shader folds away the others.
 */
import * as THREE from "three/webgpu";
import type { StyleId } from "../../contract";
import type { N } from "../types";
import { Fn, abs, attribute, cameraPosition, cameraViewMatrix, cos, cross, dot, float, max, min, mix, normalLocal, normalize, positionGeometry, select, sin, smoothstep, step, varyingProperty, vec3 } from "../core/tsl";

/** Shape numbers an instance can ask for. */
export const SHAPE = { chip: 0, leaf: 1, bead: 2, streak: 3, puff: 4 } as const;
/**
 * What a chip was broken from, as a fraction on top of its shape number: nothing is stone, which breaks into flat shards. Only
 * Real looks at it. Every other style asks for the nearest whole number, and to it a chip stays a chip.
 */
export const CUT = { splinter: 0.15, clod: 0.3, /** A lock of hair that a blow has torn out. */ hair: 0.45 } as const;

type Corner = readonly [number, number, number];
/** Collects triangles; `smooth` parts share the direction from their middle as normal. */
class Cutter {
  readonly position: number[] = []; readonly normal: number[] = []; readonly part: number[] = [];
  readonly starts: Partial<Record<number, { start: number; count: number }>> = {};
  add(shape: number, triangles: readonly (readonly [Corner, Corner, Corner])[], smooth = false): this {
    const start = this.part.length, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
    for (const t of triangles) {
      a.set(...t[0]); b.set(...t[1]); c.set(...t[2]);
      n.copy(b).sub(a).cross(c.clone().sub(a)).normalize();
      for (const v of [a, b, c]) {
        this.position.push(v.x, v.y, v.z); this.part.push(shape);
        const m = smooth ? v.clone().normalize() : n;
        this.normal.push(m.x, m.y, m.z);
      }
    }
    this.starts[shape] = { start, count: this.part.length - start };
    return this;
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute("part", new THREE.Float32BufferAttribute(this.part, 1));
    g.userData.parts = this.starts;
    return g;
  }
}
type Tri = readonly [Corner, Corner, Corner];
const fan = (...p: Corner[]): Tri[] => p.slice(2).map((_, i) => [p[0], p[i + 1], p[i + 2]] as const);
const square = (x: number, y: number, w: number, h: number): Tri[] => fan([x - w / 2, y - h / 2, 0], [x + w / 2, y - h / 2, 0], [x + w / 2, y + h / 2, 0], [x - w / 2, y + h / 2, 0]);
const fromGeometry = (g: THREE.BufferGeometry): Tri[] => {
  const q = g.index ? g.toNonIndexed() : g, p = q.getAttribute("position"), at = (i: number): Corner => [p.getX(i), p.getY(i), p.getZ(i)];
  return Array.from({ length: p.count / 3 }, (_, i) => [at(i * 3), at(i * 3 + 1), at(i * 3 + 2)] as const);
};
/** Eight faces between a flat outline of four corners and two tips. */
const lozenge = (outline: readonly [Corner, Corner, Corner, Corner], front: Corner, back: Corner): Tri[] =>
  outline.flatMap((p, i) => { const q = outline[(i + 1) % 4]; return [[p, q, front] as const, [q, p, back] as const]; });
/** A leaf along z, folded at its rib and curled at the tip. Seen from both sides. */
const leaf = (width: number, curl: number): Tri[] => {
  const rib = (z: number): Corner => [0, -0.05 + curl * z * z, z], rim = (s: number, z: number, w: number): Corner => [s * w * width, 0.09 + curl * z * z, z];
  return [-1, 1].flatMap((s) => {
    const a = rib(-0.5), b = rim(s, -0.18, 0.5), c = rim(s, 0.16, 0.42), d = rib(0.55), m = rib(0);
    const up: Tri[] = [[a, b, m], [b, c, m], [c, d, m]];
    return s > 0 ? up.map(([p, q, r]) => [p, r, q] as const) : up;
  });
};

/** A round body knocked into an irregular lump: every corner is pushed in or out by an amount of its own. */
const broken = (body: Tri[]): Tri[] => {
  const push = ([x, y, z]: Corner): Corner => { const h = Math.abs(Math.sin(x * 91.7 + y * 47.3 + z * 23.1) * 437.5) % 1, k = 0.62 + h * 0.62; return [x * k, y * k * 0.86, z * k]; };
  return body.map(([a, b, c]) => [push(a), push(b), push(c)] as const);
};

/** All parts of a style in one geometry. `userData.parts` tells where each shape starts, for a draw that needs only one. */
export function shapeGeometry(style: StyleId): THREE.BufferGeometry {
  const cut = new Cutter();
  if (style === "pixel") return cut.add(SHAPE.chip, square(0, 0, 1, 1)).geometry();
  if (style === "voxel") return cut.add(SHAPE.chip, fromGeometry(new THREE.BoxGeometry(1, 1, 1))).geometry();
  if (style === "toon") {
    return cut
      .add(SHAPE.chip, lozenge([[-0.62, 0.02, -0.1], [0.05, 0, -0.52], [0.55, 0.03, 0.08], [-0.12, 0, 0.6]], [-0.06, 0.2, 0.02], [0.05, -0.14, 0]))
      .add(SHAPE.leaf, leaf(0.95, 0.5))
      .add(SHAPE.bead, fromGeometry(new THREE.IcosahedronGeometry(0.5, 0)), true)
      .add(SHAPE.streak, lozenge([[-0.5, 0, 0], [0, 0.5, 0], [0.5, 0, 0], [0, -0.5, 0]], [0, 0, 0.62], [0, 0, -1]))
      .geometry();
  }
  return cut
    .add(SHAPE.chip, broken(fromGeometry(new THREE.IcosahedronGeometry(0.56, 0))))
    .add(SHAPE.leaf, leaf(0.7, 0.85))
    .add(SHAPE.bead, fromGeometry(new THREE.OctahedronGeometry(0.5, 1)), true)   // 32 faces: a snowfall is hundreds of them
    .add(SHAPE.streak, lozenge([[-0.5, 0, 0], [0, 0.5, 0], [0.5, 0, 0], [0, -0.5, 0]], [0, 0, 0.6], [0, 0, -1]))
    .geometry();
}

export interface ShapeInputs { place: N; turn: N; fly: N }
export const shapeInputs = (): ShapeInputs => ({ place: attribute("place", "vec4"), turn: attribute("turn", "vec4"), fly: attribute("fly", "vec4") });
/** Camera axes in the world: rows of the view matrix. 0 right, 1 up, 2 toward the viewer. */
export const viewRow = (i: number): N => vec3(cameraViewMatrix.element(0).element(i), cameraViewMatrix.element(1).element(i), cameraViewMatrix.element(2).element(i));
const is = (shape: N, which: number): N => step(abs(shape.sub(which)), 0.5);
/** 1 for a chip with this cut. */
export const isCut = (shape: N, cut: number): N => step(abs(shape.sub(cut)), 0.05);

/** The turned normal for fragments. A style that reads `normalLocal` there would get the one before the turn. */
const turnedNormal: N = varyingProperty("vec3", "v_looseNormal");
/** Call inside the colour node of a loose thing, before the style reads the normal. */
export const useTurnedNormal = (): void => { normalLocal.assign(normalize(turnedNormal)); };

/**
 * Nothing loose may fill the view. From 2.8 m on inward the most a piece may take of the view sinks from `share` of its
 * distance to a fifth of that, about the width of a finger on an outstretched arm, and what touches the eye is gone. So
 * chips still fly when a block right in front breaks, and no leaf ever hangs before the landmark.
 */
export const NEAR_FROM = 1.3, NEAR_FULL = 2.8;
export const spareAt = (metres: number, size: number, share = 0.2): number => {
  const k = Math.min(1, Math.max(0, (metres - NEAR_FROM) / (NEAR_FULL - NEAR_FROM)));
  return Math.min(size, Math.max(metres - 0.1, 0) * share * (0.2 + 0.8 * k * k * (3 - 2 * k)));
};
export const spare = (at: N, size: N, share: number): N => { const metres = at.sub(cameraPosition).length().toVar(); return min(size, max(metres.sub(0.1), 0).mul(smoothstep(NEAR_FROM, NEAR_FULL, metres).mul(0.8).add(0.2)).mul(share)); };

/** World position of a vertex, and its normal along the way. The mesh must stand at the origin. */
export function shapePosition(style: StyleId, { place, turn, fly }: ShapeInputs): N {
  return Fn(() => {
    const p = positionGeometry, shape = turn.w.toVar(), size = spare(place.xyz, place.w, 0.2).toVar();
    // Dust is a cloud only in Real. Cut from something hard it is a scatter of small bits that wear away as they fly.
    if (style !== "real") size.mulAssign(mix(float(1), mix(float(0.62), float(0.2), turn.z), is(shape, SHAPE.puff)));
    const leaf = is(shape, SHAPE.leaf).toVar(), streak = is(shape, SHAPE.streak).toVar(), bead = is(shape, SHAPE.bead).toVar(), puff = is(shape, SHAPE.puff).toVar();
    if (style === "pixel") {
      // A chip is one flat square that always shows its face. A leaf turns over by getting narrow, a falling drop is tall.
      const right = viewRow(0), up = viewRow(1), fast = abs(fly.y).mul(0.05).min(0.8);
      const wide = float(1).sub(leaf.mul(abs(cos(turn.y)).mul(0.75).oneMinus())).sub(streak.mul(0.25)).sub(bead.mul(fast).mul(0.4));
      const tall = float(1).sub(leaf.mul(0.35)).add(streak.mul(0.45)).add(bead.mul(fast));
      normalLocal.assign(normalize(vec3(0, 1, 0).add(viewRow(2).mul(0.45))));
      return place.xyz.add(right.mul(p.x.mul(wide).mul(size))).add(up.mul(p.y.mul(tall).mul(size)));
    }
    const axis = normalize(vec3(sin(turn.x), 0.35, cos(turn.x))).toVar(), c = cos(turn.y).toVar(), s = sin(turn.y).toVar();
    const spin = (v: N): N => v.mul(c).add(cross(axis, v).mul(s)).add(axis.mul(dot(axis, v)).mul(c.oneMinus()));
    // Things that fly fast lie along their way.
    const speed = fly.xyz.length().toVar(), ahead = select(speed.greaterThan(0.05), fly.xyz.div(max(speed, 0.05)), vec3(0, 1, 0)).toVar();
    const side = normalize(cross(ahead, vec3(0.13, 0.31, 0.94))).toVar(), over = cross(side, ahead).toVar();
    const along = (v: N): N => side.mul(v.x).add(over.mul(v.y)).add(ahead.mul(v.z));
    const follow = max(streak, bead).toVar();
    if (style === "voxel") {
      const thin = vec3(1.25, 0.2, 0.85), rod = vec3(0.5, 0.5, 1).mul(vec3(1, 1, speed.mul(0.32).add(0.8).min(2.6))), drop = vec3(0.85, 0.85, speed.mul(0.05).add(0.85).min(1.5));
      const shaped = p.mul(mix(mix(mix(vec3(1), thin, leaf), rod, streak), drop, bead)).toVar();
      const n = mix(spin(normalLocal), along(normalLocal), follow).toVar();
      normalLocal.assign(n);
      return place.xyz.add(mix(spin(shaped), along(shaped), follow).mul(size));
    }
    const mine = is(attribute("part", "float"), shape.sub(puff.mul(style === "toon" ? 2 : -9))).toVar();   // Toon's dust are beads, Real's is drawn apart
    // No two pieces alike: each stretches in its own way. In Real stone breaks into flat shards, wood into splinters no longer than a forearm, and soil stays in lumps.
    const own = fly.w, real = style === "real";
    // Hair is long and thin, but never thinner than a point of the screen is wide, or it would come and go as it turns.
    const lock = real ? isCut(shape, CUT.hair).toVar() : null, thin = real ? place.xyz.sub(cameraPosition).length().mul(0.0016).div(max(size, 0.004)).clamp(0.09, 0.5) : null;
    const cut = real
      ? mix(mix(vec3(own.mul(0.75).add(0.6), own.mul(-0.3).add(0.62), own.mul(1.1).add(0.75)), vec3(own.mul(0.16).add(0.2), own.mul(0.1).add(0.13), min(own.mul(1.3).add(1.2), float(0.24).div(max(size, 0.02)))), isCut(shape, CUT.splinter)), vec3(own.mul(0.25).add(0.85), own.mul(-0.2).add(0.9), own.mul(0.3).add(0.85)), isCut(shape, CUT.clod))
      : vec3(own.mul(0.5).add(0.75), 1, own.mul(0.8).add(0.65));
    const uneven = lock ? mix(cut, vec3(thin, thin!.mul(0.7), own.mul(0.6).add(1)), lock) : cut;
    const rod = vec3(0.2, 0.2, speed.mul(0.16).add(0.7).min(2)), drop = vec3(1, 1, speed.mul(0.09).add(0.95).min(1.7)), round = vec3(1.05, 0.85, 1.05);
    const stretch = select(streak.greaterThan(0.5), rod, select(bead.greaterThan(0.5), drop, select(puff.greaterThan(0.5), round, select(leaf.greaterThan(0.5), vec3(1.25), uneven)))).toVar(), shaped = p.mul(stretch).toVar();
    if (lock) shaped.y.addAssign(p.z.mul(p.z).mul(own.mul(0.5).add(0.2)).mul(lock));   // it curls
    // A side that was pressed flat faces another way than before. On a shard or a splinter that decides which of its sides catch the light.
    const side0 = real ? normalize(normalLocal.div(stretch)).toVar() : normalLocal, n = mix(spin(side0), along(side0), follow).toVar();
    normalLocal.assign(n);
    if (style === "real") turnedNormal.assign(n);
    return place.xyz.add(mix(spin(shaped), along(shaped), follow).mul(size).mul(mine));
  })();
}

/** Four corners that face the camera, for soft dust. `spread` widens the square a little past the size. */
export function puffPosition({ place, turn }: ShapeInputs, spread = 2.4): N {
  return Fn(() => {
    const p = positionGeometry, c = cos(turn.y), s = sin(turn.y), x = p.x.mul(c).sub(p.y.mul(s)), y = p.x.mul(s).add(p.y.mul(c));
    const n = normalize(vec3(0, 1, 0).add(viewRow(2).mul(0.5))).toVar();
    normalLocal.assign(n); turnedNormal.assign(n);
    return place.xyz.add(viewRow(0).mul(x).add(viewRow(1).mul(y)).mul(spare(place.xyz, place.w, 0.3)).mul(spread).mul(is(turn.w, SHAPE.puff)));
  })();
}
