/**
 * Water, glowspring and glass. They are drawn over the finished picture of everything solid, which they read back for
 * refraction and depth. Water is therefore an opaque surface that shows its own bed, and never needs sorting.
 */
import * as THREE from "three/webgpu";
import { BLOCK } from "../../../content/blocks";
import type { N, RenderContext } from "../../types";
import { onTile, surfaceLookup, toMesh } from "../../core/surface-table";
import {
  Break, Discard, Fn, If, Loop, abs, cameraFar, cameraNear, cameraProjectionMatrix, cameraViewMatrix, clamp, dFdx, dFdy, dot, exp, float, floor, fract, hash3, int, max, mix, normalize, perspectiveDepthToViewZ, positionView,
  pow, reflect, screenUV, select, sin, smoothstep, step, texture, vec2, vec3, vec4,
} from "../../core/tsl";
import { MICRO, type VoxelMaps } from "./relief";
import { film, fog, lampLight, outside, skyLight, sunColor } from "./shade";
import { bedKeep, lampPeak } from "../../core/hush";
import type { Stage } from "./materials";
import { mirrored, skyGradient } from "./sky";

/** The solid picture and its depth. */
export interface Behind { color: THREE.Texture; depth: THREE.DepthTexture }

export function wetMaterials(ctx: RenderContext, maps: VoxelMaps, { shadow, field, behind: far }: Stage, behind: Behind): Record<"liquid" | "glass", THREE.NodeMaterial> {
  const v = ctx.terrain.vertex, n = ctx.nodes, webgpu = ctx.caps.backend === "webgpu";
  // WGSL wants a level when sampling inside a branch. r183 writes broken GLSL for a depth map with a level, and this map has no mips.
  const depthRead = (uv: N) => (webgpu ? texture(behind.depth, uv).level(0) : texture(behind.depth, uv)).r;
  const depthAt = (uv: N) => perspectiveDepthToViewZ(depthRead(uv), cameraNear, cameraFar).negate();
  const picture = (map: THREE.DataArrayTexture, uv: N, layer: N) => texture(map, fract(uv)).depth(layer).grad(dFdx(v.uv), dFdy(v.uv));

  const liquid = new THREE.NodeMaterial();
  liquid.name = "voxel-liquid";
  liquid.side = THREE.DoubleSide;
  liquid.positionNode = v.position;
  liquid.fragmentNode = Fn(() => {
    const away = v.worldPosition.sub(n.cameraPos).toVar(), dist = away.length().toVar(), ray = away.div(dist).toVar(), own = positionView.z.negate().toVar();
    const bedHere = depthAt(screenUV).toVar();
    Discard(bedHere.lessThan(own.sub(0.004)));
    const { layer, glow } = surfaceLookup(v), hot = step(0.05, glow).toVar();
    // Lava glows like a spring, but nobody sees into it and nothing is mirrored on it.
    const wet = select(v.block.equal(int(BLOCK.lava)), float(0), float(1)).toVar();
    const flat = step(0.5, v.normal.y).toVar();

    // The surface is made of little tiles, each with one slope. Far away they melt into one calm sheet.
    const fine = smoothstep(46, 14, dist), grid = float(8), spot = mix(v.worldPosition.xz, floor(v.worldPosition.xz.mul(grid)).add(0.5).div(grid), fine).toVar();
    const t = n.time.mul(mix(float(1), float(0.45), hot));
    // The swell bends: straight parallel waves would lie over a lake like corduroy.
    const warp = texture(field, spot.div(61)).level(0).xy.sub(0.5).mul(vec2(11, 14)).toVar();
    // A few long waves, and each lies down where it gets too narrow to be seen as one: from afar short waves are only stripes.
    const wave = (kx: number, kz: number, speed: number, height: number) => {
      const long = (Math.PI * 2) / Math.hypot(kx, kz), a = spot.x.add(warp.x).mul(kx).add(spot.y.add(warp.y).mul(kz)).add(t.mul(speed)), high = smoothstep(long * 13, long * 4, dist).mul(height);
      return vec3(vec2(kx, kz).mul(sin(a.add(1.57)).mul(high)), sin(a).mul(high));
    };
    const swell = wave(0.31, 0.2, 0.7, 0.07).add(wave(-0.42, 0.61, 1, 0.055)).add(wave(1.15, -0.72, 1.6, 0.024)).add(wave(1.5, 2.1, -2.1, 0.008)).toVar(), slope = swell.xy;
    const seen = step(0, dot(ray, v.normal)).mul(-2).add(1);                      // -1 when looked at from below
    const normal = select(flat.greaterThan(0.5), normalize(vec3(slope.x.negate(), 1, slope.y.negate())), v.normal).mul(seen).toVar();

    // Bend the view of the bed, but never pull in something that stands in front of the water.
    const bend = normal.xz.mul(0.07).div(max(own.mul(0.14), 1)).mul(flat).toVar(), bentUv = clamp(screenUV.add(bend), 0.001, 0.999);
    const bentDepth = depthAt(bentUv), fits = step(own, bentDepth);
    const uv = mix(screenUV, bentUv, fits), bed = mix(bedHere, bentDepth, fits), thick = max(bed.sub(own), 0).mul(dist.div(max(own, 0.01))).toVar();
    // Sunlight drawn together by the waves runs over the bed as a net of bright threads.
    const floorAt = v.worldPosition.add(ray.mul(thick)), net = (span: number, dx: number, dz: number) => texture(field, floor(floorAt.xz.mul(MICRO)).div(MICRO).div(span).add(vec2(n.time.mul(dx), n.time.mul(dz)))).level(0).g;
    const thread = smoothstep(0.05, 0, abs(net(17, 0.006, 0.004).sub(net(23, -0.005, 0.006)))).mul(smoothstep(24, 8, dist)).mul(smoothstep(0.15, 0.7, thick)).mul(smoothstep(7, 2, thick)).mul(flat).mul(hot.oneMinus());
    const below = texture(behind.color, uv).level(0).rgb.mul(thread.mul(outside(n)).mul(v.sky).mul(0.55).add(1)).toVar();

    const flow = select(flat.greaterThan(0.5), vec2(floor(t.mul(1.5)).div(MICRO), 0), vec2(0, floor(t.mul(14)).div(MICRO)));
    // Open water has one tone and no painted flecks: they would lie on it like dust. Falling water keeps its strands, and a
    // spring its net of light, which grows calm further out.
    const broad = texture(maps.color, vec2(0.5)).depth(layer).level(8).rgb;
    const tint = mix(picture(maps.color, v.uv.add(flow), layer).rgb, broad, max(flat.mul(hot.oneMinus()), smoothstep(3, 13, dist).mul(0.75))).toVar(), shine = picture(maps.relief, v.uv.add(flow), layer).b;
    const open = v.sky.mul(v.sky), sun = shadow.lit(v.worldPosition, v.normal, smoothstep(0.8, 1, v.sky), webgpu).toVar(), sunlight = sunColor(n).mul(sun);
    const lamp = lampLight(n, v.blockLight);
    const body = skyLight(n, float(1)).mul(open).add(sunlight.mul(max(n.sunDir.y, 0)).mul(0.55)).add(lamp).toVar();

    // Light is lost in the water by colour: red first. What is lost comes back as the water's own tint.
    // How much of the bed shows is the same in all styles; a spring outshines it.
    const kept = bedKeep(thick.mul(abs(ray.y)), thick).toVar(), clear = mix(vec3(kept.pow(2.4), kept, kept.pow(0.92)), exp(thick.mul(vec3(-1.2, -1.5, -1.9))), hot).mul(wet).toVar();
    // A spring glows in three tones, in steps of a quarter block like all ground here: mint along the shore, turquoise, and
    // a deep teal heart, so one sees how it falls away.
    const heart = vec3(1).toVar(), lies = v.worldPosition.xz.toVar(), under = thick.mul(abs(ray.y)).toVar();
    If(hot.mul(flat).mul(wet).greaterThan(0.5), () => {
      const sunk = under.add(texture(field, floor(lies.mul(4)).add(0.5).div(4 * 27)).level(0).g.sub(0.5).mul(3.4)).toVar();
      heart.assign(mix(mix(vec3(1.5, 1.12, 1.06), vec3(0.5, 0.74, 0.82), smoothstep(0.9, 1.05, sunk)), vec3(0.08, 0.27, 0.42), smoothstep(1.9, 2.1, sunk)));
    });
    const deep = tint.mul(body).mul(0.5).mul(heart.mul(0.8).add(0.2)).add(tint.mul(hot).mul(shine.mul(1.6).add(0.7)).mul(heart));
    const water = below.mul(clear).add(deep.mul(clear.oneMinus())).toVar();
    water.assign(mix(water, tint.mul(body).mul(0.9), flat.oneMinus().mul(0.45)));       // falling water is whiter

    // Foam: tiles along the shore and around things that stand in the water.
    const shore = v.seams.add(v.edges.mul(0.6)), at = fract(v.uv), reachIn = sin(t.mul(1.1).add(spot.x.add(spot.y).mul(1.7))).mul(0.045).add(0.13);
    const rim = max(max(step(at.x, reachIn).mul(shore.x), step(at.x.oneMinus(), reachIn).mul(shore.y)), max(step(at.y, reachIn).mul(shore.z), step(at.y.oneMinus(), reachIn).mul(shore.w)));
    const lace = step(0.36, hash3(vec3(floor(v.worldPosition.xz.mul(MICRO)), floor(t.mul(1.2)))));
    const foam = max(rim, smoothstep(0.16, 0.05, thick).mul(0.8)).mul(lace).mul(flat).mul(smoothstep(40, 20, dist)).mul(clamp(shore.x.add(shore.y).add(shore.z).add(shore.w).add(1), 0, 1)).mul(hot.oneMinus());
    water.assign(mix(water, vec3(0.86, 0.93, 0.9).mul(body), clamp(foam, 0, 1).mul(0.62)));

    // Mirror of the sky and glints of the sun, one per tile.
    const face = max(dot(ray.negate(), normal), 0), fresnel = float(0.025).add(pow(face.oneMinus(), float(5)).mul(0.975)).mul(mix(float(0.5), float(1), flat)).mul(wet);
    const back = reflect(ray, normal), sky = mirrored(n, far, vec3(back.x, abs(back.y), back.z)).mul(open.mul(0.9).add(0.1));
    water.assign(mix(water, sky, fresnel.mul(hot.mul(0.6).oneMinus()).mul(step(0, seen))));
    // What stands behind the water stands in it as well: the ray that leaves the wave is followed over the picture in long
    // strides until it goes behind something. The slopes of the waves tear the image into steps, so a camp on the far
    // shore lays a broken path of light toward the player, a longer one by night, when lamps are all there is to see.
    // Under a roof there is no sky to give way: a spring takes the walls and crystals behind it as they are.
    const lean = mix(fresnel, pow(face.oneMinus(), float(2.5)).mul(0.62).add(0.05), hot).mul(flat).mul(step(0, seen)).mul(wet).toVar();
    If(lean.greaterThan(0.06), () => {
      const from = cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(v.worldPosition, 1))).toVar(), go = cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(back.x, max(back.y, 0.004).mul(mix(float(0.42), float(1), max(n.daylight, hot))), back.z, 0))).toVar();
      const stride = dist.mul(0.06).add(0.8).toVar(), way = stride.toVar(), found = vec4(0).toVar();
      Loop({ start: 0, end: ctx.caps.mobile ? 5 : 6, type: "int", condition: "<" }, () => {
        const at = from.add(go.mul(way)).toVar(), xy = at.xy.div(max(at.w, 0.001)).toVar();
        If(at.w.lessThan(0.05).or(max(abs(xy.x), abs(xy.y)).greaterThan(1)), () => { Break(); });
        const uvOf = vec2(xy.x.mul(0.5).add(0.5), float(0.5).sub(xy.y.mul(0.5))).toVar(), gap = at.w.sub(depthAt(uvOf)).toVar();
        If(gap.greaterThan(0).and(gap.lessThan(stride.mul(1.6).add(0.6))), () => {
          // The strides are long; one look back halfway finds the edge of the thing.
          const half = from.add(go.mul(way.sub(stride.mul(0.5)))).toVar(), xyHalf = half.xy.div(max(half.w, 0.001)).toVar(), uvHalf = vec2(xyHalf.x.mul(0.5).add(0.5), float(0.5).sub(xyHalf.y.mul(0.5))).toVar();
          uvOf.assign(mix(uvOf, uvHalf, step(depthAt(uvHalf), half.w)));
          found.assign(vec4(texture(behind.color, uvOf).level(0).rgb, smoothstep(1, 0.82, abs(xy.x)).mul(smoothstep(1, 0.86, abs(xy.y)))));
          Break();
        });
        stride.mulAssign(ctx.caps.mobile ? 2 : 1.75); way.addAssign(stride);
      });
      const plain = water.sub(sky.mul(lean)).max(0).add(found.rgb.mul(lean.mul(0.9).add(0.04))), spring = mix(water, found.rgb.mul(0.9), lean);
      water.assign(mix(water, mix(plain, spring, hot), found.a));
    });
    // Crests: the tops of the waves are a step lighter and their backs a step darker, in broad bands that wander. Here and
    // there a long crest breaks into a bright thread of tiles; it is one line, never dust.
    const lift = floor(swell.z.mul(26).add(0.5)).toVar(), calm = flat.mul(smoothstep(60, 18, dist)).mul(hot.oneMinus()).mul(step(0, seen));
    water.mulAssign(lift.clamp(-2, 2).mul(0.055).mul(calm).add(1));
    const crest = texture(field, spot.div(vec2(37, 53)).add(vec2(t.mul(0.004), t.mul(-0.006)))).level(0).g, gust = texture(field, spot.div(29).sub(vec2(t.mul(0.005), 0))).level(0).r;
    const cap = step(abs(crest.sub(0.5)), 0.006).mul(step(0.53, gust)).mul(step(0.5, lift)).mul(smoothstep(34, 12, dist));
    water.addAssign(vec3(0.3, 0.36, 0.34).mul(body).mul(cap).mul(calm).mul(0.55));
    // A high sun glints on the waves as it is. A low one takes the gold of its hour and lies on single facets of a quarter
    // block, fewer toward the rim of its path, or it would be a white puddle.
    const glare = pow(max(dot(back, n.sunDir), 0), float(240)).toVar(), low = smoothstep(0.55, 0.3, n.sunDir.y), facet = step(hash3(vec3(floor(v.worldPosition.xz.mul(4)), floor(t.mul(1.6)))), glare.mul(0.62));
    water.addAssign(sunlight.mul(mix(vec3(2.4).mul(glare), vec3(0.62, 0.36, 0.22).mul(facet), low)).mul(flat).mul(step(0, seen)));
    return vec4(film(fog(n, far, water, v.worldPosition, v.sky, lampPeak(v.blockLight))), 1);
  })();

  const glass = new THREE.NodeMaterial();
  glass.name = "voxel-glass";
  glass.transparent = true;
  glass.forceSinglePass = true;          // three would otherwise draw every region twice, back sides first
  glass.depthWrite = false;
  glass.positionNode = v.position;
  glass.fragmentNode = Fn(() => {
    const away = v.worldPosition.sub(n.cameraPos).toVar(), ray = away.normalize();
    Discard(depthAt(screenUV).lessThan(positionView.z.negate().sub(0.004)));
    const { layer, lies } = surfaceLookup(v), lie = lies(floor(v.uv)).toVar(), at = onTile(lie, fract(v.uv)).toVar();
    const tint = picture(maps.color, at, layer).toVar(), relief = picture(maps.relief, at, layer), steps = toMesh(lie, picture(maps.steps, at, layer)).sub(128 / 255).mul(2);
    const normal = v.normal.add(v.tangent.mul(steps.x.sub(steps.y)).add(v.bitangent.mul(steps.z.sub(steps.w))).mul(0.25)).normalize().toVar();
    const open = v.sky.mul(v.sky), sun = shadow.lit(v.worldPosition, v.normal, smoothstep(0.8, 1, v.sky), webgpu);
    const body = skyLight(n, normal.y).mul(open).add(sunColor(n).mul(sun).mul(max(dot(normal, n.sunDir), 0).mul(0.8).add(0.2))).add(lampLight(n, v.blockLight));
    const back = reflect(ray, normal), fresnel = float(0.05).add(pow(clamp(dot(ray, normal).add(1), 0, 1), float(4)).mul(0.6)).mul(relief.g.oneMinus());
    const glint = sunColor(n).mul(sun).mul(pow(max(dot(back, n.sunDir), 0), float(180))).mul(1.6);
    const color = tint.rgb.mul(body).add(skyGradient(n, back).mul(open).mul(fresnel)).add(glint);
    return vec4(film(fog(n, far, color, v.worldPosition, v.sky, lampPeak(v.blockLight))), clamp(max(tint.a, fresnel).add(glint.g), 0, 1));
  })();
  return { liquid, glass };
}
