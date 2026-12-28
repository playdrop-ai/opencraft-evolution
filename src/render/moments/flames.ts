/** One draw per look for all visible hearths. Real simulates its own plumes in styles/real/ground/fires.ts. */
import * as THREE from "three/webgpu";
import { DRAWINGS } from "../../art/tiles";
import { SIDE } from "../../art/tiles/tile";
import { BLOCK } from "../../content/blocks";
import type { Lamp } from "../core/camps";
import {
  Discard, Fn, abs, attribute, cameraPosition, clamp, float, floor, fract, max, mix, normalGeometry, normalize,
  positionGeometry, rgb, sin, smoothstep, step, texture, uniform, varying, vec2, vec3, vec4,
} from "../core/tsl";
import type { N } from "../types";
import type { StyleId } from "../../contract";

const { frames: FRAMES, pace: PACE, draw } = DRAWINGS.flames;

/** All pictures of the drawing, one above the other. */
export function flameStrip(): Uint8Array {
  const out = new Uint8Array(SIDE * SIDE * FRAMES * 4);
  for (let f = 0; f < FRAMES; f++) {
    const t = draw(f);
    // The last row of a drawing comes first in a texture.
    for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
      const i = y * SIDE + x, o = (f * SIDE * SIDE + (SIDE - 1 - y) * SIDE + x) * 4;
      out[o] = t.rgb[i * 3]; out[o + 1] = t.rgb[i * 3 + 1]; out[o + 2] = t.rgb[i * 3 + 2]; out[o + 3] = t.alpha[i];
    }
  }
  return out;
}

type Look = Exclude<StyleId, "real">;
type Camp = { x: number; y: number; z: number; alive: number };
type Hearth = { x: number; y: number; z: number; size: number };
const EXTRA = 32;

/** Lamps store the exact flame centre (also on walls). Only open flames join the camps.
 * Separate quotas prevent a wall of torches from putting out the landmarks on the horizon. */
export function hearths(camps: readonly Camp[], lamps: readonly Lamp[], x: number, y: number, z: number): Hearth[] {
  const live = camps.filter((f) => f.alive > 0.01).map((f) => ({ x: f.x + 0.5, y: f.y + 2 / 16, z: f.z + 0.5, size: f.alive }));
  const distance = (l: Lamp): number => (l.x - x) ** 2 + (l.y - y) ** 2 + (l.z - z) ** 2;
  const near = lamps.filter((l) => (l.id === BLOCK.brazier || l.id === BLOCK.torch) && distance(l) < 48 * 48);
  near.sort((a, b) => distance(a) - distance(b));
  for (const l of near.slice(0, EXTRA)) {
    const torch = l.id === BLOCK.torch;
    live.push({ x: l.x, y: l.y - (torch ? 0.01 : 0.15), z: l.z, size: torch ? 0.37 : 0.72 });
  }
  return live;
}

function cards(crossed: boolean): THREE.InstancedBufferGeometry {
  const body = new THREE.InstancedBufferGeometry(), at: number[] = [], uv: number[] = [], index: number[] = [];
  for (const s of crossed ? [1, -1] : [0]) {
    const n = at.length / 3;
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { const a = (u * 2 - 1) * (crossed ? 0.4 : 0.55); at.push(a, v, a * s); uv.push(u, v); }
    index.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  body.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
  body.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  body.setIndex(index);
  return body;
}

/** A low pyramid of cubes with shorter flames toward the edges. Collapsed cubes make no fragments. */
function coals(): THREE.InstancedBufferGeometry {
  const body = new THREE.InstancedBufferGeometry(), cube = new THREE.BoxGeometry();
  const points: number[] = [], p: number[] = [], n: number[] = [], index: number[] = [];
  const v = cube.attributes.position, normal = cube.attributes.normal;
  for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) {
    const r = Math.hypot(x, z);
    if (r > 3.22) continue;
    const h = Math.round(11.5 - 2.41 * r + Math.sin(3 * z + 1.8 * x) * 1.55);
    for (let y = 0; y <= h; y++) {
      const origin = p.length / 3;
      for (let i = 0; i < v.count; i++) {
        p.push(v.getX(i), v.getY(i), v.getZ(i)); n.push(normal.getX(i), normal.getY(i), normal.getZ(i));
        points.push(x, y, z, h);
      }
      for (const k of cube.index!.array) index.push(origin + k);
    }
  }
  cube.dispose();
  for (const [key, a] of [["position", p], ["normal", n], ["column", points]] as const)
    body.setAttribute(key, new THREE.Float32BufferAttribute(a, key === "column" ? 4 : 3));
  body.setIndex(index);
  return body;
}

function voxel(m: THREE.NodeMaterial, foot: N, time: N): void {
  const cell = attribute("column", "vec4"), beat = floor(time.mul(14)).div(14);
  const phase = foot.x.mul(2.7).add(foot.z.mul(0.85)).add(cell.x.mul(1.47)).add(cell.z.mul(2.94));
  const wave = sin(beat.mul(8.27).add(phase)).mul(0.19).add(sin(beat.mul(12.8).add(phase.mul(3))).mul(0.14));
  const height = cell.w.mul(wave.add(0.69)).max(1.05), up = cell.y.div(height);
  const live = step(cell.y, height), ember = step(cell.w, cell.y).mul(step(0.11, wave));
  const sway = floor(sin(beat.mul(5.4).sub(cell.y.mul(0.47)).add(foot.x)).mul(cell.y).mul(0.19).add(0.5));
  const jump = fract(phase.add(beat.mul(0.92))).mul(3.6).add(0.4);
  const center = vec3(cell.x.add(sway), cell.y.add(0.5).add(ember.mul(jump)), cell.z);
  const size = live.mul(0.96).add(ember.mul(0.45));
  m.positionNode = positionGeometry.mul(size).add(center).mul(foot.w.mul(0.085)).add(foot.xyz);
  const hot = varying(up.mul(0.92).add(cell.xz.length().mul(0.11)).add(ember)), normal = varying(normalGeometry);
  m.fragmentNode = Fn(() => {
    const base = mix(vec3(3.12, 1.72, 0.24), vec3(2.24, 0.45, 0.007), smoothstep(0.3, 0.76, hot));
    const flame = mix(base, vec3(1.16, 0.029, 0.002), smoothstep(0.71, 1.05, hot));
    return vec4(flame.mul(normal.y.mul(0.17).add(normal.x.mul(0.125)).add(1)), 1);
  })();
}

/** Painted fire. Three tapering strokes, with the opaque centre, tip and flecks on the same beat. */
function toon(m: THREE.NodeMaterial, foot: N, time: N): void {
  const p = positionGeometry, to = normalize(cameraPosition.sub(foot.xyz)), side = normalize(vec3(to.z.add(1e-5), 0, to.x.negate()));
  const axis = normalize(vec3(0, 1, 0).sub(to.mul(max(0, to.y).mul(0.92))));
  m.positionNode = foot.xyz.add(side.mul(p.x).add(axis.mul(p.y)).mul(foot.w));
  m.side = THREE.DoubleSide;
  const coord = varying(p.xy), beat = varying(foot.x.mul(1.1).add(foot.z.mul(1.7))).add(time.mul(5.2));
  m.fragmentNode = Fn(() => {
    const y = coord.y, x = coord.x.add(sin(beat.sub(y.mul(6))).mul(y).mul(0.075));
    const stroke = (u: number, h: number, w: number): N => {
      const t = y.div(sin(beat.add(12 * u)).mul(0.082).add(h));
      const side = abs(x.sub(u).add(sin(beat.add(t.mul(4)).add(7 * u)).mul(t).mul(0.044)));
      return float(1).sub(t).mul(w).mul(smoothstep(-0.1, 0.14, y)).sub(side);
    };
    const band = max(stroke(-0.174, 0.56, 0.19), max(stroke(0, 0.84, 0.26), stroke(0.19, 0.42, 0.185))).toVar();
    const age = fract(beat.mul(0.19)), flight = vec2(x.sub(sin(beat).mul(0.112)).add(0.18), y.sub(age.mul(0.44)).sub(0.52).mul(0.58));
    const mote = age.oneMinus().mul(0.047).sub(flight.length());
    Discard(max(band, mote).lessThan(0));
    const rim = mix(rgb("#f04220"), rgb("#ff9d22"), smoothstep(0.017, 0.023, band));
    const inner = max(band.sub(y.mul(0.084)), stroke(0.05, 0.38, 0.18));
    return vec4(mix(rim, rgb("#fff0a6"), smoothstep(0.052, 0.064, inner)), 1);
  })();
}

export class Hearths {
  private readonly views = new Map<Look, THREE.Mesh<THREE.InstancedBufferGeometry, THREE.NodeMaterial>>();
  private readonly foot: THREE.InstancedBufferAttribute;
  private readonly clock: N = uniform(0);
  private picture?: THREE.DataTexture;
  private count = 0;

  constructor(camps: number) { this.foot = new THREE.InstancedBufferAttribute(new Float32Array((camps + EXTRA) * 4), 4); }

  mesh(style: Look): THREE.Mesh {
    const found = this.views.get(style); if (found) return found;
    const body = style === "voxel" ? coals() : cards(style === "pixel"), foot = attribute("foot", "vec4");
    body.setAttribute("foot", this.foot); body.instanceCount = this.count;
    const m = new THREE.NodeMaterial(); m.name = style + "-fire";
    if (style === "voxel") voxel(m, foot, this.clock);
    else if (style === "toon") toon(m, foot, this.clock);
    else {
      const p = this.picture = new THREE.DataTexture(flameStrip(), SIDE, SIDE * FRAMES);
      p.colorSpace = THREE.SRGBColorSpace; p.magFilter = p.minFilter = THREE.NearestFilter; p.needsUpdate = true;
      const at01 = varying(attribute("uv", "vec2")), beat = varying(fract(foot.x.mul(0.37).add(foot.z.mul(0.61))));
      m.side = THREE.DoubleSide;
      const width = smoothstep(0.41, 0.76, foot.w).mul(0.45).add(0.55);
      m.positionNode = positionGeometry.mul(vec3(width, 1, width)).mul(foot.w).add(foot.xyz);
      m.fragmentNode = Fn(() => {
        const frame = floor(fract(this.clock.mul(PACE / FRAMES).add(beat)).mul(FRAMES));
        const at = vec2(at01.x, clamp(at01.y, 0.001, 0.999).add(frame).div(FRAMES));
        const paint = texture(p, at).toVar(); Discard(paint.a.lessThan(0.5)); return vec4(paint.rgb, 1);
      })();
    }
    const mesh = new THREE.Mesh(body, m);
    mesh.name = "flames"; mesh.userData.instances = true; mesh.frustumCulled = false; mesh.visible = this.count > 0;
    this.views.set(style, mesh);
    return mesh;
  }

  lay(fires: readonly Hearth[]): void {
    this.count = Math.min(this.foot.count, fires.length);
    for (let i = 0; i < this.count; i++) {
      const f = fires[i]; this.foot.setXYZW(i, f.x, f.y, f.z, f.size);
    }
    this.foot.needsUpdate = true;
    for (const mesh of this.views.values()) { mesh.geometry.instanceCount = this.count; mesh.visible = this.count > 0; }
  }
  tick(time: number): void { this.clock.value = time; }
  dispose(): void {
    for (const m of this.views.values()) { m.geometry.dispose(); m.material.dispose(); m.removeFromParent(); }
    this.views.clear(); this.picture?.dispose();
  }
}
