/**
 * What the player is pointing at: a thin dark line on the edges of the block, a fainter one in Real, which draws it on whole
 * blocks itself. Cracks while digging belong to the looks, which paint them into their own surfaces.
 */
import * as THREE from "three/webgpu";
import type { FrameView, StyleId } from "../../contract";
import { blockDef } from "../../content/blocks";
import { linksAt, pickBoxes } from "../../world/shapes";
import type { N, RenderContext, SceneLayer, StyleRenderer } from "../types";
import { attribute, cameraProjectionMatrix, cameraViewMatrix, cross, float, modelWorldMatrix, normalize, positionGeometry, vec3, vec4 } from "./tsl";

type Bounds = readonly [number, number, number, number, number, number];
const WHOLE: Bounds = [0, 0, 0, 1, 1, 1];
/** The one box around everything of a block that can be pointed at: low corner, high corner, 0..1. */
export function boundsAt(get: (x: number, y: number, z: number) => number, x: number, y: number, z: number): Bounds {
  const state = get(x, y, z), list = state ? pickBoxes(state, linksAt(get, x, y, z, state)) : [];
  if (!list.length) return WHOLE;
  const low = (f: (b: (typeof list)[number]) => number) => Math.min(...list.map(f)), high = (f: (b: (typeof list)[number]) => number) => Math.max(...list.map(f));
  return [low((b) => b.x0), low((b) => b.y0), low((b) => b.z0), high((b) => b.x1), high((b) => b.y1), high((b) => b.z1)];
}
/** Thickness of the line around the aimed block, as a share of the height of the picture: three pixels of 1080. */
const LINE = 3 / 1080;
/** The twelve edges of a unit cube as ribbons. `along` is the way of an edge, `edge` says which side of the ribbon and which end a corner is. */
function frameGeometry(): THREE.BufferGeometry {
  const at: number[] = [], along: number[] = [], edge: number[] = [], index: number[] = [];
  for (let axis = 0; axis < 3; axis++) for (const u of [0, 1]) for (const v of [0, 1]) {
    const n = at.length / 3;
    for (const [end, side] of [[0, -1], [1, -1], [1, 1], [0, 1]]) {
      const p = [0, 0, 0], d = [0, 0, 0]; p[axis] = end; p[(axis + 1) % 3] = u; p[(axis + 2) % 3] = v; d[axis] = 1;
      at.push(...p); along.push(...d); edge.push(side, end * 2 - 1);
    }
    index.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute("along", new THREE.Float32BufferAttribute(along, 3));
  g.setAttribute("edge", new THREE.Float32BufferAttribute(edge, 2));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(at.map((v) => (v - 0.5) / Math.SQRT2), 3));
  g.setIndex(index);
  return g;
}

/** The nearest the line is drawn before its block, as a share of the way to the eye. */
const NEARER = 0.9975;

export class TargetOverlay implements SceneLayer {
  private readonly parts = new Map<StyleId, { line: THREE.Mesh; aims: boolean }>();
  private readonly frame = frameGeometry();
  private readonly material: THREE.MeshBasicNodeMaterial;
  private blockAt: (x: number, y: number, z: number) => number = () => 0;

  constructor() {
    const f = (this.material = new THREE.MeshBasicNodeMaterial({ name: "target-frame", transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }));
    f.vertexNode = this.ribbons(LINE);
    f.colorNode = vec3(0.004, 0.004, 0.006); f.opacityNode = float(0.62);
  }

  /** Every ribbon turns its flat side to the eye and keeps its width on the screen. It lies a touch nearer than the block. */
  private ribbons(line: number): N {
    const seen = cameraViewMatrix.mul(modelWorldMatrix).toVar(), eye = seen.mul(vec4(positionGeometry, 1)).xyz.mul(NEARER).toVar(), way = normalize(seen.mul(vec4(attribute("along", "vec3"), 0)).xyz).toVar(), edge = attribute("edge", "vec2");
    const half = eye.z.negate().max(0.05).mul(line).div(cameraProjectionMatrix.element(1).y.max(0.01)).toVar();
    return cameraProjectionMatrix.mul(vec4(eye.add(normalize(cross(way, eye)).mul(edge.x).add(way.mul(edge.y)).mul(half)), 1));
  }

  setBlockLookup(get: (x: number, y: number, z: number) => number): void { this.blockAt = get; }

  attach(style: StyleRenderer, root: THREE.Group, _ctx: RenderContext): void {
    const line = new THREE.Mesh(this.frame, style.id === "real" ? this.lit(style) : this.material);
    line.renderOrder = 6; line.visible = false; line.frustumCulled = false;
    root.add(line); this.parts.set(style.id, { line, aims: style.ownAimMarks === true });
  }

  /** Real measures light like a camera, so a fixed colour turns black in the sun. There the line takes the light, and is paler and thinner. */
  private lit(style: StyleRenderer): THREE.Material {
    const look = style.objectMaterial({ key: "target-frame", diffuseOnly: true, rough: 1, opacity: 0.99, glow: 0.02, colorNode: vec4(0.62, 0.6, 0.56, 0.3) }) as THREE.MeshStandardNodeMaterial;
    look.vertexNode = this.ribbons(1.5 / 1080); look.side = THREE.DoubleSide; look.depthWrite = false;
    return look;
  }

  update(style: StyleId, frame: FrameView): void {
    const part = this.parts.get(style), t = frame.target;
    if (!part) return;
    const { line } = part;
    line.visible = t !== null;
    if (!t) return;
    const box = boundsAt(this.blockAt, t.x, t.y, t.z), [x0, y0, z0, x1, y1, z1] = box;
    if (part.aims && box.every((v, i) => v === WHOLE[i]) && blockDef(this.blockAt(t.x, t.y, t.z)).bucket === "opaque") line.visible = false;
    line.position.set(t.x + x0, t.y + y0, t.z + z0); line.scale.set(x1 - x0, y1 - y0, z1 - z0);
  }

  detach(style: StyleId): void { this.parts.delete(style); }
  dispose(): void { this.frame.dispose(); this.material.dispose(); }
}
