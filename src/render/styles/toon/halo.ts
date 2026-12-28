/**
 * Halos: every lamp wears a sun of glass petals, amber at the tips and gold at the heart. A torch has eight short ones,
 * and a Waylamp has two wheels of twelve with a wire down each ray. They face the camera and share one draw call.
 */
import * as THREE from "three/webgpu";
import type { Vec3, WorldView } from "../../../contract";
import { Fn, abs, atan, attribute, cameraProjectionMatrix, cameraViewMatrix, float, fract, fwidth, length, max, mix, positionGeometry, select, sin, smoothstep, varying, vec3, vec4 } from "../../core/tsl";
import { LAMP_LIGHT } from "../../../art/bible";
import { hushKeep, landEnd, overGround } from "../../core/hush";
import type { FrameNodes, N } from "../../types";
import { bareMaterial, type ToonLight } from "./light";
import type { Lamp } from "./scan";

/** Halos of at least this many blocks are those of Waylamps. */
const BURST = 3;
const flame = new THREE.Color(LAMP_LIGHT);
/** How much of its glow the halo of a common lamp shows. */
export const SMALL = 0.62;
/** Blocks the player walks before the choice is made again, when there are more lamps than halos. */
const STEP = 6;
/** A lamp this far under the open ground stands in a cave. Seen from outside it counts as this many times further away. */
const BURIED = 6, HIDDEN = 4;

/**
 * The lamps that get one of `room` halos, when there are not enough for all. A burning Waylamp always has one: it is the
 * sign on the horizon. The rest go by how large their halo is on screen, so by distance over size and in all three
 * directions, and lamps in the caves underfoot stand behind those the player can see.
 */
export function chooseHalos(lamps: readonly Lamp[], room: number, eye: Vec3, top: ((x: number, z: number) => number) | null): readonly Lamp[] {
  if (lamps.length <= room) return lamps;
  const outside = top !== null && eye.y > top(Math.floor(eye.x), Math.floor(eye.z)) - BURIED;
  const rank = (l: Lamp): number => {
    if (l.size > BURST) return -1;
    const away = Math.hypot(l.x - eye.x, l.y - eye.y, l.z - eye.z) / l.size;
    return outside && top!(Math.floor(l.x), Math.floor(l.z)) - l.y > BURIED ? away * HIDDEN : away;
  };
  return lamps.map((lamp) => ({ lamp, at: rank(lamp) })).sort((a, b) => a.at - b.at).slice(0, room).map((x) => x.lamp);
}

export class Halos {
  readonly mesh: THREE.Mesh;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private version = -1;
  /** Some lamps went without, and where the player stood when they were chosen. */
  private cut = false;
  private readonly chosenAt = new THREE.Vector3();

  constructor(nodes: FrameNodes, light: ToonLight, private readonly capacity: number) {
    const g = this.geometry;
    g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    for (const name of ["haloAt", "haloColor"]) g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4));
    g.instanceCount = 0;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);

    const m = bareMaterial("toon-halo");
    m.transparent = true; m.depthWrite = false; m.blending = THREE.AdditiveBlending;
    const at = attribute("haloAt", "vec4"), tint = varying(attribute("haloColor", "vec4"), "v_haloTint"), spot = varying(positionGeometry.xy, "v_haloSpot");
    const away = varying(at.xyz.sub(nodes.cameraPos).length(), "v_haloAway"), ground = varying(overGround(nodes, at.xyz), "v_haloGround");
    m.vertexNode = Fn(() => {
      const view = cameraViewMatrix.mul(vec4(at.xyz, 1)).toVar(), size = at.w.mul(1.08);
      // Pull the disc toward the eye so the lamp's own block does not cut it in half.
      const near = max(float(0.2), view.xyz.length().sub(0.55)).div(view.xyz.length().max(0.01));
      return cameraProjectionMatrix.mul(vec4(view.xyz.mul(near).add(vec3(positionGeometry.xy.mul(size), 0)), 1));
    })();
    const drop = varying(positionGeometry.y.mul(at.w).mul(1.08).add(select(at.w.greaterThan(BURST), float(0.75), float(0.6))), "v_haloDrop"), burst = varying(smoothstep(BURST - 0.1, BURST, at.w), "v_haloBurst");
    m.fragmentNode = Fn(() => {
      const a = atan(spot.y, spot.x).toVar(), breath = sin(nodes.time.mul(1.7).add(tint.w.mul(20))).mul(0.012), span = length(spot).mul(1.08).toVar();
      const w = fwidth(length(spot)).mul(0.8).toVar();
      const disc = (r: N, edge: number) => smoothstep(w, w.negate(), r.sub(edge));
      // A Waylamp has a sun of glass petals behind it: two wheels of pointed rays that turn against each other, a wire
      // down the middle of the long ones. Rays are lenses in the angle, so they open from the lamp and close to a point.
      const wheel = (n: number, turn: N, reach: number) => {
        const k = abs(fract(a.mul(n / (Math.PI * 2)).add(turn)).sub(0.5)).mul(2).toVar();
        return { k, r: span.div(reach).add(k.mul(k).mul(0.62)).add(breath) };
      };
      const long = wheel(12, nodes.time.mul(0.012), 0.98), short = wheel(12, nodes.time.mul(-0.018).add(0.25), 0.66);
      const spoke = smoothstep(w.mul(2), 0, long.k.mul(span).mul(0.26)).mul(disc(long.r, 0.94)).mul(smoothstep(0.02, 0.008, w));
      const great = disc(long.r, 1).mul(0.075).add(disc(short.r, 1).mul(0.09)).add(disc(span, 0.2).mul(0.16)).add(spoke.mul(0.13)).mul(smoothstep(1.05, 0.25, span).mul(0.75).add(0.35));
      // One lamp: eight broad petals over eight narrow ones, and a round heart.
      const petals = wheel(8, tint.w.add(nodes.time.mul(0.01)), 0.98), inner = wheel(8, tint.w.add(0.5).sub(nodes.time.mul(0.016)), 0.62);
      const small = disc(petals.r, 1).mul(0.15).add(disc(inner.r, 1).mul(0.19)).add(disc(span, 0.2).mul(0.24)).mul(smoothstep(1.05, 0.2, span).mul(0.6).add(0.45));
      const amber = mix(vec3(1.05, 0.96, 0.8), vec3(1.12, 0.6, 0.26), smoothstep(0.16, 0.62, span));
      const far = smoothstep(mix(float(90), float(125), burst), mix(float(50), float(95), burst), away), close = smoothstep(0.8, 9, away).mul(0.75).add(smoothstep(0.8, 2.2, away).mul(0.25));   // a sign from afar, only a breath of light nearby
      // The ground cuts a disc along a hard line, so its light thins out before it gets there.
      const grounded = smoothstep(0, 0.55, drop);
      // A halo shows as far as the lamp it belongs to and no further: the Hush and the end of the land take both.
      const reached = hushKeep(nodes, away, float(1)).mul(landEnd(nodes, ground).oneMinus());
      return vec4(tint.rgb.mul(mix(small.mul(amber), vec3(great), burst)).mul(smoothstep(0.3, 1, light.lamp)).mul(far).mul(mix(close, close.mul(0.55).add(0.45), burst)).mul(grounded).mul(reached), 1);
    })();
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.name = "toon-halos";
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
  }

  sync(lamps: readonly Lamp[], version: number, eye: THREE.Vector3, world: Pick<WorldView, "top"> | null): void {
    if (version === this.version && !(this.cut && this.chosenAt.distanceTo(eye) > STEP)) return;
    this.version = version; this.cut = lamps.length > this.capacity; this.chosenAt.copy(eye);
    const list = chooseHalos(lamps, this.capacity, eye, world && ((x, z) => world.top(x, z)));
    const at = this.geometry.getAttribute("haloAt") as THREE.InstancedBufferAttribute, color = this.geometry.getAttribute("haloColor") as THREE.InstancedBufferAttribute;
    const put = (i: number, l: { x: number; y: number; z: number }, size: number, strong: number): void => {
      at.setXYZW(i, l.x, l.y, l.z, size);
      color.setXYZW(i, flame.r * strong, flame.g * strong, flame.b * strong, (l.x * 0.37 + l.z * 0.61) % 1);
    };
    // Torches stand by the dozen in 2.0: each keeps a small halo round its own flame.
    list.forEach((l, i) => put(i, l, l.size > BURST ? l.size : l.size * SMALL, Math.max(l.r, l.g, l.b)));
    at.needsUpdate = color.needsUpdate = true;
    this.geometry.instanceCount = list.length;
  }

  dispose(): void { this.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}
