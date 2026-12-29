/**
 * Fire over torches, campfires and braziers. Each is one body of burning gas with several tongues (`flame.ts`) that the pixels of one card walk through, so it
 * has depth from every side. A card for each tongue would keep the depth of the first one drawn, and the others behind it would be gone.
 * The blocks themselves only hold wood, cloth and embers; the light on the land comes from the lamps of the style.
 */
import * as THREE from "three/webgpu";
import { BLOCK } from "../../../../content/blocks";
import type { Lamp } from "../../../core/camps";
import type { FrameNodes } from "../../../types";
import { burning, fire, postAt, startAt, turn } from "../flame";
import type { View } from "../view";
import { Discard, Fn, If, abs, attribute, cameraPosition, cross, depthAt, dot, float, fract, length, max, min, mix, normalize, positionGeometry, screenCoordinate, screenUV, select, sin, smoothstep, texture, uniform, varying, vec3, vec4, type N } from "../tsl";

/** For each kind of fire, in metres: how far its foot is below the middle of the glow, half its width, its height. That of a campfire starts among the embers, under and between the logs. */
const BODIES = new Map<number, readonly [below: number, wide: number, high: number]>([
  [BLOCK.torch, [0.028, 0.088, 0.5]], [BLOCK.brazier, [0.13, 0.215, 0.66]], [BLOCK.campfire, [0.38, 0.25, 1]],
]);
/** The wound head of a torch stands in its own fire and hides what burns behind it: how thick it is, and how far its top is above the foot of the flame. */
const HEAD = 0.061, HEAD_TOP = 0.073;
const MOST = 192, REACH = 70, EMBERS = 7;
/** Exposure at which a flame has just its own light, and how much of a change of the exposure it makes good. All of it, and fire would never look brighter by night. */
const FILMED = 0.8, FOLLOWS = 0.92;
/** Exposure under the ground beside a fire. The meter of the picture is on the graphics card, so this is what it comes to there. */
const BELOW = 0.65;
/** How much further than under the open sky a camera opens by day in a room with a door or windows, at most. It never opens further there than in a cave. */
const INDOORS = 2.4;
const ease = (a: number, b: number, x: number): number => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };

/** From the lamp of a torch to its burning end, along one side of the world. A torch on a wall leans, and its lamp is the middle of all of it. */
export const toHead = (at: number): number => { const f = at - Math.floor(at); return Math.abs(f - 0.5) < 0.1 ? 0 : f < 0.5 ? 0.125 : -0.125; };

/** How bright fire has to be for the camera: `open` is what it is set to under the sky, `openness` how much sky there is. */
export function burningFor(open: number, openness: number): number {
  const least = Math.max(open, 1e-3), room = Math.min(least * Math.pow(INDOORS, 1 - ease(0.12, 0.6, openness)), Math.max(least, BELOW)), sky = ease(0, 0.12, openness);
  const set = Math.exp(Math.log(BELOW) * (1 - sky) + Math.log(room) * sky);
  return Math.min(24, Math.max(0.5, Math.pow(FILMED / set, FOLLOWS)));
}

/**
 * How bright the open sky stands behind a flame, 0 to 1. `burning` goes by the light on the land and is back at its number for the night minutes before the sky is dark. This is 0 by night,
 * under the ground and in a room. `Fires` sets it for every frame; the torch in the hand asks for it (`actors/draw/torch.ts`).
 */
export const skylit: N = uniform(0);
/** Mean light of the sky, as the camera takes it, from which on it counts, and where it counts in full: 0.04 by night, 0.1 with the first stars, 0.4 and more until the clouds have lost their red. */
const GLOWS = [0.14, 0.3] as const;
/** `up`: light of the sky on flat open ground. */
export const skylitFor = (exposure: number, openness: number, up: { x: number; y: number; z: number }): number => ease(GLOWS[0], GLOWS[1], ((up.x * 0.2126 + up.y * 0.7152 + up.z * 0.0722) * exposure) / Math.PI) * ease(0.12, 0.6, openness);
const NO_SKY = { x: 0, y: 0, z: 0 } as const;

export class Fires {
  readonly mesh: THREE.Mesh;
  private readonly body = new THREE.InstancedBufferGeometry();
  private readonly foot = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  private readonly size = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  private seen = -1; private x = 1e9; private z = 1e9;
  readonly scene = new THREE.Scene();

  /** `solid`: depth of the finished solid picture. With it a log or a beam that stands in the fire hides the gas behind it; without it only what hides the whole card does. */
  constructor(nodes: Pick<FrameNodes, "time">, solid?: { depth: THREE.Texture; view: View; webgpu: boolean }) {
    this.body.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3)); this.body.setIndex([0, 1, 3, 0, 3, 2]);
    this.body.setAttribute("foot", this.foot); this.body.setAttribute("size", this.size); this.body.instanceCount = 0;
    const m = new THREE.NodeMaterial(); m.name = "real-fire"; m.lights = false; m.transparent = true; m.depthWrite = true; m.fog = false; m.toneMapped = false; m.blending = THREE.CustomBlending;
    // Thin gas adds light without painting a dark border over the hotter plumes behind it.
    m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.side = THREE.DoubleSide; m.forceSinglePass = true;
    // `foot`: where it stands, and what tells it from others. `size`: half its width, its height, how thick a head it burns on, and for a spark how high it flies.
    const foot = attribute("foot", "vec4"), size = attribute("size", "vec4"), t = nodes.time;
    // Sparks share the draw and material with the fire. Their phase, size and flight are independent of frame rate.
    const spark = size.w.greaterThan(0), life = fract(t.mul(foot.w.mul(0.62).add(0.83)).add(foot.w.mul(13)));
    const card = Fn(() => {
      const to = cameraPosition.sub(foot.xyz).toVar(), v = positionGeometry;
      // A spark: a small card on a winding way up.
      const flat = normalize(vec3(to.x, 0, to.z).add(vec3(1e-4, 0, 0))).toVar(), across = vec3(flat.z, 0, flat.x.negate()).toVar();
      const path = sin(life.mul(5).add(foot.w.mul(62))).mul(0.08).add(size.z).mul(life);
      const ash = foot.xyz.add(across.mul(v.x.mul(size.x).add(path))).add(vec3(0, life.mul(size.w).add(v.y.mul(size.y)), 0)).add(flat.mul(foot.w.sub(0.5).mul(0.25)));
      // A flame: a card across the line of sight, a little to this side of its middle, as large as all the gas looks from here. It never comes nearer to the
      // eye than the near plane of the camera; whoever stands in the fire has it all around.
      const mid = vec3(0, size.y.mul(0.53), 0), out = to.sub(mid).toVar(), far = max(length(out), 1e-3).toVar(), ahead = out.div(far).toVar();
      const side = normalize(cross(vec3(0, 1, 0), ahead).add(vec3(1e-4, 0, 0))).toVar(), up = cross(ahead, side).toVar(), round = size.x.mul(1.5).toVar();
      const shift = min(size.x.mul(0.85), max(far.sub(0.11), 0)).toVar(), plane = max(far.sub(shift), 0.02), deep = round.add(abs(ahead.y).mul(size.y).mul(0.59));
      const grow = min(plane.div(max(far.sub(deep), 0.03)).max(1), 5);
      const high = abs(up.y).mul(size.y).mul(0.59).add(length(up.xz).mul(round));
      const body = foot.xyz.add(mid).add(ahead.mul(shift)).add(side.mul(v.x.mul(round).mul(grow))).add(up.mul(v.y.mul(high).mul(grow)));
      return select(spark, ash, body);
    })();
    m.positionNode = card;
    const at = varying(vec4(card.sub(foot.xyz), foot.w), "v_fireAt"), eye = varying(vec4(cameraPosition.sub(foot.xyz), life), "v_fireEye"), kind = varying(size, "v_fireSize"), on = varying(positionGeometry.xy, "v_fireOn");
    m.fragmentNode = Fn(() => {
      const color = vec4(0).toVar(), age = eye.w;
      If(kind.w.greaterThan(1e-4), () => {
        const fading = smoothstep(0, 0.17, age).mul(smoothstep(1, 0.62, age));
        color.assign(vec4(mix(vec3(9, 3.1, 0.2), vec3(4, 0.24, 0.008), age).mul(smoothstep(1, 0.17, length(on)).mul(fading)).mul(burning), 0));
      }).Else(() => {
        const from = eye.xyz.toVar(), dir = normalize(at.xyz.sub(from)).toVar(), end = float(99).toVar();
        If(kind.z.greaterThan(1e-3), () => { end.assign(postAt(from, dir, kind.z, float(HEAD_TOP))); });
        // Depth is told along the axis of the view, and the ray through this pixel is as much longer as it leans away from that.
        if (solid) { const { view } = solid, axis = (view.toWorld as N).mul(vec4(0, 0, -1, 0)).xyz; end.assign(min(end, view.metres(depthAt(texture(solid.depth), screenUV, solid.webgpu)).div(max(dot(dir, axis), 0.05)))); }
        // Fire that is a few pixels high needs few steps, and the one tongue of a torch fewer than a hearth. What the steps miss is noise that the averaging of the frames takes away.
        const hearth = select(kind.z.greaterThan(1e-3), float(0), float(1)).toVar(), steps = mix(mix(float(17), float(22), hearth), float(7), smoothstep(3, 24, length(from)));
        const gas = fire(from, dir, kind.xy, end, t, at.w, startAt(screenCoordinate.xy), steps, hearth).toVar();
        color.assign(vec4(gas.xyz.mul(burning).mul(2.18), gas.w.oneMinus()));
      });
      // Fire goes into the picture seen through glass. Keep the depth of the visible gas so a pane
      // behind it cannot paint over it. Empty corners of the quad must leave depth untouched.
      const density = max(color.a, color.r.div(burning)).toVar();
      const coverage = select(turn.lessThan(0), float(1), min(density.mul(4), 1)).toVar();
      If(density.lessThan(0.001).or(startAt(screenCoordinate.xy).greaterThan(coverage)), () => { Discard(); });
      return color.div(max(coverage, 0.001));
    })();
    this.mesh = new THREE.Mesh(this.body, m); this.mesh.name = "real-fire"; this.mesh.frustumCulled = false; this.mesh.visible = false; this.scene.add(this.mesh);
  }

  /** Time and exposure also apply to held flames and lava, including frames with no placed fire. `up`: light of the sky on open ground, or the sky counts as dark. */
  setLight(exposure: number, openness: number, picture: number, up: { x: number; y: number; z: number } = NO_SKY): void {
    burning.value = burningFor(exposure, openness);
    skylit.value = skylitFor(exposure, openness, up);
    turn.value = picture;
  }

  /** `version` goes up whenever the list changed. */
  update(lamps: readonly Lamp[], version: number, eye: { x: number; z: number }): void {
    if (version === this.seen && Math.hypot(eye.x - this.x, eye.z - this.z) < 6) return;
    this.seen = version; this.x = eye.x; this.z = eye.z;
    const near = lamps.filter((l) => BODIES.has(l.id)).map((l) => ({ l, d: Math.hypot(l.x - eye.x, l.z - eye.z) })).filter((f) => f.d < REACH).sort((a, b) => a.d - b.d);
    let n = 0;
    for (const { l } of near) {
      if (n === MOST) break;
      const [below, wide, high] = BODIES.get(l.id)!, torch = l.id === BLOCK.torch, own = Math.abs(Math.sin(l.x * 12.9898 + l.y * 4.1414 + l.z * 78.233) * 43758.5453) % 1;
      this.foot.setXYZW(n, l.x + (torch ? toHead(l.x) : 0), l.y - below, l.z + (torch ? toHead(l.z) : 0), own); this.size.setXYZW(n, wide * (0.95 + own * 0.1), high * (0.9 + own * 0.2), torch ? HEAD : 0, 0); n++;
    }
    // Reserve the full budget for visible flames first. Sparks can drop out around a crowded hearth.
    for (const { l, d } of near) {
      if (d > 15 || n === MOST) break;
      const torch = l.id === BLOCK.torch, base = torch ? 0.09 : 0.04;
      for (let i = 0; i < EMBERS && n < MOST; i++, n++) {
        const own = Math.abs(Math.sin(l.x * 41.1 + l.y * 4.7 + l.z * 32.2 + i * 12.7) * 13157.19) % 1;
        this.foot.setXYZW(n, l.x + (torch ? toHead(l.x) : 0), l.y + base, l.z + (torch ? toHead(l.z) : 0), own);
        this.size.setXYZW(n, torch ? 0.0045 : 0.006, 0.006 + own * 0.005, (own - 0.5) * (torch ? 0.19 : 0.42), (0.62 + 0.38 * own) * (torch ? 0.59 : 1.1));
      }
    }
    this.foot.needsUpdate = this.size.needsUpdate = true; this.body.instanceCount = n; this.mesh.visible = n > 0;
  }
  dispose(): void { this.body.dispose(); (this.mesh.material as THREE.Material).dispose(); this.mesh.removeFromParent(); }
}
