/**
 * The meadow: single blades that stand on the shaped ground, on level turf and on banks, and hang over cut edges.
 *
 * Every square of turf owns the same 480 blades at any distance. How many of them are drawn, and how wide, depends on the
 * distance of each blade alone, so a walk makes none of them jump: far off fewer and wider ones cover as much. Where they
 * end the picture on the ground has taken over their colour (`meadowTint`).
 */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import type { FrameView } from "../../../../contract";
import { MATTERS } from "../../../../world/matter";
import { GROUND_WORDS } from "../../../../world/skin";
import type { FrameNodes, QualityProfile, TerrainSource } from "../../../types";
import { cell } from "../cell";
import { TILES } from "../stuff";
import { useCell } from "../surface";
import {
  Fn, If, attribute, cos, cross, dot, float, hash33, int, ivec3, length, max, min, mix, modelWorldMatrix, normalize, positionGeometry, select, sin, smoothstep, sqrt, texture, uint, uniform, uniformArray, vec2, vec3, vec4, type N,
} from "../tsl";
import { bits, cornersOf, onSide, shapeSide, sideOf } from "./shape";
import type { GroundUniforms } from "./sheets";
import { meadowAt, meadowTint } from "./tone";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const shared = (type: string, name: string): N => (TSL as any).varyingProperty(type, name);

const PATCH = 40, PATCHES = 12, ALL = PATCH * PATCHES, SIZE = 32, FEET = 6;
/** Metres at which the last blade ends, the distance at which half of them are left, and the share of all blades there is at most. */
interface Plan { end: number; half: number; most: number }
const PLAN: Record<string, Plan> = { high: { end: 52, half: 11, most: 1 }, medium: { end: 36, half: 7, most: 0.84 }, low: { end: 20, half: 4, most: 0.5 }, phone: { end: 15, half: 3.4, most: 0.34 }, phoneLow: { end: 9, half: 2.6, most: 0.18 } };
export const planOf = (q: QualityProfile): Plan => PLAN[q.mobile ? (q.tier === "low" ? "phoneLow" : "phone") : q.tier];
/** Metres up to which blades have three, and two, segments. */
const BENDS = [7, 17] as const;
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

function patch(bends: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry(), at: number[] = [], index: number[] = [];
  for (let b = 0; b < PATCH; b++) {
    const first = at.length / 3;
    for (let k = 0; k < bends; k++) { const t = bends === 1 ? 0 : k / (bends - 0.35); at.push(-1, t, b, 1, t, b); }
    at.push(0, 1, b);
    for (let k = 0; k + 1 < bends; k++) { const p = first + k * 2; index.push(p, p + 1, p + 2, p + 2, p + 1, p + 3); }
    const p = first + (bends - 1) * 2; index.push(p, p + 1, p + 2);
  }
  g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3)); g.setIndex(index); g.instanceCount = 0; return g;
}

export interface MeadowDeps { nodes: FrameNodes; noise: THREE.Texture; terrain: TerrainSource; ground: GroundUniforms }

export class Meadow {
  readonly meshes: THREE.Mesh[];
  /** Where the ground under the blades begins and ends to lie in their shade. */
  readonly reach: N = uniform(new THREE.Vector2(14, 40));
  private readonly geometry = [3, 2, 1].map(patch);
  private readonly rooms: THREE.InstancedBufferAttribute[][] = [];
  private readonly turf = new WeakMap<Uint32Array, Uint32Array>();
  private readonly plan: N = uniform(new THREE.Vector3(44, 7.5, 1));
  private readonly feet = Array.from({ length: FEET }, () => new THREE.Vector4(0, -999, 0, 0));
  private readonly pressed = uniformArray(this.feet);
  private readonly last = { x: 1e9, y: 0, z: 0, yaw: 0, pitch: 0, stamp: -1 };
  private now: Plan;

  constructor(private readonly d: MeadowDeps, q: QualityProfile) {
    this.now = planOf(q);
    this.geometry.forEach((_, i) => { this.rooms.push(this.room(i, 1024)); });
    const material = this.material();
    this.meshes = this.geometry.map((g, i) => { const m = new THREE.Mesh(g, material); m.name = `real-meadow-${i}`; m.frustumCulled = false; m.renderOrder = -1; return m; });
    this.tune(q);
  }
  tune(q: QualityProfile): void { const p = this.now = planOf(q); this.plan.value.set(p.end, p.half, p.most); this.reach.value.set(p.half * 1.4, p.end * 0.9); this.last.stamp = -1; }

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
    const rings: { skin: Uint32Array; at: number; tag: number; k: number }[][] = [];
    for (const r of this.d.terrain.land()) {
      if (!r.skin || Math.hypot(Math.max(r.x - px, 0, px - r.x - SIZE), Math.max(r.z - pz, 0, pz - r.z - SIZE)) > p.end) continue;
      const words = r.skin.ground; let turf = this.turf.get(words); if (!turf) this.turf.set(words, (turf = turfOf(words)));
      const tag = ((((r.x - ox) / SIZE + 8) << 23) | (((r.z - oz) / SIZE + 8) << 27)) >>> 0;
      for (const i of turf) {
        const w = words[i], face = (w >>> 18) & 7, x = r.x + (w & 31) + 0.5 - px, y = ((w >>> 10) & 255) + (face === 2 ? 1.15 : 0.7) - py, z = r.z + ((w >>> 5) & 31) + 0.5 - pz, away = Math.hypot(x, y, z);
        if (away > p.end + 0.7) continue;
        const ahead = x * fx + y * fy + z * fz;
        if (ahead < -1 || Math.abs(x * rx + y * ry + z * rz) - ahead * tanX > 0.95 * sx || Math.abs(x * ux + y * uy + z * uz) - ahead * tanY > 0.95 * sy) continue;
        const share = dense(p, Math.max(0, away - 0.9)) * (face === 2 ? 1 : 0.75);
        (rings[Math.min(40, Math.floor(away / 1.5))] ??= []).push({ skin: words, at: i, tag, k: Math.max(1, Math.min(PATCHES, Math.ceil(share * PATCHES))) });
      }
    }
    const cut = BENDS.map((b) => Math.round(b / 1.5));
    [rings.slice(0, cut[0]), rings.slice(cut[0], cut[1]), rings.slice(cut[1])].forEach((part, g) => {
      let n = 0; for (const ring of part) if (ring) for (const t of ring) n += t.k;
      if (n * 4 > this.rooms[g][0].array.length) this.rooms[g] = this.room(g, Math.ceil(n * 1.4));
      const [a, b, c4] = this.rooms[g].map((x) => x.array as Uint32Array); let o = 0;
      for (const ring of part) if (ring) for (const { skin, at, tag, k } of ring) for (let j = 0; j < k; j++, o += 4) {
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

  private material(): THREE.MeshStandardNodeMaterial {
    const { nodes, noise, ground } = this.d, m = new THREE.MeshStandardNodeMaterial(); m.name = "real-meadow"; m.side = THREE.DoubleSide; m.fog = false;
    const vColor = shared("vec3", "vMeadowColor"), vNormal = shared("vec3", "vMeadowNormal"), vAcross = shared("vec4", "vMeadowAcross"), vLight = shared("vec4", "vMeadowLight"), vShade = shared("vec4", "vMeadowShade");
    const turf = TILES.grass_top.mean;

    m.positionNode = Fn(() => {
      const a = attribute("skinA", "uvec4").toVar(), b = attribute("skinB", "uvec4").toVar(), side = positionGeometry.x, t = positionGeometry.y, o = sideOf(a, b), body = cornersOf(attribute("skinC", "uvec4")), slope = body.counts.reduce((x, y) => x.add(y)).mul(0.25).mul(ground.form).toVar(), origin = modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xyz;
      const corner = origin.add(o.cell).toVar(), number = float(bits(a.y, 0, 1023)).mul(PATCH).add(positionGeometry.z).toVar();
      const matter = int(bits(a.y, 18, 31)).toVar(), sandy = matter.equal(int(SAND)).toVar(), straw = matter.equal(int(DRY)).or(sandy).toVar(), top = o.face.equal(int(2)).toVar();
      const key = vec3(corner.x.add(8192), corner.y.mul(4096).add(float(o.face).mul(512)).add(number), corner.z.add(8192)).add(0.5).toVar(), r = hash33(ivec3(key)).toVar(), s = hash33(ivec3(key.add(vec3(71, 113, 7919)))).toVar();

      // ---- where it stands. Most blades belong to a tuft and lean out of it, the rest fills the ground between.
      const st = r.xy.toVar(), world = corner.add(onSide(o, st.x, st.y)).toVar(), tile = TSL.floor(world.xz.mul(2.1)).toVar() as N, tuft = hash33(ivec3(vec3(tile.x.add(20000), tile.y.add(20000), 31).add(0.5))).toVar();
      const heart = tile.add(tuft.xy.mul(0.7).add(0.15)).div(2.1), out2 = world.xz.sub(heart).toVar(), drawn = select(top, s.x.mul(0.72), float(0)).toVar();
      st.assign(TSL.clamp(vec2(st.x.sub(out2.x.mul(drawn)), st.y.sub(out2.y.mul(drawn))), 0.004, 0.996) as N);
      // Below an edge only its upper part is grown over, a low bank nearly down to its foot.
      const step1 = int(10).add(int(o.normal.x)).add(int(o.normal.z).mul(9)), low = float(b.x.shiftRight(uint(step1)).bitAnd(uint(1))).toVar(), deep = mix(mix(mix(float(0.14), float(0.3), low), mix(float(0.24), float(0.92), low), ground.form), float(1), slope).toVar();
      If(top.not(), () => { st.y.assign(float(1).sub(r.y.mul(mix(r.y.mul(0.4).add(0.6), float(1), slope)).mul(deep))); });
      const inside = onSide(o, st.x, st.y).toVar(), at = corner.add(inside).toVar(), gap = ground.eye.sub(at).toVar(), away = length(gap).toVar(), shape = shapeSide(o, body, inside, at, st.x, st.y, ground.form, away, ground.lumps), up = shape.out.toVar();

      // ---- how much stands here
      const field = meadowAt(noise, at.xz).toVar(), share = this.plan.z.div(away.div(this.plan.y).mul(away.div(this.plan.y)).add(1)).toVar(), rank = number.add(s.z).div(ALL).toVar();
      const cover = mix(float(0.1), float(1), field.y).mul(mix(select(top, float(1), float(0.5)), smoothstep(0.38, 0.66, up.y), slope)).mul(mix(float(0.55), float(1), smoothstep(0.15, 0.5, tuft.z))).mul(select(sandy, smoothstep(0.72, 0.8, tuft.y).mul(0.6), float(1))).toVar();
      const grown = smoothstep(rank.mul(0.78), rank, share.mul(cover)).mul(smoothstep(this.plan.x, this.plan.x.mul(0.72), away.add(s.y.mul(this.plan.x).mul(0.12)))).toVar();
      // Kinds: 0 fine and bent, 1 broad, 2 a stalk gone to seed.
      const odd = TSL.fract(s.x.mul(91.7).add(r.z.mul(13.1))) as N, broadleaf = odd.lessThan(0.2).toVar(), stalk = odd.greaterThan(mix(float(0.985), float(0.93), field.x)).and(top).toVar();
      const tall = mix(float(0.12), float(0.34), field.z).mul(mix(float(0.85), float(1.2), field.x)).mul(tuft.z.mul(0.55).add(0.7)).mul(r.z.mul(0.85).add(0.45)).toVar();
      tall.mulAssign(select(stalk, float(1.75), float(1))); tall.assign(min(tall, 0.52)); tall.mulAssign(select(top, float(1), float(0.8))); tall.mulAssign(grown.mul(0.6).add(0.4).mul(smoothstep(0, 0.12, grown)));

      // ---- how it bends: its own way, out of the tuft, down over an edge, before the wind and under feet
      const blow = vec2(0.83, 0.56), gust: N = texture(noise, at.xz.mul(0.017).sub(blow.mul(nodes.time.mul(0.021)))).level(0).r.toVar(), push = smoothstep(0.35, 0.85, gust).mul(0.5).add(0.06).toVar(), flutter = sin(nodes.time.mul(s.z.mul(1.6).add(2.6)).add(r.x.mul(6.28)).add(at.x)).mul(push.mul(0.2).add(0.04));
      const spin = r.y.mul(57.3).add(tuft.x).fract().mul(6.2832).toVar(), own = vec2(cos(spin), sin(spin)).toVar();
      const lean = own.mul(s.x.mul(s.x).mul(0.85).add(0.12)).add(out2.mul(1.5)).add(blow.mul(push.add(flutter))).add(up.xz.mul(mix(float(0.7), float(1.25), up.y.oneMinus()))).toVar();
      const press = float(0).toVar();
      If(away.lessThan(14), () => { for (let i = 0; i < FEET; i++) { const f = this.pressed.element(i), d = at.xz.sub(f.xz).toVar(), n = length(d).toVar(), k = smoothstep(f.w, f.w.mul(0.35), n).mul(smoothstep(0.7, 0.2, at.y.sub(f.y).abs())).mul(smoothstep(0, 0.01, f.w)); press.assign(max(press, k)); lean.addAssign(d.div(max(n, 0.05)).mul(k.mul(1.6))); } });
      tall.mulAssign(press.mul(0.4).oneMinus());
      // No blade reaches closer to the eye than a hand's length: right before it a single one would be a pale bar over the whole picture.
      tall.assign(min(tall, max(away.sub(0.34), 0)));
      const bend = min(length(lean), 1.35).toVar(), aim = lean.div(max(length(lean), 1e-3)).toVar(), stiff = select(stalk, float(0.45), float(1));
      const reach = tall.mul(bend).mul(stiff), rise = tall.mul(max(bend.mul(bend).mul(0.34).mul(stiff).oneMinus(), 0.24)), droop = tall.mul(max(bend.sub(0.75), 0)).mul(1.3).mul(stiff);
      const arc = t.mul(sqrt(t)), spine = vec3(aim.x.mul(reach).mul(arc), rise.mul(t.mul(2).sub(t.mul(t)).mul(0.4).add(t.mul(0.6))).sub(droop.mul(t).mul(t).mul(t)), aim.y.mul(reach).mul(arc)).toVar();
      const along = normalize(vec3(aim.x.mul(reach).mul(sqrt(t)).mul(1.5), rise.mul(float(1.4).sub(t.mul(0.8))).sub(droop.mul(t).mul(t).mul(3)), aim.y.mul(reach).mul(sqrt(t)).mul(1.5)).add(vec3(0, 1e-4, 0))).toVar();

      // ---- how wide it is. Nothing gets thinner than a good part of a pixel, or a far meadow would crawl.
      const look = gap.div(max(away, 0.05)).toVar(), flat = vec3(aim.y.negate(), 0, aim.x), toEye = normalize(cross(along, look).add(1e-4)).toVar(), across = normalize(mix(flat.mul(select(dot(flat, toEye).lessThan(0), float(-1), float(1))), toEye, smoothstep(3, 14, away).mul(0.5).add(0.3))).toVar();
      const slim = select(stalk, float(0.0013), select(broadleaf, float(0.0048), float(0.0028))).mul(s.z.mul(0.6).add(0.7)).toVar(), pixel = away.mul(this.d.ground.pixel.mul(1.08));
      const wide = max(slim.mul(away.mul(0.075).add(1)), pixel).mul(smoothstep(0, 0.35, grown)).toVar();
      // A stalk carries its seeds in the upper third.
      const taper = select(stalk, mix(float(1), float(2.4), smoothstep(0.55, 0.75, t)), float(1).sub(t.mul(t).mul(0.82)));
      const root = shape.place.sub(up.mul(0.012)).toVar(), place = root.add(spine).add(across.mul(side).mul(wide).mul(taper)).toVar();

      const n = normalize(cross(across, along)).toVar(); n.mulAssign(select(dot(n, look).lessThan(0), float(-1), float(1)));
      // A field far off is lit like the ground it stands on.
      vNormal.assign(normalize(mix(n, up, smoothstep(2, 26, away).mul(0.5).add(0.4)))); vAcross.assign(vec4(across, smoothstep(12, 3, away)));

      // ---- colour: around the mean of the turf picture, with the same slow changes as the ground below
      const mean = vec3(...turf).mul(meadowTint(field)).toVar(), age = r.z.mul(0.6).add(s.y.mul(0.4)).toVar(), dryness = select(straw, float(0.62), field.x.mul(0.34).add(0.05)).toVar(), dead = smoothstep(dryness.oneMinus().add(0.08), dryness.oneMinus().sub(0.06), age).oneMinus().toVar();
      const green = mean.mul(mix(vec3(0.72, 0.9, 0.66), vec3(1.32, 1.2, 0.98), s.x)).toVar(), hay = mix(vec3(0.27, 0.215, 0.115), vec3(0.17, 0.115, 0.06), s.z).toVar(), color = mix(green, hay, dead).toVar();
      // Pale and brown at the root, a little yellower toward the tip; old tips are dry.
      color.assign(mix(color.mul(vec3(1.02, 0.84, 0.72)), color.mul(vec3(1.1, 1.06, 0.92)), smoothstep(0.02, 0.6, t))); color.assign(mix(color, hay, smoothstep(0.72, 1, t).mul(smoothstep(0.55, 0.85, s.y)).mul(0.65)));
      color.assign(select(stalk, mix(vec3(0.2, 0.18, 0.08), vec3(0.24, 0.185, 0.105), t), color));
      vColor.assign(color);

      const light4 = (w: N, from: number): N => vec4(bits(w, from + 12, 15), bits(w, from + 8, 15), bits(w, from + 4, 15), bits(w, from, 15)).div(15), level = (c: N[]): N => mix(mix(c[0], c[1], st.x), mix(c[3], c[2], st.x), st.y);
      vLight.assign(level([light4(a.z, 0), light4(a.z, 16), light4(a.w, 0), light4(a.w, 16)]));
      const crowd = field.y.mul(0.5).add(0.35).mul(smoothstep(this.plan.x.mul(0.7), 6, away).mul(0.6).add(0.4)), deepness = t.oneMinus().mul(t.oneMinus()).mul(crowd).toVar();
      vShade.assign(vec4(deepness.mul(0.62).oneMinus().mul(mix(float(0.5), float(1), level([0, 1, 2, 3].map((i) => float(bits(a.y, 10 + i * 2, 3)).div(3))))), deepness.mul(0.5).oneMinus(), side, t));
      return place.sub(origin);
    })();

    m.colorNode = Fn(() => {
      // Blades are folded along their middle: one half looks left, the other right.
      const fold = vShade.z.mul(0.55).mul(vAcross.w), rib = float(1).sub(smoothstep(0.22, 0.0, vShade.z.abs()).mul(0.2).mul(vAcross.w));
      cell.sky.assign(vLight.x); cell.lamp.assign(vLight.yzw); cell.open.assign(vShade.x); cell.relief.assign(vShade.y); cell.thin.assign(vShade.w.mul(0.3).add(0.5));
      cell.normal.assign(normalize(vNormal.add(vAcross.xyz.mul(fold)))); cell.face.assign(vec3(0, 1, 0)); cell.rough.assign(mix(float(0.86), float(0.58), vAcross.w)); cell.metal.assign(0); cell.glow.assign(vec3(0)); cell.spark.assign(0);
      return vec4(max(vColor.mul(rib), vec3(0.002)), 1);
    })();
    useCell(m, nodes);
    return m;
  }

  get triangles(): number { return this.geometry.reduce((n, g, i) => n + (this.meshes[i].visible ? (g.index!.count / 3) * g.instanceCount : 0), 0); }
  dispose(): void { for (const g of this.geometry) g.dispose(); (this.meshes[0].material as THREE.Material).dispose(); for (const m of this.meshes) m.removeFromParent(); }
}
