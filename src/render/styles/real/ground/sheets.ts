/**
 * The ground of the Real look, drawn as sheets: one small net for every open side of a natural block, bent on the graphics
 * card by `shape.ts`. Both ground forms are the same sheets with one number changed, so switching costs nothing.
 *
 * Nets come in four finenesses. Close to the eye a list of the sides in view is made on the main thread (nets of 8 and 4
 * cells a side). Everything farther is drawn from buffers that hold a whole region and are written once, when it arrives
 * or changes, with buried sides added on approach (nets of 2 and 1). A net slides its rows onto those of the next coarser one before it hands over, by the
 * distance of each point alone, so nothing jumps and nets of different fineness meet without a gap.
 */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import type { FrameView } from "../../../../contract";
import { BODY_MOST } from "../../../../world/body";
import { GROUND_WORDS } from "../../../../world/skin";
import { SHADOW_LAYER, type LandRegion, type QualityProfile, type TerrainSource } from "../../../types";
import { Fn, attribute, cameraProjectionMatrix, cameraViewMatrix, clamp, dot, float, fract, int, length, mix, modelWorldMatrix, normalize, positionGeometry, positionLocal, select, smoothstep, uint, uniform, uvec4, varying, vec2, vec3, vec4, type N } from "../tsl";
import { restGeometry } from "../../../core/rest-geometry";
import { LeafShadows } from "./leaf-shadows";
import { ShadowWindow } from "./shadow-window";
import { WHOLE, bits, cornersOf, onSide, shapeSide, sideOf } from "./shape";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const shared = (type: string, name: string): N => (TSL as any).varyingProperty(type, name);

const SIZE = 32, U = 64;
/** Rows of a net from edge to edge in 64ths: `cut` for blocks that only bend at their edges, `even` for ground that bends everywhere, and where each row slides to. */
const NET = {
  8: { cut: [0, 3, 7, 18, 32, 46, 57, 61, 64], even: [0, 8, 16, 24, 32, 40, 48, 56, 64], cutTo: [0, 7, 7, 32, 32, 32, 57, 57, 64], evenTo: [0, 16, 16, 32, 32, 32, 48, 48, 64] },
  4: { cut: [0, 7, 32, 57, 64], even: [0, 16, 32, 48, 64], cutTo: [0, 0, 32, 64, 64], evenTo: [0, 0, 32, 64, 64] },
  2: { cut: [0, 32, 64], even: [0, 32, 64], cutTo: [0, 0, 64], evenTo: [0, 0, 64] },
  1: { cut: [0, 64], even: [0, 64], cutTo: [0, 64], evenTo: [0, 64] },
} as const;
type Fineness = keyof typeof NET;

/** Metres up to which nets of 8, 4 and 2 cells a side are used, for the form at hand. */
interface Reach { fine: number; near: number; mid: number }
const REACH: Record<string, Reach> = { high: { fine: 9, near: 22, mid: 60 }, medium: { fine: 7, near: 18, mid: 44 }, low: { fine: 5, near: 13, mid: 19 }, phone: { fine: 4, near: 8.5, mid: 12 }, phoneLow: { fine: 3, near: 7.5, mid: 10 } };
export const reachOf = (q: QualityProfile): Reach => REACH[q.mobile ? (q.tier === "low" ? "phoneLow" : "phone") : q.tier];
/**
 * The near list is made anew after so many metres. A side is counted by the middle of its block (half its diagonal, 0.87), from a quarter of a metre near the eye (0.22 at most).
 * So where two nets meet, a point can lie `SLACK` nearer to the eye or farther from it than the number in REACH says.
 */
export const STEP = 0.75, SLACK = STEP + 1.1;
/** The place that sides are counted from, for an eye there. Quarters of a metre are exact on the graphics card too. */
export const countedFrom = (v: number): number => Math.round(v * 4) / 4;
/**
 * Metres over which each net slides into the next coarser one. It has to be through where that one begins, and that one may not have begun to slide by then, or the ground cracks
 * open and the sky shines through. `lumps`: over which the smallest lumps leave, which only the nets of the near lists have.
 */
export function slidesOf({ fine, near, mid }: Reach): Record<"fine" | "near" | "mid" | "lumps", readonly [from: number, to: number]> {
  const one = fine - SLACK, two = near - SLACK, last = Math.max(near + SLACK, mid * 0.7);
  return { fine: [one * 0.6, one], near: [Math.max(fine + SLACK, near * 0.62), two], mid: [last, Math.max(last + 0.5, mid - 3)], lumps: [two * 0.4, two] };
}

function patch(k: Fineness): THREE.BufferGeometry {
  // The third number tells the two nets of the near lists apart.
  const net = NET[k], n = net.cut.length, z = k === 8 ? 0 : 1, a: number[] = [], b: number[] = [], to: number[] = [], index: number[] = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { a.push(net.cut[i] / U, net.cut[j] / U, z); b.push(net.even[i] / U, net.even[j] / U); to.push(net.cutTo[i] / U, net.cutTo[j] / U, net.evenTo[i] / U, net.evenTo[j] / U); }
  // Each cell is split so that its diagonal points to the nearest corner; a bend then stays smooth.
  for (let j = 0; j + 1 < n; j++) for (let i = 0; i + 1 < n; i++) { const p = j * n + i, q = p + 1, r = p + n + 1, s = p + n; if ((i < (n - 1) / 2) === (j < (n - 1) / 2) || n === 2) index.push(p, q, r, p, r, s); else index.push(p, q, s, q, r, s); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(a, 3)); g.setAttribute("even", new THREE.Float32BufferAttribute(b, 2)); g.setAttribute("slide", new THREE.Float32BufferAttribute(to, 4)); g.setIndex(index);
  return g;
}

/** A pair of growing instance buffers behind any number of nets. */
class Sides {
  readonly nets = new Map<Fineness, THREE.InstancedBufferGeometry>();
  /** The same buffers once more for the shadow maps, which draw another part of them in the same frame. */
  readonly casts = new Map<Fineness, THREE.InstancedBufferGeometry>();
  count = 0;
  private room = 0;
  private a!: THREE.InstancedBufferAttribute;
  private b!: THREE.InstancedBufferAttribute;
  private c!: THREE.InstancedBufferAttribute;

  constructor(private readonly patches: Map<Fineness, THREE.BufferGeometry>, use: readonly Fineness[], cast: readonly Fineness[], room: number) {
    // Each slot retires independently. Disposing one geometry in three also retires all its attributes.
    const local = new Map<Fineness, THREE.BufferGeometry>();
    for (const [list, into] of [[use, this.nets], [cast, this.casts]] as const) for (const k of list) {
      const g = new THREE.InstancedBufferGeometry(), p = local.get(k) ?? patches.get(k)!.clone();
      local.set(k, p);
      for (const name of ["position", "even", "slide"]) g.setAttribute(name, p.getAttribute(name)); g.setIndex(p.getIndex()); g.instanceCount = 0; into.set(k, g);
    }
    this.grow(room);
  }
  private grow(room: number): void {
    this.room = room; this.a = new THREE.InstancedBufferAttribute(new Uint32Array(room * 4), 4); this.b = new THREE.InstancedBufferAttribute(new Uint32Array(room * 4), 4); this.c = new THREE.InstancedBufferAttribute(new Uint32Array(room * 4), 4);
    for (const g of [...this.nets.values(), ...this.casts.values()]) { g.setAttribute("skinA", this.a); g.setAttribute("skinB", this.b); g.setAttribute("skinC", this.c); }
  }
  /** Reuse the typed arrays. Reusing disposed geometry loses its next cleanup handler in three r183. */
  rest(): void {
    for (const list of [this.nets, this.casts]) for (const [k, old] of list) list.set(k, restGeometry(old));
  }

  /** Copies `count` records from a list of twelve words each. */
  write(list: Uint32Array, count: number, recycle = false): void {
    if (count > this.room || (recycle && this.room > 2048 && count * 1.5 < this.room)) {
      // Detach the old attributes while the renderer can still find them, including on recycled slots.
      this.rest();
      this.grow(Math.ceil(count * (this.count && count < this.room * 1.25 ? 1.2 : 1.03)) + 32);
    }
    [this.a, this.b, this.c].forEach((p, k) => { const to = p.array as Uint32Array; for (let i = 0, o = k * 4, q = 0; i < count; i++, o += GROUND_WORDS, q += 4) { to[q] = list[o]; to[q + 1] = list[o + 1]; to[q + 2] = list[o + 2]; to[q + 3] = list[o + 3]; } });
    for (const p of [this.a, this.b, this.c]) { p.clearUpdateRanges(); p.addUpdateRange(0, Math.max(4, count * 4)); p.needsUpdate = true; }
    this.count = count;
  }
  get bytes(): number { return this.room * GROUND_WORDS * 4; }
  dispose(): void { for (const g of [...this.nets.values(), ...this.casts.values()]) g.dispose(); }
}

/** What the pixel stage of a sheet knows. Everything arrives through varyings. */
export interface SheetPixel {
  place: N; out: N; bend: N;
  /** The same point on the plain block. */
  flat: N;
  cell: N; share: N; light: N; shade: N;
  /** 1 where the ground is drawn as the one body of the land (`body.ts`), 0 where somebody dug or built. */
  whole: N;
  /** Whole numbers, constant over a side: words 1, 6 and 7 of the record, then the face with what stands on it. */
  words: N; face: N; normal: N; tangent: N; bitangent: N; block: N; matter: N;
}

export interface GroundUniforms { form: N; eye: N; near: N; middle: N; slideFine: N; slideNear: N; slideMid: N; lumps: N; /** Half a pixel, in metres at one metre from the eye. */ pixel: N }

interface Slot { sides: Sides; open: number; mesh: THREE.Mesh; shadow: THREE.Mesh | null; leaves: LeafShadows | null; region: LandRegion; dirty: boolean; gap: number; lastUse: number; box: THREE.Box3; deep: THREE.Box3 }
const planes = new THREE.Frustum(), clip = new THREE.Matrix4(), box = new THREE.Box3();

/** Beyond this, buried sides (cave walls) are left out while the camera is outside. */
const DEEP = 60;
/** How far a side may reach from the middle of its cube: half of the cube, and what it may have moved. */
const OFF = 0.8 + BODY_MOST;

/** Whether a side of the one body looks away from the eye at all four corners. (x, y, z): from the eye to the side. */
function turnedAway(words: Uint32Array, at: number, x: number, y: number, z: number): boolean {
  const far = Math.hypot(x, y, z) * 0.35;
  for (let k = at + 8; k < at + 12; k++) {
    const w = words[k]; let a = ((w >>> 15) & 127) / 63 - 1, b = ((w >>> 22) & 127) / 63 - 1; const up = 1 - Math.abs(a) - Math.abs(b), under = Math.max(-up, 0); a -= a >= 0 ? under : -under; b -= b >= 0 ? under : -under;
    if (w >>> 29 && a * x + up * y + b * z < far * Math.hypot(a, up, b)) return false;
  }
  return true;
}

export class GroundSheets {
  readonly group = new THREE.Group();
  readonly shadows = new THREE.Group();
  /** `middle`: the place the near list was made around, `near`: its reach squared. */
  readonly nodes: GroundUniforms;
  private readonly patches = new Map(([8, 4, 2, 1] as const).map((k) => [k, patch(k)]));
  private readonly slots = new Map<string, Slot>();
  private readonly spare: Slot[] = [];
  private readonly pending: Slot[] = [];
  private readonly windows: { crop: ShadowWindow; sides: Sides }[] = [];
  private shadowWords = new Uint32Array(0);
  private frame = 0;
  private readonly lists: { fine: Sides; coarse: Sides; meshes: THREE.Mesh[]; words: Uint32Array[]; counts: number[] };
  private readonly origin = new THREE.Vector3();
  private readonly last = { x: 1e9, y: 0, z: 0, yaw: 0, pitch: 0, stamp: -1 };
  private reach: Reach;
  private stamp = -1;
  /** Any region changed since this was read last: shadows ask. */
  changed = true;
  /** Report changes even for rock and soil that have no construction mesh in the shadow scene. */
  rebuilt?: (x: number, z: number, size: number) => void;

  constructor(private readonly terrain: TerrainSource, q: QualityProfile, private readonly material: { near: THREE.Material; far: THREE.Material }, nodes: GroundUniforms, private readonly shadowMaterial: THREE.Material | null, private readonly leafMaterial?: THREE.Material) {
    this.reach = reachOf(q); this.nodes = nodes; this.group.name = "ground"; this.group.matrixAutoUpdate = this.shadows.matrixAutoUpdate = false;
    const fine = new Sides(this.patches, [8], [], 2048), coarse = new Sides(this.patches, [4], [], 4096);
    const meshes = [fine.nets.get(8)!, coarse.nets.get(4)!].map((g, i) => { const m = new THREE.Mesh(g, material.near); m.name = i ? "ground-near" : "ground-fine"; m.frustumCulled = false; m.renderOrder = -3; this.group.add(m); return m; });
    this.lists = { fine, coarse, meshes, words: [new Uint32Array(2048 * GROUND_WORDS), new Uint32Array(4096 * GROUND_WORDS)], counts: [0, 0] };
    this.tune(q);
    // One of each kind stands ready from the start, so that everything can be compiled before the first region is there.
    this.spare.push(this.slot());
  }

  tune(q: QualityProfile): void {
    this.reach = reachOf(q); const n = this.nodes, s = slidesOf(this.reach);
    n.near.value = this.reach.near ** 2; n.slideFine.value.set(...s.fine); n.slideNear.value.set(...s.near); n.slideMid.value.set(...s.mid); n.lumps.value.set(...s.lumps); this.last.x = 1e9;
  }

  private slot(): Slot {
    const sides = new Sides(this.patches, [2, 1], this.shadowMaterial ? [4, 2, 1] : [], 1024), mesh = new THREE.Mesh(sides.nets.get(2)!, this.material.far), shadow = this.shadowMaterial ? new THREE.Mesh(sides.casts.get(4)!, this.shadowMaterial) : null;
    for (const m of [mesh, shadow]) if (m) { m.name = "ground-region"; m.userData.sheet = true; m.frustumCulled = false; m.matrixAutoUpdate = m.matrixWorldAutoUpdate = false; m.visible = false; m.renderOrder = -2; }
    this.group.add(mesh); if (shadow) { shadow.layers.set(SHADOW_LAYER); this.shadows.add(shadow); }
    const leaves = this.leafMaterial ? new LeafShadows(this.leafMaterial) : null;
    if (leaves) this.shadows.add(leaves);
    return { sides, open: 0, mesh, shadow, leaves, region: null as unknown as LandRegion, dirty: true, gap: 0, lastUse: 0, box: new THREE.Box3(), deep: new THREE.Box3() };
  }

  /** Takes over regions that came, changed or went. */
  private follow(): void {
    if (this.stamp === this.terrain.stamp) return;
    this.stamp = this.terrain.stamp; this.changed = true;
    const here = new Set<string>();
    for (const r of this.terrain.land()) {
      if (!r.skin) continue;
      here.add(r.key); let s = this.slots.get(r.key);
      if (s && s.region.skin === r.skin) continue;
      if (!s) { s = this.spare.pop() ?? this.slot(); this.slots.set(r.key, s); }
      this.rebuilt?.(r.x, r.z, SIZE);
      s.region = r; s.dirty = true; s.open = r.skin.open;
      let lo = 255, hi = 0; for (let i = 0; i < r.skin.open * GROUND_WORDS; i += GROUND_WORDS) { const y = (r.skin.ground[i] >>> 10) & 255; if (y < lo) lo = y; if (y > hi) hi = y; }
      let dl = lo, dh = hi; for (let i = r.skin.open * GROUND_WORDS; i < r.skin.ground.length; i += GROUND_WORDS) { const y = (r.skin.ground[i] >>> 10) & 255; if (y < dl) dl = y; if (y > dh) dh = y; }
      s.box.min.set(r.x - WHOLE, lo - WHOLE, r.z - WHOLE); s.box.max.set(r.x + SIZE + WHOLE, hi + 1 + WHOLE, r.z + SIZE + WHOLE); s.deep.copy(s.box); s.deep.min.y = dl - WHOLE; s.deep.max.y = dh + 1 + WHOLE;
      s.leaves?.setLeaves(r.skin.leaves);
      for (const m of [s.mesh, s.shadow, s.leaves]) if (m) { m.position.set(r.x, 0, r.z); m.updateMatrix(); m.matrixWorld.copy(m.matrix); }
    }
    for (const [key, s] of this.slots) if (!here.has(key)) { this.slots.delete(key); s.mesh.visible = false; if (s.shadow) s.shadow.visible = false; if (s.leaves) s.leaves.visible = false; s.region = null as unknown as LandRegion; this.spare.push(s); }
  }

  /** The sky-facing prefix is enough for distant regions. The camera and the sun share an expanded region. */
  private upload(s: Slot, whole: boolean): void {
    if (whole) s.lastUse = this.frame;
    const words = s.region.skin!.ground, count = whole ? words.length / GROUND_WORDS : s.open;
    if (!s.dirty && count <= s.sides.count) return;
    // A shadow can need a cave before the eye does. Preserve the main draw's net and count if the buffer grows.
    const k = s.mesh.geometry === s.sides.nets.get(2) ? 2 : 1;
    s.sides.write(words, count, s.dirty); s.dirty = false;
    s.mesh.geometry = s.sides.nets.get(k)!;
  }

  /** Call once a frame before the shadow maps. */
  update(frame: FrameView, camera: THREE.PerspectiveCamera, viewDistance: number, inside: boolean): void {
    this.follow();
    const c = frame.camera, l = this.last, n = this.nodes;
    n.eye.value.copy(camera.position);
    const moved = l.stamp !== this.stamp || Math.abs(c.x - l.x) + Math.abs(c.y - l.y) + Math.abs(c.z - l.z) >= STEP;
    if (moved || Math.abs(c.yaw - l.yaw) > 0.05 || Math.abs(c.pitch - l.pitch) > 0.05) {
      if (moved) { l.x = c.x; l.y = c.y; l.z = c.z; l.stamp = this.stamp; (n.middle.value as THREE.Vector3).set(countedFrom(c.x), countedFrom(c.y), countedFrom(c.z)); }
      l.yaw = c.yaw; l.pitch = c.pitch; this.listNear(camera);
    }
    planes.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
    const at = camera.position, end = viewDistance - 4, near = Math.min(DEEP, end * 0.45), deep = inside ? end * 0.8 : near;
    this.frame++; this.pending.length = 0;
    let freed = false;
    for (const s of this.slots.values()) {
      const r = s.region, dx = Math.max(r.x - at.x, 0, at.x - r.x - SIZE), dz = Math.max(r.z - at.z, 0, at.z - r.z - SIZE);
      const gap = s.gap = Math.hypot(dx, dz), whole = gap < deep, visible = gap < end && planes.intersectsBox(whole ? s.deep : s.box);
      // A cave entrance can double the reach in one frame. Upload nearby walls immediately and
      // expand the visible, distant regions nearest first. Their daylight faces remain visible meanwhile.
      const later = whole && gap >= near && (s.dirty || s.sides.count * GROUND_WORDS < r.skin!.ground.length);
      if (later && visible) this.pending.push(s);
      if (!freed && gap > deep + 10 && this.frame - s.lastUse > 120 && s.sides.count > s.open + 1024) {
        s.dirty = true; freed = true;
      }
      this.upload(s, whole && !later);
      this.show(s, visible, whole && !later);
    }
    this.pending.sort((a, b) => a.gap - b.gap);
    for (let i = 0; i < Math.min(2, this.pending.length); i++) {
      const s = this.pending[i]; this.upload(s, true); this.show(s, true, true);
    }
  }

  private show(s: Slot, visible: boolean, whole: boolean): void {
    const count = whole ? s.sides.count : s.open;
    s.mesh.visible = visible && count > 0;
    if (!s.mesh.visible) return;
    const net = s.sides.nets.get(s.gap < this.reach.mid ? 2 : 1)!;
    net.instanceCount = count; s.mesh.geometry = net;
  }

  /** Lists the sides close by that can be seen. */
  private listNear(camera: THREE.PerspectiveCamera): void {
    const { near, fine } = this.reach, m = this.nodes.middle.value as THREE.Vector3, near2 = near * near, fine2 = fine * fine, L = this.lists, counts = L.counts; counts[0] = counts[1] = 0;
    const e = camera.matrixWorld.elements, fx = -e[8], fy = -e[9], fz = -e[10], rx = e[0], ry = e[1], rz = e[2], ux = e[4], uy = e[5], uz = e[6], px = camera.position.x, py = camera.position.y, pz = camera.position.z;
    const tanY = Math.tan((camera.fov * Math.PI) / 360) + 0.1, tanX = tanY * camera.aspect, sx = Math.hypot(1, tanX) * OFF, sy = Math.hypot(1, tanY) * OFF;
    const ox = Math.floor(m.x / SIZE) * SIZE, oz = Math.floor(m.z / SIZE) * SIZE;
    for (const s of this.slots.values()) {
      const r = s.region, gx = Math.max(r.x - m.x, 0, m.x - r.x - SIZE), gz = Math.max(r.z - m.z, 0, m.z - r.z - SIZE);
      if (gx * gx + gz * gz > near2) continue;
      const words = r.skin!.ground, tag = ((((r.x - ox) / SIZE + 8) << 23) | (((r.z - oz) / SIZE + 8) << 27)) >>> 0;
      for (let i = 0; i < words.length; i += GROUND_WORDS) {
        const w = words[i], x = r.x + (w & 31), y = (w >>> 10) & 255, z = r.z + ((w >>> 5) & 31), dx = x + 0.5 - m.x, dy = y + 0.5 - m.y, dz = z + 0.5 - m.z, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= near2) continue;
        const ex = x + 0.5 - px, ey = y + 0.5 - py, ez = z + 0.5 - pz, ahead = ex * fx + ey * fy + ez * fz;
        if (ahead < -OFF || Math.abs(ex * rx + ey * ry + ez * rz) - ahead * tanX > sx || Math.abs(ex * ux + ey * uy + ez * uz) - ahead * tanY > sy) continue;
        // Seen from behind, even where it bends. The one body of a hill turns its sides far away from those of the cubes.
        const f = (w >>> 18) & 7, behind = f === 0 ? ex + 0.5 : f === 1 ? 0.5 - ex : f === 2 ? ey + 0.5 : f === 3 ? 0.5 - ey : f === 4 ? ez + 0.5 : 0.5 - ez;
        if (behind > 1.4 && behind * behind > (ex * ex + ey * ey + ez * ez) * 0.92 && turnedAway(words, i, ex, ey, ez)) continue;
        const band = d2 < fine2 ? 0 : 1, at = counts[band]++ * GROUND_WORDS;
        let to = L.words[band]; if (at + GROUND_WORDS > to.length) { const more = new Uint32Array(to.length * 2); more.set(to); L.words[band] = to = more; }
        to[at] = ((w & 0x7fffff) | tag) >>> 0; for (let k = 1; k < GROUND_WORDS; k++) to[at + k] = words[i + k];
      }
    }
    [L.fine, L.coarse].forEach((b, i) => { b.write(L.words[i], counts[i]); const net = b.nets.get(i ? 4 : 8)!; net.instanceCount = counts[i]; L.meshes[i].geometry = net; L.meshes[i].visible = counts[i] > 0; L.meshes[i].position.set(ox, 0, oz); L.meshes[i].updateMatrix(); L.meshes[i].updateMatrixWorld(true); });
    this.origin.set(ox, 0, oz);
  }

  /** At most four regions are within 14 metres of a point on a 32 metre grid. */
  private closeShadow(s: Slot, index: number, camera: THREE.OrthographicCamera): THREE.InstancedBufferGeometry {
    const { crop, sides } = this.windows[index] ??= {
      crop: new ShadowWindow(), sides: new Sides(this.patches, [], [4], 1024),
    };
    const { x, z, skin } = s.region, words = skin!.ground;
    if (this.shadowWords.length < words.length) this.shadowWords = new Uint32Array(words.length);
    const count = crop.select(words, x, z, camera, this.shadowWords);
    // Only four windows exist. Keep their capacity as the player turns, or the moving crop can
    // repeatedly discard and recreate the same GPU buffers in a few frames.
    if (count >= 0) sides.write(this.shadowWords, count);
    const net = sides.casts.get(4)!;
    net.instanceCount = sides.count;
    return net;
  }

  /** Shows the regions that can throw a shadow onto a disc of `radius` around `center`, and hides the others. Returns how many. */
  castInto(center: THREE.Vector3, radius: number, light: THREE.Vector3, coarse = false, cubes = coarse, camera?: THREE.OrthographicCamera): number {
    let windows = 0;
    const right = new THREE.Vector3(Math.abs(light.y) > 0.99 ? 1 : 0, Math.abs(light.y) > 0.99 ? 0 : 1, 0).cross(light).normalize(), up = new THREE.Vector3().crossVectors(light, right), flat = Math.hypot(light.x, light.z) || 1; let n = 0;
    const inLight = (b: THREE.Box3) => {
      const cx = (b.min.x + b.max.x) / 2 - center.x, cy = (b.min.y + b.max.y) / 2 - center.y, cz = (b.min.z + b.max.z) / 2 - center.z, ex = (b.max.x - b.min.x) / 2, ey = (b.max.y - b.min.y) / 2, ez = (b.max.z - b.min.z) / 2;
      let on = Math.abs(light.x * cx + light.z * cz) - (Math.abs(light.x) * ex + Math.abs(light.z) * ez) <= (radius + 40) * flat;
      for (const a of [right, up]) if (Math.abs(a.x * cx + a.y * cy + a.z * cz) - (Math.abs(a.x) * ex + Math.abs(a.y) * ey + Math.abs(a.z) * ez) > radius) on = false;
      return on;
    };
    for (const s of this.slots.values()) {
      if (!s.shadow) continue;
      if (s.leaves) {
        const b = box.copy(s.box);
        b.min.y = s.region.minY; b.max.y = s.region.maxY;
        s.leaves.visible = cubes && s.leaves.geometry.instanceCount > 0 && inLight(b);
        if (s.leaves.visible) n++;
      }
      const b = s.box;
      s.shadow.visible = s.open > 0 && inLight(b);
      if (!s.shadow.visible) continue;
      const close = Math.hypot(Math.max(b.min.x - center.x, 0, center.x - b.max.x), Math.max(b.min.z - center.z, 0, center.z - b.max.z)) < 14;
      if (close && camera && !coarse) {
        const net = this.closeShadow(s, windows++, camera);
        s.shadow.geometry = net;
        if ((s.shadow.visible = net.instanceCount > 0)) n++;
        continue;
      }
      if (close) this.upload(s, true);
      const net = s.sides.casts.get(coarse ? 1 : close ? 4 : 2)!;
      net.instanceCount = close ? s.sides.count : s.open; s.shadow.geometry = net; n++;
    }
    return n;
  }

  get counts(): { sides: number; triangles: number; draws: number; bytes: number } {
    let triangles = this.lists.counts[0] * 128 + this.lists.counts[1] * 32, draws = this.lists.counts.filter((c) => c > 0).length, bytes = this.lists.fine.bytes + this.lists.coarse.bytes, sides = this.lists.counts[0] + this.lists.counts[1];
    for (const s of this.spare) bytes += s.sides.bytes + (s.leaves?.bytes ?? 0);
    for (const s of this.slots.values()) { bytes += s.sides.bytes + (s.leaves?.bytes ?? 0); if (!s.mesh.visible) continue; const g = s.mesh.geometry as THREE.InstancedBufferGeometry; draws++; sides += g.instanceCount; triangles += (g.instanceCount * g.index!.count) / 3; }
    for (const w of this.windows) bytes += w.sides.bytes;
    return { sides, triangles, draws, bytes };
  }
  /** For compiling before the first region: one mesh of every material. */
  warmObjects(): THREE.Mesh[] { return [this.lists.meshes[0], (this.spare[0] ?? [...this.slots.values()][0]).mesh]; }
  warmShadow(): THREE.Mesh[] { const s = this.spare[0] ?? [...this.slots.values()][0]; return s.shadow ? (s.leaves ? [s.shadow, s.leaves] : [s.shadow]) : []; }
  /** Release the GPU buffers together. The CPU copies and meshes can be used again on the first frame back. */
  sleep(): void {
    for (const s of [...this.slots.values(), ...this.spare]) { s.sides.rest(); s.leaves?.rest(); }
    const { fine, coarse, meshes } = this.lists;
    fine.rest(); coarse.rest();
    for (const w of this.windows) w.sides.rest();
    meshes[0].geometry = fine.nets.get(8)!; meshes[1].geometry = coarse.nets.get(4)!;
  }
  dispose(): void {
    for (const s of [...this.slots.values(), ...this.spare]) { s.sides.dispose(); s.leaves?.geometry.dispose(); }
    this.lists.fine.dispose(); this.lists.coarse.dispose();
    for (const w of this.windows) w.sides.dispose();
    for (const p of this.patches.values()) p.dispose();
    this.group.removeFromParent(); this.shadows.removeFromParent();
  }
}

export const groundUniforms = (): GroundUniforms => ({ form: uniform(1), eye: uniform(new THREE.Vector3()), near: uniform(900), middle: uniform(new THREE.Vector3(0, -9999, 0)), pixel: uniform(0.00065), slideFine: uniform(new THREE.Vector2(6, 9)), slideNear: uniform(new THREE.Vector2(16, 27)), slideMid: uniform(new THREE.Vector2(50, 69)), lumps: uniform(new THREE.Vector2(9, 22)) });

/**
 * Vertex stage of a sheet. `kind`: "near" for the lists, "far" for whole regions, which leave out what the lists hold, and
 * "shadow" for whole regions with nothing left out.
 */
export function sheetVertex(kind: "near" | "far" | "shadow", u: GroundUniforms): { local: N; clip: N; pixel: SheetPixel } {
  const hand = (type: string, name: string): N => shared(type, `v_ground${kind}${name}`);
  const vPlace = hand("vec4", "Place"), vOut = hand("vec4", "Out"), vFlat = hand("vec4", "Flat"), vCell = hand("vec4", "Cell"), vLight = hand("vec4", "Light");
  const local = Fn(() => {
    const a = attribute("skinA", "uvec4").toVar(), b = attribute("skinB", "uvec4").toVar(), body = cornersOf(attribute("skinC", "uvec4")), even = attribute("even", "vec2"), slide = attribute("slide", "vec4"), raw = positionGeometry.xy;
    const o = sideOf(a, b), base = modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xyz.toVar(), corner = base.add(o.cell).toVar();
    // Half of the sides run the other way round; those are walked backwards, so that every net shows its front.
    const turned = o.face.equal(int(0)).or(o.face.equal(int(2))).or(o.face.equal(int(5))).toVar(), along = (v: N): N => vec2(select(turned, v.x.oneMinus(), v.x), v.y);
    const row = mix(raw, even, u.form).toVar(), begun = along(row).toVar(), to = mix(slide.xy, slide.zw, u.form).toVar();
    // The middle row of the coarsest nets slides to one end. Which end is a matter of the place, not of the way a side is walked.
    const end = vec2(select(row.x.equal(0.5), to.x, along(to).x), to.y).toVar();
    const start = length(u.eye.sub(corner.add(onSide(o, begun.x, begun.y)))).toVar();
    const slid = (kind === "near" ? mix(smoothstep(u.slideFine.x, u.slideFine.y, start), smoothstep(u.slideNear.x, u.slideNear.y, start), positionGeometry.z) : smoothstep(u.slideMid.x, u.slideMid.y, start)).toVar();
    const st = mix(begun, end, slid).toVar(), inside = onSide(o, st.x, st.y).toVar(), at = corner.add(inside).toVar(), away = length(u.eye.sub(at)).toVar();
    const s = shapeSide(o, body, inside, at, st.x, st.y, u.form, away, kind === "near" ? u.lumps : null);
    const light4 = (w: N, from: number): N => vec4(bits(w, from + 12, 15), bits(w, from + 8, 15), bits(w, from + 4, 15), bits(w, from, 15)).div(15), level = (c: N[]): N => mix(mix(c[0], c[1], st.x), mix(c[3], c[2], st.x), st.y);
    vPlace.assign(vec4(s.place, s.bend)); // A coarse net has only the corners of a block to bend at, and would smear a worn edge over the whole side.
    const out = kind === "far" ? normalize(mix(s.out, o.normal, mix(float(0.82), slid.mul(0.5), u.form).mul(s.whole.oneMinus()))) : s.out;
    vOut.assign(vec4(out, level([0, 1, 2, 3].map((i) => float(bits(a.y, 10 + i * 2, 3)).div(3))))); vFlat.assign(vec4(at, st.x)); vCell.assign(vec4(corner.x.add(s.whole.mul(0.4)), corner.yz, st.y));
    vLight.assign(level([light4(a.z, 0), light4(a.z, 16), light4(a.w, 0), light4(a.w, 16)]));
    if (kind !== "far") return s.place.sub(base);
    // What the near lists hold is folded away here. Quarters on both sides, so that the two agree to the block.
    const d = corner.add(0.5).sub(u.middle).toVar();
    return select(dot(d, d).lessThan(u.near), vec3(0, -4000, 0), s.place).sub(base);
  })();

  // On a wall: whether the ground in front lies just one block lower, so that this is a bank and not a cliff. Read from the bare
  // words once more, for what the function above keeps in one place must not reach the pixel stage.
  const A = attribute("skinA", "uvec4"), B = attribute("skinB", "uvec4"), f = bits(A.x, 18, 7), odd = f.bitAnd(uint(1)), before = select(f.lessThan(uint(2)), uint(11).sub(odd.mul(uint(2))), uint(19).sub(odd.mul(uint(18))));
  const words = varying(uvec4(A.y, B.z, B.w, A.x.bitAnd(uint(0x7fffff)).bitOr(B.x.shiftRight(before).bitAnd(uint(1)).shiftLeft(uint(23)))), `v_ground${kind}Words`);
  const face = int(bits(words.w, 18, 7)), axis = face.shiftRight(int(1)), sign = float(1).sub(float(face.bitAnd(int(1))).mul(2));
  return {
    local, clip: cameraProjectionMatrix.mul(cameraViewMatrix).mul(modelWorldMatrix.mul(vec4(positionLocal, 1))),
    pixel: {
      place: vPlace.xyz, bend: vPlace.w, out: vOut.xyz, shade: vOut.w, flat: vFlat.xyz, share: vec2(vFlat.w, vCell.w), cell: vCell.xyz.add(0.5).floor(), whole: clamp(fract(vCell.x.add(0.5)).sub(0.5).mul(2.5), 0, 1), light: vLight, words, face,
      normal: vec3(float(axis.equal(int(0))), float(axis.equal(int(1))), float(axis.equal(int(2)))).mul(sign), tangent: select(axis.equal(int(0)), vec3(0, 0, 1), vec3(1, 0, 0)), bitangent: select(axis.equal(int(1)), vec3(0, 0, 1), vec3(0, 1, 0)),
      block: int(bits(words.x, 0, 1023)), matter: int(bits(words.x, 18, 31)),
    },
  };
}
