/**
 * Real blades on every turf block near the camera, in one draw. The picture card gets one instance for each patch of a
 * turf cell; close cells carry several patches on top of each other, far ones a single thin patch. Every blade shrinks
 * away on its own at the end of its patch's reach, and the ground below takes over its colour, so no ring shows.
 */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import type { FrameView } from "../../../contract";
import { BLOCK } from "../../../content/blocks";
import type { FrameNodes, QualityProfile } from "../../types";
import { cell } from "./cell";
import { rimEnd, rimShare } from "./rim-reach";
import { grassReach, meadow } from "./grass-reach";
import type { Growth } from "./growth";
import { ROWS, type LookTables } from "./looks";
import { useCell } from "./surface";
import {
  Fn, If, attribute, cameraPosition, clamp, cos, cross, dot, float, floor, fract, hash33, int, ivec3, length, max, min, mix, normalize, positionGeometry,
  select, sin, smoothstep, sqrt, step, texture, uint, uniform, uniformArray, vec2, vec3, vec4, type N,
} from "./tsl";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const shared = (type: string, name: string): N => (TSL as any).varyingProperty(type, name);

/** Blades in one patch. */
const BLADES = 35;
/** Metres up to which each further patch of a cell is drawn. */
const REACH = { high: [34, 19, 11, 7, 4.5], medium: [27, 14, 8, 5], low: [18, 9, 5], phone: [12, 6, 3.3], phoneLow: [8, 4] };
const reachFor = (q: QualityProfile): readonly number[] => (q.mobile ? (q.tier === "low" ? REACH.phoneLow : REACH.phone) : REACH[q.tier]);
/** Metres from which a blade is one triangle: farther out nobody sees its bend. */
export const PLAIN = 12;
/** Snow lies smooth: only here and there does a tuft of stiff blades stand through it, and only close by. */
const FROST = 3;
export const tuftInSnow = (x: number, z: number): boolean => ((Math.imul(x, 73856093) ^ Math.imul(z, 19349663)) >>> 4) % 6 === 0;
/** Footsteps that press the blades down: the player and the nearest creatures. */
const FEET = 6;

export interface GrassDeps { nodes: FrameNodes; looks: LookTables; noise: THREE.Texture; growth: Growth }

export class Grass {
  /** Bent blades close by, plain ones farther out. */
  readonly meshes: THREE.Mesh[];
  private readonly geometry = [new THREE.InstancedBufferGeometry(), new THREE.InstancedBufferGeometry()];
  private readonly patches: THREE.InstancedBufferAttribute[];
  private reach: readonly number[];
  private readonly ends = uniformArray([0, 0, 0, 0, 0, 0].map(() => 0));
  private readonly origin = uniform(new THREE.Vector3());
  private readonly feet = Array.from({ length: FEET }, () => new THREE.Vector4(0, -999, 0, 0));
  private readonly pressed = uniformArray(this.feet);
  private readonly last = { x: 1e9, y: 0, z: 0, yaw: 0, pitch: 0, version: -1 };

  constructor(private readonly d: GrassDeps, q: QualityProfile) {
    this.reach = reachFor(q);
    // Near blades take two steps, far ones a single one: side -1..1, share of the height, number of the blade.
    const near: number[] = [], bent: number[] = [], far: number[] = [];
    for (let b = 0; b < BLADES; b++) {
      const at = b * 5; near.push(-1, 0, b, 1, 0, b, -1, 0.5, b, 1, 0.5, b, 0, 1, b); bent.push(at, at + 1, at + 2, at + 2, at + 1, at + 3, at + 2, at + 3, at + 4);
      far.push(-1, 0, b, 1, 0, b, 0, 1, b);
    }
    this.geometry[0].setAttribute("position", new THREE.Float32BufferAttribute(near, 3)); this.geometry[0].setIndex(bent);
    this.geometry[1].setAttribute("position", new THREE.Float32BufferAttribute(far, 3)); this.geometry[1].setIndex(far.map((_, i) => i).slice(0, BLADES * 3));
    this.patches = [this.room(0, 4096), this.room(1, 4096)];
    const material = this.material();
    this.meshes = this.geometry.map((g, i) => { g.instanceCount = 0; const m = new THREE.Mesh(g, material); m.name = i ? "real-grass-far" : "real-grass"; m.frustumCulled = false; m.renderOrder = -1; return m; });
    this.tune(q);
  }

  tune(q: QualityProfile): void {
    this.reach = reachFor(q); this.last.version = -1;
    (this.ends as N).array = Array.from({ length: 6 }, (_, i) => this.reach[i] ?? 0);
    grassReach.value.set(this.reach[0] * 0.3, this.reach[0] * 0.95);
  }

  private room(which: number, count: number): THREE.InstancedBufferAttribute {
    const a = new THREE.InstancedBufferAttribute(new Uint32Array(count * 4), 4);
    this.geometry[which].setAttribute("spot", a); return a;
  }

  /** Lists the patches in view, near ones first. Only when the camera moved, turned or the ground changed. */
  update(frame: FrameView, camera: THREE.PerspectiveCamera): void {
    const c = frame.camera, l = this.last, far = this.reach[0], { growth } = this.d;
    this.step(frame);
    if (l.version === growth.version && Math.abs(c.x - l.x) + Math.abs(c.z - l.z) < 0.4 && Math.abs(c.y - l.y) < 0.8 && Math.abs(c.yaw - l.yaw) < 0.05 && Math.abs(c.pitch - l.pitch) < 0.05) return;
    Object.assign(l, { x: c.x, y: c.y, z: c.z, yaw: c.yaw, pitch: c.pitch, version: growth.version });
    const e = camera.matrixWorld.elements, fx = -e[8], fy = -e[9], fz = -e[10], rx = e[0], rz = e[2], ux = e[4], uy = e[5], uz = e[6];
    // A little wider than the picture, so that small moves need no new list.
    const tanY = Math.tan((camera.fov * Math.PI) / 360), tanX = tanY * camera.aspect, sx = Math.hypot(1, tanX + 0.12), sy = Math.hypot(1, tanY + 0.12);
    const ox = Math.floor(c.x), oz = Math.floor(c.z), rings: number[][] = [];
    for (const p of growth.plots.values()) {
      if (!p.turf.length || Math.hypot(Math.max(p.x - c.x, 0, c.x - p.x - 32), Math.max(p.z - c.z, 0, c.z - p.z - 32)) > far) continue;
      for (let i = 0; i < p.turf.length; i += 4) {
        const w = p.turf[i], x = p.x + (w & 31), z = p.z + ((w >>> 5) & 31), y = (w >>> 10) & 255, dx = x + 0.5 - c.x, dy = y - c.y, dz = z + 0.5 - c.z, flat = Math.hypot(dx, dz);
        if (flat > far + 0.7) continue;
        const ahead = dx * fx + dy * fy + dz * fz;
        if (ahead < -1 || Math.abs(dx * rx + dz * rz) - ahead * (tanX + 0.12) > 0.95 * sx || Math.abs(dx * ux + dy * uy + dz * uz) - ahead * (tanY + 0.12) > 0.95 * sy) continue;
        // Kind 3 is the turf of the snow.
        const snow = ((w >>> 18) & 3) === FROST; if (snow && (flat > far * 0.5 || !tuftInSnow(x, z))) continue;
        const place = ((x - ox + 512) | ((z - oz + 512) << 10) | (y << 20)) >>> 0, ring = Math.min(23, Math.floor(flat / 1.5));
        for (let k = 0; k < (snow ? 1 : this.reach.length) && flat - 0.75 < this.reach[k]; k++) (rings[ring] ??= []).push(place, p.turf[i + 1], p.turf[i + 2], (p.turf[i + 3] | ((w >>> 18) << 8) | (k << 18)) >>> 0);
      }
    }
    const turn = Math.round(PLAIN / 1.5);
    for (const [which, part] of [rings.slice(0, turn), rings.slice(turn)].entries()) {
      let n = 0; for (const r of part) if (r) n += r.length;
      if (n > this.patches[which].array.length) this.patches[which] = this.room(which, Math.ceil((n / 4) * 1.4));
      const patches = this.patches[which]; let at = 0;
      for (const r of part) if (r) { (patches.array as Uint32Array).set(r, at); at += r.length; }
      patches.clearUpdateRanges(); patches.addUpdateRange(0, n); patches.needsUpdate = true;
      this.geometry[which].instanceCount = n / 4; this.meshes[which].visible = n > 0;
    }
    (this.origin.value as THREE.Vector3).set(ox, 0, oz); for (const m of this.meshes) { m.position.set(ox, 0, oz); m.updateMatrixWorld(); }
  }

  private step(frame: FrameView): void {
    const c = frame.camera, near = [...frame.actors].sort((a, b) => Math.hypot(a.x - c.x, a.z - c.z) - Math.hypot(b.x - c.x, b.z - c.z));
    for (let i = 0; i < FEET; i++) { const a = near[i]; if (a) this.feet[i].set(a.x, a.y, a.z, a.kind === "horse" || a.kind === "spider" ? 0.95 : 0.62); else this.feet[i].set(0, -999, 0, 0); }
  }

  private material(): THREE.MeshStandardNodeMaterial {
    const { nodes, looks, noise } = this.d, m = new THREE.MeshStandardNodeMaterial(); m.name = "real-grass"; m.side = THREE.DoubleSide; m.fog = false;
    const vColor = shared("vec3", "vGrassColor"), vNormal = shared("vec3", "vGrassNormal"), vLight = shared("vec4", "vGrassLight"), vShade = shared("vec4", "vGrassShade");
    const bits = (w: N, from: number, mask: number): N => (from ? w.shiftRight(uint(from)) : w).bitAnd(uint(mask));
    const paint = (row: N, tone: N): N => texture(looks.ramp, vec2(clamp(tone, 0, 1).mul(30 / 32).add(1 / 32), float(row).add(0.5).div(ROWS))).level(0).rgb;
    const light4 = (w: N, from: number): N => vec4(bits(w, from + 12, 15), bits(w, from + 8, 15), bits(w, from + 4, 15), bits(w, from, 15)).div(15);

    m.positionNode = Fn(() => {
      const patch = attribute("spot", "uvec4"), side = positionGeometry.x, t = positionGeometry.y, blade = positionGeometry.z;
      const base = vec3(float(bits(patch.x, 0, 1023)).sub(512), float(bits(patch.x, 20, 255)), float(bits(patch.x, 10, 1023)).sub(512)).toVar();
      const kind = int(bits(patch.w, 8, 3)).toVar(), layer = float(bits(patch.w, 18, 7)).toVar(), straw = kind.equal(int(2)).toVar(), frost = kind.equal(int(3)).toVar();
      const edge = (bit: number): N => float(bits(patch.w, 10 + bit, 1)), other = (bit: number): N => float(bits(patch.w, 14 + bit, 1));
      const here = this.origin.add(base).toVar(), key = vec3(here.x.add(20000), here.z.add(20000), here.y.mul(640).add(layer.mul(BLADES)).add(blade)).add(0.5).toVar();
      const r = hash33(ivec3(key)).toVar(), s = hash33(ivec3(key.add(vec3(71, 113, 7919)))).toVar();

      // Blades stand in tufts: each is drawn toward the middle of its tuft and leans away from it.
      const root = here.xz.add(r.xy).toVar(), q = root.mul(1.7).toVar(), tuftId = floor(q).toVar(), tuft = hash33(ivec3(vec3(tuftId.add(20000), 31).add(0.5))).toVar();
      const heart = tuftId.add(tuft.xy.mul(0.7).add(0.15)).div(1.7), away = root.sub(heart).toVar(); root.subAssign(away.mul(s.x.mul(0.55)));
      // Not over a path or into the air beside a ledge.
      const lo = here.xz.add(vec2(max(edge(0), other(0)), max(edge(2), other(2))).mul(0.02).sub(vec2(other(0), other(2)).mul(0.07))).sub(vec2(1).sub(vec2(max(edge(0), other(0)), max(edge(2), other(2)))));
      const hi = here.xz.add(1).sub(vec2(max(edge(1), other(1)), max(edge(3), other(3))).mul(0.02).sub(vec2(other(1), other(3)).mul(0.07))).add(vec2(1).sub(vec2(max(edge(1), other(1)), max(edge(3), other(3)))));
      root.assign(clamp(root, lo, hi));
      // The turf rounds off toward an open edge, and the growth goes down with it.
      const inner = root.sub(here.xz).toVar(), low4 = vec4(inner.x, inner.x.oneMinus(), inner.y, inner.y.oneMinus()).toVar(), open4 = vec4(edge(0), edge(1), edge(2), edge(3)).toVar();
      const gone = open4.mul(clamp(float(0.097).div(low4.add(0.22)).sub(0.22), 0, 0.22)).toVar(), sink = min(gone.x.add(gone.y).add(gone.z).add(gone.w), 0.3).mul(rimShare(length(cameraPosition.sub(here)), rimEnd)).toVar();
      const ground = vec3(root.x, here.y.sub(sink), root.y).toVar();
      // Tufts at a ledge lean over it, some far, most not at all. A few pale roots hang out of the cut below.
      const brink = open4.mul(smoothstep(0.24, 0.0, low4)).toVar(), over = vec2(brink.y.sub(brink.x), brink.w.sub(brink.z)).mul(smoothstep(0.35, 0.8, tuft.y)).toVar();
      const side4 = select(edge(0).greaterThan(0.5), vec2(-1, 0), select(edge(1).greaterThan(0.5), vec2(1, 0), select(edge(2).greaterThan(0.5), vec2(0, -1), vec2(0, 1)))).toVar();
      const thread = blade.greaterThan(35.5).and(layer.lessThan(1.5)).and(open4.x.add(open4.y).add(open4.z).add(open4.w).greaterThan(0.5)).and(tuft.z.greaterThan(0.3)).toVar();
      If(thread, () => { ground.assign(vec3(here.x.add(0.5).add(side4.x.mul(0.512)).add(side4.y.abs().mul(r.x.sub(0.5))), here.y.sub(r.y.mul(0.34)).sub(0.17), here.z.add(0.5).add(side4.y.mul(0.512)).add(side4.x.abs().mul(r.x.sub(0.5))))); });

      // The same slow noises as the ground material, so blades and ground change colour together.
      const broad: N = texture(noise, root.mul(0.021).add(ground.yz.mul(0.0037))).level(0).toVar(), patchy: N = texture(noise, root.mul(0.11).add(0.37)).level(0).toVar();
      const lush = smoothstep(0.32, 0.72, patchy.r.mul(0.55).add(broad.r.mul(0.45))).toVar();
      const tall = select(straw, lush.mul(0.2).add(0.17), select(frost, lush.mul(0.08).add(0.06), lush.mul(0.23).add(0.11))).mul(tuft.z.mul(0.85).add(0.55)).mul(r.z.mul(0.7).add(0.62)).toVar();
      // One blade in twenty is a stalk gone to seed, taller and paler than the rest.
      const seed = step(0.95, fract(s.x.mul(17.3).add(r.y))).mul(select(frost, float(0), float(1))).mul(step(layer, 1.5)).toVar(); tall.mulAssign(seed.mul(0.55).add(1)); tall.assign(min(tall, 0.42));

      const eye = cameraPosition.sub(ground).toVar(), dist = length(eye.xz).toVar(), end = this.ends.element(int(layer)).toVar();
      const grown = smoothstep(end, end.mul(0.62), dist.add(s.y.mul(end).mul(0.26))).toVar(); tall.mulAssign(grown.mul(0.7).add(0.3).mul(smoothstep(0, 0.06, grown)));

      // Wind rolls over the meadow in long gusts; every blade adds a small flutter of its own.
      const blow = vec2(0.83, 0.56), gust: N = texture(noise, root.mul(0.017).sub(blow.mul(nodes.time.mul(0.021)))).level(0).r.toVar(), push = smoothstep(0.35, 0.85, gust).mul(0.55).add(0.08).toVar();
      const flutter = sin(nodes.time.mul(s.z.mul(1.6).add(2.6)).add(r.x.mul(6.28)).add(root.x)).mul(push.mul(0.22).add(0.05));
      const spin = r.y.mul(57.3).fract().mul(6.2832).add(tuft.x.mul(3)).toVar(), own = vec2(cos(spin), sin(spin)).toVar();
      const lean = own.mul(s.x.mul(0.38).add(0.1)).add(away.mul(1.5)).add(blow.mul(push.add(flutter))).toVar();
      // Feet press the blades down and aside.
      const press = float(0).toVar();
      If(dist.lessThan(14), () => { for (let i = 0; i < FEET; i++) { const f = this.pressed.element(i), gap = root.sub(f.xz).toVar(), d = length(gap).toVar(), k = smoothstep(f.w, f.w.mul(0.35), d).mul(smoothstep(0.7, 0.2, ground.y.sub(f.y).abs())).mul(smoothstep(0, 0.01, f.w)); press.assign(max(press, k)); lean.addAssign(gap.div(max(d, 0.05)).mul(k).mul(1.3)); } });
      lean.addAssign(over.mul(s.x.mul(0.8).add(0.5)));
      const bend = clamp(length(lean), 0, 1.25).toVar(), aim = lean.div(max(length(lean), 1e-3)).toVar(); tall.mulAssign(press.mul(0.45).oneMinus());

      const reach = tall.mul(bend), rise = tall.mul(bend.mul(bend).mul(0.32).oneMinus().max(0.35));
      const arc = t.mul(sqrt(t)), spine = vec3(aim.x.mul(reach).mul(arc), rise.mul(t.mul(2).sub(t.mul(t)).mul(0.35).add(t.mul(0.65))), aim.y.mul(reach).mul(arc)).toVar();
      const along = normalize(vec3(aim.x.mul(reach).mul(t.mul(2)), rise.mul(float(1.35).sub(t.mul(0.7))), aim.y.mul(reach).mul(t.mul(2)))).toVar();
      // Never seen edge on: a blade turns part of the way toward the eye.
      const look = normalize(eye).toVar(), flat = vec3(own.y.negate(), 0, own.x), toEye = normalize(cross(vec3(0, 1, 0), look).add(1e-4)), across = normalize(mix(flat.mul(select(dot(flat, toEye).lessThan(0), float(-1), float(1))), toEye, 0.55)).toVar();
      const slim = select(straw, float(0.0042), select(frost, float(0.0062), float(0.0066))).mul(s.z.mul(0.7).add(0.65)).toVar(), wide = max(slim.mul(dist.mul(0.05).add(1)), dist.mul(0.00072)).mul(smoothstep(0, 0.3, grown)).toVar();
      // Over the brink the tips hang below the root.
      spine.y.subAssign(length(over).mul(t.mul(t)).mul(tall).mul(s.x.mul(0.9).add(0.35)));
      If(thread, () => { const hang = r.z.mul(r.z).mul(0.24).add(0.05); spine.assign(vec3(sin(t.mul(3).add(r.x.mul(9))).mul(0.02).add(t.mul(s.x.sub(0.5)).mul(0.12)), t.mul(hang).negate(), sin(t.mul(2.6).add(r.y.mul(9))).mul(0.02).add(t.mul(s.y.sub(0.5)).mul(0.12)))); wide.assign(max(float(0.0032), dist.mul(0.0006)).mul(grown)); });
      const taper = select(t.lessThan(0.25), float(0.75), select(t.lessThan(0.75), float(1), float(0.04)));
      const place = ground.add(spine).add(across.mul(side).mul(wide).mul(taper)).toVar();

      const n = normalize(cross(across, along).add(look.mul(0.02))).toVar(); n.mulAssign(select(dot(n, look).lessThan(0), float(-1), float(1)));
      vNormal.assign(normalize(mix(n.add(across.mul(side).mul(0.7)), vec3(0, 1, 0), clamp(dist.mul(0.015).add(0.74), 0, 0.92))));

      const row = select(frost, int(BLOCK.snowy_grass * 3 + 1), int(BLOCK.grass_block * 3 + 1));
      const vary = broad.r.sub(0.5).mul(0.5).add(patchy.r.sub(0.5).mul(0.22)).add(tuft.y.sub(0.5).mul(0.26)).add(r.z.sub(0.5).mul(0.2)).toVar();
      const tone = mix(select(frost, float(0.52), float(0.12)), select(frost, float(0.94), float(0.8)), t).add(vary.mul(t.mul(0.7).add(0.3))).toVar(), color = paint(row, tone).toVar();
      // A few blades have gone dry, and a few carry the accent of their turf.
      const dry = smoothstep(0.8, 0.95, s.y).mul(t.mul(0.75).add(0.1)).toVar();
      color.assign(select(straw, mix(color, vec3(0.42, 0.13, 0.045), dry.mul(0.55)), select(frost, mix(color, vec3(0.74, 0.8, 0.9), t.mul(t).mul(0.7)), mix(color.mul(mix(vec3(1), vec3(1.3, 1.04, 0.9), t.mul(tuft.z).mul(0.8))), vec3(0.34, 0.33, 0.13), dry.mul(0.5)))));
      color.assign(mix(color, select(straw, vec3(0.62, 0.42, 0.2), vec3(0.42, 0.42, 0.24)), seed.mul(smoothstep(0.35, 1, t)).mul(0.8)));
      // Some of the moss runs to olive, in the same places as the ground beneath.
      color.mulAssign(select(straw.or(frost), vec3(1), meadow(noise, root)));
      color.mulAssign(mix(vec3(1.09, 1.0, 0.9), vec3(0.93, 1.0, 1.08), broad.a).mul(broad.g.mul(0.24).add(0.88)));
      vColor.assign(select(thread, mix(vec3(0.36, 0.25, 0.17), vec3(0.5, 0.39, 0.27), t), color));

      const f = clamp(root.sub(here.xz), 0, 1).toVar(), level = (a: N, b: N, c: N, d: N): N => mix(mix(a, b, f.x), mix(d, c, f.x), f.y), corner = (i: number): N => float(bits(patch.w, i * 2, 3)).div(3);
      vLight.assign(level(light4(patch.y, 0), light4(patch.y, 16), light4(patch.z, 0), light4(patch.z, 16)));
      // Light thins out toward the roots, more so where the growth is thick.
      const deep = t.oneMinus().mul(lush.mul(0.35).add(0.45)).mul(select(frost, float(0.45), float(1))).toVar();
      // Under the open sky it reaches further down, the sun most of all, or a meadow of blades would lie darker than bare turf.
      vShade.assign(vec4(deep.mul(mix(float(1), float(0.75), vLight.x)).oneMinus().mul(mix(float(0.45), float(1), level(corner(0), corner(1), corner(2), corner(3)))), deep.mul(mix(float(0.85), float(0.35), vLight.x)).oneMinus(), side, t));
      return place.sub(this.origin);
    })();

    m.colorNode = Fn(() => {
      const rib = min(vShade.z.abs(), 1).mul(0.22).add(0.86);
      cell.sky.assign(vLight.x); cell.lamp.assign(vLight.yzw); cell.open.assign(vShade.x); cell.relief.assign(vShade.y); cell.thin.assign(vShade.w.mul(0.55).add(0.4));
      cell.normal.assign(normalize(vNormal)); cell.face.assign(vec3(0, 1, 0)); cell.rough.assign(0.72); cell.metal.assign(0); cell.glow.assign(vec3(0));
      return vec4(max(vColor.mul(rib), vec3(0.002)), 1);
    })();
    useCell(m, nodes);
    return m;
  }

  get blades(): number { return (this.geometry[0].instanceCount + this.geometry[1].instanceCount) * BLADES; }
  dispose(): void { for (const g of this.geometry) g.dispose(); (this.meshes[0].material as THREE.Material).dispose(); }
}
