/** Materials for the shared region mesh: solid blocks, cut-out blocks and panes. */
import * as THREE from "three/webgpu";
import type { FrameNodes, N, TerrainVertex } from "../../types";
import {
  Discard, Fn, If, abs, clamp, dFdx, dFdy, dot, float, floor, fract, frontFacing, fwidth, hash3, int, length, log2, max, min, mix, modelWorldMatrix, normalize, rgb, select, smoothstep, step, texture, vec2, vec3, vec4,
} from "../../core/tsl";
import { keyLight } from "../../core/evening";
import { lampPeak } from "../../core/hush";
import { cameraOpen } from "../../core/surroundings";
import { crackLine } from "../../core/cracks";
import { ownerCell } from "../../core/decode";
import { onTile, surfaceLookup, type SurfaceLookup } from "../../core/surface-table";
import { PLACES } from "../../../art/layers";
import { BLOCK } from "../../../content/blocks";
import { borders, brassColor, brassPaint, brassWire, cellOf, cutField, footprint, hiddenEdges, isPart, isSet, layPicture, lipNormal, markTap, noiseTap, onBrass, paint, planar, readPour, readWash, roundNormal, sinking, through, wireGlint, type PourNodes } from "./enamel";
import { bareMaterial, viewNormal, type ToonLight } from "./light";
import { CUT, LOAM, PALE, RUST, SLATE, type Pour } from "./palette";
import { cropPosition, nearCropCard } from "../../core/crops";
import { FIELD_REACH, LIP, PATTERN_SPAN, layerOf, type MarkName } from "./marks";

export interface ToonKit {
  nodes: FrameNodes;
  light: ToonLight;
  vertex: TerrainVertex;
  palette: THREE.Texture;
  marks: THREE.Texture;
  /** The drawings that keep their picture, painted large. */
  pictures: THREE.Texture;
  /** Where the lines of a block under the pick run. */
  cracks: THREE.Texture;
  /** Phones skip the wide noise tint and the wet reflections. */
  lean: boolean;
  /** Metres up to which crowns carry leaves of their own (foliage.ts). Up to there the block is the dark inside of the crown. */
  crownEnd: N;
  /** Metres up to which tall grass has leaves of its own (grass.ts). Beyond, its card is drawn. */
  tuftEnd: N;
}

interface Finish {
  seen: N;
  /** Blocks to the four borders of the pour, from `borders`. */
  border: N;
  /** Material borders that carry a wire, when not all of them do. */
  seams?: N;
  /** 0 where a surface wears no wire, such as leaves. */
  wired?: N;
  /** What is not as flat as its side: the way it looks instead, and how far it is so, 0..1. */
  round?: { way: N; share: N };
  /** Factor on the paint: a wash of another pigment, in tune on all three steps. */
  wash?: N;
  /** 0..1, how much of the shade of a cloud lies here. */
  cloud?: N;
  /** Where the three colours of the evening window fall, from `pool`: violet, coral, gold. */
  window?: () => [N, N, N];
  /** The lit facet of a set stone, and the dark line of its bezel. */
  facet?: N; bezel?: N;
  /** 0..1, light caught inside the glass. */
  caught?: N;
  /** 1 where the pour is a picture: what glows in it shines in the colour of the picture. */
  drawn?: N;
}

/**
 * A wall takes less light than the ground it stands on, whatever the hour: about a sixth in the picture. With that,
 * and only with that, every step of the land reads at a glance, also where sun falls straight on its side.
 */
const WALL_X = vec3(0.72, 0.75, 0.83), WALL_Z = vec3(0.82, 0.84, 0.9), CEILING = vec3(0.72, 0.76, 0.84);
const wallShade = (normal: N): N => mix(mix(mix(vec3(1), WALL_X, abs(normal.x)), WALL_Z, abs(normal.z)), CEILING, max(normal.y.negate(), 0));

const LUMA = vec3(0.3, 0.59, 0.11), /** Snow and chalk in the shade of a low sun: clear blue violet, a breath of rose under a warm pane. */ SNOW_SHADE = [vec3(0.36, 0.5, 1.02), vec3(0.8, 0.48, 0.84)] as const;
/** Light, wire and finish for a point whose paint and marks are already known. */
function finish(kit: ToonKit, pour: PourNodes, tone: N, inlay: N, joint: N, noise: N, px: { u: N; v: N; both: N }, toCam: N, o: Finish): N {
  const { nodes, light, vertex: v } = kit;
  const wobble = noise.x.sub(0.5).toVar(), wired = o.wired ?? float(1);
  // Glass is never quite flat. This tiny tilt bends reflections, not the terminator.
  const flatly = mix(v.normal, lipNormal(v, v.normal, px.both, o.border), wired), lip = (o.round ? mix(flatly, o.round.way, o.round.share) : flatly).toVar(), side = o.round ? mix(v.normal, o.round.way, o.round.share) : v.normal;
  const energy = light.energy(lip, o.seen, v.sky, wobble).toVar();
  const steps = light.steps(energy);
  const lamp = light.lampPools(v.blockLight, wobble, v.worldPosition);
  const sky = light.warmTint(light.skyTint(steps, v.sky), pour.mid, v.sky).toVar();
  // The floor of a church is where its windows lie; on the walls they are a breath of colour. Most of the day there is none.
  const pane = vec3(1).toVar(), tinted = float(0).toVar();
  if (o.window) If(light.low.greaterThan(0.003), () => {
    const window = light.window(steps, v.sky, ...o.window!()), flat = abs(v.normal.y).toVar(), share = window.share.mul(flat.mul(0.5).add(0.5)).toVar();
    sky.assign(mix(sky, window.pane, share));
    // Snow and chalk have hardly a colour of their own: they show that of the light.
    const most = max(pour.mid.x, max(pour.mid.y, pour.mid.z)), least = min(pour.mid.x, min(pour.mid.y, pour.mid.z));
    const pale = smoothstep(0.62, 0.46, most.sub(least).div(most.add(0.01))).mul(smoothstep(0.2, 0.4, dot(pour.mid, LUMA))).mul(flat.mul(0.4).add(0.6));
    pane.assign(mix(SNOW_SHADE[0], SNOW_SHADE[1], window.warm.mul(0.55))); tinted.assign(smoothstep(0, 0.4, share).mul(pale));
  });

  const wire = brassWire(v, nodes, px, o.border, o.seams);
  wire.cover.mulAssign(wired); wire.rim.mulAssign(wired);
  // The deepest step is for shade, not for holes: a recess in a sunny cliff keeps its colour.
  const shift = tone.sub(light.contact(v.ao)).add(steps.mid.oneMinus().mul(0.34)).toVar();
  if (o.cloud) shift.subAssign(o.cloud.mul(steps.light).mul(0.5));
  shift.subAssign(wire.rim.mul(0.4));
  // Lamps stand in for the sun after dark and light a wall as fully as the floor, so only the light of the sky is cut.
  const day = vec3(light.gild(paint(pour, steps.level.add(shift)).mul(sky), steps.light).mul(mix(vec3(0.8), wallShade(side), nodes.daylight.mul(0.6).add(0.4)))).toVar();
  if (o.window) day.assign(mix(day, pane.mul(dot(day, LUMA).div(dot(pane, LUMA).max(0.02))).mul(1.5), tinted));
  // Only in a cave a wall and a ceiling take less, for there nothing else tells them from the floor.
  const night = paint(pour, lamp.level.add(shift)).mul(lamp.color).mul(mix(vec3(1), wallShade(side), cameraOpen.oneMinus()));
  const color = day.mul(light.castTint(o.seen, v.sky)).add(night).toVar();
  if (o.wash) color.mulAssign(o.window ? mix(o.wash, vec3(dot(o.wash, LUMA)), tinted) : o.wash);
  // Where a cast shadow ends, light leaks through the glass: one clean band in the pour's own colour, turned to gold.
  color.mulAssign(mix(vec3(1), vec3(1.24, 0.98, 0.5), light.shadowEdge(o.seen, v.normal).mul(steps.light)));
  // Pale glazes are close to white already and take less of it.
  if (o.caught) color.mulAssign(o.caught.mul(steps.light).mul(dot(pour.light, vec3(0.3, 0.59, 0.11)).mul(-0.95).add(1)).mul(vec3(0.36, 0.32, 0.24)).add(1));
  const gem = pour.accent.mul(sky.mul(steps.level.mul(0.25).add(0.6)).add(lamp.color).add(pour.glow.mul(1.1)));
  if (o.facet) gem.mulAssign(o.facet.mul(0.75).add(0.72));
  color.assign(mix(color, gem, inlay));
  if (o.bezel) color.mulAssign(o.bezel.mul(0.62).oneMinus());
  color.assign(mix(color, color.mul(vec3(0.5, 0.56, 0.62)), joint));

  if (!kit.lean) {
    // Over a glowing lake the rock takes the light of the water, and the veins in the water wander over it.
    // It dies away with that light, over many blocks: a web that ended with one block was cut off along a straight line.
    const peak = lampPeak(v.blockLight), near = smoothstep(0.3, 0.86, peak).mul(smoothstep(0.24, 0.72, min(v.blockLight.y, v.blockLight.z).sub(v.blockLight.x).div(max(peak, 1e-3)))).toVar();
    If(near.greaterThan(0.01), () => {
      const place = planar(v).toVar(), t = nodes.time, a = noiseTap(kit.marks, place.add(vec2(t.mul(0.16), t.mul(0.09))), 21, 1).toVar(), b = noiseTap(kit.marks, place.sub(vec2(t.mul(0.12), t.mul(-0.05))), 16, 1).toVar(), soft = px.both.mul(0.07).add(0.012);
      const line = (f: N, half: N): N => smoothstep(half.add(soft), half, abs(f.sub(0.5)));
      // Never thinner than a pixel, or the web breaks up into dots.
      const web = max(line(a.x, b.z.mul(0.062).sub(0.004).max(px.both.mul(0.05))), line(b.y, a.w.mul(0.046).sub(0.004).max(px.both.mul(0.05))).mul(0.6)).mul(1.2).mul(near).mul(smoothstep(0.3, 0.08, px.both));
      color.addAssign(mix(vec3(0.02, 0.13, 0.115), vec3(0.09, 0.5, 0.42), web).mul(near).mul(dot(pour.mid, vec3(0.3, 0.59, 0.11)).mul(1.4).add(0.35)));
    });
    // The sun mirrored in the glaze: one hard-edged pale pool that slides as you walk.
    const wet = normalize(lip.add(vec3(noise.y.sub(0.5), 0, noise.z.sub(0.5)).mul(0.16)));
    const mirror = dot(wet, normalize(toCam.add(nodes.sunDir)));
    const pool = smoothstep(0.972, 0.976, mirror).mul(steps.light).mul(pour.gloss);
    color.addAssign(light.tint.light.mul(pool).mul(0.2));
  }

  // By day the outline of a far landmark is ink. By night the moon catches it instead.
  const outline = mix(pour.light.mul(light.tint.light).mul(1.5), pour.deep.mul(light.tint.deep).mul(0.62), nodes.daylight);
  color.assign(mix(color, outline, wire.ink.mul(wired).mul(mix(float(0.5), float(0.8), nodes.daylight))));
  color.assign(mix(color, brassColor(wire.normal, light.aim, sky, steps.level, lamp, nodes.daylight), wire.cover));
  color.addAssign(light.tint.glow.mul(wireGlint(wire, toCam, nodes.sunDir, noise.w, px.both)).mul(steps.light).mul(0.9));
  // Set stones glow through their own colour above. Anything else that glows is its own light, paler where its marks are light.
  const heart = max(clamp(tone.mul(1.2).add(0.4), 0, 1), o.drawn ?? float(0));
  color.assign(mix(color, mix(pour.mid, pour.light, heart).mul(1.02), select(isSet(pour.layer), float(0), pour.glow)));
  color.addAssign(color.mul(nodes.pulse).mul(0.5));
  return color;
}

/** Everything a fragment needs to know about what is painted on it. */
interface Painted { look: SurfaceLookup; pour: PourNodes; drawn: N; there: N; brass: N; /** Where the marks lie: along the grain of a log, however it lies. */ along: N }
function painted(kit: ToonKit, v: TerrainVertex): Painted {
  const look = surfaceLookup(v), pour = readPour(kit.palette, look.layer, v.face), lies = look.lies(floor(v.uv)).toVar(), laid = (g: N): N => mix(g, g.yx, lies.x);
  const { drawn, there, brass } = layPicture(kit.pictures, pour, onTile(lies, fract(v.uv)), laid(dFdx(v.uv)), laid(dFdy(v.uv)));
  // A lamp that is out, a cold hearth: what shines in the picture is asleep.
  pour.glow.mulAssign(select(drawn, step(0.01, look.glow), float(1)));
  return { look, pour, drawn, there, brass, along: mix(v.uv, v.uv.yx, look.turned).toVar() };
}


/** Glaze that breaks under the pick: dark lines with sharp bends that open from the middle, one lip of each in the light. */
function crazed(kit: ToonKit, color: N, soft: N): void {
  const { nodes, vertex: v } = kit, away = ownerCell(v).sub(nodes.dig.xyz).abs().toVar(), at = fract(v.uv).toVar();
  If(max(away.x, max(away.y, away.z)).lessThan(0.5).and(nodes.dig.w.greaterThan(0.001)), () => {
    const line = crackLine(kit.cracks, at, nodes.dig.w, 0.025, soft).toVar(), lip = crackLine(kit.cracks, at.add(vec2(-0.016, 0.02)), nodes.dig.w, 0.022, soft);
    color.mulAssign(mix(float(1), float(1.5), lip.mul(line.oneMinus()))); color.mulAssign(mix(vec3(1), vec3(0.13, 0.12, 0.17), line));
  });
}

/**
 * Light that has got into the glass and cannot find its way out. Two slow fields lie at different depths; where both are
 * bright, a pool shines. They slide over each other as the camera moves, so pools open, drift, touch and close.
 */
function caughtLight(kit: ToonKit, toCam: N, near: N, blocksPerPixel: N): N {
  const deep = noiseTap(kit.marks, planar(kit.vertex, through(kit.vertex, toCam, 1.5)).add(29), 23).toVar();
  const sum = deep.x.add(near.z).toVar(), w = max(fwidth(sum).mul(0.75), 0.002);
  const over = (edge: number) => smoothstep(w.negate(), w, sum.sub(edge));
  return over(1.18).mul(0.55).add(over(1.34).mul(0.45)).mul(smoothstep(0.3, 0.1, blocksPerPixel));
}

const threeSteps = (p: Pour) => ({ light: rgb(p.light), mid: rgb(p.mid), deep: rgb(p.deep) });
const loam = threeSteps(LOAM), slate = threeSteps(SLATE), rust = threeSteps(RUST), pale = threeSteps(PALE);
const STEPS = ["light", "mid", "deep"] as const, GRASS = PLACES.get("grass_top")!.layer;

/**
 * Ground in cross section. Turf ends in a plaited lip, bound by a straight brass wire, and shades a finger's width below
 * it. Under that lies plum clay with courses of slate and rust let into it, pebbles, and pale root threads. All of it is
 * paint, so sun, shade and lamps treat every course alike. Returns what is left for the usual marks: tone and joints.
 */
function ground(pour: PourNodes, v: TerrainVertex, f: { x: N; y: N; z: N; w: N }, width: N, way: N): { tone: N; joint: N; inlay: N; bare: N } {
  const cell = cellOf(), wall = v.normal.y.abs().lessThan(0.5), w = clamp(width.mul(0.6), 0.002, 0.2).toVar();
  const sod = select(pour.layer.equal(layerOf("sod")).and(wall), float(1), float(0)).toVar(), clay = select(pour.layer.equal(layerOf("loam")), float(1), float(0));
  // Seen from afar a step of a meadow is a green slope, not a dark stripe: the turf hangs lower over its side with every metre.
  const hang = smoothstep(8, 36, way).mul(0.74).toVar(), d = float(LIP).sub(hang).sub(cell.y).toVar(), under = smoothstep(w.negate(), w, d).mul(sod).toVar(), bare = max(under, clay).toVar();
  const slateHere = f.x.mul(bare).toVar(), rustHere = f.y.mul(bare).toVar(), paleHere = max(f.z, f.w).mul(bare).toVar();
  const half = min(float(0.017), width.mul(2.4)).toVar();
  const wire = smoothstep(w, w.negate(), abs(d).sub(half)).mul(smoothstep(0.55, 1.3, half.mul(2).div(width.max(1e-5)))).mul(sod).toVar();
  for (const k of STEPS) {
    const cut = mix(mix(mix(loam[k], slate[k], slateHere), rust[k], rustHere), pale[k], paleHere);
    pour[k].assign(mix(mix(pour[k], cut, bare), brassPaint[k], wire));
  }
  pour.gloss.assign(mix(pour.gloss, 0.2, bare));
  const shade = smoothstep(w, w.negate(), d.sub(0.085)).mul(under).mul(wire.oneMinus()).mul(smoothstep(0.09, 0.03, width));
  // Below the plait the sheet holds the courses of the clay, which mean nothing on turf.
  const left = bare.oneMinus().mul(smoothstep(w.negate(), w, cell.y.sub(LIP)).max(sod.oneMinus())).toVar();
  // Strands of the plait differ more than other marks do, or the lip would read as a plain strip.
  const tone = f.y.sub(f.x).mul(left).mul(mix(float(0.42), float(0.62), sod)).sub(shade.mul(0.62)).toVar();
  return { tone, joint: f.w.mul(left).toVar(), inlay: f.z.mul(left).toVar(), bare };
}

export function solidMaterial(kit: ToonKit): THREE.NodeMaterial {
  const { vertex: v } = kit, m = bareMaterial("toon-solid");
  // Lit faces cast, not hidden ones: walls then stay dark right up to the roof they carry.
  m.shadowSide = THREE.FrontSide;
  m.positionNode = v.position;
  m.normalNode = viewNormal(v.normal);
  m.fragmentNode = Fn(() => {
    const { look, pour, drawn, brass, along } = painted(kit, v), px = footprint(v.uv), at = planar(v).toVar(), toCam = normalize(kit.nodes.cameraPos.sub(v.worldPosition)).toVar();
    const [washA, washB] = readWash(kit.palette, look.layer, v.face, pour), border = borders(px, isPart(kit.palette, v.block));
    const noise = noiseTap(kit.marks, at, 48).toVar();
    // A cliff is painted with a wide brush: its facets and layers run over several blocks, and what is small on it fades
    // with distance. Two or three large tones are left, and the wire shows where the form turns.
    const is = (...names: MarkName[]) => names.map((n) => pour.layer.equal(layerOf(n))).reduce((a, b) => a.or(b));
    const wall = v.normal.y.abs().lessThan(0.5).toVar(), vein = isSet(pour.layer).and(pour.layer.greaterThanEqual(layerOf("beds"))).toVar(), facets = is("cells").or(vein).toVar(), layers = is("strata").toVar(), chalk = is("speckle").toVar();
    const wild = facets.or(layers).or(chalk).or(is("loam", "sod")).toVar(), way = kit.nodes.cameraPos.sub(v.worldPosition).length().toVar();
    const calm = select(wild, smoothstep(12, 46, way), float(0)).toVar();
    const brush = select(facets, float(0.4), select(layers, float(0.5), float(1))).toVar();
    // A vein lies in common stone: the rock keeps its facets, and only what is set into it comes from the vein's own picture.
    const own = markTap(kit.marks, along, pour.layer).toVar(), rock = markTap(kit.marks, along.mul(brush), select(vein, int(layerOf("cells")), pour.layer)), mark = select(vein, vec4(rock.x, rock.y, own.z, rock.w), rock).toVar();
    const cut = (f: N) => cutField(f, px.both.mul(brush), PATTERN_SPAN).toVar();
    const seen = kit.light.visibility(v.worldPosition, v.normal, v.sky).toVar();
    const crystal = isSet(pour.layer).toVar(), up = v.normal.y.greaterThan(0.5).toVar();
    const isTurf = up.and(pour.layer.greaterThanEqual(layerOf("cushion"))).and(pour.layer.lessThanEqual(layerOf("frost"))).toVar();

    // Broad pools several blocks wide, so a meadow is not one flat sheet. A second pigment lies over a third, each with
    // the thin bright rim that glaze gets where it stopped running. They lie at the bottom of the glass, so they slide
    // under its surface as you walk.
    const wide = noiseTap(kit.marks, planar(v, through(v, toCam, 0.42)).yx.add(17), 54).toVar();
    const pool = (n: N, edge: number) => {
      const reach = max(fwidth(n).mul(0.75), 0.0015).toVar(), over = smoothstep(reach.negate(), reach, n.sub(edge));
      // The field is stretched, so its own slope tells how far away the border is.
      const blocks = n.sub(edge).div(reach.div(px.both.mul(0.75).max(1e-5)).max(1e-3));
      const rim = smoothstep(px.both, px.both.negate(), blocks.sub(0.17)).mul(over).mul(smoothstep(0.09, 0.03, px.both));
      return { over: over.toVar(), rim: rim.toVar() };
    };
    const first = pool(wide.y, 0.6), second = pool(wide.w.oneMinus(), 0.58), third = pool(wide.x, 0.55);
    const mass = select(wild.and(wall), third.over.mul(-0.4).add(second.over.mul(third.over.oneMinus()).mul(0.38)).mul(select(chalk, float(0.4), float(1))), float(0)).toVar();

    // Moss, straw and frost stand in drifts of their own, with calm glaze between them.
    const drift = select(isTurf.or(chalk), smoothstep(0.5, 0.52, noise.z), float(1)).mul(calm.mul(0.72).oneMinus()).toVar();
    // Where a seam meets other rock its shapes draw in to a point, so a vein ends in the stone and is not cut off by the block.
    const draw = v.seams.mul(border.mul(-0.55).add(0.15).max(0)).toVar();
    const bite = select(vein, max(max(draw.x, draw.y), max(draw.z, draw.w)).div(2 * PATTERN_SPAN * FIELD_REACH), float(0)).toVar(), body = mark.z.sub(bite).toVar();
    const fine = (f: N) => cutField(f, px.both, PATTERN_SPAN).toVar(), inlay = select(vein, fine(body), cut(body)).mul(drift).toVar(), lit = select(vein, fine(own.y).mul(inlay), cut(mark.y)).toVar(), fields = { x: cut(mark.x).mul(drift), y: cut(mark.y).mul(drift), z: inlay, w: cut(mark.w).mul(drift) };
    const bed = ground(pour, v, fields, px.both, way), left = bed.bare.oneMinus().toVar();
    const tone = bed.tone.add(first.rim.add(second.rim.mul(first.over.oneMinus())).mul(select(isTurf, float(0.3), float(0))).mul(left)).add(mass).toVar();
    const wash = mix(mix(vec3(1), washB, second.over), washA, first.over);
    const above = kit.lean ? null : kit.light.clouds((p) => noiseTap(kit.marks, p, 110), v.worldPosition.xz, px.both).mul(select(up, float(1), float(0.6)));
    // The wire follows the outer edges of the land and of what is built, and only those. Between two materials that lie in
    // one plane there is none: it drew every path, floor and patch of ore like a map. Their colours tell them apart.
    const color = finish(kit, pour, tone, bed.inlay, bed.joint.mul(0.8), noise, px, toCam, {
      seen, border, window: () => [second.over, third.over, first.over], seams: vec4(0), wash: mix(vec3(1), wash, left.mul(0.62)), cloud: above ?? undefined, caught: kit.lean ? undefined : caughtLight(kit, toCam, wide, px.both).mul(pour.gloss),
      facet: select(crystal, lit, float(0.37)), bezel: select(vein, fine(body.add(0.17)).sub(fields.z).max(0), float(0)), wired: brass, drawn: select(drawn, float(1), float(0)),
    }).toVar();
    // Wide washes align across cells. Keep smaller strokes close to the player.
    if (!kit.lean) If(is("cushion", "grain"), () => {
      const brushAt = vec2(at.x.add(at.y.mul(0.52)), at.y.sub(at.x.mul(0.32)).mul(2.35));
      const dabs = noiseTap(kit.marks, brushAt, 6, 0).toVar();
      const marks = smoothstep(0.61, 0.68, dabs.z).sub(smoothstep(0.34, 0.26, dabs.g).mul(0.82));
      const local = dabs.x.sub(0.5).mul(0.27).add(marks.mul(0.135)).mul(smoothstep(16, 5, way));
      const stroke = local.add(wide.z.sub(0.5).mul(0.23));
      color.mulAssign(vec3(1.04, 0.76, 0.26).mul(stroke).add(1));
    });
    crazed(kit, color, px.both);
    return vec4(kit.light.fog(color, v.worldPosition, v.sky, lampPeak(v.blockLight)), 1);
  })();
  return m;
}

/**
 * Far crowns: how much of its sinking (`sinking` in enamel.ts) a corner does in height, since most tiers of a crown are one
 * block high, how rough all of it stays, and how wide the light runs around an edge, in blocks. `from` and `to` are parts of the
 * way to the last leaf: it begins where one small leaf is left on a side and no longer hides the block behind it.
 */
const SOFT = { tall: 0.55, rough: 0.45, light: 0.9, from: 0.55, to: 0.85 };
const softOf = (kit: ToonKit, place: N): N => smoothstep(SOFT.from, SOFT.to, place.sub(kit.nodes.cameraPos).length().div(kit.crownEnd));
/**
 * Leaf blocks are cut like rough stones: every corner moves a little, by an amount that depends only on its place in
 * the world, so neighbours stay joined and a crown stops looking like a pile of boxes.
 */
function crownPosition(kit: ToonKit): N {
  const { vertex: v } = kit, moved = cropPosition(v, kit.nodes.time);
  const corner = modelWorldMatrix.mul(vec4(v.position, 1)).xyz.add(0.5);
  // Corners only ever sink. One that rose would lift the lowest leaves off the ground and show the dark under them.
  const nudge = vec3(hash3(corner), hash3(corner.add(vec3(31, 7, 0))), hash3(corner.add(vec3(0, 17, 53)))).sub(vec3(0.5, 1, 0.5));
  // A crown with leaves of its own keeps nearly straight blocks: they are only its inside, and sheets would show between the leaves.
  // Beyond the last of those leaves the blocks are the crown. There every outer edge sinks toward the middle and an outer corner
  // sinks deeper, so that a pile of slabs becomes a cushion. It takes the corners that are there anyway, and not one triangle more.
  const soft = softOf(kit, corner), sunk = sinking().mul(vec3(1, SOFT.tall, 1)).mul(soft);
  return moved.add(nudge.mul(vec3(0.42, 0.3, 0.42)).mul(soft.mul(SOFT.rough - 0.4).add(0.4)).add(sunk).mul(select(isLeafy(v), float(1), float(0))));
}
/** Every tree carries leaves of its own (foliage.ts). */
const isLeafy = (v: TerrainVertex): N => v.block.equal(int(BLOCK.oak_leaves)).or(v.block.equal(int(BLOCK.birch_leaves))).or(v.block.equal(int(BLOCK.spruce_leaves)));

/**
 * A crown from below, for whoever walks under it: two layers of leaves at two depths, each in tones of its own, before a
 * dark inside with round spots of green light and here and there a small gap where the sky shows. All of it is drawn on
 * the lowest side of the leaf blocks and slides behind itself as one walks, so it costs no triangle. For a place inside a
 * branch: every picture is asked for its size by hand.
 */
function canopy(kit: ToonKit, pour: PourNodes, toCam: N, pixel: N): N {
  const { vertex: v, light, nodes } = kit, texels = (kit.marks.image as { width: number }).width / PATTERN_SPAN;
  const tap = (depth: number, scale: number, layer: N, turned = false): N => {
    const p = through(v, toCam, depth), at = turned ? vec2(p.z.negate(), p.x).add(11) : p.xz;
    return texture(kit.marks, at.mul(scale / PATTERN_SPAN)).depth(layer).level(log2(pixel.mul(scale * texels).max(1))).toVar();
  };
  // Leaves are drawn wider than on a lit side: from below one looks at them flat on. `wider` is in parts of a block.
  const cut = (field: N, scale: number, wider = 0): N => cutField(field.add(wider / (2 * PATTERN_SPAN * FIELD_REACH)), pixel.mul(scale), PATTERN_SPAN).toVar();
  const front = tap(0.05, 1.5, pour.layer), back = tap(0.5, 1.1, pour.layer, true), holes = tap(1.1, 1.25, int(layerOf("dapple"))), slow = noiseTap(kit.marks, v.worldPosition.xz, 21, 1).toVar();
  const lamp = light.lampPools(v.blockLight, float(0), v.worldPosition), sky = light.warmTint(light.skyTint({ mid: float(0.6), light: float(0), level: float(0.6) }, v.sky), pour.mid, v.sky).toVar();
  const drift = slow.y.sub(0.5).mul(1.1).toVar(), leaf = (level: number): N => paint(pour, drift.add(level)).mul(sky).add(paint(pour, lamp.level.mul(0.6).add(level - 0.2)).mul(lamp.color));
  const open = smoothstep(0.25, 0.6, v.sky).toVar(), sunny = keyLight(nodes).mul(nodes.daylight).mul(open).toVar();
  const color = leaf(-0.7).mul(0.8).toVar(), gap = holes.x.add(slow.z.sub(0.42).mul(0.8).min(0)).toVar(), spot = cut(gap, 1.25, 0.05);   // where the crown is dense a gap shrinks to nothing and keeps its sharp edge
  color.assign(mix(color, pour.light.mul(light.tint.light).mul(vec3(1.02, 1, 0.72)), spot.mul(sunny)));
  color.assign(mix(color, mix(light.tint.haze, light.tint.horizon, 0.6), cut(gap, 1.25, -0.045).mul(open)));
  color.assign(mix(color, leaf(-0.1), cut(back.x, 1.1, 0.07))); color.assign(mix(color, leaf(0.2), cut(back.y, 1.1, 0.055)));
  color.assign(mix(color, leaf(0.45), cut(front.x, 1.5, 0.02))); color.assign(mix(color, leaf(0.85), cut(front.y, 1.5, 0.005)));
  return color;
}

export function cutoutMaterial(kit: ToonKit, cropRange?: N): THREE.NodeMaterial {
  const { vertex: v } = kit, m = bareMaterial("toon-cutout");
  m.side = THREE.DoubleSide;
  m.shadowSide = THREE.BackSide;        // far side of a crown casts, so its lit side never shades itself
  m.positionNode = crownPosition(kit);
  m.normalNode = viewNormal(v.normal);
  const isLeaf = (p: PourNodes) => p.cut.equal(CUT.foliage), leafy = isLeafy(v);
  // Leaves are drawn large, a few to a block.
  const LEAF = 0.62;
  const tap = (p: Painted) => markTap(kit.marks, p.along.mul(select(isLeaf(p.pour), float(LEAF), float(1))), p.pour.layer);
  // A crown loses the glass between its leaves, but only along its outline: there it ends in leaf tips, and no
  // hole ever opens toward the trunk.
  const gap = (mark: N) => {
    const c = cellOf(), h = hiddenEdges(v, kit.nodes, vec4(c.x, c.x.oneMinus(), c.y, c.y.oneMinus()));
    const near = max(max(h.x.mul(c.x.oneMinus()), h.y.mul(c.x)), max(h.z.mul(c.y.oneMinus()), h.w.mul(c.y)));
    // Where a crown has leaves of its own they make its outline, and the block behind them stays whole.
    const bare = leafy.not().or(v.worldPosition.sub(kit.nodes.cameraPos).length().greaterThan(kit.crownEnd.mul(0.9)));
    return max(mark.x, mark.y).lessThan(0.5).and(near.greaterThan(0.84)).and(bare);
  };
  // Beyond its own leaves a crown is round where two of its edges meet, or a far wood would be a heap of boxes among painted trees.
  const beyond = leafy.and(v.worldPosition.sub(kit.nodes.cameraPos).length().greaterThan(kit.crownEnd.mul(0.95)));
  const rounded = () => {
    const c = cellOf(), R = 0.5, e = v.edges, side = vec4(c.x, c.x.oneMinus(), c.y, c.y.oneMinus()), within = side.negate().add(R).max(0).mul(e);
    return length(vec2(max(within.x, within.y), max(within.z, within.w))).greaterThan(R).and(beyond);
  };
  const leafed = v.block.equal(int(BLOCK.short_grass)).and(floor(v.worldPosition).add(0.5).sub(kit.nodes.cameraPos).length().lessThan(kit.tuftEnd.mul(0.86)));
  const missing = (p: Painted, mark: N) => p.there.lessThan(0.5).or(isLeaf(p.pour).and(gap(mark).or(rounded()))).or(leafed);

  m.fragmentNode = Fn(() => {
    const p = painted(kit, v), { pour } = p, px = footprint(v.uv), noise = noiseTap(kit.marks, planar(v), 48), toCam = normalize(kit.nodes.cameraPos.sub(v.worldPosition)).toVar();
    const mark = tap(p), border = borders(px, isPart(kit.palette, v.block));
    if (cropRange) Discard(nearCropCard(v, cropRange));
    Discard(missing(p, mark));
    const under = isLeaf(pour).and(v.normal.y.lessThan(-0.5)).toVar();
    // One sun test for a whole plant, taken just above it, so its own cards cannot stripe it with shadow. The lookup
    // has to stay outside the branch below: three builds it once, and a second branch would read an empty result.
    const above = floor(v.worldPosition).add(vec3(0.5, 1.02, 0.5)), sprite = v.face.greaterThan(int(5)).toVar();
    const seen = kit.light.visibility(select(sprite, above, v.worldPosition), select(sprite, vec3(0), v.normal), v.sky).toVar();
    const color = vec3(0).toVar();
    // From afar tall grass is the meadow it stands in, not a field of dark specks.
    const turf = readPour(kit.palette, int(GRASS), int(2)), far = smoothstep(18, 70, v.worldPosition.sub(kit.nodes.cameraPos).length()).mul(select(v.block.equal(int(BLOCK.short_grass)), float(0.8), float(0))).toVar();
    for (const k of STEPS) pour[k].assign(mix(pour[k], turf[k], far));
    If(sprite, () => {
      // Plants take their light from the whole plant at once, a little more of it toward their tips.
      const steps = kit.light.steps(kit.light.energy(vec3(0, 1, 0), seen, v.sky, noise.x.sub(0.5))), rise = fract(v.uv.y).mul(0.5).add(0.45).toVar();
      const lamp = kit.light.lampPools(v.blockLight, noise.x.sub(0.5), v.worldPosition), sky = kit.light.warmTint(kit.light.skyTint(steps, v.sky), pour.mid, v.sky).toVar();
      color.assign(paint(pour, steps.level.mul(0.6).add(rise)).mul(sky).add(paint(pour, rise.add(0.4)).mul(lamp.color)));
      color.assign(mix(color, pour.accent.mul(1.05), pour.glow));
    }).ElseIf(under, () => { color.assign(canopy(kit, pour, toCam, px.both)); }).Else(() => {
      const cut = (f: N) => cutField(f, px.both, PATTERN_SPAN);
      // A crown is light on top, one tone round its sides and dark below. Its leaves gather in drifts and leave calm glass between.
      // Where it has no leaves of its own any more its light runs around its edges, as its corners do (crownPosition).
      const soft = select(leafy, softOf(kit, v.worldPosition), float(0)).toVar(), round = { way: roundNormal(v, SOFT.light).toVar(), share: soft }, up = mix(v.normal.y, round.way.y, soft).toVar();
      const cap = select(isLeaf(pour), max(up, 0).mul(0.5).sub(max(up.negate(), 0).mul(0.55)), float(0)), leafTone = smoothstep(0.44, 0.5, noise.z).mul(0.34).add(0.12);
      const inner = select(leafy, smoothstep(kit.crownEnd.mul(0.9), kit.crownEnd.mul(0.7), v.worldPosition.sub(kit.nodes.cameraPos).length()), float(0));
      const drift = (n: N, edge: number): N => { const w = max(fwidth(n).mul(0.75), 0.002); return select(isLeaf(pour), smoothstep(w.negate(), w, n.sub(edge)), float(0)).toVar(); };
      const glow = (): [N, N, N] => [drift(noise.w, 0.42), drift(noise.y, 0.5), drift(noise.x, 0.62)];
      color.assign(finish(kit, pour, cut(mark.y).sub(cut(mark.x)).mul(select(isLeaf(pour), leafTone, float(0.65))).add(cap).sub(inner.mul(0.55)), cut(mark.z), cut(mark.w).mul(0.8), noise, px, toCam, { seen: seen.mul(inner.mul(0.9).oneMinus()), border, round, window: glow, wired: select(isLeaf(pour), float(0), p.brass), drawn: select(p.drawn, float(1), float(0)) }));
      // Looking in through a gap shows the dim inside of the crown.
      color.mulAssign(select(isLeaf(pour).and(frontFacing.not()), select(beyond, float(0.85), float(0.42)), float(1)));
    });
    crazed(kit, color, px.both);
    return vec4(kit.light.fog(color, v.worldPosition, v.sky, lampPeak(v.blockLight)), 1);
  })();
  /**
   * The shadow pass needs to know where the holes are, and gets some more of them: lens-shaped openings that run along
   * the light through a whole crown, however thick, so the ground under a tree is flecked with sun.
   */
  m.maskShadowNode = Fn(() => {
    const p = painted(kit, v), sun = kit.nodes.sunDir, down = v.worldPosition.y.div(max(sun.y, 0.3));
    const fleck = markTap(kit.marks, v.worldPosition.xz.sub(sun.xz.mul(down)), int(layerOf("dapple"))).x.greaterThan(0.5);
    // Cards cast nothing: a shadow that thin is all rim, and the rim of a shadow is gold here.
    return missing(p, tap(p)).or(isLeaf(p.pour).and(fleck)).or(v.face.greaterThan(int(5))).not();
  })();
  return m;
}

/** Panes: thin coloured glass in a brass frame. One diagonal glint pair tells the eye there is glass. */
export function glassMaterial(kit: ToonKit): THREE.NodeMaterial {
  const { vertex: v, light, nodes } = kit, m = bareMaterial("toon-glass");
  m.transparent = true;
  m.depthWrite = false;
  m.side = THREE.DoubleSide;
  m.positionNode = v.position;
  m.normalNode = viewNormal(v.normal);
  m.fragmentNode = Fn(() => {
    const pour = readPour(kit.palette, surfaceLookup(v).layer, v.face), px = footprint(v.uv), cell = cellOf(), ice = v.block.equal(int(BLOCK.ice)).toVar();
    const lamp = light.lampPools(v.blockLight, float(0), v.worldPosition);
    const steps = light.steps(light.energy(v.normal, light.openSky(v.sky), v.sky, float(0)));
    const sky = light.skyTint(steps, v.sky).toVar();
    const slant = fract(v.uv.x.add(v.uv.y).mul(0.5)), w = px.both;
    const bar = (at: number, half: number) => smoothstep(w, w.negate(), abs(slant.sub(at)).sub(half));
    const glint = max(bar(0.36, 0.035), bar(0.47, 0.012)).mul(0.55).toVar();
    // Every pane is its own small frame, even where the mesh knows no border. A sheet of ice is one piece.
    const rim = min(min(cell.x, cell.x.oneMinus()), min(cell.y, cell.y.oneMinus()));
    const frame = max(smoothstep(w, w.negate(), rim.sub(0.032)).mul(smoothstep(0.7, 1.7, float(0.064).div(w))).mul(select(ice, float(0), float(1))), brassWire(v, nodes, px, vec4(cell.x, cell.x.oneMinus(), cell.y, cell.y.oneMinus())).cover).toVar();
    const glass = pour.mid.mul(sky.add(lamp.color)).toVar();
    glass.assign(mix(glass, pour.light.mul(sky.add(lamp.color)), glint));
    const metal = brassColor(v.normal, light.aim, sky, steps.level, lamp, nodes.daylight);
    const color = mix(glass, metal, frame);
    return vec4(light.fog(color, v.worldPosition, v.sky, lampPeak(v.blockLight)), mix(mix(select(ice, float(0.72), float(0.3)), select(ice, float(0.85), float(0.7)), glint), float(1), frame));
  })();
  return m;
}
