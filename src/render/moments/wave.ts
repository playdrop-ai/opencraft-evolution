/**
 * The wave of light that runs out over the land when a Waylamp burns again, and its small sister around a post lamp.
 * It lives in shared nodes, so all four styles show it at the same place in the same moment: `waveLight` is what land
 * and bodies receive (`nodes.pulse`), `waveClear` the metres of Hush it has pushed aside on the way to a surface,
 * `waveWake` what lamps and glowing plants answer, and `waveBend` the push that goes through grass and leaves.
 */
import * as THREE from "three/webgpu";
import type { N } from "../types";
import { Fn, If, dot, exp, float, floor, max, min, positionWorld, select, smoothstep, sqrt, step, uniform, vec3 } from "../core/tsl";
import { crest, cut, eyeAt, screenRay, stepped, warmth } from "./view";

/** Seconds the front of a Waylamp's wave runs, and how far. Past 90 m nothing shows through a Hush, so it ends beyond. */
export const WAVE_SECONDS = 4, WAVE_REACH = 124;
/** The same for a post lamp, which lights a camp and not a country. */
export const LAMP_SECONDS = 1.15, LAMP_REACH = 13;
/** Seconds the ground keeps the warmth after the front has gone. */
const REST = 3.2;
/** Metres behind the front that still glow brightly. A wave gets broader as it runs, so it stays a wave far away. */
const tail = (radius: number, big: boolean): number => (big ? 5 + radius * 0.16 : 1.6 + radius * 0.12);

const ease = (v: number): number => { const t = Math.min(1, Math.max(0, v)); return t * t * (3 - 2 * t); };
/** Metres the front has come after `t` seconds. It gathers speed: slow enough at the lamp to be seen leaving. */
export function waveRadius(t: number, great = true): number {
  const u = Math.min(1, Math.max(0, t / (great ? WAVE_SECONDS : LAMP_SECONDS)));
  return great ? WAVE_REACH * u ** 1.35 : LAMP_REACH * (1 - (1 - u) ** 2);
}
export interface WaveShape { radius: number; /** Brightness of the front. */ ring: number; /** Warmth left on the ground. */ glow: number; /** 0..1, how much of the Hush inside is gone. */ push: number }
/** Everything a wave is after `t` seconds. `calm` is for players who asked for less motion: a slow warmth, no front. */
export function waveAt(t: number, great = true, calm = false, out: WaveShape = { radius: 0, ring: 0, glow: 0, push: 0 }): WaveShape {
  const last = great ? WAVE_SECONDS : LAMP_SECONDS, u = t / last;
  const live = t >= 0 && t < last + REST;
  out.radius = live ? waveRadius(t, great) : 0;
  out.ring = live && t < last ? (1 - 0.45 * u) * ease((1 - u) * 5) * ease(t * 8) * (calm ? 0 : great ? 1 : 1.2) : 0;
  out.glow = live ? ease(t * 2.5) * (1 - ease((t - last * 0.8) / (REST + last * 0.2))) * (great ? 0.55 : 0.35) * (calm ? 0.7 : 1) : 0;
  out.push = live && great ? ease(t * 4) * (1 - ease((t - last) / (REST * 0.8))) : 0;
  return out;
}
/** Metres of the way from the eye to a surface that lie inside the wave. Plain version of the shader, for tests. */
export function clearedAt(metres: number, toCentre: readonly [number, number, number], ray: readonly [number, number, number], radius: number): number {
  const b = toCentre[0] * ray[0] + toCentre[1] * ray[1] + toCentre[2] * ray[2], c = toCentre[0] ** 2 + toCentre[1] ** 2 + toCentre[2] ** 2 - radius * radius, d = b * b - c;
  if (d <= 0) return 0;
  const h = Math.sqrt(d);
  return Math.max(0, Math.min(b + h, metres) - Math.max(b - h, 0));
}

/** Centre and radius; then front, warmth, push and tail. One pair for the Waylamp, one for the latest post lamp. */
const pair = (): { place: N; power: N } => ({ place: uniform(new THREE.Vector4(0, -1e4, 0, 0)), power: uniform(new THREE.Vector4(0, 0, 0, 1)) });
const great = pair(), small = pair();

/** 0..1 in the front of a wave at a world point, steep outside and trailing off inside. */
const front = (w: { place: N; power: N }, at: N): N => {
  const behind = w.place.w.sub(at.sub(w.place.xyz).mul(vec3(1, 0.7, 1)).length());
  return smoothstep(w.power.w.mul(-0.28), 0, behind).mul(exp(max(behind, 0).div(w.power.w).negate()));
};

/** Generate the wave shape once per shader language, even when dozens of actor
 * materials receive it. All uniforms stay at the call site. */
const waves = Fn(([place, power, post, strength, world, grain, tint, crestGain]: N[]) => {
  const great = { place, power }, small = { place: post, power: strength };
  const sum = float(0).toVar(), line = float(0).toVar();
  If(great.power.x.add(great.power.y).add(small.power.x).add(small.power.y).greaterThan(0.001), () => {
    const at = select(grain.x.greaterThan(0.5), floor(world.mul(grain.x).add(0.02)).add(0.5).div(max(grain.x, 1)), world).toVar();
    for (const w of [great, small]) {
      const away = at.sub(w.place.xyz).mul(vec3(1, 0.7, 1)).length().toVar(), inside = smoothstep(w.power.w.mul(-0.2), w.power.w, w.place.w.sub(away)), warm = w === great ? 34 : 7;
      const behind = w.place.w.sub(away), thick = w.place.w.mul(0.05).add(0.3);
      line.addAssign(smoothstep(0, thick.mul(0.2), behind).mul(smoothstep(thick, thick.mul(0.8), behind)).mul(w.power.x).mul(w === great ? 1 : 0.22));
      sum.addAssign(front(w, at).mul(w.power.x)); sum.addAssign(inside.mul(exp(away.div(-warm))).mul(w.power.y));
    }
  });
  return tint.mul(stepped(sum, grain.y).add(line.mul(crestGain)));
}).setLayout({ name: "lampWaves", type: "vec3", inputs: [
  { name: "place", type: "vec4" }, { name: "power", type: "vec4" }, { name: "post", type: "vec4" }, { name: "strength", type: "vec4" },
  { name: "world", type: "vec3" }, { name: "grain", type: "vec4" }, { name: "tint", type: "vec3" }, { name: "crestGain", type: "float" },
] });

/** vec3 linear light the waves throw on the surface under this fragment. */
export const waveLight: N = waves(great.place, great.power, small.place, small.power, positionWorld, cut, warmth, crest);

/** float: metres of the way to a surface `metres` away that a Waylamp's wave has swept clear. */
export const waveClear = (metres: N): N => {
  const to = great.place.xyz.sub(eyeAt), ray = screenRay(), b = dot(to, ray), d = b.mul(b).sub(dot(to, to)).add(great.place.w.mul(great.place.w));
  const h = sqrt(max(d, 0));
  return max(min(b.add(h), metres).sub(max(b.sub(h), 0)), 0).mul(step(0, d)).mul(great.power.z);
};

/** float 0..1: the front passes here now. Lamps that are out flicker up in it, glowing plants flare. */
export const waveWake = (at: N): N => max(front(great, at).mul(great.power.x), front(small, at).mul(small.power.x));

/** vec3 metres: the push of the front on something that sways at a world point. Works in vertex shaders. */
export const waveBend = (at: N): N => {
  const out = at.xz.sub(great.place.xz), away = out.length();
  const shove = front(great, at).mul(great.power.x).mul(0.34);
  return vec3(out.x, away.mul(-0.35), out.y).div(max(away, 1)).mul(shove);
};

interface Run { t: number; x: number; y: number; z: number }
/** Keeps the two waves and writes the uniforms. One great wave and one small one are enough: a newer one takes over. */
export class Waves {
  private readonly runs: { great: Run; small: Run } = { great: { t: -1, x: 0, y: 0, z: 0 }, small: { t: -1, x: 0, y: 0, z: 0 } };
  private readonly shape: WaveShape = { radius: 0, ring: 0, glow: 0, push: 0 };
  start(kind: "great" | "small", x: number, y: number, z: number): void { const r = this.runs[kind]; r.t = 0; r.x = x; r.y = y; r.z = z; }
  /** Seconds since the Waylamp was lit, or -1. */
  get greatFor(): number { return this.runs.great.t; }
  get centre(): Readonly<Run> { return this.runs.great; }
  step(dt: number, calm: boolean): void { this.advance(this.runs.great, great, true, dt, calm); this.advance(this.runs.small, small, false, dt, calm); }
  private advance(run: Run, nodes: { place: N; power: N }, big: boolean, dt: number, calm: boolean): void {
    if (run.t < 0) return;
    const s = waveAt(run.t, big, calm, this.shape);
    nodes.place.value.set(run.x, run.y, run.z, s.radius);
    nodes.power.value.set(s.ring, s.glow, s.push, tail(s.radius, big));
    run.t += dt;
    if (run.t > (big ? WAVE_SECONDS : LAMP_SECONDS) + REST) { run.t = -1; nodes.power.value.set(0, 0, 0, 1); }
  }
  stop(): void { for (const [r, n] of [[this.runs.great, great], [this.runs.small, small]] as const) { r.t = -1; n.power.value.set(0, 0, 0, 1); } }
}
