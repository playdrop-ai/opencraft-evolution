/**
 * Turf leaves: loose groups of broad flat leaves, each in two tones with a brass rib down the middle. They stand in
 * drifts with bare glaze in between. One draw call for all of them, and gusts travel along the ribs as a glint.
 */
import * as THREE from "three/webgpu";
import type { N } from "../../types";
import { Fn, attribute, clamp, cos, float, floor, fract, fwidth, int, ivec2, max, mix, positionGeometry, sin, smoothstep, textureLoad, uint, varying, vec2, vec3, vec4 } from "../../core/tsl";
import { lampPeak } from "../../core/hush";
import { PLACES } from "../../../art/layers";
import { brassPaint, onBrass } from "./enamel";
import { bareMaterial } from "./light";
import type { Tuft } from "./scan";
import type { ToonKit } from "./terrain";

const GRASS = PLACES.get("grass_top")!.layer;
/** Half width of a leaf along its length, root to tip. Phones draw fewer leaves with one row less. */
const FULL = { leaves: 4, profile: [[0, 0.26], [0.2, 0.74], [0.44, 0.96], [0.72, 0.7], [1, 0]] } as const;
const LEAN = { leaves: 3, profile: [[0, 0.28], [0.3, 0.9], [0.62, 0.78], [1, 0]] } as const;

/** A few flat leaves: x is -1..1 across, y is 0..1 along, z is the leaf number. */
function tuftGeometry(capacity: number, { leaves, profile }: typeof FULL | typeof LEAN): THREE.InstancedBufferGeometry {
  const pos: number[] = [], index: number[] = [];
  for (let leaf = 0; leaf < leaves; leaf++) {
    const o = pos.length / 3;
    for (const [y, w] of profile) { if (w === 0) pos.push(0, y, leaf); else pos.push(-w, y, leaf, w, y, leaf); }
    let at = o;
    for (const last = o + (profile.length - 2) * 2; at < last; at += 2) index.push(at, at + 1, at + 3, at, at + 3, at + 2);
    index.push(at, at + 1, at + 2);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  const root = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4), light = new THREE.InstancedBufferAttribute(new Uint8Array(capacity * 4), 4, true);
  g.setAttribute("tuftRoot", root); g.setAttribute("tuftLight", light);
  g.instanceCount = 0;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  return g;
}

export class TurfLeaves {
  readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.InstancedBufferGeometry;
  private version = -1;
  private capacity = 0;
  private most = 1;
  private readonly range: N;

  /** `room`: the most tufts any tier of this device draws. `tune` says how many of them it may be now. */
  constructor(kit: ToonKit, private readonly room: number, slim: boolean) {
    this.range = kit.tuftEnd;
    this.geometry = tuftGeometry(room, slim ? LEAN : FULL);
    this.mesh = new THREE.Mesh(this.geometry, this.material(kit));
    this.mesh.name = "toon-turf-leaves";
    this.mesh.frustumCulled = false;
  }

  /** Another quality. The buffer is filled again with the next frame, also when the scan has nothing new. */
  tune(capacity: number, range: number): void { this.capacity = Math.min(this.room, capacity); this.most = range; this.version = -1; }

  /** Copy the scan into the instance buffer, nearest first when there are more tufts than room. */
  sync(tufts: readonly Tuft[], version: number, x: number, z: number): void {
    if (version === this.version) return;
    this.version = version;
    let list = tufts, last = 1e6;
    if (tufts.length > this.capacity) {
      const d = (t: Tuft) => (t.x - x) ** 2 + (t.z - z) ** 2;
      list = [...tufts].sort((a, b) => d(a) - d(b)).slice(0, this.capacity);
      last = Math.sqrt(d(list[list.length - 1]));
    }
    this.range.value = Math.min(this.most, last);
    const root = this.geometry.getAttribute("tuftRoot") as THREE.InstancedBufferAttribute, light = this.geometry.getAttribute("tuftLight") as THREE.InstancedBufferAttribute;
    list.forEach((t, i) => {
      root.setXYZW(i, t.x, t.y, t.z, t.tall + Math.min(0.999, t.seed));
      light.setXYZW(i, t.sky, t.r, t.g, t.b);
    });
    root.needsUpdate = light.needsUpdate = true;
    this.geometry.instanceCount = list.length;
  }

  private material(kit: ToonKit): THREE.NodeMaterial {
    const { nodes, light } = kit, m = bareMaterial("toon-turf-leaves");
    m.side = THREE.DoubleSide;
    const root = attribute("tuftRoot", "vec4"), seed = fract(root.w), high = floor(root.w);
    const across = positionGeometry.x, along = positionGeometry.y, leaf = positionGeometry.z;
    const roll = (k: number) => fract(seed.mul(k).add(leaf.mul(0.618)));

    /** A broad front that crosses the land, plus a small tremble. */
    const gustAt = (p: N) => {
      const wave = sin(p.x.mul(0.21).add(p.z.mul(0.13)).sub(nodes.time.mul(1.25)).add(sin(p.z.mul(0.09)).mul(1.4))).mul(0.5).add(0.5);
      return wave.mul(wave).mul(wave);
    };
    const gust = varying(gustAt(root.xyz), "v_leafGust");
    m.positionNode = Fn(() => {
      const turn = leaf.mul(1.571).add(seed.mul(6.283)).add(roll(17).mul(0.9)).toVar();
      const out = vec2(cos(turn), sin(turn)).toVar(), wide = vec2(out.y.negate(), out.x);
      // Leaves shrink into the ground with distance instead of blinking out.
      const d = root.xyz.sub(nodes.cameraPos).length(), keep = smoothstep(this.range, this.range.mul(0.72), d);
      const tall = mix(float(0.26), float(0.6), roll(31).mul(roll(31))).mul(keep).mul(high.mul(0.75).add(1)).toVar();
      const width = tall.mul(high.mul(-0.05).add(0.15)).add(0.022).mul(keep);
      const push = gustAt(root.xyz).mul(0.55).add(sin(nodes.time.mul(3.1).add(seed.mul(40)).add(leaf)).mul(0.05)).toVar();
      const bend = along.mul(along), spread = tall.mul(mix(float(0.2), float(0.7), roll(53)));
      const flat = root.xz.add(out.mul(bend.mul(spread).add(0.02))).add(vec2(0.84, 0.54).mul(push.mul(bend).mul(tall))).add(wide.mul(across.mul(width)));
      const height = tall.mul(along.mul(0.95).sub(bend.mul(roll(53).mul(0.3).add(push.mul(0.22)))));
      return vec3(flat.x, root.y.add(height).sub(0.02), flat.y);
    })();

    const uv = varying(vec2(across, along), "v_leafUv"), reach = varying(attribute("tuftLight", "vec4"), "v_leafLight");
    const world = varying(m.positionNode as N, "v_leafWorld"), tone = varying(roll(71), "v_leafTone");
    m.fragmentNode = Fn(() => {
      const word = textureLoad(kit.palette, ivec2(int(GRASS), int(1))).toVar();
      const unpack = (x: N) => { const b = (s: number) => float(x.shiftRight(uint(s)).bitAnd(uint(255))).div(255); const c = vec3(b(16), b(8), b(0)); return c.mul(c.mul(c.mul(0.305306011).add(0.682171111)).add(0.012522878)); };
      const pale = unpack(word.x).toVar(), body = unpack(word.y).toVar(), dark = unpack(word.z).toVar();

      const seen = kit.lean ? light.openSky(reach.x) : light.visibility(world, vec3(0, 1, 0), reach.x);
      const steps = light.steps(light.energy(vec3(0, 1, 0), seen, reach.x, float(0)));
      const lamp = light.lampPools(reach.yzw, float(0)), sky = light.warmTint(light.skyTint(steps, reach.x), body, reach.x).toVar(), all = sky.mul(light.castTint(seen, reach.x)).add(lamp.color).toVar();
      const fw = fwidth(uv.x).max(1e-4).toVar();
      // Two flat halves, like a leaf folded along its rib.
      const side = smoothstep(fw.negate(), fw, uv.x);
      const near = mix(body, pale, tone.mul(0.7)), far = mix(dark, body, float(0.6).add(tone.mul(0.4)));
      // Far away a drift is one tone with a ragged edge, not a thousand specks.
      const calm = smoothstep(9, 34, world.sub(nodes.cameraPos).length()).mul(0.8).toVar();
      const color = mix(mix(near, far, side), mix(body, pale, 0.62), calm).mul(all).toVar();
      const rib = smoothstep(fw, fw.negate(), uv.x.abs().sub(0.1)).mul(smoothstep(0.45, 0.16, fw)).mul(smoothstep(1, 0.9, uv.y)).mul(calm.oneMinus());
      // The gust runs up the rib as light on metal.
      const shine = smoothstep(0.45, 0.5, gust).mul(smoothstep(0.35, 0.4, uv.y)).mul(steps.light);
      const metal = mix(brassPaint.mid, brassPaint.light, max(shine, clamp(lamp.strength.mul(1.5), 0, 1))).mul(onBrass(sky)).add(brassPaint.light.mul(lamp.color));
      color.assign(mix(color, metal, rib));
      return vec4(light.fog(color, world, reach.x, lampPeak(reach.yzw)), 1);
    })();
    return m;
  }

  dispose(): void { this.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}
