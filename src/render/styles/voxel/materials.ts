/** Terrain, shadow and object materials of the Voxel style. */
import * as THREE from "three/webgpu";
import type { BucketName, N, ObjectLook, RenderContext, TerrainVertex } from "../../types";
import { onTile, surfaceLookup } from "../../core/surface-table";
import { objectHurt, objectLight } from "../../core/object-light";
import {
  Discard, Fn, If, abs, cameraWorldMatrix, clamp, dFdx, dFdy, dot, float, floor, fract, hash3, max, min, mix, modelWorldMatrix, normalLocal, positionWorld, pow, rgb, sin, smoothstep,
  step, texture, varying, vec2, vec3, vec4, vertexColor,
} from "../../core/tsl";
import { curtain, hang, planeOf } from "./marks";
import { DEPTH, MICRO, clippedLeaves, walkCard, walkRelief, type VoxelMaps } from "./relief";
import { cloudLight, fog, keyDir, outside, shade, sunColor } from "./shade";
import { lampPeak } from "../../core/hush";
import { hourOf } from "./sky";
import { BLOCK } from "../../../content/blocks";
import { cropPosition, nearCropCard } from "../../core/crops";
import type { SunShadow } from "./shadow";

const LEAF = 4, PLANT = 5, SEAM = 6, CLOTH = 8;
/** Rock as the land grew it. Cobble, bricks and slabs lie dry. */
const NATURAL = ["stone", "granite", "diorite", "andesite", "limestone", "dark_stone"] as const;
/** Blocks across which the tone field repeats. Its widest patches are a fifth of this. */
const PATCH_SPAN = 30;

/** What all materials of the style read besides the frame: the sun map, the soft field and the sky of this frame. */
export interface Stage { shadow: SunShadow; field: THREE.Texture; behind: THREE.Texture; cracks: THREE.Texture }

/**
 * Glints: now and then a cube has a polished face that is turned a little its own way. It flashes when it throws the sun,
 * straight into the eye, and goes out one step further on. Under a roof it only shimmers: `w` says how much of the light that
 * already lies on the cube it gives once more, never more than all of it, so no glint outshines the wall beside it.
 */
function glint(n: RenderContext["nodes"], cube: N, normal: N, view: N, sun: N, roofed: N, share: N): N {
  const pick = hash3(cube), turn = vec3(hash3(cube.add(vec3(17, 0, 0))), hash3(cube.add(vec3(0, 31, 0))), hash3(cube.add(vec3(0, 0, 47)))).sub(0.5);
  const facet = normal.add(turn.mul(0.85)).normalize(), half = view.add(n.sunDir).normalize();
  const flash = pow(max(dot(facet, half), 0), float(260)).mul(sun).mul(sunColor(n)), spark = pow(max(dot(facet, view), 0), float(180)).mul(roofed);
  return vec4(flash.mul(5), spark).mul(step(float(1).sub(share), pick));
}

/**
 * A taller neighbour shades part of a recessed top. Project the actual sun
 * onto the face so the short shadow changes sides at dusk. Neighbour heights
 * are already in the relief map, so we need no second march or shadow map.
 */
function stepShadow(v: TerrainVertex, light: N, rise: N, gap: N, near: N): N {
  const u = dot(light, v.tangent), w = dot(light, v.bitangent);
  const side = max(vec4(u.negate(), u, w.negate(), w), 0);
  const reach = side.mul(rise).mul(DEPTH * MICRO).mul(near);
  const distance = gap.mul(max(0.15, dot(light, v.normal)));
  const fall = smoothstep(-0.07, 0.09, reach.sub(distance)).mul(smoothstep(0, 0.06, reach));
  return max(max(fall.x, fall.y), max(fall.z, fall.w));
}

export function terrainMaterials(ctx: RenderContext, maps: VoxelMaps, { shadow, field, behind, cracks }: Stage, reliefDistance: N, cropRange: N): Record<"opaque" | "cutout", THREE.NodeMaterial> {
  const v = ctx.terrain.vertex, n = ctx.nodes, webgpu = ctx.caps.backend === "webgpu";

  const isBlock = (key: string): N => step(abs(float(v.block).sub(BLOCK[key])), 0.5);

  const surface = (cutout: boolean) => Fn(() => {
    if (cutout) Discard(nearCropCard(v, cropRange));
    const look = surfaceLookup(v), walk = walkRelief(n, v, maps, look, { distance: reliefDistance, steps: ctx.caps.mobile ? 8 : 14, holes: cutout, field, cracks });
    const thing = cutout ? walkCard(n, v, maps, look, min(reliefDistance, float(15)), ctx.caps.mobile ? 4 : 6) : null, plant = step(abs(float(look.family).sub(PLANT)), 0.5).toVar();
    if (thing) Discard(mix(max(walk.missed, step(walk.color.a, 0.45)), thing.missed, plant).greaterThan(0.5));
    else Discard(walk.missed.greaterThan(0.5));
    const { steps, inCube } = walk, onTop = step(0.5, walk.side.z);
    const card = step(5.5, float(v.face)), leaf = step(abs(float(look.family).sub(LEAF)), 0.5), cloth = step(abs(float(look.family).sub(CLOTH)), 0.5);
    if (cutout) Discard(leaf.greaterThan(0.5).and(clippedLeaves(v)));
    const ground = step(float(look.family), 1.5).toVar(), up = step(0.5, v.normal.y).toVar(), wall = step(abs(v.normal.y), 0.5).toVar();

    // How many cubes one pixel covers. Edges fade out before they could shimmer.
    const wide = max(max(abs(dFdx(v.uv).x), abs(dFdy(v.uv).x)), max(abs(dFdx(v.uv).y), abs(dFdy(v.uv).y))).mul(MICRO), crisp = smoothstep(0.95, 0.24, wide).toVar();

    // Flanks thinner than a pixel would only flicker between sun and shade: there the wall goes back to one plane.
    const side = mix(vec3(0, 0, 1), walk.side, smoothstep(0.84, 0.22, wide)).toVar();

    // Cubes on an open block edge have no neighbour there.
    const place = floor(fract(v.uv.add(vec2(0))).mul(MICRO)), rim = vec4(step(place.x, 0.5), step(14.5, place.x), step(place.y, 0.5), step(14.5, place.y)).mul(v.edges);
    const drop = max(steps.negate().sub(0.1).mul(4).clamp(0, 1), rim).mul(onTop).toVar(), rise = steps.clamp(0, 1).mul(rim.oneMinus()).mul(onTop).toVar();
    const gap = vec4(inCube.x, inCube.x.oneMinus(), inCube.y, inCube.y.oneMinus()).toVar();          // distance to each cube edge
    const bevel = smoothstep(0.16, 0.025, gap).mul(drop).mul(crisp).toVar();
    // Beyond the walk the same height steps tilt the light a little, so far ground keeps its grain.
    const slope = vec2(steps.x.sub(steps.y), steps.z.sub(steps.w)).mul(walk.near.oneMinus()).mul(mix(float(0.36), float(0.28), ground)).mul(onTop);
    // Crowns are round: their faces lean outward toward every open edge.
    const at = fract(v.uv), swell = (t: N) => smoothstep(0.45, 1, t);
    const round = vec2(swell(at.x).mul(v.edges.y).sub(swell(at.x.oneMinus()).mul(v.edges.x)), swell(at.y).mul(v.edges.w).sub(swell(at.y.oneMinus()).mul(v.edges.z))).mul(leaf).mul(0.8);
    const tilt = vec2(bevel.y.sub(bevel.x), bevel.w.sub(bevel.z)).mul(mix(float(0.62), float(0.5), ground)).add(slope).add(round);
    const turn = (f: N) => v.tangent.mul(f.x).add(v.bitangent.mul(f.y)).add(v.normal.mul(f.z));
    const block = turn(vec3(side.x.add(tilt.x), side.y.add(tilt.y), side.z)).normalize(), normal = (thing ? mix(block, thing.normal, plant).normalize() : block).toVar();

    // Soft shade where a taller cube stands next to this spot, and down the flanks.
    const lean = gap.oneMinus().mul(gap.oneMinus()).mul(rise).mul(mix(float(1.1), float(0.94), ground));
    const nook = float(1).sub(max(max(lean.x, lean.y), max(lean.z, lean.w))).mul(mix(walk.depth.mul(mix(mix(float(0.47), float(0.38), ground), float(0.35), leaf)).oneMinus().max(0.3), float(1), onTop));
    const corner = mix(vec3(0.23, 0.21, 0.29), vec3(1), smoothstep(0, 1, v.ao)).toVar();
    // Hairline between cubes of equal height: enough to read each one as a piece.
    const seam = float(1).sub(smoothstep(0.1, 0.02, min(min(gap.x, gap.y), min(gap.z, gap.w))).mul(mix(float(0.20), float(0.14), ground)).mul(crisp).mul(onTop).mul(card.oneMinus()));

    const world = v.worldPosition.add(v.worldPosition.sub(n.cameraPos).normalize().mul(thing ? mix(walk.travel, thing.travel, plant) : walk.travel)).toVar();
    // One shadow answer per cube: shadow edges then step along the cubes as well.
    const middle = world.add(v.tangent.mul(walk.toMiddle.x).add(v.bitangent.mul(walk.toMiddle.y)).mul(onTop).mul(crisp));
    const shadeStep = stepShadow(v, keyDir(n), rise, gap, walk.near).mul(crisp).mul(card.oneMinus());
    const sun = shadow.lit(middle.add(normal.mul(0.02)), v.normal, smoothstep(0.8, 1, v.sky), webgpu)
      .mul(shadeStep.mul(0.76).oneMinus()).mul(cloudLight(n, field, world));

    // Ground is big calm patches first, a few blocks wide, in three tones: cool and deep, plain, warm and bright. Their
    // edges run in steps of a quarter block, like everything in this style.
    const where = mix(floor(v.worldPosition.xz.mul(4)).add(0.5).div(4), v.worldPosition.xz, smoothstep(0.5, 2, wide));
    const drift = texture(field, where.div(PATCH_SPAN)).level(0).g.toVar(), slow = texture(field, v.worldPosition.xz.div(PATCH_SPAN * 3.7)).level(0).g.sub(0.5);
    const deep = smoothstep(0.49, 0.35, drift).mul(ground).mul(up), pale = smoothstep(0.51, 0.65, drift).mul(ground).mul(up);
    // Crowns: tufts catch the light, the pockets between them keep the dark, and each tier darkens toward its foot.
    const under = step(v.normal.y, -0.5), tier = mix(float(1), fract(v.worldPosition.y).mul(0.45).add(0.68), wall).mul(under.mul(0.42).oneMinus());
    const tufts = mix(vec3(1), mix(vec3(0.78, 0.81, 0.98), vec3(1.33, 1.23, 0.97), walk.crest.mul(0.5).add(0.5)), leaf).mul(mix(float(1), tier, leaf)).mul(mix(vec3(1), vec3(0.57, 0.56, 0.68), walk.hollow));
    const broad = mix(float(1), slow.mul(0.6).add(1), ground).mul(tufts);
    // Even the blackest rock gives a little back, or its shaded side would be a hole in the picture.
    const paint = (thing ? mix(walk.color.rgb, thing.color.rgb, plant) : walk.color.rgb).toVar(), relief = (thing ? mix(walk.relief, thing.relief, plant) : walk.relief).toVar();
    // The middle of the cube that was hit, in the world. From afar, where cubes are smaller than a pixel, just the place.
    const inch = mix(floor(walk.spot).add(0.5).div(MICRO).sub(v.uv), vec2(0), smoothstep(0.5, 2, wide)).toVar(), cubeAt = v.worldPosition.add(v.tangent.mul(inch.x)).add(v.bitangent.mul(inch.y)).toVar(), plane = planeOf(cubeAt, wall).toVar();
    const reach = v.worldPosition.sub(n.cameraPos).length().toVar();
    if (!cutout) {
      const snow = isBlock("snowy_grass"), bank = isBlock("grass_block").add(snow).mul(wall).toVar();
      // Grass and snow hang over a bank in a ragged curtain and not in a ruled lip. Further off they cover the whole step, so
      // that a hill of many steps is a green hill and no stack of brown boards.
      If(bank.greaterThan(0.5), () => {
        const top = floor(v.worldPosition.y.add(0.999)).toVar(), row = top, long = hang(field, plane.x, row).toVar(), down = top.sub(cubeAt.y).mul(MICRO).toVar();
        const drape = curtain(field, snow, plane.x, row, clamp(down.div(long), 0, 1)).toVar();
        paint.assign(mix(paint, drape, max(step(down, long).mul(step(4.6, down)), smoothstep(13, 40, reach).mul(0.72))));
        paint.mulAssign(mix(float(1), float(0.6), step(long, down).mul(step(down, long.add(1.5))).mul(smoothstep(30, 10, reach))));
      });
    }
    const own = paint.add(vec3(0.007, 0.006, 0.009).mul(step(abs(float(look.family).sub(SEAM)), 0.5).add(1))).toVar(), grey = dot(own, vec3(0.25, 0.6, 0.15));
    // Tops of open ground lie in full light and would glare: a touch less of everything.
    const white = smoothstep(0.3, 0.5, min(own.x, min(own.y, own.z))).toVar(), buried = smoothstep(0.4, 0.1, v.sky).toVar(), living = isBlock("grass_block").mul(up).toVar();
    own.mulAssign(mix(vec3(1), mix(vec3(0.85, 0.86, 0.87), vec3(0.51, 0.71, 0.82), living), ground.mul(up)));
    own.assign(mix(own, own.mul(mix(vec3(0.84, 0.84, 0.86), vec3(0.62, 0.72, 0.84), living)), deep.mul(white.mul(0.6).oneMinus())));
    // Pale patches are bleached by the sun and stay in the hue of their ground.
    own.assign(mix(own, own.mul(1.04).add(grey.mul(mix(vec3(0.06, 0.05, 0.03), vec3(0.05, 0.035, 0), living))), pale));
    // Here and there grows another kind of grass, a little more olive; bare ground is a little redder there.
    const kin = texture(field, where.div(PATCH_SPAN * 0.62).add(vec2(0.37, 0.81))).level(0).r;
    const other = smoothstep(0.575, 0.59, kin).mul(ground).mul(up).mul(buried.oneMinus()).mul(white.oneMinus()).mul(0.8);
    own.assign(mix(own, own.mul(mix(vec3(1.04, 0.97, 0.9), vec3(1.06, 1.0, 0.8), living)), other));
    // Over a hundred blocks the ground wanders from cool to sun-dried and back, so no field is one flat colour.
    const dry = texture(field, v.worldPosition.xz.div(PATCH_SPAN * 2.3)).level(0).r.sub(0.5).mul(3.4).clamp(-1, 1).mul(ground).mul(up).mul(max(white, buried).oneMinus());
    own.mulAssign(mix(vec3(1), mix(vec3(0.92, 0.98, 1.06), vec3(1.12, 1.02, 0.86), dry.mul(0.5).add(0.5)), abs(dry)));
    // What lies at the bottom of a fresh crack is dark, whatever the material.
    own.mulAssign(mix(vec3(1), vec3(0.12, 0.1, 0.14), walk.cracked));
    const albedo = own.mul(broad).mul(seam).mul(bevel.x.add(bevel.y).add(bevel.z).add(bevel.w).min(1).mul(mix(float(0.35), float(0.22), ground)).add(1)).toVar();
    // Rock as it grew is wet at the water line and in places in caves: smoother, a little darker, with a rare glint. What somebody laid is dry.
    const rock = NATURAL.map(isBlock).reduce((sum, one) => sum.add(one)).min(1), seamed = step(abs(float(look.family).sub(SEAM)), 0.5);
    const wet = rock.mul(max(smoothstep(43.5, 40.5, v.worldPosition.y).mul(0.8), smoothstep(0.5, 0.15, v.sky))).mul(smoothstep(0.42, 0.56, texture(field, v.worldPosition.xz.add(v.worldPosition.y.mul(0.7)).div(19)).level(0).r)).toVar();
    albedo.mulAssign(wet.mul(-0.22).add(1));
    const view = n.cameraPos.sub(world).normalize(), close = smoothstep(26, 10, v.worldPosition.sub(n.cameraPos).length()).mul(crisp);
    const frost = smoothstep(0.42, 0.6, min(paint.x, min(paint.y, paint.z))).mul(up).mul(step(float(look.family), 0.5));
    const sparks = glint(n, floor(world.sub(v.normal.mul(0.02)).mul(MICRO)), normal, view, sun, outside(n).oneMinus(), max(max(relief.a.mul(seamed).mul(0.25), smoothstep(0.55, 0.9, wet).mul(0.02)), frost.mul(0.2))).mul(close).toVar();
    // Lit glass is not lit once more from outside by its own light: with the bloom that would bleach its drawing away.
    const pane = isBlock("lantern").max(isBlock("waylamp_lit")).mul(smoothstep(0, 0.2, relief.b)).toVar();
    // A handful of small cubes catch the flame through the pane. The centre
    // stays bright while the outer cells flicker independently of the brass.
    if (!cutout) If(pane.greaterThan(0.02).and(isBlock("lantern").greaterThan(0.5)), () => {
      const t = n.time.add(dot(floor(cubeAt), vec3(17.7, 4.9, 13.1))).toVar();
      const cell = dot(floor(cubeAt.mul(MICRO)), vec3(2.2, 4.54, 2.2)).toVar();
      const dance = sin(t.mul(9.2).add(cell)).mul(0.15).add(sin(t.mul(14.8).add(cell.mul(2.7))).mul(0.09));
      relief.b.assign(clamp(relief.b.add(dance), 0.17, 1));
    });
    const ownLight = max(pane.mul(0.85), isBlock("glow_crystal").mul(0.8)).oneMinus().toVar();
    albedo.mulAssign(mix(vec3(1), mix(vec3(1.05, 0.62, 0.24), vec3(1.2, 1, 0.66), smoothstep(0.45, 0.95, relief.b)), pane));
    const lit = shade(n, {
      albedo, normal, world, rough: max(relief.g.mul(wet.mul(-0.5).add(1)), walk.hollow), metal: relief.a, ao: (thing ? mix(corner.mul(nook), vec3(thing.front.mul(0.12).add(0.88)), plant) : corner.mul(nook)), sky: v.sky, lamp: v.blockLight.mul(ownLight),
      // Metal in a vein gives no light, but in the dark it catches enough to be found.
      glow: relief.b.mul(look.glow.mul(3.2).add(0.4)).mul(pane.mul(-0.5).add(1)).add(relief.a.mul(seamed).mul(outside(n).oneMinus()).mul(0.55)), thin: max(leaf.mul(0.34), max(plant, cloth.mul(0.5))), sun,
      nap: max(ground.mul(up), leaf.mul(0.9)),
    }).toVar();
    // Thin leaf groups scatter skylight into their own shadow. Under a
    // canopy a little of the green reflected from the ground reaches bark.
    const bark = max(isBlock("oak_log"), max(isBlock("birch_log"), isBlock("spruce_log")));
    const scattered = leaf.mul(0.18).add(bark.mul(0.2)).mul(outside(n)).mul(smoothstep(0.05, 0.55, v.sky));
    lit.addAssign(albedo.mul(scattered).mul(vec3(0.96, 1.07, 1.12)));
    lit.assign(lit.mul(sparks.w.add(1)).add(sparks.rgb));
    return vec4(fog(n, behind, lit, world, v.sky, lampPeak(v.blockLight)), 1);
  })();

  const opaque = new THREE.NodeMaterial();
  opaque.name = "voxel-opaque";
  opaque.positionNode = v.position;
  opaque.fragmentNode = surface(false);

  const cutout = new THREE.NodeMaterial();
  cutout.name = "voxel-cutout";
  cutout.side = THREE.DoubleSide;
  cutout.positionNode = cropPosition(v, n.time);
  cutout.fragmentNode = surface(true);
  return { opaque, cutout };
}

/** What the sun map draws: positions only, plus holes for leaves and plants. */
export function shadowMaterials(ctx: RenderContext, maps: VoxelMaps, cropRange: N): { terrain: Partial<Record<BucketName, THREE.NodeMaterial>>; solid: THREE.NodeMaterial } {
  const v = ctx.terrain.vertex;
  const make = (name: string) => { const m = new THREE.NodeMaterial(); m.name = name; m.colorWrite = false; m.fragmentNode = vec4(0, 0, 0, 1); return m; };
  const opaque = make("voxel-shadow-opaque"), cutout = make("voxel-shadow-cutout"), solid = make("voxel-shadow-object");
  opaque.positionNode = v.position;
  cutout.positionNode = cropPosition(v, ctx.nodes.time);
  cutout.side = THREE.DoubleSide;
  cutout.fragmentNode = Fn(() => {
    Discard(nearCropCard(v, cropRange));
    const { layer, lies, family } = surfaceLookup(v);
    Discard(abs(float(family).sub(LEAF)).lessThan(0.5).and(clippedLeaves(v)));
    Discard(texture(maps.color, onTile(lies(floor(v.uv)), fract(v.uv))).depth(layer).level(0).a.lessThan(0.45));
    return vec4(0, 0, 0, 1);
  })();
  return { terrain: { opaque, cutout }, solid };
}

/** Actors, held items, drops and particles. */
export function objectMaterial(ctx: RenderContext, look: ObjectLook, { shadow, field, behind }: Stage): THREE.Material {
  const n = ctx.nodes, m = new THREE.NodeMaterial(), webgpu = ctx.caps.backend === "webgpu";
  m.name = `voxel-object${look.key ? `-${look.key}` : ""}`;
  m.side = look.doubleSided ? THREE.DoubleSide : THREE.FrontSide;
  const opacity = look.opacity ?? 1;
  if (opacity < 1) { m.transparent = m.forceSinglePass = true; m.depthWrite = false; }
  if (look.positionNode) m.positionNode = look.positionNode;
  const paint = new THREE.Color(look.color ?? "#ffffff");
  let base: N = look.colorNode ?? vec3(paint.r, paint.g, paint.b);
  if (look.vertexColors) base = base.mul(vertexColor().rgb);
  const at = look.lightNode ?? objectLight(), hurt = objectHurt();
  // Actor bevels vary over a face and are evaluated per fragment. A vertex varying would leave
  // those details out of the sun response, especially when a tool is close to the camera.
  const facing = look.viewNormalNode ? cameraWorldMatrix.mul(vec4(look.viewNormalNode, 0)).xyz
    : varying(modelWorldMatrix.mul(vec4(normalLocal, 0)).xyz, "v_voxelNormal");
  m.fragmentNode = Fn(() => {
    const normal = facing.normalize().toVar(), light = vec4(at).toVar();
    const sun = shadow.lit(positionWorld, normal, smoothstep(0.8, 1, light.x), webgpu).mul(cloudLight(n, field, positionWorld));
    const lit = shade(n, {
      albedo: mix(vec3(base), rgb("#ff6a4d"), hurt.mul(0.65)), normal, world: positionWorld, rough: float(look.rough ?? 0.8), metal: float(look.metal ?? 0),
      // Undersides are a little darker, which grounds a figure without extra samples.
      ao: vec3(normal.y.mul(0.14).add(0.86)), sky: light.x, lamp: light.yzw, glow: float(look.glow ?? 0).add(hurt.mul(0.3)), thin: float(opacity < 1 ? 0.8 : 0), sun,
    });
    return vec4(fog(n, behind, lit, positionWorld, light.x, lampPeak(light.yzw)), opacity);
  })();
  return m;
}
