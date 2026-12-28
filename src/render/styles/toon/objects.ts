/**
 * Creatures, held items, drops and particles. They use the same three steps as the ground, and a hairline of brass
 * where a rounded body turns away from the camera.
 *
 * Every look shares a handful of shader graphs. Colours travel through per-object uniforms, so a new look is a new
 * material but not a new pipeline.
 */
import * as THREE from "three/webgpu";
import type { N, ObjectLook, ObjectUserData } from "../../types";
import { Fn, abs, attribute, clamp, dot, float, floor, fwidth, max, mix, normalGeometry, normalWorld, normalize, positionGeometry, positionWorld, rgb, smoothstep, step, uniform, varying, vec3, vec4, vertexColor } from "../../core/tsl";
import { lampPeak } from "../../core/hush";
import { brassPaint, onBrass } from "./enamel";
import { viewNormal } from "./light";
import type { ToonKit } from "./terrain";

interface ObjectState { object: THREE.Object3D; material: ToonObjectMaterial }

class ToonObjectMaterial extends THREE.NodeMaterial {
  readonly base = new THREE.Color(1, 1, 1);
  shine = 0; metal = 0; solidity = 1;
  /** Must exist: the shadow pass treats an undefined map as a texture. */
  map = null;
  /** See bareMaterial: two passes would rebuild pipelines in every frame. */
  override forceSinglePass = true;
}

/** Uniforms filled per object right before it is drawn. */
function perObject() {
  const each = <T>(value: T, fill: (s: ObjectState, self: { value: T }) => void): N =>
    (uniform(value) as N).onObjectUpdate((s: ObjectState, self: { value: T }) => { fill(s, self); });
  return {
    base: each(new THREE.Color(1, 1, 1), ({ material }, self) => { if (material.base) self.value.copy(material.base); }),
    shine: each(0, ({ material }, self) => { self.value = material.shine ?? 0; }),
    metal: each(0, ({ material }, self) => { self.value = material.metal ?? 0; }),
    solidity: each(1, ({ material }, self) => { self.value = material.solidity ?? 1; }),
    light: each(new THREE.Vector4(1, 0, 0, 0), ({ object }, self) => {
      const l = (object.userData as ObjectUserData).light;
      if (l) self.value.copy(l); else self.value.set(1, 0, 0, 0);
    }),
    hurt: each(0, ({ object }, self) => { self.value = (object.userData as ObjectUserData).hurt ?? 0; }),
  };
}

/** The boxes that stand for far crowns: how much of the way to its middle an upper and a lower corner is drawn in. */
const DRAWN_IN = { upper: 0.28, lower: 0.12 };
/**
 * Far crowns as cushions and not as boxes: their upper corners are drawn in, and light runs around them as around one round
 * thing. Every corner knows which one it is (`crownCorner` in core/far-tile.ts), so it takes no triangle more. The rest of
 * the far land stays as it was cut.
 */
function farCrown(): { position: N; normal: N } {
  const code = floor(attribute("tone", "vec4").w.mul(255).add(0.5)), crown = step(code, 254.5), half = floor(code.div(18)), corner = code.sub(half.mul(18)), up = floor(corner.div(9)), flat = corner.sub(up.mul(9)), row = floor(flat.div(3));
  const sx = flat.sub(row.mul(3)).sub(1), sz = row.sub(1), wide = half.add(1).mul(0.5), inward = mix(float(DRAWN_IN.lower), float(DRAWN_IN.upper), up).mul(wide).mul(crown);
  return { position: positionGeometry.sub(vec3(sx, 0, sz).mul(inward)), normal: normalize(mix(normalGeometry, vec3(sx, up.mul(1.25).sub(0.35), sz), crown)) };
}

export class ToonObjects {
  private readonly u = perObject();
  private readonly graphs = new Map<string, N>();
  constructor(private readonly kit: ToonKit) {}

  material(look: ObjectLook): THREE.Material {
    const m = new ToonObjectMaterial();
    m.name = "toon-object";
    m.base.set(look.color ?? "#ffffff");
    m.shine = look.glow ?? 0; m.metal = look.metal ?? 0; m.solidity = look.opacity ?? 1;
    const clear = m.solidity < 1;
    m.transparent = clear;
    m.depthWrite = !clear;
    m.side = look.doubleSided || clear ? THREE.DoubleSide : THREE.FrontSide;
    if (look.positionNode) m.positionNode = look.positionNode;
    if (look.key === "far-land") { const crown = farCrown(); m.positionNode = crown.position; m.normalNode = viewNormal(varying(crown.normal)); }
    m.fragmentNode = this.graph(look);
    return m;
  }

  private graph(look: ObjectLook): N {
    // Looks with their own nodes get their own graph; all others share one of two.
    if (look.colorNode || look.lightNode) return this.build(look);
    const key = look.vertexColors ? "painted" : "plain";
    let g = this.graphs.get(key);
    if (!g) this.graphs.set(key, (g = this.build(look)));
    return g;
  }

  private build(look: ObjectLook): N {
    const { light, nodes } = this.kit, u = this.u;
    return Fn(() => {
      let paint: N = u.base;
      if (look.vertexColors) paint = paint.mul(vertexColor().rgb);
      let alpha: N = u.solidity;
      if (look.colorNode) { const c = vec4(look.colorNode).toVar(); paint = c.rgb; alpha = alpha.mul(c.a); }
      const base = paint.toVar(), reach = (look.lightNode ?? u.light).toVar();
      // three has turned the normal of a two-sided thing to the eye already. Turned once more, its far side would take light from behind.
      const n = normalize(normalWorld).toVar();
      const toCam = normalize(nodes.cameraPos.sub(positionWorld)).toVar();

      const seen = light.visibility(positionWorld, n, reach.x);
      const steps = light.steps(light.energy(n, seen, reach.x, float(0)), 0.01);
      const lamp = light.lampPools(reach.yzw, float(0)), sky = light.warmTint(light.skyTint(steps, reach.x), base, reach.x).mul(light.castTint(seen, reach.x)).toVar();

      // Same rule as the hand-picked pours: shade gets richer and leans to peacock, it does not just get darker.
      const luma = dot(base, vec3(0.3, 0.59, 0.11));
      const deep = mix(vec3(luma), base, 1.25).max(0).mul(vec3(0.4, 0.47, 0.5)), lightest = base.mul(1.12).add(0.025);
      const pour = mix(mix(deep, base, clamp(steps.level, 0, 1)), lightest, clamp(steps.level.sub(1), 0, 1));
      const color = pour.mul(sky).add(mix(base, lightest, lamp.level.mul(0.5)).mul(lamp.color)).toVar();

      const glint = smoothstep(0.955, 0.965, dot(n, normalize(toCam.add(nodes.sunDir)))).mul(steps.light);
      // Skin and cloth shine in their own colour: plain light lay on a brown hand like a grey plaster.
      color.addAssign(light.tint.light.mul(glint).mul(mix(base.mul(0.3).add(0.02), vec3(0.5), u.metal)));

      // The far land is a backdrop and no body: it wears neither glint, ink nor brass.
      if (look.key !== "far-land") {
        // A flat crescent of sky along the side that turns to the sun or moon, the way light runs round a glazed bead.
        const turn = abs(dot(n, toCam)).toVar(), rate = fwidth(turn).max(1e-4).toVar(), soft = rate.mul(0.8).add(0.004);
        const facing = dot(n, light.aim), crescent = smoothstep(soft, soft.negate(), turn.sub(0.4)).mul(smoothstep(0.1, 0.16, facing)).mul(steps.mid).mul(smoothstep(0.35, 0.15, rate));
        color.assign(mix(color, lightest.mul(1.3).add(0.01).mul(light.tint.light), crescent.mul(0.42)));

        // Too far away for brass, a body still keeps an outline: ink by day, moonlight by night.
        const ink = smoothstep(1.5, 0.5, turn.div(rate)).mul(smoothstep(0.12, 0.3, rate)).mul(smoothstep(0.6, 0.95, u.solidity));
        color.assign(mix(color, mix(lightest.mul(light.tint.light).mul(1.4), deep.mul(light.tint.deep).mul(0.55), nodes.daylight), ink.mul(0.6)));

        // The hairline: a fixed number of pixels wide, gone when the body is too small on screen to carry it.
        const hair = smoothstep(2, 1, turn.div(rate)).mul(smoothstep(0.3, 0.12, rate)).mul(smoothstep(0.004, 0.012, rate)).mul(smoothstep(0.6, 0.95, u.solidity));
        color.assign(mix(color, brassPaint.mid.mul(onBrass(sky)).add(brassPaint.light.mul(lamp.color)), hair));
      }

      color.addAssign(base.mul(u.shine));
      color.assign(mix(color, rgb("#F0785A").mul(max(sky, vec3(0.3))), u.hurt.mul(0.75)));
      return vec4(light.fog(color, positionWorld, reach.x, lampPeak(reach.yzw)), alpha);
    })();
  }
}
