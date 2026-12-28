/** The line of a thrown grapple: a thin twisted cord from the maker's hand to the hook, lit by the active style. */
import * as THREE from "three/webgpu";
import type { FrameView, StyleId, Vec3 } from "../../contract";
import type { RenderContext, SceneLayer, StyleRenderer } from "../types";
import { cross, float, mix, normalize, positionGeometry, sin, uniform, vec3 } from "./tsl";

const THICK = 0.018;

export class Cord implements SceneLayer {
  private readonly from = uniform(new THREE.Vector3());
  private readonly to = uniform(new THREE.Vector3());
  /** Rope hangs a little until the pull takes the slack out. */
  private readonly slack = uniform(0);
  private readonly light = uniform(new THREE.Vector4());
  private readonly geometry = new THREE.CylinderGeometry(1, 1, 1, 5, 14, true);
  private readonly meshes = new Map<StyleId, THREE.Mesh>();
  private ctx: RenderContext | null = null;
  private pulled = 0;

  attach(style: StyleRenderer, root: THREE.Group, ctx: RenderContext): void {
    this.ctx = ctx;
    const t = positionGeometry.y.add(0.5), along = normalize(this.to.sub(this.from).add(vec3(1e-4, 1e-4, 0)));
    const side = normalize(cross(along, vec3(0.31, 0.2, 0.93))), up = cross(side, along);
    const middle = mix(this.from, this.to, t).sub(vec3(0, sin(t.mul(Math.PI)).mul(this.slack), 0));
    const material = style.objectMaterial({
      key: "cord", rough: 0.9, color: "#d0ae7b", lightNode: this.light,
      positionNode: middle.add(side.mul(positionGeometry.x).add(up.mul(positionGeometry.z)).mul(float(THICK))),
    });
    const mesh = new THREE.Mesh(this.geometry, material);
    mesh.name = "cord"; mesh.frustumCulled = false; mesh.visible = false;
    root.add(mesh);
    this.meshes.set(style.id, mesh);
  }

  update(style: StyleId, frame: FrameView): void {
    const mesh = this.meshes.get(style), hook = frame.grapple ?? null;
    if (!mesh) return;
    mesh.visible = hook !== null;
    if (!hook) { this.pulled = 0; return; }
    const hand = handOf(frame);
    this.pulled = Math.min(1, this.pulled + frame.dt * 4);
    this.from.value.set(hand.x, hand.y, hand.z); this.to.value.set(hook.x, hook.y, hook.z);
    this.slack.value = (1 - this.pulled) * 0.5;
    this.ctx!.lightAt(hand.x, hand.y + 0.3, hand.z, this.light.value);
  }

  detach(style: StyleId): void { this.meshes.delete(style); }
  dispose(): void { this.geometry.dispose(); }
}

/** Where the right hand is: beside the camera in first person, at the side of the maker otherwise. */
function handOf({ camera: c, firstPerson, actors }: FrameView): Vec3 {
  const body = firstPerson ? undefined : actors.find((a) => a.kind === "maker"), yaw = body?.yaw ?? c.yaw;
  const right = body ? 0.4 : 0.24, ahead = body ? 0.3 : 0.5, x = body?.x ?? c.x, z = body?.z ?? c.z;
  return { x: x + Math.cos(yaw) * right - Math.sin(yaw) * ahead, y: body ? body.y + 1.15 : c.y - 0.24, z: z - Math.sin(yaw) * right - Math.cos(yaw) * ahead };
}
