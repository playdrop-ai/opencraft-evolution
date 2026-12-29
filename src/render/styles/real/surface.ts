/** Ground, rock, wood, leaves and made blocks: one physically based shader fed by the baked recipes and the look tables. */
import * as THREE from "three/webgpu";
import { BLOCK } from "../../../content/blocks";
import type { FrameNodes, TerrainVertex } from "../../types";
import { ownerCell, swayPosition } from "../../core/decode";
import { lampGain, lampPeak } from "../../core/hush";
import { deadGlass } from "../../core/lamps";
import { awake } from "../../core/surface-table";
import { cell } from "./cell";
import { drawCracks } from "./cracks";
import { paintLamps } from "./lamp-paint";
import type { SurfaceAtlas } from "./atlas";
import { drawnCover, drawnHere, type DrawnMaps } from "./drawn";
import { RECIPE_NAMES } from "./recipes";
import { HOST, isLog, isSeam, isSnow, isTurf } from "./roles";
import { grassReach, meadow } from "./grass-reach";
import type { ShapedVertex } from "./rims";
import { ROWS, type LookTables } from "./looks";
import type { Sky } from "./sky";
import { ownWay, stillWay } from "./view";
import { throughCrown } from "./through";
import {
  Break, Discard, Fn, If, Loop, abs, cameraPosition, cameraViewMatrix, clamp, cos, dFdx, dFdy, dot, exp, float, floor, fract, frontFacing, hash33, int, ivec2, ivec3, max, min, mix, mrt, pow, normalize, output, positionWorld,
  select, sin, smoothstep, sqrt, step, texture, textureLoad, uniform, vec2, vec3, vec4, luminance, type N,
} from "./tsl";

export interface SurfaceDeps { vertex: TerrainVertex; nodes: FrameNodes; atlas: SurfaceAtlas; looks: LookTables; drawn: DrawnMaps; sky: Sky; noise: THREE.Texture }

/** How far weather has worked on the ground around the player. Glides when the player crosses into another region. */
const WEATHER: Record<string, [moss: number, wet: number, dust: number, frost: number]> = {
  plains: [0.35, 0.2, 0, 0], forest: [0.6, 0.35, 0, 0], birch_forest: [0.45, 0.25, 0, 0], taiga: [0.4, 0.3, 0, 0.2], snowy_peaks: [0.05, 0.1, 0, 0.6], desert: [0, 0, 0.5, 0], red_canyon: [0, 0, 0.4, 0],
  swamp: [0.65, 0.65, 0, 0], river: [0.4, 0.4, 0, 0], lake: [0.4, 0.4, 0, 0], beach: [0.1, 0.3, 0, 0], caves: [0.1, 0.5, 0, 0],
};
/** Snow is one pale tone with little spread; the light makes its shapes. */
export const SNOW = { tone: 0.8, spread: 0.46, spark: 0.8 } as const;
/** How far the thick bands of the land move the tone of a wall. */
const AGES = 0.46;
/** What glows in the rock is meant to be seen under the noon sun too, which outshines it many times over. */
export const DAY_GLOW = 3.4;
const byDay = (sky: Sky, open: N): N => mix(float(1), float(DAY_GLOW), open.mul(sky.night.oneMinus()));
/** Metres from the top edge down to the hem of the turf. */
export const HEM = 0.13;
/** Beds of earth and rock lie almost level and rise and fall slowly across the land, the same on every side of a block. */
const bedTilt = (at: N): N => sin(at.x.mul(0.071).add(sin(at.z.mul(0.053)).mul(1.4))).mul(0.42).add(sin(at.z.mul(0.087).add(1.7)).mul(0.36));

export class SurfaceShader {
  readonly weather: N;
  /** Distance in blocks up to which relief is traced. */
  readonly reach: N;
  /** Leave out near faces that bend, because shaped sheets stand there. Set before the first picture. */
  swap = false;
  private readonly goal = new THREE.Vector4(0.6, 0.3, 0, 0);
  private started = false;

  /** `chips`: worn edges change the outline too. Costs the GPU its early rejection of hidden ground. */
  constructor(private readonly d: SurfaceDeps, private readonly steps: number, private readonly chips = steps > 9, private readonly shaped?: ShapedVertex, like?: SurfaceShader) {
    this.weather = like?.weather ?? uniform(new THREE.Vector4(0.6, 0.3, 0, 0)); this.reach = like?.reach ?? uniform(22);
  }

  setReach(blocks: number): void { this.reach.value = Math.max(0.01, blocks); }

  update(region: string, dt: number): void {
    const key = region.toLowerCase().replace(/\s+/g, "_"), w = WEATHER[key] ?? WEATHER.plains;
    this.goal.set(...w);
    this.weather.value.lerp(this.goal, this.started ? Math.min(1, dt * 0.25) : 1);
    this.started = true;
  }

  /** Material for one bucket of the shared region mesh. `place`: a changed vertex, for a look that draws a part of the blocks itself. */
  terrain(bucket: "opaque" | "cutout", place?: (v: TerrainVertex, position: N) => N): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial(); m.name = `real-${bucket}`;
    const v = this.d.vertex, cut = bucket === "cutout";
    const at = cut ? swayPosition(v, this.d.nodes.time) : v.position; m.positionNode = place ? place(v, at) : at;
    m.colorNode = this.shade(cut); m.userData.sparkle = !cut;
    useCell(m, this.d.nodes);
    m.fog = false;
    if (cut) m.side = THREE.DoubleSide;
    return m;
  }

  /** The same material on the shaped sheets of `rims.ts`, which bring their own vertex. `lit` is the place the light is asked at, `clip` where the sheet is drawn. */
  rims(vertex: ShapedVertex, lit: N, clip: N): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial(); m.name = "real-rims"; m.fog = false;
    const own = new SurfaceShader({ ...this.d, vertex }, Math.min(this.steps, 9), false, vertex, this);
    m.positionNode = lit; m.vertexNode = clip; m.colorNode = own.shade(false); m.userData.sparkle = true; useCell(m, this.d.nodes);
    // Laid over the plain block instead of taking its place: win where both lie in one plane.
    if (!this.swap) { m.polygonOffset = true; m.polygonOffsetFactor = m.polygonOffsetUnits = -2; }
    return m;
  }

  /** Cut-out test alone, for the shadow pass. */
  coverage(): N {
    const v = this.d.vertex, row = v.block.mul(3), numbers = this.number(row, 0), flags = this.number(row, 3);
    const a: N = texture(this.d.atlas.detail, this.tileUv(v.uv.mul(numbers.y), numbers.w)).depth(int(numbers.x)).level(1).w;
    return select(this.number(row, 5).w.greaterThan(0.5), drawnCover(this.d.drawn, v).greaterThan(0.45), flags.z.lessThan(0.5).or(a.greaterThan(this.ragged(0.5))));
  }

  /** World cell of the block this surface belongs to. */
  private get owner(): N { return this.shaped?.cell ?? ownerCell(this.d.vertex); }

  private number(row: N, column: number): N { return textureLoad(this.d.looks.numbers, ivec2(int(column), int(row))); }
  private color(row: N, tone: N): N { return texture(this.d.looks.ramp, vec2(clamp(tone, 0, 1).mul(30 / 32).add(1 / 32), float(row).add(0.5).div(ROWS))).level(0).rgb; }

  /** Mirrors tiles that fill exactly one block, so neighbours differ although the drawing is the same. */
  private tileUv(uv: N, kind: N): N {
    const v = this.d.vertex, r = hash33(ivec3(this.owner).add(4096)), plant = v.face.equal(int(6));
    const f = fract(v.uv), flipped = vec2(select(r.x.greaterThan(0.5), f.x.oneMinus(), f.x), select(r.y.greaterThan(0.5).and(plant.not()), f.y.oneMinus(), f.y));
    return select(kind.greaterThan(1.5), flipped, uv);
  }

  /** Leaves thin out toward the open edges of their block, so a crown does not end in a straight cut. */
  private ragged(least: number): N {
    const v = this.d.vertex, p = fract(v.uv), torn: N = texture(this.d.noise, v.worldPosition.xy.add(v.worldPosition.zz).mul(0.31)).level(0), near = vec4(p.x, p.x.oneMinus(), p.y, p.y.oneMinus()).div(torn.b.mul(0.22).add(0.04)).oneMinus().clamp(0, 1).mul(v.edges);
    // Far off the small gaps have blurred together: keep the crown as full as it is up close.
    const far = smoothstep(14, 60, cameraPosition.sub(v.worldPosition).length());
    return select(v.face.equal(int(6)), float(least), max(max(near.x, near.y), max(near.z, near.w)).mul(mix(float(1.3), float(0.7), far)).add(mix(float(least), float(least * 0.72), far)));
  }

  private shade(cut: boolean): N {
    const { vertex: v, atlas, sky, nodes, noise } = this.d, weather = this.weather;
    return Fn(() => {
      const wp = v.worldPosition.toVar(), eye = cameraPosition.sub(wp).toVar(), dist = eye.length().toVar(), look = eye.div(dist).toVar();
      const upFace = v.face.equal(int(2)).toVar(), downFace = v.face.equal(int(3)), axisX = v.face.lessThan(int(2)), wall = v.face.greaterThan(int(3)).or(axisX).and(v.face.notEqual(int(6))).toVar();
      const facing = cut ? select(frontFacing, float(1), float(-1)) : float(1), face = v.normal.toVar();
      const inBlock = fract(v.uv).toVar();

      // Broad noises that belong to the place, not to the tile. They keep a hillside from repeating.
      const flat = select(axisX, wp.zy, select(wall, wp.xy, wp.xz)).toVar();
      const broad: N = texture(noise, flat.mul(0.021).add(wp.yz.mul(0.0037))).level(0).toVar(), patch: N = texture(noise, flat.mul(0.11).add(0.37)).level(0).toVar(), fine: N = texture(noise, flat.mul(0.83)).toVar();

      // Turf ends in a plaited hem along the top edge of its block.
      const turf = isTurf(v.block).toVar(), hem = patch.g.sub(0.5).mul(0.03).add(HEM).toVar(), below = inBlock.y.oneMinus().sub(hem).toVar();
      const hang = cut ? float(0) : turf.and(wall).and(v.edges.w.greaterThan(0.5)).and(below.lessThan(0)).select(float(1), float(0)).toVar();
      // A log shows its rings at its two ends, whichever way it lies.
      const lies = v.variant.bitAnd(int(3)), log = isLog(v.block).toVar(), end = select(lies.equal(int(1)), axisX, select(lies.equal(int(2)), v.face.greaterThan(int(3)), upFace.or(downFace)));
      const row = v.block.mul(3).add(select(log, select(end, int(1), int(0)), select(upFace.or(hang.greaterThan(0.5)), int(1), select(downFace, int(2), int(0))))).toVar();
      // Place inside the block, for things made of more than one matter.
      const part = wp.sub(ownerCell(v)).toVar();
      const A = this.number(row, 0).toVar(), B = this.number(row, 1).toVar(), C = this.number(row, 2).toVar(), D = this.number(row, 3).toVar(), E = this.number(row, 4).toVar();
      if (!cut) A.assign(mix(A, vec4(RECIPE_NAMES.indexOf("lip"), 1, 0.05, 1), hang));
      const layer = int(A.x.add(0.5)).toVar();

      // Two shifted copies of the tile, chosen by the broad noise, hide its repeat. Beds may only slide along their length.
      const uv = this.tileUv(v.uv.mul(A.y), A.w).toVar(), dx = dFdx(v.uv).mul(A.y).toVar(), dy = dFdy(v.uv).mul(A.y).toVar(), level = step(A.w, -0.5).toVar();
      if (!cut) {
        uv.y.addAssign(level.mul(bedTilt(wp)).mul(A.y));
        const flat1 = vec2(1, -1 / HEM); If(hang.greaterThan(0.5), () => { uv.assign(vec2(v.uv.x, inBlock.y.oneMinus().div(hem))); dx.mulAssign(flat1); dy.mulAssign(flat1); });
      }
      const pickAt = patch.r.mul(3.1).add(broad.g.mul(5.3)).toVar(), pick = floor(pickAt).toVar(), free = step(A.w, 0.5).toVar(), slide = vec2(free, free.mul(level.oneMinus()));
      const shift = (i: N): N => fract(sin(vec2(3.1, 7.7).mul(i.add(1))).mul(43.7)).mul(slide);
      const s1 = shift(pick).toVar(), s2 = shift(pick.add(1)).toVar(), share = smoothstep(0.32, 0.68, pickAt.sub(pick)).mul(free).toVar();
      const heightAt = (o: N): N => mix(
        texture(atlas.detail, uv.add(o).add(s1)).depth(layer).grad(dx, dy).x,
        texture(atlas.detail, uv.add(o).add(s2)).depth(layer).grad(dx, dy).x, share);

      const T = v.tangent.toVar(), Bt = v.bitangent.toVar(), move = vec2(0).toVar(), shade = float(1).toVar();
      // Relief fades with distance and where the eye only grazes the face, since the walk would smear there.
      const depth = A.z.mul(smoothstep(this.reach, this.reach.mul(0.45), dist)).mul(smoothstep(0.03, 0.3, dot(look, face).abs())).toVar();
      if (!cut && this.steps > 0) {
        If(depth.greaterThan(0.002), () => {
          // Walk the view ray down through the height field until it meets the surface.
          const vt = vec3(dot(look, T), dot(look, Bt), max(dot(look, face), 0.09)), per = vt.xy.div(vt.z).mul(depth).mul(A.y).negate().toVar();
          const count = mix(float(this.steps), float(this.steps * 0.55), vt.z).ceil().toVar(), dStep = float(1).div(count).toVar();
          const ray = float(1).toVar(), last = float(1).toVar(), h = heightAt(vec2(0)).toVar(), hLast = h.toVar();
          Loop({ start: int(0), end: int(this.steps + 1), name: "p" }, () => {
            If(h.greaterThanEqual(ray), () => { Break(); });
            last.assign(ray); hLast.assign(h); ray.subAssign(dStep); h.assign(heightAt(per.mul(ray.oneMinus())));
          });
          const over = hLast.sub(last).abs(), under = h.sub(ray).abs(), hit = mix(ray, last, under.div(over.add(under).add(1e-4)));
          move.assign(per.mul(hit.oneMinus()));
          // Then a short walk toward the light, so that stones and blades shade their neighbours.
          const L = sky.lightDir, lt = vec3(dot(L, T), dot(L, Bt), dot(L, face)).toVar();
          If(lt.z.greaterThan(0.02).and(depth.greaterThan(A.z.mul(0.25))), () => {
            const start = heightAt(move).toVar(), toLight = lt.xy.div(max(lt.z, 0.12)).mul(depth).mul(A.y).toVar(), hidden = float(0).toVar();
            for (let i = 1; i <= 5; i++) {
              const k = (i / 5) ** 1.5 * 0.7;
              hidden.assign(max(hidden, heightAt(move.add(toLight.mul(k))).sub(start.add(k)).mul(1.25 - i * 0.12)));
            }
            shade.assign(smoothstep(0.02, 0.2, hidden).mul(0.85).oneMinus());
          });
        });
      }

      const at1 = uv.add(move).add(s1), at2 = uv.add(move).add(s2);
      const d1: N = texture(atlas.detail, at1).depth(layer).grad(dx, dy).toVar(), d2: N = texture(atlas.detail, at2).depth(layer).grad(dx, dy).toVar();
      const e1: N = texture(atlas.relief, at1).depth(layer).grad(dx, dy), e2: N = texture(atlas.relief, at2).depth(layer).grad(dx, dy);
      const by = clamp(share.add(d2.x.sub(d1.x).mul(share.mul(share.oneMinus()).mul(4))), 0, 1).toVar();
      const detail = mix(d1, d2, by).toVar(), relief = mix(e1, e2, by).toVar();
      const seam = isSeam(v.block).toVar();
      // Where a seam meets other rock its shapes break off unevenly before the border, and from there on lies the very stone of
      // the neighbour, bed for bed, so a vein ends in the rock and no block shows its square.
      if (!cut) If(seam.and(max(max(v.seams.x, v.seams.y), max(v.seams.z, v.seams.w)).greaterThan(0.5)), () => {
        const jag = (t: N, n: N): N => abs(fract(t.mul(2.6).add(n.mul(3))).sub(0.5)).mul(0.3).add(n.mul(0.08));
        const room = vec4(inBlock.x, inBlock.x.oneMinus(), inBlock.y, inBlock.y.oneMinus()).sub(vec4(jag(inBlock.y, patch.g), jag(inBlock.y, patch.b), jag(inBlock.x, patch.r), jag(inBlock.x, patch.b))).add(vec4(1).sub(v.seams).mul(9)).toVar();
        const least = min(min(room.x, room.y), min(room.z, room.w)).toVar(), stone = least.mul(-28).add(1.5).clamp(0, 1).toVar();
        const lie = this.tileUv(v.uv.mul(0.5), float(-1)).toVar(); lie.y.addAssign(bedTilt(wp).mul(0.5)); lie.addAssign(move);
        const along = (i: N): N => vec2(fract(sin(i.add(1).mul(3.1)).mul(43.7)), 0), slab = int(RECIPE_NAMES.indexOf("slab")), over = smoothstep(0.32, 0.68, pickAt.sub(pick));
        const read = (map: N): N => mix(texture(map, lie.add(along(pick))).depth(slab).grad(dx, dy), texture(map, lie.add(along(pick.add(1)))).depth(slab).grad(dx, dy), over);
        const d3 = read(atlas.detail).toVar(), e3 = read(atlas.relief);
        detail.assign(mix(detail, vec4(d3.xy, 0, d3.w), stone)); relief.assign(mix(relief, e3, stone));
      });
      // What is known by its drawing leaves the recipes here and takes its colours from the drawing further down.
      const drawn = this.number(v.block.mul(3), 5).w.greaterThan(0.5).toVar(), shown = drawnHere(this.d.drawn, v);
      detail.assign(select(drawn, vec4(0.5, 0.5, 0, 1), detail)); relief.assign(select(drawn, vec4(0.5, 0.5, 1, 1), relief));
      if (cut) Discard(drawn.and(shown.paint.w.lessThan(0.45)));
      if (cut) Discard(D.z.greaterThan(0.5).and(relief.w.mul(0.5).add(detail.w.mul(0.5)).lessThan(this.ragged(0.5))));

      const snowy = isSnow(v.block).and(upFace).toVar();
      // Colour: the tile's tone, moved by place, height and block.
      const own = hash33(ivec3(this.owner).add(2048)).toVar(), layered = E.x.greaterThan(0.5);
      const under = cut ? float(0) : turf.and(upFace).select(smoothstep(grassReach.y, grassReach.x, dist), float(0)).toVar();
      const tone = detail.y.sub((under as N).mul(0.1)).add(broad.r.sub(0.5).mul(0.5)).add(patch.r.sub(0.5).mul(0.22)).add(own.x.sub(0.5).mul(select(A.w.greaterThan(0.5), float(0.07), cut ? 0.2 : 0.0))).toVar();
      // Many thin beds far off would only flicker: their tones draw together, and the wide bands below take over.
      if (!cut) tone.assign(select(layered, mix(tone, float(0.42), smoothstep(8, 34, dist).mul(0.9)), select(wall, mix(tone, float(0.45), smoothstep(22, 70, dist).mul(0.65)), tone)));
      // Whole ages of the land lie over each other in bands a few blocks thick, and those carry as far as one can see.
      if (!cut) If(wall, () => { tone.addAssign(this.ages(wp, flat).sub(0.5).mul(AGES).mul(hang.oneMinus()).mul(clamp(D.y.mul(2), 0, 1))); });
      // Snow lies thick: its hollows stay pale.
      if (!cut) tone.assign(select(snowy, detail.y.sub(0.5).mul(SNOW.spread).add(SNOW.tone).add(patch.r.sub(0.5).mul(0.08)), tone));
      const color = this.color(row, tone).toVar(), rough = mix(B.x, detail.w.mul(0.7).add(B.x.mul(0.5)), select(D.z.greaterThan(0.5), float(0), float(0.45))).toVar();
      const accent = detail.z.toVar();
      if (!cut) {
        // Ground in section: plum earth, rust beds, and pale pebbles and root threads.
        If(layered, () => {
          // Rust comes and goes along a bank, so no two hillsides wear the same stripes.
          accent.mulAssign(smoothstep(0.36, 0.64, broad.b.mul(0.7).add(patch.g.mul(0.3)))).mulAssign(weather.w.mul(-0.8).add(0.86)).mulAssign(smoothstep(60, 14, dist).mul(0.55).add(0.45));
          color.assign(mix(color, this.color(v.block.mul(3).add(2), tone), accent)); accent.assign(0); detail.w.mulAssign(smoothstep(30, 7, dist).mul(0.86).add(0.14));
          color.assign(mix(color, mix(E.yzw, C.xyz, smoothstep(0.42, 0.62, detail.y)).mul(detail.y.mul(0.6).add(0.6)), detail.w)); rough.assign(mix(B.x, 0.62, detail.w));
        });
      }
      const metal = B.y.mul(select(seam, accent, float(1))).toVar();
      // Seam tones paint the mineral only; its host is always common stone.
      const host = this.color(int(HOST * 3), tone);
      color.assign(select(seam, mix(host, this.color(row, detail.y), smoothstep(0.2, 0.7, accent)), mix(color, C.xyz, accent.mul(0.85))));
      rough.assign(select(seam, mix(float(0.8), B.x, accent), rough));
      const shutter = float(1).toVar(); if (cut) this.lamps(color, rough, metal, part, shutter);
      // Large noise keeps a wall of drawn blocks from looking like paper.
      color.assign(select(drawn, shown.paint.rgb.mul(0.78).mul(fine.b.mul(0.24).add(0.88)), color)); rough.assign(select(drawn, shown.relief.y, rough)); metal.assign(select(drawn, shown.relief.w.mul(0.8), metal));
      // The hem is turf that has dried and gathered dust: duller than the growth above it.
      if (!cut) color.mulAssign(mix(vec3(1), vec3(0.62, 0.6, 0.62).mul(inBlock.y.oneMinus().div(HEM).mul(-0.35).add(1.12)), hang));
      if (!cut) If(v.block.equal(int(BLOCK.grass_block)).and(row.sub(v.block.mul(3)).equal(int(1))), () => { color.mulAssign(meadow(noise, wp.xz)); });
      // A slow drift between warm and cool, as real ground has.
      color.mulAssign(mix(vec3(1.09, 1.0, 0.9), vec3(0.93, 1.0, 1.08), broad.a).mul(broad.g.mul(0.24).add(0.88)));

      const calm = (cut ? smoothstep(85, 18, dist).mul(0.75).add(0.25) : select(layered, smoothstep(38, 9, dist).mul(0.85).add(0.15), smoothstep(85, 18, dist).mul(0.75).add(0.25))).toVar(), slopeXY = relief.xy.mul(2).sub(1).mul(calm).mul(select(snowy, float(1.35), float(1))).mul(cut ? 0.7 : 1).toVar(), n = vec3(slopeXY, sqrt(max(slopeXY.dot(slopeXY).oneMinus(), 0.05))).toVar();
      if (!cut) {
        // Grit too fine for the tiles, close to the eye only.
        const close = smoothstep(7, 1.5, dist).toVar();
        If(close.greaterThan(0.01), () => {
          const grit: N = texture(noise, flat.mul(3.3)).toVar(), dust: N = texture(noise, flat.mul(9.7).add(0.21)).toVar(), k = close.mul(B.x).mul(smoothstep(0.25, 0.75, patch.b).mul(0.6).add(0.12)).mul(select(snowy, float(0.25), float(1))).toVar();
          n.xy.addAssign(vec2(grit.b.sub(0.5).add(dust.b.sub(0.5)), grit.r.sub(0.5).add(dust.g.sub(0.5))).mul(k).mul(0.42)); color.mulAssign(grit.b.sub(0.5).mul(0.34).add(dust.b.sub(0.5).mul(0.3)).mul(k).add(1)); rough.addAssign(grit.r.sub(0.5).mul(0.3).mul(close));
        });
      }
      if (this.shaped) face.assign(normalize(this.shaped.shape));
      const normal = normalize(T.mul(n.x).add(Bt.mul(n.y)).add(face.mul(n.z))).toVar(), open = mix(relief.z.mul(0.5).add(0.45), relief.z, calm).toVar(), height = detail.x.toVar();

      if (!cut) {
        if (!this.shaped) this.wearEdges({ color, normal, open, face, T, Bt, wp, look, dist, inBlock, D, B, fine, hang });
        else {
          // Fresh matter shows where an edge has gone: paler, drier, uneven.
          const worn = this.shaped.worn.mul(D.y).mul(hang.oneMinus()).mul(fine.b.mul(0.7).add(0.2)); color.assign(mix(color, color.mul(1.25).add(0.006), worn)); open.assign(mix(open, max(open, 0.9), this.shaped.worn.mul(0.7)));
        }
        // Dirt gathers where another material begins.
        const seams = v.seams, seat = vec4(inBlock.x, inBlock.x.oneMinus(), inBlock.y, inBlock.y.oneMinus()).div(0.16).oneMinus().clamp(0, 1).mul(seams);
        const grime = max(max(seat.x, seat.y), max(seat.z, seat.w)); open.mulAssign(grime.mul(grime).mul(0.35).oneMinus());
        // Shadow under the hem, and between the blades that stand on the turf.
        const lee = select(turf.and(wall).and(v.edges.w.greaterThan(0.5)).and(hang.lessThan(0.5)), exp(below.max(0).mul(-22)).mul(0.62), float(0)); open.mulAssign(lee.oneMinus()); shade.mulAssign(lee.mul(0.9).oneMinus());
        open.mulAssign((under as N).mul(0.3).oneMinus()); shade.mulAssign((under as N).mul(0.2).oneMinus());

        this.weatherOn({ color, rough, normal, open, metal, height, tone, face, wp, broad, patch, fine, upFace, wall, C, D, sky: v.sky, inBlock, weather, dist });
      } else {
        // Leaf cards bend their light toward the crown's outside, which softens the box they stand on.
        const plant = v.face.equal(int(6)), leafy = B.z.greaterThan(0.3).toVar();
        const crown = normalize(vec3(fract(wp.x).sub(0.5), 0.55, fract(wp.z).sub(0.5)));
        normal.assign(normalize(select(plant, normalize(normal.add(crown)), select(leafy, normalize(normal.mul(facing).add(vec3(0, 0.45, 0)).add(crown.mul(0.25))), normal.mul(facing)))));
        const blue = v.block.equal(int(BLOCK.spruce_leaves));
        color.assign(mix(color, color.mul(select(blue, vec3(0.86, 1.02, 1.12), vec3(1.14, 1.0, 0.76))), select(leafy, own.y.mul(own.y).mul(0.7), float(0))));
        color.mulAssign(select(blue, mix(vec3(1), vec3(0.42, 0.5, 0.6), smoothstep(18, 60, dist)), vec3(1)));
        // The block itself is the dark heart of the crown; the sprays around it catch the light.
        open.mulAssign(select(leafy.and(plant.not()), float(0.62), float(1)));
      }

      this.dig(color, open, normal, rough, face, wp, patch, fine);
      if (!cut) { cell.spark.assign(0); this.sparkle({ snowy, dist, look, normal, flat, shade }); }

      // Light the surface itself gives.
      const beat = sin(nodes.time.mul(1.7).add(own.z.mul(6.3))).mul(0.06).add(1), glass = D.w.lessThan(0.01).or(inBlock.y.greaterThan(D.w).and(inBlock.y.lessThan(D.w.add(0.3))).and(upFace.not()));
      const glow = C.xyz.mul(accent.mul(accent)).mul(B.w).mul(beat).mul(cut ? 1 : byDay(sky, v.sky)).mul(cut ? detail.y.mul(detail.y).mul(1.6).add(0.12) : select(seam, detail.y.mul(0.95).add(0.12), float(1))).add(mix(color, vec3(luminance(color)), 0.1).mul(D.x).mul(select(glass, float(1), float(0))).mul(cut ? detail.y.mul(0.5).add(0.7) : 1)).toVar();
      if (cut) {
        const lampGlass = D.w.greaterThan(0.01).and(D.x.greaterThan(1)).and(glass);
        glow.assign(select(lampGlass, vec3(1.0, 0.74, 0.42).mul(D.x), glow).mul(shutter));
        glow.addAssign(select(B.z.greaterThan(0.3).and(D.z.greaterThan(0.5)), throughCrown(sky, color, v.sky, select(v.block.equal(int(BLOCK.spruce_leaves)), vec3(0.28, 0.34, 0.42), vec3(1.0, 1.08, 0.55))).mul(detail.x.mul(0.7).add(0.35)).mul(relief.z), vec3(0)));
      }
      // Flames, embers and lamp glass shine where their drawing says so.
      glow.addAssign(select(drawn, shown.paint.rgb.mul(shown.relief.z).mul(shown.glow.mul(5).add(0.25)), vec3(0)));
      glow.mulAssign(awake(v));

      cell.sky.assign(v.sky); cell.lamp.assign(v.blockLight); cell.thin.assign(B.z);
      cell.open.assign(open); cell.corner.assign(v.ao.oneMinus().mul(0.58));
      cell.relief.assign(shade); cell.normal.assign(normal); cell.face.assign(face.mul(facing));
      cell.rough.assign(clamp(rough, 0.06, 1)); cell.metal.assign(metal); cell.glow.assign(glow);
      return vec4(max(color, vec3(0.002)), 1);
    })();
  }

  /** Thick bands of the land, 0 to 1: level, a little bent, the same around every corner of a block. */
  private ages(wp: N, flat: N): N {
    const y = wp.y.add(bedTilt(wp).mul(1.6)).toVar(), wide: N = texture(this.d.noise, vec2(flat.x.mul(0.0045), y.mul(0.031))).level(0), thin: N = texture(this.d.noise, vec2(flat.x.mul(0.011).add(0.3), y.mul(0.13))).level(0);
    return smoothstep(0.3, 0.7, wide.r.mul(0.62).add(thin.g.mul(0.38)));
  }

  /** Single crystals of the snow that catch the sun: each looks its own way, so they wink as one walks. Their size on the screen stays the same. */
  private sparkle(s: Record<string, N>): void {
    const { snowy, dist, look, normal, flat, shade } = s, sun = this.d.sky;
    If(snowy.and(dist.lessThan(26)), () => {
      const size = pow(float(2), floor(max(dist, 1).log2())).mul(0.0026).toVar(), id = floor(flat.div(size)).toVar(), r = hash33(ivec3(vec3(id.add(50000), 9))).toVar(), q = hash33(ivec3(vec3(id.add(50000), 23))).toVar();
      const tilt = normalize(normal.add(r.sub(0.5).mul(1.5))), half = normalize(look.add(sun.lightDir)), flash = smoothstep(0.988, 0.999, dot(tilt, half)).mul(step(0.8, q.x));
      cell.spark.assign(flash.mul(shade).mul(smoothstep(26, 9, dist)).mul(SNOW.spark));
    });
  }

  /** Lamps are made of several matters. The Waylamp is cream stone with brass bands, a dark fluted stem and, while it sleeps, a lens of dull teal glass. */
  private lamps(color: N, rough: N, metal: N, part: N, shutter: N): void { paintLamps(this.d.vertex, color, rough, metal, part, shutter); }

  /**
   * Worn block edges. The corner is cut away by an uneven slope, and the view ray is followed to where it meets that
   * slope, so the outline of a block close by is chipped and rounded as well. Both sides of an edge read the same wear.
   */
  private wearEdges(s: Record<string, N>): void {
    const { color, normal, open, face, T, Bt, wp, look, dist, inBlock, D, B, fine, hang } = s, v = this.d.vertex;
    If(dist.lessThan(26), () => {
      const soft = D.y.mul(smoothstep(0.25, 0.85, B.x)).mul(0.9).add(0.1).mul(smoothstep(26, 12, dist)).toVar(), lean = vec3(0).toVar(), worn = float(0).toVar(), gone = float(0).toVar();
      const one = (at: N, axis: N, low: N, high: N): void => {
        const first = at.lessThan(0.5), flag = select(first, low, high), a = select(first, at, at.oneMinus()).toVar(), inward = axis.mul(select(first, float(1), float(-1))).toVar();
        If(flag.greaterThan(0.5).and(a.lessThan(0.2)), () => {
          const line = wp.sub(inward.mul(a)), key = vec2(line.x.add(line.y.mul(0.71)), line.z.add(line.y.mul(0.53))).toVar(), slow: N = texture(this.d.noise, key.mul(0.29)).level(0), quick: N = texture(this.d.noise, key.mul(1.13).add(0.4)).level(0);
          const chip = smoothstep(0.62, 0.8, slow.b), r = slow.r.mul(0.05).add(quick.b.mul(0.045)).add(chip.mul(quick.g).mul(0.09)).add(0.008).mul(soft).mul(step(0.9, D.y).mul(0.55).add(1)).toVar();
          If(a.lessThan(r), () => {
            const da = dot(look, inward).negate(), db = max(dot(look, face), 0), sum = da.add(db).toVar(), hit = a.add(da.mul(r.sub(a).div(max(sum, 1e-3)))).toVar();
            gone.assign(max(gone, select(sum.lessThan(1e-3).or(hit.lessThan(0)), float(1), float(0))));
            const k = clamp(r.sub(max(hit, 0)).div(r), 0, 1).toVar(); lean.subAssign(inward.mul(k.mul(0.75).add(0.35))); worn.assign(max(worn, smoothstep(0, 0.3, k)));
          });
        });
      };
      one(inBlock.x, T, v.edges.x, v.edges.y); one(inBlock.y, Bt, v.edges.z, v.edges.w);
      if (this.chips) Discard(gone.greaterThan(0.5));
      normal.assign(normalize(normal.add(lean)));
      // Fresh matter shows on the wear: paler, drier, a little uneven.
      color.assign(mix(color, color.mul(1.32).add(0.008), worn.mul(fine.b.mul(0.7).add(0.2)).mul(D.y).mul(hang.oneMinus())));
      open.assign(mix(open, max(open, 0.9), worn));
    });
  }

  /** Moss, damp, dust and rime, laid by slope, height in the relief, light and place. */
  private weatherOn(s: Record<string, N>): void {
    const { color, rough, normal, open, metal, height, face, wp, broad, patch, fine, wall, C, D, sky, inBlock, weather, dist } = s;
    const along = select(face.x.abs().greaterThan(0.5), wp.z, wp.x).toVar(), low = height.oneMinus(), up = clamp(normal.y, 0, 1), shore = smoothstep(43.5, 40.2, wp.y).mul(step(37, wp.y)).toVar();
    const damp = clamp(shore.add(smoothstep(0.55, 0.05, sky).mul(0.55)), 0, 1).toVar();
    // Moss: soft pads that start in the hollows and spread over ledges.
    const foot = select(wall, smoothstep(0.4, 0.0, inBlock.y).mul(0.2), float(0.3));
    // It likes the side that the sun never reaches a little better, but keeps to the joints there: rock stays rock, and its bands can be read.
    const north = smoothstep(0.25, 0.9, face.z.negate()).mul(float(wall)).toVar();
    // From the lip of a ledge it hangs down in tongues, a finger long here and half a block there.
    const tongue = this.d.vertex.edges.w.mul(float(wall)).mul(smoothstep(0.35, 1.0, inBlock.y.add(patch.g.sub(0.5).mul(1.3)).add(fine.r.sub(0.5).mul(0.3)))).toVar();
    // Where another matter begins it thins out unevenly, or it would end in the straight cut of the block.
    const beside = vec4(inBlock.x, inBlock.x.oneMinus(), inBlock.y, inBlock.y.oneMinus()).div(fine.b.mul(0.5).add(patch.b.mul(0.4)).add(0.03)).oneMinus().clamp(0, 1).mul(this.d.vertex.seams).toVar();
    const cutOff = max(beside.x, beside.y).toVar(), ending = max(cutOff, max(beside.z, beside.w.mul(this.d.vertex.edges.w.oneMinus()))).toVar();
    const joints = low.mul(low).mul(float(wall)).mul(north.mul(0.5).add(0.45)).toVar();
    const wish = weather.x.mul(C.w).mul(up.mul(0.75).add(tongue.mul(0.95)).add(foot).add(joints).add(damp.mul(0.3)).add(north.mul(0.3)).add(0.1).sub(smoothstep(0.25, 0.9, face.z).mul(float(wall)).mul(0.1))).mul(smoothstep(0.02, 0.35, sky)).mul(ending.mul(0.8).oneMinus()).add(select(D.y.greaterThan(0.9), weather.x.mul(C.w).mul(smoothstep(14, 50, dist)).mul(float(wall)).mul(sky).mul(0.75), float(0))).toVar();
    // Turf does not end at the edge of its block. It hangs over the cut in ragged tongues, a hand deep here, half a block there.
    // Far off the steps of a slope lie so close that their earth would paint it in stripes: there it hangs lower, and a meadow stays green.
    const drape = float(0).toVar(), lip = this.d.vertex.edges.w.toVar();
    If(this.d.vertex.block.equal(int(BLOCK.grass_block)).and(wall).and(lip.greaterThan(0)), () => {
      const fringe: N = texture(this.d.noise, vec2(along.mul(0.23), wp.y.mul(0.05).add(0.7))).level(0), tooth: N = texture(this.d.noise, vec2(along.mul(1.3), 0.4)).level(0);
      const deep = fringe.r.sub(0.28).mul(1.15).add(tooth.g.sub(0.5).mul(0.34)).sub(cutOff.mul(0.45)).add(smoothstep(9, 38, dist).mul(0.6)).clamp(0.1, 1.1); drape.assign(lip.mul(smoothstep(deep.add(0.07), deep.sub(0.1), inBlock.y.oneMinus())));
    });
    const moss = max(drape, smoothstep(0.0, 0.16, wish.sub(patch.r.mul(0.62).add(broad.r.mul(0.5)).add(height.mul(0.2)).sub(low.mul(0.16)))).mul(step(face.y, 0.9).max(C.w))).toVar();
    If(moss.greaterThan(0.01), () => {
      const v = this.d.vertex, layer = int(RECIPE_NAMES.indexOf("moss")), at = v.uv.mul(0.5);
      const m: N = texture(this.d.atlas.detail, at).depth(layer).toVar(), r: N = texture(this.d.atlas.relief, at).depth(layer).toVar(), s = r.xy.mul(2).sub(1);
      const cover = smoothstep(0.1, 0.55, moss.add(m.x.sub(0.5).mul(0.5))).toVar();
      color.assign(mix(color, this.color(int(BLOCK.grass_block * 3 + 1), m.y.mul(0.8).add(patch.a.mul(0.22)).sub(0.12)).mul(meadow(this.d.noise, wp.xz)), cover)); rough.assign(mix(rough, 0.95, cover)); metal.mulAssign(cover.oneMinus());
      normal.assign(normalize(mix(normal, normalize(face.add(v.tangent.mul(s.x)).add(v.bitangent.mul(s.y))), cover.mul(0.85)))); open.mulAssign(mix(float(1), r.z, cover));
      // Blades that hang over a step far away still stand up into the light. Without them a whole slope would show its shaded sides.
      const blades = smoothstep(9, 38, dist).mul(float(wall)).mul(cover).toVar();
      normal.assign(normalize(normal.add(vec3(0, blades.mul(1.5), 0)))); open.assign(mix(open, max(open, 0.85), blades));
    });
    // Rain runs down a rock face in the same places for ages: long dark streaks that begin under a ledge and thin out below.
    If(float(wall).greaterThan(0.5).and(this.number(this.d.vertex.block.mul(3), 5).z.greaterThan(0.25)).and(moss.lessThan(0.95)), () => {
      const run: N = texture(this.d.noise, vec2(along.mul(0.19).add(wp.y.mul(0.006)), wp.y.mul(0.016).add(0.6))).level(0), thread1: N = texture(this.d.noise, vec2(along.mul(0.71), wp.y.mul(0.03).add(0.13))).level(0);
      const streak = smoothstep(0.52, 0.74, run.r.mul(0.7).add(thread1.g.mul(0.3))).mul(weather.y.mul(0.75).add(0.3)).mul(weather.z.mul(-0.45).add(1)).mul(moss.oneMinus()).toVar();
      color.mulAssign(mix(vec3(1), vec3(0.5, 0.5, 0.56), streak)); rough.assign(mix(rough, rough.mul(0.55).add(0.06), streak));
    });
    // Damp darkens porous matter and fills the hollows with a smooth film.
    const wet = clamp(shore.mul(1.2).add(damp.mul(weather.y)).add(weather.y.mul(0.3)).mul(this.d.vertex.block.equal(int(BLOCK.limestone)).select(float(0.25).add(shore), float(1))).sub(patch.a.mul(0.55)).sub(height.mul(0.3)), 0, 1).mul(max(D.y, smoothstep(42.4, 41.2, wp.y.add(patch.r.sub(0.5).mul(1.3))).mul(shore).mul(0.9))).toVar();
    color.mulAssign(mix(vec3(1), mix(vec3(0.5, 0.47, 0.44), vec3(0.36, 0.36, 0.37), shore), wet));
    // What the waves reach stays dark: a ragged line just above the water, on stone, bark and sand alike.
    const tide = smoothstep(41.15, 40.7, wp.y.add(patch.r.sub(0.5).mul(1.1)).add(fine.r.sub(0.5).mul(0.35))).mul(step(37, wp.y)).mul(smoothstep(0.3, 0.7, sky)).mul(clamp(D.y.mul(1.6), 0, 1)).mul(select(isTurf(this.d.vertex.block).and(face.y.greaterThan(0.5)), float(0), float(1))).toVar();
    color.mulAssign(mix(vec3(1), vec3(0.5, 0.5, 0.52), tide)); rough.assign(mix(rough, rough.mul(0.5), tide));
    // Water lies flat over the grit. Living turf drinks it instead.
    const film = wet.mul(smoothstep(0.62, 0.22, height)).mul(smoothstep(0.35, 0.8, wet)).mul(select(isTurf(this.d.vertex.block).and(face.y.greaterThan(0.5)), float(0), float(0.9))).toVar();
    normal.assign(normalize(mix(normal, face, film.mul(0.9)))); rough.assign(mix(rough, smoothstep(5, 30, dist).mul(0.4).add(0.2), film));
    // Dust and rime settle on what faces up.
    const dust = weather.z.mul(smoothstep(0.3, 0.95, up)).mul(smoothstep(0.25, 0.75, low.mul(0.5).add(patch.r.mul(0.7)))).mul(0.7);
    color.assign(mix(color, this.color(int(BLOCK.sand * 3), fine.b), dust)); rough.assign(mix(rough, 0.95, dust));
    // Rime covers the ground, clings to the rough parts and ledges of rock, and only fills the joints of what is laid by hand.
    const hold = this.number(this.d.vertex.block.mul(3), 5).z.toVar(), cold = weather.w.mul(smoothstep(0.4, 0.9, sky)).toVar(), hollow = low.add(patch.r.sub(0.5).mul(0.5)).toVar();
    const ground = smoothstep(0.35, 0.7, patch.r.mul(0.6).add(height.mul(0.45)).add(sky.mul(0.1))), rocky = smoothstep(0.42, 0.72, patch.r.mul(0.75).add(low.mul(0.35)).add(broad.r.sub(0.5).mul(0.5)).add(0.02)).mul(0.85), laid = smoothstep(0.56, 0.86, hollow).mul(0.8);
    const lying = select(hold.greaterThan(0.75), ground, select(hold.greaterThan(0.25), rocky, laid)).mul(smoothstep(0.35, 0.95, up));
    // Wind from the north drives it against walls and trunks as well.
    const blown = smoothstep(-0.1, -0.9, normal.z).mul(smoothstep(0.45, 0.75, patch.g.mul(0.6).add(height.mul(0.3)).add(fine.r.mul(0.25)))).mul(hold.greaterThan(0.25).select(float(0.5), float(0.12))).mul(float(wall));
    const rime = cold.mul(max(lying, blown)).toVar();
    color.assign(mix(color, vec3(0.7, 0.76, 0.83), rime)); rough.assign(mix(rough, 0.62, rime));
  }

  /** Cracks that open while a block is being dug. */
  dig(color: N, open: N, normal: N, rough: N, face: N, wp: N, patch: N, fine: N, own: N = this.owner): void { drawCracks(this.d, own, color, open, normal, rough, face, wp, patch, fine); }
}

/**
 * Points three's standard material slots at the shared cell, and splits soft light into its own target. Air is laid over
 * solid things in a later pass that no longer knows what a lamp lights, so what the lamps save from the Hush is given here.
 * `was` is where a thing that moves by itself was one frame ago. Only a picture that averages its frames has room for `way`, which also says
 * how much of the rest is the sun's: see view.ts.
 */
export function useCell(m: THREE.MeshStandardNodeMaterial, nodes: FrameNodes, split = true, was?: N, land = false): void {
  const n = m as unknown as Record<string, N>;
  n.normalNode = normalize(cameraViewMatrix.mul(vec4(cell.normal, 0)).xyz);
  n.roughnessNode = cell.rough; n.metalnessNode = cell.metal; n.emissiveNode = cell.glow;
  if (!split) return;
  const saved = lampGain(nodes, positionWorld.sub(nodes.cameraPos).length(), lampPeak(cell.lamp)), sun = clamp(cell.sun.div(max(luminance(max(output.rgb.sub(cell.soft), 0)), 1e-6)), 0, 1);
  m.mrtNode = mrt({ output: vec4(output.rgb.mul(saved), output.a), soft: vec4(cell.soft.mul(saved), 1), way: vec4(was ? ownWay(was, positionWorld, sun) : stillWay(sun, land), 0, 1) });
}
