/**
 * Micro-voxels. Every block face is a 16x16 field of little cubes sunk into the block. Close to the camera the view
 * ray walks from cube to cube until it meets a top or a side, so the cubes hide each other, show their flanks and
 * break the outline of the block. Nothing is added to the mesh.
 */
import type * as THREE from "three/webgpu";
import type { FrameNodes, N, TerrainVertex } from "../../types";
import { crackedCell } from "../../core/cracks";
import { ownerCell } from "../../core/decode";
import { onTexel, onTile, toMesh, type SurfaceLookup } from "../../core/surface-table";
import {
  Break, If, Loop, abs, clamp, cross, dFdx, dFdy, dot, float, floor, fract, hash3, int, ivec2, max, min, mix, mod, select, smoothstep, step, texture, textureLoad, vec2, vec3, vec4,
} from "../../core/tsl";

export const MICRO = 16;
/** Two micro-voxels at full depth, measured inwards from the original face. */
export const DEPTH = 2 / MICRO;
/** How deep the cubes of a crack sink while one digs, in blocks: about one of them. Any deeper and their flanks hide the dark at the bottom. */
const DUG = 0.07;
/** Leaves are piled this much deeper, so a crown has pits and tufts and not a printed face. */
const TUFT = 1.5;
/** Between the tufts lie pockets, sunk by as many blocks. Tufts and pockets repeat after so many blocks. */
const POCKET = 0.17, CROWN_SPAN = 9;

/** Distance up a four-step bevel at exposed leaf edges. An inside edge
 * always gets zero. Where two faces end together, take the corner off in
 * both the sun and camera passes, even beyond the relief walk. */
function leafRim(v: TerrainVertex, cell: N): N {
  const d = max(vec4(4).sub(vec4(cell.x, float(15).sub(cell.x), cell.y, float(15).sub(cell.y))), vec4(0)).mul(v.edges);
  return max(d.x, d.y).add(max(d.z, d.w));
}
export function clippedLeaves(v: TerrainVertex): N {
  // Groups two small cubes wide finish at different heights. Take
  // the hash just inside the face so a neighbouring plane gets the same tip.
  const rim = leafRim(v, floor(fract(v.uv).mul(MICRO)));
  const spray = hash3(v.worldPosition.mul(MICRO / 2).sub(v.normal.mul(0.01)));
  return rim.add(floor(spray.mul(2.7))).greaterThan(4.5);
}

export type VoxelMaps = Record<"color" | "relief" | "steps", THREE.DataArrayTexture>;

export interface ReliefHit {
  color: N;       // rgb and coverage
  relief: N;      // height, rough, glow, metal
  steps: N;       // neighbour height minus own, -1..1, at -u +u -v +v
  /** Distance travelled inside the block along the view ray. */
  travel: N;
  /** Face-space normal of what was hit: (u, v, outward). */
  side: N;
  /** Depth below the face, 0..1 of DEPTH. */
  depth: N;
  /** Place on the face in cubes, counted like `uv`; place inside the hit cube, 0..1, and the shift to its middle in blocks. */
  spot: N; inCube: N; toMiddle: N;
  /** 1 when the ray left through an open edge or a hole. */
  missed: N;
  /** 1 near, 0 where the flat picture takes over. */
  near: N;
  /** 1 at the bottom of a crack of the block under the pick. */
  cracked: N;
  /** Leaves: -1 in a pocket between tufts, +1 on a crest. */
  crest: N;
  /** Leaves: 1 at the bottom of a gap that would otherwise show the sky through the middle of a crown. */
  hollow: N;
}

export interface ReliefOptions {
  /** Uniform: blocks from the camera where the walk ends, 0 for none. A tier change then needs no new shader. */
  distance: N;
  steps: number;
  /** Holes let the ray through (leaves). */
  holes: boolean;
  /** Soft hills that lay out the tufts of a crown. */
  field: THREE.Texture;
  /** Where the cracks of digging run. */
  cracks: THREE.Texture;
}

export function walkRelief(n: FrameNodes, v: TerrainVertex, maps: VoxelMaps, lookup: SurfaceLookup, o: ReliefOptions): ReliefHit {
  const gx = dFdx(v.uv).toVar(), gy = dFdy(v.uv).toVar(), inside = fract(v.uv);
  // The drawing may lie turned or mirrored in this cell. Outside the walk one place on it stands for the whole pixel.
  const here = lookup.lies(floor(v.uv)).toVar(), seen = onTile(here, inside).toVar(), laid = (g: N): N => mix(g, g.yx, here.x);
  const away = v.worldPosition.sub(n.cameraPos).toVar(), dist = away.length().toVar();
  // Open ground calms down with distance: smaller pictures take over early, so a far meadow is tone and not grain. Banks
  // keep their layers.
  const earth = step(float(lookup.family), 1.5).toVar(), ground = earth.mul(step(0.5, v.normal.y)).toVar(), leaf = step(abs(float(lookup.family).sub(4)), 0.5).toVar();
  const blur = mix(float(1), float(2.5), smoothstep(12, 30, dist).mul(earth.sub(ground).mul(0.3).add(ground))).toVar();
  // Tall walls of beds and leaves of rock keep their stripes but give up contrast: far cliffs are one mass, then detail.
  const quiet = smoothstep(10, 60, dist).mul(step(float(lookup.family), 2.5)).mul(ground.oneMinus()).mul(0.55).toVar();
  // Tufts of a crown, laid out on the plane of the face. Each plane gets its own stretch of the field. (Not a variable:
  // r183 would fill it inside the branch below and leave it empty for everything beyond the walk.)
  const plane = floor(dot(v.worldPosition, abs(v.normal)).add(0.5)).mul(vec2(0.37, 0.71));
  const tuft = (cube: N) => { const h = texture(o.field, floor(cube.div(2)).add(0.5).div(MICRO / 2 * CROWN_SPAN).add(plane)).level(0).g; return smoothstep(0.52, 0.64, h).sub(smoothstep(0.48, 0.36, h)); };
  const read = (map: THREE.DataArrayTexture) => texture(map, seen).depth(lookup.layer).grad(laid(gx).mul(blur), laid(gy).mul(blur));
  // Leaves are read in pieces of 4x4 cubes: one tone each, still with sharp corners. Sampled at the middle of a small texel,
  // because r183 writes a whole-number level as 2.0 in GLSL when loading.
  const piece = () => texture(maps.color, seen.mul(4).floor().add(0.5).div(4)).depth(lookup.layer).level(2).rgb;
  const color = read(maps.color).toVar(), relief = read(maps.relief).toVar(), rawSteps = toMesh(here, read(maps.steps)).toVar();
  const own = abs(ownerCell(v).sub(n.dig.xyz)), dug = step(max(own.x, max(own.y, own.z)), 0.5).mul(step(0.001, n.dig.w)).toVar(), cracked = float(0).toVar();
  If(dug.greaterThan(0.5), () => { cracked.assign(crackedCell(o.cracks, clamp(floor(inside.mul(MICRO)), 0, 15), n.dig.w)); });
  const travel = float(0).toVar(), side = vec3(0, 0, 1).toVar(), depth = float(0).toVar(), missed = float(0).toVar(), near = float(0).toVar();
  const spot = v.uv.mul(MICRO).toVar();

  // Only the open edge of a crown has holes to look through. A hole further in would show the sky behind, because the faces
  // between two leaf blocks are not drawn; it becomes a dark pit instead.
  const gapsAt = (cube: N, home: N) => {
    const edge = max(max(step(cube.x, 2.5).mul(v.edges.x), step(12.5, cube.x).mul(v.edges.y)), max(step(cube.y, 2.5).mul(v.edges.z), step(12.5, cube.y).mul(v.edges.w)));
    return edge.mul(home).oneMinus().mul(leaf);
  };
  const hollow = float(0).toVar();
  if (o.holes) { const shut = gapsAt(floor(inside.mul(MICRO)), float(1)).toVar(); hollow.assign(shut.mul(step(color.a, 0.45))); color.a.assign(max(color.a, shut)); }
  const chunky = o.holes ? piece().toVar() : vec3(0);
  const lump = leaf.mul(smoothstep(7, 30, dist).mul(0.6).add(0.12)).toVar();
  if (o.holes) color.assign(vec4(mix(color.rgb, chunky, lump), color.a));
  else color.assign(vec4(mix(color.rgb, texture(maps.color, seen).depth(lookup.layer).level(4).rgb, quiet), color.a));
  // Keep the staircase legible underfoot, with a gradual fade to the baked normals
  // at grazing angles. The depth is nonnegative, even where the sky meets a ridge.
  const sink = clamp(o.distance.sub(dist).div(max(o.distance.mul(0.35), 0.01)), 0, 1).mul(mix(float(1), smoothstep(21, 5, dist).mul(0.55).add(0.47), ground)).mul(mix(float(1), float(TUFT), leaf)).toVar();
  If(sink.greaterThan(0.001).and(v.face.lessThan(int(6))), () => {
    near.assign(min(sink, 1));
    const ray = away.div(dist), into = max(dot(ray, v.normal).negate(), 0.02).toVar();
    const slide = vec2(dot(ray, v.tangent), dot(ray, v.bitangent)).mul(MICRO).toVar();
    const dir = step(vec2(0), slide).mul(2).sub(1).toVar(), pace = float(1).div(max(abs(slide), 1e-4)).toVar();
    const cell = floor(spot).toVar(), home = floor(v.uv).toVar();
    const next = mix(spot.sub(cell), cell.add(1).sub(spot), step(vec2(0), slide)).mul(pace).toVar();
    const at = float(0).toVar(), axis = float(-1).toVar(), last = home.toVar(), lies = here.toVar();

    // Turf sides differ from whatever lies below them, and the mesh cannot tell. There the ray stays in its own
    // block and sees the last row of cubes go on.
    const hold = step(float(lookup.family), 0.5).mul(step(abs(v.normal.y), 0.5)).toVar();
    const blockOf = (c: N) => { const b = floor(c.div(MICRO)); return vec2(b.x, mix(b.y, home.y, hold)); };

    Loop({ start: 0, end: o.steps, type: "int", condition: "<" }, () => {
      const block = blockOf(cell).toVar(), local = clamp(cell.sub(block.mul(MICRO)), 0, 15).toVar();
      // A block face that ends in open air: past it there is nothing to hit.
      const past = floor(cell.div(MICRO)).sub(home).toVar();
      const open = max(max(step(past.x, -0.5).mul(v.edges.x), step(0.5, past.x).mul(v.edges.y)), max(step(past.y, -0.5).mul(v.edges.z), step(0.5, past.y).mul(v.edges.w)));
      If(open.greaterThan(0.5), () => { missed.assign(1); Break(); });
      If(abs(block.x.sub(last.x)).add(abs(block.y.sub(last.y))).greaterThan(0.5), () => { last.assign(block); lies.assign(lookup.lies(block)); });
      const texel = ivec2(onTexel(lies, local)), height = textureLoad(maps.relief, texel).depth(lookup.layer).r.toVar();
      const leafy = o.holes ? step(0.5, textureLoad(maps.color, texel).depth(lookup.layer).a) : float(1);
      const solid = o.holes ? max(leafy, gapsAt(local, step(abs(past.x).add(abs(past.y)), 0.5))) : float(1);
      const chip = float(0).toVar(); If(dug.greaterThan(0.5), () => { chip.assign(crackedCell(o.cracks, local, n.dig.w).mul(DUG)); });
      const pit = o.holes ? tuft(cell).negate().mul(0.5).add(0.5).mul(leaf).mul(near).mul(POCKET) : float(0);
      const bevel = o.holes ? min(leafRim(v, local), 5).mul(near).mul(leaf).div(MICRO) : float(0);
      const bed = select(solid.greaterThan(0.5), max(height.mul(leafy).oneMinus().mul(DEPTH).mul(sink).add(pit), bevel).add(chip), float(9)).toVar();
      // Between cubes of one height the border is no side: rounding there would leave dark specks.
      If(at.mul(into).greaterThan(bed.add(6e-4)).and(axis.greaterThan(-0.5)), () => {
        side.assign(select(axis.lessThan(0.5), vec3(dir.x.negate(), 0, 0), vec3(0, dir.y.negate(), 0)));
        Break();
      });
      const leave = min(next.x, next.y).toVar();
      If(leave.mul(into).greaterThanEqual(bed), () => { at.assign(bed.div(into)); Break(); });
      // Leaves are thin: a ray that has gone this deep without meeting one is through.
      if (o.holes) If(leave.mul(into).greaterThan(DEPTH * 1.6 * TUFT + POCKET), () => { missed.assign(1); Break(); });
      at.assign(leave);
      If(next.x.lessThan(next.y), () => { cell.x.addAssign(dir.x); next.x.addAssign(pace.x); axis.assign(0); })
        .Else(() => { cell.y.addAssign(dir.y); next.y.addAssign(pace.y); axis.assign(1); });
    });

    travel.assign(at); depth.assign(clamp(at.mul(into).div(DEPTH), 0, 2));
    const block = blockOf(cell).toVar(), place = clamp(cell.sub(block.mul(MICRO)), 0, 15).toVar();
    If(dug.greaterThan(0.5), () => { cracked.assign(crackedCell(o.cracks, place, n.dig.w)); });
    const lie = lookup.lies(block).toVar(), local = ivec2(onTexel(lie, place)).toVar(), layer = lookup.layer;
    // Ease towards the mip colours as small groups of cubes merge.
    const cube = textureLoad(maps.color, local).depth(layer), calm = texture(maps.color, seen).depth(lookup.layer).level(3);
    const plain = mix(cube.rgb, calm.rgb, max(earth.mul(0.08).add(ground.mul(smoothstep(4, 19, dist).mul(0.35).add(0.04))), quiet));
    if (o.holes) {
      const shut = gapsAt(place, step(abs(block.x.sub(home.x)).add(abs(block.y.sub(home.y))), 0.5)).toVar();
      hollow.assign(shut.mul(step(cube.a, 0.45)));
      color.assign(vec4(mix(plain, chunky, lump), max(cube.a, shut)));
    } else color.assign(vec4(plain, cube.a));
    relief.assign(textureLoad(maps.relief, local).depth(layer));
    rawSteps.assign(toMesh(lie, textureLoad(maps.steps, local).depth(layer)));
    spot.assign(clamp(spot.add(slide.mul(at)), cell.add(0.001), cell.add(0.999)));
  });
  const inCube = fract(spot);
  const crest = o.holes ? tuft(spot).mul(leaf) : float(0);
  return { crest, hollow, cracked, color, relief, steps: rawSteps.sub(128 / 255).mul(255 / 127), travel, side, depth, spot, inCube, toMiddle: float(0.5).sub(inCube).div(MICRO), missed, near };
}

export interface CardHit {
  /** 1 where the ray meets nothing of the plant. */
  missed: N;
  color: N; relief: N;
  /** What was hit: 1 the front of a cube, 0 one of its flanks. */
  front: N;
  /** World normal of what was hit; the front counts as facing the viewer. */
  normal: N;
  travel: N;
}
/** Thickness of a plant, and how much lower the lowest cubes of its front lie, in blocks. */
const THICK = 0.085, CARVED = 0.04;

/**
 * Plants are drawings on cards. Up close each drawn texel is a real little bar: the ray enters the card, passes through
 * the empty places and lands on the front, the top or the flank of a cube behind it.
 */
export function walkCard(n: FrameNodes, v: TerrainVertex, maps: VoxelMaps, look: SurfaceLookup, reach: N, steps: number): CardHit {
  const { layer } = look, lies = look.lies(vec2(0)).toVar(), laid = (g: N): N => mix(g, g.yx, lies.x), texel = (c: N): N => ivec2(onTexel(lies, clamp(c, 0, 15)));
  const px = dFdx(v.worldPosition).toVar(), py = dFdy(v.worldPosition).toVar(), ux = dFdx(v.uv).toVar(), uy = dFdy(v.uv).toVar();
  const spin = ux.x.mul(uy.y).sub(uy.x.mul(ux.y)).toVar(), inside = fract(v.uv).toVar(), away = v.worldPosition.sub(n.cameraPos).toVar(), dist = away.length().toVar();
  const color = texture(maps.color, onTile(lies, inside)).depth(layer).grad(laid(ux), laid(uy)).toVar(), relief = texture(maps.relief, onTile(lies, inside)).depth(layer).grad(laid(ux), laid(uy)).toVar();
  const missed = step(color.a, 0.45).toVar(), front = float(1).toVar(), normal = vec3(0, 1, 0).toVar(), travel = float(0).toVar();
  const deep = smoothstep(reach, reach.mul(0.6), dist).mul(step(1e-9, abs(spin))).toVar();
  If(deep.greaterThan(0.02).and(v.face.greaterThan(int(5))), () => {
    // How the world moves per block of the drawing, across and up.
    const across = px.mul(uy.y).sub(py.mul(ux.y)).div(spin).toVar(), up = py.mul(ux.x).sub(px.mul(uy.x)).div(spin).toVar();
    const ray = away.div(dist).toVar(), wide = max(dot(across, across), 1e-4).toVar(), tall = max(dot(up, up), 1e-4).toVar();
    const flat = cross(across, up).normalize().toVar(), into = dot(ray, flat).toVar();
    flat.mulAssign(step(0, into).mul(-2).add(1)); into.assign(max(abs(into), 0.03));
    const slide = vec2(dot(ray, across).div(wide), dot(ray, up).div(tall)).mul(MICRO).toVar();
    const dir = step(vec2(0), slide).mul(2).sub(1).toVar(), pace = float(1).div(max(abs(slide), 1e-4)).toVar();
    const spot = inside.mul(MICRO).toVar(), cell = floor(spot).toVar();
    const next = mix(spot.sub(cell), cell.add(1).sub(spot), step(vec2(0), slide)).mul(pace).toVar();
    const at = float(0).toVar(), axis = float(-1).toVar(), found = float(0).toVar();
    Loop({ start: 0, end: steps, type: "int", condition: "<" }, () => {
      If(min(cell.x, cell.y).lessThan(-0.5).or(max(cell.x, cell.y).greaterThan(15.5)).or(at.mul(into).greaterThan(deep.mul(THICK))), () => { Break(); });
      const solid = step(0.5, textureLoad(maps.color, texel(cell)).depth(layer).a);
      const bed = textureLoad(maps.relief, texel(cell)).depth(layer).r.oneMinus().mul(CARVED).mul(deep).toVar(), leave = min(next.x, next.y).toVar();
      If(solid.greaterThan(0.5), () => {
        If(at.mul(into).greaterThan(bed.add(1e-4)), () => { found.assign(1); front.assign(0); Break(); });
        If(leave.mul(into).greaterThanEqual(bed), () => { found.assign(1); front.assign(1); at.assign(bed.div(into)); Break(); });
      });
      at.assign(leave);
      If(next.x.lessThan(next.y), () => { cell.x.addAssign(dir.x); next.x.addAssign(pace.x); axis.assign(0); })
        .Else(() => { cell.y.addAssign(dir.y); next.y.addAssign(pace.y); axis.assign(1); });
    });
    missed.assign(found.oneMinus()); travel.assign(at);
    const local = texel(cell).toVar();
    color.assign(textureLoad(maps.color, local).depth(layer)); relief.assign(textureLoad(maps.relief, local).depth(layer));
    // Fronts lean up a little, so a plant stays as bright as the ground it grows on.
    normal.assign(select(front.greaterThan(0.5), flat.mul(0.55).add(vec3(0, 0.83, 0)), select(axis.lessThan(0.5), across.mul(dir.x.negate()).normalize(), vec3(0, dir.y.negate(), 0))));
  });
  return { missed, color, relief, front, normal, travel };
}
