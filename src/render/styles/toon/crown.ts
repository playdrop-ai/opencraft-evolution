/**
 * The crown of a Waylamp: petals of cut glass set in brass that stand round its lens. The shared mesh gives the lamp as
 * boxes; these few triangles are what makes it a landmark. Dark and cool while the lamp sleeps, alight from within once
 * somebody has woken it. One draw call for every Waylamp in reach.
 */
import * as THREE from "three/webgpu";
import type { FrameNodes, N } from "../../types";
import { Fn, abs, attribute, clamp, dot, float, fwidth, max, mix, normalize, positionGeometry, rgb, sin, smoothstep, varying, vec3, vec4 } from "../../core/tsl";
import { DEAD_GLASS, LAMP_LIGHT } from "../../../art/bible";
import { brassPaint, onBrass } from "./enamel";
import { bareMaterial, type ToonLight } from "./light";
import type { Crown } from "./scan";

const cut = (light: string, mid: string, deep: string) => ({ light: rgb(light), mid: rgb(mid), deep: rgb(deep) });
/** Glass without a flame, and glass with one. Both take the colours that all styles share. */
const COLD = cut(DEAD_GLASS[3], DEAD_GLASS[2], DEAD_GLASS[0]), LIT = cut("#FFF3CE", LAMP_LIGHT, "#F0903C");

type V3 = [number, number, number];
/** One petal: angle, then radius and height of its foot, its widest place and its tip, and half its width there. */
interface Petal { turn: number; foot: [number, number]; belly: [number, number]; tip: [number, number]; wide: number }
const PETALS: Petal[] = Array.from({ length: 8 }, (_, i) => i % 2
  // Between the prongs, tall and closing toward the top. In front of the prongs, short and open.
  ? { turn: (i * Math.PI) / 4 - Math.PI / 4, foot: [0.33, 0.63], belly: [0.45, 0.94], tip: [0.33, 1.42], wide: 0.13 }
  : { turn: (i * Math.PI) / 4 + Math.PI / 4, foot: [0.42, 0.63], belly: [0.56, 0.84], tip: [0.66, 1.12], wide: 0.1 });

/** Every petal is a kite folded along its middle: four facets. `rim` is 0 on its outline and 1 in the fold. */
function petals(): THREE.InstancedBufferGeometry {
  const pos: number[] = [], normal: number[] = [], rim: number[] = [];
  for (const p of PETALS) {
    const c = Math.cos(p.turn), s = Math.sin(p.turn), at = (r: number, y: number, side: number): V3 => [c * r - s * side, y, s * r + c * side];
    const foot = at(p.foot[0], p.foot[1], 0), tip = at(p.tip[0], p.tip[1], 0), fold = at(p.belly[0] + 0.055, p.belly[1], 0), left = at(p.belly[0], p.belly[1], -p.wide), right = at(p.belly[0], p.belly[1], p.wide);
    for (const tri of [[foot, right, fold], [fold, right, tip], [foot, fold, left], [left, fold, tip]] as V3[][]) {
      const [a, b, d] = tri.map((v) => new THREE.Vector3(...v)), n = b.sub(a).cross(d.sub(a)).normalize();
      if (n.x * c + n.z * s < 0) n.negate();
      for (const v of tri) { pos.push(...v); normal.push(n.x, n.y, n.z); rim.push(v === fold ? 1 : 0); }
    }
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("crownNormal", new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute("crownRim", new THREE.Float32BufferAttribute(rim, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  return g;
}

const CAPACITY = 16;

export class Crowns {
  readonly mesh: THREE.Mesh;
  private readonly geometry = petals();
  private version = -1;
  private readonly from = new THREE.Vector2(1e9, 0);

  constructor(nodes: FrameNodes, light: ToonLight) {
    const g = this.geometry;
    g.setAttribute("crownAt", new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4));
    g.instanceCount = 0;
    const m = bareMaterial("toon-crown");
    m.transparent = true; m.depthWrite = false; m.side = THREE.DoubleSide;
    const at = attribute("crownAt", "vec4"), place = positionGeometry.add(at.xyz);
    m.positionNode = place;
    const world = varying(place, "v_crownWorld"), facet = varying(attribute("crownNormal", "vec3"), "v_crownNormal"), rim = varying(attribute("crownRim", "float"), "v_crownRim");
    const lit = varying(at.w, "v_crownLit"), high = varying(positionGeometry.y, "v_crownHigh");
    m.fragmentNode = Fn(() => {
      const toCam = normalize(nodes.cameraPos.sub(world)).toVar(), n = normalize(facet), w = fwidth(rim).max(1e-4).toVar();
      const sky = light.skyTint(light.steps(light.energy(vec3(0, 1, 0), float(1), float(1), float(0))), float(1)).toVar();
      // Cut glass: a facet is light, middle or deep as a whole, by how it stands to the eye and the sun.
      const flash = abs(dot(n, normalize(toCam.add(light.aim)))).add(dot(n, light.aim).mul(0.25)).toVar();
      const level = smoothstep(0.52, 0.55, flash).add(smoothstep(0.86, 0.89, flash)).toVar();
      const steps = (p: { light: N; mid: N; deep: N }) => mix(mix(p.deep, p.mid, clamp(level, 0, 1)), p.light, clamp(level.sub(1), 0, 1));
      const cold = steps(COLD).mul(sky);
      // Alight: the flame stands in the lens below, so the feet are pale and the tips burn deep.
      const up = smoothstep(0.62, 1.42, high), breath = sin(nodes.time.mul(1.7).add(up.mul(-3))).mul(0.06).add(1);
      const warm = mix(mix(LIT.light, LIT.mid, smoothstep(0, 0.45, up)), LIT.deep, smoothstep(0.45, 1.05, up)).mul(level.mul(0.16).add(0.86)).mul(breath);
      const glass = mix(cold, warm, lit).toVar();
      const edge = smoothstep(w.mul(0.7), w.mul(-0.7), rim.sub(0.2)).mul(smoothstep(0.75, 0.25, w)).toVar();
      const brass = mix(mix(brassPaint.mid, brassPaint.light, level.mul(0.5)).mul(onBrass(sky)), rgb("#FFE9B4"), lit.mul(0.85));
      const color = mix(glass, brass, edge), alpha = max(mix(float(0.66), float(0.8), max(lit, level.mul(0.5))), edge);
      return vec4(light.fog(color, world, float(1), lit), alpha);
    })();
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.name = "toon-crowns";
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  /** Far ones first, because they are see-through. The order holds until the player has walked some way. */
  sync(crowns: readonly Crown[], version: number, x: number, z: number): void {
    if (version === this.version && (crowns.length < 2 || Math.hypot(x - this.from.x, z - this.from.y) < 6)) return;
    this.version = version; this.from.set(x, z);
    const d = (c: Crown) => (c.x - x) ** 2 + (c.z - z) ** 2, at = this.geometry.getAttribute("crownAt") as THREE.InstancedBufferAttribute;
    const list = [...crowns].sort((a, b) => d(b) - d(a)).slice(-CAPACITY);
    list.forEach((c, i) => at.setXYZW(i, c.x, c.y, c.z, c.lit ? 1 : 0));
    at.needsUpdate = true;
    this.geometry.instanceCount = list.length;
  }

  dispose(): void { this.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}
