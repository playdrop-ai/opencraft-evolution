/** Ferns, flowers, reeds, mushrooms, bushes and the small things that lie about: ribbons bent by `recipes.ts`, all in one material. */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import type { FrameView } from "../../../../contract";
import { MATTERS } from "../../../../world/matter";
import { countsOf, goesOf } from "../../../../world/body";
import { GROUND_WORDS, PLANT_WORDS, plantKind, STANDS, cropAge } from "../../../../world/skin";
import { swayAt } from "../../../core/decode";
import { SHADOW_LAYER, type FrameNodes, type QualityProfile, type TerrainSource } from "../../../types";
import { cell } from "../cell";
import type { Stuff } from "../stuff";
import { useCell } from "../surface";
import {
  Discard, Fn, If, abs, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, clamp, cos, cross, float, fract, fwidth, hash33, int, ivec2, ivec3, length, max, min, mix, modelWorldMatrix, normalize, positionGeometry, positionLocal, positionWorld, select, sin, smoothstep, sqrt, texture, textureLoad, uniform, vec2, vec3, vec4, type N,
} from "../tsl";
import { CARD_CUT, CardTable } from "./cards";
import { flora } from "./flora";
import { BLOW, windAt } from "./foliage";
import { lace, type Lace } from "./lace";
import { CROWNS, CUT, GORES, KINDS, PARTS, ROWS, TEXELS, cookbook, type RowName } from "./recipes";
import { bits } from "./shape";
import type { GroundUniforms } from "./sheets";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const shared = (type: string, name: string): N => (TSL as any).varyingProperty(type, name);

const SIZE = 32, WORDS = 2;
/** `end`: metres to which plants stand, `half`: metres at which half their parts are left, `bent`: metres of fine bending, `small`: metres of pebbles and leaves. */
interface Plan { end: number; half: number; bent: number; small: number; cast: number }
const PLAN: Record<string, Plan> = { high: { end: 84, half: 15, bent: 13, small: 17, cast: 26 }, medium: { end: 64, half: 11, bent: 9, small: 12, cast: 20 }, low: { end: 44, half: 8, bent: 6, small: 0, cast: 0 }, phone: { end: 36, half: 6, bent: 4, small: 0, cast: 0 }, phoneLow: { end: 24, half: 4.5, bent: 0, small: 0, cast: 0 } };
const planOf = (q: QualityProfile): Plan => PLAN[q.mobile ? (q.tier === "low" ? "phoneLow" : "phone") : q.tier];
const LEAST = 0.24;
/** How much of its square a pebble, a stick or a leaf may lie on. */
const STREWN = 0.86;
/** The lowest storey of a plant. */
const ON_EARTH = 1 << 28;
const rowOf = (n: RowName): number => ROWS.indexOf(n);
// Bits 29 and 30 distinguish the clumps in a cultivated square. Each clump has its own
// turn, tint and height, and is thinned by whole stalks without detaching ears in the wind.
const RIPE = rowOf("wheat"), GREEN = rowOf("wheat_green"), SEED = rowOf("wheat_short");
const FIRST_ROOT = rowOf("carrot_shoot"), LAST_ROOT = rowOf("carrot");
const wheat = (row: number): boolean => row === RIPE || row === GREEN || row === SEED;
/** What of a plant is seen from afar and in its shadow. */
const withoutGores = (row: number, total: number): number => row === LAST_ROOT ? total - GORES * CROWNS : total;
/** Crop parts are interdependent. Wheat is counted in whole stalks. Carrots stand in rounds, one part for each crown of the
 * square: three leaves and the root of a ripe one are always there, and the gores of that root come all at once or not at all. */
export function completePlants(row: number, count: number, total: number): number {
  if (!count || !total) return 0;
  if (row < FIRST_ROOT || row > LAST_ROOT) { const group = wheat(row) ? 3 : 1; return Math.min(total, Math.ceil(count / group) * group); }
  if (count > total * 0.8) return total;
  return Math.min(withoutGores(row, total), Math.max(Math.ceil(count / CROWNS), row === LAST_ROOT ? 4 : 3) * CROWNS);
}
export function clumpParts(parts: number, distance: number, half: number, clump: number): number {
  // One extra clump on the smallest plans. Thin shadow casters and distant stalks first.
  if (half <= 6 && clump > 1) return 0;
  const reach = half * (clump === 1 ? 1.55 : 0.91);
  const share = Math.max(0, Math.min(1, (reach - distance) / (half * 0.58)));
  return Math.floor(parts * share / 3) * 3;
}
function bunches(list: number[], word: number, light: number, row: number, parts: number, away: number, half: number): void {
  list.push(word, light, parts);
  if (!wheat(row)) return;
  for (let i = 1; i <= 2; i++) {
    const n = clumpParts(parts, away, half, i);
    if (n) list.push(word, (light | (i << 29)) >>> 0, n);
  }
}

function ribbon(bends: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry(), at: number[] = [], index: number[] = [];
  for (let v = 0; v <= bends; v++) { at.push(-1, v / bends, 0, 1, v / bends, 0); if (v < bends) { const p = v * 2; index.push(p, p + 1, p + 3, p, p + 3, p + 2); } }
  g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3)); g.setIndex(index); g.instanceCount = 0; return g;
}
const REED = rowOf("reed"), REED_ON = rowOf("reed_on"), CACTUS = rowOf("cactus"), CACTUS_ON = rowOf("cactus_on"), COLUMN = 27, /** Eight canes of a reed with half of its heads and a few leaves: bare canes with their heads look like croquet hoops. */ CANES = 16, GRASS = rowOf("short_grass"), /** Its tall blades, which carry its outline, and those that a desktop on the lowest tier can afford. */ TALL = 22, FEW = 30, PEBBLE = rowOf("pebble"), STICK = rowOf("stick"), LEAF = rowOf("fallen_leaf");
/** What lies about on which ground: chance of a pebble, a stick, a fallen leaf for each square. */
const LITTER = MATTERS.map((m): readonly [number, number, number] => (m === "forest_floor" ? [0.1, 0.45, 0.9] : m === "grass" ? [0.04, 0.03, 0.05] : m === "dry_grass" ? [0.07, 0.08, 0.05] : m === "dirt" || m === "coarse_dirt" ? [0.4, 0.12, 0.08] : m === "gravel" ? [0.6, 0.03, 0.02] : m === "sand" || m === "red_sand" ? [0.12, 0.02, 0] : m === "mud" || m === "clay" ? [0.1, 0.1, 0.08] : m.includes("stone") || m === "granite" || m === "andesite" ? [0.16, 0.02, 0.02] : [0, 0, 0]));
const noise2 = (x: number, y: number, z: number, k: number): number => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177) ^ Math.imul(k, 2246822519); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

export interface PlantDeps { nodes: FrameNodes; noise: THREE.Texture; terrain: TerrainSource; ground: GroundUniforms; stuff: Stuff }

export class Plants {
  readonly meshes: THREE.Mesh[];
  readonly cast: THREE.Mesh;
  private readonly geometry = [ribbon(5), ribbon(2), ribbon(2)];
  private readonly rooms: THREE.InstancedBufferAttribute[];
  private readonly count: Uint8Array;
  private readonly book: THREE.DataTexture;
  private readonly table: CardTable;
  private readonly plan: N = uniform(new THREE.Vector3(84, 15, 17));
  private readonly last = { x: 1e9, y: 0, z: 0, yaw: 0, pitch: 0, stamp: -1 };
  private readonly lastCast = { x: 1e9, z: 0, stamp: -1 };
  private now: Plan;

  constructor(private readonly d: PlantDeps, q: QualityProfile) {
    const { data, width, height, count } = flora(cookbook(), q.mobile); this.count = count; this.now = planOf(q);
    this.book = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.FloatType); this.book.name = "real-recipes"; this.book.minFilter = this.book.magFilter = THREE.NearestFilter; this.book.needsUpdate = true;
    this.table = new CardTable(d.stuff, { bush: { cards: ["oak_leaves"], mean: [0.064, 0.093, 0.027] }, fern: { cards: ["fern", "oak_leaves"], mean: [0.064, 0.1, 0.025] }, fallen: { cards: ["dead_leaves", "oak_leaves"], mean: [0.18, 0.105, 0.05] }, birch: { cards: ["birch_leaves", "oak_leaves"], mean: [0.1, 0.125, 0.035] }, spruce: { cards: ["spruce_leaves", "oak_leaves"], mean: [0.032, 0.052, 0.024] } });
    this.rooms = this.geometry.map((_, i) => this.room(i, 2048));
    const m = this.material(), dark = this.shadow();
    this.meshes = [0, 1].map((i) => { const mesh = new THREE.Mesh(this.geometry[i], m); mesh.name = `real-plants-${i}`; mesh.frustumCulled = false; return mesh; });
    this.cast = new THREE.Mesh(this.geometry[2], dark); this.cast.name = "real-plants-cast"; this.cast.frustumCulled = false; this.cast.userData.sheet = true; this.cast.visible = false; this.cast.layers.set(SHADOW_LAYER); this.tune(q);
  }
  tune(q: QualityProfile): void {
    const p = this.now = planOf(q); this.plan.value.set(p.end, p.half, Math.max(1, p.small)); this.last.stamp = this.lastCast.stamp = -1;
    // Where plants throw no shadow nobody makes that list anew, and the old one would stay in the maps.
    if (!p.cast) this.geometry[2].instanceCount = 0;
  }
  private room(i: number, count: number): THREE.InstancedBufferAttribute { const a = new THREE.InstancedBufferAttribute(new Uint32Array(count * WORDS), WORDS); this.geometry[i].setAttribute("plant", a); return a; }

  private fill(slot: number, list: number[], mesh: THREE.Mesh, ox: number, oz: number): void {
    // Each entry: two words, then how many parts.
    let n = 0; for (let i = 2; i < list.length; i += 3) n += list[i];
    if (n * WORDS > this.rooms[slot].array.length) this.rooms[slot] = this.room(slot, Math.ceil(n * 1.4));
    const a = this.rooms[slot], out = a.array as Uint32Array; let o = 0;
    for (let i = 0; i < list.length; i += 3) for (let j = 0; j < list[i + 2]; j++) { out[o++] = list[i]; out[o++] = (list[i + 1] | (j << 16)) >>> 0; }
    a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(WORDS, n * WORDS)); a.needsUpdate = true;
    this.geometry[slot].instanceCount = n; mesh.visible = n > 0; mesh.position.set(ox, 0, oz); mesh.updateMatrix(); mesh.updateMatrixWorld(true);
  }

  update(frame: FrameView, camera: THREE.PerspectiveCamera): void {
    const c = frame.camera, l = this.last, p = this.now, stamp = this.d.terrain.stamp;
    if (l.stamp === stamp && Math.abs(c.x - l.x) + Math.abs(c.y - l.y) + Math.abs(c.z - l.z) < 0.6 && Math.abs(c.yaw - l.yaw) < 0.05 && Math.abs(c.pitch - l.pitch) < 0.05) return;
    Object.assign(l, { x: c.x, y: c.y, z: c.z, yaw: c.yaw, pitch: c.pitch, stamp });
    const e = camera.matrixWorld.elements, fx = -e[8], fy = -e[9], fz = -e[10], rx = e[0], ry = e[1], rz = e[2], ux = e[4], uy = e[5], uz = e[6], px = camera.position.x, py = camera.position.y, pz = camera.position.z;
    const tanY = Math.tan((camera.fov * Math.PI) / 360) + 0.1, tanX = tanY * camera.aspect, sx = Math.hypot(1, tanX), sy = Math.hypot(1, tanY), ox = Math.floor(px / SIZE) * SIZE, oz = Math.floor(pz / SIZE) * SIZE;
    const near: number[] = [], far: number[] = [];
    const seen = (x: number, y: number, z: number): number => { const ahead = x * fx + y * fy + z * fz; return ahead < -1 || Math.abs(x * rx + y * ry + z * rz) - ahead * tanX > sx || Math.abs(x * ux + y * uy + z * uz) - ahead * tanY > sy ? 1e9 : Math.hypot(x, y, z); };
    const add = (word: number, light: number, row: number, x: number, z: number, away: number): void => {
      const full = this.count[row * KINDS + variant(x, z)], all = row === GRASS && p.half <= PLAN.low.half ? Math.min(full, FEW) : full, share = Math.max(LEAST, 1 / (1 + (Math.max(0, away - 0.6) / p.half) ** 2)), k = Math.min(all, Math.max(Math.ceil(all * share), row === CACTUS || row === CACTUS_ON ? COLUMN : row === REED || row === REED_ON ? CANES : 0));
      if (k) bunches(away < p.bent ? near : far, word, light, row, completePlants(row, k, all), away, p.half);
    };
    for (const r of this.d.terrain.land()) {
      if (!r.skin) continue; const gap = Math.hypot(Math.max(r.x - px, 0, px - r.x - SIZE), Math.max(r.z - pz, 0, pz - r.z - SIZE)); if (gap > p.end) continue;
      const tag = (((r.x - ox) / SIZE + 4) << 24) | (((r.z - oz) / SIZE + 4) << 28), { plants, ground } = r.skin;
      for (let i = 0; i < plants.length; i += PLANT_WORDS) {
        const w = plants[i], x = r.x + (w & 31), y = (w >>> 10) & 255, z = r.z + ((w >>> 5) & 31), away = seen(x + 0.5 - px, y + 0.5 - py, z + 0.5 - pz); if (away > p.end) continue;
        const kind = plantKind(w), row = w & (1 << 22) ? (kind === REED ? REED_ON : kind === CACTUS ? CACTUS_ON : kind) : kind;
        add(((w & 0x3ffff) | (row << 18) | tag) >>> 0, (plantLight(plants[i + 1], row) | (wheat(row) || (w & (1 << 23)) ? 0 : ON_EARTH)) >>> 0, row, x, z, away);
      }
      if (gap > p.small) continue;
      for (let i = 0; i < ground.length; i += GROUND_WORDS) {
        const w = ground[i]; if (((w >>> 18) & 7) !== 2 || !((w >>> 21) & 1)) continue;
        const chance = LITTER[(ground[i + 1] >>> 18) & 31]; if (!chance || chance[0] + chance[1] + chance[2] === 0) continue;
        const x = r.x + (w & 31), y = ((w >>> 10) & 255) + 1, z = r.z + ((w >>> 5) & 31), away = seen(x + 0.5 - px, y - py, z + 0.5 - pz); if (away > p.small) continue;
        // Only where the ground goes on level on all four sides: at an edge it slumps away from under what lies there.
        const full = ground[i + 4], level = (full >>> 12) & (full >>> 14) & (full >>> 4) & (full >>> 22) & 1; if (!level) continue;
        const up = (k: number): number => goesOf(ground[i + 8 + k])[1] * countsOf(ground[i + 8 + k]) * STANDS;
        for (let j = 0; j < 3; j++) if (noise2(x, y, z, j + 1) < chance[j]) {
          // It lies on the bent ground right where the shader puts it down, not at the mean height of its square: on a slope that is a hand too high or too low.
          const row = [PEBBLE, STICK, LEAF][j], [a, b] = strewn(x, y, z, row), lies = (up(0) * (1 - a) + up(1) * a) * (1 - b) + (up(3) * (1 - a) + up(2) * a) * b;
          add(((w & 31) | (((w >>> 5) & 31) << 5) | (Math.min(255, y) << 10) | (row << 18) | (1 << 23) | tag) >>> 0, high((ground[i + 2] & 65535) | ((32 + Math.min(31, Math.max(-32, Math.floor(lies)))) << 16)), row, x, z, away * 0.5);
        }
      }
    }
    this.fill(0, near, this.meshes[0], ox, oz); this.fill(1, far, this.meshes[1], ox, oz);
  }

  listCast(x: number, z: number): boolean {
    const l = this.lastCast, stamp = this.d.terrain.stamp, end = this.now.cast; if (!end || (l.stamp === stamp && Math.hypot(x - l.x, z - l.z) < 4)) return false;
    Object.assign(l, { x, z, stamp }); const ox = Math.floor(x / SIZE) * SIZE, oz = Math.floor(z / SIZE) * SIZE, list: number[] = [];
    for (const r of this.d.terrain.land()) {
      if (!r.skin || Math.hypot(Math.max(r.x - x, 0, x - r.x - SIZE), Math.max(r.z - z, 0, z - r.z - SIZE)) > end) continue;
      const tag = (((r.x - ox) / SIZE + 4) << 24) | (((r.z - oz) / SIZE + 4) << 28), { plants } = r.skin;
      for (let i = 0; i < plants.length; i += PLANT_WORDS) {
        const w = plants[i], wx = r.x + (w & 31), wz = r.z + ((w >>> 5) & 31), distance = Math.hypot(wx - x, wz - z);
        if (distance > end) continue;
        const kind = plantKind(w), row = w & (1 << 22) ? (kind === REED ? REED_ON : kind === CACTUS ? CACTUS_ON : kind) : kind, parts = this.count[row * KINDS + variant(wx, wz)];
        bunches(list, ((w & 0x3ffff) | (row << 18) | tag) >>> 0, plantLight(plants[i + 1], row), row, row === GRASS ? Math.min(parts, TALL) : withoutGores(row, parts), distance, this.now.half * 0.61);
      }
    }
    this.fill(2, list, this.cast, ox, oz); this.cast.visible = false; return true;
  }
  get casts(): boolean { return this.geometry[2].instanceCount > 0; }

  private bend(dark: boolean): { local: N; clip: N; across: N; color: N; tip: N; out: N; side: N; light: N } {
    const v = (type: string, n: string): N => shared(type, `vPlant${dark ? "Cast" : ""}${n}`), vAcross = v("vec4", "Across"), vColor = v("vec4", "Color"), vTip = v("vec4", "Tip"), vOut = v("vec4", "Out"), vSide = v("vec4", "Side"), vLight = v("vec4", "Light"), { ground, nodes } = this.d;
    const local = Fn(() => {
      const a = attribute("plant", "uvec2").toVar(), base = modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xyz.toVar(), part = int(bits(a.y, 16, 63)).toVar(), row = int(bits(a.x, 18, 31)).toVar(), lies = bits(a.x, 23, 1).equal(TSL.uint(1)).toVar();
      const corner = base.add(vec3(float(bits(a.x, 0, 31)).add(float(bits(a.x, 24, 15)).sub(4).mul(32)), float(bits(a.x, 10, 255)), float(bits(a.x, 5, 31)).add(float(bits(a.x, 28, 15)).sub(4).mul(32)))).toVar(), stands = float(bits(a.y, 22, 63)).sub(32).div(STANDS).mul(ground.form).toVar();
      const own = int(corner.x.add(16384)).mul(3).add(int(corner.z.add(16384)).mul(5)).add(int(corner.x.add(16384)).mul(int(corner.z.add(16384))).shiftRight(int(2))).bitAnd(int(3)), line = row.mul(KINDS).add(own).toVar();
      const clump = float(bits(a.y, 29, 3)), crop = row.equal(int(RIPE)).or(row.equal(int(GREEN))).or(row.equal(int(SEED)));
      const read = (k: number): N => textureLoad(this.book, ivec2(part.mul(TEXELS).add(k), line)).toVar(), A = read(0), B = read(1), C = read(2), D = read(3), r = hash33(ivec3(vec3(corner.x.add(8192), corner.y.mul(16).add(float(row)).add(clump.mul(79)), corner.z.add(8192)).add(0.5))).toVar(), q = hash33(ivec3(vec3(corner.x.add(9192), corner.y.mul(64).add(float(part)).add(clump.mul(137)), corner.z.add(8192)).add(0.5))).toVar();
      const cut = int(C.w.add(0.5)).toVar(), t = positionGeometry.y, s = positionGeometry.x, thick = row.equal(int(CACTUS)).or(row.equal(int(CACTUS_ON))).toVar(), reed = row.equal(int(REED)).or(row.equal(int(REED_ON))).or(thick).toVar();
      // The plant as a whole: turned and put a little off the middle of its square, except for reeds, whose storeys have to meet.
      const age = float(bits(a.y, 28, 1)).add(float(bits(a.y, 31, 1)).mul(2));
      const growth = select(row.equal(int(SEED)), age.mul(0.29).add(0.5), select(row.equal(int(GREEN)), age.mul(0.145).add(0.61), float(1)));
      const roots = row.greaterThanEqual(int(FIRST_ROOT)).and(row.lessThanEqual(int(LAST_ROOT)));
      const aligned = reed.or(roots).toVar();
      const turn = select(aligned, float(0), r.z.mul(6.2832)).toVar();
      const size = select(aligned, float(1), select(crop, r.y.mul(0.17).add(0.87).mul(growth), r.y.mul(0.35).add(0.85))).toVar();
      const shift = r.xy.sub(0.5).mul(select(aligned, float(0), select(lies, float(STREWN), select(crop, float(0.14), float(0.34)))));
      const ct = cos(turn), st = sin(turn), root = vec3(A.x.mul(ct).add(A.z.mul(st)), A.y, A.z.mul(ct).sub(A.x.mul(st))).mul(size).add(corner).add(vec3(shift.x.add(0.5), stands, shift.y.add(0.5))).toVar(), away = length(ground.eye.sub(root)).toVar();
      const share = dark ? float(1) : max(float(1).div(max(away.mul(select(lies, float(0.5), float(1))).sub(0.6), 0).div(this.plan.y).pow(2).add(1)), LEAST).toVar(), wider = clamp(float(1).div(sqrt(share)), 1, select(roots, float(1.35), float(1.7)));
      const there = dark ? float(1) : select(lies, smoothstep(this.plan.z, this.plan.z.mul(0.7), away), smoothstep(this.plan.x, this.plan.x.mul(0.8), away)).toVar();
      const yaw = B.x.add(turn), p0 = B.y, dp = B.z.sub(B.y).toVar(), bend = select(abs(dp).lessThan(0.02), float(0.02), dp).toVar(), p = p0.add(bend.mul(t)).toVar(), long = A.w.mul(size).mul(there).toVar();
      const h = vec3(sin(yaw), 0, cos(yaw)).toVar(), flat = vec3(cos(yaw), 0, sin(yaw).negate()).toVar(), up = vec3(0, 1, 0);
      const spine = root.add(h.mul(cos(p0).sub(cos(p)).div(bend).mul(long))).add(up.mul(sin(p).sub(sin(p0)).div(bend).mul(long))).toVar(), along = normalize(h.mul(sin(p)).add(up.mul(cos(p)))).toVar();
      const eye = normalize(ground.eye.sub(spine)).toVar(), round = cut.equal(int(CUT.stem)).or(cut.equal(int(CUT.ball))).or(cut.equal(int(CUT.ear))).toVar(), ball = cut.equal(int(CUT.ball)).toVar(), dome = cut.equal(int(CUT.dome)).toVar();
      const turned = normalize(cross(along, eye).add(1e-4)).toVar(), side = select(round, turned, flat).toVar(), wide = B.w.mul(size).mul(0.5).mul(there).mul(select(dome.or(thick).or(cut.equal(int(CUT.twig))).or(cut.equal(int(CUT.frond))).or(cut.greaterThanEqual(int(CUT.fallen)).and(cut.lessThan(int(CUT.lace)))).or(roots.and(ball)), float(1), wider)).toVar();
      // Nothing gets thinner than half a pixel, or stems would crawl far off. The twigs of a dead shrub are so many that they would close to a thicket that way: they are left out instead, the finest first.
      const least = away.mul(ground.pixel.mul(0.78)).toVar(), twiggy = row.equal(int(rowOf("dead_bush"))).toVar();
      if (!dark) spine.assign(mix(root, spine, select(twiggy, smoothstep(0.13, 0.26, wide.div(max(least, 1e-5))), float(1))));
      wide.assign(select(dome, wide, max(wide, least.mul(there))));
      const k = select(dome, sin(t.mul(1.75).add(0.02)).mul(select(int(row).equal(int(PEBBLE)), float(1), float(0.95))), float(1)).toVar();
      // A dome is as wide as its circle there, whatever way its path took.
      const place = spine.add(side.mul(s.mul(wide).mul(k))).toVar();
      If(ball, () => { const rise = normalize(cross(eye, turned)).toVar(); place.assign(root.add(turned.mul(s.mul(wide))).add(rise.mul(t.mul(2).sub(1).mul(wide)))); });
      const out = select(ball, eye, normalize(h.mul(cos(p).negate()).add(up.mul(sin(p))))).toVar(); out.assign(select(dome, normalize(out.add(flat.mul(s.mul(0.45)))), out)); out.assign(select(cut.equal(int(CUT.stem)).or(cut.equal(int(CUT.ear))), normalize(cross(turned, along)), out));
      const high = place.y.sub(corner.y).sub(stands).add(select(row.equal(int(REED_ON)), float(0.6), select(thick, float(0.35), float(0)))).toVar(), firm = select(lies.or(thick).or(row.equal(int(rowOf("mushroom")))).or(row.equal(int(rowOf("red_mushroom")))), float(0), select(reed, select(round, float(0), float(0.35)), select(twiggy, float(0.25), float(1))));
      // Reeds bend. How far hangs on the place and the height alone, so that one storey goes on where the other ends.
      const own2 = corner.x.mul(2.399).add(corner.z.mul(5.171)).toVar(); place.addAssign(vec3(sin(place.y.mul(1.13).add(own2)), 0, cos(place.y.mul(0.83).add(own2.mul(1.7)))).mul(select(reed.and(thick.not()), float(0.07), float(0))));
      place.addAssign(swayAt(corner.add(place.sub(corner).mul(0.3)), nodes.time, high.mul(high.add(0.35)).mul(1.4)).mul(firm).mul(clamp(high.mul(6), 0, 1)));
      // A gust moves through trees, turf, tall grass and crops together. Read it
      // once at the clump, so the ears move with the stalks. Shadows update less often.
      if (!dark) If(row.equal(int(GRASS)).or(crop).or(roots), () => {
        const wind = windAt(this.d.noise, corner.xz.add(0.5), nodes.time).x;
        const height = high.max(0);
        const push = wind.mul(height).mul(height.add(0.1)).mul(select(crop, float(0.11), select(roots, float(0.3), float(0.58))));
        place.addAssign(vec3(BLOW[0], -0.3, BLOW[1]).mul(push));
      });
      vAcross.assign(vec4(s, t, float(cut), A.w.div(max(B.w, 1e-3)))); // The foot of a cactus has turned to wood.
      const foot = smoothstep(0.62, 0.36, high).mul(float(thick)).mul(float(bits(a.y, 28, 1))).toVar(); // ON_EARTH
      vColor.assign(vec4(mix(C.xyz.mul(q.x.mul(0.3).add(0.85)), vec3(0.17, 0.145, 0.11), foot), q.y)); vTip.assign(vec4(mix(D.xyz.mul(q.x.mul(0.3).add(0.85)), vec3(0.17, 0.145, 0.11), foot), D.w)); vOut.assign(vec4(out, away)); vSide.assign(vec4(side, clamp(high.mul(2.6).add(0.3), 0, 1)));
      vLight.assign(vec4(float(bits(a.y, 12, 15)), float(bits(a.y, 8, 15)), float(bits(a.y, 4, 15)), float(bits(a.y, 0, 15))).div(15));
      return place.sub(base);
    })();
    return { local, clip: cameraProjectionMatrix.mul(cameraViewMatrix.mul(modelWorldMatrix.mul(vec4(positionLocal, 1))).add(vec4(0, 0, dark ? -0.07 : 0, 0))), across: vAcross, color: vColor, tip: vTip, out: vOut, side: vSide, light: vLight };
  }

  /** Whether the ribbon covers this place, and for a twig the place in its sheet. */
  private covers(across: N, chance: N): { gone: N; card: N; piece: N; sheet: N; photo: N; leaf: Lace } {
    const s = across.x, t = across.y, cut = int(across.z.add(0.5)), w = abs(s), look = select(cut.equal(int(CUT.frond)), int(1), select(cut.equal(int(CUT.fallen)), int(2), select(cut.equal(int(CUT.birch)), int(3), select(cut.equal(int(CUT.spruce)), int(4), int(0))))), piece = this.table.piece(look, chance), card = CardTable.on(piece.uv, vec2(s.mul(0.5).add(0.5), t));
    const blade = w.greaterThan(min(t.mul(9).add(0.25), 1).mul(sqrt(max(t.oneMinus(), 0)))), petal = w.greaterThan(sqrt(max(sin(t.mul(0.86).add(0.09).mul(3.1416)).mul(1.02), 0)).mul(t.mul(0.62).add(0.38)).mul(smoothstep(1, 0.9, t).mul(0.35).add(0.65)));
    const ball = vec2(s, t.mul(2).sub(1)).length().greaterThan(1), awn = w.greaterThan(sin(t.mul(0.88).add(0.106).mul(3.1416)).mul(0.51).add(abs(fract(t.mul(10).add(s.mul(0.47))).sub(0.5)).mul(0.32))), tooth = w.greaterThan(sqrt(max(sin(t.mul(0.93).add(0.05).pow(1.25).mul(3.1416)), 0)).mul(abs(fract(t.mul(6.5)).sub(0.5)).mul(0.62).add(0.62)));
    const is = (c: number): N => cut.equal(int(c)), leaf = lace(s, t, chance, fwidth(s).toVar(), fwidth(t).toVar());
    return { gone: is(CUT.blade).and(blade).or(is(CUT.petal).and(petal)).or(is(CUT.ball).and(ball)).or(is(CUT.ear).and(awn)).or(is(CUT.tooth).and(tooth)).or(is(CUT.lace).and(leaf.gone)), card, piece: cut, sheet: this.table.sheet(look), photo: is(CUT.twig).or(is(CUT.frond)).or(is(CUT.fallen)).or(is(CUT.birch)).or(is(CUT.spruce)), leaf };
  }

  private material(): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial(), v = this.bend(false); m.name = "real-plants"; m.side = THREE.DoubleSide; m.fog = false; m.positionNode = v.local; m.vertexNode = v.clip;
    m.colorNode = Fn(() => {
      const c = this.covers(v.across, v.color.w), cut = c.piece.toVar(), twig = c.photo.toVar(), sheet = c.sheet.toVar(), pic: N = this.table.colour(sheet.x.add(0.5), c.card).toVar(), pic2: N = this.table.surface(sheet.x.add(0.5), c.card).toVar();
      Discard(c.gone.or(twig.and(pic.w.lessThan(CARD_CUT).or(sheet.z.lessThan(0.5)))));
      const s = v.across.x, t = v.across.y, rise = t.mul(2).sub(1).toVar(), stem = cut.equal(int(CUT.stem)), dome = cut.equal(int(CUT.dome)).toVar(), ball = cut.equal(int(CUT.ball)), side = normalize(v.side.xyz).toVar(), out = normalize(v.out.xyz).toVar(), away = v.out.w, front = select(out.dot(cameraPosition.sub(positionWorld)).greaterThan(0), float(1), float(-1)).toVar();
      const face = select(stem.or(ball), out, out.mul(front)).toVar(), n = face.toVar();
      // Stems are round, leaves are folded along their middle.
      n.assign(select(stem, normalize(out.mul(sqrt(max(s.mul(s).mul(0.96).oneMinus(), 0.04))).add(side.mul(s))), select(ball, normalize(out.mul(sqrt(max(s.mul(s).add(rise.mul(rise)).oneMinus(), 0.02))).add(side.mul(s)).add(normalize(cross(out, side)).mul(rise))), select(dome, face, normalize(face.add(side.mul(TSL.sign(s).mul(0.32) as N)))))));
      const grain = sin(t.mul(v.across.w).mul(5).add(v.color.w.mul(40))).mul(sin(s.mul(6).add(v.color.w.mul(17)))).mul(0.06).add(1), rib = smoothstep(0.1, 0.02, abs(s)).mul(select(stem.or(dome).or(ball), float(0), float(0.28))).add(1);
      const plain = mix(v.color.xyz, v.tip.xyz, smoothstep(0.1, 0.95, t)).mul(grain).mul(rib).toVar();
      // Alternating grains spiralling around the rachis. Shade both sides toward the thin edge.
      If(cut.equal(int(CUT.ear)), () => {
        const u = s.abs(), grain = t.mul(10).sub(u.mul(0.64)).add(smoothstep(-0.05, 0.05, s).mul(0.5));
        const part = sin(grain.mul(6.283)).mul(0.5).add(0.5);
        plain.mulAssign(part.mul(0.37).add(0.65).mul(u.mul(-0.42).add(1)));
        n.assign(normalize(out.add(side.mul(s.mul(1.7))).add(vec3(0, part.mul(0.52).sub(0.21), 0))));
      });
      // Leaflets are little roofs along their own middle, pale at their ends and in shade where they meet.
      If(cut.equal(int(CUT.lace)), () => {
        plain.mulAssign(c.leaf.out.mul(0.36).add(0.8));
        n.assign(normalize(n.add(cross(side, out).mul(c.leaf.fold.mul(front).mul(smoothstep(12, 4, away)).mul(0.9)))));
      });
      // Cream flecks on a red cap, sent by `thin` = 1 of a dome.
      const spot = smoothstep(0.8, 0.86, sin(t.mul(13).add(v.color.w.mul(9))).mul(cos(s.mul(3.1).add(v.color.w.mul(23))))).mul(select(dome, v.tip.w, float(0))); plain.assign(mix(plain, vec3(0.55, 0.48, 0.38), spot));
      // A cactus, told by `thin` = 0.02 of a stem: dark valleys between its ribs, and along the back of each a row of woolly cushions with their spines.
      const ribbed = stem.and(abs(v.tip.w.sub(0.02)).lessThan(0.009)).toVar(), cushion = smoothstep(0.42, 0.12, vec2(s.mul(1.5), fract(t.mul(v.across.w).mul(17).add(v.color.w.mul(7))).sub(0.5).mul(1.25)).length()).mul(smoothstep(34, 9, away)).add(smoothstep(0.34, 0.05, abs(s)).mul(smoothstep(9, 34, away)).mul(0.3));
      plain.assign(select(ribbed, mix(plain.mul(s.mul(s).mul(-0.62).add(1.12)).mul(sin(t.mul(v.across.w).mul(3.1).add(v.color.w.mul(11))).mul(0.1).add(1)), vec3(0.46, 0.4, 0.29), cushion.mul(0.8)), plain));
      // Thousands of fine spines stand off its sides: seen along the skin they catch the light and take the green away.
      const along = abs(n.dot(normalize(cameraPosition.sub(positionWorld)))).oneMinus().toVar(); plain.assign(mix(plain, vec3(0.4, 0.355, 0.26), select(ribbed, along.mul(along).mul(along).mul(0.6), float(0))));
      const under = dome.and(front.lessThan(0)).and(v.tip.w.greaterThan(0.5).or(v.color.x.greaterThan(v.color.z.mul(2.2)))); plain.assign(select(under, vec3(0.42, 0.35, 0.26).mul(sin(s.mul(26)).mul(0.18).add(0.78)), plain));
      const low = v.side.w;
      cell.normal.assign(normalize(mix(select(twig, normalize(n.add(side.mul(pic2.x.mul(2).sub(1)))), n), vec3(0, 1, 0), smoothstep(5, 30, away).mul(0.45).add(select(stem.or(dome).or(ball), float(0), float(0.15)))))); // What lies or stands on the ground asks for the sun a finger's breadth above it, as the ground does. By its own side it would ask inside of it and stay black.
      cell.face.assign(normalize(mix(vec3(0, 1, 0), face, smoothstep(0.34, 0.75, low).mul(select(dome, float(0), float(1))))));
      cell.sky.assign(v.light.x); cell.lamp.assign(v.light.yzw); cell.open.assign(low.mul(0.6).add(0.4)); cell.relief.assign(low.mul(0.4).add(0.6)); cell.thin.assign(select(dome, float(0), select(twig, pic2.z.mul(0.8), v.tip.w)));
      cell.rough.assign(select(dome.or(ball), float(0.62), select(stem, float(0.78), float(0.6))).add(smoothstep(5, 30, away).mul(0.25))); cell.metal.assign(0); cell.glow.assign(vec3(0)); cell.spark.assign(0);
      return vec4(max(select(twig, pic.xyz.mul(v.color.xyz), plain), vec3(0.002)), 1);
    })();
    useCell(m, this.d.nodes); return m;
  }
  private shadow(): THREE.NodeMaterial {
    const m = new THREE.NodeMaterial(), v = this.bend(true), c = this.covers(v.across, v.color.w); m.name = "real-plants-shadow"; m.side = THREE.DoubleSide; m.lights = m.fog = false; m.colorWrite = false; m.positionNode = v.local; m.vertexNode = v.clip; m.colorNode = vec4(0, 0, 0, 1);
    m.maskNode = c.gone.not().and(c.photo.not().or(this.table.colour(c.sheet.x.add(0.5), c.card).w.greaterThan(CARD_CUT))); return m;
  }
  get triangles(): number { return this.meshes.reduce((n, m, i) => n + (m.visible ? (this.geometry[i].index!.count / 3) * this.geometry[i].instanceCount : 0), 0); }
  dispose(): void { for (const g of this.geometry) g.dispose(); (this.meshes[0].material as THREE.Material).dispose(); (this.cast.material as THREE.Material).dispose(); this.table.dispose(); this.book.dispose(); for (const m of [...this.meshes, this.cast]) m.removeFromParent(); }
}
/** Light of a plant and the height of the ground under it, moved to where the shader reads them: the number of the part lies between. */
/** Wheat never uses the cactus footing flag. It and the spare top bit carry the
 * age within each of the three wheat models. Bits 29 and 30 still select the clump. */
export function plantLight(word: number, row: number): number {
  if (!wheat(row)) return high(word);
  const step = row === RIPE ? 0 : cropAge(word) - (row === GREEN ? 3 : 0);
  return (high(word) | ((step & 1) << 28) | ((step & 2) << 30)) >>> 0;
}
const high = (word: number): number => ((word & 65535) | (((word >>> 16) & 63) << 22)) >>> 0;
/** Where on its square a thing lies that has been strewn, 0 to 1: the numbers of `hash33` in the shader, so that both know the same place. */
function strewn(x: number, y: number, z: number, row: number): [number, number] {
  const mul = (v: number): number => (Math.imul(v, 1664525) + 1013904223) | 0; let a = mul(x + 8192), b = mul(y * 16 + row), c = mul(z + 8192);
  for (let i = 0; i < 2; i++) { a = (a + Math.imul(b, c)) | 0; b = (b + Math.imul(c, a)) | 0; c = (c + Math.imul(a, b)) | 0; if (!i) { a ^= a >>> 16; b ^= b >>> 16; c ^= c >>> 16; } }
  return [((a >>> 0) / 4294967296 - 0.5) * STREWN + 0.5, ((b >>> 0) / 4294967296 - 0.5) * STREWN + 0.5];
}
/** Which of the four recipes stands on a square. The shader works out the same from the same place. */
function variant(x: number, z: number): number { const a = x + 16384, b = z + 16384; return (a * 3 + b * 5 + (Math.imul(a, b) >> 2)) & 3; }
export { PARTS };
