/**
 * Dropped items: an offcut that stands on one corner and leans with the wind, with a thin thread of light above it
 * so it can be found in grass. Instanced, two draws for any number of drops. An actors module that has real item
 * models can replace this layer with `core.setDropLayer()`.
 */
import * as THREE from "three/webgpu";
import { itemTones } from "../../art/bible";
import type { FrameView, StyleId } from "../../contract";
import type { RenderContext, SceneLayer, StyleRenderer } from "../types";
import { attribute, float, fract, positionGeometry, smoothstep, step, uniform, varying, vec3 } from "./tsl";

const MAX = 96;

/** A squat six-sided bead with a cut top: no block, no spinning cube. */
function beadGeometry(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.075, 0.13, 0.17, 6, 1).toNonIndexed();
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setY(i, p.getY(i) + p.getX(i) * 0.55);
  g.computeVertexNormals();
  return g;
}

const known = new Map<string, string>();
function itemColor(item: string): string {
  let c = known.get(item);
  if (!c) known.set(item, (c = itemTones(item)[2]));
  return c;
}

export class Drops implements SceneLayer {
  private readonly place = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  private readonly tint = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  private readonly light = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  private readonly beads = new THREE.InstancedBufferGeometry();
  private readonly threads = new THREE.InstancedBufferGeometry();
  private readonly meshes = new Map<StyleId, THREE.Mesh[]>();
  private readonly threadMaterial: THREE.MeshBasicNodeMaterial;
  private readonly clock = uniform(0);
  private readonly paint = new THREE.Color();
  private readonly spare = new THREE.Vector4();
  private ctx: RenderContext | null = null;
  private filled = -1;
  /** Colour of an item, sRGB hex. Replace it to match icons more closely. */
  colorOf: (item: string) => string = itemColor;
  enabled = true;

  constructor() {
    const bead = beadGeometry(), thread = new THREE.PlaneGeometry(0.035, 0.9);
    for (const [g, from] of [[this.beads, bead], [this.threads, thread]] as const) {
      for (const [k, a] of Object.entries(from.attributes)) if (k !== "uv") g.setAttribute(k, a);
      if (from.getIndex()) g.setIndex(from.getIndex());
      g.setAttribute("place", this.place); g.setAttribute("tint", this.tint); g.setAttribute("glint", this.light);
      g.instanceCount = 0;
    }

    const place = attribute("place", "vec4"), up = varying(positionGeometry.y.div(0.9).add(0.5));
    const m = (this.threadMaterial = new THREE.MeshBasicNodeMaterial({ name: "drop-thread", transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }));
    m.positionNode = positionGeometry.add(vec3(0, 0.62, 0)).add(place.xyz);
    m.colorNode = vec3(1, 0.84, 0.55);
    const rise = fract(up.sub(this.clock.mul(0.55)).add(varying(place.w)));
    m.opacityNode = smoothstep(0, 0.12, up).mul(float(1).sub(up)).mul(float(0.28).add(step(0.82, rise).mul(0.5)));
  }

  attach(style: StyleRenderer, root: THREE.Group, ctx: RenderContext): void {
    if (!this.enabled) return;            // something else draws the items: no shader to build, nothing to fill
    this.ctx = ctx;
    const place = attribute("place", "vec4"), lean = place.w.mul(6.283);
    const p = positionGeometry;
    // Lean by shearing: the foot stays where it is.
    const foot = p.y.add(0.085);
    const shape = p.add(vec3(lean.sin().mul(foot).mul(0.45), 0, lean.cos().mul(foot).mul(0.45)));
    const material = style.objectMaterial({
      key: "drops", rough: 0.6, positionNode: shape.add(place.xyz).add(vec3(0, 0.09, 0)), colorNode: varying(attribute("tint", "vec4")).rgb, lightNode: varying(attribute("glint", "vec4")),
    });
    const beads = new THREE.Mesh(this.beads, material), threads = new THREE.Mesh(this.threads, this.threadMaterial);
    beads.name = "drops"; threads.name = "drop-threads";
    threads.renderOrder = 4;
    for (const mesh of [beads, threads]) { mesh.frustumCulled = false; mesh.visible = false; }
    root.add(beads, threads);
    this.meshes.set(style.id, [beads, threads]);
  }

  update(style: StyleId, frame: FrameView): void {
    const shown = this.enabled && frame.drops.length > 0;
    for (const mesh of this.meshes.get(style) ?? []) mesh.visible = shown;
    if (shown && this.filled !== frame.time) { this.filled = frame.time; this.fill(frame); }
  }

  private fill(frame: FrameView): void {
    const n = Math.min(MAX, frame.drops.length);
    this.clock.value = frame.time;
    for (let i = 0; i < n; i++) {
      const d = frame.drops[i];
      const settle = Math.max(0, 1 - d.age * 3) * 0.25;            // lands with one small hop
      this.place.setXYZW(i, d.x, d.y + settle * Math.sin(Math.min(1, d.age * 3) * Math.PI), d.z, (d.id * 0.381966) % 1);
      this.paint.set(this.colorOf(d.item));
      this.tint.setXYZW(i, this.paint.r, this.paint.g, this.paint.b, 1);
      const l = this.ctx!.lightAt(d.x, d.y + 0.3, d.z, this.spare);
      this.light.setXYZW(i, l.x, l.y, l.z, l.w);
    }
    this.beads.instanceCount = this.threads.instanceCount = n;
    if (n) this.place.needsUpdate = this.tint.needsUpdate = this.light.needsUpdate = true;
  }

  detach(style: StyleId): void { this.meshes.delete(style); }
  dispose(): void { this.beads.dispose(); this.threads.dispose(); this.threadMaterial.dispose(); }
}
