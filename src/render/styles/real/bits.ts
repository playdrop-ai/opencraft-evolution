/**
 * What lies on the ground close by, in one draw: pebbles and ribbed shells on the shore, chips and clods at the foot of a
 * wall, fallen leaves under oak and birch, twigs and cones under the spruces. One small
 * round mesh takes every shape. What lies where follows from the place, so it is the same on every visit.
 */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import type { FrameView, WorldView } from "../../../contract";
import { surfaceFor } from "../../../art/bible";
import { BLOCK, BLOCKS } from "../../../content/blocks";
import type { FrameNodes, QualityProfile } from "../../types";
import { cell } from "./cell";
import { canopyOf, facesOf, type Growth, type Plot } from "./growth";
import { WEAR } from "./rims";
import { useCell } from "./surface";
import {
  Fn, abs, attribute, cameraPosition, clamp, cos, cross, dFdx, dFdy, dot, float, int, length, max, mix, normalize, positionGeometry, pow, select, sin, smoothstep, sqrt, uint, uniform, vec3, vec4, type N,
} from "./tsl";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const shared = (type: string, name: string): N => (TSL as any).varyingProperty(type, name);

const PEBBLE = 0, CHIP = 1, SHELL = 2, LEAF = 3, TWIG = 4, SLIP = 5;
/** Metres. */
const REACH = { high: 15, medium: 11, low: 7, phone: 7, phoneLow: 4 };
const reachFor = (q: QualityProfile): number => (q.mobile ? (q.tier === "low" ? REACH.phoneLow : REACH.phone) : REACH[q.tier]);

const hash = (x: number, y: number, z: number, k: number): number => {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(z | 0, 0x9e3779b1) ^ Math.imul(k | 0, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
};
/** Things lie in drifts: a smooth 0..1 over a few metres. */
const drift = (x: number, z: number, size: number, k: number): number => {
  const u = x / size, v = z / size, a = Math.floor(u), b = Math.floor(v), f = u - a, g = v - b, s = f * f * (3 - 2 * f), t = g * g * (3 - 2 * g);
  return (hash(a, 0, b, k) * (1 - s) + hash(a + 1, 0, b, k) * s) * (1 - t) + (hash(a, 0, b + 1, k) * (1 - s) + hash(a + 1, 0, b + 1, k) * s) * t;
};
const hex = (c: string): number => parseInt(c.slice(1), 16);
const tones = (key: string): number[] => surfaceFor(key).tones.map(hex);
const SHADES = {
  river: [...tones("stone"), ...tones("andesite").slice(1), ...tones("diorite").slice(0, 2)], shells: ["#f3e3cf", "#e9c3ad", "#d99a86", "#c9d3cd", "#f7efe0"].map(hex),
  oak: [...tones("oak_leaves"), hex("#8a5a2c"), hex("#6e4a26"), hex("#94703a")], birch: [...tones("birch_leaves").slice(1), hex("#b39a48")], spire: ["#5d4634", "#7a5b3f", "#3d4c55", "#8b6b49"].map(hex),
};
const STONE = BLOCKS.map((b) => (b.id && (b.family === "rock" || b.family === "earth" || b.family === "sand") ? surfaceFor(b.id, b.family === "earth" ? "bottom" : "side").tones.map(hex) : null));
const NATURAL = new Set(["stone", "granite", "diorite", "andesite", "limestone", "dark_stone", "sandstone", "red_sandstone"].map((k) => BLOCK[k]));

const SHORE = new Set(["sand", "red_sand", "gravel", "clay", "mud"]);

/** The stones of one group: how large, how far from its middle, and what share of its size each has sunk in. Never fewer than three sizes. */
export function stonesOf(large: number, r: () => number): { size: number; away: number; sunk: number }[] {
  const out = [{ size: large, away: 0, sunk: 0.42 }];
  for (let i = 2 + Math.floor(r() * 2); i > 0; i--) out.push({ size: large * (0.4 + r() * 0.2), away: large * 1.15 + r() * 0.09, sunk: 0.25 });
  for (let i = 3 + Math.floor(r() * 4); i > 0; i--) out.push({ size: Math.max(0.012, large * (0.14 + r() * 0.12)), away: large * 1.2 + r() ** 1.4 * 0.34, sunk: 0 });
  return out;
}

export interface BitsDeps { nodes: FrameNodes; growth: Growth }

export class Bits {
  readonly mesh: THREE.Mesh;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private spots!: THREE.InstancedBufferAttribute;
  private reach: number;
  private readonly end = uniform(15);
  private readonly origin = uniform(new THREE.Vector3());
  private readonly last = { x: 1e9, y: 0, z: 0, yaw: 0, pitch: 0, version: -1 };
  private readonly known = new WeakMap<Plot, Map<number, Uint32Array>>();

  constructor(private readonly d: BitsDeps, q: QualityProfile) {
    this.reach = reachFor(q);
    // An octahedron, split once and blown up round: 18 points, 32 faces.
    const ball = new THREE.OctahedronGeometry(1, 1), from = ball.getAttribute("position"), points: number[] = [], index: number[] = [], seen = new Map<string, number>();
    for (let i = 0; i < from.count; i++) { const key = [from.getX(i), from.getY(i), from.getZ(i)].map((v) => v.toFixed(3).replace("-0.000", "0.000")).join(); let at = seen.get(key); if (at === undefined) { seen.set(key, (at = points.length / 3)); points.push(from.getX(i), from.getY(i), from.getZ(i)); } index.push(at); }
    ball.dispose();
    this.geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3)); this.geometry.setIndex(index);
    this.room(1024); this.geometry.instanceCount = 0;
    this.mesh = new THREE.Mesh(this.geometry, this.material()); this.mesh.name = "real-bits"; this.mesh.frustumCulled = false;
    this.tune(q);
  }

  tune(q: QualityProfile): void { this.reach = reachFor(q); this.end.value = this.reach; this.last.version = -1; }
  private room(count: number): void { this.spots = new THREE.InstancedBufferAttribute(new Uint32Array(count * 4), 4); this.geometry.setAttribute("spot", this.spots); }

  update(frame: FrameView, camera: THREE.PerspectiveCamera, world: WorldView | null): void {
    const c = frame.camera, l = this.last, { growth } = this.d;
    if (l.version === growth.version && Math.abs(c.x - l.x) + Math.abs(c.z - l.z) + Math.abs(c.y - l.y) < 0.6 && Math.abs(c.yaw - l.yaw) < 0.05 && Math.abs(c.pitch - l.pitch) < 0.05) return;
    Object.assign(l, { x: c.x, y: c.y, z: c.z, yaw: c.yaw, pitch: c.pitch, version: growth.version });
    const e = camera.matrixWorld.elements, fx = -e[8], fy = -e[9], fz = -e[10], rx = e[0], rz = e[2], ux = e[4], uy = e[5], uz = e[6];
    const tanY = Math.tan((camera.fov * Math.PI) / 360) + 0.12, tanX = tanY * camera.aspect, sx = Math.hypot(1, tanX), sy = Math.hypot(1, tanY), ox = Math.floor(c.x), oz = Math.floor(c.z), far = this.reach;
    let n = 0;
    if (world) for (const p of growth.plots.values()) {
      if (Math.hypot(Math.max(p.x - c.x, 0, c.x - p.x - 32), Math.max(p.z - c.z, 0, c.z - p.z - 32)) > far || !p.solid) continue;
      const faces = facesOf(p); let known = this.known.get(p); if (!known) this.known.set(p, (known = new Map()));
      for (let i = 0; i < faces.length; i += 4) {
        const w = faces[i]; if (((w >>> 18) & 7) !== 2) continue;
        const x = p.x + (w & 31), z = p.z + ((w >>> 5) & 31), y = (w >>> 10) & 255, dx = x + 0.5 - c.x, dy = y + 1 - c.y, dz = z + 0.5 - c.z;
        if (dx * dx + dy * dy + dz * dz > far * far) continue;
        const ahead = dx * fx + dy * fy + dz * fz;
        if (ahead < -1 || Math.abs(dx * rx + dz * rz) - ahead * tanX > 0.9 * sx || Math.abs(dx * ux + dy * uy + dz * uz) - ahead * tanY > 0.9 * sy) continue;
        const key = w & 0x3ffff; let own = known.get(key); if (!own) known.set(key, (own = this.lay(world, p, x, y, z, faces[i + 1] & 1023, (w >>> 21) & 15, faces[i + 2] & 0xffff)));
        if ((n + own.length / 4) * 4 > this.spots.array.length) { const old = this.spots.array as Uint32Array; this.room(old.length / 2); (this.spots.array as Uint32Array).set(old); }
        const a = this.spots.array as Uint32Array, place = ((x - ox + 512) | ((z - oz + 512) << 10) | ((y + 1) << 20)) >>> 0;
        for (let k = 0; k < own.length; k += 4) { a[n * 4] = place; a[n * 4 + 1] = own[k + 1]; a[n * 4 + 2] = own[k + 2]; a[n * 4 + 3] = own[k + 3]; n++; }
      }
    }
    (this.origin.value as THREE.Vector3).set(ox, 0, oz); this.mesh.position.set(ox, 0, oz); this.mesh.updateMatrixWorld();
    this.spots.clearUpdateRanges(); this.spots.addUpdateRange(0, n * 4); this.spots.needsUpdate = true; this.geometry.instanceCount = n;
  }

  /** What lies on one block. Words: spare | x, z, turn and size, eight bits each | light, kind, lift | colour and tilt. */
  private lay(world: WorldView, p: Plot, x: number, y: number, z: number, block: number, open: number, light: number): Uint32Array {
    const above = world.get(x, y + 1, z) & 1023, out: number[] = [];
    if (above && BLOCKS[above].shape !== "plant") return new Uint32Array(0);
    const slump = WEAR[block].blur * 0.85; let k = 0, deep = 0; const r = (): number => hash(x, y, z, k++), pick = (from: readonly number[]): number => from[Math.floor(r() * from.length)];
    const put = (kind: number, size: number, colour: number, at?: [number, number], lift = 0, sink = 0): void => {
      // Not over a worn edge, and as deep as the ground has slumped there.
      const u = Math.min((open & 2) ? 0.7 : 0.99, Math.max((open & 1) ? 0.3 : 0.01, at ? at[0] : r())), v = Math.min((open & 8) ? 0.7 : 0.99, Math.max((open & 4) ? 0.3 : 0.01, at ? at[1] : r()));
      const drop = (gap: number, on: number): number => (on && gap < slump ? (2 * slump * slump) / (slump + gap) - slump : 0), low = sink + drop(u, open & 1) + drop(1 - u, open & 2) + drop(v, open & 4) + drop(1 - v, open & 8);
      if (low > lift + 0.02) { lift = 1 - Math.min(0.4, low); deep = 1; } else { lift -= Math.min(lift, low); deep = 0; }
      out.push(0, (Math.floor(u * 255) | (Math.floor(v * 255) << 8) | (Math.floor(r() * 255) << 16) | (Math.floor(Math.min(1, size / 0.2) * 255) << 24)) >>> 0, (light | (kind << 16) | (Math.floor(Math.min(0.999, lift) * 255) << 20) | (deep << 28)) >>> 0, (colour | (Math.floor(r() * 255) << 24)) >>> 0);
    };
    // Stones lie in company: one that the water could hardly move, a few that came to rest against it, and grit around them.
    // The large ones have sunk in. Most of the ground between two such groups is bare.
    const group = (chance: number, large: number, round: number, from: readonly number[]): void => {
      if (r() >= chance) return;
      const u = 0.25 + r() * 0.5, v = 0.25 + r() * 0.5, turn = r() * 6.283, tone = pick(from);
      const set = (size: number, away: number, i: number, sunk: number): void => {
        const a = turn + i * 2.4 + r(), gu = u + Math.cos(a) * away, gv = v + Math.sin(a) * away * 0.7, kind = r() < round ? PEBBLE : CHIP, own = r() < 0.55 ? tone : pick(from);
        if (gu > 0.02 && gv > 0.02 && gu < 0.98 && gv < 0.98) put(kind, size, own, [gu, gv], 0, size * sunk);
      };
      for (const { size, away, sunk } of stonesOf(large, r)) set(size, away, k, sunk);
    };
    const some = (mean: number): number => Math.floor(mean + r()), key = BLOCKS[block].key, turf = key === "grass_block" || key === "forest_floor", shore = y >= 39 && y <= 42 && SHORE.has(key);
    if (shore) {
      group(drift(x, z, 3.1, 11) ** 2 * 1.1, 0.06 + r() * 0.05, 0.85, SHADES.river);
      if (key !== "mud") for (let i = some(drift(x, z, 4.7, 12) ** 2 * 1.9); i > 0; i--) put(SHELL, 0.028 + r() * 0.03, pick(SHADES.shells));
    } else if (NATURAL.has(block) || SHORE.has(key) || key === "dirt" || key === "coarse_dirt") {
      group(drift(x, z, 4.3, 13) ** 3 * 1.7, 0.055 + r() ** 2 * 0.09, 0.4, key === "red_sand" ? STONE[BLOCK.red_sandstone]! : STONE[block] ?? SHADES.river);
    } else if (turf) for (let i = some(drift(x, z, 5.1, 14) ** 4 * 1.6); i > 0; i--) put(PEBBLE, 0.05 + r() ** 2 * 0.08, pick(SHADES.river));
    // Litter under a crown, thinner beside it.
    const roof = canopyOf(p), gx = x - p.x, gz = z - p.z; let kind = 0, near = 9;
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const h = gx + a < 0 || gz + b < 0 || gx + a > 31 || gz + b > 31 ? 0 : roof[(gz + b) * 32 + gx + a], gap = Math.max(Math.abs(a), Math.abs(b)); if (h && h >> 2 > y && (h >> 2) - y < 22 && gap < near) { near = gap; kind = h & 3; } }
    if (kind) {
      const lot = (1 - near * 0.3) * (0.15 + drift(x, z, 2.7, 15) ** 2 * 1.7);
      if (kind === 3) { for (let i = some(lot * 2.4); i > 0; i--) put(TWIG, 0.05 + r() * 0.09, pick(SHADES.spire)); if (r() < 0.22 * lot) put(PEBBLE, 0.035 + r() * 0.02, SHADES.spire[1]); }
      else for (let i = some(lot * (turf ? 7 : 6)); i > 0; i--) put(kind === 2 ? SLIP : LEAF, (kind === 2 ? 0.05 : 0.04) + r() * 0.04, pick(kind === 2 ? SHADES.birch : SHADES.oak), undefined, turf ? r() * 0.12 : 0);
    }
    // What has fallen from a wall lies at its foot, half sunk in what ran down there.
    for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const wall = world.get(x + sx, y + 1, z + sz) & 1023, own = STONE[wall]; if (!own || !WEAR[wall].blur) continue;
      const w = ((WEAR[wall].blur + WEAR[block].blur) / 2) * 0.72;
      for (let i = some(drift(x + sx, z + sz, 2.3, 16) * 3.4); i > 0; i--) { const off = 0.08 + r() ** 1.5 * 0.5, along = r(), rise = off < w ? Math.max(0, (2 * w * w) / (w + off) - w) : 0; put(BLOCKS[wall].family === "rock" ? CHIP : r() < 0.6 ? CHIP : PEBBLE, 0.025 + r() ** 2 * 0.075, pick(own), [sx ? (sx > 0 ? 1 - off : off) : along, sz ? (sz > 0 ? 1 - off : off) : along], rise); }
    }
    return Uint32Array.from(out);
  }

  private material(): THREE.MeshStandardNodeMaterial {
    const { nodes } = this.d, m = new THREE.MeshStandardNodeMaterial(); m.name = "real-bits"; m.side = THREE.DoubleSide; m.fog = false; m.userData.loose = true; // see objects.ts
    const vNormal = shared("vec4", "vBitNormal"), vColor = shared("vec4", "vBitColor"), vLight = shared("vec4", "vBitLight"), vPlace = shared("vec4", "vBitPlace");
    const bits = (w: N, from: number, mask: number): N => (from ? w.shiftRight(uint(from)) : w).bitAnd(uint(mask)), part = (w: N, from: number): N => float(bits(w, from, 255)).div(255);
    m.positionNode = Fn(() => {
      const spot = attribute("spot", "uvec4"), p = positionGeometry.toVar(), kind = int(bits(spot.z, 16, 15)).toVar();
      const base = vec3(float(bits(spot.x, 0, 1023)).sub(512).add(part(spot.y, 0)), float(bits(spot.x, 20, 1023)).add(part(spot.z, 20)).sub(float(bits(spot.z, 28, 1))), float(bits(spot.x, 10, 1023)).sub(512).add(part(spot.y, 8))).toVar(), turn = part(spot.y, 16).mul(6.2832).toVar(), size = part(spot.y, 24).mul(0.2).toVar(), odd = part(spot.w, 24).toVar();
      const away = length(cameraPosition.sub(base.add(this.origin))), s = size.mul(smoothstep(this.end, this.end.mul(0.7), away)).toVar();
      const pebble = kind.equal(int(PEBBLE)), chip = kind.equal(int(CHIP)), shell = kind.equal(int(SHELL)), slip = kind.equal(int(SLIP)), leaf = kind.equal(int(LEAF)).or(slip);
      const lumps = sin(p.x.mul(3.1).add(odd.mul(40))).mul(sin(p.z.mul(2.7).add(odd.mul(23)))).mul(0.16).add(1);
      const round = p.mul(vec3(1, odd.mul(0.25).add(0.5), odd.mul(3.7).fract().mul(0.35).add(0.65))).mul(lumps);
      // Chips are blocks with a corner or two knocked off.
      const boxy = p.div(max(max(abs(p.x), abs(p.y)), abs(p.z)).pow(0.8)).mul(vec3(1, odd.mul(0.35).add(0.35), odd.mul(5.3).fract().mul(0.4).add(0.5))).toVar(); boxy.y.addAssign(boxy.x.mul(odd.sub(0.5)).mul(0.7));
      // A fan with ribs that spread from its hinge.
      const fan = clamp(p.z.mul(0.5).add(0.5), 0, 1), rib = cos(p.x.mul(9.5)).mul(0.5).add(0.5), scallop = vec3(p.x.mul(pow(fan, 0.55).mul(0.8).add(0.18)), sqrt(max(p.x.mul(p.x).add(p.z.mul(p.z)).oneMinus(), 0)).mul(0.42).mul(rib.mul(0.22).add(0.88)).mul(select(p.y.lessThan(-0.01), float(0.3), float(1))), p.z.mul(rib.mul(0.06).add(0.94)));
      const edge = p.z.div(sqrt(max(p.x.mul(p.x).oneMinus(), 1e-3)));
      // Copper leaves have three lobes and a stalk, willow leaves are slender. Both curl as they dry.
      const spread = select(slip, clamp(abs(p.x).oneMinus().mul(3.2), 0, 1).mul(0.2), select(abs(p.x).lessThan(0.3), float(0.72), select(p.x.greaterThan(0), float(0.34), float(0.42)))).mul(smoothstep(1, 0.92, abs(p.x)));
      const lie = p.x.add(select(slip, float(0), abs(edge).mul(0.24).mul(smoothstep(0.5, 0.1, abs(p.x))))), wideness = edge.mul(spread), blade = vec3(lie, p.x.mul(p.x).mul(odd.mul(0.55).add(0.1)).add(wideness.mul(wideness).mul(odd.mul(3.1).fract().mul(1.3))).add(p.y.mul(0.02)), wideness);
      const twig = vec3(p.x, p.y.mul(0.07).add(p.x.mul(p.x).mul(odd.sub(0.3)).mul(0.3)), p.z.mul(0.07).add(sin(p.x.mul(2.4)).mul(0.09)));
      const q = select(pebble, round, select(chip, boxy, select(shell, scallop, select(leaf, blade, twig)))).toVar();
      const up = select(pebble.or(chip), normalize(p.mul(vec3(1, 1.7, 1.3))), select(shell, normalize(vec3(p.x.add(sin(p.x.mul(9.5)).mul(0.55)), 0.9, p.z.mul(0.6))), select(leaf, normalize(vec3(p.x.mul(-0.7), 1, p.z.mul(-0.9))), normalize(vec3(0, p.y, p.z).add(1e-3))))).toVar();
      const spin = (v: N): N => vec3(v.x.mul(cos(turn)).sub(v.z.mul(sin(turn))), v.y, v.x.mul(sin(turn)).add(v.z.mul(cos(turn))));
      const flat = leaf.or(kind.equal(int(TWIG))), place = base.add(spin(q).mul(s)).add(vec3(0, select(pebble.or(chip), s.mul(0.12), select(shell, float(0), float(0.012))), 0)).toVar();
      vNormal.assign(vec4(spin(up), select(chip, float(1), float(0)))); vPlace.assign(vec4(place.add(this.origin), clamp(q.y.mul(0.9).add(0.55), 0, 1)));
      const c = vec3(part(spot.w, 16), part(spot.w, 8), part(spot.w, 0)); vColor.assign(vec4(pow(c, vec3(2.2)).mul(0.66).mul(odd.mul(0.35).add(0.8)).mul(select(shell, rib.mul(0.3).add(0.8), select(leaf, abs(p.z).mul(0.5).add(0.68), float(1)))), select(shell, float(0.35), select(flat, float(0.6), float(0.78)))));
      vLight.assign(vec4(bits(spot.z, 12, 15), bits(spot.z, 8, 15), bits(spot.z, 4, 15), bits(spot.z, 0, 15)).div(15));
      return place;
    })();
    m.colorNode = Fn(() => {
      const wp = vPlace.xyz, look = cameraPosition.sub(wp).toVar(), facet = normalize(cross(dFdx(wp), dFdy(wp)).add(1e-9)).toVar(), soft = normalize(vNormal.xyz).toVar();
      facet.mulAssign(select(dot(facet, look).lessThan(0), float(-1), float(1)));
      const n = normalize(mix(soft, facet, vNormal.w.mul(0.85).add(0.1)));
      cell.sky.assign(vLight.x); cell.lamp.assign(vLight.yzw); cell.open.assign(vPlace.w.mul(0.6).add(0.4)); cell.relief.assign(1); cell.thin.assign(0);
      cell.normal.assign(n); cell.face.assign(n); cell.rough.assign(vColor.w); cell.metal.assign(0); cell.glow.assign(vec3(0));
      return vec4(max(vColor.rgb, vec3(0.002)), 1);
    })();
    useCell(m, nodes);
    return m;
  }

  dispose(): void { this.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}
