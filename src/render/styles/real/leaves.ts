/**
 * Leaf sprays around the crowns, in one draw. Every open face of a leaf block grows one to three small curved cards that
 * reach out past the block, so a crown has a ragged, airy outline instead of the straight sides of its blocks. Light is
 * read with the normal of the whole crown, which makes it one soft volume.
 *  Oak and birch: broad leaves, lifted     Spruce: flat dark boughs
 */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import type { FrameView } from "../../../contract";
import { BLOCK } from "../../../content/blocks";
import type { FrameNodes, QualityProfile } from "../../types";
import type { SurfaceAtlas } from "./atlas";
import { cell } from "./cell";
import type { Growth } from "./growth";
import { ROWS, type LookTables } from "./looks";
import { throughCrown } from "./through";
import type { Sky } from "./sky";
import { RECIPE_NAMES } from "./recipes";
import { useCell } from "./surface";
import {
  Discard, Fn, attribute, cameraPosition, clamp, cross, dot, float, frontFacing, hash33, int, ivec3, length, max, mix, normalize, positionGeometry, positionWorld, select, sin, smoothstep, texture, uint, uniform, vec2, vec3, vec4, type N,
} from "./tsl";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const shared = (type: string, name: string): N => (TSL as any).varyingProperty(type, name);

/** The kind whose leaves hang down in strands. No tree of this land does; a later one may. */
const TRAILS = 0;
/** Metres up to which the first, second and third spray of a face are drawn. */
const REACH = { high: [92, 40, 17], medium: [72, 28, 11], low: [44, 14], phone: [32, 7], phoneLow: [18] };
const reachFor = (q: QualityProfile): readonly number[] => (q.mobile ? (q.tier === "low" ? REACH.phoneLow : REACH.phone) : REACH[q.tier]);
/** Metres from which a spray is one flat card: its cup and droop are too small to see there. */
const flatFrom = (q: QualityProfile): number => (q.mobile ? 9 : 24);
export const leafReach = (q: QualityProfile): number => reachFor(q)[0];

export interface LeafDeps { nodes: FrameNodes; looks: LookTables; noise: THREE.Texture; atlas: SurfaceAtlas; sky: Sky; growth: Growth }

export class Leaves {
  /** Cupped sprays close by, flat cards farther out. */
  readonly meshes: THREE.Mesh[];
  private readonly geometry = [new THREE.InstancedBufferGeometry(), new THREE.InstancedBufferGeometry()];
  private readonly spots: THREE.InstancedBufferAttribute[];
  private flat = 24;
  private reach: readonly number[];
  private readonly end = uniform(92);
  private readonly origin = uniform(new THREE.Vector3());
  private readonly last = { x: 1e9, y: 0, z: 0, yaw: 0, pitch: 0, version: -1 };

  constructor(private readonly d: LeafDeps, q: QualityProfile) {
    this.reach = reachFor(q);
    // Three columns by three rows, enough to cup and to droop.
    const points: number[] = [], index: number[] = [];
    for (let v = 0; v <= 2; v++) for (let u = -1; u <= 1; u++) points.push(u, v / 2, 0);
    for (let v = 0; v < 2; v++) for (let u = 0; u < 2; u++) { const a = v * 3 + u; index.push(a, a + 1, a + 3, a + 3, a + 1, a + 4); }
    this.geometry[0].setAttribute("position", new THREE.Float32BufferAttribute(points, 3)); this.geometry[0].setIndex(index);
    this.geometry[1].setAttribute("position", new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3)); this.geometry[1].setIndex([0, 1, 2, 2, 1, 3]);
    this.spots = [this.room(0, 4096), this.room(1, 4096)];
    const material = this.material();
    this.meshes = this.geometry.map((g, i) => { g.instanceCount = 0; const m = new THREE.Mesh(g, material); m.name = i ? "real-leaves-far" : "real-leaves"; m.frustumCulled = false; return m; });
    this.tune(q);
  }

  tune(q: QualityProfile): void { this.reach = reachFor(q); this.flat = flatFrom(q); this.end.value = this.reach[0]; this.last.version = -1; }

  private room(which: number, count: number): THREE.InstancedBufferAttribute {
    const a = new THREE.InstancedBufferAttribute(new Uint32Array(count * 4), 4);
    this.geometry[which].setAttribute("spot", a); return a;
  }

  update(frame: FrameView, camera: THREE.PerspectiveCamera): void {
    const c = frame.camera, l = this.last, far = this.reach[0], { growth } = this.d;
    if (l.version === growth.version && Math.abs(c.x - l.x) + Math.abs(c.z - l.z) + Math.abs(c.y - l.y) < 0.8 && Math.abs(c.yaw - l.yaw) < 0.06 && Math.abs(c.pitch - l.pitch) < 0.06) return;
    Object.assign(l, { x: c.x, y: c.y, z: c.z, yaw: c.yaw, pitch: c.pitch, version: growth.version });
    const e = camera.matrixWorld.elements, fx = -e[8], fy = -e[9], fz = -e[10], rx = e[0], rz = e[2], ux = e[4], uy = e[5], uz = e[6];
    const tanY = Math.tan((camera.fov * Math.PI) / 360), tanX = tanY * camera.aspect, sx = Math.hypot(1, tanX + 0.14), sy = Math.hypot(1, tanY + 0.14);
    const ox = Math.floor(c.x), oz = Math.floor(c.z), rings: number[][] = [];
    for (const p of growth.plots.values()) {
      if (!p.leaves.length || Math.hypot(Math.max(p.x - c.x, 0, c.x - p.x - 32), Math.max(p.z - c.z, 0, c.z - p.z - 32)) > far) continue;
      for (let i = 0; i < p.leaves.length; i += 2) {
        const w = p.leaves[i], x = p.x + (w & 31), z = p.z + ((w >>> 5) & 31), y = (w >>> 10) & 127, dx = x + 0.5 - c.x, dy = y + 0.5 - c.y, dz = z + 0.5 - c.z, away = Math.hypot(dx, dy, dz);
        if (away > far) continue;
        const ahead = dx * fx + dy * fy + dz * fz;
        if (ahead < -2 || Math.abs(dx * rx + dz * rz) - ahead * (tanX + 0.14) > 1.7 * sx || Math.abs(dx * ux + dy * uy + dz * uz) - ahead * (tanY + 0.14) > 1.7 * sy) continue;
        // Far away, faces that look away from the eye are hidden behind their own crown.
        const face = (w >>> 17) & 7, turned = face < 2 ? (face ? dx : -dx) : face < 4 ? (face === 3 ? dy : -dy) : face === 5 ? dz : -dz;
        if (away > 14 && turned < -1.2) continue;
        const place = ((x - ox + 512) | ((z - oz + 512) << 10) | (y << 20)) >>> 0, ring = Math.min(31, Math.floor(away / 3));
        for (let k = 0; k < this.reach.length && away < this.reach[k]; k++) (rings[ring] ??= []).push(place, (w >>> 17) | (k << 9), p.leaves[i + 1], 0);
      }
    }
    const turn = Math.round(this.flat / 3);
    for (const [which, part] of [rings.slice(0, turn), rings.slice(turn)].entries()) {
      let n = 0; for (const r of part) if (r) n += r.length;
      if (n > this.spots[which].array.length) this.spots[which] = this.room(which, Math.ceil((n / 4) * 1.4));
      const spots = this.spots[which]; let at = 0;
      for (const r of part) if (r) { (spots.array as Uint32Array).set(r, at); at += r.length; }
      spots.clearUpdateRanges(); spots.addUpdateRange(0, n); spots.needsUpdate = true;
      this.geometry[which].instanceCount = n / 4; this.meshes[which].visible = n > 0;
    }
    (this.origin.value as THREE.Vector3).set(ox, 0, oz); for (const m of this.meshes) { m.position.set(ox, 0, oz); m.updateMatrixWorld(); }
  }

  private material(): THREE.MeshStandardNodeMaterial {
    const { nodes, looks, noise, atlas, sky } = this.d, m = new THREE.MeshStandardNodeMaterial(); m.name = "real-leaves"; m.side = THREE.DoubleSide; m.fog = false;
    const vNormal = shared("vec3", "vLeafNormal"), vCard = shared("vec3", "vLeafCard"), vLight = shared("vec4", "vLeafLight"), vUv = shared("vec4", "vLeafUv"), vTone = shared("vec4", "vLeafTone"), vKind = shared("vec2", "vLeafKind");
    const bits = (w: N, from: number, mask: number): N => (from ? w.shiftRight(uint(from)) : w).bitAnd(uint(mask));

    m.positionNode = Fn(() => {
      const spot = attribute("spot", "uvec4"), u = positionGeometry.x, v = positionGeometry.y;
      const base = vec3(float(bits(spot.x, 0, 1023)).sub(512), float(bits(spot.x, 20, 255)), float(bits(spot.x, 10, 1023)).sub(512)).toVar(), here = this.origin.add(base).toVar();
      const face = int(bits(spot.y, 0, 7)).toVar(), kind = int(bits(spot.y, 3, 3)).toVar(), layer = float(bits(spot.y, 9, 7)).toVar(), willow = kind.equal(int(TRAILS)).toVar(), spire = kind.equal(int(3)).toVar();
      const edge = (bit: number): N => float(bits(spot.y, 5 + bit, 1));
      const axis = face.shiftRight(int(1)).toVar(), sign = float(1).sub(float(face.bitAnd(int(1))).mul(2));
      const n = vec3(float(axis.equal(int(0))), float(axis.equal(int(1))), float(axis.equal(int(2)))).mul(sign).toVar();
      const T = select(axis.equal(int(0)), vec3(0, 0, 1), vec3(1, 0, 0)).toVar(), Bt = select(axis.equal(int(1)), vec3(0, 0, 1), vec3(0, 1, 0)).toVar();
      const out = normalize(vec3(float(bits(spot.z, 16, 31)), float(bits(spot.z, 21, 31)), float(bits(spot.z, 26, 31))).div(15.5).sub(1).add(1e-3)).toVar();
      const key = vec3(here.x.add(20000), here.z.add(20000), here.y.mul(64).add(float(face).mul(8)).add(layer)).add(0.5).toVar(), r = hash33(ivec3(key)).toVar(), s = hash33(ivec3(key.add(vec3(131, 57, 9001)))).toVar();

      // Which way the spray points inside the face: anywhere, but toward an open edge when there is one.
      const side = T.mul(edge(1).sub(edge(0))).add(Bt.mul(edge(3).sub(edge(2)))).toVar(), stray = T.mul(r.x.sub(0.5)).add(Bt.mul(r.y.sub(0.5))).mul(2).toVar(), upright = n.y.abs().lessThan(0.5).toVar();
      const broad = normalize(n.mul(0.62).add(stray.mul(0.8)).add(side.mul(0.55)).add(vec3(0, 0.18, 0)));
      const hang = normalize(select(upright, n.mul(0.3).add(vec3(0, -1, 0)).add(stray.mul(0.16)), n.mul(0.4).add(stray.mul(0.7)).add(side.mul(0.7)).add(vec3(0, -0.25, 0))));
      const bough = normalize(select(upright, n.mul(0.95).add(vec3(0, -0.42, 0)).add(cross(n, vec3(0, 1, 0)).mul(r.x.sub(0.5)).mul(1.5)), n.mul(0.25).add(stray).add(side.mul(0.6))));
      const aim = select(willow, hang, select(spire, bough, broad)).toVar();
      const lumps: N = texture(noise, here.xz.mul(0.137).add(here.y.mul(0.21))).level(1).toVar(), span = length(cameraPosition.sub(here)).toVar(), far = smoothstep(24, 80, span).toVar();
      const long = select(willow, s.x.mul(0.5).add(1.0), select(spire, s.x.mul(0.3).add(0.85), s.x.mul(0.3).add(0.85))).toVar(), wide = select(willow, s.y.mul(0.2).add(0.62), select(spire, s.y.mul(0.2).add(0.72), s.y.mul(0.3).add(0.85))).toVar();
      // Far off one spray stands for three: larger, and no longer in line with its neighbours.
      long.mulAssign(far.mul(s.x.mul(0.5).add(0.12)).add(1)); wide.mulAssign(far.mul(s.y.mul(0.5).add(0.12)).add(1));
      const root = here.add(0.5).add(n.mul(0.5)).add(T.mul(s.z.sub(0.5)).add(Bt.mul(r.z.sub(0.5))).mul(0.62)).sub(aim.mul(long.mul(select(willow, float(0.3), float(0.42))))).sub(n.mul(0.03)).toVar();
      // Crowns swell and hollow out in lumps a few blocks wide, so that none ends in a flat slab.
      root.addAssign(out.mul(lumps.r.sub(0.4).mul(1.7).add(s.z.sub(0.5).mul(0.3))).mul(select(willow, float(0.25), select(spire, float(0.3), float(0.75)))));
      // The card lies as flat to the crown as its direction allows.
      const across = normalize(cross(aim, mix(n, out, 0.4).add(vec3(0.013, 0.007, 0.011)))).toVar(), card = normalize(cross(across, aim)).toVar();
      const eye = cameraPosition.sub(root).toVar(), dist = length(eye).toVar(), grown = smoothstep(this.end, this.end.mul(0.8), dist.add(r.z.mul(this.end).mul(0.1)));

      const gust = sin(root.x.mul(0.19).add(root.z.mul(0.13)).sub(nodes.time.mul(0.9))).mul(0.5).add(0.6), beat = sin(nodes.time.mul(r.x.mul(1.5).add(1.8)).add(r.y.mul(6.3)));
      const cup = u.mul(u).mul(-0.12).add(v.mul(v).mul(select(willow, float(0.02), float(-0.16)))), move = vec3(sin(nodes.time.mul(2.3).add(root.x.mul(1.7)).add(root.y)), beat.mul(0.6), sin(nodes.time.mul(1.9).add(root.z.mul(1.9)))).mul(gust).mul(v).mul(select(willow, float(0.1), float(0.045)));
      const place = root.add(aim.mul(v.mul(long))).add(across.mul(u.mul(wide).mul(0.5).mul(grown))).add(card.mul(cup)).add(move).toVar();

      vNormal.assign(normalize(mix(out, card.mul(select(dot(card, n).lessThan(0), float(-1), float(1))).add(across.mul(u).mul(0.5)), 0.35)));
      vCard.assign(card);
      vLight.assign(vec4(bits(spot.z, 12, 15), bits(spot.z, 8, 15), bits(spot.z, 4, 15), bits(spot.z, 0, 15)).div(15));
      vUv.assign(vec4(u.mul(select(r.y.greaterThan(0.5), float(-0.5), float(0.5))).add(0.5), v, u, v));
      const slow: N = texture(noise, root.xz.mul(0.031).add(root.y.mul(0.017))).level(0).toVar();
      vTone.assign(vec4(slow.r.sub(0.5).mul(0.5).add(s.y.sub(0.5).mul(0.3)).add(v.sub(0.5).mul(0.16)), slow.a, s.z, dist));
      vKind.assign(vec2(float(kind), r.x));
      return place.sub(this.origin);
    })();

    m.colorNode = Fn(() => {
      const kind = int(vKind.x.add(0.5)).toVar(), willow = kind.equal(int(TRAILS)), spire = kind.equal(int(3)), layer = select(willow, int(RECIPE_NAMES.indexOf("strand")), select(spire, int(RECIPE_NAMES.indexOf("bough")), int(RECIPE_NAMES.indexOf("spray"))));
      const d: N = texture(atlas.detail, vUv.xy).depth(layer).toVar(), e: N = texture(atlas.relief, vUv.xy).depth(layer).toVar();
      const y = vUv.w; Discard(mix(e.w, d.w, 0.5).lessThan(0.42));
      const row = select(kind.equal(int(2)), int(BLOCK.birch_leaves * 3), select(spire, int(BLOCK.spruce_leaves * 3), int(BLOCK.oak_leaves * 3)));
      const tone = d.y.mul(0.8).add(vTone.x).add(0.06).toVar();
      const color = texture(looks.ramp, vec2(clamp(tone, 0, 1).mul(30 / 32).add(1 / 32), float(row).add(0.5).div(ROWS))).level(0).rgb.toVar();
      color.mulAssign(select(spire, mix(vec3(0.78, 1.02, 1.0), vec3(0.86, 0.98, 1.14), vTone.y), select(willow, mix(vec3(1.1, 1.0, 0.86), vec3(0.94, 0.99, 1.06), vTone.y), mix(vec3(0.98, 1.1, 0.9), vec3(1.06, 0.96, 0.96), vTone.y))));
      // Rime lies on the boughs of the cold heights, thickest on what looks up.
      const rime = smoothstep(0.1, 0.85, vNormal.y.mul(0.75).add(d.x.mul(0.35)).add(vTone.z.mul(0.35)).sub(0.12)).mul(select(spire, float(0.2), float(0))).mul(smoothstep(0.3, 0.8, vLight.x));
      color.assign(mix(color, vec3(0.56, 0.7, 0.84), rime));
      // Boughs far off close up into one dark cone with a blue shimmer. Pale ones would sink into the sky behind them.
      const far = smoothstep(18, 60, length(positionWorld.sub(cameraPosition))).toVar();
      color.mulAssign(select(spire, mix(vec3(1), vec3(0.42, 0.5, 0.6), far), vec3(1)));
      const facing = select(frontFacing, float(1), float(-1)), slope = e.xy.mul(2).sub(1).mul(0.7), n = normalize(vNormal.add(vCard.mul(facing).mul(0.18)).add(vec3(slope.x, 0, slope.y).mul(0.6)));
      cell.sky.assign(vLight.x); cell.lamp.assign(vLight.yzw); cell.open.assign(e.z.mul(y.mul(0.3).add(0.75))); cell.relief.assign(d.x.mul(0.35).add(0.65)); cell.thin.assign(select(spire, float(0.25), float(0.6)));
      cell.normal.assign(n); cell.face.assign(vNormal); cell.rough.assign(select(spire, float(0.62), float(0.5))); cell.metal.assign(0); cell.glow.assign(throughCrown(sky, color, vLight.x, select(spire, vec3(0.28, 0.34, 0.42), vec3(1.0, 1.08, 0.55))).mul(d.x.mul(0.7).add(0.45)).mul(e.z));
      return vec4(max(color, vec3(0.002)), 1);
    })();
    useCell(m, nodes);
    return m;
  }

  dispose(): void { for (const g of this.geometry) g.dispose(); (this.meshes[0].material as THREE.Material).dispose(); }
}
