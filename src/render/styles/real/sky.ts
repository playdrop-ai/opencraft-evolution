/** Sun, moon, sky dome, clouds and the numbers every light in the style is built from. */
import * as THREE from "three/webgpu";
import { If, Fn, abs, dot, exp, float, floor, fract, length, max, min, mix, normalize, pow, sign, smoothstep, sqrt, step, texture, uniform, vec2, vec3, hash33, ivec3 } from "./tsl";
import type { FrameView, Vec3 } from "../../../contract";
import type { N, RenderContext } from "../../types";
import { sunAtOf, sunSideAt } from "../../core/evening";
import { cloudCover, cloudDrift } from "../../core/sky-rule";
import { CloudMaps, LAYER_BLOCKS, cutFor, heapField, type CloudLight } from "./clouds";
import { SKY_COLS, SKY_ROWS, SKY_WIDTH, lightAtGround, skyIrradiance, solveSkyRows } from "./atmosphere";

/**
 * Strength of sunlight above the air. Everything by day is measured against it: 128 000 lux there, so one unit is about
 * 730 lux. A lamp gives 72 at one metre, and the full moon 1: far more than the true millionth of a sun, but a hundred
 * and fifty times less than one, and the camera opens up for the rest.
 */
export const SUN_POWER = 176;
const MOON_POWER = 0.9;
/** Share of the sun on flat ground that thin cloud, dust and the high haze spread over the whole sky, without colour. */
const VEIL = 0.055;
/** How much of its blue the light from the sky loses on the ground by day. */
const CALM = 0.78;
/** One look through the air misses the light that is scattered many times; measured clear skies are brighter by this. */
const DEEPER = 1.65;
/** Faint light of a clear night with no moon, so caves differ from open ground even then. */
const NIGHT_GLOW = [0.0042, 0.0068, 0.0128];
/** The night sky itself, low over the land and overhead: a clear step of blue, so that hills and clouds stand dark before it. */
const NIGHT_LOW = [0.0062, 0.0165, 0.036], NIGHT_HIGH = [0.0012, 0.0042, 0.0145];
const ROWS_PER_FRAME = 4;

/** Light on open ground, in units of light, for which the camera of a clear night is set, and the exposure it has then. */
const NIGHT_LEVEL = 0.62, NIGHT_EXPOSURE = 1.15;
/**
 * Exposure for the light that falls on open ground, as a hand-held meter gives it: a grey card at noon comes out a little
 * over middle grey, by moonlight at less than a third of that. Films and eyes both let the evening go dark.
 */
export function exposureFor(level: number): number {
  const stops = Math.log2(Math.max(level, 0.05) / NIGHT_LEVEL), key = Math.min(1.5, Math.max(0.2, 0.21 + 0.155 * stops));
  return (key * Math.PI) / Math.max(level, 0.05);
}

export class Sky {
  readonly table: THREE.DataTexture;
  /** Toward the real sun, even at night when it is below the ground. */
  readonly sunDir = uniform(new THREE.Vector3(0, 1, 0));
  /** Toward whatever lights the scene: sun by day, moon by night. */
  readonly lightDir = uniform(new THREE.Vector3(0, 1, 0));
  /** Strength of that light, 0 where sun and moon change places: core/evening.ts. */
  readonly key = uniform(1);
  readonly lightColor = uniform(new THREE.Vector3());
  readonly up = uniform(new THREE.Vector3());
  readonly toward = uniform(new THREE.Vector3());
  readonly away = uniform(new THREE.Vector3());
  readonly eye = uniform(new THREE.Vector3());
  readonly night = uniform(0);
  /** The last light in the high air, between sunset and dark: 0 to 1. The Hush climbs before it. */
  readonly afterglow = uniform(0);
  /** How far the evening has come while the sun still stands: 0 to 1. */
  readonly evening = uniform(0);
  /** Light arriving on flat open ground, used to size bounce light and to steer exposure. */
  readonly ground = uniform(new THREE.Vector3());
  /** How much of its blue the light of the shade has lost, 0 to 1. */
  readonly calm = uniform(0);
  /** Exposure that fits the light of this hour in the open, and how much brighter that light is than a moonlit night. */
  readonly exposure = uniform(1);
  readonly unit = uniform(1);
  /** What the camera takes for white: the colour of the light in the open, partly forgiven. */
  readonly white = uniform(new THREE.Vector3(1, 1, 1));
  /** Even white light from clouds and dust, as radiance. Clear air alone would light shadows far too blue. */
  readonly veil = uniform(new THREE.Vector3());
  /** How far a lid of cloud has closed the sky, 0 to 1. Nothing in the game asks for it yet; whoever makes weather sets the wish. */
  readonly overcast = uniform(0);
  overcastWish = 0;
  /** Light of that lid on flat ground. */
  readonly lid = uniform(new THREE.Vector3());
  /** Direction last used for lighting, for shadow caching. */
  readonly lightVector = new THREE.Vector3(0, 1, 0);

  private readonly solved = new Float32Array(SKY_WIDTH * SKY_ROWS * 4);
  private readonly shown = new Float32Array(SKY_WIDTH * SKY_ROWS * 4);
  private readonly half = new Uint16Array(SKY_WIDTH * SKY_ROWS * 4);
  private row = 0;
  private solving = 9;
  private settled = false;
  private readonly gleam = { up: new THREE.Vector3(), toward: new THREE.Vector3(), away: new THREE.Vector3() };
  private readonly wish = { up: new THREE.Vector3(), toward: new THREE.Vector3(), away: new THREE.Vector3() };

  /** The clouds of the whole sky, painted in rest. */
  readonly maps: CloudMaps;

  constructor(ctx: RenderContext, readonly noise: THREE.DataTexture) {
    this.table = new THREE.DataTexture(this.half, SKY_WIDTH, SKY_ROWS, THREE.RGBAFormat, THREE.HalfFloatType);
    this.table.name = "real-sky"; this.table.magFilter = this.table.minFilter = THREE.LinearFilter;
    this.table.wrapS = this.table.wrapT = THREE.ClampToEdgeWrapping; this.table.needsUpdate = true;
    this.maps = new CloudMaps(ctx, noise, this.lightVector, this.cloudLight);
  }

  update(frame: FrameView): void {
    const side = sunSideAt(frame.dayPhase), moon = side < 0; this.key.value = Math.abs(side);
    // The clock's noon stands almost overhead: every roof equally bright, every wall equally dark. Here the arc leans over the
    // further it climbs, so the three sides of a block always get three different lights. Dawn and dusk stay where they are.
    const lean = (v: THREE.Vector3, s: Vec3): THREE.Vector3 => v.set(s.x + 0.32 * Math.max(0, s.y), s.y, s.z + 0.36 * Math.max(0, s.y)).normalize();
    const light = lean(this.lightVector, frame.sunDir), sun = lean(this.sunDir.value, sunAtOf(frame.dayPhase));
    this.lightDir.value.copy(light);
    const sin = Math.max(-0.35, sun.y);
    // A jump in time (loading, sleeping) solves the whole sky at once; otherwise a few rows a frame.
    if (Math.abs(sin - this.solving) > 0.03) {
      solveSkyRows(this.solved, sin, 0, SKY_ROWS); this.solving = sin; this.row = 0; this.settled = false; this.measure(sin);
    } else {
      if (this.row === 0 && Math.abs(sin - this.solving) > 0.0008) { this.solving = sin; this.row = 0.5; }
      if (this.row > 0) {
        const from = Math.floor(this.row), to = Math.min(SKY_ROWS, from + ROWS_PER_FRAME);
        solveSkyRows(this.solved, this.solving, from, to); this.row = to;
        if (to === SKY_ROWS) { this.row = 0; this.measure(this.solving); }
      }
    }
    // Glide toward the newest solution so that no step is ever seen.
    const k = this.settled ? Math.min(1, frame.dt * 3) : 1;
    for (let i = 0; i < this.shown.length; i++) this.shown[i] += (this.solved[i] - this.shown[i]) * k;
    for (let i = 0; i < this.shown.length; i++) this.half[i] = THREE.DataUtils.toHalfFloat(Math.min(4000, this.shown[i]));
    this.table.needsUpdate = true;
    this.gleam.up.lerp(this.wish.up, k); this.gleam.toward.lerp(this.wish.toward, k); this.gleam.away.lerp(this.wish.away, k);
    this.settled = true;

    const c = lightAtGround(light.y), h = frame.hush, over = this.overcast.value += (this.overcastWish - this.overcast.value) * k, thin = 1 - 0.985 * smooth(0, 0.8, over);
    const p = (moon ? MOON_POWER : SUN_POWER) * this.key.value * (1 - 0.45 * h) * thin;
    // Moonlight is sunlight off grey rock, but eyes and cameras set for lamps see it blue. The Hush takes the green out of it first.
    if (moon) this.lightColor.value.set(c[0] * p * 0.8, c[1] * p * (0.93 - 0.16 * h), c[2] * p * 1.16); else this.lightColor.value.set(c[0] * p, c[1] * p, c[2] * p);
    const veil = this.veil.value.copy(this.lightColor.value).multiplyScalar(Math.max(0.12, light.y) * VEIL); veil.z *= 1.04;
    this.up.value.copy(this.gleam.up).add(veil); this.toward.value.copy(this.gleam.toward).addScaledVector(veil, 0.6); this.away.value.copy(this.gleam.away).addScaledVector(veil, 0.45);
    // Between sunset and moonrise nothing shines directly. The high air still does, for longer than one scattering of light
    // can tell: blue from above, and a last warmth from where the sun went down.
    const gloaming = this.afterglow.value = Math.exp(-(((sun.y + 0.045) / (sun.y < -0.045 ? 0.15 : 0.085)) ** 2));
    this.up.value.x += 0.5 * gloaming; this.up.value.y += 0.78 * gloaming; this.up.value.z += 1.5 * gloaming;
    this.toward.value.x += 1 * gloaming; this.toward.value.y += 0.82 * gloaming; this.toward.value.z += 0.95 * gloaming;
    this.away.value.x += 0.27 * gloaming; this.away.value.y += 0.44 * gloaming; this.away.value.z += 0.88 * gloaming;
    // A closed sky of cloud sends down a sixth of what the sun and the blue sky would, white and from all sides.
    const lid = this.lid.value.set(1, 1.015, 1.03).multiplyScalar(over * (moon ? MOON_POWER : SUN_POWER) * this.key.value * Math.max(0.02, light.y) * 0.17), rest = 1 - 0.9 * over;
    this.up.value.multiplyScalar(rest).add(lid); for (const v of [this.toward.value, this.away.value]) v.multiplyScalar(rest).addScaledVector(lid, 0.4);
    for (const v of [this.up.value, this.toward.value, this.away.value]) { v.x = v.x * (1 - 0.3 * h) + 0.03 * h * h; v.y = v.y * (1 - 0.45 * h) + 0.0195 * h * h; v.z = v.z * (1 - 0.25 * h) + 0.054 * h * h; }
    // Eyes and cameras take the light of the shade for white, more of it the more shade they see. The sky itself stays as blue as it is;
    // what it sheds on the ground loses half of its blue by day, and none of it when the blue is all there is, after sunset.
    const calm = this.calm.value = CALM * smooth(0.02, 0.3, sun.y);
    for (const v of [this.up.value, this.toward.value, this.away.value]) { const l = 0.2126 * v.x + 0.7152 * v.y + 0.0722 * v.z; v.set(v.x + (l * 1.02 - v.x) * calm, v.y + (l - v.y) * calm, v.z + (l * 0.96 - v.z) * calm); }
    veil.multiplyScalar(1 / Math.PI); veil.x += 0.15 * gloaming; veil.y += 0.24 * gloaming; veil.z += 0.46 * gloaming;
    this.evening.value = smooth(0.34, 0.14, sun.y) * smooth(-0.12, -0.02, sun.y);
    this.night.value = smooth(0.02, -0.16, sun.y);
    this.eye.value.set(frame.camera.x, frame.camera.y, frame.camera.z);
    const g = this.ground.value.copy(this.lightColor.value).multiplyScalar(Math.max(0, light.y)); g.add(this.up.value);
    const level = 0.2126 * g.x + 0.7152 * g.y + 0.0722 * g.z;
    this.exposure.value = exposureFor(level); this.unit.value = Math.max(1, NIGHT_EXPOSURE / this.exposure.value);
    // At noon a white card is white. The lower the sun, the more of its gold stays, and the blue hour stays blue.
    const night = this.night.value as number, forgive = (0.8 - 0.45 * smooth(0.5, 0.05, sun.y)) * (1 - 0.6 * night), w = (v: number): number => Math.min(1.7, Math.max(0.6, (level / Math.max(v, 1e-4)) ** forgive));
    this.white.value.set(w(g.x), w(g.y), w(g.z)); this.white.value.multiplyScalar(1 / (0.2126 * this.white.value.x + 0.7152 * this.white.value.y + 0.0722 * this.white.value.z));
  }

  private measure(sin: number): void {
    const e = skyIrradiance(this.solved, sin);
    const put = (v: THREE.Vector3, c: number[], w: number) => v.set(c[0] * SUN_POWER * DEEPER + NIGHT_GLOW[0] * w, c[1] * SUN_POWER * DEEPER + NIGHT_GLOW[1] * w, c[2] * SUN_POWER * DEEPER + NIGHT_GLOW[2] * w);
    put(this.wish.up, e.up, 13); put(this.wish.toward, e.toward, 8); put(this.wish.away, e.away, 6);
  }

  /** Clear sky in a direction, without the sun's disc or clouds. Smooth, so it also serves haze and reflections. */
  readonly clear = Fn(([dir]: [N]) => {
    const flat = normalize(vec2(dir.x, dir.z).add(1e-5)), sunFlat = normalize(vec2(this.sunDir.x, this.sunDir.z).add(1e-5));
    // Straight up there is no left and right of the sun, so all sides grow into one there.
    const u = mix(sqrt(max(dot(flat, sunFlat).oneMinus().mul(0.5), 0)), float(Math.SQRT1_2), smoothstep(0.93, 0.998, dir.y)), v = sign(dir.y).mul(sqrt(abs(dir.y))).mul(0.5).add(0.5);
    const x = u.mul(SKY_COLS - 1).add(0.5).div(SKY_WIDTH);
    const ray: N = texture(this.table, vec2(x, v)).level(0).rgb, mie: N = texture(this.table, vec2(x.add(0.5), v)).level(0).rgb;
    const cos = dot(dir, this.sunDir), g = 0.78;
    const phase = cos.mul(cos).add(1).mul((1 - g * g) * 3 / (8 * Math.PI * (2 + g * g))).div(pow(max(cos.mul(-2 * g).add(1 + g * g), 1e-3), 1.5));
    const glow = mix(vec3(NIGHT_LOW[0], NIGHT_LOW[1], NIGHT_LOW[2]), vec3(NIGHT_HIGH[0], NIGHT_HIGH[1], NIGHT_HIGH[2]), smoothstep(0, 0.75, dir.y.max(0).sqrt()));
    // The same last light that `update` lets fall on the land has to stand in the sky, or it goes black while the ground is lit.
    const west = dot(flat, sunFlat).mul(0.5).add(0.5).toVar(), low = exp(dir.y.max(0).mul(-5)).mul(west.mul(west));
    const last = mix(vec3(0.1, 0.19, 0.42), vec3(0.95, 0.48, 0.22), low).mul(this.afterglow);
    // Dust and thin cloud lie low: they whiten the sky toward the horizon and leave the blue overhead.
    const pale = this.veil.mul(pow(dir.y.max(0).oneMinus(), 3).mul(0.6).add(0.3)), lid = this.lid.mul(dir.y.max(0).mul(2).add(1).div(3 * Math.PI).mul(9 / 7));
    // Light that comes in flat has been scattered so often that it is nearly white again, and gains nothing more.
    const flatly = exp(dir.y.max(0).mul(-7)).toVar(), grey = dot(ray, vec3(0.2126, 0.7152, 0.0722)).mul(vec3(1, 0.985, 1.12));
    return mix(ray, grey, flatly.mul(0.5)).mul(mix(float(DEEPER), float(1.2), flatly)).add(mie.mul(phase)).mul(SUN_POWER).add(glow).add(last).add(pale).mul(this.overcast.mul(0.97).oneMinus()).add(lid);
  });

  /** Sky just above the horizon stands in for everything below it: distant haze, never the bare ground of the planet. */
  haze(dir: N, lift: N): N { const y = max(dir.y, 0); return this.clear(normalize(vec3(dir.x, y.add(float(lift).mul(exp(y.mul(-12)))), dir.z))); }

  /** Sky as a light source: clear air plus the even part. */
  glow(dir: N): N { return this.clear(dir).add(this.veil.mul(this.overcast.oneMinus()).mul(0.5)); }

  /** Bright nets of light that moving water throws on whatever lies below it, 0..1. */
  net(at: N, time: N): N {
    const p = at.xz.add(at.y.mul(0.4)), one = (s: number, m: number): N => { const k: N = texture(this.noise, p.mul(s).add(vec2(time.mul(m), time.mul(-m * 0.7)))).level(0); return abs(k.r.sub(k.a)); };
    return pow(max(float(1).sub(min(one(0.071, 0.006).add(one(0.093, -0.005)), 1).mul(3.4)), 0), 5);
  }

  /** Share of direct light that passes the clouds over a ground point: the same heaps that stand in the sky. */
  readonly cloudShade = Fn(([world]: [N]) => {
    const at = world.xz.add(this.lightDir.xz.div(this.lightDir.y.max(0.2)).mul(world.y.negate().add(LAYER_BLOCKS + 50))).div(LAYER_BLOCKS).add(cloudDrift), cut = cutFor(cloudCover);
    return smoothstep(cut.add(0.02), cut.add(0.2), heapField(this.noise as unknown as N, at, float(1.6))).mul(0.6).oneMinus();
  });

  private readonly cloudLight = (): CloudLight => ({ lightDir: this.lightDir, lightColor: this.lightColor, up: this.up, ground: this.ground, night: this.night, haze: (dir) => this.haze(dir, float(0.025)) });
  /** Clouds along a ray, vec4(light, share of sky hidden). */
  clouds(dir: N): N { return this.maps.along(dir); }
  cloudsPlain(dir: N): N { return this.maps.along(dir); }

  /** The whole visible sky for the background and for sharp reflections. */
  readonly full = Fn(([dir, disc]: [N, N]) => {
    const base = this.haze(dir, 0.025).toVar();
    // Stars: one point per cell of a cube-like grid, faded near the horizon, denser along one pale band.
    const clearNight = smoothstep(0.55, 1, this.night).mul(smoothstep(0.02, 0.3, dir.y)).toVar();
    If(clearNight.greaterThan(0.004), () => {
      const band = exp(pow(dot(dir, vec3(0.48, 0.36, -0.8)), 2).mul(-22)).toVar(), dust: N = texture(this.noise, vec2(dot(dir, vec3(0.8, 0, 0.48)), dir.y).mul(0.9)).level(0);
      const grid = dir.mul(170), cell = floor(grid), chance = hash33(ivec3(cell.add(512))).x;
      const spark = smoothstep(0.42, 0.0, length(fract(grid).sub(0.5))).mul(step(band.mul(-0.006).add(0.989), chance)).mul(pow(fract(chance.mul(917)), 3).mul(3.2).add(0.4));
      base.addAssign(vec3(0.82, 0.9, 1).mul(spark).mul(clearNight).mul(0.24)); base.addAssign(vec3(0.62, 0.72, 1).mul(band).mul(dust.r.mul(dust.a).mul(1.6)).mul(clearNight).mul(0.02));
    });
    // The moon comes up where its light comes from, and as slowly.
    const lit = dot(dir, this.lightDir), sunSeen = dot(dir, this.sunDir), risen = this.night.mul(this.key);
    const face: N = texture(this.noise, vec2(dot(dir, vec3(0.3, 0, 0.95)), dir.y).mul(9)).level(0).r;
    base.addAssign(vec3(0.9, 0.95, 1).mul(smoothstep(0.999978, 0.999986, lit)).mul(risen).mul(face.mul(0.5).add(0.55)).mul(2.4).mul(disc));
    base.addAssign(vec3(0.5, 0.62, 0.9).mul(pow(max(lit, 0), 420).mul(0.022).add(pow(max(lit, 0), 24).mul(0.012)).add(pow(max(lit, 0), 5).mul(0.006))).mul(risen));
    const through = this.lightColor.mul(this.night.oneMinus());
    // The disc is as wide as the true one, half a degree and a little, darker toward its rim, and no brighter than the
    // picture can hold. Around it lies the light that fine dust throws nearly straight on.
    const off = max(sunSeen, 0).oneMinus().mul(2).sqrt().div(0.00465).toVar(), rim = sqrt(max(off.mul(off).oneMinus(), 0)).mul(0.6).add(0.4);
    base.addAssign(through.mul(smoothstep(1.06, 0.94, off).mul(rim).mul(20).add(exp(off.mul(-0.32)).mul(0.5)).add(exp(off.mul(-0.09)).mul(0.055))).mul(disc));
    const c = this.clouds(dir).toVar();
    return mix(base, c.xyz, c.w);
  });
}

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
