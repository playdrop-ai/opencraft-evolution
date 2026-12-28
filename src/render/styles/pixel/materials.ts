/** Materials of the Pixel look: the land in its four kinds, and everything that moves. */
import * as THREE from "three/webgpu";
import { CRACK_STEPS } from "../../../art/tiles/cracks";
import type { BucketName, N, ObjectLook, RenderContext } from "../../types";
import { ownerCell } from "../../core/decode";
import { bedKeep } from "../../core/hush";
import { objectHurt, objectLight } from "../../core/object-light";
import { waterBelow, type WaterMap } from "../../core/water-map";
import { Discard, Fn, abs, clamp, float, floor, frontFacing, max, min, mix, modelNormalMatrix, normalLocal, positionWorld, rgb, select, smoothstep, step, varying, vec3, vec4, vertexColor } from "../../core/tsl";
import { brightness, faceShade, litLand, meadow, throughAir, toLinear } from "./light";
import { skyTone } from "./sky";
import { landTexel, overlayTexel, type LandTexel, type TileSet } from "./tiles";

/** The least that water covers of its bed, and what a flowing side covers. */
const THIN = 0.5, FALL = 0.78;

export function terrainMaterials(ctx: RenderContext, set: TileSet, water: WaterMap): Record<BucketName, THREE.NodeMaterial> {
  const v = ctx.terrain.vertex, n = ctx.nodes, crack = set.pack.places.get("crack_0")!.layer;
  /** Living green drifts with the land, and the block under the pick cracks in ten steps. */
  const paint = (t: LandTexel): N => {
    const color = t.color.mul(mix(vec3(1), meadow(v.worldPosition), t.green)).toVar();
    const here = step(max(max(abs(ownerCell(v).sub(n.dig.xyz).x), abs(ownerCell(v).sub(n.dig.xyz).y)), abs(ownerCell(v).sub(n.dig.xyz).z)), 0.5).mul(step(0.001, n.dig.w)).toVar();
    const line = overlayTexel(set, float(crack).add(floor(min(n.dig.w, 0.999).mul(CRACK_STEPS))).toVar(), t.spot).toVar();
    return mix(color, color.mul(line.rgb), line.a.mul(here));
  };

  const opaque = new THREE.NodeMaterial();
  opaque.name = "pixel-opaque";
  opaque.positionNode = v.position;
  opaque.fragmentNode = Fn(() => {
    const t = landTexel(set, n, v), color = litLand(n, v, paint(t), t.glow);
    return vec4(throughAir(n, color, v.worldPosition, v.sky, v.blockLight), 1);
  })();

  const cutout = new THREE.NodeMaterial();
  cutout.name = "pixel-cutout";
  // One sees through a hole to the inside of the far side of a crown.
  cutout.side = THREE.DoubleSide; cutout.forceSinglePass = true;
  cutout.alphaToCoverage = true;
  cutout.positionNode = v.position;
  cutout.fragmentNode = Fn(() => {
    const t = landTexel(set, n, v), alpha = t.alpha.toVar();
    // The edge of a hole is one pixel wide, like the edge of every texel.
    const cover = clamp(alpha.sub(0.5).div(max(alpha.fwidth(), 0.08)).add(0.5), 0, 1).toVar();
    Discard(cover.lessThan(0.04));
    const inside = select(frontFacing.or(v.face.greaterThan(5)), float(1), float(0.8));
    const color = litLand(n, v, paint(t), t.glow).mul(inside);
    return vec4(throughAir(n, color, v.worldPosition, v.sky, v.blockLight), cover);
  })();

  const glass = new THREE.NodeMaterial();
  glass.name = "pixel-glass";
  glass.transparent = true; glass.forceSinglePass = true; glass.side = THREE.DoubleSide;
  glass.positionNode = v.position;
  glass.fragmentNode = Fn(() => {
    const t = landTexel(set, n, v), alpha = t.alpha.toVar();
    Discard(alpha.lessThan(0.02));
    return vec4(throughAir(n, litLand(n, v, paint(t), t.glow), v.worldPosition, v.sky, v.blockLight), alpha);
  })();

  const liquid = new THREE.NodeMaterial();
  liquid.name = "pixel-liquid";
  liquid.transparent = true; liquid.forceSinglePass = true; liquid.side = THREE.DoubleSide;
  liquid.positionNode = v.position;
  liquid.fragmentNode = Fn(() => {
    const t = landTexel(set, n, v, true), hot = smoothstep(0.05, 0.4, t.glow).toVar(), flat = step(0.5, v.normal.y).toVar();
    const color = litLand(n, v, t.color, t.glow).toVar();
    const way = v.worldPosition.sub(n.cameraPos).toVar(), far = way.length().toVar(), low = abs(way.y).div(max(far, 0.001)).toVar();
    const { depth } = waterBelow(water, v, v.worldPosition.xz), shows = bedKeep(depth, far.div(abs(way.y).max(0.05)).mul(depth)).toVar();
    // Deep water is a darker blue, and at a flat angle the sky lies on it.
    const deep = color.mul(mix(vec3(0.5, 0.62, 0.78), vec3(1.06, 1.08, 1.02), shows)).toVar();
    const mirror = smoothstep(0.34, 0.02, low).mul(0.5).mul(v.sky).mul(flat);
    const wet = mix(deep, skyTone(n, vec3(way.x, abs(way.y), way.z).div(max(far, 0.001))), mirror);
    const body = mix(wet, color, hot).toVar();
    const above = mix(float(FALL), clamp(shows.oneMinus(), THIN, 0.94), flat);
    const cover = mix(mix(max(above, mirror.mul(1.2)), float(0.55), n.underwater), float(1), hot);
    return vec4(throughAir(n, body, v.worldPosition, v.sky, v.blockLight), cover);
  })();

  return { opaque, cutout, glass, liquid };
}

/** Bodies, things in the hand, drops and particles: their own colour under the light of the land, each side in its fixed shade. */
export function objectMaterial(ctx: RenderContext, look: ObjectLook): THREE.Material {
  const n = ctx.nodes, m = new THREE.NodeMaterial(), color = new THREE.Color(look.color ?? "#ffffff");
  m.name = `pixel-object${look.key ? `-${look.key}` : ""}`;
  m.side = look.doubleSided ? THREE.DoubleSide : THREE.FrontSide;
  if ((look.opacity ?? 1) < 1) { m.transparent = m.forceSinglePass = true; m.depthWrite = false; }
  if (look.positionNode) m.positionNode = look.positionNode;
  const own: N = look.colorNode ?? vec3(color.r, color.g, color.b), base = look.vertexColors ? own.mul(vertexColor().rgb) : own;
  const lightNode = look.lightNode ?? objectLight(), hurt = objectHurt(), normal = varying(modelNormalMatrix.mul(normalLocal), "v_pixelNormal");
  m.fragmentNode = Fn(() => {
    const at = lightNode.toVar(), dir = normal.normalize().toVar(), ink = base.toVar();
    const shade = faceShade(dir.mul(select(frontFacing, float(1), float(look.doubleSided ? -1 : 1))));
    const lit = ink.rgb.mul(toLinear(brightness(n, at.x, at.yzw).mul(shade))).toVar();
    lit.assign(mix(lit, ink.rgb, clamp(float(look.glow ?? 0), 0, 1)));
    lit.assign(mix(lit, rgb("#e2463c").mul(max(lit.x, 0.25).add(0.2)), hurt.mul(0.55)));
    return vec4(throughAir(n, lit, positionWorld, at.x, at.yzw), look.opacity ?? 1);
  })();
  return m;
}
