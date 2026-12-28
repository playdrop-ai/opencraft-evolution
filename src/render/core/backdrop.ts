/**
 * What stands behind the last loaded block: a bowl around the camera, just past the fog end, from eye level down. The
 * style shades it like any object, so its fog turns it into exactly the colour the land fades to, and no style shows
 * an edge of the world or the empty half of its sky. Inside the ground a dark curtain rises from the bowl up to the
 * surface, because behind the last cave wall there is more rock and never sky. That holds only for directions where the
 * land out there stands higher than the eye: from a cave mouth, a roofed balcony or a crown one looks out over it.
 */
import * as THREE from "three/webgpu";
import { attribute, vec4 } from "three/tsl";
import type { FrameView, StyleId, WorldView } from "../../contract";
import type { RenderContext, SceneLayer, StyleRenderer } from "../types";
import type { Surroundings } from "./surroundings";

const SIDES = 40;
/** Heights of the rings below eye level on a bowl of radius 1. The last one closes it. */
const RINGS = [0, -0.06, -0.22, -0.5, -0.8, -1];
/** Milliseconds after which the curtain is measured again for an eye that stands still: land may have arrived since. */
const AGAIN = 1000;

export class Backdrop implements SceneLayer {
  private readonly geometry = new THREE.BufferGeometry();
  private readonly position: THREE.BufferAttribute;
  /** 1 where distance ends in the sky, 0 where it ends in rock. */
  private readonly open: THREE.BufferAttribute;
  private readonly meshes = new Map<StyleId, THREE.Mesh>();
  private ctx: RenderContext | null = null;
  private stamp = { x: Infinity, y: Infinity, z: Infinity, up: false, when: 0 };

  constructor(private readonly around: Surroundings) {
    const at: number[] = [], normal: number[] = [], index: number[] = [], across = SIDES + 1;
    // Row 0 is the curtain's upper edge. It lies on the rim of the bowl until the camera goes underground.
    for (const h of [0, ...RINGS]) for (let i = 0; i <= SIDES; i++) {
      const a = (i / SIDES) * Math.PI * 2, r = Math.sqrt(1 - h * h), x = Math.cos(a), z = Math.sin(a);
      at.push(x * r, h, z * r); normal.push(-x * r, -h, -z * r);
    }
    for (let row = 0; row < RINGS.length; row++) for (let i = 0; i < SIDES; i++) {
      const p = row * across + i, q = p + across;
      index.push(p, q, p + 1, p + 1, q, q + 1);
    }
    this.position = new THREE.Float32BufferAttribute(at, 3);
    this.geometry.setAttribute("position", this.position);
    this.open = new THREE.Float32BufferAttribute(new Float32Array(at.length / 3).fill(1), 1);
    this.geometry.setAttribute("open", this.open);
    this.geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
    this.geometry.setIndex(index);
  }

  attach(style: StyleRenderer, root: THREE.Group, ctx: RenderContext): void {
    this.ctx = ctx;
    const mesh = new THREE.Mesh(this.geometry, style.objectMaterial({ color: "#3a3f4a", rough: 1, doubleSided: true, lightNode: vec4(attribute("open", "float"), 0, 0, 0), key: "backdrop" }));
    mesh.name = "backdrop"; mesh.frustumCulled = false; mesh.renderOrder = 6;
    root.add(mesh);
    this.meshes.set(style.id, mesh);
  }

  update(style: StyleId, { camera: c }: FrameView): void {
    const mesh = this.meshes.get(style), { ctx, around } = this;
    if (!mesh || !ctx) return;
    const radius = Math.max(ctx.quality.viewDistance, around.inside ? 0 : around.beyond) + 8;
    mesh.position.set(c.x, c.y, c.z);
    mesh.scale.setScalar(radius);
    const { stamp } = this, stale = (): boolean => Math.hypot(c.x - stamp.x, c.y - stamp.y, c.z - stamp.z) > 3 || performance.now() - stamp.when > AGAIN;
    if (around.inside !== stamp.up || (around.inside && stale())) this.raise(c, radius, around.inside ? ctx.world : null);
  }

  /** Lifts the upper edge to a little below the surface at that distance, or puts it back. */
  private raise(c: { x: number; y: number; z: number }, radius: number, world: WorldView | null): void {
    this.stamp = { x: c.x, y: c.y, z: c.z, up: world !== null, when: performance.now() };
    const tops = Array.from({ length: SIDES }, (_, i) => {
      if (!world) return 0;
      const a = (i / SIDES) * Math.PI * 2;
      // Land may still be missing out there; then the nearest column that stands speaks for it.
      for (let r = radius - 12; r > 8; r -= 16) { const x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r; if (world.isLoaded(x, z)) return Math.max(0, world.top(x, z) - 3 - c.y); }
      return 0;
    });
    for (let i = 0; i <= SIDES; i++) {
      const up = Math.min(tops[(i + SIDES - 1) % SIDES], tops[i % SIDES], tops[(i + 1) % SIDES]);
      this.position.setY(i, up / radius);
      for (let row = 0; row <= RINGS.length; row++) this.open.setX(row * (SIDES + 1) + i, up > 0 ? 0 : 1);
    }
    this.position.needsUpdate = this.open.needsUpdate = true;
  }

  detach(style: StyleId): void { this.meshes.delete(style); }
  dispose(): void { this.geometry.dispose(); }
}
