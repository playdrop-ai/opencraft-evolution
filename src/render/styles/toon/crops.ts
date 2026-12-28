/** Toon field crops. Each ear has paired pointed grains, a short awn and folded leaves.
 * One instanced draw per growth stage, with swaying tips and painted shade. */
import * as THREE from "three/webgpu";
import { rnd } from "../../../art/noise";
import type { N, RenderContext } from "../../types";
import { GROWTH, isRootCrop, nearCrop, cropBudget, wheatScale, type Growth, type CropCell } from "../../core/crops";
import { Fn, attribute, clamp, float, fract, max, mix, positionGeometry, rgb, sin, smoothstep, varying, vec2, vec3, vec4 } from "../../core/tsl";
import { lampPeak } from "../../core/hush";
import type { ToonKit } from "./terrain";
import { bareMaterial } from "./light";

const ROWS = 4;
type Point = [number, number, number];

/** The two halves of a leaf turn towards and away from the light. Keep all shades
 * on a single attribute, including the fine highlight on the grains. */
export function cropModel(stage: Growth, capacity: number): THREE.InstancedBufferGeometry {
  const pos: number[] = [], tints: number[] = [], indices: number[] = [];
  const young = stage === "wheat_short", ripe = stage === "wheat";
  const point = (p: Point, shade: number, gold = 0) => {
    pos.push(...p); tints.push(shade, gold);
    return pos.length / 3 - 1;
  };
  const tri = (a: Point, b: Point, c: Point, shade: number, gold = 0) => {
    indices.push(point(a, shade, gold), point(b, shade, gold), point(c, shade, gold));
  };
  function leaf(y: number, turn: number, span: number, rise: number, curl: number, width: number, value: number): void {
    const x = Math.cos(turn), z = Math.sin(turn);
    const at = (t: number, w: number): Point => [
      x * t * t * span - z * w * width, y + t * (rise + curl * (1 - t)) - Math.abs(w) * 0.014, z * t * t * span + x * w * width,
    ];
    for (const side of [-1, 1]) {
      const v = value + side * 0.11, tip = point(at(1, 0), v + 0.15);
      const a = point(at(0, 0), v - 0.08), b = point(at(0.36, side), v), c = point(at(0.36, 0), v);
      const d = point(at(0.72, side * 0.65), v + 0.07), e = point(at(0.72, 0), v + 0.09);
      indices.push(a, b, c, c, b, d, c, d, e, e, d, tip);
    }
  }
  if (isRootCrop(stage)) {
    const ready = stage === "carrot", rise = ready ? 0.46 : stage === "carrot_green" ? 0.4 : stage === "carrot_leaves" ? 0.305 : 0.20;
    const y = ready ? 0.126 : 0;
    if (ready) {
      // A flattened, faceted crown. A negative grain tint denotes the orange
      // body, so it can share a material and a draw with the green leaves.
      const p = (i: number, r: number, h: number): Point => [Math.cos(i * Math.PI / 4) * r, h, Math.sin(i * Math.PI / 4) * r];
      for (let i = 0; i < 8; i++) {
        const a = p(i, 0.119, 0), b = p(i + 1, 0.119, 0);
        const c = p(i, 0.089, 0.108), d = p(i + 1, 0.089, 0.108);
        const tone = 0.46 + Math.sin(i * Math.PI / 4) * 0.17;
        tri(a, b, c, tone, -1); tri(c, b, d, tone, -1);
        tri(c, d, [0, 0.143, 0], tone + 0.35, -1);
      }
    }
    const count = stage === "carrot_shoot" ? 3 : ready ? 7 : 5;
    for (let i = 0; i < count; i++) {
      const high = i % 3 === 0;
      leaf(y, i * 2.399, high ? 0.077 : 0.19, rise * (high ? 1 : 0.51), rise * 0.78,
        high ? 0.045 : 0.06, high ? 0.61 : 0.31 + i * 0.03);
    }
  } else if (young) {
    leaf(0, 1, 0.14, 0.22, 0.2, 0.031, 0.48);
    leaf(0, 3.6, 0.19, 0.19, 0.19, 0.029, 0.39);
    leaf(0, 5.2, 0.075, 0.37, 0.11, 0.027, 0.68);
  } else {
    // Narrow stalk and a brush of blades at three heights.
    for (const [x, z] of [[0.016, 0], [0, 0.016]]) {
      const base = point([-x, 0, -z], 0.18), other = point([x, 0, z], 0.23);
      const top = point([-x * 0.69, 0.82, -z * 0.69], 0.78), far = point([x * 0.69, 0.82, z * 0.69], 0.68);
      indices.push(base, other, top, other, far, top);
    }
    leaf(0.04, 1.1, 0.22, 0.27, 0.56, 0.054, 0.26);
    leaf(0.15, 3.9, 0.18, 0.36, 0.53, 0.045, 0.41);
    leaf(0.36, 5.8, 0.145, 0.35, 0.16, 0.032, 0.65);
    // Tapered diamond facets overlap like shingles. The upper ones catch a band of warm light.
    for (let i = 0; i < 7; i++) {
      const a = i * 2.77, x = Math.cos(a), z = Math.sin(a), height = 0.58 + i * 0.037;
      const w = (ripe ? 0.039 : 0.028) * (1 - 0.035 * i);
      const at = (u: number, h: number, v: number): Point => [(x * u - z * v) * w, height + h, (z * u + x * v) * w];
      const root = at(-0.23, -0.015, 0), tip = at(0.82, 0.127, 0), rim = at(1.24, 0.062, 0);
      const left = at(0.12, 0.051, -0.88), right = at(0.12, 0.051, 0.88);
      const value = 0.47 + i * 0.033;
      tri(root, left, rim, value - 0.22, 1); tri(root, right, rim, value - 0.12, 1);
      tri(tip, left, rim, value + 0.17, 1); tri(tip, right, rim, value + 0.04, 1);
      tri(root, left, right, value - 0.31, 1); tri(tip, left, right, value, 1);
      if (ripe) tri(at(0.69, 0.098, -0.16), at(0.78, 0.098, 0.17), at(1.27, 0.209, 0), 0.99, 1);
    }
  }
  const model = new THREE.InstancedBufferGeometry();
  model.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  model.setAttribute("shade", new THREE.Float32BufferAttribute(tints, 2));
  for (const name of ["grainRoot", "grainTilt", "grainLight"]) {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    model.setAttribute(name, a.setUsage(THREE.StreamDrawUsage));
  }
  model.setIndex(indices);
  model.instanceCount = 0;
  model.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  return model;
}

function straw(kit: ToonKit): THREE.NodeMaterial {
  const m = bareMaterial("toon-field");
  m.side = THREE.DoubleSide;
  m.shadowSide = THREE.DoubleSide;
  const { nodes, light } = kit;
  const root = attribute("grainRoot", "vec4"), tilt = attribute("grainTilt", "vec4");
  const tone = attribute("shade", "vec2"), seed = fract(tilt.w), gust = sin(
    root.x.mul(0.21).add(root.z.mul(0.13)).sub(nodes.time.mul(1.25)).add(sin(root.z.mul(0.09)).mul(1.4)),
  ).mul(0.5).add(0.5);
  const wave = gust.mul(gust).mul(gust);
  m.positionNode = Fn(() => {
    const h = positionGeometry.y.mul(root.w).toVar(), bend = h.mul(h);
    const lean = tilt.xy.mul(seed.sub(0.5).mul(0.19));
    const breeze = wave.mul(0.13).add(sin(seed.mul(31).add(nodes.time.mul(3.1))).mul(0.026));
    const flat = tilt.xy.mul(positionGeometry.x).add(vec2(tilt.y.negate(), tilt.x).mul(positionGeometry.z));
    const at = root.xz.add(flat).add(lean.add(vec2(0.84, 0.54).mul(breeze)).mul(bend));
    return vec3(at.x, root.y.add(h).sub(wave.mul(bend).mul(0.045)), at.y);
  })();
  const world = varying(m.positionNode as N, "v_grainWorld");
  const reach = varying(attribute("grainLight", "vec4"), "v_grainReach");
  const info = varying(vec4(tone, tilt.z, wave), "v_grainInfo");
  const height = varying(positionGeometry.y, "v_grainHeight");
  const hue = varying(seed, "v_grainHue");
  m.fragmentNode = Fn(() => {
    const ripe = info.z.mul(smoothstep(-0.15, 0.68, height).mul(0.72).add(0.28)), head = max(info.y, 0), orange = max(info.y.negate(), 0), value = info.x.toVar();
    const seen = kit.lean ? light.openSky(reach.x) : light.visibility(world, vec3(0, 1, 0), reach.x);
    const steps = light.steps(light.energy(vec3(0, 1, 0), seen, reach.x, float(0)));
    const lamp = light.lampPools(reach.yzw, float(0));
    const calm = smoothstep(8, 25, world.sub(nodes.cameraPos).length()).toVar();
    const sunlight = smoothstep(0.38, 0.6, info.w).mul(0.13).mul(steps.light);
    const paint = clamp(mix(value, float(0.54), calm.mul(0.26)).add(hue.sub(0.5).mul(0.18)).add(sunlight), 0, 1).toVar();
    const low = mix(rgb("#37654b"), rgb("#714320"), ripe);
    const mid = mix(rgb("#91bf39"), rgb("#dfa336"), ripe);
    const high = mix(rgb("#e3ed85"), rgb("#fff1a7"), ripe);
    const leaf = mix(mix(low, mid, smoothstep(0, 0.57, paint)), high, smoothstep(0.55, 1, paint));
    const body = mix(leaf, mix(rgb("#c63e13"), rgb("#ffac29"), paint), orange).toVar();
    const bright = mix(body, rgb("#fff9c6"), max(paint.sub(0.81), 0).mul(head).mul(2.2)).toVar();
    const sky = light.warmTint(light.skyTint(steps, reach.x), body, reach.x);
    // A soft foot shadow at the root and a bright edge at the top of a gust.
    const cover = mix(smoothstep(0, 0.73, height).mul(0.61).add(0.39), float(0.91), orange);
    const lit = bright.mul(sky.mul(light.castTint(seen, reach.x)).add(lamp.color)).mul(cover);
    return vec4(light.fog(lit, world, reach.x, lampPeak(reach.yzw)), 1);
  })();
  return m;
}

class Bed {
  readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.InstancedBufferGeometry;
  private count = 0;
  constructor(stage: Growth, capacity: number, material: THREE.NodeMaterial) {
    this.geometry = cropModel(stage, capacity);
    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.name = "toon-" + stage;
    this.mesh.frustumCulled = false;
    // Thin stems skip the shadow map for the same reason as grass and crop cards.
    this.mesh.receiveShadow = true;
  }

  reset(): void { this.count = 0; }

  add({ x, y, z, stage, age, light }: CropCell): void {
    const root = this.geometry.getAttribute("grainRoot"), tilt = this.geometry.getAttribute("grainTilt");
    const lit = this.geometry.getAttribute("grainLight");
    const rootCrop = isRootCrop(GROWTH[stage]), rows = rootCrop ? 2 : ROWS;
    const size = rootCrop ? 1 : ((stage === 1 ? 0.86 : 0.91) + rnd(x, z, y) * 0.08) * wheatScale(age);
    for (let i = 0; i < rows * rows; i++) {
      const a = x + (0.5 + i % rows + (rnd(x, z, i + 1) - 0.5) * (rootCrop ? 0.14 : 0.67)) / rows;
      const b = z + (0.5 + Math.floor(i / rows) + (rnd(x, z, i + 17) - 0.5) * (rootCrop ? 0.14 : 0.57)) / rows;
      const angle = rnd(x, z, i + 43) * Math.PI * 2, height = size * (0.8 + rnd(x, z, i + 86) * 0.2);
      const n = this.count++;
      root.setXYZW(n, a, y - 1 / 16, b, height);
      tilt.setXYZW(n, Math.cos(angle), Math.sin(angle), GROWTH[stage] === "wheat" ? 1 : Math.max(0, (age - 4) * 0.17), rnd(x, z, i + 97));
      lit.setXYZW(n, (light >> 12) / 15, ((light >> 8) & 15) / 15, ((light >> 4) & 15) / 15, (light & 15) / 15);
    }
  }

  upload(): void {
    this.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    if (!this.count) return;
    for (const name of ["grainLight", "grainTilt", "grainRoot"]) {
      const attribute = this.geometry.getAttribute(name) as THREE.InstancedBufferAttribute;
      attribute.clearUpdateRanges(); attribute.addUpdateRange(0, this.count * 4); attribute.needsUpdate = true;
    }
  }

  dispose(): void { this.mesh.removeFromParent(); this.geometry.dispose(); }
}

export class Crops {
  private readonly beds: Bed[];
  private readonly material: THREE.NodeMaterial;
  private budget?: ReturnType<typeof cropBudget>;
  private stamp = -1;
  constructor(kit: ToonKit, scene: THREE.Scene, private readonly ctx: RenderContext, private readonly range: N) {
    const { limit } = cropBudget({ mobile: ctx.caps.mobile, tier: "high" });
    this.material = straw(kit);
    this.beds = GROWTH.map(stage => new Bed(stage, limit * (isRootCrop(stage) ? 4 : ROWS * ROWS), this.material));
    for (const b of this.beds) scene.add(b.mesh);
  }
  update(): void {
    const { terrain, camera, quality } = this.ctx, budget = cropBudget(quality), { value } = this.range;
    const x = Math.round(camera.position.x), y = Math.round(camera.position.y), z = Math.round(camera.position.z);
    if (this.stamp === terrain.stamp && this.budget === budget && value.x === x && value.y === y && value.z === z) return;
    this.stamp = terrain.stamp; this.budget = budget;
    const { cells, radius2 } = nearCrop(terrain.land(), x, y, z, budget.reach, budget.limit);
    value.set(x, y, z, radius2);
    for (const b of this.beds) b.reset();
    for (const cell of cells) this.beds[cell.stage].add(cell);
    for (const b of this.beds) b.upload();
  }
  dispose(): void { for (const b of this.beds) b.dispose(); this.material.dispose(); }
}
