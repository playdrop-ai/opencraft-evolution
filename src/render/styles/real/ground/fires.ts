/**
 * Fire over torches, campfires and braziers: tongues of burning gas on cards that turn to the eye. The blocks themselves
 * only hold wood, cloth and embers; their light comes from the lamps of the style.
 */
import * as THREE from "three/webgpu";
import { BLOCK } from "../../../../content/blocks";
import type { Lamp } from "../../../core/camps";
import type { FrameNodes } from "../../../types";
import { Fn, abs, attribute, cameraPosition, float, fract, length, mix, normalize, positionGeometry, pow, select, sin, smoothstep, texture, varying, vec2, vec3, vec4, type N } from "../tsl";

/** For each kind of fire its tongues: metres to the side of the middle, below the middle of the glow, wide, high. */
const TONGUES = new Map<number, readonly (readonly [number, number, number, number])[]>([
  [BLOCK.torch, [[0, 0.028, 0.31, 0.55], [-0.043, 0.017, 0.165, 0.34], [0.054, 0.013, 0.15, 0.29]]],
  [BLOCK.brazier, [[0, 0.12, 0.36, 0.6], [0.14, 0.1, 0.24, 0.42], [-0.15, 0.1, 0.24, 0.45]]],
  [BLOCK.campfire, [[0, 0.32, 0.42, 0.95], [0.19, 0.3, 0.28, 0.62], [-0.2, 0.3, 0.3, 0.7], [0.05, 0.28, 0.26, 0.5]]],
]);
const MOST = 192, REACH = 70, EMBERS = 7;

export class Fires {
  readonly mesh: THREE.Mesh;
  private readonly body = new THREE.InstancedBufferGeometry();
  private readonly foot = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  private readonly size = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  private seen = -1; private x = 1e9; private z = 1e9;

  constructor(noise: THREE.Texture, nodes: FrameNodes) {
    const at: number[] = [], index: number[] = [], rows = 2;
    for (let v = 0; v <= rows; v++) { at.push(-1, v / rows, 0, 1, v / rows, 0); if (v < rows) { const p = v * 2; index.push(p, p + 1, p + 3, p, p + 3, p + 2); } }
    this.body.setAttribute("position", new THREE.Float32BufferAttribute(at, 3)); this.body.setIndex(index); this.body.setAttribute("foot", this.foot); this.body.setAttribute("size", this.size); this.body.instanceCount = 0;
    const m = new THREE.NodeMaterial(); m.name = "real-fire"; m.lights = false; m.transparent = true; m.depthWrite = false; m.fog = false; m.toneMapped = false; m.blending = THREE.CustomBlending;
    // Thin gas adds light without painting a dark border over the hotter plumes behind it.
    m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.side = THREE.DoubleSide; m.forceSinglePass = true;
    const foot = attribute("foot", "vec4"), size = attribute("size", "vec4"), on = varying(positionGeometry.xy, "v_fireAt"), own = varying(foot.w, "v_fireOwn"), t = nodes.time;
    // Sparks share the draw and material with the fire. Their phase, size and flight are independent of frame rate.
    const spark = size.w.greaterThan(0), life = fract(t.mul(foot.w.mul(0.62).add(0.83)).add(foot.w.mul(13)));
    const mote = varying(float(spark), "v_cinder"), age = varying(life, "v_emberAge");
    m.positionNode = Fn(() => {
      const to = cameraPosition.sub(foot.xyz).toVar(), flat = normalize(vec3(to.x, 0, to.z).add(vec3(1e-4, 0, 0))).toVar();
      const side = vec3(flat.z, 0, flat.x.negate()).toVar(), v = positionGeometry.y;
      const over = smoothstep(0.48, 1, normalize(to).y), wind = sin(t.mul(2.6).add(foot.w.mul(21))).mul(0.12);
      const across = positionGeometry.x.mul(size.x).add(size.z);
      const height = v.mul(size.y).mul(sin(t.mul(9.8).add(foot.w.mul(53))).mul(0.063).add(1));
      const fire = foot.xyz.add(side.mul(across.add(wind.mul(height).mul(v)))).add(vec3(0, height, 0))
        .add(flat.mul(size.x.mul(0.69).sub(height.mul(over).mul(0.49))));
      const path = sin(life.mul(5).add(foot.w.mul(62))).mul(0.08).add(size.z.mul(life));
      const ash = foot.xyz.add(side.mul(across.add(path))).add(vec3(0, life.mul(size.w).add(v.mul(size.y)), 0))
        .add(flat.mul(foot.w.sub(0.5).mul(0.25)));
      return select(spark, ash, fire);
    })();
    m.fragmentNode = Fn(() => {
      const x = on.x, y = on.y.toVar(), off = own.mul(17.31).toVar();
      const noiseAt = (p: N): N => texture(noise, p).level(0);
      // Two plumes travelling at different speeds roll the edge into curls. The narrow incandescent
      // ridge is nested inside a red veil of cooler gas. Holes open between the tips as the fuel thins.
      const p = vec2(x.mul(0.138).add(off), y.mul(0.29).sub(t.mul(0.47))).toVar();
      const roll = noiseAt(p).toVar(), q = p.add(roll.ra.sub(0.5).mul(0.14)).toVar();
      const folds = noiseAt(q.mul(vec2(2.1, 1.65)).add(vec2(off, t.mul(0.23)))).toVar();
      const shear = roll.r.sub(0.5).mul(1.35).add(folds.a.sub(0.5).mul(0.54)).mul(y.mul(0.9).add(0.15));
      const side = x.add(shear).toVar(), top = y.add(roll.a.sub(0.5).mul(0.32)).toVar();
      const width = pow(top.oneMinus().max(0), 0.71).mul(0.68).mul(smoothstep(-0.04, 0.2, y).mul(0.52).add(0.48));
      const curl = folds.g.sub(0.51).mul(0.65).add(roll.b.sub(0.5).mul(0.27)).mul(smoothstep(0.04, 0.58, y).add(0.16));
      const fuel = width.sub(abs(side)).add(curl).sub(smoothstep(0.56, 1, top).mul(0.24)).toVar();
      const edge = smoothstep(-0.088, 0.049, fuel), veil = smoothstep(0, 0.12, y).mul(smoothstep(1, 0.82, y)).mul(smoothstep(1, 0.88, abs(x)));
      const heat = smoothstep(-0.02, 0.47, fuel).mul(smoothstep(0.9, 0.28, top)).toVar();
      const ember = mix(vec3(1.55, 0.047, 0.002), vec3(4.14, 0.64, 0.027), smoothstep(-0.08, 0.2, fuel));
      const glow = mix(ember, vec3(7.8, 4.4, 0.73), heat.mul(heat)).mul(roll.g.mul(0.33).add(0.85));
      const cover = edge.mul(veil).toVar(), gas = vec4(glow.mul(cover.mul(0.79)), cover.mul(0.29));
      const radius = length(vec2(x, y.mul(2).sub(1)));
      const fading = smoothstep(0, 0.17, age).mul(smoothstep(1, 0.62, age));
      const hot = vec4(mix(vec3(14, 5.1, 0.35), vec3(5, 0.27, 0.008), age).mul(smoothstep(1, 0.17, radius).mul(fading)), 0);
      return select(mote.greaterThan(0.5), hot, gas);
    })();
    this.mesh = new THREE.Mesh(this.body, m); this.mesh.name = "real-fire"; this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 5;
  }

  /** `version` goes up whenever the list changed. */
  update(lamps: readonly Lamp[], version: number, eye: { x: number; z: number }): void {
    if (version === this.seen && Math.hypot(eye.x - this.x, eye.z - this.z) < 6) return;
    this.seen = version; this.x = eye.x; this.z = eye.z;
    const near = lamps.filter((l) => TONGUES.has(l.id)).map((l) => ({ l, d: Math.hypot(l.x - eye.x, l.z - eye.z) })).filter((f) => f.d < REACH).sort((a, b) => a.d - b.d);
    let n = 0;
    for (const { l, d } of near) {
      const all = TONGUES.get(l.id)!;
      if (n === MOST) break;
      // Far off the largest tongue alone is the fire.
      for (const [i, [side, below, wide, high]] of all.entries()) {
        if (n >= MOST || (d > 30 && i > 0)) break;
        const own = Math.abs(Math.sin(l.x * 12.9898 + l.y * 4.1414 + l.z * 78.233 + i * 37.719) * 43758.5453) % 1;
        this.foot.setXYZW(n, l.x, l.y - below, l.z, own); this.size.setXYZW(n, wide * 0.5 * (0.9 + own * 0.2), high * (0.85 + own * 0.3), side, 0); n++;
      }
    }
    // Reserve the full budget for visible flames first. Sparks can drop out around a crowded hearth.
    for (const { l, d } of near) {
      if (d > 15 || n === MOST) break;
      const torch = l.id === BLOCK.torch, base = torch ? 0.09 : 0.04;
      for (let i = 0; i < EMBERS && n < MOST; i++, n++) {
        const own = Math.abs(Math.sin(l.x * 41.1 + l.y * 4.7 + l.z * 32.2 + i * 12.7) * 13157.19) % 1;
        this.foot.setXYZW(n, l.x, l.y + base, l.z, own);
        this.size.setXYZW(n, torch ? 0.0095 : 0.012, 0.016 + own * 0.013, (own - 0.5) * (torch ? 0.19 : 0.42), (0.62 + 0.38 * own) * (torch ? 0.59 : 1.1));
      }
    }
    this.foot.needsUpdate = this.size.needsUpdate = true; this.body.instanceCount = n; this.mesh.visible = n > 0;
  }
  dispose(): void { this.body.dispose(); (this.mesh.material as THREE.Material).dispose(); this.mesh.removeFromParent(); }
}
