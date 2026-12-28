/**
 * Crowns of trees: real leaves on their twigs. Every leaf block that touches the air owns 28 sprays, rooted inside it and
 * reaching out of the crown. Three metres off they give way to eight whole boughs, farther on to four: pictures of a branch of a metre
 * and a half with hundreds of leaves. A leaf stays as large as a leaf at any distance that way; sprays that grew to fill the crown looked
 * painted. The leaf cubes themselves are not drawn; far shadows still use them, where nobody can tell.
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
  Discard, Fn, If, abs, attribute, cameraProjectionMatrix, cameraViewMatrix, clamp, cross, dot, exp, float, fract, frontFacing, hash33, int, ivec3, length, luminance, max, mix, modelWorldMatrix, normalize, pixelNoise, positionGeometry, positionLocal, pow, screenCoordinate, select, smoothstep, step, texture, uniform, vec2, vec3, vec4, type N,
} from "../tsl";
import { CARD_CUT, CardTable } from "./cards";
import { bits } from "./shape";
import type { GroundUniforms } from "./sheets";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const shared = (type: string, name: string): N => (TSL as any).varyingProperty(type, name);

const PATCH = 4, PATCHES = 7, ALL = PATCH * PATCHES, SIZE = 32;
/** Sprays whose place a bough takes farther off, and metres over which they do so, one after the other. */
const BOUGHS = PATCH * 2, CHANGE = 2.4;
/** `half`: metres at which half of the sprays would be left, `most`: share of them close by, `turn`: metres at which boughs begin to take over, `eight`: metres up to which there are eight and not four, `bent`: metres up to which all droop. */
interface Plan { half: number; most: number; turn: number; eight: number; bent: number; cast: number }
const PLAN: Record<string, Plan> = { high: { half: 30, most: 1, turn: 2.6, eight: 60, bent: 22, cast: 58 }, medium: { half: 17, most: 0.85, turn: 2.4, eight: 34, bent: 15, cast: 50 }, low: { half: 11, most: 0.6, turn: 2, eight: 20, bent: 10, cast: 40 }, phone: { half: 9, most: 0.5, turn: 1.8, eight: 14, bent: 7, cast: 34 }, phoneLow: { half: 6, most: 0.35, turn: 1.6, eight: 0, bent: 4, cast: 0 } };
const planOf = (q: QualityProfile): Plan => PLAN[q.mobile ? (q.tier === "low" ? "phoneLow" : "phone") : q.tier];

function sprays(bends: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry(), at: number[] = [], index: number[] = [];
  for (let c = 0; c < PATCH; c++) for (let v = 0; v <= bends; v++) { at.push(0, v / bends, c, 1, v / bends, c); if (v < bends) { const p = (c * (bends + 1) + v) * 2; index.push(p, p + 1, p + 3, p, p + 3, p + 2); } }
  g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3)); g.setIndex(index); g.instanceCount = 0; return g;
}

export interface CrownDeps { nodes: FrameNodes; noise: THREE.Texture; terrain: TerrainSource; ground: GroundUniforms; stuff: Stuff; /** Where the light comes from. */ sun: N; /** Number of the picture, where pictures are averaged: leaves then end softly. */ frame: N | null }
const planes = new THREE.Frustum(), clip = new THREE.Matrix4(), box = new THREE.Box3();

export class Crowns {
  readonly meshes: THREE.Mesh[];
  /** The boughs, for the shadow maps around the eye. */
  readonly cast: THREE.Mesh;
  private readonly geometry = [sprays(2), sprays(1), sprays(1)];
  private readonly rooms: THREE.InstancedBufferAttribute[];
  private readonly table: CardTable;
  private readonly plan: N = uniform(new THREE.Vector4(30, 1, 9, 46));
  private readonly last = { x: 1e9, y: 0, z: 0, yaw: 0, pitch: 0, stamp: -1 };
  private readonly lastCast = { x: 1e9, z: 0, stamp: -1 };
  private readonly boxes = new WeakMap<Uint32Array, readonly [number, number]>();
  private now: Plan;

  constructor(private readonly d: CrownDeps, q: QualityProfile) {
    this.now = planOf(q);
    this.table = new CardTable(d.stuff, {
      oak: { cards: ["oak_leaves"], mean: [0.064, 0.093, 0.027] }, birch: { cards: ["birch_leaves", "oak_leaves"], mean: [0.1, 0.125, 0.035] }, spruce: { cards: ["spruce_leaves", "oak_leaves"], mean: [0.032, 0.052, 0.024] },
      oakBough: { cards: ["oak_boughs"], mean: [0.064, 0.093, 0.027] }, birchBough: { cards: ["birch_boughs"], mean: [0.1, 0.125, 0.035] }, spruceBough: { cards: ["spruce_boughs"], mean: [0.032, 0.052, 0.024] },
    });
    this.rooms = this.geometry.map((_, i) => this.room(i, 1024));
    const m = this.material(), dark = this.shadow();
    this.meshes = [0, 1].map((i) => { const mesh = new THREE.Mesh(this.geometry[i], m); mesh.name = `real-crowns-${i}`; mesh.frustumCulled = false; return mesh; });
    this.cast = new THREE.Mesh(this.geometry[2], dark); this.cast.name = "real-crowns-cast"; this.cast.frustumCulled = false; this.cast.userData.sheet = true; this.cast.visible = false; this.cast.layers.set(SHADOW_LAYER);
    this.tune(q);
  }
  tune(q: QualityProfile): void { const p = this.now = planOf(q); this.plan.value.set(p.half, p.most, p.turn, p.eight); this.last.stamp = this.lastCast.stamp = -1; }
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
    const c = frame.camera, l = this.last, p = this.now, stamp = this.d.terrain.stamp;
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
  private spray(few: boolean, name: string): { local: N; clip: N; at: N; layer: N; out: N; side: N; way: N; light: N; more: N; tint: N; place: N } {
    const v = (type: string, n: string): N => shared(type, `v${name}${n}`), vAt = v("vec4", "At"), vOut = v("vec4", "Out"), vSide = v("vec4", "Side"), vWay = v("vec4", "Way"), vLight = v("vec4", "Light"), vTint = v("vec4", "Tint"), vPlace = v("vec3", "Place");
    const { ground, nodes, noise } = this.d;
    const local = Fn(() => {
      const a = attribute("leaf", "uvec4").toVar(), base = modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xyz.toVar(), kind = int(bits(a.x, 18, 3)).toVar(), thin = this.plan;
      const corner = base.add(vec3(float(bits(a.x, 0, 31)).add(float(bits(a.w, 16, 15)).sub(8).mul(32)), float(bits(a.x, 10, 255)), float(bits(a.x, 5, 31)).add(float(bits(a.w, 20, 15)).sub(8).mul(32)))).toVar(), middle = corner.add(0.5).toVar();
      const number = float(bits(a.w, 24, 3)).mul(PATCH).add(positionGeometry.z).toVar(), key = vec3(corner.x.add(8192), corner.y.mul(64).add(number), corner.z.add(8192)).add(0.5).toVar(), r = hash33(ivec3(key)).toVar(), s = hash33(ivec3(key.add(vec3(71, 40013, 7919)))).toVar(), q = hash33(ivec3(key.add(vec3(1171, 80021, 313)))).toVar();
      const way = normalize(vec3(float(bits(a.y, 16, 31)), float(bits(a.y, 21, 31)), float(bits(a.y, 26, 31))).div(15.5).sub(1).add(vec3(0, 1e-3, 0))).toVar(), spruce = kind.equal(int(3)).toVar();
      const away = length(ground.eye.sub(middle)).toVar(), share = thin.y.div(away.div(thin.x).mul(away.div(thin.x)).add(1)).toVar(), rank = number.add(s.z).div(ALL).toVar();
      // Metres past the place where this one changes. A spray shrinks away before it, and where a bough takes its place that grows behind it.
      // Boughs come first and the other sprays go after them, or a crown a few metres overhead would hang in shreds while neither is there in full.
      const past = away.sub(thin.z).sub(fract(s.z.mul(13.7)).mul(CHANGE).mul(select(number.lessThan(BOUGHS), float(0.4), float(1)))).sub(select(number.lessThan(BOUGHS), float(0), float(1.4))).toVar(), bough = few ? float(1) : step(0, past).mul(step(number, BOUGHS - 0.5)).toVar();
      const sprig = smoothstep(rank.mul(0.8), rank, share).mul(smoothstep(0, -1.6, past)), last = smoothstep(CHANGE, 0, away.sub(thin.w).sub(fract(s.z.mul(5.3)).mul(2))).toVar(), limb = smoothstep(-0.2, 1.8, past).mul(select(number.lessThan(PATCH), float(1), last));
      // A bough does not grow, it fills with leaves one by one: see the pixels.
      const grown = (few ? float(1) : mix(sprig, step(0.001, limb), bough)).toVar(), filled = (few ? float(1) : mix(float(1), limb, bough)).toVar(), size = mix(q.x.mul(0.4).add(0.82), q.x.mul(0.35).add(0.8).mul(last.mul(-0.2).add(1.2)), bough).toVar(), row = kind.sub(1).add(int(bough).mul(3)).toVar();

      // Rooted inside the block, leaning out of the crown, each its own way. Boughs of a spruce lie flat and hang at their ends.
      const root = middle.add(r.sub(0.5).mul(0.8)).sub(way.mul(mix(size.mul(0.2).add(0.02), size.mul(0.72), bough))).toVar(), dir = normalize(way.mul(mix(float(0.62), float(0.85), bough)).add(s.sub(0.5).mul(1.75)).add(select(spruce, vec3(0, -0.16, 0), vec3(0, 0.16, 0)))).toVar();
      dir.assign(select(spruce, normalize(vec3(dir.x, dir.y.mul(0.35), dir.z)), dir));
      const lean = select(spruce, vec3(q.y.sub(0.5).mul(0.5), 1, q.z.sub(0.5).mul(0.5)), vec3(q.y.sub(0.5), q.z.sub(0.3), fract(q.y.mul(17.3)).sub(0.5))).toVar();
      // Every other bough of a leaf tree lies along the skin of the crown and shows its broad side to the outside. Those that reach out point at whoever stands before the
      // crown and are seen along their edge there: right in the middle of every tree, whatever side one came from, the bare trunk looked out as through a slit.
      const skin = bough.greaterThan(0.5).and(spruce.not()).and(fract(number.mul(0.5)).greaterThan(0.25)).toVar(), along = normalize(cross(way, s.sub(0.5).add(vec3(0.01, 0.02, 0)))).toVar();
      dir.assign(select(skin, normalize(along.add(way.mul(q.y.mul(0.5).sub(0.06))).add(vec3(0, 0.12, 0))), dir)); lean.assign(select(skin, way.add(q.sub(0.5).mul(0.7)), lean));
      root.assign(select(skin, middle.add(r.sub(0.5).mul(0.7)).add(way.mul(0.12)).sub(dir.mul(size.mul(0.62))), root));
      const side = normalize(cross(dir, normalize(lean)).add(1e-4)).toVar();
      // A picture seen along its own plane is a green blade in the air. It loses its leaves the more it stands like that, but keeps its size: a bough that drew back into the crown was seen to
      // shrink by everybody who walked past, and one that only got narrower was a green streak.
      if (!few) filled.mulAssign(smoothstep(0.14, 0.46, abs(dot(normalize(cross(side, dir)), normalize(ground.eye.sub(root))))));
      const piece = this.table.piece(row, fract(s.x.mul(37.31).add(r.y))), u = positionGeometry.x, t = positionGeometry.y, w = piece.size.x.mul(size).mul(grown).toVar(), h = piece.size.y.mul(size).mul(grown).toVar();
      const spine = root.add(dir.mul(t.sub(0.06).mul(h))).sub(vec3(0, 1, 0).mul(t.mul(t).mul(h).mul(select(spruce, float(0.24), float(0.13)))));
      const place = spine.add(side.mul(u.sub(piece.anchor.x).mul(w))).toVar(); place.addAssign(swayAt(place, nodes.time, t.mul(0.9).add(0.25)));
      const ball = normalize(place.sub(middle.sub(way.mul(1.15)))).toVar(), broad: N = texture(noise, corner.xz.mul(0.021).add(corner.y.mul(0.003))).level(0).toVar();

      const sheet = this.table.sheet(row).toVar(); vAt.assign(vec4(CardTable.on(piece.uv, vec2(u, t)), sheet.x, sheet.z.mul(filled.mul(0.5).add(0.5)))); vOut.assign(vec4(normalize(cross(side, dir)), clamp(dot(place.sub(middle), way).mul(0.75).add(mix(float(0.62), float(0.55), bough)), 0, 1))); vSide.assign(vec4(side, float(kind))); vWay.assign(vec4(ball, away)); vLight.assign(vec4(float(bits(a.y, 12, 15)), float(bits(a.y, 8, 15)), float(bits(a.y, 4, 15)), float(bits(a.y, 0, 15))).div(15));
      // Every tree has its own green, every spray a little of one.
      const snow = float(bits(a.x, 26, 1)).mul(smoothstep(0.1, 0.55, way.y.add(r.y.sub(0.5).mul(0.5)))).toVar();
      vTint.assign(vec4(this.table.tint(row).mul(mix(vec3(0.98, 1.15, 0.74), vec3(1.66, 1.44, 0.84), broad.r.mul(0.6).add(q.z.mul(0.4)))).mul(r.z.mul(0.34).add(0.83)), snow));
      vPlace.assign(place); return place.sub(base);
    })();
    return { local, clip: cameraProjectionMatrix.mul(cameraViewMatrix.mul(modelWorldMatrix.mul(vec4(positionLocal, 1))).add(vec4(0, 0, few ? -0.4 : 0, 0))), at: vAt.xy, layer: vAt.z, more: vAt.w, out: vOut, side: vSide, way: vWay, light: vLight, tint: vTint, place: vPlace };
  }

  private material(): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial(), s = this.spray(false, "Crown"); m.name = "real-crowns"; m.side = THREE.DoubleSide; m.fog = false;
    m.positionNode = s.local; m.vertexNode = s.clip;
    m.colorNode = Fn(() => {
      const { frame } = this.d, crisp = frame ? 1 : 0, c: N = this.table.colour(s.layer.add(0.5), s.at, crisp).toVar(), f: N = this.table.surface(s.layer.add(0.5), s.at, crisp).toVar();
      // Each picture cuts the leaves a little elsewhere; the average of them has soft edges, and far leaves melt into each other.
      Discard(c.w.lessThan(frame ? pixelNoise(screenCoordinate.xy, frame).sub(0.5).mul(0.5).add(CARD_CUT) : CARD_CUT).or(s.more.lessThan(0.5)));
      If(s.more.lessThan(0.999), () => { Discard(s.more.mul(2.04).sub(1.02).lessThan(smoothstep(0.2, 0.8, texture(this.d.noise, s.at.mul(1.7)).level(0).b))); });
      const n = f.xy.mul(2).sub(1).toVar(), front = select(frontFacing, float(1), float(-1)), out = normalize(s.out.xyz).mul(front).toVar(), side = normalize(s.side.xyz).toVar(), up = normalize(cross(out, side)).toVar(), ball = normalize(s.way.xyz).toVar();
      const leaf = normalize(out.add(side.mul(n.x)).add(up.mul(n.y).mul(front))).toVar(), away = s.way.w;
      // Close by each leaf turns its own way; far off a crown is one soft mass.
      cell.normal.assign(normalize(mix(leaf, ball, smoothstep(5, 60, away).mul(0.2).add(0.12)))); cell.face.assign(ball);
      cell.sky.assign(s.light.x); cell.lamp.assign(s.light.yzw); cell.open.assign(f.w.mul(0.7).add(0.3).mul(s.out.w.mul(s.out.w).mul(0.78).add(0.22)));
      // The sun is lost leaf by leaf on its way into a crown, and not at one border.
      cell.relief.assign(exp(s.out.w.oneMinus().mul(-1.15)).mul(f.w.mul(0.3).add(0.78))); cell.thin.assign(f.z.mul(0.95));
      cell.rough.assign(smoothstep(6, 40, away).mul(0.16).add(0.66)); cell.metal.assign(0); cell.glow.assign(vec3(0)); cell.spark.assign(0);
      // Snow lies on what faces up, in the hollows of the spray first.
      const white = s.tint.w.mul(smoothstep(0.12, 0.42, out.y.mul(front).abs().add(f.w.oneMinus().mul(0.35)).sub(n.x.abs().mul(0.2)))).mul(select(out.y.greaterThan(0), float(1), float(0.25))).toVar(); cell.thin.mulAssign(white.mul(0.7).oneMinus());
      // The picture of a leaf was taken in flat light: its veins, its darker base and its paler underside are brought out again here.
      const kind = s.side.w, mean = select(kind.greaterThan(2.5), float(0.046), select(kind.greaterThan(1.5), float(0.115), float(0.082))), tone = luminance(c.xyz).div(mean).toVar(), under = smoothstep(0.05, -0.35, out.y).mul(0.55);
      c.xyz.mulAssign(pow(clamp(tone, 0.15, 3), 0.55)); c.xyz.assign(mix(c.xyz, vec3(luminance(c.xyz)).mul(vec3(1.15, 1.3, 0.95)), under));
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

  get triangles(): number { return this.meshes.reduce((n, m, i) => n + (m.visible ? (this.geometry[i].index!.count / 3) * this.geometry[i].instanceCount : 0), 0); }
  dispose(): void { for (const g of this.geometry) g.dispose(); (this.meshes[0].material as THREE.Material).dispose(); (this.cast.material as THREE.Material).dispose(); this.table.dispose(); for (const m of [...this.meshes, this.cast]) m.removeFromParent(); }
}
