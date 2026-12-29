/**
 * Asks the active style for a material, so actors get the same sun, sky and fog as the ground they stand on.
 * What a style's factory cannot take directly is folded into the nodes it does take, so nothing here depends on a style's insides.
 */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import type { N, ObjectLook } from "../../render/types";
import { cell } from "../../render/styles/real/cell";
import type { CarriedLamps } from "../../render/styles/real/carried-lamps";
import type { HandShadow } from "../../render/styles/real/hand-shadow";
import { SIEVE, type ActorNodes } from "./nodes";

const { cameraViewMatrix, Discard, Fn, fract, normalLocal, screenCoordinate, vec2, vec3, vec4 } = TSL as unknown as Record<string, N>;

/** An ObjectLook that also carries finer nodes. Factories that know them can use them; others ignore them. */
export interface ActorLook extends ObjectLook { actor: ActorNodes }
/** What actors need of a StyleRenderer: its materials, and in the Real look on a desktop the map of the shadows that one's own hands throw on themselves. */
export interface MaterialFactory { objectMaterial(look: ObjectLook): THREE.Material; readonly hands?: HandShadow | null; readonly carriedLamps?: CarriedLamps }

/**
 * `cutByClear`: the maker of these nodes vouches that they have no holes but those of `clear`. A solid body of the Real look is then built for the shadow
 * maps without its paint. Whoever discards within `color` must leave it out, as animals and dangers do, or their shadows would have no holes.
 */
export function actorMaterial(factory: MaterialFactory, n: ActorNodes, key = `actors-${n.look}-${n.pass}`, cutByClear = false): THREE.Material {
  const row = (i: number): N => vec3(cameraViewMatrix.element(0).element(i), cameraViewMatrix.element(1).element(i), cameraViewMatrix.element(2).element(i));
  // Meshes sit at the origin, so local space is world space. Setting `normalLocal` here hands posed normals with
  // relief to factories that read it per pixel.
  const soft = n.look === "toon" || n.look === "real";
  // Grain by grain, on the pixels of the style's own picture: no half-clear bodies, and nothing pops.
  const cut = (): void => { Discard(n.clear.lessThan(fract(fract(screenCoordinate.xy.floor().dot(vec2(0.06711056, 0.00583715))).mul(52.9829189)).mul(SIEVE.span).add(SIEVE.from))); };
  const color = Fn(() => {
    cut();
    const v = n.normal.toVar();
    normalLocal.assign(v.x.mul(row(0)).add(v.y.mul(row(1))).add(v.z.mul(row(2))).normalize());
    const lit = n.color.mul(n.shine.mul(0.8).add(1)) as N;
    // The blocky looks tear cloth instead of fading it, so their factories take a plain colour.
    return soft ? vec4(lit, n.opacity) : lit;
  })() as N;
  const veil = n.pass === "veil";
  const look: ActorLook = { key, colorNode: color, viewNormalNode: n.normal, positionNode: n.position, wasNode: n.was, lightNode: n.light, rough: 0.78, metal: 0, opacity: veil ? 0.995 : 1, doubleSided: false, actor: n };
  const m = factory.objectMaterial(look), open = m as unknown as Record<string, N>;
  open.normalNode ??= n.normal;
  if (n.look === "real") {
    if (n.through) m.userData.through = n.through;
    open.emissiveNode = open.emissiveNode ? open.emissiveNode.add(n.shed) : n.shed;
    // The factory fills the light cell with one roughness for all. Leather, wool, brass and glass each need their own,
    // so what is known per pixel goes in after it.
    const paint = open.colorNode, { own, spark } = n, hands = own && factory.hands; if (hands) m.userData.handShadow = true;
    // The light asks this of a material while it builds itself. It lays the shadows of the land and of clouds on what `spark` says, but not those of the hands.
    if (spark) m.userData.sparkle = true;
    if (paint) open.colorNode = Fn((_: unknown, builder: N) => {
      // three asks this same node for the alpha of a caster. A shadow map keeps depth alone, so all it needs from here are the holes.
      if (cutByClear && n.pass === "solid" && builder.material?.isShadowPassMaterial) { cut(); return vec4(0, 0, 0, n.opacity); }
      const c = vec4(paint).toVar(); cell.rough.assign(n.rough); cell.metal.assign(n.metal); cell.open.assign(n.open); if (n.face) { const v = n.face.toVar(); cell.face.assign(v.x.mul(row(0)).add(v.y.mul(row(1))).add(v.z.mul(row(2))).normalize()); } if (n.thin) cell.thin.assign(n.thin);
      const before = spark && hands ? cell.relief.toVar() : null; if (hands) hands.lay(own);
      if (spark) cell.spark.assign(before ? spark.mul(cell.relief.div(before.max(1e-4))) : spark);
      return c;
    })();
  }
  if (m instanceof THREE.MeshStandardNodeMaterial) { m.roughnessNode ??= n.rough; m.metalnessNode ??= n.metal; }
  // Veils are thin shells drawn once; writing depth keeps their back folds from showing through the front.
  if (veil) { m.side = THREE.FrontSide; m.depthWrite = true; m.transparent = true; }
  return m;
}
