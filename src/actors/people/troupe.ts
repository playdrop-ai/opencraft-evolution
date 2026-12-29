/** Every body of one look on the graphics card: one draw for all copies of a body close by, one for those far off. */
import * as THREE from "three/webgpu";
import type { StyleId } from "../../contract";
import { SHADOW_LAYER, type FrameNodes } from "../../render/types";
import { mailNodes } from "../armor/matter";
import type { SuitMesh } from "../armor";
import { actorMaterial, type MaterialFactory } from "../draw/materials";
import type { PosePalette } from "../draw/palette";
import { piecesOf } from "../draw/pieces";
import { BODIES, type RenderBody } from "./cast";
import { FoeLook } from "./foes";
import type { PersonModel } from "./model";
import type { Haft } from "./own";
import { blankPictures, skinNodes, type SkinPictures } from "./surface";

const MOST = 24;
const small = (T: typeof Uint8Array | typeof Int8Array | typeof Uint16Array | typeof Float32Array, size: number, normalized: boolean) => new THREE.BufferAttribute(new T(size * 3), size, normalized);
/** One triangle of nothing with the same layout as a body, so that the pipelines are made before any body is there. */
const nothing = (mail: boolean): Record<string, THREE.BufferAttribute> => (mail ? { position: small(Float32Array, 3, false), normal: small(Int8Array, 4, true), bones: small(Uint8Array, 4, true), pull: small(Uint8Array, 4, true), kind: small(Float32Array, 4, false) } : { position: small(Float32Array, 3, false), normal: small(Int8Array, 4, true), uv: small(Uint16Array, 2, true), color: small(Uint8Array, 4, true), bones: small(Uint8Array, 4, true), pull: small(Uint8Array, 4, true) });

/** `shade` is seen by the shadow maps alone: the coarse body of everybody, near or far. The `mail` ones are the armor over the first three. */
export type Part = "near" | "far" | "arm" | "shade" | "mail" | "mailFar" | "mailArm";
const PARTS: readonly Part[] = ["near", "far", "arm", "shade", "mail", "mailFar", "mailArm"];
export const MAIL = { near: "mail", far: "mailFar", arm: "mailArm" } as const;
interface Troop { mesh: THREE.Mesh; rows: Float32Array; count: number; sunRow?: number; state: number; sent: number }

export class Troupe {
  private readonly troops = new Map<string, Troop>();
  private readonly pictures = new Map<RenderBody, SkinPictures>();
  private readonly shown = new Map<RenderBody, PersonModel>();
  /** Real alone: what is special about the two common dead. */
  private readonly foes = new Map<RenderBody, FoeLook>();
  private readonly make: (body: RenderBody) => void;
  private readonly metal: THREE.Material;
  constructor(readonly style: StyleId, factory: MaterialFactory, root: THREE.Object3D, palette: PosePalette, nodes: Partial<Pick<FrameNodes, "daylight" | "sunDir">>) {
    const metal = actorMaterial(factory, mailNodes(style, palette, nodes), `armor-${style}`); metal.side = THREE.DoubleSide;
    this.metal = metal;
    this.make = (body) => {
      const foe = style === "real" && (body === "zombie" || body === "skeleton") ? new FoeLook(body) : null;
      const pictures = blankPictures(style), material = actorMaterial(factory, skinNodes(style, palette, nodes, pictures, factory.hands, foe), `people-${style}-${body}`, true);
      material.side = THREE.DoubleSide; this.pictures.set(body, pictures); if (foe) this.foes.set(body, foe);
      for (const part of PARTS) {
        const own = part === "arm" || part === "mailArm", mail = part.startsWith("mail");
        if (own && (body === "zombie" || body === "skeleton")) continue;
        const rows = new Float32Array(own ? 1 : MOST), mesh = new THREE.Mesh(this.geometry(nothing(mail), new THREE.BufferAttribute(new Uint16Array([0, 1, 2]), 1), rows), mail ? metal : material);
        mesh.name = `people-${style}-${body}-${part}`; mesh.visible = false; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.receiveShadow = true;
        mesh.castShadow = part === "shade"; if (part === "shade") mesh.layers.set(SHADOW_LAYER);
        root.add(mesh); this.troops.set(`${body}|${part}`, { mesh, rows, count: 0, state: 0, sent: -1 });
        if (own) factory.hands?.cast(mesh, (each) => piecesOf(mesh, palette, each));
      }
    };
    for (const body of BODIES) this.make(body);
  }
  private geometry(attributes: Record<string, THREE.BufferAttribute>, index: THREE.BufferAttribute, rows: Float32Array): THREE.InstancedBufferGeometry {
    const g = new THREE.InstancedBufferGeometry();
    for (const [k, a] of Object.entries(attributes)) g.setAttribute(k, a);
    g.setAttribute("aBase", new THREE.InstancedBufferAttribute(rows, 1).setUsage(THREE.StreamDrawUsage));
    g.setIndex(index); g.instanceCount = 0;
    return g;
  }
  /** Puts a body on the hangers of this look. The same material goes on; only its pictures change, also when the same body has got others. */
  dress(body: RenderBody, model: PersonModel): void {
    if (!this.pictures.has(body)) this.make(body);
    const p = this.pictures.get(body)!;
    if (p.paint.value !== model.paint) { p.paint.value = model.paint; if (model.surface) p.surface.value = model.surface; }
    if (this.shown.get(body) === model) return;
    p.eyeHeight.value = model.eyeHeight; p.made.value = model.mesh.own ? 1 : 0;
    this.shown.set(body, model); const shape = this.foes.get(body)?.wear(model);
    for (const part of PARTS) {
      const t = this.troops.get(`${body}|${part}`); if (!t) continue;
      const old = t.mesh.geometry, mail = part.startsWith("mail"), from: SuitMesh = mail ? model.suit : model.mesh, index = part === "near" || part === "mail" ? from.index : part === "arm" || part === "mailArm" ? from.arm : from.far;
      t.mesh.geometry = this.geometry((part === "arm" && model.mesh.own?.attributes) || (!mail && shape) || from.attributes, index, t.rows); t.sent = -1; old.dispose();
    }
  }
  /** What one's own fist holds, for the shadow it lays on the arm. A bar without thickness lays none. */
  holds(body: RenderBody, haft: Haft | null): void {
    const p = this.pictures.get(body); if (!p) return;
    if (haft) { p.haft.a.value.set(haft.a.x, haft.a.y, haft.a.z, haft.thick); p.haft.b.value.copy(haft.b); } else p.haft.a.value.w = 0;
  }
  wears(body: RenderBody): PersonModel | undefined { return this.shown.get(body); }
  begin(): void { for (const t of this.troops.values()) { t.count = 0; t.sunRow = undefined; } }
  /** The local body was shifted along the sun ray. Draw it last so a point light can omit just that instance. */
  sun(body: RenderBody, row: number): void {
    const t = this.troops.get(`${body}|shade`);
    if (t) t.sunRow = row;
  }
  add(body: RenderBody, part: Part, row: number, hand?: "R" | "L"): boolean {
    const t = this.troops.get(`${body}|${part}`);
    if (!t || t.count >= t.rows.length) return false;
    if (part === "arm") {
      const own = this.shown.get(body)?.mesh.own;
      if (own) {
        const start = hand === "L" ? own.rightCount : 0;
        t.mesh.geometry.setDrawRange(start, (hand === "R" ? own.rightCount : own.index.count) - start);
      }
    }
    if (t.rows[t.count] !== row) { t.rows[t.count] = row; t.state++; }
    t.count++;
    return true;
  }
  show(): number {
    let draws = 0;
    for (const t of this.troops.values()) {
      const g = t.mesh.geometry as THREE.InstancedBufferGeometry;
      let n = t.count;
      const sun = t.sunRow !== undefined && n < t.rows.length;
      if (sun) {
        if (t.rows[n] !== t.sunRow) { t.rows[n] = t.sunRow!; t.state++; }
        n++;
      }
      t.mesh.userData.sunTail = sun;
      const on = n > 0;
      t.mesh.visible = on; g.instanceCount = n;
      if (on && t.sent !== t.state) { (g.getAttribute("aBase") as THREE.InstancedBufferAttribute).needsUpdate = true; t.sent = t.state; }
      if (on) draws++;
    }
    return draws;
  }
  undress(body: RenderBody): void {
    for (const part of PARTS) {
      const key = `${body}|${part}`, t = this.troops.get(key);
      if (!t) continue;
      t.mesh.removeFromParent();
      t.mesh.geometry.dispose();
      if (part === "near") (t.mesh.material as THREE.Material).dispose();
      this.troops.delete(key);
    }
    this.pictures.delete(body);
    this.shown.delete(body); this.foes.delete(body);
  }
  dispose(): void {
    for (const body of this.pictures.keys()) this.undress(body);
    this.metal.dispose();
  }
}
