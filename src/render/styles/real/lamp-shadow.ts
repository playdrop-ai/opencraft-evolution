/**
 * A flame, an animal between it and a wall, and the animal's shadow on that
 * wall. The block tracer already knows what the walls hide. The little map
 * here only follows moving figures, which never occupy a cell in the world.
 */
import * as THREE from "three/webgpu";
import type { FrameView } from "../../../contract";
import { ownBody } from "../../core/shadow-beat";
import { SHADOW_LAYER, type RenderContext } from "../../types";
import type { Lamp } from "./occupancy";
import { If, float, max, smoothstep, texture, uniform, vec2, vec4, type N } from "./tsl";

const SIZE = 512, NEAR = 0.16, FAR = 14;
type Flame = Lamp | null;

/** Aim one cone at the most strongly lit nearby figure. A small advantage to
 * the previous pair keeps two people standing side by side from taking turns
 * with every step. All sources still light the scene and cast block shadows. */
export class CastFrom {
  private last: Flame = null;
  private who = NaN;
  get subject(): number { return this.who; }
  readonly aim = new THREE.Vector3();
  pick(frame: FrameView, lamps: readonly Flame[]): number {
    const eye = frame.camera, own = ownBody(frame);
    let best = 0, light = -1, who = NaN;
    for (const a of frame.actors) {
      if (a.id === own) continue;
      const x = a.x - eye.x, z = a.z - eye.z, y = a.y + (a.young ? 0.28 : 0.66) - eye.y;
      const d = x * x + y * y + z * z;
      if (d > 22 * 22) continue;
      for (let i = 0; i < lamps.length; i++) {
        const l = lamps[i]; if (!l) continue;
        const h = a.y + (a.young ? 0.22 : 0.45);
        const r = (a.x - l.x) ** 2 + (h - l.y) ** 2 + (a.z - l.z) ** 2;
        if (r < 0.2 || r > 110) continue;
        const score = l.r * (this.last === l && a.id === this.who ? 1.25 : 1) / ((1 + r) * (9 + d));
        if (score > best) { light = i; who = a.id; best = score; this.aim.set(a.x, h, a.z); }
      }
    }
    this.who = who; this.last = lamps[light] ?? null;
    return light;
  }
}

export class LampShadow {
  private readonly choice = new CastFrom();
  private readonly camera = new THREE.PerspectiveCamera(115, 1, NEAR, FAR);
  private readonly matrix = uniform(new THREE.Matrix4());
  private readonly source = uniform(-1);
  private readonly target: THREE.RenderTarget;
  private ready = false;
  private readonly weight = uniform(0);
  private savedLight: Flame = null;
  private savedBody = NaN;
  private stale = 0;
  private readonly savedAim = new THREE.Vector3();
  private readonly trimmed: THREE.Mesh<THREE.InstancedBufferGeometry>[] = [];

  /** Count this frame's casters, rather than letting an old crowd keep shadows off.
   * A first-person silhouette was moved along the sunlight for the directional
   * maps. Its last instance must never appear in a perspective map. */
  private prepare(scene: THREE.Scene): number {
    let count = 0;
    scene.traverseVisible((o) => {
      if (!(o as THREE.Mesh).isMesh || !this.camera.layers.test(o.layers)) return;
      if (o.userData.sunTail) {
        const mesh = o as THREE.Mesh<THREE.InstancedBufferGeometry>;
        this.trimmed.push(mesh);
        if (mesh.geometry.instanceCount <= 1) { mesh.visible = false; return; }
        mesh.geometry.instanceCount--;
      }
      count++;
    });
    return count;
  }
  private restore(): void {
    for (const mesh of this.trimmed) {
      if (mesh.visible) mesh.geometry.instanceCount++;
      else mesh.visible = true;
    }
    this.trimmed.length = 0;
  }
  get bytes(): number { return this.target.width * this.target.height * 3; }

  constructor() {
    const d = new THREE.DepthTexture(1, 1, THREE.UnsignedShortType);
    d.name = "real-lamp-depth"; d.compareFunction = THREE.LessEqualCompare;
    d.minFilter = d.magFilter = THREE.LinearFilter;
    this.target = new THREE.RenderTarget(1, 1, { depthTexture: d, format: THREE.RedFormat, type: THREE.UnsignedByteType, generateMipmaps: false });
    this.target.texture.name = "real-lamp-unused";
    this.camera.coordinateSystem = THREE.WebGPUCoordinateSystem;
    this.camera.layers.set(SHADOW_LAYER); this.camera.updateProjectionMatrix();
  }

  /** Draws against the same geometry as the sun. No terrain and no copies
   * of a character or its bone texture. Zero draws in an empty room. */
  draw(ctx: RenderContext, scene: THREE.Scene, material: THREE.Material, frame: FrameView, lights: readonly Flame[], room: number): number {
    const r = ctx.renderer;
    this.source.value = -1;
    const id = ctx.quality.tier === "high" && lights[0] ? this.choice.pick(frame, lights) : -1;
    const l = lights[id], c = this.camera;
    if (!l) {
      this.savedLight = null;
      if (!this.ready) { r.setRenderTarget(this.target); r.clear(); this.ready = true; }
      return 0;
    }
    const saved = scene.overrideMaterial, clear = r.autoClear, from = r.info.render.drawCalls;
    const same = this.savedLight === l && this.choice.subject === this.savedBody;
    try {
      const cost = this.prepare(scene);
      if (!cost || cost > room) {
        if (!this.ready) { r.setRenderTarget(this.target); r.clear(); this.ready = true; }
        this.stale += Math.max(0, frame.dt);
        // Keep a still shadow through a brief spike. Never leave one behind a moving figure.
        if (cost && same && this.stale < 0.16 && c.position.distanceToSquared(l) < 0.01 && this.savedAim.distanceToSquared(this.choice.aim) < 0.0225) {
          this.source.value = id;
          this.weight.value = Math.min(1, (0.16 - this.stale) / 0.12);
        } else this.savedLight = null;
        return 0;
      }
      c.position.set(l.x, l.y, l.z); c.lookAt(this.choice.aim); c.updateMatrixWorld();
      this.matrix.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
      this.target.setSize(SIZE, SIZE);
      r.setRenderTarget(this.target); scene.overrideMaterial = material; r.autoClear = true;
      r.render(scene, c);
    } finally { this.restore(); scene.overrideMaterial = saved; r.autoClear = clear; }
    this.ready = true; this.source.value = id; this.weight.value = 1;
    this.stale = 0; this.savedLight = l; this.savedBody = this.choice.subject; this.savedAim.copy(this.choice.aim);
    return r.info.render.drawCalls - from;
  }

  /** Fade before the edge of the map. Move the receiver a few millimetres
   * toward the flame in metres before the perspective divide. A constant
   * depth bias would detach distant feet from the ground. */
  seen(id: N, world: N): N {
    const through = float(1).toVar();
    If(float(id).equal(this.source), () => {
      const p = this.matrix.mul(vec4(world, 1)).toVar();
      const xy = p.xy.div(max(p.w, 0.001)).toVar();
      const edge = smoothstep(0.99, 0.76, max(xy.x.abs(), xy.y.abs())).mul(smoothstep(NEAR, 0.36, p.w)).mul(smoothstep(FAR, FAR - 3, p.w)).toVar();
      If(edge.greaterThan(0), () => {
        const uv = xy.mul(vec2(0.5, -0.5)).add(0.5).toVar();
        const depth = float(FAR / (FAR - NEAR)).mul(float(NEAR).div(p.w.sub(0.018)).oneMinus()).toVar();
        const map = this.target.depthTexture!;
        const sum = float(0).toVar();
        for (const [x, y] of [[0.83, 0.33], [-0.33, 0.83], [-0.83, -0.33], [0.33, -0.83], [0.88, -2.1], [-2.1, -0.88], [-0.88, 2.1], [2.1, 0.88]]) {
          sum.addAssign(texture(map, uv.add(vec2(x / SIZE, y / SIZE))).compare(depth));
        }
        through.assign(sum.div(8).oneMinus().mul(edge).mul(this.weight).oneMinus());
      });
    });
    return through;
  }
  sleep(): void { this.target.setSize(1, 1); this.ready = false; this.source.value = -1; this.savedLight = null; this.stale = 0; }
  dispose(): void { this.target.dispose(); }
}
