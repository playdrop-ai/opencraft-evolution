/** Fire on somebody who burns: a few cards of flame around the body, one draw for everybody. Drawn in the Pixel look, worked out in the others. */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import type { StyleId } from "../../contract";
import type { FrameNodes, N } from "../../render/types";
import { tileOf } from "../../art/tiles";
import { SIDE } from "../../art/tiles/tile";
import { actorMaterial, type MaterialFactory } from "./materials";
import { EYE_FROM, EYE_FULL } from "./nodes";

const { attribute, cameraPosition, cross, float, floor, mix, mx_noise_float, normalize, positionGeometry, positionView, smoothstep, step, texture, varying, vec2, vec3, vec4 } = TSL as unknown as Record<string, N>;

/** People on fire at once. */
const MOST = 12, BEATS = 8;
/** Cards of one fire: middle, half width, height, how far toward the eye. In the Pixel look: which way the card looks instead. */
const CARDS = [[0.02, 0.6, 1.9, -0.3], [-0.05, 0.56, 1.3, 0.12], [0.06, 0.5, 0.9, 0.34]] as const;
const SIDES = [0, 1, 2, 3].map((q) => [q * Math.PI / 2, 1.6] as const);

function cards(pixel: boolean, fires: Float32Array): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry(), spot: number[] = [], card: number[] = [], index: number[] = [];
  (pixel ? SIDES : CARDS).forEach((c, n) => {
    const b = spot.length / 3; index.push(b, b + 1, b + 2, b, b + 2, b + 3);
    for (const [u, v] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) { spot.push(u, v, n); card.push(...(pixel ? [c[0], c[1], 0, 0] : c as unknown as number[])); }
  });
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(spot), 3)); g.setAttribute("card", new THREE.BufferAttribute(new Float32Array(card), 4)); g.setIndex(index);
  // The material starts from a local normal before turning the card to the eye.
  g.computeVertexNormals();
  g.setAttribute("fire", new THREE.InstancedBufferAttribute(fires, 4).setUsage(THREE.StreamDrawUsage)); g.instanceCount = 0;
  return g;
}
function drawing(): THREE.DataTexture {
  const data = new Uint8Array(new ArrayBuffer(SIDE * SIDE * BEATS * 4));
  for (let b = 0; b < BEATS; b++) { const t = tileOf("flames", b); for (let i = 0; i < SIDE * SIDE; i++) data.set([t.rgb[i * 3], t.rgb[i * 3 + 1], t.rgb[i * 3 + 2], t.alpha[i]], (b * SIDE * SIDE + i) * 4); }
  const x = new THREE.DataTexture(data, SIDE, SIDE * BEATS); x.colorSpace = THREE.SRGBColorSpace; x.needsUpdate = true;
  return x;
}

export class Blaze {
  private readonly fires = new Float32Array(MOST * 4);
  private readonly looks = new Map<StyleId, { mesh: THREE.Mesh; sheet: THREE.Texture | null }>();
  private count = 0;

  attach(style: StyleId, factory: MaterialFactory, root: THREE.Object3D, frame: Pick<FrameNodes, "time">): void {
    const pixel = style === "pixel", real = style === "real", sheet = pixel ? drawing() : null, time = frame.time as N;
    const fire = attribute("fire", "vec4") as N, card = attribute("card", "vec4") as N, p = positionGeometry as N, seed = fire.w as N;
    const away = cameraPosition.sub(fire.xyz).mul(vec3(1, 0, 1)) as N, to = normalize(away.add(vec3(1e-4, 0, 0))) as N, right = cross(vec3(0, 1, 0), to) as N;
    // Around the body in the Pixel look, turned to the eye elsewhere.
    const out = vec3(card.x.sin(), 0, card.x.cos()) as N, along = vec3(card.x.cos(), 0, card.x.sin().negate()) as N;
    const position = (pixel ? fire.xyz.add(out.mul(0.36)).add(along.mul(p.x.mul(0.5))).add(vec3(0, p.y.mul(card.y), 0)) : fire.xyz.add(right.mul(p.x.mul(card.y).add(card.x))).add(to.mul(card.w)).add(vec3(0, p.y.mul(card.z), 0))) as N;
    const at = varying(vec4(p.x, p.y, p.z, seed), "vFire") as N, size = varying(vec2(card.y, card.z), "vFireSize") as N;
    let color: N, there: N;
    if (sheet) {
      const beat = floor(time.mul(11).add(at.w.mul(3)).add(at.z.mul(5))).mod(BEATS) as N, c = texture(sheet).sample(vec2(at.x.mul(0.499).add(0.5), at.y.mul(0.999).oneMinus().add(beat).div(BEATS))) as N;
      color = c.rgb.mul(c.rgb.sqrt()).mul(0.85); there = step(0.5, c.a) as N;
    } else {
      // Blocks of flame in the Voxel look: every place takes the value of the middle of its cell.
      const cell = vec2(0.05) as N, place = at.xy.mul(size) as N, q = (style === "voxel" ? floor(place.div(cell)).add(0.5).mul(cell) : place) as N, u = q.x.div(size.x) as N, v = q.y.div(size.y) as N, t = time.mul(style === "toon" ? 1.5 : 1.9).add(at.w.mul(7)) as N;
      const fine = real ? 1.6 : 1, n = mx_noise_float(vec3(q.x.mul(4.6 * fine).add(at.z.mul(5)), q.y.mul(2.4).sub(t.mul(1.35)), t.mul(0.35).add(at.w))).add(mx_noise_float(vec3(q.x.mul(10 * fine).sub(at.z), q.y.mul(5).sub(t.mul(2.6)), t.mul(0.6))).mul(0.5)) as N;
      // Tongues that thin out and tear off toward the top.
      const heat = u.abs().div(v.oneMinus().max(0.02).pow(0.55).mul(smoothstep(-0.25, 0.2, v))).oneMinus().mul(0.85).add(n.mul(1.05)).sub(v.mul(0.5)).sub(0.14) as N;
      const ramp = (a: N, b: N, c: N, d: N, soft: number): N => mix(mix(mix(a, b, smoothstep(float(0.34 - soft), float(0.34 + soft), heat)), c, smoothstep(float(0.62 - soft), float(0.62 + soft), heat)), d, smoothstep(float(0.95 - soft), float(0.95 + soft), heat)) as N;
      color = real ? ramp(vec3(0.42, 0.028, 0.002), vec3(0.95, 0.13, 0.01), vec3(1, 0.3, 0.035), vec3(1, 0.55, 0.14), 0.22) : ramp(vec3(0.52, 0.05, 0.008), vec3(0.8, 0.13, 0.012), vec3(0.86, 0.3, 0.025), vec3(0.9, 0.58, 0.14), style === "toon" ? 0.012 : 0.001);
      there = real ? smoothstep(0.1, 0.55, heat).mul(0.8).mul(smoothstep(0, 0.06, at.y)) as N : step(0.27, heat) as N;
    }
    const normal = positionView.negate().normalize() as N, none = float(0) as N;
    const m = actorMaterial(factory, {
      look: style, pass: "solid", position, was: real ? varying(position, "vFireWas") : undefined, normal, color: real ? vec3(0) : color, rough: float(1), metal: none, sheen: none, glow: color, open: float(1), light: vec4(0, 1, 1, 1), shed: real ? color.mul(1.5) : vec3(0),
      opacity: float(1), shine: none, substance: TSL.int(1), clear: there.mul(smoothstep(EYE_FROM, EYE_FULL, positionView.length())),
    }, `fire-${style}`);
    m.side = THREE.DoubleSide;
    const mesh = new THREE.Mesh(cards(pixel, this.fires), m); mesh.name = `fire-${style}`; mesh.visible = false; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
    root.add(mesh); this.looks.set(style, { mesh, sheet });
  }
  begin(): void { this.count = 0; }
  /** Somebody burns here, with their feet at this place. */
  add(x: number, y: number, z: number, id: number): void { if (this.count < MOST) this.fires.set([x, y, z, (id * 0.618) % 1], this.count++ * 4); }
  show(style: StyleId): void {
    const l = this.looks.get(style); if (!l) return;
    const g = l.mesh.geometry as THREE.InstancedBufferGeometry; l.mesh.visible = this.count > 0; g.instanceCount = this.count;
    if (this.count) (g.getAttribute("fire") as THREE.InstancedBufferAttribute).needsUpdate = true;
  }
  detach(style: StyleId): void { const l = this.looks.get(style); if (!l) return; l.mesh.removeFromParent(); l.mesh.geometry.dispose(); (l.mesh.material as THREE.Material).dispose(); l.sheet?.dispose(); this.looks.delete(style); }
}
