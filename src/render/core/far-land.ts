/**
 * The promise of a next place: what lies behind the loaded land, as a coarse land of two flat tones. It shows a tile
 * wherever the real blocks of that tile do not stand, and nowhere else, so nothing is drawn twice and no hill ends in
 * the air. On a phone the real land ends at 68 metres and this one goes on to 160.
 *
 * One draw. Tiles are cut on this thread, one or two a frame, and lie side by side in one buffer; only the index is
 * laid anew, when the view turns or a tile comes or goes, with the faces that look to the eye and nothing else.
 */
import * as THREE from "three/webgpu";
import type { FrameView, StyleId, WorldView } from "../../contract";
import type { Layout } from "../../world/gen/layout";
import type { N, QualityProfile, RenderContext, SceneLayer, StyleRenderer } from "../types";
import { roundTile } from "./far-round";
import { DRAWN, FACES, farTile, type Tones } from "./far-tile";
import { REGION_SIZE } from "./terrain";
import { attribute, uniform, varying, vec4 } from "./tsl";

/** How far the coarse land reaches, in blocks. */
export const farReach = ({ mobile, tier }: Pick<QualityProfile, "mobile" | "tier">): number => (mobile ? 160 : tier === "low" ? 184 : 224);
/** Faces that fit into the buffer, 92 bytes each. A tile has about 300, one full of trees 600, and a round one a fifth more. */
const ROOM = { phone: 54000, desktop: 96000 } as const;
/** Milliseconds a frame for cutting tiles. */
const PACE = 1.6;
/** Tiles are kept until this much nearer than the end of the real land, so that somebody who turns round finds them. */
const KEEP = 40;

interface Tile { rx: number; rz: number; at: number; count: number; from: readonly number[]; top: number; shown: boolean; round: boolean }
const layoutOf = (world: WorldView | null): Layout | null => (world as { generator?: { layout?: Layout } } | null)?.generator?.layout ?? null;
/** Blocks over the ground from a point to the nearest edge of a tile. */
export const gapTo = (x: number, z: number, rx: number, rz: number): number =>
  Math.hypot(Math.max(rx * REGION_SIZE - x, 0, x - (rx + 1) * REGION_SIZE), Math.max(rz * REGION_SIZE - z, 0, z - (rz + 1) * REGION_SIZE));

export class FarLand implements SceneLayer {
  private readonly geometry = new THREE.BufferGeometry();
  private position!: THREE.BufferAttribute; private normal!: THREE.BufferAttribute; private tone!: THREE.BufferAttribute; private index!: THREE.BufferAttribute;
  private readonly tiles = new Map<string, Tile>();
  /** Free stretches of the buffer in faces, sorted by place. */
  private free: { at: number; count: number }[] = [];
  /** The tile that found no room last, and its faces: it is not worked out again before there is room for it. */
  private stuck = { key: "", count: 0 };
  private readonly meshes = new Map<StyleId, THREE.Mesh>();
  private layout: Layout | null = null;
  private room = 0; private stale = true; private yaw = Infinity; private pitch = 0; private x = 0; private y = 0; private z = 0; private aspect = 0;
  private readonly light: N = uniform(new THREE.Vector4(1, 0, 0, 0));
  /** Hills without steps and crowns without corners, for the look that has no blocks in its land. */
  private round = false;
  /** What that look makes of the blocks. The cut tiles of all others keep the tones of the drawings. */
  private tones: Tones = DRAWN;
  /** Blocks to which the far land goes. 0 where nobody knows what lies there. */
  reach = 0;
  drawn = 0;

  constructor() { this.size(256); }
  /** A new buffer for this many faces. */
  private size(room: number): void {
    if (room === this.room) return;
    this.room = room;
    this.position = new THREE.BufferAttribute(new Float32Array(room * 12), 3); this.normal = new THREE.BufferAttribute(new Int8Array(room * 16), 4, true); this.tone = new THREE.BufferAttribute(new Uint8Array(room * 16), 4, true);
    this.index = new THREE.BufferAttribute(new Uint32Array(Math.ceil(room * 0.5) * 6), 1);
    this.geometry.dispose();
    this.geometry.setAttribute("position", this.position); this.geometry.setAttribute("normal", this.normal); this.geometry.setAttribute("tone", this.tone); this.geometry.setIndex(this.index);
    this.geometry.setDrawRange(0, 3);
    this.clear();
  }
  private clear(): void { this.tiles.clear(); this.stuck.key = ""; this.free = [{ at: 0, count: this.room }]; this.stale = true; this.drawn = 0; }

  setWorld(world: WorldView | null): void { this.layout = layoutOf(world); this.clear(); }
  has(rx: number, rz: number): boolean { return this.tiles.has(`${rx},${rz}`); }

  /** Cuts what is missing and lets go of what is near or far behind. `stands` tells whether the real blocks of a tile are there. */
  step(frame: FrameView, quality: QualityProfile, stands: (rx: number, rz: number) => boolean, round = false): void {
    this.reach = this.layout ? farReach(quality) : 0;
    if (!this.layout) return;
    this.round = round; this.size(quality.mobile ? ROOM.phone : ROOM.desktop);
    const { x, z } = frame.camera, near = quality.viewDistance - 4, n = Math.ceil(this.reach / REGION_SIZE), cx = Math.floor(x / REGION_SIZE), cz = Math.floor(z / REGION_SIZE), want: { rx: number; rz: number; gap: number; old: number }[] = [];
    for (const [key, t] of this.tiles) if (Math.max(Math.abs(t.rx - cx), Math.abs(t.rz - cz)) > n + 1) this.drop(key, t);
    for (let rz = cz - n; rz <= cz + n; rz++) for (let rx = cx - n; rx <= cx + n; rx++) {
      const gap = gapTo(x, z, rx, rz), key = `${rx},${rz}`, tile = this.tiles.get(key);
      if (gap >= this.reach) { if (tile?.shown) { tile.shown = false; this.stale = true; } continue; }
      const real = gap < near && stands(rx, rz);
      if (tile) {
        if (tile.shown === real) { tile.shown = !real; this.stale = true; }
        // After a change of look the land of the other kind stays until its own is cut, and what is hidden just goes.
        if ((real && gap < near - KEEP - 16) || (tile.round !== round && !tile.shown)) this.drop(key, tile); else if (tile.round !== round) want.push({ rx, rz, gap, old: 1 });
      } else if (!real || gap > near - KEEP) want.push({ rx, rz, gap, old: 0 });
    }
    if (!want.length) return;
    want.sort((a, b) => a.old - b.old || a.gap - b.gap);
    const start = performance.now();
    for (const w of want) { if (!this.cut(w.rx, w.rz, w.gap >= near || !stands(w.rx, w.rz), x, z) || performance.now() - start > PACE) break; }
  }

  /** A free stretch for this many faces, or -1. Tiles beyond the reach, which nobody sees, make way for it, the farthest first. */
  private place(count: number, x: number, z: number): number {
    for (;;) {
      const i = this.free.findIndex((f) => f.count >= count);
      if (i >= 0) return i;
      let far = this.reach, last = "";
      for (const [key, t] of this.tiles) { const gap = gapTo(x, z, t.rx, t.rz); if (gap >= far) { far = gap; last = key; } }
      if (!last) return this.gather(count) ? 0 : -1;
      this.drop(last, this.tiles.get(last)!);
    }
  }
  /** Slides tiles together until the first free stretch is long enough. A walk leaves many short ones that no tile fits into. */
  private gather(count: number): boolean {
    if (this.free.reduce((n, f) => n + f.count, 0) < count) return false;
    const by = new Map([...this.tiles.values()].map((t) => [t.at, t]));
    while (this.free[0].count < count) {
      const [gap, next] = this.free, t = by.get(gap.at + gap.count)!;
      for (const [a, size] of [[this.position, 12], [this.normal, 16], [this.tone, 16]] as const) { a.array.copyWithin(gap.at * size, t.at * size, (t.at + t.count) * size); a.addUpdateRange(gap.at * size, t.count * size); a.needsUpdate = true; }
      t.at = gap.at; gap.at += t.count; if (t.shown) this.stale = true;
      if (next && next.at === gap.at + gap.count) { gap.count += next.count; this.free.splice(1, 1); }
    }
    return true;
  }
  private cut(rx: number, rz: number, shown: boolean, x: number, z: number): boolean {
    const key = `${rx},${rz}`;
    if (this.stuck.key === key && this.place(this.stuck.count, x, z) < 0) return false;
    const made = this.round ? roundTile(this.layout!, rx, rz, this.tones) : farTile(this.layout!, rx, rz), old = this.tiles.get(key); if (old) this.drop(key, old);
    const i = this.place(made.count, x, z);
    if (i < 0) { this.stuck = { key, count: made.count }; return false; }
    const at = this.free[i].at, p = this.position.array as Float32Array, n = this.normal.array as Int8Array, t = this.tone.array as Uint8Array;
    this.free[i].at += made.count; this.free[i].count -= made.count; if (!this.free[i].count) this.free.splice(i, 1);
    p.set(made.corners, at * 12);
    FACES.forEach((dir, f) => { for (let q = made.from[f]; q < made.from[f + 1]; q++) for (let v = 0; v < 4; v++) {
      const k = (at + q) * 16 + v * 4, own = (q * 4 + v) * 3;
      if (made.normals && made.shades) { for (let c = 0; c < 3; c++) { n[k + c] = made.normals[own + c]; t[k + c] = made.shades[own + c]; } t[k + 3] = made.kinds ? made.kinds[q * 4 + v] : 255; continue; }
      n[k] = dir[0] * 127; n[k + 1] = dir[1] * 127; n[k + 2] = dir[2] * 127; t[k] = made.tones[q * 3]; t[k + 1] = made.tones[q * 3 + 1]; t[k + 2] = made.tones[q * 3 + 2]; t[k + 3] = made.crowns?.[q * 4 + v] ?? 255;
    } });
    this.position.addUpdateRange(at * 12, made.count * 12); this.normal.addUpdateRange(at * 16, made.count * 16); this.tone.addUpdateRange(at * 16, made.count * 16);
    this.position.needsUpdate = this.normal.needsUpdate = this.tone.needsUpdate = true;
    this.tiles.set(key, { rx, rz, at, count: made.count, from: made.from, top: made.top, shown, round: this.round });
    if (shown) this.stale = true;
    return true;
  }
  private drop(key: string, t: Tile): void {
    this.tiles.delete(key); if (t.shown) this.stale = true;
    let i = this.free.findIndex((f) => f.at > t.at); if (i < 0) i = this.free.length;
    this.free.splice(i, 0, { at: t.at, count: t.count });
    // Neighbouring gaps become one again.
    for (let k = Math.max(0, i - 1); k < this.free.length - 1 && k <= i + 1;) if (this.free[k].at + this.free[k].count === this.free[k + 1].at) { this.free[k].count += this.free[k + 1].count; this.free.splice(k + 1, 1); } else k++;
  }

  /** Names the faces to draw: tiles in the picture, and of those the sides that look to the eye. */
  private lay({ camera: c }: FrameView, aspect: number): void {
    const half = Math.atan(Math.tan((c.fov * Math.PI) / 360) * aspect), all = Math.abs(c.pitch) > 0.75, fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw), out = this.index.array as Uint32Array;
    // Looking up or down widens what a picture sees of the compass.
    const open = half / Math.max(0.5, Math.cos(c.pitch)) + 0.16;
    let n = 0;
    for (const t of this.tiles.values()) {
      if (!t.shown) continue;
      const x0 = t.rx * REGION_SIZE, z0 = t.rz * REGION_SIZE, dx = x0 + REGION_SIZE / 2 - c.x, dz = z0 + REGION_SIZE / 2 - c.z, d = Math.hypot(dx, dz) || 1;
      if (!all && d > 40 && Math.acos(Math.max(-1, Math.min(1, (dx * fx + dz * fz) / d))) - Math.asin(Math.min(1, 26 / d)) > open) continue;
      for (let f = 0; f < FACES.length; f++) {
        // Room for a walk of a few steps before the index is laid again.
        if ((f === 0 && c.x < x0 - 10) || (f === 1 && c.x > x0 + REGION_SIZE + 10) || (f === 3 && c.z < z0 - 10) || (f === 4 && c.z > z0 + REGION_SIZE + 10) || (f === 5 && c.y > t.top + 6)) continue;
        for (let q = t.at + t.from[f]; q < t.at + t.from[f + 1] && n + 6 <= out.length; q++) { const v = q * 4; out[n++] = v; out[n++] = v + 1; out[n++] = v + 2; out[n++] = v; out[n++] = v + 2; out[n++] = v + 3; }
      }
    }
    this.drawn = n / 3; this.geometry.setDrawRange(0, n);
    this.index.clearUpdateRanges(); this.index.addUpdateRange(0, Math.max(3, n)); this.index.needsUpdate = true;
    this.stale = false; this.yaw = c.yaw; this.pitch = c.pitch; this.x = c.x; this.y = c.y; this.z = c.z; this.aspect = aspect;
  }

  attach(style: StyleRenderer, root: THREE.Group, _ctx: RenderContext): void {
    if (style.farTones) this.tones = style.farTones;
    // Its fourth part is no colour: it says which corner of a crown this is, for looks that round them off (Toon, objects.ts).
    const tone = varying(attribute("tone", "vec4"));
    // Close enough to the curve of a screen, and the same in every style.
    const color = tone.rgb.mul(tone.rgb);
    const mesh = new THREE.Mesh(this.geometry, style.farMaterial?.(tone, vec4(this.light)) ?? style.objectMaterial({ key: "far-land", rough: 1, colorNode: color, lightNode: vec4(this.light) }));
    mesh.name = "far-land"; mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 5;
    root.add(mesh); this.meshes.set(style.id, mesh);
  }
  /** `aspect` of the picture, and whether there is any far land to see: not from inside the ground, not under water, not under a closed Hush. */
  show(frame: FrameView, aspect: number, open: boolean): void {
    const on = open && this.reach > 0 && !frame.underwater && frame.hush < 0.9, { camera: c } = frame;
    if (on && (this.stale || Math.abs(Math.atan2(Math.sin(c.yaw - this.yaw), Math.cos(c.yaw - this.yaw))) > 0.12 || Math.abs(c.pitch - this.pitch) > 0.15 || Math.hypot(c.x - this.x, c.z - this.z) > 8 || Math.abs(c.y - this.y) > 6 || aspect !== this.aspect)) this.lay(frame, aspect);
    this.on = on && this.drawn > 0;
  }
  private on = false;
  update(style: StyleId, _frame: FrameView): void { const m = this.meshes.get(style); if (m) m.visible = this.on; }
  detach(style: StyleId): void { this.meshes.delete(style); }
  dispose(): void { this.geometry.dispose(); this.tiles.clear(); }
}
