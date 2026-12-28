/** A shared shader and two draw calls per species, one for the sun and one for the camera. */
import * as THREE from "three/webgpu";
import { swayAt } from "../../core/decode";
import { lampPeak } from "../../core/hush";
import { Fn, attribute, float, hexLinear, mix, normalGeometry, positionGeometry, positionWorld, smoothstep, varying, vec3, vec4 } from "../../core/tsl";
import { SHADOW_LAYER, type N, type RenderContext } from "../../types";
import type { Stage } from "./materials";
import { cloudLight, fog, shade } from "./shade";

export type VoxelBox = (x: number, y: number, z: number, width: number, height: number, depth: number, color: string) => void;

/** One unit is 1/40 of a block. Stems spring from the middle of the footprint at y = 0. */
export function sprig(height: number, grow: (box: VoxelBox) => void): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry(), cube = new THREE.BoxGeometry();
  const pos: number[] = [], normal: number[] = [], tint: number[] = [], indices: number[] = [];
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, paint: string): void => {
    const origin = pos.length / 3, c = hexLinear(paint), v = cube.attributes.position, n = cube.attributes.normal;
    for (let i = 0; i < v.count; i++) {
      pos.push((x + v.getX(i) * w) / 40, (y + (v.getY(i) + 0.5) * h) / 40, (z + v.getZ(i) * d) / 40);
      normal.push(n.getX(i), n.getY(i), n.getZ(i)); tint.push(...c, height);
    }
    for (const index of cube.index!.array) indices.push(origin + index);
  };
  grow(box);
  cube.dispose();
  geometry.setIndex(indices);
  for (const [name, values] of [["position", pos], ["normal", normal], ["husk", tint]] as const) {
    geometry.setAttribute(name, new THREE.Float32BufferAttribute(values, name === "husk" ? 4 : 3));
  }
  return geometry;
}

const turn = (v: N, t: N): N => vec3(v.x.mul(t.x).sub(v.z.mul(t.y)), v.y, v.z.mul(t.x).add(v.x.mul(t.y)));

export function leafMaterials(ctx: RenderContext, { shadow, field, behind }: Stage): THREE.NodeMaterial[] {
  const n = ctx.nodes, solid = new THREE.NodeMaterial(), cast = new THREE.NodeMaterial();
  const root = attribute("root", "vec4"), seed = attribute("seed", "vec4"), light = attribute("cropLight", "vec4");
  const husk = attribute("husk", "vec4"), top = positionGeometry.y.mul(root.w);
  const rise = top.div(husk.w), wind = swayAt(root.xyz, n.time, 0.68).mul(rise.mul(rise).mul(husk.w));
  // Loaded ears bend a little further as they ripen. Their steps stay aligned down each stalk.
  const lean = top.mul(top).mul(root.w.sub(0.61)).mul(0.25);
  const pose = turn(positionGeometry.mul(vec3(seed.w, root.w, seed.w)).add(vec3(lean, 0, 0)), seed).add(root.xyz).add(wind);
  solid.name = "voxel-sprig"; cast.name = "voxel-sprig-shadow";
  solid.positionNode = cast.positionNode = pose;
  cast.colorWrite = false; cast.fragmentNode = vec4(0, 0, 0, 1);
  const face = varying(turn(normalGeometry, seed)), color = varying(husk.rgb.mul(seed.z)), height = varying(rise);
  solid.fragmentNode = Fn(() => {
    const normal = face.normalize().toVar(), sun = shadow.lit(positionWorld, normal, smoothstep(0.8, 1, light.x), ctx.caps.backend === "webgpu").mul(cloudLight(n, field, positionWorld));
    const open = smoothstep(-0.10, 0.70, height), lit = shade(n, {
      albedo: color.mul(mix(vec3(0.44, 0.56, 0.31), vec3(1), open)), normal, world: positionWorld,
      rough: float(0.85), metal: float(0), ao: vec3(open.mul(0.63).add(0.37)), sky: light.x,
      lamp: light.yzw, glow: float(0), thin: float(0.46), sun, nap: float(0.13),
    });
    return vec4(fog(n, behind, lit, positionWorld, light.x, lampPeak(light.yzw)), 1);
  })();
  return [solid, cast];
}

export class Plot {
  readonly body: THREE.InstancedBufferGeometry;
  readonly eyes: THREE.Mesh;
  readonly sun: THREE.Mesh;
  private readonly roots: THREE.InstancedBufferAttribute;
  private readonly seeds: THREE.InstancedBufferAttribute;
  private readonly lights: THREE.InstancedBufferAttribute;
  count = 0;

  constructor(model: THREE.InstancedBufferGeometry, limit: number, m: THREE.NodeMaterial[], scene: THREE.Scene, darkness: THREE.Scene) {
    const body = this.body = model;
    const perStem = () => new THREE.InstancedBufferAttribute(new Float32Array(limit * 4), 4);
    body.setAttribute("root", this.roots = perStem()); body.setAttribute("seed", this.seeds = perStem()); body.setAttribute("cropLight", this.lights = perStem());
    body.instanceCount = 0;
    this.eyes = new THREE.Mesh(body, m[0]); this.sun = new THREE.Mesh(body, m[1]);
    this.eyes.frustumCulled = this.sun.frustumCulled = false;
    this.sun.layers.set(SHADOW_LAYER);
    scene.add(this.eyes); darkness.add(this.sun);
  }

  plant(x: number, y: number, z: number, height: number, width: number, tint: number, yaw: number, light: number): void {
    const i = this.count++;
    this.roots.setXYZW(i, x, y, z, height);
    this.seeds.setXYZW(i, Math.round(Math.cos(yaw)), Math.round(Math.sin(yaw)), tint, width);
    this.lights.setXYZW(i, (light >> 12) / 15, ((light >> 8) & 15) / 15, ((light >> 4) & 15) / 15, (light & 15) / 15);
  }

  upload(): void {
    this.body.instanceCount = this.count;
    this.sun.visible = this.eyes.visible = this.count > 0;
    if (!this.count) return;
    for (const a of [this.roots, this.seeds, this.lights]) {
      a.clearUpdateRanges(); a.addUpdateRange(0, this.count * 4); a.needsUpdate = true;
    }
  }
}

