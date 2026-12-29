/**
 * The meadow: single blades that stand on the shaped ground, on level turf and on banks, and hang over cut edges.
 *
 * It grows in two storeys. Tufts carry its outline: blades of one kind that share a heart, a height and a green, tall in the
 * middle and leaning outward at the rim, each kind in stands of its own. Between them a low sward closes the ground, as long
 * as one stands close enough to look down between the tufts.
 *
 * Every square of turf owns the same blades at any distance. How many of them are drawn, and how wide, depends on the
 * distance of each blade alone, so a walk makes none of them jump: far off fewer and wider ones cover as much. Where they
 * end the picture on the ground has taken over their colour (`meadowTint`).
 *
 * Some blades are flowers. On desktops with WebGPU they stand in drifts of one kind, which go on in the colour of the turf where no flower can be told any more (`drifts.ts`).
 *
 * No shadow map knows them. What they take from each other is worked out blade by blade (`amongBlades`): dark at the foot,
 * full light at the tips, and the side of a tuft that looks away from the sun lies in its shade.
 */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import type { FrameView } from "../../../../contract";
import { MATTERS } from "../../../../world/matter";
import { GROUND_WORDS } from "../../../../world/skin";
import { waveBend } from "../../../moments/wave";
import type { FrameNodes, QualityProfile, TerrainSource } from "../../../types";
import { cell } from "../cell";
import { TILES } from "../stuff";
import { useCell } from "../surface";
import {
  Fn, If, abs, attribute, clamp, cos, cross, dot, float, hash33, int, ivec3, length, max, min, mix, modelWorldMatrix, normalize, positionGeometry, select, sign, sin, smoothstep, sqrt, texture, uint, uniform, uniformArray, vec2, vec3, vec4, type N,
} from "../tsl";
import { POPPY, blondAt, blondTint, driftAt, farMeadow, hasDrifts, ofFlower, standing } from "./drifts";
import { BLOW, amongBlades, lightOver, windAt } from "./foliage";
import { bits, cornersOf, onSide, shapeSide, sideOf } from "./shape";
import type { GroundUniforms } from "./sheets";
import { LIP, hemAt, lipAt, meadowAt, meadowTint, turfBefore } from "./tone";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const shared = (type: string, name: string): N => (TSL as any).varyingProperty(type, name);

/** Blades of one instance, instances of tufts on a square and of sward between them. */
export const PATCH = 40, TUFTS = 12, SWARD = 8;
const ALL = PATCH * TUFTS, SIZE = 32, FEET = 6;
/**
 * `end`: metres at which the last blade ends, `half`: the distance at which half of them are left, `most`: the share of all blades there is at most, `low`: metres up to which there is a sward,
 * none for phones, `fine`: metres up to which blades bend smoothly.
 */
interface Plan { end: number; half: number; most: number; low: number; fine: number }
const PLAN: Record<string, Plan> = { high: { end: 52, half: 10, most: 1, low: 6.5, fine: 6 }, medium: { end: 36, half: 6.6, most: 0.8, low: 4.5, fine: 6 }, low: { end: 20, half: 4, most: 0.5, low: 2.6, fine: 3 }, phone: { end: 15, half: 3.4, most: 0.34, low: 0, fine: 6 }, phoneLow: { end: 9, half: 2.6, most: 0.18, low: 0, fine: 6 } };
export const planOf = (q: QualityProfile): Plan => PLAN[q.mobile ? (q.tier === "low" ? "phoneLow" : "phone") : q.tier];
/** Metres from which a blade is a single triangle. Between `fine` and here it has three. */
const PLAIN = 17;
/** Share of the blades that stand at a distance. */
const dense = (p: Plan, d: number): number => p.most / (1 + (d / p.half) ** 2);

const GRASS = MATTERS.indexOf("grass"), DRY = MATTERS.indexOf("dry_grass"), SAND = MATTERS.indexOf("sand");
/** Whether turf lies beside a floor record: the matters around it, as `skin.ts` writes them. */
const byTurf = (a: number, b: number): boolean => { for (let k = 0; k < 6; k++) { const m = (a >>> (k * 5)) & 31; if (m === GRASS || m === DRY) return true; } return [b & 31, (b >>> 5) & 31].some((m) => m === GRASS || m === DRY); };
/** Records of a region's skin that carry blades: open turf, the upper part of the walls below it, and sand beside it, for a few tufts always stand out there. Where snow lies nothing looks out. */
function turfOf(skin: Uint32Array): Uint32Array {
  const out: number[] = [];
  for (let i = 0; i < skin.length; i += GROUND_WORDS) {
    const m = (skin[i + 1] >>> 18) & 31, face = (skin[i] >>> 18) & 7;
    if (m === SAND && face === 2 && (skin[i] >>> 21) & 1 && !((skin[i + 1] >>> 28) & 1) && byTurf(skin[i + 6], skin[i + 7])) { out.push(i); continue; }
    if ((m !== GRASS && m !== DRY) || (skin[i + 1] >>> 28) & 1) continue;
    if (face === 2 ? (skin[i] >>> 21) & 1 : face !== 3 && (skin[i + 7] >>> 29) & 1) out.push(i);
  }
  return Uint32Array.from(out);
}

/** Forty ribbons that end in a point. x: side, twice as large where there are too few bends to shape a head of seeds and three times where a blade is one triangle; y: way up; z: number. */
function patch(bends: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry(), at: number[] = [], index: number[] = [], side = bends > 2 ? 1 : bends > 1 ? 2 : 3;
  for (let b = 0; b < PATCH; b++) {
    const first = at.length / 3;
    for (let k = 0; k < bends; k++) { const t = bends === 1 ? 0 : k / (bends - 0.35); at.push(-side, t, b, side, t, b); }
    at.push(0, 1, b);
    for (let k = 0; k + 1 < bends; k++) { const p = first + k * 2; index.push(p, p + 1, p + 2, p + 2, p + 1, p + 3); }
    const p = first + (bends - 1) * 2; index.push(p, p + 1, p + 2);
  }
  g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3)); g.setIndex(index); g.instanceCount = 0; return g;
}

export interface MeadowDeps { nodes: FrameNodes; noise: THREE.Texture; terrain: TerrainSource; ground: GroundUniforms }
/** A square that is drawn: its record, how many instances of tufts and of sward. */
interface Square { skin: Uint32Array; at: number; tag: number; tufts: number; low: number }

export class Meadow {
  readonly meshes: THREE.Mesh[];
  /** Where the ground under the blades begins and ends to lie in their shade. */
  readonly reach: N = uniform(new THREE.Vector2(14, 40));
  private readonly geometry: THREE.InstancedBufferGeometry[];
  private readonly rooms: THREE.InstancedBufferAttribute[][] = [];
  private readonly turf = new WeakMap<Uint32Array, Uint32Array>();
  private readonly plan: N = uniform(new THREE.Vector4(44, 7.5, 1, 7));
  private readonly feet = Array.from({ length: FEET }, () => new THREE.Vector4(0, -999, 0, 0));
  private readonly pressed = uniformArray(this.feet);
  private readonly last = { x: 1e9, y: 0, z: 0, yaw: 0, pitch: 0, stamp: -1 };
  private now: Plan;
  private readonly mobile: boolean;

  constructor(private readonly d: MeadowDeps, q: QualityProfile) {
    this.now = planOf(q); this.mobile = q.mobile;
    // A phone has no triangles to spare for the finest bend.
    this.geometry = [q.mobile ? 3 : 4, 2, 1].map(patch);
    this.geometry.forEach((_, i) => { this.rooms.push(this.room(i, 1024)); });
    const material = this.material();
    this.meshes = this.geometry.map((g, i) => { const m = new THREE.Mesh(g, material); m.name = `real-meadow-${i}`; m.frustumCulled = false; m.renderOrder = -1; return m; });
    this.tune(q);
  }
  tune(q: QualityProfile): void {
    const p = this.now = planOf(q), far = q.viewDistance; this.plan.value.set(p.end, p.half, p.most, p.low); this.reach.value.set(p.half * 1.4, p.end * 0.9); this.last.stamp = -1;
    // Before the round net begins the turf is as plain again as the net is.
    if (q.mobile) farMeadow.value.set(0, 0, 0, 0); else farMeadow.value.set(p.half * 1.2, p.half * 3, far * 0.66, far * 0.95);
  }

  private room(i: number, count: number): THREE.InstancedBufferAttribute[] {
    return ["skinA", "skinB", "skinC"].map((name) => { const a = new THREE.InstancedBufferAttribute(new Uint32Array(count * 4), 4); this.geometry[i].setAttribute(name, a); return a; });
  }

  update(frame: FrameView, camera: THREE.PerspectiveCamera): void {
    const c = frame.camera, l = this.last, p = this.now, stamp = this.d.terrain.stamp;
    this.step(frame);
    if (l.stamp === stamp && Math.abs(c.x - l.x) + Math.abs(c.y - l.y) + Math.abs(c.z - l.z) < 0.5 && Math.abs(c.yaw - l.yaw) < 0.05 && Math.abs(c.pitch - l.pitch) < 0.05) return;
    Object.assign(l, { x: c.x, y: c.y, z: c.z, yaw: c.yaw, pitch: c.pitch, stamp });
    const e = camera.matrixWorld.elements, fx = -e[8], fy = -e[9], fz = -e[10], rx = e[0], ry = e[1], rz = e[2], ux = e[4], uy = e[5], uz = e[6], px = camera.position.x, py = camera.position.y, pz = camera.position.z;
    const tanY = Math.tan((camera.fov * Math.PI) / 360) + 0.1, tanX = tanY * camera.aspect, sx = Math.hypot(1, tanX), sy = Math.hypot(1, tanY), ox = Math.floor(px / SIZE) * SIZE, oz = Math.floor(pz / SIZE) * SIZE;
    // Near ones first, so that what they hide is not worked out: rings of a metre and a half.
    const rings: Square[][] = [];
    for (const r of this.d.terrain.land()) {
      if (!r.skin || Math.hypot(Math.max(r.x - px, 0, px - r.x - SIZE), Math.max(r.z - pz, 0, pz - r.z - SIZE)) > p.end) continue;
      const words = r.skin.ground; let turf = this.turf.get(words); if (!turf) this.turf.set(words, (turf = turfOf(words)));
      const tag = ((((r.x - ox) / SIZE + 8) << 23) | (((r.z - oz) / SIZE + 8) << 27)) >>> 0;
      for (const i of turf) {
        const w = words[i], face = (w >>> 18) & 7, x = r.x + (w & 31) + 0.5 - px, y = ((w >>> 10) & 255) + (face === 2 ? 1.15 : 0.7) - py, z = r.z + ((w >>> 5) & 31) + 0.5 - pz, away = Math.hypot(x, y, z);
        if (away > p.end + 0.7) continue;
        const ahead = x * fx + y * fy + z * fz;
        if (ahead < -1 || Math.abs(x * rx + y * ry + z * rz) - ahead * tanX > 0.95 * sx || Math.abs(x * ux + y * uy + z * uz) - ahead * tanY > 0.95 * sy) continue;
        // Sides of blocks carry fewer. The shader has none of the blades that are left out here (`grown`), so that none is there one moment and gone the next.
        const share = dense(p, Math.max(0, away - 0.9)) * (face === 2 ? 1 : 0.75), sward = p.low > 0 && face === 2 && ((words[i + 1] >>> 18) & 31) !== SAND && away < p.low + 0.9;
        (rings[Math.min(40, Math.floor(away / 1.5))] ??= []).push({ skin: words, at: i, tag, tufts: Math.max(1, Math.min(TUFTS, Math.ceil(share * TUFTS))), low: sward ? Math.max(1, Math.round(SWARD * p.most)) : 0 });
      }
    }
    // Blades of the sward are short: two bends do for them right before the eye.
    const cut = [p.fine, PLAIN].map((b) => Math.round(b / 1.5)), near = rings.slice(0, cut[0]), middle = rings.slice(cut[0], cut[1]), far = rings.slice(cut[1]), lists: { rings: (Square[] | undefined)[]; low: boolean }[][] = [[{ rings: near, low: false }], [{ rings: near, low: true }, { rings: middle, low: false }, { rings: middle, low: true }], [{ rings: far, low: false }]];
    lists.forEach((parts, g) => {
      let n = 0; for (const part of parts) for (const ring of part.rings) if (ring) for (const t of ring) n += part.low ? t.low : t.tufts;
      if (n * 4 > this.rooms[g][0].array.length) this.rooms[g] = this.room(g, Math.ceil(n * 1.4));
      const [a, b, c4] = this.rooms[g].map((x) => x.array as Uint32Array); let o = 0;
      for (const part of parts) for (const ring of part.rings) if (ring) for (const { skin, at, tag, tufts, low } of ring) for (let j = part.low ? TUFTS : 0, end = part.low ? TUFTS + low : tufts; j < end; j++, o += 4) {
        // Blades do not ask which block they stand on, so the number of the patch lies there.
        a[o] = ((skin[at] & 0x7fffff) | tag) >>> 0; a[o + 1] = ((skin[at + 1] & ~1023) | j) >>> 0; a[o + 2] = skin[at + 2]; a[o + 3] = skin[at + 3];
        b[o] = skin[at + 4]; b[o + 1] = skin[at + 5]; b[o + 2] = skin[at + 6]; b[o + 3] = skin[at + 7];
        c4[o] = skin[at + 8]; c4[o + 1] = skin[at + 9]; c4[o + 2] = skin[at + 10]; c4[o + 3] = skin[at + 11];
      }
      for (const x of this.rooms[g]) { x.clearUpdateRanges(); x.addUpdateRange(0, Math.max(4, n * 4)); x.needsUpdate = true; }
      this.geometry[g].instanceCount = n; const m = this.meshes[g]; m.visible = n > 0; m.position.set(ox, 0, oz); m.updateMatrixWorld();
    });
  }

  private step(frame: FrameView): void {
    const c = frame.camera, near = [...frame.actors].sort((a, b) => Math.hypot(a.x - c.x, a.z - c.z) - Math.hypot(b.x - c.x, b.z - c.z));
    for (let i = 0; i < FEET; i++) { const a = near[i]; if (a) this.feet[i].set(a.x, a.y, a.z, a.kind === "horse" || a.kind === "cow" ? 0.95 : 0.62); else this.feet[i].set(0, -999, 0, 0); }
  }

  /**
   * Which flower stands at a place and how thick (`driftAt`), how many of its blades are that flower and how many are flowers at all, and how blond the grass is. `level`: whether the place is turf seen from
   * above, `tuft`: a number of the tuft, for flowers crowd, `collar`: how near a wall is, into which their heads would grow.
   */
  private bed(field: N, xz: N, sky: N, level: N, straw: N, tuft: N, collar: N): { kind: N; thick: N; drift: N; share: N; blond: N } {
    const found = driftAt(this.d.noise, xz, field.w).toVar(), kind = found.y, lives = select(level, standing(field, sky, straw), float(0)).toVar(), thick = found.x.mul(lives).toVar(), room = smoothstep(0.12, 0, collar), blond = select(level, blondAt(field, straw), float(0)).toVar();
    // Between the drifts there is a stray one here and there, of the kind that stands nearest.
    const drift = thick.mul(ofFlower(kind, (f) => float(f.thick))).mul(tuft.mul(1.1).add(0.45)).add(lives.mul(0.003)).mul(room).toVar();
    return { kind, thick, drift, share: drift.add(blond.mul(lives).mul(room).mul(0.008)).toVar(), blond };
  }

  private material(): THREE.MeshStandardNodeMaterial {
    const { nodes, noise, ground } = this.d, m = new THREE.MeshStandardNodeMaterial(), rich = (builder: N): boolean => !this.mobile && hasDrifts(builder); m.name = "real-meadow"; m.side = THREE.DoubleSide; m.fog = false;
    /** Where on a flower a point lies, in heights of its half: to the side and up. Then its number from 1 on, and 0 for all that is none. */
    const vHead = shared("vec3", "vMeadowHead");
    const vColor = shared("vec3", "vMeadowColor"), vNormal = shared("vec3", "vMeadowNormal"), vAcross = shared("vec4", "vMeadowAcross"), vLight = shared("vec4", "vMeadowLight"), vShade = shared("vec4", "vMeadowShade"), vThin = shared("vec2", "vMeadowThin");
    const turf = TILES.grass_top.mean;

    m.positionNode = Fn((_: unknown, builder: N) => {
      const drifts = rich(builder), a = attribute("skinA", "uvec4").toVar(), b = attribute("skinB", "uvec4").toVar(), few = abs(positionGeometry.x).greaterThan(1.5).toVar(), side = clamp(positionGeometry.x, -1, 1).toVar(), row = positionGeometry.y, o = sideOf(a, b), body = cornersOf(attribute("skinC", "uvec4")), slope = body.counts.reduce((x, y) => x.add(y)).mul(0.25).mul(ground.form).toVar(), origin = modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xyz;
      const corner = origin.add(o.cell).toVar(), number = float(bits(a.y, 0, 1023)).mul(PATCH).add(positionGeometry.z).toVar(), low = number.greaterThan(ALL - 0.5).toVar();
      const matter = int(bits(a.y, 18, 31)).toVar(), sandy = matter.equal(int(SAND)).toVar(), straw = matter.equal(int(DRY)).or(sandy).toVar(), top = o.face.equal(int(2)).toVar();
      const key = vec3(corner.x.add(8192), corner.y.mul(8192).add(float(o.face).mul(1024)).add(number), corner.z.add(8192)).add(0.5).toVar(), r = hash33(ivec3(key)).toVar(), s = hash33(ivec3(key.add(vec3(71, 113, 7919)))).toVar();

      // ---- where it stands. A blade of a tuft is drawn to its heart, those of the sward lie anywhere.
      const st = r.xy.toVar(), world = corner.add(onSide(o, st.x, st.y)).toVar(), tile = TSL.floor(world.xz.mul(2.7)).toVar() as N, tuft = hash33(ivec3(vec3(tile.x.add(20000), tile.y.add(20000), 31).add(0.5))).toVar(), breed = hash33(ivec3(vec3(tile.x.add(20000), tile.y.add(20000), 77).add(0.5))).toVar();
      const heart = tile.add(tuft.xy.mul(0.6).add(0.2)).div(2.7), drawn = select(low, float(0), select(top, s.x.mul(0.62), float(0.2))).toVar(), from = world.xz.sub(heart).toVar();
      st.assign(clamp(select(top, st.sub(from.mul(drawn)), vec2(st.x.sub(mix(from.x, from.y, o.normal.x.abs()).mul(drawn)), st.y)), 0.004, 0.996));
      // Below an edge only its upper part is grown over, a low bank nearly down to its foot.
      const step1 = int(10).add(int(o.normal.x)).add(int(o.normal.z).mul(9)), bank = float(b.x.shiftRight(uint(step1)).bitAnd(uint(1))).toVar(), deep = mix(mix(mix(float(0.2), float(0.42), bank), mix(float(0.24), float(0.92), bank), ground.form), float(1), slope).toVar();
      // Along that edge the turf is a heavy mat in one place and worn off in the next, as the earth under it shows it too. It only ever takes blades away: `update` lists no more than 0.75 of them
      // for a side, and where a blade hung out farther than 0.75 it would reach into what stands across the corner.
      const field = meadowAt(noise, corner.add(onSide(o, st.x, st.y)).xz).toVar(), mat = lipAt(field.w).toVar();
      If(top.not(), () => {
        // Where the same turf goes on at the foot the bank is grown over, and its blades go down with it (`hemAt`), more evenly than those that hang over an edge. They end a little above its hem.
        const before = turfBefore([0, 5, 10].map((from) => float(int(bits(b.z, from, 31)).equal(matter))), st.x).mul(ground.form.oneMinus()).toVar();
        const down = mix(deep.mul(mix(mix(float(LIP[0]), float(LIP[1]), mat), float(1), slope)), hemAt(mat).mul(0.88), before);
        st.y.assign(float(1).sub(r.y.mul(mix(r.y.mul(0.55).add(0.45), float(1), max(slope, before.mul(0.6)))).mul(down)));
      });
      const inside = onSide(o, st.x, st.y).toVar(), at = corner.add(inside).toVar(), gap = ground.eye.sub(at).toVar(), away = length(gap).toVar(), shape = shapeSide(o, body, inside, at, st.x, st.y, ground.form, away, ground.lumps), up = shape.looks.toVar();
      // What stands beside it: a wall or a trunk keeps the mower off, over an edge the turf hangs down.
      const near = (i: number): N => float(b.x.shiftRight(uint(i)).bitAnd(uint(1))), wall = [17, 15, 25, 7].map((i) => near(i).toVar()), level = [14, 12, 22, 4].map((i, k) => max(near(i), wall[k]).oneMinus()), to = [st.x, st.x.oneMinus(), st.y, st.y.oneMinus()];
      const against = (list: N[], from: number, to2: number): N => vec2(list[0].mul(smoothstep(from, to2, to[0])).sub(list[1].mul(smoothstep(from, to2, to[1]))), list[2].mul(smoothstep(from, to2, to[2])).sub(list[3].mul(smoothstep(from, to2, to[3])))), flat = float(top).mul(slope.oneMinus()).toVar();
      const walls = against(wall, 0.62, 1).mul(flat).toVar(), rims = against(level, 0.66, 1).mul(flat).toVar(), collar = max(abs(walls.x), abs(walls.y)).toVar();

      const light4 = (w: N, from2: number): N => vec4(bits(w, from2 + 12, 15), bits(w, from2 + 8, 15), bits(w, from2 + 4, 15), bits(w, from2, 15)).div(15), spread = (c: N[]): N => mix(mix(c[0], c[1], st.x), mix(c[3], c[2], st.x), st.y);

      // ---- how much stands here
      const kinds: N = texture(noise, at.xz.mul(0.037).add(0.77)).level(0).toVar(), far = away.add(0.35).div(this.plan.y).toVar(), share = this.plan.z.div(far.mul(far).add(1)).toVar(), rank = select(low, number.sub(ALL).add(s.z).div(PATCH * SWARD), number.add(s.z).div(ALL)).toVar();
      const lush = mix(field.y, float(1), collar.mul(0.7)).toVar(), cover = min(lush.mul(0.6).add(0.6), 1).mul(smoothstep(0.05, 0.4, lush)).mul(mix(select(top, mix(float(1), mat.mul(0.6).add(0.4), max(abs(rims.x), abs(rims.y))), mat.mul(0.34).add(0.38)), smoothstep(0.38, 0.66, up.y), slope)).mul(select(low, float(1), mix(float(0.7), float(1), smoothstep(0.1, 0.4, tuft.z)))).mul(select(sandy, smoothstep(0.72, 0.8, tuft.y).mul(select(low, float(0), float(0.6))), float(1))).toVar();
      // `update` lists the blades of a square by its middle, and anew after half a metre. The third of a metre in `far` makes up for that: a blade is gone before it is left out.
      const grown = select(low, smoothstep(rank.mul(0.8), rank, cover.mul(1.1)).mul(smoothstep(this.plan.w, this.plan.w.mul(0.6), away)), smoothstep(rank, rank.mul(1.1), share.mul(cover))).mul(smoothstep(this.plan.x, this.plan.x.mul(0.72), away.add(s.y.mul(this.plan.x).mul(0.12)))).toVar();

      // ---- its kind. Fine blades that arch, blades of a hay meadow, broad ones; each keeps to its stands and mixes at their rims.
      const breedy = breed.x.mul(0.62).add(kinds.b.sub(0.5).mul(1.5)).add(0.19).toVar(), fine = smoothstep(0.42, 0.34, breedy).toVar(), broad = smoothstep(0.62, 0.72, breedy).toVar();
      // Some go to seed, in few places and nowhere else. Between nine and fifteen metres off, where their heads can no longer be made out, they fade.
      const odd = TSL.fract(s.x.mul(91.7).add(r.z.mul(13.1))) as N, close = smoothstep(15, 9, away).toVar(), seedy = smoothstep(0.6, 0.78, kinds.r).mul(0.034).add(0.0015), bloomy = smoothstep(0.64, 0.8, kinds.g).mul(0.05), upright = top.and(low.not()).toVar();
      const stalk = upright.and(odd.greaterThan(seedy.oneMinus())).toVar(), bed = drifts ? this.bed(field, at.xz, spread([light4(a.z, 0), light4(a.z, 16), light4(a.w, 0), light4(a.w, 16)]).x, top.and(sandy.not()), straw, tuft.x, collar) : null;
      const chosen = upright.and(stalk.not()).and(odd.lessThan(bed ? bed.share : bloomy)).toVar(), bloom = chosen.and(away.lessThan(bed ? farMeadow.y : 30)).toVar(), headed = stalk.or(bloom).toVar(), kind = bed ? select(odd.lessThan(bed.drift), bed.kind, float(POPPY)).toVar() : null;
      // The bends of a stalk all sit where its head is. With few of them only the head is drawn, the rest is lost among the blades.
      const t = select(headed, select(few, mix(select(stalk, float(0.66), float(0.88)), float(1), row), select(row.lessThan(0.1), float(0), select(row.lessThan(0.5), select(stalk, float(0.76), float(0.9)), select(row.lessThan(0.7), select(stalk, float(0.86), float(0.955)), select(row.lessThan(0.95), select(stalk, float(0.95), float(0.985)), float(1)))))), row).toVar();
      // A flower of a drift is a stem and then a small flat disc, all of it at the end of the stem. Of the few points there are for it, the farther ones have the disc alone.
      // Hexagon, pentagon or triangle, it covers the same: 2.75 times the square of its size. Or a drift would thin out all at once where the blades lose a bend.
      const disc = bed ? bloom.and(few.or(row.greaterThan(0.1))).toVar() : null, single = abs(positionGeometry.x).greaterThan(2.5), onDisc = select(few, mix(select(single, float(-1.04), float(-0.85)), float(1), row), select(row.lessThan(0.4), float(-1), select(row.lessThan(0.7), float(-0.45), select(row.lessThan(0.95), float(0.45), float(1))))), broadly = select(few, select(single, float(1.35), select(row.lessThan(0.1), float(0.8), float(1))), select(row.lessThan(0.4), float(0.14), float(0.92)));
      if (disc) t.assign(select(bloom, select(disc, float(1), float(0)), t));
      const mound = smoothstep(0.3, 0.03, length(from).mul(drawn.oneMinus())).toVar(), tall = mix(float(0.13), float(0.31), field.z).mul(mix(float(0.9), float(1.15), field.x)).mul(mix(float(0.62), float(1.12), mound)).mul(tuft.z.mul(0.6).add(0.72)).mul(r.z.mul(0.55).add(0.62)).mul(fine.mul(-0.14).add(broad.mul(0.16)).add(1)).mul(collar.mul(0.45).add(1)).toVar();
      // The height of the stand around it, for the light. Blades differ, the shade between them does not.
      const stand = mix(float(0.13), float(0.31), field.z).mul(tuft.z.mul(0.4).add(0.8)).toVar();
      tall.assign(select(low, r.z.mul(0.085).add(0.055).mul(field.z.mul(0.5).add(0.75)), select(stalk, stand.mul(r.z.mul(0.5).add(1.35)).add(0.06), select(bloom, kind ? stand.mul(r.z.mul(0.3).add(ofFlower(kind, (f) => float(f.tall)))).add(0.035) : stand.mul(0.9).add(0.03), tall)))); tall.assign(min(tall, 0.54).mul(select(top, float(1), mix(mat.mul(0.45).add(0.5), float(0.95), slope)))); tall.mulAssign(grown.mul(0.6).add(0.4).mul(smoothstep(0, 0.12, grown)));

      // ---- how it bends: its own way, out of the tuft, away from a wall and down over an edge, before the wind and under feet
      const wind = windAt(noise, at.xz, nodes.time).toVar(), sheltered = low.or(top.not()), push = wind.x.mul(select(sheltered, float(0.25), float(0.62))).toVar(), shiver = wind.y.mul(sin(nodes.time.mul(s.z.mul(1.4).add(2.2)).add(r.x.mul(6.28)).sub(t.mul(1.3))).mul(0.5).add(0.5)).mul(push).mul(0.22);
      const spin = r.y.mul(57.3).add(tuft.x).fract().mul(6.2832).toVar(), own = vec2(cos(spin), sin(spin)).toVar(), crowd = tuft.x.add(tuft.y.mul(3.1)).fract().mul(6.2832), blow = vec2(...BLOW);
      const lean = own.mul(s.x.mul(s.x).mul(select(low, float(1.1), float(0.6))).add(select(headed, float(0.03), float(0.12)))).add(from.mul(drawn.oneMinus()).mul(select(low, float(0), select(headed, float(0.7), float(3.1))))).add(vec2(cos(crowd), sin(crowd)).mul(select(low, float(0), breed.z.mul(0.26)))).add(blow.mul(push.add(shiver))).add(waveBend(at).xz.mul(2.4)).add(up.xz.mul(mix(float(0.7), float(1.25), up.y.oneMinus()))).sub(walls.mul(0.5)).add(rims.mul(mat.mul(0.45).add(0.3))).toVar();
      const press = float(0).toVar();
      If(away.lessThan(14), () => { for (let i = 0; i < FEET; i++) { const f = this.pressed.element(i), d = at.xz.sub(f.xz).toVar(), n = length(d).toVar(), k = smoothstep(f.w, f.w.mul(0.35), n).mul(smoothstep(0.7, 0.2, at.y.sub(f.y).abs())).mul(smoothstep(0, 0.01, f.w)); press.assign(max(press, k)); lean.addAssign(d.div(max(n, 0.05)).mul(k.mul(1.6))); } });
      tall.mulAssign(press.mul(0.4).oneMinus());
      // No blade reaches closer to the eye than a hand's length: right before it a single one would be a pale bar over the whole picture.
      tall.assign(min(tall, max(away.sub(0.34), 0)));
      // And none grows into the wall it stands at, however the wind blows. That counts from its foot, wherever the worn ground has taken it.
      const root = shape.place.sub(up.mul(0.012)).toVar(), foot2 = root.sub(corner).toVar(), space = [foot2.x.oneMinus(), foot2.x, foot2.z.oneMinus(), foot2.z].map((gap2, i) => mix(float(9), gap2.sub(bed ? select(bloom, float(0.09), float(0.005)) : 0.005).div(max(tall, 0.04)), wall[i].mul(flat)).toVar());
      lean.assign(vec2(clamp(lean.x, space[1].negate(), space[0]), clamp(lean.y, space[3].negate(), space[2])));
      const bend = min(length(lean), 1.35).toVar(), aim = lean.div(max(length(lean), 1e-3)).toVar(), stiff = select(stalk, float(0.5), mix(float(1), float(0.82), broad));
      const reach = tall.mul(bend).mul(stiff).toVar(), rise = tall.mul(max(bend.mul(bend).mul(0.34).mul(stiff).oneMinus(), 0.24)).toVar(), hang = tall.mul(max(bend.sub(0.62), 0)).mul(1.35).mul(stiff).toVar();
      // On level ground a blade that is bent all the way lies down on it, and does not go into it. Those that lean out over an edge hang.
      const droop = select(top, min(hang, rise.mul(0.9)), hang).add(tall.mul(max(dot(aim, rims), 0)).mul(0.5)).toVar();
      const arc = t.mul(sqrt(t)), spine = vec3(aim.x.mul(reach).mul(arc), rise.mul(t.mul(2).sub(t.mul(t)).mul(0.4).add(t.mul(0.6))).sub(droop.mul(t).mul(t).mul(t)), aim.y.mul(reach).mul(arc)).toVar();
      const along = normalize(vec3(aim.x.mul(reach).mul(sqrt(t)).mul(1.5), rise.mul(float(1.4).sub(t.mul(0.8))).sub(droop.mul(t).mul(t).mul(3)), aim.y.mul(reach).mul(sqrt(t)).mul(1.5)).add(vec3(0, 1e-4, 0))).toVar();

      // ---- how wide it is. Nothing gets thinner than a good part of a pixel, or a far meadow would crawl.
      const look = gap.div(max(away, 0.05)).toVar(), level2 = vec3(aim.y.negate(), 0, aim.x), toEye = normalize(cross(along, look).add(1e-4)).toVar(), across = normalize(mix(level2.mul(select(dot(level2, toEye).lessThan(0), float(-1), float(1))), toEye, smoothstep(3, 14, away).mul(0.5).add(0.35))).toVar();
      const slim = select(low, float(0.0048), float(0.0056).sub(fine.mul(0.0022)).add(broad.mul(0.003))).mul(s.z.mul(0.5).add(0.75)).toVar(), pixel = away.mul(ground.pixel.mul(1.08)).toVar();
      // A blade is widest a third of the way up. A stalk is a hair with its head of seeds, or a few petals, at the end: those keep their own measure, down to half the least width of a blade.
      const leaf = max(slim.mul(away.mul(0.075).add(1)), pixel).mul(mix(float(0.72), float(1), smoothstep(0, 0.3, t))).mul(float(1).sub(t.mul(t).mul(0.8))), head = select(stalk, smoothstep(0.78, 0.85, t).mul(smoothstep(1.03, 0.92, t)).mul(0.0026).add(0.0007), select(few, float(0.0068), smoothstep(0.94, 0.97, t).mul(0.006).add(0.0008))).mul(s.z.mul(0.5).add(0.75));
      const wide = select(headed, max(head, pixel.mul(0.5)), leaf).mul(smoothstep(0, 0.35, grown)).mul(select(stalk, close, float(1))).toVar();
      const place = root.add(spine).add(across.mul(side).mul(wide)).toVar();

      const n = normalize(cross(across, along)).toVar(); n.mulAssign(select(dot(n, look).lessThan(0), float(-1), float(1)));
      if (bed && disc && kind) {
        // Its disc looks up, a little its own way and a little toward the eye, or from the side there would be none. It never turns with the wind, only sways. Farther off fewer and larger ones cover as much,
        // and where single ones end they have shrunk to nothing before they become blades again, which then grow from nothing.
        const { x: from2, y: gone } = farMeadow, face = normalize(vec3(own.x.mul(0.35), 0.9, own.y.mul(0.35)).add(look.mul(0.5))).toVar(), flat2 = vec3(own.y.negate(), 0, own.x), u = normalize(flat2.sub(face.mul(dot(flat2, face)))).toVar(), v = cross(face, u);
        const size = max(ofFlower(kind, (f) => float(f.wide)).mul(s.z.mul(0.5).add(0.75)).mul(away.mul(0.05).add(1)), pixel.mul(0.5)).mul(smoothstep(gone, mix(from2, gone, 0.6), away)).mul(smoothstep(0, 0.35, grown)).toVar();
        wide.mulAssign(select(bloom, smoothstep(gone, mix(from2, gone, 0.6), away), select(chosen, smoothstep(gone, gone.mul(1.25), away), float(1))));
        place.assign(select(disc, root.add(spine).add(u.mul(side.mul(broadly).mul(size))).add(v.mul(onDisc.mul(size))), root.add(spine).add(across.mul(side).mul(wide)))); n.assign(select(disc, face, n)); across.assign(select(disc, u, across));
        vHead.assign(select(bloom, vec3(side.mul(broadly), select(disc, onDisc, float(-12)), kind.add(1)), vec3(0)));
      }
      // A field far off is lit like the ground it stands on, which shows less of a worn edge from there. The blades themselves stand as before.
      vNormal.assign(normalize(mix(n, shape.out, smoothstep(2, 26, away).mul(0.6).add(0.3)))); vAcross.assign(vec4(across, smoothstep(12, 3, away)));

      // ---- light. How much of the stand is still above this point, and whether the tuft lies between it and the sun.
      const sun = lightOver(nodes).toVar(), whole = smoothstep(this.plan.x.mul(0.8), min(this.plan.x.mul(0.45), 7), away).mul(0.72).add(0.28).toVar(), under = clamp(float(1).sub(spine.y.max(0).div(max(stand, 0.05))), 0, 1).toVar(), behind = clamp(dot(from, sun.xz).mul(-3.4), 0, 1).mul(select(low, float(0), float(1)));
      const sunny = amongBlades(under.add(behind.mul(under.mul(0.4).add(0.25))), lush, sun.y).toVar(), airy = mix(float(1), mix(float(0.24), float(1), under.oneMinus().pow(1.35)), lush).toVar();
      If(top.not(), () => { sunny.assign(mix(sunny, float(1), 0.55)); airy.assign(mix(airy, float(1), 0.4)); });

      // ---- colour: around the mean of the turf picture, with the same slow changes as the ground below
      const mean = vec3(...turf).mul(meadowTint(field)).toVar(), age = r.z.mul(0.6).add(s.y.mul(0.4)).toVar(), dryness = select(straw, float(0.5), field.x.mul(0.16).add(select(low, float(0.2), float(0.035)))).toVar();
      if (bed) { mean.mulAssign(blondTint(bed.blond)); dryness.addAssign(bed.blond.mul(0.2)); }
      const dead = smoothstep(dryness.oneMinus().add(0.05), dryness.oneMinus().sub(0.05), age).oneMinus().toVar();
      const hue = mix(mix(vec3(1), vec3(0.86, 0.98, 1.22), fine), vec3(1.1, 1.08, 0.78), broad).mul(mix(vec3(0.9, 0.95, 1), vec3(1.12, 1.06, 0.92), breed.y)), green = mean.mul(hue).mul(s.x.mul(0.44).add(0.86)).toVar(), hay = mix(vec3(0.2, 0.158, 0.082), vec3(0.115, 0.082, 0.045), s.z).toVar();
      green.mulAssign(select(low, vec3(0.8, 0.84, 0.8), vec3(1)));
      const color = mix(green, hay, dead).toVar();
      // Brown and pale at the foot, fresh toward the tip; the very tips of old ones are dry.
      const foot = mix(vec3(1), vec3(0.74, 0.62, 0.56), whole).toVar(); color.assign(color.mul(mix(foot, vec3(1.3, 1.22, 0.96), smoothstep(0.02, 0.7, t)))); color.assign(mix(color, hay, smoothstep(0.78, 1, t).mul(smoothstep(0.7, 0.95, s.y)).mul(0.5)));
      // Heads of seeds, some still green or flushed with red, none of them white. Flowers of one colour stand together.
      const ripe = breed.z, seeds = mix(mix(vec3(0.1, 0.115, 0.045), vec3(0.125, 0.085, 0.066), smoothstep(0.3, 0.5, ripe)), vec3(0.185, 0.14, 0.076), smoothstep(0.55, 0.85, ripe)).mul(s.y.mul(0.3).add(0.85)), petals = mix(mix(vec3(0.5, 0.49, 0.43), vec3(0.52, 0.36, 0.022), smoothstep(0.42, 0.44, kinds.a)), vec3(0.2, 0.115, 0.34), smoothstep(0.56, 0.58, kinds.a));
      // What single flowers lose far off the tops of all blades take on together, some more and some less: the turf below them does the same (`meadowFar`).
      const handed = bed ? smoothstep(farMeadow.x, farMeadow.y, away).toVar() : null;
      if (bed && handed) color.assign(mix(color, ofFlower(bed.kind, (f) => vec3(...f.far)), clamp(bed.thick.mul(ofFlower(bed.kind, (f) => float(f.much))).mul(handed).mul(s.y.mul(1.2).add(0.4)).mul(t.mul(1.2).add(0.4)), 0, 0.8)));
      const flower = kind && handed ? mix(color, ofFlower(kind, (f) => vec3(...f.petals)).mul(s.y.mul(0.2).add(0.88)), handed.oneMinus()) : mix(green, petals, smoothstep(0.9, 0.95, t).mul(smoothstep(30, 18, away)));
      color.assign(select(stalk, mix(green.mul(vec3(1.05, 0.98, 0.8)), seeds, smoothstep(0.74, 0.84, t).mul(close)), select(bloom, flower, color)));
      // Where a front goes through, the blades turn their smooth backs up and the field runs pale. Petals have none. With drifts it does so by as much as the turf beyond the blades (`SWEEP`), and a front is seen to go on from one to the other.
      color.mulAssign(bed ? select(bloom, float(1), push.mul(t).mul(0.42).add(1)) : push.mul(t).mul(0.3).add(1)); vColor.assign(color);

      vLight.assign(spread([light4(a.z, 0), light4(a.z, 16), light4(a.w, 0), light4(a.w, 16)]));
      vShade.assign(vec4(mix(float(1), airy, whole).mul(mix(float(0.5), float(1), spread([0, 1, 2, 3].map((i) => float(bits(a.y, 10 + i * 2, 3)).div(3))))), mix(float(1), sunny, whole), side, t));
      // Light comes through a living blade, less through the thick of the stand, and little through hay. Below a third the shadow maps would take it for solid.
      vThin.assign(vec2(max(t.mul(0.32).add(0.52).mul(mix(float(1), sunny.mul(0.6).add(0.4), whole)).mul(dead.mul(-0.4).add(1)), 0.34), select(stalk.and(t.greaterThan(0.7)), float(1), float(0))));
      return place.sub(origin);
    })();

    m.colorNode = Fn((_: unknown, builder: N) => {
      // Blades are folded along their middle: one half looks left, the other right, and between them runs a paler rib. Flowers are not.
      const drifts = rich(builder), near = vAcross.w, only = (x: N): N => (drifts ? select(vHead.z.greaterThan(0.5), float(0), x) : x), fold = only(vShade.z.mul(0.5).mul(near)), rib = only(smoothstep(0.24, 0.0, vShade.z.abs()).mul(near).mul(vThin.y.oneMinus())), color = drifts ? vColor.toVar() : vColor;
      if (drifts) If(vHead.z.greaterThan(0.5), () => {
        const at = vHead.xy.toVar(), far = length(at).toVar(), kind = vHead.z.sub(1).toVar(), way = at.div(max(far, 0.05)).toVar();
        // Petals: turned about the middle eight times as fast as the place itself, a wave comes round eight times. No angle has to be asked for.
        for (let i = 0; i < 3; i++) way.assign(vec2(way.x.mul(way.x).sub(way.y.mul(way.y)), way.x.mul(way.y).mul(2)));
        color.mulAssign(mix(float(1), way.x.mul(0.17).add(0.86), smoothstep(0.35, 0.75, far).mul(near)));
        color.assign(mix(color, ofFlower(kind, (f) => vec3(...f.eye)), smoothstep(0.44, 0.3, far).mul(near.mul(0.6).add(0.4)))); color.assign(select(at.y.lessThan(-1.05), vec3(0.05, 0.075, 0.022), color));
      });
      cell.sky.assign(vLight.x); cell.lamp.assign(vLight.yzw); cell.open.assign(vShade.x); cell.relief.assign(vShade.y); cell.thin.assign(max(vThin.x.mul(rib.mul(-0.35).add(1)), 0.32));
      cell.normal.assign(normalize(vNormal.add(vAcross.xyz.mul(fold)))); cell.face.assign(vec3(0, 1, 0)); cell.rough.assign(mix(float(0.86), float(0.56), near)); cell.metal.assign(0); cell.glow.assign(vec3(0)); cell.spark.assign(0);
      // Seeds sit in two rows on their stalk and darken toward its middle.
      const seeds = sin(vShade.w.mul(210).add(sign(vShade.z).mul(1.6))).mul(0.24).mul(near).add(0.92);
      return vec4(max(color.mul(rib.mul(0.16).add(1)).mul(mix(float(1), seeds, vThin.y)), vec3(0.002)), 1);
    })();
    useCell(m, nodes);
    return m;
  }

  get triangles(): number { return this.geometry.reduce((n, g, i) => n + (this.meshes[i].visible ? (g.index!.count / 3) * g.instanceCount : 0), 0); }
  dispose(): void { for (const g of this.geometry) g.dispose(); (this.meshes[0].material as THREE.Material).dispose(); for (const m of this.meshes) m.removeFromParent(); }
}
