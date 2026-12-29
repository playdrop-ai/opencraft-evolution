/**
 * Crowns of trees: real leaves on their twigs. Every leaf block that touches the air owns 28 sprays, rooted inside it and
 * reaching out of the crown. Three metres off they give way to eight whole boughs, farther on to four: pictures of a branch of a metre
 * and a half with hundreds of leaves. A leaf stays as large as a leaf at any distance that way; sprays that grew to fill the crown looked
 * painted. The leaf cubes themselves are not drawn; far shadows still use them, where nobody can tell.
 *
 * A record knows which of the cells around it hold leaves, and three things follow from that. Where a bough may hang: its leaves
 * keep to their own block and a hand's breadth around it, less at corners and below, so a crown is round and uneven inside the
 * blocks it is made of, and none of it grows into a trunk or a wall. How much light is left: a leaf counts what lies between it
 * and the sun, and between it and the sky, so that a tree has a bright side, a dark side and depth. And where the trunk stands,
 * for the boughs to come out of it. What else tells one kind of tree from another is in `habit.ts`.
 *
 * Far off, where leaves run together, their clumps take over: `clumps.ts`. Phones go without.
 */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import type { FrameView } from "../../../../contract";
import { LEAF_WORDS } from "../../../../world/skin";
import { swayAt } from "../../../core/decode";
import { SHADOW_LAYER, type FrameNodes, type QualityProfile, type TerrainSource } from "../../../types";
import { cell } from "../cell";
import type { Stuff } from "../stuff";
import { useCell } from "../surface";
import {
  Discard, Fn, If, abs, attribute, cameraProjectionMatrix, cameraViewMatrix, clamp, cross, dot, exp, float, floor, fract, frontFacing, fwidth, hash33, int, ivec3, length, luminance, max, min, mix, modelWorldMatrix, normalize, pixelNoise, positionGeometry, positionLocal, pow, screenCoordinate, select, sign, sin, smoothstep, step, texture, uint, uniform, vec2, vec3, vec4, type N,
} from "../tsl";
import { CARD_CUT, CardTable } from "./cards";
import { Clumps } from "./clumps";
import { BLOW, through, windAt } from "./foliage";
import { LEVEL, MEAN, THROUGH, UNDERSIDE, WAX, ofTree } from "./habit";
import { bits } from "./shape";
import type { GroundUniforms } from "./sheets";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const shared = (type: string, name: string): N => (TSL as any).varyingProperty(type, name);

const PATCH = 4, PATCHES = 7, ALL = PATCH * PATCHES, SIZE = 32;
/** Sprays whose place a bough takes farther off, and metres over which they do so, one after the other. */
const BOUGHS = PATCH * 2, CHANGE = 2.4;
/** `half`: metres at which half of the sprays would be left, `most`: share of them close by (just under a whole number of patches, or the list drops one while its sprays are still in sight), `turn`: metres at which boughs begin to take over, `eight`: metres up to which there are eight and not four, `bent`: metres up to which all droop. */
interface Plan { half: number; most: number; turn: number; eight: number; bent: number; cast: number }
const PLAN: Record<string, Plan> = { high: { half: 30, most: 1, turn: 2.6, eight: 60, bent: 22, cast: 58 }, medium: { half: 17, most: 0.85, turn: 2.4, eight: 34, bent: 15, cast: 50 }, low: { half: 11, most: 0.57, turn: 2, eight: 20, bent: 10, cast: 40 }, phone: { half: 9, most: 0.5, turn: 1.8, eight: 14, bent: 7, cast: 34 }, phoneLow: { half: 6, most: 0.35, turn: 1.6, eight: 0, bent: 4, cast: 0 } };
const planOf = (q: QualityProfile): Plan => PLAN[q.mobile ? (q.tier === "low" ? "phoneLow" : "phone") : q.tier];

/**
 * Four cards. x across, y along the twig, z number. Where there is a line down the middle a card can be bulged, and has leaves for whoever sees it from the side.
 * Such a geometry holds the triangles of the flat cards first and those of the bulged ones after them, twice as many: `spread` picks which are drawn.
 */
function sprays(bends: number, across = 1): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry(), at: number[] = [], index: number[] = [], row = across + 1;
  for (let c = 0; c < PATCH; c++) for (let v = 0; v <= bends; v++) for (let u = 0; u <= across; u++) at.push(u / across, v / bends, c);
  for (let wide = across; wide >= 1; wide--) for (let c = 0; c < PATCH; c++) for (let v = 0; v < bends; v++) for (let u = 0; u < across; u += wide) { const p = (c * (bends + 1) + v) * row + u; index.push(p, p + wide, p + row + wide, p, p + row + wide, p + row); }
  g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3)); g.setIndex(index); g.instanceCount = 0; spread(g, bends, false); return g;
}
function spread(g: THREE.InstancedBufferGeometry, bends: number, bulged: boolean): void { const flat = PATCH * bends * 6; g.setDrawRange(bulged ? flat : 0, bulged ? flat * 2 : flat); }

/** Bits of the 27 cells around a leaf block (`skin.ts`) that lie on its six sides, in the order of the bits of its open sides: +x -x +y -y +z -z. */
const BESIDE = [14, 12, 16, 10, 22, 4] as const;
/** Metres the leaves of a bough may stand out over an open side of their block at the most, and how much of a card its leaves take, from its middle and as half widths. */
export const OUT = 0.36, BODY = { at: 0.57, along: 0.35, across: 0.37 } as const;
/** Leaf that light crosses on a metre through the crown of an oak, a birch and a spruce, in layers. */
const DENSE = [1.75, 1.1, 1.6] as const;
/** By how much a grove differs from the next, in red the most: a pale one is a warm one too. And the mean of the slow noise that says so, or all woods together would change. */
export const GROVE = [0.8, 0.65, 0.5] as const, GROVE_MEAN = 0.458;

export interface CrownDeps { nodes: FrameNodes; noise: THREE.Texture; terrain: TerrainSource; ground: GroundUniforms; stuff: Stuff; /** Where the light comes from. */ sun: N; /** Number of the picture, where pictures are averaged: leaves then end softly. */ frame: N | null }
const planes = new THREE.Frustum(), clip = new THREE.Matrix4(), box = new THREE.Box3();

export class Crowns {
  readonly meshes: THREE.Mesh[];
  /** The boughs, for the shadow maps around the eye. */
  readonly cast: THREE.Mesh;
  private readonly geometry: THREE.InstancedBufferGeometry[];
  private readonly rooms: THREE.InstancedBufferAttribute[];
  private readonly table: CardTable;
  private readonly plan: N = uniform(new THREE.Vector4(30, 1, 9, 46));
  /** Metres at which the bulge of the cards has gone, and at which they have grown straight along the twig. */
  private readonly bulge: N = uniform(new THREE.Vector2(20.2, 20.2));
  private readonly last = { x: 1e9, y: 0, z: 0, yaw: 0, pitch: 0, stamp: -1 };
  private readonly lastCast = { x: 1e9, z: 0, stamp: -1 };
  private readonly boxes = new WeakMap<Uint32Array, readonly [number, number]>();
  private readonly clumps: Clumps | null;
  private now: Plan;

  constructor(private readonly d: CrownDeps, q: QualityProfile) {
    this.now = planOf(q); this.clumps = q.mobile ? null : new Clumps(d.sun);
    this.table = new CardTable(d.stuff, {
      oak: { cards: ["oak_leaves"], mean: [0.064, 0.093, 0.027] }, birch: { cards: ["birch_leaves", "oak_leaves"], mean: [0.1, 0.125, 0.035] }, spruce: { cards: ["spruce_leaves", "oak_leaves"], mean: [0.032, 0.052, 0.024] },
      oakBough: { cards: ["oak_boughs"], mean: [0.064, 0.093, 0.027] }, birchBough: { cards: ["birch_boughs"], mean: [0.1, 0.125, 0.035] }, spruceBough: { cards: ["spruce_boughs"], mean: [0.032, 0.052, 0.024] },
    });
    this.geometry =[sprays(2, q.mobile ? 1 : 2), sprays(1), sprays(1)];
    this.rooms = this.geometry.map((_, i) => this.room(i, 1024));
    const m = this.material(), dark = this.shadow();
    this.meshes = [0, 1].map((i) => { const mesh = new THREE.Mesh(this.geometry[i], m); mesh.name = `real-crowns-${i}`; mesh.frustumCulled = false; return mesh; });
    this.cast = new THREE.Mesh(this.geometry[2], dark); this.cast.name = "real-crowns-cast"; this.cast.frustumCulled = false; this.cast.userData.sheet = true; this.cast.visible = false; this.cast.layers.set(SHADOW_LAYER);
    this.tune(q);
  }
  tune(q: QualityProfile): void {
    // Phones, and desktops that cannot keep up, have no triangles to spare for the bulge. A flat card must not be bulged: its two edges would only be pushed aside.
    const p = this.now = planOf(q), bulged = !q.mobile && q.tier !== "low"; spread(this.geometry[0], 2, bulged); this.bulge.value.set(bulged ? p.bent - 1.8 : 0.001, p.bent - 1.8);
    this.plan.value.set(p.half, p.most, p.turn, p.eight); this.last.stamp = this.lastCast.stamp = -1;
  }
  private room(i: number, count: number): THREE.InstancedBufferAttribute { const a = new THREE.InstancedBufferAttribute(new Uint32Array(count * 4), 4); this.geometry[i].setAttribute("leaf", a); return a; }

  private span(leaves: Uint32Array): readonly [number, number] {
    let s = this.boxes.get(leaves);
    if (!s) { let lo = 255, hi = 0; for (let i = 0; i < leaves.length; i += LEAF_WORDS) { const y = (leaves[i] >>> 10) & 255; if (y < lo) lo = y; if (y > hi) hi = y; } this.boxes.set(leaves, (s = [lo, hi])); }
    return s;
  }

  private fill(slot: number, rings: ({ leaves: Uint32Array; at: number; tag: number; k: number }[] | undefined)[], mesh: THREE.Mesh, ox: number, oz: number): void {
    let n = 0; for (const ring of rings) if (ring) for (const t of ring) n += t.k;
    if (n * 4 > this.rooms[slot].array.length) this.rooms[slot] = this.room(slot, Math.ceil(n * 1.4));
    const out = this.rooms[slot].array as Uint32Array; let o = 0;
    for (const ring of rings) if (ring) for (const { leaves, at, tag, k } of ring) for (let j = 0; j < k; j++, o += 4) { out[o] = leaves[at]; out[o + 1] = leaves[at + 1]; out[o + 2] = leaves[at + 2]; out[o + 3] = (leaves[at + 3] & 63) | tag | (j << 24); }
    const a = this.rooms[slot]; a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(4, n * 4)); a.needsUpdate = true;
    this.geometry[slot].instanceCount = n; mesh.visible = n > 0; mesh.position.set(ox, 0, oz); mesh.updateMatrix(); mesh.updateMatrixWorld(true);
  }

  update(frame: FrameView, camera: THREE.PerspectiveCamera, viewDistance: number): void {
    const c = frame.camera, l = this.last, p = this.now, stamp = this.d.terrain.stamp; this.clumps?.aim();
    if (l.stamp === stamp && Math.abs(c.x - l.x) + Math.abs(c.y - l.y) + Math.abs(c.z - l.z) < 0.7 && Math.abs(c.yaw - l.yaw) < 0.05 && Math.abs(c.pitch - l.pitch) < 0.05) return;
    Object.assign(l, { x: c.x, y: c.y, z: c.z, yaw: c.yaw, pitch: c.pitch, stamp });
    const e = camera.matrixWorld.elements, fx = -e[8], fy = -e[9], fz = -e[10], rx = e[0], ry = e[1], rz = e[2], ux = e[4], uy = e[5], uz = e[6], px = camera.position.x, py = camera.position.y, pz = camera.position.z;
    const tanY = Math.tan((camera.fov * Math.PI) / 360) + 0.1, tanX = tanY * camera.aspect, sx = Math.hypot(1, tanX) * 1.7, sy = Math.hypot(1, tanY) * 1.7, ox = Math.floor(px / SIZE) * SIZE, oz = Math.floor(pz / SIZE) * SIZE, end = viewDistance - 4;
    planes.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
    const near: { leaves: Uint32Array; at: number; tag: number; k: number }[][] = [], far: typeof near = [];
    for (const r of this.d.terrain.land()) {
      const leaves = r.skin?.leaves; if (!leaves?.length) continue;
      const gap = Math.hypot(Math.max(r.x - px, 0, px - r.x - SIZE), Math.max(r.z - pz, 0, pz - r.z - SIZE)); if (gap > end) continue;
      // The list outlives small turns of the head, so a region a little outside of the picture still counts.
      const [lo, hi] = this.span(leaves), wide = 2 + gap * 0.09; box.min.set(r.x - wide, lo - wide, r.z - wide); box.max.set(r.x + SIZE + wide, hi + 1 + wide, r.z + SIZE + wide); if (!planes.intersectsBox(box)) continue;
      const tag = (((r.x - ox) / SIZE + 8) << 16) | (((r.z - oz) / SIZE + 8) << 20);
      for (let i = 0; i < leaves.length; i += LEAF_WORDS) {
        const w = leaves[i], x = r.x + (w & 31) + 0.5 - px, y = ((w >>> 10) & 255) + 0.5 - py, z = r.z + ((w >>> 5) & 31) + 0.5 - pz, ahead = x * fx + y * fy + z * fz;
        if (ahead < -1.7 || Math.abs(x * rx + y * ry + z * rz) - ahead * tanX > sx || Math.abs(x * ux + y * uy + z * uz) - ahead * tanY > sy) continue;
        const away = Math.hypot(x, y, z), share = p.most / (1 + (Math.max(0, away - 0.7) / p.half) ** 2), boughs = away < p.eight + CHANGE + 1.5 ? BOUGHS / PATCH : 1, t = { leaves, at: i, tag, k: away < p.turn + CHANGE * 1.5 + 1.5 ? Math.max(boughs, Math.min(PATCHES, Math.ceil(share * PATCHES))) : boughs };
        if (away < p.bent) (near[Math.floor(away / 2)] ??= []).push(t); else (far[Math.min(60, Math.floor(away / 3))] ??= []).push(t);
      }
    }
    this.fill(0, near, this.meshes[0], ox, oz); this.fill(1, far, this.meshes[1], ox, oz);
  }

  /** Lists what can throw a shadow near the eye. Returns true when the maps have to be drawn anew. */
  listCast(x: number, z: number): boolean {
    const l = this.lastCast, stamp = this.d.terrain.stamp, end = this.now.cast;
    if (!end || (l.stamp === stamp && Math.hypot(x - l.x, z - l.z) < 4)) return false;
    Object.assign(l, { x, z, stamp });
    const ox = Math.floor(x / SIZE) * SIZE, oz = Math.floor(z / SIZE) * SIZE, all: { leaves: Uint32Array; at: number; tag: number; k: number }[] = [];
    for (const r of this.d.terrain.land()) {
      const leaves = r.skin?.leaves; if (!leaves?.length || Math.hypot(Math.max(r.x - x, 0, x - r.x - SIZE), Math.max(r.z - z, 0, z - r.z - SIZE)) > end) continue;
      const tag = (((r.x - ox) / SIZE + 8) << 16) | (((r.z - oz) / SIZE + 8) << 20);
      for (let i = 0; i < leaves.length; i += LEAF_WORDS) if (Math.hypot(r.x + (leaves[i] & 31) + 0.5 - x, r.z + ((leaves[i] >>> 5) & 31) + 0.5 - z) < end) all.push({ leaves, at: i, tag, k: 1 });
    }
    this.fill(2, [all], this.cast, ox, oz); this.cast.visible = false;
    return true;
  }

  /** Whether anything stands in that list. */
  get casts(): boolean { return this.geometry[2].instanceCount > 0; }

  /** Works out one spray or bough in the vertex step. `few`: four boughs at any distance, for shadows. */
  private spray(few: boolean, name: string): { local: N; clip: N; at: N; layer: N; out: N; side: N; way: N; light: N; more: N; tint: N; place: N; deep: N; /** Where the waves of `clumps.ts` stand, and how strong they are. */ wave: N; bulk: N } {
    const clumps = few ? null : this.clumps, v = (type: string, n: string): N => shared(type, `v${name}${n}`), vWave = clumps && v("vec4", "Wave"), vBulk = clumps && v("float", "Bulk"), vAt = v("vec4", "At"), vOut = v("vec4", "Out"), vSide = v("vec4", "Side"), vWay = v("vec4", "Way"), vLight = v("vec4", "Light"), vTint = v("vec4", "Tint"), vPlace = v("vec3", "Place"), vDeep = v("vec2", "Deep");
    const { ground, nodes, noise } = this.d;
    const local = Fn(() => {
      const a = attribute("leaf", "uvec4").toVar(), base = modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xyz.toVar(), kind = int(bits(a.x, 18, 3)).toVar(), thin = this.plan;
      const corner = base.add(vec3(float(bits(a.x, 0, 31)).add(float(bits(a.w, 16, 15)).sub(8).mul(32)), float(bits(a.x, 10, 255)), float(bits(a.x, 5, 31)).add(float(bits(a.w, 20, 15)).sub(8).mul(32)))).toVar(), middle = corner.add(0.5).toVar();
      const number = float(bits(a.w, 24, 7)).mul(PATCH).add(positionGeometry.z).toVar(), key = vec3(corner.x.add(8192), corner.y.mul(64).add(number), corner.z.add(8192)).add(0.5).toVar(), r = hash33(ivec3(key)).toVar(), s = hash33(ivec3(key.add(vec3(71, 40013, 7919)))).toVar(), q = hash33(ivec3(key.add(vec3(1171, 80021, 313)))).toVar();
      const way = normalize(vec3(float(bits(a.y, 16, 31)), float(bits(a.y, 21, 31)), float(bits(a.y, 26, 31))).div(15.5).sub(1).add(vec3(0, 1e-3, 0))).toVar(), spruce = kind.equal(int(3)).toVar(), birch = kind.equal(int(2)).toVar(), tree = float(kind).toVar();
      const away = length(ground.eye.sub(middle)).toVar(), share = thin.y.div(away.div(thin.x).mul(away.div(thin.x)).add(1)).toVar(), rank = number.add(s.z).div(ALL).toVar();
      // What lies on its six sides: air, leaves, or something solid, which is the trunk most of the time. `bare`: how many of all cells around hold air.
      const open = BESIDE.map((_, i) => float(bits(a.x, 20 + i, 1)).toVar()), leafy = BESIDE.map((i) => float(bits(a.z, i, 1)).toVar()), solid = open.map((o, i) => o.oneMinus().mul(leafy[i].oneMinus()).toVar()), bare = float(bits(a.w, 0, 63)).toVar();
      const pair = (list: N[], from: number): N => vec3(list[from], list[from + 2], list[from + 4]), off = pair(solid, 1).sub(pair(solid, 0)).toVar();
      // Metres past the place where this one changes. A spray shrinks away before it, and where a bough takes its place that grows behind it.
      // Boughs come first and the other sprays go after them, or a crown a few metres overhead would hang in shreds while neither is there in full.
      const past = away.sub(thin.z).sub(fract(s.z.mul(13.7)).mul(CHANGE).mul(select(number.lessThan(BOUGHS), float(0.4), float(1)))).sub(select(number.lessThan(BOUGHS), float(0), float(1.4))).toVar(), bough = few ? float(1) : step(0, past).mul(step(number, BOUGHS - 0.5)).toVar();
      const sprig = smoothstep(rank.mul(0.8), rank, share).mul(smoothstep(0, -1.6, past)), last = smoothstep(CHANGE, 0, away.sub(thin.w).sub(fract(s.z.mul(5.3)).mul(2))).toVar(), limb = smoothstep(-0.2, 1.8, past).mul(select(number.lessThan(PATCH), float(1), last));
      // A bough does not grow, it fills with leaves one by one: see the pixels.
      const grown = (few ? float(1) : mix(sprig, step(0.001, limb), bough)).toVar(), filled = (few ? float(1) : mix(float(1), limb, bough)).toVar(), size = mix(q.x.mul(0.4).add(0.82), q.x.mul(0.35).add(0.8).mul(last.mul(-0.2).add(1.2)), bough).toVar(), row = kind.sub(1).add(int(bough).mul(3)).toVar();

      // A low shrub, or a leaf left over: whoever has nearly nothing around it is smaller in all its parts.
      size.mulAssign(smoothstep(19, 24, bare).mul(-0.26).add(1));

      // Three more numbers of its own, and three that it shares with the other sprays of its patch, which grow on one twig.
      const form = fract(q.mul(vec3(37.7, 23.9, 51.3))).toVar(), twig = hash33(ivec3(vec3(corner.x.add(8192), corner.y.mul(64).add(float(bits(a.w, 24, 7))).add(48), corner.z.add(8192)).add(0.5))).toVar();

      // Rooted inside the block, leaning out of the crown and away from the trunk, each its own way. An oak lifts its boughs, a birch lets them hang,
      // those of a spruce lie on the air and slope down. Where there is wood or ground beside the block, every other bough is `held` by it: it starts on the bark and leads away.
      const held = bough.mul(clamp(dot(off, off), 0, 1)).toVar(), free = middle.add(mix(twig.yzx.mul(0.72).add(r.mul(0.34)).sub(0.53), r.sub(0.5).mul(0.8), bough)).sub(way.mul(mix(size.mul(0.2).add(0.02), size.mul(0.72), bough)));
      const root = mix(free, middle.sub(off.mul(0.54)).add(r.sub(0.5).mul(0.6).mul(abs(off).oneMinus())), held).toVar(), stray = mix(twig.mul(1.5).add(s.mul(0.75)).sub(1.125), s.sub(0.5).mul(mix(float(1.75), float(1.1), held)), bough);
      const dir = normalize(way.mul(mix(float(0.62), float(0.85), bough)).add(off.mul(mix(float(0.7), float(1.15), held))).add(stray).add(vec3(0, ofTree(tree, 0.16, -0.42, -0.3), 0))).toVar();
      dir.assign(select(spruce, normalize(vec3(dir.x, dir.y.mul(0.42).sub(0.14), dir.z)), dir));
      const lean = select(spruce, vec3(q.y.sub(0.5).mul(1.5), 1, q.z.sub(0.5).mul(1.5)), vec3(q.y.sub(0.5), q.z.sub(0.3), fract(q.y.mul(17.3)).sub(0.5))).toVar();
      // Every other bough of a leaf tree lies along the skin of the crown and shows its broad side to the outside. Those that reach out point at whoever stands before the
      // crown and are seen along their edge there: right in the middle of every tree, whatever side one came from, the bare trunk looked out as through a slit.
      // Those of a spruce hang down over the ends of the ones below, tip first, and cover its bare trunk. Those of a birch fall like a curtain where there is air below.
      const skin = bough.greaterThan(0.5).and(fract(number.mul(0.5)).greaterThan(0.25)).toVar(), along = normalize(cross(way, s.sub(0.5).add(vec3(0.01, 0.02, 0)))).toVar(), hung = float(spruce).toVar();
      dir.assign(select(skin, normalize(mix(along.add(way.mul(q.y.mul(0.5).sub(0.06))).add(vec3(0, ofTree(tree, 0.12, open[3].mul(-0.65).sub(0.5), 0.12), 0)), vec3(along.x.mul(0.45), -1, along.z.mul(0.45)).add(way.mul(vec3(0.6, 0, 0.6))), hung)), dir)); lean.assign(select(skin, mix(way, vec3(way.x, 0.25, way.z).add(vec3(1e-3, 0, 0)), hung).add(q.sub(0.5).mul(0.7)), lean));
      root.assign(select(skin, middle.add(r.sub(0.5).mul(0.7)).add(way.mul(0.12)).sub(dir.mul(size.mul(0.62))), root));
      // Half of them show their picture the other way round. All that follows goes by `side`, its relief and its front too, so nothing else has to know.
      const side = normalize(cross(dir, normalize(lean)).add(1e-4)).mul(step(0.5, form.y).mul(2).sub(1)).toVar(), plane = normalize(cross(side, dir)).toVar(), outward = select(dot(plane, way).lessThan(0), float(-1), float(1)).toVar(); plane.mulAssign(outward);
      // There are but four pictures of each tree. One bough is slim and the next broad, and each is bent a little to its own side (`bow`), so that no two have the same outline.
      const piece = this.table.piece(row, fract(s.x.mul(37.31).add(r.y))), u = positionGeometry.x, t = positionGeometry.y, w = piece.size.x.mul(size).mul(grown).mul(form.x.mul(0.2).add(0.88)).toVar(), h = piece.size.y.mul(size).mul(grown).mul(form.x.mul(-0.07).add(1)).toVar(), bow = w.mul(form.z.sub(0.5).mul(0.3)).toVar(), sag = h.mul(select(spruce, select(skin, float(0), float(0.2)), select(birch, float(0.26), float(0.13)))).toVar();
      // Cards farther off have no corners halfway along the twig. A bend grows straight before one is swapped for the other, or every bough would jump there.
      // Those for shadows never have such corners, but where a bough is rooted depends on its bend too, and its shadow has to start from the same place.
      const bends = smoothstep(this.bulge.y, this.bulge.y.mul(0.6), away).toVar(), curve = (x: N): N => mix(x, x.mul(x), bends);

      // ---- its leaves stay with their block. Over an open side they stand out by a hand's breadth, less where the crown turns a corner, and nowhere to one line: that takes the edges
      // off the cubes and the flat cut off the underside. Into other leaves they may reach, into wood and stone they may not.
      const lump: N = texture(noise, vec2(middle.x.add(middle.y.mul(0.37)).add(s.x.mul(0.8)), middle.z.sub(middle.y.mul(0.29)).add(s.y.mul(0.8))).mul(0.193)).level(0).toVar(), turned = smoothstep(12, 20, bare).toVar();
      const beyond = clamp(turned.mul(-0.36).add(0.27).add(lump.r.sub(0.5).mul(0.5)), -0.3, OUT - 0.06).toVar(), below = clamp(select(birch, lump.g.mul(0.5).sub(0.06), select(spruce, lump.g.mul(0.3).sub(0.08), lump.g.mul(-0.62).add(0.12))), -0.5, OUT - 0.06).toVar();
      const limit = (from: number): N => pair(open, from).mul(from ? vec3(beyond, below, beyond) : vec3(beyond, beyond.mul(0.8), beyond)).add(pair(leafy, from).mul(0.5)).add(pair(solid, from).mul(-0.02));
      const body = root.add(dir.mul(h.mul(BODY.at - 0.06))).add(side.mul(w.mul(piece.anchor.x.sub(0.5).negate()).add(bow.mul(curve(float(BODY.at)))))).sub(vec3(0, sag.mul(curve(float(BODY.at))), 0)).toVar(), half = abs(dir).mul(h.mul(BODY.along)).add(abs(side).mul(w.mul(BODY.across))).toVar();
      const least = corner.sub(limit(1)).add(half).toVar(), most = corner.add(1).add(limit(0)).sub(half).toVar(), centre = least.add(most).mul(0.5).toVar(), room = max(most.sub(least).mul(0.5), vec3(0)).toVar();
      root.addAssign(clamp(body, centre.sub(room), centre.add(room)).sub(body));

      // A picture seen along its own plane is a green blade in the air. It loses its leaves the more it stands like that, but keeps its size: a bough that drew back into the crown was seen to
      // shrink by everybody who walked past, and one that only got narrower was a green streak. A card that is bulged can be looked at from nearly all sides.
      const round = few ? float(0) : smoothstep(this.bulge.x, this.bulge.x.mul(0.6), away).toVar(), facing = few ? float(1) : abs(dot(plane, normalize(ground.eye.sub(root)))).toVar();
      if (!few) filled.mulAssign(smoothstep(mix(float(0.12), float(0.04), round), mix(float(0.4), float(0.24), round), facing));
      const spine = root.add(dir.mul(t.sub(0.06).mul(h))).add(side.mul(curve(t).mul(bow))).sub(vec3(0, 1, 0).mul(curve(t).mul(sag)));
      const place = spine.add(side.mul(u.sub(piece.anchor.x).mul(w))).toVar(), across = u.mul(2).sub(1).toVar();
      // Asked before the card is bulged: the bulge goes with the distance, and clumps would creep over the leaves of whoever walks.
      if (clumps) { vWave.assign(Clumps.wave(place, corner)); vBulk.assign(Clumps.strength(away, ground.pixel, facing, tree)); }
      if (!few) place.addAssign(plane.mul(w.mul(round).mul(across.mul(across).mul(-0.22).add(0.1))));
      const rest = place.toVar(); place.addAssign(swayAt(place, nodes.time, t.mul(0.9).add(0.25)));
      // Fronts of the wind that walk over the meadow go through the crowns as well. The shadow maps are drawn too seldom to follow them.
      const wind = few ? vec2(0) : windAt(noise, corner.xz, nodes.time).toVar();
      if (!few) {
        place.addAssign(vec3(BLOW[0], -0.15, BLOW[1]).mul(wind.x.mul(t.mul(0.05).add(0.02))));
        // Every bough swings from where it holds on, at its own pace. The swing goes from its place into the crown and back, never out of it. In a gust its two sides shiver by a centimetre or two, those of a birch most of all.
        // Both go by its size, or a spray that has shrunk away would get a width again from its shiver.
        const beat = sin(nodes.time.mul(form.z.mul(0.7).add(ofTree(tree, 1.1, 1.5, 0.8))).add(form.y.mul(6.283))).mul(0.5).sub(0.5), press = beat.mul(curve(t)).mul(wind.x.mul(0.7).add(0.3)).mul(ofTree(tree, 0.045, 0.065, 0.03));
        place.addAssign(plane.mul(press.add(across.mul(t).mul(wind.y).mul(ofTree(tree, 0.01, 0.018, 0.004))).mul(grown)));
      }
      const ball = normalize(rest.sub(middle.sub(way.mul(1.15)))).toVar(), broad: N = texture(noise, corner.xz.mul(0.021).add(corner.y.mul(0.003))).level(0).toVar();

      // ---- how much of the crown lies between this point and the light: steps of a foot through the cells that are known, the first one inside of the bough itself.
      const leafAt = (c: N): N => { const known = step(max(max(abs(c.x), abs(c.y)), abs(c.z)), 1.5), i = int(clamp(c.x.add(1).add(c.y.add(1).mul(3)).add(c.z.add(1).mul(9)), 0, 26)); return float(a.z.shiftRight(uint(i)).bitAnd(uint(1))).mul(known); };
      // Toward the sky a sample always lies in the same cell. The sun moves, and with hard borders a bough would brighten or darken in one step whenever a sample
      // has crossed one: there leaf thins out toward the border of its cell.
      const still = (p: N): N => leafAt(floor(p.sub(corner)).toVar()), moving = (p: N): N => {
        const at = p.sub(middle).toVar(), c = floor(at).toVar(), k = smoothstep(0.2, 0.8, at.sub(c)).toVar(), beam = (y: number, z: number): N => mix(leafAt(c.add(vec3(0, y, z))), leafAt(c.add(vec3(1, y, z))), k.x);
        return mix(mix(beam(0, 0), beam(1, 0), k.y), mix(beam(0, 1), beam(1, 1), k.y), k.z);
      };
      const thick = select(spruce, float(DENSE[2]), select(birch, float(DENSE[1]), float(DENSE[0]))).toVar(), start = q.x.mul(0.2).add(0.1).toVar(), sum = (leaves: (p: N) => N, dir2: N, steps: number, far: number): N => Array.from({ length: steps }, (_, i) => leaves(rest.add(dir2.mul(start.add(i * far))))).reduce((x: N, y: N) => x.add(y)).mul(thick.mul(far));
      const sunny = few ? float(1) : through(sum(moving, this.d.sun, 5, 0.33)).toVar(), airy = few ? float(1) : through(sum(still, normalize(vec3(way.x.mul(0.6), 1, way.z.mul(0.6))), 3, 0.45).mul(0.75)).toVar();
      // Wood and ground take up to half of the sky from what grows close to them.
      if (!few) { const from = rest.sub(corner).toVar(), near = dot(pair(solid, 1), smoothstep(0.32, 0, from)).add(dot(pair(solid, 0), smoothstep(0.32, 0, from.oneMinus()))); airy.mulAssign(clamp(near, 0, 1).mul(-0.5).add(1)); }

      // A bough is no flat board: its leaves look out from its middle to all sides, and in a gust they turn and glitter.
      const shiver = few ? float(0) : wind.y.mul(ofTree(tree, 0.1, 0.2, 0.03));
      const fan = normalize(plane.add(side.mul(u.sub(0.5).mul(1.1).add(shiver))).add(dir.mul(t.sub(0.5).mul(0.8)))).toVar(), outer = clamp(dot(rest.sub(middle), way).mul(0.75).add(mix(float(0.62), float(0.55), bough)), 0, 1).toVar();
      const sheet = this.table.sheet(row).toVar(); vAt.assign(vec4(CardTable.on(piece.uv, vec2(u, t)), sheet.x, sheet.z.mul(filled.mul(0.5).add(0.5)))); vOut.assign(vec4(fan, outer)); vSide.assign(vec4(side, float(kind).mul(outward))); vWay.assign(vec4(ball, away)); vLight.assign(vec4(float(bits(a.y, 12, 15)), float(bits(a.y, 8, 15)), float(bits(a.y, 4, 15)), float(bits(a.y, 0, 15))).div(15));
      // Every tree has its own green, every bough a little of one, with fresh leaves at its end. One in sixty has begun to turn. A spruce is blue beside an oak, a birch bright.
      // How bright they are differs little: a card that stands out from the next is seen as a card. Leaf differs from leaf instead, see the pixels, and clump from clump as far as those are seen: there cards keep half of it.
      const calm = clumps ? Clumps.strength(away, ground.pixel, float(1), tree).mul(-0.5).add(1).toVar() : float(1);
      const snow = float(bits(a.x, 26, 1)).mul(smoothstep(0.1, 0.55, way.y.add(r.y.sub(0.5).mul(0.5)))).toVar(), own = broad.r.mul(0.6).add(q.z.sub(0.5).mul(calm.mul(0.4))).add(0.2).toVar();
      const tint = select(spruce, mix(vec3(0.76, 1.02, 1.2), vec3(1.06, 1.3, 1.32), own), select(birch, mix(vec3(1.02, 1.18, 0.74), vec3(1.5, 1.42, 0.8), own), mix(vec3(0.82, 1.03, 0.8), vec3(1.36, 1.3, 0.82), own))).mul(r.z.sub(0.5).mul(calm.mul(0.28)).add(1)).toVar();
      tint.mulAssign(mix(vec3(0.84, 0.88, 0.94), vec3(1.12, 1.1, 0.92), smoothstep(0.3, 0.95, outer.mul(0.7).add(t.mul(0.3))))); tint.mulAssign(select(spruce.not().and(fract(q.y.mul(31.7)).greaterThan(0.984)), vec3(1.34, 1.08, 0.74), vec3(1)));
      // The noise knows whole groves only: the cards of a crown all agree, and none of them stands out.
      tint.mulAssign(broad.a.sub(GROVE_MEAN).mul(vec3(...GROVE)).add(1));
      vTint.assign(vec4(this.table.tint(row).mul(tint), snow)); vDeep.assign(vec2(sunny, airy));
      vPlace.assign(place); return place.sub(base);
    })();
    return { local, clip: cameraProjectionMatrix.mul(cameraViewMatrix.mul(modelWorldMatrix.mul(vec4(positionLocal, 1))).add(vec4(0, 0, few ? -0.4 : 0, 0))), at: vAt.xy, layer: vAt.z, more: vAt.w, out: vOut, side: vSide, way: vWay, light: vLight, tint: vTint, place: vPlace, deep: vDeep, wave: vWave, bulk: vBulk };
  }

  private material(): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial(), s = this.spray(false, "Crown"); m.name = "real-crowns"; m.side = THREE.DoubleSide; m.fog = false;
    m.positionNode = s.local; m.vertexNode = s.clip;
    const lets = ofTree(abs(s.side.w), ...THROUGH); m.userData.through = [lets.x, lets.y, lets.z];
    m.colorNode = Fn(() => {
      const { frame } = this.d, crisp = frame ? 1 : 0, c: N = this.table.colour(s.layer.add(0.5), s.at, crisp).toVar(), f: N = this.table.surface(s.layer.add(0.5), s.at, crisp).toVar();
      // A leaf ends within one point of the picture. Each picture draws or leaves out such a point by its share, and their average has soft edges; the leaf itself stands still.
      const cover = c.w.sub(CARD_CUT).div(max(fwidth(c.w), 0.05)).add(0.5).toVar();
      Discard((frame ? cover.lessThan(pixelNoise(screenCoordinate.xy, frame).mul(0.96).add(0.02)) : c.w.lessThan(CARD_CUT)).or(s.more.lessThan(0.5)));
      If(s.more.lessThan(0.999), () => { Discard(s.more.mul(2.04).sub(1.02).lessThan(smoothstep(0.2, 0.8, texture(this.d.noise, s.at.mul(1.7)).level(0).b))); });
      const n = f.xy.mul(2).sub(1).toVar(), front = select(frontFacing, float(1), float(-1)).mul(sign(s.side.w)).toVar(), out =normalize(s.out.xyz).mul(front).toVar(), side = normalize(s.side.xyz).toVar(), up = normalize(cross(out, side)).toVar(), ball = normalize(s.way.xyz).toVar();
      // `up` runs along the twig on the side that is seen, whichever way the card was turned to face out of the crown.
      const leaf = normalize(out.add(side.mul(n.x)).add(up.mul(n.y).mul(front).mul(sign(s.side.w)))).toVar(), away = s.way.w;
      // Close by each leaf turns its own way; far off a crown is one soft mass with a bright and a dark side, and each clump of it is one again.
      // A rough side catches as much sun as an even one of the same outline. A bent normal that is cut back to a length of one would lose some of it, and `long` gives that back.
      const clump = this.clumps?.light(s.wave, s.bulk), soft = normalize(mix(leaf, ball, smoothstep(3, 28, away).mul(0.46).add(0.16))), bent = clump && soft.sub(clump.lean).toVar(), long = bent && length(bent).toVar();
      cell.normal.assign(bent ? bent.div(max(long, 1e-3)) : soft); cell.face.assign(ball);
      const open = f.w.mul(0.7).add(0.3).mul(s.out.w.mul(0.45).add(0.55)).mul(s.deep.y.mul(0.72).add(0.28));
      cell.sky.assign(s.light.x); cell.lamp.assign(s.light.yzw); cell.open.assign(clump ? min(open.mul(clump.sky), 1) : open);
      // The sun is lost leaf by leaf on its way into a crown, and not at one border. What comes through the leaves above is lost with it, but a leaf without snow is
      // never as dense as wood: below three tenths the shadow maps would take it for that. No leaf lets through more than it can, and what lies under snow leaves its clump out of that: snow takes most of it already.
      // The outermost clumps may get a fifth more than the mean of an open crown, or the sun would lose its highlights right where it falls the fullest.
      const sunny = (clump ? min(s.deep.x.mul(clump.sun), 1.2) : s.deep.x).mul(0.86).add(0.14).toVar(), most = f.z.mul(0.95).toVar(), lets = most.mul((clump ? s.deep.x.mul(0.86).add(0.14) : sunny).mul(0.55).add(0.45));
      cell.relief.assign(sunny.mul(exp(s.out.w.oneMinus().mul(-0.45))).mul(f.w.mul(0.3).add(0.78)).mul(long ? min(long, 1.3) : 1)); cell.thin.assign(max(clump ? min(lets.mul(mix(clump.sun.mul(0.8).add(0.2), float(1), min(s.tint.w.mul(2), 1))), most) : lets, most.min(0.3)));
      cell.metal.assign(0); cell.glow.assign(vec3(0)); cell.spark.assign(0);
      // Snow lies on what faces up, in the hollows of the spray first.
      const white = s.tint.w.mul(smoothstep(0.12, 0.42, out.y.mul(front).abs().add(f.w.oneMinus().mul(0.35)).sub(n.x.abs().mul(0.2)))).mul(select(out.y.greaterThan(0), float(1), float(0.25))).toVar(); cell.thin.mulAssign(white.mul(0.7).oneMinus());
      // The picture of a leaf was taken in flat light: its veins, its darker base and its paler underside are brought out again here.
      // Pale leaves are young ones, and yellower than the old. Far off the picture has run together into its mean, and no crown takes on another colour by it.
      const tree = abs(s.side.w).toVar(), tone = luminance(c.xyz).toVar(), young = smoothstep(0.45, 1.7, tone.div(ofTree(tree, ...MEAN))).toVar(), under = smoothstep(0.05, -0.35, out.y).toVar();
      c.xyz.mulAssign(pow(clamp(tone.div(ofTree(tree, ...LEVEL)), 0.15, 3), 0.55)); c.xyz.mulAssign(mix(vec3(0.92, 0.98, 1.08), vec3(1.12, 1.04, 0.84), young));
      // The underside is duller, except where the sun stands behind the leaf: what comes through has the full colour of the leaf.
      const behind = smoothstep(0.05, 0.6, dot(leaf, this.d.sun).negate()).mul(sunny);
      c.xyz.assign(mix(c.xyz, vec3(luminance(c.xyz)).mul(ofTree(tree, ...UNDERSIDE)), under.mul(behind.mul(-0.8).add(1)).mul(0.55))); if (clump) c.xyz.mulAssign(clump.hue);
      // Close by the upper side of a leaf has the soft shine of wax. Snow has none, and neither has a crown far off, where single leaves would only flicker.
      cell.rough.assign(max(mix(mix(ofTree(tree, ...WAX), float(0.74), under), float(0.82), smoothstep(4, 32, away)), white.mul(0.82)));
      return vec4(max(mix(c.xyz.mul(s.tint.xyz), vec3(0.6, 0.63, 0.68), white), vec3(0.002)), 1);
    })();
    useCell(m, this.d.nodes); return m;
  }
  /**
   * Gaps between the leaves of a whole wood, as spots of light on the ground, many small ones and a few wide ones, none of them quite round: one pattern for all heights, laid along the light, so
   * that a gap is open from top to bottom. Leaves that each cut their own holes would close those of the next.
   * `coarse`: for whole cubes of leaves, which also lose their straight edges.
   */
  gap(at: N, coarse = false): N {
    const sun = this.d.sun, straight = at.xz.sub(sun.xz.mul(at.y.sub(52).div(max(sun.y, 0.25)))).toVar(), wide = texture(this.d.noise, straight.mul(0.043)).level(0).r.toVar(), torn: N = texture(this.d.noise, straight.mul(0.24)).level(0);
    const flat = straight.add(torn.rb.sub(0.5).mul(1.15)).toVar();
    // Two sizes of them, each leaving out every other place, or the eye would find the squares they were dealt out by.
    const [large, small] = ([[1.27, 77, 0.34], [0.71, 191, 0.25]] as const).map(([size, salt, most]): N => {
      const p = flat.div(size).toVar(), own = p.floor().toVar(), r = hash33(ivec3(vec3(own.x.add(8192), salt, own.y.add(8192)))).toVar(), own2 = fract(r.z.mul(7.7)), grown = own2.mul(own2).mul(0.85).add(0.28).mul(most);
      return r.z.lessThan(smoothstep(0.3, 0.7, wide).mul(0.5).add(0.32)).and(length(fract(p).sub(r.xy.mul(0.44).add(0.28))).lessThan(grown));
    });
    return coarse ? large.or(small).or(torn.g.mul(0.62).add(texture(this.d.noise, straight.mul(0.09)).level(0).b.mul(0.38)).lessThan(0.4)) : large.or(small);
  }
  private shadow(): THREE.NodeMaterial {
    const m = new THREE.NodeMaterial(), s = this.spray(true, "CrownCast"); m.name = "real-crowns-shadow"; m.side = THREE.DoubleSide; m.lights = m.fog = false; m.colorWrite = false; m.positionNode = s.local; m.vertexNode = s.clip; m.colorNode = vec4(0, 0, 0, 1);
    m.maskNode = this.table.colour(s.layer.add(0.5), s.at).w.greaterThan(CARD_CUT).and(s.more.greaterThan(0.5)).and(this.gap(s.place).not()); return m;
  }

  get triangles(): number { return this.meshes.reduce((n, m, i) => n + (m.visible ? (this.geometry[i].drawRange.count / 3) * this.geometry[i].instanceCount : 0), 0); }
  dispose(): void { for (const g of this.geometry) g.dispose(); (this.meshes[0].material as THREE.Material).dispose(); (this.cast.material as THREE.Material).dispose(); this.table.dispose(); for (const m of [...this.meshes, this.cast]) m.removeFromParent(); }
}
