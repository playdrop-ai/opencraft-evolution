/** All copies of one model in one level of detail: one draw per pass and style, however many there are. */
import * as THREE from "three/webgpu";
import type { StyleId } from "../../contract";
import { restGeometry } from "../../render/core/rest-geometry";
import { SHADOW_LAYER } from "../../render/types";
import { SHELL_SHARE, shellLevel } from "../beasts/nodes";
import type { LookMesh } from "../mesh/build";
import type { MeshData } from "../mesh/sink";

const NONE: MeshData = {
  position: new Float32Array(9), normal: new Int16Array(12), paint: new Uint8Array(12), bind: new Uint8Array(12), finish: new Uint8Array(12), index: new Uint32Array([0, 1, 2]),
};
/** The same stand-in with everything an animal of the real look brings. */
const NONE_COAT: MeshData = { ...NONE, share: new Uint8Array(12), uv: new Float32Array(12) };
/**
 * `rows` is the shared list of palette rows, one per copy. Every geometry gets a buffer of its own for it: three deletes
 * all buffers of a geometry that is thrown away, and on WebGL 2 the other styles would go on reading the deleted one,
 * which freezes or tears their actors as soon as a model arrives.
 */
export function toGeometry(d: MeshData, rows: Float32Array): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(d.position, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(d.normal, 4, true));
  g.setAttribute("paint", new THREE.BufferAttribute(d.paint, 4, true));
  g.setAttribute("bind", new THREE.BufferAttribute(d.bind, 4, true));
  g.setAttribute("finish", new THREE.BufferAttribute(d.finish, 4, true));
  // "Stream", not "dynamic": three sends dynamic ones again for every pass, changed or not.
  g.setAttribute("aBase", new THREE.InstancedBufferAttribute(rows, 1).setUsage(THREE.StreamDrawUsage));
  if (d.share && d.uv) { g.setAttribute("share", new THREE.BufferAttribute(d.share, 4, true)); g.setAttribute("uv4", new THREE.BufferAttribute(d.uv, 4)); }
  g.setIndex(new THREE.BufferAttribute(d.index, 1));
  g.instanceCount = 0;
  return g;
}
export interface CrowdMaterials { solid: THREE.Material; veil: THREE.Material; /** Bodies of the real look with four bones a point; their second mesh is fur, drawn once for each shell, */ coat?: boolean; /** or fire and smoke. */ air?: boolean }
/** Items share their ground transforms. A carried item uses the grip of this look's skeleton.
 * Keep those row numbers first, even when the whole shelf is full of drops. */
class GripRows {
  readonly rows: Float32Array;
  count = 0;
  state = 0;
  constructor(max: number) { this.rows = new Float32Array(max).fill(-1); }
  set(i: number, row: number): void {
    if (this.rows[i] !== row) { this.rows[i] = row; this.state++; }
  }
  withDrops(drops: Float32Array, n: number): number {
    const end = Math.min(this.rows.length, this.count + n);
    for (let i = this.count; i < end; i++) this.set(i, drops[i - this.count]);
    return end;
  }
}
interface Look { sleeping?: boolean; grips?: GripRows; solid: THREE.Mesh; veil: THREE.Mesh; ready: boolean; hasVeil: boolean; /** State of the rows its buffers hold. */ sent: number; coat: boolean;
  /** What its body is made of, unless a stand-in lies there. */ skin: THREE.Material }

export class Crowd {
  private readonly rows: Float32Array;
  /** For fur: every row once for each shell, with how far out that shell stands in its fraction. */
  private readonly shelled: Float32Array | null;
  /** Goes up when the rows are not what they were. */
  private state = 0;
  private readonly looks = new Map<StyleId, Look>();
  count = 0;
  /** Set each frame. Small things on the ground go without a shadow, which saves a draw for each kind. */
  casts = true;
  /** Name of the model on show. Item crowds change it as things come and go. */
  key = "";
  constructor(readonly max: number, readonly shadows: boolean, readonly shells = 0, private readonly items = false) {
    this.rows = new Float32Array(max).fill(-1); this.shelled = shells ? new Float32Array(max * shells) : null;
  }
  /** Adds hidden meshes with a stand-in triangle, so that pipelines exist before the model does. */
  attach(style: StyleId, root: THREE.Object3D, m: CrowdMaterials, veils = true): void {
    const grips = this.items ? new GripRows(this.max) : undefined;
    const make = (material: THREE.Material, veil: boolean) => {
      const mesh = new THREE.Mesh(toGeometry(m.coat ? NONE_COAT : NONE, m.coat && veil && this.shelled ? this.shelled : grips?.rows ?? this.rows), material);
      mesh.name = `actors-${style}${veil ? "-veil" : ""}`; mesh.visible = false; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
      mesh.castShadow = this.shadows && !veil; mesh.receiveShadow = !(veil && m.air);
      if (mesh.castShadow) mesh.layers.enable(SHADOW_LAYER);
      if (veil && (!m.coat || m.air)) mesh.renderOrder = m.air ? 4 : 3;
      if (!veil || veils) root.add(mesh);
      return mesh;
    };
    this.looks.set(style, { grips, solid: make(m.solid, false), veil: make(m.veil, true), ready: false, hasVeil: false, sent: -1, coat: !!m.coat, skin: m.solid });
  }
  /** `plain` is for a stand-in from another look: the material its mesh is made for, when that is not the one this crowd wears. */
  fill(style: StyleId, mesh: LookMesh, plain?: THREE.Material): void {
    const look = this.looks.get(style);
    if (!look) return;
    const base = look.grips?.rows ?? this.rows;
    const swap = (to: THREE.Mesh, d: MeshData, rows = base) => { to.geometry.dispose(); to.geometry = toGeometry(d, rows); };
    if (mesh.solid.index.length) swap(look.solid, mesh.solid);
    look.solid.material = plain ?? look.skin;
    if (mesh.veil) swap(look.veil, mesh.veil, look.coat && this.shelled ? this.shelled : base);
    look.sleeping = false; look.hasVeil = !!mesh.veil; look.ready = true; look.sent = -1;
  }
  empty(style: StyleId): void { const l = this.looks.get(style); if (l) l.ready = false; }
  ready(style: StyleId): boolean { return this.looks.get(style)?.ready ?? false; }
  begin(): void {
    this.count = 0;
    if (this.items) for (const l of this.looks.values()) l.grips!.count = 0;
  }
  add(at: number, heldIn?: StyleId): boolean {
    if (heldIn) {
      const grips = this.looks.get(heldIn)?.grips;
      if (!grips || grips.count >= this.max) return false;
      grips.set(grips.count++, at);
      return true;
    }
    if (this.count >= this.max) return false;
    if (this.rows[this.count] !== at) {
      this.rows[this.count] = at; this.state++;
      if (this.shelled) for (let k = 0; k < this.shells; k++) this.shelled[this.count * this.shells + k] = at + shellLevel(k, this.shells) * SHELL_SHARE;
    }
    this.count++;
    return true;
  }
  show(style: StyleId): void {
    const l = this.looks.get(style);
    if (!l) return;
    l.sleeping = false;
    const count = l.grips?.withDrops(this.rows, this.count) ?? this.count;
    const state = l.grips?.state ?? this.state;
    const on = l.ready && count > 0;
    l.solid.visible = on; l.veil.visible = on && l.hasVeil;
    if (this.shadows && l.solid.castShadow !== this.casts) { l.solid.castShadow = this.casts; if (this.casts) l.solid.layers.enable(SHADOW_LAYER); else l.solid.layers.disable(SHADOW_LAYER); }
    for (const m of [l.solid, l.veil]) {
      const g = m.geometry as THREE.InstancedBufferGeometry;
      g.instanceCount = count * (l.coat && m === l.veil ? this.shells || 1 : 1);
      if (on && l.sent !== state) (g.getAttribute("aBase") as THREE.InstancedBufferAttribute).needsUpdate = true;
    }
    if (on) l.sent = state;
  }
  /**
   * Drop the buffers of a sleeping style. Keep the typed arrays and row references, so no model
   * work is repeated. Give three a fresh geometry to track on every return, including its disposal.
   */
  trim(style: StyleId): void {
    const look = this.looks.get(style);
    // Warm-up can upload an unseen mesh before the first instance row is sent.
    if (!look || look.sleeping) return;
    look.sleeping = true;
    for (const mesh of [look.solid, look.veil]) {
      const geometry = restGeometry(mesh.geometry as THREE.InstancedBufferGeometry);
      geometry.instanceCount = 0;
      mesh.geometry = geometry;
    }
    look.sent = -1;
  }
  detach(style: StyleId): void {
    const l = this.looks.get(style);
    if (!l) return;
    for (const m of [l.solid, l.veil]) { m.removeFromParent(); m.geometry.dispose(); }
    this.looks.delete(style);
  }
}
