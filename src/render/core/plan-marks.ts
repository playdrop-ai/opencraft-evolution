/**
 * Where the next block will stand. A finger cannot hover, so on glass one faint line runs around the place of the thing that
 * is about to be set down: low for a slab, as tall as a door for a door. With a mouse or a controller the line around the
 * aimed block says enough, and nothing else floats in the view. A press that is refused shows the place in coral for a moment,
 * on every device, and the line shakes its head once. `sim.preview()` says what and where.
 */
import * as THREE from "three/webgpu";
import type { FrameView, StyleId } from "../../contract";
import type { Preview } from "../../sim/hands";
import { pickBoxes } from "../../world/shapes";
import type { RenderContext, SceneLayer, StyleRenderer } from "../types";
import { attribute, mix, positionGeometry, rgb, uniform, vec4 } from "./tsl";

/** Low corner and high corner in metres from the cell. */
export type Room = readonly [number, number, number, number, number, number];
/** The one box around what a preview shows, both halves of a door or a bed as one. */
export function roomOf({ x, y, z, state, other, links }: Pick<Preview, "x" | "y" | "z" | "state" | "other" | "links">): Room {
  const out = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  const take = (s: number, at: readonly number[]): void => {
    for (const b of pickBoxes(s, links)) [b.x0, b.y0, b.z0].forEach((v, a) => { out[a] = Math.min(out[a], v + at[a]); }), [b.x1, b.y1, b.z1].forEach((v, a) => { out[a + 3] = Math.max(out[a + 3], v + at[a]); });
  };
  take(state, [0, 0, 0]);
  if (other) take(other.state, [other.x - x, other.y - y, other.z - z]);
  return out[0] < out[3] ? (out as unknown as Room) : [0, 0, 0, 1, 1, 1];
}
/** The twelve edges of a box: the middle of each and how far it reaches along x, y and z. */
export function edgesOf(r: Room): { at: number[]; long: number[] }[] {
  const out: { at: number[]; long: number[] }[] = [];
  for (let axis = 0; axis < 3; axis++) for (const u of [0, 3]) for (const v of [0, 3]) {
    const at = [0, 0, 0], long = [0, 0, 0], p = (axis + 1) % 3, q = (axis + 2) % 3;
    at[axis] = (r[axis] + r[axis + 3]) / 2; long[axis] = r[axis + 3] - r[axis]; at[p] = r[p + u]; at[q] = r[q + v];
    out.push({ at, long });
  }
  return out;
}

/** Seconds of the shake, and how far to the side in metres it goes `t` seconds after it began. Twice there and back, dying away. */
export const SHAKE = 0.36;
export const shakeAt = (t: number): number => (t < 0 || t >= SHAKE ? 0 : 0.06 * Math.sin((t / SHAKE) * Math.PI * 4) * (1 - t / SHAKE));
/** How strongly the line shows, 0..1: faint on glass, clear for a moment after a refused press, else not at all. */
export const lineAt = (glass: boolean, since: number): number => (since < SHAKE ? 0.9 : glass ? 0.34 : 0);
/** Width of the line in metres for each metre to the eye: about two pixels of 1080 at any distance. */
const WIDE = 0.0026;

export class PlanMarks implements SceneLayer {
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly spot = new THREE.InstancedBufferAttribute(new Float32Array(12 * 3), 3);
  private readonly size = new THREE.InstancedBufferAttribute(new Float32Array(12 * 3), 3);
  private readonly meshes = new Map<StyleId, THREE.Mesh>();
  private readonly refused = uniform(0);
  private readonly strength = uniform(0);
  private readonly width = uniform(0.01);
  private at: Preview | null = null;
  private glass = false;
  private key = "";
  /** Where the line is drawn: it glides to the next cell instead of jumping, in a twentieth of a second. */
  private readonly drawn = new THREE.Vector3();
  private stamp = NaN; private since = Infinity; private asked = false;
  /** Less motion: no gliding and no shake; only the colour says that a press was refused. */
  calm = false;

  constructor() {
    const cube = new THREE.BoxGeometry(1, 1, 1);
    this.geometry.setIndex(cube.getIndex()); this.geometry.setAttribute("position", cube.getAttribute("position")); this.geometry.setAttribute("normal", cube.getAttribute("normal"));
    this.geometry.setAttribute("spot", this.spot); this.geometry.setAttribute("size", this.size);
    this.geometry.instanceCount = 12;
  }

  /** Whether anything is drawn at this moment. */
  get showing(): boolean { return this.at !== null && lineAt(this.glass, this.asked ? 0 : this.since) > 0; }
  /** What `sim.preview()` gave this frame, and whether somebody plays with their fingers on glass. */
  plan(at: Preview | null, glass = false): void {
    this.glass = glass;
    if (at) {
      const o = at.other, key = `${at.state}|${at.links}|${o ? [o.state, o.x - at.x, o.y - at.y, o.z - at.z] : ""}`;
      if (key !== this.key) { this.key = key; this.lay(roomOf(at)); }
      const far = Math.abs(at.x - this.drawn.x) + Math.abs(at.y - this.drawn.y) + Math.abs(at.z - this.drawn.z);
      if (!this.at || this.calm || far > 2.5) this.drawn.set(at.x, at.y, at.z);
    }
    this.at = at;
  }
  /** A press that was refused. */
  shake(): void { this.asked = true; }

  private lay(room: Room): void {
    edgesOf(room).forEach(({ at, long }, i) => { this.spot.setXYZ(i, at[0], at[1], at[2]); this.size.setXYZ(i, long[0], long[1], long[2]); });
    this.spot.needsUpdate = this.size.needsUpdate = true;
  }

  attach(style: StyleRenderer, root: THREE.Group, _ctx: RenderContext): void {
    const positionNode = attribute("spot", "vec3").add(positionGeometry.mul(attribute("size", "vec3").add(this.width)));
    // Voxel's picture rolls off early, so the same white needs more light there. Coral has to stay a color: less of it.
    const bright = style.id === "voxel" ? 1.7 : 1, colorNode = mix(rgb(style.id === "toon" ? "#fff0c4" : "#eafff4").mul(bright), rgb("#ff6a42").mul(bright > 1 ? 1.25 : 1), this.refused), opacityNode = this.strength;
    let material: THREE.Material;
    // Real measures light like a camera, so a fixed colour would turn black in the sun. There the line takes the light.
    if (style.id === "real") material = style.objectMaterial({ key: "plan-marks", diffuseOnly: true, rough: 1, opacity: 0.99, glow: 0.5, lightNode: vec4(1, 0.3, 0.3, 0.26), positionNode, colorNode: vec4(colorNode, opacityNode) });
    else { const m = new THREE.MeshBasicNodeMaterial({ name: "plan-marks", transparent: true }); m.positionNode = positionNode; m.colorNode = colorNode; m.opacityNode = opacityNode; material = m; }
    material.depthWrite = false; material.polygonOffset = true; material.polygonOffsetFactor = -3; material.polygonOffsetUnits = -3;
    const mesh = new THREE.Mesh(this.geometry, material);
    mesh.name = "plan-marks"; mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 7;
    root.add(mesh); this.meshes.set(style.id, mesh);
  }

  update(style: StyleId, frame: FrameView): void {
    const mesh = this.meshes.get(style), at = this.at;
    if (!mesh) return;
    if (frame.time !== this.stamp) {
      const dt = Math.max(0, Math.min(0.1, frame.time - this.stamp || 0));
      this.stamp = frame.time; this.since += dt;
      if (this.asked) { this.asked = false; this.since = 0; }
      if (at) for (const a of ["x", "y", "z"] as const) { const way = at[a] - this.drawn[a]; this.drawn[a] = Math.abs(way) < 0.004 || dt === 0 ? at[a] : this.drawn[a] + way * (1 - Math.exp(-dt * 45)); }
    }
    const strength = at ? lineAt(this.glass, this.since) : 0;
    mesh.visible = strength > 0;
    if (!at || !strength) return;
    this.strength.value = strength; this.refused.value = at.why || this.since < SHAKE ? 1 : 0;
    // To the side as the viewer sees it, like a head that says no.
    const aside = this.calm ? 0 : shakeAt(this.since), { x, y, z, yaw } = frame.camera, { x: px, y: py, z: pz } = this.drawn;
    this.width.value = WIDE * Math.max(0.6, Math.hypot(px + 0.5 - x, py + 0.5 - y, pz + 0.5 - z));
    mesh.position.set(px + Math.cos(yaw) * aside, py, pz - Math.sin(yaw) * aside);
  }

  detach(style: StyleId): void { const m = this.meshes.get(style); if (m && style !== "real") (m.material as THREE.Material).dispose(); this.meshes.delete(style); }
  dispose(): void { this.geometry.dispose(); }
}
