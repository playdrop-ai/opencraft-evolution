/**
 * The leaves of the trees: every open side of a leaf block carries up to five broad pointed leaves, laid over each
 * other like shingles, so a crown ends in leaf tips and never in the corners of its blocks. A leaf is flat glass in two
 * tones with a pale rib, and takes one step of light from the crown as a whole: bright on top, green round the sides,
 * dark underneath. Spruces have combed sprigs in place of leaves, longer and leaner, that hang from the crown.
 * One draw for all of them; the block under them is only the dark inside of the crown.
 */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import { PLACES } from "../../../art/layers";
import { keyLight } from "../../core/evening";
import { lampPeak } from "../../core/hush";
import { swayAt } from "../../core/decode";
import { readLeaves, spare } from "../../core/leaf-faces";
import type { N, QualityProfile } from "../../types";
import { Discard, Fn, abs, attribute, clamp, cross, dot, float, fract, frontFacing, fwidth, hash3, int, ivec2, length, max, mix, normalize, positionGeometry, select, smoothstep, step, textureLoad, uint, uniform, vec3, vec4 } from "../../core/tsl";
import { noiseTap, paint } from "./enamel";
import { bareMaterial } from "./light";
import type { ToonKit } from "./terrain";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const shared = (type: string, name: string): N => (TSL as any).varyingProperty(type, name);

/** The kinds of `readLeaves` that grow leaves here: oak, birch and spruce. */
export const LEAFY: ReadonlySet<number> = new Set([1, 2, 3]);
const SPRUCE = 3;
const OAK = PLACES.get("oak_leaves")!.layer, BIRCH = PLACES.get("birch_leaves")!.layer, NEEDLES = PLACES.get("spruce_leaves")!.layer;
const SIZE = 32;
/** Metres up to which the first, second, third ... leaf of a side are drawn. */
const REACH = { high: [84, 54, 30, 16, 10], medium: [68, 38, 20, 10], low: [44, 22, 10], phone: [34, 16, 7], phoneLow: [22, 9] } as const;
export const crownReach = (q: QualityProfile): readonly number[] => (q.mobile ? (q.tier === "low" ? REACH.phoneLow : REACH.phone) : REACH[q.tier]);

/** Half width of a leaf along its length, root to tip. */
const FULL = [[0, 0.16], [0.16, 0.7], [0.4, 1], [0.7, 0.66], [1, 0]] as const, SLIM = [[0, 0.2], [0.36, 1], [1, 0]] as const;

function leafGeometry(profile: typeof FULL | typeof SLIM): THREE.InstancedBufferGeometry {
  const at: number[] = [], index: number[] = [];
  for (const [v, w] of profile) { if (w) at.push(-w, v, 0, w, v, 0); else at.push(0, v, 0); }
  let i = 0;
  for (const last = (profile.length - 2) * 2; i < last; i += 2) index.push(i, i + 1, i + 3, i, i + 3, i + 2);
  index.push(i, i + 1, i + 2);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3)); g.setIndex(index);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  return g;
}

interface Plot { x: number; z: number; id: number; leaves: Uint32Array }

/** Leaf sides near a point, in the order in which they are drawn: near ones first. Four words each, see `material`. */
export function gather(plots: Iterable<Plot>, eye: { x: number; y: number; z: number }, reach: readonly number[], sees: (dx: number, dy: number, dz: number) => boolean): { words: number[]; ox: number; oz: number } {
  const ox = Math.floor(eye.x), oz = Math.floor(eye.z), far = reach[0], rings: number[][] = [];
  for (const p of plots) {
    if (!p.leaves.length || Math.hypot(Math.max(p.x - eye.x, 0, eye.x - p.x - SIZE), Math.max(p.z - eye.z, 0, eye.z - p.z - SIZE)) > far) continue;
    for (let i = 0; i < p.leaves.length; i += 2) {
      const w = p.leaves[i], x = p.x + (w & 31), z = p.z + ((w >>> 5) & 31), y = (w >>> 10) & 127, dx = x + 0.5 - eye.x, dy = y + 0.5 - eye.y, dz = z + 0.5 - eye.z, away = Math.hypot(dx, dy, dz);
      if (away > far || !sees(dx, dy, dz)) continue;
      // Sides that look away from the eye are behind their own crown.
      const face = (w >>> 17) & 7, turned = face < 2 ? (face ? dx : -dx) : face < 4 ? (face === 3 ? dy : -dy) : face === 5 ? dz : -dz;
      if (turned < -1.1 && away > 4) continue;
      const place = ((x - ox + 512) | ((z - oz + 512) << 10) | (y << 20)) >>> 0, ring = Math.floor(away / 3);
      for (let k = 0; k < reach.length && away < reach[k]; k++) (rings[ring] ??= []).push(place, (w >>> 17) | (k << 9), p.leaves[i + 1], 0);
    }
  }
  const words: number[] = [];
  for (const r of rings) if (r) for (const w of r) words.push(w);
  return { words, ox, oz };
}

export class CrownLeaves {
  readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.InstancedBufferGeometry;
  private readonly plots = new Map<string, Plot>();
  private spots!: THREE.InstancedBufferAttribute;
  private reach: readonly number[] = REACH.high;
  private readonly end: N;
  private readonly origin: N = uniform(new THREE.Vector3());
  private readonly last = { x: 1e9, y: 0, z: 0, yaw: 0, pitch: 0 };
  private stale = true;

  constructor(kit: ToonKit, slim: boolean) {
    this.end = kit.crownEnd;
    this.geometry = leafGeometry(slim ? SLIM : FULL);
    this.geometry.instanceCount = 0;
    this.room(2048);
    this.mesh = new THREE.Mesh(this.geometry, this.material(kit));
    this.mesh.name = "toon-crown-leaves";
    this.mesh.frustumCulled = false;
  }

  tune(q: QualityProfile): void { this.reach = crownReach(q); this.end.value = this.reach[0]; this.stale = true; }

  private room(count: number): void { this.geometry.setAttribute("leafSpot", (this.spots = new THREE.InstancedBufferAttribute(new Uint32Array(count * 4), 4))); }

  /** Reads regions that are new or were edited, nearest first and `budget` of them at the most. What is close by never waits. */
  private read(land: THREE.Object3D, x: number, z: number, budget: number): void {
    const seen = new Set<string>(), due: Array<{ key: string; far: number; mesh: THREE.Mesh }> = [];
    for (const o of land.children as THREE.Mesh[]) {
      if (o.name !== "terrain-cutout" || spare(o.geometry)) continue;
      const px = o.position.x, pz = o.position.z, far = Math.hypot(Math.max(px - x, 0, x - px - SIZE), Math.max(pz - z, 0, z - pz - SIZE)), key = `${px},${pz}`;
      if (far > this.reach[0]) continue;
      seen.add(key);
      if (this.plots.get(key)?.id !== o.geometry.id) due.push({ key, far, mesh: o });
    }
    for (const key of this.plots.keys()) if (!seen.has(key)) { this.plots.delete(key); this.stale = true; }
    due.sort((a, b) => a.far - b.far);
    for (const [i, { key, far, mesh }] of due.entries()) {
      if (i >= budget && far > 16) break;
      const all = readLeaves(mesh.geometry), own: number[] = [];
      for (let k = 0; k < all.length; k += 2) if (LEAFY.has((all[k] >>> 20) & 3)) own.push(all[k], all[k + 1]);
      this.plots.set(key, { x: mesh.position.x, z: mesh.position.z, id: mesh.geometry.id, leaves: Uint32Array.from(own) }); this.stale = true;
    }
  }

  update(land: THREE.Object3D, camera: THREE.PerspectiveCamera, look: { yaw: number; pitch: number }): void {
    const at = camera.position, l = this.last;
    this.read(land, at.x, at.z, 1);
    if (!this.stale && Math.abs(at.x - l.x) + Math.abs(at.y - l.y) + Math.abs(at.z - l.z) < 0.8 && Math.abs(look.yaw - l.yaw) < 0.08 && Math.abs(look.pitch - l.pitch) < 0.08) return;
    this.stale = false;
    Object.assign(l, { x: at.x, y: at.y, z: at.z, yaw: look.yaw, pitch: look.pitch });
    const e = camera.matrixWorld.elements, tanY = Math.tan((camera.fov * Math.PI) / 360) + 0.16, tanX = Math.tan((camera.fov * Math.PI) / 360) * camera.aspect + 0.16, sx = 1.7 * Math.hypot(1, tanX), sy = 1.7 * Math.hypot(1, tanY);
    const { words, ox, oz } = gather(this.plots.values(), at, this.reach, (dx, dy, dz) => {
      const ahead = -(dx * e[8] + dy * e[9] + dz * e[10]);
      return ahead > -2 && Math.abs(dx * e[0] + dz * e[2]) - ahead * tanX < sx && Math.abs(dx * e[4] + dy * e[5] + dz * e[6]) - ahead * tanY < sy;
    });
    if (words.length > this.spots.array.length) this.room(Math.ceil((words.length / 4) * 1.4));
    (this.spots.array as Uint32Array).set(words);
    this.spots.clearUpdateRanges(); this.spots.addUpdateRange(0, words.length); this.spots.needsUpdate = true;
    this.geometry.instanceCount = words.length / 4; this.mesh.visible = words.length > 0;
    (this.origin.value as THREE.Vector3).set(ox, 0, oz); this.mesh.position.set(ox, 0, oz); this.mesh.updateMatrixWorld();
  }

  private material(kit: ToonKit): THREE.NodeMaterial {
    const { nodes, light } = kit, m = bareMaterial("toon-crown-leaves");
    m.side = THREE.DoubleSide;
    const vHeart = shared("vec4", "vCrownHeart"), vOut = shared("vec4", "vCrownOut"), vLight = shared("vec4", "vCrownLight"), vLeaf = shared("vec3", "vCrownLeaf"), vWorld = shared("vec3", "vCrownWorld");
    const bits = (w: N, from: number, mask: number): N => (from ? w.shiftRight(uint(from)) : w).bitAnd(uint(mask));

    m.positionNode = Fn(() => {
      const spot = attribute("leafSpot", "uvec4"), u = positionGeometry.x, v = positionGeometry.y;
      const base = vec3(float(bits(spot.x, 0, 1023)).sub(512), float(bits(spot.x, 20, 255)), float(bits(spot.x, 10, 1023)).sub(512)).toVar(), here = this.origin.add(base).toVar();
      const face = int(bits(spot.y, 0, 7)).toVar(), layer = float(bits(spot.y, 9, 3)).toVar(), edge = (bit: number): N => float(bits(spot.y, 5 + bit, 1));
      const axis = face.shiftRight(int(1)).toVar(), sign = float(1).sub(float(face.bitAnd(int(1))).mul(2));
      const n = vec3(float(axis.equal(int(0))), float(axis.equal(int(1))), float(axis.equal(int(2)))).mul(sign).toVar();
      const T = select(axis.equal(int(0)), vec3(0, 0, 1), vec3(1, 0, 0)).toVar(), B = select(axis.equal(int(1)), vec3(0, 0, 1), vec3(0, 1, 0)).toVar();
      const out = normalize(vec3(float(bits(spot.z, 16, 31)), float(bits(spot.z, 21, 31)), float(bits(spot.z, 26, 31))).div(15.5).sub(1).add(1e-3)).toVar();
      const key = here.add(vec3(float(face).mul(37).add(layer.mul(411)), 0, 0)).add(0.5).toVar(), dice = (x: number, y: number, z: number): N => hash3(key.add(vec3(x, y, z)));
      const r = vec3(dice(0, 0, 0), dice(0, 300, 7), dice(5, 600, 0)).toVar(), s = vec3(dice(13, 900, 0), dice(0, 1200, 29), dice(3, 1500, 3)).toVar();

      // On a side leaves hang down and out like shingles, on top they lie outward, below they lie flat: whoever walks under a low crown sees the forest, not leaf tips. All lean to an open edge.
      const upright = n.y.abs().lessThan(0.5).toVar(), stray = T.mul(r.x.sub(0.5)).add(B.mul(r.y.sub(0.5))).mul(2).toVar(), open = T.mul(edge(1).sub(edge(0))).add(B.mul(edge(3).sub(edge(2)))).toVar();
      const outward = vec3(out.x, 0, out.z), fir = float(bits(spot.y, 3, 3).equal(uint(SPRUCE))).toVar();
      const aim = normalize(select(upright, n.mul(fir.mul(0.4).add(0.5)).add(vec3(0, -0.72, 0)).add(T.mul(r.x.sub(0.5)).mul(fir.mul(-0.6).add(1.5))).add(T.mul(edge(1).sub(edge(0))).mul(0.45)),
        select(n.y.greaterThan(0), outward.mul(0.6).add(stray.mul(0.8)).add(open.mul(0.7)).add(vec3(0, mix(float(0.15), float(0.85), s.z).mul(fir.mul(-0.75).add(1)), 0)), outward.mul(0.5).add(stray.mul(0.8)).add(open.mul(0.6)).add(vec3(0, -0.03, 0))))).toVar();

      const away = nodes.cameraPos.sub(here.add(0.5)).length().toVar(), grown = smoothstep(this.end, this.end.mul(0.8), away.add(r.z.mul(4))).toVar();
      // Far off one leaf stands for the two that are left out there.
      const more = smoothstep(16, 60, away).mul(0.55).add(1).toVar();
      // Right before the eye they are short, or one leaf would hide half the picture.
      const close = smoothstep(1, 4, away).mul(0.55).add(0.45).toVar();
      const long = mix(float(0.62), float(0.86), s.x).mul(close).mul(fir.mul(0.22).add(1)).mul(more).mul(grown).toVar(), half = long.mul(mix(float(0.27), float(0.34), s.y)).mul(fir.mul(-0.3).add(1)).toVar();
      // Each leaf of a side has its own third of it.
      const place = vec3(mix(float(0.12), float(0.88), fract(layer.mul(0.618).add(r.z.mul(0.42)).add(0.14))), mix(float(0.2), float(0.95), fract(layer.mul(0.382).add(s.z.mul(0.4)).add(0.35))), 0).toVar();
      // The first one goes to an open edge and hides it.
      const rim = select(layer.lessThan(0.5), float(0.34), float(0.1));
      const root = here.add(0.5).add(n.mul(0.5)).add(T.mul(place.x.sub(0.5)).add(B.mul(place.y.sub(0.5)))).add(open.mul(rim)).sub(aim.mul(long.mul(0.45))).add(n.mul(layer.mul(0.03).add(0.05))).add(out.mul(s.z.sub(0.3).mul(0.14))).toVar();
      const across = normalize(cross(aim, mix(n, out, 0.35).add(vec3(0.013, 0.007, 0.011)))).toVar(), card = normalize(cross(across, aim)).toVar();
      const heart = root.add(aim.mul(long.mul(0.5))).toVar();
      const spotAt = root.add(aim.mul(v.mul(long))).add(across.mul(u.mul(half))).add(vec3(0, -0.2, 0).mul(v.mul(v).mul(long))).add(swayAt(heart, nodes.time).mul(v.mul(0.6).add(1))).toVar();

      const slow = noiseTap(kit.marks, heart.xz.add(heart.y.mul(0.7)), 19, 0);
      vHeart.assign(vec4(heart.add(out.mul(0.3)), away));
      vOut.assign(vec4(normalize(mix(n, out, 0.55)), s.x.mul(0.5).add(slow.x.mul(0.5))));
      vLight.assign(vec4(bits(spot.z, 12, 15), bits(spot.z, 8, 15), bits(spot.z, 4, 15), bits(spot.z, 0, 15)).div(15));
      vLeaf.assign(vec3(u, v, bits(spot.y, 3, 3)));
      vWorld.assign(spotAt);
      return spotAt.sub(this.origin);
    })();

    m.fragmentNode = Fn(() => {
      // Needles: the rim of a sprig is combed into teeth that point to its tip. Too fine to see far off, where it stays whole.
      const fine = fwidth(vLeaf.x).max(1e-4).toVar(), comb = fract(vLeaf.y.mul(13).sub(abs(vLeaf.x).mul(1.3))).toVar(), needled = step(2.5, vLeaf.z).mul(step(fine, 0.2)).toVar();
      Discard(needled.greaterThan(0.5).and(abs(vLeaf.x).greaterThan(comb.mul(1.5).add(0.12))));
      const word = textureLoad(kit.palette, ivec2(select(vLeaf.z.greaterThan(1.5), select(vLeaf.z.greaterThan(2.5), int(NEEDLES), int(BIRCH)), int(OAK)), int(0))).toVar();
      const unpack = (x: N): N => { const b = (s: number) => float(x.shiftRight(uint(s)).bitAnd(uint(255))).div(255), c = vec3(b(16), b(8), b(0)); return c.mul(c.mul(c.mul(0.305306011).add(0.682171111)).add(0.012522878)); };
      const pour = { light: unpack(word.x).toVar(), mid: unpack(word.y).toVar(), deep: unpack(word.z).toVar() }, normal = normalize(vOut.xyz).toVar(), sky4 = vLight.x;
      const seen = kit.lean ? light.openSky(sky4) : light.visibility(vHeart.xyz, normal, sky4);
      const steps = light.steps(light.energy(normal, seen, sky4, float(0)), 0.06);
      const lamp = light.lampPools(vLight.yzw, float(0)), sky = light.warmTint(light.skyTint(steps, sky4), pour.mid, sky4).toVar();
      const fw = fine, near = smoothstep(0.55, 0.12, fw).toVar();
      // Two flat halves, one tone per leaf, and the shade of the leaf that lies over its root.
      const side = smoothstep(fw.negate(), fw, vLeaf.x).sub(0.5).mul(0.5).mul(near), own = vOut.w.sub(0.5).mul(0.9), tuck = smoothstep(0.42, 0.1, vLeaf.y).mul(0.45);
      const below = smoothstep(0.35, 0.7, normal.y.negate()).toVar(), cap = max(normal.y, 0).mul(0.45).sub(max(normal.y.negate(), 0).mul(0.6)).add(below.mul(own.mul(0.7).add(0.62))), tone = own.add(cap).sub(side).sub(tuck).sub(steps.mid.oneMinus().mul(-0.3)).toVar();
      const color = paint(pour, steps.level.add(tone)).mul(sky).add(paint(pour, lamp.level.add(tone)).mul(lamp.color)).toVar();
      color.assign(light.gild(color, steps.light));
      // Light comes through some of the leaves one sees from below. They glow yellow green, each as a whole.
      color.assign(mix(color, pour.light.mul(light.tint.light).mul(mix(vec3(0.74, 0.78, 0.4), vec3(0.98, 1, 0.6), side.add(0.25).mul(2))), below.mul(smoothstep(0.56, 0.57, vOut.w)).mul(keyLight(nodes)).mul(nodes.daylight).mul(smoothstep(0.3, 0.7, sky4))));
      const rib = smoothstep(fw, fw.negate(), abs(vLeaf.x).sub(0.055)).mul(smoothstep(0.32, 0.1, fw)).mul(smoothstep(0.98, 0.8, vLeaf.y));
      color.assign(mix(color, color.mul(1.12).add(pour.light.mul(sky.add(lamp.color)).mul(0.34)), rib));
      color.mulAssign(select(frontFacing, float(1), float(0.8)));
      return vec4(light.fog(color, vWorld, sky4, lampPeak(vLight.yzw)), 1);
    })();
    return m;
  }

  get triangles(): number { return this.mesh.visible ? Math.round(((this.geometry.index?.count ?? 0) / 3) * this.geometry.instanceCount) : 0; }
  dispose(): void { this.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}
