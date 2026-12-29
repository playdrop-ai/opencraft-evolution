/**
 * Marks that lie flat on something: rings on water, footprints on sand and snow. One draw for all of them, one shader
 * per style. Pixel and Voxel cut a mark out of the same sixteenths of a block their surfaces are made of and let it
 * crumble away; Toon inlays a clean line; Real presses footprints into the ground, and of a ring it draws next to nothing:
 * there the water itself leans (`rings.ts`), and the mark only leaves a little froth along it.
 */
import * as THREE from "three/webgpu";
import type { FrameView, StyleId } from "../../contract";
import type { N, RenderContext, SceneLayer, StyleRenderer } from "../types";
import { Discard, Fn, abs, attribute, cos, exp, float, floor, hash3, max, mix, normalLocal, positionGeometry, positionWorld, rgb, sin, smoothstep, sqrt, step, varying, vec2, vec3, vec4 } from "../core/tsl";
import { bendWater } from "./rings";

export type MarkKind = "ring" | "print";
export const MARKS = 72;
const RING_LIFE = 1.25, PRINT_LIFE = 11;
/** Half the length of a boot in metres. */
export const BOOT = 0.17;

export class Marks implements SceneLayer {
  private readonly rows = Array.from({ length: 4 }, () => new THREE.InstancedBufferAttribute(new Float32Array(MARKS * 4), 4));
  private readonly life = new Float32Array(MARKS * 2);
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly meshes = new Map<StyleId, THREE.Mesh>();
  private count = 0;

  constructor() {
    const flat = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.geometry.setIndex(flat.getIndex()); this.geometry.setAttribute("position", flat.getAttribute("position")); this.geometry.setAttribute("normal", flat.getAttribute("normal"));
    ["place", "turn", "tint", "glint"].forEach((name, i) => this.geometry.setAttribute(name, this.rows[i]));
    this.geometry.instanceCount = 0;
  }
  get alive(): number { return this.count; }
  clear(): void { this.count = 0; this.geometry.instanceCount = 0; }

  /** `size` is the radius a ring grows to, or half the length of a print; `yaw` is where a print points. */
  add(kind: MarkKind, x: number, y: number, z: number, size: number, yaw: number, paint: readonly [number, number, number], strength: number, light: THREE.Vector4, own = 0): void {
    // The mark nearest to its end makes room.
    let i = this.count;
    if (i < MARKS) this.count++;
    else { i = 0; for (let k = 1; k < MARKS; k++) if (this.life[k * 2] < this.life[i * 2]) i = k; }
    this.life[i * 2] = this.life[i * 2 + 1] = kind === "ring" ? RING_LIFE * (0.7 + size * 0.45) : PRINT_LIFE;
    const [place, turn, tint, light4] = this.rows, j = i * 4;
    place.array.set([x, y, z, size], j); turn.array.set([yaw, 0, kind === "ring" ? 0 : 1, own], j); tint.array.set([...paint, strength], j); light.toArray(light4.array as Float32Array, j);
    for (const r of this.rows) r.needsUpdate = true;
  }

  step(dt: number): void {
    if (!this.count) return;
    const turn = this.rows[1].array as Float32Array;
    for (let i = 0; i < this.count; i++) {
      const left = (this.life[i * 2] -= dt);
      if (left > 0) { turn[i * 4 + 1] = 1 - left / this.life[i * 2 + 1]; continue; }
      const last = --this.count;
      if (i !== last) {
        for (const r of this.rows) { (r.array as Float32Array).copyWithin(i * 4, last * 4, last * 4 + 4); r.needsUpdate = true; }
        this.life.copyWithin(i * 2, last * 2, last * 2 + 2); i--;
      }
    }
    this.geometry.instanceCount = this.count;
    this.rows[1].needsUpdate = true;
  }

  attach(style: StyleRenderer, root: THREE.Group, _ctx: RenderContext): void {
    const place = attribute("place", "vec4"), turn = attribute("turn", "vec4"), centre = varying(place), look = varying(turn), paint = varying(attribute("tint", "vec4"));
    const cells = style.id === "pixel" ? 16 : style.id === "voxel" ? 16 : 0, inlay = style.id === "toon", real = style.id === "real";
    const material = style.objectMaterial({
      key: "marks", diffuseOnly: true, rough: 0.4, opacity: cells ? 1 : 0.99, lightNode: varying(attribute("glint", "vec4")).add(varying(turn.z).oneMinus().mul(0.25)),
      positionNode: Fn(() => { normalLocal.assign(vec3(0, 1, 0)); return place.xyz.add(positionGeometry.mul(place.w)).add(vec3(0, real ? 0.022 : 0, 0)); })(),
      colorNode: Fn(() => {
        const spot = positionWorld.xz.toVar();
        if (cells) spot.assign(floor(spot.mul(cells)).add(0.5).div(cells));
        const off = spot.sub(centre.xz).div(max(centre.w, 0.01)).toVar(), age = look.y, own = look.w;
        // Rings: a first one runs ahead, a second follows inside it. They thin out as they widen.
        const far = off.length(), wide = (first: number, lag: number): N => {
          const t = age.sub(lag).div(1 - lag).max(0), at = sqrt(t).mul(0.86 * first).add(0.05), thick = float(cells ? 0.6 / cells : inlay ? 0.02 : 0.03).div(cells ? max(centre.w, 0.01) : float(1)).add(t.oneMinus().mul(cells ? 0.02 : 0.03));
          const d = abs(far.sub(at)).div(thick);
          return (cells || inlay ? smoothstep(1.15, inlay ? 0.75 : 1.1, d) : exp(d.mul(d).negate())).mul(step(0.001, t)).mul(t.oneMinus().pow(0.7));
        };
        const ring = max(wide(1, 0), wide(0.62, 0.16).mul(0.75));
        // A boot: ball and heel, a little narrower on the inside.
        const c = cos(look.x), s = sin(look.x), foot = vec2(off.x.mul(c).sub(off.y.mul(s)), off.x.mul(s).add(off.y.mul(c))).toVar();
        const ball = foot.sub(vec2(own.mul(0.06), 0.36)).div(vec2(0.42, 0.56)).length(), heel = foot.sub(vec2(0, -0.6)).div(vec2(0.32, 0.34)).length();
        const edge = cells ? 0.02 : inlay ? 0.06 : 0.45, print = max(smoothstep(1, 1 - edge, ball), smoothstep(1, 1 - edge, heel)).mul(smoothstep(1, 0.75, age));
        const seen = mix(ring, print, look.z).mul(paint.a).toVar();
        if (cells) {
          // No half-transparent cells here: they drop out one by one.
          Discard(seen.lessThan(hash3(vec3(floor(positionWorld.xz.mul(cells)), 7)).mul(mix(float(0.75), float(0.9), look.z)).add(0.06)));
          return vec4(paint.rgb, 1);
        }
        Discard(seen.lessThan(0.01));
        // Real presses the print into the ground: its floor lies in shade, and the far rim catches a little of it.
        const pressed = real ? mix(vec3(1), vec3(mix(float(0.3), float(0.62), smoothstep(0.2, 0.9, foot.y))), look.z) : vec3(1);
        return vec4(inlay ? mix(paint.rgb, rgb("#f4fff6"), look.z.oneMinus().mul(0.5)) : paint.rgb.mul(pressed), seen.mul(mix(float(inlay ? 0.72 : real ? 0.07 : 0.34), float(inlay ? 0.4 : 0.8), look.z)));
      })(),
    });
    material.polygonOffset = true; material.polygonOffsetFactor = -2; material.polygonOffsetUnits = -2;
    const mesh = new THREE.Mesh(this.geometry, material);
    mesh.name = "marks"; mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 3; mesh.userData.instances = true;
    root.add(mesh);
    this.meshes.set(style.id, mesh);
  }
  update(style: StyleId, frame: FrameView): void {
    const m = this.meshes.get(style); if (m) m.visible = this.count > 0;
    if (style === "real") bendWater(this.count, this.rows[0].array, this.rows[1].array, this.rows[2].array, frame.camera);
  }
  detach(style: StyleId): void { this.meshes.delete(style); }
  dispose(): void { this.geometry.dispose(); }
}
