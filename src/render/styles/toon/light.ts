/**
 * One light for the whole style. Sun, cast shadow, sky light and corner occlusion are added into a single energy
 * value, and only that value is cut into steps. That is why a wall never shows two competing terminators.
 */
import * as THREE from "three/webgpu";
import type { FrameView } from "../../../contract";
import { SHADOW_LAYER, type FrameNodes, type N, type QualityProfile } from "../../types";
import { uniformArray } from "three/tsl";
import { LAMP_LIGHT } from "../../../art/bible";
import type { Backdrop } from "./sky";
import { keyLight } from "../../core/evening";
import { HUSH_HIGH, HUSH_LOW, HUSH_MOON, airShare, caveAir, hushCover, hushCoverAt, hushSky, overGround, skyBehind, skyShows, waterKeep } from "../../core/hush";
import { springLit } from "../../core/lamps";
import { ShadowBeat } from "../../core/shadow-beat";
import { cameraOpen } from "../../core/surroundings";
import { Fn, If, Loop, cameraViewMatrix, clamp, dot, float, floor, fract, fwidth, max, min, mix, normalize, rgb, shadow, smoothstep, step, texture, uniform, vec2, vec3, vec4 } from "../../core/tsl";

type Hex = string;
interface Hour { at: number; light: Hex; mid: Hex; deep: Hex; horizon: Hex; haze: Hex; zenith: Hex; glow: Hex; lamp: number }

/**
 * The day as a row of enamel swatches. `light`, `mid` and `deep` tint the three steps of every pour.
 * Shade is a colour of its own, never the light one made darker: ink blue by day; in the evening a clear blue that turns
 * moss to teal and rust to plum, while everything the sun still reaches stands in apricot. No hour passes through grey.
 */
const HOURS: readonly Hour[] = [
  { at: 0.0, light: "#FFC890", mid: "#98A6B6", deep: "#587498", horizon: "#FFC27E", haze: "#EE9896", zenith: "#5A62A4", glow: "#FFE0A0", lamp: 0.75 },
  { at: 0.03, light: "#FFDDAC", mid: "#B4C0C2", deep: "#7490A6", horizon: "#FFD9A0", haze: "#F2B4AE", zenith: "#5C7CC0", glow: "#FFEAB8", lamp: 0.55 },
  { at: 0.06, light: "#FFEBC8", mid: "#b7ccd2", deep: "#809dc4", horizon: "#EFDDB8", haze: "#92cbd9", zenith: "#397bc1", glow: "#FFF0C8", lamp: 0.4 },
  { at: 0.25, light: "#FFFAEC", mid: "#bad2e9", deep: "#859ec9", horizon: "#bddfdf", haze: "#61bfe2", zenith: "#2867b3", glow: "#FFF8DE", lamp: 0.25 },
  { at: 0.42, light: "#FFECC4", mid: "#b7c6d3", deep: "#8c97be", horizon: "#F3DDAE", haze: "#92cad8", zenith: "#4177bb", glow: "#FFEBBE", lamp: 0.4 },
  { at: 0.452, light: "#FFD69E", mid: "#AFB6B8", deep: "#6C86A2", horizon: "#FFCF8C", haze: "#F2ACA0", zenith: "#5B76BA", glow: "#FFE0A6", lamp: 0.6 },
  { at: 0.485, light: "#FFBC7C", mid: "#93A0B6", deep: "#526C98", horizon: "#FFAE68", haze: "#E77C7C", zenith: "#5E5490", glow: "#FFD08A", lamp: 0.8 },
  { at: 0.515, light: "#D99A92", mid: "#61718F", deep: "#36496E", horizon: "#E5806A", haze: "#A25F86", zenith: "#38407A", glow: "#FFB27C", lamp: 0.95 },
  { at: 0.54, light: "#7F93A8", mid: "#4E6580", deep: "#2E4260", horizon: "#8A5E7C", haze: "#4E5684", zenith: "#1E2F5A", glow: "#E0A08A", lamp: 1 },
  { at: 0.6, light: "#4C7084", mid: "#33505F", deep: "#213A49", horizon: "#1F3F52", haze: "#142F42", zenith: "#0A1B2B", glow: "#CFE4DC", lamp: 1 },
  { at: 0.9, light: "#4C7084", mid: "#33505F", deep: "#213A49", horizon: "#1F3F52", haze: "#142F42", zenith: "#0A1B2B", glow: "#CFE4DC", lamp: 1 },
  { at: 0.965, light: "#A59AA4", mid: "#5F7690", deep: "#384F70", horizon: "#D88A78", haze: "#8E6E92", zenith: "#2F4678", glow: "#F0B486", lamp: 1 },
  { at: 1.0, light: "#FFC890", mid: "#98A6B6", deep: "#587498", horizon: "#FFC27E", haze: "#EE9896", zenith: "#5A62A4", glow: "#FFE0A0", lamp: 0.75 },
];
const SWATCHES = ["light", "mid", "deep", "horizon", "haze", "zenith", "glow"] as const;
const parsed = HOURS.map((h) => Object.fromEntries(SWATCHES.map((k) => [k, new THREE.Color(h[k])])) as Record<(typeof SWATCHES)[number], THREE.Color>);
/** How much lamp light shows under a roof of rock, where it is neither noon nor midnight. */
const CAVE_LAMP = 0.29;
/** What rock shows where neither sky nor lamp reaches: a deep blue, enough to see the way and no more. */
const CAVE = new THREE.Color("#5B707C");
/** Bands of the sky under the Hush, for the parts that read `tint`. The sky and the far land take `hushGlaze`. */
const HUSHED = { horizon: new THREE.Color(HUSH_LOW), haze: new THREE.Color(HUSH_LOW).lerp(new THREE.Color(HUSH_HIGH), 0.45), zenith: new THREE.Color(HUSH_HIGH), glow: new THREE.Color(HUSH_MOON).multiplyScalar(0.6) };
/**
 * What the Hush leaves of the light of the sky. Its fog is violet, so its shade is too, and only what looks up keeps the
 * cold green of the night: with one teal on everything, land, stone and water ran into one.
 */
const HUSH_STEPS = { light: new THREE.Color("#55708F"), mid: new THREE.Color("#40446E"), deep: new THREE.Color("#2B2850") };
const DEEP_WATER = new THREE.Color("#1C6E86"), SUNK = new THREE.Color("#8FBBDC");

/**
 * A small tent over the shadow map. The ramp later cuts its middle grey, so the wider the tent, the rounder the
 * drawn shadow edge; noise-based filters would leave that edge ragged. (reach * 2 + 1) squared taps, none of them while
 * shadows are switched off. `texel` is live, because the map gets another size when the quality steps.
 */
const roundFilter = (reach: 1 | 2, texel: N, live: N, beat: ShadowBeat) => ({ depthTexture, shadowCoord }: { depthTexture: THREE.Texture; shadowCoord: N }): N => Fn(() => {
  const spread = reach === 2 ? 1.3 : 1.1, at = shadowCoord.xy.toVar(), lit = float(1).toVar();
  If(live.greaterThan(0.5), () => {
    let sum: N = float(0), total = 0;
    for (let y = -reach; y <= reach; y++) for (let x = -reach; x <= reach; x++) {
      const weight = (reach + 1 - Math.abs(x)) * (reach + 1 - Math.abs(y));
      sum = sum.add(texture(depthTexture, at.add(vec2(x * spread, y * spread).mul(texel))).compare(shadowCoord.z).mul(weight));
      total += weight;
    }
    // Shadows end around what is seen, not around the map, which stands still for a stride. The map counts from its top.
    const rim = beat.rim(vec2(at.x.sub(0.5), float(0.5).sub(at.y)).mul(2));
    lit.assign(mix(sum.div(total), 1, smoothstep(0.97, 1, rim)));
  });
  return lit;
})();

/** What an evening sky lays into the shade: the violet that is everywhere, and the ember it leans to under a warm pane. */
const PANES_ON_LAND: readonly N[] = [vec3(0.47, 0.41, 0.66), vec3(0.86, 0.45, 0.42)];
/** How far the warmest pane goes from one to the other. A pane has to stay weaker than half the step into a cast shadow. */
const PANE_LEAN = 0.5;
/**
 * The steps of lamplight, from the outermost to the heart: where each begins under the sky and under a roof, and how much of
 * the light it adds in either place. They lie close together in tone, or the light looks like discs of paper laid on a wall.
 */
export const LAMP_STEPS = [
  { open: 0.17, cave: 0.13, adds: [0.24, 0.38] }, { open: 0.36, cave: 0.34, adds: [0.24, 0.27] },
  { open: 0.56, cave: 0.55, adds: [0.24, 0.26] }, { open: 0.76, cave: 0.77, adds: [0.22, 0.28] },
] as const;
/** The outermost step has no edge: it fades over this much of the light to either side, so nothing ends in the dark with a line. */
export const LAMP_FADE = 0.13;
/** What a flame's light is multiplied with in each step. A wall between two lamps stays warm, for the outermost is the warmest. */
const FLAME_STEPS: readonly N[] = [vec3(1.5, 0.78, 0.36), vec3(1.46, 0.88, 0.38), vec3(1.42, 0.98, 0.46), vec3(1.38, 1.08, 0.58)], CAVE_STEPS: readonly N[] = [vec3(1.16, 0.94, 0.74), vec3(1.18, 0.96, 0.72), vec3(1.24, 1, 0.68), vec3(1.32, 1.06, 0.64)];
const over = (v: number, from: number, to: number): number => { const k = Math.min(1, Math.max(0, (v - from) / (to - from))); return k * k * (3 - 2 * k); };

/** The two cut points of the ramp, on the 0..1 energy scale. */
const DEEP_TO_MID = 0.2, MID_TO_LIGHT = 0.52;

export interface Steps { mid: N; light: N; /** 0 deep, 1 mid, 2 light, with one antialiased edge between each. */ level: N }

export class ToonLight {
  readonly sun = new THREE.DirectionalLight(0xffffff, 1);
  readonly tint = {
    light: uniform(new THREE.Color()) as N, mid: uniform(new THREE.Color()) as N, deep: uniform(new THREE.Color()) as N,
    horizon: uniform(new THREE.Color()) as N, haze: uniform(new THREE.Color()) as N, zenith: uniform(new THREE.Color()) as N, glow: uniform(new THREE.Color()) as N,
  };
  private readonly cave: N = uniform(new THREE.Color());
  /** How much lamp light shows against the sky. Low at noon so lamps do not wash out the paint. */
  readonly lamp: N = uniform(1);
  /** How low the sun stands by day: 0 at noon and at night, 1 around dusk and dawn. The sky opens its full window with it. */
  readonly low: N = uniform(0);
  /** How much the clouds shade the land. Gone at night and under the Hush. */
  private readonly cloudy: N = uniform(1);
  private readonly fogRange: N = uniform(new THREE.Vector2(60, 128));
  private readonly spots: THREE.Vector4[];
  private readonly spotNodes: N;
  private shadowNode: N = null;
  private radius = 48;
  /** Points along one side of the shadow map. */
  private texels = 1;
  private readonly texel: N = uniform(1);
  /** 1 while there is a shadow map to look into, 0 where sky light alone has to do. */
  private readonly live: N = uniform(1);
  private readonly beat = new ShadowBeat();
  private readonly want = new THREE.Vector3();

  constructor(private readonly nodes: FrameNodes, roundLamps: number) {
    this.spots = Array.from({ length: roundLamps }, () => new THREE.Vector4(0, -1e4, 0, 0));
    this.spotNodes = roundLamps ? uniformArray(this.spots, "vec4") : null;
    this.sun.name = "toon-sun";
    this.sun.castShadow = true;
    this.sun.shadow.camera.layers.set(SHADOW_LAYER);
  }

  /**
   * Every tier has the shadow lookup in its shaders, also one without shadows: the player may raise the quality later, and
   * new shaders would stall play. Only how wide the filter reaches stays as it was built.
   */
  setQuality(q: QualityProfile): void {
    this.radius = Math.max(8, q.shadowDistance);
    this.beat.fit(this.radius);
    const s = this.sun.shadow, c = s.camera, wide = this.beat.radius;
    c.left = c.bottom = -wide; c.right = c.top = wide;
    c.near = 1; c.far = wide * 2 + 180;
    c.updateProjectionMatrix();
    this.live.value = q.shadowMapSize > 0 ? 1 : 0;
    this.texels = Math.max(1, q.shadowMapSize);
    this.texel.value = 1 / this.texels;
    s.mapSize.set(this.texels, this.texels);
    s.bias = -0.0006; s.normalBias = 0;
    // three draws the map when it is told to. Also once without shadows: a resized map does not exist until it is written.
    s.autoUpdate = false; s.needsUpdate = true;
    if (!this.shadowNode) {
      (s as unknown as { filterNode: N }).filterNode = roundFilter(q.tier === "high" && !q.mobile ? 2 : 1, this.texel, this.live, this.beat);
      this.shadowNode = shadow(this.sun);
    }
  }
  get castsShadows(): boolean { return this.live.value > 0.5; }
  /** Gives the map back while another style is on screen. three gives it its size again before it draws into it. */
  sleep(): void { this.sun.shadow.map?.setSize(1, 1); this.renew(); }
  /** The next frame draws the map, whatever is in it. */
  renew(): void { this.sun.shadow.needsUpdate = true; this.beat.renew(); }

  /** `viewDistance` is the live one, which is shorter while land is still missing. */
  update(frame: FrameView, viewDistance: number): void {
    const phase = ((frame.dayPhase % 1) + 1) % 1;
    let i = 0;
    while (i < HOURS.length - 2 && HOURS[i + 1].at <= phase) i++;
    const k = Math.min(1, Math.max(0, (phase - HOURS[i].at) / (HOURS[i + 1].at - HOURS[i].at)));
    // The Hush drains the sky and what the sky lights, never what a lamp lights.
    const drained = hushCoverAt(frame.hush), hush = Math.min(1, frame.hush) * 0.75;
    for (const name of SWATCHES) {
      const c = this.tint[name].value as THREE.Color;
      c.copy(parsed[i][name]).lerp(parsed[i + 1][name], k);
      if (name === "horizon" || name === "haze" || name === "zenith" || name === "glow") {
        if (frame.underwater) c.lerp(DEEP_WATER, 0.92).multiplyScalar(0.35 + 0.65 * frame.daylight);
        c.lerp(HUSHED[name], drained);
      } else {
        if (name === "light" || name === "mid" || name === "deep") c.lerp(HUSH_STEPS[name], drained * 0.8);
        c.multiplyScalar(1 - hush * 0.6);
        if (frame.underwater) c.multiply(SUNK);
      }
    }
    (this.cave.value as THREE.Color).copy(CAVE).multiplyScalar(1 - hush * 0.35);
    if (frame.underwater) (this.cave.value as THREE.Color).multiply(SUNK);
    const hour = HOURS[i].lamp + (HOURS[i + 1].lamp - HOURS[i].lamp) * k; this.lamp.value = CAVE_LAMP + (hour - CAVE_LAMP) * (cameraOpen.value as number);
    this.low.value = over(frame.sunDir.y, 0.5, 0.2) * over(frame.daylight, 0.1, 0.42);
    this.cloudy.value = Math.min(1, Math.max(0, frame.daylight * 1.4 - 0.4)) * (1 - Math.min(1, frame.hush));
    const end = frame.underwater ? 22 : viewDistance;
    this.fogRange.value.set(frame.underwater ? 1 : end * 0.42, end);
  }

  /**
   * Aims the sun and says what has to be in the shadow map, or null when the picture in it will do. `land` is a
   * `landStamp` of the casters.
   */
  follow(frame: FrameView, land: number): { center: THREE.Vector3; radius: number; direction: THREE.Vector3 } | null {
    if (!this.castsShadows) return null;
    const { beat, sun, want } = this, cam = frame.camera, ahead = this.radius * 0.62;
    // three draws the map in the middle of the main pass, and only when something on screen looks into it. If nothing did,
    // the picture that was due is still due.
    if (sun.shadow.needsUpdate) beat.renew();
    want.set(cam.x - Math.sin(cam.yaw) * ahead, cam.y, cam.z - Math.cos(cam.yaw) * ahead);
    if (!beat.due(frame, want, frame.sunDir, this.texels, this.radius, land)) return null;
    sun.target.position.copy(beat.center);
    sun.position.copy(beat.center).addScaledVector(beat.light, beat.radius + 90);
    sun.target.updateMatrixWorld(); sun.updateMatrixWorld();
    sun.shadow.needsUpdate = true;
    return { center: beat.center, radius: beat.radius, direction: beat.light };
  }

  /** Toward the sun or moon, shorter as its light dies: for metal, beads and cut glass, whose steps follow its direction. */
  get aim(): N { return this.nodes.sunDir.mul(keyLight(this.nodes)); }

  /** Sun visibility guessed from sky light alone, for thin or tiny things that need no shadow lookup. */
  openSky(sky: N): N { return smoothstep(0.55, 0.85, sky); }

  /** Sun visibility at the fragment, 0..1. Outside the map, and without one, sky light stands in for it. */
  visibility(worldPosition: N, faceNormal: N, sky: N): N {
    const open = this.openSky(sky);
    // Lift the sample point off the surface; facets are flat, so this alone stops self shadowing.
    return min(this.shadowNode.context({ shadowPositionWorld: worldPosition.add(faceNormal.mul(0.045)) }), open);
  }

  /** Cool reflected sky across a cast shadow. Leave light from torches and lamps intact. */
  castTint(seen: N, sky: N): N {
    const cast = smoothstep(0.69, 0.19, seen).mul(smoothstep(0.24, 0.82, sky)).mul(this.nodes.daylight);
    return mix(vec3(1), vec3(0.58, 0.7, 0.93), cast);
  }

  /** The last strip of full light before a cast shadow, cut on both sides, on faces the sun falls on squarely. `seen` comes from `visibility`. */
  shadowEdge(seen: N, normal: N): N {
    const w = clamp(fwidth(seen).mul(0.75), 0.02, 0.4);
    return smoothstep(float(0.8).add(w), float(0.8).sub(w), seen).mul(smoothstep(0.02, 0.1, seen)).mul(smoothstep(0.4, 0.2, w)).mul(smoothstep(0.35, 0.5, dot(normal, this.nodes.sunDir))).mul(this.nodes.daylight);
  }

  /**
   * Occlusion in corners deepens the tone the way glaze gathers in a corner, without an edge, and stays out of the ramp.
   * Fed into the ramp it would cut a dark triangle into every inner corner.
   */
  contact(ao: N): N { return smoothstep(0.86, 0.3, ao).mul(0.46); }

  /** Everything that reaches a point from the sky, as one 0..1 number. */
  energy(normal: N, visible: N, sky: N, wobble: N): N {
    // A low sun only strokes the ground. A painter lights it all the same, up to the hard edge of every long shadow.
    const direct = min(clamp(dot(normal, this.nodes.sunDir.add(vec3(0, this.low.mul(0.55), 0))).mul(1.3), 0, 1), visible);
    const open = clamp(sky.mul(1.3), 0, 1).mul(normal.y.mul(0.13).add(0.29));
    // By the time the light changes sides nothing of it is left here either, or the deepest step would jump under a tree.
    return direct.mul(smoothstep(0, 0.25, keyLight(this.nodes))).mul(0.62).add(open).add(wobble.mul(0.07));
  }

  steps(energy: N, soft: N | number = 0): Steps {
    const w = clamp(fwidth(energy).mul(0.75), 0.002, 0.05).add(soft).toVar();
    // Only sky light decides the deepest step, and it comes from the corners of a face. A hard cut would show the two
    // triangles the face is made of, so this one runs.
    const mid = smoothstep(float(DEEP_TO_MID).sub(w).sub(0.07), float(DEEP_TO_MID).add(w).add(0.07), energy);
    // While sun and moon change places the lightest step pales into the middle one. Nothing then tells from where it came.
    const light = smoothstep(float(MID_TO_LIGHT).sub(w), float(MID_TO_LIGHT).add(w), energy).mul(keyLight(this.nodes));
    return { mid, light, level: mid.add(light).toVar() };
  }

  /**
   * Tint of a step under the current sky. Where no sky reaches, rock has its own faint light that knows no hour, so a
   * cave looks the same at noon and at midnight.
   */
  skyTint(s: Steps, sky: N): N { return mix(this.cave, mix(mix(this.tint.deep, this.tint.mid, s.mid), this.tint.light, s.light), smoothstep(0, 0.3, sky)); }

  /**
   * The same tint as a warm pigment answers it. Blue moonlight straight on gold comes out green, and a field of gold
   * would change its colour family every night, so part of the hue is dropped there. The blue shade of a low sun does the
   * same to red sand, which would turn nearly black in it, so red paint also gets a little more of that light, under open
   * sky only: a cave looks the same at every hour. Light from high up is nearly neutral and stays.
   */
  warmTint(tint: N, pigment: N, sky: N): N {
    const warm = smoothstep(0.12, 0.75, pigment.x.sub(pigment.z).div(pigment.x.add(pigment.z).add(0.02)));
    const red = smoothstep(0.35, 0.72, pigment.x.sub(pigment.y).div(pigment.x.add(pigment.y).add(0.02)));
    return mix(tint, vec3(1.22, 0.98, 0.74).mul(dot(tint, vec3(0.3, 0.59, 0.11))), warm.mul(0.62).mul(max(this.nodes.daylight.oneMinus().mul(0.85).add(0.15), this.low.mul(0.9)))).mul(red.mul(this.low).mul(smoothstep(0.1, 0.6, sky)).mul(1.45).add(1));
  }

  /**
   * What a low sun makes of a paint: its light is stronger than the pigment and lies on it like a film of apricot, so
   * moss and slate glow as rust does. Goes over the light step only.
   */
  gild(color: N, lit: N): N { return color.mul(lit.mul(this.low).mul(0.14).add(1)).add(vec3(0.2, 0.084, 0.016).mul(lit.mul(this.low))); }

  /**
   * With the sun low the whole sky is a window, and like any window it throws its colours on the floor. All that lies in
   * shade under open sky takes its violet, and broad pools lean a little to ember. Only a little: they must never pass for
   * the shadow of a thing. The three covers are 0 or 1. Returns the light, how much of it there is, and how warm the pane is.
   */
  window(steps: Steps, sky: N, cool: N, rose: N, gold: N): { pane: N; share: N; warm: N } {
    const warm = max(cool.mul(0.3), max(rose.mul(0.62), gold)).toVar();
    return { warm, pane: mix(PANES_ON_LAND[0], PANES_ON_LAND[1], warm.mul(PANE_LEAN)).mul(steps.mid.mul(0.45).add(0.55)).toVar(), share: warm.mul(0.12).add(0.5).mul(this.low).mul(steps.light.oneMinus()).mul(smoothstep(0.55, 0.95, sky)).toVar() };
  }

  /** The lamps nearest to the player, for round pools. Everything else still glows through block light. */
  setLamps(lamps: readonly { x: number; y: number; z: number; r: number; g: number; b: number }[], x: number, y: number, z: number): void {
    const far = (l: { x: number; y: number; z: number }) => (l.x - x) ** 2 + (l.y - y) ** 2 + (l.z - z) ** 2;
    const near = lamps.length > this.spots.length ? [...lamps].sort((a, b) => far(a) - far(b)) : lamps;
    this.spots.forEach((s, i) => { const l = near[i]; if (l) s.set(l.x, l.y, l.z, Math.max(l.r, l.g, l.b)); else s.set(0, -1e4, 0, 0); });
  }

  /**
   * Block light spreads in steps from cell to cell, so its contours are diamonds. Where a known lamp is close, trade
   * them for a true circle, and keep block light only as the judge of what the lamp can reach.
   */
  private roundLamp(peak: N, at: N): N {
    const best = float(0).toVar();
    Loop(this.spots.length, ({ i }: { i: N }) => {
      const s = this.spotNodes.element(i);
      best.assign(max(best, s.w.sub(at.sub(s.xyz).length().div(15))));
    });
    const reached = peak.oneMinus().div(1.5).oneMinus().sub(smoothstep(0.12, 0, peak).mul(0.4));
    return max(peak, min(best, reached));
  }

  /**
   * Lamp light also lands in steps, see LAMP_STEPS. `level` picks the step of the pour; `color` is what to multiply it with.
   * The wobble bends their edges, which would otherwise follow the diamond shape of block light.
   */
  lampPools(blockLight: N, wobble: N, place: N | null = null): { level: N; color: N; strength: N } {
    const peak = max(max(blockLight.x, blockLight.y), blockLight.z).toVar();
    const round = place && this.spots.length ? this.roundLamp(peak, place) : peak;
    const e = round.add(wobble.mul(0.13).mul(smoothstep(0.02, 0.2, peak))).toVar();
    // A brush leaves an edge that is a little soft from close by as well.
    const w = clamp(fwidth(e).mul(0.75), 0.006, 0.05);
    const cave = cameraOpen.oneMinus().toVar();
    const step = LAMP_STEPS.map((s, i) => { const cut = mix(float(s.open), float(s.cave), cave), soft = i ? w : float(LAMP_FADE); return smoothstep(cut.sub(soft), cut.add(soft), e).toVar(); });
    // Flames share one colour in all styles, and so do springs; other cold lights keep their own.
    const own = springLit(blockLight).div(max(peak, 0.02)).toVar(), flame = smoothstep(0.15, 0.35, own.x.sub(own.z));
    const hue = mix(mix(own, rgb(LAMP_LIGHT), flame.mul(0.5)), vec3(1), mix(float(0.3), float(0.16), flame));
    // A flame is pale gold at its heart, amber around it and ends in ember: with one hue for all steps a camp was beige.
    // On the grey rock of a cave its outer steps are paler, or all of it would be brown.
    const tint = (k: number): N => mix(vec3(1), mix(FLAME_STEPS[k], CAVE_STEPS[k], cave), flame);
    const pools = LAMP_STEPS.map((s, k) => tint(k).mul(step[k].mul(mix(float(s.adds[0]), float(s.adds[1]), cave)))).reduce((sum, one) => sum.add(one));
    return { level: step[0].mul(0.45).add(step[1].mul(0.45)).add(step[2].mul(0.45)).add(step[3].mul(0.45)).toVar(), color: hue.mul(pools).mul(this.lamp).toVar(), strength: peak.mul(this.lamp).toVar() };
  }

  /**
   * Shade of the drifting clouds: 0 in the sun, 1 under a cloud. Flat shapes with one clean edge, many blocks wide.
   * They darken a pour by half a step, never by a whole one, so nobody mistakes them for the shadow of a thing.
   */
  clouds(tap: (at: N) => N, at: N, blocksPerPixel: N): N {
    const n = tap(at.add(vec2(this.nodes.time.mul(-0.9), this.nodes.time.mul(0.34)))), w = clamp(blocksPerPixel.mul(0.03), 0.004, 0.06);
    return smoothstep(float(0.66).sub(w), float(0.66).add(w), n.x).mul(this.cloudy);
  }

  /** The Hush in broad flat bands with a soft edge. They depend on the direction alone, so far land and sky always agree. */
  hushGlaze(dir: N): N {
    const h = max(dir.y, 0).mul(9).toVar(), band = floor(h).add(smoothstep(0.7, 1, fract(h))).div(9);
    return hushSky(this.nodes, dir, band);
  }

  /** The sky behind a direction, see sky.ts. Set once the marks are painted, before any material is made. */
  backdrop: Backdrop = () => this.tint.horizon;

  /**
   * Distance haze. Land fades into the very sky that stands behind it, so it ends without an outline and never as a pale
   * ghost. On the way there it takes the deeper tone of the middle sky, as far hills do, and only that one: bands and
   * clouds stay behind it, for a tree with the lines of the sky in it looks like glass. `sky` and `lamp` (strongest channel) are
   * the light on the thing itself. How far one sees, the Hush and the air of caves are shared by all styles: core/hush.ts.
   */
  fog(color: N, worldPosition: N, sky: N, lamp: N): N {
    const n = this.nodes, away = worldPosition.sub(n.cameraPos).toVar(), d = away.length().toVar(), own = smoothstep(this.fogRange.x, this.fogRange.y, d).toVar();
    const wet = step(0.5, n.underwater).toVar(), ground = overGround(n, worldPosition).toVar(), air = airShare(n, d, own, lamp, ground, sky).toVar(), share = mix(air, waterKeep(d).oneMinus(), wet).toVar(), shows = skyShows(n, air, ground).toVar(), out = vec3(color).toVar();
    If(share.greaterThan(0.004), () => {
      const dir = away.div(max(d, 1e-3)).toVar(), h = max(dir.y, 0).toVar(), half = mix(this.tint.haze, this.tint.zenith, 0.5);
      const far = mix(mix(mix(this.tint.horizon, this.tint.haze, smoothstep(0, 0.16, h).mul(0.25).add(0.75)), mix(half, this.tint.zenith, smoothstep(0.4, 0.7, h)), smoothstep(0.16, 0.36, h)), this.hushGlaze(dir), hushCover(n)).toVar();
      // The sky itself only where the land ends, and there on phones as well: faded land must not cut its shape out of it.
      If(shows.greaterThan(0.004).and(wet.lessThan(0.5)), () => { far.assign(mix(far, this.backdrop(dir, true), shows)); });
      const deeper = mix(float(0.86), float(1), smoothstep(0.55, 0.98, share)).toVar();
      far.assign(mix(caveAir(n), far.mul(deeper), skyBehind(sky)));
      // Under water everything first loses its red, then stands in three flat steps of blue, each deeper than the one before.
      const step3 = smoothstep(4, 5, d).add(smoothstep(9, 11, d)).add(smoothstep(16, 19, d)).div(3), blue = this.tint.horizon.mul(mix(vec3(0.72, 1.16, 1.12), vec3(0.42, 0.62, 0.84), step3));
      out.assign(mix(color.mul(mix(vec3(1), vec3(0.62, 1, 1.08), wet.mul(smoothstep(0.8, 4, d)))), mix(far, blue, wet), share));
    });
    return out;
  }
}

/** World normal to the view-space normal three expects on a material. */
export const viewNormal = (world: N): N => normalize(cameraViewMatrix.mul(vec4(world, 0)).xyz);

/**
 * A bare node material. three's shadow pass only checks `map !== null`, so `map` has to exist and be null.
 * One pass only: three would draw a see-through double-sided material twice by flipping its side, and every flip
 * throws the pipeline away and builds it again, in every frame.
 */
export function bareMaterial(name: string): THREE.NodeMaterial {
  const m = new THREE.NodeMaterial();
  m.name = name;
  m.forceSinglePass = true;
  (m as unknown as { map: null }).map = null;
  return m;
}
