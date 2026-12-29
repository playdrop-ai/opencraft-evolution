/** Sun, moon, sky dome, clouds and the numbers every light in the style is built from. */
import * as THREE from "three/webgpu";
import { If, Fn, abs, clamp, cross, dot, exp, float, length, max, min, mix, normalize, pow, sign, smoothstep, sqrt, texture, uniform, vec2, vec3 } from "./tsl";
import type { FrameView, Vec3 } from "../../../contract";
import type { N, RenderContext } from "../../types";
import { sunAtOf, sunSideAt } from "../../core/evening";
import { cloudCover, cloudDrift } from "../../core/sky-rule";
import { CloudMaps, LAYER_BLOCKS, cutFor, heapField, type CloudLight } from "./clouds";
import { SKY_COLS, SKY_ROWS, SKY_WIDTH, lightAtGround, lightAtHeight, skyIrradiance, solveSkyRows } from "./atmosphere";
import { beyond, nightSky, temper } from "./heavens";

/**
 * Strength of sunlight above the air. Everything by day is measured against it: 128 000 lux there, so one unit is about
 * 730 lux. A lamp gives 72 at one metre, and the full moon 1: far more than the true millionth of a sun, but a hundred
 * and fifty times less than one, and the camera opens up for the rest.
 */
export const SUN_POWER = 176;
const MOON_POWER = 0.9;
/** Share of the sun on flat ground that thin cloud, dust and the high haze spread over the whole sky, without colour. */
const VEIL = 0.055;
/** How much of that veil hangs overhead, where it would grey the blue. The land gets 0.8 of it from everywhere, so `glow` adds what the eye is spared. */
const PALE = 0.22;
/** How much of its blue the light from the sky loses on the ground by day. */
const CALM = 0.78;
/** One look through the air misses the light that is scattered many times; measured clear skies are brighter by this. */
const DEEPER = 1.65;
/** Faint light of a clear night with no moon, so caves differ from open ground even then. */
const NIGHT_GLOW = [0.0042, 0.0068, 0.0128];
/** The night sky itself, low over the land and overhead: a clear step of blue, so that hills and clouds stand dark before it. */
const NIGHT_LOW = [0.0062, 0.0165, 0.036], NIGHT_HIGH = [0.0012, 0.0042, 0.0145];
/**
 * The land gets more light by night than that dome sheds, for eyes see more at night than cameras do. This is the rest, as even light from above. Rays that are followed
 * have to find it in the sky, or the shade around the player would be three times darker than the shade beyond the grid. (Flat ground sees the low part of the dome by 0.045.)
 */
const NIGHT_REST = NIGHT_GLOW.map((v, c) => (v * 13) / Math.PI - NIGHT_LOW[c] * 0.045 - NIGHT_HIGH[c] * 0.955);
/** Even light of the high air after sunset, as radiance. */
const LAST = [0.15, 0.24, 0.46];
/**
 * Brightness of open air, as the camera of the hour takes it, from which on the picture leads it back: about half of a white card. Around a low sun the air is
 * a dozen times brighter than any picture can show, and all of it came out white. The light that falls on the land knows nothing of this.
 */
const GLARE = 0.66;
/**
 * Half the width of sun and moon in radians, high up and at the horizon. Both are drawn larger than they are, the sun twice and the moon four times,
 * as eyes remember them. Neither may grow over 0.037: that far around the light the mirrored picture of water is left out for its own glint.
 */
const SUN_WIDE = [0.0088, 0.0125], MOON_WIDE = [0.0205, 0.026];
/** Kilometres to the floors of the clouds and to the ice above them, and how far the sun has sunk when the moon takes over their light. In between nothing shines on them. */
const CLOUDS_AT = 2.6, ICE_AT = 9, CLOUDS_TURN = -0.1;
const ROWS_PER_FRAME = 4;
/**
 * The picture that holds the sky is taller than the sky: metal keeps there what it mirrors (around.ts), and needs no picture of its own for it. One row between the two repeats
 * the last of the sky. The filter mixes neighbours, and the zenith would take on the colour of whatever lies behind it.
 */
export const SPARE_AT = SKY_ROWS + 1, SPARE_ROWS = 18, TABLE_ROWS = SPARE_AT + SPARE_ROWS;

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
  /** What the Hush leaves of the light of the sky, and what comes to it from all sides by night and in the Hush, as radiance. Only for light: the dome is drawn without. */
  private readonly keeps = uniform(new THREE.Vector3(1, 1, 1));
  private readonly murk = uniform(new THREE.Vector3());
  /** Direction last used for lighting, for shadow caching. */
  readonly lightVector = new THREE.Vector3(0, 1, 0);
  /** Toward what lights the clouds. They keep the sun a while after the land has lost it. */
  readonly cloudVector = new THREE.Vector3(0, 1, 0);
  /** Brightness at which the picture begins to lead the light of the air back. */
  readonly glare = uniform(1);
  /** What the eye sees of sun and moon: their light, and vec3(half width of the sun, of the moon, how far the sun outshines its own glow). */
  readonly sunLight = uniform(new THREE.Vector3());
  readonly moonLight = uniform(new THREE.Vector3());
  private readonly discs = uniform(new THREE.Vector3(SUN_WIDE[0], MOON_WIDE[0], 1));
  /** The hour as the clouds see it: `CloudLight`. */
  readonly cloudSun = uniform(new THREE.Vector3());
  readonly cloudShadow = uniform(new THREE.Vector3());
  private readonly ice = uniform(new THREE.Vector3());
  readonly ember = uniform(new THREE.Vector3());
  private readonly lift = uniform(0);
  /** Cosine and sine of the hour, by which the stars go round, and seconds, by which they twinkle. */
  private readonly turn = uniform(new THREE.Vector2(1, 0));
  private readonly time = uniform(0);

  private readonly solved = new Float32Array(SKY_WIDTH * SKY_ROWS * 4);
  private readonly shown = new Float32Array(SKY_WIDTH * SKY_ROWS * 4);
  private readonly half = new Uint16Array(SKY_WIDTH * TABLE_ROWS * 4);
  /** The rows behind the sky, as half floats. Whoever writes there marks `table`. */
  readonly spare = this.half.subarray(SPARE_AT * SKY_WIDTH * 4);
  private row = 0;
  private solving = 9;
  private settled = false;
  private readonly gleam = { up: new THREE.Vector3(), toward: new THREE.Vector3(), away: new THREE.Vector3() };
  private readonly wish = { up: new THREE.Vector3(), toward: new THREE.Vector3(), away: new THREE.Vector3() };

  /** The clouds of the whole sky, painted in rest. */
  readonly maps: CloudMaps;

  constructor(ctx: RenderContext, readonly noise: THREE.DataTexture) {
    this.table = new THREE.DataTexture(this.half, SKY_WIDTH, TABLE_ROWS, THREE.RGBAFormat, THREE.HalfFloatType);
    this.table.name = "real-sky"; this.table.magFilter = this.table.minFilter = THREE.LinearFilter;
    this.table.wrapS = this.table.wrapT = THREE.ClampToEdgeWrapping; this.table.needsUpdate = true;
    this.maps = new CloudMaps(ctx, noise, this.cloudVector, this.cloudLight);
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
    this.half.copyWithin(SKY_ROWS * SKY_WIDTH * 4, (SKY_ROWS - 1) * SKY_WIDTH * 4, SKY_ROWS * SKY_WIDTH * 4);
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
    const keeps = this.keeps.value.set(1 - 0.3 * h, 1 - 0.45 * h, 1 - 0.25 * h), murk = this.murk.value.set(0.03, 0.0195, 0.054).multiplyScalar(h * h);
    for (const v of [this.up.value, this.toward.value, this.away.value]) v.multiply(keeps).add(murk);
    // The last light of the evening stands in the dome already. `glow` finds half of it once more in the veil, and has to leave that out.
    const more = (c: number): number => NIGHT_REST[c] * rest - 0.5 * LAST[c] * gloaming * (1 - over);
    murk.multiplyScalar(1 / Math.PI); murk.x += more(0) * keeps.x; murk.y += more(1) * keeps.y; murk.z += more(2) * keeps.z;
    // Eyes and cameras take the light of the shade for white, more of it the more shade they see. The sky itself stays as blue as it is;
    // what it sheds on the ground loses half of its blue by day, and none of it when the blue is all there is, after sunset.
    const calm = this.calm.value = CALM * smooth(0.02, 0.3, sun.y), shade = this.cloudShadow.value.copy(this.up.value);
    for (const v of [this.up.value, this.toward.value, this.away.value]) { const l = 0.2126 * v.x + 0.7152 * v.y + 0.0722 * v.z; v.set(v.x + (l * 1.02 - v.x) * calm, v.y + (l - v.y) * calm, v.z + (l * 0.96 - v.z) * calm); }
    // Up there less of it has been lost: the shaded sides of clouds are blue against the gold of the lit ones.
    shade.lerp(this.up.value, 0.45);
    veil.multiplyScalar(1 / Math.PI); veil.x += LAST[0] * gloaming; veil.y += LAST[1] * gloaming; veil.z += LAST[2] * gloaming;
    this.evening.value = smooth(0.34, 0.14, sun.y) * smooth(-0.12, -0.02, sun.y);
    this.night.value = smooth(0.02, -0.16, sun.y);
    this.eye.value.set(frame.camera.x, frame.camera.y, frame.camera.z);
    const g = this.ground.value.copy(this.lightColor.value).multiplyScalar(Math.max(0, light.y)); g.add(this.up.value);
    const level = 0.2126 * g.x + 0.7152 * g.y + 0.0722 * g.z;
    this.exposure.value = exposureFor(level); this.unit.value = Math.max(1, NIGHT_EXPOSURE / this.exposure.value);
    // At noon a white card is white. The lower the sun, the more of its gold stays, and the blue hour stays blue.
    const night = this.night.value as number, forgive = (0.8 - 0.45 * smooth(0.5, 0.05, sun.y)) * (1 - 0.6 * night), w = (v: number): number => Math.min(1.7, Math.max(0.6, (level / Math.max(v, 1e-4)) ** forgive));
    this.white.value.set(w(g.x), w(g.y), w(g.z)); this.white.value.multiplyScalar(1 / (0.2126 * this.white.value.x + 0.7152 * this.white.value.y + 0.0722 * this.white.value.z));
    this.show(frame, sun, moon, thin * (1 - 0.45 * h));
  }

  /** What the eye sees of sun, moon, stars and clouds at this hour. None of it lights the land. `clear`: what overcast and Hush leave of direct light. */
  private show(frame: FrameView, sun: THREE.Vector3, moon: boolean, clear: number): void {
    const high = sun.y, shot = 1 / (this.exposure.value as number), hour = frame.dayPhase * Math.PI * 2;
    this.glare.value = GLARE * shot; this.turn.value.set(Math.cos(hour), Math.sin(hour)); this.time.value = (frame.time ?? 0) % 3600;
    // The air reddens both discs. A low sun is only a few times brighter than the glow around it, so it stands there as a coloured ball; a high one is white-hot.
    const hue = (sin: number, soft: number): number[] => { const c = lightAtGround(Math.max(0.012, sin)), most = Math.max(...c, 1e-6); return c.map((v) => (v / most) ** soft); };
    const s = hue(high, 0.7), m = hue(this.lightVector.y, 0.5), up = smooth(-0.03, 0.012, high) * clear * shot, risen = moon ? (this.night.value as number) * (this.key.value as number) * clear * shot : 0;
    this.sunLight.value.set(s[0], s[1], s[2]).multiplyScalar(up); this.moonLight.value.set(m[0] * 0.9, m[1] * 0.93, m[2] * 0.96).multiplyScalar(risen);
    const wide = (w: number[], from: number, sin: number): number => w[0] + (w[1] - w[0]) * smooth(from, 0, sin);
    this.discs.value.set(wide(SUN_WIDE, 0.3, high), wide(MOON_WIDE, 0.35, this.lightVector.y), 2.6 + 26 * smooth(0.05, 0.5, high));
    // Clouds stand high enough to see the sun after it has set here. It then shines on them from the side and a little from below, red, and dies before the moon takes over.
    const lit = high > CLOUDS_TURN, warm = 0.5 * smooth(0.3, 0.02, high);
    if (lit) this.cloudVector.set(sun.x, Math.max(-0.05, high), sun.z).normalize(); else this.cloudVector.copy(this.lightVector);
    // At the horizon one scattering of light leaves a pure red that no eye has ever seen. Some of it is given back to green and blue.
    const from = (v: THREE.Vector3, km: number, slow: number): THREE.Vector3 => {
      const c = lightAtHeight(km, high > 0 ? high : high * slow), l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      return v.set(c[0] + (l * 1.6 - c[0]) * warm, c[1] + (l * 0.9 - c[1]) * warm, c[2] + (l * 0.55 - c[2]) * warm).multiplyScalar(SUN_POWER * clear * smooth(CLOUDS_TURN, CLOUDS_TURN + 0.04, high));
    };
    if (lit) { from(this.cloudSun.value, CLOUDS_AT, 0.45); from(this.ice.value, ICE_AT, 0.5); }
    else { this.cloudSun.value.copy(this.lightColor.value).multiplyScalar(smooth(CLOUDS_TURN, CLOUDS_TURN - 0.07, high)); this.ice.value.copy(this.cloudSun.value); }
    this.ember.value.set(0.3, 0.135, 0.085).multiplyScalar(clear * Math.exp(-(((high + 0.035) / (high < -0.035 ? 0.07 : 0.09)) ** 2)));
    this.lift.value = 0.12 + 0.4 * Math.exp(-(((high + 0.03) / 0.13) ** 2));
  }

  private measure(sin: number): void {
    const e = skyIrradiance(this.solved, sin);
    const put = (v: THREE.Vector3, c: number[], w: number) => v.set(c[0] * SUN_POWER * DEEPER + NIGHT_GLOW[0] * w, c[1] * SUN_POWER * DEEPER + NIGHT_GLOW[1] * w, c[2] * SUN_POWER * DEEPER + NIGHT_GLOW[2] * w);
    put(this.wish.up, e.up, 13); put(this.wish.toward, e.toward, 8); put(this.wish.away, e.away, 6);
  }

  /** Clear air in a direction as bright as it is, without discs or clouds: what lights the land. */
  readonly air = Fn(([dir]: [N]) => {
    const flat = normalize(vec2(dir.x, dir.z).add(1e-5)), sunFlat = normalize(vec2(this.sunDir.x, this.sunDir.z).add(1e-5));
    // Straight up there is no left and right of the sun, so all sides grow into one there.
    const u = mix(sqrt(max(dot(flat, sunFlat).oneMinus().mul(0.5), 0)), float(Math.SQRT1_2), smoothstep(0.93, 0.998, dir.y)), v = sign(dir.y).mul(sqrt(abs(dir.y))).mul(0.5).add(0.5);
    const x = u.mul(SKY_COLS - 1).add(0.5).div(SKY_WIDTH), row = v.mul(SKY_ROWS / TABLE_ROWS);
    const ray: N = texture(this.table, vec2(x, row)).level(0).rgb, mie: N = texture(this.table, vec2(x.add(0.5), row)).level(0).rgb;
    const cos = dot(dir, this.sunDir), g = 0.78;
    const phase = cos.mul(cos).add(1).mul((1 - g * g) * 3 / (8 * Math.PI * (2 + g * g))).div(pow(max(cos.mul(-2 * g).add(1 + g * g), 1e-3), 1.5));
    const glow = mix(vec3(NIGHT_LOW[0], NIGHT_LOW[1], NIGHT_LOW[2]), vec3(NIGHT_HIGH[0], NIGHT_HIGH[1], NIGHT_HIGH[2]), smoothstep(0, 0.75, dir.y.max(0).sqrt()));
    // The same last light that `update` lets fall on the land has to stand in the sky, or it goes black while the ground is lit.
    const high = dir.y.max(0).toVar(), west = dot(flat, sunFlat).mul(0.5).add(0.5).toVar(), low = exp(high.mul(-5)).mul(west.mul(west));
    // Opposite the sunset the shadow of the planet itself climbs out of the horizon, slate blue, and over it lies a rose-coloured rim. Above the red in the west the air turns purple.
    const east = west.oneMinus().mul(west.oneMinus()).toVar(), edge = this.sunDir.y.negate().max(0).add(0.05).toVar(), night = smoothstep(edge.add(0.03), edge.sub(0.04), high).mul(east).mul(0.4).oneMinus();
    const rim = vec3(0.2, 0.085, 0.105).mul(bell(high.sub(edge).sub(0.07).div(0.06))).mul(east), purple = vec3(0.22, 0.08, 0.2).mul(bell(high.sub(0.42).div(0.2))).mul(west.mul(west));
    // The purple lights the land as well, by a twentieth of all this. The rest gives way by as much, so that the evening stays as bright as `up` has it.
    const last = mix(vec3(0.1, 0.19, 0.42), vec3(0.95, 0.48, 0.22), low).mul(night.mul(0.94)).add(rim).add(purple).mul(this.afterglow);
    // Dust and thin cloud lie low: they whiten the sky toward the horizon and leave the blue overhead.
    const pale = this.veil.mul(pow(high.oneMinus().max(0), 3).mul(0.6).add(PALE)), lid = this.lid.mul(high.mul(2).add(1).div(3 * Math.PI).mul(9 / 7));
    // Light that comes in flat has been scattered so often that it has lost much of its colour, and gains nothing more. It stays a cool white by day; the colours of a low sun outlast it.
    const flatly = exp(high.mul(-7)).toVar(), grey = dot(ray, vec3(0.2126, 0.7152, 0.0722)).mul(vec3(0.94, 0.99, 1.16)), dusk = smoothstep(0.3, 0.05, this.sunDir.y);
    return mix(ray, grey, flatly.mul(dusk.mul(-0.23).add(0.35))).mul(mix(float(DEEPER), float(1.2), flatly)).add(mie.mul(phase)).mul(SUN_POWER).add(glow).add(last).add(pale).mul(this.overcast.mul(0.97).oneMinus()).add(lid);
  });
  /**
   * The same as a picture can hold it, for everything that is seen or mirrored: haze, sky and water. Smooth. Dust that one scattering of light knows nothing of
   * spreads the gold of a low sun far to both sides of it. It changes the hue and not the brightness, so what is seen still fits what lights the land.
   */
  readonly clear = Fn(([dir]: [N]) => {
    const toward = dot(dir, this.sunDir).mul(0.5).add(0.5).toVar(), gold = smoothstep(0.3, 0.05, this.sunDir.y).mul(this.night.oneMinus()).mul(toward.mul(toward)).mul(exp(max(dir.y, 0).mul(-3)));
    return temper(this.air(dir).mul(mix(vec3(1), vec3(1.16, 0.97, 0.64), gold)), this.glare);
  });

  /** The country that goes on beyond the drawn land. `haze`: what `haze` gives for this direction. Only for directions under the horizon. */
  country(dir: N, haze: N): N { return beyond(this.noise as unknown as N, dir, this.eye, this.ground, haze); }

  /** Sky just above the horizon stands in for all air below it: distant haze, never the bare ground of the planet. */
  haze(dir: N, lift: N): N { const y = max(dir.y, 0); return this.clear(normalize(vec3(dir.x, y.add(float(lift).mul(exp(y.mul(-12)))), dir.z))); }

  /** Sky as a light source for rays that are followed: clear air plus the even parts. All of it together is what `up` says. */
  glow(dir: N): N { return this.air(dir).add(this.veil.mul(this.overcast.oneMinus()).mul(0.8 - PALE)).mul(this.keeps).add(this.murk); }

  /** `glow` in plain code, for rays that are followed on the processor. A change to that one or to `air` belongs here too. */
  glowAt(x: number, y: number, z: number, out: Float32Array | number[]): void {
    const sun = this.sunDir.value as THREE.Vector3, { shown } = this, ax = x + 1e-5, az = z + 1e-5, bx = sun.x + 1e-5, bz = sun.z + 1e-5, side = (ax * bx + az * bz) / (Math.hypot(ax, az) * Math.hypot(bx, bz));
    const round = smooth(0.93, 0.998, y), u = (Math.sqrt(Math.max(0, (1 - side) / 2)) * (1 - round) + Math.SQRT1_2 * round) * (SKY_COLS - 1), v = Math.min(SKY_ROWS - 1, Math.max(0, (Math.sign(y) * Math.sqrt(Math.abs(y)) * 0.5 + 0.5) * SKY_ROWS - 0.5));
    const i = Math.min(SKY_COLS - 2, Math.floor(u)), j = Math.min(SKY_ROWS - 2, Math.floor(v)), fu = u - i, fv = v - j, p = (j * SKY_WIDTH + i) * 4, q = p + SKY_WIDTH * 4, mie = SKY_COLS * 4;
    const read = (at: number): number => (shown[p + at] * (1 - fu) + shown[p + at + 4] * fu) * (1 - fv) + (shown[q + at] * (1 - fu) + shown[q + at + 4] * fu) * fv;
    const cos = x * sun.x + y * sun.y + z * sun.z, g = 0.78, phase = ((cos * cos + 1) * (1 - g * g) * 3) / (8 * Math.PI * (2 + g * g)) / Math.max(1e-3, 1 + g * g - 2 * g * cos) ** 1.5;
    const high = Math.max(y, 0), west = side * 0.5 + 0.5, low = Math.exp(high * -5) * west * west, east = (1 - west) ** 2, edge = Math.max(-sun.y, 0) + 0.05, night = 1 - smooth(edge + 0.03, edge - 0.04, high) * east * 0.4;
    const rim = Math.exp(-(((high - edge - 0.07) / 0.06) ** 2)) * east, purple = Math.exp(-(((high - 0.42) / 0.2) ** 2)) * west * west, dome = smooth(0, 0.75, Math.sqrt(high)), over = this.overcast.value as number, late = this.afterglow.value as number;
    const pale = Math.max(1 - high, 0) ** 3 * 0.6 + PALE, lidded = ((high * 2 + 1) / (3 * Math.PI)) * (9 / 7), flatly = Math.exp(high * -7), grey = flatly * (0.35 - 0.23 * smooth(0.3, 0.05, sun.y)), deeper = DEEPER + (1.2 - DEEPER) * flatly;
    const light = read(0) * 0.2126 + read(1) * 0.7152 + read(2) * 0.0722, veil = this.veil.value as THREE.Vector3, lid = this.lid.value as THREE.Vector3, keeps = this.keeps.value as THREE.Vector3, murk = this.murk.value as THREE.Vector3;
    for (let c = 0; c < 3; c++) {
      const ray = read(c), even = veil.getComponent(c), last = ((DUSK.over[c] + (DUSK.west[c] - DUSK.over[c]) * low) * night * 0.94 + DUSK.rim[c] * rim + DUSK.purple[c] * purple) * late;
      const air = (((ray + (light * FLAT[c] - ray) * grey) * deeper + read(mie + c) * phase) * SUN_POWER + NIGHT_LOW[c] + (NIGHT_HIGH[c] - NIGHT_LOW[c]) * dome + last + even * pale) * (1 - 0.97 * over) + lid.getComponent(c) * lidded;
      out[c] = (air + even * (1 - over) * (0.8 - PALE)) * keeps.getComponent(c) + murk.getComponent(c);
    }
  }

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

  private readonly cloudLight = (): CloudLight => ({ sun: this.cloudSun, shade: this.cloudShadow, ice: this.ice, ember: this.ember, toSun: this.sunDir, ground: this.ground, night: this.night, lift: this.lift, glare: this.glare, open: this.overcast.oneMinus() });
  /** Clouds along a ray, vec4(light, share of sky hidden). Whoever has the haze of that direction already hands it on, and saves a second look for it. */
  clouds(dir: N, haze: N = this.haze(dir, float(0.025))): N { return this.maps.along(dir, haze); }
  cloudsPlain(dir: N, haze?: N): N { return this.clouds(dir, haze); }

  /** The whole visible sky for the background and for sharp reflections, and the country that goes on below it. */
  readonly full = Fn(([look, disc]: [N, N]) => {
    const dir = look.toVar(), haze = this.haze(dir, 0.025).toVar(), base = haze.toVar(), open = smoothstep(-0.002, 0.003, dir.y).toVar(), hidden = float(0).toVar();
    If(dir.y.lessThan(0), () => { base.assign(this.country(dir, haze)); });
    // The moon comes up where its light comes from, and as slowly. It is a ball with dark seas, always the same side of it, and the stars behind it are hidden.
    If(this.moonLight.y.greaterThan(1e-4), () => {
      const gap = dir.sub(this.lightDir).div(this.discs.y).toVar(), off = length(gap).toVar();
      If(off.lessThan(1.1), () => {
        const right = normalize(vec3(this.lightDir.y.negate(), this.lightDir.x, 0)).toVar(), at = vec2(dot(gap, right), dot(gap, cross(this.lightDir, right))).toVar(), ball = sqrt(max(dot(at, at).oneMinus(), 0)).toVar();
        const rock: N = texture(this.noise, at.div(ball.add(1)).mul(0.5).add(vec2(0.31, 0.62))).level(2).toVar(), seas = mix(float(0.45), float(1), smoothstep(0.4, 0.62, rock.r.mul(0.75).add(rock.b.mul(0.25))));
        hidden.assign(smoothstep(1.05, 0.93, off).mul(open));
        base.addAssign(this.moonLight.mul(seas.mul(rock.g.mul(0.25).add(0.85)).mul(ball.mul(0.2).add(0.8))).mul(hidden).mul(disc));
      });
      base.addAssign(this.moonLight.mul(vec3(0.55, 0.68, 1)).mul(exp(off.sub(1).max(0).mul(-0.9)).mul(0.09).add(exp(off.mul(-0.16)).mul(0.022)).add(exp(off.mul(-0.035)).mul(0.008))).mul(open));
    });
    const starry = smoothstep(0.45, 0.6, this.night).mul(smoothstep(0, 0.1, dir.y)).mul(this.overcast.oneMinus()).toVar();
    If(starry.greaterThan(0.004), () => { base.addAssign(nightSky(this.noise as unknown as N, dir, this.turn, this.night, this.time).mul(starry).mul(hidden.oneMinus())); });
    // The sun is darker toward its rim. Low down the thick air presses it flat and takes most from its lower edge. The glow around it
    // that fine dust makes stays close and far weaker than the disc, or there would be no disc to see.
    const gap = dir.sub(this.sunDir).toVar(), low = smoothstep(0.25, 0.02, this.sunDir.y).toVar(), off = sqrt(dot(gap, gap).add(gap.y.mul(gap.y).mul(low.mul(0.35)))).div(this.discs.x).toVar();
    const rim = sqrt(max(off.mul(off).oneMinus(), 0)).mul(0.45).add(0.55), foot = mix(vec3(1), vec3(1, 0.66, 0.42), clamp(gap.y.div(this.discs.x).mul(-0.5).add(0.5), 0, 1).mul(low));
    const ball = foot.mul(smoothstep(1.06, 0.94, off)).mul(rim).mul(this.discs.z), around = exp(off.sub(1).max(0).mul(-0.8)).mul(0.5).add(exp(off.mul(-0.15)).mul(0.12));
    base.addAssign(this.sunLight.mul(ball.add(around)).mul(open).mul(disc));
    const c = this.clouds(dir, haze).toVar();
    return mix(base, c.xyz, c.w);
  });
}

/** The colours of the last light, and of light that has been scattered often, as `air` has them: for `glowAt`. */
const DUSK = { over: [0.1, 0.19, 0.42], west: [0.95, 0.48, 0.22], rim: [0.2, 0.085, 0.105], purple: [0.22, 0.08, 0.2] }, FLAT = [0.94, 0.99, 1.16];
/** 1 at 0, and next to nothing two steps to either side. */
const bell = (x: N): N => { const v = x.toVar(); return exp(v.mul(v).negate()); };
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
